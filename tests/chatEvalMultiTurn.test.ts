// 2026-12-18 修复：chat 评测的真实模型 runner 以前把之前几轮拼进第一条用户消息；现在作为真实的
// user / assistant 消息写进会话（BrowserAgentKernel.seedTranscript），当前这条是独立的用户消息。不调任何真实模型。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import localforage from 'localforage';
import { BrowserAgentKernel } from '../services/browserAgentKernel';
import { createControlledWorld } from '../eval/environment/controlled-world.mjs';
import { chatHistoryTurns, createChatModelRunner } from '../eval/runners/chat.mjs';
import { runChatTask } from '../scripts/bench/chat-eval-entry';
import { loadedSkills, loadedToolGroups } from '../eval/review/trace.mjs';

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
    expect((controlled as unknown as { evalTurn: { ordered: unknown[]; model: string } }).evalTurn).toEqual({ ordered: [{ kind: 'message', text: '好的' }], model: 'deepseek-test', toolLoading: 'lazy', promptHash: null, switches: { toolLoading: 'lazy' } });
    // Ablation switches default to the product's behaviour.
    expect(calls[0].ablation).toEqual({ skills: 'on', memory: 'on', compaction: 'on' });
    // Tools load the way the product does unless the run opts out.
    expect(calls[0].toolLoading).toBe('lazy');
  });

  it('records kernel builtins (skill read, tool loading) next to the bridged calls, in kernel order', async () => {
    process.env.IRISBENCH_ALLOW_CHAT_MODEL = 'true';
    const controlled = createControlledWorld({ fixture: { project: { id: 'p', nodes: [], connections: [] } }, idSeed: 't2' } as never);
    const entry = { runChatTask: async (options: { executeTool: (name: string, args: Record<string, unknown>) => Promise<unknown> }) => {
      await options.executeTool('iris_canvas_summary', {});
      return {
        text: '好的', usage: { promptTokens: 1, completionTokens: 1, cachedTokens: 0, calls: 1 },
        steps: [
          { kind: 'tool_call', name: 'iris_skill_read', args: { id: 'vox-director' }, result: { id: 'vox-director', file: 'SKILL.md' } },
          { kind: 'tool_call', name: 'iris_tools_load', args: { families: ['generate'] }, result: { loaded: [] } },
          { kind: 'tool_call', name: 'iris_canvas_summary', args: {}, result: { ok: true } },
          { kind: 'message', text: '好的' },
        ],
      };
    } };
    const runner = createChatModelRunner(controlled, { entry, route, toolLoading: 'eager' });
    await runner.run(task);
    const calls = (controlled as unknown as { world: { chat: { toolCalls: Array<{ name: string; result: Record<string, unknown> }> } } }).world.chat.toolCalls;
    expect(calls.map(call => call.name)).toEqual(['iris_skill_read', 'iris_tools_load', 'iris_canvas_summary']);
    expect(calls[0].result).toMatchObject({ ok: true, kernel: true });
    expect((controlled as unknown as { evalTurn: { toolLoading: string } }).evalTurn.toolLoading).toBe('eager');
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
  it('the real entry runs lazy like the product: core tools first, iris_tools_load and iris_skill_read show up in steps', async () => {
    const bodies: Array<{ tools?: Array<{ function?: { name?: string } }> }> = [];
    const toolCall = (id: string, name: string, args: unknown) => sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] }, { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }]);
    const script = [
      toolCall('c1', 'iris_skill_read', { id: 'still-mad' }),
      toolCall('c2', 'iris_tools_load', { families: ['media'] }),
      toolCall('c3', 'iris_asset_triage', {}),
      reply('好了'),
    ];
    vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body ?? '{}')));
      return script.shift() ?? reply('好了');
    }));
    const executed: string[] = [];
    const outcome = await runChatTask({
      route: route as never, prompt: '用歌和插画做卡点', projectId: 'p', turnTimeoutMs: 20_000,
      executeTool: async name => { executed.push(name); return { ok: true }; },
    });
    expect(outcome.error).toBeUndefined();
    const names = (index: number) => (bodies[index]?.tools ?? []).map(tool => tool.function?.name);
    expect(names(0)).toContain('iris_tools_load');
    expect(names(0)).not.toContain('iris_asset_triage');
    expect(names(3)).toContain('iris_asset_triage');
    // Builtins never reach the eval bridge; only the media tool does.
    expect(executed).toEqual(['iris_asset_triage']);
    const calls = outcome.steps.filter(step => step.kind === 'tool_call') as Array<{ name: string; args: unknown }>;
    expect(calls.map(call => call.name)).toEqual(['iris_skill_read', 'iris_tools_load', 'iris_asset_triage']);
    // The skill really was read from the bundled catalog, and its result is kept for the trace.
    expect((calls[0] as { result?: { id?: string } }).result).toMatchObject({ id: 'still-mad', file: 'SKILL.md' });
    expect(loadedSkills(calls)).toEqual(['still-mad']);
    expect(loadedToolGroups(calls).loaded).toEqual(['media']);
    expect(outcome.promptHash).toMatch(/^[0-9a-f]{16}$/);
  }, 30_000);

  it('ablation: skills off drops the skill index, given puts the expected SKILL.md in the system prompt (no retrieval)', async () => {
    const systems: Record<string, string> = {};
    const hashes: Record<string, string | undefined> = {};
    for (const skills of ['on', 'off', 'given'] as const) {
      const bodies: Body[] = [];
      vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init?: RequestInit) => { bodies.push(JSON.parse(String(init?.body ?? '{}'))); return reply('好'); }));
      const outcome = await runChatTask({
        route: route as never, prompt: '做个卡点短片', projectId: `p-${skills}`, turnTimeoutMs: 20_000,
        executeTool: async () => ({ ok: true }), ablation: { skills, givenSkills: ['still-mad'] },
      });
      expect(outcome.error).toBeUndefined();
      systems[skills] = bodies[0].messages.filter(message => message.role === 'system').map(message => text(message.content)).join('\n');
      hashes[skills] = outcome.promptHash;
      vi.unstubAllGlobals();
    }
    expect(systems.on).toContain('<skills>');
    expect(systems.on).toContain('still-mad');
    expect(systems.off).not.toContain('<skills>');
    expect(systems.given).not.toContain('<skills>');
    expect(systems.given).toContain('本轮已经为你加载的技能');
    expect(new Set(Object.values(hashes)).size).toBe(3);
  }, 30_000);

  it('the runner passes ablation switches through and injects the task\'s expected skills for the given arm', async () => {
    process.env.IRISBENCH_ALLOW_CHAT_MODEL = 'true';
    const controlled = createControlledWorld({ fixture: { project: { id: 'p', nodes: [], connections: [] } }, idSeed: 't3' } as never);
    const calls: Array<Record<string, unknown>> = [];
    const entry = { runChatTask: async (options: Record<string, unknown>) => { calls.push(options); return { text: '好', usage: { promptTokens: 1, completionTokens: 1, cachedTokens: 0, calls: 1 }, steps: [], promptHash: 'abc' }; } };
    const runner = createChatModelRunner(controlled, { entry, route, switches: { skills: 'given', memory: 'off' } });
    await runner.run({ ...task, chat: { ...task.chat, expectedSkills: ['vox-director'] } });
    expect(calls[0].ablation).toEqual({ skills: 'given', givenSkills: ['vox-director'], memory: 'off', compaction: 'on' });
    expect((controlled as unknown as { evalTurn: { promptHash: string } }).evalTurn.promptHash).toBe('abc');
  });
});
