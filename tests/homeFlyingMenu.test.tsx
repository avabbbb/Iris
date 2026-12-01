import React from 'react';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHome } from '../components/home/ProjectHome';
import { FLYING_MENU_CLOSE_MS, PIXEL_SCATTER_COUNT, pixelOffset } from '../components/home/FlyingMenu';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';

const reduce = vi.hoisted(() => ({ value: false }));
vi.mock('motion/react', async importOriginal => ({ ...(await importOriginal<typeof import('motion/react')>()), useReducedMotion: () => reduce.value }));
vi.mock('../services/browserAgentKernel', () => ({ listBrowserAgentSessions: vi.fn(async () => []) }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

const renderHome = () => act(() => { render(<ProjectHome language={'zho'} theme={'dark'} themeMode={'dark'} onSetThemeMode={vi.fn()} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });

describe('home flying dropdown menu (Inspora flying-dropdown-menu)', () => {
  beforeEach(() => { vi.useFakeTimers(); reduce.value = false; useWorkflowStore.setState({ projects: [{ ...createWorkflowProject('示例 · 项目'), id: 'p1' }], activeProjectId: 'p1', hydrated: true }); });
  afterEach(() => { vi.useRealTimers(); useWorkflowStore.setState({ projects: [], activeProjectId: null }); });

  it('opens with a pixel scatter and staggered items, and closes back into the trigger after 160ms', () => {
    renderHome();
    const trigger = screen.getByTestId('home-row-more');
    expect(screen.queryByTestId('flymenu-pixels')).toBeNull();
    act(() => { fireEvent.click(trigger); });
    const menu = screen.getByTestId('home-row-menu');
    expect(menu.getAttribute('data-state')).toBe('open');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('flymenu-pixels').querySelectorAll('i')).toHaveLength(PIXEL_SCATTER_COUNT);
    expect(Array.from(menu.querySelectorAll('[role=menuitem]')).map(item => (item as HTMLElement).style.getPropertyValue('--i'))).toEqual(['0', '1', '2']);
    act(() => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(screen.getByTestId('home-row-menu').getAttribute('data-state')).toBe('closing');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    act(() => { vi.advanceTimersByTime(FLYING_MENU_CLOSE_MS + 10); });
    expect(screen.queryByTestId('home-row-menu')).toBeNull();
  });

  it('reduced motion: no pixels, closes at once', () => {
    reduce.value = true;
    renderHome();
    act(() => { fireEvent.click(screen.getByTestId('home-row-more')); });
    expect(screen.queryByTestId('flymenu-pixels')).toBeNull();
    act(() => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(screen.queryByTestId('home-row-menu')).toBeNull();
  });

  it('pixels scatter in every direction; trigger is a rounded rectangle, not a pill; CSS has reduced-motion fallbacks', () => {
    const offsets = Array.from({ length: PIXEL_SCATTER_COUNT }, (_, index) => pixelOffset(index));
    expect(offsets.some(o => o.dx > 0) && offsets.some(o => o.dx < 0) && offsets.some(o => o.dy > 0) && offsets.some(o => o.dy < 0)).toBe(true);
    const css = readFileSync('styles/projectHome.css', 'utf8');
    expect(css).toMatch(/\.iris-flymenu__trigger \{[^}]*border-radius: var\(--isl-r-sm\);/);
    const block = css.slice(css.indexOf('.iris-flymenu__trigger {'), css.indexOf('.iris-home__empty {'));
    expect(block).not.toMatch(/999px|r-round|r-pill/);
    expect(block).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.iris-flymenu__pixels \{ display: none; \}/);
  });
});
