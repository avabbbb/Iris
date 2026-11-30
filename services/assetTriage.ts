// Deterministic Creative Asset Triage & Media Self-Diagnosis Engine (H4 + H7).
// Pure TypeScript + WebCrypto (works identically in Browser static web, Vitest, and Node CLI).
// Never mutates or deletes original source files; produces an auditable manifest, quarantine plan,
// rename plan, and auto-repair diagnostics (trailing-comma JSON, odd H.264 dimensions, mislabeled files).

export type TriageIssueCode =
  | 'empty_file'
  | 'extension_mismatch'
  | 'truncated_media'
  | 'low_resolution'
  | 'duplicate'
  | 'invalid_json_syntax'
  | 'odd_dimensions_for_h264';

export interface TriageIssue {
  code: TriageIssueCode;
  severity: 'error' | 'warning';
  reason: string;
  autoRepairHint?: string;
}

export interface DetectedFileFormat {
  mime: string;
  format: string;
  expectedExtensions: string[];
  magicHex: string;
  width?: number;
  height?: number;
  isTruncated?: boolean;
  truncationReason?: string;
}

export interface TriageInputFile {
  /** Relative or display path, e.g. "IMG_9921.png" or "raw_assets/VID_0042.mp4". */
  path: string;
  bytes: Uint8Array;
  /** Optional caller-supplied visual/probe metadata when already decoded (e.g. video dims/duration). */
  knownDimensions?: { width: number; height: number };
  knownDurationSec?: number;
  /** Optional semantic hint from vision or notes. */
  categoryHint?: AssetCategory;
}

export type AssetCategory =
  | 'presenter'
  | 'background'
  | 'mascot'
  | 'ui'
  | 'video'
  | 'audio'
  | 'docs'
  | 'other';

export interface TriagedAssetEntry {
  originalPath: string;
  fileName: string;
  originalExtension: string;
  sizeBytes: number;
  sha256: string;
  magicHex: string;
  trueMime: string;
  trueFormat: string;
  dimensions: { width: number; height: number } | null;
  durationSec: number | null;
  category: AssetCategory | null;
  status: 'valid' | 'quarantined' | 'repaired';
  proposedPath: string;
  duplicateOf: string | null;
  issues: TriageIssue[];
  repairedJsonText?: string;
  ffmpegNormalizeFilter?: string;
}

export interface AssetTriageManifest {
  schemaVersion: 'iris.triage/1';
  generatedAt: string;
  policies: {
    preserveOriginals: true;
    lowResShortEdgePx: number;
    quarantineExtensionMismatch: boolean;
  };
  summary: {
    totalFiles: number;
    validFiles: number;
    quarantinedFiles: number;
    repairedFiles: number;
    duplicatesFound: number;
    byCategory: Record<string, number>;
    byIssueCode: Record<string, number>;
  };
  assets: TriagedAssetEntry[];
}

export interface TriageOptions {
  lowResShortEdgePx?: number;
  quarantineExtensionMismatch?: boolean;
  /** Check whether image/video dimensions violate H.264 yuv420p even-dimension constraints. */
  checkH264EvenDimensions?: boolean;
  now?: string;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function bytesHex(bytes: Uint8Array, count = 16): string {
  const n = Math.min(bytes.length, count);
  let out = '';
  for (let i = 0; i < n; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

function readUint32BE(b: Uint8Array, off: number): number {
  if (off + 4 > b.length) return 0;
  return ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
}

function readUint16BE(b: Uint8Array, off: number): number {
  if (off + 2 > b.length) return 0;
  return (b[off] << 8) | b[off + 1];
}

function readUint16LE(b: Uint8Array, off: number): number {
  if (off + 2 > b.length) return 0;
  return b[off] | (b[off + 1] << 8);
}

function readAscii(b: Uint8Array, off: number, len: number): string {
  if (off + len > b.length) return '';
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(b[off + i]);
  return s;
}

function parseJpegDimensions(b: Uint8Array): { width: number; height: number } | undefined {
  let off = 2;
  while (off + 4 < b.length) {
    if (b[off] !== 0xff) break;
    while (off < b.length && b[off] === 0xff) off++;
    if (off >= b.length) break;
    const marker = b[off++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (off + 2 > b.length) break;
    const segLen = readUint16BE(b, off);
    if (segLen < 2 || off + segLen > b.length) break;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (off + 7 <= b.length) {
        return { height: readUint16BE(b, off + 3), width: readUint16BE(b, off + 5) };
      }
    }
    off += segLen;
  }
  return undefined;
}

function inspectIsoBmffBoxes(b: Uint8Array): { hasMoov: boolean; hasMdat: boolean; truncated: boolean; reason?: string } {
  let off = 0;
  let hasMoov = false;
  let hasMdat = false;
  let truncated = false;
  let reason: string | undefined;
  let guard = 0;
  while (off + 8 <= b.length && guard++ < 512) {
    let size = readUint32BE(b, off);
    const boxType = readAscii(b, off + 4, 4);
    if (size === 0) {
      size = b.length - off;
    } else if (size === 1) {
      if (off + 16 > b.length) {
        truncated = true;
        reason = `MP4 64-bit box "${boxType}" truncated at offset ${off}`;
        break;
      }
      // Safe JS integer for files < 8PB
      const hi = readUint32BE(b, off + 8);
      const lo = readUint32BE(b, off + 12);
      size = hi * 0x100000000 + lo;
    }
    if (size < 8) {
      truncated = true;
      reason = `Invalid MP4 box size (${size}) at offset ${off}`;
      break;
    }
    if (off + size > b.length) {
      truncated = true;
      reason = `MP4 box "${boxType}" declares ${size} bytes at offset ${off} but file ends at ${b.length} bytes`;
      break;
    }
    if (boxType === 'moov') hasMoov = true;
    if (boxType === 'mdat') hasMdat = true;
    off += size;
  }
  if (!truncated && !hasMoov) {
    truncated = true;
    reason = 'MP4 container is missing required "moov" metadata atom (truncated or incomplete recording)';
  }
  return { hasMoov, hasMdat, truncated, reason };
}

function looksLikeUtf8Text(b: Uint8Array): boolean {
  const sample = Math.min(b.length, 4096);
  if (sample === 0) return false;
  let control = 0;
  for (let i = 0; i < sample; i++) {
    const c = b[i];
    if (c === 0) return false;
    if (c < 0x09 || (c > 0x0d && c < 0x20)) control++;
  }
  return control / sample < 0.02;
}

/**
 * Pure magic-byte format + basic container integrity & image dimension detector.
 * Zero external binary dependencies; works identically in browser static web and Node.
 */
export function sniffFileFormat(bytes: Uint8Array, fileName = ''): DetectedFileFormat {
  const magicHex = bytesHex(bytes, 16);
  if (bytes.length === 0) {
    return { mime: 'application/x-empty', format: 'empty', expectedExtensions: [], magicHex: '' };
  }

  // PNG
  if (bytes.length >= 8 && PNG_SIG.every((v, i) => bytes[i] === v)) {
    let width: number | undefined;
    let height: number | undefined;
    let isTruncated = false;
    let truncationReason: string | undefined;
    if (bytes.length >= 24 && readAscii(bytes, 12, 4) === 'IHDR') {
      width = readUint32BE(bytes, 16);
      height = readUint32BE(bytes, 20);
    } else {
      isTruncated = true;
      truncationReason = 'PNG header missing valid IHDR chunk';
    }
    return { mime: 'image/png', format: 'png', expectedExtensions: ['.png'], magicHex, width, height, isTruncated, truncationReason };
  }

  // JPEG
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const dims = parseJpegDimensions(bytes);
    return { mime: 'image/jpeg', format: 'jpeg', expectedExtensions: ['.jpg', '.jpeg'], magicHex, width: dims?.width, height: dims?.height };
  }

  // WebP (RIFF....WEBP)
  if (bytes.length >= 16 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WEBP') {
    let width: number | undefined;
    let height: number | undefined;
    const chunk = readAscii(bytes, 12, 4);
    if (chunk === 'VP8X' && bytes.length >= 30) {
      width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    }
    return { mime: 'image/webp', format: 'webp', expectedExtensions: ['.webp'], magicHex, width, height };
  }

  // GIF
  if (bytes.length >= 10 && (readAscii(bytes, 0, 6) === 'GIF87a' || readAscii(bytes, 0, 6) === 'GIF89a')) {
    return {
      mime: 'image/gif',
      format: 'gif',
      expectedExtensions: ['.gif'],
      magicHex,
      width: readUint16LE(bytes, 6),
      height: readUint16LE(bytes, 8),
    };
  }

  // MP4 / MOV ISO-BMFF (....ftyp)
  if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp') {
    const brand = readAscii(bytes, 8, 4);
    const isMov = brand === 'qt  ';
    const boxCheck = inspectIsoBmffBoxes(bytes);
    return {
      mime: isMov ? 'video/quicktime' : 'video/mp4',
      format: isMov ? 'mov' : 'mp4',
      expectedExtensions: isMov ? ['.mov', '.mp4'] : ['.mp4', '.m4v', '.mov'],
      magicHex,
      isTruncated: boxCheck.truncated,
      truncationReason: boxCheck.reason,
    };
  }

  // WebM / Matroska (EBML 1A 45 DF A3)
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { mime: 'video/webm', format: 'webm', expectedExtensions: ['.webm', '.mkv'], magicHex };
  }

  // WAV (RIFF....WAVE)
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE') {
    return { mime: 'audio/wav', format: 'wav', expectedExtensions: ['.wav'], magicHex };
  }

  // MP3 (ID3 or MPEG frame sync)
  if (
    (bytes.length >= 3 && readAscii(bytes, 0, 3) === 'ID3') ||
    (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return { mime: 'audio/mpeg', format: 'mp3', expectedExtensions: ['.mp3'], magicHex };
  }

  // ZIP
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
    return { mime: 'application/zip', format: 'zip', expectedExtensions: ['.zip'], magicHex };
  }

  // Text / JSON / Markdown / HTML / SVG
  if (looksLikeUtf8Text(bytes)) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
    const lowerExt = fileName.toLowerCase();
    if (text.startsWith('<svg') || (text.startsWith('<?xml') && text.includes('<svg'))) {
      return { mime: 'image/svg+xml', format: 'svg', expectedExtensions: ['.svg'], magicHex };
    }
    if (/^<!doctype html|^<html/i.test(text)) {
      return { mime: 'text/html', format: 'html', expectedExtensions: ['.html', '.htm'], magicHex };
    }
    if (lowerExt.endsWith('.json') || text.startsWith('{') || text.startsWith('[')) {
      try {
        JSON.parse(text);
        return { mime: 'application/json', format: 'json', expectedExtensions: ['.json'], magicHex };
      } catch {
        if (lowerExt.endsWith('.json')) {
          return { mime: 'application/json', format: 'json', expectedExtensions: ['.json'], magicHex };
        }
      }
    }
    if (lowerExt.endsWith('.md') || lowerExt.endsWith('.markdown')) {
      return { mime: 'text/markdown', format: 'markdown', expectedExtensions: ['.md', '.markdown', '.txt'], magicHex };
    }
    return { mime: 'text/plain', format: 'text', expectedExtensions: ['.txt', '.md', '.csv', '.log', '.yaml', '.yml'], magicHex };
  }

  return { mime: 'application/octet-stream', format: 'unknown', expectedExtensions: [], magicHex };
}

/**
 * Strip illegal trailing commas before `]` or `}` outside JSON strings.
 * Preserves all strings, keys, and values untouched.
 */
export function repairTrailingCommasJson(raw: string): { repaired: string; changed: boolean; valid: boolean; error?: string } {
  try {
    JSON.parse(raw);
    return { repaired: raw, changed: false, valid: true };
  } catch {
    // State-machine scan so commas inside string literals are never modified.
    let out = '';
    let inString = false;
    let escaped = false;
    let changed = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (inString) {
        out += ch;
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') {
        inString = true;
        out += ch;
        continue;
      }
      if (ch === ',') {
        let j = i + 1;
        while (j < raw.length && /\s/.test(raw[j])) j++;
        if (j < raw.length && (raw[j] === ']' || raw[j] === '}')) {
          changed = true;
          continue; // drop trailing comma
        }
      }
      out += ch;
    }
    try {
      JSON.parse(out);
      return { repaired: out, changed, valid: true };
    } catch (err) {
      return { repaired: raw, changed: false, valid: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

/**
 * Compute H.264 / yuv420p safe even-dimension pad filter for odd-sized images or videos.
 */
export function buildEvenDimensionFix(width: number, height: number): {
  isOdd: boolean;
  targetWidth: number;
  targetHeight: number;
  ffmpegFilter: string | null;
} {
  const oddW = width % 2 !== 0;
  const oddH = height % 2 !== 0;
  if (!oddW && !oddH) {
    return { isOdd: false, targetWidth: width, targetHeight: height, ffmpegFilter: null };
  }
  const targetWidth = oddW ? width + 1 : width;
  const targetHeight = oddH ? height + 1 : height;
  return {
    isOdd: true,
    targetWidth,
    targetHeight,
    ffmpegFilter: `pad=ceil(iw/2)*2:ceil(ih/2)*2`,
  };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

function getExtension(filePath: string): string {
  const base = filePath.split(/[/\\]/).pop() || '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

function slugifyStem(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const stem = (dot > 0 ? fileName.slice(0, dot) : fileName).toLowerCase();
  const slug = stem.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
  return slug || 'asset';
}

function inferAssetCategory(
  fileName: string,
  detected: DetectedFileFormat,
  dims: { width: number; height: number } | null,
  hint?: AssetCategory,
): AssetCategory {
  if (hint) return hint;
  const lower = fileName.toLowerCase();
  if (detected.mime.startsWith('video/')) return 'video';
  if (detected.mime.startsWith('audio/')) return 'audio';
  if (detected.mime === 'application/json' || detected.mime.startsWith('text/')) return 'docs';
  if (/mascot|naiwa|logo|icon|sticker|emoji|untitled-3/.test(lower)) return 'mascot';
  if (/screen|shot|ui|hero|canvas|dashboard|app|capture/.test(lower)) return 'ui';
  if (/bg|background|office|scene|studio_bg|room|env/.test(lower)) return 'background';
  if (/presenter|subject|portrait|person|actor|headshot|img_/.test(lower)) return 'presenter';
  if (dims) {
    if (dims.width === dims.height) return 'presenter';
    if (dims.width > dims.height * 1.4) return 'background';
  }
  return 'other';
}

/**
 * Inspect, fingerprint, deduplicate, diagnose, classify, and build a non-destructive
 * organization + quarantine plan for a batch of arbitrary messy creative assets.
 */
export async function triageAssetBatch(
  files: readonly TriageInputFile[],
  options: TriageOptions = {},
): Promise<AssetTriageManifest> {
  const lowResShortEdgePx = options.lowResShortEdgePx ?? 128;
  const quarantineExtensionMismatch = options.quarantineExtensionMismatch ?? true;
  const checkH264EvenDimensions = options.checkH264EvenDimensions ?? true;

  // Sort deterministically by original path so canonical dedup choice is reproducible.
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const seenHashToPath = new Map<string, string>();
  const categoryCounter = new Map<string, number>();
  const issueCounter = new Map<string, number>();
  const entries: TriagedAssetEntry[] = [];

  for (const item of sorted) {
    const fileName = item.path.split(/[/\\]/).pop() || item.path;
    const ext = getExtension(fileName);
    const sha256 = await sha256Hex(item.bytes);
    const detected = sniffFileFormat(item.bytes, fileName);
    const dims = detected.width && detected.height
      ? { width: detected.width, height: detected.height }
      : item.knownDimensions || null;

    const issues: TriageIssue[] = [];
    let repairedJsonText: string | undefined;
    let ffmpegNormalizeFilter: string | undefined;

    if (item.bytes.length === 0) {
      issues.push({
        code: 'empty_file',
        severity: 'error',
        reason: '文件为 0 字节空文件，无法解码。',
      });
    }

    if (detected.isTruncated) {
      issues.push({
        code: 'truncated_media',
        severity: 'error',
        reason: detected.truncationReason || '媒体容器不完整或文件被截断，无法解码。',
      });
    }

    if (
      item.bytes.length > 0 &&
      ext &&
      detected.expectedExtensions.length > 0 &&
      !detected.expectedExtensions.includes(ext)
    ) {
      issues.push({
        code: 'extension_mismatch',
        severity: 'error',
        reason: `文件扩展名为 ${ext}，但真实魔数头为 ${detected.format.toUpperCase()}（${detected.mime}）。`,
        autoRepairHint: `可按真实格式重命名为 ${detected.expectedExtensions[0]} 或隔离检查。`,
      });
    }

    if (detected.mime.startsWith('image/') && dims) {
      const shortEdge = Math.min(dims.width, dims.height);
      if (shortEdge < lowResShortEdgePx) {
        issues.push({
          code: 'low_resolution',
          severity: 'warning',
          reason: `图像分辨率仅 ${dims.width}×${dims.height}（短边 ${shortEdge}px < ${lowResShortEdgePx}px），不适合作为正式制作素材。`,
        });
      }
      if (checkH264EvenDimensions) {
        const evenFix = buildEvenDimensionFix(dims.width, dims.height);
        if (evenFix.isOdd) {
          ffmpegNormalizeFilter = evenFix.ffmpegFilter || undefined;
          issues.push({
            code: 'odd_dimensions_for_h264',
            severity: 'warning',
            reason: `图像尺寸 ${dims.width}×${dims.height} 含奇数边，直接用 libx264 (yuv420p) 编码会失败。`,
            autoRepairHint: `编码前追加滤镜 ${evenFix.ffmpegFilter} 对齐为 ${evenFix.targetWidth}×${evenFix.targetHeight}。`,
          });
        }
      }
    }

    if (detected.format === 'json' && item.bytes.length > 0) {
      const rawText = new TextDecoder('utf-8', { fatal: false }).decode(item.bytes);
      const fix = repairTrailingCommasJson(rawText);
      if (!fix.valid) {
        issues.push({
          code: 'invalid_json_syntax',
          severity: 'error',
          reason: `JSON 语法损坏且无法通过去尾逗号自动修复：${fix.error || 'parse error'}`,
        });
      } else if (fix.changed) {
        repairedJsonText = fix.repaired;
        issues.push({
          code: 'invalid_json_syntax',
          severity: 'warning',
          reason: 'JSON 含非法尾逗号（trailing comma），已生成无损修复版本。',
          autoRepairHint: '使用自动生成的 repairedJsonText 替代原始语法错误文件。',
        });
      }
    }

    let duplicateOf: string | null = null;
    if (item.bytes.length > 0) {
      const canonical = seenHashToPath.get(sha256);
      if (canonical) {
        duplicateOf = canonical;
        issues.push({
          code: 'duplicate',
          severity: 'warning',
          reason: `内容 SHA-256 与 ${canonical} 完全一致（字节级重复）。`,
        });
      } else {
        seenHashToPath.set(sha256, item.path);
      }
    }

    for (const iss of issues) {
      issueCounter.set(iss.code, (issueCounter.get(iss.code) || 0) + 1);
    }

    const quarantineTrigger = issues.find(iss =>
      iss.code === 'empty_file' ||
      iss.code === 'truncated_media' ||
      iss.code === 'duplicate' ||
      iss.code === 'low_resolution' ||
      (quarantineExtensionMismatch && iss.code === 'extension_mismatch') ||
      (iss.code === 'invalid_json_syntax' && !repairedJsonText),
    );

    let status: TriagedAssetEntry['status'];
    let category: AssetCategory | null = null;
    let proposedPath: string;

    if (quarantineTrigger) {
      status = 'quarantined';
      proposedPath = `quarantine/${quarantineTrigger.code}/${fileName}`;
    } else {
      status = repairedJsonText || ffmpegNormalizeFilter ? 'repaired' : 'valid';
      category = inferAssetCategory(fileName, detected, dims, item.categoryHint);
      const nextNum = (categoryCounter.get(category) || 0) + 1;
      categoryCounter.set(category, nextNum);
      const trueExt = detected.expectedExtensions[0] || ext || '.bin';
      proposedPath = `organized/${category}/${category}_${String(nextNum).padStart(3, '0')}_${slugifyStem(fileName)}${trueExt}`;
    }

    entries.push({
      originalPath: item.path,
      fileName,
      originalExtension: ext,
      sizeBytes: item.bytes.length,
      sha256,
      magicHex: detected.magicHex,
      trueMime: detected.mime,
      trueFormat: detected.format,
      dimensions: dims,
      durationSec: item.knownDurationSec ?? null,
      category,
      status,
      proposedPath,
      duplicateOf,
      issues,
      ...(repairedJsonText ? { repairedJsonText } : {}),
      ...(ffmpegNormalizeFilter ? { ffmpegNormalizeFilter } : {}),
    });
  }

  return {
    schemaVersion: 'iris.triage/1',
    generatedAt: options.now || new Date().toISOString(),
    policies: {
      preserveOriginals: true,
      lowResShortEdgePx,
      quarantineExtensionMismatch,
    },
    summary: {
      totalFiles: entries.length,
      validFiles: entries.filter(e => e.status === 'valid').length,
      quarantinedFiles: entries.filter(e => e.status === 'quarantined').length,
      repairedFiles: entries.filter(e => e.status === 'repaired').length,
      duplicatesFound: entries.filter(e => e.duplicateOf !== null).length,
      byCategory: Object.fromEntries(categoryCounter.entries()),
      byIssueCode: Object.fromEntries(issueCounter.entries()),
    },
    assets: entries,
  };
}
