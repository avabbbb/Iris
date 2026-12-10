// 2026-12-10 修：刷新 / 关页后，待回答的提问卡与待确认的确认卡消失。全部不调真实模型。
import { afterEach, describe, expect, it, vi } from 'vitest';
import localforage from 'localforage';
import { Type } from 'typebox';
import { BrowserAgentKernel, findInterruptedToolCall } from '../services/browserAgentKernel';
import {
  clearPendingConfirm,
  interruptedAnswerMessage,
  interruptedResumeMessage,
  PENDING_CONFIRM_TTL_MS,
  readPendingConfirm,
  restoreInterruptedCard,
  savePendingConfirm,
} from '../components/agent/agentInterruptedCard';

const PROJECT = 'project-interrupted';
const route = { provider: 'openai_compatible', model: 'm', baseUrl: 'https://gw.example/v1', apiKey: 'k' };
const sse = (chunks: unknown[]) => new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const askArgs = { title: '开工前确认', questions: [{ id: 'ratio', question: '画幅？', options: [{ label: '9:16', recommended: true }, { label: '16:9' }] }] };

function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); } };
}

const message = (role: string, extra: Record<string, unknown>) => ({ type: 'message', message: { role, timestamp: 0, ...extra } as never });

describe('findInterruptedToolCall', () => {
  it('finds a trailing iris_ask call that has no result', () => {
    const entries = [
      message('user', { content: [{ type: 'text', text: '做一张海报' }] }),
      message('assistant', { content: [{ type: 'toolCall', id: 'a1', name: 'iris_ask', arguments: askArgs }], stopReason: 'toolUse' }),
    ];
    expect(findInterruptedToolCall(entries)).toEqual({ toolCallId: 'a1', toolName: 'iris_ask', args: askArgs });
  });

  it('ignores answered calls, calls followed by a newer user message, and dismissed calls', () => {
    const base = [
      message('user', { content: [] }),
      message('assistant', { content: [{ type: 'toolCall', id: 'a1', name: 'iris_ask', arguments: askArgs }] }),
    ];
    expect(findInterruptedToolCall([...base, message('toolResult', { toolCallId: 'a1', toolName: 'iris_ask', content: [] })])).toBeNull();
    expect(findInterruptedToolCall([...base, message('user', { content: [] })])).toBeNull();
    expect(findInterruptedToolCall([...base, { type: 'custom', customType: 'iris.interrupted_dismissed', data: { toolCallId: 'a1' } }])).toBeNull();
  });

  it('reports an unfinished confirm-gated call (e.g. node run) too, preferring the question when both are open', () => {
    const run = [message('user', { content: [] }), message('assistant', { content: [{ type: 'toolCall', id: 'r1', name: 'iris_workflow_node_run', arguments: { nodeIds: ['n1'] } }] })];
    expect(findInterruptedToolCall(run)?.toolName).toBe('iris_workflow_node_run');
    const both = [message('user', { content: [] }), message('assistant', { content: [
      { type: 'toolCall', id: 'r1', name: 'iris_workflow_node_run', arguments: {} },
      { type: 'toolCall', id: 'a1', name: 'iris_ask', arguments: askArgs },
    ] })];
    expect(findInterruptedToolCall(both)?.toolCallId).toBe('a1');
  });
});

describe('restoring the cards', () => {
  it('rebuilds the question form and turns the answers into a new user message', () => {
    const card = restoreInterruptedCard({ toolCallId: 'a1', toolName: 'iris_ask', args: askArgs }, null, 'zho');
    expect(card?.kind).toBe('ask');
    expect(card!.form.fields.map(field => field.name)).toEqual(['ratio']);
    expect(card!.form.context[0]).toContain('刷新前');
    expect(interruptedAnswerMessage(card!.form, { ratio: '9:16' }, 'zho')).toContain('画幅？：9:16');
  });

  it('restores a confirm card only when this browser recorded it; resuming never runs anything by itself', () => {
    const storage = memoryStorage();
    const interrupted = { toolCallId: 'r1', toolName: 'iris_workflow_node_run', args: { nodeIds: ['n1', 'n2'] } };
    expect(restoreInterruptedCard(interrupted, readPendingConfirm(PROJECT, 's1', storage), 'zho')).toBeNull();
    savePendingConfirm(PROJECT, 's1', {
      summary: '',
      request: { kind: 'generation', command: 'workflow.node.run', args: { nodeIds: ['n1', 'n2'], prompt: 'x'.repeat(5000) }, gates: [
        { serviceLabel: 'S', modelLabel: 'seedream-5-flash', mediaType: 'image', taskCount: 1 },
        { serviceLabel: 'S', modelLabel: 'seedream-5-flash', mediaType: 'image', taskCount: 2 },
      ] },
    }, storage, 1_000);
    const stored = readPendingConfirm(PROJECT, 's1', storage, 2_000);
    expect(stored?.request?.args).toEqual({ nodeIds: ['n1', 'n2'] }); // 不存整段 args
    const card = restoreInterruptedCard(interrupted, stored, 'zho');
    expect(card?.kind).toBe('confirm');
    expect(card!.form.context.join('\n')).toContain('运行 2 个生成节点 · 3 个任务 · seedream-5-flash');
    expect(card!.form.context.join('\n')).toContain('没有执行');
    expect(interruptedResumeMessage(stored!, 'zho')).toContain('再弹一次确认卡');
    // 过期 / 已决定后不再找回
    expect(readPendingConfirm(PROJECT, 's1', storage, 1_000 + PENDING_CONFIRM_TTL_MS + 1)).toBeNull();
    clearPendingConfirm(PROJECT, 's1', storage);
    expect(readPendingConfirm(PROJECT, 's1', storage, 2_000)).toBeNull();
  });
});

describe('kernel: a question pending at reload survives into the next page load', () => {
  afterEach(async () => { vi.unstubAllGlobals(); await localforage.removeItem(`iris.agent.sessions.${PROJECT}`); });

  it('a fresh kernel (reload) exposes the unanswered iris_ask; dismissing it hides it for good', async () => {
    await localforage.removeItem(`iris.agent.sessions.${PROJECT}`);
    vi.stubGlobal('fetch', vi.fn(async () => sse([
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'ask-1', function: { name: 'iris_ask', arguments: JSON.stringify(askArgs) } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    ])));
    let asked!: () => void;
    const askedPromise = new Promise<void>(resolve => { asked = resolve; });
    const askTool = {
      name: 'iris_ask', label: 'ask', description: 'ask', parameters: Type.Object({}),
      // 用户还没回答就刷新了：这个 Promise 永远不结束。
      execute: () => { asked(); return new Promise(() => undefined); },
    };
    const first = new BrowserAgentKernel({ projectId: PROJECT, route, tools: [askTool] as never, confirm: async () => true, memory: null, getThinkingLevel: () => 'off', systemPrompt: 'S' });
    await first.openSession();
    void first.send('做一张海报');
    await askedPromise;
    await new Promise(resolve => setTimeout(resolve, 20));
    // 刷新：旧页面直接没了（不 close，不走正常收尾），新页面重新打开同一项目。
    const reloaded = new BrowserAgentKernel({ projectId: PROJECT, route, tools: [askTool] as never, confirm: async () => true, memory: null, getThinkingLevel: () => 'off', systemPrompt: 'S' });
    const snapshot = await reloaded.openSession() as { interrupted: { toolCallId: string; toolName: string; args: unknown } | null };
    expect(snapshot.interrupted).toEqual({ toolCallId: 'ask-1', toolName: 'iris_ask', args: askArgs });
    await reloaded.dismissPendingAsk('ask-1');
    expect((await reloaded.snapshot()).interrupted).toBeNull();
    const again = new BrowserAgentKernel({ projectId: PROJECT, route, tools: [askTool] as never, confirm: async () => true, memory: null, getThinkingLevel: () => 'off', systemPrompt: 'S' });
    expect(((await again.openSession()) as { interrupted: unknown }).interrupted).toBeNull();
    first.cancel();
    await Promise.all([first.close(), reloaded.close(), again.close()]);
  });
});
