import React from 'react';
import { readFileSync } from 'node:fs';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { ProjectSidebar } from '../components/project/ProjectSidebar';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import { useAgentSessionDirectoryStore } from '../stores/useAgentSessionDirectoryStore';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

describe('project sidebar active state (Inspora sidebar-active-state)', () => {
  beforeEach(() => {
    useWorkflowStore.setState({ projects: [{ ...createWorkflowProject('咖啡广告'), id: 'p1' }], activeProjectId: 'p1', hydrated: true });
  });
  afterEach(() => useWorkflowStore.setState({ projects: [], activeProjectId: null }));

  function mount(busy: boolean) {
    useAgentSessionDirectoryStore.setState({
      projectId: 'p1',
      sessions: [
        { id: 'a', title: '当前对话', updatedAt: '2026-12-01T02:00:00Z' },
        { id: 'b', title: '有新回复', updatedAt: '2026-12-01T02:10:00Z' },
        { id: 'c', title: '旧对话', updatedAt: '2026-12-01T01:00:00Z' },
      ],
      activeId: 'a', busy, seenAt: { a: '2026-12-01T02:00:00Z', b: '2026-12-01T02:00:00Z', c: '2026-12-01T01:00:00Z' },
      handlers: { open: vi.fn(), create: vi.fn() },
    });
    act(() => { render(<MemoryRouter><ProjectSidebar language={'zho'} /></MemoryRouter>); });
    return Object.fromEntries(screen.getAllByTestId('project-session').map(row => [row.getAttribute('title'), row]));
  }

  it('marks the active row, shows a tiny 新 badge on unread rows and a running marker while busy', () => {
    const rows = mount(true);
    expect(rows['当前对话'].getAttribute('data-state')).toBe('running');
    expect(rows['当前对话'].getAttribute('aria-current')).toBe('true');
    expect(rows['当前对话'].querySelector('.project-sidebar__marker')).not.toBeNull();
    expect(rows['有新回复'].getAttribute('data-state')).toBe('unread');
    expect(rows['有新回复'].querySelector('.project-sidebar__badge')?.textContent).toBe('新');
    expect(rows['旧对话'].getAttribute('data-state')).toBe('idle');
    expect(rows['旧对话'].querySelector('.project-sidebar__badge, .project-sidebar__marker')).toBeNull();
  });

  it('idle active row is "active", with no marker', () => {
    const rows = mount(false);
    expect(rows['当前对话'].getAttribute('data-state')).toBe('active');
    expect(rows['当前对话'].querySelector('.project-sidebar__marker')).toBeNull();
  });

  it('styles: active row darkens with an ink mix, badge uses tokens, the marker stops under reduced motion', () => {
    const css = readFileSync('styles/projectSidebar.css', 'utf8');
    expect(css).toMatch(/\.project-sidebar__session\.is-active,[^{]*\{[^}]*color-mix\(in srgb, var\(--isl-ink\) 9%, transparent\)/);
    expect(css).toMatch(/\.project-sidebar__badge \{[^}]*border-radius: var\(--isl-r-xs\)/);
    // Craft §17 (2026-12-03): no italic / skew on badges.
    expect(css).not.toMatch(/\.project-sidebar__badge \{[^}]*(font-style: italic|skewX)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[^{]*\{\s*\.project-sidebar__marker \{ animation: none; \}/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
