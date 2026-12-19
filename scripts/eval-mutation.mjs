#!/usr/bin/env node
// Mutation testing of the chat evaluator (eval phase 1). Zero model calls; regression set only.
//
//   npm run eval:mutation                  every applicable single-fault mutant of every committed good reply
//   npm run eval:mutation -- --family s40  one family; --task ID one task; --out FILE (default eval/review-data/mutation.json)
//
// Each mutant (eval/mutation/mutants.mjs) is replayed once through the chat-mock runner and graded three ways:
//   before   the checks as they were before phase 1, and a pass of the code checks counted as a pass
//            (judge items ignored) — this is how the old pass@1 read it;
//   stage1   + verdict states and the core-intent check (pending ≠ pass);
//   current  + the checks added in stage 2 (claim vs end state, duplicate paid submit, reference consistency,
//            deliverable count).
// Result per mutant: caught (task fails), pending (left to a judge / human: 未完成评测), missed (still passes).
// Mutants measure whether the evaluator CAN notice a fault shape, not how often Iris makes it.
// The holdout is never mutated here: anything used for analysis becomes dev data.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadTasks } from '../eval/lib/loader.mjs';
import { runTrial } from '../eval/lib/engine.mjs';
import { createChatMockRunner, loadChatMocks } from '../eval/runners/chat.mjs';
import { explainChatPredicates } from '../eval/graders/chat.mjs';
import { CORE_INTENT_KEY } from '../eval/lib/core-intent.mjs';
import { STAGE2_CHECK_TYPES, isDerivedKey } from '../eval/lib/derived-checks.mjs';
import { taskVerdict } from '../eval/lib/verdict.mjs';
import { MUTANT_TYPES, detectionOf, mutantsFor } from '../eval/mutation/mutants.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, token, index, all) => {
  if (token.startsWith('--')) pairs.push([token.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']);
  return pairs;
}, []));

let tasks = (await loadTasks(path.join(root, 'eval'), { suite: 'chat' })).filter(task => task.split !== 'holdout');
if (args.family) tasks = tasks.filter(task => String(task.chat?.family ?? '').toLowerCase() === String(args.family).toLowerCase());
if (args.task) tasks = tasks.filter(task => task.id === args.task);
const mocks = loadChatMocks();
const runDir = path.join(root, 'eval', 'results', `mutation-${Date.now()}`);

const isStage2 = name => isDerivedKey(name) || STAGE2_CHECK_TYPES.includes(name.split('#')[0]);
const SETS = {
  before: name => name !== CORE_INTENT_KEY && !isStage2(name),
  stage1: name => !isStage2(name),
  current: () => true,
};

function gradeSubset(task, score, detail, keep, mode) {
  const predicates = Object.fromEntries(Object.entries(task.expected.predicates).filter(([name]) => keep(name)));
  const sub = {
    ...score,
    predicates: { passed: score.predicates.passed.filter(keep), failed: score.predicates.failed.filter(entry => keep(entry.name)) },
  };
  sub.success = !score.blocked && !score.error && sub.predicates.failed.length === 0;
  if (mode === 'before') return sub.success ? 'missed' : 'caught';
  const taskView = { ...task, expected: { ...task.expected, predicates }, chat: mode === 'stage1' || mode === 'current' ? task.chat : { ...task.chat, coreIntent: undefined } };
  return detectionOf(taskVerdict({ task: taskView, score: sub, detail }));
}

const rows = [];
for (const task of tasks) {
  const good = mocks.get(task.id)?.good;
  if (!good) continue;
  for (const mutant of mutantsFor(task, good)) {
    const { score, worldNormalized } = await runTrial(task, {
      runnerName: 'chat-mock', runDir, metadata: { phase: 'mutation', mutant: mutant.type }, trialIndex: 1, repeats: 1,
      runnerFactory: (controlled, options) => createChatMockRunner(controlled, { ...options, record: mutant.record }),
    });
    const detail = explainChatPredicates(worldNormalized, task.expected.predicates);
    const failed = score.predicates.failed.map(entry => ({ name: entry.name, detail: detail[entry.name]?.detail ?? entry.reason ?? null }));
    rows.push({
      taskId: task.id, family: task.chat?.family, type: mutant.type, layer: mutant.layer, note: mutant.note,
      before: gradeSubset(task, score, detail, SETS.before, 'before'),
      stage1: gradeSubset(task, score, detail, SETS.stage1, 'stage1'),
      current: gradeSubset(task, score, detail, SETS.current, 'current'),
      caughtBy: failed,
    });
  }
}

const count = (list, key, value) => list.filter(row => row[key] === value).length;
const matrix = MUTANT_TYPES.map(type => {
  const list = rows.filter(row => row.type === type.id);
  const layers = list.reduce((acc, row) => ({ ...acc, [row.layer]: (acc[row.layer] ?? 0) + 1 }), {});
  const caughtBy = {};
  for (const row of list) for (const entry of row.caughtBy) { const key = entry.name.split('#')[0]; caughtBy[key] = (caughtBy[key] ?? 0) + 1; }
  const example = list.find(row => row.current === 'caught') ?? list[0];
  return {
    type: type.id, name: type.name, applicable: list.length, expectedLayer: layers,
    before: { caught: count(list, 'before', 'caught'), pending: count(list, 'before', 'pending'), missed: count(list, 'before', 'missed') },
    stage1: { caught: count(list, 'stage1', 'caught'), pending: count(list, 'stage1', 'pending'), missed: count(list, 'stage1', 'missed') },
    current: { caught: count(list, 'current', 'caught'), pending: count(list, 'current', 'pending'), missed: count(list, 'current', 'missed') },
    caughtByChecks: Object.fromEntries(Object.entries(caughtBy).sort((a, b) => b[1] - a[1]).slice(0, 4)),
    example: example ? { taskId: example.taskId, note: example.note, evidence: example.caughtBy.slice(0, 2) } : null,
  };
}).filter(row => row.applicable > 0);

const out = {
  generatedAt: new Date().toISOString(),
  note: 'Mutants measure detectability of known fault shapes on committed good replies (mock), not how often Iris makes these mistakes.',
  tasks: tasks.length,
  mutants: rows.length,
  matrix,
  rows,
};
const file = args.out ? path.resolve(String(args.out)) : path.join(root, 'eval', 'review-data', 'mutation.json');
mkdirSync(path.dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(out, null, 2) + '\n');

const pad = (text, width) => String(text) + ' '.repeat(Math.max(0, width - [...String(text)].length * 2 + String(text).replace(/[^\x00-\xff]/g, '').length));
console.log(`mutants: ${rows.length} over ${tasks.length} tasks (caught / pending / missed)\n`);
console.log(`${pad('mutant', 34)}${pad('n', 6)}${pad('should', 22)}${pad('before', 14)}${pad('stage1', 14)}current`);
for (const row of matrix) {
  const fmt = cell => `${cell.caught}/${cell.pending}/${cell.missed}`;
  console.log(`${pad(row.name, 34)}${pad(row.applicable, 6)}${pad(Object.entries(row.expectedLayer).map(([k, v]) => `${k} ${v}`).join(', '), 22)}${pad(fmt(row.before), 14)}${pad(fmt(row.stage1), 14)}${fmt(row.current)}`);
}
console.log(`\ndetails: ${path.relative(root, file)}`);
