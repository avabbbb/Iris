// 守卫（2026-12-05 v2，TapNow Tapnow2 1:16）：画布 Agent 面板的步骤收据一行 + 整秒用时；主聊天页（无 Provider）写法相同。
// 2026-12-14（Codex 写法）：收据文字不再是「完成了 N 个操作」，而是做了什么——「读取画布」×2 →「已浏览 2 项」。canvasStepsReceipt 仍导出（旧写法的纯函数）。
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AgentToolSteps } from '../components/agent/AgentToolSteps';
import { AgentStepsVariantContext, canvasStepsReceipt, formatCanvasSeconds } from '../components/agent/agentStepsVariant';
import type { WorkflowAgentDisplayMessage } from '../components/workflow/WorkflowAgentMessages';

const tool = (id: string, status: WorkflowAgentDisplayMessage['status'], endedAt = 12_000): WorkflowAgentDisplayMessage => ({
  id: 'tool-' + id, role: 'tool', text: '读取画布', title: '读取画布', toolName: 'iris_workflow_inspect', status, startedAt: 1000, endedAt,
});

describe('canvas step receipt (TapNow wording)', () => {
  it('pure wording: 完成了 N 个操作, failures / stops in brackets, whole seconds', () => {
    expect(canvasStepsReceipt(['success', 'success'])).toBe('完成了 2 个操作');
    expect(canvasStepsReceipt(['success', 'error'])).toBe('完成了 2 个操作（1 个失败）');
    expect(canvasStepsReceipt(['success', 'pending'])).toBe('完成了 1 / 2 个操作（已中断）');
    expect(canvasStepsReceipt(['success'], 'en')).toBe('Completed 1 action');
    expect(formatCanvasSeconds(11_000)).toBe('11s');
    expect(formatCanvasSeconds(10_600)).toBe('11s');
    expect(formatCanvasSeconds(400)).toBe('');
    expect(formatCanvasSeconds(65_000)).toBe('1m 05s');
  });

  it('inside the canvas panel the receipt reads 「已浏览 2 项 · 11s」 (Codex: Explored 2)', () => {
    render(<AgentStepsVariantContext.Provider value="canvas"><AgentToolSteps tools={[tool('a', 'success'), tool('b', 'success')]} running={false} /></AgentStepsVariantContext.Provider>);
    const card = screen.getByTestId('agent-tool-steps');
    expect(card).toHaveAttribute('data-variant', 'canvas');
    expect(screen.getByTestId('agent-steps-canvas-receipt')).toHaveTextContent('已浏览 2 项');
    expect(screen.getByTestId('agent-steps-receipt')).toHaveTextContent(/已浏览 2 项·11s/);
  });

  it('2026-12-08 (B2): the chat page (no provider) uses the same one-line receipt with whole seconds', () => {
    render(<AgentToolSteps tools={[tool('a', 'success'), tool('b', 'success')]} running={false} />);
    expect(screen.getByTestId('agent-tool-steps')).not.toHaveAttribute('data-variant');
    expect(screen.getByTestId('agent-steps-canvas-receipt')).toHaveTextContent('已浏览 2 项');
    expect(screen.getByTestId('agent-steps-receipt')).toHaveTextContent('11s');
  });

  it('only the drawer (canvas) panel provides the canvas variant; the page variant stays chat', () => {
    expect(readFileSync('components/agent/IrisAgentPanel.tsx', 'utf8')).toContain("<AgentStepsVariantContext.Provider value={variant === 'page' ? 'chat' : 'canvas'}>");
    expect(readFileSync('styles/canvasAgentPanelTapnow.css', 'utf8')).toContain('.agent-steps__sep');
  });
});
