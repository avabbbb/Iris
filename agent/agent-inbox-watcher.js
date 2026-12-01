// Local Drop-Folder Watcher & External Personal Agent Auto-Ingestion Store (`.iris/agent-inbox/`).
//
// Enables zero-friction automatic asset return from external Personal Agents (Codex / Muse / Antigravity):
//   - Path 1 (CLI / HTTP push): `pushAsset()` ingests pushed image/video metadata + SHA-256 into the
//     project's `agent` asset partition with automatic dedup and secret/path scrubbing.
//   - Path 2 (Drop Folder): `scanInboxDir()` scans `<projectRoot>/.iris/agent-inbox/` for newly
//     generated media files (plus optional sibling `<filename>.meta.json` containing origin/prompt/modelId),
//     hashes them with SHA-256, and ingests them automatically without manual user drag-and-drop.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_MEDIA_EXT = new Map([
  ['.png', { kind: 'image', mimeType: 'image/png' }],
  ['.jpg', { kind: 'image', mimeType: 'image/jpeg' }],
  ['.jpeg', { kind: 'image', mimeType: 'image/jpeg' }],
  ['.webp', { kind: 'image', mimeType: 'image/webp' }],
  ['.gif', { kind: 'image', mimeType: 'image/gif' }],
  ['.mp4', { kind: 'video', mimeType: 'video/mp4' }],
  ['.mov', { kind: 'video', mimeType: 'video/quicktime' }],
  ['.webm', { kind: 'video', mimeType: 'video/webm' }],
  ['.wav', { kind: 'audio', mimeType: 'audio/wav' }],
  ['.mp3', { kind: 'audio', mimeType: 'audio/mpeg' }],
]);

const VALID_ORIGINS = new Set(['user', 'chat', 'canvas-agent', 'codex', 'muse', 'antigravity', 'companion-inbox']);
const SECRET_PATTERN = /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,})\b/;
const MAX_INBOX_FILE_BYTES = 256 * 1024 * 1024;

function sanitizeFileName(raw) {
  const base = path.basename(String(raw || 'asset')).trim();
  return base.slice(0, 120) || 'asset';
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return { sha256: hash.digest('hex'), bytes: buf.length };
}

function assertNoSecret(payload) {
  if (SECRET_PATTERN.test(JSON.stringify(payload ?? ''))) {
    const err = new Error('Refused to ingest asset metadata containing an API key or secret token.');
    err.code = 'SECRET_IN_ASSET_METADATA';
    err.status = 400;
    throw err;
  }
}

export class AgentAssetInboxStore {
  /**
   * @param {{ storePath?: string | null, inboxDir?: string | null, onIngest?: ((asset: object) => void) | null }} [options]
   */
  constructor({ storePath = null, inboxDir = null, onIngest = null } = {}) {
    this.storePath = storePath || null;
    this.inboxDir = inboxDir || null;
    this.onIngest = typeof onIngest === 'function' ? onIngest : null;
    /** @type {Map<string, object>} id -> asset */
    this.assets = new Map();
    /** @type {Map<string, string>} `${projectId}::${partition}::${sha256}` -> id */
    this.dedupIndex = new Map();
    this.watcher = null;
    this.loadFromDisk();
  }

  dedupKey(projectId, partition, sha256) {
    return `${projectId}::${partition}::${String(sha256).toLowerCase()}`;
  }

  loadFromDisk() {
    if (!this.storePath || !fs.existsSync(this.storePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.storePath, 'utf8'));
      if (parsed?.schemaVersion === 'iris.asset-vault/1' && Array.isArray(parsed.assets)) {
        for (const item of parsed.assets) {
          this.assets.set(item.id, item);
          this.dedupIndex.set(this.dedupKey(item.projectId, item.partition, item.sha256), item.id);
        }
      }
    } catch {
      // Corrupt cache does not crash local agent startup
    }
  }

  persistToDisk() {
    if (!this.storePath) return;
    const dir = path.dirname(this.storePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.storePath}.${process.pid}.${Date.now()}.tmp`;
    const doc = {
      schemaVersion: 'iris.asset-vault/1',
      updatedAt: new Date().toISOString(),
      assets: [...this.assets.values()],
    };
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2), 'utf8');
    fs.renameSync(tmp, this.storePath);
  }

  /** Direct API/CLI ingestion for `iris asset.push` (Codex / Muse / Antigravity / Chat). */
  pushAsset(input = {}) {
    assertNoSecret(input);
    const projectId = String(input.projectId || 'default').trim();
    const origin = VALID_ORIGINS.has(input.origin) ? input.origin : 'companion-inbox';
    const partition = input.partition === 'personal' ? 'personal' : (origin === 'user' ? 'personal' : 'agent');
    const sha256 = String(input.sha256 || '').trim().toLowerCase();
    if (!sha256) {
      const err = new Error('sha256 is required for asset push');
      err.code = 'ASSET_SHA256_REQUIRED';
      err.status = 400;
      throw err;
    }

    const key = this.dedupKey(projectId, partition, sha256);
    const existingId = this.dedupIndex.get(key);
    const now = new Date().toISOString();

    if (existingId && this.assets.has(existingId)) {
      const existing = this.assets.get(existingId);
      const updated = {
        ...existing,
        tags: [...new Set([...(existing.tags || []), ...(Array.isArray(input.tags) ? input.tags : [])])],
        lineage: { ...(existing.lineage || {}), ...(input.lineage || {}) },
        updatedAt: now,
      };
      this.assets.set(existing.id, updated);
      this.persistToDisk();
      return { asset: updated, deduplicated: true };
    }

    const id = `${partition === 'agent' ? 'ag' : 'ps'}_${sha256.slice(0, 16)}`;
    const asset = {
      id: this.assets.has(id) ? `${id}_${this.assets.size}` : id,
      projectId,
      partition,
      origin,
      kind: String(input.kind || 'image'),
      name: sanitizeFileName(input.name),
      mimeType: String(input.mimeType || 'application/octet-stream'),
      bytes: Math.max(0, Math.round(Number(input.bytes) || 0)),
      sha256,
      ...(input.width ? { width: Number(input.width) } : {}),
      ...(input.height ? { height: Number(input.height) } : {}),
      ...(input.durationSec ? { durationSec: Number(input.durationSec) } : {}),
      // Never expose raw OS absolute paths to browser clients
      storageRef: `vault:${sha256.slice(0, 24)}/${sanitizeFileName(input.name)}`,
      tags: Array.isArray(input.tags) ? [...new Set(input.tags.map(t => String(t).trim()).filter(Boolean))] : [],
      lineage: { ...(input.lineage || {}) },
      createdAt: now,
      updatedAt: now,
    };

    this.assets.set(asset.id, asset);
    this.dedupIndex.set(key, asset.id);
    this.persistToDisk();
    if (this.onIngest) {
      try { this.onIngest(asset); } catch { /* listener errors never break ingest */ }
    }
    return { asset, deduplicated: false };
  }

  /**
   * Scans an authorized drop folder (e.g. `<project>/.iris/agent-inbox`) and auto-ingests
   * newly dropped images/videos + optional `<name>.meta.json` sidecar files.
   */
  scanInboxDir(dir = this.inboxDir, defaultProjectId = 'default') {
    const targetDir = dir || this.inboxDir;
    if (!targetDir || !fs.existsSync(targetDir)) {
      return { scanned: 0, ingested: [], deduplicated: 0, skipped: 0 };
    }
    const entries = fs.readdirSync(targetDir, { withFileTypes: true });
    let scanned = 0;
    let deduplicated = 0;
    let skipped = 0;
    const ingested = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.endsWith('.meta.json') || entry.name.startsWith('.')) continue;
      const ext = path.extname(entry.name).toLowerCase();
      const mediaInfo = ALLOWED_MEDIA_EXT.get(ext);
      if (!mediaInfo) {
        skipped++;
        continue;
      }

      const fullPath = path.join(targetDir, entry.name);
      const stat = fs.statSync(fullPath);
      if (stat.size <= 0 || stat.size > MAX_INBOX_FILE_BYTES) {
        skipped++;
        continue;
      }

      scanned++;
      const { sha256, bytes } = sha256File(fullPath);

      // Optional sidecar metadata: `<file>.meta.json` (e.g. written by Codex / Muse / Antigravity)
      let meta = {};
      const sidecarPath = `${fullPath}.meta.json`;
      if (fs.existsSync(sidecarPath)) {
        try {
          meta = JSON.parse(fs.readFileSync(sidecarPath, 'utf8')) || {};
        } catch {
          meta = {};
        }
      }

      const result = this.pushAsset({
        projectId: typeof meta.projectId === 'string' && meta.projectId.trim() ? meta.projectId.trim() : defaultProjectId,
        partition: 'agent',
        origin: VALID_ORIGINS.has(meta.origin) ? meta.origin : 'companion-inbox',
        kind: mediaInfo.kind,
        name: entry.name,
        mimeType: mediaInfo.mimeType,
        bytes,
        sha256,
        width: meta.width,
        height: meta.height,
        durationSec: meta.durationSec,
        tags: Array.isArray(meta.tags) ? meta.tags : ['auto-inbox'],
        lineage: {
          ...(typeof meta.prompt === 'string' ? { prompt: meta.prompt } : {}),
          ...(typeof meta.modelId === 'string' ? { modelId: meta.modelId } : {}),
          ...(Array.isArray(meta.parentNodeIds) ? { parentNodeIds: meta.parentNodeIds } : {}),
          ...(typeof meta.agentInstanceId === 'string' ? { agentInstanceId: meta.agentInstanceId } : {}),
        },
      });
      if (result.deduplicated) deduplicated++;
      else ingested.push(result.asset);
    }

    return { scanned, ingested, deduplicated, skipped };
  }

  listAssets({ projectId = null, partition = null, origin = null } = {}) {
    const out = [];
    for (const asset of this.assets.values()) {
      if (projectId && asset.projectId !== projectId) continue;
      if (partition && asset.partition !== partition) continue;
      if (origin && asset.origin !== origin) continue;
      out.push(asset);
    }
    out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return out;
  }

  startWatching(defaultProjectId = 'default') {
    if (!this.inboxDir || this.watcher) return false;
    fs.mkdirSync(this.inboxDir, { recursive: true });
    let timer = null;
    this.watcher = fs.watch(this.inboxDir, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        try { this.scanInboxDir(this.inboxDir, defaultProjectId); } catch { /* non-fatal */ }
      }, 250);
    });
    return true;
  }

  stopWatching() {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
  }
}
