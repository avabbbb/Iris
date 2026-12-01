import React from 'react';
import { readFileSync } from 'node:fs';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';

import { ProjectSidebar } from '../components/project/ProjectSidebar';
import { cleanAgentSessionTitle, isAgentSessionUnread, useAgentSessionDirectoryStore } from '../stores/useAgentSessionDirectoryStore';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoggedIn: false }) }));

const LONG = '帮我把一支 30 秒的咖啡广告拆成分镜，先给大纲就行，镜头越细越好';

describe('agent session directory (sidebar projection)', () => {
  beforeEach(() => useAgentSessionDirectoryStore.setState({ projectId: null, sessions: [], activeId: '', busy: false, seenAt: {}, handlers: null }));

  it('treats first-seen sessions as read, a later update as unread, and markSeen clears it', () => {
    const store = useAgentSessionDirectoryStore.getState();
    store.publish({ projectId: 'p', sessions: [{ id: 's1', title: 'a', updatedAt: '2026-12-01T01:00:00Z' }], activeId: 's1', busy: false });
    let state = useAgentSessionDirectoryStore.getState();
    expect(isAgentSessionUnread(state.sessions[0], state.seenAt)).toBe(false);
    store.publish({ projectId: 'p', sessions: [{ id: 's1', title: 'a', updatedAt: '2026-12-01T01:05:00Z' }], activeId: 's1', busy: false });
    state = useAgentSessionDirectoryStore.getState();
    expect(isAgentSessionUnread(state.sessions[0], state.seenAt)).toBe(true);
    state.markSeen('s1', '2026-12-01T01:05:00Z');
    state = useAgentSessionDirectoryStore.getState();
    expect(isAgentSessionUnread(state.sessions[0], state.seenAt)).toBe(false);
  });

  it('never shows the model-only <iris_turn_context> block as a title, even when truncated', () => {
    expect(cleanAgentSessionTitle('<iris_turn_context>{"view":"spa')).toBe('');
    expect(cleanAgentSessionTitle('<iris_turn_context>x</iris_turn_context>改成雨天')).toBe('改成雨天');
  });
});

describe('project sidebar', () => {
  beforeEach(() => {
    const project = { ...createWorkflowProject('咖啡广告'), id: 'p1' };
    useWorkflowStore.setState({ projects: [project], activeProjectId: 'p1', hydrated: true });
    useAgentSessionDirectoryStore.setState({
      projectId: 'p1',
      sessions: [
        { id: 's-active', title: LONG, updatedAt: '2026-12-01T02:00:00Z' },
        { id: 's-other', title: '再给三个结尾', updatedAt: '2026-12-01T02:10:00Z' },
      ],
      activeId: 's-active',
      busy: false,
      seenAt: { 's-active': '2026-12-01T02:00:00Z', 's-other': '2026-12-01T02:00:00Z' },
      handlers: { open: vi.fn(), create: vi.fn() },
    });
  });
  afterEach(() => useWorkflowStore.setState({ projects: [], activeProjectId: null }));

  it('nests the sessions under the canvas, keeps long titles in one row and marks the unread one', () => {
    act(() => { render(<MemoryRouter><ProjectSidebar language={'zho'} /></MemoryRouter>); });
    const rows = screen.getAllByTestId('project-session');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('再给三个结尾');
    expect(rows[1].getAttribute('title')).toBe(LONG);
    expect(rows[1].className).toContain('is-active');
    expect(screen.getAllByRole('status', { name: '有新回复' })).toHaveLength(1);
    expect(rows[0].querySelector('.project-sidebar__unread')).not.toBeNull();
  });

  it('guards the session-row overflow fix: grid column can shrink and the title ellipsizes', () => {
    const css = readFileSync('styles/projectSidebar.css', 'utf8');
    expect(css).toMatch(/\.project-sidebar__sessions \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    expect(css).toMatch(/\.project-sidebar__session-title \{[^}]*text-overflow: ellipsis/);
    expect(css).toMatch(/\.project-sidebar__time \{[^}]*flex: 0 0 auto/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
