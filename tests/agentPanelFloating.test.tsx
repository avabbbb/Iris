// 守卫（2026-12-07 用户「又有悬浮又有原来的两个版本，学 notion ai」）：画布 Agent 面板两种摆法——原来的停靠面板 + Notion AI 式悬浮窗口，
// 头部一颗切换钮（停靠时画「画中画」，悬浮时画「侧栏」），选择记在 localStorage；悬浮 = 同一个 aside 换成 fixed、锚右下角、400px，
// 不占画布的 flex 列（canvasFit 不扣它），可拖动、方向键移动；窄于 768px 不给切换钮（回到原来的面板 / 抽屉）；减少动态时不做弹出动画。
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StudioRightDrawer } from '../components/studio/StudioRightDrawer';
import { DrawerChromeCollapse, DrawerChromeGrip, DrawerChromeMode } from '../components/studio/drawerChrome';
import {
  AGENT_PANEL_MODE_KEY, AGENT_PANEL_POS_KEY, DEFAULT_FLOATING_OFFSET, FLOATING_MARGIN, clampFloatingOffset, floatingHeight,
  nudgeFloatingOffset, readAgentPanelMode, readFloatingOffset, resolveToolbarClash, toolbarShiftForFloating,
} from '../components/studio/agentPanelMode';

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

function renderDrawer(props: { floating?: boolean; onModeChange?: (m: 'docked' | 'floating') => void } = {}) {
  return render(
    <StudioRightDrawer
      open onOpenChange={vi.fn()} outerGap={0} width={360} minWidth={280} maxWidth={640} onWidthChange={vi.fn()} flush docked
      activeTab="agent" onTabChange={vi.fn()} inlineChromeTabs={['agent']} tabs={[{ id: 'agent', label: '对话', icon: undefined }]}
      floating={props.floating} onModeChange={props.onModeChange}
    >
      <header className="agent-conversation__header" data-testid="child-header">
        <DrawerChromeGrip />
        <DrawerChromeMode />
        <DrawerChromeCollapse />
      </header>
    </StudioRightDrawer>,
  );
}

beforeEach(() => { localStorage.clear(); });

describe('agent panel mode · pure helpers', () => {
  it('remembers the mode and the window corner; bad values fall back to docked / bottom-right', () => {
    expect(readAgentPanelMode()).toBe('docked');
    localStorage.setItem(AGENT_PANEL_MODE_KEY, 'floating');
    expect(readAgentPanelMode()).toBe('floating');
    localStorage.setItem(AGENT_PANEL_MODE_KEY, 'weird');
    expect(readAgentPanelMode()).toBe('docked');
    expect(readFloatingOffset()).toEqual(DEFAULT_FLOATING_OFFSET);
    localStorage.setItem(AGENT_PANEL_POS_KEY, '{"right":40,"bottom":80}');
    expect(readFloatingOffset()).toEqual({ right: 40, bottom: 80 });
    localStorage.setItem(AGENT_PANEL_POS_KEY, 'nope');
    expect(readFloatingOffset()).toEqual(DEFAULT_FLOATING_OFFSET);
  });

  it('keeps the window inside the viewport, under the top bar and above the status bar', () => {
    const size = { width: 400, height: 640 };
    const vp = { width: 1440, height: 900 };
    expect(clampFloatingOffset({ right: -50, bottom: -50 }, size, vp, 48, 25)).toEqual({ right: FLOATING_MARGIN, bottom: FLOATING_MARGIN + 25 });
    expect(clampFloatingOffset({ right: 5000, bottom: 5000 }, size, vp, 48, 25)).toEqual({ right: 1440 - 400 - 16, bottom: 900 - 640 - 48 - 16 });
    expect(floatingHeight(900, 48, 25)).toBe(640);
    expect(floatingHeight(600, 48, 25)).toBe(600 - 48 - 25 - 32);
  });

  it('arrow keys move the window 16px (Shift: 64px); other keys do nothing', () => {
    const o = { right: 100, bottom: 100 };
    expect(nudgeFloatingOffset(o, 'ArrowLeft', false)).toEqual({ right: 116, bottom: 100 });
    expect(nudgeFloatingOffset(o, 'ArrowUp', true)).toEqual({ right: 100, bottom: 164 });
    expect(nudgeFloatingOffset(o, 'ArrowRight', false)).toEqual({ right: 84, bottom: 100 });
    expect(nudgeFloatingOffset(o, 'ArrowDown', false)).toEqual({ right: 100, bottom: 84 });
    expect(nudgeFloatingOffset(o, 'Enter', false)).toBeNull();
  });

  it('the bottom canvas toolbar slides left out from under the window; when it cannot, the window lifts above it', () => {
    const toolbar = { left: 600, right: 1030, top: 820, bottom: 862 };
    const panel = { left: 1024, right: 1424, top: 219, bottom: 859 };
    expect(toolbarShiftForFloating(toolbar, panel, 290)).toBe(1024 - 8 - 1030);
    expect(resolveToolbarClash(toolbar, panel, 290, 900)).toEqual({ shift: -14, lift: 0 });
    // 900px wide: no room on the left → toolbar stays, window lifts to toolbar.top − 8
    const narrowBar = { left: 237, right: 663, top: 730, bottom: 774 };
    const narrowPanel = { left: 484, right: 884, top: 131, bottom: 771 };
    expect(resolveToolbarClash(narrowBar, narrowPanel, 200, 812)).toEqual({ shift: 0, lift: 812 - 730 + 8 });
    // not in the toolbar's row → nothing
    expect(resolveToolbarClash(toolbar, { ...panel, top: 100, bottom: 500 }, 290, 900)).toEqual({ shift: 0, lift: 0 });
  });
});

describe('agent panel mode · drawer', () => {
  it('docked: a picture-in-picture toggle in the child header asks for floating', () => {
    const onModeChange = vi.fn();
    renderDrawer({ onModeChange });
    const header = screen.getByTestId('child-header');
    const toggle = screen.getByTestId('agent-panel-mode-toggle');
    expect(header).toContainElement(toggle);
    expect(toggle).toHaveAccessibleName('切换为悬浮窗口');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('agent-panel-grip')).toBeNull();
    const aside = document.querySelector('aside.compact-right-panel') as HTMLElement;
    expect(aside.dataset.floating).toBeUndefined();
    expect(aside.dataset.docked).toBe('true');
    fireEvent.click(toggle);
    expect(onModeChange).toHaveBeenCalledWith('floating');
  });

  it('floating: fixed bottom-right 400px window, not docked (canvas keeps its width), dock toggle + keyboard grip', () => {
    const onModeChange = vi.fn();
    renderDrawer({ floating: true, onModeChange });
    const aside = document.querySelector('aside.compact-right-panel') as HTMLElement;
    expect(aside.dataset.floating).toBe('true');
    expect(aside.dataset.docked).toBe('false');
    expect(aside.style.position).toBe('fixed');
    expect(aside.style.width).toBe('400px');
    expect(aside.style.right).toBe(`${FLOATING_MARGIN}px`);
    expect(aside).toHaveAccessibleName('Agent 悬浮窗口');
    expect(aside.querySelector('[role="separator"]')).toBeNull(); // fixed width, no drag-resize edge
    const toggle = screen.getByTestId('agent-panel-mode-toggle');
    expect(toggle).toHaveAccessibleName('停靠到右侧');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const grip = screen.getByTestId('agent-panel-grip');
    act(() => { grip.focus(); fireEvent.keyDown(grip, { key: 'ArrowLeft' }); });
    expect(aside.style.right).toBe(`${FLOATING_MARGIN + 16}px`);
    expect(JSON.parse(localStorage.getItem(AGENT_PANEL_POS_KEY) || '{}').right).toBe(FLOATING_MARGIN + 16);
    fireEvent.click(toggle);
    expect(onModeChange).toHaveBeenCalledWith('docked');
  });

  it('no toggle when the host does not offer floating (narrow screens, full-page chat)', () => {
    renderDrawer({});
    expect(screen.queryByTestId('agent-panel-mode-toggle')).toBeNull();
  });
});

describe('agent panel mode · wiring and styles', () => {
  const app = readFileSync('App.tsx', 'utf8');
  const css = strip(readFileSync('styles/agentPanelFloating.css', 'utf8'));
  const adaptive = strip(readFileSync('styles/adaptive.css', 'utf8'));

  it('App reuses the one drawer + IrisAgentPanel (no second panel), floating only on the canvas and ≥ 768px', () => {
    expect(app).toMatch(/floating=\{canvasView === 'spatial' && floatingAllowed && agentPanelMode === 'floating'\}/);
    expect(app).toMatch(/onModeChange=\{canvasView === 'spatial' && floatingAllowed \? setAgentPanelMode : undefined\}/);
    expect(app.match(/<IrisAgentPanel/g)).toHaveLength(1);
    expect(app).toMatch(/useMediaQuery\(`\(max-width: \$\{FLOATING_MIN_VIEWPORT - 1\}px\)`\)/);
  });

  it('fitView never subtracts the floating window (only docked panels)', () => {
    expect(readFileSync('components/workflow/canvasFit.ts', 'utf8')).toContain(".compact-right-panel[data-open='true'][data-docked='true']");
  });

  it('pop-out animation respects reduced motion; medium/small overlay rules leave the floating window alone', () => {
    expect(css).toMatch(/\[data-floating='true'\] \{[^}]*animation: agent-panel-float-in 180ms/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.compact-right-panel\[data-open='true'\]\[data-floating='true'\] \{ animation: none; \}/);
    expect(adaptive).toMatch(/\.compact-right-panel\[data-open='true'\]\[data-docked='false'\]:not\(\[data-floating='true'\]\) \{\s*top: 8px !important;/);
    expect(adaptive).toMatch(/\.compact-right-panel--flush\[data-open='true'\]\[data-docked='false'\]:not\(\[data-floating='true'\]\) \{\s*top: 0 !important;/);
  });

  it('both panel headers carry the grip and the mode toggle next to collapse', () => {
    for (const file of ['components/agent/IrisAgentPanel.tsx', 'components/agent/AgentDrawerSections.tsx']) {
      expect(readFileSync(file, 'utf8')).toMatch(/<DrawerChromeGrip \/>\s*<DrawerChromeMode \/>\s*<DrawerChromeCollapse \/>/);
    }
  });
});
