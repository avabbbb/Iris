// D 守卫：选中节点的提示词条不压住上面 / 旁边的节点（原来下方放不下就一律翻到上方，盖住上面的节点）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { placePromptBar, PROMPT_BAR_EST_HEIGHT } from '../components/workflow/promptBarPlacement';

const root = { rootWidth: 1400, rootHeight: 800 };
const W = 520;
const H = 200;

describe('placePromptBar', () => {
  it('room below → below, centred under the node', () => {
    const at = placePromptBar({ anchor: { left: 400, top: 100, right: 700, bottom: 300 }, toolbarTop: 40, width: W, height: H, obstacles: [], ...root });
    expect(at).toEqual({ side: 'below', left: 290, top: 312 });
  });

  it('no room below and a node right above → goes to the side instead of covering it', () => {
    const anchor = { left: 400, top: 380, right: 700, bottom: 600 };
    const above = { left: 380, top: 60, right: 720, bottom: 300 };
    const at = placePromptBar({ anchor, toolbarTop: 320, width: W, height: H, obstacles: [above], ...root });
    expect(at.side).toBe('right');
    expect(at.left).toBeGreaterThanOrEqual(anchor.right);
    const rect = { left: at.left, top: at.top, right: at.left + W, bottom: at.top + H };
    const hits = (a: typeof rect, b: typeof rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    expect(hits(rect, above)).toBe(false);
    expect(hits(rect, anchor)).toBe(false);
  });

  it('nothing above → the old flip to above still applies', () => {
    const at = placePromptBar({ anchor: { left: 400, top: 380, right: 700, bottom: 600 }, toolbarTop: 320, width: W, height: H, obstacles: [], ...root });
    expect(at.side).toBe('above');
    expect(at.top + H).toBeLessThanOrEqual(320);
  });

  it('crowded on every side → the least-covering spot, never off screen', () => {
    const anchor = { left: 700, top: 380, right: 1000, bottom: 600 };
    const obstacles = [
      { left: 680, top: 60, right: 1020, bottom: 300 },
      { left: 0, top: 380, right: 300, bottom: 420 },
    ];
    const at = placePromptBar({ anchor, toolbarTop: 320, width: W, height: H, obstacles, ...root });
    expect(at.side).toBe('left');
    expect(at.left).toBeGreaterThanOrEqual(8);
  });

  it('uses an estimate until the real height is measured', () => {
    expect(PROMPT_BAR_EST_HEIGHT).toBe(220);
    const at = placePromptBar({ anchor: { left: 400, top: 100, right: 700, bottom: 300 }, toolbarTop: 40, width: W, obstacles: [], ...root });
    expect(at.side).toBe('below');
  });

  it('the canvas positions the prompt bar with it (not the bare below/above flip)', () => {
    const source = readFileSync('components/workflow/InfiniteWorkflow.tsx', 'utf8');
    expect(source).toMatch(/placePromptBar\(\{/);
    expect(source).not.toMatch(/promptBelowTop \+ 220 > promptRootHeight - 64/);
    expect(source).toMatch(/left: promptBarLeft/);
  });
});
