// TapNow 风格多 Agent Chatbox 线程条与并行动态投影（零第二套聊天库，纯读取单权威！）
// - 读既有 project.nodes (`plugin:agent-session`) + useCanvasAgentStore.live + useNaiFamilyChoreographyStore.actors/queueItems
// - 默认单输入框由「总台」自动拆分；专业用户可随时点「+ 线程」或切到任意并行线程独立控制上下文（MagicOS Finding #3）
// - 克制暗色哑光 + 1px 发丝线（与 TapNow 对齐，绝不花哨）。
import { Crosshair, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import { useNaiFamilyChoreographyStore } from '../../stores/useNaiFamilyChoreographyStore';
import { NaiwaSprite } from '../brand/NaiwaSprite';
import { isAgentSessionNode } from '../workflow/agentSessionCard';
import { openAgentSessionInDrawer } from '../workflow/AgentSessionCardNode';
import { deriveAgentSessionStatus, traceSummaryLine } from '../workflow/agentSessionTrace';
import type { WorkflowProject } from '../workflow/types';

export const SPAWN_CANVAS_THREAD_EVENT = 'iris:spawn-canvas-agent-thread';

export function requestSpawnCanvasAgentThread() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SPAWN_CANVAS_THREAD_EVENT));
  }
}

export interface AgentMultiThreadStripProps {
  project: WorkflowProject;
  activeSessionId: string | null;
  mainSending: boolean;
  mainHasConfirmation: boolean;
  language: 'en' | 'zho';
  onSelectCoordinator?: () => void;
  onFocusCanvasNode?: (nodeId: string) => void;
}

export function AgentMultiThreadStrip({
  project,
  activeSessionId,
  mainSending,
  mainHasConfirmation,
  language,
  onSelectCoordinator,
  onFocusCanvasNode,
}: AgentMultiThreadStripProps) {
  const en = language === 'en';
  const liveMap = useCanvasAgentStore(state => state.live);
  const seenMap = useCanvasAgentStore(state => state.seen);
  const stageActors = useNaiFamilyChoreographyStore(state => state.actors);
  const queueItems = useNaiFamilyChoreographyStore(state => state.queueItems);
  const setQueueOpen = useNaiFamilyChoreographyStore(state => state.setQueueOpen);

  const threadEntries = useMemo(() => {
    return project.nodes
      .filter(node => node.isVisible !== false && isAgentSessionNode(node))
      .map((node, index) => {
        const live = liveMap[node.id];
        const meta = node.metadata.agentSession;
        const status = deriveAgentSessionStatus({
          phase: live?.phase,
          approvalPending: Boolean(live?.approval),
          lastTurnStatus: meta?.lastTurn?.status,
          completedKey: live?.completedKey,
          seenKey: seenMap[node.id],
        });
        const receipt = live?.approval?.title
          || (live?.trace?.thinking?.active && live.trace.thinking.summary ? live.trace.thinking.summary : '')
          || live?.preview
          || (live?.trace ? traceSummaryLine(live.trace) : '')
          || meta?.lastTurn?.excerpt?.slice(0, 32)
          || '';
        return {
          node,
          character: (index % 2 === 0 ? 'naiwa' : 'egg') as 'naiwa' | 'egg',
          status,
          receipt,
          isActive: Boolean(activeSessionId && meta?.sessionId === activeSessionId),
        };
      });
  }, [activeSessionId, liveMap, project.nodes, seenMap]);

  const activeActors = useMemo(
    () => stageActors.filter(actor => actor.visible),
    [stageActors],
  );

  const parallelFeedItems = useMemo(() => {
    const items: Array<{
      id: string;
      character: 'naiwa' | 'egg';
      state: 'gen' | 'wait' | 'done' | 'idle';
      label: string;
      statusText: string;
      tone: 'running' | 'approval' | 'done';
      onClick: () => void;
    }> = [];

    for (const entry of threadEntries) {
      if (entry.status === 'running' || entry.status === 'approval' || entry.status === 'unread') {
        items.push({
          id: `session-${entry.node.id}`,
          character: entry.character,
          state: entry.status === 'approval' ? 'wait' : entry.status === 'running' ? 'gen' : 'done',
          label: entry.node.title || (en ? 'Thread' : '并行线程'),
          statusText: entry.status === 'approval'
            ? (en ? 'Needs confirm' : '等你确认')
            : entry.status === 'running'
              ? (entry.receipt || (en ? 'Working' : '执行中'))
              : (en ? 'New reply' : '已完成'),
          tone: entry.status === 'approval' ? 'approval' : entry.status === 'running' ? 'running' : 'done',
          onClick: () => {
            onFocusCanvasNode?.(entry.node.id);
            openAgentSessionInDrawer(project.id, entry.node.id);
          },
        });
      }
    }

    for (const q of queueItems.slice(0, 2)) {
      items.push({
        id: `queue-${q.id}`,
        character: q.actorCharacter,
        state: 'wait',
        label: q.actorName,
        statusText: q.title,
        tone: 'approval',
        onClick: () => {
          setQueueOpen(true);
          if (q.nodeId) onFocusCanvasNode?.(q.nodeId);
        },
      });
    }

    for (const actor of activeActors) {
      if (items.length >= 3) break;
      if (actor.state === 'gen' || actor.state === 'write' || actor.state === 'done' || actor.state === 'received') {
        items.push({
          id: `actor-${actor.id}`,
          character: actor.character,
          state: actor.state === 'done' ? 'done' : 'gen',
          label: actor.name,
          statusText: actor.thought || (actor.state === 'done' ? (en ? 'Done on canvas' : '画布任务已完成') : (en ? 'Working on canvas' : '画布协作中')),
          tone: actor.state === 'done' ? 'done' : 'running',
          onClick: () => {
            if (actor.targetNodeId) onFocusCanvasNode?.(actor.targetNodeId);
          },
        });
      }
    }

    return items.slice(0, 3);
  }, [activeActors, en, onFocusCanvasNode, project.id, queueItems, setQueueOpen, threadEntries]);

  const anyThreadActive = threadEntries.some(e => e.isActive);
  const coordinatorState = mainHasConfirmation ? 'wait' : mainSending ? 'gen' : 'idle';

  return (
    <div className="agent-multi-strip" data-testid="agent-multi-thread-strip">
      {/* Row 1: 总台 + 并行线程药丸 + 手动 + 线程（TapNow 多 Agent 协作感） */}
      <div className="agent-roster-row" data-testid="agent-chatbox-roster" role="tablist" aria-label={en ? 'Agent threads' : '多 Agent 线程'}>
        <button
          type="button"
          role="tab"
          aria-selected={!anyThreadActive}
          className={`agent-roster-pill${!anyThreadActive ? ' is-active' : ''}`}
          data-testid="agent-roster-coordinator"
          onClick={() => onSelectCoordinator?.()}
          title={en ? 'Coordinator main thread (auto-dispatches tasks)' : '总台主线程（默认统一输入，自动拆分协作）'}
        >
          <NaiwaSprite character="naiwa" state={coordinatorState} tone="amber" size={16} forceVisible />
          <span>{en ? 'Coordinator' : '总台'}</span>
          {(mainSending || mainHasConfirmation) && (
            <i className={`agent-roster-dot is-${mainHasConfirmation ? 'approval' : 'running'}`} aria-hidden="true" />
          )}
        </button>

        {threadEntries.map(entry => (
          <button
            key={entry.node.id}
            type="button"
            role="tab"
            aria-selected={entry.isActive}
            className={`agent-roster-pill${entry.isActive ? ' is-active' : ''}`}
            data-testid={`agent-roster-thread-${entry.node.id}`}
            data-status={entry.status}
            title={entry.receipt || entry.node.title}
            onClick={() => {
              onFocusCanvasNode?.(entry.node.id);
              openAgentSessionInDrawer(project.id, entry.node.id);
            }}
          >
            <NaiwaSprite
              character={entry.character}
              state={entry.status === 'approval' ? 'wait' : entry.status === 'running' ? 'gen' : entry.status === 'unread' ? 'done' : 'idle'}
              tone={entry.character === 'naiwa' ? 'amber' : 'mint'}
              size={16}
              forceVisible
            />
            <span className="agent-roster-pill__name">{entry.node.title || (en ? 'Thread' : '线程')}</span>
            {entry.status !== 'idle' && (
              <i className={`agent-roster-dot is-${entry.status}`} aria-hidden="true" />
            )}
          </button>
        ))}

        <button
          type="button"
          className="agent-roster-spawn"
          data-testid="agent-roster-spawn-thread"
          onClick={() => requestSpawnCanvasAgentThread()}
          title={en ? 'Spawn a scoped parallel thread on the canvas' : '在当前选中节点旁手动新建一个并行线程'}
        >
          <Plus size={11} aria-hidden="true" />
          <span>{en ? 'Thread' : '开线程'}</span>
        </button>
      </div>

      {/* Row 2: 仅当存在并行动态或待确认项时呈现的克制交接条 */}
      {parallelFeedItems.length > 0 && (
        <div className="agent-parallel-feed" data-testid="agent-chatbox-parallel-feed">
          {parallelFeedItems.map(item => (
            <button
              key={item.id}
              type="button"
              className={`agent-parallel-row is-${item.tone}`}
              data-testid={`agent-parallel-item-${item.id}`}
              onClick={item.onClick}
            >
              <NaiwaSprite character={item.character} state={item.state} tone={item.character === 'naiwa' ? 'amber' : 'mint'} size={16} forceVisible />
              <span className="agent-parallel-row__who">{item.label}</span>
              <span className="agent-parallel-row__text">{item.statusText}</span>
              <Crosshair size={11} className="agent-parallel-row__go" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
