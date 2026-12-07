// Guard (2026-12-08, user「我的这个设置这个颜色没有统一」): Settings and the other overlays sit on the neutral grey set
// (TapNow card #1c1c1c, edge #252525, canvas ground #0e0e0e), not the blue-tinted --isl-* / --craft-content sheets.
// One surface: the wells inside the dialog resolve to the same card as the dialog. Muted text keeps AA on it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const craft = strip(read('styles/craft.css'));

const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a: number[], b: number[], p: number) => a.map((v, i) => Math.round(v * p + b[i] * (1 - p)));
/** A colour is bluish when blue leads red by more than a couple of steps (#1a1c20, #16171b, #a8adb8, #737884). */
const bluish = ([r, , b]: number[]) => b - r > 2;

const token = (name: string) => {
  const m = craft.match(new RegExp(`${name}:\\s*([^;]+);`));
  expect(m, name).toBeTruthy();
  return m![1].trim();
};

const scope = (() => {
  const m = craft.match(/:is\(([^)]*\.settings-dialog[^)]*)\)\s*\{([^}]*)\}/);
  expect(m, 'neutral overlay scope in craft.css').toBeTruthy();
  return { selectors: m![1], body: m![2] };
})();

describe('settings · neutral surface tokens', () => {
  it('the neutral set is the TapNow greys, none of them bluish', () => {
    const card = hex(token('--craft-neutral-card'));
    const edge = hex(token('--craft-neutral-border'));
    expect(card).toEqual(hex('#1c1c1c'));
    expect(edge).toEqual(hex('#252525'));
    expect(token('--craft-neutral-ground')).toContain('--canvas-bg');
    for (const c of [card, edge]) expect(bluish(c)).toBe(false);
  });

  it('Settings, its key drawer / model picker, Connections, Assets & Skill Hub, confirm and asset modal opt in', () => {
    for (const sel of ['.settings-dialog', '.settings-key-dialog', '.settings-channel-picker', '.conn-page', '.studio-hub', '.skill-hub', '.iris-confirm', '.adaptive-modal']) {
      expect(scope.selectors, sel).toContain(sel);
    }
    expect(read('components/settings/ChannelModelPicker.tsx')).toContain('settings-channel-picker');
  });

  it('inside the scope every surface / edge / muted-ink token resolves to the neutral set (no bluish hex)', () => {
    for (const name of ['--isl-card', '--isl-surface', '--isl-surface-2', '--isl-surface-sunk', '--isl-ink-soft', '--isl-ink-ghost', '--isl-border', '--craft-content', '--craft-content-raised', '--craft-float-bg', '--flv-frost-fill']) {
      const m = scope.body.match(new RegExp(`${name}:\\s*([^;]+);`));
      expect(m, name).toBeTruthy();
      expect(m![1], name).toMatch(/var\(--craft-neutral-/);
    }
    for (const h of scope.body.match(/#[0-9a-f]{6}\b/gi) || []) expect(bluish(hex(h)), h).toBe(false);
  });

  it('one surface: the dialog sheet and the wells inside it are the same card', () => {
    expect(scope.body).toMatch(/--isl-card:\s*var\(--craft-neutral-card\)/);
    expect(scope.body).toMatch(/--craft-content-raised:\s*var\(--craft-neutral-card\)/);
  });

  it('muted text keeps AA (≥ 4.5:1) on the neutral card and well', () => {
    const ink = hex('#f2f3f5'); // --isl-ink
    const card = hex(token('--craft-neutral-card'));
    const ground = hex('#0e0e0e');
    const well = mix(card, ground, Number(token('--craft-neutral-well').match(/(\d+)%/)![1]) / 100);
    for (const name of ['--craft-neutral-ink-soft', '--craft-neutral-ink-ghost']) {
      const pct = Number(token(name).match(/(\d+)%/)![1]) / 100;
      const text = mix(ink, card, pct);
      expect(bluish(text), name).toBe(false);
      expect(contrast(text, card), `${name} on card`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, well), `${name} on well`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the mint accents stay mint (tab underline, primary action)', () => {
    expect(read('styles/settings.css')).toMatch(/background:\s*var\(--isl-mint\)/);
    expect(read('styles/connections.css')).toMatch(/\.conn-row__action\[data-tone='primary'\]\s*\{\s*background:\s*var\(--isl-mint\)/);
    expect(scope.body).not.toMatch(/--isl-mint/);
  });
});
