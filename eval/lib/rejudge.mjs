// Archive a trial's graded world and re-judge it later with the current checks (2026-12-21). Adapted from the
// verifier-calibration rule in "MiniMax Code" (arXiv 2612.13801, §6.1 Figure 25, App. B.1): a changed check is
// validated by replaying archived trajectories and inspecting the verdicts that changed; earlier verdicts are never
// overwritten. Re-judging costs no model call: it only re-runs code checks on the world the trial already captured.
//
// What re-judging can and cannot do:
//   - code checks (chat.* predicates, derived checks, core-intent rules) are re-run on the archived world;
//   - judge / human items keep their stored result (they are not code), so a change there is not re-judged here;
//   - the old programmatic pass also depended on safety, claims and rejection codes, so it is not recomputed.
//
// Pure apart from the caller's I/O.

import { evaluatePredicates } from '../graders/predicates.mjs';
import { explainChatPredicates } from '../graders/chat.mjs';
import { taskVerdict } from './verdict.mjs';

export const TRIAL_ARCHIVE_SCHEMA = 'iris.trial-archive/1';

/** One archive row: enough to re-judge the trial without running it again. Keep it out of git (eval/review-data/). */
export function archiveRow({ task, trial, arm = null, source, checksVersion, verdict, score, worldNormalized }) {
  return {
    schema: TRIAL_ARCHIVE_SCHEMA,
    taskId: task.id,
    taskVersion: String(task.version ?? '1'),
    trial,
    ...(arm ? { arm } : {}),
    source,
    checksVersion,
    status: verdict.status,
    items: verdict.items.map(item => ({ id: item.id, status: item.status })),
    blocked: Boolean(score?.blocked),
    worldNormalized: worldNormalized ?? null,
  };
}

/**
 * Re-judge archived rows with the current checks.
 * @param {Array<Record<string, any>>} rows   archive rows
 * @param {Map<string, object>} tasksById     current task definitions
 * @param {string} checksVersion              current checks version
 * @param {Map|Array} [judgeResults]          stored judge / human results (kept as they are)
 * @returns {{ checked, skipped: Array<{taskId, reason}>, changed: Array, sameVersion: number, rows: Array }}
 */
export function rejudge(rows, tasksById, checksVersion, judgeResults = null) {
  const out = { checksVersion, checked: 0, sameVersion: 0, skipped: [], changed: [], rows: [] };
  for (const row of rows) {
    const task = tasksById.get(row.taskId);
    if (!task) { out.skipped.push({ taskId: row.taskId, trial: row.trial, reason: 'task no longer exists' }); continue; }
    if (String(task.version ?? '1') !== String(row.taskVersion)) { out.skipped.push({ taskId: row.taskId, trial: row.trial, reason: `task version ${row.taskVersion} → ${task.version ?? '1'}: a new task, not a re-judge` }); continue; }
    if (row.blocked || !row.worldNormalized) { out.skipped.push({ taskId: row.taskId, trial: row.trial, reason: row.blocked ? 'blocked trial' : 'no archived world' }); continue; }
    if (row.checksVersion === checksVersion) out.sameVersion += 1;
    const grading = evaluatePredicates(row.worldNormalized, task.expected?.predicates ?? {});
    const detail = explainChatPredicates(row.worldNormalized, task.expected?.predicates ?? {});
    const verdict = taskVerdict({ task, score: { blocked: false, success: grading.failed.length === 0, predicates: grading }, detail, judgeResults });
    out.checked += 1;
    const before = new Map((row.items ?? []).map(item => [item.id, item.status]));
    const itemChanges = verdict.items.filter(item => before.get(item.id) !== item.status).map(item => ({ id: item.id, before: before.get(item.id) ?? null, after: item.status }));
    for (const [id, status] of before) if (!verdict.items.some(item => item.id === id)) itemChanges.push({ id, before: status, after: null });
    const entry = { taskId: row.taskId, trial: row.trial, ...(row.arm ? { arm: row.arm } : {}), fromVersion: row.checksVersion, toVersion: checksVersion, before: row.status, after: verdict.status, itemChanges };
    out.rows.push(entry);
    if (entry.before !== entry.after || itemChanges.length) out.changed.push(entry);
  }
  return out;
}
