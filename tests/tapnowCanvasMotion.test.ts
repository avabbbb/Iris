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
  it('node toolbar: visible on the selection frame (starts half-out like TapNow frame 1), settles in 80ms, no spring', () => {
    expect(css).toMatch(/animation: craft-toolbar-rise 80ms var\(--craft-ease-out\) both/);
    expect(css).toMatch(/@keyframes craft-toolbar-rise \{ from \{ opacity: 0\.5; transform: scaleX\(0\.94\); \}/);
    expect(css).not.toMatch(/craft-toolbar-rise var\(--spring-snappy-duration/);
  });

  it('hover / selection frame arrive in 40ms with no mint flash; handles in 80ms; reduced motion = none', () => {
    expect(css).toMatch(/\.workflow-editor \.workflow-node:hover, \.workflow-editor \.workflow-node\.is-selected \{ transition-duration: 40ms; \}/);
    expect(css).toMatch(/\.workflow-editor \.workflow-node\.is-selected \{ animation: none; \}/);
    expect(css).toMatch(/\.workflow-editor \.workflow-handle \{ transition: opacity 80ms/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.workflow-editor \.workflow-node, \.workflow-editor \.workflow-handle \{ transition: none; \} \}/);
  });

  it('v2: selection frame + handles switch in 0ms (TapNow frame 1); hover shows only the outline; handles rest 22px off the edge, neutral ⊕', () => {
    expect(css).toMatch(/\.workflow-editor \.workflow-node\.is-selected \{ transition-duration: 0ms; \}/);
    expect(css).toMatch(/\.workflow-editor \.workflow-node:hover:not\(\.is-selected\) \.workflow-handle \{ opacity: 0; \}/);
    expect(css).toMatch(/\.workflow-editor \.workflow-node \.workflow-handle-zone:hover \.workflow-handle,/);
    expect(css).toMatch(/\.workflow-handle--source \{ left: var\(--wf-handle-x, 42px\); \}/);
    expect(css).toMatch(/\.workflow-editor \.workflow-handle__plus \{ color: inherit;/);
    expect(css).toMatch(/\.workflow-editor \.workflow-node__title\.is-editing \{ padding: 0 2px; background: transparent; box-shadow: none; \}/);
    expect(css).toMatch(/\.workflow-editor \.workflow-group-box \{ animation: none; \}/);
    expect(src).toContain('const groupLift = selectedNodeData.length > 1 ? 12 : 0;');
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

describe('TapNow leftovers #16 (2026-12-05 v2)', () => {
  const bar = readFileSync('components/PromptBar.tsx', 'utf8');
  // 2026-12-10：原来靠外层 min-w-[6.5rem] 保底，短名（GPT）时按钮后空出约 30px、「文生图」错位。
  // 改为宽度跟随内容；「不被挤成『选择…』」改由占位文字 shrink-0 保证（见 promptBarModelWidth.test.ts）。
  it('the model button is never squeezed to 「选择…」: short placeholder that never truncates', () => {
    expect(bar).toContain("ui('视频模型', 'Video model') : ui('图片模型', 'Image model')");
    expect(bar).toContain("(policy.modelShortLabelForMode() ? 'min-w-0' : 'shrink-0')");
    expect(bar).not.toContain('min-w-[5.5rem] shrink-[2]');
    expect(bar).not.toContain('min-w-[6.5rem] shrink-[2]');
  });
  it('the 📖 prompt-library button lives inside the prompt bar row, not 30px above it over the fanned alternates', () => {
    expect(css).toMatch(/\.workflow-node-prompt__library-button \{ top: 10px; right: 44px; width: 28px; height: 28px; border-color: transparent; background: transparent; \}/);
  });
});

describe('video-node ratio chip fits (2026-12-05 v2)', () => {
  const bar = readFileSync('components/PromptBar.tsx', 'utf8');
  const policy = readFileSync('services/promptBarPolicy.ts', 'utf8');
  it('the chip shows a short 「比例 · 时长」 label and never shrinks into 「16:9 · 7…」', () => {
    expect(policy).toContain('const paramChipLabel = ');
    expect(policy).toContain("input.batchCount > 1 ? '×' + String(input.batchCount) : undefined");
    expect(bar).toContain("<span className=\"prompt-param-chip__label\">{paramChipLabel || ui('参数', 'Settings')}</span>");
    expect(bar).toContain("className={triggerClass + ' shrink-0 whitespace-nowrap'");
    expect(bar).not.toContain("' min-w-[6rem] shrink'");
    expect(bar).not.toContain('<span className="min-w-0 truncate">{paramSummary');
  });
});

describe('video-node prompt bar is wide enough for its row (2026-12-05 v2)', () => {
  const canvas = readFileSync('components/workflow/InfiniteWorkflow.tsx', 'utf8');
  it('a single selected video node gets a 560px floor (model · 文生视频 · 16:9 · 5s · 镜头 · 草稿 measured 363px of row)', () => {
    // 2026-12-08（用户对照 LibTV）：图片 / 视频提示词条都至少 560px，约节点 1.9 倍宽，最多 680px。
    expect(canvas).toContain('const promptMinWidth = 560;');
    expect(canvas).toContain('Math.max(promptMinWidth, Math.min(680, overlayScreenWidth * 1.9))');
  });
});
