// One Workspace: Unified Project Metadata, Hybrid Asset ID Registry & Conflict-Safe Persistence.
// One product, one workspace, multiple execution environments (Web, Desktop, Resolve/AE plugins, CLI):
//   - Distinguishes project metadata, cloud media, local originals, proxies/thumbnails, host refs & caches.
//   - Never forces 4K local originals to upload or duplicate across Web/Desktop IndexedDBs.
//   - Uses simple optimistic revision locking + per-project deterministic merge (no heavy CRDTs).

import type { WorkflowProject } from '../components/workflow/types';
import type { DirectoryHandleLike } from './localFolderSource';
import { getManagedAgentConnection, type ManagedAgentConnection } from './managedAgentConnection';

export const ONE_WORKSPACE_SCHEMA = 'iris.workspace/1' as const;
export const ONE_WORKSPACE_FILENAME = 'workspace.v1.json';

export type HybridAssetStorageTier =
  | 'project_metadata'
  | 'cloud_media'
  | 'local_original'
  | 'proxy_thumbnail'
  | 'host_reference'
  | 'ephemeral_cache';

export interface UnifiedAssetLocation {
  storage: 'local' | 'indexeddb' | 'cloud' | 'none';
  deviceId?: string;
  storageKey?: string;
  localFolderId?: string;
  relativePath?: string;
  sha256?: string;
  bytes?: number;
  width?: number;
  height?: number;
  mimeType?: string;
}

export interface UnifiedAssetRecord {
  assetId: string;
  name: string;
  kind: 'image' | 'video' | 'audio' | 'document';
  tier: HybridAssetStorageTier;
  original: UnifiedAssetLocation;
  proxy?: UnifiedAssetLocation;
  references: {
    canvasNodeIds: string[];
    cutSourceIds: string[];
    hostLocators: Array<{ host: string; locator: Record<string, string | number> }>;
  };
  updatedAt: string;
}

export type AssetAvailabilityStatus =
  | 'online'
  | 'proxy_only'
  | 'offline_other_device'
  | 'missing';

export interface OneWorkspaceDocument {
  schemaVersion: typeof ONE_WORKSPACE_SCHEMA;
  workspaceId: string;
  revision: number;
  updatedAt: string;
  updatedByDeviceId: string;
  activeProjectId: string | null;
  projects: WorkflowProject[];
  cutTimelines: Record<string, unknown>;
  assets: Record<string, UnifiedAssetRecord>;
  memory: { personal: unknown[]; byProject: Record<string, unknown[]> };
}

export interface WorkspaceMergeConflict {
  projectId: string;
  localDraftVersion: number;
  remoteDraftVersion: number;
  winner: 'local' | 'remote';
  reason: string;
}

export interface WorkspaceMergeResult {
  merged: OneWorkspaceDocument;
  conflicts: WorkspaceMergeConflict[];
}

/** Deterministic stable Asset ID derived from content SHA-256 (preferred) or opaque locator identity. */
export function buildUnifiedAssetId(seed: { sha256?: string; fallbackKey?: string }): string {
  const hash = String(seed.sha256 || '').trim().toLowerCase().replace(/[^a-f0-9]/g, '');
  if (hash.length >= 12) return `asset_${hash.slice(0, 16)}`;
  const raw = String(seed.fallbackKey || 'unknown').trim();
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `asset_ref_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Honest capability boundary: evaluates whether an asset's full original or proxy is reachable
 * on the current device/environment without faking availability when a workstation is offline.
 */
export function resolveAssetAvailability(
  asset: UnifiedAssetRecord,
  context: { currentDeviceId: string; bridgeOnline: boolean; cloudAvailable?: boolean },
): { status: AssetAvailabilityStatus; canInspectProxy: boolean; canExportFullRes: boolean; note: string } {
  const orig = asset.original;
  const proxy = asset.proxy;

  const originalReachable =
    orig.storage === 'indexeddb'
    || (orig.storage === 'cloud' && context.cloudAvailable !== false)
    || (orig.storage === 'local'
      && (!orig.deviceId || orig.deviceId === context.currentDeviceId)
      && (context.bridgeOnline || Boolean(orig.localFolderId)));

  if (originalReachable) {
    return {
      status: 'online',
      canInspectProxy: true,
      canExportFullRes: true,
      note: '原素材在线可读，支持无损处理与全分辨率导出。',
    };
  }

  const proxyReachable = Boolean(
    proxy
    && (proxy.storage === 'indexeddb' || (proxy.storage === 'cloud' && context.cloudAvailable !== false)),
  );

  if (proxyReachable) {
    return {
      status: 'proxy_only',
      canInspectProxy: true,
      canExportFullRes: false,
      note: `原素材位于设备「${orig.deviceId || '本机'}」当前离线；当前仅使用 Proxy/关键帧供预览与 Agent 审片，全分辨率导出需连回原设备。`,
    };
  }

  if (orig.storage === 'local' && orig.deviceId && orig.deviceId !== context.currentDeviceId) {
    return {
      status: 'offline_other_device',
      canInspectProxy: false,
      canExportFullRes: false,
      note: `原素材保存在另一台离线设备「${orig.deviceId}」且无可用 Proxy。`,
    };
  }

  return {
    status: 'missing',
    canInspectProxy: false,
    canExportFullRes: false,
    note: '素材原件与 Proxy 均不可用，请重新授权本地文件夹或重连原设备。',
  };
}

/**
 * Simple, deterministic optimistic-lock merge between a local workspace draft and a newer remote/disk snapshot.
 * Keeps ALL projects from both sides (never drops a newly created project) and resolves per-project edits
 * by higher `draftVersion` (breaking ties with `updatedAt`), reporting explicit conflicts.
 */
export function mergeWorkspaceRevisions(
  local: OneWorkspaceDocument,
  remote: OneWorkspaceDocument,
): WorkspaceMergeResult {
  const byId = new Map<string, WorkflowProject>();
  const conflicts: WorkspaceMergeConflict[] = [];

  for (const p of remote.projects) byId.set(p.id, p);
  for (const localProj of local.projects) {
    const remoteProj = byId.get(localProj.id);
    if (!remoteProj) {
      byId.set(localProj.id, localProj);
      continue;
    }
    const localVer = localProj.draftVersion || 1;
    const remoteVer = remoteProj.draftVersion || 1;
    const localTs = Date.parse(localProj.updatedAt || '') || 0;
    const remoteTs = Date.parse(remoteProj.updatedAt || '') || 0;
    if (localVer === remoteVer && localTs === remoteTs) continue;

    const localWins = localVer > remoteVer || (localVer === remoteVer && localTs >= remoteTs);
    byId.set(localProj.id, localWins ? localProj : remoteProj);
    conflicts.push({
      projectId: localProj.id,
      localDraftVersion: localVer,
      remoteDraftVersion: remoteVer,
      winner: localWins ? 'local' : 'remote',
      reason: localWins
        ? `保留本地更高版本（draftVersion ${localVer} vs ${remoteVer}）`
        : `保留共享工作区更高版本（draftVersion ${remoteVer} vs ${localVer}）`,
    });
  }

  const mergedAssets: Record<string, UnifiedAssetRecord> = { ...remote.assets };
  for (const [id, localAsset] of Object.entries(local.assets || {})) {
    const remoteAsset = mergedAssets[id];
    if (!remoteAsset) {
      mergedAssets[id] = localAsset;
    } else {
      mergedAssets[id] = {
        ...remoteAsset,
        ...localAsset,
        references: {
          canvasNodeIds: [...new Set([...remoteAsset.references.canvasNodeIds, ...localAsset.references.canvasNodeIds])],
          cutSourceIds: [...new Set([...remoteAsset.references.cutSourceIds, ...localAsset.references.cutSourceIds])],
          hostLocators: localAsset.references.hostLocators.length
            ? localAsset.references.hostLocators
            : remoteAsset.references.hostLocators,
        },
      };
    }
  }

  return {
    merged: {
      schemaVersion: ONE_WORKSPACE_SCHEMA,
      workspaceId: remote.workspaceId || local.workspaceId || 'default',
      revision: Math.max(remote.revision, local.revision),
      updatedAt: new Date().toISOString(),
      updatedByDeviceId: local.updatedByDeviceId,
      activeProjectId: local.activeProjectId || remote.activeProjectId,
      projects: [...byId.values()],
      cutTimelines: { ...remote.cutTimelines, ...local.cutTimelines },
      assets: mergedAssets,
      memory: {
        personal: local.memory?.personal?.length ? local.memory.personal : (remote.memory?.personal || []),
        byProject: { ...(remote.memory?.byProject || {}), ...(local.memory?.byProject || {}) },
      },
    },
    conflicts,
  };
}

/** Read shared One-Workspace document directly from authenticated local Iris Bridge (`~/.iris/workspace/`). */
export async function loadWorkspaceFromBridge(
  explicitConnection?: ManagedAgentConnection | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; workspace: OneWorkspaceDocument } | { ok: false; reason: string }> {
  const connection = explicitConnection !== undefined
    ? explicitConnection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) return { ok: false, reason: '本机 Iris Bridge 未连接。' };
  try {
    const res = await fetchImpl(`${connection.url}/workspace/document`, {
      method: 'GET',
      headers: { 'x-flovart-agent-token': connection.token },
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; workspace?: OneWorkspaceDocument; error?: { message?: string } };
    if (!res.ok || !body.ok || !body.workspace) {
      return { ok: false, reason: body.error?.message || `读取工作区失败（HTTP ${res.status}）` };
    }
    return { ok: true, workspace: body.workspace };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : '无法读取共享工作区。' };
  }
}

/** Save to shared One-Workspace document with optimistic revision locking and automatic 1-round conflict merge. */
export async function saveWorkspaceToBridge(
  doc: OneWorkspaceDocument,
  options: { autoMergeOnConflict?: boolean; connection?: ManagedAgentConnection | null; fetchImpl?: typeof fetch } = {},
): Promise<{
  ok: true;
  workspace: OneWorkspaceDocument;
  conflicts: WorkspaceMergeConflict[];
} | { ok: false; code?: string; reason: string; latest?: OneWorkspaceDocument }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const connection = options.connection !== undefined
    ? options.connection
    : await getManagedAgentConnection().catch(() => null);
  if (!connection) return { ok: false, code: 'BRIDGE_OFFLINE', reason: '本机 Iris Bridge 未连接。' };

  const attemptSave = async (payload: OneWorkspaceDocument, expectedRevision: number) => {
    const res = await fetchImpl(`${connection.url}/workspace/document`, {
      method: 'POST',
      headers: {
        'x-flovart-agent-token': connection.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        expectedRevision,
        workspaceId: payload.workspaceId,
        deviceId: payload.updatedByDeviceId,
        activeProjectId: payload.activeProjectId,
        projects: payload.projects,
        cutTimelines: payload.cutTimelines,
        assets: payload.assets,
        memory: payload.memory,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      workspace?: OneWorkspaceDocument;
      error?: { code?: string; message?: string; details?: { latest?: OneWorkspaceDocument; currentRevision?: number } };
    };
    return { res, body };
  };

  try {
    const first = await attemptSave(doc, doc.revision);
    if (first.res.ok && first.body.ok && first.body.workspace) {
      return { ok: true, workspace: first.body.workspace, conflicts: [] };
    }
    if (first.res.status === 409 && first.body.error?.code === 'REVISION_CONFLICT' && first.body.error.details?.latest) {
      const latest = first.body.error.details.latest;
      if (options.autoMergeOnConflict === false) {
        return { ok: false, code: 'REVISION_CONFLICT', reason: first.body.error.message || '版本冲突', latest };
      }
      const { merged, conflicts } = mergeWorkspaceRevisions(doc, latest);
      const retry = await attemptSave(merged, latest.revision);
      if (retry.res.ok && retry.body.ok && retry.body.workspace) {
        return { ok: true, workspace: retry.body.workspace, conflicts };
      }
      return { ok: false, code: retry.body.error?.code, reason: retry.body.error?.message || '合并后重试仍失败。' };
    }
    return { ok: false, code: first.body.error?.code, reason: first.body.error?.message || `保存工作区失败（HTTP ${first.res.status}）` };
  } catch (error) {
    return { ok: false, code: 'BRIDGE_UNREACHABLE', reason: error instanceof Error ? error.message : '无法保存共享工作区。' };
  }
}

type WritableFileHandleLike = {
  getFile: () => Promise<File>;
  createWritable?: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
};

type WritableDirectoryHandleLike = Omit<DirectoryHandleLike, 'getFileHandle'> & {
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<WritableFileHandleLike>;
};

/** Zero-install Chrome/Edge File System Access API single-folder persistence (`workspace.v1.json`). */
export async function saveWorkspaceToDirectory(
  dirHandle: WritableDirectoryHandleLike,
  doc: OneWorkspaceDocument,
): Promise<void> {
  if (dirHandle.queryPermission) {
    const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted' && dirHandle.requestPermission) {
      const granted = await dirHandle.requestPermission({ mode: 'readwrite' });
      if (granted !== 'granted') throw new Error('用户未授予本地工作区文件夹读写权限。');
    }
  }
  const fileHandle = await dirHandle.getFileHandle(ONE_WORKSPACE_FILENAME, { create: true });
  if (typeof fileHandle.createWritable !== 'function') {
    throw new Error('当前浏览器不支持向授权目录写入文件。');
  }
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(doc, null, 2));
  await writable.close();
}

export async function loadWorkspaceFromDirectory(
  dirHandle: WritableDirectoryHandleLike,
): Promise<OneWorkspaceDocument | null> {
  try {
    const fileHandle = await dirHandle.getFileHandle(ONE_WORKSPACE_FILENAME, { create: false });
    const file = await fileHandle.getFile();
    const rawText = typeof file.text === 'function'
      ? await file.text()
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(reader.error || new Error('read failed'));
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsText(file);
        });
    const parsed = JSON.parse(rawText) as OneWorkspaceDocument;
    if (!parsed || parsed.schemaVersion !== ONE_WORKSPACE_SCHEMA) return null;
    return parsed;
  } catch {
    return null;
  }
}
