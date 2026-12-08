// 「改一下」（2026-12-08，差距报告 A1 · P5）：生成计划卡停下来（手动 / 调整 / 做完 / 出错）后出现，运行中和待确认时不出现；
// 点了只把这一轮的原话放回输入框（editableTurnText），不运行、不花钱。
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentRunPlanCard } from '../components/agent/AgentRunPlanCard';
import { editableTurnText } from '../components/agent/agentConversationNavModel';
import type { AgentConfirmRequest } from '../services/agentSpendMandate';
import type { WorkflowNode } from '../components/workflow/types';

const request = { kind: 'generation', command: 'workflow.node.run', args: { nodeIds: ['a', 'b'] } } as unknown as AgentConfirmRequest;
const nodesWith = (status?: string) => [
  { id: 'a', type: 'image', title: '主图', position: { x: 0, y: 0 }, metadata: { prompt: '海报', ...(status ? { status } : {}) } },
  { id: 'b', type: 'image', title: '副图', position: { x: 0, y: 0 }, metadata: { prompt: '副图', ...(status ? { status } : {}) } },
] as unknown as WorkflowNode[];

describe('plan card 改一下', () => {
  it('shows on a stopped plan and calls onAmend', () => {
    const onAmend = vi.fn();
    render(<AgentRunPlanCard request={request} nodes={nodesWith()} language="zho" decision="manual" decidedAt={1} onAmend={onAmend} />);
    fireEvent.click(screen.getByRole('button', { name: '改一下' }));
    expect(onAmend).toHaveBeenCalledTimes(1);
  });

  it('shows after an auto run finished, next to the result badge', () => {
    render(<AgentRunPlanCard request={request} nodes={nodesWith('success')} language="zho" decision="auto" decidedAt={1} onAmend={vi.fn()} />);
    expect(screen.getByRole('button', { name: '改一下' })).toBeInTheDocument();
  });

  it('is hidden while pending, while running, and without a handler', () => {
    const { rerender } = render(<AgentRunPlanCard request={request} nodes={nodesWith()} language="zho" onDecide={vi.fn()} onAmend={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '改一下' })).toBeNull();
    rerender(<AgentRunPlanCard request={request} nodes={nodesWith('loading')} language="zho" decision="auto" decidedAt={1} onAmend={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '改一下' })).toBeNull();
    rerender(<AgentRunPlanCard request={request} nodes={nodesWith()} language="zho" decision="manual" decidedAt={1} />);
    expect(screen.queryByRole('button', { name: '改一下' })).toBeNull();
  });

  it('puts back the full request without quote, reference line or attachments', () => {
    const long = '做一组咖啡店开业海报，'.repeat(12);
    expect(editableTurnText(`> 引文\n\n${long}\n\n引用：@图片1`)).toBe(long);
    expect(editableTurnText('出 3 张\n\n附件：a.png')).toBe('出 3 张');
  });
});
