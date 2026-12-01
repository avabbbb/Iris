// Browser client for the authenticated Web-first <-> Local Creative Host Bridge.
// Reuses existing `getManagedAgentConnection()` (no parallel auth/pairing system).
// Strictly reports `bridgeOnline: false` when disconnected — NEVER fakes live host state.

import { getManagedAgentConnection, type ManagedAgentConnection } from '../managedAgentConnection';

export type LiveCreativeHostId = 'resolve' | 'after-effects' | 'premiere' | 'photoshop' | 'jianying';
export type AllowedLiveHostAction =
  | 'refresh_context'
  | 'export_current_frame'
  | 'import_media_pool_candidate'
  | 'apply_native_effect';

export interface LiveCreativeHostSnapshot {
  host: LiveCreativeHostId;
  status: 'online' | 'no_document' | 'stale' | 'offline';
  stale: boolean;
  ageMs?: number;
  deviceId?: string;
  hostVersion?: string;
  documentId?: string;
  documentName?: string;
  capabilities?: string[];
  timeline?: Record<string, unknown> | null;
  compContext?: Record<string, unknown> | null;
  selection?: Record<string, unknown> | null;
  revision?: number;
  lastHeartbeatAt?: string;
}

export interface LiveCreativeHostActionRecord {
  actionId: string;
  host: LiveCreativeHostId;
  action: AllowedLiveHostAction;
  expectedDocumentId: string;
  idempotencyKey: string;
  status: 'queued' | 'in_progress' | 'confirmed' | 'rejected' | 'unknown';
  result?: Record<string, unknown> | null;
  error?: { code?: string; message?: string } | null;
}

export interface LiveHostDiscoveryResult {
  bridgeOnline: boolean;
  hosts: LiveCreativeHostSnapshot[];
  serverTime?: string;
  reason?: string;
}

function authHeaders(connection: ManagedAgentConnection, hasBody = false): Record<string, string> {
  return {
    'x-flovart-agent-token': connection.token,
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
  };
}

export async function fetchLiveCreativeHosts(
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<LiveHostDiscoveryResult> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) {
    return {
      bridgeOnline: false,
      hosts: [],
      reason: '本机 Iris Bridge 未连接（当前运行在纯网页模式）。',
    };
  }
  try {
    const response = await fetchImpl(`${connection.url}/studio-hosts`, {
      method: 'GET',
      headers: authHeaders(connection),
    });
    if (!response.ok) {
      return { bridgeOnline: false, hosts: [], reason: `Iris Bridge 返回 HTTP ${response.status}` };
    }
    const body = (await response.json()) as { ok?: boolean; hosts?: LiveCreativeHostSnapshot[]; serverTime?: string };
    return {
      bridgeOnline: true,
      hosts: Array.isArray(body.hosts) ? body.hosts : [],
      serverTime: body.serverTime,
    };
  } catch (error) {
    return {
      bridgeOnline: false,
      hosts: [],
      reason: error instanceof Error ? error.message : '无法连接本机 Iris Bridge。',
    };
  }
}

export async function dispatchLiveHostAction(
  request: {
    host: LiveCreativeHostId;
    action: AllowedLiveHostAction;
    expectedDocumentId?: string;
    idempotencyKey?: string;
    payload?: Record<string, unknown>;
    wait?: boolean;
    timeoutMs?: number;
  },
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  ok: boolean;
  replayed?: boolean;
  action?: LiveCreativeHostActionRecord;
  host?: LiveCreativeHostSnapshot;
  error?: { code?: string; message?: string };
}> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) {
    return {
      ok: false,
      error: {
        code: 'BRIDGE_OFFLINE',
        message: '本机 Iris Bridge 未连接，无法向 DaVinci Resolve / After Effects 下发实时操作。',
      },
    };
  }
  try {
    const response = await fetchImpl(`${connection.url}/studio-hosts/actions`, {
      method: 'POST',
      headers: authHeaders(connection, true),
      body: JSON.stringify(request),
    });
    const body = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      replayed?: boolean;
      action?: LiveCreativeHostActionRecord;
      host?: LiveCreativeHostSnapshot;
      error?: { code?: string; message?: string };
    };
    if (!response.ok || !body.ok) {
      return {
        ok: false,
        error: body.error || { code: 'HOST_ACTION_FAILED', message: `宿主操作失败（HTTP ${response.status}）` },
      };
    }
    return {
      ok: true,
      replayed: body.replayed,
      action: body.action,
      host: body.host,
    };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: 'BRIDGE_UNREACHABLE',
        message: error instanceof Error ? error.message : '无法连接本机 Iris Bridge。',
      },
    };
  }
}

export interface JianyingDraftListItem {
  draftId: string;
  draftName: string;
  rootRef?: string;
  updatedAt?: string;
  durationSec?: number;
  readOnly: true;
}

export async function fetchJianyingDrafts(
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ bridgeOnline: boolean; readOnly: true; drafts: JianyingDraftListItem[]; reason?: string }> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) {
    return {
      bridgeOnline: false,
      readOnly: true,
      drafts: [],
      reason: '本机 Iris Bridge 未连接（当前运行在纯网页模式）。',
    };
  }
  try {
    const response = await fetchImpl(`${connection.url}/studio-hosts/jianying/drafts`, {
      method: 'GET',
      headers: authHeaders(connection),
    });
    if (!response.ok) {
      return { bridgeOnline: false, readOnly: true, drafts: [], reason: `HTTP ${response.status}` };
    }
    const body = (await response.json()) as { drafts?: JianyingDraftListItem[] };
    return { bridgeOnline: true, readOnly: true, drafts: Array.isArray(body.drafts) ? body.drafts : [] };
  } catch (error) {
    return {
      bridgeOnline: false,
      readOnly: true,
      drafts: [],
      reason: error instanceof Error ? error.message : '无法读取剪映草稿列表',
    };
  }
}
