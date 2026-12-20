// Raycast taste 余项（2026-12-20）：收掉重复的「谁在做什么」、抽屉标签页、侧栏置顶 / 稍后 / 已完成、
// 下一步胶囊、「始终允许」的范围与撤销、Timeline 活动热力图。
import React from 'react';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { AgentDrawerSections, requestAgentDrawerTab } from '../components/agent/AgentDrawerSections';
import { AgentRunChip, agentRunChipTarget } from '../components/agent/AgentRunChip';
import { AgentNextStepChips } from '../components/agent/AgentNextStepChips';
import { nextStepChips } from '../components/agent/agentNextSteps';
import { agentTaskCounts, agentTaskCountsLabel, relatedSessionRows, sessionChangeReceipts, sessionChangeSets, sessionOutputNodes } from '../components/agent/agentDrawerTabsModel';
import { lineageFromPersisted } from '../components/agent/agentSessionLineage';
import { useAgentThreadFeedStore } from '../components/agent/agentThreadFeedStore';
import { approvalScopeNote, revokeToolPolicy, savedToolPolicyRows, TOOL_POLICY_EVENT } from '../components/agent/agentApprovalGrants';
import type { AgentRun } from '../components/agent/agentRuns';
import type { SubagentCardModel } from '../components/agent/agentTurnReceipts';
import { AgentApprovalGrantsSection } from '../components/settings/AgentApprovalGrantsSection';
import { ProjectSidebar } from '../components/project/ProjectSidebar';
import { useProjectSidebarOverlay } from '../components/project/projectSidebarOverlay';
import { arrangeSidebarSessions, snoozeUntil, snoozeWakeLabel } from '../components/project/sessionSidebarArrange';
import { StudioTimeline } from '../components/studio/StudioTimeline';
import { activityHeatmap, localDateKey } from '../components/studio/timelineHeatmap';
import { createWorkflowNode } from '../components/workflow/constants';
import { applyWorkflowDraftChangeSet } from '../components/workflow/draftAuthority';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import type { WorkflowDocumentOperation, WorkflowDraftChangeSet, WorkflowNode, WorkflowProject } from '../components/workflow/types';
import type { WorkflowAgentDisplayMessage } from '../services/agentDisplayTypes';
import { readUserToolPolicy, writeUserToolPolicy } from '../services/agentToolPolicy';
import { useAgentApprovalGrantsStore } from '../stores/useAgentApprovalGrantsStore';
import { useAgentSessionDirectoryStore } from '../stores/useAgentSessionDirectoryStore';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';
import { useSessionSidebarPrefsStore } from '../stores/useSessionSidebarPrefsStore';
import { useStudioHubStore } from '../stores/useStudioHubStore';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));
vi.mock('../components/agent/AgentActivityPanel', () => ({
  AgentActivityPanel: ({ view }: { view: string }) => <div data-testid={`activity-${view}`} />,
}));
vi.mock('../services/browserAgentKernel', () => ({ listBrowserAgentSessions: async () => [] }));

const node = (id: string, title: string, type: WorkflowNode['type'] = 'image', metadata: Record<string, unknown> = {}): WorkflowNode => {
  const base = createWorkflowNode(id, type, { x: 0, y: 0 });
  return { ...base, title, metadata: { ...base.metadata, ...metadata } } as WorkflowNode;
};
const addNode = (n: WorkflowNode): WorkflowDocumentOperation => ({ type: 'add_node', node: n } as never);

function write(project: WorkflowProject, steps: Array<{ id: string; at: string; ops: WorkflowDocumentOperation[]; agent?: WorkflowDraftChangeSet['agent'] }>) {
  let current = project;
  for (const step of steps) {
    const result = applyWorkflowDraftChangeSet(current, { id: step.id, actor: 'agent', intent: step.id, ops: step.ops, ...(step.agent ? { agent: step.agent } : {}) });
    if (result.ok === false) throw new Error(result.error.message);
    current = { ...result.project, draftChangeSets: result.project.draftChangeSets!.map(set => (set.id === step.id ? { ...set, at: step.at } : set)) };
  }
  return current;
}

const run = (over: Partial<AgentRun> & Pick<AgentRun, 'id' | 'kind' | 'phase'>): AgentRun => ({ name: '奶蛙 2 号', tint: 'sky', naiwa: 'working', ...over });
const sub = (over: Partial<SubagentCardModel> & Pick<SubagentCardModel, 'id' | 'status'>): SubagentCardModel => ({ role: '分镜', steps: [], live: true, ...over });

beforeEach(() => {
  useCanvasAgentStore.setState({ requests: [], live: {}, mainRun: null, subRuns: {}, focusCardId: null } as never);
  useAgentThreadFeedStore.setState({ projectId: null, sessionId: '', subagents: [], queue: [], handlers: {} });
  useSessionSidebarPrefsStore.setState({ prefs: {} });
  useAgentApprovalGrantsStore.setState({ sessionGrants: [], mandate: null, handlers: null, sessionTitle: '' });
  useStudioHubStore.setState({ open: false, hub: 'skills', section: null, timelineFocus: null, handlers: {} } as never);
  localStorage.clear();
});
afterEach(() => { vi.useRealTimers(); });

/* ── 1. 收掉重复的「谁在做什么」 ── */

describe('one compact "N 运行中 · M 需要你" entry instead of a third roster', () => {
  it('counts cards + sub-agents (not the main turn) and stays hidden when only the main turn runs', () => {
    const runs = [run({ id: 'main', kind: 'main', phase: 'running' }), run({ id: 'c1', kind: 'card', phase: 'running', cardId: 'c1' }), run({ id: 'c2', kind: 'card', phase: 'waiting', cardId: 'c2' })];
    expect(agentTaskCounts(runs, [sub({ id: 's1', status: 'running' })])).toEqual({ running: 2, needs: 1 });
    expect(agentTaskCountsLabel({ running: 2, needs: 1 })).toBe('2 运行中 · 1 需要你');
    const { container } = render(<AgentRunChip runs={[run({ id: 'main', kind: 'main', phase: 'running' })]} subagents={[]} />);
    expect(container.querySelector('[data-testid="agent-run-chip"]')).toBeNull();
  });

  it('jumps to the most urgent place: a sub-agent that needs you → its card in the thread; a card that needs you → sidebar + locate', () => {
    expect(agentRunChipTarget([run({ id: 'c2', kind: 'card', phase: 'waiting', cardId: 'c2' })], [sub({ id: 's1', status: 'needs' })])).toEqual({ kind: 'thread', subagentId: 's1' });
    expect(agentRunChipTarget([run({ id: 'c2', kind: 'card', phase: 'waiting', cardId: 'c2' })], [sub({ id: 's1', status: 'running' })])).toEqual({ kind: 'sidebar', cardId: 'c2' });
    expect(agentRunChipTarget([run({ id: 'c1', kind: 'card', phase: 'running', cardId: 'c1' })], [])).toEqual({ kind: 'sidebar' });

    useWorkspaceStore.setState({ canvasView: 'spatial' } as never);
    useProjectSidebarOverlay.setState({ open: false });
    render(<AgentRunChip runs={[run({ id: 'c2', kind: 'card', phase: 'waiting', cardId: 'c2' })]} subagents={[]} />);
    const chip = screen.getByTestId('agent-run-chip');
    expect(chip).toHaveTextContent('1 需要你');
    fireEvent.click(chip);
    expect(useCanvasAgentStore.getState().focusCardId).toBe('c2');
    expect(useProjectSidebarOverlay.getState().open).toBe(true);
  });

  it('scrolls the thread to the sub-agent card that needs you', () => {
    const host = document.createElement('div');
    host.innerHTML = '<div data-testid="agent-subagent-card" data-status="done"></div><div data-testid="agent-subagent-card" data-status="needs"></div>';
    const target = host.children[1] as HTMLElement;
    target.scrollIntoView = vi.fn();
    const ref = { current: host };
    render(<AgentRunChip runs={[]} subagents={[sub({ id: 's1', status: 'needs' })]} messagesRef={ref} />);
    fireEvent.click(screen.getByTestId('agent-run-chip'));
    expect(target.scrollIntoView).toHaveBeenCalled();
  });

  it('the panel mounts the chip instead of the run strip; the sidebar drops the dead 总台 row and the team row', () => {
    const panel = readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8');
    expect(panel).not.toMatch(/<AgentRunStrip/);
    expect(panel).toMatch(/<AgentRunChip /);
    const sidebar = readFileSync('components/project/ProjectSidebar.tsx', 'utf8');
    expect(sidebar).not.toMatch(/project-sidebar-coordinator|project-sidebar-team|requestCanvasCoordinatorDesk|NaiwaTeam/);
    expect(readFileSync('components/agent/AgentDrawerSections.tsx', 'utf8')).not.toMatch(/naiwaTeamRoster|agent-team-menu/);
  });
});

/* ── 2. 抽屉标签页 ── */

describe('drawer tabs: 改动 / 产出 / 任务 / 会话', () => {
  const mine = { sessionId: 's-main', name: '主对话' };
  function seed() {
    const base: WorkflowProject = { ...createWorkflowProject('标签画布'), id: 'p-tab', nodes: [] };
    const written = write(base, [
      { id: 'cs-1', at: '2026-12-20T10:00:00Z', ops: [addNode(node('img-1', '海报主图', 'image', { href: 'blob:img-1', status: 'success' }))], agent: mine },
      { id: 'cs-2', at: '2026-12-20T10:05:00Z', ops: [addNode(node('note-1', '备注', 'text'))], agent: { sessionId: 's-other', name: '别的' } },
      { id: 'cs-3', at: '2026-12-20T10:06:00Z', ops: [addNode(node('img-2', '分镜 2', 'image'))], agent: { sessionId: 's-sub', parentSessionId: 's-main', role: '分镜', subagentId: 'sa' } },
    ]);
    useWorkflowStore.setState({ projects: [written], activeProjectId: written.id, hydrated: true });
    useAgentSessionDirectoryStore.setState({
      projectId: written.id,
      sessions: [{ id: 's-main', title: '主对话', updatedAt: '2026-12-20T10:06:00Z' }, { id: 's-card', title: '卡片会话', updatedAt: '2026-12-20T09:00:00Z' }],
      activeId: 's-main',
      busy: false,
      seenAt: {},
      handlers: { open: vi.fn(), create: vi.fn() },
    });
    return written;
  }

  it('model: only this session’s (and its sub-agents’) change sets, newest first; outputs are media nodes with a product', () => {
    const project = seed();
    expect(sessionChangeSets(project.draftChangeSets, 's-main').map(set => set.id)).toEqual(['cs-3', 'cs-1']);
    expect(sessionChangeReceipts(project.draftChangeSets, 's-main', 'zho').map(receipt => receipt.agents)).toEqual([['分镜 Agent'], []]);
    // img-2 还没有产物（没有 href / 没在生成），不算产出。
    expect(sessionOutputNodes(project.nodes, project.draftChangeSets, 's-main').map(item => item.id)).toEqual(['img-1']);
    expect(sessionOutputNodes(project.nodes, project.draftChangeSets, undefined)).toEqual([]);
  });

  it('model: related sessions = the one it branched from, its branches, then sessions bound to canvas cards (no duplicates)', () => {
    const lineage = lineageFromPersisted([
      { id: 's-main', title: '主', updatedAt: '3', metadata: { role: 'branch', branchedFrom: 's-root' } },
      { id: 's-root', title: '根', updatedAt: '1' },
      { id: 's-b1', title: '分支一', updatedAt: '4', metadata: { branchedFrom: 's-main' } },
      { id: 's-card', title: '卡片', updatedAt: '2' },
      { bogus: true },
    ]);
    const rows = relatedSessionRows({ sessionId: 's-main', lineage, directory: [], cardIndex: new Map([['s-card', ['card-1']], ['s-b1', ['card-2']]]) });
    expect(rows.map(row => [row.id, row.kind])).toEqual([['s-root', 'parent'], ['s-b1', 'branch'], ['s-card', 'card']]);
    expect(rows[2].cardIds).toEqual(['card-1']);
  });

  it('改动 lists one row per change set with mono counts; expanding shows the receipt card with its actions', () => {
    seed();
    render(<AgentDrawerSections projectId="p-tab"><div>chat body</div></AgentDrawerSections>);
    expect(within(screen.getByRole('tab', { name: /改动/ })).getByText('2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /改动/ }));
    const list = screen.getByTestId('agent-drawer-changes');
    const rows = within(list).getAllByRole('button', { expanded: false });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('分镜 Agent');
    fireEvent.click(rows[1]);
    expect(within(list).getByTestId('agent-changes-card')).toHaveTextContent('海报主图');
  });

  it('产出 shows the generated media as tiles and locates the node', () => {
    seed();
    const focus = vi.fn(() => true);
    useStudioHubStore.setState({ handlers: { focusNodes: focus } } as never);
    render(<AgentDrawerSections projectId="p-tab"><div>chat body</div></AgentDrawerSections>);
    fireEvent.click(screen.getByRole('tab', { name: /产出/ }));
    const tiles = screen.getByTestId('agent-drawer-output-tiles');
    fireEvent.click(within(tiles).getAllByRole('button')[0]);
    expect(focus).toHaveBeenCalledWith('p-tab', ['img-1']);
  });

  it('任务 lists the thread’s sub-agents and queue; stop / remove call the panel’s handlers', () => {
    seed();
    const stopMain = vi.fn();
    const removeQueued = vi.fn();
    useCanvasAgentStore.setState({ mainRun: { projectId: 'p-tab', phase: 'running', prompt: '做海报' } } as never);
    useAgentThreadFeedStore.setState({ projectId: 'p-tab', sessionId: 's-main', subagents: [sub({ id: 'sa', status: 'running', intent: '拆镜头' })], queue: [{ id: 'q1', kind: 'queued', text: '顺便换个背景' }], handlers: { stopMain, removeQueued } });
    render(<AgentDrawerSections projectId="p-tab"><div>chat body</div></AgentDrawerSections>);
    act(() => { requestAgentDrawerTab('tasks'); });
    const panel = screen.getByTestId('agent-drawer-panel-tasks');
    expect(within(panel).getByTestId('agent-subagent-card')).toHaveTextContent('拆镜头');
    fireEvent.click(within(panel).getByRole('button', { name: '停止这一轮' }));
    expect(stopMain).toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole('button', { name: /移出排队/ }));
    expect(removeQueued).toHaveBeenCalledWith('q1');
  });

  it('会话 lists card-bound sessions and opens one in the chat tab', () => {
    const project = seed();
    const card = { ...node('card-1', '卡片', 'plugin:agent-session' as WorkflowNode['type']), metadata: { agentSession: { schemaVersion: 1, host: 'iris', sessionId: 's-card', origin: 'ask', references: [] } } } as unknown as WorkflowNode;
    useWorkflowStore.setState({ projects: [{ ...project, nodes: [...project.nodes, card] }] });
    render(<AgentDrawerSections projectId="p-tab"><div>chat body</div></AgentDrawerSections>);
    fireEvent.click(screen.getByRole('tab', { name: /会话/ }));
    fireEvent.click(within(screen.getByTestId('agent-drawer-threads')).getByRole('button', { name: /卡片会话/ }));
    expect(useAgentSessionDirectoryStore.getState().handlers!.open).toHaveBeenCalledWith('s-card');
    expect(screen.getByText('chat body')).toBeVisible();
  });
});

/* ── 3. 侧栏：置顶 / 稍后处理 / 已完成 ── */

describe('sidebar: pin, snooze, done', () => {
  const NOW = Date.parse('2026-12-20T12:00:00+08:00');
  const s = (id: string, hoursAgo: number) => ({ id, updatedAt: new Date(NOW - hoursAgo * 3600_000).toISOString() });

  it('arranges: attention and the open session always show; done / snoozed hide until new activity; old idle ones fold into done', () => {
    const sessions = [s('a', 1), s('b', 2), s('c', 3), s('d', 24 * 9), s('e', 5), s('f', 24 * 10)];
    const prefs = {
      b: { doneAt: s('b', 2).updatedAt },
      c: { snoozeUntil: NOW + 3600_000, snoozedAt: s('c', 3).updatedAt },
      e: { pinnedAt: 1 },
      a: { doneAt: s('a', 1).updatedAt },
      f: { keptAt: 1 },
    };
    const out = arrangeSidebarSessions({ sessions, prefs, statusOf: x => (x.id === 'a' ? 'approval' : 'idle'), activeId: undefined, now: NOW, autoDoneMinVisible: 0 });
    expect(out.pinned.map(x => x.id)).toEqual(['e']);
    expect(out.active.map(x => x.id)).toEqual(['a', 'f']); // a 需要你压过「完成」；f 手动移回过，不自动收
    expect(out.snoozed.map(x => x.id)).toEqual(['c']);
    expect(out.done.map(x => x.id)).toEqual(['b', 'd']);
    // 列表很短时旧会话先留着（至少 5 行），不会整列空掉。
    expect(arrangeSidebarSessions({ sessions, prefs, statusOf: () => 'idle', now: NOW }).active.map(x => x.id)).toEqual(['f', 'd']);
    // 稍后到点 / 有新动静 → 回来。
    expect(arrangeSidebarSessions({ sessions, prefs, statusOf: () => 'idle', now: NOW + 2 * 3600_000 }).snoozed).toEqual([]);
    const bumped = sessions.map(x => (x.id === 'b' ? { ...x, updatedAt: new Date(NOW).toISOString() } : x));
    expect(arrangeSidebarSessions({ sessions: bumped, prefs, statusOf: () => 'idle', now: NOW }).active.map(x => x.id)).toContain('b');
    // 「有新动静时」没有时间，只等新动静。
    expect(arrangeSidebarSessions({ sessions, prefs: { c: { snoozeUntil: 0, snoozedAt: s('c', 3).updatedAt } }, statusOf: () => 'idle', now: NOW + 1e10 }).snoozed.map(x => x.id)).toEqual(['c']);
  });

  it('snooze presets land on local clock times and read back short', () => {
    const at10 = new Date(2026, 11, 20, 10, 0).getTime();
    expect(snoozeUntil('hour', at10)).toBe(at10 + 3600_000);
    expect(new Date(snoozeUntil('evening', at10)).getHours()).toBe(19);
    const at21 = new Date(2026, 11, 20, 21, 0).getTime();
    expect(new Date(snoozeUntil('evening', at21)).getDate()).toBe(21);
    expect(new Date(snoozeUntil('tomorrow', at10))).toEqual(new Date(2026, 11, 21, 9, 0));
    expect(snoozeUntil('activity', at10)).toBe(0);
    expect(snoozeWakeLabel({ snoozeUntil: 0 })).toBe('有动静时');
    expect(snoozeWakeLabel({ snoozeUntil: new Date(2026, 11, 21, 9, 0).getTime() }, 'zho', at10)).toBe('明天 09:00');
  });

  it('in the sidebar: pin moves a row to the top, 标为完成 folds it into 「已完成 1 ›」, 稍后 into 「稍后处理 1 ›」; prefs persist', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    useWorkflowStore.setState({ projects: [{ ...createWorkflowProject('侧栏'), id: 'p1' }], activeProjectId: 'p1', hydrated: true });
    useAgentSessionDirectoryStore.setState({
      projectId: 'p1',
      sessions: [{ id: 'a', title: '对话甲', ...s('a', 1) }, { id: 'b', title: '对话乙', ...s('b', 2) }, { id: 'c', title: '对话丙', ...s('c', 3) }],
      activeId: 'a', busy: false, seenAt: { a: s('a', 1).updatedAt, b: s('b', 2).updatedAt, c: s('c', 3).updatedAt }, handlers: { open: vi.fn(), create: vi.fn() },
    });
    render(<MemoryRouter><ProjectSidebar language="zho" /></MemoryRouter>);
    const titles = () => screen.getAllByTestId('project-session').map(row => row.getAttribute('title'));
    expect(titles()).toEqual(['对话甲', '对话乙', '对话丙']);
    const more = (title: string) => fireEvent.click(screen.getByRole('button', { name: `更多操作：${title}` }));

    more('对话丙');
    fireEvent.click(within(screen.getByTestId('project-session-menu')).getByRole('menuitem', { name: '置顶' }));
    expect(titles()).toEqual(['对话丙', '对话甲', '对话乙']);
    expect(JSON.parse(localStorage.getItem('iris.sidebar.sessionPrefs.v1')!).state.prefs.c.pinnedAt).toBeTypeOf('number');

    more('对话乙');
    fireEvent.click(within(screen.getByTestId('project-session-menu')).getByRole('menuitem', { name: '标为完成' }));
    expect(titles()).toEqual(['对话丙', '对话甲']);
    expect(screen.getByTestId('project-sidebar-done-toggle')).toHaveTextContent('已完成 1');

    more('对话丙');
    fireEvent.click(within(screen.getByTestId('project-session-menu')).getByRole('menuitem', { name: '1 小时后' }));
    expect(titles()).toEqual(['对话甲']);
    fireEvent.click(screen.getByTestId('project-sidebar-snoozed-toggle'));
    expect(titles()).toEqual(['对话甲', '对话丙']);

    // 打开「已完成」，移回列表。
    fireEvent.click(screen.getByTestId('project-sidebar-done-toggle'));
    more('对话乙');
    fireEvent.click(within(screen.getByTestId('project-session-menu')).getByRole('menuitem', { name: '移回列表' }));
    expect(screen.queryByTestId('project-sidebar-done-toggle')).toBeNull();
    // 正在打开的会话不会被收起。
    more('对话甲');
    fireEvent.click(within(screen.getByTestId('project-session-menu')).getByRole('menuitem', { name: '标为完成' }));
    expect(titles()[0]).toBe('对话甲');
  });
});

/* ── 4. 下一步胶囊 ── */

describe('next-step chips under the last reply', () => {
  const user = (id: string): WorkflowAgentDisplayMessage => ({ id, role: 'user', text: id });
  const reply: WorkflowAgentDisplayMessage = { id: 'r', role: 'assistant', text: '好了' };
  const tool = (toolName: string, args: Record<string, unknown> = {}, status: WorkflowAgentDisplayMessage['status'] = 'success'): WorkflowAgentDisplayMessage => ({ id: `t-${toolName}-${String(args.type || '')}`, role: 'tool', text: '', toolName, args, status });

  it('derives 2–3 chips from the tools that succeeded in the last turn only', () => {
    const image = nextStepChips([user('u1'), tool('iris_generate', { type: 'video', title: '旧视频' }), reply, user('u2'), tool('iris_generate', { type: 'image', title: '咖啡海报' }), reply]);
    expect(image.map(chip => chip.label)).toEqual(['再来 4 张备选', '放大', '做成视频']);
    expect(image[1].prompt).toBe('把「咖啡海报」放大到更高分辨率');
    expect(nextStepChips([user('u'), tool('iris_generate', { type: 'video' }), reply]).map(chip => chip.label)).toEqual(['再来一版', '配上音乐', '截一帧做封面']);
    expect(nextStepChips([user('u'), tool('iris_workflow_apply', { operations: [] }), reply]).map(chip => chip.id)).toEqual(['edit-check', 'edit-layout']);
    expect(nextStepChips([user('u'), tool('iris_web_search', { query: 'x' }), reply], 'en')[0].label).toBe('Save as a note');
  });

  it('gives nothing for a plain answer, a failed / pending tool, an error ending, or no reply yet', () => {
    expect(nextStepChips([user('u'), reply])).toEqual([]);
    expect(nextStepChips([user('u'), tool('iris_generate', { type: 'image' }, 'error'), reply])).toEqual([]);
    expect(nextStepChips([user('u'), tool('iris_generate', { type: 'image' }, 'pending'), reply])).toEqual([]);
    expect(nextStepChips([user('u'), tool('iris_generate', { type: 'image' }), reply, { id: 'e', role: 'error', text: 'x' }])).toEqual([]);
    expect(nextStepChips([user('u'), tool('iris_generate', { type: 'image' })])).toEqual([]);
  });

  it('clicking a chip hands its prompt to the composer; the panel only shows them on the last turn when idle', () => {
    const onPick = vi.fn();
    render(<AgentNextStepChips chips={nextStepChips([user('u'), tool('iris_generate', { type: 'image', title: '海报' }), reply])} onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: '做成视频' }));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ prompt: '用「海报」做成一段 5 秒视频' }));
    const panel = readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8');
    expect(panel).toMatch(/const steps = turnIndex === lastTurn \? nextSteps : \[\]/);
    expect(panel).toMatch(/sending \|\| sampleThread\.length \? \[\] : nextStepChips\(/);
  });
});

/* ── 5. 「始终允许」的范围 + 撤销 ── */

describe('saved approvals: scope note and revoke', () => {
  it('scope notes say exactly where a grant applies (project scope: see raycastApprovals.test.tsx)', () => {
    expect(approvalScopeNote('session', 'zho', '做海报')).toBe('只在这段对话「做海报」 · 换对话或刷新后失效');
    expect(approvalScopeNote('everywhere')).toBe('所有项目、所有对话 · 存在这台设备上');
    expect(savedToolPolicyRows({ iris_web_search: 'deny', 'workflow.apply': 'allow' }).map(row => [row.label, row.policy, row.scope])).toEqual([['修改画布', 'allow', 'everywhere'], ['联网搜索', 'deny', 'everywhere']]);
  });

  it('revoking a per-tool policy goes through agentToolPolicy’s own read/write and tells other views', () => {
    writeUserToolPolicy({ 'workflow.apply': 'allow', iris_grep: 'allow' });
    const heard = vi.fn();
    window.addEventListener(TOOL_POLICY_EVENT, heard);
    expect(revokeToolPolicy('workflow.apply')).toEqual({ iris_grep: 'allow' });
    expect(readUserToolPolicy()).toEqual({ iris_grep: 'allow' });
    expect(heard).toHaveBeenCalled();
    window.removeEventListener(TOOL_POLICY_EVENT, heard);
  });

  it('settings list shows session grants, the paid mandate and saved policies with their scope, each revocable', () => {
    writeUserToolPolicy({ 'workflow.apply': 'allow' });
    const revokeSessionGrant = vi.fn();
    const revokeMandate = vi.fn();
    useAgentApprovalGrantsStore.getState().register({ revokeSessionGrant, revokeMandate });
    useAgentApprovalGrantsStore.setState({ sessionTitle: '做海报' });
    useAgentApprovalGrantsStore.getState().addSessionGrant({ key: 'iris_web_search\u0000read', label: '联网搜索', projectId: 'p', sessionId: 's', grantedAt: 1 });
    useAgentApprovalGrantsStore.getState().setMandate({ projectId: 'p', sessionId: 's', maxTasks: 4, usedTasks: 1, grantedAt: 1 });
    render(<AgentApprovalGrantsSection language="zho" />);
    const rows = screen.getAllByTestId('agent-grant-row');
    expect(rows.map(row => row.getAttribute('data-scope'))).toEqual(['session', 'session', 'everywhere']);
    expect(rows[0]).toHaveTextContent('联网搜索 · 始终允许');
    expect(rows[0]).toHaveTextContent('只在这段对话「做海报」');
    expect(rows[1]).toHaveTextContent('最多 4 个任务（已用 1）');
    expect(rows[2]).toHaveTextContent('所有项目、所有对话');
    fireEvent.click(within(rows[0]).getByRole('button', { name: '撤销：联网搜索' }));
    expect(revokeSessionGrant).toHaveBeenCalledWith('iris_web_search\u0000read');
    fireEvent.click(within(rows[1]).getByRole('button', { name: /撤销/ }));
    expect(revokeMandate).toHaveBeenCalled();
    fireEvent.click(within(rows[2]).getByRole('button', { name: '撤销：修改画布' }));
    expect(readUserToolPolicy()).toEqual({});
    expect(screen.queryAllByTestId('agent-grant-row')).toHaveLength(0);
    expect(screen.getByTestId('agent-approval-grants')).toHaveTextContent('现在没有「始终允许」');
  });

  it('the panel records session grants and listens for revokes without touching AgentConfirmCard / agentToolPolicy', () => {
    const panel = readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8');
    expect(panel).toMatch(/addSessionGrant\(/);
    expect(panel).toMatch(/revokeSessionGrant: key => \{ sessionGrantsRef\.current\.delete\(key\); \}/);
    expect(panel).toMatch(/window\.addEventListener\(TOOL_POLICY_EVENT, reload\)/);
    expect(readFileSync('components/SettingsPanel.tsx', 'utf8')).toMatch(/<AgentApprovalGrantsSection /);
  });
});

/* ── 6. Timeline 活动热力图 ── */

describe('Studio Hub timeline activity heatmap', () => {
  it('counts entries per local day over 12 weeks, Monday-first columns, four levels, future cells empty', () => {
    const now = new Date(2026, 11, 20, 15, 0).getTime(); // 周日
    const at = (d: number, h = 10) => ({ at: new Date(2026, 11, d, h).toISOString() });
    const heat = activityHeatmap([at(20), at(20, 11), at(20, 12), at(20, 13), at(18), at(1), { at: 'bad' }, { at: new Date(2026, 5, 1).toISOString() }], now);
    expect(heat.weeks).toHaveLength(12);
    expect(heat.weeks.every(week => week.length === 7)).toBe(true);
    expect(new Date(heat.weeks[0][0].date + 'T00:00').getDay()).toBe(1);
    const flat = heat.weeks.flat();
    expect(flat[flat.length - 1].date).toBe(localDateKey(now));
    expect(flat.find(cell => cell.date === localDateKey(now))).toMatchObject({ count: 4, level: 4 });
    expect(flat.find(cell => cell.date === '2026-12-18')).toMatchObject({ count: 1, level: 1 });
    expect(heat).toMatchObject({ total: 6, max: 4, activeDays: 3 });
    // 周三看：本周四到周日是 future。
    const wed = activityHeatmap([], new Date(2026, 11, 16, 9).getTime()).weeks[11];
    expect(wed.map(cell => cell.future)).toEqual([false, false, false, true, true, true, true]);
  });

  it('StudioTimeline header shows the heatmap from the canvas’s real revisions', () => {
    const base: WorkflowProject = { ...createWorkflowProject('热力图'), id: 'p-heat', nodes: [] };
    const now = new Date().toISOString();
    const written = write(base, [
      { id: 'h1', at: now, ops: [addNode(node('n1', '一'))] },
      { id: 'h2', at: now, ops: [addNode(node('n2', '二'))] },
    ]);
    useWorkflowStore.setState({ projects: [written], activeProjectId: written.id, hydrated: true });
    render(<StudioTimeline language="zho" projectId={written.id} activeProjectId={written.id} />);
    const heat = screen.getByTestId('studio-timeline-heatmap');
    expect(within(heat).getByRole('img')).toHaveAccessibleName('最近 12 周：2 次改动，1 天有动静');
    expect(heat.querySelectorAll('i')).toHaveLength(84);
    expect(heat.querySelector('i[data-level="4"]')).not.toBeNull();
  });
});
