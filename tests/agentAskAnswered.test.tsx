// 提问卡答完折成一行（2026-12-08，差距报告 B3）。
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { askAnswerPairs } from '../components/agent/agentAskAnsweredModel';
import { AGENT_ASK_SKIPPED } from '../components/agent/agentAskForm';
import { WorkflowAgentMessages } from '../components/workflow/WorkflowAgentMessages';
import type { WorkflowAgentDisplayMessage } from '../services/agentDisplayTypes';

const ask = (data: Record<string, unknown>, status: WorkflowAgentDisplayMessage['status'] = 'success'): WorkflowAgentDisplayMessage => ({
  id: 't-ask', role: 'tool', text: '', title: '向你提问', toolName: 'iris_ask', status,
  args: { questions: [{ id: 'ratio', question: '用哪个比例？' }, { id: 'len', question: '多长？' }, { id: 'extra', question: '附加项' }] },
  detail: { content: [{ type: 'text', text: JSON.stringify({ ok: true, data }) }], details: { ok: true, data } },
});

describe('answered question card folds to one line', () => {
  it('pairs questions with answers in asked order (multi joined, skipped labelled), from details or the JSON text', () => {
    expect(askAnswerPairs(ask({ len: '18 秒', ratio: '9:16', extra: ['字幕', '配乐'] }))).toEqual([
      { question: '用哪个比例？', answer: '9:16' },
      { question: '多长？', answer: '18 秒' },
      { question: '附加项', answer: '字幕 / 配乐' },
    ]);
    expect(askAnswerPairs(ask({ ratio: AGENT_ASK_SKIPPED }))).toEqual([{ question: '用哪个比例？', answer: '跳过', skipped: true }]);
    const textOnly = { ...ask({ ratio: '1:1' }), detail: { content: [{ type: 'text', text: '{"ok":true,"data":{"ratio":"1:1"}}' }] } };
    expect(askAnswerPairs(textOnly)).toEqual([{ question: '用哪个比例？', answer: '1:1' }]);
    expect(askAnswerPairs(ask({ ratio: '9:16' }, 'pending'))).toEqual([]);
    expect(askAnswerPairs({ ...ask({ ratio: '9:16' }), toolName: 'iris_workflow_inspect' })).toEqual([]);
  });

  it('shows 问题 → 回答 · 还有 N 题 under the receipt right away, expands to all answers', () => {
    const messages: WorkflowAgentDisplayMessage[] = [
      { id: 'u', role: 'user', text: '做短片' },
      ask({ ratio: '9:16', len: '18 秒' }),
      { id: 't2', role: 'tool', text: '', title: '读取画布', toolName: 'iris_workflow_inspect', status: 'pending' },
    ];
    render(<WorkflowAgentMessages messages={messages} running language="zho" />);
    const line = screen.getByTestId('agent-ask-answered');
    expect(line.textContent).toContain('用哪个比例？→9:16 · 还有 1 题');
    const button = screen.getByRole('button', { name: /用哪个比例/ });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(line.querySelector('dl')?.textContent).toBe('用哪个比例？9:16多长？18 秒');
  });
});
