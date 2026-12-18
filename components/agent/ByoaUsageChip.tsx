// 外部 Agent（BYOA / Codex 委派）一次运行用了多少（2026-12-14，取代「可能已消耗额度」小签）。
// 有数字就写数字：「Codex · gpt-5.5 · 3.2 万 token」；只有真的读不到时才写「用量未知（可能已消耗）」。
// 失败 / 超时的运行用琥珀小签（不自动重试，重来要多确认一步）；成功的运行是一行安静的小字。
// 文字拼法在 ./byoaUsageText.ts（复用 agentSessionTrace.formatTokens / usageMonitor.formatCost）；数字也记进设置「用量」账本。
import '../../styles/byoaUsageChip.css';
import { useSyncExternalStore } from 'react';
import { byoaExternalRunsStore, byoaLatestRateLimitRun, type ByoaExternalRun } from '../../services/byoaExternalRuns';
import {
  byoaAgentLabel,
  byoaRateLimitText,
  byoaUnknownUsageText,
  byoaUsageText,
  byoaUsageTitle,
} from './byoaUsageText';

type Lang = 'en' | 'zho';
type RunLike = Pick<ByoaExternalRun, 'agent' | 'state' | 'mayHaveSpent' | 'usage' | 'rateLimits'>;

export const BYOA_SPENT_COPY = {
  zho: {
    noRetry: 'Iris 不会自动重试；确认后可手动重新发起。',
    confirmAction: '仍要重新发起',
  },
  en: {
    noRetry: 'Iris will not retry automatically; you can re-run it after confirming.',
    confirmAction: 'Re-run anyway',
  },
} as const;

export function byoaSpentCopy(language: Lang | undefined) {
  return language === 'en' ? BYOA_SPENT_COPY.en : BYOA_SPENT_COPY.zho;
}

/** 失败但可能已花费的运行要琥珀小签；成功 / 不知道的就安静。 */
export function byoaRunNeedsSpendCare(run: RunLike | undefined): boolean {
  return Boolean(run && run.state === 'error' && run.mayHaveSpent);
}

/** 一行文字：有用量写用量；失败且读不到写「Codex · 用量未知（可能已消耗）」；成功又读不到返回 null。 */
export function byoaRunUsageLabel(run: RunLike | undefined, language: Lang, options: { withAgent?: boolean } = {}): string | null {
  if (!run || run.state === 'working') return null;
  const known = byoaUsageText(run.agent, run.usage, language, options);
  if (known) return known;
  if (!byoaRunNeedsSpendCare(run)) return null;
  return options.withAgent === false ? byoaUnknownUsageText(language) : `${byoaAgentLabel(run.agent, run.usage)} · ${byoaUnknownUsageText(language)}`;
}

function runTitle(run: RunLike, language: Lang): string {
  const rate = byoaRateLimitText(run.rateLimits, language);
  return [byoaUsageTitle(run.usage, language), rate].filter(Boolean).join(language === 'zho' ? '；' : '; ');
}

/** 会话行 / 成员页用：失败是琥珀小签，成功是安静小字。没有可说的返回 null。 */
export function ByoaRunUsage({ run, language = 'zho', testId = 'byoa-run-usage', withAgent = true }: { run: RunLike | undefined; language?: Lang; testId?: string; withAgent?: boolean }) {
  const label = byoaRunUsageLabel(run, language, { withAgent });
  if (!run || !label) return null;
  const spent = byoaRunNeedsSpendCare(run);
  return (
    <span className={`byoa-usage${spent ? ' is-spent' : ''}`} data-tip={runTitle(run, language)} data-testid={testId} data-source={run.usage?.source ?? 'unknown'}>
      {label}
    </span>
  );
}

/** 失败运行下面的一行说明（不自动重试）。 */
export function ByoaSpentNote({ language, testId = 'byoa-spent-note' }: { language?: Lang; testId?: string }) {
  return <p className="byoa-spent-note" data-testid={testId}>{byoaSpentCopy(language).noRetry}</p>;
}

/** 重新发起前的确认句：带上上次实际用了多少。 */
export function byoaSpendConfirmText(run: RunLike | undefined, language: Lang): string {
  const used = run ? byoaUsageText(run.agent, run.usage, language, { withAgent: false }) : null;
  const rate = run ? byoaRateLimitText(run.rateLimits, language) : null;
  if (language === 'en') {
    const what = used ? `The last run used ${used}${rate ? ` (${rate})` : ''}` : 'The last run reported no usage and may already have spent credits';
    return `${what}. Running again will spend more. Re-run anyway?`;
  }
  const what = used ? `上次运行用了 ${used}${rate ? `（${rate}）` : ''}` : '上次运行没报用量，可能已经花费额度';
  return `${what}，再次发起会再花一次。确定要重新发起吗？`;
}


function resetClock(ms: number | null, language: Lang): string | null {
  if (!ms) return null;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const hm = d.toLocaleTimeString(language === 'zho' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
  const sameDay = d.toDateString() === new Date().toDateString();
  if (sameDay) return language === 'zho' ? `${hm} 重置` : `resets ${hm}`;
  const md = d.toLocaleDateString(language === 'zho' ? 'zh-CN' : 'en-US', { month: 'numeric', day: 'numeric' });
  return language === 'zho' ? `${md} ${hm} 重置` : `resets ${md} ${hm}`;
}

/**
 * Codex 额度小签：放在输入框底部、和上下文用量小签（.agent-context-meter）同一排、同一个样式，不是新控件。
 * 只有最近一次外部运行读到了 Codex 额度（account/rateLimits/read）才出现；悬停看前后对比、重置时间和每周额度。
 */
export function CodexQuotaMeter({ language = 'zho' }: { language?: Lang }) {
  const runs = useSyncExternalStore(byoaExternalRunsStore.subscribe, byoaExternalRunsStore.getSnapshot, byoaExternalRunsStore.getSnapshot);
  const run = byoaLatestRateLimitRun(runs);
  const now = run?.rateLimits?.after?.primary ?? run?.rateLimits?.before?.primary;
  if (!run || !now) return null;
  const who = byoaAgentLabel(run.agent, run.usage);
  const weekly = run.rateLimits?.after?.secondary ?? run.rateLimits?.before?.secondary ?? null;
  const parts = [
    `${who}：${byoaRateLimitText(run.rateLimits, language)}`,
    resetClock(now.resetsAt, language),
    weekly ? byoaRateLimitText({ before: run.rateLimits?.before?.secondary ? { primary: run.rateLimits.before.secondary, secondary: null } : null, after: run.rateLimits?.after?.secondary ? { primary: run.rateLimits.after.secondary, secondary: null } : null }, language) : null,
    byoaUsageText(run.agent, run.usage, language, { withAgent: false }),
  ].filter(Boolean);
  const short = now.windowMins !== null && Math.abs(now.windowMins - 300) <= 1 ? '5h' : language === 'zho' ? '额度' : 'limit';
  return (
    <span
      className={`agent-context-meter agent-codex-quota${now.usedPercent >= 80 ? ' is-warm' : ''}`}
      data-testid="agent-codex-quota"
      data-tip={parts.join(language === 'zho' ? '；' : '; ')}
    >
      {`${who} · ${short} ${Math.round(now.usedPercent)}%`}
    </span>
  );
}
