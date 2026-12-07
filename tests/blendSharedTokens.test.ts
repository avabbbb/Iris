// Guard: blend-map shared layer (2026-12-08). Radius 10 / 12 / 20 + capsule token, mint as accent-only line/glow,
// motion 120 / 200 / 320. Raw 999px stays banned (tests/themeAppleGlass.test.ts); pills go through --isl-r-capsule.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const tok = (css: string, name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

describe('blend-map shared tokens', () => {
  const idx = read('styles/index.css');
  const motion = read('styles/motion.css');
  it('radius ladder node 10 / panel 12 / result 20, capsule token', () => {
    expect(tok(idx, '--isl-r-node')).toBe('10px');
    expect(tok(idx, '--isl-r-panel')).toBe('12px');
    expect(tok(idx, '--isl-r-result')).toBe('20px');
    expect(tok(idx, '--isl-r-capsule')).toBe('999px');
  });
  it('mint is #3ad9c9 and its line/glow derive from it', () => {
    expect(tok(idx, '--isl-mint')).toBe('#3ad9c9');
    expect(tok(idx, '--isl-mint-line')).toMatch(/rgba\(58, 217, 201,/);
    expect(tok(idx, '--isl-mint-glow')).toMatch(/rgba\(58, 217, 201,/);
  });
  it('motion 120 / 200 / 320', () => {
    expect(tok(motion, '--isl-t-fast')).toBe('120ms');
    expect(tok(motion, '--isl-t-base')).toBe('200ms');
    expect(tok(motion, '--isl-t-slow')).toBe('320ms');
  });
});
