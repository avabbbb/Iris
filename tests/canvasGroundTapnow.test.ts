// 守卫（2026-12-07 用户「深灰可以，跟 tapnow 一样吧」）：画布底照 TapNow。
// 取色：TapNow 浏览器截图（项目笔记 tapnow-creatures/run1-step_002.webp，1920×1440）平底 #0e0e0e、网格点峰值 #252525；
// 52 张录屏帧压成 #0c0c0c（视频色彩量化）。以截图为准。只改画布（--canvas-bg / --canvas-dot），页面底 --app-bg 不动。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const index = strip(readFileSync('styles/index.css', 'utf8'));
const workflow = strip(readFileSync('styles/workflow.css', 'utf8'));
const token = (name: string) => index.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a: number[], b: number[]) => { const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y); return (hi + 0.05) / (lo + 0.05); };
const over = (fg: number[], alpha: number, bg: number[]) => fg.map((v, i) => v * alpha + bg[i] * (1 - alpha));

describe('canvas ground · TapNow dark grey', () => {
  it('--canvas-bg is TapNow #0e0e0e and the page ground --app-bg is untouched', () => {
    expect(token('--canvas-bg')).toBe('#0e0e0e');
    expect(token('--app-bg')).toBe('#0a0a0b');
  });

  it('the canvas workspace paints --canvas-bg (the band behind the top bar follows the editor)', () => {
    expect(workflow).toMatch(/\.workflow-workspace \{\s*--wf-bg: var\(--canvas-bg, var\(--app-bg\)\);/);
  });

  it('grid dots are neutral grey like TapNow (≈#262626 on the ground), not the blue-grey muted ink', () => {
    expect(token('--canvas-dot')).toBe('rgba(163, 163, 163, 0.16)');
    expect(workflow).toMatch(/\.workflow-bg--dots \{ background-image: radial-gradient\(var\(--canvas-dot,/);
    const dot = over([163, 163, 163], 0.16, hex('#0e0e0e')).map(Math.round);
    expect(dot).toEqual([38, 38, 38]);
  });

  it('things on the ground keep their contrast: node titles AA text, wires and minimap nodes ≥ 3:1', () => {
    const ground = hex('#0e0e0e');
    expect(ratio(hex('#a8adb8'), ground)).toBeGreaterThanOrEqual(4.5); // node title (--text-muted)
    expect(ratio(hex('#7d8189'), ground)).toBeGreaterThanOrEqual(3); // wire stroke peak, measured
    const panel = over([27, 28, 33], 0.92, ground);
    expect(workflow).toMatch(/\.workflow-minimap-panel \.workflow-minimap__node \{[^}]*background: rgba\(236, 238, 242, 0\.4\)/);
    expect(ratio(over([236, 238, 242], 0.4, panel), panel)).toBeGreaterThanOrEqual(3);
  });
});
