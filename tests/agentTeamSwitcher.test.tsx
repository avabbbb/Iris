// 守卫（2026-12-10）：Agent 抽屉 LOGO 菜单 = 奶家人（Sub Agent）切换器。连接指引 / 连接状态只在「连接」页，不在抽屉里重复。
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentDrawerSections } from '../components/agent/AgentDrawerSections';
import { naiwaTeamRoster } from '../components/agent/naiwaTeamRoster';
import { resetNaiwaNumbers } from '../components/brand/naiwaTeamModel';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';

vi.mock('../components/agent/AgentActivityPanel', () => ({
  AgentActivityPanel: ({ view }: { view: string }) => <div data-testid={`activity-${view}`} />,
}));

const resetStore = () => useCanvasAgentStore.setState({ requests: [], live: {}, mainRun: null, subRuns: {} });

beforeEach(() => { resetStore(); resetNaiwaNumbers(); });
afterEach(() => { cleanup(); resetStore(); });

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: '切换奶家人' }));

describe('naiwaTeamRoster', () => {
  it('lists the leader first, then cards and sub-agents of this canvas only, with no invented members', () => {
    const roster = naiwaTeamRoster({
      main: null,
      live: {
        'card-a': { projectId: 'p1', phase: 'running', preview: '', tool: '生成图片', updatedAt: 1 },
        'card-b': { projectId: 'p2', phase: 'running', preview: '', updatedAt: 1 },
        'card-c': { projectId: 'p1', phase: 'done', preview: '', stopped: true, updatedAt: 1 },
      },
      subs: { 'sub-1': { projectId: 'p1', role: '分镜', intent: '拆三个镜头', phase: 'done', summary: '拆好了 3 个镜头', updatedAt: 1 } },
      projectId: 'p1',
    });
    expect(roster.map(item => item.kind)).toEqual(['leader', 'card', 'sub']);
    expect(roster[0]).toMatchObject({ name: '奶蛙', state: 'idle' });
    expect(roster[1]).toMatchObject({ id: 'card-a', state: 'working', status: '生成图片' });
    expect(roster[2]).toMatchObject({ id: 'sub-1', state: 'done', role: '分镜 · 拆三个镜头', summary: '拆好了 3 个镜头' });
    expect(new Set(roster.map(item => item.name)).size).toBe(roster.length);
  });
});

// 2026-12-20（Raycast taste 余项）：LOGO 菜单拆掉，抽屉改成 对话 / 改动 / 产出 / 任务 / 会话 标签；原菜单的三样东西各回各处。
describe('AgentDrawerSections tabs (replaces the LOGO team menu)', () => {
  it('has no team menu any more; the LOGO is a plain brand mark; 连接指引 / 连接状态 stay out of the drawer', () => {
    render(<AgentDrawerSections projectId="p1"><div>chat body</div></AgentDrawerSections>);
    expect(screen.queryByRole('button', { name: '切换奶家人' })).toBeNull();
    expect(screen.queryByTestId('agent-team-menu')).toBeNull();
    expect(screen.getByTestId('agent-logo-mark')).toBeInTheDocument();
    const tabs = within(screen.getByTestId('agent-drawer-tabs')).getAllByRole('tab').map(tab => tab.textContent);
    expect(tabs).toEqual(['对话', '改动', '产出', '任务', '会话']);
    expect(screen.queryByText('连接指引')).toBeNull();
    expect(screen.queryByText('连接状态')).toBeNull();
  });

  it('a running sub-agent (old receipt page) now lives in 任务, with the run log folded at the bottom; chat stays mounted', () => {
    act(() => { useCanvasAgentStore.getState().setSubRun('sub-1', { projectId: 'p1', role: '分镜', intent: '拆三个镜头', phase: 'running', tool: '读画布' }); });
    render(<AgentDrawerSections projectId="p1"><div>chat body</div></AgentDrawerSections>);
    expect(within(screen.getByRole('tab', { name: /任务/ })).getByText('1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /任务/ }));
    const panel = screen.getByTestId('agent-drawer-panel-tasks');
    expect(panel).toHaveTextContent('分镜 · 拆三个镜头');
    expect(within(panel).getByTestId('agent-drawer-log')).toBeInTheDocument();
    expect(screen.getByText('chat body')).not.toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: '对话' }));
    expect(screen.getByText('chat body')).toBeVisible();
  });

  it('a canvas card that needs you shows in 任务 with a warm badge, and clicking it locates the card', () => {
    act(() => { useCanvasAgentStore.getState().setLive('card-a', { projectId: 'p1', phase: 'running', preview: '', approval: { id: 'x', title: '确认' } }); });
    render(<AgentDrawerSections projectId="p1"><div>chat body</div></AgentDrawerSections>);
    const badge = within(screen.getByRole('tab', { name: /任务/ })).getByText('1');
    expect(badge).toHaveAttribute('data-tone', 'needs');
    fireEvent.click(screen.getByRole('tab', { name: /任务/ }));
    fireEvent.click(within(screen.getByTestId('agent-drawer-panel-tasks')).getByRole('button', { name: /需要你|等你/ }));
    expect(useCanvasAgentStore.getState().focusCardId).toBe('card-a');
  });
});
