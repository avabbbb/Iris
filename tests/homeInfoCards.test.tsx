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
    act(() => { render(<ProjectHome language={'zho'} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });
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

  it('is one plain text row beside the title (no per-fact boxes, no scrim), staggers the fade-in, respects reduced motion, adds no glass', () => {
    const css = readFileSync('styles/projectHome.css', 'utf8');
    const block = css.slice(css.indexOf('.iris-home__facts {'), css.indexOf('/* 唯一的动作'));
    // 2026-12-03 content-first: facts left the image — they read as type next to the title, the cover stays clean.
    expect(block).toMatch(/\.iris-home__facts \{[^}]*display: flex;[^}]*list-style: none;/);
    expect(block).not.toMatch(/\.iris-home__facts \{[^}]*(?:position: absolute|background)/);
    expect(block).not.toMatch(/\.iris-home__fact \{[^}]*(?:border:|border-radius|box-shadow)/);
    expect(block).toMatch(/animation-delay: calc\(var\(--i, 0\) \* 50ms/);
    expect(block).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.iris-home__fact \{ animation: none; \}/);
    expect(block).not.toMatch(/backdrop-filter/);
    expect(block).not.toMatch(/999px|r-round/);
  });
});

describe('「新」 badge contrast (dark only, AA)', () => {
  const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = (h: string) => { const [r, g, b] = hex(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const index = readFileSync('styles/index.css', 'utf8');
  const token = (name: string) => index.match(new RegExp(`${name}: (#[0-9a-f]{6})`, 'i'))?.[1] as string;

  it('black on-accent label on the mint fill, ≥ 4.5:1, with no light-theme override left', () => {
    const css = readFileSync('styles/projectSidebar.css', 'utf8');
    // 2026-12-19：「新」徽标换成状态列的薄荷点；仍压 on-accent 的只剩「需要你」橙圆里的三个小点。
    expect(css).toMatch(/\.project-sidebar__status\[data-status='approval'\] i \{[^}]*background: var\(--isl-on-accent\);/);
    expect(css).not.toMatch(/data-theme/);
    expect(token('--isl-on-accent')).toBe('#0a0a0b');
    expect(ratio(token('--isl-on-accent'), token('--isl-mint'))).toBeGreaterThanOrEqual(4.5);
  });
});
