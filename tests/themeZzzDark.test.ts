// Guard: dark is the default theme, in a ZZZ (zenless.tools-first, ZZZ Studio second) dark language built on
// Iris's black + green — user decision 2026-12-01 ("暗色为主，zzz tools 为主"). Light Apple glass stays the
// alternative; a saved preference still wins. See docs/design/DESIGN.md §1 / §2 / §4 / §17.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const indexCss = stripComments(read('styles/index.css'));

/** Every `:root[data-theme='dark'] {` block (app-level vars first, then --isl-* tokens). */
const darkBlocks = () => {
  const out: string[] = [];
  let at = indexCss.indexOf(":root[data-theme='dark'] {");
  while (at >= 0) {
    out.push(indexCss.slice(at, indexCss.indexOf('}', at) + 1));
    at = indexCss.indexOf(":root[data-theme='dark'] {", at + 1);
  }
  return out;
};
const token = (css: string, name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
const islDark = () => darkBlocks().find(css => css.includes('--isl-surface:'))!;
const appDark = () => darkBlocks()[0];

function luminance(hex: string) {
  const c = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe('theme · dark is the default', () => {
  afterEach(() => { localStorage.clear(); vi.resetModules(); });

  it('a first load with no saved preference is dark', async () => {
    localStorage.clear();
    vi.resetModules();
    const { useWorkspaceStore, DEFAULT_THEME_MODE } = await import('../stores/useWorkspaceStore');
    expect(DEFAULT_THEME_MODE).toBe('dark');
    expect(useWorkspaceStore.getState().themeMode).toBe('dark');
  });

  it('a saved preference still wins (legacy key and current store)', async () => {
    localStorage.setItem('themeMode.v1', 'light');
    vi.resetModules();
    const legacy = await import('../stores/useWorkspaceStore');
    expect(legacy.useWorkspaceStore.getState().themeMode).toBe('light');

    localStorage.clear();
    localStorage.setItem('iris-workspace', JSON.stringify({ state: { activeView: 'workflow', canvasView: 'spatial', themeMode: 'light', language: 'zho' }, version: 5 }));
    vi.resetModules();
    const saved = await import('../stores/useWorkspaceStore');
    await saved.useWorkspaceStore.persist.rehydrate();
    expect(saved.useWorkspaceStore.getState().themeMode).toBe('light');
  });

  it('migration keeps an explicit light/dark and maps the old implicit system default to dark', async () => {
    const { useWorkspaceStore } = await import('../stores/useWorkspaceStore');
    const migrate = useWorkspaceStore.persist.getOptions().migrate!;
    const run = (themeMode: unknown, version: number) => (migrate({ themeMode, canvasView: 'spatial' }, version) as { themeMode: string }).themeMode;
    expect(run('light', 4)).toBe('light');
    expect(run('dark', 4)).toBe('dark');
    expect(run('system', 4)).toBe('dark');
    expect(run(undefined, 4)).toBe('dark');
    expect(run('system', 5)).toBe('system');
  });

  it('the HTML shell paints dark before React mounts', () => {
    expect(read('index.html')).toMatch(/<html[^>]*data-theme="dark"/);
  });
});

describe('theme · ZZZ dark palette and mint-green accent', () => {
  it('layers: page #0a0a0b, surface #141518, raised #1c1e22, charcoal card gradient, white hairlines', () => {
    const app = appDark(); const isl = islDark();
    expect(token(app, '--app-bg')).toBe('#0a0a0b');
    expect(token(app, '--canvas-bg')).toBe('#0a0a0b');
    expect(token(isl, '--isl-surface')).toBe('#141518');
    expect(token(isl, '--isl-raised')).toBe('#1c1e22');
    expect(token(isl, '--isl-surface-2')).toBe('#1c1e22');
    expect(token(isl, '--isl-card')).toBe('#1a1c20');
    expect(token(isl, '--isl-card-grad')).toBe('linear-gradient(180deg, #1a1c20 0%, #141518 100%)');
    expect(token(isl, '--isl-border')).toMatch(/^rgba\(255, 255, 255, 0\.(08|09|1|10)\)$/);
    expect(token(isl, '--isl-ink')).toBe('#f2f3f5');
    expect(token(isl, '--isl-ink-soft')).toBe('#a8adb8');
  });

  it('accent is the Iris mint-green #3ad9c9 (lime reverted) with a darker hover/pressed variant', () => {
    const isl = islDark();
    expect(token(isl, '--isl-mint')).toBe('#3ad9c9');
    expect(token(isl, '--isl-mint-deep')).toBe('#1fb8a9');
    expect(token(appDark(), '--primary-bg')).toBe('#3ad9c9');
    expect(token(appDark(), '--accent-bg')).toBe('rgba(58, 217, 201, 0.16)');
    expect(read('App.tsx')).toMatch(/dark: \{\s*appBackground: '#0a0a0b'[\s\S]*?buttonBgColor: '#3ad9c9'/);
  });

  it('no lime (#c6f432 / rgba(198, 244, 50)) is left in shipped styles or the extension', () => {
    const files = ['styles/index.css', 'styles/zzz.css', 'styles/projectHome.css', 'styles/workflow.css',
      'extension/popup/popup.css', 'extension/background/service-worker.js'];
    for (const f of files) expect(read(f), f).not.toMatch(/c6f432|a6d11e|198,\s*244,\s*50/i);
  });

  it('text and accents pass WCAG AA on the dark layers', () => {
    const isl = islDark();
    const bg = ['#0a0a0b', token(isl, '--isl-surface')!, token(isl, '--isl-card')!, token(isl, '--isl-raised')!];
    for (const b of bg) {
      expect(contrast(token(isl, '--isl-ink')!, b), `ink on ${b}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(isl, '--isl-ink-soft')!, b), `ink-soft on ${b}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(isl, '--isl-mint-deep')!, b), `mint-deep on ${b}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('primary actions put a BLACK label on the accent fill', () => {
    const isl = islDark();
    expect(token(isl, '--isl-on-accent')).toBe('#0a0a0b');
    expect(token(appDark(), '--primary-text')).toBe('#0a0a0b');
    for (const fill of ['--isl-mint', '--isl-mint-deep']) expect(contrast('#0a0a0b', token(isl, fill)!)).toBeGreaterThanOrEqual(7);
    const go = indexCss.slice(indexCss.indexOf('.isl-go {'), indexCss.indexOf('}', indexCss.indexOf('.isl-go {')));
    expect(go).toMatch(/background: var\(--isl-mint\)/);
    expect(go).toMatch(/color: var\(--isl-on-accent\)/);
    const send = stripComments(read('styles/agentComposer.css'));
    const at = send.indexOf('.agent-composer .agent-composer__send {');
    expect(send.slice(at, send.indexOf('}', at))).toMatch(/color: var\(--isl-on-accent, #fff\) !important/);
  });

  it('no accent fill in shared styles hard-codes a white label', () => {
    const offenders: string[] = [];
    for (const file of ['styles/index.css', 'styles/workflow.css', 'styles/generation.css', 'styles/agentComposer.css']) {
      const css = stripComments(read(file));
      for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        const body = m[2];
        const fill = body.match(/background(?:-color)?\s*:\s*var\(--(?:isl-mint|isl-mint-deep|wf-accent)[,)][^;]*;/);
        if (fill && /(?:^|;)\s*color\s*:\s*(?:#fff\b|#ffffff\b|white\b)/.test(body)) offenders.push(`${file} ${m[1].trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
