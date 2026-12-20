import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));
vi.mock('../services/browserAgentKernel', async importOriginal => {
  const actual = await importOriginal<typeof import('../services/browserAgentKernel')>();
  return {
    ...actual,
    listBrowserAgentSessions: vi.fn(async (projectId: string) => (projectId === 'p2'
      ? [{ id: 's-bg', title: '后台跑的分镜', updatedAt: '2026-12-19T10:00:00.000Z' }, { id: 's-quiet', title: '安静的会话', updatedAt: '2026-12-19T09:00:00.000Z' }]
      : [])),
  };
});

import { ProjectSidebar } from '../components/project/ProjectSidebar';
import { createBrowserAgentTools } from '../services/browserAgentKernel';
import { agentSessionCardIndex, deriveSidebarSessionStatus } from '../components/workflow/agentSessionTrace';
import { createWorkflowNode } from '../components/workflow/constants';
import { applyWorkflowDraftChangeSet, applyWorkflowMutation } from '../components/workflow/draftAuthority';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { buildChangeSetNodeRows, buildWorkflowTimeline, changeSetCounts, timelineAgentLabel } from '../components/workflow/timeline';
import type { WorkflowNode, WorkflowProject } from '../components/workflow/types';
import { useAgentSessionDirectoryStore } from '../stores/useAgentSessionDirectoryStore';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';

/* ── P0-1 侧栏状态 ── */

describe('deriveSidebarSessionStatus (background sessions included)', () => {
  it('a background card waiting for approval reads as "needs you", above running and unread', () => {
    expect(deriveSidebarSessionStatus({ cards: [{ phase: 'running', approvalPending: true }] })).toBe('approval');
    expect(deriveSidebarSessionStatus({ cards: [{ phase: 'running' }, { phase: 'running', approvalPending: true }], directoryUnread: true })).toBe('approval');
  });

  it('background running without a panel; done-unread vs seen; conflicts are "needs you"; seen folds to idle', () => {
    expect(deriveSidebarSessionStatus({ cards: [{ phase: 'queued' }] })).toBe('running');
    expect(deriveSidebarSessionStatus({ cards: [{ phase: 'done', completedKey: 'k1' }] })).toBe('unread');
    expect(deriveSidebarSessionStatus({ cards: [{ phase: 'done', completedKey: 'k1', seenKey: 'k1' }] })).toBe('idle');
    expect(deriveSidebarSessionStatus({ cards: [{ phase: 'done', completedKey: 'k1', conflicts: 1 }] })).toBe('approval');
    expect(deriveSidebarSessionStatus({ cards: [{ phase: 'error' }, { phase: 'running' }] })).toBe('error');
    expect(deriveSidebarSessionStatus({})).toBe('idle');
  });

  it('the panel session: asking / approval = needs you, busy = running; panel state only counts for the active session', () => {
    expect(deriveSidebarSessionStatus({ panelActive: true, panelBusy: true, panelPhase: 'asking' })).toBe('approval');
    expect(deriveSidebarSessionStatus({ panelActive: true, panelBusy: true, panelPhase: 'approval' })).toBe('approval');
    expect(deriveSidebarSessionStatus({ panelActive: true, panelBusy: true })).toBe('running');
    expect(deriveSidebarSessionStatus({ panelActive: false, panelBusy: true, panelPhase: 'approval', directoryUnread: true })).toBe('unread');
  });

  it('maps sessions to the cards bound to them through metadata.agentSession.sessionId', () => {
    const card = (id: string, sessionId?: string) => ({ id, metadata: sessionId ? { agentSession: { schemaVersion: 1 as const, host: 'iris' as const, sessionId, origin: 'ask' as const, references: [], createdAt: '' } } : {} });
    const index = agentSessionCardIndex([card('c1', 's1'), card('c2', 's1'), card('c3', 's2'), card('n1')]);
    expect(index.get('s1')).toEqual(['c1', 'c2']);
    expect(index.get('s2')).toEqual(['c3']);
    expect(index.size).toBe(2);
  });
});

function sessionCard(id: string, sessionId: string): WorkflowNode {
  return {
    ...createWorkflowNode(id, 'text', { x: 0, y: 0 }),
    title: 'Agent 会话',
    metadata: { agentSession: { schemaVersion: 1, host: 'iris', sessionId, origin: 'ask', references: [], createdAt: '2026-12-19T00:00:00.000Z' } },
  } as WorkflowNode;
}

describe('project sidebar: status slot for every session, wired from the canvas agent store', () => {
  beforeEach(() => {
    const p1: WorkflowProject = { ...createWorkflowProject('海报项目'), id: 'p1', groupId: 'g', canvasOrder: 0, nodes: [sessionCard('card-ask', 's-ask'), sessionCard('card-new', 's-new')] };
    const p2: WorkflowProject = { ...createWorkflowProject('分镜画布'), id: 'p2', groupId: 'g', canvasOrder: 1, canvasTitle: undefined, nodes: [sessionCard('card-bg', 's-bg')] };
    useWorkflowStore.setState({ projects: [p1, p2], activeProjectId: 'p1', hydrated: true });
    useAgentSessionDirectoryStore.setState({
      projectId: 'p1',
      sessions: [
        { id: 's-main', title: '主对话', updatedAt: '2026-12-19T10:00:00.000Z' },
        { id: 's-ask', title: '等我批准', updatedAt: '2026-12-19T09:00:00.000Z' },
        { id: 's-new', title: '后台做完了', updatedAt: '2026-12-19T08:00:00.000Z' },
        { id: 's-old', title: '旧对话', updatedAt: '2026-12-18T08:00:00.000Z' },
      ],
      activeId: 's-main', busy: true, seenAt: { 's-main': '2026-12-19T10:00:00.000Z', 's-ask': '2026-12-19T09:00:00.000Z', 's-new': '2026-12-19T08:00:00.000Z', 's-old': '2026-12-18T08:00:00.000Z' },
      handlers: { open: vi.fn(), create: vi.fn() },
    });
    const store = useCanvasAgentStore.getState();
    store.setMainRun({ projectId: 'p1', phase: 'running' });
    store.setLive('card-ask', { projectId: 'p1', phase: 'running', preview: '', background: true, approval: { id: 'ap1', title: '生成 1 张图' } });
    store.setLive('card-new', { projectId: 'p1', phase: 'done', preview: '好了', background: true, completedKey: 'turn-9' });
    store.setLive('card-bg', { projectId: 'p2', phase: 'running', preview: '', background: true });
  });
  afterEach(() => {
    const store = useCanvasAgentStore.getState();
    ['card-ask', 'card-new', 'card-bg'].forEach(id => store.setLive(id, null));
    store.setMainRun(null);
    useCanvasAgentStore.setState({ seen: {} });
    useWorkflowStore.setState({ projects: [], activeProjectId: null });
  });

  const statusOf = (title: string) => screen.getAllByTestId('project-session').find(row => row.getAttribute('title') === title)
    ?.querySelector('[data-testid="project-session-status"]')?.getAttribute('data-status');

  it('shows needs-you / new result for background card sessions, running for the panel session, and running on another canvas', async () => {
    act(() => { render(<MemoryRouter><ProjectSidebar language={'zho'} /></MemoryRouter>); });
    expect(statusOf('主对话')).toBe('running');
    expect(statusOf('等我批准')).toBe('approval');
    expect(statusOf('后台做完了')).toBe('unread');
    expect(statusOf('旧对话')).toBe('idle');
    expect(screen.getByRole('img', { name: '等你处理' })).toBeTruthy();
    // 别的画布的会话（异步读目录）：后台运行时在跑的显示运行中，其余空闲。
    await waitFor(() => expect(statusOf('后台跑的分镜')).toBe('running'));
    expect(statusOf('安静的会话')).toBe('idle');
  });

  it('a card turn seen in the drawer no longer reads as unread', () => {
    useCanvasAgentStore.getState().markSeen('card-new', 'turn-9');
    act(() => { render(<MemoryRouter><ProjectSidebar language={'zho'} /></MemoryRouter>); });
    expect(statusOf('后台做完了')).toBe('idle');
  });
});

/* ── P0-2 rev 署名 ── */

function baseProject(): WorkflowProject {
  let project = createWorkflowProject('署名测试');
  const result = applyWorkflowDraftChangeSet(project, { actor: 'ui', intent: 'seed', ops: [{ type: 'add_node', node: { ...createWorkflowNode('n1', 'image', { x: 0, y: 0 }), title: '海报 1' } }] });
  if (result.ok === false) throw new Error(result.error.message);
  project = result.project;
  return project;
}

describe('change-set attribution', () => {
  it('records the agent session on agent mutations, ignores it for UI writes, and keeps it when the same turn merges', () => {
    let project = baseProject();
    const first = applyWorkflowMutation(project, {
      projectId: project.id, expectedRevision: project.draftVersion || 1, mutationId: 'turn-1', source: 'agent', intent: 'agent edit',
      ops: [{ type: 'update_node', id: 'n1', metadata: { prompt: '雨夜' } }],
      agent: { sessionId: 's-42', name: '  海报配色  ' },
    });
    if (first.ok === false) throw new Error(first.error.message);
    expect(first.changeSet.agent).toEqual({ sessionId: 's-42', name: '海报配色' });
    project = first.project;
    // 同一回合（同一 mutationId 作为 ChangeSet id）再写一次：合并进同一个 ChangeSet，署名不丢。
    const merged = applyWorkflowDraftChangeSet(project, { id: 'turn-1', actor: 'agent', intent: 'again', ops: [{ type: 'move_nodes', positions: [{ id: 'n1', position: { x: 40, y: 0 } }] }], agent: { sessionId: 's-42' } });
    if (merged.ok === false) throw new Error(merged.error.message);
    expect(merged.changeSet.id).toBe('turn-1');
    expect(merged.changeSet.agent?.sessionId).toBe('s-42');
    const ui = applyWorkflowMutation(merged.project, {
      projectId: project.id, expectedRevision: merged.project.draftVersion || 1, mutationId: 'ui-1', source: 'ui', intent: 'ui edit',
      ops: [{ type: 'update_node', id: 'n1', patch: { title: '海报 A' } }],
      agent: { sessionId: 'should-not-stick' },
    });
    if (ui.ok === false) throw new Error(ui.error.message);
    expect(ui.changeSet.agent).toBeUndefined();
  });

  it('the attribution does not change the idempotency hash (replaying the same mutation still matches)', () => {
    const project = baseProject();
    const envelope = { projectId: project.id, expectedRevision: project.draftVersion || 1, mutationId: 'm-1', source: 'agent' as const, ops: [{ type: 'update_node' as const, id: 'n1', metadata: { prompt: 'a' } }] };
    const first = applyWorkflowMutation(project, { ...envelope, agent: { sessionId: 's1' } });
    if (first.ok === false) throw new Error(first.error.message);
    const replay = applyWorkflowMutation(first.project, { ...envelope, agent: { sessionId: 's2' } });
    expect(replay.ok && replay.receipt.replayed).toBe(true);
  });

  it('end to end: an agent tool write through the command surface records the session that made it', async () => {
    const project = { ...createWorkflowProject('工具署名'), id: 'project-attr', nodes: [{ ...createWorkflowNode('img-1', 'image', { x: 0, y: 0 }), title: '海报' }] };
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id, hydrated: true });
    const apply = createBrowserAgentTools({
      projectId: project.id, confirm: vi.fn(async () => true), activeChangeSetId: 'turn-attr',
      getApproval: () => ({ mode: 'yolo' }),
      getAgentAttribution: () => ({ sessionId: 's-tool', name: '配色会话' }),
    }).find(item => item.label === 'workflow.apply')!;
    await apply.execute('c1', { expectedRevision: project.draftVersion || 1, mutationId: 'tool-attr-1', operations: [{ type: 'update_node', id: 'img-1', patch: { title: '海报 v2' } }] } as never, undefined as never);
    const last = useWorkflowStore.getState().projects.find(item => item.id === project.id)?.draftChangeSets?.at(-1);
    expect(last).toMatchObject({ actor: 'agent', agent: { sessionId: 's-tool', name: '配色会话' } });
    useWorkflowStore.setState({ projects: [], activeProjectId: null });
  });

  it('timeline entries carry it; old revisions without the field still render', () => {
    let project = baseProject();
    const agentWrite = applyWorkflowDraftChangeSet(project, { actor: 'agent', intent: 'x', ops: [{ type: 'update_node', id: 'n1', metadata: { prompt: '雨夜' } }], agent: { sessionId: 's-7', name: '旧标题' } });
    if (agentWrite.ok === false) throw new Error(agentWrite.error.message);
    const legacy = applyWorkflowDraftChangeSet(agentWrite.project, { actor: 'agent', intent: 'y', ops: [{ type: 'update_node', id: 'n1', patch: { title: '海报 B' } }] });
    if (legacy.ok === false) throw new Error(legacy.error.message);
    project = legacy.project;
    const entries = buildWorkflowTimeline(project, [], 'zho');
    expect(entries[0].agent).toBeUndefined();
    expect(entries[0].text).toContain('Agent');
    expect(entries[1].agent).toEqual({ sessionId: 's-7', name: '旧标题' });
    expect(entries[2].agent).toBeUndefined();
    expect(timelineAgentLabel(entries[1].agent, 'zho', '新标题')).toBe('新标题');
    expect(timelineAgentLabel(entries[1].agent, 'zho')).toBe('旧标题');
    expect(timelineAgentLabel({ sessionId: 's', role: '分镜' }, 'zho')).toBe('分镜 Agent');
    expect(timelineAgentLabel(undefined, 'zho')).toBe('');
  });
});

/* ── P0-3 逐节点改动 ── */

describe('per-node change list', () => {
  it('lists + / − / ~ rows with what changed, and counts them', () => {
    let project = createWorkflowProject('改动列表');
    const step = (ops: Parameters<typeof applyWorkflowDraftChangeSet>[1]['ops']) => {
      const result = applyWorkflowDraftChangeSet(project, { actor: 'agent', intent: 't', ops });
      if (result.ok === false) throw new Error(result.error.message);
      project = result.project;
      return result.changeSet;
    };
    step([
      { type: 'add_node', node: { ...createWorkflowNode('a', 'image', { x: 0, y: 0 }), title: '主视觉' } },
      { type: 'add_node', node: { ...createWorkflowNode('b', 'text', { x: 400, y: 0 }), title: '旧文案' } },
    ]);
    const changeSet = step([
      { type: 'add_node', node: { ...createWorkflowNode('c', 'video', { x: 800, y: 0 }), title: '片尾' } },
      { type: 'delete_nodes', ids: ['b'] },
      { type: 'update_node', id: 'a', metadata: { prompt: '雨夜霓虹', storageKey: 'k1', status: 'success' } },
      { type: 'move_nodes', positions: [{ id: 'a', position: { x: 20, y: 0 } }] },
    ]);
    const rows = buildChangeSetNodeRows(changeSet, 'zho');
    expect(rows.map(row => [row.marker, row.name])).toEqual([['+', '片尾'], ['-', '旧文案'], ['~', '主视觉']]);
    expect(rows[0].typeLabel).toBe('视频');
    expect(rows[1].typeLabel).toBe('文本');
    expect(rows[2].kinds).toEqual(['生成图片', '提示词', '位置']);
    expect(changeSetCounts(changeSet)).toEqual({ added: 1, removed: 1, updated: 1, links: 0 });
    const en = buildChangeSetNodeRows(changeSet, 'en');
    expect(en[2].kinds).toEqual(['generated image', 'prompt', 'position']);
  });

  it('a media swap on an image node says 图片; an update with no recognised kind still says something', () => {
    const before = { ...createWorkflowNode('a', 'image', { x: 0, y: 0 }), title: '图', metadata: { storageKey: 'k1', status: 'success' as const } } as WorkflowNode;
    const after = { ...before, metadata: { ...before.metadata, storageKey: 'k2' } } as WorkflowNode;
    expect(buildChangeSetNodeRows({ nodeChanges: [{ id: 'a', before, after }] }, 'zho')[0].kinds).toEqual(['图片']);
    const bumped = { ...before, objectVersion: 9 } as WorkflowNode;
    expect(buildChangeSetNodeRows({ nodeChanges: [{ id: 'a', before, after: bumped }] }, 'zho')[0].kinds).toEqual(['属性']);
  });
});
