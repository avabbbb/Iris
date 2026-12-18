// 外部 Agent（BYOA / Codex 委派）一次运行实际用了多少（2026-12-14）。
// Bridge 每次运行都回 `usage`（成功也回）：来自 codex exec 的 turn.completed（jsonl）或本机会话记录（rollout）；
// 都读不到时 source = 'unknown'，不估算。这里：校验 Bridge 回的形状，并记进现有的 Token 用量账本
// （services/tokenUsage.ts，设置「用量」页），来源 byoa-codex / byoa-claude，带 runId。
// 界面上的短文字在 components/agent/byoaUsageText.ts。
import { recordTokenUsage, recordUsageMissing, type UsageOutcome } from './tokenUsage';

export interface ByoaRunUsage {
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  reasoningOutputTokens: number | null;
  totalTokens: number | null;
  source: 'jsonl' | 'rollout' | 'unknown';
  /** 会话记录 / JSONL 里写的模型名；没有就不填（不猜）。 */
  model?: string;
  /** 接着做的老会话读不到运行前基线：数字是整个会话累计，不只是这一次。 */
  includesEarlierTurns?: boolean;
  authMode?: 'apikey' | 'chatgpt';
  /** 只有 API Key 登录且价目表里有这个模型时才有（估算）。 */
  estimatedCostUsd?: number;
}

export interface ByoaRateWindow { usedPercent: number; windowMins: number | null; resetsAt: number | null }
export interface ByoaRateLimitSnapshot { primary: ByoaRateWindow | null; secondary: ByoaRateWindow | null }
export interface ByoaRateLimits { before: ByoaRateLimitSnapshot | null; after: ByoaRateLimitSnapshot | null }

export type ByoaAgentId = 'codex' | 'claude';

export const BYOA_AGENT_NAME: Record<ByoaAgentId, string> = { codex: 'Codex', claude: 'Claude Code' };

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

/** Bridge 回的 usage → 校验过的对象；形状不对返回 undefined。 */
export function parseByoaUsage(raw: unknown): ByoaRunUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const source = r.source === 'jsonl' || r.source === 'rollout' ? r.source : 'unknown';
  const total = num(r.totalTokens);
  const known = source !== 'unknown' && total !== null;
  return {
    inputTokens: known ? num(r.inputTokens) ?? 0 : null,
    cachedInputTokens: known ? num(r.cachedInputTokens) ?? 0 : null,
    outputTokens: known ? num(r.outputTokens) ?? 0 : null,
    reasoningOutputTokens: known ? num(r.reasoningOutputTokens) ?? 0 : null,
    totalTokens: known ? total : null,
    source: known ? source : 'unknown',
    ...(typeof r.model === 'string' && r.model ? { model: r.model.slice(0, 60) } : {}),
    ...(known && r.includesEarlierTurns === true ? { includesEarlierTurns: true } : {}),
    ...(r.authMode === 'apikey' || r.authMode === 'chatgpt' ? { authMode: r.authMode } : {}),
    ...(known && r.authMode === 'apikey' && num(r.estimatedCostUsd) !== null ? { estimatedCostUsd: num(r.estimatedCostUsd)! } : {}),
  };
}

function parseWindow(raw: unknown): ByoaRateWindow | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const used = num(r.usedPercent);
  if (used === null) return null;
  return { usedPercent: Math.min(100, used), windowMins: num(r.windowMins), resetsAt: num(r.resetsAt) };
}

function parseSnapshot(raw: unknown): ByoaRateLimitSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const primary = parseWindow(r.primary);
  const secondary = parseWindow(r.secondary);
  return primary || secondary ? { primary, secondary } : null;
}

export function parseByoaRateLimits(raw: unknown): ByoaRateLimits | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const before = parseSnapshot(r.before);
  const after = parseSnapshot(r.after);
  return before || after ? { before, after } : undefined;
}

/** 记进 Token 用量账本：有数字记 usage，没有只计一次「未返回 usage」。 */
export function recordByoaUsageToLedger(input: { agent: ByoaAgentId; runId?: string; usage?: ByoaRunUsage; outcome: UsageOutcome }): void {
  const source = input.agent === 'codex' ? 'byoa-codex' : 'byoa-claude';
  const provider = input.agent === 'codex' ? 'codex' : 'claude-code';
  const model = input.usage?.model || BYOA_AGENT_NAME[input.agent];
  const usage = input.usage;
  if (usage && usage.source !== 'unknown' && usage.totalTokens !== null) {
    recordTokenUsage({
      provider,
      model,
      source,
      runId: input.runId,
      outcome: input.outcome,
      usage: {
        inputTokens: usage.inputTokens ?? 0,
        outputTokens: usage.outputTokens ?? 0,
        totalTokens: usage.totalTokens,
        ...(usage.cachedInputTokens ? { cachedInputTokens: usage.cachedInputTokens } : {}),
        ...(usage.reasoningOutputTokens ? { reasoningTokens: usage.reasoningOutputTokens } : {}),
      },
    });
    return;
  }
  recordUsageMissing({ provider, model, source, runId: input.runId, outcome: input.outcome });
}
