// @vitest-environment node
// Guard: the browser extension popup and options are DARK ONLY, on the same palette as Iris
// (user decision 2026-12-01: Iris is pure black / dark like TapNow, no light theme). The OS colour
// scheme is not followed. Accent stays Iris mint-green #3ad9c9 with a black label (lime reverted, #71 / #72).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const popupCss = stripComments(read('extension/popup/popup.css'));
const optionsCss = stripComments(read('extension/options/options.css'));
const rootBlock = popupCss.slice(popupCss.indexOf(':root {'), popupCss.indexOf('}', popupCss.indexOf(':root {')));
const token = (name: string) => rootBlock.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

function luminance(hex: string) {
  const c = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe('extension · dark only', () => {
  it('popup and options declare a dark colour scheme before CSS loads', () => {
    for (const file of ['extension/popup/popup.html', 'extension/options/options.html']) {
      const html = read(file);
      expect(html, file).toMatch(/<meta name="color-scheme" content="dark" \/>/);
      expect(html, file).toMatch(/<meta name="theme-color" content="#0a0a0b" \/>/);
      expect(html, file).not.toMatch(/浅色|light theme|Apple 玻璃/i);
    }
    expect(token('color-scheme')).toBe('dark');
  });

  it('uses the Iris dark palette: page / surface / raised, ink / ink-soft', () => {
    expect(token('--app-bg')).toBe('#0a0a0b');
    expect(token('--isl-surface')).toBe('#141518');
    expect(token('--isl-surface-2')).toBe('#1c1e22');
    expect(token('--isl-ink')).toBe('#f2f3f5');
    expect(token('--isl-ink-soft')).toBe('#a8adb8');
  });

  it('accent is the Iris mint with a black label, and every text layer passes AA', () => {
    expect(token('--isl-mint')).toBe('#3ad9c9');
    expect(token('--isl-on-mint')).toBe('#0a0a0b');
    expect(contrast(token('--isl-on-mint')!, token('--isl-mint')!)).toBeGreaterThanOrEqual(7);
    for (const bg of [token('--app-bg')!, token('--isl-surface')!, token('--isl-surface-2')!]) {
      expect(contrast(token('--isl-ink')!, bg), `ink on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token('--isl-ink-soft')!, bg), `ink-soft on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('has no light branch: no prefers-color-scheme rule and no light-scoped selector', () => {
    for (const css of [popupCss, optionsCss]) {
      expect(css).not.toMatch(/prefers-color-scheme/);
      expect(css).not.toMatch(/data-theme\s*=\s*['"]?light|color-scheme:\s*light/);
    }
  });

  it('ships as a new minor version (1.9.0 brought dark-only; later minors keep it)', () => {
    const [major, minor] = String(JSON.parse(read('extension/manifest.json')).version).split('.').map(Number);
    expect(major > 1 || (major === 1 && minor >= 9)).toBe(true);
  });
});
