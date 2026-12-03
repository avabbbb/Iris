import React from 'react';
import { readFileSync, existsSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHome } from '../components/home/ProjectHome';
import { HOME_BLANK_KEY, HOME_SELECTION_STORAGE_KEY, homeProjectKey } from '../components/home/homeModel';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';

vi.mock('../services/browserAgentKernel', () => ({ listBrowserAgentSessions: vi.fn(async () => []) }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

const files = { types: ['Files'], files: [] };
const renderHome = () => act(() => { render(<ProjectHome language={'zho'} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });

// 2026-12-03 content-first: no resting dropzone, no folder clip-art, no dashed frame.
// Files can be dropped anywhere on the page; the affordance exists only while a file is being dragged.
describe('home: drop anywhere, affordance only while dragging', () => {
  beforeEach(() => {
    useWorkflowStore.setState({ projects: [{ ...createWorkflowProject('示例 · 项目'), id: 'p1' }], activeProjectId: 'p1', hydrated: true });
  });
  afterEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); localStorage.removeItem(HOME_SELECTION_STORAGE_KEY); });

  it('shows no drop affordance at rest, even on the blank canvas', () => {
    useWorkflowStore.setState({ projects: [], activeProjectId: null, hydrated: true });
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, HOME_BLANK_KEY);
    renderHome();
    expect(screen.queryByTestId('home-drop-overlay')).toBeNull();
    expect(screen.queryByTestId('home-dropzone')).toBeNull();
    expect(screen.getByTestId('home-new')).toBeTruthy();
  });

  it('a file dragged over any part of the page shows the overlay; leaving the page hides it', () => {
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, homeProjectKey('p1'));
    renderHome();
    const root = screen.getByTestId('project-home');
    act(() => { fireEvent.dragEnter(screen.getByTestId('home-strip'), { dataTransfer: files }); });
    expect(screen.getByTestId('home-drop-overlay')).toBeTruthy();
    expect(screen.getByText('松手新建项目')).toBeTruthy();
    expect(root.getAttribute('data-dragover')).toBe('true');
    act(() => { fireEvent(root, new MouseEvent('dragleave', { bubbles: true, relatedTarget: null })); });
    expect(screen.queryByTestId('home-drop-overlay')).toBeNull();
  });

  it('non-file drags (text, links) never show it', () => {
    renderHome();
    act(() => { fireEvent.dragEnter(screen.getByTestId('home-card'), { dataTransfer: { types: ['text/plain'], files: [] } }); });
    expect(screen.queryByTestId('home-drop-overlay')).toBeNull();
  });

  it('the folder clip-art is gone; overlay is a solid mint edge (no dashes), tokens only, reduced motion', () => {
    expect(existsSync('components/home/HomeDropFolder.tsx')).toBe(false);
    const css = readFileSync('styles/projectHome.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/dashed/);
    expect(css).not.toMatch(/dropfolder|iris-home__connector/);
    const overlay = css.match(/\.iris-home__drop-overlay \{([^}]*)\}/)![1];
    expect(overlay).toMatch(/inset 0 0 0 1\.5px color-mix\(in srgb, var\(--isl-mint\)/);
    expect(overlay).toMatch(/border-radius: var\(--craft-r-xl\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.iris-home__drop-overlay,\s*\.iris-home__drop-mark \{ animation: none; \}/);
  });
});
