// 首页背景 = 奶蛙大笑 ASCII 点阵动画（2026-12-11，替换 12-10 的静态 SVG）：替换的仍只是背景层，货架 / 标题 / 操作行不动。
// 预渲染字符帧（tools/naiwa-anim/build.py → public/assets/naiwa/naiwa-laugh-anim.json），运行时 canvas 逐行 fillText。
// 减弱动效 = 一帧静止；页面在后台 = 暂停；不接指针、对读屏隐藏。
import React from 'react';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHome } from '../components/home/ProjectHome';
import {
  HOME_NAIWA_MAX_H,
  HOME_NAIWA_MIN_H,
  HOME_NAIWA_TONE,
  HOME_NAIWA_TONES,
  HomeNaiwaBackdrop,
  homeNaiwaAnimSrc,
  splitNaiwaFrame,
  type NaiwaAnimData,
} from '../components/home/HomeNaiwaBackdrop';
import { useWorkflowStore } from '../components/workflow/store';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

const ASSET = 'public/assets/naiwa/naiwa-laugh-anim.json';
const anim = JSON.parse(readFileSync(ASSET, 'utf8')) as NaiwaAnimData & { source: string };

function fakeCtx() {
  return {
    setTransform: vi.fn(), clearRect: vi.fn(), fillText: vi.fn(),
    measureText: () => ({ width: 6 }), font: '', fillStyle: '', textBaseline: '',
  };
}

function stubMatchMedia(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'), media: query,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), onchange: null, dispatchEvent: vi.fn(),
  }));
  window.matchMedia = globalThis.matchMedia as typeof window.matchMedia;
}

async function flush() {
  for (let i = 0; i < 5; i += 1) await act(async () => { await Promise.resolve(); });
}

describe('home naiwa ASCII laugh animation backdrop', () => {
  let ctx: ReturnType<typeof fakeCtx>;
  beforeEach(() => {
    ctx = fakeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => anim })));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    useWorkflowStore.setState({ projects: [], activeProjectId: null });
  });

  it('renders one decorative canvas layer under the shelf instead of the old static SVG', () => {
    stubMatchMedia(false);
    useWorkflowStore.setState({ projects: [], activeProjectId: null, hydrated: true });
    const { getByTestId, container } = render(<ProjectHome language={'zho'} onOpenSettings={() => {}} onOpenProject={() => {}} />);
    const layer = getByTestId('home-naiwa-bg');
    expect(layer.tagName).toBe('DIV');
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(layer.querySelector('canvas')).not.toBeNull();
    expect(layer.parentElement?.classList.contains('iris-home__shelf')).toBe(true);
    expect(container.querySelector('img.iris-home__naiwa')).toBeNull();
    expect(container.querySelector('[data-testid="home-ground"], canvas.iris-home__ground')).toBeNull();
  });

  it('ships one small pre-rendered frame file (40 frames, 30fps, seamless 1.33s loop) and the build script', () => {
    expect(homeNaiwaAnimSrc()).toMatch(/assets\/naiwa\/naiwa-laugh-anim\.json$/);
    expect(anim.fps).toBe(30);
    expect(anim.frames).toHaveLength(40);
    for (const frame of anim.frames) {
      const lines = frame.split('\n');
      expect(lines).toHaveLength(anim.rows);
      for (const line of lines) expect(line).toHaveLength(anim.cols);
    }
    expect(anim.source).toMatch(/BV1JBuB6PEMF/);
    const raw = readFileSync(ASSET);
    expect(statSync(ASSET).size).toBeLessThan(150 * 1024);
    expect(gzipSync(raw).length).toBeLessThan(150 * 1024);
    expect(gzipSync(raw).length).toBeLessThan(24 * 1024); // 实际约 10KB
    expect(existsSync('tools/naiwa-anim/build.py')).toBe(true);
    // 旧的静态 SVG 和生成它们的脚本已替换掉；用户原画 naiwa-laugh-src.webp 留着。
    expect(existsSync('public/assets/naiwa/naiwa-ascii.svg')).toBe(false);
    expect(existsSync('public/assets/naiwa/naiwa-halftone.svg')).toBe(false);
    expect(existsSync('public/assets/naiwa/naiwa-laugh-src.webp')).toBe(true);
  });

  it('eyes, mouth, hands and feet use the heaviest characters, drawn in the accent layer', () => {
    expect(anim.heavy).toBe('%#@');
    const first = anim.frames[0];
    expect((first.match(/@/g) ?? []).length).toBeGreaterThan(20);
    const layers = splitNaiwaFrame('a@o:\n #O.', '%#@');
    expect(layers.accent).toEqual([' @  ', ' #  ']);
    expect(layers.bright).toEqual(['  o ', '  O ']);
    expect(layers.dim).toEqual(['a  :', '   .']);
    expect(HOME_NAIWA_TONE).toBe('cream');
    expect(Object.keys(HOME_NAIWA_TONES).sort()).toEqual(['cream', 'mint']);
    expect(HOME_NAIWA_TONES.mint.dim).toMatch(/58, 217, 201/); // 薄荷 #3ad9c9
    expect(HOME_NAIWA_MIN_H).toBeLessThan(HOME_NAIWA_MAX_H);
    expect(HOME_NAIWA_MAX_H).toBeLessThanOrEqual(340); // 比 12-10 的静态图（最高 640px）小
  });

  it('plays by default, pauses while the page is hidden, and resumes when it comes back', async () => {
    stubMatchMedia(false);
    const { getByTestId } = render(<HomeNaiwaBackdrop />);
    await flush();
    const layer = getByTestId('home-naiwa-bg');
    expect(layer.getAttribute('data-playing')).toBe('true');
    expect(ctx.fillText).toHaveBeenCalled();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(layer.getAttribute('data-playing')).toBe('false');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(layer.getAttribute('data-playing')).toBe('true');
  });

  it('prefers-reduced-motion shows one still frame and never starts the loop', async () => {
    stubMatchMedia(true);
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    const { getByTestId } = render(<HomeNaiwaBackdrop />);
    await flush();
    const layer = getByTestId('home-naiwa-bg');
    expect(layer.getAttribute('data-playing')).toBe('false');
    expect(layer.getAttribute('data-frame')).toBe('0');
    expect(ctx.fillText).toHaveBeenCalled();
    expect(raf).not.toHaveBeenCalled();
  });

  it('CSS: below the action row, never takes the pointer, no CSS animation; dot ground and spotlight stay removed', () => {
    expect(existsSync('components/home/HomeDotGround.tsx')).toBe(false);
    expect(readFileSync('components/home/ProjectHome.tsx', 'utf8')).not.toMatch(/HomeDotGround/);
    const css = readFileSync('styles/projectHome.css', 'utf8');
    expect(css).not.toMatch(/\.iris-home__shelf::before/);
    expect(css).not.toMatch(/\.iris-home__ground \{/);
    const block = css.match(/\.iris-home__naiwa \{[^}]*\}/)?.[0] ?? '';
    expect(block).toMatch(/pointer-events: none/);
    expect(block).toMatch(/z-index: -2/);
    expect(block).toMatch(/top: 188px/); // 货架顶 + 188 = 操作行底 + 16
    expect(block).not.toMatch(/animation|transition/);
    expect(css).toMatch(/\.iris-home__naiwa canvas \{[^}]*pointer-events: none/);
    expect(css).not.toMatch(/data-theme=['"]?light/);
  });
});
