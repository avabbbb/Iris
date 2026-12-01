import React from 'react';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHome } from '../components/home/ProjectHome';
import { HOME_SELECTION_STORAGE_KEY, homeProjectKey } from '../components/home/homeModel';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

describe('home folder cards (Inspora interactive-folder-cards)', () => {
  beforeEach(() => {
    const t = '2026-12-01T01:00:00Z';
    const head = { ...createWorkflowProject('咖啡广告'), id: 'c1', groupId: 'c1', canvasOrder: 0, updatedAt: t };
    const c2 = { ...createWorkflowProject('竖版'), id: 'c2', groupId: 'c1', canvasOrder: 1, updatedAt: t };
    const c3 = { ...createWorkflowProject('夜景'), id: 'c3', groupId: 'c1', canvasOrder: 2, updatedAt: t };
    const solo = { ...createWorkflowProject('海报'), id: 's1', updatedAt: '2026-11-30T01:00:00Z' };
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, homeProjectKey('s1'));
    useWorkflowStore.setState({ projects: [head, c2, c3, solo], activeProjectId: 's1', hydrated: true });
  });
  afterEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); localStorage.removeItem(HOME_SELECTION_STORAGE_KEY); });

  const mount = () => act(() => { render(<ProjectHome language={'zho'} theme={'dark'} themeMode={'dark'} onSetThemeMode={vi.fn()} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });

  it('shows each project as one folder with its canvas count, and fans the canvases out when selected', () => {
    mount();
    const folders = screen.getAllByTestId('home-folder');
    expect(folders.map(folder => folder.getAttribute('aria-label'))).toEqual(['海报（1 张画布）', '咖啡广告（3 张画布）']);
    const coffee = folders[1].closest('.iris-home__folder-wrap')!;
    expect(coffee.querySelectorAll('.iris-home__fan-card')).toHaveLength(3);
    expect(coffee.getAttribute('data-open')).toBe('false');
    fireEvent.click(folders[1]);
    expect(coffee.getAttribute('data-open')).toBe('true');
    // 小 × 收起扇面，但不改变选中项。
    fireEvent.click(screen.getByTestId('home-fan-close'));
    expect(coffee.getAttribute('data-open')).toBe('false');
    expect(folders[1].getAttribute('aria-selected')).toBe('true');
  });

  it('opens the fan on hover as well', () => {
    mount();
    const wrap = screen.getAllByTestId('home-folder')[1].closest('.iris-home__folder-wrap')!;
    fireEvent.mouseEnter(wrap);
    expect(wrap.getAttribute('data-open')).toBe('true');
    fireEvent.mouseLeave(wrap);
    expect(wrap.getAttribute('data-open')).toBe('false');
  });

  it('springs in ~330ms via tokens, frosted front with solid fallbacks, and no motion when reduced', () => {
    const css = readFileSync('styles/projectHome.css', 'utf8');
    expect(css).toMatch(/\.iris-home__fan-card \{[^}]*transform var\(--spring-snappy-duration\) var\(--spring-snappy/);
    expect(css).toMatch(/\.iris-home__folder-front \{[^}]*backdrop-filter: var\(--glass-filter\)/);
    expect(css).toMatch(/prefers-reduced-transparency: reduce\)[^{]*\{\s*\.iris-home__folder-front \{ background: var\(--isl-card\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.iris-home__folder-front,\s*\.iris-home__folder-paper,\s*\.iris-home__fan-card \{ transition: none; \}/);
  });
});
