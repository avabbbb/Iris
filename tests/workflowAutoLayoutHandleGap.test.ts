import { describe, expect, it } from 'vitest';
import type { WorkflowConnection, WorkflowNode } from '../components/workflow/types';
import { AUTO_LAYOUT_GAP_X, WORKFLOW_HANDLE_ZONE_OUTER, computeAutoLayout } from '../components/workflow/layoutAlgorithm';
import { readFileSync } from 'node:fs';

const node = (id: string, type: WorkflowNode['type'], width: number, height: number): WorkflowNode =>
  ({ id, type, position: { x: 0, y: 0 }, width, height, metadata: {} }) as WorkflowNode;
const edge = (fromNodeId: string, toNodeId: string): WorkflowConnection => ({ id: `e-${fromNodeId}-${toNodeId}`, fromNodeId, toNodeId });

/** 同一行（纵向区间相交）里左右相邻的两节点：左节点出口吸附区与右节点入口吸附区不得重叠。 */
function handleZoneOverlaps(nodes: WorkflowNode[], positions: Map<string, { x: number; y: number }>) {
  const boxes = nodes.map(item => ({ id: item.id, ...positions.get(item.id)!, w: item.width!, h: item.height! }));
  const hits: string[] = [];
  for (const left of boxes) for (const right of boxes) {
    if (left === right || right.x < left.x + left.w) continue;
    const sameBand = left.y < right.y + right.h + 80 && right.y < left.y + left.h + 80; // 吸附区上下各伸出 40px
    const sourceEnd = left.x + left.w + WORKFLOW_HANDLE_ZONE_OUTER;
    const targetStart = right.x - WORKFLOW_HANDLE_ZONE_OUTER;
    if (sameBand && sourceEnd > targetStart) hits.push(`${left.id}→${right.id}`);
  }
  return hits;
}

describe('一键整理 leaves room for the connection handle zones', () => {
  it('the horizontal gap is wider than both handle zones together', () => {
    expect(AUTO_LAYOUT_GAP_X).toBeGreaterThan(WORKFLOW_HANDLE_ZONE_OUTER * 2);
  });

  it('isolated note + images (baseline F3 case): note out-zone does not cover the neighbour image in-zone', () => {
    const nodes = [node('note', 'text', 340, 220), node('img1', 'image', 320, 320), node('img2', 'image', 320, 320), node('odd1', 'image', 353, 679), node('odd2', 'image', 1081, 721)];
    const positions = computeAutoLayout(nodes, []);
    expect(handleZoneOverlaps(nodes, positions)).toEqual([]);
  });

  it('connected layers keep the zones apart too', () => {
    const nodes = [node('a', 'text', 300, 200), node('b', 'image', 320, 320), node('c', 'image', 320, 320), node('iso', 'text', 200, 120)];
    const positions = computeAutoLayout(nodes, [edge('a', 'b'), edge('b', 'c')]);
    expect(handleZoneOverlaps(nodes, positions)).toEqual([]);
  });

  it('the shared zone width matches the stylesheet', () => {
    const css = readFileSync('styles/workflow.css', 'utf8');
    expect(css).toContain(`.workflow-handle-zone--target { left: -${WORKFLOW_HANDLE_ZONE_OUTER}px; } .workflow-handle-zone--source { right: -${WORKFLOW_HANDLE_ZONE_OUTER}px; }`);
  });
});
