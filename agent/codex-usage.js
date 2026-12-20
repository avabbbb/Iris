/**
 * 外部 Agent 一次运行实际用了多少（`agent/codex-usage.js`，2026-12-14）。
 *
 * 来源按可信度：
 *   1. `codex exec --json` 的 `turn.completed.usage`（source: 'jsonl'）。注意它是这个 exec 进程里看到的累计
 *      （codex-rs/exec/src/event_processor_with_jsonl_output.rs：ThreadTokenUsageUpdated 的 total 从 0 起算差值），
 *      接着做（resume）一条老会话时会把之前几轮也算进来，所以要减掉运行前从会话记录里读到的基线。
 *   2. 失败 / 超时被杀时没有 turn.completed：按 `thread.started` 的 thread_id 找本机会话记录
 *      `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-*-<threadId>.jsonl`，取最后一条 token_count 的
 *      `total_token_usage`，减掉运行前基线（source: 'rollout'）。
 *   3. 都没有：source: 'unknown'，不估算。
 * 模型名只取会话记录 turn_context 里写的（Claude 取 stream-json 的 init / result），没有就不填，不猜。
 *
 * 额度百分比（可选）：`codex app-server` 的 `account/rateLimits/read`，运行前后各读一次，限时，失败就不带。
 * API Key 登录（auth.json 的 auth_mode / OPENAI_API_KEY）才给美元估算，而且只在价目表里有这个模型时给。
 *
 * 思路参考 Orca（stablyai/orca，MIT）的 codex-usage/*：rollout token_count 取差、auth 模式判断、
 * rate-limit 窗口按时长分 5 小时 / 每周；代码为本仓库重写，价目表数字取自其 codex-model-pricing.ts（MIT）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const THREAD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
const MAX_ROLLOUT_READ_BYTES = 16 * 1024 * 1024;
const MAX_DAY_DIRS = 400;
const RATE_LIMIT_TIMEOUT_MS = 4000;

/** USD / 百万 token。只放常见几个；没有的模型就只显示 token，不估算。来源见文件头。 */
export const CODEX_PRICE_TABLE = {
  'gpt-5': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5-codex': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5.1': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5.1-codex': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5.1-codex-mini': { input: 0.25, cachedInput: 0.025, output: 2 },
  'gpt-5.2': { input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.2-codex': { input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.3-codex': { input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.4': { input: 2.5, cachedInput: 0.25, output: 15 },
  'gpt-5.4-mini': { input: 0.75, cachedInput: 0.075, output: 4.5 },
  'gpt-5.5': { input: 5, cachedInput: 0.5, output: 30 },
};

const n = value => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/** Codex / OpenAI 风格 usage → 统一字段。input 含缓存命中，output 含推理。全 0 或不是对象返回 null。 */
export function normalizeCodexUsage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const inputTokens = n(raw.input_tokens ?? raw.inputTokens);
  const cachedInputTokens = Math.min(n(raw.cached_input_tokens ?? raw.cache_read_input_tokens ?? raw.cachedInputTokens), inputTokens || Infinity);
  const outputTokens = n(raw.output_tokens ?? raw.outputTokens);
  const reasoningOutputTokens = n(raw.reasoning_output_tokens ?? raw.reasoningOutputTokens);
  if (!inputTokens && !cachedInputTokens && !outputTokens && !reasoningOutputTokens) return null;
  return { inputTokens, cachedInputTokens: Number.isFinite(cachedInputTokens) ? cachedInputTokens : 0, outputTokens, reasoningOutputTokens };
}

/** 本次 = 之后 − 之前；任何一项倒退（压缩 / 重写过计数）就认为没法减，返回 null。 */
export function subtractCodexUsage(after, before) {
  if (!after) return null;
  if (!before) return after;
  const keys = ['inputTokens', 'cachedInputTokens', 'outputTokens', 'reasoningOutputTokens'];
  if (keys.some(key => after[key] < before[key])) return null;
  return Object.fromEntries(keys.map(key => [key, after[key] - before[key]]));
}

export function codexHomeDir(env = process.env) {
  const fromEnv = String(env.CODEX_HOME || '').trim();
  return fromEnv ? path.resolve(fromEnv) : path.join(os.homedir(), '.codex');
}

/** 在 `<home>/sessions/YYYY/MM/DD/` 与 `<home>/archived_sessions/` 里找 `*-<threadId>.jsonl`（新的日期先找）。 */
export function findCodexRolloutFile(threadId, codexHome) {
  if (!THREAD_ID_RE.test(String(threadId || ''))) return null;
  const suffix = `${threadId}.jsonl`;
  const list = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
  const match = dir => {
    const hit = list(dir).find(entry => entry.isFile() && entry.name.startsWith('rollout-') && entry.name.endsWith(suffix));
    return hit ? path.join(dir, hit.name) : null;
  };
  const sessions = path.join(codexHome, 'sessions');
  const desc = dir => list(dir).filter(entry => entry.isDirectory() && /^\d+$/.test(entry.name)).map(entry => entry.name).sort().reverse();
  let scanned = 0;
  for (const year of desc(sessions)) {
    for (const month of desc(path.join(sessions, year))) {
      for (const day of desc(path.join(sessions, year, month))) {
        if (++scanned > MAX_DAY_DIRS) return match(path.join(codexHome, 'archived_sessions'));
        const hit = match(path.join(sessions, year, month, day));
        if (hit) return hit;
      }
    }
  }
  return match(sessions) || match(path.join(codexHome, 'archived_sessions'));
}

function readTail(file) {
  const stat = fs.statSync(file);
  if (stat.size <= MAX_ROLLOUT_READ_BYTES) return fs.readFileSync(file, 'utf8');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(MAX_ROLLOUT_READ_BYTES);
    fs.readSync(fd, buf, 0, buf.length, stat.size - buf.length);
    const text = buf.toString('utf8');
    return text.slice(text.indexOf('\n') + 1); // 丢掉被截断的第一行
  } finally {
    fs.closeSync(fd);
  }
}

/** 会话记录里最后的累计用量与模型名。读不到返回 null。 */
export function readCodexRolloutTotals(file) {
  if (!file) return null;
  let text;
  try { text = readTail(file); } catch { return null; }
  let totals = null;
  let model = null;
  for (const line of text.split('\n')) {
    if (!line.includes('token_count') && !line.includes('turn_context')) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    const payload = rec?.payload;
    if (!payload || typeof payload !== 'object') continue;
    if (rec.type === 'turn_context' && typeof payload.model === 'string' && payload.model) model = payload.model;
    if (rec.type === 'event_msg' && payload.type === 'token_count') {
      const usage = normalizeCodexUsage(payload.info?.total_token_usage);
      if (usage) totals = usage;
    }
  }
  return totals || model ? { totals, model } : null;
}

/** codex exec --json 里最后一个 turn.completed 的 usage。 */
export function usageFromCodexEvents(events) {
  const done = [...(events || [])].reverse().find(ev => ev?.type === 'turn.completed' && ev.usage);
  return done ? normalizeCodexUsage(done.usage) : null;
}

/** Claude Code stream-json：result 事件带 usage，init / assistant 事件带 model。 */
export function usageFromClaudeEvents(events) {
  const list = events || [];
  const result = [...list].reverse().find(ev => ev?.type === 'result' && ev.usage);
  const init = list.find(ev => ev?.type === 'system' && typeof ev.model === 'string');
  const usage = result ? normalizeCodexUsage({
    input_tokens: n(result.usage.input_tokens) + n(result.usage.cache_read_input_tokens) + n(result.usage.cache_creation_input_tokens),
    cached_input_tokens: result.usage.cache_read_input_tokens,
    output_tokens: result.usage.output_tokens,
  }) : null;
  return { usage, model: init?.model || null };
}

/** auth.json 只看登录方式，不读、不回传任何密钥。 */
export function readCodexAuthMode(codexHome) {
  let auth;
  try { auth = JSON.parse(fs.readFileSync(path.join(codexHome, 'auth.json'), 'utf8')); } catch { return null; }
  if (!auth || typeof auth !== 'object') return null;
  if (typeof auth.auth_mode === 'string') return /api.?key/i.test(auth.auth_mode) ? 'apikey' : 'chatgpt';
  if (auth.OPENAI_API_KEY) return 'apikey';
  if (auth.tokens) return 'chatgpt';
  return null;
}

/** 只在 API Key 登录且价目表有这个模型时给估算（美元）。 */
export function estimateCodexCostUsd(usage, model, authMode) {
  if (authMode !== 'apikey' || !usage || !model) return null;
  const rates = CODEX_PRICE_TABLE[String(model).toLowerCase()];
  if (!rates) return null;
  const uncached = Math.max(0, usage.inputTokens - usage.cachedInputTokens);
  const cost = (uncached * rates.input + usage.cachedInputTokens * rates.cachedInput + usage.outputTokens * rates.output) / 1_000_000;
  return Math.round(cost * 10000) / 10000;
}

/** 运行前：接着做的会话先记下基线（会话累计）。 */
export function codexUsageBaseline(threadId, codexHome) {
  if (!threadId) return null;
  return readCodexRolloutTotals(findCodexRolloutFile(threadId, codexHome))?.totals || null;
}

/**
 * 运行后算本次用量。永远返回一个对象：
 * { inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens, totalTokens, source, model?, includesEarlierTurns?, authMode?, estimatedCostUsd? }
 * source = 'unknown' 时各项为 null。
 */
export function resolveCodexRunUsage({ events, threadId, resumed, baseline, codexHome }) {
  const rollout = threadId ? readCodexRolloutTotals(findCodexRolloutFile(threadId, codexHome)) : null;
  const model = rollout?.model || null;
  const fromJsonl = usageFromCodexEvents(events);
  let usage = null;
  let source = 'unknown';
  let includesEarlierTurns = false;
  if (fromJsonl) {
    source = 'jsonl';
    if (resumed && baseline) usage = subtractCodexUsage(fromJsonl, baseline);
    if (!usage) { usage = fromJsonl; includesEarlierTurns = Boolean(resumed); }
  } else if (rollout?.totals) {
    source = 'rollout';
    if (resumed) {
      usage = baseline ? subtractCodexUsage(rollout.totals, baseline) : null;
      if (!usage) { usage = rollout.totals; includesEarlierTurns = true; }
    } else {
      usage = rollout.totals; // 新会话：会话累计就是本次
    }
  }
  const authMode = readCodexAuthMode(codexHome);
  return finishUsage(usage, source, { model, includesEarlierTurns, authMode, estimatedCostUsd: estimateCodexCostUsd(usage, model, authMode) });
}

export function finishUsage(usage, source, extra = {}) {
  const base = usage
    ? { ...usage, totalTokens: usage.inputTokens + usage.outputTokens, source }
    : { inputTokens: null, cachedInputTokens: null, outputTokens: null, reasoningOutputTokens: null, totalTokens: null, source: 'unknown' };
  const out = { ...base };
  if (extra.model) out.model = extra.model;
  if (usage && extra.includesEarlierTurns) out.includesEarlierTurns = true;
  if (extra.authMode) out.authMode = extra.authMode;
  if (typeof extra.estimatedCostUsd === 'number') out.estimatedCostUsd = extra.estimatedCostUsd;
  return out;
}

function mapWindow(raw) {
  if (!raw || typeof raw.usedPercent !== 'number' || !Number.isFinite(raw.usedPercent)) return null;
  const resetsAt = typeof raw.resetsAt === 'number' && raw.resetsAt > 0 ? raw.resetsAt * 1000 : null; // Codex 给的是秒
  return {
    usedPercent: Math.min(100, Math.max(0, Math.round(raw.usedPercent * 10) / 10)),
    windowMins: typeof raw.windowDurationMins === 'number' ? raw.windowDurationMins : null,
    resetsAt,
  };
}

/** `account/rateLimits/read` 的结果 → { primary, secondary }；都读不到返回 null。 */
export function mapCodexRateLimits(result) {
  const limits = result?.rateLimits;
  const primary = mapWindow(limits?.primary);
  const secondary = mapWindow(limits?.secondary);
  return primary || secondary ? { primary, secondary } : null;
}

/**
 * 限时读一次额度；任何失败都返回 null，不抛。
 * callImpl = agent/codex-threads.js 的 codexAppServerCall（由 agent/index.js 注入，免得本文件和 codex-threads 互相 import）。
 */
export async function readCodexRateLimits(options = {}) {
  const timeoutMs = Number(options.timeoutMs) || RATE_LIMIT_TIMEOUT_MS;
  try {
    const call = options.callImpl;
    if (typeof call !== 'function') return null;
    const work = call([{ method: 'account/rateLimits/read', params: {} }], { ...options.callOptions, timeoutMs });
    let timer;
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs + 200); });
    const res = await Promise.race([work.catch(() => null), timeout]);
    clearTimeout(timer);
    return Array.isArray(res) ? mapCodexRateLimits(res[0]) : null;
  } catch {
    return null;
  }
}
