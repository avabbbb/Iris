// 守卫（chat2 step 3，2026-12-01）：多步 Agent 回合渲染成紧凑清单——头部「第 k / N 步」、当前步 aria-current + 轻微脉冲，
// 运行中头部有「停止」，接现有的 stop / abort（IrisAgentPanel.stop）。数据只来自已有的工具事件；减弱动效时脉冲静止。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AgentToolSteps, currentToolStepIndex } from '../components/agent/AgentToolSteps';
import { WorkflowAgentMessages, type WorkflowAgentDisplayMessage } from '../components/workflow/WorkflowAgentMessages';

const root = resolve(__dirname, '..');
const css = readFileSync(resolve(root, 'styles/chatComposerPlus.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const tool = (id: string, status: WorkflowAgentDisplayMessage['status'], title: string): WorkflowAgentDisplayMessage => ({
  id: 'tool-' + id, role: 'tool', text: title, title, toolName: 'iris_workflow_inspect', status, startedAt: 1000, ...(status === 'pending' ? {} : { endedAt: 1400 }),
});
const steps = [tool('a', 'success', '读取画布'), tool('b', 'pending', '搜索素材'), tool('c', 'pending', '写入备注')];

describe('agent step checklist', () => {
  it('current step = first unfinished call while running, none otherwise', () => {
    expect(currentToolStepIndex(['success', 'pending', undefined], true)).toBe(1);
    expect(currentToolStepIndex(['success', 'pending'], false)).toBe(-1);
    expect(currentToolStepIndex(['success', 'error'], true)).toBe(-1);
  });

  it('multi-step running turn: compact checklist, "第 2 / 3 步", one current row, stop wired to onStop', () => {
    const onStop = vi.fn();
    render(<AgentToolSteps tools={steps} running onStop={onStop} />);
    const card = screen.getByTestId('agent-tool-steps');
    expect(card).toHaveAttribute('data-checklist');
    expect(card).toHaveTextContent('第 2 / 3 步');
    const rows = within(card).getAllByTestId('agent-tool-card');
    expect(rows.map(row => row.getAttribute('aria-current'))).toEqual([null, 'step', null]);
    expect(rows[1]).toHaveAttribute('data-current');
    fireEvent.click(screen.getByRole('button', { name: '停止这一轮' }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('no stop and no current marker once the turn is over, or for a single call', () => {
    const { rerender } = render(<AgentToolSteps tools={steps.map(item => ({ ...item, status: 'success' as const, endedAt: 1400 }))} running={false} onStop={vi.fn()} />);
    expect(screen.queryByTestId('agent-steps-stop')).toBeNull();
    expect(document.querySelector('[aria-current="step"]')).toBeNull();
    rerender(<AgentToolSteps tools={[steps[1]]} running onStop={vi.fn()} />);
    expect(screen.getByTestId('agent-tool-steps')).not.toHaveAttribute('data-checklist');
    expect(screen.queryByTestId('agent-steps-stop')).toBeNull();
  });

  it('the transcript passes the existing stop through, and the panel wires it only while sending', () => {
    const onStop = vi.fn();
    render(<WorkflowAgentMessages messages={[{ id: 'u1', role: 'user', text: '整理画布' }, ...steps]} running onStop={onStop} />);
    fireEvent.click(screen.getByTestId('agent-steps-stop'));
    expect(onStop).toHaveBeenCalledTimes(1);
    const panel = readFileSync(resolve(root, 'components/agent/IrisAgentPanel.tsx'), 'utf8');
    expect(panel).toMatch(/onStop=\{sending \? stop : undefined\}/);
  });

  it('pulse is subtle and static under reduced motion; tokens only', () => {
    expect(css).toMatch(/\.agent-step\[data-current\] \.agent-step__icon::after \{[^}]*animation: agentStepCurrent/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*\.agent-step\[data-current\] \.agent-step__icon::after \{ animation: none;/);
    expect(css).not.toMatch(/999px|border-radius: \d+px|#[0-9a-f]{3,8}\b|rgba?\(/i);
  });
});
