#!/usr/bin/env node
// Eval coverage: how much of what the chat tasks require has actually been checked. Zero model calls.
//
//   npm run eval:coverage                         regression set, committed good replies (mock)
//   npm run eval:coverage -- --holdout DIR        a holdout mounted by path (never committed)
//   npm run eval:coverage -- --judge-results F    count judge / human results ({ taskId, itemId, status }) as checked
//
// Prints and writes eval/review-data/coverage.json (gitignored; the workbench's 进度 / 分析 views read it):
//   tasks, programmatic pass (every graded check passed, judge items ignored — the old pass@1),
//   verified pass (every REQUIRED item passed), tasks with pending items, pending items, real runs.
// Real runs are counted from the review store (traces with source "real"); mock replays never count.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadTasks } from '../eval/lib/loader.mjs';
import { runTrial } from '../eval/lib/engine.mjs';
import { createChatMockRunner } from '../eval/runners/chat.mjs';
import { explainChatPredicates } from '../eval/graders/chat.mjs';
import { coverageSummary, indexJudgeResults, taskVerdict } from '../eval/lib/verdict.mjs';
import { createReviewStore } from '../eval/review/store.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, token, index, all) => {
  if (token.startsWith('--')) pairs.push([token.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']);
  return pairs;
}, []));
const holdoutDir = args.holdout ? path.resolve(String(args.holdout)) : null;
let tasks = await loadTasks(path.join(root, 'eval'), { suite: 'chat', holdoutDir });
tasks = tasks.filter(task => (holdoutDir ? task.split === 'holdout' : task.split !== 'holdout'));
const judgeResults = args['judge-results'] ? indexJudgeResults(readFileSync(path.resolve(String(args['judge-results'])), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))) : null;
const mocksDir = holdoutDir ? path.join(holdoutDir, 'replies') : undefined;
const runDir = path.join(root, 'eval', 'results', `coverage-${Date.now()}`);
const rows = [];
for (const task of tasks) {
  const { score, worldNormalized } = await runTrial(task, {
    runnerName: 'chat-mock', runDir, metadata: { phase: 'coverage' }, trialIndex: 1, repeats: 1,
    runnerFactory: (controlled, options) => createChatMockRunner(controlled, { ...options, variant: 'good', mocksDir }),
  });
  const verdict = taskVerdict({ task, score, detail: explainChatPredicates(worldNormalized, task.expected.predicates), judgeResults });
  rows.push({ taskId: task.id, family: task.chat?.family, source: 'mock', coreIntent: task.chat?.coreIntent?.method ?? null, verdict });
}
const store = createReviewStore({ dir: args.dir ? path.resolve(String(args.dir)) : undefined });
let realRuns = 0;
try {
  realRuns = (await store.listTraces()).filter(entry => entry.source === 'real').length;
} catch { /* no store yet: 0 real runs */ }
const coverage = { ...coverageSummary(rows), realRuns, set: holdoutDir ? 'holdout' : 'regression', replies: 'committed good replies (mock)', checkedAt: new Date().toISOString() };
const byFamily = {};
for (const row of rows) {
  const entry = byFamily[row.family] ??= { tasks: 0, programmaticPass: 0, verifiedPass: 0, pendingItems: 0, coreIntent: row.coreIntent };
  entry.tasks += 1;
  if (row.verdict.programmatic) entry.programmaticPass += 1;
  if (row.verdict.status === 'pass') entry.verifiedPass += 1;
  entry.pendingItems += row.verdict.counts.pending;
}
const out = { coverage, byFamily };
if (!holdoutDir) {
  const dir = path.join(root, 'eval', 'review-data');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'coverage.json'), JSON.stringify(out, null, 2) + '\n');
}
console.log(JSON.stringify(args.families ? out : { coverage }, null, 2));
