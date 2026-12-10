// R1 / R2 / R4（omp 拆解报告的 P0 可靠性修复）：全部 mock SSE，不调真实模型。
import { afterEach, describe, expect, it, vi } from 'vitest';
import localforage from 'localforage';
import { Type } from 'typebox';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import {
  BAD_TOOL_CALL_KEY,
  BrowserAgentKernel,
  createBrowserAgentStream,
  emptyReplyReason,
  outputTruncatedMessage,
  truncatedToolCallGuidance,
} from '../services/browserAgentKernel';
import { resetLearnedModelLimits } from '../services/agentContextLimits';

const PROJECT = 'project-reliability-r1r2r4';
const route = { provider: 'openai_compatible', model: 'deepseek-v4-flash', baseUrl: 'https://gw.example/v1', apiKey: 'k', timeouts: { retryBaseMs: 1 } };
const sse = (chunks: unknown[]) => new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const finish = (reason: string) => ({ choices: [{ delta: {}, finish_reason: reason }] });
const toolCall = (id: string, args: string, reason: string) => sse([
  { choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name: 'iris_code_project', arguments: args } }] } }] },
  finish(reason),
]);
const reply = (text: string) => sse([{ choices: [{ delta: { content: text } }] }, finish('stop')]);
const thinkingOnly = () => sse([{ choices: [{ delta: { reasoning_content: '我在想…' } }] }, finish('stop')]);
const userMessage = { role: 'user', content: [{ type: 'text', text: 'hi' }], timestamp: 0 } as unknown as AgentMessage;

async function streamOnce(hooks: Record<string, unknown> = {}) {
  const stream = await createBrowserAgentStream(route as never, hooks as never)(
    {} as never,
    { systemPrompt: 'S', messages: [userMessage], tools: [{ name: 'iris_code_project', description: 'x', parameters: { type: 'object' } }] } as never,
    {} as never,
  );
  for await (const _event of stream) { /* drain */ }
  return stream.result();
}

const executed: Array<Record<string, unknown>> = [];
const codeTool = {
  name: 'iris_code_project', label: 'code', description: 'code',
  parameters: Type.Object({ action: Type.String(), html: Type.Optional(Type.String()) }),
  execute: async (_id: string, args: Record<string, unknown>) => { executed.push(args); return { content: [{ type: 'text' as const, text: '{"ok":true}' }], details: { ok: true } }; },
};
const kernel = () => new BrowserAgentKernel({ projectId: PROJECT, route: route as never, tools: [codeTool] as never, confirm: async () => true, memory: null, getThinkingLevel: () => 'off', systemPrompt: 'S' });

afterEach(async () => { vi.unstubAllGlobals(); resetLearnedModelLimits(); executed.length = 0; await localforage.removeItem(`iris.agent.sessions.${PROJECT}`); });

describe('R1: insufficient_system_resource / aborted are retryable errors, not a normal stop', () => {
  it('retries when nothing was streamed yet, then returns the good reply', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(sse([finish('insufficient_system_resource')]))
      .mockResolvedValueOnce(reply('好的'));
    vi.stubGlobal('fetch', fetchMock);
    const message = await streamOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(message.stopReason).toBe('stop');
    expect(message.content).toEqual([{ type: 'text', text: '好的' }]);
  });

  it('after partial output it ends as an error (never a silent "done"), and no tool call runs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse([
      { choices: [{ delta: { content: '先建三个节点，' } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'iris_code_project', arguments: '{"action":"create"}' } }] } }] },
      finish('insufficient_system_resource'),
    ])));
    const message = await streamOnce();
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('资源不足');
    expect(message.content.some(block => block.type === 'toolCall')).toBe(false);
  });

  it('aborted from the server is treated the same way', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(sse([finish('aborted')])).mockResolvedValueOnce(reply('ok'));
    vi.stubGlobal('fetch', fetchMock);
    expect((await streamOnce()).stopReason).toBe('stop');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('R2: a truncated / invalid tool call goes back to the model instead of ending the turn', () => {
  it('stream level: with the hook, the bad call is kept with a sentinel and stopReason=toolUse', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => toolCall('c1', '{"action":"create","html":"<ht', 'length')));
    const message = await streamOnce({ recoverBadToolCalls: () => true });
    expect(message.stopReason).toBe('toolUse');
    const call = message.content.find(block => block.type === 'toolCall') as { id: string; arguments: Record<string, unknown> };
    expect(call.id).toBe('c1');
    expect(String(call.arguments[BAD_TOOL_CALL_KEY])).toContain('没有执行');
    expect(String(call.arguments.__rawJsonHead)).toContain('"action":"create"');
  });

  it('kernel: the model gets a clear tool error, retries smaller, and only the good call executes', async () => {
    const bodies: Array<{ messages: Array<{ role: string; content?: unknown; tool_call_id?: string }> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      if (bodies.length <= 2) return toolCall('c1', '{"action":"create","html":"<html><body>' + 'x'.repeat(50), 'length'); // 截断 + 提高上限仍截断
      if (bodies.length === 3) return toolCall('c2', '{"action":"create","html":"<html></html>"}', 'tool_calls');
      return reply('做好了');
    }));
    const k = kernel();
    await k.openSession();
    await k.send('做一个很长的 HTML');
    expect(executed).toEqual([{ action: 'create', html: '<html></html>', changeSetId: expect.any(String) }]);
    const toolResult = bodies[2].messages.find(message => message.role === 'tool' && message.tool_call_id === 'c1');
    expect(String(toolResult?.content)).toContain('不要原样重发');
    expect(String(toolResult?.content)).not.toContain('分块');
    const snapshot = await k.snapshot();
    expect((snapshot.messages as Array<{ role: string; error?: string }>).some(message => message.error)).toBe(false);
    await k.close();
  });

  it('kernel: invalid JSON (not truncated) is returned too', async () => {
    let call = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      call += 1;
      if (call === 1) return toolCall('c1', '{"action":"create","html":"<p class="a">"}', 'tool_calls');
      if (call === 2) return toolCall('c2', '{"action":"create","html":"<p class=\\"a\\">"}', 'tool_calls');
      return reply('好了');
    }));
    const k = kernel();
    await k.openSession();
    await k.send('做个节点');
    expect(executed.map(args => args.html)).toEqual(['<p class="a">']);
    await k.close();
  });

  it('kernel: at most 2 returns per turn, then the turn ends with the clear error and nothing ran', async () => {
    const fetchMock = vi.fn(async () => toolCall('c1', '{"action":"create","html":"<ht', 'length'));
    vi.stubGlobal('fetch', fetchMock);
    const k = kernel();
    await k.openSession();
    await k.send('做一个很长的 HTML').catch(() => undefined);
    expect(fetchMock).toHaveBeenCalledTimes(6); // 3 步 × (截断 + 提高上限重试)
    expect(executed).toEqual([]);
    const errors = ((await k.snapshot()).messages as Array<{ error?: string }>).map(message => message.error).filter(Boolean);
    expect(errors.at(-1)).toContain('截断');
    await k.close();
  });

  it('the guidance only names what iris_code_project can actually do (no "write in chunks")', () => {
    expect(truncatedToolCallGuidance(65_536, true)).not.toMatch(/分块/);
    expect(truncatedToolCallGuidance(65_536, true)).toContain('共享渲染器');
    expect(outputTruncatedMessage(['iris_code_project'], 65_536, true)).not.toMatch(/分块/);
  });
});

describe('R4: thinking-only / empty reply or output-limit with no tool call gets a reminder and a retry', () => {
  it('classifies empty replies', () => {
    const assistant = (stopReason: string, content: unknown[]) => ({ role: 'assistant', stopReason, content }) as unknown as AgentMessage;
    expect(emptyReplyReason(assistant('stop', [{ type: 'thinking', thinking: 'x' }]))).toBe('empty');
    expect(emptyReplyReason(assistant('stop', []))).toBe('empty');
    expect(emptyReplyReason(assistant('length', [{ type: 'text', text: '半截' }]))).toBe('length');
    expect(emptyReplyReason(assistant('stop', [{ type: 'text', text: '好了' }]))).toBeNull();
    expect(emptyReplyReason(assistant('length', [{ type: 'toolCall', id: 'a', name: 'x', arguments: {} }]))).toBeNull();
    expect(emptyReplyReason(assistant('error', []))).toBeNull();
    expect(emptyReplyReason(assistant('aborted', []))).toBeNull();
  });

  it('a thinking-only reply is dropped from context and the model is reminded once; the reminder is hidden in the panel', async () => {
    const bodies: Array<{ messages: Array<{ role: string; content?: unknown }> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return bodies.length === 1 ? thinkingOnly() : reply('这是答复');
    }));
    const k = kernel();
    await k.openSession();
    await k.send('帮我想个标题');
    expect(bodies).toHaveLength(2);
    const second = bodies[1].messages;
    expect(JSON.stringify(second.at(-1))).toContain('系统提醒');
    expect(second.filter(message => message.role === 'assistant')).toHaveLength(0);
    const shown = (await k.snapshot()).messages as Array<{ role: string; text: string }>;
    expect(shown.some(message => /系统提醒/.test(message.text))).toBe(false);
    expect(shown.at(-1)).toMatchObject({ role: 'assistant', text: '这是答复' });
    await k.close();
  });

  it('length with no tool call is reminded too', async () => {
    let call = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      call += 1;
      return call === 1 ? sse([{ choices: [{ delta: { content: '很长很长' } }] }, finish('length')]) : reply('短答复');
    }));
    const k = kernel();
    await k.openSession();
    await k.send('写一段');
    expect(call).toBe(2);
    await k.close();
  });

  it('gives up after 2 reminders with a clear error card', async () => {
    const fetchMock = vi.fn(async () => thinkingOnly());
    vi.stubGlobal('fetch', fetchMock);
    const k = kernel();
    await k.openSession();
    await k.send('帮我想个标题');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const last = ((await k.snapshot()).messages as Array<{ error?: string }>).at(-1);
    expect(last?.error).toContain('只思考');
    await k.close();
  });
});
