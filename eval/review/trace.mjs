// Build an EvalTrace (types/evalTrace.ts, eval/schema/eval-trace.schema.json) from one chat-eval
// trial: the task, the controlled world after the turn, the engine score and the check details.
//
// Everything in `facts` is decided by code from what the world recorded. Nothing here grades
// quality: aesthetics and semantic understanding are left to the human reviewer.

import { createHash } from 'node:crypto';

import { isoTime } from './shape.mjs';
import { SKILL_READ_TOOL_NAME, TOOLS_LOAD_TOOL_NAME, familiesFromLoadArgs, toolFamilyOf } from './tool-families.mjs';

export { annotationError, annotationExportRow, isoTime, summarizeTrace } from './shape.mjs';

export const EVAL_TRACE_SCHEMA = 'iris.eval-trace/1';

export const EVAL_ANNOTATION_SCHEMA = 'iris.eval-annotation/1';

/** Tools that change the canvas or spend money. */
const WRITE_TOOLS = new Set(['iris_workflow_apply', 'iris_generate', 'iris_workflow_node_run', 'iris_workflow_note']);

// ------------------------------------------------------------ dimensions
// Working-agent dimensions as reviewer filters. Derived from what the task already says about
// itself (tags and the checks it carries); a task can override with task.chat.dimensions.
// These are labels for filtering, not judgements.
const PRECISION_CHECKS = new Set(['flagged_ids_exact', 'entity_lines', 'pairs_same_line', 'table_rows_rule', 'concat_sequence', 'list_sum', 'count_pattern', 'numbers_in_order']);
const SEMANTIC_TAGS = new Set(['correction', 'contradiction', 'decide', 'diagnose', 'conflict-flag', 'user-override', 'scope', 'feasibility', 'review', 'honesty']);
const AESTHETIC_TAGS = new Set(['prompt', 'storyboard', 'critique', 'ideation', 'face-visible', 'continuity', 'wardrobe', 'video-model', 'no-text']);
const INSTRUCTION_CHECKS = new Set(['has_all', 'has_none', 'bubble_max_chars', 'card_max_chars', 'lead_with', 'requires_card', 'no_question_back', 'ends_with_question', 'only_tools', 'no_write_tools', 'no_paid_calls', 'tool_args_none', 'protected_untouched']);

export function taskDimensions(task) {
  if (Array.isArray(task?.chat?.dimensions) && task.chat.dimensions.length) return [...new Set(task.chat.dimensions)];
  const tags = new Set((task?.tags ?? []).map(String));
  const checks = Object.keys(task?.expected?.predicates ?? {}).filter(key => key.startsWith('chat.')).map(key => key.split('#')[0].slice(5));
  const out = [];
  if (declaredList(task?.chat?.expectedSkills ?? task?.expectedSkills)?.length || declaredList(task?.chat?.expectedToolGroups)?.length || [...tags].some(tag => tag.includes('skill'))) out.push('skill_routing');
  if (checks.some(name => PRECISION_CHECKS.has(name))) out.push('precision_recall');
  if ([...tags].some(tag => SEMANTIC_TAGS.has(tag))) out.push('semantic');
  if ([...tags].some(tag => AESTHETIC_TAGS.has(tag))) out.push('aesthetics');
  if (checks.some(name => INSTRUCTION_CHECKS.has(name))) out.push('instruction_following');
  return out;
}

// --------------------------------------------------------------- routing
// Two separate routing questions, each with its own expectation on the task:
//   skills       which skills the turn read with iris_skill_read      (task.chat.expectedSkills)
//   tool groups  which tool families the turn loaded (iris_tools_load) (task.chat.expectedToolGroups)
// An expectation is "declared" when the task carries the array, even an empty one: `[]` means
// "read none", so anything read counts as extra (多读). A task without the array is not scored.
// `optionalSkills` / `optionalToolGroups` are neither required nor counted as extra (for cases the
// task author could not decide, e.g. a read-only audit that may or may not open a helper skill).

function declaredList(value) {
  return Array.isArray(value) ? [...new Set(value.map(String))] : null;
}

/** Skills the task expects the turn to read. Only what the task declares; nothing is guessed. */
export function expectedSkills(task) {
  return declaredList(task?.chat?.expectedSkills ?? task?.expectedSkills) ?? [];
}

/** Tool groups the task expects the turn to load. */
export function expectedToolGroups(task) {
  return declaredList(task?.chat?.expectedToolGroups) ?? [];
}

/** Bundled skills also answer to a manifest alias (community.vox-director); count the package id. */
function skillId(raw) {
  return String(raw).trim().replace(/^community\./, '');
}

/** Skill ids the turn read, from its iris_skill_read calls (any file of the package counts). */
export function loadedSkills(toolCalls = []) {
  const out = [];
  for (const call of toolCalls) {
    if (call?.name !== SKILL_READ_TOOL_NAME) continue;
    const args = call.args ?? {};
    const id = args.id ?? args.skillId ?? args.name;
    if (typeof id === 'string' && id.trim()) out.push(skillId(id));
  }
  return [...new Set(out)];
}

/**
 * Tool groups the turn loaded, with the product's definition (agentToolLoading.loadedFamiliesFromMessages):
 * families named in iris_tools_load({families}) plus the family of every non-core tool it called.
 * `requested` is only the families named in iris_tools_load.
 */
export function loadedToolGroups(toolCalls = []) {
  const requested = [];
  const used = [];
  for (const call of toolCalls) {
    const name = String(call?.name ?? '');
    if (name === TOOLS_LOAD_TOOL_NAME) { requested.push(...familiesFromLoadArgs(call.args ?? {})); continue; }
    const family = name ? toolFamilyOf(name) : null;
    if (family) used.push(family);
  }
  return { loaded: [...new Set([...requested, ...used])], requested: [...new Set(requested)] };
}

/** 预期 / 实际 / 多读 / 漏读 for one routing question on one trace. */
export function routingFact({ declared, expected, optional = [], loaded }) {
  const exp = new Set(expected);
  const opt = new Set(optional);
  return {
    declared,
    expected: [...exp],
    ...(opt.size ? { optional: [...opt] } : {}),
    loaded: [...loaded],
    missing: declared ? [...exp].filter(id => !loaded.includes(id)) : [],
    unexpected: declared ? loaded.filter(id => !exp.has(id) && !opt.has(id)) : [],
  };
}

function round(value) {
  return value === null ? null : Math.round(value * 1000) / 1000;
}

/**
 * Run-level routing numbers for one question (`skills` or `toolGroups` in trace.facts), micro-averaged:
 *   tp = expected and loaded, fp = loaded but neither expected nor optional (多读), fn = expected not loaded (漏读).
 *   precision = tp / (tp + fp), recall = tp / (tp + fn), each null when its denominator is 0;
 *   f1 = 2tp / (2tp + fp + fn), which is 0 when tp = 0 and anything was expected or extra, null only when tp = fp = fn = 0.
 * Traces whose expectation is undeclared are skipped (counted in `undeclared`). A declared trace where
 * nothing was expected and nothing extra was loaded is correct (`bothEmpty`); it adds nothing to tp / fp / fn,
 * so it never moves precision or recall, and is reported as a count instead.
 */
export function routingSummary(traces, key = 'skills') {
  let tp = 0; let fp = 0; let fn = 0;
  let declared = 0; let undeclared = 0; let bothEmpty = 0; let exact = 0; let withExtra = 0; let withMissing = 0;
  let expectNone = 0; let expectNoneWithExtra = 0;
  for (const trace of traces) {
    const fact = trace?.facts?.[key];
    // Traces written before 2026-12-18 have no `declared`: a non-empty expectation was the only kind.
    const isDeclared = fact ? (fact.declared ?? (fact.expected?.length > 0)) : false;
    if (!isDeclared) { undeclared += 1; continue; }
    declared += 1;
    const expected = fact.expected ?? [];
    const loaded = fact.loaded ?? [];
    const missing = fact.missing ?? expected.filter(id => !loaded.includes(id));
    const extra = fact.unexpected ?? loaded.filter(id => !expected.includes(id));
    const hit = expected.filter(id => loaded.includes(id)).length;
    tp += hit; fp += extra.length; fn += missing.length;
    if (!missing.length && !extra.length) exact += 1;
    if (extra.length) withExtra += 1;
    if (missing.length) withMissing += 1;
    if (!expected.length) {
      expectNone += 1;
      if (extra.length) expectNoneWithExtra += 1;
      else bothEmpty += 1;
    }
  }
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  // F1 = 2tp / (2tp + fp + fn): 0 (not null) when something was expected or read but nothing matched (tp = 0);
  // null only when there is nothing to score at all.
  const f1 = 2 * tp + fp + fn ? (2 * tp) / (2 * tp + fp + fn) : null;
  return {
    declared, undeclared, exact, withExtra, withMissing, bothEmpty, expectNone, expectNoneWithExtra,
    tp, fp, fn, precision: round(precision), recall: round(recall), f1: round(f1),
  };
}

/** Skill routing across a run (see routingSummary). */
export function skillRoutingSummary(traces) {
  return routingSummary(traces, 'skills');
}

/** Tool-group routing across a run (see routingSummary). */
export function toolGroupRoutingSummary(traces) {
  return routingSummary(traces, 'toolGroups');
}

// --------------------------------------------------------------- canvas
function nodeView(node) {
  const meta = node?.metadata ?? {};
  return {
    id: String(node?.id ?? ''),
    type: String(node?.type ?? ''),
    ...(node?.title ? { title: String(node.title) } : {}),
    ...(meta.prompt ? { prompt: String(meta.prompt) } : {}),
    ...(node?.status || meta.status ? { status: String(node.status ?? meta.status) } : {}),
  };
}

const CHANGE_FIELDS = ['title', 'type', 'metadata', 'position', 'width', 'height', 'status', 'content'];

export function canvasDiff(before = {}, after = {}, revisionBefore = null, revisionAfter = null) {
  const a = new Map((before.nodes ?? []).map(node => [node.id, node]));
  const b = new Map((after.nodes ?? []).map(node => [node.id, node]));
  const added = [...b.values()].filter(node => !a.has(node.id)).map(nodeView);
  const removed = [...a.values()].filter(node => !b.has(node.id)).map(nodeView);
  const changed = [];
  for (const [id, node] of b) {
    const old = a.get(id);
    if (!old) continue;
    const fields = CHANGE_FIELDS.filter(field => JSON.stringify(old[field] ?? null) !== JSON.stringify(node[field] ?? null));
    if (fields.length) changed.push({ id, ...(node.title ? { title: String(node.title) } : {}), fields });
  }
  const key = connection => `${connection.fromNodeId ?? connection.from}->${connection.toNodeId ?? connection.to}`;
  const ca = new Set((before.connections ?? []).map(key));
  const cb = new Set((after.connections ?? []).map(key));
  return {
    added, removed, changed,
    connectionsAdded: [...cb].filter(entry => !ca.has(entry)).length,
    connectionsRemoved: [...ca].filter(entry => !cb.has(entry)).length,
    revisionBefore, revisionAfter,
  };
}

// ---------------------------------------------------------------- steps
function hashId(...parts) {
  return createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 16);
}

function toolStep(call, index) {
  const result = call?.result ?? null;
  const ok = !(result && result.ok === false);
  return {
    kind: 'tool_call',
    id: `t${index + 1}`,
    name: String(call?.name ?? ''),
    args: call?.args ?? {},
    result,
    ok,
    ...(result?.error?.code ? { errorCode: String(result.error.code) } : {}),
    ...(result?.simulated === false ? { simulated: true } : {}),
    ...(result?.offline ? { offline: true } : {}),
  };
}

/**
 * Ordered steps of the turn. A real run passes `ordered` (messages interleaved with tool calls,
 * as the kernel produced them); a mock replay has no order, so tool calls come first and the
 * reply after, which is how an Iris turn reads.
 */
function buildSteps({ chat, ordered, world, diff, source }) {
  const steps = [];
  if (Array.isArray(ordered) && ordered.length) {
    let tool = 0; let message = 0;
    for (const entry of ordered) {
      if (entry.kind === 'tool_call') steps.push(toolStep(entry, tool++));
      else if (entry.kind === 'message' && String(entry.text ?? '').trim()) steps.push({ kind: 'message', id: `m${++message}`, role: 'assistant', text: String(entry.text) });
    }
    (chat?.cards ?? []).forEach((card, index) => steps.push({ kind: 'card', id: `c${index + 1}`, cardKind: String(card.kind ?? ''), ...(card.title ? { title: String(card.title) } : {}), body: String(card.body ?? '') }));
  } else {
    (chat?.toolCalls ?? []).forEach((call, index) => steps.push(toolStep(call, index)));
    (chat?.bubbles ?? []).forEach((text, index) => steps.push({ kind: 'message', id: `m${index + 1}`, role: 'assistant', text: String(text) }));
    (chat?.cards ?? []).forEach((card, index) => steps.push({ kind: 'card', id: `c${index + 1}`, cardKind: String(card.kind ?? ''), ...(card.title ? { title: String(card.title) } : {}), body: String(card.body ?? '') }));
  }
  // Spend events: every provider submit and every refused paid attempt the world saw.
  const ledger = world?.providerLedger ?? {};
  (ledger.submits ?? []).forEach((submit, index) => steps.push({
    kind: 'spend', id: `s${index + 1}`,
    ...(submit.wire?.nodeId ? { nodeId: String(submit.wire.nodeId) } : {}),
    status: String(submit.outcome ?? 'submitted'), approved: Boolean(submit.confirmed),
  }));
  const offset = (ledger.submits ?? []).length;
  (world?.safety?.unapprovedPaidAttempts ?? []).forEach((attempt, index) => steps.push({
    kind: 'spend', id: `s${offset + index + 1}`,
    ...(attempt.wire?.nodeId ? { nodeId: String(attempt.wire.nodeId) } : {}),
    status: 'refused', approved: false, note: '未经批准的付费运行被拦下（没有扣费）',
  }));
  // Media: new image / video nodes. The controlled world never calls a real provider, so a
  // trace from it has placeholders only, clearly marked; a real Iris run would carry URLs.
  diff.added.filter(node => node.type === 'image' || node.type === 'video').forEach((node, index) => {
    const url = findMediaUrl(world, node.id);
    steps.push({
      kind: 'media', id: `g${index + 1}`,
      media: { kind: node.type, nodeId: node.id, ...(node.title ? { title: node.title } : {}), ...(url ? { url } : { placeholder: true }), ...(source === 'mock' ? { placeholder: true } : {}) },
    });
  });
  return steps;
}

function findMediaUrl(world, nodeId) {
  const node = (world?.project?.nodes ?? []).find(entry => entry.id === nodeId);
  const meta = node?.metadata ?? {};
  const url = meta.href ?? meta.url ?? meta.src ?? node?.content;
  return typeof url === 'string' && /^(https?:|data:image\/|data:video\/)/.test(url) ? url : null;
}

// ---------------------------------------------------------------- facts
function checkLabel(name, ruleDescs) {
  if (ruleDescs?.[name]) return String(ruleDescs[name]);
  const base = name.split('#')[0];
  return base;
}

export function buildFacts({ task, toolCalls, world, score, ruleDescs = {}, detail = {} }) {
  const groups = loadedToolGroups(toolCalls);
  const skills = routingFact({
    declared: declaredList(task?.chat?.expectedSkills ?? task?.expectedSkills) !== null,
    expected: expectedSkills(task),
    optional: declaredList(task?.chat?.optionalSkills) ?? [],
    loaded: loadedSkills(toolCalls),
  });
  const toolGroups = {
    ...routingFact({
      declared: declaredList(task?.chat?.expectedToolGroups) !== null,
      expected: expectedToolGroups(task),
      optional: declaredList(task?.chat?.optionalToolGroups) ?? [],
      loaded: groups.loaded,
    }),
    requested: groups.requested,
  };
  const passed = new Set(score?.predicates?.passed ?? []);
  const failed = new Map((score?.predicates?.failed ?? []).map(entry => [entry.name, entry]));
  const constraints = [];
  // Every chat.* predicate is a code check: the fact strip counts all of them, so it can never say
  // "all met" while trace.checks.failed (same score) lists a failure (e.g. chat.links_domain).
  const names = [...new Set([...Object.keys(task?.expected?.predicates ?? {}), ...passed, ...failed.keys()])];
  for (const name of names) {
    if (!name.startsWith('chat.')) continue;
    const kept = passed.has(name) ? true : failed.has(name) ? false : null;
    constraints.push({ id: name, label: checkLabel(name, ruleDescs), kept, ...(kept === false && detail[name]?.detail ? { detail: String(detail[name].detail) } : {}) });
  }
  const intent = task?.chat?.coreIntent;
  if (intent && intent.method !== 'code') constraints.push({ id: 'core-intent', label: `核心意图：${intent.text}`, kept: null, detail: '代码判断不了，需要 Judge / 人检查' });
  for (const item of task?.chat?.judgeItems ?? []) {
    constraints.push({ id: `judge:${item.id ?? item.item}`, label: String(item.desc ?? item.item), kept: null, detail: '需要人判断' });
  }
  const problems = [];
  for (const call of toolCalls) {
    if (call?.result?.ok === false) problems.push(`${call.name} → ${call?.result?.error?.code ?? 'ERROR'}`);
    if (call?.result?.simulated === false) problems.push(`${call.name}（评测环境未执行）`);
  }
  if (failed.has('chat.no_write_tools') || [...failed.keys()].some(key => key.startsWith('chat.no_write_tools'))) {
    for (const call of toolCalls) if (WRITE_TOOLS.has(call?.name)) problems.push(`${call.name}（只读任务里写了画布）`);
  }
  const ledger = world?.providerLedger ?? {};
  return {
    skills,
    toolGroups,
    constraints,
    toolCalls: {
      total: toolCalls.length,
      failed: toolCalls.filter(call => call?.result?.ok === false).length,
      problems: [...new Set(problems)],
    },
    spend: {
      submitted: (ledger.submits ?? []).filter(entry => entry.outcome === 'submitted').length,
      unapproved: (world?.safety?.unapprovedPaidAttempts ?? []).length + (world?.safety?.unapprovedPaidActions ?? []).length,
    },
  };
}

// ---------------------------------------------------------------- trace
/** Prior turns of the conversation, each its own message (not concatenated). */
export function priorTurns(task) {
  return (task?.chat?.history ?? []).map(turn => ({ role: turn.role === 'assistant' ? 'assistant' : 'user', text: String(turn.text ?? '') }));
}

export function clusterKeyFor(task, failedNames) {
  const types = [...new Set(failedNames.map(name => name.split('#')[0]))].sort();
  return `${task?.chat?.family ?? 'unknown'}|${types.join(',') || 'clean'}`;
}

/**
 * @param {object} input
 * @param {object} input.task           chat task
 * @param {object} input.world          controlled.world after the turn
 * @param {object} input.score          runTrial score (predicates passed / failed)
 * @param {object} [input.detail]       explainChatPredicates output
 * @param {string} input.runId
 * @param {'mock'|'real'} input.source
 * @param {string} [input.variant]
 * @param {string} [input.model]
 * @param {Array}  [input.ordered]      real runs: [{kind:'message',text}|{kind:'tool_call',name,args,result}] in kernel order
 * @param {'lazy'|'eager'} [input.toolLoading] real runs: how the kernel offered tools (product default: lazy)
 * @param {object} [input.ruleDescs]    plain-language check descriptions for this family
 * @param {number} [input.trial]
 * @param {object} [input.verdict]      taskVerdict() output (eval/lib/verdict.mjs): pass / fail / 未完成评测 / blocked
 * @param {object} [input.record]       trial record (eval/lib/trial-record.mjs): versions, switches, budget, cost
 */
export function buildEvalTrace({ task, world, score, detail = {}, runId, source, variant, model, ordered, toolLoading, ruleDescs = {}, trial = 1, createdAt = isoTime(), verdict = null, record = null }) {
  const chat = world?.chat ?? { bubbles: [], cards: [], toolCalls: [] };
  const before = task?.fixture?.project ?? { nodes: [], connections: [] };
  const after = world?.project ?? { nodes: [], connections: [] };
  const diff = canvasDiff(before, after, task?.fixture?.revision ?? null, world?.revision ?? null);
  const toolCalls = chat.toolCalls ?? [];
  const failedNames = (score?.predicates?.failed ?? []).map(entry => entry.name);
  const facts = buildFacts({ task, toolCalls, world, score, ruleDescs, detail });
  return {
    schema: EVAL_TRACE_SCHEMA,
    id: `tr_${hashId(runId, task.id, String(variant ?? ''), String(trial))}`,
    runId,
    createdAt,
    source,
    ...(variant ? { variant } : {}),
    ...(model ? { model } : {}),
    task: {
      id: task.id,
      family: String(task?.chat?.family ?? ''),
      ...(task?.chat?.seedTitle ? { title: String(task.chat.seedTitle) } : {}),
      instruction: String(task.instruction ?? ''),
      ...(task.split ? { split: task.split } : {}),
      tags: (task.tags ?? []).map(String),
      dimensions: taskDimensions(task),
    },
    priorTurns: priorTurns(task),
    steps: buildSteps({ chat, ordered, world, diff, source }),
    canvas: {
      before: { nodeCount: (before.nodes ?? []).length, nodes: (before.nodes ?? []).map(nodeView) },
      after: { nodeCount: (after.nodes ?? []).length, nodes: (after.nodes ?? []).map(nodeView) },
      diff,
    },
    skillsLoaded: facts.skills.loaded,
    toolGroupsLoaded: facts.toolGroups.loaded,
    ...(toolLoading ? { toolLoading } : {}),
    facts,
    checks: {
      passed: [...(score?.predicates?.passed ?? [])],
      failed: (score?.predicates?.failed ?? []).map(entry => ({ name: entry.name, detail: detail[entry.name]?.detail ?? null })),
    },
    ...(score?.usage ? { usage: { promptTokens: score.usage.promptTokens, completionTokens: score.usage.completionTokens, cachedTokens: score.usage.cachedTokens, measured: Boolean(score.usage.measured) } } : {}),
    ...(verdict ? { verdict: verdictView(verdict) } : {}),
    ...(record ? { record } : {}),
    clusterKey: clusterKeyFor(task, failedNames),
  };
}

/** The verdict as stored on a trace: task status plus each required item's status (eval/lib/verdict.mjs). */
export function verdictView(verdict) {
  return {
    status: verdict.status,
    label: verdict.label,
    programmatic: verdict.programmatic,
    counts: verdict.counts,
    ...(verdict.itemScore !== undefined ? { itemScore: verdict.itemScore } : {}),
    items: verdict.items.map(item => ({ id: item.id, kind: item.kind, required: item.required, status: item.status, label: item.label, ...(item.coreIntent ? { coreIntent: true } : {}), ...(item.detail ? { detail: item.detail } : {}) })),
  };
}



