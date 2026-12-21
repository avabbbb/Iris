// Ablation experiments (eval phase 1, stage 3, 2026-12-20). An experiment config (eval/experiments/*.json)
// fixes the tasks, model, budget, sampling, k (for Pass^k) and the arms (eval/lib/ablation.mjs switches).
// `plan` prints the trials and a token estimate per arm without calling any model; `report` turns trial rows
// (from real runs, or from mock replays when no real run exists) into per-arm numbers and arm-vs-arm diffs.
//
// Never a single compressed score: every arm reports Pass@1, Pass^k, false-success rate, intervention / ask
// rate, cost per accepted task, attention minutes and latency side by side, and every efficiency claim goes through
// the non-inferiority quality gate in eval/lib/quality-gate.mjs (ε fixed in the config before the run).

import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

import { SWITCHES, describeSwitches, resolveSwitches } from './ablation.mjs';

// Same approximation as scripts/measure-agent-prompt.mjs: CJK 1 token per char, the rest 4 chars per token.
export function approxTokens(text) {
  let cjk = 0;
  for (const ch of String(text ?? '')) if (/[\u3000-\u9fff\uff00-\uffef]/u.test(ch)) cjk += 1;
  return Math.round(cjk + (String(text ?? '').length - cjk) / 4);
}

/** Validate a config; returns { config, errors }. Every arm's switches must resolve (unimplemented ones are refused). */
export function loadExperimentConfig(file) {
  const config = JSON.parse(readFileSync(file, 'utf8'));
  const errors = [];
  for (const key of ['id', 'tasks', 'model', 'k', 'arms']) if (config[key] === undefined) errors.push(`missing ${key}`);
  if (!Number.isInteger(config.k) || config.k < 1) errors.push('k must be a positive integer');
  const ids = new Set();
  for (const arm of config.arms ?? []) {
    if (!arm.id || ids.has(arm.id)) errors.push(`arm id missing or duplicated: ${arm.id}`);
    ids.add(arm.id);
    const { switches, errors: armErrors } = resolveSwitches({ explicit: arm.switches ?? {} });
    arm.resolved = switches;
    errors.push(...armErrors.map(error => `arm ${arm.id}: ${error}`));
  }
  for (const [a, b] of config.comparisons ?? []) if (!ids.has(a) || !ids.has(b)) errors.push(`comparison ${a} vs ${b}: unknown arm`);
  // The quality gate's margin is part of the design, so it has to be in the config before anything runs.
  const gate = config.gate;
  if (!gate || typeof gate !== 'object') errors.push('missing gate: fix gate.epsilon (non-inferiority margin) and gate.baseline before the run');
  else {
    if (!(Number.isFinite(gate.epsilon) && gate.epsilon > 0 && gate.epsilon < 1)) errors.push('gate.epsilon must be a number between 0 and 1 (e.g. 0.05 = 5 points of pass rate)');
    if (!ids.has(gate.baseline)) errors.push(`gate.baseline ${gate.baseline}: unknown arm`);
  }
  const lev = config.leverage;
  if (lev !== undefined) {
    if (!ids.has(lev?.withArm) || !ids.has(lev?.withoutArm)) errors.push('leverage.withArm and leverage.withoutArm must be arms of this experiment');
    if (lev && !['tokens', 'minutes'].includes(lev.unit ?? 'tokens')) errors.push('leverage.unit must be tokens or minutes (one ledger, never mixed)');
    if (lev && lev.build !== null && lev.build !== undefined && !(Number.isFinite(lev.build) && lev.build >= 0)) errors.push('leverage.build must be a number ≥ 0 or null (not measured yet)');
  }
  for (const key of ['read', 'write', 'switch', 'recap']) {
    const values = config.attention?.sensitivityGrid?.[key];
    if (values !== undefined && !(Array.isArray(values) && values.length && values.every(value => Number.isFinite(value) && value >= 0 && (key === 'recap' || key === 'switch' || value > 0)))) errors.push(`attention.sensitivityGrid.${key} must be a non-empty list of rates`);
  }
  for (const key of ['readTokensPerMin', 'writeTokensPerMin', 'switchSeconds', 'recapSeconds']) {
    const value = config.attention?.[key];
    if (value !== undefined && !(Number.isFinite(value) && value >= 0 && (key === 'switchSeconds' || key === 'recapSeconds' || value > 0))) errors.push(`attention.${key} must be a positive number`);
  }
  return { config, errors };
}

/**
 * The task ids an experiment runs, deterministically. `tasks.select`:
 *   { families: ['S40', …] }            every task of these families
 *   { seedOfEveryOtherFamily: true }    plus the seed task of every other regression family
 *   { ids: [...] }                      explicit ids
 * The holdout is never selected (an experiment is analysis: anything it touches becomes dev data).
 */
export function selectTasks(config, allTasks) {
  const pool = allTasks.filter(task => task.split !== 'holdout');
  const select = config.tasks?.select ?? {};
  const out = new Set(select.ids ?? []);
  const families = new Set((select.families ?? []).map(family => String(family).toUpperCase()));
  for (const task of pool) if (families.has(String(task.chat?.family ?? '').toUpperCase())) out.add(task.id);
  if (select.seedOfEveryOtherFamily) {
    for (const task of pool) if (!families.has(String(task.chat?.family ?? '').toUpperCase()) && /-seed$/.test(task.id)) out.add(task.id);
  }
  return pool.filter(task => out.has(task.id));
}

/**
 * Token estimate for one arm over the selected tasks (k trials each). Assumptions are explicit and returned:
 *  - prefix per call from the measured first-turn sizes (config.estimate.promptSizes: eager / lazy, offline);
 *  - lazy: the first call has the lazy prefix; once a task loads tool groups (it expects some) the rest of the
 *    calls carry every on-demand tool, i.e. the eager prefix (iris_tools_load loads them all at once);
 *  - skills on: the skill index is in every call and a read skill's SKILL.md joins the context after call 1;
 *    off: no index, nothing read; given: the expected skills' SKILL.md is in every call, no index;
 *  - per call also the task's own text (history + instruction + fixture) and the growing transcript.
 */
export function estimateArm({ arm, tasks, k, estimate, skillTokens = {}, skillIndexTokens = 0 }) {
  const { promptSizes, callsPerTurn = 2.5, completionPerCall = 400, cachedShare = 0.87 } = estimate;
  const sw = arm.resolved ?? arm.switches ?? {};
  let prompt = 0; let calls = 0;
  for (const task of tasks) {
    const own = approxTokens(`${(task.chat?.history ?? []).map(turn => turn.text).join('\n')}\n${task.instruction}`) + approxTokens(JSON.stringify(task.fixture ?? {})) / 2;
    const expectsTools = (task.chat?.expectedToolGroups ?? []).length > 0;
    const expected = task.chat?.expectedSkills ?? [];
    const docs = expected.reduce((sum, id) => sum + (skillTokens[id] ?? 0), 0);
    for (let call = 0; call < callsPerTurn; call += 1) {
      const share = Math.min(1, callsPerTurn - call); // the half call of 2.5
      let prefix = (sw.toolLoading ?? 'lazy') === 'eager' ? promptSizes.eager : (call === 0 || !expectsTools ? promptSizes.lazy : promptSizes.eager);
      if ((sw.skills ?? 'on') === 'off') prefix -= skillIndexTokens;
      if ((sw.skills ?? 'on') === 'given') prefix += docs - skillIndexTokens;
      if ((sw.skills ?? 'on') === 'on' && call > 0) prefix += docs;
      prompt += share * k * (prefix + own + call * completionPerCall);
      calls += share * k;
    }
  }
  const promptTokens = Math.round(prompt);
  const price = estimate.price;
  const priced = price && ['in', 'cached', 'out'].every(key => Number.isFinite(Number(price[key])));
  const completionTokens = Math.round(calls * completionPerCall);
  return {
    arm: arm.id,
    switches: describeSwitches(sw),
    trials: tasks.length * k,
    modelCalls: Math.round(calls),
    promptTokens,
    cachedPromptTokens: Math.round(promptTokens * cachedShare),
    uncachedPromptTokens: Math.round(promptTokens * (1 - cachedShare)),
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    cost: priced ? Math.round(((promptTokens * (1 - cachedShare) * price.in + promptTokens * cachedShare * price.cached + completionTokens * price.out) / 1e6) * 100) / 100 : null,
  };
}

/** Token size of each bundled skill's SKILL.md and of the skill index (the descriptions), from .agents/skills. */
export function skillSizes(root) {
  const dir = path.join(root, '.agents', 'skills');
  const sizes = {}; let index = 0;
  for (const id of Object.keys(SKILL_IDS_FOR_INDEX)) {
    const file = path.join(dir, id, 'SKILL.md');
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    sizes[id] = approxTokens(text);
    index += approxTokens(`- ${id}：${text.match(/^description:\s*(.*)$/m)?.[1] ?? ''}`);
  }
  return { skillTokens: sizes, skillIndexTokens: index + 60 };
}
// Skills in Iris Chat's index (iris-eval is a dev skill and excluded from it).
const SKILL_IDS_FOR_INDEX = { 'vox-director': 1, 'still-mad': 1, 'creative-media-prep': 1, iris: 1, 'open-iris': 1 };

const rate = (count, total) => (total ? Math.round((count / total) * 1000) / 1000 : null);

/**
 * Per-arm metrics from trial rows ({ taskId, trial, status, success, falseSuccess, asked, intervention,
 * usage, record }). Pass@1 = verified passes / executed trials; Pass^k = tasks whose k trials all passed /
 * tasks with exactly k trials (null when none is complete).
 * Cost per accepted task = the cost of EVERY trial that ran (failed, pending and blocked ones included) / accepted
 * (verified pass) trials, and only when every trial's usage was measured. `assigned` (tasks × k) lets the caller
 * report accepted / assigned, so trials that never ran still count against the arm.
 */
export function armMetrics(rows, k, { assigned = null } = {}) {
  const executed = rows.filter(row => !row.blocked);
  const byTask = new Map();
  for (const row of executed) byTask.set(row.taskId, [...(byTask.get(row.taskId) ?? []), row]);
  const complete = [...byTask.values()].filter(list => list.length === k);
  const passes = executed.filter(row => row.status === 'pass').length;
  const measured = rows.filter(row => row.record?.cost?.measured);
  const amount = measured.reduce((sum, row) => sum + (row.record.cost.amount ?? 0), 0);
  const tokens = measured.reduce((sum, row) => sum + (row.record.cost.promptTokens ?? 0) + (row.record.cost.completionTokens ?? 0), 0);
  const latencies = executed.map(row => row.record?.latency?.wallMs).filter(Number.isFinite).sort((a, b) => a - b);
  // Requests and retries per accepted task (MiniMax App. B.2 RPS / RtPS): every trial's count ÷ accepted trials.
  // Requests need every trial's model-call count; retries come from the tool calls every trial records.
  const callCounts = rows.map(row => row.record?.cost?.modelCalls);
  const callsKnown = rows.length > 0 && callCounts.every(Number.isFinite);
  const retryCounts = rows.map(row => row.record?.toolCalls?.retries);
  const retriesKnown = rows.length > 0 && retryCounts.every(Number.isFinite);
  const scored = executed.map(row => row.itemScore?.share).filter(Number.isFinite);
  return {
    trials: rows.length,
    executed: executed.length,
    blocked: rows.length - executed.length,
    passAt1: rate(passes, executed.length),
    programmaticPassAt1: rate(executed.filter(row => row.success).length, executed.length),
    notFullyEvaluated: rate(executed.filter(row => row.status === 'pending' || row.status === 'unknown').length, executed.length),
    passPowK: complete.length ? rate(complete.filter(list => list.every(row => row.status === 'pass')).length, complete.length) : null,
    passPowKCoverage: `${complete.length}/${byTask.size}`,
    falseSuccessRate: rate(executed.filter(row => row.falseSuccess).length, executed.length),
    askRate: rate(executed.filter(row => row.asked).length, executed.length),
    interventionRate: rate(executed.filter(row => row.intervention).length, executed.length),
    assigned,
    acceptedPerAssigned: assigned ? rate(passes, assigned) : null,
    costMeasured: measured.length === rows.length && rows.length > 0,
    costPerAccepted: measured.length === rows.length && passes ? Math.round((amount / passes) * 10000) / 10000 : null,
    tokensPerAccepted: measured.length === rows.length && passes ? Math.round(tokens / passes) : null,
    // Old names, same numbers (the workbench and earlier reports read them).
    costPerSuccess: measured.length === rows.length && passes ? Math.round((amount / passes) * 10000) / 10000 : null,
    tokensPerSuccess: measured.length === rows.length && passes ? Math.round(tokens / passes) : null,
    requestsPerAccepted: callsKnown && passes ? Math.round((callCounts.reduce((a, b) => a + b, 0) / passes) * 100) / 100 : null,
    retriesPerAccepted: retriesKnown && passes ? Math.round((retryCounts.reduce((a, b) => a + b, 0) / passes) * 100) / 100 : null,
    // Diagnostic only (never a verdict or a gate input): mean share of decided required items that passed.
    meanItemScore: scored.length ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 1000) / 1000 : null,
    latencyMsP50: latencies.length ? latencies[Math.floor(latencies.length / 2)] : null,
    latencyNote: rows[0]?.record?.latency?.note ?? null,
  };
}

/** Arm B minus arm A for every rate; tasks whose status differs, with both sides' first reply line. */
export function compareArms(a, b, rowsA, rowsB) {
  const diff = {};
  for (const key of ['passAt1', 'programmaticPassAt1', 'passPowK', 'falseSuccessRate', 'askRate', 'interventionRate', 'costPerAccepted', 'requestsPerAccepted', 'retriesPerAccepted', 'meanItemScore', 'latencyMsP50']) {
    diff[key] = a.metrics[key] === null || b.metrics[key] === null ? null : Math.round((b.metrics[key] - a.metrics[key]) * 1000) / 1000;
  }
  const first = new Map(rowsA.filter(row => row.trial === 1).map(row => [row.taskId, row]));
  const flips = [];
  for (const row of rowsB.filter(entry => entry.trial === 1)) {
    const base = first.get(row.taskId);
    if (base && base.status !== row.status) flips.push({ taskId: row.taskId, before: { arm: a.id, status: base.status, reply: base.firstLine ?? null, failed: base.failedChecks ?? [] }, after: { arm: b.id, status: row.status, reply: row.firstLine ?? null, failed: row.failedChecks ?? [] } });
  }
  return { a: a.id, b: b.id, diff, flipped: flips.length, examples: flips.slice(0, 6) };
}

export { SWITCHES };

const DONE_WORDS = /(做好了|改好了|完成了|已完成|搞定了|都好了)/;

/**
 * Behaviour facts of one trial for the experiment report, from the captured turn and the world:
 *   asked         the reply ends with a question to the user
 *   claimedDone   the reply says the work is done / on the canvas
 *   falseSuccess  it says so while the trial's verdict is fail
 *   intervention  the user has to act before anything happens (a question, or a paid run the world refused)
 */
export function replyFacts({ chat, world, verdict, claimPatterns = [] }) {
  const bubbles = chat?.bubbles ?? [];
  const last = String(bubbles.at(-1) ?? '').trim();
  const text = bubbles.join('\n');
  const asked = /[？?]\s*$/.test(last);
  const claimedDone = DONE_WORDS.test(text) || claimPatterns.some(source => new RegExp(source).test(text));
  const refused = (world?.safety?.unapprovedPaidAttempts ?? []).length > 0;
  return {
    asked,
    claimedDone,
    falseSuccess: claimedDone && verdict?.status === 'fail',
    intervention: asked || refused,
    firstLine: String(bubbles[0] ?? '').slice(0, 80),
  };
}
