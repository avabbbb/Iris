// 顶栏 聊天 · 画布 · 连接（2026-12-01 用户决定，取代 画布 · Cut · Agent）。
// - 聊天 = 右侧抽屉里同一个 IrisAgentPanel 整页显示：App 只挂一个 IrisAgentPanel，抽屉换成 page 模式，子树不重挂载（同一会话、不重连）。
// - 连接 = 原 Agent 视图的本地 Agent 连接页。
// - Cut 与故事版不再有入口：App 不挂 CutPage / 故事版，画布里也没有跳到故事版的入口；文件保留不删。
// - 存过的旧视图值（agent / reverse / cut / table）不会落到空白页。
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React, { useEffect } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StudioRightDrawer } from '../components/studio/StudioRightDrawer';
import { DrawerChromeCollapse } from '../components/studio/drawerChrome';
import { AgentChatPageSidebar } from '../components/agent/AgentChatPageSidebar';
import type { UserApiKey } from '../types';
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
    expect(options.version).toBe(6);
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
    // 同一个实例换版式：聊天视图传 variant="page"，画布抽屉仍是 drawer；左栏只在聊天视图挂。
    expect(app).toMatch(/variant=\{canvasView === 'chat' \? 'page' : 'drawer'\}/);
    expect(app).toMatch(/pageAside=\{canvasView === 'chat' \? \(\s*<AgentChatPageSidebar/);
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
    // 2026-12-08：所有视图都用聊天页那种「底槽 + 近白选中块」（颜色走 --top-tab-* 变量）。
    expect(rules).toMatch(/\.studio-top-menu__mode\[aria-selected='true'\] \{ color: var\(--top-tab-active-ink\); background: var\(--top-tab-active\)/);
    expect(rules.slice(0, rules.indexOf('@container'))).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });

  it('page mode keeps the same chat instance mounted, drops the drawer card and adds the left column', () => {
    let mounts = 0;
    function Probe() {
      useEffect(() => { mounts += 1; }, []);
      return <div data-testid="probe"><DrawerChromeCollapse /></div>;
    }
    const drawer = (page: boolean, open: boolean) => (
      <StudioRightDrawer open={open} page={page} pageAside={page ? <div data-testid="side">side</div> : null} onOpenChange={() => undefined} outerGap={0} width={360} minWidth={280} maxWidth={640} onWidthChange={() => undefined} flush docked inlineChromeTabs={['agent']} activeTab="agent" onTabChange={() => undefined} tabs={[{ id: 'agent', label: 'Chat', icon: null }]}>
        <Probe />
      </StudioRightDrawer>
    );
    const { container, rerender } = render(drawer(false, true));
    expect(container.querySelector('[role="separator"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: '收起右侧面板' })).toBeTruthy();
    expect(container.querySelector('aside')!.classList.contains('compact-right-panel')).toBe(true);
    expect(screen.queryByTestId('side')).toBeNull();

    rerender(drawer(true, true));
    const aside = container.querySelector('aside')!;
    // Hark 式整页：没有抽屉卡片 / 玻璃外壳（isl-panel、compact-right-panel），换成 .iris-chat-page 两栏。
    expect(aside.classList.contains('iris-chat-page')).toBe(true);
    expect(aside.classList.contains('compact-right-panel')).toBe(false);
    expect(aside.classList.contains('isl-panel')).toBe(false);
    expect(aside.getAttribute('data-page')).toBe('true');
    // Craft（2026-12-03）：素材与连接收进 composer 旁的小状态，点开才浮出。
    expect(screen.queryByTestId('side')).toBeNull();
    fireEvent.click(screen.getByTestId('chat-page-aside-toggle'));
    expect(aside.querySelector(':scope > .iris-chat-page__dock > .iris-chat-page__aside [data-testid="side"]')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('side')).toBeNull();
    expect(aside.querySelector(':scope > .iris-chat-page__main [data-testid="probe"]')).not.toBeNull();
    expect(container.querySelector('[role="separator"]')).toBeNull();
    expect(screen.queryByRole('button', { name: '收起右侧面板' })).toBeNull();

    rerender(drawer(false, false)); // 连接视图：隐藏但不卸载
    rerender(drawer(false, true));
    rerender(drawer(true, true));
    expect(mounts).toBe(1);
  });

  it('chat page left column shows AI service, project, Agent assets and connections from real state', async () => {
    const onOpenSettings = vi.fn();
    const onOpenCanvas = vi.fn();
    const onOpenConnections = vi.fn();
    const probe = vi.fn(async () => ({ bridgeOnline: false, hosts: [] }));
    const project = { id: 'p1', title: '咖啡广告 30s', nodes: [{ id: 'n1' }, { id: 'n2' }], updatedAt: new Date().toISOString() } as never;
    const { rerender } = render(<AgentChatPageSidebar language="zho" project={project} userApiKeys={[]} onOpenSettings={onOpenSettings} onOpenCanvas={onOpenCanvas} onOpenConnections={onOpenConnections} probeBridge={probe} />);
    for (const id of ['chat-side-ai', 'chat-side-project', 'chat-side-assets', 'chat-side-connections']) expect(screen.getByTestId(id)).toBeTruthy();
    // 没有文本模型：AI 服务卡给「添加 API Key」，打开设置。
    fireEvent.click(screen.getByRole('button', { name: /添加 API Key/ }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('chat-side-project').textContent).toContain('咖啡广告 30s');
    expect(screen.getByTestId('chat-side-project').textContent).toContain('2 个节点');
    fireEvent.click(screen.getByRole('button', { name: /打开画布/ }));
    expect(onOpenCanvas).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /打开连接/ }));
    expect(onOpenConnections).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('离线')).toBeTruthy();
    // Agent 资产没有数据源：如实空态，不拿个人资产冒充。
    expect(screen.getByTestId('chat-side-assets').textContent).toContain('尚未接入');

    // 有文本模型：显示模型名，不再给「添加 API Key」；没有项目时不渲染项目卡。
    const key = { id: 'k', provider: 'openai', key: 'sk-test', name: 'k', isDefault: true, status: 'ok', capabilities: ['text', 'agent'], models: [{ id: 'gpt-test', name: 'gpt-test' }], routeMappings: [{ routeId: 'gpt-test', order: 0, target: { kind: 'runtime-capability', capability: 'agent-text' } }], createdAt: 1, updatedAt: 1 } as unknown as UserApiKey;
    rerender(<AgentChatPageSidebar language="zho" project={null} userApiKeys={[key]} onOpenSettings={onOpenSettings} onOpenCanvas={onOpenCanvas} onOpenConnections={onOpenConnections} probeBridge={probe} />);
    expect(screen.queryByRole('button', { name: /添加 API Key/ })).toBeNull();
    expect(screen.getByTestId('chat-side-ai').textContent).toContain('gpt-test');
    expect(screen.queryByTestId('chat-side-project')).toBeNull();
  });

  it('IrisAgentPanel has a page variant and the in-chat setup card shows (assets & connections are on demand)', () => {
    const panel = read('components/agent/IrisAgentPanel.tsx');
    expect(panel).toMatch(/variant\?: 'drawer' \| 'page'/);
    expect(panel).toMatch(/agent-conversation--page/);
    expect(panel).toMatch(/data-testid="agent-setup-card" className="agent-setup-card /);
    const css = read('styles/agentChatPage.css').replace(/\/\*[\s\S]*?\*\//g, '');
    // 左栏不再常驻，设置卡在任何宽度都照常出现（不再被隐藏）。
    expect(css).not.toMatch(/\.iris-chat-page \.agent-setup-card \{ display: none; \}/);
  });
});
