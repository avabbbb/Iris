// 「我的模型」能力解析的数据层：家族表、用户手动覆写、报错学习。
// 优先级（productModelCatalog.buildKeyDirectModels 组合）：
//   开放模型清单（文档同步 / Agent / 用户导入） > 家族继承（同家族平台预设） > 通用模板
//   之上再叠：用户手动开关（最高） → 供应商明确拒绝后学到的收缩。
// 原则：拿不准的能力默认关；每张卡都标出能力来源，方便用户判断要不要手动改。

import type { ProductModelMode } from '../types';

export type KeyDirectCapabilitySource = 'manifest-docs' | 'manifest-agent' | 'manifest-user' | 'family' | 'generic';

export const KEY_DIRECT_SOURCE_LABEL: Record<KeyDirectCapabilitySource, string> = {
  'manifest-docs': '文档',
  'manifest-agent': 'Agent',
  'manifest-user': '清单',
  family: '推断',
  generic: '通用',
};

type FamilyRule = { pattern: RegExp; capability: 'image' | 'video'; presetId: string };

/**
 * 模型名 → 同家族平台预设。顺序即优先级（更具体的在前）。
 * 只收录预设卡里有可靠能力数据的家族；认不出就走通用模板，不猜。
 */
export const KEY_DIRECT_FAMILY_RULES: readonly FamilyRule[] = [
  { pattern: /seedance[-_ .]?2[-_.]?5/i, capability: 'video', presetId: 'flovart:seedance-2.5' },
  { pattern: /seedance[-_ .]?2.*fast|seedance.*fast.*2/i, capability: 'video', presetId: 'flovart:seedance-2-fast' },
  { pattern: /seedance[-_ .]?2/i, capability: 'video', presetId: 'flovart:seedance-2' },
  { pattern: /veo.*lite/i, capability: 'video', presetId: 'flovart:veo-3.1-lite' },
  { pattern: /veo[-_ .]?3.*fast/i, capability: 'video', presetId: 'flovart:veo-3.1-fast' },
  { pattern: /veo[-_ .]?3/i, capability: 'video', presetId: 'flovart:veo-3.1' },
  { pattern: /kling.*(omni|\bo1\b)/i, capability: 'video', presetId: 'flovart:kling-video-3-omni' },
  { pattern: /kling[-_ .]?(v)?3|kling-video-3/i, capability: 'video', presetId: 'flovart:kling-video-3' },
  { pattern: /grok.*imagine.*1\.5/i, capability: 'video', presetId: 'flovart:grok-imagine-video-1.5' },
  { pattern: /grok.*imagine/i, capability: 'video', presetId: 'flovart:grok-imagine-video' },
  { pattern: /seedream[-_ .]?5[-_.]?5/i, capability: 'image', presetId: 'flovart:seedream-5.5' },
  { pattern: /seedream.*flash/i, capability: 'image', presetId: 'flovart:seedream-5-flash' },
  { pattern: /seedream[-_ .]?4[-_.]?5/i, capability: 'image', presetId: 'flovart:seedream-4.5' },
  { pattern: /seedream[-_ .]?5/i, capability: 'image', presetId: 'flovart:seedream-5-pro' },
  { pattern: /(gemini.*flash.*lite.*image|nano[-_ ]?banana.*lite)/i, capability: 'image', presetId: 'flovart:gemini-3.1-flash-lite-image' },
  { pattern: /(gemini.*pro.*image|nano[-_ ]?banana[-_ ]?pro)/i, capability: 'image', presetId: 'flovart:gemini-3-pro-image' },
  { pattern: /(gemini.*image|nano[-_ ]?banana)/i, capability: 'image', presetId: 'flovart:gemini-3.1-flash-image' },
  { pattern: /imagen/i, capability: 'image', presetId: 'flovart:imagen-4' },
  { pattern: /gpt[-_ ]?image/i, capability: 'image', presetId: 'flovart:gpt-image-2' },
  { pattern: /midjourney|\bmj[-_ ]?v?\d/i, capability: 'image', presetId: 'flovart:midjourney-v8-1' },
];

export function matchKeyDirectFamily(modelId: string, capability: 'image' | 'video'): string | undefined {
  return KEY_DIRECT_FAMILY_RULES.find(rule => rule.capability === capability && rule.pattern.test(modelId))?.presetId;
}

/** 用户手动设置：写了的字段整体替换推断值。 */
export type KeyDirectManualPatch = {
  modes?: ProductModelMode[];
  maxImageReferences?: number;
  maxVideoReferences?: number;
  maxAudioReferences?: number;
  durations?: number[];
  aspectRatios?: string[];
  resolutions?: string[];
};

/** 供应商明确拒绝后学到的收缩。 */
export type KeyDirectLearned = {
  disabledModes?: ProductModelMode[];
  removedDurations?: number[];
  removedAspectRatios?: string[];
  removedResolutions?: string[];
  maxImageReferences?: number;
  events?: { at: string; change: string; error: string }[];
};

export type KeyDirectOverrideEntry = { manual?: KeyDirectManualPatch; learned?: KeyDirectLearned };

const STORAGE_KEY = 'iris.keyDirectCapabilities.v1';
const MAX_EVENTS = 10;

let entries: Record<string, KeyDirectOverrideEntry> | null = null;
let version = 0;
const listeners = new Set<() => void>();

function load(): Record<string, KeyDirectOverrideEntry> {
  if (entries) return entries;
  entries = {};
  if (typeof localStorage === 'undefined') return entries;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) entries = parsed as Record<string, KeyDirectOverrideEntry>;
  } catch {
    // 损坏的存储退回空覆写
  }
  return entries;
}

function commit(next: Record<string, KeyDirectOverrideEntry>): void {
  entries = next;
  version += 1;
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* 仅内存 */ }
  }
  for (const fn of listeners) { try { fn(); } catch { /* ignore */ } }
}

export function getKeyDirectOverridesVersion(): number {
  load();
  return version;
}

export function subscribeKeyDirectOverrides(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getKeyDirectOverride(cardId: string): KeyDirectOverrideEntry | undefined {
  return load()[cardId];
}

/** 手动设置能力；同时清掉学到的、与手动设置冲突的收缩（用户明确打开的就信用户）。 */
export function setKeyDirectManualPatch(cardId: string, patch: KeyDirectManualPatch | undefined): void {
  const all = { ...load() };
  const current = all[cardId] || {};
  let learned = current.learned;
  if (patch && learned) {
    learned = {
      ...learned,
      disabledModes: patch.modes ? learned.disabledModes?.filter(mode => !patch.modes!.includes(mode)) : learned.disabledModes,
      removedDurations: patch.durations ? learned.removedDurations?.filter(value => !patch.durations!.includes(value)) : learned.removedDurations,
      removedAspectRatios: patch.aspectRatios ? learned.removedAspectRatios?.filter(value => !patch.aspectRatios!.includes(value)) : learned.removedAspectRatios,
      removedResolutions: patch.resolutions ? learned.removedResolutions?.filter(value => !patch.resolutions!.includes(value)) : learned.removedResolutions,
      maxImageReferences: patch.maxImageReferences !== undefined ? undefined : learned.maxImageReferences,
    };
  }
  const next: KeyDirectOverrideEntry = { ...(patch && Object.keys(patch).length ? { manual: patch } : {}), ...(learned ? { learned } : {}) };
  if (!next.manual && !next.learned) delete all[cardId];
  else all[cardId] = next;
  commit(all);
}

export function clearKeyDirectLearned(cardId: string): void {
  const all = { ...load() };
  const current = all[cardId];
  if (!current?.learned) return;
  if (current.manual) all[cardId] = { manual: current.manual };
  else delete all[cardId];
  commit(all);
}

/** 叠加：推断值 → 手动替换 → 学到的收缩。 */
export function applyKeyDirectOverride<T extends {
  modes: ProductModelMode[]; durations: number[]; aspectRatios: string[]; resolutions: string[];
  maxImageReferences: number; maxVideoReferences: number; maxAudioReferences: number;
}>(caps: T, entry: KeyDirectOverrideEntry | undefined): T {
  if (!entry) return caps;
  const manual = entry.manual || {};
  const learned = entry.learned || {};
  const pick = <V>(value: V | undefined, fallback: V) => (value === undefined ? fallback : value);
  const modes = pick(manual.modes, caps.modes).filter(mode => !learned.disabledModes?.includes(mode));
  const durations = pick(manual.durations, caps.durations).filter(value => !learned.removedDurations?.includes(value));
  const aspectRatios = pick(manual.aspectRatios, caps.aspectRatios).filter(value => !learned.removedAspectRatios?.includes(value));
  const resolutions = pick(manual.resolutions, caps.resolutions).filter(value => !learned.removedResolutions?.includes(value));
  let maxImageReferences = pick(manual.maxImageReferences, caps.maxImageReferences);
  if (learned.maxImageReferences !== undefined) maxImageReferences = Math.min(maxImageReferences, learned.maxImageReferences);
  return {
    ...caps,
    // 至少保留一个基础模式，否则卡片无法使用
    modes: modes.length ? modes : caps.modes.slice(0, 1),
    durations: durations.length || !caps.durations.length ? durations : caps.durations,
    aspectRatios: aspectRatios.length || !caps.aspectRatios.length ? aspectRatios : caps.aspectRatios,
    resolutions: resolutions.length || !caps.resolutions.length ? resolutions : caps.resolutions,
    maxImageReferences,
    maxVideoReferences: pick(manual.maxVideoReferences, caps.maxVideoReferences),
    maxAudioReferences: pick(manual.maxAudioReferences, caps.maxAudioReferences),
  };
}

// ── 报错自校正 ──────────────────────────────────────────────────────────────
// 只认「明确说不支持 / 不合法」的报错，且能对上本次实际用到的那一项；网络、余额、内容审核一律不学。

const REJECT = /(not\s+support|unsupported|not\s+allowed|invalid|must\s+be\s+one\s+of|out\s+of\s+range|不支持|不合法|无效|仅支持|只支持|取值范围)/i;
const NOT_CAPABILITY = /(insufficient|balance|quota|rate.?limit|timeout|timed\s*out|network|余额|欠费|限流|超时|网络|审核|敏感|copyright|版权|moderation|safety)/i;

export type KeyDirectAttempt = {
  mode?: ProductModelMode | string;
  imageReferences?: number;
  durationSec?: number;
  aspectRatio?: string;
  resolution?: string;
};

const BASE_MODES = new Set(['text-to-image', 'text-to-video']);

export function inferRejectedCapability(attempt: KeyDirectAttempt, message: string): { learned: KeyDirectLearned; change: string } | null {
  const text = String(message || '');
  if (!REJECT.test(text) || NOT_CAPABILITY.test(text)) return null;
  if (attempt.durationSec && attempt.durationSec > 0 && /(duration|时长|seconds?\b|秒)/i.test(text)) {
    return { learned: { removedDurations: [attempt.durationSec] }, change: `关闭 ${attempt.durationSec}s 时长` };
  }
  if (attempt.aspectRatio && /(aspect|ratio|比例|宽高比)/i.test(text)) {
    return { learned: { removedAspectRatios: [attempt.aspectRatio] }, change: `关闭 ${attempt.aspectRatio} 比例` };
  }
  if (attempt.resolution && /(resolution|分辨率|\bsize\b|尺寸)/i.test(text)) {
    return { learned: { removedResolutions: [attempt.resolution] }, change: `关闭 ${attempt.resolution} 分辨率` };
  }
  const tooMany = text.match(/(?:at\s+most|up\s+to|maximum(?:\s+of)?|最多|不超过)\s*(\d{1,2})/i);
  if (attempt.imageReferences && attempt.imageReferences > 1 && tooMany && /(image|图)/i.test(text)) {
    const max = Math.max(0, Math.min(attempt.imageReferences - 1, Number(tooMany[1])));
    return { learned: { maxImageReferences: max }, change: `参考图上限改为 ${max}` };
  }
  if (attempt.mode && !BASE_MODES.has(attempt.mode) && /(image|video|audio|frame|reference|mode|input|图|视频|帧|参考|模式|输入)/i.test(text)) {
    return { learned: { disabledModes: [attempt.mode as ProductModelMode] }, change: `关闭「${attempt.mode}」` };
  }
  return null;
}

/** 生成失败时调用：能确定是能力不符就收缩并返回一句给用户看的说明，否则返回 null。 */
export function learnFromKeyDirectRejection(cardId: string, attempt: KeyDirectAttempt, message: string, now = new Date()): string | null {
  const inferred = inferRejectedCapability(attempt, message);
  if (!inferred) return null;
  const all = { ...load() };
  const current = all[cardId] || {};
  const prev = current.learned || {};
  const add = <V>(a: V[] | undefined, b: V[] | undefined) => (b ? [...new Set([...(a || []), ...b])] : a);
  const learned: KeyDirectLearned = {
    disabledModes: add(prev.disabledModes, inferred.learned.disabledModes),
    removedDurations: add(prev.removedDurations, inferred.learned.removedDurations),
    removedAspectRatios: add(prev.removedAspectRatios, inferred.learned.removedAspectRatios),
    removedResolutions: add(prev.removedResolutions, inferred.learned.removedResolutions),
    maxImageReferences: inferred.learned.maxImageReferences !== undefined
      ? Math.min(prev.maxImageReferences ?? Infinity, inferred.learned.maxImageReferences)
      : prev.maxImageReferences,
    events: [...(prev.events || []), { at: now.toISOString(), change: inferred.change, error: text200(message) }].slice(-MAX_EVENTS),
  };
  all[cardId] = { ...current, learned };
  commit(all);
  return `供应商拒绝了这项设置，已在「我的模型」里${inferred.change}；可在设置里手动改回。`;
}

function text200(value: string): string {
  return value.length > 200 ? `${value.slice(0, 199)}…` : value;
}

/** 仅测试用。 */
export function __resetKeyDirectOverridesForTest(): void {
  entries = null;
  version += 1;
  if (typeof localStorage !== 'undefined') { try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ } }
}
