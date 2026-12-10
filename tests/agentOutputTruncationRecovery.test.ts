import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import {
  buildBrowserAgentRequestBody,
  createBrowserAgentStream,
  isDeepSeekFamilyModel,
  type OutputTruncationEvent,
} from '../services/browserAgentKernel';
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  escalatedMaxOutputTokens,
  TRUNCATION_RETRY_MAX_OUTPUT_TOKENS,
  modelOutputCeiling,
  resetLearnedModelLimits,
} from '../services/agentContextLimits';

const userMessage = { role: 'user', content: [{ type: 'text', text: '做 4 个 HTML 节点' }], timestamp: 0 } as unknown as AgentMessage;

function sse(chunks: unknown[]): Response {
  const body = chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

/** 工具参数写到一半就 finish_reason=length（模拟 16K 上限截断大段 HTML）。 */
const truncatedToolCall = () => sse([
  { choices: [{ delta: { reasoning_content: '先想想…' } }] },
  { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'iris_code_project', arguments: '{"action":"create","html":"<html><body>' } }] } }] },
  { choices: [{ delta: {}, finish_reason: 'length' }], usage: { prompt_tokens: 100, completion_tokens: 16384, total_tokens: 16484 } },
]);
const completeToolCall = () => sse([
  { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_2', function: { name: 'iris_code_project', arguments: '{"action":"create","html":"<html></html>"}' } }] } }] },
  { choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 } },
]);

async function run(route: Record<string, unknown>, onOutputTruncation?: (event: OutputTruncationEvent) => void) {
  const stream = await createBrowserAgentStream({ provider: 'openai_compatible', apiKey: 'k', timeouts: { retryBaseMs: 1 }, ...route } as never, { onOutputTruncation })(
    {} as never,
    { systemPrompt: 'S', messages: [userMessage], tools: [{ name: 'iris_code_project', description: 'x', parameters: { type: 'object' } }] } as never,
    { reasoning: 'high' } as never,
  );
  const events: Array<{ type: string }> = [];
  for await (const event of stream) events.push(event as { type: string });
  return { events, message: await stream.result() };
}

afterEach(() => { vi.unstubAllGlobals(); resetLearnedModelLimits(); });

describe('per-model output limit table', () => {
  it('knows deepseek-v4-flash / deepseek-flash (384K, official docs) and the Command Code gateway cap', () => {
    expect(modelOutputCeiling({ model: 'deepseek-v4-flash' })?.maxOutput).toBe(384_000);
    expect(modelOutputCeiling({ model: 'deepseek/deepseek-v4-flash' })?.maxOutput).toBe(384_000);
    expect(modelOutputCeiling({ model: 'deepseek-flash' })?.maxOutput).toBe(384_000);
    expect(modelOutputCeiling({ model: 'deepseek/deepseek-v4-flash', baseUrl: 'https://api.commandcode.ai/provider/v1' })?.maxOutput).toBe(200_000);
    expect(modelOutputCeiling({ model: 'some-unknown-model' })).toBeNull();
  });

  it('keeps the conservative default and only escalates on demand', () => {
    expect(DEFAULT_MAX_OUTPUT_TOKENS).toBe(16_384);
  });

  it('model-aware retry cap: a known model uses min(its own max output / gateway cap, 65536)', () => {
    // 成本安全：表里写 384K、网关写 200K，截断重试也最多请求 65536。
    expect(TRUNCATION_RETRY_MAX_OUTPUT_TOKENS).toBe(65_536);
    expect(escalatedMaxOutputTokens({ current: 16_384, route: { model: 'deepseek/deepseek-v4-flash' } })).toBe(65_536);
    expect(escalatedMaxOutputTokens({ current: 16_384, route: { model: 'deepseek/deepseek-v4-flash', baseUrl: 'https://api.commandcode.ai/provider/v1' }, contextWindow: 128_000 })).toBe(65_536);
    // 已经在 65536：没有可提升的空间，不重试。
    expect(escalatedMaxOutputTokens({ current: 65_536, route: { model: 'deepseek-v4-flash' } })).toBeNull();
    // 服务商报错学到的真实输出上限永远优先。
    expect(escalatedMaxOutputTokens({ current: 16_384, route: { model: 'deepseek-v4-flash' }, learnedMaxOutput: 20_000 })).toBe(20_000);
    expect(escalatedMaxOutputTokens({ current: 384_000, route: { model: 'deepseek-v4-flash' } })).toBeNull();
  });

  it('model-aware retry cap: an unknown model gets min(65536, context / 2)', () => {
    expect(escalatedMaxOutputTokens({ current: 16_384, route: { model: 'unknown' }, contextWindow: 128_000 })).toBe(64_000);
    expect(escalatedMaxOutputTokens({ current: 16_384, route: { model: 'unknown' }, contextWindow: 200_000 })).toBe(65_536);
    expect(escalatedMaxOutputTokens({ current: 16_384, route: { model: 'unknown' } })).toBe(64_000); // 窗口未知按 128K
    expect(escalatedMaxOutputTokens({ current: 16_384, route: { model: 'unknown' }, contextWindow: 48_000 })).toBe(24_000);
    expect(escalatedMaxOutputTokens({ current: 16_384, route: { model: 'unknown' }, contextWindow: 32_000 })).toBeNull();
    expect(escalatedMaxOutputTokens({ current: 16_384, route: { model: 'unknown' }, contextWindow: 200_000, learnedMaxOutput: 30_000 })).toBe(30_000);
  });

  it('sends thinking.disabled only for DeepSeek-family models when the retry turns thinking off', () => {
    const ds = buildBrowserAgentRequestBody({ provider: 'openai_compatible', model: 'deepseek/deepseek-v4-flash', baseUrl: 'https://x' }, { messages: [userMessage] }, 'off', { disableThinking: true, maxTokens: 65_536 });
    expect(ds.thinking).toEqual({ type: 'disabled' });
    expect(ds.max_tokens).toBe(65_536);
    const other = buildBrowserAgentRequestBody({ provider: 'openai_compatible', model: 'gpt-x', baseUrl: 'https://x' }, { messages: [userMessage] }, 'off', { disableThinking: true });
    expect(other.thinking).toBeUndefined();
    expect(isDeepSeekFamilyModel('deepseek/deepseek-v4-flash')).toBe(true);
    expect(isDeepSeekFamilyModel('gpt-5')).toBe(false);
  });
});

describe('finish_reason=length with a partial tool call', () => {
  it('retries once with higher max_tokens and thinking off, and returns the complete call', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return bodies.length === 1 ? truncatedToolCall() : completeToolCall();
    });
    vi.stubGlobal('fetch', fetchMock);
    const statuses: OutputTruncationEvent[] = [];
    const { message, events } = await run({ model: 'deepseek/deepseek-v4-flash', baseUrl: 'https://api.commandcode.ai/provider/v1' }, event => statuses.push(event));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodies[0].max_tokens).toBe(16_384);
    expect(bodies[1].max_tokens).toBe(65_536);
    expect(bodies[1].thinking).toEqual({ type: 'disabled' });
    expect(bodies[1].reasoning_effort).toBeUndefined();
    expect(message.stopReason).toBe('toolUse');
    const calls = message.content.filter(block => block.type === 'toolCall') as Array<{ id: string; arguments: Record<string, unknown> }>;
    expect(calls).toHaveLength(1);
    expect(calls[0].id).toBe('call_2');
    expect(calls[0].arguments.html).toBe('<html></html>');
    expect(statuses.map(item => item.phase)).toEqual(['retrying', 'recovered']);
    expect(statuses[0]).toMatchObject({ fromMaxTokens: 16_384, toMaxTokens: 65_536, toolNames: ['iris_code_project'] });
    expect(events.at(-1)?.type).toBe('done');
  });

  it('never executes truncated args: a second truncation ends in a clear error with no tool call', async () => {
    const fetchMock = vi.fn(async () => truncatedToolCall());
    vi.stubGlobal('fetch', fetchMock);
    const statuses: OutputTruncationEvent[] = [];
    const { message } = await run({ model: 'deepseek-v4-flash', baseUrl: 'https://api.deepseek.com' }, event => statuses.push(event));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('截断');
    expect(message.errorMessage).toContain('未执行任何工具');
    expect(message.content.some(block => block.type === 'toolCall')).toBe(false);
    expect(statuses.map(item => item.phase)).toEqual(['retrying', 'failed']);
  });

  it('drops thinking.disabled when the route rejects it and retries with just the higher max_tokens', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if (bodies.length === 1) return truncatedToolCall();
      if (body.thinking) return new Response('{"error":"thinking: unsupported parameter"}', { status: 400 });
      return completeToolCall();
    }));
    const { message } = await run({ model: 'deepseek-v4-flash', baseUrl: 'https://gw.example/v1' });
    expect(bodies).toHaveLength(3);
    expect(bodies[2].thinking).toBeUndefined();
    expect(bodies[2].max_tokens).toBe(65_536);
    expect(message.stopReason).toBe('toolUse');
  });

  it('does not retry plain-text truncation (no broken tool call)', async () => {
    const fetchMock = vi.fn(async () => sse([
      { choices: [{ delta: { content: '很长的一段话' } }] },
      { choices: [{ delta: {}, finish_reason: 'length' }] },
    ]));
    vi.stubGlobal('fetch', fetchMock);
    const { message } = await run({ model: 'deepseek-v4-flash', baseUrl: 'https://api.deepseek.com' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(message.stopReason).toBe('length');
  });
});
