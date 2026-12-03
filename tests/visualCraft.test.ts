// Guard: the 2026-12-03 craft language (DESIGN.md §17). The ZZZ surface traits the user rejected — cut corners,
// skew, hard offset "sticker" shadows, halftone textures, italic heavy labels, one mechanical cubic-bezier — must not
// come back on main surfaces. Tokens: concentric radii, three material layers, 4-pt rhythm, purposeful motion.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const craft = () => strip(read('styles/craft.css'));
const token = (css: string, name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
const px = (v?: string) => Number.parseFloat(v ?? 'NaN');
// Files that style shipped main surfaces (Cut / storyboard are unmounted and keep their own palette).
const mainSurfaceCss = () => readdirSync(resolve(root, 'styles'))
  .filter(f => f.endsWith('.css') && !['cut.css', 'irisStoryboard.css'].includes(f))
  .map(f => [f, strip(read('styles/' + f))] as const);

describe('visual craft · tokens', () => {
  it('craft.css is loaded after the base styles and the ZZZ layer is gone', () => {
    const main = read('appMain.tsx');
    expect(main.indexOf("import './styles/craft.css';")).toBeGreaterThan(main.indexOf("import './styles/index.css';"));
    expect(main).not.toContain('zzz.css');
  });

  it('radius scale is a rounded-rectangle ladder (no pills) that nests: each step ≥ previous + 4px', () => {
    const steps = ['--craft-r-xs', '--craft-r-sm', '--craft-r-md', '--craft-r-lg', '--craft-r-xl'].map(n => px(token(craft(), n)));
    expect(steps).toEqual([6, 10, 14, 20, 28]);
    for (let i = 1; i < steps.length; i += 1) expect(steps[i] - steps[i - 1]).toBeGreaterThanOrEqual(4);
  });

  it('spacing is a 4-pt rhythm and the type scale has one display size', () => {
    for (let i = 1; i <= 8; i += 1) expect(px(token(craft(), `--craft-s-${i}`)) % 4).toBe(0);
    expect(px(token(craft(), '--craft-t-body'))).toBeGreaterThanOrEqual(13);
    expect(px(token(craft(), '--craft-t-display'))).toBeGreaterThanOrEqual(2 * px(token(craft(), '--craft-t-body')));
  });

  it('three material layers exist and fall back to solid fills for reduced transparency', () => {
    const css = craft();
    for (const n of ['--craft-content', '--craft-tools-bg', '--craft-float-bg', '--craft-tools-shadow', '--craft-float-shadow']) expect(token(css, n), n).toBeTruthy();
    expect(css).toMatch(/@media \(prefers-reduced-transparency: reduce\)[\s\S]*--craft-blur: none/);
  });

  it('motion: short ease-out for UI, springs reserved for spatial moves, all zeroed for reduced motion', () => {
    const css = craft();
    expect(px(token(css, '--craft-d-1'))).toBeLessThanOrEqual(150);
    expect(px(token(css, '--craft-d-3'))).toBeLessThanOrEqual(360);
    expect(token(css, '--craft-spring')).toMatch(/--spring-smooth/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*--craft-d-3: 0ms/);
  });
});

describe('visual craft · rejected ZZZ traits stay out of main surfaces', () => {
  const offenders = (test: (selector: string, body: string) => boolean) => mainSurfaceCss()
    .flatMap(([file, css]) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => test(m[1], m[2])).map(m => `${file}: ${m[1].trim().slice(0, 80)}`));

  it('no clip-path cut corners, no skewed UI, no halftone token', () => {
    expect(offenders((_, body) => /clip-path:\s*polygon\(/.test(body))).toEqual([]);
    expect(offenders((sel, body) => /--isl-(?:skew|slant|cut|halftone)/.test(sel + body))).toEqual([]);
    // skew is allowed only inside illustrative folder art
    expect(offenders((sel, body) => /skewX\(/.test(body) && !/folder|drop-card|flv-primary-action/.test(sel))).toEqual([]);
  });

  it('no hard offset "sticker" shadows (x/y offset with zero blur)', () => {
    expect(offenders((_, body) => /box-shadow:[^;]*\b[1-9]px [1-9]px 0 0/.test(body))).toEqual([]);
  });

  it('no italic heavy UI labels; the shared primary action is 600, not 800', () => {
    expect(offenders((sel, body) => /font-style:\s*italic/.test(body) && !/thinking|quote|blockquote|\bem\b|placeholder/.test(sel))).toEqual([]);
    const go = strip(read('styles/index.css')).match(/\n\.isl-go \{([^}]*)\}/)![1];
    expect(go).toMatch(/font-weight: 600/);
  });

  it('project home is content-first: big focal cover, no dashed frame, concentric composer', () => {
    const home = strip(read('styles/projectHome.css'));
    expect(home).toMatch(/\.iris-home__card \{[^}]*aspect-ratio: 16 \/ 9;[^}]*border-radius: var\(--craft-r-lg\)/);
    // focal ≥ 5× the recent tiles (820 vs 148 at 1440): scale contrast, not a row of equal cards
    expect(home).toMatch(/--home-col: clamp\(280px, min\(820px/);
    expect(home).not.toMatch(/dashed|is-drop::before/);
    expect(home).toMatch(/\.iris-home__primary \{[^}]*border-radius: calc\(var\(--craft-r-lg\) - 8px\)/);
    expect(home).toMatch(/\.iris-home__attach \{[^}]*border-radius: calc\(var\(--craft-r-lg\) - 8px\)/);
    const tsx = read('components/home/ProjectHome.tsx');
    expect(tsx).not.toMatch(/iris-home__connector|←\s*\/\s*→ 切换 · 回车打开'\)\)/);
  });
});
