import React from 'react';
import { readFileSync } from 'node:fs';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHome } from '../components/home/ProjectHome';
import { HOME_SELECTION_STORAGE_KEY, homeProjectAssetCount, homeProjectKey, homeProjects } from '../components/home/homeModel';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';

const listSessions = vi.hoisted(() => vi.fn(async (projectId: string) => (
  projectId === 'p1' ? [{ id: 's1', title: 'a', updatedAt: '' }, { id: 's2', title: 'b', updatedAt: '' }]
    : projectId === 'p1-c2' ? [{ id: 's3', title: 'c', updatedAt: '' }] : []
)));
vi.mock('../services/browserAgentKernel', () => ({ listBrowserAgentSessions: listSessions }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));
vi.mock('../components/workflow/media', async importOriginal => ({
  ...(await importOriginal<typeof import('../components/workflow/media')>()),
  useWorkflowMediaUrl: (storageKey?: string) => ({ url: storageKey ? `blob:${storageKey}` : undefined }),
}));

const node = (id: string, type: string, metadata: Record<string, unknown>) => ({ id, type, title: id, position: { x: 0, y: 0 }, width: 10, height: 10, isVisible: true, isLocked: false, metadata });

describe('home preview info cards (Inspora japan-trip-ui)', () => {
  beforeEach(() => {
    const head = { ...createWorkflowProject('示例 · 项目'), id: 'p1', groupId: 'p1', canvasOrder: 0, nodes: [node('i1', 'image', { storageKey: 'k1' }), node('t1', 'text', { prompt: 'x' }), node('bad', 'image', { storageKey: 'k9', status: 'error' })], updatedAt: 'Tue 2026-12-01 10:00 AM HKT (UTC+08:00)' };
    const second = { ...createWorkflowProject('竖版'), id: 'p1-c2', groupId: 'p1', canvasOrder: 1, nodes: [node('v1', 'video', { storageKey: 'k2' }), node('a1', 'audio', { href: 'https://x/a.mp3' })], updatedAt: 'Tue 2026-12-01 11:00 AM HKT (UTC+08:00)' };
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, homeProjectKey('p1'));
    useWorkflowStore.setState({ projects: [head, second] as never, activeProjectId: 'p1', hydrated: true });
  });
  afterEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); localStorage.removeItem(HOME_SELECTION_STORAGE_KEY); listSessions.mockClear(); });

  it('shows canvases, assets, agent sessions over every canvas, and last edit; sessions hold a placeholder until read', async () => {
    const [project] = homeProjects(useWorkflowStore.getState().projects);
    expect(homeProjectAssetCount(project)).toBe(3);
    act(() => { render(<ProjectHome language={'zho'} theme={'dark'} themeMode={'dark'} onSetThemeMode={vi.fn()} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });
    const facts = screen.getByTestId('home-facts');
    const value = (key: string) => facts.querySelector(`[data-fact="${key}"] .iris-home__fact-value`)?.textContent;
    expect(value('canvases')).toBe('2');
    expect(value('assets')).toBe('3');
    expect(['—', '3']).toContain(value('sessions'));
    await waitFor(() => expect(value('sessions')).toBe('3'));
    expect(listSessions.mock.calls.map(call => call[0]).sort()).toEqual(['p1', 'p1-c2']);
    expect(within(facts).getByText('最近修改')).toBeTruthy();
    expect(facts.querySelectorAll('li')).toHaveLength(4);
  });

  it('reserves the row height, staggers the fade-in, respects reduced motion, adds no glass', () => {
    const css = readFileSync('styles/projectHome.css', 'utf8');
    const block = css.slice(css.indexOf('.iris-home__facts {'), css.indexOf('.iris-home__connector {'));
    expect(block).toMatch(/\.iris-home__facts \{[^}]*position: absolute;[^}]*height: 46px;/);
    expect(block).toMatch(/animation-delay: calc\(var\(--i, 0\) \* 60ms/);
    expect(block).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.iris-home__fact \{ animation: none; \}/);
    expect(block).not.toMatch(/backdrop-filter/);
    expect(block).not.toMatch(/999px|r-round/);
  });
});

describe('「新」 badge contrast (AA in both themes)', () => {
  const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = (h: string) => { const [r, g, b] = hex(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const index = readFileSync('styles/index.css', 'utf8');
  const lightBlock = index.slice(index.indexOf('--isl-mint: #19c8b9'), index.indexOf(":root[data-theme='dark'] {", index.indexOf('--isl-mint: #19c8b9')));
  const darkBlock = index.slice(index.indexOf(":root[data-theme='dark'] {", index.indexOf('--isl-mint: #19c8b9')));
  const token = (block: string, name: string) => block.match(new RegExp(`${name}: (#[0-9a-f]{6})`, 'i'))?.[1] as string;
  const lightInk = index.match(/--isl-ink: (#[0-9a-f]{6})/i)?.[1] as string;

  it('light: ink on mint; dark: on-accent on mint; both ≥ 4.5:1', () => {
    const css = readFileSync('styles/projectSidebar.css', 'utf8');
    expect(css).toMatch(/\.project-sidebar__badge \{[^}]*background: var\(--isl-mint\);[^}]*color: var\(--isl-ink\);/);
    expect(css).toMatch(/:root\[data-theme='dark'\] \.project-sidebar__badge \{ color: var\(--isl-on-accent\); \}/);
    expect(ratio(lightInk, token(lightBlock, '--isl-mint'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(token(darkBlock, '--isl-on-accent'), token(darkBlock, '--isl-mint'))).toBeGreaterThanOrEqual(4.5);
    // 旧写法（浅色白字压薄荷）确实不过 AA：
    expect(ratio(token(lightBlock, '--isl-on-accent'), token(lightBlock, '--isl-mint'))).toBeLessThan(4.5);
  });
});
