// Guard: Iris is DARK ONLY, like TapNow — user decision 2026-12-01 ("纯黑 / 暗色，没有浅色主题").
// No theme toggle anywhere (top bar, home sidebar, settings), no light / system choice in the store, no light
// token block or light-scoped CSS, and every saved light / system value migrates to dark.
// See docs/design/DESIGN.md §2 and docs/blog/2026-12-01-dark-only.md.
import React from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { ProjectHome } from '../components/home/ProjectHome';
import { StudioTopMenu, type StudioMenuModel } from '../components/studio/StudioTopMenu';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));
vi.mock('../services/browserAgentKernel', () => ({ listBrowserAgentSessions: vi.fn(async () => []) }));

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const styleFiles = () => readdirSync(resolve(root, 'styles')).filter(name => name.endsWith('.css')).map(name => `styles/${name}`);
const THEME_CONTROL = /主题|浅色|深色|跟随系统|theme|light|dark|system/i;

const menuModel: StudioMenuModel = {
  mode: 'workflow',
  title: 'P',
  language: 'zho',
  status: { tone: 'ready', label: '就绪', detail: 'ok' },
  actions: { changeMode: vi.fn(), toggleLanguage: vi.fn(), openSettings: vi.fn() },
};

describe('dark only · no theme toggle is rendered', () => {
  it('the top bar has no theme button or theme menu', () => {
    render(<MemoryRouter><StudioTopMenu model={menuModel} /></MemoryRouter>);
    const labels = screen.getAllByRole('button').map(b => `${b.getAttribute('aria-label') ?? ''} ${b.getAttribute('title') ?? ''}`);
    expect(labels.filter(label => THEME_CONTROL.test(label))).toEqual([]);
    expect(screen.queryByRole('menuitemradio')).toBeNull();
  });

  it('the home sidebar has no sun / moon toggle', () => {
    act(() => { render(<ProjectHome language={'zho'} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });
    const labels = screen.getAllByRole('button').map(b => `${b.getAttribute('aria-label') ?? ''} ${b.getAttribute('title') ?? ''}`);
    expect(labels.filter(label => THEME_CONTROL.test(label))).toEqual([]);
  });

  it('settings copy no longer points to a theme switch', () => {
    const t = read('utils/translations.ts');
    expect(t).not.toMatch(/主题与语言可在顶栏切换|Change theme and language from the top bar/);
  });

  it('no component offers a light / system theme choice (top bar, home, settings, App)', () => {
    for (const file of ['components/studio/StudioTopMenu.tsx', 'components/home/ProjectHome.tsx', 'components/SettingsPanel.tsx', 'App.tsx']) {
      const src = read(file);
      expect(src, file).not.toMatch(/setThemeMode|onSetThemeMode|themeMode === 'light'|themeMode === 'system'|'system' as ThemeMode/);
      expect(src, file).not.toMatch(/prefers-color-scheme/);
    }
  });
});

describe('dark only · store', () => {
  afterEach(() => { localStorage.clear(); vi.resetModules(); });

  it('has no light / system option and no setter', async () => {
    const { useWorkspaceStore, DEFAULT_THEME_MODE } = await import('../stores/useWorkspaceStore');
    const state = useWorkspaceStore.getState() as unknown as Record<string, unknown>;
    expect(DEFAULT_THEME_MODE).toBe('dark');
    expect(state.themeMode).toBe('dark');
    expect('setThemeMode' in state).toBe(false);
    expect(read('types/index.ts')).toMatch(/export type ThemeMode = 'dark';/);
    expect(read('hooks/useResolvedTheme.ts')).not.toMatch(/'light'|matchMedia/);
  });

  it('migrates saved light / system to dark, idempotently, and bumps the version', async () => {
    const { useWorkspaceStore } = await import('../stores/useWorkspaceStore');
    const options = useWorkspaceStore.persist.getOptions();
    expect(options.version).toBe(6);
    const migrate = options.migrate!;
    for (const version of [1, 4, 5]) {
      for (const themeMode of ['light', 'system', 'dark', undefined]) {
        const once = migrate({ themeMode, canvasView: 'spatial', activeView: 'workflow', language: 'en' }, version) as Record<string, unknown>;
        expect(once.themeMode, `${String(themeMode)}@v${version}`).toBe('dark');
        expect(migrate(once, 6)).toEqual(once);
      }
    }
  });

  it('a same-version save carrying light still loads dark', async () => {
    localStorage.setItem('iris-workspace', JSON.stringify({ state: { activeView: 'workflow', canvasView: 'spatial', themeMode: 'light', language: 'zho' }, version: 6 }));
    vi.resetModules();
    const { useWorkspaceStore } = await import('../stores/useWorkspaceStore');
    await useWorkspaceStore.persist.rehydrate();
    expect(useWorkspaceStore.getState().themeMode).toBe('dark');
  });
});

describe('dark only · CSS and HTML', () => {
  it('no light token block, light-scoped rule or prefers-color-scheme rule remains in shipped styles', () => {
    for (const file of styleFiles()) {
      const css = stripComments(read(file));
      expect(css, file).not.toMatch(/\[data-theme\s*=\s*['"]?light/);
      expect(css, file).not.toMatch(/:not\(\[data-theme/);
      expect(css, file).not.toMatch(/prefers-color-scheme/);
      expect(css, file).not.toMatch(/color-scheme:\s*light/);
      // Tokens live in plain `:root` blocks; no theme-scoped token block is left to fall back from.
      expect(css, file).not.toMatch(/(^|\})\s*:root\[data-theme=['"]dark['"]\]\s*\{/);
    }
  });

  it('index.html is dark before React mounts and offers no light', () => {
    const html = read('index.html');
    expect(html).toMatch(/<html[^>]*data-theme="dark"/);
    expect(html).toMatch(/<meta name="color-scheme" content="dark"/);
    expect(html).not.toMatch(/light/);
  });

  it('App paints only the dark palette', () => {
    const app = read('App.tsx');
    expect(app).not.toMatch(/light: \{|#f5f5f7|systemTheme/);
    expect(app).toMatch(/dark: \{\s*appBackground: '#0a0a0b'/);
  });

  it('no Tailwind dark: variant (it follows the OS, which may be light)', () => {
    const files = ['components/SettingsPanel.tsx', 'components/settings/ChannelList.tsx', 'components/settings/DeepSeekExtensionsSection.tsx', 'components/settings/LocalStorageTab.tsx', 'components/settings/WebDavSettingsTab.tsx'];
    for (const file of files) expect(read(file), file).not.toMatch(/\bdark:[a-z]/);
  });
});
