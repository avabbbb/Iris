import React from 'react';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHome } from '../components/home/ProjectHome';
import { HOME_SELECTION_STORAGE_KEY, homeProjectKey } from '../components/home/homeModel';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

// 2026-12-03 content-first: the recent row shows real covers at 148×92 with full titles below,
// multi-canvas projects stack paper edges behind the cover and fan their canvases out on hover.
describe('home recent-work tiles', () => {
  beforeEach(() => {
    const t = 'Tue 2026-12-01 9:00 AM HKT (UTC+08:00)';
    const head = { ...createWorkflowProject('咖啡广告'), id: 'c1', groupId: 'c1', canvasOrder: 0, updatedAt: t };
    const c2 = { ...createWorkflowProject('竖版'), id: 'c2', groupId: 'c1', canvasOrder: 1, updatedAt: t };
    const c3 = { ...createWorkflowProject('夜景'), id: 'c3', groupId: 'c1', canvasOrder: 2, updatedAt: t };
    const solo = { ...createWorkflowProject('海报'), id: 's1', updatedAt: 'Mon 2026-11-30 9:00 AM HKT (UTC+08:00)' };
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, homeProjectKey('s1'));
    useWorkflowStore.setState({ projects: [head, c2, c3, solo], activeProjectId: 's1', hydrated: true });
  });
  afterEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); localStorage.removeItem(HOME_SELECTION_STORAGE_KEY); });

  const mount = () => act(() => { render(<ProjectHome language={'zho'} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });

  it('one tile per project, newest next to + (time flows right), full title visible with the canvas count as a caption', () => {
    mount();
    const folders = screen.getAllByTestId('home-folder');
    expect(folders.map(folder => folder.getAttribute('aria-label'))).toEqual(['海报（1 张画布）', '咖啡广告（3 张画布）']);
    expect(folders[1].textContent).toContain('咖啡广告');
    expect(folders[1].textContent).toContain('3 张画布');
    expect(folders[0].closest('.iris-home__folder-wrap')!.getAttribute('data-stack')).toBe('false');
    expect(folders[1].closest('.iris-home__folder-wrap')!.getAttribute('data-stack')).toBe('true');
  });

  it('fans the canvases out on hover (multi-canvas only); selecting does not', () => {
    mount();
    const coffee = screen.getAllByTestId('home-folder')[1];
    const wrap = coffee.closest('.iris-home__folder-wrap')!;
    fireEvent.click(coffee);
    expect(coffee.getAttribute('aria-selected')).toBe('true');
    expect(wrap.getAttribute('data-open')).toBe('false');
    fireEvent.mouseEnter(wrap);
    expect(wrap.getAttribute('data-open')).toBe('true');
    expect(wrap.querySelectorAll('.iris-home__fan-card')).toHaveLength(3);
    fireEvent.mouseLeave(wrap);
    expect(wrap.getAttribute('data-open')).toBe('false');
    const solo = screen.getAllByTestId('home-folder')[0].closest('.iris-home__folder-wrap')!;
    fireEvent.mouseEnter(solo);
    expect(solo.getAttribute('data-open')).toBe('false');
  });

  it('springs via tokens; the selected tile is TapNow\'s white ring scaled 1.22 (measured frame by frame), reduced motion has no fan or lift', () => {
    const css = readFileSync('styles/projectHome.css', 'utf8');
    expect(css).toMatch(/\.iris-home__fan-card \{[^}]*animation: iris-home-fan-in var\(--spring-snappy-duration, 330ms\) var\(--spring-snappy/);
    const all = [...css.matchAll(/\n\.iris-home__tile\.is-selected \.iris-home__tile-thumb \{([^}]*)\}/g)];
    const selected = all.at(-1)![1];
    expect(selected).toMatch(/transform: scale\(1\.22\)/);
    expect(selected).toMatch(/0 0 0 1\.5px #f2f3f5/);
    expect(css).toMatch(/\.iris-home__tile-thumb \{[^}]*width: 148px;[^}]*height: 92px;[^}]*border-radius: var\(--craft-r-md\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.iris-home__fan-card \{ animation: none; \}\s*\.iris-home__tile-thumb \{ transition: none; \}/);
  });
});
