import React from 'react';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { ProjectSidebar } from '../components/project/ProjectSidebar';
import { CANVAS_LOGO_MENU_RAIL_ACTIONS } from '../components/studio/CanvasLogoMenu';
import { StudioTopMenu, type StudioMenuModel } from '../components/studio/StudioTopMenu';
import { useProjectSidebarOverlay } from '../components/project/projectSidebarOverlay';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { useAgentSessionDirectoryStore } from '../stores/useAgentSessionDirectoryStore';
import { useStudioHubStore } from '../stores/useStudioHubStore';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

// 守卫（2026-12-01 用户决定）：画布视图不再渲染项目侧栏的 48px 图标栏；原图标栏自上而下的每个动作
// （logo 返回首页、侧栏开关、新对话、搜索、素材库、+ 新建画布、# 画布、底部账户）都在左上角 logo 菜单里，Esc 关闭并把焦点还给 logo。

const model: StudioMenuModel = {
  mode: 'workflow', title: '咖啡广告', themeMode: 'dark', resolvedTheme: 'dark', language: 'zho',
  status: { tone: 'ready', label: '就绪', detail: '' },
  actions: { changeMode: vi.fn(), setThemeMode: vi.fn(), toggleLanguage: vi.fn(), openSettings: vi.fn() },
};
const Where = () => <span data-testid={'where'}>{useLocation().pathname}</span>;
const renderTop = () => render(<MemoryRouter initialEntries={['/app']}><Routes><Route path={'*'} element={<><StudioTopMenu model={model} /><Where /></>} /></Routes></MemoryRouter>);
const trigger = () => screen.getByRole('button', { name: 'Iris 菜单' });

describe('canvas: no left rail, logo menu carries every rail action', () => {
  const create = vi.fn();
  beforeEach(() => {
    const a = { ...createWorkflowProject('咖啡广告'), id: 'c1', canvasOrder: 0 };
    const b = { ...createWorkflowProject('分镜 2'), id: 'c2', groupId: 'c1', canvasOrder: 1 };
    useWorkflowStore.setState({ projects: [a, b], activeProjectId: 'c1', hydrated: true });
    useWorkspaceStore.setState({ canvasView: 'spatial' });
    useAgentSessionDirectoryStore.setState({ projectId: 'c1', sessions: [], activeId: '', busy: false, seenAt: {}, handlers: { open: vi.fn(), create } });
    useProjectSidebarOverlay.getState().hide();
  });
  afterEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); create.mockReset(); });

  it('App renders the project sidebar on chat only; on the canvas only as the logo-menu overlay (no rail)', () => {
    const app = readFileSync('App.tsx', 'utf8');
    expect(app).not.toMatch(/canvasView !== 'connections' && <ProjectSidebar/);
    expect(app).toMatch(/canvasView === 'chat' && <ProjectSidebar language=\{language\} \/>/);
    expect(app).toMatch(/canvasView === 'spatial' && projectSidebarOverlayOpen && <ProjectSidebar language=\{language\} overlay \/>/);
  });

  it('the logo is a rounded-rectangle menu button (menu-button ARIA), not a pill', () => {
    renderTop();
    const button = trigger();
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: '返回首页' })).toBeNull();
    const css = readFileSync('styles/canvasLogoMenu.css', 'utf8');
    expect(css).not.toMatch(/999px|9999px|border-radius: 50%/);
    expect(readFileSync('styles/projectHome.css', 'utf8')).toMatch(/\.iris-flymenu__trigger \{[^}]*border-radius: var\(--isl-r-sm\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
  });

  it('exposes every former rail action with an icon and a label', () => {
    renderTop();
    act(() => { fireEvent.click(trigger()); });
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu');
    for (const key of CANVAS_LOGO_MENU_RAIL_ACTIONS) {
      const el = menu.querySelector(`[data-action="${key}"]`);
      expect(el, key).not.toBeNull();
    }
    for (const name of ['返回项目首页', '打开项目侧栏', '新对话', '搜索画布与对话', '素材库', '新建画布', '账户 · 登录']) {
      const item = screen.getByRole('menuitem', { name });
      expect(item.querySelector('svg'), name).not.toBeNull();
    }
    const canvases = screen.getAllByRole('menuitemradio');
    expect(canvases.map(item => item.textContent)).toEqual(['咖啡广告', '分镜 2']);
    expect(canvases[0].getAttribute('aria-checked')).toBe('true');
  });

  it('runs the rail actions: switch canvas, new chat, library, sidebar + search overlay, home', () => {
    renderTop();
    act(() => { fireEvent.click(trigger()); });
    act(() => { fireEvent.click(screen.getByRole('menuitemradio', { name: '分镜 2' })); });
    expect(useWorkflowStore.getState().activeProjectId).toBe('c2');
    act(() => { fireEvent.click(trigger()); });
    act(() => { fireEvent.click(screen.getByRole('menuitem', { name: '新对话' })); });
    expect(create).toHaveBeenCalledOnce();
    act(() => { fireEvent.click(trigger()); });
    act(() => { fireEvent.click(screen.getByRole('menuitem', { name: '素材库' })); });
    expect(useStudioHubStore.getState().open).toBe(true);
    act(() => { useStudioHubStore.getState().close(); });
    act(() => { fireEvent.click(trigger()); });
    act(() => { fireEvent.click(screen.getByRole('menuitem', { name: '搜索画布与对话' })); });
    expect(useProjectSidebarOverlay.getState()).toMatchObject({ open: true, search: true });
    act(() => { fireEvent.click(trigger()); });
    act(() => { fireEvent.click(screen.getByRole('menuitem', { name: '返回项目首页' })); });
    expect(screen.getByTestId('where').textContent).toBe('/home');
  });

  it('keyboard: ArrowDown opens and focuses the first item; Esc closes and returns focus to the logo', () => {
    renderTop();
    const button = trigger();
    button.focus();
    act(() => { fireEvent.keyDown(button, { key: 'ArrowDown' }); });
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: '返回项目首页' }));
    act(() => { fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' }); });
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger());
  });

  it('outside click closes the menu', () => {
    renderTop();
    act(() => { fireEvent.click(trigger()); });
    act(() => { fireEvent.mouseDown(document.body); });
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('the overlay sidebar (opened from the menu) is expanded, opens with search, and Esc closes it', () => {
    act(() => { useProjectSidebarOverlay.getState().show({ search: true }); });
    render(<MemoryRouter><ProjectSidebar language={'zho'} overlay /></MemoryRouter>);
    const aside = screen.getByTestId('project-sidebar');
    expect(aside.getAttribute('data-collapsed')).toBe('false');
    expect(aside.getAttribute('data-overlay')).toBe('true');
    expect(screen.getByRole('textbox', { name: '搜索对话' })).toBeTruthy();
    expect(screen.getAllByTestId('project-canvas')).toHaveLength(2);
    act(() => { fireEvent.keyDown(document.body, { key: 'Escape' }); });
    expect(useProjectSidebarOverlay.getState().open).toBe(false);
  });

  it('chat view keeps the plain back-to-home logo (its sidebar is untouched)', () => {
    useWorkspaceStore.setState({ canvasView: 'chat' });
    renderTop();
    expect(screen.getByRole('button', { name: '返回首页' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Iris 菜单' })).toBeNull();
  });
});
