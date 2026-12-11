// 省 token 四项（2026-12-10，见 docs 外的调研报告 token-saving-survey #1 #2 #3 #7）。全部不调模型。
// #1 思考可控：off 对 DeepSeek 显式发 thinking.disabled；auto 按步骤 low / high。
// #2 工具列表会话内只变一次：第一次展开就给全部工具，此后不筛选、不随压缩收回。
// #3 项目记忆不进系统提示词：跨项目 / 跨会话 system + tools 前缀逐字节相同，记忆随用户消息注入一次。
// #7 工具 schema 去重 + 工具结果紧凑 JSON。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import localforage from 'localforage';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import {
  AUTO_THINKING,
  classifyAutoThinkingStep,
  normalizeThinkingChoice,
  resolveAutoThinkingLevel,
} from '../services/agentThinking';
import {
  BrowserAgentKernel,
  BROWSER_DEFAULT_SYSTEM_PROMPT,
  buildBrowserAgentRequestBody,
  createBrowserAgentStream,
  createBrowserAgentTools,
  deepSeekReasoningEffort,
  isThinkingToggleRejected,
  markThinkingToggleRejected,
  usesDeepSeekThinkingParams,
} from '../services/browserAgentKernel';
import { CORE_TOOL_NAMES, hasExpandedTools, sessionVisibleTools } from '../services/agentToolLoading';
import { createInMemoryMemoryBackend, latestInjectedMemoryVersion, memoryTurnBlock, memoryVersionOf } from '../services/agentProjectMemory';
import { formatTurnDeltaEnvelope } from '../services/promptCacheEngine';
import { jsonText } from '../services/creativeAgentTools';
import { WORKFLOW_APPLY_GUIDE, WORKFLOW_OPERATIONS_SCHEMA } from '../tools/iris/workflow-operation-schema.js';

const sse = (chunks: unknown[]) => new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const reply = (text: string) => sse([{ choices: [{ delta: { content: text } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }]);
const user = (text: string) => ({ role: 'user', content: [{ type: 'text', text }], timestamp: 0 }) as unknown as AgentMessage;
const toolCall = (name: string, args: Record<string, unknown> = {}) => ({ role: 'assistant', content: [{ type: 'toolCall', id: 'c-' + name, name, arguments: args }] });
const toolResult = (toolName: string, isError = false) => ({ role: 'toolResult', toolCallId: 'c-' + toolName, toolName, isError, content: [{ type: 'text', text: '{}' }] });

const DS_OFFICIAL = { provider: 'deepseek', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com/v1' };
const DS_PROXY = { provider: 'openai_compatible', model: 'deepseek/deepseek-v4-flash', baseUrl: 'https://proxy.example/v1' };
const OTHER = { provider: 'openai_compatible', model: 'gpt-x', baseUrl: 'https://gw.example/v1' };

describe('#1 thinking off really turns DeepSeek thinking off', () => {
  afterEach(() => { markThinkingToggleRejected(DS_OFFICIAL, false); markThinkingToggleRejected(DS_PROXY, false); });

  it('off sends thinking.disabled to DeepSeek-family routes (official and proxied), nothing to other services', () => {
    for (const route of [DS_OFFICIAL, DS_PROXY]) {
      const body = buildBrowserAgentRequestBody(route, { messages: [user('hi')] }, 'off');
      expect(body.thinking, route.model).toEqual({ type: 'disabled' });
      expect(body).not.toHaveProperty('reasoning_effort');
    }
    const other = buildBrowserAgentRequestBody(OTHER, { messages: [user('hi')] }, 'off');
    expect(other).not.toHaveProperty('thinking');
    expect(other).not.toHaveProperty('reasoning_effort');
  });

  it('on-levels send DeepSeek reasoning_effort low / high / max (OpenAI format), never through the OpenRouter shape', () => {
    expect(buildBrowserAgentRequestBody(DS_OFFICIAL, { messages: [user('hi')] }, 'low')).toMatchObject({ reasoning_effort: 'low' });
    expect(buildBrowserAgentRequestBody(DS_OFFICIAL, { messages: [user('hi')] }, 'high')).toMatchObject({ reasoning_effort: 'high' });
    expect(buildBrowserAgentRequestBody(DS_PROXY, { messages: [user('hi')] }, 'max')).toMatchObject({ reasoning_effort: 'max' });
    expect(buildBrowserAgentRequestBody(DS_OFFICIAL, { messages: [user('hi')] }, 'low')).not.toHaveProperty('thinking');
    expect([deepSeekReasoningEffort('minimal'), deepSeekReasoningEffort('medium'), deepSeekReasoningEffort('xhigh')]).toEqual(['low', 'high', 'high']);
    const openrouter = { provider: 'openrouter', model: 'deepseek/deepseek-v4-flash', baseUrl: 'https://openrouter.ai/api/v1' };
    expect(usesDeepSeekThinkingParams(openrouter)).toBe(false);
    expect(buildBrowserAgentRequestBody(openrouter, { messages: [user('hi')] }, 'high')).toMatchObject({ reasoning: { effort: 'high' } });
  });

  it('a route that rejects thinking.disabled is remembered and retried without the field', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if ('thinking' in body) return new Response(JSON.stringify({ error: { message: 'Unrecognized request argument supplied: thinking' } }), { status: 400 });
      return reply('ok');
    }));
    const run = async () => {
      const stream = await createBrowserAgentStream({ ...DS_PROXY, apiKey: 'k' })({} as never, { messages: [user('hi')], tools: [] } as never, {} as never);
      for await (const _event of stream) { /* drain */ }
      return stream.result();
    };
    expect((await run()).stopReason).toBe('stop');
    expect(bodies).toHaveLength(2);
    expect(bodies[0].thinking).toEqual({ type: 'disabled' });
    expect(bodies[1]).not.toHaveProperty('thinking');
    expect(isThinkingToggleRejected(DS_PROXY)).toBe(true);
    bodies.length = 0;
    await run();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toHaveProperty('thinking');
    vi.unstubAllGlobals();
  });
});

describe('#1 auto thinking picks low for routine steps and high for planning / code / recovery', () => {
  it('classifies steps from the request context', () => {
    expect(classifyAutoThinkingStep([])).toBe('planning');
    expect(classifyAutoThinkingStep([user('把画布排整齐')])).toBe('planning');
    expect(classifyAutoThinkingStep([user('把画布排整齐'), toolCall('iris_canvas_summary'), toolResult('iris_canvas_summary')])).toBe('routine');
    expect(classifyAutoThinkingStep([user('排整齐'), toolCall('iris_workflow_apply'), toolResult('iris_workflow_apply', true)])).toBe('recovery');
    expect(classifyAutoThinkingStep([user('按技能做'), toolCall('iris_skill_read'), toolResult('iris_skill_read')])).toBe('planning');
    expect(classifyAutoThinkingStep([user('换个风格'), toolCall('iris_ask'), toolResult('iris_ask')])).toBe('planning');
    // 要代码：写代码工具成功之前都按 code（high），写完后的收尾步骤回到 routine（low）。
    const html = [user('做一个点阵背景的 HTML 动画'), toolCall('iris_canvas_summary'), toolResult('iris_canvas_summary')];
    expect(classifyAutoThinkingStep(html)).toBe('code');
    expect(classifyAutoThinkingStep([...html, toolCall('iris_code_project'), toolResult('iris_code_project', true)])).toBe('recovery');
    expect(classifyAutoThinkingStep([...html, toolCall('iris_code_project'), toolResult('iris_code_project')])).toBe('routine');
    // 宿主上下文信封里的字不算用户意图。
    expect(classifyAutoThinkingStep([user('<iris_turn_context>\n画布有 html 节点\n</iris_turn_context>\n\n排整齐'), toolCall('iris_canvas_summary'), toolResult('iris_canvas_summary')])).toBe('routine');
    expect(resolveAutoThinkingLevel([user('x'), toolCall('a'), toolResult('a')]).level).toBe('low');
    expect(resolveAutoThinkingLevel([user('x')]).level).toBe('high');
    expect(normalizeThinkingChoice('auto')).toBe(AUTO_THINKING);
    expect(normalizeThinkingChoice(undefined)).toBe('off');
  });

  it('the stream resolves auto per request: DeepSeek gets reasoning_effort low after a routine tool result, high at turn start', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return reply('ok'); }));
    const resolved: unknown[] = [];
    const streamFn = createBrowserAgentStream({ ...DS_OFFICIAL, apiKey: 'k' }, { onThinkingResolved: event => resolved.push(event) });
    const run = async (messages: unknown[]) => {
      const stream = await streamFn({} as never, { messages, tools: [] } as never, { reasoning: 'auto' } as never);
      for await (const _event of stream) { /* drain */ }
    };
    await run([user('把画布排整齐')]);
    await run([user('把画布排整齐'), toolCall('iris_canvas_summary'), toolResult('iris_canvas_summary')]);
    expect(bodies.map(body => body.reasoning_effort)).toEqual(['high', 'low']);
    expect(bodies.every(body => !('thinking' in body))).toBe(true);
    expect(resolved).toEqual([
      { requested: 'auto', level: 'high', step: 'planning' },
      { requested: 'auto', level: 'low', step: 'routine' },
    ]);
    vi.unstubAllGlobals();
  });
});

describe('#2 the tool list changes at most once per session', () => {
  const tools = [...CORE_TOOL_NAMES, 'iris_workflow_inspect', 'iris_image_tool', 'iris_web_search', 'iris_unregistered_misc'].map(name => ({ name }));

  it('core only until the first expansion, then every tool, and it never shrinks again', () => {
    const before = sessionVisibleTools(tools, [user('hi')]);
    expect(before.expanded).toBe(false);
    expect(before.tools.map(tool => tool.name)).toEqual([...CORE_TOOL_NAMES]);
    const after = sessionVisibleTools(tools, [user('hi'), toolCall('iris_tools_load', { families: ['canvas'] })]);
    expect(after.expanded).toBe(true);
    expect(after.tools.map(tool => tool.name)).toEqual(tools.map(tool => tool.name));
    // 压缩把展开记录摘掉了：会话状态还在，工具不收回。
    expect(sessionVisibleTools(tools, [user('summary')], true).tools).toHaveLength(tools.length);
    // 直接调用按需工具也算展开。
    expect(hasExpandedTools([toolCall('iris_image_tool')])).toBe(true);
  });

  it('on the wire: one change after iris_tools_load, byte-identical tools afterwards, kept across compaction and reload', async () => {
    const PROJECT = 'project-token-tools';
    await localforage.removeItem(`iris.agent.sessions.${PROJECT}`);
    const bodies: Array<{ tools?: unknown[]; messages: Array<{ role: string; content: unknown }> }> = [];
    const replies = [
      [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'iris_tools_load', arguments: '{"families":["canvas"]}' } }] } }] }, { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }],
    ];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (JSON.stringify(body.messages[0]?.content ?? '').includes('context summarization assistant')) return reply('## 摘要\n排过画布。');
      bodies.push(body);
      const next = replies.shift();
      return next ? sse(next) : reply('好了');
    }));
    const route = { provider: 'openai-compatible', baseUrl: 'https://llm.example.test/v1', model: 'mock-model', apiKey: 'k' };
    const runtime = createBrowserAgentTools({
      projectId: PROJECT, confirm: async () => true, activeChangeSetId: '', getApproval: () => ({ mode: 'yolo' }),
      ask: async () => ({}) as never, getNodes: () => [], webSearch: {} as never,
    }).map(tool => ({ ...tool, execute: async () => ({ content: [{ type: 'text' as const, text: '{}' }], details: {} }) }));
    const make = () => new BrowserAgentKernel({ projectId: PROJECT, route, tools: runtime as never, confirm: async () => true, memory: null, getThinkingLevel: () => 'off', systemPrompt: BROWSER_DEFAULT_SYSTEM_PROMPT, toolLoading: 'lazy' });
    let kernel = make();
    await kernel.openSession();
    await kernel.send('排一下画布 ' + 'a'.repeat(9_000));
    expect(bodies).toHaveLength(2);
    const toolsJson = (i: number) => JSON.stringify(bodies[i].tools ?? []);
    expect((bodies[0].tools ?? []).length).toBe(CORE_TOOL_NAMES.length);
    const full = toolsJson(1);
    expect((bodies[1].tools ?? []).length).toBeGreaterThan(30);
    expect(kernel.toolsExpandedForSession).toBe(true);
    await kernel.send('第二轮 ' + 'b'.repeat(4_000));
    await kernel.send('第三轮');
    const compacted = await kernel.compactContext();
    expect(compacted.compacted).toBe(true);
    await kernel.send('压缩之后');
    const last = bodies.at(-1)!;
    // 展开记录已经被摘要替换，工具仍是同一份（逐字节相同）。
    expect(JSON.stringify(last.messages)).not.toContain('"families"');
    expect(JSON.stringify(last.tools)).toBe(full);
    expect(bodies.slice(1).every((_body, index) => toolsJson(index + 1) === full)).toBe(true);
    // 刷新（新内核打开同一会话）：按会话全部 entry 判断，仍是全部工具。
    await kernel.close();
    kernel = make();
    await kernel.openSession();
    await kernel.send('刷新之后');
    expect(JSON.stringify(bodies.at(-1)!.tools)).toBe(full);
    // 新会话从核心工具重新开始。
    await kernel.newSession({ fresh: true });
    await kernel.send('新会话');
    expect((bodies.at(-1)!.tools ?? []).length).toBe(CORE_TOOL_NAMES.length);
    await kernel.close();
    vi.unstubAllGlobals();
    await localforage.removeItem(`iris.agent.sessions.${PROJECT}`);
  });
});

describe('#3 project memory rides in a message, not in the system prompt', () => {
  beforeEach(async () => { await localforage.clear(); });
  afterEach(async () => { vi.unstubAllGlobals(); await localforage.clear(); });

  it('memoryTurnBlock injects once per version and re-injects after a change or when the old one is gone', () => {
    expect(memoryTurnBlock({ summary: '', messages: [] })).toBe('');
    const block = memoryTurnBlock({ summary: '画幅 9:16', messages: [] });
    expect(block).toContain('## 项目记忆（版本 ' + memoryVersionOf('画幅 9:16') + '）');
    expect(block).toContain('画幅 9:16');
    const injected = [user(formatTurnDeltaEnvelope({ projectMemory: block }) + '\n\n第一轮')];
    expect(latestInjectedMemoryVersion(injected)).toBe(memoryVersionOf('画幅 9:16'));
    expect(memoryTurnBlock({ summary: '画幅 9:16', messages: injected })).toBe('');
    expect(memoryTurnBlock({ summary: '画幅 4:5', messages: injected })).toContain('画幅 4:5');
    expect(memoryTurnBlock({ summary: '', messages: injected })).toContain('项目记忆已清空');
  });

  it('two projects with different memories send byte-identical system + tools; memory goes in the user message once', async () => {
    const bodies: Array<{ tools?: unknown[]; messages: Array<{ role: string; content: unknown }> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return reply('ok'); }));
    const route = { provider: 'openai_compatible', model: 'm', baseUrl: 'https://gw.example/v1', apiKey: 'k' };
    const memory = createInMemoryMemoryBackend();
    await memory.add('proj-a', { text: '画幅统一 9:16' });
    await memory.add('proj-b', { text: '品牌色 #FF6A00' });
    const systemOf = (body: typeof bodies[number]) => JSON.stringify(body.messages.filter(message => message.role === 'system'));
    const lastUser = (body: typeof bodies[number]) => JSON.stringify([...body.messages].reverse().find(message => message.role === 'user')?.content ?? '');
    const kernels: BrowserAgentKernel[] = [];
    for (const projectId of ['proj-a', 'proj-b']) {
      const kernel = new BrowserAgentKernel({ projectId, route, tools: [], confirm: async () => true, systemPrompt: 'SYS', getThinkingLevel: () => 'off', memory });
      kernels.push(kernel);
      await kernel.openSession();
      await kernel.send('你好');
    }
    const [a, b] = bodies;
    expect(systemOf(a)).toBe(systemOf(b));
    expect(JSON.stringify(a.tools)).toBe(JSON.stringify(b.tools));
    expect(systemOf(a)).not.toContain('画幅统一 9:16');
    expect(lastUser(a)).toContain('画幅统一 9:16');
    expect(lastUser(b)).toContain('品牌色 #FF6A00');
    // 第二轮：同一版记忆已在上下文里，不重复注入；写了新记忆才再注入一次。
    await kernels[0].send('继续');
    expect(lastUser(bodies.at(-1)!)).not.toContain('## 项目记忆');
    expect(JSON.stringify(bodies.at(-1)!.messages).match(/画幅统一 9:16/g)?.length).toBe(1);
    await memory.add('proj-a', { text: '主角是奶蛙' });
    await kernels[0].send('再继续');
    expect(lastUser(bodies.at(-1)!)).toContain('主角是奶蛙');
    expect(systemOf(bodies.at(-1)!)).toBe(systemOf(a));
    for (const kernel of kernels) await kernel.close();
  });
});

describe('#7 tool schemas say each thing once; tool results are compact JSON', () => {
  it('iris_workflow_apply carries the metadata merge rules once and the usage guide once', () => {
    const tool = createBrowserAgentTools({
      projectId: 'p', confirm: async () => true, activeChangeSetId: '', getApproval: () => ({ mode: 'yolo' }),
      ask: async () => ({}) as never, getNodes: () => [], webSearch: {} as never,
    }).find(item => item.name === 'iris_workflow_apply')!;
    const wire = JSON.stringify({ description: tool.description, parameters: tool.parameters });
    expect(wire.match(/按顶层键合并/g)?.length).toBe(1);
    expect(JSON.stringify(WORKFLOW_OPERATIONS_SCHEMA).match(/按顶层键合并/g)?.length).toBe(1);
    // 用法与示例（WORKFLOW_APPLY_GUIDE）只在工具说明里出现一次，不再在 operations.description 里再抄一遍。
    expect(wire.split(JSON.stringify(WORKFLOW_APPLY_GUIDE).slice(1, 40)).length - 1).toBe(1);
  });

  it('jsonText is compact', () => {
    const payload = { ok: true, nodes: [{ id: 'n1', title: '图' }] };
    expect(jsonText(payload).content[0].text).toBe(JSON.stringify(payload));
    expect(jsonText(payload).content[0].text).not.toContain('\n');
  });
});
