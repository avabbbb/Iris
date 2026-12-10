// 刷新 / 重开后工具卡还原（agent-chain 审计 2026-12-10）：快照带上工具结果的 details 与调用参数，
// 「已放到画布」结果卡与回执定位在刷新后不丢；只读真实会话里的 toolResult，不编造。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import localforage from 'localforage';
import { BrowserAgentKernel, resolveBrowserAgentTextRoute } from '../services/browserAgentKernel';
import { snapshotToolFields } from '../components/agent/agentStreamMessages';
import { canvasResultFromTools } from '../components/agent/agentCanvasResult';
import type { WorkflowAgentDisplayMessage } from '../services/agentDisplayTypes';
import type { UserApiKey } from '../types';

const PROJECT = 'project-tool-card-reload';
const textKey: UserApiKey = {
  id: 'ds-key',
  provider: 'deepseek',
  capabilities: ['text'],
  key: 'secret',
  customModels: ['deepseek-v4-flash'],
  routeMappings: [{ target: { kind: 'runtime-capability', capability: 'agent-text' }, routeId: 'deepseek-v4-flash', order: 0 }],
  createdAt: 1,
  updatedAt: 1,
};
const kernelFor = () => new BrowserAgentKernel({ projectId: PROJECT, route: resolveBrowserAgentTextRoute([textKey])!, tools: [], confirm: async () => true, memory: null });

describe('tool cards survive a reload', () => {
  beforeEach(async () => { await localforage.removeItem('iris.agent.sessions.' + PROJECT); });
  afterEach(async () => { await localforage.removeItem('iris.agent.sessions.' + PROJECT); });

  it('restores tool result details and call args from the saved session', async () => {
    const first = kernelFor();
    await first.openSession();
    const session = first['session']!;
    await session.appendMessage({ role: 'user', content: [{ type: 'text', text: '放两个镜头' }], timestamp: 1 } as never);
    await session.appendMessage({
      role: 'assistant',
      content: [{ type: 'toolCall', id: 'call_gen', name: 'iris_generate', arguments: { prompt: '开场' } }],
      stopReason: 'toolUse',
      timestamp: 2,
    } as never);
    await session.appendMessage({
      role: 'toolResult',
      toolCallId: 'call_gen',
      toolName: 'iris_generate',
      content: [{ type: 'text', text: '已创建生成节点' }],
      details: { nodeId: 'node_a', createdNodeIds: [{ id: 'node_b', title: '镜头 2' }] },
      isError: false,
      timestamp: 3,
    } as never);
    await (first['repo'] as unknown as { persist(s: unknown): Promise<void> }).persist(session);
    await first.close();

    // 第二个实例 = 刷新页面后重开面板
    const second = kernelFor();
    await second.openSession();
    const snapshot = await second.snapshot();
    await second.close();
    const tool = snapshot.messages.find(message => message.role === 'tool')!;
    expect(tool.details).toEqual({ nodeId: 'node_a', createdNodeIds: [{ id: 'node_b', title: '镜头 2' }] });
    expect(tool.args).toEqual({ prompt: '开场' });

    const card = { id: tool.id, role: 'tool', text: tool.text, status: 'success', ...snapshotToolFields(tool) } as WorkflowAgentDisplayMessage;
    const result = canvasResultFromTools([card], [{ id: 'node_a', title: '镜头 1' }, { id: 'node_b', title: '镜头 2' }]);
    // iris_generate 不带 nodeId 参数 = 新建：两个节点都算「已放到画布」
    expect(result.created.map(item => item.id)).toEqual(['node_b', 'node_a']);
    expect(result.changed).toEqual([]);
  });

  it('leaves non-tool messages untouched', () => {
    expect(snapshotToolFields({ role: 'assistant' })).toEqual({});
  });
});
