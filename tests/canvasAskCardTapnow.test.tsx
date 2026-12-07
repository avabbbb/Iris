// 守卫（2026-12-06 复刻审计 C08，Tapnow2 0:09 问答卡；Agent 工具运行照 TapNow，DESIGN §17）：画布 Agent 面板的问答卡
// 不画「先确认用途」卡头（读屏仍可读），选项前 1–N 灰色数字键、数字键可选，末页主按钮是灰色胶囊「提交」（不是薄荷「继续」），
// 提问时上面那张「向你提问 · 请在下方表单里回答」活卡不出现。主聊天页（variant 默认 'chat'）照旧是字母键帽 +「继续」。
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentAskCard, askKeyIndex } from '../components/agent/AgentAskCard';
import { buildAgentAskForm, type AgentAskForm } from '../components/agent/agentAskForm';

function form(): AgentAskForm {
  const result = buildAgentAskForm({
    title: '先确认用途',
    questions: [{ id: 'use', question: '这个文件夹现在是空的，你想用它做什么？', options: [
      { label: '把画布上的图存进来', description: '以后别的画布也能直接用' },
      { label: '用它包动效素材', description: '建一个专门的文件夹' },
      { label: '我想先看看里面有什么', description: '现在是空的' },
    ] }],
  });
  if (!result.ok) throw new Error('bad form');
  return result.form;
}
const css = readFileSync('styles/canvasAgentPanelTapnow.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const scope = '.workflow-agent.agent-conversation:not(.agent-conversation--page)';

describe('canvas Agent question card · TapNow (audit C08)', () => {
  it('number keycaps 1–4 (「其他」 is 4), number keys pick, 提交 submits', () => {
    const onSubmit = vi.fn();
    render(<AgentAskCard form={form()} language="zho" variant="canvas" onSubmit={onSubmit} onCancel={vi.fn()} />);
    const card = screen.getByTestId('agent-ask');
    expect(card).toHaveAttribute('data-variant', 'canvas');
    expect(within(card).getAllByRole('radio').map(option => option.querySelector('kbd')?.textContent)).toEqual(['1', '2', '3']);
    const other = within(card).getByRole('textbox', { name: '你自己的答案' });
    expect(other.closest('label')?.querySelector('kbd')?.textContent).toBe('4');
    expect(other).toHaveAttribute('placeholder', '其他：直接写你的想法');
    expect(card.getAttribute('aria-description')).toMatch(/^数字键选择/);

    fireEvent.keyDown(card, { key: '3' });
    expect(within(card).getByRole('radio', { name: /我想先看看里面有什么/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(card, { key: '2' });
    expect(within(card).getByRole('radio', { name: /用它包动效素材/ })).toHaveAttribute('aria-checked', 'true');
    // 画布卡画的是数字：看不见的字母键不再抢选
    fireEvent.keyDown(card, { key: 'a' });
    expect(within(card).getByRole('radio', { name: /用它包动效素材/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(card, { key: '4' });
    expect(document.activeElement).toBe(other);

    expect(within(card).queryByRole('button', { name: /继续/ })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: /提交/ }));
    expect(onSubmit).toHaveBeenCalledWith({ use: '用它包动效素材' });
  });

  it('the title stays in the DOM for screen readers; the panel CSS hides it visually (no card head)', () => {
    render(<AgentAskCard form={form()} language="zho" variant="canvas" onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('heading', { name: '先确认用途' })).toBeTruthy();
    expect(css).toContain(`${scope} .agent-ask .agent-ask__title {\n  position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap;`);
  });

  it('chat page keeps letter keycaps and 继续; digits still work there', () => {
    render(<AgentAskCard form={form()} language="zho" onSubmit={vi.fn()} onCancel={vi.fn()} />);
    const card = screen.getByTestId('agent-ask');
    expect(within(card).getAllByRole('radio').map(option => option.querySelector('kbd')?.textContent)).toEqual(['A', 'B', 'C']);
    expect(within(card).getByRole('button', { name: /继续/ })).toBeTruthy();
    expect(askKeyIndex('2', 'chat')).toBe(1);
    expect(askKeyIndex('b', 'chat')).toBe(1);
    expect(askKeyIndex('b', 'canvas')).toBe(-1);
    expect(askKeyIndex('0', 'canvas')).toBe(-1);
  });

  it('CSS: grey 18px number keys, grey 提交 pill, opaque TapNow card, live 「向你提问」 card hidden while asking', () => {
    expect(css).toMatch(/\.agent-ask \.agent-ask__key \{[^}]*width: 18px; height: 18px;[^}]*border-radius: 4px;[^}]*background: #2d2d2d; color: #808080;/);
    expect(css).toMatch(/\.agent-ask \.agent-ask__submit \{[^}]*border-radius: var\(--isl-r-capsule, 999px\);[^}]*background: #777; color: #262626; font-weight: 400;/);
    expect(css).not.toMatch(/\.agent-ask__submit[^{]*\{[^}]*--isl-mint/);
    expect(css).toMatch(/\.flv-card\.agent-ask \{\s*border: 1px solid #252525 !important;\s*background: #1c1c1c !important;/);
    expect(css).toContain(`${scope} .agent-steps[data-live-card][data-asking] { display: none; }`);
    expect(readFileSync('components/agent/AgentToolSteps.tsx', 'utf8')).toContain("data-asking={live && focus?.toolName === 'iris_ask' && (focus.status || 'pending') === 'pending' ? '' : undefined}");
    expect(readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8')).toContain("variant={variant === 'page' ? 'chat' : 'canvas'}");
  });
});
