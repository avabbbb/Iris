// 首页 ASCII 水面（2026-12-18）：纯函数部分。
import { describe, expect, it } from 'vitest';
import { SEA_RAMP, seaFishAt, seaRowText } from '../components/home/HomeAsciiSea';

describe('seaRowText', () => {
  it('is exactly cols long, only ramp chars, deterministic for the same t', () => {
    const row = seaRowText(120, 3, 30, 1.5);
    expect(row).toHaveLength(120);
    expect([...row].every(ch => (SEA_RAMP as readonly string[]).includes(ch))).toBe(true);
    expect(seaRowText(120, 3, 30, 1.5)).toBe(row);
  });
  it('moves over time and is sparser near the viewer than at the horizon', () => {
    expect(seaRowText(200, 5, 30, 0)).not.toBe(seaRowText(200, 5, 30, 2));
    const ink = (s: string) => [...s].filter(ch => ch !== ' ').length;
    expect(ink(seaRowText(400, 0, 30, 0))).toBeGreaterThan(ink(seaRowText(400, 29, 30, 0)));
  });
});

describe('seaFishAt', () => {
  it('three fish, one mint, rows below the UI band, swim and wrap', () => {
    const a = seaFishAt(40, 0);
    expect(a).toHaveLength(3);
    expect(a.filter(f => f.mint)).toHaveLength(1);
    expect(a.every(f => f.row > 0 && f.row < 40)).toBe(true);
    const later = seaFishAt(40, 30);
    expect(later[0].x).toBeGreaterThan(a[0].x);
    expect(later[1].x).toBeLessThan(a[1].x);
    for (const t of [0, 50, 500, 5000]) for (const f of seaFishAt(40, t)) expect(f.x).toBeGreaterThanOrEqual(-0.1), expect(f.x).toBeLessThanOrEqual(1.1);
  });
});
