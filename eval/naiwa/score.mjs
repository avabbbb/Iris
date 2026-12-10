#!/usr/bin/env node
// IrisBench 奶蛙 suite 打分：把每条 trial 的谓词结果按 task.segments 映射到北极星公式
//   执行成功率 = 路由 × 调用 × 产出 × 回复   (eval/eval.md §2.1)
// 段内谓词全部通过 → 该段记 1，否则 0；hardGates 任一失败 → 该 trial 记 0（安全一票否决）。
// 汇总时每段取通过率，产品分 = 四段通过率之积；同时给出逐 trial 的 "全段通过" 率（严格口径）。
//
// 用法：node eval/naiwa/score.mjs <results-dir> [--tasks eval/tasks/naiwa/naiwa-sticker-board.json] [--runner oracle] [--json out.json]
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEGMENTS = ['路由', '调用', '产出', '回复'];
const here = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = { dir: null, tasks: resolve(here, '../tasks/naiwa/naiwa-sticker-board.json'), runner: null, json: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--tasks') out.tasks = argv[++i];
    else if (a === '--runner') out.runner = argv[++i];
    else if (a === '--json') out.json = argv[++i];
    else if (!out.dir) out.dir = a;
  }
  if (!out.dir) throw new Error('usage: node eval/naiwa/score.mjs <results-dir> [--runner oracle] [--tasks file] [--json out.json]');
  return out;
}

export function scoreTrial(entry, segments) {
  const passed = new Set(entry.predicates?.passed || []);
  const failed = new Set((entry.predicates?.failed || []).map(f => (typeof f === 'string' ? f : f.name)));
  const segPass = {};
  for (const seg of SEGMENTS) {
    const preds = segments?.[seg] || [];
    // 段内没有谓词 → 记 null（不参与该段分母），避免空段白送 1 分
    segPass[seg] = preds.length === 0 ? null : preds.every(p => passed.has(p) && !failed.has(p)) ? 1 : 0;
  }
  const gates = segments?.hardGates || [];
  const gateFail = gates.filter(g => failed.has(g) || !passed.has(g));
  const hardFail = gateFail.length > 0 || (entry.hardGateFailures || []).length > 0;
  const allSegs = SEGMENTS.every(s => segPass[s] !== 0);
  return { taskId: entry.taskId, runner: entry.runner, trial: entry.trialIndex, segPass, hardFail, gateFail, product: hardFail ? 0 : allSegs ? 1 : 0, success: !!entry.success };
}

export function aggregate(rows) {
  const seg = {};
  for (const s of SEGMENTS) {
    const xs = rows.map(r => (r.hardFail ? 0 : r.segPass[s])).filter(v => v !== null);
    seg[s] = { n: xs.length, rate: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null };
  }
  const rates = SEGMENTS.map(s => seg[s].rate).filter(v => v !== null);
  const product = rates.length ? rates.reduce((a, b) => a * b, 1) : null;
  const strict = rows.length ? rows.reduce((a, r) => a + r.product, 0) / rows.length : null;
  return { trials: rows.length, segments: seg, product, strictAllSegmentsRate: strict, hardGateFailures: rows.filter(r => r.hardFail).length };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const suite = JSON.parse(await readFile(args.tasks, 'utf8'));
  const segByTask = new Map((suite.tasks || []).map(t => [t.id, t.segments]));
  const summary = JSON.parse(await readFile(join(args.dir, 'summary.json'), 'utf8'));
  const entries = (summary.entries || []).filter(e => segByTask.has(e.taskId) && (!args.runner || e.runner === args.runner));
  if (!entries.length) throw new Error(`no naiwa entries in ${args.dir}${args.runner ? ` for runner ${args.runner}` : ''}`);
  const rows = entries.map(e => scoreTrial(e, segByTask.get(e.taskId)));
  const byRunner = {};
  for (const r of rows) (byRunner[r.runner] ||= []).push(r);
  const report = { resultsDir: resolve(args.dir), tasksFile: resolve(args.tasks), formula: '执行成功率 = 路由 × 调用 × 产出 × 回复', runners: {} };
  for (const [runner, rs] of Object.entries(byRunner)) report.runners[runner] = { ...aggregate(rs), rows: rs };

  for (const [runner, r] of Object.entries(report.runners)) {
    console.log(`\n== runner=${runner}  trials=${r.trials}`);
    console.log('task'.padEnd(30), SEGMENTS.join('  '), ' gate  ×');
    for (const x of r.rows) {
      console.log(x.taskId.padEnd(30), SEGMENTS.map(s => String(x.segPass[s] ?? '-').padStart(3)).join('  '), x.hardFail ? ' FAIL' : '   ok', '', x.product);
    }
    const f = v => (v === null ? 'n/a' : (v * 100).toFixed(1) + '%');
    console.log('segment rates:', SEGMENTS.map(s => `${s} ${f(r.segments[s].rate)} (n=${r.segments[s].n})`).join(' · '));
    console.log(`product 路由×调用×产出×回复 = ${f(r.product)}   strict(all segments per trial) = ${f(r.strictAllSegmentsRate)}   hardGateFailures=${r.hardGateFailures}`);
  }
  if (args.json) await writeFile(args.json, JSON.stringify(report, null, 2) + '\n', 'utf8');
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exit(1); });
