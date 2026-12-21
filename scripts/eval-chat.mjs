#!/usr/bin/env node
// IrisBench chat suite CLI.
//
//   npm run eval:chat:mock                                  # replay committed replies, zero model calls
//   node scripts/eval-chat.mjs --mode mock --variant bad1   # prove the graders fail a bad reply
//   node scripts/eval-chat.mjs --mode mock --holdout <dir>  # holdout mounted by path (+ <dir>/replies)
//   node scripts/eval-chat.mjs --mode real --estimate       # print the token / cost estimate, run nothing
//   IRISBENCH_ALLOW_CHAT_MODEL=true CHAT_EVAL_API_KEY=... \
//     node scripts/eval-chat.mjs --mode real --yes [--task ID] [--family s20] [--repeat 1]
//
// Flags: --mode mock|real, --variant good|bad1|bad2 (mock), --task, --family, --split dev|regression|holdout,
// --holdout DIR, --repeat N, --limit N, --out FILE, --base-url, --model, --price-in, --price-cached, --price-out,
// --tool-loading lazy|eager  (real) how the kernel offers tools; default lazy = the product's mode (core tools,
//                 the rest through iris_tools_load). eager (every tool up front) is an explicit opt-out.
// Ablation switches (eval/lib/ablation.mjs; default = product behaviour; real mode only — a mock replay is the
// same reply whatever the switch): --skills on|off|given, --memory on|off, --compaction on|off,
// --tool-feedback structured (plain is not implemented and is refused). Env: CHAT_EVAL_SKILLS / _MEMORY / _COMPACTION.
// --tasks-file FILE   only the task ids listed (one per line, or a JSON array) — experiments use it.
// --experiment ID --arm ID   tag every trial record with the experiment arm.
// --budget-tokens N   record a prompt-token budget on each trial; a real run stops starting new trials once spent.
// --judge-results FILE  JSONL of judge / human results ({ taskId, itemId, status: pass|fail|unknown }); without it
//                 judge items and judge-only core intents stay `pending` and their tasks are 「未完成评测」.
// --traces [DIR]  also write one EvalTrace per trial to the review store (eval/review-data/ by default,
//                 or IRIS_EVAL_STORE=langfuse to mirror to Langfuse); see docs/dev/eval-review.md.
//
// Real mode is never started implicitly: it needs --mode real AND --yes AND
// IRISBENCH_ALLOW_CHAT_MODEL=true AND a key, and it always prints the estimate first.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { loadTasks } from '../eval/lib/loader.mjs';
import { runTrial } from '../eval/lib/engine.mjs';
import { createChatMockRunner, createChatModelRunner, renderChatPrompt } from '../eval/runners/chat.mjs';
import { explainChatPredicates } from '../eval/graders/chat.mjs';
import { buildEvalTrace, skillRoutingSummary, toolGroupRoutingSummary } from '../eval/review/trace.mjs';
import { createReviewStore } from '../eval/review/store.mjs';
import { coverageSummary, indexJudgeResults, taskVerdict } from '../eval/lib/verdict.mjs';
import { describeSwitches, resolveSwitches } from '../eval/lib/ablation.mjs';
import { buildTrialRecord } from '../eval/lib/trial-record.mjs';
import { replyFacts } from '../eval/lib/experiment.mjs';
import { attentionFacts } from '../eval/lib/attention.mjs';
import { checksVersion } from '../eval/lib/checks-version.mjs';
import { archiveRow } from '../eval/lib/rejudge.mjs';
import { CLAIM_PATTERNS } from '../eval/graders/chat.mjs';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const evalRoot = path.join(root, 'eval');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, token, index, all) => {
  if (token.startsWith('--')) pairs.push([token.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']);
  return pairs;
}, []));
const mode = args.mode || 'mock';
const repeat = Number(args.repeat || (mode === 'mock' ? 1 : 1));
const resolved = resolveSwitches({ args, env: process.env });
if (resolved.errors.length) { console.error(`ablation switches refused:\n  ${resolved.errors.join('\n  ')}`); process.exit(2); }
const switches = resolved.switches;
const toolLoading = switches.toolLoading;
const commit = process.env.IRIS_COMMIT_SHA || process.env.GITHUB_SHA || (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'unknown'; } })();
const experiment = args.experiment ? { id: String(args.experiment), arm: String(args.arm ?? 'product') } : null;
const budgetTokens = args['budget-tokens'] ? Number(args['budget-tokens']) : null;
const checks = checksVersion();
// --archive [DIR]: keep each trial's graded world so `npm run eval:rejudge` can re-judge it with later checks.
const archive = [];
const price = ['price-in', 'price-cached', 'price-out'].every(key => args[key] !== undefined) ? { in: Number(args['price-in']), cached: Number(args['price-cached']), out: Number(args['price-out']) } : null;
const holdoutDir = args.holdout ? path.resolve(String(args.holdout)) : process.env.IRISBENCH_HOLDOUT_DIR;

// ---------------------------------------------------------------- tasks
let tasks = await loadTasks(evalRoot, { suite: 'chat', holdoutDir });
if (holdoutDir && !args.split) tasks = tasks.filter(task => task.split === 'holdout');
if (args.split) tasks = tasks.filter(task => task.split === args.split);
if (args.task) tasks = tasks.filter(task => task.id === args.task);
if (args['tasks-file']) {
  const raw = readFileSync(path.resolve(String(args['tasks-file'])), 'utf8').trim();
  const ids = new Set(raw.startsWith('[') ? JSON.parse(raw) : raw.split(/\s+/).filter(Boolean));
  tasks = tasks.filter(task => ids.has(task.id));
}
if (args.family) tasks = tasks.filter(task => String(task.chat?.family ?? '').toLowerCase() === String(args.family).toLowerCase());
if (args.limit) tasks = tasks.slice(0, Number(args.limit));
if (!tasks.length) { console.error('no chat tasks selected'); process.exit(2); }

// --------------------------------------------------------- cost estimate
// Measured earlier on Iris Chat with DeepSeek in eager mode: ~27k prompt tokens per model call (system
// prompt + ~46 tool schemas), ~87% served from the prompt cache; a chat turn takes 2–3 calls. Lazy mode
// (the default) starts smaller, so for it this is an upper bound.
const BASE_PROMPT_TOKENS = 27_000;
function estimate(selected) {
  let prompt = 0; let calls = 0;
  for (const task of selected) {
    const extra = Math.ceil((renderChatPrompt(task).length + JSON.stringify(task.fixture ?? {}).length) / 2);
    const perTask = 2.5;
    calls += perTask * repeat;
    prompt += perTask * repeat * (BASE_PROMPT_TOKENS + extra);
  }
  const cachedShare = 0.87;
  const completion = calls * 400;
  // Prices depend on the provider and model, so there is no built-in default: pass
  // --price-in / --price-cached / --price-out (per 1M tokens, in your billing currency) to get a total.
  const priced = ['price-in', 'price-cached', 'price-out'].every(key => args[key] !== undefined);
  const cost = priced
    ? Math.round(((prompt * (1 - cachedShare) * Number(args['price-in']) + prompt * cachedShare * Number(args['price-cached']) + completion * Number(args['price-out'])) / 1e6) * 100) / 100
    : null;
  return { tasks: selected.length, repeat, switches: describeSwitches(switches), modelCalls: Math.round(calls), promptTokens: Math.round(prompt), uncachedPromptTokens: Math.round(prompt * (1 - cachedShare)), cachedPromptTokens: Math.round(prompt * cachedShare), completionTokens: Math.round(completion), costEstimate: cost, costNote: priced ? 'per --price-* flags' : 'pass --price-in/--price-cached/--price-out (per 1M tokens) for a total', toolLoading, assumptions: '27k prompt tokens per call (eager; an upper bound for lazy), 2.5 calls per turn, 87% cache hit, 400 completion tokens per call (measured on DeepSeek earlier; not re-measured)' };
}

// ---------------------------------------------------------------- runner
let runnerFactory; let runnerName;
if (mode === 'mock') {
  runnerName = 'chat-mock';
  const mocksDir = holdoutDir && !args.split ? path.join(holdoutDir, 'replies') : (process.env.IRISBENCH_CHAT_MOCKS || undefined);
  runnerFactory = (controlled, options) => createChatMockRunner(controlled, { ...options, variant: args.variant || 'good', mocksDir });
} else if (mode === 'real') {
  const est = estimate(tasks);
  console.log('Iris Chat real-model run - estimate (nothing has been sent yet):');
  console.log(JSON.stringify(est, null, 2));
  if (args.estimate) process.exit(0);
  const apiKey = process.env.CHAT_EVAL_API_KEY;
  if (args.yes !== 'true' || process.env.IRISBENCH_ALLOW_CHAT_MODEL !== 'true' || !apiKey) {
    console.error('\nNot starting: real mode needs --yes, IRISBENCH_ALLOW_CHAT_MODEL=true and CHAT_EVAL_API_KEY. Paid model calls are never made implicitly.');
    process.exit(3);
  }
  // OpenCode Go (https://opencode.ai/inference/go/...) refuses requests without `x-opencode-session` and routes by it,
  // which also keeps one trial's requests on one prompt cache. The session id is a hash of the first user message, so
  // every request of a trial shares it and different tasks do not. Eval-only: the product kernel is not touched.
  // Installed before the bundle loads, so the bundle's usage probe wraps this fetch and still counts usage.
  const evalBaseUrl = args['base-url'] || process.env.CHAT_EVAL_BASE_URL || '';
  if (/opencode\.ai\/inference\/go|opencode\.ai\/zen\/go/.test(evalBaseUrl)) {
    const { createHash } = await import('node:crypto');
    const realFetch = globalThis.fetch;
    let runSalt = process.env.CHAT_EVAL_SESSION_SALT || `${Date.now()}`;
    globalThis.fetch = (input, init = {}) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (!url.startsWith(evalBaseUrl) || typeof init.body !== 'string') return realFetch(input, init);
      let seed = init.body.slice(0, 4000);
      try {
        const parsed = JSON.parse(init.body);
        const firstUser = (parsed.messages || []).find(message => message.role === 'user');
        if (firstUser) seed = JSON.stringify(firstUser.content);
      } catch { /* keep the raw slice */ }
      const session = 'iris-eval-' + createHash('sha256').update(runSalt + seed).digest('hex').slice(0, 24);
      return realFetch(input, { ...init, headers: { ...(init.headers || {}), 'x-opencode-session': session } });
    };
  }
  const { build } = await import('esbuild');
  const { viteShimPlugins } = await import('./bench/esbuild-vite-shims.mjs');
  const outDir = path.join(root, '.tmp', 'chat-eval');
  mkdirSync(outDir, { recursive: true });
  const bundle = path.join(outDir, 'chat-eval-entry.mjs');
  await build({
    entryPoints: [path.join(root, 'scripts/bench/chat-eval-entry.ts')],
    bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: bundle, logLevel: 'error',
    alias: { localforage: path.join(root, 'scripts/bench/localforage-shim.ts') },
    banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
    loader: { '.md': 'text' },
    define: { 'import.meta.env': '{}' },
    plugins: viteShimPlugins(),
  });
  const entry = await import(pathToFileURL(bundle).href + '?t=' + Date.now());
  const route = { provider: 'openai-compatible', baseUrl: args['base-url'] || process.env.CHAT_EVAL_BASE_URL || 'https://llm.runninghub.cn/v1', model: args.model || process.env.CHAT_EVAL_MODEL || 'deepseek/deepseek-v4.1-flash', apiKey, streamUsage: 'request' };
  runnerName = 'chat';
  runnerFactory = (controlled, options) => createChatModelRunner(controlled, { ...options, entry, route, toolLoading, switches });
} else {
  console.error(`unknown --mode ${mode} (mock | real)`);
  process.exit(2);
}

// ----------------------------------------------------------------- run
const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-chat-${mode}`;
const runDir = path.join(evalRoot, 'results', runId);
mkdirSync(runDir, { recursive: true });
const rows = [];
const traces = [];
const ruleDescsByFamily = new Map();
for (const task of tasks) if (task.chat?.ruleDescs) ruleDescsByFamily.set(task.chat.family, { ...(ruleDescsByFamily.get(task.chat.family) ?? {}), ...task.chat.ruleDescs });
const judgeResults = args['judge-results'] ? indexJudgeResults(readFileSync(path.resolve(String(args['judge-results'])), 'utf8').split('\n').filter(line => line.trim()).map(line => JSON.parse(line))) : null;
const started = Date.now();
let promptSpent = 0;
for (const task of tasks) {
  for (let trial = 1; trial <= repeat; trial += 1) {
    if (mode === 'real' && budgetTokens && promptSpent >= budgetTokens) { console.error(`budget reached (${promptSpent} ≥ ${budgetTokens} prompt tokens): not starting ${task.id} #${trial}`); continue; }
    const trialStarted = Date.now();
    const { score, worldNormalized, controlled } = await runTrial(task, { runnerName, runDir, metadata: { phase: 'chat', mode, variant: args.variant || 'good' }, trialIndex: trial, repeats: repeat, runnerFactory });
    const detail = explainChatPredicates(worldNormalized, task.expected.predicates);
    const verdict = taskVerdict({ task, score, detail, judgeResults });
    promptSpent += Number(score.usage?.promptTokens ?? 0);
    const record = buildTrialRecord({
      task, world: controlled?.world, score, runId, trial, source: mode === 'mock' ? 'mock' : 'real', commit,
      model: controlled?.evalTurn?.model, promptHash: controlled?.evalTurn?.promptHash ?? null, promptVersion: experiment?.arm ?? null,
      switches, budget: { maxPromptTokens: budgetTokens, maxCost: null, turnTimeoutMs: Number(task.timeout ?? 180000) }, price,
      wallMs: Date.now() - trialStarted, variant: mode === 'mock' ? (args.variant || 'good') : null, experiment, checksVersion: checks,
    });
    if (args.archive) archive.push(archiveRow({ task, trial, arm: experiment?.arm ?? null, source: mode === 'mock' ? 'mock' : 'real', checksVersion: checks, verdict, score, worldNormalized }));
    // Every trial gets a trace (cheap, code only) so the run summary can report routing; it is stored only with --traces.
    if (controlled) {
      traces.push(buildEvalTrace({
        task, world: controlled.world, score, detail, runId, trial,
        source: mode === 'mock' ? 'mock' : 'real',
        ...(mode === 'mock' ? { variant: args.variant || 'good' } : {}),
        model: controlled.evalTurn?.model,
        ordered: controlled.evalTurn?.ordered,
        toolLoading: controlled.evalTurn?.toolLoading,
        ruleDescs: ruleDescsByFamily.get(task.chat?.family) ?? {},
        verdict,
        record,
      }));
    }
    rows.push({
      taskId: task.id, taskVersion: String(task.version ?? '1'), family: task.chat?.family, split: task.split, trial,
      source: mode === 'mock' ? 'mock' : 'real', coreIntent: task.chat?.coreIntent?.method ?? null,
      // success = the old programmatic pass (every graded predicate passed); status = the real verdict.
      success: score.success, status: verdict.status, statusLabel: verdict.label, itemScore: verdict.itemScore, verdict: { status: verdict.status, programmatic: verdict.programmatic, counts: verdict.counts, pending: verdict.items.filter(item => item.status === 'pending').map(item => item.id) }, blocked: Boolean(score.blocked), failureClass: score.failureClass,
      failed: score.predicates.failed.map(entry => ({ name: entry.name, detail: detail[entry.name]?.detail ?? null })),
      judgeItems: (task.chat?.judgeItems ?? []).map(item => item.item),
      usage: score.usage,
      ...replyFacts({ chat: controlled?.world?.chat, world: controlled?.world, verdict, claimPatterns: CLAIM_PATTERNS }),
      // Attention facts (visible / follow-up tokens, session returns) for the experiment report's attention minutes.
      ...attentionFacts(controlled?.world?.chat),
      failedChecks: score.predicates.failed.map(entry => entry.name),
      record,
    });
  }
}

// pass@1 over executed trials; pass^5 only for task groups with exactly 5 executed trials.
const executed = rows.filter(row => !row.blocked);
const byTask = new Map();
for (const row of executed) { const list = byTask.get(row.taskId) ?? []; list.push(row); byTask.set(row.taskId, list); }
const complete = [...byTask.values()].filter(list => list.length === 5);
const rate = (count, total) => (total ? Math.round((count / total) * 1000) / 1000 : null);
const summary = {
  runId, mode, variant: mode === 'mock' ? (args.variant || 'good') : null, tasks: tasks.length, repeat,
  executedTrials: executed.length, blockedTrials: rows.length - executed.length,
  // passAt1 / passPow5: a trial passes only when every required item passed (judge items included). A trial
  // with a pending or unknown required item is 「未完成评测」, not a pass.
  passAt1: rate(executed.filter(row => row.status === 'pass').length, executed.length),
  passPow5: complete.length ? rate(complete.filter(list => list.every(row => row.status === 'pass')).length, complete.length) : null,
  // The old number: every graded predicate passed, judge items ignored. Kept under its own name.
  programmaticPassAt1: rate(executed.filter(row => row.success).length, executed.length),
  programmaticPassPow5: complete.length ? rate(complete.filter(list => list.every(row => row.success)).length, complete.length) : null,
  coverage: coverageSummary(rows),
  passPow5Coverage: `${complete.length}/${byTask.size} task groups complete`,
  failuresByPredicateType: Object.fromEntries(Object.entries(executed.flatMap(row => row.failed.map(f => f.name.split('#')[0])).reduce((acc, name) => ({ ...acc, [name]: (acc[name] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])),
  judgePending: executed.reduce((n, row) => n + row.judgeItems.length, 0),
  // Routing facts (code, not a verdict): micro precision / recall / F1 over tasks that declare an expectation.
  skillRouting: skillRoutingSummary(traces),
  toolGroupRouting: toolGroupRoutingSummary(traces),
  ...(mode === 'real' ? { toolLoading } : {}),
  switches, commit, checksVersion: checks, ...(experiment ? { experiment } : {}),
  wallTimeMs: Date.now() - started,
};
if (args.traces && traces.length) {
  const store = createReviewStore({ dir: args.traces !== 'true' ? path.resolve(String(args.traces)) : undefined });
  await store.putTraces(traces);
  console.log(`traces: ${traces.length} written to ${store.info().location}`);
}
if (args.archive && archive.length) {
  const archiveDir = args.archive !== 'true' ? path.resolve(String(args.archive)) : path.join(evalRoot, 'review-data', 'archive');
  mkdirSync(archiveDir, { recursive: true });
  const file = path.join(archiveDir, `${runId}.jsonl`);
  writeFileSync(file, archive.map(row => JSON.stringify(row)).join('\n') + '\n');
  console.log(`archive: ${archive.length} graded worlds → ${path.relative(root, file)} (npm run eval:rejudge re-judges them)`);
}
const out = args.out ? path.resolve(String(args.out)) : path.join(runDir, 'chat-summary.json');
writeFileSync(out, JSON.stringify({ summary, rows }, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
console.log(`details: ${path.relative(root, out)}`);
// Mock mode with the committed good replies must be all green; anything else reports, never fails CI by itself.
// (The programmatic number: judge items are pending in mock mode by design.)
if (mode === 'mock' && (args.variant || 'good') === 'good' && summary.programmaticPassAt1 !== 1) process.exitCode = 1;
