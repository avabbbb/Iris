// Verdict states for one chat trial (eval phase 1, 2026-12-20).
//
// Every item a task requires gets one status, and so does the task:
//
//   pass     the item was checked and holds
//   fail     the item was checked and does not hold
//   unknown  it was checked but could not be decided (a judge / human said 无法判断, or the check is unknown)
//   blocked  the trial never ran (runner blocked, external failure)
//   pending  nobody has checked it yet (judge item with no judge result, core intent that only a judge / human can decide)
//
// A task PASSES only when every required item passes. Any required fail -> fail. Otherwise any required
// pending or unknown item -> the task is 「未完成评测」 (status `pending` or `unknown`), never a pass.
// The old programmatic pass (every predicate the engine graded passed, judge items ignored) is kept as a
// separate number, `programmatic`, so nobody mistakes it for the real verdict.
//
// `itemScore` (2026-12-21, after MiniMax Code App. B.2, which keeps a partial score q next to binary acceptance
// z = 1[q = 1]): passed / decided required items. It is a DIAGNOSTIC only — how far a failed trial got — and never a
// verdict, a pass rate or a gate input. Pending, unknown and blocked items are not in its denominator; `decided`
// says how many items it rests on.
//
// Pure: no filesystem, no clock, no network.

import { CORE_INTENT_KEY } from './core-intent.mjs';

export const ITEM_STATUSES = ['pass', 'fail', 'unknown', 'blocked', 'pending'];
export const TASK_STATUS_LABEL = { pass: '通过', fail: '不通过', pending: '未完成评测', unknown: '未完成评测', blocked: '受阻' };

/** One judge / human result: { taskId, itemId, status: pass|fail|unknown } (itemId = judge item id or 'core-intent'). */
function resultFor(judgeResults, taskId, itemId) {
  if (!judgeResults) return null;
  const hit = judgeResults instanceof Map ? judgeResults.get(`${taskId}\u0000${itemId}`) : judgeResults.find?.(row => row.taskId === taskId && row.itemId === itemId);
  const status = hit?.status ?? hit;
  return ITEM_STATUSES.includes(status) && status !== 'blocked' && status !== 'pending' ? status : null;
}

/** Map<'taskId\0itemId', status> from an array of judge / human results. */
export function indexJudgeResults(rows = []) {
  const map = new Map();
  for (const row of rows) if (row?.taskId && row?.itemId) map.set(`${row.taskId}\u0000${row.itemId}`, row.status);
  return map;
}

/**
 * @param {object} input
 * @param {object} input.task
 * @param {object} input.score   runTrial score (predicates.passed / predicates.failed, blocked, success)
 * @param {object} [input.detail] explainChatPredicates output (for item details)
 * @param {Map|Array} [input.judgeResults] judge / human results by task + item id
 * @returns {{ status, label, programmatic, items, counts, itemScore }}
 */
export function taskVerdict({ task, score, detail = {}, judgeResults = null }) {
  const blocked = Boolean(score?.blocked);
  const ruleDescs = task?.chat?.ruleDescs ?? {};
  const passed = new Set(score?.predicates?.passed ?? []);
  const failed = new Map((score?.predicates?.failed ?? []).map(entry => [entry.name, entry]));
  const items = [];
  const names = [...new Set([...Object.keys(task?.expected?.predicates ?? {}), ...passed, ...failed.keys()])];
  for (const name of names) {
    const miss = failed.get(name);
    const status = blocked ? 'blocked' : passed.has(name) ? 'pass' : miss ? (miss.reason === 'unknown-predicate' ? 'unknown' : 'fail') : 'pending';
    items.push({
      id: name,
      kind: 'code',
      required: true,
      status,
      ...(name === CORE_INTENT_KEY ? { coreIntent: true } : {}),
      label: String(ruleDescs[name] ?? name),
      ...(detail[name]?.detail && status !== 'pass' ? { detail: String(detail[name].detail) } : {}),
    });
  }
  const intent = task?.chat?.coreIntent;
  if (intent && intent.method !== 'code') {
    const status = blocked ? 'blocked' : resultFor(judgeResults, task.id, 'core-intent') ?? 'pending';
    items.push({ id: 'core-intent', kind: intent.method === 'human' ? 'human' : 'judge', required: true, coreIntent: true, status, label: `核心意图：${intent.text}`, ...(intent.why ? { detail: String(intent.why) } : {}) });
  }
  for (const item of task?.chat?.judgeItems ?? []) {
    const id = String(item.id ?? item.item);
    const status = blocked ? 'blocked' : resultFor(judgeResults, task.id, id) ?? 'pending';
    items.push({ id: `judge:${id}`, kind: 'judge', required: item.required !== false, status, label: String(item.desc ?? item.item), ...(item.item ? { rubricItem: String(item.item) } : {}) });
  }
  const required = items.filter(item => item.required);
  const has = status => required.some(item => item.status === status);
  const status = blocked ? 'blocked' : has('fail') ? 'fail' : has('pending') ? 'pending' : has('unknown') ? 'unknown' : 'pass';
  const counts = Object.fromEntries(ITEM_STATUSES.map(key => [key, required.filter(item => item.status === key).length]));
  const decided = counts.pass + counts.fail;
  const itemScore = blocked || !decided ? null : { passed: counts.pass, decided, share: Math.round((counts.pass / decided) * 1000) / 1000 };
  return { status, label: TASK_STATUS_LABEL[status], programmatic: blocked ? null : Boolean(score?.success), items, counts, itemScore };
}

/**
 * Coverage across a run (one verdict per executed trial): how much of what the tasks require has actually
 * been checked. `realRuns` counts trials that came from a real model (mock replays prove the harness only).
 */
export function coverageSummary(rows) {
  const executed = rows.filter(row => row.verdict?.status !== 'blocked');
  const pendingItems = executed.reduce((n, row) => n + (row.verdict?.counts?.pending ?? 0), 0);
  const unknownItems = executed.reduce((n, row) => n + (row.verdict?.counts?.unknown ?? 0), 0);
  const statusCounts = Object.fromEntries(['pass', 'fail', 'pending', 'unknown', 'blocked'].map(key => [key, rows.filter(row => row.verdict?.status === key).length]));
  const coreCode = executed.filter(row => (row.coreIntent ?? (row.verdict?.items?.some(item => item.coreIntent && item.kind === 'code') ? 'code' : null)) === 'code').length;
  return {
    tasks: new Set(rows.map(row => row.taskId)).size,
    trials: rows.length,
    executedTrials: executed.length,
    programmaticPass: executed.filter(row => row.verdict?.programmatic).length,
    verifiedPass: statusCounts.pass,
    tasksWithPending: new Set(executed.filter(row => (row.verdict?.counts?.pending ?? 0) > 0).map(row => row.taskId)).size,
    pendingItems,
    unknownItems,
    notFullyEvaluated: statusCounts.pending + statusCounts.unknown,
    coreIntent: { code: coreCode, judgeOrHuman: executed.length - coreCode },
    realRuns: rows.filter(row => row.source === 'real').length,
    statusCounts,
  };
}
