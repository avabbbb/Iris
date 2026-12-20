// Raycast taste 审批余项（2026-12-20）：全部拒绝、打字改方向、按对话的权限模式（询问 / 自动 / 完全访问）、「只在这个项目」的始终允许。
// 守住本地访问 P0：本机写入 / 执行 / 委派在任何模式下都逐次确认，委派（无人值守）回合直接拒绝，也不能存成项目授权。
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentConfirmCard } from '../components/agent/AgentConfirmCard';
import { APPROVAL_TOGGLE } from '../components/agent/AgentComposerContext';
import { PERMISSION_MODES, PermissionModePicker, permissionModeTone } from '../components/agent/AgentComposerExtras';
import { IrisAgentPanel, steerDenialNote } from '../components/agent/IrisAgentPanel';
import { approvalScopeNote } from '../components/agent/agentApprovalGrants';
import { denyAllPendingConfirmations, type ConfirmationQueue } from '../components/agent/agentPanelState';
import { AgentApprovalGrantsSection } from '../components/settings/AgentApprovalGrantsSection';
import { createWorkflowProject } from '../components/workflow/store';
import {
  addProjectGrant,
  approvalModeForSession,
  hasProjectGrant,
  projectGrantAllowed,
  readApprovalMode,
  readProjectGrants,
  readSessionApprovalMode,
  rememberDefaultApprovalMode,
  resolveToolApproval,
  revokeProjectGrant,
  sessionGrantKey,
  toolApprovalFor,
  writeApprovalMode,
  writeSessionApprovalMode,
} from '../services/agentToolPolicy';
import type { AgentConfirmRequest } from '../services/agentSpendMandate';
import { getManagedAgentConnection } from '../services/managedAgentConnection';
import type * as BrowserAgentKernelModule from '../services/browserAgentKernel';
import type { AgentConfirmVerdict } from '../services/runApproval';
import { useAgentApprovalGrantsStore } from '../stores/useAgentApprovalGrantsStore';
import { createLocalAccessAgentTools, type LocalAccessToolClient } from '../services/localAccessAgentTools';
import { getLocalAccessToolSpecs } from '../tools/iris/agent-tools.js';
import { LOCAL_EXEC_NETWORK_REASON, LOCAL_EXEC_REASON } from '../services/agentToolPolicy';

const spies = vi.hoisted(() => ({
  send: vi.fn(async (_text: string) => undefined as unknown),
  steer: vi.fn((_text: string, _images?: unknown, _id?: string) => true),
  confirm: null as null | ((summary: string, request?: unknown) => Promise<unknown>),
  listeners: new Set<(event: { type: string; [key: string]: unknown }) => void>(),
}));

vi.mock('../services/managedAgentConnection', () => ({ getManagedAgentConnection: vi.fn() }));
vi.mock('../services/browserAgentKernel', async importOriginal => {
  const actual = await importOriginal<typeof BrowserAgentKernelModule>();
  class StubKernel {
    constructor(options: { projectId: string; confirm?: (summary: string, request?: unknown) => Promise<unknown> }) {
      spies.confirm = options.confirm ?? null;
      const base: Record<string, unknown> = {
        openSession: async () => undefined,
        snapshot: async () => ({ sessionId: 'session-approvals', projectId: options.projectId, running: false, messages: [] }),
        subscribe: (listener: (event: { type: string }) => void) => { spies.listeners.add(listener); return () => spies.listeners.delete(listener); },
        close: async () => undefined,
        send: (text: string) => spies.send(text),
        steer: (text: string, images?: unknown, id?: string) => spies.steer(text, images, id),
        withdrawSteer: () => true,
        takePendingSteers: () => [],
        cancel: () => undefined,
        listSessions: async () => [],
      };
      return new Proxy(base, { get: (target, prop) => (prop in target ? target[prop as string] : prop === 'then' ? undefined : async () => []) }) as unknown as StubKernel;
    }
  }
  return { ...actual, BrowserAgentKernel: StubKernel };
});

const key = {
  id: 'key-hark', provider: 'openai', key: 'sk-test', status: 'ok',
  routeMappings: [{ routeId: 'hark', order: 0, target: { kind: 'runtime-capability', capability: 'agent-text' } }],
  createdAt: 1, updatedAt: 1,
} as never;

const writeRequest: AgentConfirmRequest = { kind: 'other', command: 'workflow.apply', tool: 'workflow.apply', tier: 'write', grantable: true };
const localExecRequest = { kind: 'other', command: 'iris_local_exec', tool: 'iris_local_exec', tier: 'exec', grantable: false, reason: '在本机执行命令', args: { runtime: 'node', args: ['build.js'], grantId: 'g1' } } as unknown as AgentConfirmRequest;

beforeEach(() => {
  localStorage.clear();
  useAgentApprovalGrantsStore.setState({ sessionGrants: [], mandate: null, sessionMode: null, sessionTitle: '' });
});

describe('policy: per-session mode and project-only grants', () => {
  it('a session remembers its own mode; unknown sessions use the default; Full Access never becomes the default', () => {
    writeApprovalMode('always-ask');
    writeSessionApprovalMode('p1', 's-a', 'yolo');
    writeSessionApprovalMode('p1', 's-b', 'write');
    expect(readSessionApprovalMode('p1', 's-a')).toBe('yolo');
    expect(approvalModeForSession('p1', 's-b')).toBe('write');
    expect(readSessionApprovalMode('p1', 's-c')).toBeUndefined();
    expect(approvalModeForSession('p1', 's-c')).toBe('always-ask');
    expect(approvalModeForSession('p2', 's-a')).toBe('always-ask');
    rememberDefaultApprovalMode('yolo');
    expect(readApprovalMode()).toBe('always-ask');
    rememberDefaultApprovalMode('write');
    expect(readApprovalMode()).toBe('write');
  });

  it('Full Access (yolo) still asks for deletes, ungranted paid runs and every local write / exec / delegate; headless delegation denies them', () => {
    const ask = (tool: string, args: Record<string, unknown> = {}) => resolveToolApproval({ mode: 'yolo', tool, decision: toolApprovalFor(tool, args), userPolicy: { [tool]: 'allow' }, isGranted: () => true }).action;
    expect(ask('workflow.node.delete', { nodeId: 'n1' })).toBe('prompt');
    expect(resolveToolApproval({ mode: 'yolo', tool: 'workflow.node.run', decision: toolApprovalFor('workflow.node.run', {}) }).action).toBe('prompt');
    expect(ask('iris_local_write')).toBe('prompt');
    expect(ask('iris_local_exec')).toBe('prompt');
    expect(ask('iris_local_delegate')).toBe('prompt');
    expect(resolveToolApproval({ mode: 'yolo', headless: true, tool: 'iris_local_exec', decision: toolApprovalFor('iris_local_exec') }).action).toBe('deny');
    expect(resolveToolApproval({ mode: 'yolo', tool: 'workflow.apply', decision: toolApprovalFor('workflow.apply', { operations: [] }) }).action).toBe('allow');
  });

  it('project grants: saved per project, revocable, and refuse local write / exec tools', () => {
    const editKey = sessionGrantKey('workflow.apply', 'write');
    expect(addProjectGrant({ projectId: 'p1', key: editKey, label: '修改画布', grantedAt: 10 })).toBe(true);
    expect(hasProjectGrant('p1', editKey)).toBe(true);
    expect(hasProjectGrant('p2', editKey)).toBe(false);
    expect(readProjectGrants()).toEqual([{ projectId: 'p1', key: editKey, label: '修改画布', grantedAt: 10 }]);
    for (const tool of ['iris_local_write', 'iris_local_exec', 'iris_local_delegate']) {
      const localKey = sessionGrantKey(tool, 'exec');
      expect(projectGrantAllowed(localKey)).toBe(false);
      expect(addProjectGrant({ projectId: 'p1', key: localKey, label: tool, grantedAt: 1 })).toBe(false);
      expect(hasProjectGrant('p1', localKey)).toBe(false);
    }
    // 一条项目授权只在「按 tier 询问」那一步生效：在询问模式下放行修改画布，但删除仍然问。
    const isGranted = (tool: string, tier: 'read' | 'write' | 'exec') => hasProjectGrant('p1', sessionGrantKey(tool, tier));
    expect(resolveToolApproval({ mode: 'always-ask', tool: 'workflow.apply', decision: toolApprovalFor('workflow.apply', { operations: [] }), isGranted }).action).toBe('allow');
    expect(resolveToolApproval({ mode: 'always-ask', tool: 'workflow.apply', decision: toolApprovalFor('workflow.apply', { operations: [{ type: 'delete_nodes', ids: ['a'] }] }), isGranted }).action).toBe('prompt');
    revokeProjectGrant('p1', editKey);
    expect(hasProjectGrant('p1', editKey)).toBe(false);
    expect(readProjectGrants()).toEqual([]);
    expect(approvalScopeNote('project', 'zho', '咖啡海报')).toBe('只在这个项目「咖啡海报」 · 存在这台设备上');
  });
});

describe('confirm card: deny all, type-to-steer hint, project scope', () => {
  it('deny-all resolves the current and every queued approval with the same verdict', () => {
    const resolved: AgentConfirmVerdict[] = [];
    const item = () => ({ resolve: (verdict: AgentConfirmVerdict) => { resolved.push(verdict); } });
    const queue: ConfirmationQueue<ReturnType<typeof item>> = { current: item(), waiting: [item(), item()] };
    expect(denyAllPendingConfirmations(queue, { approved: false, note: '改成横版' })).toBe(3);
    expect(queue).toEqual({ current: undefined, waiting: [] });
    expect(resolved).toEqual([{ approved: false, note: '改成横版' }, { approved: false, note: '改成横版' }, { approved: false, note: '改成横版' }]);
    expect(steerDenialNote('zho')).toContain('没有批准');
  });

  it('shows 全部拒绝 only with a queue, the steer hint under the card, and 这个项目里不再询问 for grantable asks', () => {
    const onDecide = vi.fn();
    const onDenyAll = vi.fn();
    const { unmount } = render(<AgentConfirmCard summary="" request={writeRequest} nodes={[]} language="zho" mandateTasks={3} onMandateTasksChange={vi.fn()} onDecide={onDecide} onDenyAll={onDenyAll} queued={2} offerProjectScope steerHint />);
    const card = screen.getByTestId('agent-confirm');
    fireEvent.click(within(card).getByRole('button', { name: '全部拒绝（3）' }));
    expect(onDenyAll).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('agent-confirm-steer-hint')).toHaveTextContent('直接打字 = 拒绝并告诉它怎么改');
    fireEvent.click(within(card).getByRole('button', { name: /这个项目里不再询问「修改画布」/ }));
    expect(onDecide).toHaveBeenLastCalledWith(true, 'project');
    expect(card).toHaveTextContent('↑↓ 或 1–4 选择');
    unmount();
    render(<AgentConfirmCard summary="" request={writeRequest} nodes={[]} language="zho" mandateTasks={3} onMandateTasksChange={vi.fn()} onDecide={vi.fn()} onDenyAll={onDenyAll} queued={0} offerProjectScope />);
    expect(screen.queryByTestId('agent-confirm-deny-all')).toBeNull();
    expect(screen.queryByTestId('agent-confirm-steer-hint')).toBeNull();
  });

  it('never offers a project scope for local exec, deletes or paid generation', () => {
    const cases: AgentConfirmRequest[] = [
      localExecRequest,
      { kind: 'destructive', command: 'workflow.node.delete', tier: 'exec', args: { nodeIds: ['n1'] } },
      { kind: 'generation', command: 'workflow.node.run', gates: [] },
    ];
    for (const request of cases) {
      const { unmount } = render(<AgentConfirmCard summary="x" request={request} offerMandate={request.kind === 'generation'} nodes={[]} language="zho" mandateTasks={3} onMandateTasksChange={vi.fn()} onDecide={vi.fn()} offerProjectScope />);
      expect(screen.getByTestId('agent-confirm')).not.toHaveTextContent('这个项目里不再询问');
      unmount();
    }
  });
});

describe('permission mode control', () => {
  it('Ask / Auto / Full Access map onto always-ask / write / yolo, with a visible label and tone', () => {
    expect(PERMISSION_MODES.map(item => [item.en, item.zho, item.mode])).toEqual([['Ask', '询问', 'always-ask'], ['Auto', '自动', 'write'], ['Full Access', '完全访问', 'yolo']]);
    expect(APPROVAL_TOGGLE.map(item => item.zho)).toEqual(['询问', '自动', '完全访问']);
    expect(permissionModeTone('yolo')).toBe('hot');
    const onSelect = vi.fn();
    const onOpenChange = vi.fn();
    const { rerender } = render(<PermissionModePicker mode="always-ask" open={false} onOpenChange={onOpenChange} onSelect={onSelect} language="zho" ariaName="审批模式" />);
    const trigger = screen.getByRole('button', { name: '审批模式：询问' });
    expect(trigger).toHaveTextContent('询问');
    fireEvent.click(trigger);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    rerender(<PermissionModePicker mode="always-ask" open onOpenChange={onOpenChange} onSelect={onSelect} language="zho" ariaName="审批模式" />);
    fireEvent.click(screen.getByRole('menuitem', { name: /^完全访问/ }));
    expect(onSelect).toHaveBeenCalledWith('yolo');
    rerender(<PermissionModePicker mode="yolo" open={false} onOpenChange={onOpenChange} onSelect={onSelect} language="zho" ariaName="审批模式" />);
    expect(screen.getByTestId('agent-permission-mode')).toHaveAttribute('data-tone', 'hot');
    expect(screen.getByRole('button', { name: '审批模式：完全访问' })).toBeInTheDocument();
  });

  it('settings list shows a loosened session mode (back to Ask) and project grants with their scope', () => {
    const reset = vi.fn();
    const unregister = useAgentApprovalGrantsStore.getState().register({ revokeSessionGrant: vi.fn(), revokeMandate: vi.fn(), resetSessionMode: reset });
    useAgentApprovalGrantsStore.setState({ sessionMode: 'yolo', sessionTitle: '海报' });
    addProjectGrant({ projectId: 'p1', key: sessionGrantKey('workflow.apply', 'write'), label: '修改画布', grantedAt: 5 });
    render(<AgentApprovalGrantsSection language="zho" />);
    const section = screen.getByTestId('agent-approval-grants');
    expect(section).toHaveTextContent('权限模式 · 完全访问');
    expect(section).toHaveTextContent('只在这个项目');
    expect(section).not.toHaveTextContent('目前没有「只在这个项目」');
    fireEvent.click(within(section).getByRole('button', { name: '改回询问' }));
    expect(reset).toHaveBeenCalled();
    fireEvent.click(within(section).getByRole('button', { name: '撤销：修改画布（项目）' }));
    expect(hasProjectGrant('p1', sessionGrantKey('workflow.apply', 'write'))).toBe(false);
    unregister();
  });
});

describe('panel: deny all, type-to-steer, per-session mode', () => {
  beforeEach(() => {
    spies.send.mockReset();
    spies.steer.mockReset().mockReturnValue(true);
    spies.listeners.clear();
    spies.confirm = null;
    vi.mocked(getManagedAgentConnection).mockResolvedValue(null as never);
  });
  afterEach(() => vi.clearAllMocks());

  async function mountWithApprovals(title: string, count: number) {
    spies.send.mockImplementation(() => new Promise(() => undefined));
    const project = { ...createWorkflowProject(title), id: `project-${title}` };
    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} userApiKeys={[key]} />);
    const composer = await screen.findByLabelText('开始你的创作，或者 @ 引用工作流/节点/资源') as HTMLTextAreaElement;
    await waitFor(() => expect(composer).toBeEnabled());
    fireEvent.change(composer, { target: { value: '做一张海报' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await waitFor(() => expect(spies.send).toHaveBeenCalledTimes(1));
    expect(spies.confirm).toBeTypeOf('function');
    const verdicts: Array<Promise<unknown>> = [];
    act(() => { for (let index = 0; index < count; index += 1) verdicts.push(spies.confirm!(`第 ${index + 1} 项`, writeRequest)); });
    await screen.findByTestId('agent-confirm');
    return { composer, verdicts, project };
  }

  it('全部拒绝 denies the shown card and the queued ones (sub-agent asks queue on the same card)', async () => {
    const { verdicts } = await mountWithApprovals('deny-all', 3);
    fireEvent.click(screen.getByRole('button', { name: '全部拒绝（3）' }));
    await expect(Promise.all(verdicts)).resolves.toEqual([false, false, false]);
    await waitFor(() => expect(screen.queryByTestId('agent-confirm')).toBeNull());
  });

  it('typing while an approval waits denies it with a note and sends the text as a steer', async () => {
    const { composer, verdicts } = await mountWithApprovals('steer', 2);
    expect(screen.getByTestId('agent-confirm-steer-hint')).toHaveTextContent('直接打字 = 拒绝并告诉它怎么改');
    fireEvent.change(composer, { target: { value: '别改画布，先给我三个方案' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    expect(spies.steer).toHaveBeenCalledTimes(1);
    expect(spies.steer.mock.calls[0][0]).toContain('别改画布，先给我三个方案');
    const results = await Promise.all(verdicts);
    expect(results).toHaveLength(2);
    for (const verdict of results) expect(verdict).toEqual({ approved: false, note: steerDenialNote('zho') });
    await waitFor(() => expect(screen.queryByTestId('agent-confirm')).toBeNull());
  });

  it('这个项目里不再询问 saves a project grant that covers the queued card of the same kind', async () => {
    const { verdicts, project } = await mountWithApprovals('project-scope', 2);
    fireEvent.click(screen.getByRole('button', { name: /这个项目里不再询问/ }));
    await expect(Promise.all(verdicts)).resolves.toEqual([true, true]);
    expect(hasProjectGrant(project.id, sessionGrantKey('workflow.apply', 'write'))).toBe(true);
  });

  it('the composer shows the mode by name and remembers Full Access for this conversation only', async () => {
    writeApprovalMode('always-ask');
    const project = { ...createWorkflowProject('mode'), id: 'project-mode' };
    render(<IrisAgentPanel project={project} onActivityChange={vi.fn()} onOpenSettings={vi.fn()} userApiKeys={[key]} />);
    const trigger = await screen.findByRole('button', { name: '审批模式：询问' });
    expect(trigger).toHaveTextContent('询问');
    await waitFor(() => expect(useAgentApprovalGrantsStore.getState().sessionMode).toBe('always-ask'));
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /^完全访问/ }));
    expect(screen.getByRole('button', { name: '审批模式：完全访问' })).toHaveTextContent('完全访问');
    expect(readSessionApprovalMode('project-mode', 'session-approvals')).toBe('yolo');
    expect(readApprovalMode()).toBe('always-ask');
    expect(useAgentApprovalGrantsStore.getState().sessionMode).toBe('yolo');
    // 设置里「改回询问」走面板注册的动作。
    act(() => { useAgentApprovalGrantsStore.getState().resetSessionMode(); });
    expect(screen.getByRole('button', { name: '审批模式：询问' })).toBeInTheDocument();
    expect(readSessionApprovalMode('project-mode', 'session-approvals')).toBe('always-ask');
  });
});

describe('iris_local_exec allowNetwork (hardening follow-up)', () => {
  it('the tool schema has an optional boolean allowNetwork; it is passed to the bridge only when true', async () => {
    const spec = getLocalAccessToolSpecs({ runtimeConnected: true, localAccessSupported: true, hostAllowed: true }).find((item: { name: string }) => item.name === 'iris_local_exec');
    expect(spec.inputSchema.properties.allowNetwork).toMatchObject({ type: 'boolean' });
    expect(spec.inputSchema.required).not.toContain('allowNetwork');
    const run = vi.fn(async () => ({ ok: true, exitCode: 0, elapsedMs: 1, stdout: '', stderr: '', artifacts: [] }));
    const client = { runControlledLocalExecViaBridge: run } as unknown as LocalAccessToolClient;
    const broker = { take: vi.fn(async () => 'token-1') };
    const tool = createLocalAccessAgentTools({ projectId: 'p', runtimeConnected: true, localAccessSupported: true, hostAllowed: true, client, broker }).find(item => item.name === 'iris_local_exec')!;
    await tool.execute('c1', { grantId: 'g1', runtime: 'node', args: ['fetch.js'], allowNetwork: true } as never);
    expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ grantId: 'g1', allowNetwork: true, approvalToken: 'token-1' }));
    await tool.execute('c2', { grantId: 'g1', runtime: 'node', args: ['build.js'] } as never);
    expect((run.mock.calls[1] as unknown[])[0]).not.toHaveProperty('allowNetwork');
    // 批准凭证按原参数申请：allowNetwork 进参数（Runtime 把它算进批准哈希）。
    expect(broker.take).toHaveBeenNthCalledWith(1, 'iris_local_exec', expect.objectContaining({ allowNetwork: true }));
  });

  it('the approval says it needs network, and it is still asked in Full Access and denied headless', () => {
    const decision = toolApprovalFor('iris_local_exec', { grantId: 'g1', runtime: 'node', args: ['fetch.js'], allowNetwork: true });
    expect(decision).toMatchObject({ tier: 'exec', policy: 'prompt', reason: LOCAL_EXEC_NETWORK_REASON });
    expect(toolApprovalFor('iris_local_exec', { allowNetwork: false }).reason).toBe(LOCAL_EXEC_REASON);
    expect(resolveToolApproval({ mode: 'yolo', tool: 'iris_local_exec', decision, userPolicy: { iris_local_exec: 'allow' } })).toMatchObject({ action: 'prompt', reason: LOCAL_EXEC_NETWORK_REASON });
    expect(resolveToolApproval({ mode: 'yolo', headless: true, tool: 'iris_local_exec', decision }).action).toBe('deny');
    const request = { ...localExecRequest, reason: LOCAL_EXEC_NETWORK_REASON, args: { runtime: 'node', args: ['fetch.js'], grantId: 'g1', allowNetwork: true } } as unknown as AgentConfirmRequest;
    render(<AgentConfirmCard summary="" request={request} nodes={[]} language="zho" mandateTasks={3} onMandateTasksChange={vi.fn()} onDecide={vi.fn()} offerProjectScope />);
    const card = screen.getByTestId('agent-confirm');
    expect(screen.getByTestId('agent-confirm-target')).toHaveTextContent('需要联网');
    expect(card).toHaveTextContent('在本机执行命令（需要联网）');
    expect(card).not.toHaveTextContent('这个项目里不再询问');
    expect(card).not.toHaveTextContent('本会话');
  });
});
