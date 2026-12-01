import React from 'react';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectHome } from '../components/home/ProjectHome';
import { HOME_BLANK_KEY, HOME_SELECTION_STORAGE_KEY, homeProjectKey } from '../components/home/homeModel';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';

vi.mock('../services/browserAgentKernel', () => ({ listBrowserAgentSessions: vi.fn(async () => []) }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

const files = { types: ['Files'], files: [] };
const renderHome = () => act(() => { render(<ProjectHome language={'zho'} theme={'dark'} themeMode={'dark'} onSetThemeMode={vi.fn()} onOpenSettings={vi.fn()} onOpenProject={vi.fn()} />); });

describe('home drop target folder (Inspora file-upload-card)', () => {
  beforeEach(() => {
    useWorkflowStore.setState({ projects: [{ ...createWorkflowProject('示例 · 项目'), id: 'p1' }], activeProjectId: 'p1', hydrated: true });
  });
  afterEach(() => { useWorkflowStore.setState({ projects: [], activeProjectId: null }); localStorage.removeItem(HOME_SELECTION_STORAGE_KEY); });

  it('the blank card shows a resting folder that opens while a file is dragged over, with an edge highlight', () => {
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, HOME_BLANK_KEY);
    renderHome();
    const folder = screen.getByTestId('home-drop-folder');
    expect(folder.getAttribute('data-active')).toBe('false');
    const card = screen.getByTestId('home-card');
    act(() => { fireEvent.dragOver(card, { dataTransfer: files }); });
    expect(card.className).toContain('is-dragover');
    expect(screen.getByTestId('home-drop-folder').getAttribute('data-active')).toBe('true');
    expect(screen.getByText('松手新建项目')).toBeTruthy();
    // 移到卡片里的子元素上不算离开（不闪）；真正离开卡片才收起。
    act(() => { fireEvent(card, new MouseEvent('dragleave', { bubbles: true, relatedTarget: screen.getByTestId('home-dropzone') })); });
    expect(card.className).toContain('is-dragover');
    act(() => { fireEvent(card, new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body })); });
    expect(card.className).not.toContain('is-dragover');
  });

  it('over a project card an overlay with the open folder says a new project will be made', () => {
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, homeProjectKey('p1'));
    renderHome();
    expect(screen.queryByTestId('home-drop-overlay')).toBeNull();
    act(() => { fireEvent.dragOver(screen.getByTestId('home-card'), { dataTransfer: files }); });
    const overlay = screen.getByTestId('home-drop-overlay');
    expect(overlay.querySelector('[data-active="true"]')).not.toBeNull();
  });

  it('motion has reduced-motion fallbacks and uses tokens, no pills', () => {
    const css = readFileSync('styles/projectHome.css', 'utf8');
    const block = css.slice(css.indexOf('.iris-home__dropfolder {'), css.indexOf('/* ── 预览卡信息小卡'));
    expect(block).toMatch(/prefers-reduced-motion: reduce\) \{[^}]*\.iris-home__dropfolder-sheet,[^}]*transition: none;/);
    expect(block).not.toMatch(/999px|r-round|#[0-9a-f]{3,6}\b/i);
    expect(css).toMatch(/\.iris-home__card\.is-dragover \{[^}]*inset 0 0 0 1px var\(--isl-mint\)/);
  });
});
