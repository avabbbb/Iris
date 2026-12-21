#!/usr/bin/env node
// Prefix-cache check (2026-12-21): does the system prompt + tool catalog stay byte-identical across turns when only
// session state changes? Replays the real kernel offline (scripts/bench/prefix-cache-entry.ts) against a local fake
// OpenAI-compatible server that records every request. No model call, no canvas, no product change.
//
//   npm run eval:prefix-cache [-- --json FILE] [--dump-dir DIR]   (--dump-dir writes every recorded request body)
//
// For each scenario it compares the last request of turn 1 with the first request of turn 2 (and, for tool
// expansion, the requests inside turn 1) using eval/lib/prefix-cache.mjs, and reports the first differing token
// (estimated: CJK 1 token per char, other text 4 chars per token). Scenarios marked `mustHold` are the contract the
// kernel already documents (memory and turn context ride in the user message); the run exits 1 if one breaks.
// tools-expanded is a finding: lazy tool loading grows the tool list once, inside the first turn that needs it.
// (skill-installed and user-skill-bound became must-hold on 2026-12-21, see services/promptCacheEngine.ts.)
import { build } from 'esbuild';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { viteShimPlugins } from './bench/esbuild-vite-shims.mjs';
import { comparePrefix, inTrailingUserMessage } from '../eval/lib/prefix-cache.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = name => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : undefined; };
const outDir = path.join(root, '.tmp', 'bench');
fs.mkdirSync(outDir, { recursive: true });

export const SCENARIOS = [
  { id: 'no-change', mustHold: true, needle: null },
  { id: 'memory-written', mustHold: true, needle: '品牌色 #FF6A00' },
  { id: 'turn-context-changed', mustHold: true, needle: null },
  { id: 'skill-installed', mustHold: true, needle: 'poster-kit' },
  { id: 'user-skill-bound', mustHold: true, needle: '我的海报规范' },
  { id: 'tools-expanded', mustHold: false, needle: null },
];

let requests = [];
let turn = 0;
let script = [];
const sse = (res, chunks) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const chunk of chunks) res.write('data: ' + JSON.stringify(chunk) + '\n\n');
  res.end('data: [DONE]\n\n');
};
const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', chunk => { raw += chunk; });
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    requests.push({ turn, body });
    const next = script.shift();
    if (next === 'tools_load') {
      sse(res, [
        { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_load_1', type: 'function', function: { name: 'iris_tools_load', arguments: '' } }] } }] },
        { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '{"families":["canvas"]}' } }] } }] },
        { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage },
      ]);
      return;
    }
    sse(res, [
      { choices: [{ index: 0, delta: { content: '好的。' } }] },
      { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage },
    ]);
  });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const route = { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1', model: 'mock-model', apiKey: 'mock' };

const bundle = path.join(outDir, 'prefix-cache-entry.mjs');
await build({
  entryPoints: [path.join(root, 'scripts/bench/prefix-cache-entry.ts')],
  bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: bundle, logLevel: 'error',
  alias: { localforage: path.join(root, 'scripts/bench/localforage-shim.ts') },
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  loader: { '.md': 'text' },
  define: { 'import.meta.env': '{}' },
  plugins: viteShimPlugins(),
});
const entry = await import(pathToFileURL(bundle).href + '?t=' + Date.now());

const results = [];
for (const scenario of SCENARIOS) {
  requests = []; turn = 0;
  script = scenario.id === 'tools-expanded' ? ['tools_load'] : [];
  const change = await entry.runScenario(route, scenario.id, n => { turn = n; });
  if (opt('dump-dir')) { fs.mkdirSync(opt('dump-dir'), { recursive: true }); fs.writeFileSync(path.join(opt('dump-dir'), `${scenario.id}.json`), JSON.stringify(requests, null, 1)); }
  const turn1 = requests.filter(request => request.turn === 1);
  const turn2 = requests.filter(request => request.turn === 2);
  const across = comparePrefix(turn1.at(-1).body, turn2[0].body);
  const within = turn1.length > 1 ? comparePrefix(turn1[0].body, turn1[1].body) : null;
  const trailing = scenario.needle ? inTrailingUserMessage(turn2[0].body, scenario.needle) : null;
  const holds = across.systemIdentical && across.toolsIdentical && across.historyStable;
  results.push({ id: scenario.id, change, mustHold: scenario.mustHold, holds, requests: { turn1: turn1.length, turn2: turn2.length }, acrossTurns: across, withinTurn1: within, changeInTrailingUserMessage: trailing });
}
server.close();

const report = {
  check: 'prefix-cache', generatedBy: 'scripts/eval-prefix-cache.mjs', toolLoading: 'lazy (product default)',
  tokenizer: 'approx-cjk1-latin4 (CJK 1 token per char, other text 4 chars per token; not the provider tokenizer)',
  scenarios: results,
  broken: results.filter(result => result.mustHold && !result.holds).map(result => result.id),
};
const out = opt('json') ? path.resolve(opt('json')) : path.join(outDir, 'prefix-cache.json');
fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
for (const result of results) {
  const a = result.acrossTurns;
  const line = result.holds
    ? `stable (system ≈${a.systemTokens} tok + tools ≈${a.toolsTokens} tok byte-identical, history kept)`
    : `prefix changes at ${a.firstDiff}, token ≈${a.firstDiffToken} of ≈${a.requestTokens} → ≈${a.uncachedFromChange} tok re-billed uncached`;
  const inside = result.withinTurn1 && !result.withinTurn1.prefixStable ? ` · inside turn 1: ${result.withinTurn1.firstDiff} changes at token ≈${result.withinTurn1.firstDiffToken}` : '';
  const notice = result.changeInTrailingUserMessage === null ? '' : ` · change in trailing user message: ${result.changeInTrailingUserMessage}`;
  console.log(`${result.mustHold ? 'MUST ' : 'FIND '} ${result.id.padEnd(22)} ${line}${inside}${notice}`);
}
console.log(`report → ${path.relative(root, out)}`);
if (report.broken.length) { console.error(`prefix contract broken: ${report.broken.join(', ')}`); process.exit(1); }
process.exit(0);
