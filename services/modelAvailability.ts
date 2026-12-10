// 模型线路可用状态：绑定「渠道（provider + key）× 线路（routeId，即具体 Operation 端点）」，
// 不按模型名一刀切——同名模型在别的渠道 / 别的 Operation 上照常可用。
//
// 只影响「默认推荐」：默认模型跳过已知不可用的线路；用户手动选择、自定义映射一律不动、不删除、不覆盖。
// 学到的不可用记录有有效期（默认 24 小时），过期自动恢复推荐，不会因为一次报错把模型永久判死。

import type { AIProvider } from '../types';

export type RouteAvailabilityReason = 'discontinued' | 'region-blocked';

export interface RouteUnavailableRecord {
  readonly provider: AIProvider;
  readonly keyId?: string;
  readonly routeId: string;
  readonly reason: RouteAvailabilityReason;
  readonly code?: string;
  readonly observedAt: number;
  readonly expiresAt: number;
}

const STORAGE_KEY = 'iris.routeAvailability.v1';
export const ROUTE_UNAVAILABLE_TTL_MS = 24 * 60 * 60_000;

/**
 * 实测已知不可用的预设线路（只用于跳过默认推荐，用户仍可手动选择）。
 * 2026-12-08 线上实测：RunningHub 国内站 GPT Image 2 低价渠道返回 40310（海外模型在 CN 节点不可用），
 * Veo 3.1 Fast 低价渠道返回 1026（停止服务）。
 */
const KNOWN_UNAVAILABLE: ReadonlyArray<{ provider: AIProvider; routePrefix: string; reason: RouteAvailabilityReason; code: string }> = [
  { provider: 'runningHub', routePrefix: 'rhart-image-g-2/', reason: 'region-blocked', code: '40310' },
  { provider: 'runningHub', routePrefix: 'rhart-video-v3.1-fast/', reason: 'discontinued', code: '1026' },
];

/** 供应商错误码 → 线路不可用原因。只认「明确表示模型 / 线路不可用」的码，其它错误一律不学。 */
const UNAVAILABLE_CODES: Readonly<Record<string, RouteAvailabilityReason>> = {
  '1026': 'discontinued',
  '40310': 'region-blocked',
};

let memory: RouteUnavailableRecord[] | null = null;

function storage(): Storage | undefined {
  try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; }
}

function load(now = Date.now()): RouteUnavailableRecord[] {
  if (!memory) {
    try {
      const raw = storage()?.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      memory = Array.isArray(parsed) ? parsed.filter(item => item && typeof item.routeId === 'string') : [];
    } catch {
      memory = [];
    }
  }
  memory = memory.filter(item => item.expiresAt > now);
  return memory;
}

function save(records: RouteUnavailableRecord[]) {
  memory = records;
  try { storage()?.setItem(STORAGE_KEY, JSON.stringify(records)); } catch { /* 存储不可用时只留在内存 */ }
}

/** 从错误文本里取出供应商业务码，判断是否属于「线路不可用」。 */
export function routeUnavailableReasonFromError(message: string | undefined | null): { reason: RouteAvailabilityReason; code: string } | null {
  const text = String(message || '');
  for (const match of text.matchAll(/\((\d{3,6})\)/g)) {
    const reason = UNAVAILABLE_CODES[match[1]];
    if (reason) return { reason, code: match[1] };
  }
  return null;
}

/** 生成失败后调用：只有明确的「不可用」业务码才记录，网络 / 余额 / 审核 / 参数错误都忽略。返回是否记录。 */
export function learnRouteAvailabilityFromError(input: { provider: AIProvider; keyId?: string; routeId: string; error: string }, now = Date.now()): boolean {
  const hit = routeUnavailableReasonFromError(input.error);
  if (!hit || !input.routeId) return false;
  const others = load(now).filter(item => !(item.provider === input.provider && item.routeId === input.routeId && item.keyId === input.keyId));
  save([...others, { provider: input.provider, keyId: input.keyId, routeId: input.routeId, reason: hit.reason, code: hit.code, observedAt: now, expiresAt: now + ROUTE_UNAVAILABLE_TTL_MS }]);
  return true;
}

/** 生成成功后调用：同一渠道线路恢复可用，立即清掉学到的不可用记录。 */
export function markRouteAvailable(input: { provider: AIProvider; keyId?: string; routeId: string }, now = Date.now()) {
  const records = load(now);
  const kept = records.filter(item => !(item.provider === input.provider && item.routeId === input.routeId && (item.keyId === undefined || item.keyId === input.keyId)));
  if (kept.length !== records.length) save(kept);
}

export function getRouteUnavailable(input: { provider: AIProvider; keyId?: string; routeId: string }, now = Date.now()): RouteUnavailableRecord | { provider: AIProvider; routeId: string; reason: RouteAvailabilityReason; code: string; known: true } | null {
  const learned = load(now).find(item => item.provider === input.provider && item.routeId === input.routeId && (item.keyId === undefined || item.keyId === input.keyId));
  if (learned) return learned;
  const known = KNOWN_UNAVAILABLE.find(item => item.provider === input.provider && input.routeId.startsWith(item.routePrefix));
  return known ? { provider: known.provider, routeId: input.routeId, reason: known.reason, code: known.code, known: true } : null;
}

export function isRouteUnavailable(input: { provider: AIProvider; keyId?: string; routeId: string }, now = Date.now()): boolean {
  return Boolean(getRouteUnavailable(input, now));
}

/** 仅测试用。 */
export function resetRouteAvailabilityForTest() {
  memory = null;
  try { storage()?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}
