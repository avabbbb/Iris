// Canvas Agent Coordinator Bar (P1: multi-session & parallel Agent visibility).
// Reads strictly from existing `useCanvasAgentStore` + `project.nodes` (`plugin:agent-session`) — ZERO parallel store.
// Only renders when >= 1 Agent Session Card exists on the active Canvas.

import { CheckCircle2, Loader2, ShieldAlert, Sparkles } from 'lucide-react';
import { useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import { isAgentSessionNode } from './agentSessionCard';
import { openAgentSessionInDrawer } from './AgentSessionCardNode';
import { deriveAgentSessionStatus, traceSummaryLine } from './agentSessionTrace';
import type { WorkflowNode } from './types';

export interface CanvasAgentCoordinatorBarProps {
  projectId: string;
  nodes: readonly WorkflowNode[];
  language?: 'en' | 'zho';
  onFocusNode?: (nodeId: string) => void;
}

export function CanvasAgentCoordinatorBar({
  projectId,
  nodes,
  language = 'zho',
  onFocusNode,
}: CanvasAgentCoordinatorBarProps) {
  const liveMap = useCanvasAgentStore(state => state.live);
  const seenMap = useCanvasAgentStore(state => state.seen);
  const en = language === 'en';

  const sessionNodes = nodes.filter(node => node.isVisible !== false && isAgentSessionNode(node));
  if (sessionNodes.length === 0) return null;

  const entries = sessionNodes.map(node => {
    const live = liveMap[node.id];
    const meta = node.metadata.agentSession;
    const status = deriveAgentSessionStatus({
      phase: live?.phase,
      approvalPending: Boolean(live?.approval),
      lastTurnStatus: meta?.lastTurn?.status,
      completedKey: live?.completedKey,
      seenKey: seenMap[node.id],
    });
    const liveThought = live?.trace?.thinking?.active && live.trace.thinking.summary
      ? live.trace.thinking.summary
      : live?.preview || '';
    const receipt = liveThought
      || (live?.trace ? traceSummaryLine(live.trace) : '')
      || meta?.lastTurn?.excerpt?.slice(0, 36)
      || '';
    return { node, live, status, receipt };
  });

  const runningCount = entries.filter(e => e.status === 'running').length;
  const approvalEntries = entries.filter(e => e.status === 'approval');
  const approvalCount = approvalEntries.length;
  const unreadCount = entries.filter(e => e.status === 'unread').length;

  return (
    <aside
      className="workflow-agent-coordinator"
      data-testid="canvas-agent-coordinator"
      data-workflow-overlay
      aria-label={en ? 'Agent coordinator bar' : '画布 Agent 总台状态栏'}
      onPointerDown={e => e.stopPropagation()}
    >
      <div className="workflow-agent-coordinator__head">
        <Sparkles size={13} aria-hidden="true" />
        <strong>{en ? `Agents (${entries.length})` : `总台 · ${entries.length} 个会话`}</strong>
        {runningCount > 0 && (
          <span className="workflow-agent-coordinator__pill is-running">
            <Loader2 size={11} className="animate-spin" aria-hidden="true" />
            {en ? `${runningCount} active` : `${runningCount} 运行中`}
          </span>
        )}
        {approvalCount > 0 && (
          <button
            type="button"
            className="workflow-agent-coordinator__pill is-approval is-clickable"
            data-testid="coordinator-jump-approval"
            title={en ? 'Jump to pending approval' : '跳转到待确认的 Agent 审批'}
            onClick={() => {
              const target = approvalEntries[0];
              if (!target) return;
              onFocusNode?.(target.node.id);
              openAgentSessionInDrawer(projectId, target.node.id);
            }}
          >
            <ShieldAlert size={11} aria-hidden="true" />
            {en ? `${approvalCount} waiting · Review` : `${approvalCount} 等你 · 去确认`}
          </button>
        )}
        {runningCount === 0 && approvalCount === 0 && unreadCount > 0 && (
          <span className="workflow-agent-coordinator__pill is-done">
            <CheckCircle2 size={11} aria-hidden="true" />
            {en ? `${unreadCount} done` : `好了 ${unreadCount} 件`}
          </span>
        )}
      </div>
      <div className="workflow-agent-coordinator__threads">
        {entries.slice(0, 5).map(({ node, status, receipt }) => (
          <button
            key={node.id}
            type="button"
            className="workflow-agent-coordinator__chip"
            data-status={status}
            data-testid={`coordinator-thread-${node.id}`}
            title={receipt || node.title}
            onClick={() => {
              onFocusNode?.(node.id);
              openAgentSessionInDrawer(projectId, node.id);
            }}
          >
            <i className="workflow-agent-coordinator__dot" aria-hidden="true" />
            <span className="workflow-agent-coordinator__name">{node.title || 'Agent'}</span>
            {receipt && <span className="workflow-agent-coordinator__receipt">{receipt}</span>}
          </button>
        ))}
      </div>
    </aside>
  );
}
