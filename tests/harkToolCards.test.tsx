// 守卫（2026-12-03 用户 16:16）：聊天工具组件按 Hark 的真实行为——一张活卡、结束一行收据、一个状态、审批主按钮原地变标签、
// 提问卡安静的选项行；颜色只有薄荷与 craft token，没有紫色强调。
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AgentToolSteps } from '../components/agent/AgentToolSteps';
import { AgentConfirmCard } from '../components/agent/AgentConfirmCard';
import { AgentReasoningBlock } from '../components/agent/AgentReasoningBlock';
import { WorkflowAgentMessages, type WorkflowAgentDisplayMessage } from '../components/workflow/WorkflowAgentMessages';

const css = readFileSync('styles/harkToolCards.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tool = (id: string, status: WorkflowAgentDisplayMessage['status'], title: string): WorkflowAgentDisplayMessage => ({
  id: 'tool-' + id, role: 'tool', text: title, title, toolName: 'iris_workflow_inspect', status, startedAt: 1000, ...(status === 'pending' ? {} : { endedAt: 1400 }),
});

describe('Hark tool cards', () => {
  it('a running turn is ONE live card: Naiwa avatar, the current step as the status line, steps behind a toggle', () => {
    render(<AgentToolSteps tools={[tool('a', 'success', '读取画布'), tool('b', 'pending', '写备注')]} running onStop={vi.fn()} />);
    const card = screen.getByTestId('agent-tool-steps');
    expect(card).toHaveAttribute('data-live-card');
    expect(card.querySelector('.agent-steps__avatar .agent-orb, .agent-steps__avatar [class*="naiwa"]')).not.toBeNull();
    expect(card.querySelector('.agent-steps__now')?.textContent).toBe('写备注');
    const toggle = within(card).getByTestId('agent-steps-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(card.querySelector('.agent-steps__list')).toHaveAttribute('hidden');
    fireEvent.click(toggle);
    expect(card.querySelector('.agent-steps__list')).not.toHaveAttribute('hidden');
  });

  it('when done, even a single call collapses to a one-line receipt named after the tool', () => {
    render(<AgentToolSteps tools={[tool('a', 'success', '读取画布')]} running={false} />);
    const receipt = screen.getByTestId('agent-steps-receipt');
    expect(receipt).toHaveTextContent('读取画布');
    expect(receipt).toHaveAttribute('aria-expanded', 'false');
  });

  it('T1/T4/T3: the receipt is the result sentence; no 执行完成 badge; no sub-second timings; done state is for screen readers only', () => {
    const done = { ...tool('a', 'success', '读取画布'), detail: { content: [{ type: 'text', text: JSON.stringify({ nodes: [{ title: 'a' }, { title: 'b' }], edges: [] }) }] } };
    render(<AgentToolSteps tools={[done]} running={false} />);
    const receipt = screen.getByTestId('agent-steps-receipt');
    expect(receipt.querySelector('.agent-steps__count')?.textContent).toBe('读取了画布：2 个节点、0 条连线');
    expect(receipt.querySelector('.agent-steps__state')).toHaveAttribute('data-quiet');
    expect(receipt.querySelector('.agent-steps__elapsed')).toBeNull();
    fireEvent.click(receipt);
    expect(screen.queryByText('执行完成')).toBeNull();
    expect(document.querySelector('.agent-step__chip')).toBeNull();
    expect(document.querySelector('.agent-step__time')?.textContent).toBe('');
  });

  it('T4: a failed single step keeps its status label', () => {
    render(<AgentToolSteps tools={[tool('a', 'error', '定位节点')]} running={false} />);
    fireEvent.click(screen.getByTestId('agent-steps-receipt'));
    expect(document.querySelector('.agent-step__chip')).toHaveTextContent('执行失败');
    expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__state')).not.toHaveAttribute('data-quiet');
  });

  it('C5: 已思考 is not rendered under 1s without text; with text it shows no 0s', () => {
    const { container, rerender } = render(<AgentReasoningBlock text="" live={false} ms={300} language="zho" />);
    expect(container.querySelector('[data-testid="agent-reasoning"]')).toBeNull();
    rerender(<AgentReasoningBlock text="先拆成五镜。" live={false} ms={300} language="zho" />);
    expect(screen.getByTestId('agent-reasoning')).toHaveTextContent(/^已思考$/);
    rerender(<AgentReasoningBlock text="先拆成五镜。" live={false} ms={4200} language="zho" />);
    expect(screen.getByTestId('agent-reasoning')).toHaveTextContent('已思考 4s');
  });

  it('T7: opening a receipt shows the result itself as a card; the step list sits behind 查看步骤 (aria-expanded)', () => {
    const done = { ...tool('a', 'success', '读取画布'), detail: { content: [{ type: 'text', text: JSON.stringify({ nodes: [{ title: 'a' }], edges: [] }) }] } };
    render(<AgentToolSteps tools={[done, tool('b', 'success', '写备注')]} running={false} />);
    const receipt = screen.getByTestId('agent-steps-receipt');
    // 「写备注」的摘要只是重复工具名，不算结果句：标题用上一步的结果。
    expect(receipt.querySelector('.agent-steps__count')?.textContent).toBe('读取了画布：1 个节点、0 条连线 · 2 步');
    expect(screen.queryByTestId('agent-steps-result')).toBeNull();
    fireEvent.click(receipt);
    const card = screen.getByTestId('agent-steps-result');
    expect(receipt).toHaveAttribute('aria-controls', card.id);
    expect(card).toHaveTextContent('读取了画布：1 个节点、0 条连线');
    const more = within(card).getByTestId('agent-steps-more');
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(card.querySelector('.agent-steps__list')).toHaveAttribute('hidden');
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(card.querySelector('.agent-steps__list')).not.toHaveAttribute('hidden');
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.agent-steps__result \{ animation: none; \}/);
    expect(css).not.toMatch(/agent-steps__result[^{]*\{[^}]*(height|max-height)[^}]*transition/);
  });

  it('T7: with no result to show, opening the receipt shows the steps directly', () => {
    render(<AgentToolSteps tools={[tool('a', 'success', '写备注')]} running={false} />);
    fireEvent.click(screen.getByTestId('agent-steps-receipt'));
    expect(screen.queryByTestId('agent-steps-result')).toBeNull();
    expect(document.querySelector('.agent-steps__list')).not.toHaveAttribute('hidden');
  });

  it('T6: no stop button in the first ~3s; the k / N toggle is the second line when the current step has no summary', () => {
    const fresh = (id: string, status: WorkflowAgentDisplayMessage['status'], title: string) => ({ ...tool(id, status, title), startedAt: Date.now() });
    render(<AgentToolSteps tools={[fresh('a', 'success', '读取画布'), fresh('b', 'pending', '写备注')]} running onStop={vi.fn()} />);
    expect(screen.queryByTestId('agent-steps-stop')).toBeNull();
    expect(document.querySelector('.agent-steps__status > [data-testid="agent-steps-toggle"]')).not.toBeNull();
    expect(document.querySelector('.agent-steps__detail')).toBeNull();
  });

  it('T2: a finished step is a plain grey tick (no mint disc); the receipt has a tick, not a mint dot', () => {
    render(<AgentToolSteps tools={[tool('a', 'success', '读取画布')]} running={false} />);
    expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__tick')).not.toBeNull();
    expect(document.querySelector('.agent-step__disc.is-done')).not.toBeNull();
    expect(css).toMatch(/\.agent-step__disc\.is-done \{[^}]*color: var\(--isl-ink-soft\);[^}]*background: transparent;/);
  });

  it('one status at a time: no typing indicator while the live card is the last thing in the turn', () => {
    const { rerender } = render(<WorkflowAgentMessages messages={[{ id: 'u', role: 'user', text: '整理' }, tool('a', 'pending', '读取画布')]} running />);
    expect(screen.queryByTestId('agent-typing')).toBeNull();
    rerender(<WorkflowAgentMessages messages={[{ id: 'u', role: 'user', text: '整理' }]} running />);
    expect(screen.getByTestId('agent-typing').querySelector('.workflow-agent__typing')).not.toBeNull();
  });

  it('T5: while a new turn runs, tool groups from earlier turns stay folded receipts; only the active group is live', () => {
    const messages: WorkflowAgentDisplayMessage[] = [
      { id: 'u1', role: 'user', text: '画布上有什么' }, tool('a', 'success', '读取画布'), { id: 'm1', role: 'assistant', text: '两个节点。' },
      { id: 'u2', role: 'user', text: '整理一下' }, tool('b', 'success', '查找节点'), tool('c', 'pending', '写备注'),
    ];
    render(<WorkflowAgentMessages messages={messages} running />);
    const cards = screen.getAllByTestId('agent-tool-steps');
    expect(cards).toHaveLength(2);
    expect(cards[0]).not.toHaveAttribute('data-live-card');
    expect(within(cards[0]).getByTestId('agent-steps-receipt')).toHaveAttribute('aria-expanded', 'false');
    expect(cards[0].querySelector('.agent-steps__avatar')).toBeNull();
    expect(cards[1]).toHaveAttribute('data-live-card');
  });

  it('T5: a new turn that has not called a tool yet does not wake the previous turn\'s group', () => {
    const messages: WorkflowAgentDisplayMessage[] = [
      { id: 'u1', role: 'user', text: '画布上有什么' }, tool('a', 'success', '读取画布'),
      { id: 'u2', role: 'user', text: '再来' },
    ];
    render(<WorkflowAgentMessages messages={messages} running />);
    expect(screen.getByTestId('agent-tool-steps')).not.toHaveAttribute('data-live-card');
    expect(screen.getByTestId('agent-steps-receipt')).toBeInTheDocument();
  });

  it('approval: one primary button whose label changes in place (允许 → 处理中…)', () => {
    const onDecide = vi.fn();
    render(<AgentConfirmCard summary="修改画布" request={{ kind: 'other', command: 'x', tier: 'write', grantable: true } as never} nodes={[]} language="zho" mandateTasks={3} onMandateTasksChange={vi.fn()} onDecide={onDecide} />);
    const allow = document.querySelector('.agent-confirm__allow') as HTMLButtonElement;
    fireEvent.click(allow);
    expect(onDecide).toHaveBeenCalledWith(true, 'once');
    expect(allow).toHaveTextContent('处理中…');
    expect(allow).toBeDisabled();
    expect(allow.getAttribute('data-phase')).toBe('working');
  });

  it('tokens only: mint accent, craft materials, concentric buttons, no violet, no pills, reduced motion', () => {
    expect(css).toMatch(/\.flv-card\.agent-confirm \{[^}]*--card-accent: var\(--isl-mint\);/);
    expect(css).toMatch(/\.flv-card\.agent-ask \{[^}]*--card-accent: var\(--isl-mint\);/);
    expect(css).toMatch(/\.flv-card\.agent-confirm \.flv-card__btn \{[^}]*border-radius: calc\(var\(--craft-r-lg\) - var\(--craft-s-2\)\)/);
    expect(css).not.toMatch(/violet|8b5cf6|state-think|999px|r-round/i);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{[^@]*\.workflow-agent__typing > i \{ animation: none;/);
    expect(readFileSync('RouterHost.tsx', 'utf8')).toMatch(/path="\/cards"/);
  });
});
