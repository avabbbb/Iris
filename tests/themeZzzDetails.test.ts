// Guard: ZZZ component details (zenless.tools first, ZZZ Studio second) live at the token / shared-primitive
// level in styles/zzz.css, keep the user's rounded-RECTANGLE rule (no pills), and respect reduced motion and
// reduced transparency. User decision 2026-12-01; DESIGN.md §17.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const zzz = () => stripComments(read('styles/zzz.css'));
const token = (css: string, name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
const rule = (css: string, selector: string) => {
  const at = css.indexOf(selector + ' {');
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};
const deg = (value?: string) => Number.parseFloat(value ?? 'NaN');

describe('ZZZ details · tokens and primitives', () => {
  it('is loaded by the app shell after the base styles', () => {
    const main = read('appMain.tsx');
    expect(main.indexOf("import './styles/zzz.css';")).toBeGreaterThan(main.indexOf("import './styles/index.css';"));
  });

  it('skew is slight (-6° to -8°) and thumbnails slant 8–10°', () => {
    const css = zzz();
    expect(deg(token(css, '--isl-skew'))).toBeGreaterThanOrEqual(-8);
    expect(deg(token(css, '--isl-skew'))).toBeLessThanOrEqual(-6);
    expect(deg(token(css, '--isl-slant'))).toBeGreaterThanOrEqual(8);
    expect(deg(token(css, '--isl-slant'))).toBeLessThanOrEqual(10);
    expect(rule(css, '.isl-num')).toMatch(/font-style: italic[\s\S]*transform: skewX\(var\(--isl-skew\)\)/);
    expect(rule(css, '.isl-slant')).toMatch(/skewX\(var\(--isl-slant-back\)\)/);
    expect(rule(css, '.isl-slant > *')).toMatch(/skewX\(var\(--isl-slant\)\)/);
  });

  it('has the eyebrow, mono, cut-corner, ring, chevron, switch and label/value primitives', () => {
    const css = zzz();
    expect(rule(css, '.isl-eyebrow')).toMatch(/text-transform: uppercase/);
    expect(rule(css, '.isl-eyebrow')).toMatch(/letter-spacing: var\(--isl-eyebrow-track\)/);
    expect(rule(css, '.isl-mono')).toMatch(/font-family: var\(--isl-mono\)/);
    expect(rule(css, '.isl-cut')).toMatch(/clip-path: polygon\(/);
    expect(rule(css, '.isl-ring')).toMatch(/border-radius: var\(--isl-r-round\)/);
    expect(rule(css, '.isl-ring')).toMatch(/width: 24px;[\s\S]*height: 24px/);
    expect(css).toMatch(/\.isl-crumbs > \* \+ \*::before,[\s\S]*?content: '›'/);
    expect(rule(css, '.isl-kv')).toMatch(/grid-template-columns: minmax\(0, 1fr\) auto/);
  });

  it('ON/OFF switch is a rounded-rect track and knob, never a pill', () => {
    const css = zzz();
    expect(rule(css, '.isl-switch')).toMatch(/border-radius: var\(--isl-r-xs\)/);
    expect(rule(css, '.isl-switch::after')).toMatch(/border-radius: 4px/);
    expect(rule(css, ".isl-switch[aria-checked='true']")).toMatch(/color: var\(--isl-on-accent\)/);
  });

  it('no pill radius anywhere in the ZZZ layer except the ring circle', () => {
    const css = zzz();
    const offenders = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
      .filter(m => /border-radius\s*:\s*(?:999|9999|50%|var\(--isl-r-round\)|var\(--isl-r-pill\))/.test(m[2]))
      .map(m => m[1].trim())
      .filter(sel => sel !== '.isl-ring');
    expect(offenders).toEqual([]);
  });

  it('sticker CTA: accent fill, black 2px outline, hard offset shadow, black label; used for the home main action and the chat page primary actions only', () => {
    const css = zzz();
    const sticker = rule(css, '.isl-sticker');
    expect(sticker).toMatch(/border: 2px solid var\(--isl-sticker-ink\)/);
    expect(sticker).toMatch(/background: var\(--isl-mint\)/);
    expect(sticker).toMatch(/box-shadow: 3px 3px 0 0 var\(--isl-sticker-offset\)/);
    expect(token(css, '--isl-sticker-ink')).toBe('#0a0a0b');
    const home = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(m => /box-shadow: 3px 3px 0 0 var\(--isl-sticker-offset\)/.test(m[2])).map(m => m[1].trim());
    expect(home).toEqual([
      '.isl-sticker',
      ":root[data-theme='dark'] .iris-home__primary.isl-go:not(:disabled),\n:root[data-theme='dark'] .iris-home__primary:not(:disabled)",
      ":root[data-theme='dark'] .chat-side__action.is-primary",
      ":root[data-theme='dark'] .agent-conversation .agent-composer .agent-composer__send:not(.agent-composer__send--stop):not(:disabled):hover",
    ]);
  });

  it('home slant hits canvas thumbnails only; project folder cards keep their layered folder shape', () => {
    const css = zzz();
    const slanted = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(m => /skewX\(var\(--isl-slant/.test(m[2]) && /iris-home__tile/.test(m[1]));
    expect(slanted.length).toBeGreaterThan(0);
    for (const m of slanted) for (const part of m[1].split(',')) if (/iris-home__tile(?!-)/.test(part)) expect(part.trim()).toMatch(/\.iris-home__tile:not\(\.iris-home__folder\)/);
  });

  it('halftone texture sits at 3–5% in dark and is off in light', () => {
    const css = zzz();
    const dark = rule(css, ":root[data-theme='dark']");
    expect(Number(token(dark, '--isl-halftone-opacity'))).toBeGreaterThanOrEqual(0.03);
    expect(Number(token(dark, '--isl-halftone-opacity'))).toBeLessThanOrEqual(0.05);
    expect(Number(token(rule(css, ':root'), '--isl-halftone-opacity'))).toBe(0);
  });

  it('motion is mechanical: 2–3px lift, 1px press, underline slide, no overshoot easing', () => {
    const css = zzz();
    expect(token(css, '--isl-lift')).toMatch(/^-(2|3)px$/);
    expect(rule(css, '.isl-mech:active:not(:disabled)')).toMatch(/translateY\(1px\)/);
    expect(rule(css, '.isl-mech::after')).toMatch(/transform: scaleX\(0\)/);
    const ease = token(css, '--isl-mech-ease')!;
    const nums = ease.match(/cubic-bezier\(([^)]+)\)/)![1].split(',').map(Number);
    expect(nums[1]).toBeGreaterThanOrEqual(0); expect(nums[1]).toBeLessThanOrEqual(1);
    expect(nums[3]).toBeGreaterThanOrEqual(0); expect(nums[3]).toBeLessThanOrEqual(1);
  });

  it('respects reduced motion and reduced transparency', () => {
    const css = zzz();
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.isl-mech:hover:not\(:disabled\)[\s\S]*transform: none/);
    expect(css).toMatch(/@media \(prefers-reduced-transparency: reduce\)[^@]*--isl-halftone-opacity: 0/);
  });

  it('body text stays upright: italic only on numerals, badges, eyebrows-free labels and primaries', () => {
    const css = zzz();
    const italic = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(m => /font-style: italic/.test(m[2])).map(m => m[1].trim());
    for (const sel of italic) expect(sel, sel).toMatch(/isl-num|isl-sticker|isl-switch|isl-go|__primary|is-primary|__count|__badge|tile-glyph/);
    expect(css).not.toMatch(/(?:^|[\s,}])(?:body|html|#root|p|\.isl-shell)\s*\{[^}]*font-style: italic/);
  });
});
