// Agent 抽屉的标签页（2026-12-20，Raycast taste 余项 · Drawer tabs）：对话 / 改动 / 产出 / 任务 / 会话。
// 结构学 Raycast Agents 侧面板的 Changes / Outputs / Tasks / Threads；颜色、圆角用 Iris 自己的 token。
// 原来 LOGO 菜单里的「子 Agent 收据页」「运行日志」收进「任务」，「会话卡成员」收进「会话」（侧栏也有）。
// 合并 origin/main（2026-12-20）：LOGO 菜单后来加的「+ 新增奶家人」/ 移除没聊过的成员 / 外部 Agent（Codex / Claude Code）运行与用量，
// 一样不少地放进「任务」标签（「奶家人」「外部 Agent」两组）。
import { ChevronRight, Plus, Square, X } from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { canvasLiveFor, pushCanvasAgentOpen, useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import { byoaExternalRunsStore } from '../../services/byoaExternalRuns';
import { ByoaRunUsage, ByoaSpentNote } from './ByoaUsageChip';
import { naiwaTeamRoster, type NaiwaRosterMember } from './naiwaTeamRoster';
import { agentSessionNodeId, createNaiwaFamilyCard, isAgentSessionNode, isNaiwaFamilyCardId, naiwaFamilyRequestId, removeNaiwaFamilyCard } from '../workflow/agentSessionCard';
import { naiwaCanvasMembers, naiwaNumbersFor } from '../brand/naiwaTeamModel';
import { useAgentSessionDirectoryStore } from '../../stores/useAgentSessionDirectoryStore';
import { useAgentThreadFeedStore } from './agentThreadFeedStore';
import { useStudioHubStore } from '../../stores/useStudioHubStore';
import { useWorkflowStore } from '../workflow/store';
import { agentSessionCardIndex, deriveSidebarSessionStatus, sidebarSessionStatusLabel, type SidebarSessionStatus } from '../workflow/agentSessionTrace';
import { timelineRelativeTime } from '../workflow/timeline';
import type { WorkflowNode } from '../workflow/types';
import { AgentActivityPanel } from './AgentActivityPanel';
import { AgentChangesCard } from './AgentChangesCard';
import { AgentMediaTiles } from './AgentMediaTiles';
import { AgentSubagentCards } from './AgentSubagentCard';
import { agentRunStatus, agentRunsFrom, type AgentRun } from './agentRuns';
import {
  AGENT_DRAWER_TABS,
  agentDrawerTabLabel,
  agentTaskCounts,
  relatedSessionRows,
  sessionChangeReceipts,
  sessionOutputNodes,
  type AgentDrawerTab,
  type RelatedSessionRow,
  type SessionLineageItem,
} from './agentDrawerTabsModel';
import { loadSessionLineage } from './agentSessionLineage';
import '../../styles/agentDrawerTabs.css';

type Lang = 'en' | 'zho';
const EMPTY_NODES: WorkflowNode[] = [];

/** 抽屉各标签要的数据，一处算（标签条的数字和标签页读同一份）。 */
export function useAgentDrawerData(projectId: string | undefined, language: Lang) {
  const project = useWorkflowStore(state => (projectId ? state.projects.find(item => item.id === projectId) : undefined));
  const nodes = project?.nodes || EMPTY_NODES;
  const directoryProjectId = useAgentSessionDirectoryStore(state => state.projectId);
  const activeId = useAgentSessionDirectoryStore(state => state.activeId);
  const sessions = useAgentSessionDirectoryStore(state => state.sessions);
  const sessionId = projectId && directoryProjectId === projectId ? activeId : '';
  const feed = useAgentThreadFeedStore();
  const feedHere = feed.projectId === projectId && feed.sessionId === sessionId;
  const subagents = feedHere ? feed.subagents : [];
  const queue = feedHere ? feed.queue : [];
  const live = useCanvasAgentStore(state => state.live);
  const seen = useCanvasAgentStore(state => state.seen);
  const mainRun = useCanvasAgentStore(state => state.mainRun);
  const subRuns = useCanvasAgentStore(state => state.subRuns);
  // 没有画布记录时（例如还没加载）不按画布节点过滤。
  const cardIds = useMemo(() => (project ? new Set(nodes.map(node => node.id)) : undefined), [project, nodes]);
  const runs = useMemo(() => agentRunsFrom({ main: mainRun, live, subs: subRuns, projectId, cardIds, language }), [mainRun, live, subRuns, projectId, cardIds, language]);
  const receipts = useMemo(() => sessionChangeReceipts(project?.draftChangeSets, sessionId, language), [project?.draftChangeSets, sessionId, language]);
  const outputs = useMemo(() => sessionOutputNodes(nodes, project?.draftChangeSets, sessionId), [nodes, project?.draftChangeSets, sessionId]);
  const [lineage, setLineage] = useState<SessionLineageItem[]>([]);
  const sessionsKey = sessions.map(item => item.id).join('|');
  useEffect(() => {
    let cancelled = false;
    if (!projectId) { setLineage([]); return; }
    void loadSessionLineage(projectId).then(list => { if (!cancelled) setLineage(list); });
    return () => { cancelled = true; };
  }, [projectId, sessionsKey]);
  const cardIndex = useMemo(() => agentSessionCardIndex(nodes), [nodes]);
  const related = useMemo(() => relatedSessionRows({ sessionId, lineage, directory: directoryProjectId === projectId ? sessions : [], cardIndex }), [sessionId, lineage, directoryProjectId, projectId, sessions, cardIndex]);
  const cardLives = useMemo(() => (projectId ? canvasLiveFor(live, projectId, cardIds) : {}), [live, projectId, cardIds]);
  const relatedStatus = (row: RelatedSessionRow): SidebarSessionStatus => deriveSidebarSessionStatus({
    cards: row.cardIds.flatMap(cardId => {
      const item = cardLives[cardId];
      return item ? [{ phase: item.phase, approvalPending: Boolean(item.approval), conflicts: item.trace?.conflicts || 0, ...(item.completedKey ? { completedKey: item.completedKey } : {}), ...(seen[cardId] ? { seenKey: seen[cardId] } : {}) }] : [];
    }),
  });
  const counts = agentTaskCounts(runs, subagents);
  // 奶家人名单（含空闲的会话卡与外部运行）：和原 LOGO 菜单同一份 naiwaTeamRoster。
  const externalRuns = useSyncExternalStore(byoaExternalRunsStore.subscribe, byoaExternalRunsStore.getSnapshot);
  const rosterCards = useMemo(() => nodes.filter(node => isAgentSessionNode(node)).map(node => ({
    id: node.id,
    title: node.title,
    // 菜单新增、还没有任何一轮记录的可以移除（会话本身留在历史里）。
    removable: isNaiwaFamilyCardId(node.id) && !node.metadata.agentSession?.lastTurn,
  })), [nodes]);
  const roster = useMemo(
    () => naiwaTeamRoster({ main: mainRun, live, subs: subRuns, projectId, language, external: externalRuns, ...(project ? { cards: rosterCards } : {}) }),
    [mainRun, live, subRuns, projectId, language, externalRuns, project, rosterCards],
  );
  return { projectId, sessionId, nodes, runs, receipts, outputs, subagents, queue, related, relatedStatus, counts, roster, mainRunning: Boolean(mainRun && (!mainRun.projectId || mainRun.projectId === projectId)) };
}

export type AgentDrawerData = ReturnType<typeof useAgentDrawerData>;

export function AgentDrawerTabBar({ tab, onTab, data, language = 'zho' }: { tab: AgentDrawerTab; onTab: (tab: AgentDrawerTab) => void; data: AgentDrawerData; language?: Lang }) {
  const badge = (item: AgentDrawerTab): { text: string; tone?: 'needs' } | null => {
    if (item === 'changes' && data.receipts.length) return { text: String(data.receipts.length) };
    if (item === 'outputs' && data.outputs.length) return { text: String(data.outputs.length) };
    if (item === 'tasks') {
      if (data.counts.needs) return { text: String(data.counts.needs), tone: 'needs' };
      const active = data.counts.running + data.queue.length;
      return active ? { text: String(active) } : null;
    }
    if (item === 'threads' && data.related.length) return { text: String(data.related.length) };
    return null;
  };
  return (
    <div className="agent-drawer-tabs" role="tablist" aria-label={language === 'zho' ? 'Agent 侧面板' : 'Agent side panel'} data-testid="agent-drawer-tabs">
      {AGENT_DRAWER_TABS.map(item => {
        const info = badge(item);
        return (
          <button
            key={item}
            type="button"
            role="tab"
            id={`agent-drawer-tab-${item}`}
            aria-selected={tab === item}
            className={'agent-drawer-tabs__tab' + (tab === item ? ' is-active' : '')}
            data-tab={item}
            onClick={() => onTab(item)}
          >
            <span>{agentDrawerTabLabel(item, language)}</span>
            {info && <span className="agent-drawer-tabs__badge" data-tone={info.tone}>{info.text}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="agent-drawer-tab__empty">{children}</p>;
}

function focusNodes(projectId: string | undefined, ids: string[]) {
  if (!projectId || !ids.length) return;
  const focus = useStudioHubStore.getState().handlers.focusNodes;
  if (!focus?.(projectId, ids)) useCanvasAgentStore.getState().requestFocus(ids[0]);
}

function ChangesTab({ data, language }: { data: AgentDrawerData; language: Lang }) {
  const zh = language === 'zho';
  const [openId, setOpenId] = useState<string | null>(null);
  const project = useWorkflowStore(state => state.projects.find(item => item.id === data.projectId));
  const changeSets = useMemo(() => new Map((project?.draftChangeSets || []).map(item => [item.id, item])), [project?.draftChangeSets]);
  if (!data.sessionId) return <Empty>{zh ? '先打开一段对话。' : 'Open a conversation first.'}</Empty>;
  if (!data.receipts.length) return <Empty>{zh ? '这段对话还没有改过画布。' : 'This conversation has not changed the canvas yet.'}</Empty>;
  return (
    <ul className="agent-drawer-list" data-testid="agent-drawer-changes">
      {data.receipts.map(receipt => {
        const changeSet = changeSets.get(receipt.lastChangeSetId);
        const open = openId === receipt.lastChangeSetId;
        return (
          <li key={receipt.lastChangeSetId} className="agent-drawer-list__item" data-open={open ? 'true' : 'false'}>
            <button type="button" className="agent-drawer-row" aria-expanded={open} onClick={() => setOpenId(open ? null : receipt.lastChangeSetId)}>
              <ChevronRight size={12} className="agent-drawer-row__chev" aria-hidden="true" />
              <span className="agent-drawer-row__mono">rev {receipt.revision}</span>
              <span className="agent-drawer-row__counts">
                {receipt.counts.added > 0 && <span data-kind="add">+{receipt.counts.added}</span>}
                {receipt.counts.removed > 0 && <span data-kind="remove">−{receipt.counts.removed}</span>}
                {receipt.counts.updated > 0 && <span data-kind="change">~{receipt.counts.updated}</span>}
              </span>
              <span className="agent-drawer-row__title">{receipt.agents.length ? receipt.agents.join('、') : (zh ? '奶蛙' : 'Naiwa')}</span>
              {changeSet && <span className="agent-drawer-row__meta">{timelineRelativeTime(changeSet.at, language)}</span>}
            </button>
            {open && data.projectId && <AgentChangesCard receipt={receipt} projectId={data.projectId} nodes={data.nodes} language={language} onFocusNode={id => focusNodes(data.projectId, [id])} />}
          </li>
        );
      })}
    </ul>
  );
}

function OutputsTab({ data, language }: { data: AgentDrawerData; language: Lang }) {
  const zh = language === 'zho';
  if (!data.sessionId) return <Empty>{zh ? '先打开一段对话。' : 'Open a conversation first.'}</Empty>;
  if (!data.outputs.length) return <Empty>{zh ? '这段对话还没有生成图片、视频或音频。' : 'No images, videos or audio from this conversation yet.'}</Empty>;
  return (
    <div className="agent-drawer-outputs" data-testid="agent-drawer-outputs">
      <AgentMediaTiles
        refs={data.outputs.map(node => ({ id: node.id, kind: 'node' as const, label: node.title || node.id }))}
        nodes={data.nodes}
        max={24}
        language={language}
        onOpen={reference => { if (reference.id) focusNodes(data.projectId, [reference.id]); }}
        testId="agent-drawer-output-tiles"
      />
    </div>
  );
}

function RunRow({ run, language, onOpen }: { run: AgentRun; language: Lang; onOpen?: () => void }) {
  const status = agentRunStatus(run, language);
  const body = (
    <>
      <span className="agent-drawer-mark" data-status={run.phase === 'waiting' ? 'approval' : run.phase === 'error' ? 'error' : 'running'} aria-hidden="true">{run.phase === 'waiting' && <><i /><i /><i /></>}</span>
      <span className="agent-drawer-row__title"><strong>{run.name}</strong>{run.task ? ` · ${run.task}` : ''}</span>
      <span className="agent-drawer-row__meta" data-phase={run.phase}>{status}</span>
    </>
  );
  return onOpen
    ? <button type="button" className="agent-drawer-row" onClick={onOpen}>{body}</button>
    : <div className="agent-drawer-row">{body}</div>;
}

function TasksTab({ data, language, onOpenChat }: { data: AgentDrawerData; language: Lang; onOpenChat: () => void }) {
  const zh = language === 'zho';
  const handlers = useAgentThreadFeedStore(state => state.handlers);
  const main = data.runs.find(run => run.kind === 'main');
  const cards = data.runs.filter(run => run.kind === 'card');
  // 子 Agent 以面板投影的卡片为准（含刷新后的回执）；面板还没投影时退回实时运行。
  const subRuns = data.subagents.length ? [] : data.runs.filter(run => run.kind === 'sub');
  const nothing = !main && !cards.length && !data.subagents.length && !subRuns.length && !data.queue.length;
  return (
    <div className="agent-drawer-tasks" data-testid="agent-drawer-tasks">
      {nothing && <Empty>{zh ? '现在没有在跑的任务。' : 'Nothing is running right now.'}</Empty>}
      {main && (
        <section className="agent-drawer-group">
          <h3>{zh ? '这段对话' : 'This conversation'}</h3>
          <div className="agent-drawer-list__item agent-drawer-row-wrap">
            <RunRow run={main} language={language} />
            {handlers.stopMain && <button type="button" className="agent-drawer-icon-btn" aria-label={zh ? '停止这一轮' : 'Stop this turn'} data-tip={zh ? '停止这一轮' : 'Stop this turn'} onClick={handlers.stopMain}><Square size={11} /></button>}
          </div>
        </section>
      )}
      {(data.subagents.length > 0 || subRuns.length > 0) && (
        <section className="agent-drawer-group">
          <h3>{zh ? '子 Agent' : 'Subagents'}</h3>
          {data.subagents.length > 0 && <AgentSubagentCards cards={data.subagents} language={language} />}
          {subRuns.map(run => <div key={run.id} className="agent-drawer-list__item"><RunRow run={run} language={language} /></div>)}
        </section>
      )}
      {cards.length > 0 && (
        <section className="agent-drawer-group">
          <h3>{zh ? '画布会话卡' : 'Canvas session cards'}</h3>
          {cards.map(run => <div key={run.id} className="agent-drawer-list__item"><RunRow run={run} language={language} onOpen={run.cardId ? () => useCanvasAgentStore.getState().requestFocus(run.cardId!) : undefined} /></div>)}
        </section>
      )}
      {data.queue.length > 0 && (
        <section className="agent-drawer-group">
          <h3>{zh ? `排队 · ${data.queue.length}` : `Queued · ${data.queue.length}`}</h3>
          {data.queue.map(item => (
            <div key={item.id} className="agent-drawer-list__item agent-drawer-row-wrap" data-testid="agent-drawer-queue-row">
              <div className="agent-drawer-row"><span className="agent-drawer-mark" data-status="idle" aria-hidden="true" /><span className="agent-drawer-row__title">{item.text}</span></div>
              {handlers.removeQueued && <button type="button" className="agent-drawer-icon-btn" aria-label={zh ? `移出排队：${item.text}` : `Remove from queue: ${item.text}`} data-tip={zh ? '移出排队' : 'Remove'} onClick={() => handlers.removeQueued?.(item.id)}><X size={12} /></button>}
            </div>
          ))}
        </section>
      )}
      <NaiwaFamilyGroup data={data} language={language} onOpenChat={onOpenChat} />
      <ExternalRunsGroup data={data} language={language} />
      <details className="agent-drawer-log" data-testid="agent-drawer-log">
        <summary>{zh ? '运行日志' : 'Run log'}</summary>
        <AgentActivityPanel language={language} view="log" />
      </details>
    </div>
  );
}

/** 奶家人：从「任务」里新增一只可以直接对话的奶蛙（就是一张画布会话卡），没聊过的可以移除（原 LOGO 菜单「+ 新增奶家人」）。 */
function NaiwaFamilyGroup({ data, language, onOpenChat }: { data: AgentDrawerData; language: Lang; onOpenChat: () => void }) {
  const zh = language === 'zho';
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const projectId = data.projectId;
  if (!projectId) return null;
  // 已经在「画布会话卡」里（有运行状态）的不重复列；这里只列空闲的成员卡。
  const busyCardIds = new Set(data.runs.filter(run => run.kind === 'card').map(run => run.cardId || run.id));
  const idle = data.roster.filter(member => member.kind === 'card' && member.state === 'idle' && !busyCardIds.has(member.id));
  const leaderBusy = data.mainRunning;
  const open = (member: NaiwaRosterMember) => {
    if (leaderBusy) return;
    const pending = useCanvasAgentStore.getState().requests.some(item => item.kind === 'open' && item.cardNodeId === member.id);
    if (!pending) pushCanvasAgentOpen({ projectId, cardNodeId: member.id });
    onOpenChat();
  };
  const add = async () => {
    if (adding || leaderBusy) return;
    setAdding(true);
    setNotice(null);
    try {
      const requestId = naiwaFamilyRequestId();
      const nodeId = agentSessionNodeId(requestId);
      const ids = data.roster.filter(item => item.kind === 'card' || item.kind === 'sub').map(item => item.id);
      const name = naiwaCanvasMembers([...ids, nodeId], language, naiwaNumbersFor(projectId)).get(nodeId)!.name;
      const created = await createNaiwaFamilyCard({ projectId, title: name, requestId });
      if (created.ok === false) { setNotice(created.error); return; }
      pushCanvasAgentOpen({ projectId, cardNodeId: created.nodeId });
      onOpenChat();
    } finally {
      setAdding(false);
    }
  };
  const remove = async (member: NaiwaRosterMember) => {
    const removed = await removeNaiwaFamilyCard({ projectId, nodeId: member.id });
    if (removed.ok === false) setNotice(removed.error);
  };
  const busyTip = leaderBusy ? (zh ? '奶蛙正在回复，结束后再切换' : 'Naiwa is replying; switch when it finishes') : undefined;
  return (
    <section className="agent-drawer-group" data-testid="agent-drawer-family">
      <h3>{zh ? '奶家人' : 'Naiwa family'}</h3>
      {idle.map(member => (
        <div key={member.id} className="agent-drawer-list__item agent-drawer-row-wrap" data-member-kind="card" data-member-state={member.state}>
          <button type="button" className="agent-drawer-row" aria-disabled={leaderBusy || undefined} data-tip={busyTip} onClick={() => open(member)}>
            <span className="agent-drawer-mark" data-status="idle" aria-hidden="true" />
            <span className="agent-drawer-row__title"><strong>{member.name}</strong></span>
            <span className="agent-drawer-row__meta">{member.status}</span>
          </button>
          {member.removable && (
            <button type="button" className="agent-drawer-icon-btn" aria-label={zh ? `移除${member.name}` : `Remove ${member.name}`} data-tip={zh ? '移除' : 'Remove'} data-testid="agent-team-remove" onClick={() => void remove(member)}><X size={12} /></button>
          )}
        </div>
      ))}
      <button
        type="button"
        className="agent-drawer-row agent-drawer-row--add"
        aria-disabled={adding || leaderBusy || undefined}
        data-tip={leaderBusy ? (zh ? '奶蛙正在回复，结束后再新增' : 'Naiwa is replying; add one when it finishes') : undefined}
        data-testid="agent-team-add"
        onClick={() => void add()}
      >
        <Plus size={13} aria-hidden="true" />
        <span className="agent-drawer-row__title">{zh ? '新增奶家人' : 'Add a family member'}</span>
      </button>
      {notice && <p className="agent-team-notice" role="status" data-testid="agent-team-notice">{notice}</p>}
    </section>
  );
}

/** 外部 Agent（Codex / Claude Code）：Iris 这次派出去的运行，带实际用量；失败但可能已消耗额度的标出来，不自动重试。 */
function ExternalRunsGroup({ data, language }: { data: AgentDrawerData; language: Lang }) {
  const zh = language === 'zho';
  const external = data.roster.filter(member => member.kind === 'external');
  if (!external.length) return null;
  return (
    <section className="agent-drawer-group" data-testid="agent-team-external-group">
      <h3>{zh ? '外部 Agent' : 'External agents'}</h3>
      {external.map(member => (
        <div key={member.id} className="agent-drawer-list__item" data-member-kind="external" data-member-state={member.state}>
          <div className="agent-drawer-row">
            <span className="agent-drawer-mark" data-status={member.state === 'error' ? 'error' : member.state === 'working' ? 'running' : 'idle'} aria-hidden="true" />
            <span className="agent-drawer-row__title"><strong>{member.name}</strong>{member.role ? ` · ${member.role}` : ''}</span>
            <span className="agent-drawer-row__meta">{member.status}</span>
          </div>
          {member.summary && <p className="agent-drawer-row__note" role={member.state === 'error' ? 'alert' : undefined}>{member.summary}</p>}
          {member.externalRun && <p className="agent-drawer-row__note"><ByoaRunUsage run={member.externalRun} language={language} testId={`agent-team-spent-${member.id}`} /></p>}
          {member.mayHaveSpent && <ByoaSpentNote language={language} />}
        </div>
      ))}
    </section>
  );
}

const KIND_LABEL = {
  zho: { parent: '分自', branch: '分支', card: '会话卡' },
  en: { parent: 'Branched from', branch: 'Branch', card: 'Card' },
} as const;

function ThreadsTab({ data, language, onOpened }: { data: AgentDrawerData; language: Lang; onOpened: () => void }) {
  const zh = language === 'zho';
  const handlers = useAgentSessionDirectoryStore(state => state.handlers);
  if (!data.sessionId) return <Empty>{zh ? '先打开一段对话。' : 'Open a conversation first.'}</Empty>;
  if (!data.related.length) return <Empty>{zh ? '没有相关的会话（分支或画布会话卡）。' : 'No related conversations (branches or canvas cards).'}</Empty>;
  return (
    <ul className="agent-drawer-list" data-testid="agent-drawer-threads">
      {data.related.map(row => {
        const status = data.relatedStatus(row);
        const label = sidebarSessionStatusLabel(status, language);
        return (
          <li key={row.id} className="agent-drawer-list__item">
            <button type="button" className="agent-drawer-row" disabled={!handlers} onClick={() => { void handlers?.open(row.id); onOpened(); }}>
              <span className="agent-drawer-row__kind">{KIND_LABEL[language][row.kind]}</span>
              <span className="agent-drawer-row__title">{row.title || (zh ? '新对话' : 'New chat')}</span>
              {status === 'idle' ? <span className="agent-drawer-row__meta">{row.updatedAt ? timelineRelativeTime(row.updatedAt, language) : ''}</span> : null}
              <span className="agent-drawer-mark" data-status={status} {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}>{status === 'approval' && <><i /><i /><i /></>}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function AgentDrawerTabPanel({ tab, data, language = 'zho', onOpenChat }: { tab: Exclude<AgentDrawerTab, 'chat'>; data: AgentDrawerData; language?: Lang; onOpenChat: () => void }) {
  return (
    <div className="agent-drawer-tab" role="tabpanel" aria-labelledby={`agent-drawer-tab-${tab}`} data-testid={`agent-drawer-panel-${tab}`}>
      {tab === 'changes' && <ChangesTab data={data} language={language} />}
      {tab === 'outputs' && <OutputsTab data={data} language={language} />}
      {tab === 'tasks' && <TasksTab data={data} language={language} onOpenChat={onOpenChat} />}
      {tab === 'threads' && <ThreadsTab data={data} language={language} onOpened={onOpenChat} />}
    </div>
  );
}
