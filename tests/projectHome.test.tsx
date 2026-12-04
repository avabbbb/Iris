import React from 'react';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { ProjectHome } from '../components/home/ProjectHome';
import {
  HOME_BLANK_KEY,
  HOME_SAMPLE_KEY,
  HOME_SELECTION_STORAGE_KEY,
  buildHomeStrip,
  homeProjectKey,
  latestProjectMedia,
  resolveHomeSelection,
  stepHomeSelection,
} from '../components/home/homeModel';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { StudioTopMenu, type StudioMenuModel } from '../components/studio/StudioTopMenu';
import type { WorkflowProject } from '../components/workflow/types';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

function project(id: string, title: string, updatedAt: string, nodes: WorkflowProject['nodes'] = []): WorkflowProject {
  return { ...createWorkflowProject(title), id, nodes, updatedAt, createdAt: updatedAt };
}

const older = project('p-old', '旧项目', '2026-11-30T10:00:00.000Z');
const newer = project('p-new', '新项目', '2026-11-30T12:00:00.000Z', [
  { id: 'n1', type: 'image', title: '图', position: { x: 0, y: 0 }, width: 10, height: 10, isVisible: true, isLocked: false, metadata: { storageKey: 'k-ok', prompt: '一只猫' } },
  { id: 'n2', type: 'video', title: '坏', position: { x: 0, y: 0 }, width: 10, height: 10, isVisible: true, isLocked: false, metadata: { storageKey: 'k-bad', status: 'error' } },
]);

describe('project home model', () => {
  it('orders the strip as recent projects (newest first), then +, then the sample', () => {
    expect(buildHomeStrip([newer, older]).map(item => item.key)).toEqual([homeProjectKey('p-new'), homeProjectKey('p-old'), HOME_BLANK_KEY, HOME_SAMPLE_KEY]);
  });

  it('shows one tile per sample: once a 示例 canvas exists, the strip drops the second same-named 示例 entry', () => {
    const opened = project('p-sample', '示例 · 用奶蛙做一个 LOGO', '2026-11-30T21:00:00+08:00', [
      { id: 's1', type: 'image', title: '示例 · 上传的奶蛙照片', position: { x: 0, y: 0 }, width: 280, height: 280, isVisible: true, isLocked: false, metadata: { sampleRole: 'naiwa-logo:photo' } },
    ]);
    expect(buildHomeStrip([newer, opened]).map(item => item.key)).toEqual([homeProjectKey('p-sample'), homeProjectKey('p-new'), HOME_BLANK_KEY]);
  });

  it('restores the last selection, else falls back to the active / newest project, else +', () => {
    const items = buildHomeStrip([newer, older]);
    expect(resolveHomeSelection(items, HOME_SAMPLE_KEY, 'p-new')).toBe(HOME_SAMPLE_KEY);
    expect(resolveHomeSelection(items, homeProjectKey('deleted'), 'p-old')).toBe(homeProjectKey('p-old'));
    expect(resolveHomeSelection(items, null, null)).toBe(homeProjectKey('p-new'));
    expect(resolveHomeSelection(buildHomeStrip([]), null, null)).toBe(HOME_BLANK_KEY);
    // content first: a saved + never wins over the user's own work
    expect(resolveHomeSelection(items, HOME_BLANK_KEY, null)).toBe(homeProjectKey('p-new'));
    expect(resolveHomeSelection(buildHomeStrip([]), HOME_BLANK_KEY, null)).toBe(HOME_BLANK_KEY);
    expect(stepHomeSelection(items, HOME_SAMPLE_KEY, 1)).toBe(HOME_SAMPLE_KEY);
    expect(stepHomeSelection(items, HOME_SAMPLE_KEY, -1)).toBe(HOME_BLANK_KEY);
  });

  it('uses the latest successful image/video output as the cover, never a failed one', () => {
    expect(latestProjectMedia(newer)).toMatchObject({ type: 'image', storageKey: 'k-ok' });
    expect(latestProjectMedia(older)).toBeNull();
  });
});

describe('project home (logo → home)', () => {
  beforeEach(() => {
    localStorage.removeItem(HOME_SELECTION_STORAGE_KEY);
    useWorkflowStore.setState({ projects: [newer, older], activeProjectId: 'p-new', hydrated: true });
  });
  afterEach(() => useWorkflowStore.setState({ projects: [], activeProjectId: null }));

  const renderHome = () => {
    const onOpenProject = vi.fn();
    render(<ProjectHome language="zho" onOpenSettings={vi.fn()} onOpenProject={onOpenProject} />);
    return onOpenProject;
  };

  it('shows one strip with recent projects, a + tile and a labelled sample, and opens the selection', () => {
    const onOpenProject = renderHome();
    const options = screen.getAllByRole('option');
    expect(options.map(option => option.getAttribute('aria-label'))).toEqual(['新项目（1 张画布）', '旧项目（1 张画布）', '现在：空白画布', '示例：示例 · 用奶蛙做一个 LOGO']);
    // 标题即输入框（TapNow）：「接着做 [项目名]」，项目名是可换的词块，后面空着等你说想改什么。
    expect(screen.getByTestId('home-project-chip').textContent).toBe('新项目');
    expect(screen.getByTestId('home-primary').textContent).toBe('接着做 →');
    expect((screen.getByTestId('home-prompt') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByTestId('home-primary'));
    expect(onOpenProject).toHaveBeenLastCalledWith('p-new', undefined);
  });

  it('moves the selection with ←/→ and sends a typed prompt to the opened project', () => {
    const onOpenProject = renderHome();
    act(() => { fireEvent.keyDown(document.body, { key: 'ArrowRight' }); fireEvent.keyDown(document.body, { key: 'ArrowRight' }); });
    expect(screen.getByTestId('home-primary').textContent).toBe('上传图片或视频');
    act(() => { fireEvent.keyDown(document.body, { key: 'ArrowRight' }); });
    expect(screen.getByTestId('home-primary').textContent).toBe('打开示例 →');
    act(() => { fireEvent.keyDown(document.body, { key: 'ArrowLeft' }); fireEvent.keyDown(document.body, { key: 'ArrowLeft' }); });
    expect(screen.getByTestId('home-project-chip').textContent).toBe('旧项目');
    fireEvent.change(screen.getByTestId('home-prompt'), { target: { value: '做成 5 秒短片' } });
    fireEvent.keyDown(screen.getByTestId('home-prompt'), { key: 'Enter' });
    expect(onOpenProject).toHaveBeenLastCalledWith('p-old', '做成 5 秒短片');
    expect(localStorage.getItem(HOME_SELECTION_STORAGE_KEY)).toBe(homeProjectKey('p-old'));
  });

  it('the project name chip lists recent projects and switches to the picked one', () => {
    renderHome();
    fireEvent.click(screen.getByTestId('home-project-chip'));
    const menu = screen.getByTestId('home-project-menu');
    expect(within(menu).getByText('换一个项目')).toBeTruthy();
    fireEvent.click(within(menu).getByText('旧项目'));
    expect(screen.queryByTestId('home-project-menu')).toBeNull();
    expect(screen.getByTestId('home-project-chip').textContent).toBe('旧项目');
  });

  it('on + the big card is the upload area and the title is the prompt', () => {
    renderHome();
    fireEvent.click(screen.getByRole('option', { name: '现在：空白画布' }));
    expect((screen.getByTestId('home-prompt') as HTMLInputElement).placeholder).toBe('想做一张什么样的图？');
    const input = screen.getByTestId('home-file-input') as HTMLInputElement;
    const pick = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    fireEvent.click(screen.getByTestId('home-new'));
    expect(pick).toHaveBeenCalledOnce();
    fireEvent.change(screen.getByTestId('home-prompt'), { target: { value: '一张海报' } });
    expect(screen.getByTestId('home-primary').textContent).toBe('开始制作 →');
  });

  it('turns the + tile into an upload and the sample tile into a fresh labelled sample project', () => {
    const onOpenProject = renderHome();
    fireEvent.click(screen.getByRole('option', { name: '现在：空白画布' }));
    const input = screen.getByTestId('home-file-input') as HTMLInputElement;
    const pick = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    fireEvent.click(screen.getByTestId('home-primary'));
    expect(pick).toHaveBeenCalledOnce();
    expect(onOpenProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('option', { name: '示例：示例 · 用奶蛙做一个 LOGO' }));
    fireEvent.click(screen.getByTestId('home-primary'));
    const created = useWorkflowStore.getState().projects[0];
    expect(created.title).toBe('示例 · 用奶蛙做一个 LOGO');
    expect(created.nodes.every(node => node.title.startsWith('示例'))).toBe(true);
    expect(onOpenProject).toHaveBeenLastCalledWith(created.id, undefined);
  });
});

describe('Iris logo and routes', () => {
  it('the top-bar logo returns to the home (on the canvas via the logo menu)', () => {
    const model: StudioMenuModel = {
      mode: 'workflow', title: 'P', language: 'zho',
      status: { tone: 'ready', label: '就绪', detail: '' },
      actions: { changeMode: vi.fn(), toggleLanguage: vi.fn(), openSettings: vi.fn() },
    };
    const Where = () => <span data-testid="where">{useLocation().pathname}</span>;
    render(<MemoryRouter initialEntries={['/app']}><Routes><Route path="*" element={<><StudioTopMenu model={model} /><Where /></>} /></Routes></MemoryRouter>);
    // 画布视图（默认）：logo 是菜单，「返回项目首页」在菜单里（原项目侧栏图标栏已移除）。
    fireEvent.click(screen.getByRole('button', { name: 'Iris 菜单' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '返回项目首页' }));
    expect(screen.getByTestId('where').textContent).toBe('/home');
  });

  it('opens Iris on the home without a deep link and hides the top nav there', () => {
    const router = readFileSync('RouterHost.tsx', 'utf8');
    expect(router).toMatch(/path="\/" element={<Navigate to="\/home" replace \/>}/);
    const app = readFileSync('App.tsx', 'utf8');
    expect(app).toMatch(/topBar={onHome \? undefined : <StudioTopMenu/);
  });
});
