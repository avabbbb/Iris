// 截断留痕在一轮结束后仍留在对话里（刷新后也在）；快照的工具卡带 spend（错误卡重试判断用）。不调真实模型。
import { afterEach, describe, expect, it, vi } from 'vitest';
import localforage from 'localforage';
import { Type } from 'typebox';
import { BrowserAgentKernel, OUTPUT_TRUNCATION_NOTE_ENTRY } from '../services/browserAgentKernel';
import { truncationNoteText } from '../components/agent/IrisAgentPanel';
import { toolCallMaySpend } from '../services/agentPaidToolCalls';

const PROJECT = 'project-truncation-note';
const route = { provider: 'openai_compatible', model: 'deepseek/deepseek-v4-flash', baseUrl: 'https://api.commandcode.ai/provider/v1', apiKey: 'k', timeouts: { retryBaseMs: 1 } };
const sse = (chunks: unknown[]) => new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const toolCall = (id: string, name: string, args: string, finish: string) => sse([
  { choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: args } }] } }] },
  { choices: [{ delta: {}, finish_reason: finish }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } },
]);
const reply = (text: string) => sse([{ choices: [{ delta: { content: text } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }]);

const tool = (name: string) => ({
  name, label: name, description: name, parameters: Type.Object({}, { additionalProperties: true }),
  execute: async () => ({ content: [{ type: 'text' as const, text: '{"ok":true}' }], details: { ok: true } }),
});
const kernel = (tools: unknown[]) => new BrowserAgentKernel({ projectId: PROJECT, route: route as never, tools: tools as never, confirm: async () => true, memory: null, getThinkingLevel: () => 'off', systemPrompt: 'S' });

type SnapshotMessage = { id: string; role: string; text: string; toolName?: string; spend?: boolean; truncation?: { outcome: string; fromMaxTokens: number; toMaxTokens?: number; toolNames: string[] } };

describe('truncation note survives the end of the turn and a reload', () => {
  afterEach(async () => { vi.unstubAllGlobals(); await localforage.removeItem(`iris.agent.sessions.${PROJECT}`); });

  it('recovered truncation leaves one compact system line after the assistant message', async () => {
    await localforage.removeItem(`iris.agent.sessions.${PROJECT}`);
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      if (bodies.length === 1) return toolCall('c1', 'iris_code_project', '{"action":"create","html":"<html><bo', 'length');
      if (bodies.length === 2) return toolCall('c1', 'iris_code_project', '{"action":"create","html":"<html></html>"}', 'tool_calls');
      return reply('做好了');
    }));
    const first = kernel([tool('iris_code_project')]);
    await first.openSession();
    await first.send('做一个 HTML 节点');
    expect(bodies[1].max_tokens).toBe(65_536);
    const messages = (await first.snapshot()).messages as SnapshotMessage[];
    const notes = messages.filter(message => message.truncation);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ role: 'system', truncation: { outcome: 'recovered', fromMaxTokens: 16_384, toMaxTokens: 65_536, toolNames: ['iris_code_project'] } });
    expect(notes[0].text).toContain('16384 → 65536');
    // 紧跟在那条（重试成功的）助手消息之后，用户消息之前没有它。
    const noteIndex = messages.indexOf(notes[0]);
    expect(messages.findIndex(message => message.role === 'user')).toBeLessThan(noteIndex);
    expect(messages[noteIndex + 1]?.toolName).toBe('iris_code_project');

    const reloaded = kernel([tool('iris_code_project')]);
    const restored = (await reloaded.openSession() as { messages: SnapshotMessage[] }).messages;
    expect(restored.filter(message => message.truncation).map(message => message.truncation?.outcome)).toEqual(['recovered']);
    await Promise.all([first.close(), reloaded.close()]);
  });

  it('a truncation that still fails after the retry leaves a "not executed" line next to the error', async () => {
    await localforage.removeItem(`iris.agent.sessions.${PROJECT}`);
    vi.stubGlobal('fetch', vi.fn(async () => toolCall('c1', 'iris_code_project', '{"action":"create","html":"<ht', 'length')));
    const first = kernel([tool('iris_code_project')]);
    await first.openSession();
    await first.send('做一个很长的 HTML').catch(() => undefined);
    const messages = (await first.snapshot()).messages as Array<SnapshotMessage & { error?: string }>;
    const note = messages.find(message => message.truncation);
    expect(note?.truncation).toMatchObject({ outcome: 'failed', fromMaxTokens: 16_384, toMaxTokens: 65_536 });
    expect(note?.text).toContain('未执行');
    expect(messages.some(message => message.error && /截断/.test(message.error))).toBe(true);
    await first.close();
  });

  it('the panel renders the note in both languages', () => {
    expect(truncationNoteText({ outcome: 'recovered', toolNames: ['iris_code_project'], fromMaxTokens: 16_384, toMaxTokens: 200_000 }, 'zho')).toBe('输出曾被截断（iris_code_project）：已把上限 16384 → 200000 重试一次，已恢复。');
    expect(truncationNoteText({ outcome: 'failed', toolNames: ['a', 'b'], fromMaxTokens: 16_384, toMaxTokens: 65_536 }, 'en')).toContain('still not enough');
    expect(truncationNoteText({ outcome: 'failed', toolNames: ['a'], fromMaxTokens: 384_000 }, 'zho')).toContain('已到顶');
    expect(OUTPUT_TRUNCATION_NOTE_ENTRY).toBe('iris.output_truncation');
  });
});

describe('snapshot tool cards carry spend (same rule as the approval gate)', () => {
  afterEach(async () => { vi.unstubAllGlobals(); await localforage.removeItem(`iris.agent.sessions.${PROJECT}`); });

  it('a node run is marked spend=true, a canvas summary spend=false', async () => {
    await localforage.removeItem(`iris.agent.sessions.${PROJECT}`);
    let call = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      call += 1;
      if (call === 1) return toolCall('s1', 'iris_canvas_summary', '{}', 'tool_calls');
      if (call === 2) return toolCall('r1', 'iris_workflow_node_run', '{"nodeIds":["n1"]}', 'tool_calls');
      return reply('好了');
    }));
    const k = kernel([tool('iris_canvas_summary'), tool('iris_workflow_node_run')]);
    await k.openSession();
    await k.send('跑一下');
    const tools = ((await k.snapshot()).messages as SnapshotMessage[]).filter(message => message.role === 'tool');
    expect(tools.map(message => [message.toolName, message.spend])).toEqual([['iris_canvas_summary', false], ['iris_workflow_node_run', true]]);
    await k.close();
  });

  it('classifier: generate only spends with run=true; tasks follow the wrapped command; unknown args are worst-case', () => {
    expect(toolCallMaySpend('iris_generate', { run: true })).toBe(true);
    expect(toolCallMaySpend('iris_generate', { prompt: 'x' })).toBe(false);
    expect(toolCallMaySpend('iris_generate')).toBe(true);
    expect(toolCallMaySpend('iris_task_start', { command: 'workflow.node.run', args: { nodeIds: ['n'] } })).toBe(true);
    expect(toolCallMaySpend('iris_task_start', { command: 'workflow.export', args: {} })).toBe(false);
    expect(toolCallMaySpend('iris_group_run', { groupId: 'g' })).toBe(true);
    expect(toolCallMaySpend('iris_canvas_layout', {})).toBe(false);
    expect(toolCallMaySpend('iris_workflow_apply', { operations: [{ type: 'move_nodes' }] })).toBe(false);
    expect(toolCallMaySpend(undefined)).toBe(true);
  });
});
