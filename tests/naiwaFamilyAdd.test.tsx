// 守卫（2026-12-15）：LOGO 菜单「奶家人」可以新增成员——就是一张画布会话卡（同一套会话，不建第二个聊天库），
// 新成员按同一份编号叫「奶蛙 N 号」，空闲的也在名单里，切过去就能直接对话；从菜单新增、还没聊过的可以移除。
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentDrawerSections } from '../components/agent/AgentDrawerSections';
import { naiwaTeamRoster } from '../components/agent/naiwaTeamRoster';
import { agentRunsFrom } from '../components/agent/agentRuns';
import { resetNaiwaNumbers, naiwaNumbersFor } from '../components/brand/naiwaTeamModel';
import { AGENT_SESSION_TYPE } from '../components/workflow/agentSessionCard';
import { flushWorkflowPersistence, useWorkflowStore } from '../components/workflow/store';
import { workflowStorage } from '../components/workflow/storage';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';
import type { WorkflowProject } from '../components/workflow/types';

vi.mock('../components/agent/AgentActivityPanel', () => ({
  AgentActivityPanel: ({ view }: { view: string }) => <div data-testid={`activity-${view}`} />,
}));

const PROJECT = 'p-family';
const fixture = (): WorkflowProject => ({
  id: PROJECT, title: '奶家人', nodes: [], connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots',
  agentSessions: [], activeAgentSessionId: null, draftChangeSets: [], draftRedoStack: [], draftVersion: 1, workflowMutationReceipts: [],
  createdAt: 'Tue 2026-12-15 8:00 AM HKT (UTC+08:00)', updatedAt: 'Tue 2026-12-15 8:00 AM HKT (UTC+08:00)',
} as WorkflowProject);
const cards = () => useWorkflowStore.getState().projects.find(item => item.id === PROJECT)!.nodes.filter(node => node.type === AGENT_SESSION_TYPE);
// 合并 origin/main：LOGO 菜单换成抽屉标签后，「新增奶家人」在「任务」标签的「奶家人」组里。
const openMenu = () => fireEvent.click(screen.getByRole('tab', { name: /^任务/ }));

beforeEach(async () => {
  await flushWorkflowPersistence();
  await workflowStorage.clear();
  useWorkflowStore.setState({ hydrated: true, projects: [fixture()], activeProjectId: PROJECT });
  useCanvasAgentStore.setState({ requests: [], live: {}, mainRun: null, subRuns: {} });
  resetNaiwaNumbers();
});
afterEach(async () => {
  cleanup();
  await flushWorkflowPersistence();
  await workflowStorage.clear();
});

describe('naiwaTeamRoster with canvas cards', () => {
  it('lists idle cards (not only running / done), marks menu-created ones removable, drops live entries for cards no longer on the canvas', () => {
    const roster = naiwaTeamRoster({
      main: null,
      live: {
        'card-run': { projectId: 'p1', phase: 'running', preview: '', tool: '生成图片', updatedAt: 1 },
        'card-gone': { projectId: 'p1', phase: 'done', preview: '', updatedAt: 1 },
        'card-stop': { projectId: 'p1', phase: 'running', preview: '', stopped: true, updatedAt: 1 },
      },
      subs: {},
      projectId: 'p1',
      cards: [{ id: 'card-run' }, { id: 'card-stop', title: '问 Agent' }, { id: 'ags-family1', title: '奶蛙 3 号', removable: true }],
    });
    expect(roster.map(item => [item.id, item.state])).toEqual([
      ['naiwa-leader', 'idle'], ['ags-family1', 'idle'], ['card-run', 'working'], ['card-stop', 'idle'],
    ]);
    expect(roster.find(item => item.id === 'ags-family1')).toMatchObject({ kind: 'card', status: '空闲', removable: true });
    expect(roster.find(item => item.id === 'card-stop')!.removable).toBeUndefined();
    expect(new Set(roster.map(item => item.name)).size).toBe(roster.length);
  });

  it('an idle member numbered by the roster keeps its number away from a card that starts running later', () => {
    const book = naiwaNumbersFor('p1');
    naiwaTeamRoster({ main: null, live: {}, subs: {}, projectId: 'p1', cards: [{ id: 'ags-familyA' }] });
    const idleNumber = book.get('ags-familyA');
    const runs = agentRunsFrom({ main: null, live: { 'card-z': { projectId: 'p1', phase: 'running', preview: '', updatedAt: 1 } }, projectId: 'p1', cardIds: new Set(['ags-familyA', 'card-z']) });
    expect(runs[0].name).not.toBe(`奶蛙 ${idleNumber} 号`);
  });
});

describe('「+ 新增奶家人」 in the drawer 任务 tab', () => {
  it('creates the next 奶蛙 N 号 as a session card, switches the chat to it, lists it idle, and can remove it', async () => {
    render(<AgentDrawerSections projectId={PROJECT}><div>chat body</div></AgentDrawerSections>);
    openMenu();
    const group = screen.getByTestId('agent-drawer-family');
    expect(within(group).getByText('奶家人')).toBeInTheDocument();
    expect(within(group).getByText('新增奶家人')).toBeInTheDocument();
    expect(within(group).queryByText(/agent-session|sub-agent|iris_/i)).toBeNull();
    fireEvent.click(screen.getByTestId('agent-team-add'));
    await waitFor(() => expect(screen.queryByTestId('agent-team-notice')?.textContent || cards().length).toBe(1), { timeout: 8000 });
    const first = cards()[0];
    expect(first.id.startsWith('ags-family')).toBe(true);
    expect(first.title).toMatch(/^奶蛙 \d+ 号$/);
    // 面板切到它（同一个 open 请求通道，面板拿走后给它开新会话）
    expect(useCanvasAgentStore.getState().requests).toEqual([expect.objectContaining({ kind: 'open', projectId: PROJECT, cardNodeId: first.id })]);
    expect(screen.getByText('chat body')).toBeVisible();

    act(() => { useCanvasAgentStore.setState({ requests: [] }); });
    openMenu();
    const row = screen.getByTestId('agent-drawer-family').querySelector('[data-member-kind="card"]')!;
    expect(row).toHaveAttribute('data-member-state', 'idle');
    expect(row.textContent).toContain(first.title);

    // 第二只：号码不重复
    fireEvent.click(screen.getByTestId('agent-team-add'));
    await waitFor(() => expect(cards()).toHaveLength(2), { timeout: 8000 });
    expect(new Set(cards().map(card => card.title)).size).toBe(2);

    openMenu();
    expect(screen.getAllByTestId('agent-team-remove')).toHaveLength(2);
    fireEvent.click(screen.getAllByTestId('agent-team-remove')[0]);
    await waitFor(() => expect(cards()).toHaveLength(1), { timeout: 8000 });
  });

  it('is disabled while the leader is replying and absent without a canvas', () => {
    useCanvasAgentStore.setState({ mainRun: { projectId: PROJECT, phase: 'running' } });
    const view = render(<AgentDrawerSections projectId={PROJECT}><div>chat body</div></AgentDrawerSections>);
    openMenu();
    expect(screen.getByTestId('agent-team-add')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByTestId('agent-team-add'));
    expect(cards()).toHaveLength(0);
    view.unmount();
    render(<AgentDrawerSections><div>chat body</div></AgentDrawerSections>);
    expect(screen.queryByRole('tab', { name: /^任务/ })).toBeNull();
    expect(screen.queryByTestId('agent-team-add')).toBeNull();
  });
});
