// Shared BYOK JSON LLM caller for Iris Hark+ intelligence layers
// (Proactive Agent Loop, Generative Panels compiler, Skill Distillation).
// Reuses the exact same `resolveBrowserAgentTextRoute` & proxy rules as browserAgentKernel:
// zero built-in keys, zero hidden endpoints, explicit error/unavailable reporting.

import { resolveAgentTextRoutes } from './agentTextRoutes';
import type { UserApiKey } from '../types';

interface DirectAgentTextRoute {
  provider: string;
  model: string;
  baseUrl: string;
  apiKey?: string;
}

function resolveDirectAgentTextRoute(keys: readonly UserApiKey[]): DirectAgentTextRoute | null {
  const routes = resolveAgentTextRoutes([...keys]);
  const chosen = routes[0];
  if (!chosen || !chosen.baseUrl || !chosen.model) return null;
  return {
    provider: chosen.key.provider,
    model: chosen.model,
    baseUrl: chosen.baseUrl,
    apiKey: chosen.key.key,
  };
}

export interface AgentLlmJsonRequest {
  userApiKeys: readonly UserApiKey[];
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  /** Optional injected fetch for unit tests / Eval harness. */
  fetchImpl?: typeof fetch;
}

export interface AgentLlmJsonResult<T> {
  ok: boolean;
  data: T | null;
  rawText?: string;
  model?: string;
  provider?: string;
  reason?: 'no_route' | 'network' | 'http_error' | 'invalid_json';
  error?: string;
}

function buildChatCompletionsUrl(route: DirectAgentTextRoute): string {
  const base = route.baseUrl.replace(/\/+$/, '');
  // Return the real upstream endpoint directly: in browser builds, global `installLlmCorsProxy`
  // (`services/llmCorsProxy.ts`) already rewrites allowlisted CORS hosts to `/api/llm-proxy/<host>/<path>`
  // or routes via the paired extension, while standard CORS-enabled BYOK providers work directly.
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

/** Extract the first JSON object or array from an LLM response (handles ```json fences cleanly). */
export function extractJsonPayload(raw: string): unknown {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('Empty LLM response');
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const startObj = candidate.indexOf('{');
    const endObj = candidate.lastIndexOf('}');
    if (startObj >= 0 && endObj > startObj) {
      return JSON.parse(candidate.slice(startObj, endObj + 1));
    }
    const startArr = candidate.indexOf('[');
    const endArr = candidate.lastIndexOf(']');
    if (startArr >= 0 && endArr > startArr) {
      return JSON.parse(candidate.slice(startArr, endArr + 1));
    }
    throw new Error('Could not parse JSON from LLM output');
  }
}

export async function callAgentLlmJson<T>(request: AgentLlmJsonRequest): Promise<AgentLlmJsonResult<T>> {
  const route = resolveDirectAgentTextRoute(request.userApiKeys);
  if (!route) {
    return { ok: false, data: null, reason: 'no_route', error: '未配置可用的 agent-text 模型服务（BYOK）' };
  }
  const fetchFn = request.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return { ok: false, data: null, reason: 'network', error: 'fetch unavailable', model: route.model, provider: route.provider };
  }

  const url = buildChatCompletionsUrl(route);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(route.apiKey ? { Authorization: `Bearer ${route.apiKey}` } : {}),
  };

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers,
      signal: request.signal,
      body: JSON.stringify({
        model: route.model,
        temperature: request.temperature ?? 0.2,
        max_tokens: request.maxTokens ?? 1200,
        messages: [
          { role: 'system', content: request.systemPrompt },
          { role: 'user', content: request.userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      return {
        ok: false,
        data: null,
        reason: 'http_error',
        error: `HTTP ${response.status}: ${text.slice(0, 180)}`,
        model: route.model,
        provider: route.provider,
      };
    }

    const payload = await response.json() as {
      choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    };
    const content = payload?.choices?.[0]?.message?.content;
    const rawText = typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map(part => part?.text || '').join('\n')
        : '';

    try {
      const parsed = extractJsonPayload(rawText) as T;
      return { ok: true, data: parsed, rawText, model: route.model, provider: route.provider };
    } catch (parseErr) {
      return {
        ok: false,
        data: null,
        reason: 'invalid_json',
        error: parseErr instanceof Error ? parseErr.message : 'Invalid JSON output',
        model: route.model,
        provider: route.provider,
      };
    }
  } catch (err) {
    return {
      ok: false,
      data: null,
      reason: 'network',
      error: err instanceof Error ? err.message : String(err),
      model: route.model,
      provider: route.provider,
    };
  }
}
