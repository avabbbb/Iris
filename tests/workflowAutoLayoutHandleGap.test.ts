import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { WorkflowConnection, WorkflowNode } from '../components/workflow/types';
import { computeAutoLayout } from '../components/workflow/layoutAlgorithm';
import { arrangeNodePositions } from '../services/workflowArrange';
import { autoPlaceWorkflowNode } from '../services/workflowDispatcher';
import {
  WORKFLOW_HANDLE_ZONE_COARSE,
  WORKFLOW_HANDLE_ZONE_FINE,
  WORKFLOW_HANDLE_ZONE_INNER,
  installWorkflowHandleZoneCssVar,
  sourceHandleOwnerAt,
  workflowHandleZoneOuter,
  workflowLayoutGapX,
  workflowPointerKind,
  type WorkflowPointerKind,
} from '../services/workflowHandleZone';

const node = (id: string, type: WorkflowNode['type'], width: number, height: number, x = 0, y = 0): WorkflowNode =>
  ({ id, type, position: { x, y }, width, height, metadata: {} }) as WorkflowNode;
const edge = (fromNodeId: string, toNodeId: string): WorkflowConnection => ({ id: `e-${fromNodeId}-${toNodeId}`, fromNodeId, toNodeId });

/** matchMedia('(pointer: coarse)') 的替身。 */
const media = (coarse: boolean) => {
  const listeners: Array<() => void> = [];
  const fn = vi.fn((query: string) => ({ matches: query === '(pointer: coarse)' ? coarse : false, addEventListener: (_: 'change', l: () => void) => listeners.push(l), removeEventListener: vi.fn() }));
  return Object.assign(fn, { listeners });
};

/** 同一行（纵向区间相交）里左右相邻的两节点：左节点出口吸附区与右节点入口吸附区不得重叠。 */
function handleZoneOverlaps(nodes: WorkflowNode[], positions: Map<string, { x: number; y: number }> | Record<string, { x: number; y: number }>, kind: WorkflowPointerKind) {
  const zone = workflowHandleZoneOuter(kind);
  const at = (id: string) => (positions instanceof Map ? positions.get(id) : positions[id]) ?? nodes.find(item => item.id === id)!.position;
  const boxes = nodes.map(item => ({ id: item.id, ...at(item.id), w: item.width!, h: item.height! }));
  const hits: string[] = [];
  for (const left of boxes) for (const right of boxes) {
    if (left === right || right.x < left.x + left.w) continue;
    const sameBand = left.y < right.y + right.h + 80 && right.y < left.y + left.h + 80; // 吸附区上下各伸出 40px
    if (sameBand && left.x + left.w + zone > right.x - zone) hits.push(`${left.id}→${right.id}`);
  }
  return hits;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('responsive handle zones: one source of truth per pointer type', () => {
  it('fine pointers (mouse / trackpad) get a 40px zone and a 104px gap; coarse (touch / pen) keep 72px and 168px', () => {
    expect(workflowHandleZoneOuter('fine')).toBe(WORKFLOW_HANDLE_ZONE_FINE);
    expect(WORKFLOW_HANDLE_ZONE_FINE).toBeGreaterThanOrEqual(32);
    expect(WORKFLOW_HANDLE_ZONE_FINE).toBeLessThanOrEqual(40);
    expect(workflowHandleZoneOuter('coarse')).toBe(WORKFLOW_HANDLE_ZONE_COARSE);
    expect(WORKFLOW_HANDLE_ZONE_COARSE).toBe(72);
    for (const kind of ['fine', 'coarse'] as const) expect(workflowLayoutGapX(kind)).toBe(2 * workflowHandleZoneOuter(kind) + 24);
    expect(workflowLayoutGapX('fine')).toBe(104);
    expect(workflowLayoutGapX('coarse')).toBe(168);
  });

  it('reads the pointer type from matchMedia("(pointer: coarse)"), defaulting to fine without it', () => {
    expect(workflowPointerKind(media(true))).toBe('coarse');
    expect(workflowPointerKind(media(false))).toBe('fine');
    expect(workflowPointerKind(undefined)).toBe('fine');
    vi.stubGlobal('matchMedia', media(true));
    expect(workflowLayoutGapX()).toBe(168);
    vi.stubGlobal('matchMedia', media(false));
    expect(workflowLayoutGapX()).toBe(104);
  });

  it('writes --wf-handle-zone for the stylesheet and follows pointer changes', () => {
    const style = new Map<string, string>();
    const root = { style: { setProperty: (name: string, value: string) => { style.set(name, value); } } };
    let coarse = false;
    const listeners: Array<() => void> = [];
    const mm = (query: string) => ({ matches: query === '(pointer: coarse)' && coarse, addEventListener: (_: 'change', l: () => void) => listeners.push(l), removeEventListener: vi.fn() });
    const stop = installWorkflowHandleZoneCssVar(root, mm);
    expect(style.get('--wf-handle-zone')).toBe('40px');
    coarse = true; listeners.forEach(listener => listener());
    expect(style.get('--wf-handle-zone')).toBe('72px');
    stop();
  });

  it('the stylesheet sizes and places the zones from --wf-handle-zone (numeric check, not a full-line match)', () => {
    const css = readFileSync('styles/workflow.css', 'utf8');
    const rule = (selector: string) => {
      const match = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css);
      return match?.[1] ?? '';
    };
    const zone = rule('.workflow-handle-zone');
    expect(zone).toMatch(/width:\s*calc\(\s*var\(--wf-handle-zone,\s*72px\)\s*\+\s*(\d+)px\s*\)/);
    expect(Number(/\+\s*(\d+)px/.exec(zone)?.[1])).toBe(WORKFLOW_HANDLE_ZONE_INNER);
    expect(rule('.workflow-handle-zone--target')).toMatch(/left:\s*calc\(\s*-1\s*\*\s*var\(--wf-handle-zone/);
    expect(rule('.workflow-handle-zone--source')).toMatch(/right:\s*calc\(\s*-1\s*\*\s*var\(--wf-handle-zone/);
    // CSS 兜底值与触屏常量一致（没写变量时宁可大）。
    for (const fallback of css.matchAll(/var\(--wf-handle-zone,\s*(\d+)px\)/g)) expect(Number(fallback[1])).toBe(WORKFLOW_HANDLE_ZONE_COARSE);
  });
});

describe('一键整理 / Agent placement / iris_canvas_layout leave room for the handle zones on both pointer types', () => {
  for (const kind of ['fine', 'coarse'] as const) {
    it(`${kind}: isolated note + images (baseline F3 case) and connected layers have no zone overlap`, () => {
      const gapX = workflowLayoutGapX(kind);
      const isolated = [node('note', 'text', 340, 220), node('img1', 'image', 320, 320), node('img2', 'image', 320, 320), node('odd1', 'image', 353, 679), node('odd2', 'image', 1081, 721)];
      expect(handleZoneOverlaps(isolated, computeAutoLayout(isolated, [], { gapX }), kind)).toEqual([]);
      const layered = [node('a', 'text', 300, 200), node('b', 'image', 320, 320), node('c', 'image', 320, 320), node('iso', 'text', 200, 120)];
      expect(handleZoneOverlaps(layered, computeAutoLayout(layered, [edge('a', 'b'), edge('b', 'c')], { gapX }), kind)).toEqual([]);
    });

    it(`${kind}: Agent auto-placement (workflowDispatcher) uses the same gap`, () => {
      vi.stubGlobal('matchMedia', media(kind === 'coarse'));
      const upstream = node('up', 'image', 320, 320, 100, 50);
      const placed = autoPlaceWorkflowNode([upstream], { width: 320, height: 320 }, ['up']);
      expect(placed.x - (upstream.position.x + upstream.width)).toBe(workflowLayoutGapX(kind));
      const nodes = [upstream, node('new', 'image', 320, 320, placed.x, placed.y)];
      expect(handleZoneOverlaps(nodes, {}, kind)).toEqual([]);
    });

    it(`${kind}: iris_canvas_layout / arrange default horizontal gap is handle-zone aware, vertical stays 24`, () => {
      vi.stubGlobal('matchMedia', media(kind === 'coarse'));
      const nodes = [node('a', 'image', 300, 300), node('b', 'image', 300, 300, 10, 0), node('c', 'image', 300, 300, 20, 0), node('d', 'image', 300, 300, 30, 0)];
      const grid = arrangeNodePositions(nodes, ['a', 'b', 'c', 'd'], { layout: 'grid', order: 'given' })!;
      const pos = (id: string) => grid[id] ?? nodes.find(item => item.id === id)!.position;
      expect(pos('b').x - (pos('a').x + 300)).toBe(workflowLayoutGapX(kind));
      expect(pos('c').y - (pos('a').y + 300)).toBe(24);
      expect(handleZoneOverlaps(nodes, grid, kind)).toEqual([]);
      // 用户在工具条上选的间距（gap）照旧两个方向都用。
      const explicit = arrangeNodePositions(nodes, ['a', 'b'], { layout: 'row', order: 'given', gap: 48 })!;
      expect((explicit.b ?? nodes[1].position).x - 300).toBe(48);
    });
  }
});

describe('out handle wins hit-testing when zones still overlap', () => {
  const zoneEl = (kind: 'source' | 'target', nodeId: string) => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute('data-workflow-node-id', nodeId);
    const zone = document.createElement('div');
    zone.className = `workflow-handle-zone workflow-handle-zone--${kind}`;
    wrapper.appendChild(zone);
    return zone;
  };

  it('a press on B\'s in-zone that is also on A\'s out-zone belongs to A\'s out handle', () => {
    const bTarget = zoneEl('target', 'B');
    const aSource = zoneEl('source', 'A');
    expect(sourceHandleOwnerAt(10, 10, 'B', { elementsFromPoint: () => [bTarget, aSource] })).toBe('A');
  });

  it('no neighbour out-zone under the pointer (or only B\'s own) keeps the in handle', () => {
    const bTarget = zoneEl('target', 'B');
    const bSource = zoneEl('source', 'B');
    expect(sourceHandleOwnerAt(10, 10, 'B', { elementsFromPoint: () => [bTarget] })).toBeNull();
    expect(sourceHandleOwnerAt(10, 10, 'B', { elementsFromPoint: () => [bTarget, bSource] })).toBeNull();
    expect(sourceHandleOwnerAt(10, 10, 'B', {})).toBeNull();
  });
});
