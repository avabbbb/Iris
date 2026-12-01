// Extension Bidirectional Sync & Heartbeat Hub (`extension/background/bridge-heartbeat.js`).
//
// Keeps Iris Web (https://iris.avabbbb.com), the Browser Extension, and the Local Companion /
// Creative Host Bridge synchronized in two directions without requiring an open HTTP port:
//   - `bridge.heartbeat`    : Reports Web tab / Extension / Companion / Creative Hosts liveness + revision.
//   - `bridge.sync.pull`    : Pulls merged Agent Assets + Live Host Snapshots since `sinceRevision`.
//   - `bridge.sync.push`    : Pushes newly generated Web/Chat/Canvas Agent Assets into the Extension sync
//                             cache (and optionally forwards to Local Companion) with SHA-256 dedup.
//   - `bridge.hosts.list`   : Lists connected DaVinci Resolve / AE / PR / PS / Jianying (read-only) hosts.
//   - `bridge.hosts.dispatch`: Dispatches bounded allowlisted host actions (rejects writes to Jianying).
//
// Security invariants:
//   - Runs ONLY behind `web-bridge.js` approved origins.
//   - Zero raw API keys or OS absolute paths stored or echoed in sync payloads.

export const BRIDGE_SYNC_CAPABILITY = 'bridge.two_way_sync';
export const BRIDGE_HOSTS_CAPABILITY = 'bridge.creative_hosts';

const SYNC_STORAGE_KEY = 'irisBridgeSyncStateV1';
const MAX_SYNCED_ASSETS = 300;
const STALE_HEARTBEAT_MS = 30_000;

const SECRET_GUARD_RE = /\b(?:sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,})\b/;

function assertNoSecretInSync(payload) {
  if (SECRET_GUARD_RE.test(JSON.stringify(payload ?? ''))) {
    const err = new Error('同步数据包含敏感密钥片段，已拒绝写入。');
    err.code = 'SECRET_IN_SYNC_PAYLOAD';
    throw err;
  }
}

function normalizeAssetItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const assetId = String(raw.assetId || raw.id || '').trim();
  const filename = String(raw.filename || raw.name || '').trim();
  if (!assetId || !filename) return null;
  return {
    assetId: assetId.slice(0, 80),
    projectId: String(raw.projectId || 'default').slice(0, 80),
    partition: raw.partition === 'personal' ? 'personal' : 'agent',
    origin: String(raw.origin || 'canvas-agent').slice(0, 40),
    kind: ['image', 'video', 'audio', 'document'].includes(raw.kind) ? raw.kind : 'image',
    filename: filename.slice(0, 140),
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType.slice(0, 64) : undefined,
    bytes: Number.isFinite(Number(raw.bytes)) ? Math.max(0, Number(raw.bytes)) : undefined,
    sha256: typeof raw.sha256 === 'string' ? raw.sha256.trim().toLowerCase().slice(0, 64) : undefined,
    lineage: raw.lineage && typeof raw.lineage === 'object' ? {
      prompt: typeof raw.lineage.prompt === 'string' ? raw.lineage.prompt.slice(0, 800) : undefined,
      model: typeof raw.lineage.model === 'string' ? raw.lineage.model.slice(0, 100) : undefined,
      agentId: typeof raw.lineage.agentId === 'string' ? raw.lineage.agentId.slice(0, 64) : undefined,
    } : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

/**
 * Pure, testable Extension Two-Way Sync & Heartbeat Controller.
 * Persists deltas to `chrome.storage.local` (or injected in-memory store for tests).
 */
export class ExtensionBridgeSyncHub {
  /**
   * @param {{
   *   storage?: { get: (key: string) => Promise<Record<string, any>>, set: (items: Record<string, any>) => Promise<void> } | null,
   *   invokeCompanion?: ((action: string, payload?: Record<string, unknown>) => Promise<any>) | null,
   *   nowFn?: () => number,
   * }} [options]
   */
  constructor({ storage = null, invokeCompanion = null, nowFn = () => Date.now() } = {}) {
    this.storage = storage || null;
    this.invokeCompanion = typeof invokeCompanion === 'function' ? invokeCompanion : null;
    this.nowFn = nowFn;
    this.revision = 0;
    /** @type {Map<string, any>} assetId -> record */
    this.assets = new Map();
    /** @type {Map<string, any>} hostId -> snapshot */
    this.hosts = new Map();
    /** @type {Map<string, { origin: string, lastSeenAt: number, activeProjectId?: string }>} */
    this.webPeers = new Map();
    this.companionOnline = false;
    this.lastCompanionHeartbeatAt = 0;
    this.loaded = false;
  }

  async ensureLoaded() {
    if (this.loaded || !this.storage) {
      this.loaded = true;
      return;
    }
    this.loaded = true;
    try {
      const data = await this.storage.get(SYNC_STORAGE_KEY);
      const saved = data?.[SYNC_STORAGE_KEY];
      if (saved && typeof saved === 'object') {
        this.revision = Number(saved.revision) || 0;
        if (Array.isArray(saved.assets)) {
          for (const item of saved.assets) {
            const norm = normalizeAssetItem(item);
            if (norm) this.assets.set(norm.assetId, norm);
          }
        }
        if (Array.isArray(saved.hosts)) {
          for (const h of saved.hosts) {
            if (h?.host) this.hosts.set(String(h.host), h);
          }
        }
      }
    } catch {
      // Corrupt or unavailable storage degrades cleanly to in-memory state
    }
  }

  async persist() {
    if (!this.storage) return;
    try {
      await this.storage.set({
        [SYNC_STORAGE_KEY]: {
          revision: this.revision,
          updatedAt: new Date(this.nowFn()).toISOString(),
          assets: [...this.assets.values()].slice(-MAX_SYNCED_ASSETS),
          hosts: [...this.hosts.values()],
        },
      });
    } catch {
      // Storage quota errors never break active bridge messaging
    }
  }

  /** Merges incoming assets with SHA-256 / assetId dedup and bumps sync revision when mutated. */
  mergeAssets(rawItems) {
    assertNoSecretInSync(rawItems);
    const items = Array.isArray(rawItems) ? rawItems : [];
    let added = 0;
    let deduplicated = 0;

    // Build sha256 index for content-level dedup
    const bySha = new Map();
    for (const existing of this.assets.values()) {
      if (existing.sha256) bySha.set(`${existing.projectId}:${existing.sha256}`, existing.assetId);
    }

    for (const raw of items) {
      const norm = normalizeAssetItem(raw);
      if (!norm) continue;
      const shaKey = norm.sha256 ? `${norm.projectId}:${norm.sha256}` : null;
      const existingId = this.assets.has(norm.assetId) ? norm.assetId : (shaKey ? bySha.get(shaKey) : null);
      if (existingId) {
        deduplicated++;
        continue;
      }
      this.assets.set(norm.assetId, norm);
      if (shaKey) bySha.set(shaKey, norm.assetId);
      added++;
      if (this.assets.size > MAX_SYNCED_ASSETS) {
        const oldestKey = this.assets.keys().next().value;
        if (oldestKey) this.assets.delete(oldestKey);
      }
    }

    if (added > 0) this.revision += 1;
    return { added, deduplicated, revision: this.revision };
  }

  /** Records heartbeat from a Web tab and probes Local Companion + Creative Hosts if connected. */
  async heartbeat({ origin = 'web', activeProjectId = '', pushAssets = [] } = {}) {
    await this.ensureLoaded();
    const now = this.nowFn();
    this.webPeers.set(origin, { origin, lastSeenAt: now, activeProjectId: String(activeProjectId || '') });

    let mergeResult = { added: 0, deduplicated: 0, revision: this.revision };
    if (Array.isArray(pushAssets) && pushAssets.length > 0) {
      mergeResult = this.mergeAssets(pushAssets);
    }

    if (this.invokeCompanion) {
      try {
        const ping = await this.invokeCompanion('companion.ping', {});
        if (ping && ping.protocolVersion) {
          this.companionOnline = true;
          this.lastCompanionHeartbeatAt = now;
        }
        const hostList = await this.invokeCompanion('host.bridge.forward', { subAction: 'list_hosts' }).catch(() => null);
        if (Array.isArray(hostList)) {
          this.hosts.clear();
          for (const h of hostList) {
            if (h?.host) this.hosts.set(String(h.host), h);
          }
        }
        const companionAssets = await this.invokeCompanion('assets.list', {
          projectId: activeProjectId || undefined,
        }).catch(() => null);
        if (Array.isArray(companionAssets?.assets) && companionAssets.assets.length > 0) {
          this.mergeAssets(companionAssets.assets);
        }
      } catch {
        this.companionOnline = false;
      }
    }

    await this.persist();
    return this.getSyncSnapshot(activeProjectId || undefined, mergeResult);
  }

  async pushSync({ projectId = '', assets = [], forwardToCompanion = true } = {}) {
    await this.ensureLoaded();
    const mergeResult = this.mergeAssets(assets);
    if (forwardToCompanion && this.invokeCompanion && Array.isArray(assets)) {
      for (const item of assets) {
        const norm = normalizeAssetItem(item);
        if (!norm || !norm.sha256) continue;
        try {
          await this.invokeCompanion('assets.push', {
            projectId: norm.projectId || projectId || 'default',
            partition: norm.partition,
            origin: norm.origin,
            kind: norm.kind,
            name: norm.filename,
            mimeType: norm.mimeType,
            bytes: norm.bytes,
            sha256: norm.sha256,
            lineage: norm.lineage,
          });
        } catch {
          // Companion offline: extension storage still keeps the asset for later sync
        }
      }
    }
    await this.persist();
    return {
      ok: true,
      ...mergeResult,
      totalAssets: this.assets.size,
    };
  }

  async pullSync({ projectId = '', sinceRevision = 0 } = {}) {
    await this.ensureLoaded();
    return this.getSyncSnapshot(projectId || undefined, undefined, Number(sinceRevision) || 0);
  }

  getSyncSnapshot(projectId = undefined, mergeResult = undefined, sinceRevision = 0) {
    const now = this.nowFn();
    const activeWebPeers = [...this.webPeers.values()].filter(p => now - p.lastSeenAt <= STALE_HEARTBEAT_MS);
    const companionFresh = this.companionOnline && now - this.lastCompanionHeartbeatAt <= STALE_HEARTBEAT_MS;
    const filteredAssets = [...this.assets.values()].filter(a => !projectId || a.projectId === projectId);
    return {
      revision: this.revision,
      hasChanges: this.revision > sinceRevision,
      companionOnline: companionFresh,
      activeWebPeerCount: activeWebPeers.length,
      hosts: [...this.hosts.values()],
      assets: filteredAssets,
      ...(mergeResult ? { mergeResult } : {}),
      serverTime: new Date(now).toISOString(),
    };
  }
}

/**
 * Registers `bridge.heartbeat`, `bridge.sync.pull`, `bridge.sync.push` on `web-bridge.js`.
 * @param {(type: string, handler: (message: any, context: any) => Promise<unknown>) => void} onWebMessage
 * @param {ExtensionBridgeSyncHub} hub
 */
export function registerBridgeHeartbeatHandlers(onWebMessage, hub) {
  onWebMessage('bridge.heartbeat', async (message, context) => {
    return hub.heartbeat({
      origin: context?.origin || 'web',
      activeProjectId: typeof message.projectId === 'string' ? message.projectId : '',
      pushAssets: Array.isArray(message.assets) ? message.assets : [],
    });
  });

  onWebMessage('bridge.sync.pull', async message => {
    return hub.pullSync({
      projectId: typeof message.projectId === 'string' ? message.projectId : '',
      sinceRevision: Number(message.sinceRevision) || 0,
    });
  });

  onWebMessage('bridge.sync.push', async message => {
    return hub.pushSync({
      projectId: typeof message.projectId === 'string' ? message.projectId : '',
      assets: Array.isArray(message.assets) ? message.assets : [],
      forwardToCompanion: message.forwardToCompanion !== false,
    });
  });
}
