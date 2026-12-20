import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * 项目侧栏里每个会话的「置顶 / 稍后处理 / 已完成」（2026-12-20，Raycast taste 余项）：只是侧栏怎么摆，不碰会话本身。
 * 存本机（localStorage iris.sidebar.sessionPrefs.v1），按会话 id 记；会话被删了这条记录也无害。
 * - doneAt：标为完成时会话的 updatedAt；之后会话又有新动静（updatedAt 变晚）就自己回到列表。
 * - snoozeUntil：稍后到这个时间（毫秒）；snoozedAt：稍后时会话的 updatedAt，有新动静也提前回来。
 *   snoozeUntil 为 0 表示「有新动静时再说」（没有时间）。
 */
export interface SessionSidebarPref {
  pinnedAt?: number;
  doneAt?: string;
  snoozeUntil?: number;
  snoozedAt?: string;
  /** 手动「移回列表」的时间：不再被「7 天没动自动收起」收进已完成。 */
  keptAt?: number;
}

interface SessionSidebarPrefsState {
  prefs: Record<string, SessionSidebarPref>;
  pin: (sessionId: string, pinned: boolean, now?: number) => void;
  markDone: (sessionId: string, updatedAt: string) => void;
  reopen: (sessionId: string, now?: number) => void;
  snooze: (sessionId: string, input: { until: number; updatedAt: string }) => void;
  unsnooze: (sessionId: string) => void;
}

function patch(prefs: Record<string, SessionSidebarPref>, id: string, next: SessionSidebarPref): Record<string, SessionSidebarPref> {
  const clean = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)) as SessionSidebarPref;
  const out = { ...prefs };
  if (Object.keys(clean).length) out[id] = clean;
  else delete out[id];
  return out;
}

export const SESSION_SIDEBAR_PREFS_KEY = 'iris.sidebar.sessionPrefs.v1';

export const useSessionSidebarPrefsStore = create<SessionSidebarPrefsState>()(persist((set) => ({
  prefs: {},
  pin: (id, pinned, now = Date.now()) => set(state => ({ prefs: patch(state.prefs, id, { ...state.prefs[id], pinnedAt: pinned ? now : undefined }) })),
  // 标为完成：同时取消稍后（完成优先）。
  markDone: (id, updatedAt) => set(state => ({ prefs: patch(state.prefs, id, { ...state.prefs[id], doneAt: updatedAt || new Date(0).toISOString(), snoozeUntil: undefined, snoozedAt: undefined }) })),
  reopen: (id, now = Date.now()) => set(state => ({ prefs: patch(state.prefs, id, { ...state.prefs[id], doneAt: undefined, keptAt: now }) })),
  snooze: (id, { until, updatedAt }) => set(state => ({ prefs: patch(state.prefs, id, { ...state.prefs[id], snoozeUntil: until, snoozedAt: updatedAt || new Date(0).toISOString(), doneAt: undefined }) })),
  unsnooze: id => set(state => ({ prefs: patch(state.prefs, id, { ...state.prefs[id], snoozeUntil: undefined, snoozedAt: undefined }) })),
}), { name: SESSION_SIDEBAR_PREFS_KEY, version: 1 }));
