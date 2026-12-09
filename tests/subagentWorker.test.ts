// 子 Agent 真 worker（2026-12-08，差距报告 A2 · P2）：假的模型客户端驱动「想 → 调工具 → 汇报」循环；
// 需要询问时走确认（approve）而不是直接拒绝；没有模型时给清楚的一句话、不崩。
import { textNodeContent } from '../components/workflow/textNodeContent';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import type { WorkflowNode } from '../components/workflow/types';
import { CoalescedCanvasProjectCoordinator, CoordinatorSubagentDispatcher } from '../services/subagentDelegation';
import { createModelSubagentWorker, SUBAGENT_NO_MODEL_MESSAGE, type SubagentModelClient, type SubagentProgress } from '../services/subagentWorker';
import { createCreativeWorkbenchTools } from '../services/creativeAgentTools';
import { routeTextModelClient } from '../services/agentLlmClient';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';
import { agentRunsFrom } from '../components/agent/agentRuns';

function seed() {
  const project = createWorkflowProject('子 Agent 画布');
  project.nodes = [{ id: 'shot-1', type: 'image', title: '第 1 镜', position: { x: 0, y: 0 }, width: 280, height: 180, metadata: { prompt: '清晨厨房' } } as unknown as WorkflowNode];
  useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
  return project.id;
}
const latest = (id: string) => useWorkflowStore.getState().projects.find(project => project.id === id)!;
const coordinatorFor = (id: string) => new CoalescedCanvasProjectCoordinator({ getProject: () => latest(id), commitProject: next => useWorkflowStore.getState().updateProject(id, next) });

/** 按顺序吐出预设回复的假模型；记下每次看到的提示词。 */
function scripted(replies: string[]): SubagentModelClient & { prompts: string[] } {
  const prompts: string[] = [];
  const fn = (async ({ prompt }: { prompt: string }) => {
    prompts.push(prompt);
    const text = replies.shift();
    return text === undefined ? { ok: true as const, text: '{"done": true, "summary": "没别的了"}' } : { ok: true as const, text };
  }) as SubagentModelClient & { prompts: string[] };
  fn.prompts = prompts;
  return fn;
}

describe('sub-agent worker', () => {
  beforeEach(() => { useCanvasAgentStore.setState({ subRuns: {} }); });

  it('thinks, reads the canvas, writes a note and reports one line back (write mode: no prompt)', async () => {
    const id = seed();
    const model = scripted([
      '{"say": "先看看画布", "tool": "read_canvas", "args": {}}',
      '```json\n{"say": "给第 1 镜写个备注", "tool": "write_note", "args": {"text": "第 1 镜：加一点蒸汽", "nearNodeId": "shot-1"}}\n```',
      '{"done": true, "summary": "给第 1 镜写了备注：加一点蒸汽"}',
    ]);
    const progress: SubagentProgress[] = [];
    const approve = vi.fn();
    const coordinator = coordinatorFor(id);
    const worker = createModelSubagentWorker({ model, getProject: () => coordinator.getLatestProject(), getApproval: () => ({ mode: 'write' }), approve, onProgress: update => progress.push(update), newNodeId: () => 'note-1' });
    const report = await new CoordinatorSubagentDispatcher().dispatchBatch({ tasks: [{ id: 'w1', role: '分镜', intent: '给第 1 镜补一句备注', maxTier: 'write' }], projectCoordinator: coordinator, worker });

    expect(report.succeededCount).toBe(1);
    expect(report.collapsedReceipts[0]).toMatch(/^\[DONE\] 分镜 .* · 给第 1 镜写了备注：加一点蒸汽$/);
    expect(report.results[0].affectedNodeIds).toEqual(['note-1']);
    // 回归：画布正文（TextNodeBody 读 metadata.content）必须有字，不能只有标题有字
    const note = latest(id).nodes.find(node => node.id === 'note-1')!;
    expect(note).toMatchObject({ type: 'text', metadata: { content: '第 1 镜：加一点蒸汽' } });
    expect(textNodeContent(note.metadata)).toBe('第 1 镜：加一点蒸汽');
    // 第二步的提示词里带着第一步读到的画布
    expect(model.prompts[1]).toContain('shot-1 · image · 「第 1 镜」');
    expect(approve).not.toHaveBeenCalled();
    expect(progress.map(item => item.phase)).toEqual(['running', 'running', 'running', 'done']);
    expect(progress[2]).toMatchObject({ tool: '写备注', targetNodeIds: ['shot-1'] });
  });

  it('asks first instead of auto-rejecting: always-ask mode surfaces a confirm, a no is passed back to the model', async () => {
    const id = seed();
    const model = scripted([
      '{"tool": "update_prompt", "args": {"nodeId": "shot-1", "prompt": "雨天街角"}}',
      '{"done": true, "summary": "用户没同意改提示词，建议总管再问一次"}',
    ]);
    const progress: SubagentProgress[] = [];
    const approve = vi.fn().mockResolvedValue(false);
    const coordinator = coordinatorFor(id);
    const worker = createModelSubagentWorker({ model, getProject: () => coordinator.getLatestProject(), getApproval: () => ({ mode: 'always-ask' }), approve, onProgress: update => progress.push(update) });
    const report = await new CoordinatorSubagentDispatcher().dispatchBatch({ tasks: [{ id: 'w2', role: '改写', intent: '把第 1 镜改成雨天', maxTier: 'write' }], projectCoordinator: coordinator, worker });

    expect(approve).toHaveBeenCalledTimes(1);
    expect(approve.mock.calls[0][0]).toMatchObject({ subagentId: 'w2', role: '改写', tool: 'update_prompt', tier: 'write', args: { nodeId: 'shot-1' } });
    expect(progress.some(item => item.phase === 'waiting' && item.targetNodeIds?.includes('shot-1'))).toBe(true);
    expect(model.prompts[1]).toContain('用户拒绝了');
    expect(latest(id).nodes[0].metadata.prompt).toBe('清晨厨房');
    expect(report.results[0].status).toBe('done');

    // 同意了就真的改
    const yes = createModelSubagentWorker({ model: scripted(['{"tool": "update_prompt", "args": {"nodeId": "shot-1", "prompt": "雨天街角"}}']), getProject: () => coordinator.getLatestProject(), getApproval: () => ({ mode: 'always-ask' }), approve: vi.fn().mockResolvedValue(true) });
    await new CoordinatorSubagentDispatcher().dispatchBatch({ tasks: [{ id: 'w3', role: '改写', intent: '把第 1 镜改成雨天', maxTier: 'write' }], projectCoordinator: coordinator, worker: yes });
    expect(latest(id).nodes[0].metadata.prompt).toBe('雨天街角');
  });

  it('read-only sub-agents only get the read tools; no approve = fail closed', async () => {
    const id = seed();
    const model = scripted(['{"tool": "write_note", "args": {"text": "x"}}', '{"tool": "update_prompt", "args": {"nodeId": "shot-1", "prompt": "y"}}']);
    const coordinator = coordinatorFor(id);
    const worker = createModelSubagentWorker({ model, getProject: () => coordinator.getLatestProject(), maxSteps: 3 });
    const report = await new CoordinatorSubagentDispatcher().dispatchBatch({ tasks: [{ id: 'r1', role: '检查', intent: '只看看', maxTier: 'read' }], projectCoordinator: coordinator, worker });
    expect(model.prompts[1]).toContain('不可用（只能用：read_canvas / read_node）');
    expect(latest(id).nodes).toHaveLength(1);
    expect(report.results[0].status).toBe('done');

    const writer = createModelSubagentWorker({ model: scripted(['{"tool": "write_note", "args": {"text": "x"}}']), getProject: () => coordinator.getLatestProject() });
    const blocked = await new CoordinatorSubagentDispatcher().dispatchBatch({ tasks: [{ id: 'r2', role: '写', intent: '写备注', maxTier: 'write' }], projectCoordinator: coordinator, worker: writer });
    expect(latest(id).nodes).toHaveLength(1);
    expect(blocked.results[0].status).toBe('done');
  });

  it('without a model it reports a clear blocked receipt instead of crashing', async () => {
    const id = seed();
    const progress: SubagentProgress[] = [];
    const coordinator = coordinatorFor(id);
    const worker = createModelSubagentWorker({ model: null, getProject: () => coordinator.getLatestProject(), onProgress: update => progress.push(update) });
    const report = await new CoordinatorSubagentDispatcher().dispatchBatch({ tasks: [{ id: 'n1', role: '分镜', intent: '拆镜头' }], projectCoordinator: coordinator, worker });
    expect(report.blockedCount).toBe(1);
    expect(report.results[0]).toMatchObject({ status: 'blocked', errorCode: 'SUBAGENT_NO_MODEL', errorMessage: SUBAGENT_NO_MODEL_MESSAGE });
    expect(progress.at(-1)).toMatchObject({ phase: 'error', summary: SUBAGENT_NO_MODEL_MESSAGE });
    // 线路客户端没有线路时同样不抛
    await expect(routeTextModelClient(null)({ system: '', prompt: '', signal: new AbortController().signal })).resolves.toMatchObject({ ok: false, reason: 'no_route' });
  });

  it('pre-written operations that need a yes go to the confirm card when one is wired; deletes stay blocked by the tier cap', async () => {
    const id = seed();
    const coordinator = coordinatorFor(id);
    const addNote = { type: 'add_node', node: { id: 'pre-1', type: 'text', title: '备注', position: { x: 400, y: 0 }, width: 280, height: 160, metadata: { text: '示例' } } } as never;
    const approve = vi.fn().mockResolvedValue(true);
    const asking = new CoordinatorSubagentDispatcher({ approvalMode: 'always-ask' });
    const report = await asking.dispatchBatch({ tasks: [{ role: '备注', intent: '加一条备注', maxTier: 'write', operations: [addNote] }], projectCoordinator: coordinator, approve });
    expect(approve).toHaveBeenCalledWith(expect.objectContaining({ tier: 'write', task: expect.objectContaining({ role: '备注' }) }));
    expect(report.succeededCount).toBe(1);
    expect(latest(id).nodes.map(node => node.id)).toContain('pre-1');

    // 用户说不：记成 blocked，画布不动
    const no = await asking.dispatchBatch({ tasks: [{ role: '备注', intent: '再加一条', maxTier: 'write', operations: [{ ...(addNote as object), node: { ...(addNote as { node: object }).node, id: 'pre-2' } } as never] }], projectCoordinator: coordinator, approve: vi.fn().mockResolvedValue(false) });
    expect(no.results[0]).toMatchObject({ status: 'blocked', errorCode: 'SUBAGENT_POLICY_BLOCKED', errorMessage: '用户没有批准这一步' });
    expect(latest(id).nodes.map(node => node.id)).not.toContain('pre-2');

    // 删除是 exec 级，超过子 Agent 的 write 上限：有确认入口也直接拒绝，不弹卡
    const ask = vi.fn().mockResolvedValue(true);
    const del = await asking.dispatchBatch({ tasks: [{ role: '清理', intent: '删掉第 1 镜', maxTier: 'write', operations: [{ type: 'delete_nodes', ids: ['shot-1'] } as never] }], projectCoordinator: coordinator, approve: ask });
    expect(ask).not.toHaveBeenCalled();
    expect(del.results[0]).toMatchObject({ status: 'blocked', errorCode: 'SUBAGENT_POLICY_BLOCKED' });
  });
});

describe('iris_delegate_subagent wiring', () => {
  beforeEach(() => { useCanvasAgentStore.setState({ subRuns: {} }); });

  it('runs the real worker, reports progress into the shared AgentRun state and returns the result to the main chat', async () => {
    const id = seed();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const model: SubagentModelClient = async ({ prompt }) => {
      if (!prompt.includes('已经做过的步骤')) return { ok: true, text: '{"say": "看一下第 1 镜", "tool": "read_node", "args": {"nodeId": "shot-1"}}' };
      await gate;
      return { ok: true, text: '{"done": true, "summary": "第 1 镜是清晨厨房，提示词够用"}' };
    };
    const tool = createCreativeWorkbenchTools({ projectId: id, getApproval: () => ({ mode: 'write' }), subagentModel: () => model }).find(item => item.name === 'iris_delegate_subagent')!;
    const pending = tool.execute('call-1', { tasks: [{ id: 'sub-a', role: '审片', intent: '看看第 1 镜' }] }, new AbortController().signal);
    await vi.waitFor(() => expect(useCanvasAgentStore.getState().subRuns['sub-a']).toMatchObject({ phase: 'running', tool: '查看节点', targetNodeIds: ['shot-1'], projectId: id }));
    const runs = agentRunsFrom({ main: null, live: {}, subs: useCanvasAgentStore.getState().subRuns, projectId: id });
    expect(runs).toEqual([expect.objectContaining({ kind: 'sub', parentId: 'main', phase: 'running', task: '审片 · 看看第 1 镜', targetNodeIds: ['shot-1'] })]);
    expect(runs[0].name).toMatch(/^奶蛙 \d+ 号$/);
    release();
    const result = await pending;
    const payload = JSON.parse((result.content[0] as { text: string }).text);
    expect(payload.ok).toBe(true);
    expect(payload.report.collapsedReceipts[0]).toMatch(/第 1 镜是清晨厨房，提示词够用$/);
    expect(useCanvasAgentStore.getState().subRuns['sub-a']).toMatchObject({ phase: 'done' });
    // 做完的子 Agent 不占任务条
    expect(agentRunsFrom({ main: null, live: {}, subs: useCanvasAgentStore.getState().subRuns, projectId: id })).toEqual([]);
  });

  it('with no model configured the tool answers with a clear message (no crash)', async () => {
    const id = seed();
    const tool = createCreativeWorkbenchTools({ projectId: id }).find(item => item.name === 'iris_delegate_subagent')!;
    const result = await tool.execute('call-2', { tasks: [{ id: 'sub-b', role: '分镜', intent: '拆镜头' }] }, new AbortController().signal);
    const payload = JSON.parse((result.content[0] as { text: string }).text);
    expect(payload.ok).toBe(false);
    expect(payload.report.collapsedReceipts[0]).toContain('没有可用的对话模型');
    expect(useCanvasAgentStore.getState().subRuns['sub-b']).toMatchObject({ phase: 'error' });
  });
});

describe('textNodeContent（文字节点正文）', () => {
  it('优先读 metadata.content', () => {
    expect(textNodeContent({ content: '新正文', text: '旧正文' } as never)).toBe('新正文');
  });
  it('旧版只写了 metadata.text 的节点也能读回正文', () => {
    expect(textNodeContent({ text: '示例' } as never)).toBe('示例');
  });
  it('都没有时为空串', () => {
    expect(textNodeContent({} as never)).toBe('');
  });
});
