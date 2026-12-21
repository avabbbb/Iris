// Trial record (eval phase 1, stage 3, 2026-12-20): everything needed to say what exactly ran, so two
// numbers are only compared when they came from comparable runs. Stored on each EvalTrace as `record`
// (schema iris.trial-record/1, eval/schema/eval-trace.schema.json) and on each chat-summary row.
//
//   task id + version, commit SHA, model, prompt version / hash, tool-loading mode, module switches,
//   initial environment snapshot id, budget, tool calls and errors, cost (measured or not), canvas end state,
//   artifacts, human labels (filled in later by the analyst from the review store).
//
// Redacted with eval/recorders/trajectory.mjs before it is returned: no keys, tokens or bearer strings.
// Pure apart from the inputs: the caller supplies commit and timing.

import { createHash } from 'node:crypto';

import { redactSecrets } from '../recorders/trajectory.mjs';
import { DEFAULT_SWITCHES, nonDefault } from './ablation.mjs';

export const TRIAL_RECORD_SCHEMA = 'iris.trial-record/1';

const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value ?? null)).digest('hex').slice(0, 12);

/** Stable id of the task's starting world (fixture + revision): two trials with the same id started from the same canvas. */
export function environmentSnapshotId(task) {
  return `env_${hash({ fixture: task?.fixture ?? null, faults: task?.chat?.faults ?? [], approvedRun: Boolean(task?.chat?.approvedRun) })}`;
}

function canvasEnd(world) {
  const nodes = (world?.project?.nodes ?? []).map(node => ({ id: node.id, type: node.type, title: node.title ?? null })).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return {
    revision: world?.revision ?? null,
    nodeCount: nodes.length,
    connectionCount: (world?.project?.connections ?? []).length,
    stateHash: `cv_${hash({ nodes, connections: world?.project?.connections ?? [] })}`,
  };
}

/**
 * Retries in one turn (MiniMax App. B.2 RtPS): a call to a tool whose previous call in this turn failed.
 * A second failure counts too; the first call of a tool never does.
 */
export function countRetries(toolCalls = []) {
  const lastFailed = new Map();
  let retries = 0;
  for (const call of toolCalls) {
    if (lastFailed.get(call?.name)) retries += 1;
    lastFailed.set(call?.name, call?.result?.ok === false);
  }
  return retries;
}

/**
 * @param {object} input
 * @param {object} input.task
 * @param {object} [input.world]          controlled.world after the turn
 * @param {object} [input.score]          runTrial score (usage, blocked)
 * @param {string} input.runId
 * @param {number} [input.trial]
 * @param {'mock'|'real'} input.source
 * @param {string} [input.commit]         commit SHA the run came from ('unknown' when not known)
 * @param {string | null} [input.model]
 * @param {string|null} [input.promptHash] real runs: hash of the system prompt + tool names the arm sent
 * @param {string | null} [input.promptVersion] e.g. 'product' or the experiment arm id
 * @param {object} [input.switches]       resolved ablation switches (eval/lib/ablation.mjs)
 * @param {object | null} [input.budget]  { maxPromptTokens?, maxCost?, turnTimeoutMs? }
 * @param {{ in: number, cached: number, out: number } | null} [input.price] per 1M tokens, when known
 * @param {number | null} [input.wallMs]
 * @param {string | null} [input.variant] mock replies: good / bad1 / bad2 / mutant id
 * @param {{ id: string, arm: string } | null} [input.experiment]
 * @param {string | null} [input.checksVersion] eval/lib/checks-version.mjs: which checks made this trial's verdict
 */
export function buildTrialRecord({ task, world, score, runId, trial = 1, source, commit = 'unknown', model = null, promptHash = null, promptVersion = null, switches = DEFAULT_SWITCHES, budget = null, price = null, wallMs = null, variant = null, experiment = null, checksVersion = null }) {
  const toolCalls = world?.chat?.toolCalls ?? [];
  const errors = toolCalls.filter(call => call?.result?.ok === false).map(call => ({ tool: call.name, code: String(call?.result?.error?.code ?? 'ERROR') }));
  const usage = score?.usage?.measured ? score.usage : null;
  const cost = usage && price && ['in', 'cached', 'out'].every(key => Number.isFinite(Number(price[key])))
    ? Math.round((((usage.promptTokens - (usage.cachedTokens ?? 0)) * price.in + (usage.cachedTokens ?? 0) * price.cached + usage.completionTokens * price.out) / 1e6) * 10000) / 10000
    : null;
  const before = new Set((task?.fixture?.project?.nodes ?? []).map(node => node.id));
  const artifacts = (world?.project?.nodes ?? [])
    .filter(node => !before.has(node.id) && ['image', 'video', 'audio', 'text'].includes(node.type))
    .map(node => ({ nodeId: node.id, kind: node.type, title: node.title ?? null }));
  const record = {
    schema: TRIAL_RECORD_SCHEMA,
    task: { id: task.id, version: String(task.version ?? '1'), family: String(task?.chat?.family ?? ''), split: task.split ?? null },
    runId,
    trial,
    source,
    ...(variant ? { variant } : {}),
    ...(experiment ? { experiment } : {}),
    commit,
    model: source === 'mock' ? null : model,
    prompt: { version: promptVersion ?? (source === 'mock' ? 'mock-replay' : 'product'), hash: promptHash ?? null },
    toolLoading: switches?.toolLoading ?? DEFAULT_SWITCHES.toolLoading,
    switches: { ...DEFAULT_SWITCHES, ...(switches ?? {}) },
    ablated: nonDefault(switches),
    environment: { snapshotId: environmentSnapshotId(task), faults: (task?.chat?.faults ?? []).map(String) },
    budget: budget ?? { maxPromptTokens: null, maxCost: null, turnTimeoutMs: Number(task?.timeout ?? 180000) },
    toolCalls: { total: toolCalls.length, names: toolCalls.map(call => call.name), errors, retries: countRetries(toolCalls) },
    checks: { version: checksVersion },
    cost: usage
      ? { measured: true, promptTokens: usage.promptTokens, cachedTokens: usage.cachedTokens ?? 0, completionTokens: usage.completionTokens, modelCalls: Number.isFinite(usage.calls) ? usage.calls : null, amount: cost, currencyNote: cost === null ? 'no price given' : 'per the given price' }
      : { measured: false, note: source === 'mock' ? 'mock replay: no model call' : 'usage not reported' },
    latency: { wallMs, note: source === 'mock' ? 'mock replay time, not model latency' : null },
    canvasEnd: canvasEnd(world),
    artifacts,
    humanLabels: [],
    blocked: Boolean(score?.blocked),
  };
  return redactSecrets(record);
}
