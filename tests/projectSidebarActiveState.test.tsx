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

  const status = (row: Element) => row.querySelector('[data-testid="project-session-status"]')?.getAttribute('data-status');

  it('marks the active row; the right-aligned status slot shows running while busy and a new-result dot on unread rows', () => {
    const rows = mount(true);
    expect(rows['当前对话'].getAttribute('data-state')).toBe('running');
    expect(rows['当前对话'].getAttribute('aria-current')).toBe('true');
    expect(status(rows['当前对话'])).toBe('running');
    expect(rows['有新回复'].getAttribute('data-state')).toBe('unread');
    expect(status(rows['有新回复'])).toBe('unread');
    expect(screen.getByRole('img', { name: '有新结果' })).toBeTruthy();
    expect(rows['旧对话'].getAttribute('data-state')).toBe('idle');
    expect(status(rows['旧对话'])).toBe('idle');
    // 空闲行的状态列是空位（只为对齐），不读出来。
    expect(rows['旧对话'].querySelector('[data-testid="project-session-status"]')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('idle active row is "active", with an empty status slot', () => {
    const rows = mount(false);
    expect(rows['当前对话'].getAttribute('data-state')).toBe('active');
    expect(status(rows['当前对话'])).toBe('idle');
  });

  it('styles: active row darkens with an ink mix, status marks use tokens, the running ring stops under reduced motion', () => {
    const css = readFileSync('styles/projectSidebar.css', 'utf8');
    expect(css).toMatch(/\.project-sidebar__session\.is-active,[^{]*\{[^}]*color-mix\(in srgb, var\(--isl-ink\) 9%, transparent\)/);
    expect(css).toMatch(/\.project-sidebar__status \{[^}]*flex: 0 0 14px/);
    expect(css).toMatch(/\.project-sidebar__status\[data-status='unread'\]::before \{[^}]*background: var\(--isl-mint\)/);
    expect(css).toMatch(/\.project-sidebar__status\[data-status='running'\]::before \{[^}]*dashed/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[^{]*\{\s*\.project-sidebar__status\[data-status='running'\]::before \{ animation: none; \}/);
    // 列表行不整行着色（Raycast 的红绿整行底色只属于 diff 视图）。
    expect(css).not.toMatch(/\.project-sidebar__session\[data-state='(approval|error|running|unread)'\] \{[^}]*background/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
