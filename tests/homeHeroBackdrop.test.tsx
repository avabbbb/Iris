import React from 'react';
import { readFileSync, existsSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHome } from '../components/home/ProjectHome';
import { HOME_SELECTION_STORAGE_KEY, homeProjectKey } from '../components/home/homeModel';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));
vi.mock('../components/workflow/media', async importOriginal => ({
  ...(await importOriginal<typeof import('../components/workflow/media')>()),
  useWorkflowMediaUrl: (storageKey?: string) => ({ url: storageKey ? `blob:${storageKey}` : undefined }),
}));

describe('home hero backdrop (Inspora wafer-page)', () => {
  beforeEach(() => {
    const image = { id: 'n1', type: 'image' as const, title: '图', position: { x: 0, y: 0 }, width: 10, height: 10, isVisible: true, isLocked: false, metadata: { storageKey: 'k-cover' } };
    const withOutput = { ...createWorkflowProject('有输出'), id: 'p1', nodes: [image], updatedAt: '2026-12-01T02:00:00Z' };
    const empty = { ...createWorkflowProject('空项目'), id: 'p2', updatedAt: '2026-12-01T01:00:00Z' };
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, homeProjectKey('p1'));
    useWorkflowStore.setState({ projects: [withOutput, empty], activeProjectId: 'p1', hydrated: true });
  });
  afterEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); localStorage.removeItem(HOME_SELECTION_STORAGE_KEY); });

  it('puts a blurred copy of the selected project output behind the card, and nothing when there is no output', () => {
    act(() => { render(<ProjectHome language={'zho'} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });
    const layer = screen.getByTestId('home-backdrop-layer');
    expect(layer.querySelector('img.iris-home__backdrop-media')?.getAttribute('src')).toBe('blob:k-cover');
    // → 到空项目：新层没有输出 → 没有活动的背景层（只剩 --app-bg），旧层淡出。
    act(() => { fireEvent.keyDown(document.body, { key: 'ArrowRight' }); });
    expect(screen.queryByTestId('home-backdrop-layer')).toBeNull();
    expect(screen.getByTestId('home-backdrop').querySelector('.is-leaving')).not.toBeNull();
  });

  it('shows a project cover (logo) whole in the big card and the tiles — contained, sized by the card, never cropped', () => {
    const cover = { id: 'n2', type: 'image' as const, title: '封面', position: { x: 0, y: 0 }, width: 10, height: 10, isVisible: true, isLocked: false, metadata: { storageKey: 'k-logo', projectCover: true } };
    const [withOutput, empty] = useWorkflowStore.getState().projects;
    useWorkflowStore.setState({ projects: [{ ...withOutput, nodes: [cover, ...withOutput.nodes] }, empty] });
    act(() => { render(<ProjectHome language={'zho'} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });
    const big = document.querySelector('.iris-home__card img.iris-home__media');
    expect(big?.getAttribute('src')).toBe('blob:k-logo');
    expect(big?.getAttribute('data-fit')).toBe('contain');
    expect(document.querySelector('img.iris-home__tile-media')?.getAttribute('data-fit')).toBe('contain');
    // 方图的固有高度不能撑高卡片里的 grid 行：contain 的封面是铺满容器的绝对框。
    const css = readFileSync('styles/projectHome.css', 'utf8');
    expect(css).toMatch(/\.iris-home__media\[data-fit='contain'\],[\s\S]*?\{ position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain;/);
    expect(css).toMatch(/\.iris-home__tile-media\[data-fit='contain'\]/);
  });

  it('replaced the dot floor; blur, crossfade and fallbacks live in CSS tokens', () => {
    expect(existsSync('components/home/HomeDotFloor.tsx')).toBe(false);
    expect(readFileSync('components/home/ProjectHome.tsx', 'utf8')).not.toMatch(/HomeDotFloor/);
    const css = readFileSync('styles/projectHome.css', 'utf8');
    expect(css).toMatch(/\.iris-home__backdrop-media \{[^}]*filter: blur\(56px\)/);
    expect(css).toMatch(/\.iris-home__backdrop::after \{[^}]*var\(--app-bg\) 92%/);
    expect(css).toMatch(/prefers-reduced-transparency: reduce\)[^{]*\{\s*\.iris-home__backdrop-layer \{ display: none; \}/);
    expect(css).toMatch(/\.iris-home__backdrop-layer,\s*\.iris-home__backdrop-layer\.is-leaving \{ animation: none; \}/);
  });
});
