// 步骤行（AgentToolSteps 收据）的画布面板变体（2026-12-05 v2，TapNow Tapnow2 1:16「⇄ 完成了 2 个操作 · 11s ⌄」）。
// 只有画布里的 Agent 面板（IrisAgentPanel variant="drawer"）提供 'canvas'；主聊天页（variant="page"）不提供，默认 'chat'，写法不变。
import { createContext } from 'react';

export type AgentStepsVariant = 'chat' | 'canvas';
export const AgentStepsVariantContext = createContext<AgentStepsVariant>('chat');

type StepStatus = 'pending' | 'success' | 'error' | 'denied' | undefined;

/** TapNow 的整秒写法：≥1s 才写，四舍五入，最少 1s；一分钟以上「1m 05s」。 */
export function formatCanvasSeconds(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 1000) return '';
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/** 画布面板收据：「完成了 N 个操作」，失败 / 中断写在括号里（整行灰，见 canvasAgentPanelTapnow.css）。 */
export function canvasStepsReceipt(statuses: ReadonlyArray<StepStatus>, language: 'zho' | 'en' = 'zho'): string {
  const total = statuses.length;
  const failed = statuses.filter(status => status === 'error' || status === 'denied').length;
  const pending = statuses.filter(status => !status || status === 'pending').length;
  const finished = total - pending;
  if (language === 'en') {
    const base = `Completed ${pending ? `${finished} of ${total}` : total} action${total === 1 ? '' : 's'}`;
    return base + (failed ? ` (${failed} failed)` : '') + (pending ? ' (stopped)' : '');
  }
  const base = `完成了 ${pending ? `${finished} / ${total}` : total} 个操作`;
  return base + (failed ? `（${failed} 个失败）` : '') + (pending ? '（已中断）' : '');
}
