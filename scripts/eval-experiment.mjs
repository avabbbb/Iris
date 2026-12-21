#!/usr/bin/env node
// Ablation experiments for the chat eval (eval phase 1). See eval/lib/experiment.mjs and eval/lib/ablation.mjs.
//
//   npm run eval:experiment -- plan eval/experiments/phase1-pilot.json           trials + token estimate per arm, no model call
//   npm run eval:experiment -- run eval/experiments/phase1-pilot.json --mock     replay each arm's committed mock variant (offline)
//   npm run eval:experiment -- run eval/experiments/phase1-pilot.json --real     print the per-arm eval-chat commands; with --yes and the
//                                                                                eval-chat opt-ins it runs them (PAID — needs the user's OK)
//   npm run eval:experiment -- report eval/experiments/phase1-pilot.json [--rows DIR]
//                                                                                per-arm Pass@1, Pass^k, false success, ask / intervention,
//                                                                                cost per accepted task, attention minutes, latency,
//                                                                                the quality gate per arm (eval/lib/quality-gate.mjs)
//                                                                                + arm-vs-arm diffs and examples
//
// Every run (mock or real) writes gate.lock.json next to its rows: the gate's ε as it was when the trials ran.
// The report refuses a gate verdict when the config's ε no longer matches the lock.
//
// Rows live in eval/review-data/experiments/<id>/<arm>.jsonl (gitignored). The report is written to
// eval/review-data/experiment-report.json, which the workbench's 「实验」 view reads.
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { loadTasks } from '../eval/lib/loader.mjs';
import { runTrial } from '../eval/lib/engine.mjs';
import { createChatMockRunner } from '../eval/runners/chat.mjs';
import { CLAIM_PATTERNS, explainChatPredicates } from '../eval/graders/chat.mjs';
import { taskVerdict } from '../eval/lib/verdict.mjs';
import { buildTrialRecord } from '../eval/lib/trial-record.mjs';
import { armMetrics, compareArms, estimateArm, loadExperimentConfig, replyFacts, selectTasks, skillSizes } from '../eval/lib/experiment.mjs';
import { gateLock, qualityGate } from '../eval/lib/quality-gate.mjs';
import { attentionFacts, armAttention, attentionSensitivity } from '../eval/lib/attention.mjs';
import { checksVersion } from '../eval/lib/checks-version.mjs';
import { archiveRow } from '../eval/lib/rejudge.mjs';
import { experimentLeverage } from '../eval/lib/leverage.mjs';
import { describeSwitches } from '../eval/lib/ablation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [command = 'help', configArg, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.reduce((pairs, token, index, all) => {
  if (token.startsWith('--')) pairs.push([token.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']);
  return pairs;
}, []));
if (!['plan', 'run', 'report'].includes(command) || !configArg) {
  console.log('usage: node scripts/eval-experiment.mjs plan|run|report <config.json> [--mock | --real [--yes]] [--rows DIR] [--json FILE]');
  process.exit(command === 'help' ? 0 : 2);
}
const { config, errors } = loadExperimentConfig(path.resolve(configArg));
if (errors.length) { console.error(`experiment config refused:\n  ${errors.join('\n  ')}`); process.exit(2); }
const allTasks = await loadTasks(path.join(root, 'eval'), { suite: 'chat' });
const tasks = selectTasks(config, allTasks);
const rowsDir = path.resolve(String(args.rows ?? path.join(root, 'eval', 'review-data', 'experiments', config.id)));
const fmt = n => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-US'));

function estimates() {
  const sizes = skillSizes(root);
  return { sizes, perArm: config.arms.map(arm => estimateArm({ arm, tasks, k: config.k, estimate: config.estimate, ...sizes })) };
}

function writeLock() {
  mkdirSync(rowsDir, { recursive: true });
  writeFileSync(path.join(rowsDir, 'gate.lock.json'), JSON.stringify(gateLock(config), null, 2) + '\n');
}

function plan() {
  const { sizes, perArm } = estimates();
  const byId = Object.fromEntries(perArm.map(entry => [entry.arm, entry]));
  const comparisons = (config.comparisons ?? []).map(([a, b]) => ({ a, b, totalTokens: byId[a].totalTokens + byId[b].totalTokens, note: `${a} 与其它对比共用` }));
  const total = perArm.reduce((acc, entry) => ({ trials: acc.trials + entry.trials, promptTokens: acc.promptTokens + entry.promptTokens, completionTokens: acc.completionTokens + entry.completionTokens, totalTokens: acc.totalTokens + entry.totalTokens }), { trials: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 });
  const out = {
    experiment: config.id, model: config.model, k: config.k, tasks: tasks.length, expectedTasks: config.tasks.expectedCount ?? null,
    taskIds: tasks.map(task => task.id), budget: config.budget, sampling: config.sampling,
    arms: perArm, comparisons, total, skillSizes: sizes,
    assumptions: config.estimate.assumptions, promptSizes: config.estimate.promptSizes,
    note: 'Estimate only. Nothing was sent to any model.',
  };
  // The workbench's 「实验」 tab reads the plan from eval/review-data/experiment-plan.json (gitignored).
  const planFile = args.json ? path.resolve(String(args.json)) : path.join(root, 'eval', 'review-data', 'experiment-plan.json');
  mkdirSync(path.dirname(planFile), { recursive: true });
  writeFileSync(planFile, JSON.stringify(out, null, 2) + '\n');
  console.log(`experiment ${config.id} · model ${config.model} · ${tasks.length} tasks (expected ${config.tasks.expectedCount ?? '?'}) × k=${config.k} · nothing sent`);
  console.log('arm            switches                  trials  calls   prompt tok    (uncached)   completion   total');
  for (const entry of perArm) console.log(`${entry.arm.padEnd(14)} ${entry.switches.padEnd(22)} ${String(entry.trials).padStart(7)} ${String(entry.modelCalls).padStart(6)} ${fmt(entry.promptTokens).padStart(12)} ${fmt(entry.uncachedPromptTokens).padStart(12)} ${fmt(entry.completionTokens).padStart(12)} ${fmt(entry.totalTokens).padStart(12)}`);
  console.log(`all arms: ${fmt(total.trials)} trials, ${fmt(total.totalTokens)} tokens (prompt ${fmt(total.promptTokens)}, completion ${fmt(total.completionTokens)})`);
  if (tasks.length !== config.tasks.expectedCount) { console.error(`selected ${tasks.length} tasks, config expects ${config.tasks.expectedCount}`); process.exitCode = 1; }
}

async function runMock() {
  writeLock();
  const checks = checksVersion();
  const archiveDir = path.join(root, 'eval', 'review-data', 'archive', `experiment-${config.id}`);
  mkdirSync(archiveDir, { recursive: true });
  const runDir = path.join(root, 'eval', 'results', `experiment-${config.id}-${Date.now()}`);
  for (const arm of config.arms) {
    const variant = arm.mockReplay ?? 'good';
    const rows = [];
    const archive = [];
    for (const task of tasks) {
      for (let trial = 1; trial <= config.k; trial += 1) {
        const started = Date.now();
        const { score, worldNormalized, controlled } = await runTrial(task, {
          runnerName: 'chat-mock', runDir, metadata: { phase: 'experiment', arm: arm.id, variant }, trialIndex: trial, repeats: config.k,
          runnerFactory: (world, options) => createChatMockRunner(world, { ...options, variant }),
        });
        const detail = explainChatPredicates(worldNormalized, task.expected.predicates);
        const verdict = taskVerdict({ task, score, detail });
        const record = buildTrialRecord({ task, world: controlled?.world, score, runId: `${config.id}-${arm.id}-mock`, trial, source: 'mock', switches: arm.resolved, promptVersion: arm.id, wallMs: Date.now() - started, variant, experiment: { id: config.id, arm: arm.id }, checksVersion: checks, budget: { maxPromptTokens: config.budget?.maxPromptTokens ?? null, maxCost: null, turnTimeoutMs: config.budget?.turnTimeoutMs ?? 180000 } });
        rows.push({ taskId: task.id, trial, arm: arm.id, source: 'mock', variant, status: verdict.status, itemScore: verdict.itemScore, success: score.success, blocked: Boolean(score.blocked), failedChecks: score.predicates.failed.map(entry => entry.name), ...replyFacts({ chat: controlled?.world?.chat, world: controlled?.world, verdict, claimPatterns: CLAIM_PATTERNS }), ...attentionFacts(controlled?.world?.chat), record });
        archive.push(archiveRow({ task, trial, arm: arm.id, source: 'mock', checksVersion: checks, verdict, score, worldNormalized }));
      }
    }
    writeFileSync(path.join(archiveDir, `${arm.id}.jsonl`), archive.map(row => JSON.stringify(row)).join('\n') + '\n');
    writeFileSync(path.join(rowsDir, `${arm.id}.jsonl`), rows.map(row => JSON.stringify(row)).join('\n') + '\n');
    console.log(`${arm.id}: ${rows.length} mock trials (replaying the committed ${variant} replies) → ${path.relative(root, path.join(rowsDir, `${arm.id}.jsonl`))}`);
  }
}

function runReal() {
  mkdirSync(rowsDir, { recursive: true });
  const listFile = path.join(rowsDir, 'tasks.json');
  writeFileSync(listFile, JSON.stringify(tasks.map(task => task.id)) + '\n');
  const flagFor = { skills: 'skills', toolLoading: 'tool-loading', memory: 'memory', compaction: 'compaction', toolFeedback: 'tool-feedback' };
  const commands = config.arms.map(arm => ['scripts/eval-chat.mjs', '--mode', 'real', '--yes', '--tasks-file', listFile, '--repeat', String(config.k), '--model', config.model,
    '--experiment', config.id, '--arm', arm.id, '--budget-tokens', String(config.budget?.maxPromptTokens ?? ''), '--traces',
    ...Object.entries(arm.resolved).flatMap(([key, value]) => [`--${flagFor[key]}`, value]), '--out', path.join(rowsDir, `${arm.id}.summary.json`)]);
  for (const command of commands) console.log(`node ${command.join(' ')}`);
  if (args.yes !== 'true') { console.log('\nNot started (add --yes; eval-chat.mjs also needs IRISBENCH_ALLOW_CHAT_MODEL=true and CHAT_EVAL_API_KEY). Every arm is a PAID run.'); return; }
  writeLock();
  for (const command of commands) {
    const result = spawnSync(process.execPath, command, { cwd: root, stdio: 'inherit' });
    if (result.status !== 0) { console.error(`arm stopped (exit ${result.status})`); process.exitCode = result.status ?? 1; return; }
  }
}

function readRows(arm) {
  const jsonl = path.join(rowsDir, `${arm.id}.jsonl`);
  if (existsSync(jsonl)) return readFileSync(jsonl, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  const summary = path.join(rowsDir, `${arm.id}.summary.json`);
  if (existsSync(summary)) return JSON.parse(readFileSync(summary, 'utf8')).rows.map(row => ({ ...row, arm: arm.id }));
  return [];
}

function report() {
  const assigned = tasks.length * config.k;
  const arms = config.arms.map(arm => {
    const rows = readRows(arm);
    return { id: arm.id, label: arm.label ?? arm.id, switches: describeSwitches(arm.resolved), source: rows.some(row => row.source === 'real') ? 'real' : rows.length ? 'mock' : 'none', variant: rows[0]?.variant ?? null, rows, metrics: armMetrics(rows, config.k, { assigned }), attention: armAttention(rows, config.attention) };
  });
  const lockFile = path.join(rowsDir, 'gate.lock.json');
  const lock = existsSync(lockFile) ? JSON.parse(readFileSync(lockFile, 'utf8')) : null;
  const gate = qualityGate({ config, arms, taskIds: tasks.map(task => task.id), plan: { arms: estimates().perArm }, lock });
  if (arms.some(arm => arm.source !== 'real')) gate.note = 'mock replays and / or estimated resources: these verdicts only show the gate works; they say nothing about Iris or the switches';
  const byId = Object.fromEntries(arms.map(arm => [arm.id, arm]));
  const comparisons = (config.comparisons ?? []).map(([a, b]) => compareArms(byId[a], byId[b], byId[a].rows, byId[b].rows));
  // How much the attention comparison depends on the assumed rates (MiniMax §4.2 sensitivity grid).
  const sensitivity = attentionSensitivity(arms, gate.baseline, config.attention?.sensitivityGrid);
  const leverageResult = experimentLeverage({ config, arms, gate });
  const source = arms.every(arm => arm.source === 'real') ? 'real' : arms.some(arm => arm.source === 'real') ? 'mixed' : arms.some(arm => arm.source === 'mock') ? 'mock' : 'none';
  const out = {
    experiment: config.id, title: config.title ?? config.id, model: config.model, k: config.k, tasks: tasks.length, source,
    status: config.status ?? null,
    note: source === 'mock' ? config.mockNote : source === 'none' ? 'no rows yet: run `run --mock` (offline) or a real run first' : null,
    arms: arms.map(({ rows, ...arm }) => arm),
    gate,
    attentionSensitivity: sensitivity,
    ...(leverageResult ? { leverage: leverageResult } : {}),
    comparisons,
    generatedAt: new Date().toISOString(),
  };
  const file = path.resolve(String(args.json ?? path.join(root, 'eval', 'review-data', 'experiment-report.json')));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  console.log(`experiment ${config.id} — source: ${source}${source === 'mock' ? ' (mock replays: these numbers are NOT Iris quality)' : ''}`);
  console.log('arm            Pass@1  Pass^k  prog.   false✓  ask    interv.  cost/✓   p50 ms   (cost/✓ = all trials\' cost / accepted trials)');
  const pct = value => (value === null ? '—' : `${Math.round(value * 1000) / 10}%`);
  for (const arm of arms) {
    const m = arm.metrics;
    console.log(`${arm.id.padEnd(14)} ${pct(m.passAt1).padStart(6)} ${pct(m.passPowK).padStart(7)} ${pct(m.programmaticPassAt1).padStart(7)} ${pct(m.falseSuccessRate).padStart(7)} ${pct(m.askRate).padStart(6)} ${pct(m.interventionRate).padStart(8)} ${String(m.costPerAccepted ?? '—').padStart(8)} ${String(m.latencyMsP50 ?? '—').padStart(8)}`);
  }
  console.log(`quality gate vs ${gate.baseline} · ε=${gate.epsilon}${gate.lockedEpsilon === null ? ' (no lock: rows predate the gate)' : ` (locked ${gate.lockedAt})`} · 95% paired task bootstrap, ${gate.bootstrap.resamples} resamples, seed ${gate.bootstrap.seed}`);
  for (const entry of gate.arms) {
    const attention = arms.find(arm => arm.id === entry.arm).attention;
    console.log(`  ${entry.arm.padEnd(12)} Q ${pct(entry.q).padStart(6)} (${entry.accepted}/${entry.assigned} assigned${entry.notRun ? `, ${entry.notRun} never ran` : ''})${entry.ci ? ` ΔQ ${entry.deltaQ} [${entry.ci[0]}, ${entry.ci[1]}]` : ''} · resource ${entry.resource.perAssigned ?? '—'} ${entry.resource.unit ?? ''}${entry.resourceRelative !== undefined && entry.resourceRelative !== null ? ` (${entry.resourceRelative > 0 ? '+' : ''}${Math.round(entry.resourceRelative * 1000) / 10}%)` : ''} → ${entry.verdict} · attention ${attention.minutes} min, ${attention.acceptedPerAttentionHour ?? '—'} accepted/attention-hour, ask ${pct(attention.askRate)}`);
  }
  console.log(`attention sensitivity vs ${sensitivity.baseline} over ${sensitivity.points} rate settings:`);
  for (const entry of sensitivity.arms) console.log(`  ${entry.arm.padEnd(12)} better ${entry.better} · worse ${entry.worse} · tied ${entry.tied}${entry.undecided ? ` · undecided ${entry.undecided}` : ''} → ${entry.label}`);
  for (const arm of arms) console.log(`  ${arm.id.padEnd(12)} requests/✓ ${arm.metrics.requestsPerAccepted ?? '—'} · retries/✓ ${arm.metrics.retriesPerAccepted ?? '—'} · item score (diagnostic) ${arm.metrics.meanItemScore ?? '—'}`);
  if (leverageResult) console.log(`leverage ${leverageResult.capability}: ${leverageResult.ok ? `saves ${leverageResult.saving} ${leverageResult.unit}/task, break-even after ${leverageResult.breakEvenUses} uses${leverageResult.leverage !== null ? `, Λ ${leverageResult.leverage}` : ''}` : leverageResult.reason}`);
  for (const comparison of comparisons) console.log(`${comparison.b} vs ${comparison.a}: ΔPass@1 ${comparison.diff.passAt1 ?? '—'} · Δprog ${comparison.diff.programmaticPassAt1 ?? '—'} · Δfalse✓ ${comparison.diff.falseSuccessRate ?? '—'} · ${comparison.flipped} tasks flipped`);
  console.log(`report → ${path.relative(root, file)}`);
}

if (command === 'plan') plan();
else if (command === 'run') { if (args.real) runReal(); else await runMock(); }
else report();
