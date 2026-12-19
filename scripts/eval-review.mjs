#!/usr/bin/env node
// Eval review store CLI (连接 → 评测 reads the same store). Zero model calls in every subcommand.
//
//   npm run eval:review:seed                     mock traces for the chat regression set + the first batch of 20
//   npm run eval:review -- batch [--size 20]     sample the next batch (~65% cluster representatives, ~35% random)
//   npm run eval:review -- export [--out FILE]   annotations.jsonl for the offline failure-mode script
//   npm run eval:review -- summary               counts, verdicts, skill and tool-group routing precision / recall / F1
//   npm run eval:review -- push-langfuse         mirror every local trace to Langfuse (needs the LANGFUSE_* env)
//   npm run eval:review -- gen-check             the 生成 library: counts by kind / source, groups with variants, missing files
//   npm run eval:review -- gen-export            write annotations.export.jsonl (the 生成 labels) into the library
//   npm run eval:review -- gen-demo              write a mock library (code-drawn SVG placeholders, no real media)
//
// 生成 flags: --library DIR (default eval/review-data/gen-library or IRIS_GEN_LIBRARY; gen-demo defaults to
// eval/review-data/gen-library-demo so it never overwrites a real library). Nothing here generates media.
//
// Flags: --dir DIR (store directory; default eval/review-data or IRIS_EVAL_REVIEW_DIR), --limit N (seed),
// --seed N (sampling seed). Seed traces are replays of hand-written replies: source "mock", never real
// Iris output, and the workbench says so.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

import { loadTasks } from '../eval/lib/loader.mjs';
import { runTrial } from '../eval/lib/engine.mjs';
import { createChatMockRunner } from '../eval/runners/chat.mjs';
import { explainChatPredicates } from '../eval/graders/chat.mjs';
import { buildEvalTrace, skillRoutingSummary, toolGroupRoutingSummary, annotationExportRow, isoTime } from '../eval/review/trace.mjs';
import { sampleBatch } from '../eval/review/sampling.mjs';
import { createReviewStore, LangfuseStore, LocalJsonlStore, langfuseEnv } from '../eval/review/store.mjs';
import { createGenLibraryStore, GenLibraryStore } from '../eval/review/gen-store.mjs';
import { genLibrarySummary, parseGenManifest } from '../eval/review/gen-shape.mjs';
import { taskVerdict } from '../eval/lib/verdict.mjs';
import { buildTrialRecord } from '../eval/lib/trial-record.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [command = 'help', ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.reduce((pairs, token, index, all) => {
  if (token.startsWith('--')) pairs.push([token.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']);
  return pairs;
}, []));
const dir = args.dir ? path.resolve(String(args.dir)) : undefined;
const store = createReviewStore({ dir });
export const AGENT_REVIEWER = 'agent';

/** Deterministic reply variant per task so the seed has passes and failures: ~50% good, 25% bad1, 25% bad2. */
function variantFor(taskId) {
  const byte = createHash('sha256').update(taskId).digest()[0];
  return byte < 0x80 ? 'good' : byte < 0xc0 ? 'bad1' : 'bad2';
}

/**
 * Suggested span notes, computed by code (no model): a failed check whose detail names the offending text
 * gets a note on the first step that contains it. The reviewer accepts or dismisses each one.
 */
export function suggestSpans(trace) {
  const spans = [];
  const texts = [
    { stepId: 'task', text: trace.task.instruction },
    ...trace.steps.filter(step => step.kind === 'message' || step.kind === 'card').map(step => ({ stepId: step.id, text: step.kind === 'message' ? step.text : step.body })),
  ];
  for (const check of trace.checks.failed) {
    const detail = String(check.detail ?? '');
    const label = trace.facts.constraints.find(entry => entry.id === check.name)?.label ?? check.name;
    const named = detail.split(/[：:](?!\/\/)/).slice(1).join('：');
    const terms = named.split(/[、，,；;]/).map(term => term.trim()).filter(term => term.length >= 2);
    for (const term of terms) {
      const hit = texts.filter(entry => entry.stepId !== 'task').find(entry => entry.text.includes(term));
      if (!hit) continue;
      spans.push({
        id: `s_${createHash('sha256').update(`${trace.id}:${check.name}:${term}`).digest('hex').slice(0, 10)}`,
        stepId: hit.stepId, quote: term, start: hit.text.indexOf(term), end: hit.text.indexOf(term) + term.length,
        note: `检查「${label}」没过：${detail}`, suggested: true, status: 'open',
      });
      break;
    }
  }
  return spans;
}

async function seed() {
  const tasks = (await loadTasks(path.join(root, 'eval'), { suite: 'chat' })).filter(task => task.split !== 'holdout');
  const selected = args.limit ? tasks.slice(0, Number(args.limit)) : tasks;
  const ruleDescsByFamily = new Map();
  for (const task of tasks) if (task.chat?.ruleDescs) ruleDescsByFamily.set(task.chat.family, { ...(ruleDescsByFamily.get(task.chat.family) ?? {}), ...task.chat.ruleDescs });
  const runId = `seed-${isoTime().replace(/[-:.TZ]/g, '').slice(0, 14)}-chat-mock`;
  const runDir = path.join(root, 'eval', 'results', runId);
  const traces = [];
  for (const task of selected) {
    const variant = variantFor(task.id);
    const { score, worldNormalized, controlled } = await runTrial(task, {
      runnerName: 'chat-mock', runDir, metadata: { phase: 'review-seed', variant }, trialIndex: 1, repeats: 1,
      runnerFactory: (world, options) => createChatMockRunner(world, { ...options, variant }),
    });
    if (!controlled) continue;
    const detail = explainChatPredicates(worldNormalized, task.expected.predicates);
    const verdict = taskVerdict({ task, score, detail });
    const record = buildTrialRecord({ task, world: controlled.world, score, runId, source: 'mock', variant, commit: process.env.IRIS_COMMIT_SHA || process.env.GITHUB_SHA || 'unknown' });
    traces.push(buildEvalTrace({ task, world: controlled.world, score, detail, runId, source: 'mock', variant, ruleDescs: ruleDescsByFamily.get(task.chat?.family) ?? {}, verdict, record }));
  }
  await store.putTraces(traces);
  let suggested = 0;
  for (const trace of traces) {
    const spans = suggestSpans(trace);
    if (!spans.length) continue;
    suggested += 1;
    await (store.local ?? store).saveAnnotation({ schema: 'iris.eval-annotation/1', traceId: trace.id, verdict: 'unknown', critique: '', spans, reviewer: AGENT_REVIEWER, timestamp: isoTime() });
  }
  const done = new Set((await store.listBatches()).flatMap(batch => batch.traceIds));
  const batch = sampleBatch(traces.map(trace => ({ id: trace.id, clusterKey: trace.clusterKey })), { size: Number(args.size || 20), exclude: done, ...(args.seed ? { seed: Number(args.seed) } : { seed: 20261218 }) });
  await store.saveBatch(batch);
  console.log(JSON.stringify({ traces: traces.length, withSuggestions: suggested, batch: { id: batch.id, size: batch.traceIds.length, cluster: batch.picks.filter(p => p.reason === 'cluster').length, random: batch.picks.filter(p => p.reason === 'random').length }, store: store.info().location }, null, 2));
}

async function batch() {
  const traces = await store.listTraces();
  const done = new Set((await store.listBatches()).flatMap(entry => entry.traceIds));
  const next = sampleBatch(traces, { size: Number(args.size || 20), exclude: done, ...(args.seed ? { seed: Number(args.seed) } : {}) });
  if (!next.traceIds.length) { console.error('no traces left outside earlier batches'); process.exitCode = 2; return; }
  await store.saveBatch(next);
  console.log(JSON.stringify({ batch: next.id, size: next.traceIds.length }, null, 2));
}

async function exportAnnotations() {
  const rows = (await store.listAnnotations()).filter(row => row.reviewer !== AGENT_REVIEWER).map(annotationExportRow);
  const out = args.out ? path.resolve(String(args.out)) : path.join(store.info().location.startsWith('http') ? path.join(root, 'eval', 'review-data') : store.info().location, 'annotations.export.jsonl');
  writeFileSync(out, rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''));
  console.log(`${rows.length} annotations → ${out}`);
}

async function summary() {
  const summaries = await store.listTraces();
  const traces = (await Promise.all(summaries.map(entry => store.getTrace(entry.id)))).filter(Boolean);
  const labels = (await store.listAnnotations()).filter(row => row.reviewer !== AGENT_REVIEWER);
  const verdicts = labels.reduce((acc, row) => ({ ...acc, [row.verdict]: (acc[row.verdict] ?? 0) + 1 }), {});
  console.log(JSON.stringify({
    store: store.info(),
    traces: traces.length,
    bySource: traces.reduce((acc, trace) => ({ ...acc, [trace.source]: (acc[trace.source] ?? 0) + 1 }), {}),
    batches: (await store.listBatches()).length,
    labels: labels.length,
    verdicts,
    // Task status per trace (eval/lib/verdict.mjs): 「未完成评测」 = a required item is still pending / unknown.
    taskStatus: traces.reduce((acc, trace) => { const key = trace.verdict?.status ?? 'not recorded'; return { ...acc, [key]: (acc[key] ?? 0) + 1 }; }, {}),
    pendingItems: traces.reduce((n, trace) => n + (trace.verdict?.counts?.pending ?? 0), 0),
    // Code facts, split by source: mock replays prove the harness, they say nothing about Iris.
    skillRouting: skillRoutingSummary(traces),
    toolGroupRouting: toolGroupRoutingSummary(traces),
    routingBySource: Object.fromEntries([...new Set(traces.map(trace => trace.source))].map(source => {
      const subset = traces.filter(trace => trace.source === source);
      return [source, { skills: skillRoutingSummary(subset), toolGroups: toolGroupRoutingSummary(subset) }];
    })),
  }, null, 2));
}

async function pushLangfuse() {
  const lf = langfuseEnv();
  if (!lf.configured) { console.error('Set LANGFUSE_HOST, LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY first (see docs/dev/langfuse-self-host.md).'); process.exitCode = 3; return; }
  const local = new LocalJsonlStore({ dir: dir ?? process.env.IRIS_EVAL_REVIEW_DIR ?? undefined });
  const remote = new LangfuseStore({ host: lf.host, publicKey: process.env.LANGFUSE_PUBLIC_KEY, secretKey: process.env.LANGFUSE_SECRET_KEY, projectId: process.env.LANGFUSE_PROJECT_ID || null }, { local });
  const traces = (await Promise.all((await local.listTraces()).map(entry => local.getTrace(entry.id)))).filter(Boolean);
  // Push without re-appending locally: export straight to the OTLP endpoint in chunks.
  const { toOtlpRequest } = await import('../eval/review/store.mjs');
  let pushed = 0;
  for (let index = 0; index < traces.length; index += 50) {
    const chunk = traces.slice(index, index + 50);
    const response = await fetch(`${lf.host}/api/public/otel/v1/traces`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString('base64')}`, 'content-type': 'application/json', ...(process.env.LANGFUSE_PROJECT_ID ? { 'langfuse-project-id': process.env.LANGFUSE_PROJECT_ID, 'x-langfuse-ingestion-version': '4' } : {}) },
      body: JSON.stringify(toOtlpRequest(chunk)),
    });
    if (!response.ok) { console.error(`Langfuse OTLP → ${response.status}`); process.exitCode = 1; return; }
    pushed += chunk.length;
  }
  for (const entry of await local.listBatches()) await remote.saveBatch(entry).catch(error => console.error(error.message));
  console.log(`pushed ${pushed} traces to ${lf.host}`);
}

const genLibrary = () => (args.library ? new GenLibraryStore({ dir: path.resolve(String(args.library)) }) : createGenLibraryStore());

async function genCheck() {
  const library = genLibrary();
  if (!library.configured()) { console.error(`no manifest.jsonl in ${library.dir} (run gen-demo, or pass --library DIR / IRIS_GEN_LIBRARY)`); process.exitCode = 3; return; }
  const { items, problems } = library.read();
  const missing = items.filter(item => !item.placeholder && !library.mediaFile(item.media)).map(item => item.id);
  const missingRefs = items.flatMap(item => (item.references ?? []).filter(ref => ref.path && !library.mediaFile(ref.path)).map(ref => `${item.id}:${ref.path}`));
  const labels = await library.listAnnotations();
  console.log(JSON.stringify({ library: library.dir, ...genLibrarySummary(items), problems, missingMedia: missing, missingReferences: missingRefs, labels: labels.length }, null, 2));
  if (problems.length || missing.length) process.exitCode = 1;
}

async function genExport() {
  const library = genLibrary();
  const text = await library.exportAnnotations({ write: true });
  console.log(`${text ? text.trim().split('\n').length : 0} labels → ${library.files.export}`);
}

/** A mock library from eval/review/fixtures/gen-library: SVG placeholders drawn here, never real media. */
async function genDemo() {
  const target = path.resolve(String(args.library ?? path.join(root, 'eval', 'review-data', 'gen-library-demo')));
  const fixture = readFileSync(path.join(root, 'eval', 'review', 'fixtures', 'gen-library', 'manifest.jsonl'), 'utf8');
  const { items } = parseGenManifest(fixture);
  const svg = (label, shade) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="800" viewBox="0 0 640 800"><rect width="640" height="800" fill="rgb(${shade},${shade},${shade})"/><circle cx="320" cy="360" r="150" fill="rgb(20,20,20)"/><text x="320" y="700" font-family="sans-serif" font-size="36" text-anchor="middle" fill="rgb(90,90,90)">${label}</text></svg>`;
  const files = new Set();
  for (const item of items) {
    if (!item.placeholder && item.media.endsWith('.svg')) files.add(item.media);
    for (const ref of item.references ?? []) if (ref.path?.endsWith('.svg')) files.add(ref.path);
  }
  [...files].forEach((file, index) => {
    const full = path.join(target, ...file.split('/'));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, svg(`示例 · ${path.basename(file, '.svg')}`, 236 - index * 12));
  });
  mkdirSync(target, { recursive: true });
  if (!existsSync(path.join(target, 'manifest.jsonl')) || args.force) writeFileSync(path.join(target, 'manifest.jsonl'), fixture);
  console.log(`mock library (${items.length} items, ${files.size} placeholder images) → ${target}\nIRIS_GEN_LIBRARY=${target} npm run dev   → 连接 → 评测 → 评测工作台 → 生成`);
}

const commands = { seed, batch, export: exportAnnotations, summary, 'push-langfuse': pushLangfuse, 'gen-check': genCheck, 'gen-export': genExport, 'gen-demo': genDemo };
if (!commands[command]) {
  console.log('usage: node scripts/eval-review.mjs seed | batch | export | summary | push-langfuse [--dir DIR] | gen-check | gen-export | gen-demo [--library DIR]');
  process.exitCode = command === 'help' ? 0 : 2;
} else {
  await commands[command]();
}
