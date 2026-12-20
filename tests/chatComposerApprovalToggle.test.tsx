// 守卫（chat2 step 2，2026-12-01；2026-12-20 改名）：输入框底部有项目 / 连接 chip 和审批三段开关 询问 / 自动 / 完全访问（原 手动 / 智能 / 自动）。
// 开关一一映射现有 ApprovalMode，与权限模式按钮是同一个状态（按对话记）；默认「询问」；非询问时琥珀色。
// 「完全访问」(yolo) 不削弱硬闸：未被付费授权覆盖的付费生成、删除仍然询问；它也不会变成新对话的默认值。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APPROVAL_TOGGLE, approvalToggleTone } from '../components/agent/AgentComposerContext';
import { IrisAgentPanel } from '../components/agent/IrisAgentPanel';
import { createWorkflowProject } from '../components/workflow/store';
import { getManagedAgentConnection } from '../services/managedAgentConnection';
import { DEFAULT_APPROVAL_MODE, readApprovalMode, resolveToolApproval, toolApprovalFor } from '../services/agentToolPolicy';

vi.mock('../services/managedAgentConnection', () => ({ getManagedAgentConnection: vi.fn() }));

const css = readFileSync(resolve(__dirname, '../styles/chatComposerPlus.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('composer context chips + approval toggle', () => {
  beforeEach(() => {
    localStorage.removeItem('iris.agent.approvalMode');
    vi.mocked(getManagedAgentConnection).mockResolvedValue({ state: 'ready', url: '', token: 't', managed: true });
    vi.stubGlobal('fetch', vi.fn(async () => json({ sessionId: 's', projectId: 'project-toggle', running: false, messages: [] })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('maps 询问 / 自动 / 完全访问 onto the existing approval modes, default 询问', () => {
    expect(APPROVAL_TOGGLE.map(item => [item.zho, item.mode])).toEqual([['询问', 'always-ask'], ['自动', 'write'], ['完全访问', 'yolo']]);
    expect(DEFAULT_APPROVAL_MODE).toBe('always-ask');
    expect(approvalToggleTone('always-ask')).toBe('calm');
    expect(approvalToggleTone('write')).toBe('amber');
    expect(approvalToggleTone('yolo')).toBe('amber');
  });

  it('完全访问 only skips confirmations inside existing budget: paid runs without a grant and deletes still ask', () => {
    const paid = toolApprovalFor('workflow.node.run', { nodeId: 'n1' });
    const del = toolApprovalFor('workflow.node.delete', { nodeId: 'n1' });
    expect(paid.hardGate).toBe('spend');
    expect(resolveToolApproval({ mode: 'yolo', tool: 'workflow.node.run', decision: paid }).action).toBe('prompt');
    expect(resolveToolApproval({ mode: 'yolo', tool: 'workflow.node.run', decision: paid, spendCovered: true }).action).toBe('allow');
    expect(resolveToolApproval({ mode: 'yolo', tool: 'workflow.node.delete', decision: del }).action).toBe('prompt');
    expect(resolveToolApproval({ mode: 'always-ask', tool: 'workflow.apply', decision: { tier: 'write' } }).action).toBe('prompt');
  });

  it('shows project + connection chips and a radiogroup that writes the same stored mode as the icon menu', async () => {
    render(<IrisAgentPanel project={{ ...createWorkflowProject('咖啡广告 30s'), id: 'project-toggle' }} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} />);
    const bar = await screen.findByTestId('agent-composer-context');
    expect(screen.getByTestId('agent-composer').contains(bar)).toBe(true);
    expect(within(bar).getByTestId('agent-context-project')).toHaveTextContent('咖啡广告 30s');
    expect(within(bar).getByTestId('agent-context-connection')).toHaveTextContent('未连接');

    const group = within(bar).getByRole('radiogroup', { name: '审批模式' });
    expect(group).toHaveAttribute('data-tone', 'calm');
    expect(within(group).getByRole('radio', { name: '询问' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: '审批模式：询问' })).toBeInTheDocument();

    fireEvent.click(within(group).getByRole('radio', { name: '完全访问' }));
    expect(group).toHaveAttribute('data-tone', 'amber');
    // 完全访问只管这段对话：不写成新对话的默认值。
    expect(readApprovalMode()).toBe('always-ask');
    // 同一个状态：权限模式按钮立即显示「完全访问」。
    expect(screen.getByRole('button', { name: '审批模式：完全访问' })).toBeInTheDocument();

    fireEvent.click(within(group).getByRole('radio', { name: '自动' }));
    expect(readApprovalMode()).toBe('write');
    fireEvent.click(within(group).getByRole('radio', { name: '询问' }));
    expect(readApprovalMode()).toBe('always-ask');
    expect(group).toHaveAttribute('data-tone', 'calm');
  });

  it('tokens only: amber is --isl-sun, rounded rectangles not pills', () => {
    expect(css).toMatch(/\.agent-approval-toggle\[data-tone='amber'\] \{[^}]*var\(--isl-sun\)/);
    expect(css).toMatch(/\.agent-approval-toggle \{[^}]*border-radius: var\(--isl-r-sm\)/);
    expect(css).not.toMatch(/999px|border-radius: \d+px|#[0-9a-f]{3,8}\b|rgba?\(/i);
  });
});
