// 对话里的「改动」回执卡（2026-12-20，Raycast taste P1-1）：结构照 Raycast 的 Changes 卡——头部「改动」+ 等宽计数，
// 下面最多 4 行节点（+ / − / ~ · 名字 · 改了什么），这一轮还在跑时右上角一条细进度线。颜色用 Iris 的 mint / coral / sun，圆角用 Iris token。
// 动作都复用现有的：定位节点 = Hub 的 focusNodes（InfiniteWorkflow 注册）；查看对比 = 打开 Timeline 并展开这条 rev；
// 恢复到这里 = 打开 Timeline 并摊开它原有的恢复确认框（restoreWorkflowToChangeSet 那一套，不另做恢复）。
import { Crosshair, GitCompare, History } from 'lucide-react';
import { useStudioHubStore } from '../../stores/useStudioHubStore';
import { translations } from '../../utils/translations';
import { describeWorkflowRestore } from '../workflow/timelineActions';
import type { WorkflowNode } from '../workflow/types';
import type { TurnChangeReceipt } from './agentTurnReceipts';
import '../../styles/agentTurnReceipts.css';

/** 卡片里最多列几个节点，其余折成「还有 N 个节点」。 */
export const CHANGES_CARD_VISIBLE_ROWS = 4;
const MARKER = { '+': '+', '-': '−', '~': '~' } as const;

const COPY = {
  zho: {
    title: '改动',
    label: (added: number, removed: number, updated: number) => `改动：新增 ${added} 个、删除 ${removed} 个、修改 ${updated} 个节点`,
    running: '这一轮还在改',
    more: (count: number) => `还有 ${count} 个节点`,
    links: '连线',
    linkCount: (count: number) => `${count} 条`,
    focus: '定位节点',
    focusGone: '这些节点已经不在画布上',
    diff: '查看对比',
    diffTitle: '在 Timeline 里展开这一轮的改动',
    restore: '恢复到这里',
    by: '含',
  },
  en: {
    title: 'Changes',
    label: (added: number, removed: number, updated: number) => `Changes: ${added} added, ${removed} removed, ${updated} changed nodes`,
    running: 'This turn is still editing',
    more: (count: number) => `${count} more nodes`,
    links: 'Links',
    linkCount: (count: number) => `${count}`,
    focus: 'Locate nodes',
    focusGone: 'These nodes are no longer on the canvas',
    diff: 'View diff',
    diffTitle: 'Expand this turn in the Timeline',
    restore: 'Restore to here',
    by: 'with',
  },
} as const;

export function AgentChangesCard({ receipt, projectId, nodes, running = false, language = 'zho', onFocusNode }: {
  receipt: TurnChangeReceipt;
  projectId: string;
  /** 当前画布节点：只定位还在画布上的节点。 */
  nodes?: readonly WorkflowNode[];
  /** 这一轮还在跑（显示进度线，计数随写入更新）。 */
  running?: boolean;
  language?: 'en' | 'zho';
  /** 没有 Hub 的 focusNodes 时退回面板的单节点定位。 */
  onFocusNode?: (nodeId: string) => void;
}) {
  const copy = COPY[language];
  const timelineCopy = translations[language].canvasTimeline;
  const { counts, rows } = receipt;
  const live = new Set((nodes || []).map(node => node.id));
  const focusIds = rows.filter(row => row.marker !== '-' && live.has(row.id)).map(row => row.id);
  const restoreInfo = running ? null : describeWorkflowRestore(projectId, receipt.lastChangeSetId);
  const restoreTitle = running ? copy.running
    : restoreInfo?.ok ? timelineCopy.restore
    : restoreInfo?.reason === 'latest' ? timelineCopy.restoreLatest
    : restoreInfo?.reason === 'undone' ? timelineCopy.restoreUndone
    : timelineCopy.restoreUnavailable;
  const shown = rows.slice(0, CHANGES_CARD_VISIBLE_ROWS);
  const label = copy.label(counts.added, counts.removed, counts.updated);

  const focus = () => {
    if (!focusIds.length) return;
    const handler = useStudioHubStore.getState().handlers.focusNodes;
    if (handler?.(projectId, focusIds)) return;
    onFocusNode?.(focusIds[0]);
  };

  return (
    <section className="agent-changes" data-testid="agent-changes-card" data-running={running ? 'true' : 'false'} aria-label={label}>
      <header className="agent-changes__head">
        <span className="agent-changes__title">{copy.title}</span>
        <span className="agent-changes__counts" data-testid="agent-changes-counts" data-tip={label}>
          {counts.added > 0 && <span data-kind="add">+{counts.added}</span>}
          {counts.removed > 0 && <span data-kind="remove">−{counts.removed}</span>}
          {counts.updated > 0 && <span data-kind="change">~{counts.updated}</span>}
        </span>
        {receipt.agents.length > 0 && <span className="agent-changes__agents" data-tip={receipt.agents.join('、')}>· {copy.by} {receipt.agents.join('、')}</span>}
        {running
          ? <span className="agent-changes__progress" role="progressbar" aria-label={copy.running} data-testid="agent-changes-progress"><i /></span>
          : <span className="agent-changes__rev">rev {receipt.revision}</span>}
      </header>
      <ul className="agent-changes__rows" data-testid="agent-changes-rows">
        {shown.map(row => (
          <li key={row.marker + row.id} className="agent-changes__row" data-marker={row.marker === '-' ? 'remove' : row.marker === '+' ? 'add' : 'change'}>
            <span className="agent-changes__mark" aria-hidden="true">{MARKER[row.marker]}</span>
            <span className="agent-changes__name" data-tip={row.name}>{row.name}</span>
            <span className="agent-changes__what">{row.marker === '~' ? row.kinds.join(' · ') : row.typeLabel}</span>
          </li>
        ))}
        {rows.length > CHANGES_CARD_VISIBLE_ROWS && <li className="agent-changes__row is-more">{copy.more(rows.length - CHANGES_CARD_VISIBLE_ROWS)}</li>}
        {rows.length === 0 && counts.links > 0 && (
          <li className="agent-changes__row" data-marker="link">
            <span className="agent-changes__mark" aria-hidden="true">⇄</span>
            <span className="agent-changes__name">{copy.links}</span>
            <span className="agent-changes__what">{copy.linkCount(counts.links)}</span>
          </li>
        )}
      </ul>
      <footer className="agent-changes__actions">
        <button type="button" className="agent-changes__btn" disabled={!focusIds.length} data-tip={focusIds.length ? copy.focus : copy.focusGone} onClick={focus}><Crosshair size={12} aria-hidden="true" />{copy.focus}</button>
        <button type="button" className="agent-changes__btn" data-tip={copy.diffTitle} data-testid="agent-changes-diff" onClick={() => useStudioHubStore.getState().openTimelineAt(projectId, receipt.lastChangeSetId)}><GitCompare size={12} aria-hidden="true" />{copy.diff}</button>
        <button type="button" className="agent-changes__btn" disabled={!restoreInfo?.ok} data-tip={restoreTitle} data-testid="agent-changes-restore" onClick={() => useStudioHubStore.getState().openTimelineAt(projectId, receipt.lastChangeSetId, { restore: true })}><History size={12} aria-hidden="true" />{copy.restore}</button>
      </footer>
    </section>
  );
}
