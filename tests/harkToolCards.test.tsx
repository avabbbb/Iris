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

  it('T1/T4/T3 (2026-12-08 B2): the receipt reads 完成了 N 个操作 with the result sentence for screen readers; no 执行完成 badge; no sub-second timings', () => {
    const done = { ...tool('a', 'success', '读取画布'), detail: { content: [{ type: 'text', text: JSON.stringify({ nodes: [{ title: 'a' }, { title: 'b' }], edges: [] }) }] } };
    render(<AgentToolSteps tools={[done]} running={false} />);
    const receipt = screen.getByTestId('agent-steps-receipt');
    expect(receipt.querySelector('.agent-steps__count')?.textContent).toBe('完成了 1 个操作');
    expect(receipt.querySelector('.agent-steps__sr')?.textContent).toBe('读取了画布：2 个节点、0 条连线');
    expect(receipt.querySelector('.agent-steps__state')).toHaveAttribute('data-quiet');
    expect(receipt.querySelector('.agent-steps__elapsed')).toBeNull();
    fireEvent.click(receipt);
    expect(screen.queryByText('执行完成')).toBeNull();
    expect(document.querySelector('.agent-step__chip')).toBeNull();
    expect(document.querySelector('.agent-step__time')?.textContent).toBe('');
  });

  it('T4: a failed single step keeps its status label (the receipt says it once, in the summary)', () => {
    render(<AgentToolSteps tools={[tool('a', 'error', '定位节点')]} running={false} />);
    fireEvent.click(screen.getByTestId('agent-steps-receipt'));
    expect(document.querySelector('.agent-step__chip')).toHaveTextContent('执行失败');
    expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__count')).toHaveTextContent('完成了 1 个操作（1 个失败）');
    expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__state i')).not.toBeNull();
  });

  it('C5: 已思考 is not rendered under 1s without text; with text it shows no 0s', () => {
    const { container, rerender } = render(<AgentReasoningBlock text="" live={false} ms={300} language="zho" />);
    expect(container.querySelector('[data-testid="agent-reasoning"]')).toBeNull();
    rerender(<AgentReasoningBlock text="先拆成五镜。" live={false} ms={300} language="zho" />);
    expect(screen.getByTestId('agent-reasoning')).toHaveTextContent(/^已思考$/);
    rerender(<AgentReasoningBlock text="先拆成五镜。" live={false} ms={4200} language="zho" />);
    expect(screen.getByTestId('agent-reasoning')).toHaveTextContent('已思考 4s');
  });

  it('B2 (2026-12-08, TapNow): opening the receipt shows ONE timeline — 已思考 first, each step with its result sentence, failures as a grey (失败) suffix', () => {
    const done = { ...tool('a', 'success', '读取画布'), detail: { content: [{ type: 'text', text: JSON.stringify({ nodes: [{ title: 'a' }], edges: [] }) }] } };
    const failed = { ...tool('b', 'error', '查阅资产目录'), detail: { content: [{ type: 'text', text: '目录不存在' }] } };
    render(<AgentToolSteps tools={[done, failed]} running={false} thought={{ text: '先看看画布。', ms: 1200 }} />);
    const receipt = screen.getByTestId('agent-steps-receipt');
    expect(receipt.querySelector('.agent-steps__count')?.textContent).toBe('完成了 2 个操作（1 个失败）');
    const list = document.querySelector('.agent-steps__list')!;
    expect(list).toHaveAttribute('hidden');
    expect(receipt).toHaveAttribute('aria-controls', list.id);
    fireEvent.click(receipt);
    expect(list).not.toHaveAttribute('hidden');
    expect(list).toHaveAttribute('data-timeline');
    // 没有二级「查看步骤」
    expect(screen.queryByTestId('agent-steps-result')).toBeNull();
    expect(screen.queryByTestId('agent-steps-more')).toBeNull();
    const rows = within(list as HTMLElement).getAllByRole('listitem');
    expect(rows[0]).toHaveAttribute('data-testid', 'agent-step-thought');
    expect(rows[0]).toHaveTextContent('已思考 1s');
    expect(rows[1]).toHaveTextContent('读取了画布：1 个节点、0 条连线');
    expect(rows[2].querySelector('.agent-step__failed')?.textContent).toBe('（失败）');
    expect(rows[2].querySelector('.agent-step__disc.is-failed')).not.toBeNull();
    expect(rows[2].querySelector('.agent-step__disc.is-error')).toBeNull();
  });

  it('B2: a thinking-only assistant message right before a finished tool group folds into that group; a live group keeps it separate', () => {
    const messages: WorkflowAgentDisplayMessage[] = [
      { id: 'u', role: 'user', text: '看看画布' },
      { id: 'th', role: 'assistant', text: '', thinking: '先读画布。', thinkingMs: 2100, thinkingDone: true },
      tool('a', 'success', '读取画布'),
      { id: 'done', role: 'assistant', text: '好了' },
    ];
    const { rerender } = render(<WorkflowAgentMessages messages={messages} language="zho" />);
    expect(screen.queryByTestId('agent-reasoning')).toBeNull();
    expect(screen.getByTestId('agent-step-thought')).toHaveTextContent('已思考 2s');
    rerender(<WorkflowAgentMessages messages={[...messages.slice(0, 2), tool('p', 'pending', '读取画布')]} language="zho" running />);
    expect(screen.queryByTestId('agent-step-thought')).toBeNull();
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
