// 守卫（2026-12-07，用户 2000px 截图「可以顺便优化一下这里」）：聊天整页空会话与外框，对照 Hark 聊天页（录屏 hark2 1:01 / 1:06）。
//   1. 副标题平衡断行、一行放得下就一行（不再剩「布。」一个字）；
//   2. 起手式是 Hark 式胶囊（--isl-r-capsule），2 × 2 等宽格子、窄列一列，13px 近白字压深玻璃，壁纸最亮处也 ≥ 4.5:1；
//   3. 奶蛙：空会话里没有顶缘模糊带 / 淡出遮罩（它们把头顶描边糊成一圈黄光）；
//   4. 整块抬到视口 ≈44%，composer 宽仍是 Hark 的 520px（--chat-column）；
//   5. 聊天视图不显示底部状态栏；「素材与连接」是一枚图标，「未接 AI 服务」只在右上角状态里说一次；
//   6. 左栏贴边一整列，不是浮卡，次级字在壁纸最亮处 ≥ 4.5:1；
//   7. 顶栏只有一张同名画布时不把名字写两遍。
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { StudioTopMenu, type StudioMenuModel } from '../components/studio/StudioTopMenu';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('styles/chatEmptyHark.css'));
const glass = strip(read('styles/chatGlassMotion.css'));
const rule = (selector: string) => {
  const at = css.indexOf(selector + ' {');
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

// ── WCAG 相对亮度 / 对比度 ──
const hex = (h: string): [number, number, number] => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const lum = ([r, g, b]: number[]) => {
  const c = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const over = (fg: number[], alpha: number, bg: number[]) => fg.map((v, i) => v * alpha + bg[i] * (1 - alpha));
/** 壁纸渐变（chatGlassMotion.css --chat-wallpaper）在 t（0–1）处的颜色。 */
function wallpaperAt(t: number) {
  const decl = glass.match(/--chat-wallpaper:\s*linear-gradient\(180deg,([^;]+)\);/)![1];
  const stops = [...decl.matchAll(/(#[0-9a-f]{6}) (\d+)%/g)].map(m => ({ c: hex(m[1]), at: Number(m[2]) / 100 }));
  const i = stops.findIndex(s => s.at >= t);
  if (i <= 0) return stops[Math.max(0, i)].c;
  const [a, b] = [stops[i - 1], stops[i]];
  const k = (t - a.at) / (b.at - a.at);
  return a.c.map((v, j) => v + (b.c[j] - v) * k);
}
const INK = hex('#f4f4fa'); // --chat-bubble-ink

describe('chat empty state · Hark proportions (2026-12-07)', () => {
  it('loads after chatGlassMotion.css so its rules win', () => {
    const panel = read('components/agent/IrisAgentPanel.tsx');
    expect(panel.indexOf("import '../../styles/chatEmptyHark.css';")).toBeGreaterThan(panel.indexOf("import '../../styles/chatGlassMotion.css';"));
  });

  it('subtitle: balanced wrap, room for one line, near-white ink ≥ 4.5:1 where it sits (≈40–44% of the wallpaper)', () => {
    const sub = rule(':root:root:root .iris-chat-page .agent-conversation--page .agent-empty__sub');
    expect(sub).toMatch(/text-wrap: balance/);
    expect(sub).toMatch(/max-width: min\(100%, 40em\)/);
    expect(sub).toMatch(/color: var\(--chat-bubble-ink/);
    for (const t of [0.3, 0.4, 0.44]) expect(ratio(INK, wallpaperAt(t)), `t=${t}`).toBeGreaterThanOrEqual(4.5);
  });

  it('suggestions: Hark pill chips in an even 2 × 2 grid (one column in a narrow column), AA on the brightest wallpaper', () => {
    const grid = rule(':root:root:root .iris-chat-page .agent-conversation--page .agent-empty__actions');
    expect(grid).toMatch(/display: grid/);
    expect(grid).toMatch(/grid-template-columns: repeat\(2, max-content\)/);
    expect(css).toMatch(/@container chatcol \(max-width: 500px\) \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    const chip = rule(':root:root:root .iris-chat-page .agent-conversation--page .agent-empty__row');
    expect(chip).toMatch(/border-radius: var\(--isl-r-capsule\)/);
    expect(chip).toMatch(/height: 36px/);
    expect(chip).toMatch(/font-size: 13px/);
    expect(chip).toMatch(/color: var\(--chat-bubble-ink/);
    // 底：白 6% 叠在 46% 深炭上，深炭叠在壁纸上。取壁纸最亮的一段（底部）也要过 AA。
    const brightest = wallpaperAt(1);
    const chipBg = over([255, 255, 255], 0.06, over([16, 18, 28], 0.46, brightest));
    expect(ratio(INK, chipBg)).toBeGreaterThanOrEqual(4.5);
    expect(rule(':root:root:root .iris-chat-page .agent-conversation--page .agent-empty__row:focus-visible')).toMatch(/box-shadow: var\(--chat-focus-ring\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*agent-empty__row \{ transition: none; \}/);
  });

  it('Naiwa: no blur band or fade mask over the empty state, no filter / glow; native art at 64px', () => {
    expect(glass).toMatch(/\.agent-conversation__viewport::before \{[^}]*backdrop-filter: blur\(6px\)/); // the band exists for the thread…
    expect(rule(':root:root:root .iris-chat-page .agent-conversation--page[data-empty] .agent-conversation__viewport::before')).toMatch(/content: none/); // …not for the empty state
    expect(rule(':root:root:root .iris-chat-page .agent-conversation--page[data-empty] .agent-conversation__messages')).toMatch(/mask-image: none/);
    const naiwa = rule(':root:root:root .iris-chat-page .agent-conversation--page .agent-empty__naiwa');
    expect(naiwa).toMatch(/filter: none/);
    expect(naiwa).toMatch(/box-shadow: none/);
    expect(read('components/agent/AgentComposerExtras.tsx')).toMatch(/<NaiwaAgent state="idle" size="guide"/);
    expect(read('components/brand/naiwaAgentModel.ts')).toMatch(/guide: 64/);
  });

  it('block sits at ≈44% of the viewport; composer keeps Hark’s 520px column', () => {
    expect(rule(':root:root:root .iris-chat-page .agent-conversation--page[data-empty] .workflow-agent__body')).toMatch(/padding-bottom: clamp\(16px, calc\(22vh - 24px\), 220px\)/);
    expect(glass).toMatch(/--chat-column: 520px;/);
  });

  it('chat view: no bottom status bar; assets & connections is one quiet icon; the AI-service warning lives top-right only', () => {
    expect(css).toMatch(/\.app-shell:has\(\.studio-layout\[data-view='chat'\]\) \.studio-navigation-frame__status \{ display: none; \}/);
    const drawer = read('components/studio/StudioRightDrawer.tsx');
    expect(drawer).not.toMatch(/\$\{pageAsideStatus\} · \$\{pageAsideLabel\}/);
    expect(drawer).toMatch(/aria-label=\{pageAsideStatus \? `\$\{pageAsideLabel\} · \$\{pageAsideStatus\}` : pageAsideLabel\}/);
    expect(drawer).toMatch(/<Layers size=\{16\} aria-hidden="true" \/>/);
    const toggle = rule(':root:root:root .iris-chat-page .iris-chat-page__dock-toggle');
    expect(toggle).toMatch(/width: 32px[\s\S]*height: 32px/);
    expect(rule(':root:root:root .iris-chat-page .iris-chat-page__dock-toggle:focus-visible')).toMatch(/var\(--chat-focus-ring\)/);
  });

  it('sidebar: one flush column on the wallpaper (no floating card, no extra saturation); its soft ink passes AA at the bottom', () => {
    const side = rule(":root:root:root .app-shell:has(.studio-layout[data-view='chat']) .project-sidebar[data-collapsed='false']:not([data-narrow='true'], [data-overlay='true'])");
    expect(side).toMatch(/margin: 0;/);
    expect(side).toMatch(/border-radius: 0/);
    expect(side).toMatch(/box-shadow: none/);
    expect(side).toMatch(/backdrop-filter: none !important/);
    const bottomTint = Number(side.match(/rgba\(10, 12, 22, ([\d.]+)\)\) !important/)![1]);
    const soft = hex(side.match(/--isl-ink-soft: (#[0-9a-f]{6})/)![1]);
    expect(ratio(soft, over([10, 12, 22], bottomTint, wallpaperAt(1)))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('top bar · a lone canvas named like its project is not written twice', () => {
  beforeEach(() => { useWorkspaceStore.setState({ canvasView: 'chat' }); });
  const model = (canvasTitle: string): StudioMenuModel => ({
    mode: 'workflow', title: canvasTitle, language: 'zho',
    status: { tone: 'ready', label: '就绪', detail: '' },
    actions: { changeMode: vi.fn(), toggleLanguage: vi.fn(), openSettings: vi.fn() },
    projectTitle: '示例 · 用奶蛙做一个 LOGO',
    projectList: [{ id: 'c1', title: canvasTitle }],
    activeProjectIndex: 0,
    projectActions: { create: vi.fn(), remove: vi.fn(), rename: vi.fn(), renameProject: vi.fn(), setActiveByIndex: vi.fn() },
  });
  const renderTop = (m: StudioMenuModel) => render(<MemoryRouter initialEntries={['/app']}><StudioTopMenu model={m} /></MemoryRouter>);

  it('same name: only the project name, still with new-canvas and the canvas menu', () => {
    const { container } = renderTop(model('示例 · 用奶蛙做一个 LOGO'));
    const bar = screen.getByTestId('project-canvas-bar');
    expect(bar.textContent?.split('示例 · 用奶蛙做一个 LOGO').length).toBe(2);
    expect(container.querySelector('.project-canvas-bar__sep')).toBeNull();
    expect(bar).toHaveAttribute('data-single-name', 'true');
    expect(screen.getByRole('button', { name: '新建画布' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '画布菜单' })).toBeInTheDocument();
  });

  it('different name: project › canvas as before', () => {
    renderTop(model('主画布'));
    expect(screen.getByRole('tablist', { name: '本项目的画布' })).toBeInTheDocument();
    expect(screen.getByTestId('project-canvas-bar')).not.toHaveAttribute('data-single-name');
  });
});
