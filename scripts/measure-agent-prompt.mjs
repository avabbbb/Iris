#!/usr/bin/env node
// 测量 Agent 首轮请求的固定开销：系统提示词 + 工具定义的序列化字符数与近似 token。
// 不调任何模型：起一个本地假 OpenAI 兼容服务，记录内核发出的第一份请求体后直接回一句话结束。
//
//   node scripts/measure-agent-prompt.mjs [--mode lazy|eager|both] [--json out.json] [--dump-dir dir]
//
// --dump-dir：把每种模式的第一份请求体原样写出（便于用 DeepSeek tokenizer 精确计数）。
// 另外固定跑一次「两个项目、各带不同项目记忆」的首轮，报告两者的 system + tools 前缀是否逐字相同
// （crossProjectPrefix.identical：项目记忆不进系统提示词时应为 true）。
//
// 近似 token：CJK 字符按 1 token/字，其余按 4 字符/token（DeepSeek / OpenAI 中英混排的常用估法）；
// 同时给出 chars/3 的粗估，便于和 bench-agent 的 mock 口径对照。
import { build } from 'esbuild';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { viteShimPlugins } from './bench/esbuild-vite-shims.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = name => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : undefined; };
const modes = (opt('mode') || 'both') === 'both' ? ['eager', 'lazy'] : [opt('mode')];
const outDir = path.join(root, '.tmp', 'bench');
fs.mkdirSync(outDir, { recursive: true });

export function approxTokens(text) {
  let cjk = 0;
  for (const ch of text) if (/[\u3000-\u9fff\uff00-\uffef]/u.test(ch)) cjk += 1;
  return Math.round(cjk + (text.length - cjk) / 4);
}

const bodies = [];
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', () => {
    bodies.push(JSON.parse(raw || '{}'));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: '好' } }] }) + '\n\n');
    res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) + '\n\n');
    res.end('data: [DONE]\n\n');
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port + '/v1';

const bundle = path.join(outDir, 'agent-prompt-size-entry.mjs');
// ?raw 与 import.meta.glob 都在打包时展开（scripts/bench/esbuild-vite-shims.mjs，与 bench-agent 同一份插件）。
// 以前这里从 bench-agent.mjs 源码里切出插件，只认 ?raw，agentSkillCatalog 的 import.meta.glob 在 Node 下报
// "import.meta.glob is not a function"。
await build({
  entryPoints: [path.join(root, 'scripts/bench/agent-prompt-size-entry.ts')],
  bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: bundle, logLevel: 'error',
  alias: { localforage: path.join(root, 'scripts/bench/localforage-shim.ts') },
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  loader: { '.md': 'text' },
  define: { 'import.meta.env': '{}' },
  plugins: viteShimPlugins(),
});
const entry = await import(pathToFileURL(bundle).href + '?t=' + Date.now());
const route = { provider: 'openai-compatible', baseUrl: url, model: 'mock-model', apiKey: 'mock' };
const prompt = '把画布上的 12 张奶蛙表情排成 4×3 展示板，再做一个轮流眨眼的 HTML 动画节点。';

const report = {};
for (const mode of modes) {
  bodies.length = 0;
  await entry.firstTurn(route, prompt, { toolLoading: mode });
  const body = bodies[0];
  const system = (body.messages || []).filter(m => m.role === 'system').map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
  const tools = JSON.stringify(body.tools || []);
  const perTool = Object.fromEntries((body.tools || []).map(t => [t.function?.name, approxTokens(JSON.stringify(t))]));
  const rest = JSON.stringify((body.messages || []).filter(m => m.role !== 'system'));
  if (process.env.DUMP_SYSTEM) fs.writeFileSync(path.join(outDir, `system-${mode}.txt`), system);
  if (opt('dump-dir')) { fs.mkdirSync(opt('dump-dir'), { recursive: true }); fs.writeFileSync(path.join(opt('dump-dir'), `body-${mode}.json`), JSON.stringify(body)); }
  report[mode] = {
    toolCount: (body.tools || []).length,
    toolNames: (body.tools || []).map(t => t.function?.name),
    perToolTokens: perTool,
    systemChars: system.length, systemTokens: approxTokens(system),
    toolsChars: tools.length, toolsTokens: approxTokens(tools),
    messagesChars: rest.length, messagesTokens: approxTokens(rest),
    totalChars: system.length + tools.length + rest.length,
    totalTokens: approxTokens(system) + approxTokens(tools) + approxTokens(rest),
    totalTokensChars3: Math.round((system.length + tools.length + rest.length) / 3),
  };
}
// 跨项目前缀：两个项目各有不同的项目记忆，比较首轮请求的 system + tools 是否逐字相同。
{
  const prefixes = [];
  for (const [projectId, memoryText] of [['measure-a', '画幅统一 9:16，主角是奶蛙'], ['measure-b', '品牌色 #FF6A00，所有海报 4:5']]) {
    bodies.length = 0;
    await entry.firstTurn(route, prompt, { toolLoading: 'lazy', projectId, memoryText });
    const body = bodies[0];
    const system = (body.messages || []).filter(m => m.role === 'system').map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
    const user = JSON.stringify((body.messages || []).filter(m => m.role === 'user'));
    prefixes.push({ projectId, system, tools: JSON.stringify(body.tools || []), memoryInSystem: system.includes(memoryText), memoryInUser: user.includes(memoryText) });
  }
  report.crossProjectPrefix = {
    identical: prefixes[0].system === prefixes[1].system && prefixes[0].tools === prefixes[1].tools,
    projects: prefixes.map(p => ({ projectId: p.projectId, systemChars: p.system.length, memoryInSystem: p.memoryInSystem, memoryInUser: p.memoryInUser })),
  };
}
server.close();
const out = opt('json');
if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
for (const [mode, r] of Object.entries(report)) {
  if (mode === 'crossProjectPrefix') { console.log(`cross-project system+tools prefix identical: ${r.identical} (${r.projects.map(p => `${p.projectId}: memory in system=${p.memoryInSystem}, in user msg=${p.memoryInUser}`).join('; ')})`); continue; }
  console.log(`${mode.padEnd(6)} tools=${String(r.toolCount).padStart(2)}  system ${r.systemChars} chars ≈${r.systemTokens} tok · tools ${r.toolsChars} chars ≈${r.toolsTokens} tok · first-turn total ≈${r.totalTokens} tok (chars/3 ≈${r.totalTokensChars3})`);
}
process.exit(0);
