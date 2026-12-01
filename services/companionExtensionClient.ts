// Web-First Client for Iris Lightweight Companion & Two-Way Extension Sync Bridge.
//
// Connects https://iris.avabbbb.com to:
//   1. Browser Extension Two-Way Sync Hub (`bridge.heartbeat`, `bridge.sync.pull`, `bridge.sync.push`)
//   2. Local Companion Native Messaging (`companion.invoke` -> safe FFmpeg 10-bit compat transcode,
//      `.iris/agent-inbox/` drop-folder scan, Resolve / AE / PR / PS live host bridge, Jianying read-only drafts)
// without hitting Chrome 142+ Local Network Access blocks on `http://127.0.0.1`.
// When the extension is absent or unpaired, degrades honestly to `pure-web-unavailable` with zero errors.

import type { ExtensionBridge } from './extensionBridge';
import type { PartitionedAssetRecord } from './agentAssetLineage';
import type { LiveCreativeHostSnapshot } from './studio/liveHostBridgeClient';

export type CompanionActionName =
  | 'companion.ping'
  | 'media.probe'
  | 'media.transcode_compat'
  | 'inbox.scan'
  | 'assets.list'
  | 'assets.push'
  | 'lineage.export'
  | 'host.bridge.forward'
  | 'jianying.list_drafts'
  | 'jianying.read_draft';

export interface CompanionInvokeResult<T = unknown> {
  ok: boolean;
  mode: 'extension-companion' | 'pure-web-unavailable';
  result?: T;
  error?: { code: string; message: string };
}

export interface BridgeSyncSnapshot {
  revision: number;
  hasChanges: boolean;
  companionOnline: boolean;
  activeWebPeerCount: number;
  hosts: LiveCreativeHostSnapshot[];
  assets: PartitionedAssetRecord[];
  serverTime: string;
}

export interface WebExtensionPortLike {
  postMessage(msg: unknown): void;
  onMessage: { addListener(fn: (msg: unknown) => void): void; removeListener?(fn: (msg: unknown) => void): void };
  onDisconnect?: { addListener(fn: () => void): void };
}

export async function invokeCompanionViaPort<T = unknown>(
  port: WebExtensionPortLike | null,
  action: CompanionActionName,
  payload: Record<string, unknown> = {},
  timeoutMs = 20_000,
): Promise<CompanionInvokeResult<T>> {
  if (!port) {
    return {
      ok: false,
      mode: 'pure-web-unavailable',
      error: {
        code: 'COMPANION_NOT_INSTALLED',
        message: '未检测到本地轻插件，当前处于纯网页模式（零安装可用）。如需本地 10-bit 转码、剪映只读草稿或专业宿主同步，可按需安装 Iris 浏览器扩展。',
      },
    };
  }

  const id = `cmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  return new Promise<CompanionInvokeResult<T>>(resolve => {
    let settled = false;
    const finish = (res: CompanionInvokeResult<T>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      port.onMessage.removeListener?.(onMessage);
      resolve(res);
    };

    const timer = setTimeout(() => {
      finish({
        ok: false,
        mode: 'extension-companion',
        error: { code: 'COMPANION_TIMEOUT', message: `轻插件动作 ${action} 超时（${timeoutMs}ms）` },
      });
    }, timeoutMs);

    const onMessage = (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const msg = raw as { replyTo?: string; ok?: boolean; result?: T; error?: string };
      if (msg.replyTo !== id) return;
      if (msg.ok) {
        finish({ ok: true, mode: 'extension-companion', result: msg.result });
      } else {
        finish({
          ok: false,
          mode: 'extension-companion',
          error: { code: 'COMPANION_REJECTED', message: String(msg.error || '轻插件调用失败') },
        });
      }
    };

    port.onMessage.addListener(onMessage);
    port.onDisconnect?.addListener(() => {
      finish({
        ok: false,
        mode: 'extension-companion',
        error: { code: 'COMPANION_DISCONNECTED', message: '扩展通道已断开' },
      });
    });

    try {
      port.postMessage({ id, type: 'companion.invoke', action, payload, timeoutMs });
    } catch (err) {
      finish({
        ok: false,
        mode: 'extension-companion',
        error: { code: 'COMPANION_SEND_FAILED', message: err instanceof Error ? err.message : String(err) },
      });
    }
  });
}

/**
 * Invokes a Companion action directly through the existing paired `ExtensionBridge` singleton.
 */
export async function invokeCompanionViaBridge<T = unknown>(
  bridge: Pick<ExtensionBridge, 'getState' | 'supports' | 'request'> | null,
  action: CompanionActionName,
  payload: Record<string, unknown> = {},
  timeoutMs = 20_000,
): Promise<CompanionInvokeResult<T>> {
  if (!bridge || bridge.getState().status !== 'approved' || !bridge.supports('companion.native.bridge')) {
    return {
      ok: false,
      mode: 'pure-web-unavailable',
      error: {
        code: 'COMPANION_NOT_INSTALLED',
        message: '扩展未配对或未启用 Companion 桥接，当前安全运行在纯网页模式。',
      },
    };
  }
  try {
    const result = await bridge.request<T>('companion.invoke', { action, payload, timeoutMs }, timeoutMs);
    return { ok: true, mode: 'extension-companion', result };
  } catch (err) {
    return {
      ok: false,
      mode: 'extension-companion',
      error: { code: 'COMPANION_INVOKE_ERROR', message: err instanceof Error ? err.message : String(err) },
    };
  }
}

/**
 * Two-way Web <-> Extension <-> Companion sync heartbeat:
 * Pushes local Web Agent Assets + active projectId, and receives merged Companion/External-Agent assets +
 * live Resolve/AE/PR/PS/Jianying host snapshots in one round-trip.
 */
export async function syncTwoWayWithExtensionBridge(
  bridge: Pick<ExtensionBridge, 'getState' | 'supports' | 'request'> | null,
  input: { projectId: string; localAssets?: readonly PartitionedAssetRecord[]; timeoutMs?: number },
): Promise<CompanionInvokeResult<BridgeSyncSnapshot>> {
  if (!bridge || bridge.getState().status !== 'approved' || !bridge.supports('bridge.two_way_sync')) {
    return {
      ok: false,
      mode: 'pure-web-unavailable',
      error: {
        code: 'EXTENSION_SYNC_UNAVAILABLE',
        message: '浏览器扩展尚未配对双向同步，当前使用本地 IndexedDB 独立运行。',
      },
    };
  }
  try {
    const snapshot = await bridge.request<BridgeSyncSnapshot>(
      'bridge.heartbeat',
      {
        projectId: input.projectId,
        assets: input.localAssets ? [...input.localAssets] : [],
      },
      input.timeoutMs ?? 12_000,
    );
    return { ok: true, mode: 'extension-companion', result: snapshot };
  } catch (err) {
    return {
      ok: false,
      mode: 'extension-companion',
      error: { code: 'BRIDGE_SYNC_FAILED', message: err instanceof Error ? err.message : String(err) },
    };
  }
}
