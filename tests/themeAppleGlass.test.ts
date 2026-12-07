// Guard: glass material and rounded RECTANGLES, dark only. The Apple glass LIGHT theme (daa0e821) was deleted
// 2026-12-01 when Iris became dark only like TapNow ("纯黑 / 暗色，没有浅色主题"); the glass rules and the radius
// ladder stay, carried by the dark tokens. See docs/design/DESIGN.md §2 / §4 / §9 / §10 and tests/themeDarkOnly.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const indexCss = stripComments(read('styles/index.css'));

/** The retired warm-paper palette and the retired Apple glass light greys. */
const RETIRED_LIGHT = ['#f1ede3', '#faf9f6', '#f1efe9', '#f4f2ec', '#e3e0d8', '#cfcbc1', '#d6d2c8', '#f4f1ea', '#1f1d1a', '#6b6862', '#a8a49c', '#4a463f',
  '#f5f5f7', '#1d1d1f', '#6e6e73', '#e5e5ea', '#d2d2d7', '#19c8b9'];
const WARM_RGBA = /rgba\(\s*(?:250,\s*249,\s*246|31,\s*29,\s*26)\s*,/;

/** Body of the first block that starts exactly with `header {`. */
function block(css: string, header: string, from = 0) {
  const at = css.indexOf(header + ' {', from);
  expect(at, header).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at) + 1);
}
/** The two token blocks in styles/index.css: app-level vars, then the --isl-* tokens. */
const tokenBlocks = () => {
  const islAt = indexCss.indexOf('--isl-surface:');
  const islStart = indexCss.lastIndexOf(':root {', islAt);
  return [block(indexCss, ':root'), indexCss.slice(islStart, indexCss.indexOf('}', islStart) + 1)];
};
const token = (css: string, name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

const PILL = /border-radius\s*:\s*(?:999px|9999px|99px|50vh|100vmax|var\(--isl-r-round\)|var\(--isl-r-capsule)/;
/** Pills the user allowed 2026-12-06 because the reference itself uses one (DESIGN §10): TapNow's grey 提交;
 *  2026-12-07 the chat empty-state suggestion chips (Hark's pill chips, styles/chatEmptyHark.css);
 *  2026-12-08 the canvas zoom capsule bottom-left (LibTV C03, styles/canvasLibtvFrame.css). */
const REFERENCE_PILL = /agent-ask__submit|agent-empty__row|^\.workflow-zoombar\.workflow-zoombar$/;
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

describe('theme · dark glass tokens (no light palette left)', () => {
  it('token blocks carry no warm-paper or Apple-glass-light values', () => {
    for (const css of tokenBlocks()) {
      for (const hex of RETIRED_LIGHT) expect(css.toLowerCase(), hex).not.toContain(hex);
      expect(css).not.toMatch(WARM_RGBA);
    }
  });

  it('glass material is translucent charcoal with a white hairline', () => {
    const [app, isl] = tokenBlocks();
    expect(token(app, '--app-bg')).toBe('#0a0a0b');
    expect(token(app, '--app-ambient')).toBe('none');
    expect(token(isl, '--isl-glass-bg')).toBe('color-mix(in srgb, #141518 72%, transparent)');
    expect(token(isl, '--isl-glass-filter')).toMatch(/blur\(\d+px\) saturate\(\d+%\)/);
    expect(token(isl, '--isl-glass-stroke')).toMatch(/^rgba\(255, 255, 255, 0\.\d+\)$/);
  });

  it('glass falls back to a solid surface when blur is unsupported or transparency is reduced', () => {
    expect(indexCss).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\)[^@]*--isl-glass-bg: var\(--isl-card\)/);
    expect(indexCss).toMatch(/@media \(prefers-reduced-transparency: reduce\)[^@]*--isl-glass-filter: none/);
  });
});

describe('theme · rounded rectangles, not pills', () => {
  it('radius tokens are rectangle-ish', () => {
    const isl = tokenBlocks()[1];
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

  it('no raw stadium radius literal in shared styles (circles go through --isl-r-round, reference pills through --isl-r-capsule)', () => {
    const raw = rules().filter(r => /border-radius\s*:\s*(?:999px|9999px|99px|50vh|100vmax)/.test(r.body)).map(r => `${r.file} ${r.selector}`);
    expect(raw).toEqual([]);
  });

  it('--isl-r-capsule is used only by allowlisted reference pills', () => {
    const users = rules().filter(r => /var\(--isl-r-capsule/.test(r.body)).map(r => r.selector);
    expect(users.length).toBeGreaterThan(0);
    for (const selector of users) expect(selector).toMatch(REFERENCE_PILL);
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
