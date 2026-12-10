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

describe('AgentDrawerSections team switcher', () => {
  it('no longer carries 连接指引 / 连接状态 in the LOGO menu', () => {
    render(<AgentDrawerSections projectId="p1"><div>chat body</div></AgentDrawerSections>);
    openMenu();
    const menu = screen.getByTestId('agent-team-menu');
    expect(within(menu).queryByText('连接指引')).toBeNull();
    expect(within(menu).queryByText('连接状态')).toBeNull();
    expect(within(menu).getByText('奶家人')).toBeInTheDocument();
    expect(within(menu).queryByText('奶蛙团队')).toBeNull();
    expect(within(menu).getByText('奶蛙')).toBeInTheDocument();
    expect(within(menu).getByText('运行日志')).toBeInTheDocument();
  });

  it('opens a canvas card member in the chat once, and blocks it while the leader is replying', () => {
    act(() => { useCanvasAgentStore.getState().setLive('card-a', { projectId: 'p1', phase: 'done', preview: '' }); });
    render(<AgentDrawerSections projectId="p1"><div>chat body</div></AgentDrawerSections>);
    openMenu();
    const card = screen.getAllByRole('menuitemradio').find(item => item.getAttribute('data-member-kind') === 'card')!;
    fireEvent.click(card);
    expect(useCanvasAgentStore.getState().requests).toEqual([expect.objectContaining({ kind: 'open', projectId: 'p1', cardNodeId: 'card-a' })]);
    openMenu();
    fireEvent.click(screen.getAllByRole('menuitemradio').find(item => item.getAttribute('data-member-kind') === 'card')!);
    expect(useCanvasAgentStore.getState().requests).toHaveLength(1);

    act(() => { useCanvasAgentStore.setState({ requests: [], mainRun: { projectId: 'p1', phase: 'running' } }); });
    openMenu();
    const blocked = screen.getAllByRole('menuitemradio').find(item => item.getAttribute('data-member-kind') === 'card')!;
    expect(blocked).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(blocked);
    expect(useCanvasAgentStore.getState().requests).toHaveLength(0);
  });

  it('shows a sub-agent receipt page, survives the sub-agent being cleared, and goes back to chat', () => {
    act(() => { useCanvasAgentStore.getState().setSubRun('sub-1', { projectId: 'p1', role: '分镜', intent: '拆三个镜头', phase: 'running', tool: '读画布' }); });
    render(<AgentDrawerSections projectId="p1"><div>chat body</div></AgentDrawerSections>);
    openMenu();
    fireEvent.click(screen.getAllByRole('menuitemradio').find(item => item.getAttribute('data-member-kind') === 'sub')!);
    const page = screen.getByTestId('agent-member-page');
    expect(page).toHaveTextContent('分镜 · 拆三个镜头');
    expect(page).toHaveTextContent('读画布');
    act(() => { useCanvasAgentStore.getState().setSubRun('sub-1', null); });
    expect(screen.getByTestId('agent-member-page')).toHaveAttribute('data-empty', 'true');
    fireEvent.click(screen.getByRole('button', { name: /回到对话/ }));
    expect(screen.getByText('chat body')).toBeVisible();
  });

  it('opens the team run log from the menu', () => {
    render(<AgentDrawerSections projectId="p1"><div>chat body</div></AgentDrawerSections>);
    openMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /运行日志/ }));
    expect(screen.getByTestId('activity-log')).toBeInTheDocument();
  });
});
