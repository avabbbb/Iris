// Replay recorded Iris request bodies (scripts/eval-prefix-cache.mjs --dump-dir) against real DeepSeek V4.1 Flash
// on OpenCode Go, and read the provider's own cached_tokens. For each scenario: send turn 1's last request (warms the
// cache), wait, then send turn 2's first request and record how much of its prompt the provider served from cache.
// Usage: NODE_USE_ENV_PROXY=1 node replay-real.mjs <dumpDir> <label> > out.json
import fs from 'node:fs';
import path from 'node:path';

const [dumpDir, label] = process.argv.slice(2);
const BASE = 'https://opencode.ai/inference/go/openai/v1/chat/completions';
const scenarios = ['no-change', 'memory-written', 'skill-installed', 'user-skill-bound'];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function send(body, session) {
  const payload = { ...body, model: 'deepseek-v4.1-flash', stream: false, max_tokens: 16 };
  delete payload.stream_options;
  delete payload.prompt_cache_key;
  const response = await fetch(BASE, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer proxy-managed', 'x-opencode-session': session },
    body: JSON.stringify(payload),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(json).slice(0, 300));
  const u = json.usage || {};
  return { prompt: u.prompt_tokens, cached: u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? null, listCost: u.opencode?.list_cost ?? null };
}

const out = [];
for (const id of scenarios) {
  const requests = JSON.parse(fs.readFileSync(path.join(dumpDir, `${id}.json`), 'utf8'));
  const t1 = requests.filter(r => r.turn === 1).at(-1).body;
  const t2 = requests.filter(r => r.turn === 2)[0].body;
  const session = `iris-cache-report-${label}-${id}-${Date.now()}`;
  const warm = await send(t1, session);
  await sleep(4000);
  const warm2 = await send(t1, session); // second identical send: what a fully warm prefix reads
  await sleep(4000);
  const next = await send(t2, session);
  out.push({ label, scenario: id, turn1: warm, turn1Repeat: warm2, turn2: next });
  console.error(label, id, JSON.stringify(next));
}
console.log(JSON.stringify(out, null, 1));
