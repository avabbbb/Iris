#!/usr/bin/env node
// Re-judge archived chat trials with the current checks (no model call). See eval/lib/rejudge.mjs.
//
//   npm run eval:rejudge -- [--archive DIR]   default eval/review-data/archive (written by eval-chat --archive and
//                                              eval-experiment run --mock)
//
// Prints the current checks version, how many archived trials were re-judged, and every trial whose verdict or item
// verdicts changed. Writes eval/review-data/rejudge/<version>.json; the archive itself is never modified, so the
// verdicts the trials had when they ran stay on record.
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadTasks } from '../eval/lib/loader.mjs';
import { checksVersion } from '../eval/lib/checks-version.mjs';
import { rejudge } from '../eval/lib/rejudge.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, token, index, all) => {
  if (token.startsWith('--')) pairs.push([token.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']);
  return pairs;
}, []));
const archiveDir = path.resolve(String(args.archive ?? path.join(root, 'eval', 'review-data', 'archive')));
if (!existsSync(archiveDir)) { console.log(`no archive at ${path.relative(root, archiveDir)}: run eval-chat with --archive or eval-experiment run --mock first`); process.exit(0); }

const files = [];
const walk = dir => { for (const name of readdirSync(dir)) { const full = path.join(dir, name); if (statSync(full).isDirectory()) walk(full); else if (name.endsWith('.jsonl')) files.push(full); } };
walk(archiveDir);
const rows = files.flatMap(file => readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)));
const tasks = await loadTasks(path.join(root, 'eval'), { suite: 'chat' });
const version = checksVersion();
const result = rejudge(rows, new Map(tasks.map(task => [task.id, task])), version);
const outDir = path.join(root, 'eval', 'review-data', 'rejudge');
mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `${version}.json`);
writeFileSync(out, JSON.stringify({ ...result, archive: path.relative(root, archiveDir), files: files.length, generatedAt: new Date().toISOString() }, null, 2) + '\n');
const versions = [...new Set(rows.map(row => row.checksVersion))];
console.log(`checks ${version} · ${rows.length} archived trials from ${files.length} files (made by ${versions.join(', ') || '—'})`);
console.log(`re-judged ${result.checked} · ${result.sameVersion} already made by these checks · skipped ${result.skipped.length}`);
console.log(`verdict changed: ${result.changed.filter(entry => entry.before !== entry.after).length} · item verdicts changed: ${result.changed.length}`);
for (const entry of result.changed.slice(0, 20)) console.log(`  ${entry.taskId} #${entry.trial}${entry.arm ? ` (${entry.arm})` : ''}: ${entry.before} → ${entry.after}${entry.itemChanges.length ? ` · ${entry.itemChanges.map(change => `${change.id} ${change.before}→${change.after}`).join(', ')}` : ''}`);
console.log(`→ ${path.relative(root, out)} (the archive is unchanged)`);
