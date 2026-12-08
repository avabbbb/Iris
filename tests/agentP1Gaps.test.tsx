// P1 小缺口（2026-12-08，差距报告 A3 / A4 收尾）：会话卡与生成计划卡的批准键带价格、会话卡的目标节点、撞色时编号不重复。
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { naiwaCanvasMembers, naiwaTeamMembersFromCanvasLive } from '../components/brand/naiwaTeamModel';
import { agentNodeBadgeFor, agentNodeBadgeText, agentRunsFrom } from '../components/agent/agentRuns';
import { cardApprovalFrom, pendingToolTargets } from '../components/agent/canvasRunnerProjection';
import { confirmCostText } from '../components/agent/agentConfirmCopy';
import { AgentRunPlanCard } from '../components/agent/AgentRunPlanCard';
import type { AgentConfirmRequest } from '../services/agentSpendMandate';
import type { WorkflowNode } from '../components/workflow/types';

const gate = (nodeId: string, amount: number | null) => ({ nodeId, serviceLabel: '示例', modelLabel: '示例模型', mediaType: 'image' as const, taskCount: 1, estimatedCost: amount === null ? null : { amount, currency: 'CNY' as const } });
const nodes = [
  { id: 'a', type: 'image', title: '主图', position: { x: 0, y: 0 }, metadata: { prompt: '海报' } },
  { id: 'b', type: 'image', title: '副图', position: { x: 0, y: 0 }, metadata: { prompt: '副图' } },
] as unknown as WorkflowNode[];
const emptyTrace = { steps: [], skills: [], memory: { count: 0 } } as never;

describe('unique 奶蛙 N 号 per canvas', () => {
  // card-2 / card-8 / card-11 哈希到同一个身份色 sky（2 号）。
  it('keeps the hash colour but never repeats a number', () => {
    const members = naiwaCanvasMembers(['card-8', 'card-2', 'card-11', 'card-3']);
    // 按卡片 id 排序先到先得：card-11 拿到 sky 对应的 2 号，card-2 / card-8 依次拿最小的空号
    expect(members.get('card-11')).toMatchObject({ tint: 'sky', number: 2, name: '奶蛙 2 号' });
    expect(members.get('card-2')!.tint).toBe('sky');
    expect(members.get('card-8')!.tint).toBe('sky');
    const numbers = [...members.values()].map(member => member.number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers.every(number => number >= 2)).toBe(true);
    // 同一组卡片顺序无关，结果稳定
    expect([...naiwaCanvasMembers(['card-3', 'card-11', 'card-2', 'card-8']).entries()].sort()).toEqual([...members.entries()].sort());
  });

  it('task strip, team and node badge use the same numbers', () => {
    const live = { 'card-2': { phase: 'running', targetNodeIds: ['a'] }, 'card-8': { phase: 'running', targetNodeIds: ['b'] } } as never;
    const runs = agentRunsFrom({ main: null, live, language: 'zho' });
    expect(runs.map(run => run.name)).toEqual(['奶蛙 2 号', '奶蛙 3 号']);
    expect(naiwaTeamMembersFromCanvasLive(live).map(member => member.name)).toEqual(['奶蛙 2 号', '奶蛙 3 号']);
    const badge = agentNodeBadgeFor('b', runs, { status: 'loading' })!;
    expect(agentNodeBadgeText(badge)).toBe('奶蛙 3 号 · 生成中');
  });
});

describe('running session card target node', () => {
  it('reads nodeId / nodeIds of the pending tool only, keeping nodes still on the canvas', () => {
    const messages = [
      { role: 'tool', status: 'success', args: { nodeId: 'a' } },
      { role: 'tool', status: 'pending', args: { nodeIds: ['b', 'gone'], nodeId: 'a' } },
    ];
    expect(pendingToolTargets(messages)).toEqual(['a', 'b', 'gone']);
    expect(pendingToolTargets(messages, nodes)).toEqual(['a', 'b']);
    expect(pendingToolTargets([{ role: 'tool', status: 'success', args: { nodeId: 'a' } }])).toEqual([]);
  });
});

describe('price on the canvas approve buttons', () => {
  const request = { kind: 'generation', command: 'workflow.node.run', args: { nodeIds: ['a', 'b'] }, gates: [gate('a', 0.12), gate('b', 0.2)] } as unknown as AgentConfirmRequest;

  it('session card approval carries the same estimate as the chat confirm card', () => {
    expect(cardApprovalFrom({ id: 'x', request, trace: emptyTrace, nodes, language: 'zho' }).primaryLabel).toBe('生成 · 约 ¥0.32');
    const unknown = { ...request, gates: [gate('a', 0.12), gate('b', null)] } as AgentConfirmRequest;
    expect(cardApprovalFrom({ id: 'x', request: unknown, trace: emptyTrace, nodes, language: 'zho' }).primaryLabel).toBe('生成 · 费用未知');
    // 非生成请求、被预算门挡住的批次：不写价格
    expect(cardApprovalFrom({ id: 'x', request: { kind: 'other', command: 'workflow.apply' } as AgentConfirmRequest, trace: emptyTrace, nodes, language: 'zho' }).primaryLabel).toBeUndefined();
    expect(cardApprovalFrom({ id: 'x', request, blocked: true, trace: emptyTrace, nodes, language: 'zho' }).primaryLabel).toBeUndefined();
    expect(confirmCostText({ kind: 'other', command: 'x' } as AgentConfirmRequest, 'zho')).toBeNull();
  });

  it('run plan card primary shows the price', () => {
    render(<AgentRunPlanCard request={request} nodes={nodes} language="zho" onDecide={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^创建并自动生成 · 约 ¥0\.32/ })).toBeInTheDocument();
  });
});
