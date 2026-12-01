import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { migrateWorkflowProject, migrateWorkflowProjectsSafely } from '../components/workflow/migrations';
import { canvasLabel, projectCanvases, projectGroups } from '../components/workflow/projectCanvases';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { homeProjectIdOf, homeProjects, latestProjectMedia } from '../components/home/homeModel';
import { ProjectSidebar } from '../components/project/ProjectSidebar';
import { useAgentSessionDirectoryStore } from '../stores/useAgentSessionDirectoryStore';
import type { WorkflowProject } from '../components/workflow/types';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));
vi.mock('../services/browserAgentKernel', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/browserAgentKernel')>()),
  listBrowserAgentSessions: vi.fn(async (projectId: string) => (projectId === 'c2' ? [{ id: 's-c2', title: '第二张画布上的对话', updatedAt: '2026-12-01T03:00:00Z' }] : [])),
}));

/** 旧数据（v6 之前写入）：没有 groupId / canvasOrder，一个项目 = 一张画布。 */
function legacyRaw(id: string, title: string) {
  return {
    id,
    title,
    nodes: [
      { id: id + '-n1', type: 'image', title: '图', position: { x: 10, y: 20 }, width: 100, height: 80, isVisible: true, isLocked: false, metadata: { storageKey: id + '-k', prompt: '一只猫' } },
      { id: id + '-n2', type: 'video', title: '片', position: { x: 200, y: 20 }, width: 100, height: 80, isVisible: true, isLocked: false, metadata: { prompt: '推镜' } },
    ],
    connections: [{ id: id + '-e1', fromNodeId: id + '-n1', toNodeId: id + '-n2' }],
    selectedNodeIds: [id + '-n1'],
    viewport: { x: 5, y: 6, k: 1.5 },
    backgroundMode: 'lines',
    agentSessions: [],
    activeAgentSessionId: null,
    draftVersion: 7,
    snapshots: [{ id: 'snap', name: '定稿前', createdAt: '2026-11-30T00:00:00Z', nodes: [], connections: [] }],
    createdAt: '2026-11-30T00:00:00Z',
    updatedAt: '2026-11-30T01:00:00Z',
    customFutureField: { keep: true },
  };
}

describe('multi-canvas migration (no data loss)', () => {
  it('turns each legacy project into a project whose only canvas is itself, keeping every field', () => {
    const raw = legacyRaw('p1', '咖啡广告');
    const migrated = migrateWorkflowProject(raw);
    expect(migrated.groupId).toBe('p1');
    expect(migrated.canvasOrder).toBe(0);
    expect(migrated.canvasTitle).toBeUndefined();
    expect(migrated.title).toBe('咖啡广告');
    expect(migrated.nodes.map(node => [node.id, node.position, node.metadata])).toEqual(raw.nodes.map(node => [node.id, node.position, node.metadata]));
    expect(migrated.connections.map(edge => edge.id)).toEqual(['p1-e1']);
    expect(migrated.selectedNodeIds).toEqual(['p1-n1']);
    expect(migrated.viewport).toEqual({ x: 5, y: 6, k: 1.5 });
    expect(migrated.backgroundMode).toBe('lines');
    expect(migrated.draftVersion).toBe(7);
    expect(migrated.snapshots?.[0].name).toBe('定稿前');
    expect((migrated as unknown as { customFutureField: unknown }).customFutureField).toEqual({ keep: true });
    // 幂等：再迁一次不变。
    expect(migrateWorkflowProject(migrated)).toEqual(migrated);
  });

  it('keeps two legacy projects as two projects with one canvas each', () => {
    const projects = migrateWorkflowProjectsSafely([legacyRaw('a', 'A'), legacyRaw('b', 'B')]);
    const groups = projectGroups(projects);
    expect(groups.map(group => [group.groupId, group.canvases.map(canvas => canvas.id)])).toEqual([['a', ['a']], ['b', ['b']]]);
    expect(homeProjects(projects).map(project => [project.id, project.canvasCount, project.nodes.length])).toEqual([['a', 1, 2], ['b', 1, 2]]);
  });
});

describe('project canvases (store)', () => {
  beforeEach(() => {
    const head = migrateWorkflowProject(legacyRaw('c1', '咖啡广告'));
    useWorkflowStore.setState({ projects: [head], activeProjectId: 'c1', hydrated: true });
  });
  afterEach(() => useWorkflowStore.setState({ projects: [], activeProjectId: null }));

  it('creates, switches, renames and deletes canvases without touching the other canvases', () => {
    const store = useWorkflowStore.getState();
    const second = store.createCanvas('c1', '画布 2')!;
    const third = useWorkflowStore.getState().createCanvas(second, '画布 3')!;
    let state = useWorkflowStore.getState();
    expect(state.activeProjectId).toBe(third);
    expect(projectCanvases(state.projects, 'c1').map(canvasLabel)).toEqual(['咖啡广告', '画布 2', '画布 3']);
    expect(homeProjects(state.projects)).toHaveLength(1);
    expect(homeProjectIdOf(state.projects, third)).toBe('c1');

    // 给第二张画布加点内容，再改第一张画布的名字：项目名不变。
    const node = { ...state.projects.find(p => p.id === 'c1')!.nodes[0], id: 'n-on-2' };
    state.updateProject(second, { nodes: [node] });
    state.renameCanvas('c1', '分镜');
    state = useWorkflowStore.getState();
    const head = state.projects.find(p => p.id === 'c1')!;
    expect(head.title).toBe('咖啡广告');
    expect(canvasLabel(head)).toBe('分镜');

    // 删除第一张画布：第二张接过项目名，节点原样保留；第三张不受影响。
    state.deleteProjects(['c1']);
    state = useWorkflowStore.getState();
    const canvases = projectCanvases(state.projects, second);
    expect(canvases.map(canvas => canvas.id)).toEqual([second, third]);
    expect(canvases[0].title).toBe('咖啡广告');
    expect(canvasLabel(canvases[0])).toBe('画布 2');
    expect(canvases[0].nodes.map(item => item.id)).toEqual(['n-on-2']);
    expect(homeProjects(state.projects)[0].title).toBe('咖啡广告');

    // 删除整个项目 = 删掉它的全部画布。
    state.deleteProjectGroup(third);
    expect(useWorkflowStore.getState().projects).toHaveLength(0);
  });

  it('uses the latest output across all canvases as the project cover on home', () => {
    const second = useWorkflowStore.getState().createCanvas('c1')!;
    const video = { id: 'v', type: 'video' as const, title: '片', position: { x: 0, y: 0 }, width: 10, height: 10, isVisible: true, isLocked: false, metadata: { storageKey: 'k-video' } };
    useWorkflowStore.getState().updateProject(second, { nodes: [video], updatedAt: '2099-01-01T00:00:00Z' } as Partial<WorkflowProject>);
    const [project] = homeProjects(useWorkflowStore.getState().projects);
    expect(latestProjectMedia(project)).toMatchObject({ type: 'video', storageKey: 'k-video' });
  });
});

describe('project sidebar · 画布 section', () => {
  beforeEach(() => {
    const head = { ...createWorkflowProject('咖啡广告'), id: 'c1', groupId: 'c1', canvasOrder: 0 };
    const second = { ...createWorkflowProject('画布 2'), id: 'c2', groupId: 'c1', canvasOrder: 1 };
    const other = { ...createWorkflowProject('别的项目'), id: 'x1' };
    useWorkflowStore.setState({ projects: [head, second, other], activeProjectId: 'c1', hydrated: true });
    useAgentSessionDirectoryStore.setState({
      projectId: 'c1',
      sessions: [{ id: 's-c1', title: '第一张画布上的对话', updatedAt: '2026-12-01T02:00:00Z' }],
      activeId: 's-c1', busy: false, seenAt: { 's-c1': '2026-12-01T02:00:00Z' }, handlers: { open: vi.fn(), create: vi.fn() },
    });
  });
  afterEach(() => useWorkflowStore.setState({ projects: [], activeProjectId: null }));

  it('lists every canvas of the project (not other projects), each with its own nested sessions', async () => {
    act(() => { render(<MemoryRouter><ProjectSidebar language={'zho'} /></MemoryRouter>); });
    const canvases = screen.getAllByTestId('project-canvas');
    expect(canvases.map(item => item.getAttribute('data-canvas-id'))).toEqual(['c1', 'c2']);
    expect(canvases[0].textContent).toContain('第一张画布上的对话');
    await waitFor(() => expect(screen.getAllByTestId('project-canvas')[1].textContent).toContain('第二张画布上的对话'));
    expect(screen.queryByText('别的项目')).toBeNull();
  });
});
