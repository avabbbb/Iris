// 总管规划（2026-12-08，差距报告 A1 · P3）：iris_delegate_subagent 只给意图时先弹计划卡，点「开始」才按依赖派发，结论一行回到主对话。
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import type { WorkflowNode } from '../components/workflow/types';
import { createCreativeWorkbenchTools } from '../services/creativeAgentTools';
import type { SubagentModelClient } from '../services/subagentWorker';
import type { AgentConfirmRequest } from '../services/agentSpendMandate';
import { toolApprovalFor } from '../services/agentToolPolicy';
import { confirmPlanSteps, describeAgentConfirmation } from '../components/agent/agentConfirmCopy';
import { AgentConfirmCard } from '../components/agent/AgentConfirmCard';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';

function seed() {
  const project = createWorkflowProject('规划画布');
  project.nodes = [{ id: 'shot-1', type: 'image', title: '第 1 镜', position: { x: 0, y: 0 }, width: 280, height: 180, metadata: { prompt: '清晨厨房' } } as unknown as WorkflowNode];
  useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
  return project.id;
}
const payloadOf = (result: { content: unknown[] }) => JSON.parse((result.content[0] as { text: string }).text);
const tasks = [
  { id: 'a', role: '分镜', intent: '拆 3 个镜头' },
  { id: 'b', role: '文案', intent: '写旁白', dependsOn: ['a'] },
];

describe('coordinator plan → dispatch → collect', () => {
  beforeEach(() => { useCanvasAgentStore.setState({ subRuns: {} }); });

  it('shows a plan card first, dispatches by dependency only after 开始, hands upstream results down and collects one line each', async () => {
    const id = seed();
    const prompts: string[] = [];
    const model: SubagentModelClient = async ({ system, prompt }) => {
      prompts.push(prompt);
      return { ok: true, text: system.includes('角色：分镜') ? '{"done": true, "summary": "拆成清晨 / 拉花 / 雨天三镜"}' : '{"done": true, "summary": "旁白三句写好了"}' };
    };
    const confirm = vi.fn(async (_summary: string, _request?: AgentConfirmRequest) => true as never);
    const tool = createCreativeWorkbenchTools({ projectId: id, confirm, getApproval: () => ({ mode: 'write' }), subagentModel: () => model }).find(item => item.name === 'iris_delegate_subagent')!;
    const payload = payloadOf(await tool.execute('call-1', { goal: '做一支 18 秒咖啡短片', tasks }, new AbortController().signal));

    expect(confirm).toHaveBeenCalledTimes(1);
    const [summary, request] = confirm.mock.calls[0];
    expect(summary).toBe('按计划派 2 个子 Agent：做一支 18 秒咖啡短片');
    expect(request).toMatchObject({ kind: 'other', command: 'iris_delegate_subagent', args: { plan: { goal: '做一支 18 秒咖啡短片', layers: [['a'], ['b']], concurrency: 1 } } });
    expect(confirmPlanSteps(request)).toEqual(['① 分镜 · 拆 3 个镜头', '② 文案 · 写旁白（等 ①）']);

    expect(payload.ok).toBe(true);
    expect(payload.plan.layers).toEqual([['a'], ['b']]);
    expect(payload.collapsedReceipts).toEqual(['[DONE] 分镜 · 拆成清晨 / 拉花 / 雨天三镜', '[DONE] 文案 · 旁白三句写好了']);
    // 下游拿到了上游的结论；上游先跑
    expect(prompts[0]).not.toContain('上游已经做完');
    expect(prompts[1]).toContain('上游已经做完：\n- 分镜：拆成清晨 / 拉花 / 雨天三镜');
  });

  it('a no on the plan card dispatches nothing', async () => {
    const id = seed();
    const model = vi.fn<SubagentModelClient>();
    const tool = createCreativeWorkbenchTools({ projectId: id, confirm: async () => false as never, subagentModel: () => model }).find(item => item.name === 'iris_delegate_subagent')!;
    const payload = payloadOf(await tool.execute('call-2', { tasks }, new AbortController().signal));
    expect(payload).toMatchObject({ ok: false, cancelled: true });
    expect(model).not.toHaveBeenCalled();
    expect(useCanvasAgentStore.getState().subRuns).toEqual({});
  });

  it('cycles and unknown dependencies are refused before any card', async () => {
    const id = seed();
    const confirm = vi.fn();
    const tool = createCreativeWorkbenchTools({ projectId: id, confirm }).find(item => item.name === 'iris_delegate_subagent')!;
    const cycle = payloadOf(await tool.execute('c', { tasks: [{ id: 'a', role: 'x', intent: 'x', dependsOn: ['b'] }, { id: 'b', role: 'y', intent: 'y', dependsOn: ['a'] }] }, new AbortController().signal));
    expect(cycle).toMatchObject({ ok: false, isError: true });
    expect(cycle.message).toMatch(/循环依赖/);
    const unknown = payloadOf(await tool.execute('d', { tasks: [{ id: 'a', role: 'x', intent: 'x', dependsOn: ['zzz'] }] }, new AbortController().signal));
    expect(unknown.message).toContain('zzz');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('without a model the plan still asks, then each step fails with the clear message (no crash)', async () => {
    const id = seed();
    const tool = createCreativeWorkbenchTools({ projectId: id, confirm: async () => true as never }).find(item => item.name === 'iris_delegate_subagent')!;
    const payload = payloadOf(await tool.execute('e', { tasks }, new AbortController().signal));
    expect(payload.ok).toBe(false);
    expect(payload.results[0]).toMatchObject({ status: 'error' });
    expect(payload.results[0].summary).toContain('没有可用的对话模型');
    expect(payload.results[1].summary).toMatch(/上游依赖/);
  });

  it('dispatching intent-only helpers is read-tier (the plan card is the gate); pre-written operations keep their gates', () => {
    expect(toolApprovalFor('iris_delegate_subagent', { tasks: [{ maxTier: 'write', role: 'a', intent: 'b' }] })).toEqual({ tier: 'read' });
    expect(toolApprovalFor('iris_delegate_subagent', { tasks: [{ operations: [{ type: 'add_node' }] }] })).toEqual({ tier: 'write' });
  });

  it('the confirm card lists the steps and the primary says 开始', () => {
    const request: AgentConfirmRequest = { kind: 'other', command: 'iris_delegate_subagent', args: { plan: { goal: '示例 · 咖啡短片', steps: [{ id: 'a', role: '分镜', intent: '拆镜头', dependsOn: [], maxTier: 'read' }, { id: 'b', role: '文案', intent: '写旁白', dependsOn: ['a'], maxTier: 'write' }], layers: [['a'], ['b']], concurrency: 1 } } };
    expect(describeAgentConfirmation(request, [], 'zho')).toEqual({ title: '按计划派 2 个子 Agent：示例 · 咖啡短片', detail: '2 步 · 最多同时 1 个 · 子 Agent 不会生成、不会删除' });
    render(<AgentConfirmCard summary="" request={request} nodes={[]} language="zho" mandateTasks={3} onMandateTasksChange={vi.fn()} onDecide={vi.fn()} />);
    expect(screen.getByTestId('agent-confirm-plan').textContent).toBe('① 分镜 · 拆镜头② 文案 · 写旁白（等 ①）');
    expect(screen.getByRole('button', { name: /^开始/ })).toBeInTheDocument();
  });

  // 2026-12-14：计划路径也要带共享背景，并把步数用完的子任务如实标成 partial。
  it('plan path passes the shared context to every step and marks a step that ran out of steps as partial', async () => {
    const id = seed();
    const prompts: string[] = [];
    const model: SubagentModelClient = async ({ system, prompt }) => {
      prompts.push(prompt);
      if (system.includes('角色：分镜') && !prompt.includes('不许再调工具')) return { ok: true, text: '我先想想' }; // 连续答非所问 → 提前收尾
      if (prompt.includes('不许再调工具')) return { ok: true, text: '{"done": true, "summary": "只拆了 1 镜"}' };
      return { ok: true, text: '{"done": true, "summary": "旁白写好了"}' };
    };
    const confirm = vi.fn(async (_summary: string, _request?: AgentConfirmRequest) => true as never);
    const tool = createCreativeWorkbenchTools({ projectId: id, confirm, getApproval: () => ({ mode: 'write' }), subagentModel: () => model }).find(item => item.name === 'iris_delegate_subagent')!;
    const payload = payloadOf(await tool.execute('call-ctx', { goal: '咖啡短片', context: '暖色、胶片颗粒、18 秒', tasks }, new AbortController().signal));

    expect(confirm.mock.calls[0][1]?.reason).toContain('共享背景：暖色、胶片颗粒、18 秒');
    expect(prompts.every(p => p.startsWith('背景（这批子任务共享）：暖色、胶片颗粒、18 秒'))).toBe(true);
    expect(payload.results[0]).toMatchObject({ id: 'a', status: 'partial', summary: '只拆了 1 镜' });
    expect(payload.collapsedReceipts[0]).toMatch(/^\[PARTIAL\] 分镜 · 只拆了 1 镜$/);
    expect(prompts.find(p => p.includes('任务：写旁白'))).toContain('分镜：（未完成）只拆了 1 镜');
    expect(payload.results[1].status).toBe('done');
  });
});
