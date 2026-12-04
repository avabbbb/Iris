// TapNow 画布逐帧对照（2026-12-05）的守卫：可见区计算 + 手感数值。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { coveredInset, fitViewportToBounds } from '../components/workflow/canvasFit';

const css = readFileSync('styles/workflow.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const src = readFileSync('components/workflow/InfiniteWorkflow.tsx', 'utf8');
const canvas = { left: 0, right: 1440, top: 0, bottom: 900, width: 1440, height: 900 };

describe('canvasFit — F / 回到节点 / 小地图重置 land in the visible area', () => {
  it('a docked right drawer covers its width; a panel outside the canvas height covers nothing; never more than half', () => {
    expect(coveredInset(canvas, { left: 1040, right: 1440, top: 0, bottom: 900, width: 400, height: 900 }, 'right')).toBe(400);
    expect(coveredInset(canvas, { left: 0, right: 260, top: 0, bottom: 900, width: 260, height: 900 }, 'left')).toBe(260);
    expect(coveredInset(canvas, { left: 1040, right: 1440, top: 950, bottom: 1200, width: 400, height: 250 }, 'right')).toBe(0);
    expect(coveredInset(canvas, { left: 100, right: 1440, top: 0, bottom: 900, width: 1340, height: 900 }, 'right')).toBe(720);
    expect(coveredInset(canvas, null, 'left')).toBe(0);
  });

  it('content is centred between the panels, not under the drawer', () => {
    const bounds = { minX: 0, minY: 0, maxX: 400, maxY: 200 };
    const v = fitViewportToBounds(canvas, { left: 260, right: 400 }, bounds);
    const centreX = ((bounds.minX + bounds.maxX) / 2) * v.k + v.x;
    expect(centreX).toBeCloseTo(260 + (1440 - 260 - 400) / 2, 5);
    expect(bounds.maxX * v.k + v.x).toBeLessThanOrEqual(1440 - 400);
    expect(bounds.minX * v.k + v.x).toBeGreaterThanOrEqual(260);
  });

  it('fitView and focusBounds share the same inset reader', () => {
    expect(src).toMatch(/animateViewport\(fitViewportToBounds\(rect, readDockedInsets\(rect\), bounds\)\)/);
    expect(src).toMatch(/const \{ left: insetLeft, right: insetRight \} = readDockedInsets\(rect\);/);
  });
});

describe('TapNow feel (frame-counted)', () => {
  it('node toolbar: 120ms, 2px, no spring (TapNow settles in 2 frames ≈ 66ms)', () => {
    expect(css).toMatch(/animation: craft-toolbar-rise var\(--craft-d-1, 120ms\) var\(--craft-ease-out\) both/);
    expect(css).toMatch(/@keyframes craft-toolbar-rise \{ from \{ opacity: 0; transform: translateY\(2px\) scale\(0\.98\); \}/);
    expect(css).not.toMatch(/craft-toolbar-rise var\(--spring-snappy-duration/);
  });

  it('hover / selection frame arrive in 40ms with no mint flash; handles in 80ms; reduced motion = none', () => {
    expect(css).toMatch(/\.workflow-editor \.workflow-node:hover, \.workflow-editor \.workflow-node\.is-selected \{ transition-duration: 40ms; \}/);
    expect(css).toMatch(/\.workflow-editor \.workflow-node\.is-selected \{ animation: none; \}/);
    expect(css).toMatch(/\.workflow-editor \.workflow-handle \{ transition: opacity 80ms/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.workflow-editor \.workflow-node, \.workflow-editor \.workflow-handle \{ transition: none; \} \}/);
  });

  it('group box is a solid hairline (no dashed outside drag)', () => {
    const rule = css.match(/\.workflow-group-box \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('1px solid');
    expect(rule).not.toContain('dashed');
  });

  it('one floating layer at a time: an open menu hides the empty-canvas guide and the guide bubble', () => {
    expect(src).toContain("data-floating-menu={createMenu || contextMenu ? 'open' : undefined}");
    expect(css).toMatch(/\.workflow-editor\[data-floating-menu='open'\] \.workflow-canvas-empty, \.workflow-editor\[data-floating-menu='open'\] \.nf-guide-bubble \{ opacity: 0; pointer-events: none;/);
  });
});

describe('no dashed outside drag (2026-12-05 leftovers)', () => {
  const glass = readFileSync('styles/glass.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const gen = readFileSync('styles/generation.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('empty image / video node: no inner frame at rest (TapNow), neutral hairline on hover, dashed + mint only while a file is dragged over', () => {
    const rest = glass.match(/\.workflow-node__empty \{[^}]*\}/)?.[0] ?? '';
    expect(rest).toContain('border: 1px solid transparent');
    expect(rest).not.toContain('dashed');
    expect(glass).toMatch(/\.workflow-node\.is-drop-target \.workflow-node__empty \{[^}]*border-style: dashed;/);
  });
  it('upload glass is a solid hairline', () => {
    const rule = gen.match(/\.flv-generation-glass \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('1px solid');
    expect(rule).not.toContain('dashed');
  });
});
