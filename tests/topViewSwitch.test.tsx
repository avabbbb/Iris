// 顶栏 聊天 · 画布 · 连接（2026-12-01 用户决定，取代 画布 · Cut · Agent）。
// - 聊天 = 右侧抽屉里同一个 IrisAgentPanel 整页显示：App 只挂一个 IrisAgentPanel，抽屉换成 page 模式，子树不重挂载（同一会话、不重连）。
// - 连接 = 原 Agent 视图的本地 Agent 连接页。
// - Cut 与故事版不再有入口：App 不挂 CutPage / 故事版，画布里也没有跳到故事版的入口；文件保留不删。
// - 存过的旧视图值（agent / reverse / cut / table）不会落到空白页。
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React, { useEffect } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StudioRightDrawer } from '../components/studio/StudioRightDrawer';
import { DrawerChromeCollapse } from '../components/studio/drawerChrome';
import { normalizeCanvasView, useWorkspaceStore } from '../stores/useWorkspaceStore';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const app = read('App.tsx');

describe('top view switch: 聊天 · 画布 · 连接', () => {
  it('maps every stored or legacy view value to a live view', () => {
    expect(normalizeCanvasView('chat')).toBe('chat');
    expect(normalizeCanvasView('spatial')).toBe('spatial');
    expect(normalizeCanvasView('connections')).toBe('connections');
    expect(normalizeCanvasView('agent')).toBe('connections');
    for (const legacy of ['reverse', 'cut', 'table', undefined, null, 42, 'nope']) {
      expect(normalizeCanvasView(legacy)).toBe('spatial');
    }
  });

  it('migrates a v3 persisted workspace (Cut / Agent) to the new views', async () => {
    const options = (useWorkspaceStore as unknown as { persist: { getOptions: () => { version?: number; migrate?: (s: unknown, v: number) => unknown } } }).persist.getOptions();
    expect(options.version).toBe(4);
    const migrate = options.migrate!;
    expect(await migrate({ canvasView: 'reverse', activeView: 'workflow' }, 3)).toMatchObject({ canvasView: 'spatial' });
    expect(await migrate({ canvasView: 'agent', activeView: 'workflow' }, 3)).toMatchObject({ canvasView: 'connections' });
    expect(await migrate({ canvasView: 'table' }, 1)).toMatchObject({ canvasView: 'spatial' });
    expect(await migrate({ activeView: 'table' }, 1)).toMatchObject({ canvasView: 'spatial' });
  });

  it('normalizes legacy values passed to setCanvasView at runtime', () => {
    useWorkspaceStore.getState().setCanvasView('reverse' as never);
    expect(useWorkspaceStore.getState().canvasView).toBe('spatial');
    useWorkspaceStore.getState().setCanvasView('agent' as never);
    expect(useWorkspaceStore.getState().canvasView).toBe('connections');
    useWorkspaceStore.getState().setCanvasView('spatial');
  });

  it('App mounts one IrisAgentPanel, shared by the drawer and the chat page', () => {
    expect(app.match(/<IrisAgentPanel\b/g)).toHaveLength(1);
    // 首页（#/home）上抽屉收起但不卸载（会话不断线）。
    expect(app).toMatch(/open=\{!onHome && \(\(canvasView === 'spatial' && rightOpen\) \|\| canvasView === 'chat'\)\}/);
    expect(app).toMatch(/page=\{canvasView === 'chat'\}/);
    expect(app).toMatch(/\{\(rightTab === 'agent' \|\| canvasView === 'chat'\) && \(<AgentDrawerSections/);
  });

  it('Cut and the storyboard have no entry point, but their files stay', () => {
    expect(app).not.toMatch(/CutPage|IrisStoryboardPage|'reverse'/);
    expect(read('components/workflow/InfiniteWorkflow.tsx')).not.toMatch(/setCanvasView\('reverse'\)|IrisStoryboardPage|useReverseStore/);
    expect(read('components/studio/StudioTopMenu.tsx')).not.toMatch(/'reverse'|'Cut'/);
    for (const file of ['components/cut/CutPage.tsx', 'components/cut/CutEditor.tsx', 'components/reverse/IrisStoryboardPage.tsx', 'stores/useReverseStore.ts']) {
      expect(existsSync(resolve(root, file))).toBe(true);
    }
  });

  it('top tabs use readable token colours (no 50% opacity ink, no raw colour)', () => {
    const menu = read('components/studio/StudioTopMenu.tsx');
    expect(menu).toMatch(/className="studio-top-menu__mode /);
    expect(menu).not.toMatch(/opacity-50 hover:opacity-80/);
    const css = read('styles/studio.css');
    const rules = css.slice(css.indexOf('.studio-top-menu__mode {'));
    expect(rules).toMatch(/\.studio-top-menu__mode \{ color: var\(--isl-ink-soft\)/);
    expect(rules).toMatch(/\.studio-top-menu__mode\[aria-selected='true'\] \{ color: var\(--isl-ink\); background: var\(--isl-card\)/);
    expect(rules.slice(0, rules.indexOf('@container'))).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });

  it('page mode keeps the same chat instance mounted and drops resize / collapse', () => {
    let mounts = 0;
    function Probe() {
      useEffect(() => { mounts += 1; }, []);
      return <div data-testid="probe"><DrawerChromeCollapse /></div>;
    }
    const drawer = (page: boolean, open: boolean) => (
      <StudioRightDrawer open={open} page={page} onOpenChange={() => undefined} outerGap={0} width={360} minWidth={280} maxWidth={640} onWidthChange={() => undefined} flush docked inlineChromeTabs={['agent']} activeTab="agent" onTabChange={() => undefined} tabs={[{ id: 'agent', label: 'Chat', icon: null }]}>
        <Probe />
      </StudioRightDrawer>
    );
    const { container, rerender } = render(drawer(false, true));
    expect(container.querySelector('[role="separator"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: '收起右侧面板' })).toBeTruthy();

    rerender(drawer(true, true));
    const aside = container.querySelector('aside')!;
    expect(aside.classList.contains('compact-right-panel--page')).toBe(true);
    expect(aside.getAttribute('data-page')).toBe('true');
    expect(container.querySelector('[role="separator"]')).toBeNull();
    expect(screen.queryByRole('button', { name: '收起右侧面板' })).toBeNull();

    rerender(drawer(false, false)); // 连接视图：隐藏但不卸载
    rerender(drawer(false, true));
    expect(mounts).toBe(1);
  });
});
