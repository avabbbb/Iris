import React from 'react';
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { StudioTopMenu, type StudioMenuModel } from '../components/studio/StudioTopMenu';
import { AgentChatPageSidebar } from '../components/agent/AgentChatPageSidebar';
import { LAST_PROJECT_CANVAS_KEY, resolveProjectEntryCanvas } from '../components/workflow/projectCanvases';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

// 守卫（2026-12-02 用户：「每个项目只有一个画布的还是没做」）：多画布的数据模型早已在（projectCanvases.ts），
// 但画布视图里看不到画布——顶栏只显示当前画布名，旁边的「切换工作流」菜单把所有项目的所有画布摊成一张扁平列表，
// 「新建工作流」新建的是项目；从首页打开项目总落在第一张画布。这里钉住：
//   1. 顶栏是「项目 › 画布」：项目名 + 本项目每张画布一个可见标签（tablist），+ 新建画布，菜单只列本项目的画布；
//   2. 只有一张画布时不能删画布（删整个项目回首页）；
//   3. App 给顶栏的是当前项目的画布，不是所有 WorkflowProject；
//   4. 从首页重新打开项目，回到上次打开的那张画布。

const read = (path: string) => readFileSync(path, 'utf8');

function model(over: Partial<StudioMenuModel> = {}): StudioMenuModel {
  return {
    mode: 'workflow', title: '竖版 9:16', language: 'zho',
    status: { tone: 'ready', label: '就绪', detail: '' },
    actions: { changeMode: vi.fn(), toggleLanguage: vi.fn(), openSettings: vi.fn() },
    projectTitle: '夕阳咖啡广告',
    projectList: [{ id: 'c1', title: '主画布' }, { id: 'c2', title: '竖版 9:16' }, { id: 'c3', title: '夜景' }],
    activeProjectIndex: 1,
    projectActions: { create: vi.fn(), remove: vi.fn(), rename: vi.fn(), renameProject: vi.fn(), setActiveByIndex: vi.fn() },
    ...over,
  };
}

const renderTop = (m: StudioMenuModel) => render(<MemoryRouter initialEntries={['/app']}><StudioTopMenu model={m} /></MemoryRouter>);

describe('project › canvases in the top bar', () => {
  beforeEach(() => { useWorkspaceStore.setState({ canvasView: 'spatial' }); });

  it('shows the project name and one visible tab per canvas, switches and creates canvases', () => {
    const m = model();
    renderTop(m);
    expect(screen.getByTestId('project-canvas-bar-project')).toHaveTextContent('夕阳咖啡广告');
    const tabs = within(screen.getByRole('tablist', { name: '本项目的画布' })).getAllByRole('tab');
    expect(tabs.map(tab => tab.textContent)).toEqual(['主画布', '竖版 9:16', '夜景']);
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(tabs[2]);
    expect(vi.mocked(m.projectActions!.setActiveByIndex).mock.calls.map(call => call[0])).toEqual([2]);
    fireEvent.click(screen.getByRole('button', { name: '新建画布' }));
    expect(m.projectActions!.create).toHaveBeenCalledTimes(1);
  });

  it('renames the canvas from its tab and the project from its name', () => {
    const m = model();
    renderTop(m);
    fireEvent.doubleClick(screen.getAllByRole('tab')[1]);
    const canvasInput = screen.getByRole('textbox', { name: '画布名称' });
    fireEvent.change(canvasInput, { target: { value: '竖版 · 终稿' } });
    fireEvent.keyDown(canvasInput, { key: 'Enter' });
    expect(m.projectActions!.rename).toHaveBeenCalledWith('竖版 · 终稿');
    fireEvent.doubleClick(screen.getByTestId('project-canvas-bar-project'));
    const projectInput = screen.getByRole('textbox', { name: '项目名称' });
    fireEvent.change(projectInput, { target: { value: '咖啡广告 2027' } });
    fireEvent.keyDown(projectInput, { key: 'Enter' });
    expect(m.projectActions!.renameProject).toHaveBeenCalledWith('咖啡广告 2027');
  });

  it('the canvas menu lists only this project’s canvases and deletes a canvas (never the last one)', () => {
    const m = model();
    const { unmount } = renderTop(m);
    fireEvent.click(screen.getByRole('button', { name: '画布菜单' }));
    const menu = screen.getByTestId('project-canvas-menu');
    expect(within(menu).getAllByRole('option').map(o => o.textContent)).toEqual(['主画布', '竖版 9:16', '夜景']);
    expect(within(menu).queryByText(/工作流/)).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: '删除当前画布' }));
    fireEvent.click(within(screen.getByRole('alertdialog', { name: '删除画布确认' })).getByRole('button', { name: '删除' }));
    expect(m.projectActions!.remove).toHaveBeenCalledTimes(1);
    unmount();

    renderTop(model({ projectList: [{ id: 'c1', title: '主画布' }], activeProjectIndex: 0, title: '主画布' }));
    fireEvent.click(screen.getByRole('button', { name: '画布菜单' }));
    expect(screen.getByRole('menuitem', { name: '删除当前画布' })).toBeDisabled();
  });

  it('App hands the top bar the current project’s canvases, not every WorkflowProject', () => {
    const app = read('App.tsx');
    expect(app).not.toMatch(/projectList: workflowProjects\.map/);
    expect(app).toMatch(/projectList: activeProjectCanvases\.map/);
    expect(app).toMatch(/workflowCreateCanvas\(activeWorkflowProjectId/);
    expect(app).toMatch(/resolveProjectEntryCanvas\(/);
  });
});

describe('reopening a project lands on its last canvas', () => {
  beforeEach(() => {
    localStorage.removeItem(LAST_PROJECT_CANVAS_KEY);
    const a = { ...createWorkflowProject('夕阳咖啡广告'), id: 'c1', canvasOrder: 0 };
    const b = { ...createWorkflowProject('竖版'), id: 'c2', groupId: 'c1', canvasOrder: 1 };
    const other = { ...createWorkflowProject('另一个项目'), id: 'o1', canvasOrder: 0 };
    useWorkflowStore.setState({ projects: [a, b, other], activeProjectId: 'c1', hydrated: true });
  });
  afterEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); localStorage.removeItem(LAST_PROJECT_CANVAS_KEY); });

  it('the chat page project card names the project, then the current canvas and the canvas count', () => {
    const canvas = useWorkflowStore.getState().projects.find(p => p.id === 'c2')!;
    render(<AgentChatPageSidebar language="zho" project={canvas} userApiKeys={[]} onOpenSettings={vi.fn()} onOpenCanvas={vi.fn()} onOpenConnections={vi.fn()} probeBridge={async () => ({ bridgeOnline: false, hosts: [] }) as never} />);
    const card = screen.getByTestId('chat-side-project');
    expect(card.querySelector('.chat-side__value')?.textContent).toBe('夕阳咖啡广告');
    expect(screen.getByTestId('chat-side-canvas').textContent).toBe('画布「竖版」· 共 2 张');
  });

  it('remembers the canvas per project and falls back to the first canvas', () => {
    const store = useWorkflowStore.getState();
    expect(resolveProjectEntryCanvas(store.projects, 'c1')).toBe('c1');
    store.setActiveProject('c2');
    store.setActiveProject('o1');
    expect(resolveProjectEntryCanvas(useWorkflowStore.getState().projects, 'c1')).toBe('c2');
    expect(resolveProjectEntryCanvas(useWorkflowStore.getState().projects, 'o1')).toBe('o1');
    const created = useWorkflowStore.getState().createCanvas('c1', '夜景')!;
    expect(resolveProjectEntryCanvas(useWorkflowStore.getState().projects, 'c1')).toBe(created);
    useWorkflowStore.getState().deleteProjects([created]);
    expect(resolveProjectEntryCanvas(useWorkflowStore.getState().projects, 'c1')).toBe('c1');
  });
});
