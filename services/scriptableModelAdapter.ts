/**
 * Scriptable BYOK Model Adapter Engine (`iris.adapter/1`).
 *
 * Allows power users OR the Iris Agent to configure arbitrary third-party AI model relays
 * (text-to-image, image-to-image, omni-reference, image-to-video, first/last frame,
 * video-depth/white-model) without hardcoding provider mappings in Iris source code.
 *
 * Hard Security Invariants (AGENTS.md §5):
 *   1. ZERO raw API keys inside adapter specs (`SECRET_IN_ADAPTER` hard reject).
 *      Adapters only reference `secretRef`, and the runner injects credentials from local keyVault.
 *   2. ZERO `eval()` or `new Function()` arbitrary JS execution — declarative JSON templates +
 *      safe dotted-path response extractors guarantee sandbox safety in static browsers.
 *   3. Zero-cost dry-run preview (`dryRunModelAdapter`) so an Agent can author an adapter from
 *      relay API docs and verify request/response mapping BEFORE any paid request is sent.
 */

export const MODEL_ADAPTER_SCHEMA = 'iris.adapter/1' as const;

export type ModelAdapterCapability =
  | 't2i'
  | 'i2i'
  | 'omni-ref'
  | 't2v'
  | 'i2v'
  | 'first-last-frame'
  | 'video-depth';

export interface ScriptableModelAdapterSpec {
  schemaVersion: typeof MODEL_ADAPTER_SCHEMA;
  id: string;
  name: string;
  modelId: string;
  capabilities: ModelAdapterCapability[];
  /** Opaque reference to an encrypted local keyVault entry (NEVER a raw sk-... API key!). */
  secretRef: string;
  endpointUrl: string;
  method?: 'POST' | 'GET';
  /** Header templates; `{{secret}}` is resolved ONLY at execution time, NEVER persisted. */
  headers?: Record<string, string>;
  /**
   * Declarative JSON body template supporting `{{prompt}}`, `{{modelId}}`, `{{aspectRatio}}`,
   * `{{durationSec}}`, `{{referenceImages}}`, `{{firstFrameUrl}}`, `{{lastFrameUrl}}`,
   * `{{sourceVideoUrl}}`, and optional `{{params.<key>}}`.
   */
  bodyTemplate: Record<string, unknown>;
  /** Safe dotted JSON path(s) to extract the generated URL/base64/taskId from provider JSON response. */
  responseMapping: {
    outputUrlPath?: string;
    outputBase64Path?: string;
    taskIdPath?: string;
    statusPath?: string;
    errorPath?: string;
  };
  /** Optional async polling config for video / long-running jobs. */
  poll?: {
    endpointTemplate: string;
    doneValues: string[];
    failedValues: string[];
  };
}

export interface AdapterInvocationInput {
  prompt: string;
  aspectRatio?: string;
  durationSec?: number;
  referenceImages?: string[];
  firstFrameUrl?: string;
  lastFrameUrl?: string;
  sourceVideoUrl?: string;
  params?: Record<string, unknown>;
}

const RAW_SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\bsk-ant-[A-Za-z0-9_-]{16,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bBearer\s+(?!\{\{secret\}\})[A-Za-z0-9._-]{16,}/i,
];

const VALID_CAPABILITIES = new Set<ModelAdapterCapability>([
  't2i',
  'i2i',
  'omni-ref',
  't2v',
  'i2v',
  'first-last-frame',
  'video-depth',
]);

/** Validate a user/Agent-authored `iris.adapter/1` spec for schema soundness and secret isolation. */
export function validateModelAdapterSpec(spec: unknown): {
  valid: boolean;
  errors: Array<{ code: string; message: string }>;
} {
  const errors: Array<{ code: string; message: string }> = [];
  if (!spec || typeof spec !== 'object') {
    return { valid: false, errors: [{ code: 'INVALID_SPEC', message: '适配器配置必须是对象。' }] };
  }
  const s = spec as Partial<ScriptableModelAdapterSpec>;
  if (s.schemaVersion !== MODEL_ADAPTER_SCHEMA) {
    errors.push({ code: 'INVALID_SCHEMA', message: `schemaVersion 必须为 ${MODEL_ADAPTER_SCHEMA}。` });
  }
  if (!s.id || typeof s.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(s.id)) {
    errors.push({ code: 'INVALID_ID', message: '适配器 id 须为 2–64 位字母/数字/._-。' });
  }
  if (!s.modelId || typeof s.modelId !== 'string') {
    errors.push({ code: 'MISSING_MODEL_ID', message: '必须指定 modelId。' });
  }
  if (!s.secretRef || typeof s.secretRef !== 'string') {
    errors.push({ code: 'MISSING_SECRET_REF', message: '必须通过 secretRef 引用本地保险库密钥。' });
  }
  if (!Array.isArray(s.capabilities) || s.capabilities.length === 0 || s.capabilities.some(c => !VALID_CAPABILITIES.has(c))) {
    errors.push({ code: 'INVALID_CAPABILITIES', message: 'capabilities 必须包含至少一项受支持的能力标签。' });
  }
  try {
    const parsed = new URL(String(s.endpointUrl || ''));
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      errors.push({ code: 'INVALID_ENDPOINT', message: 'endpointUrl 必须为 http(s) 地址。' });
    }
  } catch {
    errors.push({ code: 'INVALID_ENDPOINT', message: 'endpointUrl 不是合法 URL。' });
  }

  // Hard security gate: reject ANY embedded plaintext API key anywhere in the spec!
  const serialized = JSON.stringify(spec);
  for (let i = 0; i < RAW_SECRET_PATTERNS.length; i++) {
    if (RAW_SECRET_PATTERNS[i].test(serialized)) {
      errors.push({
        code: 'SECRET_IN_ADAPTER',
        message: '检测到明文 API Key！密钥严禁写入适配器脚本，请改用 secretRef + {{secret}} 占位符。',
      });
      break;
    }
  }

  if (!s.bodyTemplate || typeof s.bodyTemplate !== 'object') {
    errors.push({ code: 'MISSING_BODY_TEMPLATE', message: '必须提供声明式 bodyTemplate。' });
  }
  if (!s.responseMapping || typeof s.responseMapping !== 'object') {
    errors.push({ code: 'MISSING_RESPONSE_MAPPING', message: '必须提供 responseMapping 字段提取路径。' });
  }

  return { valid: errors.length === 0, errors };
}

/** Safe dotted-path reader supporting array indices (`data.0.url` or `data[0].url`). Zero eval! */
export function readSafeJsonPath(root: unknown, pathExpr?: string): unknown {
  if (!pathExpr || root === null || root === undefined) return undefined;
  const tokens = pathExpr
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .map(t => t.trim())
    .filter(Boolean);
  let cursor: unknown = root;
  for (let i = 0; i < tokens.length; i++) {
    const key = tokens[i];
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined;
    if (cursor === null || cursor === undefined || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}

function resolveTemplateValue(
  node: unknown,
  vars: Record<string, unknown>,
): unknown {
  if (typeof node === 'string') {
    // Exact full-token substitution preserves arrays/numbers/objects cleanly (e.g. "{{referenceImages}}")
    const exact = /^\{\{([a-zA-Z0-9_.]+)\}\}$/.exec(node.trim());
    if (exact) {
      return readSafeJsonPath(vars, exact[1]);
    }
    return node.replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (_match, expr: string) => {
      const val = readSafeJsonPath(vars, expr);
      return val === undefined || val === null ? '' : String(val);
    });
  }
  if (Array.isArray(node)) {
    return node
      .map(item => resolveTemplateValue(item, vars))
      .filter(item => item !== undefined);
  }
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const resolved = resolveTemplateValue(v, vars);
      if (resolved !== undefined) out[k] = resolved;
    }
    return out;
  }
  return node;
}

/**
 * Compile an adapter request payload safely. In dry-run mode, `secret` defaults to `<REDACTED_SECRET>`
 * so Agent previews NEVER touch or display real credentials.
 */
export function compileAdapterRequest(
  spec: ScriptableModelAdapterSpec,
  input: AdapterInvocationInput,
  options: { secret?: string; dryRun?: boolean } = {},
): {
  url: string;
  method: 'POST' | 'GET';
  headers: Record<string, string>;
  body: Record<string, unknown>;
} {
  const secretValue = options.dryRun ? '<REDACTED_SECRET>' : (options.secret || '');
  const vars: Record<string, unknown> = {
    modelId: spec.modelId,
    prompt: input.prompt,
    aspectRatio: input.aspectRatio ?? '16:9',
    durationSec: input.durationSec ?? 5,
    referenceImages: input.referenceImages ?? [],
    firstFrameUrl: input.firstFrameUrl,
    lastFrameUrl: input.lastFrameUrl,
    sourceVideoUrl: input.sourceVideoUrl,
    params: input.params ?? {},
    secret: secretValue,
  };

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  for (const [hk, hv] of Object.entries(spec.headers || {})) {
    const resolved = resolveTemplateValue(hv, vars);
    if (typeof resolved === 'string') headers[hk] = resolved;
  }
  const body = resolveTemplateValue(spec.bodyTemplate, vars) as Record<string, unknown>;
  return {
    url: spec.endpointUrl,
    method: spec.method ?? 'POST',
    headers,
    body,
  };
}

/** Extract standardized output URL / base64 / async taskId from a provider's JSON response. */
export function extractAdapterResponse(
  spec: ScriptableModelAdapterSpec,
  responseJson: unknown,
): {
  outputUrl?: string;
  outputBase64?: string;
  taskId?: string;
  status?: string;
  error?: string;
} {
  const m = spec.responseMapping;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  return {
    outputUrl: str(readSafeJsonPath(responseJson, m.outputUrlPath)),
    outputBase64: str(readSafeJsonPath(responseJson, m.outputBase64Path)),
    taskId: str(readSafeJsonPath(responseJson, m.taskIdPath)),
    status: str(readSafeJsonPath(responseJson, m.statusPath)),
    error: str(readSafeJsonPath(responseJson, m.errorPath)),
  };
}

/**
 * Zero-cost dry-run verifier: validates adapter spec + renders redacted request + tests response
 * extraction against a sample JSON payload so an Agent can self-verify custom relay scripts.
 */
export function dryRunModelAdapter(
  spec: ScriptableModelAdapterSpec,
  sampleInput: AdapterInvocationInput,
  sampleResponseJson?: unknown,
): {
  ok: boolean;
  errors: Array<{ code: string; message: string }>;
  previewRequest?: ReturnType<typeof compileAdapterRequest>;
  extractedSample?: ReturnType<typeof extractAdapterResponse>;
} {
  const validation = validateModelAdapterSpec(spec);
  if (!validation.valid) {
    return { ok: false, errors: validation.errors };
  }
  const previewRequest = compileAdapterRequest(spec, sampleInput, { dryRun: true });
  const extractedSample = sampleResponseJson !== undefined
    ? extractAdapterResponse(spec, sampleResponseJson)
    : undefined;
  return {
    ok: true,
    errors: [],
    previewRequest,
    extractedSample,
  };
}

// ---------------------------------------------------------------------------
// Live Execution Engine & Validated Registry (`iris.adapter/1`)
// ---------------------------------------------------------------------------

export interface AdapterExecutionDependencies {
  /** Mandatory spend hard-gate flag: MUST be explicitly true from human/mandate approval! */
  spendApproved: boolean;
  /** Resolves `spec.secretRef` from encrypted local `keyVault` at execution time only. */
  resolveSecret: (secretRef: string) => Promise<string | null> | string | null;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  /** Async polling limits when `spec.poll` is configured. */
  maxPollAttempts?: number;
  pollIntervalMs?: number;
  /** Allow loopback `http://127.0.0.1` / `localhost` relays (default true; all other hosts MUST be https). */
  allowLoopbackHttp?: boolean;
}

export interface AdapterExecutionResult {
  ok: boolean;
  adapterId: string;
  modelId: string;
  outputUrl?: string;
  outputBase64?: string;
  taskId?: string;
  status?: string;
  pollAttempts?: number;
  elapsedMs: number;
  error?: { code: string; message: string };
}

function assertSafeAdapterEndpoint(urlStr: string, allowLoopbackHttp = true): { ok: true; url: URL } | { ok: false; reason: string } {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol === 'https:') return { ok: true, url: parsed };
    const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
    if (parsed.protocol === 'http:' && allowLoopbackHttp && isLoopback) return { ok: true, url: parsed };
    return { ok: false, reason: '非本机中转站必须使用 https:// 协议。' };
  } catch {
    return { ok: false, reason: 'endpointUrl 不是合法的 URL。' };
  }
}

/**
 * Live execution runner for `iris.adapter/1` custom BYOK model relay specs.
 * Enforces:
 *   1. Spec schema & zero-plaintext-secret validation (`validateModelAdapterSpec`)
 *   2. Explicit spend hard-gate (`deps.spendApproved === true`)
 *   3. Runtime-only `secretRef` resolution (never returned or logged)
 *   4. Synchronous extraction OR bounded async task polling (`spec.poll`)
 */
export async function executeScriptableModelAdapter(
  spec: ScriptableModelAdapterSpec,
  input: AdapterInvocationInput,
  deps: AdapterExecutionDependencies,
): Promise<AdapterExecutionResult> {
  const t0 = performance.now();
  const validation = validateModelAdapterSpec(spec);
  if (!validation.valid) {
    return {
      ok: false,
      adapterId: spec?.id || 'unknown',
      modelId: spec?.modelId || 'unknown',
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
      error: { code: validation.errors[0]?.code || 'INVALID_SPEC', message: validation.errors.map(e => e.message).join('；') },
    };
  }

  if (deps.spendApproved !== true) {
    return {
      ok: false,
      adapterId: spec.id,
      modelId: spec.modelId,
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
      error: {
        code: 'SPEND_APPROVAL_REQUIRED',
        message: '调用外部 BYOK 付费模型适配脚本必须先经用户付费确认或生效中的付费授权（Spend Hard Gate）。',
      },
    };
  }

  const endpointCheck = assertSafeAdapterEndpoint(spec.endpointUrl, deps.allowLoopbackHttp ?? true);
  if (endpointCheck.ok === false) {
    return {
      ok: false,
      adapterId: spec.id,
      modelId: spec.modelId,
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
      error: { code: 'UNSAFE_ENDPOINT', message: endpointCheck.reason },
    };
  }

  const secret = await deps.resolveSecret(spec.secretRef);
  if (!secret || !secret.trim()) {
    return {
      ok: false,
      adapterId: spec.id,
      modelId: spec.modelId,
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
      error: { code: 'SECRET_NOT_FOUND', message: `本地密钥库中未找到 secretRef：${spec.secretRef}` },
    };
  }

  const compiled = compileAdapterRequest(spec, input, { secret, dryRun: false });
  const fetchFn = deps.fetchImpl ?? fetch;

  try {
    const response = await fetchFn(compiled.url, {
      method: compiled.method,
      headers: compiled.headers,
      ...(compiled.method === 'POST' ? { body: JSON.stringify(compiled.body) } : {}),
      signal: deps.signal,
    });
    const bodyJson = await response.json().catch(() => null);
    if (!response.ok) {
      const extractedErr = extractAdapterResponse(spec, bodyJson).error;
      return {
        ok: false,
        adapterId: spec.id,
        modelId: spec.modelId,
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
        error: { code: `HTTP_${response.status}`, message: extractedErr || `上游模型中转返回 HTTP ${response.status}` },
      };
    }

    let extracted = extractAdapterResponse(spec, bodyJson);
    if (extracted.error) {
      return {
        ok: false,
        adapterId: spec.id,
        modelId: spec.modelId,
        taskId: extracted.taskId,
        status: extracted.status,
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
        error: { code: 'PROVIDER_ERROR', message: extracted.error },
      };
    }

    // Async polling when taskId returned and no final media output yet
    let pollAttempts = 0;
    if (!extracted.outputUrl && !extracted.outputBase64 && extracted.taskId && spec.poll?.endpointTemplate) {
      const maxAttempts = Math.max(1, Math.min(60, deps.maxPollAttempts ?? 20));
      const intervalMs = Math.max(0, Math.min(10_000, deps.pollIntervalMs ?? 1_500));
      const doneSet = new Set(spec.poll.doneValues.map(v => v.toLowerCase()));
      const failSet = new Set(spec.poll.failedValues.map(v => v.toLowerCase()));

      while (pollAttempts < maxAttempts) {
        if (deps.signal?.aborted) {
          return {
            ok: false,
            adapterId: spec.id,
            modelId: spec.modelId,
            taskId: extracted.taskId,
            pollAttempts,
            elapsedMs: Number((performance.now() - t0).toFixed(2)),
            error: { code: 'ABORTED', message: '适配器异步查询已取消。' },
          };
        }
        if (intervalMs > 0) await new Promise(r => setTimeout(r, intervalMs));
        pollAttempts++;
        const pollUrl = spec.poll.endpointTemplate.replace(/\{\{taskId\}\}/g, encodeURIComponent(extracted.taskId));
        const pollCheck = assertSafeAdapterEndpoint(pollUrl, deps.allowLoopbackHttp ?? true);
        if (pollCheck.ok === false) {
          return {
            ok: false,
            adapterId: spec.id,
            modelId: spec.modelId,
            taskId: extracted.taskId,
            pollAttempts,
            elapsedMs: Number((performance.now() - t0).toFixed(2)),
            error: { code: 'UNSAFE_POLL_ENDPOINT', message: pollCheck.reason },
          };
        }
        const pollHeaders: Record<string, string> = {};
        for (const [k, v] of Object.entries(compiled.headers)) {
          if (k.toLowerCase() !== 'content-type') pollHeaders[k] = v;
        }
        const pollResp = await fetchFn(pollUrl, { method: 'GET', headers: pollHeaders, signal: deps.signal });
        const pollJson = await pollResp.json().catch(() => null);
        extracted = { ...extracted, ...extractAdapterResponse(spec, pollJson) };
        const st = (extracted.status || '').toLowerCase();
        if (extracted.outputUrl || extracted.outputBase64 || (st && doneSet.has(st))) break;
        if (extracted.error || (st && failSet.has(st))) {
          return {
            ok: false,
            adapterId: spec.id,
            modelId: spec.modelId,
            taskId: extracted.taskId,
            status: extracted.status,
            pollAttempts,
            elapsedMs: Number((performance.now() - t0).toFixed(2)),
            error: { code: 'ASYNC_JOB_FAILED', message: extracted.error || `异步任务失败：${extracted.status}` },
          };
        }
      }
    }

    return {
      ok: Boolean(extracted.outputUrl || extracted.outputBase64 || extracted.taskId),
      adapterId: spec.id,
      modelId: spec.modelId,
      outputUrl: extracted.outputUrl,
      outputBase64: extracted.outputBase64,
      taskId: extracted.taskId,
      status: extracted.status || 'succeeded',
      ...(pollAttempts > 0 ? { pollAttempts } : {}),
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
    };
  } catch (err) {
    return {
      ok: false,
      adapterId: spec.id,
      modelId: spec.modelId,
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
      error: { code: 'ADAPTER_NETWORK_ERROR', message: err instanceof Error ? err.message : String(err) },
    };
  }
}

/** Validated registry for user/Agent-registered `iris.adapter/1` custom BYOK model adapters. */
export class ScriptableModelAdapterRegistry {
  private readonly adapters = new Map<string, ScriptableModelAdapterSpec>();

  register(spec: ScriptableModelAdapterSpec): { ok: true; adapter: ScriptableModelAdapterSpec } | { ok: false; errors: Array<{ code: string; message: string }> } {
    const check = validateModelAdapterSpec(spec);
    if (!check.valid) return { ok: false, errors: check.errors };
    this.adapters.set(spec.id, spec);
    return { ok: true, adapter: spec };
  }

  get(id: string): ScriptableModelAdapterSpec | undefined {
    return this.adapters.get(id);
  }

  list(capability?: ModelAdapterCapability): ScriptableModelAdapterSpec[] {
    const out: ScriptableModelAdapterSpec[] = [];
    for (const adapter of this.adapters.values()) {
      if (!capability || adapter.capabilities.includes(capability)) out.push(adapter);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  remove(id: string): boolean {
    return this.adapters.delete(id);
  }
}

export const sharedModelAdapterRegistry = new ScriptableModelAdapterRegistry();
