#!/usr/bin/env node
// Core intent (eval/lib/core-intent.mjs) and the derived checks (eval/lib/derived-checks.mjs) for every chat
// task. Zero model calls.
//
//   node scripts/eval-core-intent.mjs                 summary: tasks by method (code / judge) per family
//   node scripts/eval-core-intent.mjs --check         fail when a task's chat.coreIntent is missing or differs from its rule
//   node scripts/eval-core-intent.mjs --write         (re)write chat.coreIntent, chat.core_intent#core-intent and the #derived- checks into the task files
//
// Flags: --dir DIR (task files; default eval/tasks/chat), --rules FILE (extra family rules, ESM exporting
// `CORE_INTENT_RULES`; used for a holdout kept outside the repo, never committed).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { applyCoreIntent, deriveCoreIntent } from '../eval/lib/core-intent.mjs';
import { deriveChecks } from '../eval/lib/derived-checks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, token, index, all) => {
  if (token.startsWith('--')) pairs.push([token.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']);
  return pairs;
}, []));
const dir = path.resolve(String(args.dir ?? path.join(root, 'eval', 'tasks', 'chat')));
const extraRules = args.rules ? (await import(pathToFileURL(path.resolve(String(args.rules))).href)).CORE_INTENT_RULES ?? {} : {};

/** Task files are `{"suite":…,"tasks":[` + one task per line + `]}`; keep that shape so diffs stay per task. */
function writeTaskFile(file, doc) {
  const { tasks, ...head } = doc;
  const opening = JSON.stringify(head).replace(/\}$/, ',"tasks":[');
  writeFileSync(file, `${opening}\n${tasks.map(task => JSON.stringify(task)).join(',\n')}\n]}\n`);
}

const files = readdirSync(dir).filter(name => name.endsWith('.json')).sort();
const byFamily = {};
const problems = [];
let changed = 0;
for (const name of files) {
  const file = path.join(dir, name);
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(doc.tasks)) continue;
  const next = doc.tasks.map(task => {
    if (task.suite !== 'chat') return task;
    const intent = deriveCoreIntent(task, extraRules);
    const family = String(task.chat?.family ?? '?');
    byFamily[family] ??= { code: 0, judge: 0, noRule: 0 };
    byFamily[family][intent.method] += 1;
    if (intent.derivedFrom === 'no family rule') byFamily[family].noRule += 1;
    const updated = applyCoreIntent(task, intent, deriveChecks(task));
    if (JSON.stringify(updated) !== JSON.stringify(task)) {
      changed += 1;
      if (args.check) problems.push(`${task.id}: chat.coreIntent missing or out of date (run --write)`);
    }
    return updated;
  });
  if (args.write) writeTaskFile(file, { ...doc, tasks: next });
}
const totals = Object.values(byFamily).reduce((acc, row) => ({ code: acc.code + row.code, judge: acc.judge + row.judge, noRule: acc.noRule + row.noRule }), { code: 0, judge: 0, noRule: 0 });
console.log(JSON.stringify({ dir: path.relative(root, dir) || dir, tasks: totals.code + totals.judge, ...totals, changed, ...(args.write ? { written: true } : {}), byFamily }, null, 2));
if (args.check && problems.length) {
  console.error(problems.slice(0, 20).join('\n'));
  process.exitCode = 1;
}
