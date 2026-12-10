/**
 * Pure grid / row / column arrangement for canvas nodes, shared by the canvas UI
 * (components/workflow/arrange.ts re-exports it) and the agent's iris_canvas_layout tool.
 * Structural node type so services/ needs no import from components/. Locked nodes never move.
 */
import { workflowLayoutGapX } from './workflowHandleZone';

/** The fields arrangement reads; WorkflowNode satisfies it. */
export interface ArrangeNode {
  id: string;
  position: { x: number; y: number };
  width: number;
  height: number;
  isLocked?: boolean;
}

export type WorkflowArrangeLayout = 'grid' | 'row' | 'column';

export interface WorkflowArrangeOptions {
  layout: WorkflowArrangeLayout;
  /** World-space gap between neighbours; defaults to 24 vertically and to the handle-zone-aware gap horizontally. */
  gap?: number;
  /**
   * Horizontal gap override. Defaults to `gap` when given, else to workflowLayoutGapX() (2 x connection handle zone + 24,
   * the same spacing 一键整理 uses), so a node's out-zone never covers its right neighbour's in-zone.
   */
  gapX?: number;
  /** Grid only; defaults to ceil(sqrt(n)). */
  columns?: number;
  /** 'reading' (default) sorts by current position; 'given' keeps the order of `ids` (stacked imports all share one spot). */
  order?: 'reading' | 'given';
  /** Top-left of the arranged block; defaults to the selection's current top-left. */
  origin?: { x: number; y: number };
}

/** Reading order: rows top-to-bottom (a node joins a row when its top sits within half the row's first height), then left-to-right. */
export function arrangementOrder<T extends ArrangeNode>(nodes: T[], ids: readonly string[]): T[] {
  const wanted = new Set(ids);
  const byTop = nodes.filter(node => wanted.has(node.id)).sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  const rows: T[][] = [];
  for (const node of byTop) {
    const row = rows[rows.length - 1];
    if (row && node.position.y < row[0].position.y + Math.max(1, row[0].height / 2)) row.push(node);
    else rows.push([node]);
  }
  return rows.flatMap(row => row.sort((a, b) => a.position.x - b.position.x));
}

/**
 * Lays the movable selection out as a grid, a row or a column from its top-left corner,
 * in reading order. Locked nodes keep their place. Returns only positions that change,
 * or null when fewer than two movable nodes are selected or nothing would move.
 */
export function arrangeNodePositions<T extends ArrangeNode>(nodes: T[], ids: readonly string[], options: WorkflowArrangeOptions): Record<string, { x: number; y: number }> | null {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const sequence = options.order === 'given'
    ? [...new Set(ids)].map(id => byId.get(id)).filter((node): node is T => Boolean(node))
    : arrangementOrder(nodes, ids);
  const order = sequence.filter(node => !node.isLocked);
  if (order.length < 2) return null;
  const gap = Number.isFinite(options.gap) ? Math.max(0, options.gap as number) : 24;
  const gapX = Number.isFinite(options.gapX) ? Math.max(0, options.gapX as number) : Number.isFinite(options.gap) ? gap : workflowLayoutGapX();
  const cols = options.layout === 'row' ? order.length
    : options.layout === 'column' ? 1
    : Math.max(1, Math.min(order.length, Math.round(options.columns ?? Math.ceil(Math.sqrt(order.length)))));
  const originX = Number.isFinite(options.origin?.x) ? options.origin!.x : Math.min(...order.map(node => node.position.x));
  const originY = Number.isFinite(options.origin?.y) ? options.origin!.y : Math.min(...order.map(node => node.position.y));
  const colWidths: number[] = Array(cols).fill(0);
  const rowHeights: number[] = [];
  order.forEach((node, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    colWidths[col] = Math.max(colWidths[col], node.width);
    rowHeights[row] = Math.max(rowHeights[row] ?? 0, node.height);
  });
  const offset = (sizes: number[], upTo: number, spacing: number) => sizes.slice(0, upTo).reduce((sum, size) => sum + size + spacing, 0);
  const next: Record<string, { x: number; y: number }> = {};
  order.forEach((node, index) => {
    const x = originX + offset(colWidths, index % cols, gapX);
    const y = originY + offset(rowHeights, Math.floor(index / cols), gap);
    if (x !== node.position.x || y !== node.position.y) next[node.id] = { x, y };
  });
  return Object.keys(next).length ? next : null;
}
