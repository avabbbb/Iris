import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CanvasMiniPreview } from '../components/home/CanvasMiniPreview';
import { MINI_PREVIEW_BOX, planCanvasMiniPreview, wrapMiniText } from '../components/home/miniPreviewPlan';
import { buildSampleCanvasSeed } from '../components/workflow/templates';
import type { WorkflowConnection, WorkflowNode } from '../components/workflow/types';

vi.mock('../components/workflow/media', async importOriginal => ({
  ...(await importOriginal<typeof import('../components/workflow/media')>()),
  useWorkflowMediaUrl: (storageKey?: string, href?: string) => ({ url: storageKey ? `blob:${storageKey}` : href }),
}));

const node = (id: string, x: number, y: number, extra: Partial<WorkflowNode> = {}): WorkflowNode => ({
  id, type: 'image', title: id, position: { x, y }, width: 200, height: 120, isVisible: true, isLocked: false, metadata: {}, ...extra,
});
const edge = (id: string, fromNodeId: string, toNodeId: string): WorkflowConnection => ({ id, fromNodeId, toNodeId });

describe('canvas mini preview (Home project preview = TapNow-style mini-map)', () => {
  it('fits the bounding box into the card with padding, keeps aspect and positions, and draws edges like the canvas', () => {
    const nodes = [node('a', 1000, 500, { metadata: { storageKey: 'k-a' } }), node('b', 1400, 700, { type: 'text', metadata: { content: '一句提示词' } })];
    const plan = planCanvasMiniPreview({ nodes, connections: [edge('e1', 'a', 'b')] }, 'hero');
    const box = MINI_PREVIEW_BOX.hero;
    const pad = Math.min(box.width, box.height) * box.pad;
    for (const item of plan.nodes) {
      expect(item.x).toBeGreaterThanOrEqual(pad - 0.5);
      expect(item.y).toBeGreaterThanOrEqual(pad - 0.5);
      expect(item.x + item.w).toBeLessThanOrEqual(box.width - pad + 0.5);
      expect(item.y + item.h).toBeLessThanOrEqual(box.height - pad + 0.5);
    }
    const [a, b] = plan.nodes;
    expect(b.x - a.x).toBeCloseTo(400 * plan.scale, 0); // relative positions preserved
    expect(a.w / a.h).toBeCloseTo(200 / 120, 1);         // no distortion
    expect(plan.edges).toHaveLength(1);
    expect(plan.edges[0].d).toMatch(/^M [\d.]+ [\d.]+ C /);
    expect(plan.edges[0].from.x).toBeCloseTo(a.x + a.w, 0);
    expect(plan.edges[0].to.x).toBeCloseTo(b.x, 0);
    expect(a.media?.storageKey).toBe('k-a');
    expect(b.lines?.[0]).toContain('一句提示词');
  });

  it('skips hidden / subgraph nodes, caps large graphs (LOD) and limits thumbnails', () => {
    const many = Array.from({ length: 300 }, (_, i) => node('n' + i, (i % 20) * 260, Math.floor(i / 20) * 160, { metadata: { storageKey: 'k' + i } }));
    many.push(node('hidden', 0, 0, { isVisible: false }), node('child', 0, 0, { parentId: 'n1' }));
    const plan = planCanvasMiniPreview({ nodes: many, connections: many.slice(1, 300).map((n, i) => edge('e' + i, 'n' + i, n.id)) }, 'tile');
    expect(plan.total).toBe(300);
    expect(plan.nodes.length).toBe(MINI_PREVIEW_BOX.tile.maxNodes);
    expect(plan.nodes.filter(n => n.media).length).toBe(MINI_PREVIEW_BOX.tile.maxThumbs);
    expect(plan.nodes.some(n => n.id === 'hidden' || n.id === 'child')).toBe(false);
    expect(plan.edges.length).toBeLessThanOrEqual(MINI_PREVIEW_BOX.tile.maxNodes * 2);
  });

  it('renders nodes, edges and thumbnails from the sample seed — sample images carry no filter', () => {
    const seed = buildSampleCanvasSeed('zho');
    const logo = node('logo', seed.nodes[0].position.x + 380, seed.nodes[0].position.y, {
      width: 280, height: 280,
      metadata: { href: '/assets/samples/naiwa-logo/mark-neutral.webp', sampleRole: 'naiwa-logo:logo', filters: { invert: 100 } as never },
    });
    const { container } = render(<CanvasMiniPreview graph={{ nodes: [...seed.nodes, logo], connections: [edge('e', seed.nodes[0].id, 'logo')] }} label={'示例预览'} />);
    expect(container.querySelectorAll('.iris-mm__node')).toHaveLength(2);
    expect(container.querySelectorAll('.iris-mm__edge path')).toHaveLength(1);
    const images = Array.from(container.querySelectorAll('image.iris-mm__img'));
    expect(images.map(img => img.getAttribute('href'))).toEqual([expect.stringMatching(/photo\.webp$/), expect.stringMatching(/mark-neutral\.webp$/)]);
    for (const img of images) {
      expect(img.getAttribute('data-sample')).toBe('true');
      expect(img.getAttribute('style') || '').not.toMatch(/filter|invert/);
      expect(img.getAttribute('filter')).toBeNull();
    }
    expect(container.querySelector('[data-testid="canvas-mini-preview"]')?.getAttribute('aria-label')).toBe('示例预览');
  });

  it("keeps the user's own colour grading on their own images (canvas parity)", () => {
    const plan = planCanvasMiniPreview({ nodes: [node('mine', 0, 0, { metadata: { storageKey: 'k', filters: { brightness: 120 } as never } })] }, 'hero');
    expect(plan.nodes[0].filters).toEqual({ brightness: 120 });
  });

  it('shows a quiet empty state for an empty canvas', () => {
    const { container, getByTestId } = render(<CanvasMiniPreview graph={{ nodes: [] }} emptyLabel={{ title: '空画布', note: '打开后从一句话开始' }} label={'空画布'} />);
    expect(getByTestId('canvas-mini-preview').getAttribute('data-empty')).toBe('true');
    expect(getByTestId('canvas-mini-empty')).toBeTruthy();
    expect(container.querySelector('.iris-mm__empty-label')?.textContent).toContain('空画布');
    expect(container.querySelectorAll('.iris-mm__node')).toHaveLength(0);
  });

  it('wraps text snippets to a few lines with an ellipsis', () => {
    expect(wrapMiniText('一二三四五六七八九十一二三四五六七八九十', 6, 2)).toEqual(['一二三四五六', '七八九十一…']);
  });
});
