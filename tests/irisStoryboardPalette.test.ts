// 故事版（Cut 页）色板守卫：只用 DESIGN.md 的 --isl-* / 玻璃 token，不再出现蓝 / 靛蓝原始色值，
// 也不再画自定义渐变底（2026-12-01 用户要求与 Iris 的暖纸 + 薄荷外观一致）。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
// var(--token, fallback) 里的回退值不算原始色值：先把 var() 整体去掉（可能嵌套，重复几次）。
const stripVars = (css: string) => { let out = css; for (let i = 0; i < 4; i += 1) out = out.replace(/var\([^()]*\)/g, 'VAR'); return out; };

function rgbOf(literal: string): [number, number, number] | null {
  const hex = literal.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1].slice(0, 6);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
  }
  const fn = literal.match(/^rgba?\(\s*(\d+)\s*,?\s*(\d+)\s*,?\s*(\d+)/i);
  return fn ? [Number(fn[1]), Number(fn[2]), Number(fn[3])] : null;
}

/** 色相落在青蓝 → 靛蓝 → 蓝紫（190°–290°）且不是近中性灰的颜色。 */
function isBlueish([r, g, b]: [number, number, number]) {
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  if (max - min < 6) return false;
  let hue: number;
  if (max === r) hue = ((g - b) / (max - min)) % 6;
  else if (max === g) hue = (b - r) / (max - min) + 2;
  else hue = (r - g) / (max - min) + 4;
  hue = (hue * 60 + 360) % 360;
  return hue >= 190 && hue <= 290;
}

function blueLiterals(css: string) {
  const body = stripVars(stripComments(css));
  return [...body.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)].map(m => m[0]).filter(lit => { const rgb = rgbOf(lit); return rgb ? isBlueish(rgb) : false; });
}

const rule = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at) + 1);
};

describe('storyboard palette', () => {
  it('the detector itself flags blue / indigo and passes warm paper / mint', () => {
    expect(blueLiterals('a { color: #e8ecfa; b: #282c58; c: rgba(29, 35, 64, .1); }')).toHaveLength(3);
    expect(blueLiterals('a { color: #f1ede3; b: #19c8b9; c: rgba(31, 29, 26, .1); d: var(--x, #4f5bd5); }')).toEqual([]);
  });

  it('irisStoryboard.css has no raw blue / indigo colours outside var()', () => {
    expect(blueLiterals(read('styles/irisStoryboard.css'))).toEqual([]);
  });

  it('the Cut page wrapper has no raw blue / indigo colours', () => {
    expect(blueLiterals(rule(read('styles/cut.css'), '.cut-page'))).toEqual([]);
  });

  it('the storyboard backdrop is a token surface, not a custom gradient', () => {
    const css = stripComments(read('styles/irisStoryboard.css'));
    expect(rule(css, '.iris-page__backdrop')).not.toMatch(/gradient/);
    expect(rule(css, '.iris-page__bloom')).not.toMatch(/gradient/);
    expect(css).not.toMatch(/--iris-bg-(top|bottom)\s*:\s*#/);
  });
});
