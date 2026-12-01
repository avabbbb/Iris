// Guard: the light theme is Apple glass, not warm paper, and controls are rounded RECTANGLES,
// not stadium pills (user decision 2026-12-01: "浅色 UI 不好看，不要暖纸色了，苹果玻璃风格，
// 圆角矩形要偏矩形不能像胶囊一样"). See docs/design/DESIGN.md §2 / §4 / §9 / §10.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const indexCss = stripComments(read('styles/index.css'));

/** The retired warm-paper palette (light surfaces, ink, borders, shadow tint). */
const WARM_PAPER = ['#f1ede3', '#faf9f6', '#f1efe9', '#f4f2ec', '#e3e0d8', '#cfcbc1', '#d6d2c8', '#f4f1ea', '#1f1d1a', '#6b6862', '#a8a49c', '#4a463f'];
const WARM_RGBA = /rgba\(\s*(?:250,\s*249,\s*246|31,\s*29,\s*26)\s*,/;

/** Body of the first block that starts exactly with `header {`. */
function block(css: string, header: string, from = 0) {
  const at = css.indexOf(header + ' {', from);
  expect(at, header).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at) + 1);
}
const lightBlocks = () => {
  const islAt = indexCss.indexOf('--isl-surface:');
  const islStart = indexCss.lastIndexOf(':root {', islAt);
  return [
    block(indexCss, ':root'),
    block(indexCss, ":root[data-theme='light']"),
    indexCss.slice(islStart, indexCss.indexOf('}', islStart) + 1),
  ];
};
const token = (css: string, name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

const PILL = /border-radius\s*:\s*(?:999px|9999px|99px|50vh|100vmax|var\(--isl-r-round\))/;
const CONTROL = /(composer|btn|button|chip|tag|badge|pill|switch|segment|tab|menu|action|trigger|cta|select|toggle|prompt)/i;
/** True circles and thin bars may stay fully round. */
const ROUND_OK = /(dot|knob|spin|ring|avatar|orb|swatch|play\b|__state\b|remove|track|__bar|-bar\b|wave|progress|thumb|range|braille|presence|bubble|::before|__send|close|latest__btn|approval-trigger|voice|circle|more|clear|disc|index|icon-btn)/;

type Rule = { file: string; selector: string; body: string };
function rules(): Rule[] {
  const files = readdirSync(resolve(root, 'styles')).filter(name => name.endsWith('.css')).map(name => `styles/${name}`);
  const out: Rule[] = [];
  for (const file of files) {
    const css = stripComments(read(file));
    for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) out.push({ file, selector: m[1].trim(), body: m[2] });
  }
  return out;
}
const decl = (body: string, prop: string) => body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`))?.[1].trim();
const isCircle = (r: Rule) => {
  const w = decl(r.body, 'width'); const h = decl(r.body, 'height');
  return (!!w && w === h) || /aspect-ratio:\s*1\b/.test(r.body);
};

describe('theme · Apple glass light palette', () => {
  it('light tokens carry no warm-paper values', () => {
    for (const css of lightBlocks()) {
      for (const hex of WARM_PAPER) expect(css.toLowerCase(), hex).not.toContain(hex);
      expect(css).not.toMatch(WARM_RGBA);
    }
  });

  it('light tokens are the cool neutral Apple system with the mint accent kept', () => {
    const [app, light, isl] = lightBlocks();
    for (const css of [app, light]) {
      expect(token(css, '--app-bg')).toBe('#f5f5f7');
      expect(token(css, '--text-primary')).toBe('#1d1d1f');
      expect(token(css, '--text-muted')).toBe('#6e6e73');
    }
    expect(token(isl, '--isl-ink')).toBe('#1d1d1f');
    expect(token(isl, '--isl-ink-soft')).toBe('#6e6e73');
    expect(token(isl, '--isl-mint')).toBe('#19c8b9');
    expect(token(isl, '--isl-glass-bg')).toMatch(/rgba\(255, 255, 255, 0\.(6|7)\d*\)/);
    expect(token(isl, '--isl-glass-filter')).toMatch(/blur\((2\d|30)px\) saturate\(180%\)/);
  });

  it('glass falls back to a solid surface when blur is unsupported or transparency is reduced', () => {
    expect(indexCss).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\)[^@]*--isl-glass-bg: var\(--isl-card\)/);
    expect(indexCss).toMatch(/@media \(prefers-reduced-transparency: reduce\)[^@]*--isl-glass-filter: none/);
  });

  it('dark theme keeps its own colours (ZZZ dark, tests/themeZzzDark.test.ts)', () => {
    const dark = block(indexCss, ":root[data-theme='dark']");
    expect(token(dark, '--app-bg')).toBe('#0a0a0b');
    expect(token(dark, '--app-ambient')).toBe('none');
  });
});

describe('theme · rounded rectangles, not pills', () => {
  it('radius tokens are rectangle-ish', () => {
    const isl = lightBlocks()[2];
    const px = (name: string) => Number.parseFloat(token(isl, name) ?? 'NaN');
    expect(px('--isl-r-xs')).toBe(6);
    expect(px('--isl-r-sm')).toBeGreaterThanOrEqual(6); expect(px('--isl-r-sm')).toBeLessThanOrEqual(8);
    expect(px('--isl-r-control')).toBeGreaterThanOrEqual(10); expect(px('--isl-r-control')).toBeLessThanOrEqual(12);
    expect(px('--isl-r-input')).toBeGreaterThanOrEqual(10); expect(px('--isl-r-input')).toBeLessThanOrEqual(12);
    expect(px('--isl-r')).toBeGreaterThanOrEqual(12); expect(px('--isl-r')).toBeLessThanOrEqual(16);
    expect(px('--isl-r-lg')).toBeGreaterThanOrEqual(12); expect(px('--isl-r-lg')).toBeLessThanOrEqual(16);
    expect(px('--isl-r-sheet')).toBeGreaterThanOrEqual(18); expect(px('--isl-r-sheet')).toBeLessThanOrEqual(20);
    expect(token(isl, '--isl-r-pill')).toBe('var(--isl-r-control)');
  });

  it('no raw stadium radius literal in shared styles (circles go through --isl-r-round)', () => {
    const raw = rules().filter(r => /border-radius\s*:\s*(?:999px|9999px|99px|50vh|100vmax)/.test(r.body)).map(r => `${r.file} ${r.selector}`);
    expect(raw).toEqual([]);
  });

  it('composers, buttons, chips, tags, menus and switches are not pills (true circles excepted)', () => {
    const offenders = rules()
      .filter(r => PILL.test(r.body) && CONTROL.test(r.selector) && !isCircle(r) && !ROUND_OK.test(r.selector))
      .map(r => `${r.file} ${r.selector}`);
    expect(offenders).toEqual([]);
  });

  it('composers use the input radius, never a large stadium-like corner', () => {
    // The composer box itself (last compound of each selector), not the round icon buttons inside it.
    const isComposerBox = (selector: string) => selector.split(',').some(part => /(?:agent-composer|__composer|pill-composer|prompt-glass)(?=$|[.:[])/.test(part.trim().split(/\s+/).pop() ?? ''));
    const composers = rules().filter(r => isComposerBox(r.selector) && /border-radius/.test(r.body));
    expect(composers.length).toBeGreaterThan(0);
    for (const r of composers) {
      const value = decl(r.body, 'border-radius') ?? '';
      const px = value.match(/^(\d+)px/);
      if (px) expect(Number(px[1]), `${r.file} ${r.selector}`).toBeLessThanOrEqual(16);
      expect(value, `${r.file} ${r.selector}`).not.toMatch(/999|isl-r-round|isl-r-sheet/);
    }
  });

  it('Tailwind rounded-full on padded chips becomes a rounded rectangle', () => {
    expect(indexCss).toMatch(/:where\(\.rounded-full\)\[class\*="px-"\] \{\s*border-radius: var\(--isl-r-sm\);/);
  });
});
