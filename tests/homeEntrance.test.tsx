// 守卫：首页入场（照 TapNow 首页）——水合前只有居中的点阵 loader；水合后整页一次淡入上移、侧栏项目列表最后到；
// 标题末尾闪烁光标；底部抖动像素地平线一直轻轻闪；减弱动效 = 静止；首页没有奶蛙角色（背景奶蛙点阵是背景动画，减弱动效时静止）。
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { ProjectHome } from '../components/home/ProjectHome';
import { HORIZON_FRAME_MS, horizonCellLit, horizonCellMint } from '../components/home/HomePixelHorizon';
import { useWorkflowStore } from '../components/workflow/store';

const css = readFileSync('styles/projectHome.css', 'utf8');
const entrance = css.slice(css.indexOf('/* ── 入场'));

afterEach(() => { useWorkflowStore.setState({ hydrated: true }); });

describe('home entrance', () => {
  it('the very first frame is a small pixel loader on the dark shell (squares, not a ring), static under reduced motion', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toMatch(/<div id="root"><div class="iris-boot" role="status"/);
    const style = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
    expect(style).not.toMatch(/border-radius:\s*50%|border-radius:\s*999/);
    expect(style).toMatch(/prefers-reduced-motion: reduce\) \{ \.iris-boot__mark, \.iris-boot__mark i \{ animation: none/);
  });

  it('shows only the loader before hydration, then marks the page for a single fade-up', () => {
    useWorkflowStore.setState({ hydrated: false });
    const { getByTestId, rerender } = render(<ProjectHome language={'zho'} onOpenSettings={() => {}} onOpenProject={() => {}} />);
    expect(getByTestId('project-home').dataset.entrance).toBe('boot');
    expect(getByTestId('home-boot').getAttribute('role')).toBe('status');
    useWorkflowStore.setState({ hydrated: true });
    rerender(<ProjectHome language={'zho'} onOpenSettings={() => {}} onOpenProject={() => {}} />);
    expect(getByTestId('project-home').dataset.entrance).toBe('in');
    expect(() => getByTestId('home-boot')).toThrow();
  });

  it('has a blinking caret after the headline and the pixel horizon, and no creature', () => {
    const { getByTestId, container } = render(<ProjectHome language={'zho'} onOpenSettings={() => {}} onOpenProject={() => {}} />);
    const caret = getByTestId('home-caret');
    expect(caret.getAttribute('aria-hidden')).toBe('true');
    expect(caret.parentElement?.tagName).toBe('H1');
    expect(getByTestId('home-horizon').getAttribute('aria-hidden')).toBe('true');
    // 首页没有奶蛙角色（logo 是静态图标，不是 NaiwaAgent / 像素精灵）；背景里的奶蛙大笑 ASCII 点阵只是背景动画，见 homeNaiwaBackdrop.test.tsx。
    expect(container.querySelector('.naiwa, .naiq, [data-testid=naiwa-presence]')).toBeNull();
  });

  it('enters once (page, then the sidebar list last) and is static under reduced motion', () => {
    expect(entrance).toMatch(/\[data-entrance='in'\] > \.iris-home__stage[\s\S]*animation: iris-home-enter 420ms/);
    expect(entrance).toMatch(/\.iris-home__projects \{ animation: iris-home-enter 320ms var\(--craft-ease-out\) 300ms both/);
    expect(entrance).toMatch(/\.iris-home__caret \{[\s\S]*animation: iris-home-caret 1\.06s steps/);
    const reduce = entrance.slice(entrance.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduce).toMatch(/\.iris-home__projects \{ animation: none; opacity: 1; \}/);
    expect(reduce).toMatch(/\.iris-home__caret \{ animation: none; \}/);
    // 不是逐张卡片错开的入场。
    expect(entrance).not.toMatch(/nth-child|--i\)/);
  });

  it('dithers denser toward the bottom and keeps shimmering frame to frame', () => {
    const rows = 32;
    const lit = (row: number, phase: number) => Array.from({ length: 200 }, (_, col) => horizonCellLit(col, row, rows, phase)).filter(Boolean).length;
    expect(lit(0, 0)).toBeLessThan(lit(rows - 1, 0));
    expect(lit(rows - 1, 0)).toBeGreaterThan(60);
    const frameA = Array.from({ length: 400 }, (_, i) => horizonCellLit(i % 100, 20 + Math.floor(i / 100), rows, 0));
    const frameB = Array.from({ length: 400 }, (_, i) => horizonCellLit(i % 100, 20 + Math.floor(i / 100), rows, 1));
    expect(frameA.some((value, i) => value !== frameB[i])).toBe(true);
    const mint = Array.from({ length: 2000 }, (_, i) => horizonCellMint(i % 100, Math.floor(i / 100))).filter(Boolean).length;
    expect(mint / 2000).toBeLessThan(0.12);
    expect(HORIZON_FRAME_MS).toBeGreaterThanOrEqual(100);
    const source = readFileSync('components/home/HomePixelHorizon.tsx', 'utf8');
    expect(source).toContain("prefers-reduced-motion: reduce");
    expect(source).toContain("visibilityState");
  });
});
