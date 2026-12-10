// 真实 codex-cli 0.175.0 二进制（未登录、无 API key → 只会拿到 401，不产生任何付费调用），
// 走仓库里真实的 delegateToExternalAgent，看是否卡在 "Reading additional input from stdin..."。
// 用法: node real-codex-stdin.mjs <repoDir> <label>
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [repo, label] = process.argv.slice(2);
process.env.PATH = `/tmp/cx/pathbin:${process.env.PATH}`; process.env.HOME = fs.mkdtempSync('/workspace/work/byoa-bridge-f4/h-');
for (const k of Object.keys(process.env)) if (/OPENAI|CODEX_API/i.test(k)) delete process.env[k];
const { delegateToExternalAgent } = await import(path.join(repo, 'agent/external-agent-bridge.js'));
const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'real-codex-'));
const t0 = Date.now(); let rec;
try { const r = await delegateToExternalAgent({ agent: 'codex', approved: true, authorizedDir: proj, prompt: 'say hi', timeoutMs: 30000 }, {});
  rec = { threw: false, ok: r.ok, exitCode: r.exitCode, lastEvents: r.events.slice(-2), stderrTail: (r.stderr||'').slice(-300) };
} catch (e) { rec = { threw: true, code: e.code, message: e.message }; }
rec.wallMs = Date.now() - t0; rec.label = label; rec.binary = 'codex-cli 0.175.0 (real, not signed in)';
console.log(JSON.stringify(rec, null, 2).split(proj).join('<PROJ>'));
fs.rmSync(proj, { recursive: true, force: true }); fs.rmSync(process.env.HOME, { recursive: true, force: true });
