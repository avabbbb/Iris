// 子 Agent 写档（2026-12-09）：lane 能移动节点、建 HTML 节点，全部经画布写入协调器；
// 同节点并发写被协调器拒绝（REVISION_CONFLICT）；不能生成、运行、删除；只能动派给自己的节点。
import { beforeEach, describe, expect, it } from 'vitest';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import type { WorkflowNode } from '../components/workflow/types';
import { CoalescedCanvasProjectCoordinator, CoordinatorSubagentDispatcher } from '../services/subagentDelegation';
import { createModelSubagentWorker, SUBAGENT_TOOL_NAMES, type SubagentModelClient } from '../services/subagentWorker';
import { CODE_PROJECT_NODE_TYPE } from '../services/codeProject';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';

const ids = Array.from({ length: 4 }, (_, i) => `n${i + 1}`);
function seed() {
  const project = createWorkflowProject('lane 写档');
  project.nodes = ids.map(id => ({ id, type: 'image', title: id, position: { x: 0, y: 0 }, width: 200, height: 200, metadata: {} } as unknown as WorkflowNode));
  useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
  return project.id;
}
const latest = (id: string) => useWorkflowStore.getState().projects.find(project => project.id === id)!;
const coordinatorFor = (id: string) => new CoalescedCanvasProjectCoordinator({ getProject: () => latest(id), commitProject: next => useWorkflowStore.getState().updateProject(id, next) });
function scripted(replies: string[]): SubagentModelClient & { prompts: string[] } {
  const prompts: string[] = [];
  const fn = (async ({ prompt }: { prompt: string }) => {
    prompts.push(prompt);
    const text = replies.shift();
    return { ok: true as const, text: text ?? '{"done": true, "summary": "完成"}' };
  }) as SubagentModelClient & { prompts: string[] };
  fn.prompts = prompts;
  return fn;
}

describe('sub-agent write tier', () => {
  beforeEach(() => { useCanvasAgentStore.setState({ subRuns: {} }); });

  it('has no generate / run / delete tool', () => {
    expect(SUBAGENT_TOOL_NAMES).toEqual(['read_canvas', 'read_node', 'write_note', 'update_prompt', 'move_nodes', 'create_html_node']);
    expect(SUBAGENT_TOOL_NAMES.some(name => /generate|run|delete|upscale/.test(name))).toBe(false);
  });

  it('two lanes run in parallel: one lays out its nodes, the other builds an HTML node; both land through the coordinator', async () => {
    const id = seed();
    const coordinator = coordinatorFor(id);
    const layoutModel = scripted([
      '{"say": "排成一行", "tool": "move_nodes", "args": {"positions": [{"nodeId": "n1", "x": 0, "y": 0}, {"nodeId": "n2", "x": 240, "y": 0}]}}',
      '{"done": true, "summary": "排好了 2 个"}',
    ]);
    const htmlModel = scripted([
      '{"tool": "create_html_node", "args": {"title": "眨眼动画", "html": "<!doctype html><style>@keyframes b{50%{transform:scaleY(.1)}}</style><svg viewBox=\\"0 0 10 10\\"><circle r=\\"4\\" cx=\\"5\\" cy=\\"5\\" style=\\"animation:b 2s infinite\\"/></svg>"}}',
      '{"done": true, "summary": "建好了"}',
    ]);
    let counter = 0;
    const worker = (model: SubagentModelClient) => createModelSubagentWorker({ model, getProject: () => coordinator.getLatestProject(), getApproval: () => ({ mode: 'write' }), newNodeId: () => `html_${(counter += 1)}` });
    const workers = { layout: worker(layoutModel), html: worker(htmlModel) };
    const report = await new CoordinatorSubagentDispatcher().dispatchBatch({
      tasks: [
        { id: 'layout', role: '排版', intent: '排 n1 n2', maxTier: 'write', targetNodeIds: ['n1', 'n2'] },
        { id: 'html', role: '动效', intent: '做眨眼动画', maxTier: 'write' },
      ],
      projectCoordinator: coordinator,
      worker: ctx => workers[ctx.task.id as 'layout' | 'html'](ctx),
    });
    expect(report.succeededCount).toBe(2);
    const project = latest(id);
    expect(project.nodes.find(node => node.id === 'n2')!.position).toEqual({ x: 240, y: 0 });
    const html = project.nodes.find(node => node.type === CODE_PROJECT_NODE_TYPE)!;
    expect(html).toMatchObject({ title: '眨眼动画', metadata: { lane: '动效', origin: 'agent' } });
    expect(html.metadata.codeProject?.revisions[0].html).toContain('@keyframes');
  });

  it('a lane cannot move nodes outside its targetNodeIds', async () => {
    const id = seed();
    const coordinator = coordinatorFor(id);
    const model = scripted(['{"tool": "move_nodes", "args": {"positions": [{"nodeId": "n3", "x": 999, "y": 0}]}}', '{"done": true, "summary": "越界被拒"}']);
    const worker = createModelSubagentWorker({ model, getProject: () => coordinator.getLatestProject(), getApproval: () => ({ mode: 'write' }) });
    await new CoordinatorSubagentDispatcher().dispatchBatch({ tasks: [{ id: 'l', role: '排版', intent: '排 n1', maxTier: 'write', targetNodeIds: ['n1'] }], projectCoordinator: coordinator, worker });
    expect(latest(id).nodes.find(node => node.id === 'n3')!.position).toEqual({ x: 0, y: 0 });
    expect(model.prompts[1]).toContain('不在派给你的范围');
  });

  it('read-only lanes do not even see the write tools', async () => {
    const id = seed();
    const coordinator = coordinatorFor(id);
    const model = scripted(['{"tool": "move_nodes", "args": {"positions": [{"nodeId": "n1", "x": 5, "y": 5}]}}']);
    const worker = createModelSubagentWorker({ model, getProject: () => coordinator.getLatestProject(), getApproval: () => ({ mode: 'yolo' }) });
    await new CoordinatorSubagentDispatcher().dispatchBatch({ tasks: [{ id: 'r', role: '检查', intent: '看看', maxTier: 'read' }], projectCoordinator: coordinator, worker });
    expect(latest(id).nodes[0].position).toEqual({ x: 0, y: 0 });
    expect(model.prompts[1]).toContain('不可用');
  });

  it('move_nodes now has a write set: a stale same-node move is rejected (REVISION_CONFLICT), a disjoint one auto-rebases', async () => {
    const id = seed();
    const coordinator = coordinatorFor(id);
    const base = coordinator.getLatestProject().draftVersion || 1;
    // 第一笔写 n1（以 base 为基线）成功；第二笔仍以旧 base 为基线写同一个 n1 → REVISION_CONFLICT
    const first = await coordinator.submitOperations({ agentId: 'a', mutationId: 'm1', expectedRevision: base, ops: [{ type: 'move_nodes', positions: [{ id: 'n1', position: { x: 10, y: 0 } }] }] as never, priority: 'canvas_agent' });
    expect(first.ok).toBe(true);
    const second = await coordinator.submitOperations({ agentId: 'b', mutationId: 'm2', expectedRevision: base, ops: [{ type: 'move_nodes', positions: [{ id: 'n1', position: { x: 20, y: 0 } }] }] as never, priority: 'canvas_agent' });
    expect(second).toMatchObject({ ok: false, code: 'REVISION_CONFLICT' });
    expect(latest(id).nodes.find(node => node.id === 'n1')!.position).toEqual({ x: 10, y: 0 });
    // 不同节点、同一旧基线：自动 Rebase 落盘
    const third = await coordinator.submitOperations({ agentId: 'c', mutationId: 'm3', expectedRevision: base, ops: [{ type: 'move_nodes', positions: [{ id: 'n4', position: { x: 30, y: 0 } }] }] as never, priority: 'canvas_agent' });
    expect(third.ok).toBe(true);
  });
});
