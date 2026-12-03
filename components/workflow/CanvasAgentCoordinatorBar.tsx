// Canvas Agent Coordinator Bar (TapNow 总台 1→3 轻量派发视图 + 向后兼容旧测试契约).
// Reads strictly from existing `useCanvasAgentStore` + `project.nodes` (`plugin:agent-session`) — ZERO parallel store.
// Supports both the compact top coordinator pill bar (when >= 1 Agent Session Card exists) and an expandable TapNow-style
// 「总台」 dispatch desk popover (accessible via clicking the 总台 pill or from ProjectSidebar).

import { ArrowUp, CheckCircle2, ChevronDown, Crosshair, Loader2, ShieldAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { canvasLiveBelongsTo, useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import {
  NAIFAMILY_DRAG_MIME,
  useNaiFamilyChoreographyStore,
  type DraggingBuddyPayload,
} from '../../stores/useNaiFamilyChoreographyStore';
import { NaiwaSprite, type NaiFamilyCharacter, type NaiwaSpriteTone } from '../brand/NaiwaSprite';
import { isAgentSessionNode } from './agentSessionCard';
import { openAgentSessionInDrawer } from './AgentSessionCardNode';
import { deriveAgentSessionStatus, traceSummaryLine } from './agentSessionTrace';
import type { WorkflowNode } from './types';

const COORDINATOR_SLOT_TONES: readonly NaiwaSpriteTone[] = ['mint', 'sky', 'amber'];
const COORDINATOR_SLOT_BUDDIES: readonly { character: NaiFamilyCharacter; name: string }[] = [
  { character: 'naiwa', name: '奶蛙 1 号' },
  { character: 'egg', name: '短腿奶蛋' },
  { character: 'naiwa', name: '奶蛙 2 号' },
];

export const OPEN_COORDINATOR_DESK_EVENT = 'iris:open-coordinator-desk';

export function requestCanvasCoordinatorDesk() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_COORDINATOR_DESK_EVENT));
  }
}

export interface CanvasAgentCoordinatorBarProps {
  projectId: string;
  nodes: readonly WorkflowNode[];
  language?: 'en' | 'zho';
  onFocusNode?: (nodeId: string) => void;
  onDispatchPrompt?: (text: string) => void;
}

export function CanvasAgentCoordinatorBar({
  projectId,
  nodes,
  language = 'zho',
  onFocusNode,
  onDispatchPrompt,
}: CanvasAgentCoordinatorBarProps) {
  const liveMap = useCanvasAgentStore(state => state.live);
  const seenMap = useCanvasAgentStore(state => state.seen);
  const en = language === 'en';
  const [deskOpen, setDeskOpen] = useState(false);
  const [dispatchText, setDispatchText] = useState('');

  useEffect(() => {
    const onOpen = () => setDeskOpen(true);
    window.addEventListener(OPEN_COORDINATOR_DESK_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_COORDINATOR_DESK_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!deskOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setDeskOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [deskOpen]);

  const sessionNodes = nodes.filter(node => node.isVisible !== false && isAgentSessionNode(node));

  const entries = sessionNodes.map(node => {
    const raw = liveMap[node.id];
    const live = canvasLiveBelongsTo(raw, projectId, true) ? raw : undefined;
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

  if (sessionNodes.length === 0 && !deskOpen) return null;

  const runningCount = entries.filter(e => e.status === 'running').length;
  const approvalEntries = entries.filter(e => e.status === 'approval');
  const approvalCount = approvalEntries.length;
  const unreadCount = entries.filter(e => e.status === 'unread').length;
  const waitingEntries = entries.filter(e => e.status === 'approval' || e.status === 'unread');

  const handleDispatch = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = dispatchText.trim();
    if (!trimmed || !onDispatchPrompt) return;
    onDispatchPrompt(trimmed);
    setDispatchText('');
    setDeskOpen(false);
  };

  return (
    <>
      {sessionNodes.length > 0 && (
        <aside
          className="workflow-agent-coordinator"
          data-testid="canvas-agent-coordinator"
          data-workflow-overlay
          aria-label={en ? 'Agent coordinator bar' : '画布 Agent 总台状态栏'}
          onPointerDown={e => e.stopPropagation()}
        >
          <div className="workflow-agent-coordinator__head">
            <button
              type="button"
              data-testid="coordinator-toggle-desk"
              aria-expanded={deskOpen}
              onClick={() => setDeskOpen(open => !open)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: 0, background: 'transparent', color: 'inherit', padding: 0, cursor: 'pointer' }}
            >
              <NaiwaSprite action={runningCount > 0 ? 'work' : 'perch'} tone={approvalCount > 0 ? 'amber' : 'mint'} size={18} />
              <strong>{en ? `Agents (${entries.length})` : `总台 · ${entries.length} 个会话`}</strong>
              <ChevronDown size={12} aria-hidden="true" style={{ transform: deskOpen ? 'rotate(180deg)' : undefined, transition: 'transform 140ms ease' }} />
            </button>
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
      )}

      {deskOpen && (
        <section
          className="tn-coordinator-desk"
          role="dialog"
          aria-label={en ? 'Coordinator desk' : '总台派发'}
          data-testid="canvas-coordinator-desk"
          data-workflow-overlay
          onPointerDown={e => e.stopPropagation()}
        >
          <div className="tn-popover-card__head">
            <div>
              <strong>{en ? 'Coordinator Desk' : '总台'}</strong>
              <small>{en ? 'Breaks down goals, dispatches parallel Agent sessions, and tracks approvals.' : '拆分任务、指派并行 Agent 推进，并跟进每一件进度。'}</small>
            </div>
            <button type="button" className="tn-popover-card__close" aria-label={en ? 'Close' : '关闭'} onClick={() => setDeskOpen(false)}>
              <X size={14} />
            </button>
          </div>

          <div className="tn-coordinator-diagram" aria-label={en ? 'Parallel dispatch slots' : '总台 1 对 3 派发槽位'}>
            <div className="tn-coordinator-diagram__hub">{en ? 'Coordinator' : '总台'}</div>
            <div className="tn-coordinator-diagram__slots">
              {[0, 1, 2].map(slot => {
                const entry = entries[slot];
                const tone = COORDINATOR_SLOT_TONES[slot] ?? 'mint';
                const buddy = COORDINATOR_SLOT_BUDDIES[slot] ?? COORDINATOR_SLOT_BUDDIES[0];
                const slotAction = entry?.status === 'running' ? 'work' : entry?.status === 'unread' ? 'carry' : 'perch';
                const dragPayload: DraggingBuddyPayload = {
                  character: buddy.character,
                  name: buddy.name,
                  tone,
                };
                return (
                  <div
                    key={slot}
                    className="tn-coordinator-diagram__slot"
                    data-sprite-anchor={`coordinator-slot-${slot}`}
                    data-buddy-rail-seat={buddy.character}
                    data-active={entry ? 'true' : 'false'}
                    draggable
                    style={{ cursor: 'grab' }}
                    title={entry
                      ? `${entry.node.title}（可拖到画布任意节点派活）`
                      : (en ? `Drag ${buddy.name} onto the canvas to work there` : `把${buddy.name}拖到画布上，让它在那里做`)}
                    onDragStart={event => {
                      event.dataTransfer.setData(NAIFAMILY_DRAG_MIME, JSON.stringify(dragPayload));
                      event.dataTransfer.effectAllowed = 'copy';
                      useNaiFamilyChoreographyStore.getState().setDraggingBuddy(dragPayload);
                    }}
                    onDragEnd={() => {
                      useNaiFamilyChoreographyStore.getState().setDraggingBuddy(null);
                      useNaiFamilyChoreographyStore.getState().setHoveredDropNodeId(null);
                    }}
                  >
                    <NaiwaSprite character={buddy.character} action={slotAction} tone={tone} size={28} forceVisible />
                  </div>
                );
              })}
            </div>
          </div>

          {waitingEntries.length > 0 && (
            <div className="tn-coordinator-waiting">
              <span className="tn-pref-label">{en ? 'Waiting for you' : '等你回应'}</span>
              {waitingEntries.slice(0, 4).map(({ node, status }) => (
                <button
                  key={node.id}
                  type="button"
                  className="tn-coordinator-waiting__row"
                  data-testid={`coordinator-desk-wait-${node.id}`}
                  onClick={() => {
                    onFocusNode?.(node.id);
                    openAgentSessionInDrawer(projectId, node.id);
                    setDeskOpen(false);
                  }}
                >
                  <span>{node.title || 'Agent'} · {status === 'approval' ? (en ? 'Needs confirmation' : '等你确认') : (en ? 'New reply' : '有新结果')}</span>
                  <Crosshair size={13} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

          {onDispatchPrompt && (
            <form className="tn-coordinator-dispatch" onSubmit={handleDispatch}>
              <input
                value={dispatchText}
                placeholder={en ? 'Describe a task to dispatch…' : '随心输入，交给总台拆分派发…'}
                aria-label={en ? 'Dispatch task from coordinator' : '从总台派发任务'}
                data-testid="coordinator-desk-input"
                onChange={event => setDispatchText(event.target.value)}
                onKeyDown={event => event.stopPropagation()}
              />
              <button type="submit" disabled={!dispatchText.trim()} aria-label={en ? 'Dispatch' : '派发'}>
                <ArrowUp size={14} />
              </button>
            </form>
          )}
        </section>
      )}
    </>
  );
}
