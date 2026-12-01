// Read-Only JianyingPro / CapCut Draft Reader (`agent/jianying-draft-reader.js`).
//
// Security & Integrity Invariants (AGENTS.md §5):
//   - STRICTLY READ-ONLY: NEVER writes, patches, locks, or modifies Jianying / CapCut draft files.
//   - Raw OS filesystem paths inside materials are redacted to `[local:<basename>]` before leaving
//     the local machine toward the Web UI.
//   - Bounded file size cap (32 MB) and path-traversal protection (`resolveDraftPathSafe`).
//   - Note: DaVinci Resolve NEVER uses private `.drp` / `.drx` / `Project.db` parsing; Resolve ONLY
//     uses its official scripting Media Pool API (`integrations/studio/resolve/main.js`).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_DRAFT_JSON_BYTES = 32 * 1024 * 1024;

function redactFilePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed) return '';
  const base = trimmed.split(/[\\/]/).filter(Boolean).pop() || 'media';
  return `[local:${base.slice(0, 80)}]`;
}

function microsecondsToSec(us) {
  const num = Number(us);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Number((num / 1_000_000).toFixed(3));
}

/**
 * Discovers standard JianyingPro / CapCut draft root directories on the local workstation
 * without recursing into arbitrary user folders.
 * @param {{ platform?: string, homeDir?: string, env?: Record<string, string | undefined>, extraRoots?: string[] }} [options]
 * @returns {string[]}
 */
export function discoverJianyingDraftRoots(options = {}) {
  const platform = options.platform || process.platform;
  const home = options.homeDir || os.homedir();
  const env = options.env || process.env;
  const candidates = [];

  if (Array.isArray(options.extraRoots)) {
    for (const root of options.extraRoots) {
      if (typeof root === 'string' && root.trim()) candidates.push(path.resolve(root.trim()));
    }
  }

  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    candidates.push(
      path.join(localAppData, 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft'),
      path.join(localAppData, 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft'),
    );
  } else if (platform === 'darwin') {
    candidates.push(
      path.join(home, 'Movies', 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft'),
      path.join(home, 'Movies', 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft'),
    );
  }

  const existing = [];
  const seen = new Set();
  for (const dir of candidates) {
    const normalized = path.resolve(dir);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    try {
      if (fs.existsSync(normalized) && fs.statSync(normalized).isDirectory()) {
        existing.push(normalized);
      }
    } catch {
      // Ignore unreadable directories
    }
  }
  return existing;
}

function readJsonBounded(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size > MAX_DRAFT_JSON_BYTES) {
    const err = new Error(`Draft JSON exceeds ${MAX_DRAFT_JSON_BYTES} bytes safety limit`);
    err.code = 'DRAFT_TOO_LARGE';
    throw err;
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function resolveDraftJsonFile(draftDir) {
  const contentPath = path.join(draftDir, 'draft_content.json');
  if (fs.existsSync(contentPath)) return contentPath;
  const infoPath = path.join(draftDir, 'draft_info.json');
  if (fs.existsSync(infoPath)) return infoPath;
  return null;
}

/**
 * Parses a Jianying / CapCut `draft_content.json` object into a redacted, Web-safe timeline summary.
 * Pure function — usable directly in unit tests without filesystem I/O.
 * @param {Record<string, any>} content
 * @param {Record<string, any> | null} [meta]
 * @param {{ draftId?: string }} [options]
 */
export function parseJianyingDraftContent(content, meta = null, options = {}) {
  if (!content || typeof content !== 'object') {
    const err = new Error('Invalid Jianying draft_content.json payload');
    err.code = 'INVALID_JIANYING_DRAFT';
    throw err;
  }

  const canvasConfig = content.canvas_config && typeof content.canvas_config === 'object' ? content.canvas_config : {};
  const width = Number(canvasConfig.width) || 1920;
  const height = Number(canvasConfig.height) || 1080;
  const fps = Number(content.fps) || 30;
  const durationSec = microsecondsToSec(content.duration);

  // Build material lookup map (videos, audios, texts, stickers) with redacted paths
  const materialIndex = new Map();
  const materials = content.materials && typeof content.materials === 'object' ? content.materials : {};
  const addMaterialGroup = (items, kind) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== 'object' || !item.id) continue;
      materialIndex.set(String(item.id), {
        id: String(item.id),
        kind,
        name: String(item.material_name || item.name || item.content || '').slice(0, 120),
        mediaRef: redactFilePath(item.path || item.local_material_id || ''),
        width: Number(item.width) || undefined,
        height: Number(item.height) || undefined,
        durationSec: item.duration ? microsecondsToSec(item.duration) : undefined,
      });
    }
  };

  addMaterialGroup(materials.videos, 'video');
  addMaterialGroup(materials.audios, 'audio');
  addMaterialGroup(materials.texts, 'text');
  addMaterialGroup(materials.stickers, 'sticker');

  const rawTracks = Array.isArray(content.tracks) ? content.tracks : [];
  const tracks = rawTracks.slice(0, 64).map((track, idx) => {
    const segments = Array.isArray(track?.segments) ? track.segments : [];
    return {
      id: String(track?.id || `track_${idx}`),
      type: String(track?.type || 'unknown'),
      segmentCount: segments.length,
      segments: segments.slice(0, 200).map((seg, sIdx) => {
        const targetRange = seg?.target_timerange || {};
        const sourceRange = seg?.source_timerange || {};
        const mat = seg?.material_id ? materialIndex.get(String(seg.material_id)) : null;
        return {
          id: String(seg?.id || `seg_${sIdx}`),
          materialId: seg?.material_id ? String(seg.material_id) : undefined,
          materialKind: mat?.kind,
          materialName: mat?.name || undefined,
          mediaRef: mat?.mediaRef || undefined,
          startSec: microsecondsToSec(targetRange.start),
          durationSec: microsecondsToSec(targetRange.duration),
          sourceStartSec: microsecondsToSec(sourceRange.start),
          sourceDurationSec: microsecondsToSec(sourceRange.duration),
          speed: typeof seg?.speed === 'number' ? seg.speed : 1,
          visible: seg?.visible !== false,
        };
      }),
    };
  });

  const draftId = String(options.draftId || meta?.draft_id || content.id || 'jianying_draft').slice(0, 120);
  const draftName = String(meta?.draft_name || content.name || draftId).slice(0, 160);
  const updatedAt = meta?.tm_draft_modified
    ? new Date(Number(meta.tm_draft_modified) / 1000).toISOString()
    : undefined;

  return {
    host: 'jianying',
    readOnly: true,
    draftId,
    draftName,
    width,
    height,
    fps,
    durationSec,
    trackCount: tracks.length,
    clipCount: tracks.reduce((acc, t) => acc + t.segmentCount, 0),
    materialCount: materialIndex.size,
    tracks,
    ...(updatedAt ? { updatedAt } : {}),
  };
}

/**
 * Lists Jianying / CapCut drafts inside the given (or discovered) draft root directories (READ-ONLY).
 * @param {{ roots?: string[], limit?: number }} [options]
 */
export function listJianyingDrafts(options = {}) {
  const roots = Array.isArray(options.roots) && options.roots.length > 0
    ? options.roots.map(r => path.resolve(String(r)))
    : discoverJianyingDraftRoots();
  const limit = Math.max(1, Math.min(100, Number(options.limit) || 30));
  const drafts = [];

  for (const root of roots) {
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) continue;
    const entries = fs.readdirSync(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const draftDir = path.join(root, entry.name);
      const jsonFile = resolveDraftJsonFile(draftDir);
      if (!jsonFile) continue;

      let meta = null;
      const metaPath = path.join(draftDir, 'draft_meta_info.json');
      if (fs.existsSync(metaPath)) {
        try {
          meta = readJsonBounded(metaPath);
        } catch {
          meta = null;
        }
      }
      const stat = fs.statSync(jsonFile);
      drafts.push({
        draftId: entry.name,
        draftName: String(meta?.draft_name || entry.name).slice(0, 160),
        rootRef: redactFilePath(root),
        updatedAt: new Date(stat.mtimeMs).toISOString(),
        durationSec: meta?.tm_duration ? microsecondsToSec(meta.tm_duration) : undefined,
        readOnly: true,
      });
      if (drafts.length >= limit) break;
    }
    if (drafts.length >= limit) break;
  }

  drafts.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return {
    host: 'jianying',
    readOnly: true,
    rootsChecked: roots.length,
    drafts,
  };
}

/**
 * Reads a specific Jianying / CapCut draft directory by `draftId` under allowed `roots` (READ-ONLY).
 * Rejects path traversal (`..`, slashes, absolute paths).
 * @param {string} draftId
 * @param {{ roots?: string[] }} [options]
 */
export function readJianyingDraftById(draftId, options = {}) {
  const cleanId = String(draftId || '').trim();
  if (!cleanId || cleanId.includes('..') || cleanId.includes('/') || cleanId.includes('\\')) {
    const err = new Error(`Invalid Jianying draftId: ${cleanId || '(empty)'}`);
    err.code = 'INVALID_DRAFT_ID';
    throw err;
  }

  const roots = Array.isArray(options.roots) && options.roots.length > 0
    ? options.roots.map(r => path.resolve(String(r)))
    : discoverJianyingDraftRoots();

  for (const root of roots) {
    const candidateDir = path.resolve(root, cleanId);
    if (!candidateDir.startsWith(path.resolve(root) + path.sep)) continue;
    const jsonFile = resolveDraftJsonFile(candidateDir);
    if (!jsonFile) continue;

    const content = readJsonBounded(jsonFile);
    let meta = null;
    const metaPath = path.join(candidateDir, 'draft_meta_info.json');
    if (fs.existsSync(metaPath)) {
      try {
        meta = readJsonBounded(metaPath);
      } catch {
        meta = null;
      }
    }
    return parseJianyingDraftContent(content, meta, { draftId: cleanId });
  }

  const err = new Error(`Jianying draft not found: ${cleanId}`);
  err.code = 'DRAFT_NOT_FOUND';
  throw err;
}
