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

  it('puts a blurred copy of the selected project mini-map behind the page (not one blown-up image), and nothing when there is no output', () => {
    act(() => { render(<ProjectHome language={'zho'} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });
    const layer = screen.getByTestId('home-backdrop-layer');
    const mm = layer.querySelector('.iris-home__backdrop-media[data-testid="canvas-mini-preview"]');
    expect(mm?.getAttribute('data-variant')).toBe('backdrop');
    expect(mm?.querySelector('image')?.getAttribute('href')).toBe('blob:k-cover');
    expect(layer.querySelector('img')).toBeNull();
    // → 到空项目：新层没有输出 → 没有活动的背景层（只剩 --app-bg），旧层淡出。
    act(() => { fireEvent.keyDown(document.body, { key: 'ArrowRight' }); });
    expect(screen.queryByTestId('home-backdrop-layer')).toBeNull();
    expect(screen.getByTestId('home-backdrop').querySelector('.is-leaving')).not.toBeNull();
  });

  it('draws the selected project as a canvas mini-map in the big card and the tiles — no cropped cover; haze behind; click opens', () => {
    const cover = { id: 'n2', type: 'image' as const, title: '封面', position: { x: 400, y: 0 }, width: 10, height: 10, isVisible: true, isLocked: false, metadata: { storageKey: 'k-logo', projectCover: true } };
    const [withOutput, empty] = useWorkflowStore.getState().projects;
    useWorkflowStore.setState({ projects: [{ ...withOutput, nodes: [cover, ...withOutput.nodes], connections: [{ id: 'c', fromNodeId: 'n1', toNodeId: 'n2' }] }, empty] });
    const onOpenProject = vi.fn();
    act(() => { render(<ProjectHome language={'zho'} onOpenSettings={vi.fn()} onOpenProject={onOpenProject} />); });
    const card = screen.getByTestId('home-card');
    expect(card.querySelector('img.iris-home__media')).toBeNull();
    const hero = card.querySelector('[data-variant="hero"]')!;
    expect(hero.querySelectorAll('.iris-mm__node')).toHaveLength(2);
    expect(hero.querySelectorAll('.iris-mm__edge')).toHaveLength(1);
    expect(Array.from(hero.querySelectorAll('image')).map(img => img.getAttribute('href')).sort()).toEqual(['blob:k-cover', 'blob:k-logo']);
    expect(card.querySelector('[data-testid="home-card-haze"] img')?.getAttribute('src')).toBe('blob:k-logo');
    expect(document.querySelectorAll('.iris-home__tile-thumb [data-variant="tile"]').length).toBeGreaterThanOrEqual(2);
    // 空项目的小格：安静的空态（虚线框），没有「短片 / 出图」之类的占位字。
    const emptyTile = document.getElementById('home-tile-' + homeProjectKey('p2'))!;
    expect(emptyTile.querySelector('[data-testid="canvas-mini-empty"]')).not.toBeNull();
    expect(emptyTile.querySelector('.iris-home__tile-thumb')?.textContent).toBe('');
    fireEvent.click(screen.getByTestId('home-card-open'));
    expect(onOpenProject).toHaveBeenCalledWith('p1', undefined);
    expect(screen.getByTestId('home-card-open').getAttribute('aria-label')).toBe('打开画布：有输出');
  });

  it('replaced the dot floor; blur, crossfade and fallbacks live in CSS tokens', () => {
    expect(existsSync('components/home/HomeDotFloor.tsx')).toBe(false);
    expect(readFileSync('components/home/ProjectHome.tsx', 'utf8')).not.toMatch(/HomeDotFloor/);
    const css = readFileSync('styles/projectHome.css', 'utf8');
    expect(css).toMatch(/\.iris-home__backdrop-media \{[^}]*filter: blur\(56px\)/);
    expect(css).toMatch(/\.iris-home__haze-media \{[^}]*filter: blur\(36px\)/);
    expect(css).toMatch(/prefers-reduced-transparency: reduce\)[^{]*\{\s*\.iris-home__haze \{ display: none; \}/);
    // 小地图本身（节点、连线、点阵）不加模糊。
    expect(css).not.toMatch(/\.iris-mm[^{]*\{[^}]*filter:/);
    expect(css).toMatch(/\.iris-home__backdrop::after \{[^}]*var\(--app-bg\) 92%/);
    expect(css).toMatch(/prefers-reduced-transparency: reduce\)[^{]*\{\s*\.iris-home__backdrop-layer \{ display: none; \}/);
    expect(css).toMatch(/\.iris-home__backdrop-layer,\s*\.iris-home__backdrop-layer\.is-leaving \{ animation: none; \}/);
  });
});
