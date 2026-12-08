// 「我的模型」文档同步：每把 Key 可填一个模型文档地址（OpenAPI JSON/YAML、llms.txt、Markdown 或普通网页），
// 拉下来按 Key 里每个模型 ID 解析能力，写成开放模型清单（origin: 'docs'）。清单自带版本与回滚；
// 能力有变化时返回变化说明给设置页提示。文档里找不到的模型不写，保持原推断。

import type { ProductModelMode, UserApiKey } from '../types';
import type { VideoAspectRatio } from './aiGatewayTypes';
import {
  importOpenApiModelSchema,
  OPEN_MODEL_MANIFEST_SCHEMA,
  openModelRegistry,
  type OpenModelManifest,
} from './openModelRegistry';
import { defaultDocTextFetcher } from './runningHubDynamicRoutes';

export type DocFetcher = (url: string, signal?: AbortSignal) => Promise<string>;

export type KeyDocsModelResult = {
  modelId: string;
  status: 'updated' | 'unchanged' | 'not-found' | 'error';
  changes: string[];
  manifestId?: string;
  error?: string;
};

export type KeyDocsSyncResult = {
  keyId: string;
  url: string;
  at: string;
  ok: boolean;
  error?: string;
  models: KeyDocsModelResult[];
};

const KNOWN_RATIOS: VideoAspectRatio[] = ['1:1', '3:2', '2:3', '16:9', '9:16', '4:3', '3:4', '4:5', '5:4', '21:9', '9:21', '1:4', '4:1', '1:8', '8:1'];

// ── 文本文档 → 能力 ──────────────────────────────────────────────────────────

export function htmlToText(source: string): string {
  if (!/<(html|body|div|p|table|h\d)\b/i.test(source)) return source;
  return source
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h\d|section|pre)>/gi, '\n')
    .replace(/<br\s*\/?>(\s*)/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ');
}

const escapeRe = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 取文档里讲这个模型的部分：模型 ID 出现所在的 Markdown 小节（标题到下一个同级标题）；
 * 没有标题结构时取出现位置前后各约 1500 字。整份文档只讲一个模型时（只出现这一个 ID）也能用。
 */
export function extractModelSection(text: string, modelId: string): string | null {
  const re = new RegExp(`(^|[^a-z0-9._-])${escapeRe(modelId)}(?![a-z0-9._-])`, 'ig');
  const hits = [...text.matchAll(re)].map(match => (match.index ?? 0) + match[1].length);
  if (!hits.length) return null;
  const lines = text.split('\n');
  const headings: { offset: number; level: number }[] = [];
  let offset = 0;
  for (const line of lines) {
    const heading = line.match(/^(#{1,6})\s/);
    if (heading) headings.push({ offset, level: heading[1].length });
    offset += line.length + 1;
  }
  const parts: string[] = [];
  for (const hit of hits.slice(0, 6)) {
    const owner = [...headings].reverse().find(heading => heading.offset <= hit);
    if (owner) {
      const end = headings.find(heading => heading.offset > owner.offset && heading.level <= owner.level)?.offset ?? text.length;
      parts.push(text.slice(owner.offset, Math.min(end, owner.offset + 12_000)));
    } else {
      parts.push(text.slice(Math.max(0, hit - 1500), Math.min(text.length, hit + 1500)));
    }
  }
  return [...new Set(parts)].join('\n');
}

type ParsedCaps = {
  modes: ProductModelMode[];
  aspectRatios?: VideoAspectRatio[];
  resolutions?: string[];
  durations?: number[];
  maxImageReferences?: number;
  maxVideoReferences?: number;
  maxAudioReferences?: number;
};

const has = (text: string, re: RegExp) => re.test(text);

/** 关键词解析：只开文档里明确写到的能力。 */
export function parseCapabilitiesFromText(section: string, capability: 'image' | 'video'): ParsedCaps {
  const text = section;
  const modes = new Set<ProductModelMode>([capability === 'video' ? 'text-to-video' : 'text-to-image']);
  if (capability === 'video') {
    if (has(text, /图生视频|image[-_ ]to[-_ ]video|\bi2v\b|first[_ -]?frame|首帧|"image(_url)?"\s*:|\bimage_url\b|input[_ ]image/i)) modes.add('image-to-video');
    if (has(text, /首尾帧|first[-_ ]?(and[-_ ])?last[-_ ]?frame|last[_ -]?frame|end[_ -]?frame|tail[_ -]?image|尾帧/i)) { modes.add('first-last-frame'); modes.add('image-to-video'); }
    if (has(text, /全能参考|多模态参考|omni[-_ ]?ref|reference[_ -]?(videos|audios?)|参考视频|参考音频|reference[-_ ]to[-_ ]video|subject[_ -]?reference/i)) modes.add('reference-to-video');
    if (has(text, /视频编辑|video[-_ ]?edit|编辑视频|video[-_ ]to[-_ ]video|\bv2v\b|视频重绘/i)) modes.add('video-edit');
    if (has(text, /视频续写|视频延长|video[-_ ]?extend|extension|延长视频|续写/i)) modes.add('video-extension');
    if (has(text, /运镜|camera[_ -]?(control|motion|movement)/i)) modes.add('camera-control');
    if (has(text, /动作迁移|motion[_ -]?transfer|动作模仿/i)) modes.add('motion-transfer');
  } else {
    if (has(text, /图生图|image[-_ ]to[-_ ]image|\bi2i\b|图像编辑|图片编辑|image[_ -]?edit|edit[_ -]?image|input[_ ]image|reference[_ -]?images?|参考图|"image(_url|s)?"\s*:/i)) modes.add('image-to-image');
    if (has(text, /局部重绘|inpaint|\bmask\b|蒙版/i)) modes.add('image-inpaint');
  }

  const ratios = KNOWN_RATIOS.filter(ratio => new RegExp(`(^|[^\\d])${escapeRe(ratio)}(?!\\d)`).test(text));
  const resolutions = [...new Set([...text.matchAll(/\b(480p|540p|720p|768p|1080p|1440p|2160p|4k|1k|2k)\b/gi)].map(match => match[1].toLowerCase().endsWith('k') ? match[1].toUpperCase() : match[1].toLowerCase()))];

  let durations: number[] | undefined;
  if (capability === 'video') {
    const found = new Set<number>();
    // "duration: 5, 10" / "时长 4-12 秒" / "5s / 10s"
    for (const match of text.matchAll(/(?:duration|时长)[^\n]{0,80}/gi)) {
      const window = match[0];
      const range = window.match(/(\d{1,2})\s*(?:-|~|～|到|至|to)\s*(\d{1,2})\s*(?:s|秒|sec)/i);
      if (range) {
        const [lo, hi] = [Number(range[1]), Number(range[2])];
        if (lo > 0 && hi >= lo && hi <= 60) for (let v = lo; v <= hi; v++) found.add(v);
      }
      for (const value of window.matchAll(/\b(\d{1,2})\s*(?:s\b|秒|sec)/gi)) found.add(Number(value[1]));
      const enumMatch = window.match(/\[\s*(\d{1,2}(?:\s*,\s*\d{1,2})+)\s*\]/);
      if (enumMatch) enumMatch[1].split(',').forEach(value => found.add(Number(value.trim())));
    }
    durations = [...found].filter(value => value > 0 && value <= 60).sort((a, b) => a - b);
  }

  const countAfter = (re: RegExp) => {
    const match = text.match(re);
    return match ? Number(match[1]) : undefined;
  };
  const maxImages = countAfter(/(?:最多|至多|不超过|up\s+to|maximum\s+of|max(?:imum)?)\s*(\d{1,2})\s*(?:张|个)?\s*(?:参考)?(?:图|images?|reference\s+images?)/i);
  const maxVideos = countAfter(/(?:最多|至多|不超过|up\s+to|maximum\s+of|max(?:imum)?)\s*(\d{1,2})\s*(?:段|个)?\s*(?:参考)?(?:视频|videos?)/i);
  const maxAudios = countAfter(/(?:最多|至多|不超过|up\s+to|maximum\s+of|max(?:imum)?)\s*(\d{1,2})\s*(?:段|个)?\s*(?:参考)?(?:音频|audios?)/i);

  const hasMode = (mode: ProductModelMode) => modes.has(mode);
  const imageRefs = maxImages ?? (capability === 'image'
    ? (hasMode('image-to-image') ? 1 : 0)
    : (hasMode('first-last-frame') ? 2 : hasMode('image-to-video') || hasMode('reference-to-video') ? 1 : 0));
  return {
    modes: [...modes],
    ...(ratios.length ? { aspectRatios: ratios } : {}),
    ...(resolutions.length ? { resolutions } : {}),
    ...(durations?.length ? { durations } : {}),
    maxImageReferences: imageRefs,
    maxVideoReferences: maxVideos ?? (hasMode('video-edit') || hasMode('video-extension') ? 1 : 0),
    maxAudioReferences: maxAudios ?? 0,
  };
}

// ── OpenAPI ────────────────────────────────────────────────────────────────

function tryParseStructured(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try { return JSON.parse(trimmed) as Record<string, unknown>; } catch { return null; }
  }
  return null;
}

async function tryParseYamlOpenApi(text: string): Promise<Record<string, unknown> | null> {
  if (!/^\s*(openapi|swagger)\s*:/m.test(text)) return null;
  try {
    const { parse } = await import('yaml');
    const doc = parse(text);
    return doc && typeof doc === 'object' ? doc as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

const isOpenApi = (doc: Record<string, unknown> | null): doc is Record<string, unknown> => Boolean(doc && (doc.openapi || doc.swagger || doc.components));

// ── 组装与写入 ──────────────────────────────────────────────────────────────

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'model';
}

export function docsManifestId(keyId: string, modelId: string): string {
  return `docs:${slug(keyId).slice(0, 20)}.${slug(modelId)}`;
}

function describeChanges(prev: OpenModelManifest | undefined, next: OpenModelManifest): string[] {
  if (!prev) return [`新增：${next.modes.join(' / ')}`];
  const changes: string[] = [];
  const added = next.modes.filter(mode => !prev.modes.includes(mode));
  const removed = prev.modes.filter(mode => !next.modes.includes(mode));
  if (added.length) changes.push(`新增模式 ${added.join('、')}`);
  if (removed.length) changes.push(`移除模式 ${removed.join('、')}`);
  const list = (value?: readonly (string | number)[]) => (value || []).join(',');
  if (list(prev.durations) !== list(next.durations)) changes.push(`时长 ${list(prev.durations) || '—'} → ${list(next.durations) || '—'}`);
  if (list(prev.aspectRatios) !== list(next.aspectRatios)) changes.push(`比例 ${list(prev.aspectRatios) || '—'} → ${list(next.aspectRatios) || '—'}`);
  if (list(prev.resolutions) !== list(next.resolutions)) changes.push(`分辨率 ${list(prev.resolutions) || '—'} → ${list(next.resolutions) || '—'}`);
  for (const field of ['maxImageReferences', 'maxVideoReferences', 'maxAudioReferences'] as const) {
    if ((prev[field] ?? 0) !== (next[field] ?? 0)) changes.push(`${field} ${prev[field] ?? 0} → ${next[field] ?? 0}`);
  }
  return changes;
}

export type KeyDocsModel = { modelId: string; capability: 'image' | 'video'; name?: string };

export async function syncKeyModelDocs(
  key: Pick<UserApiKey, 'id' | 'name' | 'provider' | 'modelDocsUrl'>,
  models: KeyDocsModel[],
  options: { fetchText?: DocFetcher; signal?: AbortSignal; now?: Date } = {},
): Promise<KeyDocsSyncResult> {
  const url = key.modelDocsUrl?.trim() || '';
  const at = (options.now || new Date()).toISOString();
  if (!url) return { keyId: key.id, url, at, ok: false, error: '没有填写文档地址', models: [] };
  let raw: string;
  try {
    raw = await (options.fetchText || fetchDocText)(url, options.signal);
  } catch (error) {
    const result: KeyDocsSyncResult = { keyId: key.id, url, at, ok: false, error: `文档拉取失败：${error instanceof Error ? error.message : String(error)}`, models: [] };
    recordSyncResult(result);
    return result;
  }
  const structured = tryParseStructured(raw) || await tryParseYamlOpenApi(raw);
  const text = htmlToText(raw);
  const results: KeyDocsModelResult[] = [];
  for (const model of models) {
    const manifestId = docsManifestId(key.id, model.modelId);
    try {
      let manifest: OpenModelManifest | null = null;
      if (isOpenApi(structured)) {
        // OpenAPI：整份规格描述一个模型的输入；多模型规格里文本里提到该模型才采用
        const mentioned = JSON.stringify(structured).toLowerCase().includes(model.modelId.toLowerCase());
        const singleModel = models.length === 1;
        if (mentioned || singleModel) {
          manifest = {
            ...importOpenApiModelSchema(structured, {
              id: manifestId, name: model.name || model.modelId, capability: model.capability,
              provider: key.provider, modelId: model.modelId, sourceEvidenceUrl: url,
            }),
            origin: 'docs',
          };
        }
      } else {
        const section = extractModelSection(text, model.modelId)
          // 文档只讲这一个模型（如该模型的单独页面）时，整页即是它的说明
          ?? (models.length === 1 ? text.slice(0, 40_000) : null);
        if (section) {
          const caps = parseCapabilitiesFromText(section, model.capability);
          manifest = {
            schemaVersion: OPEN_MODEL_MANIFEST_SCHEMA,
            id: manifestId,
            name: model.name || model.modelId,
            capability: model.capability,
            provider: key.provider,
            officialModelIds: [model.modelId],
            aliases: [],
            badge: '我的模型',
            description: `${key.name || key.provider} · ${model.modelId}（文档同步）`,
            ...caps,
            sourceEvidenceUrl: url,
            origin: 'docs',
            verificationStatus: 'unverified',
          };
        }
      }
      if (!manifest) {
        results.push({ modelId: model.modelId, status: 'not-found', changes: [] });
        continue;
      }
      const previous = openModelRegistry.getEntry(manifestId)?.current;
      const changes = describeChanges(previous, manifest);
      if (previous && !changes.length) {
        results.push({ modelId: model.modelId, status: 'unchanged', changes: [], manifestId });
        continue;
      }
      const saved = openModelRegistry.upsert(manifest);
      if ('errors' in saved) {
        results.push({ modelId: model.modelId, status: 'error', changes: [], error: saved.errors.map(item => item.message).join('；') });
        continue;
      }
      results.push({ modelId: model.modelId, status: 'updated', changes, manifestId });
    } catch (error) {
      results.push({ modelId: model.modelId, status: 'error', changes: [], error: error instanceof Error ? error.message : String(error) });
    }
  }
  const result: KeyDocsSyncResult = { keyId: key.id, url, at, ok: true, models: results };
  recordSyncResult(result);
  return result;
}

/** 先直连（桌面端 / 支持 CORS 的文档），失败再走同源文档代理。 */
export const fetchDocText: DocFetcher = async (url, signal) => {
  try {
    const response = await fetch(url, { signal });
    if (response.ok) return await response.text();
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  return defaultDocTextFetcher(url, signal);
};

// ── 同步记录 / 定时 ─────────────────────────────────────────────────────────

const SYNC_STATE_KEY = 'iris.keyModelDocsSync.v1';
export const KEY_DOCS_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;

function readState(): Record<string, KeyDocsSyncResult> {
  if (typeof localStorage === 'undefined') return memoryState;
  try {
    const parsed = JSON.parse(localStorage.getItem(SYNC_STATE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

let memoryState: Record<string, KeyDocsSyncResult> = {};

function recordSyncResult(result: KeyDocsSyncResult): void {
  const state = { ...readState(), [result.keyId]: result };
  memoryState = state;
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state)); } catch { /* 仅内存 */ }
  }
}

export function getLastKeyDocsSync(keyId: string): KeyDocsSyncResult | undefined {
  return readState()[keyId];
}

/** 到期的 Key（填了文档地址、距上次同步超过间隔或地址变了）。 */
export function keysDueForDocsSync(keys: UserApiKey[], now = Date.now()): UserApiKey[] {
  const state = readState();
  return keys.filter(key => {
    const url = key.modelDocsUrl?.trim();
    if (!url || key.status === 'error') return false;
    const last = state[key.id];
    if (!last || last.url !== url) return true;
    return now - Date.parse(last.at) >= KEY_DOCS_SYNC_INTERVAL_MS;
  });
}

/** 仅测试用。 */
export function __resetKeyDocsSyncForTest(): void {
  memoryState = {};
  if (typeof localStorage !== 'undefined') { try { localStorage.removeItem(SYNC_STATE_KEY); } catch { /* ignore */ } }
}
