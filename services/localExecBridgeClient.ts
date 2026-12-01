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
    return {
      bridgeOnline: true,
      runtimes: execBody.runtimes || {},
      externalAgents: extBody.agents || {},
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

/** Delegate a scoped creative/engineering task to Codex or Claude Code via Local Bridge & auto-ingest outputs. */
export async function delegateExternalAgentViaBridge(
  request: {
    agent: 'codex' | 'claude';
    prompt: string;
    authorizedDir: string;
    projectId?: string;
    lineageSnapshot?: Record<string, unknown>;
    timeoutMs?: number;
    approved: boolean;
  },
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  ok: boolean;
  protocol?: string;
  summary?: string;
  events?: Array<Record<string, unknown>>;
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
      protocol?: string;
      summary?: string;
      events?: Array<Record<string, unknown>>;
      artifacts?: Partial<PartitionedAssetRecord>[];
      error?: { code?: string; message?: string };
    };
    if (!res.ok || body.ok !== true) {
      return {
        ok: false,
        artifacts: [],
        error: body.error || { code: 'EXTERNAL_AGENT_FAILED', message: `外部 Agent 委派失败（HTTP ${res.status}）` },
      };
    }
    const ingested = ingestHarvestedArtifacts(body.artifacts, request.projectId || 'default');
    return {
      ok: true,
      protocol: body.protocol,
      summary: body.summary,
      events: body.events,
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
