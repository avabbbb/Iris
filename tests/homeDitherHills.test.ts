// 首页点阵夜景（2026-12-21）：纯函数部分。
import { describe, expect, it } from 'vitest';
import { hillCellLit, hillLayerAt, moonCell, moonGeometry, ridgeAt, starsAt } from '../components/home/HomeDitherHills';

describe('HomeDitherHills', () => {
  it('three ridges, nearer ones lower, all in the lower half', () => {
    for (const x of [0, 0.25, 0.5, 0.75, 1]) {
      const r = [0, 1, 2].map(layer => ridgeAt(layer, x));
      expect(r.every(y => y > 0.5 && y < 0.9)).toBe(true);
    }
    expect(hillLayerAt(50, 0, 100, 100)).toBe(-1);
    expect(hillLayerAt(50, 99, 100, 100)).toBe(2);
  });
  it('hills are dithered (some lit, not solid) and the sky is empty', () => {
    let lit = 0; let total = 0;
    for (let row = 80; row < 100; row += 1) for (let col = 0; col < 200; col += 1) { total += 1; if (hillCellLit(col, row, 200, 100)) lit += 1; }
    expect(lit).toBeGreaterThan(0);
    expect(lit / total).toBeLessThan(0.5);
    for (let col = 0; col < 200; col += 1) expect(hillCellLit(col, 5, 200, 100)).toBe(false);
  });
  it('moon sits upper right with a solid disc and a dithered halo', () => {
    const moon = moonGeometry(300, 200);
    expect(moon.cx).toBeGreaterThan(150);
    expect(moon.cy).toBeLessThan(100);
    expect(moonCell(moon.cx, moon.cy, moon)).toBe(2);
    expect(moonCell(0, 199, moon)).toBe(0);
  });
  it('stars only in the sky and twinkle over time', () => {
    const a = starsAt(300, 200, 0);
    expect(a.length).toBeGreaterThan(5);
    expect(a.every(s => hillLayerAt(s.col, s.row, 300, 200) === -1)).toBe(true);
    expect(starsAt(300, 200, 3).map(s => s.alpha)).not.toEqual(a.map(s => s.alpha));
  });
});
