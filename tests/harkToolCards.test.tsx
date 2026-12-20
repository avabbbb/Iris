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

  it('T1/T4/T3 (2026-12-14 Codex): the receipt says what was done (verb + target), the result sentence stays for screen readers; no 执行完成 badge; no sub-second timings', () => {
    const done = { ...tool('a', 'success', '读取画布'), detail: { content: [{ type: 'text', text: JSON.stringify({ nodes: [{ title: 'a' }, { title: 'b' }], edges: [] }) }] } };
    render(<AgentToolSteps tools={[done]} running={false} />);
    const receipt = screen.getByTestId('agent-steps-receipt');
    expect(receipt.querySelector('.agent-steps__count')?.textContent).toBe('读取画布 2 个节点 · 0 条连线');
    expect(receipt.querySelector('.agent-steps__sr')?.textContent).toBe('读取了画布：2 个节点、0 条连线');
    expect(receipt.querySelector('.agent-steps__state')).toHaveAttribute('data-quiet');
    expect(receipt.querySelector('.agent-steps__elapsed')).toBeNull();
    fireEvent.click(receipt);
    expect(screen.queryByText('执行完成')).toBeNull();
    expect(document.querySelector('.agent-step__chip')).toBeNull();
    expect(document.querySelector('.agent-act__time')).toBeNull();
  });

  it('T4: a failed single step says so once, in the receipt, with a grey status dot; the row carries a grey (失败) suffix', () => {
    render(<AgentToolSteps tools={[tool('a', 'error', '定位节点')]} running={false} />);
    expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__count')).toHaveTextContent('定位节点（1 个失败）');
    expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__state i')).not.toBeNull();
    // 单调用 = 一层（2026-12-14）：失败只在收据里说一次，点开直接是输出，没有中间一行再写「（失败）」。
    fireEvent.click(screen.getByTestId('agent-steps-receipt'));
    expect(screen.queryByTestId('agent-act-row')).toBeNull();
    expect(screen.getByTestId('agent-act-output')).toBeInTheDocument();
  });

  it('C5: 已思考 is not rendered under 1s without text; with text it shows no 0s', () => {
    const { container, rerender } = render(<AgentReasoningBlock text="" live={false} ms={300} language="zho" />);
    expect(container.querySelector('[data-testid="agent-reasoning"]')).toBeNull();
    rerender(<AgentReasoningBlock text="先拆成五镜。" live={false} ms={300} language="zho" />);
    expect(screen.getByTestId('agent-reasoning')).toHaveTextContent(/^已思考$/);
    rerender(<AgentReasoningBlock text="先拆成五镜。" live={false} ms={4200} language="zho" />);
    expect(screen.getByTestId('agent-reasoning')).toHaveTextContent('已思考 4s');
  });

  it('B2 → Codex (2026-12-14): opening the receipt shows ONE indented list — 已思考 first, one 「verb target」 row per call, output hidden until the row is opened', () => {
    const done = { ...tool('a', 'success', '读取画布'), detail: { content: [{ type: 'text', text: JSON.stringify({ nodes: [{ title: 'a' }], edges: [] }) }] } };
    const failed = { ...tool('b', 'error', '查阅资产目录'), toolName: 'iris_asset_list', detail: { content: [{ type: 'text', text: '目录不存在' }] } };
    render(<AgentToolSteps tools={[done, failed]} running={false} thought={{ text: '先看看画布。', ms: 1200 }} />);
    const receipt = screen.getByTestId('agent-steps-receipt');
    expect(receipt.querySelector('.agent-steps__count')?.textContent).toBe('已浏览 1 项，已执行 1 项（1 个失败）');
    const list = document.querySelector('.agent-steps__list')!;
    expect(list).toHaveAttribute('hidden');
    expect(receipt).toHaveAttribute('aria-controls', list.id);
    fireEvent.click(receipt);
    expect(list).not.toHaveAttribute('hidden');
    expect(list).toHaveAttribute('data-timeline');
    expect(list).toHaveAttribute('data-activity');
    // 没有二级「查看步骤」
    expect(screen.queryByTestId('agent-steps-result')).toBeNull();
    expect(screen.queryByTestId('agent-steps-more')).toBeNull();
    const rows = within(list as HTMLElement).getAllByRole('listitem');
    expect(rows[0]).toHaveAttribute('data-testid', 'agent-step-thought');
    expect(rows[0]).toHaveTextContent('已思考 1s');
    expect(rows[1].querySelector('.agent-act__verb')?.textContent).toBe('读取画布');
    expect(rows[1].querySelector('.agent-act__target')?.textContent).toBe('1 个节点 · 0 条连线');
    expect(rows[2].querySelector('.agent-act__failed')?.textContent).toBe('（失败）');
    // 没有圆盘图标、没有原始数据直出：输出点开那一行才出现，是一块等宽预览。
    expect(list.querySelector('.agent-step__disc')).toBeNull();
    expect(list.querySelector('pre')).toBeNull();
    fireEvent.click(within(rows[2]).getByTestId('agent-act-row'));
    expect(within(rows[2]).getByTestId('agent-act-output').querySelector('pre')?.textContent).toBe('目录不存在');
  });

  it('Codex: a skill read reads 「使用技能 id」, never dumps the SKILL.md frontmatter; opening the row previews ≤5 lines with 「… 另有 N 行」 and the full text on demand', () => {
    const body = ['---', 'name: vox-director', 'description: x', '---', '# VOX', 'a', 'b', 'c'].join('\n');
    const skill: WorkflowAgentDisplayMessage = {
      id: 'tool-s', role: 'tool', text: '读取技能', title: '读取技能', toolName: 'iris_skill_read', status: 'success', startedAt: 1000, endedAt: 1100,
      args: { id: 'vox-director', forced: true }, detail: { content: [{ type: 'text', text: '【技能 vox-director · SKILL.md】\n' + body }], details: { forced: true } },
    };
    render(<AgentToolSteps tools={[skill]} running={false} />);
    const receipt = screen.getByTestId('agent-steps-receipt');
    expect(receipt.querySelector('.agent-steps__count')?.textContent).toBe('使用技能 vox-director');
    expect(screen.queryByText(/强制使用/)).toBeNull();
    expect(document.body.textContent).not.toContain('name: vox-director');
    // 单调用 = 一层：点收据直接是 ≤5 行预览，没有中间那行「使用技能 vox-director」。
    fireEvent.click(receipt);
    expect(screen.queryByTestId('agent-act-row')).toBeNull();
    const pre = screen.getByTestId('agent-skill-content');
    expect(pre.textContent!.split('\n')).toHaveLength(5);
    fireEvent.click(screen.getByText('… 另有 3 行'));
    expect(screen.getByTestId('agent-skill-content').textContent).toBe(body);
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

  it('T2 → Codex: a finished receipt has no icon (text + ›), a finished row has no disc; the old step-disc styles stay for the live card', () => {
    render(<AgentToolSteps tools={[tool('a', 'success', '读取画布')]} running={false} />);
    expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__tick')).toBeNull();
    expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__state i')).toBeNull();
    expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__chev')).not.toBeNull();
    expect(document.querySelector('.agent-step__disc')).toBeNull();
    expect(css).toMatch(/\.agent-step__disc\.is-done \{[^}]*color: var\(--isl-ink-soft\);[^}]*background: transparent;/);
    const activityCss = readFileSync('styles/agentToolActivity.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(activityCss).toMatch(/\.agent-act__out pre \{[^}]*var\(--font-machine/);
    expect(activityCss).not.toMatch(/violet|8b5cf6|999px/i);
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
    // 2026-12-13：圆角收紧（外框 --card-r 10，选项行同心 10 − 4 = 6）。
    expect(css).toMatch(/\.flv-card\.agent-confirm \{[^}]*border-radius: var\(--card-r\);/);
    expect(css).toMatch(/\.flv-card\.agent-confirm \.agent-confirm__option \{[^}]*border-radius: calc\(var\(--card-r\) - var\(--craft-s-1\)\)/);
    expect(css).not.toMatch(/violet|8b5cf6|state-think|999px|r-round/i);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{[^@]*\.workflow-agent__typing > i \{ animation: none;/);
    expect(readFileSync('RouterHost.tsx', 'utf8')).toMatch(/path="\/cards"/);
  });
});
