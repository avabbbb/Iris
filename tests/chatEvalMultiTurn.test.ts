// 2026-12-18 修复：chat 评测的真实模型 runner 以前把之前几轮拼进第一条用户消息；现在作为真实的
// user / assistant 消息写进会话（BrowserAgentKernel.seedTranscript），当前这条是独立的用户消息。不调任何真实模型。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import localforage from 'localforage';
import { BrowserAgentKernel } from '../services/browserAgentKernel';
import { createControlledWorld } from '../eval/environment/controlled-world.mjs';
import { chatHistoryTurns, createChatModelRunner } from '../eval/runners/chat.mjs';

const route = { provider: 'openai_compatible', model: 'm', baseUrl: 'https://gw.example/v1', apiKey: 'k' };
type Body = { messages: Array<{ role: string; content: unknown }> };
const sse = (chunks: unknown[]) => new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const reply = (text: string) => sse([{ choices: [{ delta: { content: text } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }]);
const text = (content: unknown) => (typeof content === 'string' ? content : JSON.stringify(content));

const task = {
  id: 'chat-mt', instruction: '现在把第二镜改成雨天', timeout: 1000,
  chat: { history: [{ role: 'user', text: '第二镜是晴天' }, { role: 'assistant', text: '记下了：第二镜晴天' }, { role: 'user', text: '   ' }] },
};

describe('chat eval multi-turn', () => {
  let kernel: BrowserAgentKernel | undefined;
  beforeEach(async () => { await localforage.clear(); });
  afterEach(async () => { vi.unstubAllGlobals(); delete process.env.IRISBENCH_ALLOW_CHAT_MODEL; await kernel?.close(); kernel = undefined; await localforage.clear(); });

  it('the runner hands history and the instruction to the entry separately', async () => {
    process.env.IRISBENCH_ALLOW_CHAT_MODEL = 'true';
    const controlled = createControlledWorld({ fixture: { project: { id: 'p', nodes: [], connections: [] } }, idSeed: 't1' } as never);
    const calls: Array<Record<string, unknown>> = [];
    const entry = { runChatTask: async (options: Record<string, unknown>) => { calls.push(options); return { text: '好的', usage: { promptTokens: 1, completionTokens: 1, cachedTokens: 0, calls: 1 }, steps: [{ kind: 'message', text: '好的' }] }; } };
    const runner = createChatModelRunner(controlled, { entry, route: { ...route, model: 'deepseek-test' } });
    await runner.run(task);
    expect(calls[0].prompt).toBe('现在把第二镜改成雨天');
    expect(calls[0].history).toEqual([{ role: 'user', text: '第二镜是晴天' }, { role: 'assistant', text: '记下了：第二镜晴天' }]);
    expect(chatHistoryTurns(task)).toHaveLength(2);
    expect((controlled as unknown as { evalTurn: { ordered: unknown[]; model: string } }).evalTurn).toEqual({ ordered: [{ kind: 'message', text: '好的' }], model: 'deepseek-test' });
  });

  it('seedTranscript makes the next request a real multi-turn conversation', async () => {
    const bodies: Body[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body)) as Body); return reply('ok'); }));
    kernel = new BrowserAgentKernel({ projectId: 'project-mt', route, tools: [], confirm: async () => true, systemPrompt: 'SYS', getThinkingLevel: () => 'off' });
    await kernel.openSession();
    expect(await kernel.seedTranscript(chatHistoryTurns(task))).toBe(2);
    await kernel.send(task.instruction);
    const turns = bodies[0].messages.filter(message => message.role !== 'system');
    expect(turns.map(message => message.role)).toEqual(['user', 'assistant', 'user']);
    expect(text(turns[0].content)).toContain('第二镜是晴天');
    expect(text(turns[1].content)).toContain('记下了：第二镜晴天');
    expect(text(turns[2].content)).toContain('现在把第二镜改成雨天');
    expect(text(turns[2].content)).not.toContain('第二镜是晴天');
    await expect(kernel.seedTranscript([{ role: 'user', text: 'again' }])).rejects.toThrow(/empty session/);
  });
});
