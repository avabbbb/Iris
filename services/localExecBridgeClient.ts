/**
 * Browser Client for Tier 2 Controlled Local Execution & Tier 3 External Personal Agent Bridge
 * (`services/localExecBridgeClient.ts`).
 *
 * Reuses existing `getManagedAgentConnection()` (no parallel auth/pairing) and feeds all
 * harvested artifacts directly into `sharedAssetPartitionStore` (`services/agentAssetLineage.ts`),
 * so artifacts produced by FFmpeg, Node/Python scripts, or Codex/Claude Code surface live inside
 * `AgentChatPageSidebar` & Canvas with zero manual upload.
 *
 * Strictly degrades to `BRIDGE_OFFLINE` in pure-web mode — NEVER fabricates local capabilities.
 */

import {
  sharedAssetPartitionStore,
  type AgentAssetOrigin,
  type PartitionedAssetRecord,
} from './agentAssetLineage';
import { getManagedAgentConnection, type ManagedAgentConnection } from './managedAgentConnection';
import { parseByoaRateLimits, parseByoaUsage, recordByoaUsageToLedger, type ByoaRateLimits, type ByoaRunUsage } from './byoaUsage';
import { useAgentConnectionStore } from '../stores/useAgentConnectionStore';

export interface LocalRuntimeProbeInfo {
  installed: boolean;
  binary?: string;
  version?: string;
}

export interface ExternalAgentProbeInfo {
  installed: boolean;
  binary?: string;
  version?: string;
  protocols?: string[];
  recommendedProtocol?: string | null;
}

export interface LocalExecCapabilitiesResult {
  bridgeOnline: boolean;
  runtimes: Record<string, LocalRuntimeProbeInfo>;
  externalAgents: Record<string, ExternalAgentProbeInfo>;
  reason?: string;
}

function authHeaders(connection: ManagedAgentConnection, hasBody = false): Record<string, string> {
  return {
    'x-iris-agent-token': connection.token,
    'x-flovart-agent-token': connection.token,
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
  };
}

function ingestHarvestedArtifacts(artifacts: readonly Partial<PartitionedAssetRecord>[] | undefined, fallbackProjectId: string): PartitionedAssetRecord[] {
  if (!Array.isArray(artifacts) || artifacts.length === 0) return [];
  const saved: PartitionedAssetRecord[] = [];
  for (const item of artifacts) {
    if (!item?.filename) continue;
    const { record } = sharedAssetPartitionStore.ingest({
      assetId: item.assetId,
      projectId: item.projectId || fallbackProjectId,
      partition: 'agent',
      origin: (item.origin as AgentAssetOrigin) || 'local-tool',
      kind: item.kind || 'document',
      filename: item.filename,
      mimeType: item.mimeType,
      bytes: item.bytes,
      sha256: item.sha256,
      relativePath: item.relativePath,
      lineage: item.lineage,
      createdAt: item.createdAt,
    });
    saved.push(record);
  }
  if (saved.length > 0) void sharedAssetPartitionStore.persistToStorage();
  return saved;
}

/** Probe real local execution runtimes (FFmpeg/FFprobe/Node/Python) and external Personal Agents (Codex/Claude). */
export async function probeLocalExecutionCapabilities(
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<LocalExecCapabilitiesResult> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) {
    return {
      bridgeOnline: false,
      runtimes: {},
      externalAgents: {},
      reason: '本机 Iris Bridge 未连接（当前运行在纯网页模式）。',
    };
  }
  try {
    const headers = authHeaders(connection, false);
    const [execRes, extRes] = await Promise.all([
      fetchImpl(`${connection.url}/exec/capabilities`, { method: 'GET', headers }),
      fetchImpl(`${connection.url}/external-agents/status`, { method: 'GET', headers }),
    ]);
    if (!execRes.ok && !extRes.ok) {
      return {
        bridgeOnline: false,
        runtimes: {},
        externalAgents: {},
        reason: `Iris Bridge 返回 HTTP ${execRes.status}/${extRes.status}`,
      };
    }
    const execBody = execRes.ok ? ((await execRes.json().catch(() => ({}))) as { runtimes?: Record<string, LocalRuntimeProbeInfo> }) : {};
    const extBody = extRes.ok ? ((await extRes.json().catch(() => ({}))) as { agents?: Record<string, ExternalAgentProbeInfo> }) : {};
    const hasBridgePayload = Boolean(
      (execBody && typeof execBody === 'object' && execBody.runtimes)
      || (extBody && typeof extBody === 'object' && extBody.agents),
    );
    if (hasBridgePayload && connection.url && useAgentConnectionStore.getState().status !== 'ready') {
      useAgentConnectionStore.getState().setStatus('ready', { url: connection.url });
    }
    return {
      bridgeOnline: hasBridgePayload,
      runtimes: execBody.runtimes || {},
      externalAgents: extBody.agents || {},
      ...(hasBridgePayload ? {} : { reason: '响应缺少 Iris Bridge 能力清单。' }),
    };
  } catch (error) {
    return {
      bridgeOnline: false,
      runtimes: {},
      externalAgents: {},
      reason: error instanceof Error ? error.message : '无法连接本机 Iris Bridge。',
    };
  }
}

/** Execute an approval-gated, directory-scoped local runtime command via Local Bridge & auto-ingest outputs. */
export async function runControlledLocalExecViaBridge(
  request: {
    runtime: 'ffmpeg' | 'ffprobe' | 'node' | 'python';
    args: string[];
    authorizedDir: string;
    outputSubdir?: string;
    projectId?: string;
    timeoutMs?: number;
    approved: boolean;
    label?: string;
  },
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  ok: boolean;
  exitCode?: number;
  elapsedMs?: number;
  stdout?: string;
  stderr?: string;
  artifacts: PartitionedAssetRecord[];
  error?: { code?: string; message?: string };
}> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) {
    return {
      ok: false,
      artifacts: [],
      error: { code: 'BRIDGE_OFFLINE', message: '本机 Iris Bridge 未连接，无法执行受控本地命令。' },
    };
  }
  try {
    const res = await fetchImpl(`${connection.url}/exec/run`, {
      method: 'POST',
      headers: authHeaders(connection, true),
      body: JSON.stringify(request),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      exitCode?: number;
      elapsedMs?: number;
      stdout?: string;
      stderr?: string;
      artifacts?: Partial<PartitionedAssetRecord>[];
      error?: { code?: string; message?: string };
    };
    if (!res.ok || body.ok !== true) {
      return {
        ok: false,
        exitCode: body.exitCode,
        stdout: body.stdout,
        stderr: body.stderr,
        artifacts: [],
        error: body.error || { code: 'LOCAL_EXEC_FAILED', message: `受控本地执行失败（HTTP ${res.status}）` },
      };
    }
    const ingested = ingestHarvestedArtifacts(body.artifacts, request.projectId || 'default');
    return {
      ok: true,
      exitCode: body.exitCode,
      elapsedMs: body.elapsedMs,
      stdout: body.stdout,
      stderr: body.stderr,
      artifacts: ingested,
    };
  } catch (error) {
    return {
      ok: false,
      artifacts: [],
      error: { code: 'BRIDGE_UNREACHABLE', message: error instanceof Error ? error.message : '连接本机 Bridge 失败。' },
    };
  }
}

/**
 * Delegate a scoped creative/engineering task to Codex or Claude Code via Local Bridge & auto-ingest outputs.
 * `mayHaveSpent: true`（超时被杀 / Agent 启动后非零退出）：外部 Agent 可能已消耗用户额度，
 * 调用方不得自动重试（同 services/providerTaskErrors.ts 的规则），要重来须用户再确认。
 */
export async function delegateExternalAgentViaBridge(
  request: {
    agent: 'codex' | 'claude';
    prompt: string;
    authorizedDir: string;
    projectId?: string;
    lineageSnapshot?: Record<string, unknown>;
    conversationContext?: Array<{ role: 'user' | 'assistant'; text: string }>;
    timeoutMs?: number;
    approved: boolean;
    /** 接着做本机已有的 Codex 会话（codex exec resume）；只对 codex 有效。 */
    resumeThreadId?: string;
  },
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  ok: boolean;
  /** Bridge 上本次运行的 id（`.iris/runs/<runId>/`）。 */
  runId?: string;
  protocol?: string;
  summary?: string;
  /** Codex 会话 id（新开的或接着做的），下次可传 resumeThreadId。 */
  threadId?: string;
  events?: Array<Record<string, unknown>>;
  artifacts: PartitionedAssetRecord[];
  sharedTurn?: ByoaSharedTurn;
  /** 外部 Agent 已经跑过（超时 / 非零退出），可能已消耗额度；不要自动重试。 */
  mayHaveSpent?: boolean;
  /** 本次实际用量（成功、失败、超时都尽量给；source 'unknown' = 读不到，不估算）。Bridge 没跑起来时没有。 */
  usage?: ByoaRunUsage;
  /** Codex 额度百分比（运行前后），本机 app-server 读得到时才有。 */
  rateLimits?: ByoaRateLimits;
  error?: { code?: string; message?: string; details?: Record<string, unknown> };
}> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) {
    return {
      ok: false,
      artifacts: [],
      error: { code: 'BRIDGE_OFFLINE', message: '本机 Iris Bridge 未连接，无法委派外部 Agent。' },
    };
  }
  try {
    const res = await fetchImpl(`${connection.url}/external-agents/delegate`, {
      method: 'POST',
      headers: authHeaders(connection, true),
      body: JSON.stringify(request),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      runId?: string;
      protocol?: string;
      summary?: string;
      threadId?: string;
      events?: Array<Record<string, unknown>>;
      artifacts?: Partial<PartitionedAssetRecord>[];
      sharedTurn?: ByoaSharedTurn;
      mayHaveSpent?: boolean;
      usage?: unknown;
      rateLimits?: unknown;
      error?: { code?: string; message?: string; details?: Record<string, unknown> };
    };
    if (!res.ok || body.ok !== true) {
      const mayHaveSpent = body.mayHaveSpent === true || body.error?.details?.mayHaveSpent === true;
      const runId = body.runId || (typeof body.error?.details?.runId === 'string' ? body.error.details.runId : undefined);
      const threadId = body.threadId || (typeof body.error?.details?.threadId === 'string' ? body.error.details.threadId : undefined);
      // 外部 Agent 跑过（可能已花费）：用量一定记一笔（读不到也记一次「未返回 usage」）；没跑起来的失败不记。
      const usage = parseByoaUsage(body.usage ?? body.error?.details?.usage) ?? (mayHaveSpent ? parseByoaUsage({ source: 'unknown' }) : undefined);
      const rateLimits = parseByoaRateLimits(body.rateLimits ?? body.error?.details?.rateLimits);
      if (usage) recordByoaUsageToLedger({ agent: request.agent, runId, usage, outcome: body.error?.code === 'EXTERNAL_AGENT_TIMEOUT' ? 'aborted' : 'error' });
      return {
        ok: false,
        ...(runId ? { runId } : {}),
        ...(threadId ? { threadId } : {}),
        artifacts: [],
        ...(mayHaveSpent ? { mayHaveSpent: true } : {}),
        ...(usage ? { usage } : {}),
        ...(rateLimits ? { rateLimits } : {}),
        error: body.error || {
          code: 'EXTERNAL_AGENT_FAILED',
          message: mayHaveSpent
            ? `外部 Agent 运行失败（HTTP ${res.status}）。外部 Agent 可能已消耗额度，不会自动重试。`
            : `外部 Agent 委派失败（HTTP ${res.status}）`,
        },
      };
    }
    const ingested = ingestHarvestedArtifacts(body.artifacts, request.projectId || 'default');
    const usage = parseByoaUsage(body.usage);
    const rateLimits = parseByoaRateLimits(body.rateLimits);
    recordByoaUsageToLedger({ agent: request.agent, runId: body.runId, usage: usage ?? parseByoaUsage({ source: 'unknown' }), outcome: 'ok' });
    return {
      ok: true,
      ...(body.runId ? { runId: body.runId } : {}),
      protocol: body.protocol,
      summary: body.summary,
      ...(body.threadId ? { threadId: body.threadId } : {}),
      events: body.events,
      artifacts: ingested,
      sharedTurn: body.sharedTurn,
      ...(usage ? { usage } : {}),
      ...(rateLimits ? { rateLimits } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      artifacts: [],
      error: { code: 'BRIDGE_UNREACHABLE', message: error instanceof Error ? error.message : '连接本机 Bridge 失败。' },
    };
  }
}

export interface ByoaSharedTurnArtifactRef {
  assetId: string;
  kind: 'image' | 'video' | 'audio' | 'document' | string;
  filename: string;
  mimeType?: string;
  origin?: string;
}

export interface ByoaSharedTurn {
  turnId: string;
  agent: string;
  projectId: string;
  prompt: string;
  summary: string;
  steps: string[];
  artifacts: ByoaSharedTurnArtifactRef[];
  createdAt: string;
}

/** Read shared BYOA (Codex / Claude Code / DSH / external agent) conversation turns from Local Bridge. */
export async function fetchByoaConversations(
  projectId?: string,
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ bridgeOnline: boolean; turns: ByoaSharedTurn[] }> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) return { bridgeOnline: false, turns: [] };
  try {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    const res = await fetchImpl(`${connection.url}/external-agents/conversations${query}`, {
      method: 'GET',
      headers: authHeaders(connection, false),
    });
    if (!res.ok) return { bridgeOnline: false, turns: [] };
    const body = (await res.json().catch(() => ({}))) as { turns?: ByoaSharedTurn[] };
    return { bridgeOnline: true, turns: Array.isArray(body.turns) ? body.turns : [] };
  } catch {
    return { bridgeOnline: false, turns: [] };
  }
}

export interface CodexThreadSummary {
  id: string;
  preview: string;
  cwd: string | null;
  model: string | null;
  createdAt: number | null;
  updatedAt: number | null;
  status: string | null;
  parentThreadId: string | null;
}

/** 本机 Codex 会话列表（只读，Bridge 经 codex app-server thread/list 现读，不复制进 Iris）。 */
export async function fetchCodexThreads(
  query: { limit?: number; cursor?: string; cwd?: string } = {},
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; threads: CodexThreadSummary[]; nextCursor?: string | null; error?: { code?: string; message?: string } }> {
  const connection = explicitConnection !== undefined ? explicitConnection : await getManagedAgentConnection().catch(() => null);
  if (!connection) return { ok: false, threads: [], error: { code: 'BRIDGE_OFFLINE', message: '本机 Iris Bridge 未连接。' } };
  const params = new URLSearchParams();
  if (query.limit) params.set('limit', String(query.limit));
  if (query.cursor) params.set('cursor', query.cursor);
  if (query.cwd) params.set('cwd', query.cwd);
  try {
    const res = await fetchImpl(`${connection.url}/external-agents/codex/threads${params.size ? `?${params}` : ''}`, { method: 'GET', headers: authHeaders(connection, false) });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; threads?: CodexThreadSummary[]; nextCursor?: string | null; error?: { code?: string; message?: string } };
    if (!res.ok || body.ok !== true) return { ok: false, threads: [], error: body.error || { code: 'CODEX_THREADS_FAILED', message: `读取 Codex 会话失败（HTTP ${res.status}）` } };
    return { ok: true, threads: Array.isArray(body.threads) ? body.threads : [], nextCursor: body.nextCursor ?? null };
  } catch (error) {
    return { ok: false, threads: [], error: { code: 'BRIDGE_UNREACHABLE', message: error instanceof Error ? error.message : '连接本机 Bridge 失败。' } };
  }
}

/** 读一条本机 Codex 会话：元信息 + 最近 40 条用户 / 助手文字（只读）。 */
export async function fetchCodexThread(
  threadId: string,
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; thread?: CodexThreadSummary; messages: Array<{ role: 'user' | 'assistant'; text: string }>; truncated?: boolean; error?: { code?: string; message?: string } }> {
  const connection = explicitConnection !== undefined ? explicitConnection : await getManagedAgentConnection().catch(() => null);
  if (!connection) return { ok: false, messages: [], error: { code: 'BRIDGE_OFFLINE', message: '本机 Iris Bridge 未连接。' } };
  try {
    const res = await fetchImpl(`${connection.url}/external-agents/codex/threads/${encodeURIComponent(threadId)}`, { method: 'GET', headers: authHeaders(connection, false) });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; thread?: CodexThreadSummary; messages?: Array<{ role: 'user' | 'assistant'; text: string }>; truncated?: boolean; error?: { code?: string; message?: string } };
    if (!res.ok || body.ok !== true) return { ok: false, messages: [], error: body.error || { code: 'CODEX_THREAD_FAILED', message: `读取 Codex 会话失败（HTTP ${res.status}）` } };
    return { ok: true, ...(body.thread ? { thread: body.thread } : {}), messages: Array.isArray(body.messages) ? body.messages : [], truncated: Boolean(body.truncated) };
  } catch (error) {
    return { ok: false, messages: [], error: { code: 'BRIDGE_UNREACHABLE', message: error instanceof Error ? error.message : '连接本机 Bridge 失败。' } };
  }
}

/** Push a sanitized shared BYOA turn to Local Bridge so Chat & Canvas project it live. */
export async function shareByoaConversationTurn(
  turn: {
    agent: string;
    projectId?: string;
    prompt?: string;
    summary?: string;
    steps?: string[];
    artifacts?: ByoaSharedTurnArtifactRef[];
  },
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; turn?: ByoaSharedTurn }> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) return { ok: false };
  try {
    const res = await fetchImpl(`${connection.url}/external-agents/conversations/share`, {
      method: 'POST',
      headers: authHeaders(connection, true),
      body: JSON.stringify(turn),
    });
    if (!res.ok) return { ok: false };
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; turn?: ByoaSharedTurn };
    return { ok: Boolean(body.ok), turn: body.turn };
  } catch {
    return { ok: false };
  }
}

/** Sync BYOA multimodal GenAI assets from Local Bridge `/agent-inbox` into `sharedAssetPartitionStore`. */
export async function syncByoaInboxAssets(
  projectId?: string,
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ bridgeOnline: boolean; synced: number; deduplicated: number }> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) return { bridgeOnline: false, synced: 0, deduplicated: 0 };
  const result = await sharedAssetPartitionStore.syncFromLocalInbox(connection, projectId, fetchImpl);
  return { bridgeOnline: true, ...result };
}

/** Download real binary bytes of a harvested BYOA multimodal asset (`GET /agent-inbox/:assetId/content`). */
export async function fetchByoaAssetBlob(
  assetId: string,
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; blob: Blob; bytes: Uint8Array; mimeType: string } | { ok: false; error: string }> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) return { ok: false, error: '本机 Iris Bridge 未连接。' };
  try {
    const res = await fetchImpl(`${connection.url}/agent-inbox/${encodeURIComponent(assetId)}/content`, {
      method: 'GET',
      headers: authHeaders(connection, false),
    });
    if (!res.ok) return { ok: false, error: `拉取外部素材失败（HTTP ${res.status}）` };
    const mimeType = res.headers.get('content-type') || 'application/octet-stream';
    const bytes = new Uint8Array(await res.arrayBuffer());
    const blob = new Blob([bytes], { type: mimeType });
    return { ok: true, blob, bytes, mimeType };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '拉取外部素材内容失败。' };
  }
}

export interface ByoaLiveSubscriptionOptions {
  projectId?: string;
  onConnected?: () => void;
  onAsset?: (asset: PartitionedAssetRecord) => void;
  onTurn?: (turn: ByoaSharedTurn) => void;
  onDisconnected?: () => void;
  reconnectMs?: number;
}

/**
 * Subscribe to Local Bridge SSE (`/events`) using authenticated header-based `fetch()` streaming
 * (never leaks tokens in URL query strings). Automatically ingests `agent_inbox_ingested` into
 * `sharedAssetPartitionStore` and forwards `external_agent_turn` live to Chat/Canvas UI.
 * Returns a clean unsubscribe function; silently no-ops when running in pure-web mode.
 */
export function subscribeByoaLiveEvents(
  options: ByoaLiveSubscriptionOptions,
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): () => void {
  let closed = false;
  let activeController: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let lastConnectedUrl = '';
  const baseRetryMs = Math.max(400, options.reconnectMs ?? 2500);
  let retryDelay = baseRetryMs;
  const projectFilter = options.projectId || '';

  const matchesProject = (pid: string | undefined) => !projectFilter || !pid || pid === projectFilter || pid === 'default';

  const dispatchFrame = (eventName: string, rawData: string) => {
    if (!rawData) return;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }
    if (eventName === 'hello') {
      retryDelay = baseRetryMs;
      if (useAgentConnectionStore.getState().status !== 'ready' && lastConnectedUrl) {
        useAgentConnectionStore.getState().setStatus('ready', { url: lastConnectedUrl });
      }
      options.onConnected?.();
      return;
    }
    if (eventName === 'agent_inbox_ingested') {
      const rawAsset = (payload.asset ?? payload) as Partial<PartitionedAssetRecord> & { id?: string; name?: string };
      const filename = rawAsset.filename || rawAsset.name;
      if (!filename || !matchesProject(rawAsset.projectId)) return;
      const ingested = ingestHarvestedArtifacts(
        [{
          ...rawAsset,
          assetId: rawAsset.assetId || rawAsset.id,
          filename,
        }],
        projectFilter || 'default',
      );
      if (ingested[0]) options.onAsset?.(ingested[0]);
      return;
    }
    if (eventName === 'external_agent_turn') {
      const turn = (payload.turn ?? payload) as ByoaSharedTurn;
      if (!turn || typeof turn.turnId !== 'string' || !matchesProject(turn.projectId)) return;
      options.onTurn?.(turn);
    }
  };

  const connect = async () => {
    if (closed) return;
    const connection = explicitConnection !== undefined
      ? explicitConnection
      : await getManagedAgentConnection().catch(() => null);
    if (closed || !connection) return;
    lastConnectedUrl = connection.url;

    const controller = new AbortController();
    activeController = controller;
    const clientId = `byoa_live_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      const res = await fetchImpl(`${connection.url}/events?clientId=${encodeURIComponent(clientId)}`, {
        method: 'GET',
        headers: {
          ...authHeaders(connection, false),
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(`SSE HTTP ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!closed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sepIdx = buffer.indexOf('\n\n');
        while (sepIdx >= 0) {
          const block = buffer.slice(0, sepIdx).replace(/\r/g, '');
          buffer = buffer.slice(sepIdx + 2);
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length > 0) dispatchFrame(eventName, dataLines.join('\n'));
          sepIdx = buffer.indexOf('\n\n');
        }
      }
    } catch {
      // Abort or transient disconnect handled below
    } finally {
      if (activeController === controller) activeController = null;
      if (!closed) {
        options.onDisconnected?.();
        const wait = retryDelay;
        retryDelay = Math.min(30_000, Math.round(retryDelay * 1.6));
        retryTimer = setTimeout(() => {
          retryTimer = null;
          void connect();
        }, wait);
      }
    }
  };

  void connect();

  return () => {
    closed = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    try { activeController?.abort(); } catch { /* ignore */ }
    activeController = null;
  };
}
