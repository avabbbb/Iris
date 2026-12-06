// @vitest-environment node

// Property tests for CanvasSpatialIndex (services/canvasConcurrencyEngine.ts).
// The hash grid is only an acceleration structure: whatever sequence of
// upserts / removals / reservations happens, its answers must equal a plain
// brute-force scan, and reserved slots must never overlap a node or each other.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CanvasSpatialIndex, rectsIntersect, type SpatialNodeLike, type SpatialRect } from '../services/canvasConcurrencyEngine';

const DEFAULT_W = 320;
const DEFAULT_H = 220;

const coord = fc.integer({ min: -4000, max: 4000 });
const size = fc.integer({ min: 1, max: 900 });
const nodeId = fc.constantFrom(...Array.from({ length: 12 }, (_, i) => `n${i}`));

const nodeArb: fc.Arbitrary<SpatialNodeLike> = fc.record({
  id: nodeId,
  position: fc.record({ x: coord, y: coord }),
  width: fc.option(size, { nil: undefined }),
  height: fc.option(size, { nil: undefined }),
  isVisible: fc.option(fc.boolean(), { nil: undefined }),
});

const rectArb: fc.Arbitrary<SpatialRect> = fc.record({ x: coord, y: coord, width: size, height: size });

type Op =
  | { kind: 'upsert'; node: SpatialNodeLike }
  | { kind: 'remove'; id: string };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 3, arbitrary: nodeArb.map(node => ({ kind: 'upsert' as const, node })) },
  { weight: 1, arbitrary: nodeId.map(id => ({ kind: 'remove' as const, id })) },
);

function rectOf(node: SpatialNodeLike): SpatialRect {
  return { x: node.position.x, y: node.position.y, width: node.width || DEFAULT_W, height: node.height || DEFAULT_H };
}

function bruteForce(model: Map<string, SpatialNodeLike>, rect: SpatialRect, padding: number): string[] {
  return [...model.values()]
    .filter(node => node.isVisible !== false && rectsIntersect(rect, rectOf(node), padding))
    .map(node => node.id)
    .sort();
}

const cellSize = fc.constantFrom(64, 128, 256, 1000);

describe('CanvasSpatialIndex properties', () => {
  it('queryRect matches a brute-force scan after any upsert/remove sequence', () => {
    fc.assert(fc.property(
      fc.array(opArb, { maxLength: 60 }),
      fc.array(fc.tuple(rectArb, fc.integer({ min: 0, max: 80 })), { minLength: 1, maxLength: 8 }),
      cellSize,
      (ops, queries, cell) => {
        const index = new CanvasSpatialIndex([], [], cell);
        const model = new Map<string, SpatialNodeLike>();
        for (const op of ops) {
          if (op.kind === 'upsert') { index.upsertNode(op.node); model.set(op.node.id, op.node); }
          else { index.removeNode(op.id); model.delete(op.id); }
        }
        expect(index.size).toBe(model.size);
        for (const [rect, padding] of queries) {
          const got = index.queryRect(rect, padding).map(node => node.id).sort();
          expect(got).toEqual(bruteForce(model, rect, padding));
        }
      },
    ), { numRuns: 300 });
  });

  it('reserved slots never overlap existing nodes or each other, and never move nodes', () => {
    fc.assert(fc.property(
      fc.uniqueArray(nodeArb, { selector: node => node.id, maxLength: 12 }),
      fc.array(fc.record({
        anchor: fc.record({ x: fc.integer({ min: -1500, max: 1500 }), y: fc.integer({ min: -1500, max: 1500 }) }),
        width: fc.integer({ min: 40, max: 500 }),
        height: fc.integer({ min: 40, max: 400 }),
      }), { minLength: 1, maxLength: 24 }),
      cellSize,
      (nodes, requests, cell) => {
        const index = new CanvasSpatialIndex(nodes, [], cell);
        const before = nodes.map(node => ({ ...rectOf(node) }));
        const reserved: SpatialRect[] = [];
        requests.forEach((request, i) => {
          const slot = index.reserveFreeSlot({ reservationId: `r${i}`, ...request });
          expect(slot.width).toBe(request.width);
          expect(slot.height).toBe(request.height);
          for (const node of nodes) expect(rectsIntersect(slot, rectOf(node))).toBe(false);
          for (const other of reserved) expect(rectsIntersect(slot, other)).toBe(false);
          reserved.push(slot);
        });
        // Reservations are invisible to hit-testing and leave user nodes where they were.
        expect(nodes.map(rectOf)).toEqual(before);
        for (const slot of reserved) {
          const hits = index.queryRect(slot).map(node => node.id);
          expect(hits).toEqual([]);
        }
      },
    ), { numRuns: 300 });
  });

  it('releasing a reservation frees exactly that slot', () => {
    fc.assert(fc.property(
      fc.record({ x: fc.integer({ min: -1000, max: 1000 }), y: fc.integer({ min: -1000, max: 1000 }) }),
      cellSize,
      (anchor, cell) => {
        const index = new CanvasSpatialIndex([], [], cell);
        const first = index.reserveFreeSlot({ reservationId: 'a', anchor });
        const second = index.reserveFreeSlot({ reservationId: 'b', anchor });
        expect(rectsIntersect(first, second)).toBe(false);
        index.releaseReservation('a');
        expect(index.reserveFreeSlot({ reservationId: 'c', anchor })).toEqual(first);
      },
    ), { numRuns: 200 });
  });
});
