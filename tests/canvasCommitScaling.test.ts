import { describe, expect, it } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { applyWorkflowMutation, recordWorkflowDraftSnapshotChange } from '../components/workflow/draftAuthority';
import { estimateRequestTokens } from '../services/agentCompaction';
import type { WorkflowNode, WorkflowProject } from '../components/workflow/types';

// 画布提交路径必须是线性的：数一数 id 被读了多少次，避免退回「每个节点都在全表里 find 一遍」。
function countingProject(count: number) {
  const reads = { value: 0 };
  const counted = <T extends { id: string }>(item: T): T => {
    const { id, ...rest } = item;
    const out = { ...rest } as T;
    Object.defineProperty(out, 'id', { get: () => { reads.value += 1; return id; }, enumerable: true });
    return out;
  };
  const nodes = Array.from({ length: count }, (_, i) => counted(createWorkflowNode(`n-${i}`, 'image', { x: i, y: i }, { status: 'idle' })));
  const connections = Array.from({ length: count - 1 }, (_, i) => counted({ id: `c-${i}`, fromNodeId: `n-${i}`, toNodeId: `n-${i + 1}`, objectVersion: 1 }));
  const now = new Date().toISOString();
  const project = {
    id: 'p', title: 'scale', nodes, connections, selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots',
    agentSessions: [], activeAgentSessionId: null, draftLog: [], draftChangeSets: [], draftRedoStack: [], draftVersion: 1,
    workflowMutationReceipts: [], createdAt: now, updatedAt: now,
  } as unknown as WorkflowProject;
  return { project, reads };
}

describe('画布提交随节点数线性增长', () => {
  it('UI 拖动一个节点：id 读取次数 ≤ 每个对象 20 次', () => {
    const count = 2000;
    const { project, reads } = countingProject(count);
    const after = { nodes: project.nodes.map((node, i) => i === 7 ? { ...node, id: node.id, position: { x: 99, y: 99 } } as WorkflowNode : node), connections: project.connections };
    reads.value = 0;
    const result = recordWorkflowDraftSnapshotChange(project, { nodes: project.nodes, connections: project.connections }, after, { actor: 'ui', intent: 'drag' });
    expect(result.ok).toBe(true);
    expect(reads.value).toBeLessThanOrEqual(count * 2 * 20);
  });

  it('Agent move_nodes：id 读取次数 ≤ 每个对象 20 次，且只有被移动的节点升版本', () => {
    const count = 2000;
    const { project, reads } = countingProject(count);
    reads.value = 0;
    const result = applyWorkflowMutation(project, {
      clientId: 't', projectId: 'p', expectedRevision: 1, mutationId: 'm1', source: 'agent', intent: 'move',
      ops: [{ type: 'move_nodes', positions: [{ id: 'n-3', position: { x: 5, y: 5 } }] }],
    });
    expect(reads.value).toBeLessThanOrEqual(count * 2 * 20);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.changeSet.nodeChanges.map(change => change.id)).toEqual(['n-3']);
    expect(result.project.nodes.find(node => node.id === 'n-3')?.objectVersion).toBe(2);
    expect(result.project.nodes.find(node => node.id === 'n-4')?.objectVersion ?? 1).toBe(1);
  });

  it('重复 id 时仍以第一个对象为准（与原 Array.find 一致）', () => {
    const a = createWorkflowNode('dup', 'image', { x: 0, y: 0 }, { status: 'idle' });
    const b = { ...a, objectVersion: 7, position: { x: 1, y: 1 } };
    const now = new Date().toISOString();
    const project = { id: 'p', title: 'd', nodes: [a, b], connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots', agentSessions: [], activeAgentSessionId: null, draftLog: [], draftChangeSets: [], draftRedoStack: [], draftVersion: 1, workflowMutationReceipts: [], createdAt: now, updatedAt: now } as unknown as WorkflowProject;
    const moved = { ...a, position: { x: 9, y: 9 } };
    const result = recordWorkflowDraftSnapshotChange(project, { nodes: [a, b], connections: [] }, { nodes: [moved, b], connections: [] }, { actor: 'ui', intent: 'drag' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.project.nodes[0].objectVersion).toBe((a.objectVersion || 1) + 1);
  });
});

describe('有可信 usage 时不序列化工具定义', () => {
  const user = (text: string) => ({ role: 'user', content: text, timestamp: 1 }) as never;
  const assistant = (tokens: number) => ({ role: 'assistant', content: [{ type: 'text', text: 'ok' }], usage: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: tokens }, stopReason: 'stop', timestamp: 2 }) as never;
  it('有 usage：工具 JSON 函数一次都不调用', () => {
    let calls = 0;
    estimateRequestTokens({ messages: [user('hi'), assistant(1000), user('x')], toolsJson: () => { calls += 1; return '{}'; } });
    expect(calls).toBe(0);
  });
  it('没有 usage：照旧估算工具 JSON，结果与传字符串相同', () => {
    let calls = 0;
    const json = 'T'.repeat(400);
    const lazy = estimateRequestTokens({ messages: [user('hi')], toolsJson: () => { calls += 1; return json; } });
    const eager = estimateRequestTokens({ messages: [user('hi')], toolsJson: json });
    expect(calls).toBe(1);
    expect(lazy).toBe(eager);
  });
});
