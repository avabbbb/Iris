// 首页背景 = 奶蛙点阵（2026-12-10）：替换透视点阵地面（HomeDotGround）和货架后的暖白聚光（.iris-home__shelf::before）。
// 预渲染的静态 SVG，运行时不跑 canvas、不做动画；只换背景层，货架 / 标题 / 操作行不动。
import React from 'react';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ProjectHome } from '../components/home/ProjectHome';
import { HOME_NAIWA_VARIANT, homeNaiwaSrc } from '../components/home/HomeNaiwaBackdrop';
import { useWorkflowStore } from '../components/workflow/store';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

describe('home naiwa dot-matrix backdrop', () => {
  afterEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); });

  it('renders one decorative naiwa image under the shelf instead of the perspective dot ground', () => {
    useWorkflowStore.setState({ projects: [], activeProjectId: null, hydrated: true });
    const { getByTestId, container } = render(<ProjectHome language={'zho'} onOpenSettings={() => {}} onOpenProject={() => {}} />);
    const img = getByTestId('home-naiwa-bg');
    expect(img.tagName).toBe('IMG');
    expect(img.getAttribute('aria-hidden')).toBe('true');
    expect(img.getAttribute('alt')).toBe('');
    expect(img.getAttribute('src')).toBe(homeNaiwaSrc(HOME_NAIWA_VARIANT));
    expect(img.parentElement?.classList.contains('iris-home__shelf')).toBe(true);
    expect(container.querySelector('[data-testid="home-ground"], canvas.iris-home__ground')).toBeNull();
  });

  it('defaults to the ASCII variant; both pre-rendered assets ship and stay small', () => {
    expect(HOME_NAIWA_VARIANT).toBe('ascii');
    expect(homeNaiwaSrc('ascii')).toMatch(/assets\/naiwa\/naiwa-ascii\.svg$/);
    expect(homeNaiwaSrc('halftone')).toMatch(/assets\/naiwa\/naiwa-halftone\.svg$/);
    const ascii = readFileSync('public/assets/naiwa/naiwa-ascii.svg', 'utf8');
    expect(ascii).toMatch(/<text [^>]*textLength=/); // 每行锁宽度，换等宽字体也不歪
    expect(ascii).toMatch(/monospace/);
    expect(statSync('public/assets/naiwa/naiwa-ascii.svg').size).toBeLessThan(16 * 1024);
    expect(statSync('public/assets/naiwa/naiwa-halftone.svg').size).toBeLessThan(64 * 1024);
    // 素材来源：用户提供的原画 + 抠图结果 + 生成脚本，都在仓库里（不重画、不 AI 生成）。
    expect(existsSync('public/assets/naiwa/naiwa-laugh-src.webp')).toBe(true);
    expect(existsSync('public/assets/naiwa/naiwa-laugh-cutout.webp')).toBe(true);
    expect(existsSync('tools/naiwa-bg/build.py')).toBe(true);
  });

  it('removed the dot ground and the warm spotlight; the naiwa layer is quiet, static and dark-only', () => {
    expect(existsSync('components/home/HomeDotGround.tsx')).toBe(false);
    expect(readFileSync('components/home/ProjectHome.tsx', 'utf8')).not.toMatch(/HomeDotGround/);
    const css = readFileSync('styles/projectHome.css', 'utf8');
    expect(css).not.toMatch(/\.iris-home__shelf::before/);
    expect(css).not.toMatch(/\.iris-home__ground \{/);
    const block = css.match(/\.iris-home__naiwa \{[^}]*\}/)?.[0] ?? '';
    expect(block).toMatch(/pointer-events: none/);
    expect(block).toMatch(/z-index: -2/);
    const opacity = Number(block.match(/opacity: ([\d.]+)/)?.[1]);
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThanOrEqual(0.35); // 2026-12-11 用户批准调亮一档：0.22 → 0.32，仍压在 0.35 以内
    expect(block).not.toMatch(/animation|transition/);
    expect(css).not.toMatch(/data-theme=['"]?light/);
  });
});
