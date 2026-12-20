// 外部 Agent 本次用量 / 额度的短文字（2026-12-14）：会话行、确认句、底部额度小签共用。
// 复用 agentSessionTrace.formatTokens（中文「3.2 万」）与 usageMonitor.formatCost。
import { formatTokens } from '../workflow/agentSessionTrace';
import { formatCost } from '../../utils/usageMonitor';
import { BYOA_AGENT_NAME, type ByoaAgentId, type ByoaRateLimits, type ByoaRunUsage } from '../../services/byoaUsage';

type Lang = 'zho' | 'en';

/** 「5 小时」「每周」；其他时长写分钟 / 天。 */
function windowName(mins: number | null, language: Lang): string {
  if (mins !== null && Math.abs(mins - 300) <= 1) return language === 'zho' ? '5 小时额度' : '5h limit';
  if (mins !== null && Math.abs(mins - 10080) <= 1) return language === 'zho' ? '每周额度' : 'weekly limit';
  if (mins !== null && mins >= 1440) return language === 'zho' ? `${Math.round(mins / 1440)} 天额度` : `${Math.round(mins / 1440)}d limit`;
  if (mins !== null) return language === 'zho' ? `${mins} 分钟额度` : `${mins}m limit`;
  return language === 'zho' ? '额度' : 'limit';
}

const pct = (value: number) => `${Math.round(value)}%`;

/** 主窗口（通常是 5 小时）：「5 小时额度 42% → 45%」；只有之后的读数时「5 小时额度 45%」。 */
export function byoaRateLimitText(limits: ByoaRateLimits | undefined, language: Lang): string | null {
  const after = limits?.after?.primary ?? null;
  const before = limits?.before?.primary ?? null;
  const win = after ?? before;
  if (!win) return null;
  const name = windowName(win.windowMins, language);
  if (before && after) return `${name} ${pct(before.usedPercent)} → ${pct(after.usedPercent)}`;
  return `${name} ${pct(win.usedPercent)}`;
}

/** 「Codex · gpt-5.5」；不知道模型就只写 Agent 名。 */
export function byoaAgentLabel(agent: ByoaAgentId, usage?: ByoaRunUsage): string {
  return usage?.model ? `${BYOA_AGENT_NAME[agent]} · ${usage.model}` : BYOA_AGENT_NAME[agent];
}

/**
 * 会话行一句话：「Codex · gpt-5.5 · 3.2 万 token」，API Key 登录加「约 $0.12（估算）」，
 * 读不到基线的老会话写「会话累计 …」。不知道用量返回 null（调用方显示「用量未知」）。
 */
export function byoaUsageText(agent: ByoaAgentId, usage: ByoaRunUsage | undefined, language: Lang, options: { withAgent?: boolean } = {}): string | null {
  if (!usage || usage.source === 'unknown' || usage.totalTokens === null) return null;
  const tokens = language === 'zho' ? `${formatTokens(usage.totalTokens, 'zho')} token` : `${formatTokens(usage.totalTokens)} tokens`;
  const amount = usage.includesEarlierTurns ? (language === 'zho' ? `会话累计 ${tokens}` : `${tokens} (whole session)`) : tokens;
  const cost = typeof usage.estimatedCostUsd === 'number'
    ? (language === 'zho' ? `约 ${formatCost(usage.estimatedCostUsd * 100, 'USD')}（估算）` : `~${formatCost(usage.estimatedCostUsd * 100, 'USD')} (est.)`)
    : null;
  const who = options.withAgent === false ? usage.model : byoaAgentLabel(agent, usage);
  return [who, amount, cost].filter(Boolean).join(' · ');
}

/** 悬停说明：输入 / 缓存 / 输出 / 推理 + 来源。 */
export function byoaUsageTitle(usage: ByoaRunUsage | undefined, language: Lang): string {
  if (!usage || usage.source === 'unknown' || usage.totalTokens === null) {
    return language === 'zho'
      ? '这次运行没有报告用量，会话记录里也没找到；外部 Agent 可能已经花费额度，Iris 不会自动重试。'
      : 'This run reported no usage and none was found in the session log; the agent may already have spent credits. Iris will not retry automatically.';
  }
  const f = (value: number | null) => (value ?? 0).toLocaleString('en-US');
  const from = usage.source === 'jsonl'
    ? (language === 'zho' ? '来自运行输出' : 'from run output')
    : (language === 'zho' ? '来自本机会话记录' : 'from local session log');
  return language === 'zho'
    ? `输入 ${f(usage.inputTokens)}（缓存 ${f(usage.cachedInputTokens)}）· 输出 ${f(usage.outputTokens)}（推理 ${f(usage.reasoningOutputTokens)}）· ${from}${usage.estimatedCostUsd !== undefined ? ' · 金额按公开价目估算，以账单为准' : ''}`
    : `Input ${f(usage.inputTokens)} (cached ${f(usage.cachedInputTokens)}) · output ${f(usage.outputTokens)} (reasoning ${f(usage.reasoningOutputTokens)}) · ${from}${usage.estimatedCostUsd !== undefined ? ' · cost estimated from public prices' : ''}`;
}

export function byoaUnknownUsageText(language: Lang): string {
  return language === 'zho' ? '用量未知（可能已消耗）' : 'Usage unknown (may have spent)';
}
