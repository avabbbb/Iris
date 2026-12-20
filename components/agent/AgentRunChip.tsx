// 输入框上方的「N 运行中 · M 需要你」（2026-12-20，Raycast taste 余项 · 收掉重复的「谁在做什么」）。
// 原来这里是一整条任务条（AgentRunStrip，逐行列出会话卡和子 Agent），和侧栏、对话里的子 Agent 卡、画布顶栏、LOGO 菜单重复。
// 现在只留一颗小胶囊；点一下跳到完整的那一处：子 Agent → 对话里它的卡（滚过去），画布会话卡 → 项目侧栏（等你的那张顺便在画布上定位）。
import { type RefObject } from 'react';
import { useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useProjectSidebarDock, useProjectSidebarOverlay } from '../project/projectSidebarOverlay';
import type { AgentRun } from './agentRuns';
import { agentTaskCounts, agentTaskCountsLabel } from './agentDrawerTabsModel';
import type { SubagentCardModel } from './agentTurnReceipts';
import '../../styles/agentDrawerTabs.css';

export type AgentRunChipTarget =
  | { kind: 'thread'; subagentId: string }
  | { kind: 'sidebar'; cardId?: string };

/** 点胶囊去哪：先「需要你」再「运行中」；子 Agent 在对话里，会话卡在侧栏。 */
export function agentRunChipTarget(runs: readonly AgentRun[], subagents: readonly SubagentCardModel[]): AgentRunChipTarget | null {
  const sub = (status: SubagentCardModel['status']) => subagents.find(card => card.live && card.status === status);
  const card = (phase: AgentRun['phase']) => runs.find(run => run.kind === 'card' && run.phase === phase);
  const needsSub = sub('needs');
  if (needsSub) return { kind: 'thread', subagentId: needsSub.id };
  const needsCard = card('waiting');
  if (needsCard) return { kind: 'sidebar', cardId: needsCard.cardId };
  const runningSub = sub('running') || subagents.find(item => item.live);
  if (runningSub) return { kind: 'thread', subagentId: runningSub.id };
  if (runs.some(run => run.kind === 'card')) return { kind: 'sidebar' };
  if (runs.some(run => run.kind === 'sub')) return { kind: 'thread', subagentId: runs.find(run => run.kind === 'sub')!.id };
  return null;
}

function openSidebar() {
  if (useWorkspaceStore.getState().canvasView === 'spatial') { useProjectSidebarOverlay.getState().show(); return; }
  const dock = useProjectSidebarDock.getState();
  dock.setWideCollapsed(false);
  dock.setNarrowOpen(true);
}

export function AgentRunChip({ runs, subagents, language = 'zho', messagesRef }: {
  runs: readonly AgentRun[];
  subagents: readonly SubagentCardModel[];
  language?: 'en' | 'zho';
  messagesRef?: RefObject<HTMLElement | null>;
}) {
  const counts = agentTaskCounts(runs, subagents);
  const label = agentTaskCountsLabel(counts, language);
  if (!label) return null;
  const zh = language === 'zho';
  const jump = () => {
    const target = agentRunChipTarget(runs, subagents);
    if (!target) return;
    if (target.kind === 'thread') {
      const root = messagesRef?.current;
      const cards = root ? Array.from(root.querySelectorAll<HTMLElement>('[data-testid="agent-subagent-card"]')) : [];
      const el = cards.find(item => item.dataset.status === 'needs') || cards.find(item => item.dataset.status === 'running') || cards[cards.length - 1];
      el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (target.cardId) useCanvasAgentStore.getState().requestFocus(target.cardId);
    openSidebar();
  };
  return (
    <div className="agent-run-chip-row">
      <button
        type="button"
        className="agent-run-chip"
        data-testid="agent-run-chip"
        data-needs={counts.needs > 0 ? 'true' : undefined}
        title={zh ? '看是谁在做：子 Agent 在对话里，画布会话卡在侧栏' : 'See who is working: subagents in the thread, canvas cards in the sidebar'}
        onClick={jump}
      >
        <span className="agent-drawer-mark" data-status={counts.needs ? 'approval' : 'running'} aria-hidden="true">{counts.needs > 0 && <><i /><i /><i /></>}</span>
        <span>{label}</span>
      </button>
    </div>
  );
}
