// 守卫（2026-12-08，差距报告 A3 · P1）：Agent 在生成的节点，标题旁写明「奶蛙 · 生成中」；Agent 等你批准的节点写「奶蛙 N 号 · 等你确认」。
// 只看真实信号（AgentRun 的目标节点 / 节点最近一次改动来自 Agent），用户自己点的生成仍是原来的「生成中」。
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agentNodeBadgeFor, agentNodeBadgeText, agentRunsFrom } from '../components/agent/agentRuns';
import { createWorkflowNode } from '../components/workflow/constants';
import { WorkflowNode } from '../components/workflow/WorkflowNode';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';

const runs = agentRunsFrom({
  main: { phase: 'running', tool: '生成图片', targetNodeIds: ['n-gen'] },
  live: { 'card-c': { phase: 'running', preview: '', approval: { id: 'ap', title: '生成', targetNodeId: 'n-wait' }, updatedAt: 0 } },
});

describe('agentNodeBadgeFor', () => {
  it('generating only while the node is loading and an agent run targets it (or the agent last touched it)', () => {
    expect(agentNodeBadgeFor('n-gen', runs, { status: 'loading' })).toEqual({ kind: 'generating', name: '奶蛙', tint: 'mint' });
    expect(agentNodeBadgeFor('n-gen', runs, { status: 'success' })).toBeNull();
    expect(agentNodeBadgeFor('n-other', runs, { status: 'loading' })).toBeNull();
    expect(agentNodeBadgeFor('n-other', runs, { status: 'loading', presenceActor: 'agent' })).toMatchObject({ kind: 'generating', name: 'Agent' });
    expect(agentNodeBadgeFor('n-other', runs, { status: 'loading', presenceActor: 'cli' })).toBeNull();
  });

  it('waiting when the run that targets the node waits for approval', () => {
    const badge = agentNodeBadgeFor('n-wait', runs, { status: 'idle' });
    expect(badge).toEqual({ kind: 'waiting', name: '奶蛙 3 号', tint: 'violet' });
    expect(agentNodeBadgeText(badge!)).toBe('奶蛙 3 号 · 等你确认');
    expect(agentNodeBadgeText({ kind: 'generating', name: 'Naiwa', tint: 'mint' }, 'en')).toBe('Naiwa · Generating');
  });
});

describe('WorkflowNode title badge', () => {
  const props = { selected: false, language: 'zho' as const, onPointerDown: vi.fn(), onConnectStart: vi.fn(), onResizeStart: vi.fn(), onChangeText: vi.fn(), onChangeMetadata: vi.fn(), onRun: vi.fn(), onContextMenu: vi.fn(), onReplaceMedia: vi.fn(), onRemoveMedia: vi.fn() };
  afterEach(() => { useCanvasAgentStore.getState().setMainRun(null); useCanvasAgentStore.getState().setLive('card-c', null); });

  it('shows 「奶蛙 · 生成中」 next to the title for the node the agent generates, plain 生成中 otherwise', () => {
    const gen = createWorkflowNode('n-gen', 'image', { x: 0, y: 0 }, { status: 'loading', prompt: '示例' });
    const user = createWorkflowNode('n-user', 'image', { x: 0, y: 0 }, { status: 'loading', prompt: '示例' });
    act(() => useCanvasAgentStore.getState().setMainRun({ phase: 'running', targetNodeIds: ['n-gen'] }));
    const { unmount } = render(<WorkflowNode node={gen} {...props} />);
    expect(screen.getByTestId('workflow-node-agent-generating').textContent).toBe('奶蛙 · 生成中');
    expect(screen.queryByTestId('workflow-node-naiwa-work')).toBeNull();
    unmount();
    render(<WorkflowNode node={user} {...props} />);
    expect(screen.queryByTestId('workflow-node-agent-generating')).toBeNull();
    expect(screen.getByTestId('workflow-node-naiwa-work').textContent).toContain('生成中');
  });

  it('shows 「奶蛙 N 号 · 等你确认」 on the node a session card waits on, and clears when the run ends', () => {
    const node = createWorkflowNode('n-wait', 'image', { x: 0, y: 0 }, { prompt: '示例' });
    act(() => useCanvasAgentStore.getState().setLive('card-c', { phase: 'running', preview: '', approval: { id: 'ap', title: '生成', targetNodeId: 'n-wait' } }));
    render(<WorkflowNode node={node} {...props} />);
    expect(screen.getByTestId('workflow-node-agent-waiting').textContent).toBe('奶蛙 3 号 · 等你确认');
    act(() => useCanvasAgentStore.getState().setLive('card-c', null));
    expect(screen.queryByTestId('workflow-node-agent-waiting')).toBeNull();
  });
});
