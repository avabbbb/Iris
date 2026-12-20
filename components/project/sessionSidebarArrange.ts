// 侧栏会话怎么摆（2026-12-20，Raycast taste 余项 · 「已完成 N ›」/ 置顶 / 稍后）。纯函数。
// 规则（先到先得）：
// 1. 需要你 / 出错 / 运行中 / 有新结果的会话、和当前打开的会话，永远在列表里（稍后、完成都压不住它）。
// 2. 标为完成、且之后没有新动静的 → 「已完成」。
// 3. 稍后处理还没到时间、且之后没有新动静的 → 「稍后」。
// 4. 置顶的 → 顶上（按置顶先后）。
// 5. 其余空闲会话超过 7 天没动、又不是置顶的 → 列表里已经有 5 行时才自动收进「已完成」，让列表保持短但不至于空掉
//    （自动收的不写进存档，有新动静自然回来；手动「移回列表」的不再自动收）。
import type { SidebarSessionStatus } from '../workflow/agentSessionTrace';
import type { SessionSidebarPref } from '../../stores/useSessionSidebarPrefsStore';

export const AUTO_DONE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/** 自动收起之前，列表里至少留几行。 */
export const AUTO_DONE_MIN_VISIBLE = 5;

export interface ArrangeableSession {
  id: string;
  updatedAt: string;
}

export interface ArrangedSessions<T extends ArrangeableSession> {
  pinned: T[];
  active: T[];
  snoozed: T[];
  done: T[];
}

export function arrangeSidebarSessions<T extends ArrangeableSession>(input: {
  sessions: readonly T[];
  prefs: Readonly<Record<string, SessionSidebarPref>>;
  statusOf: (session: T) => SidebarSessionStatus;
  activeId?: string;
  now?: number;
  autoDoneAfterMs?: number;
  autoDoneMinVisible?: number;
}): ArrangedSessions<T> {
  const now = input.now ?? Date.now();
  const autoAfter = input.autoDoneAfterMs ?? AUTO_DONE_AFTER_MS;
  const minVisible = input.autoDoneMinVisible ?? AUTO_DONE_MIN_VISIBLE;
  const stale: T[] = [];
  const out: ArrangedSessions<T> = { pinned: [], active: [], snoozed: [], done: [] };
  const sorted = [...input.sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const session of sorted) {
    const pref = input.prefs[session.id] || {};
    const status = input.statusOf(session);
    const pinned = pref.pinnedAt !== undefined;
    const lane = pinned ? out.pinned : out.active;
    if (status !== 'idle' || session.id === input.activeId) { lane.push(session); continue; }
    if (pref.doneAt !== undefined && session.updatedAt <= pref.doneAt) { out.done.push(session); continue; }
    const snoozing = pref.snoozedAt !== undefined && session.updatedAt <= pref.snoozedAt
      && (pref.snoozeUntil === 0 || (pref.snoozeUntil !== undefined && pref.snoozeUntil > now));
    if (snoozing) { out.snoozed.push(session); continue; }
    if (pinned) { out.pinned.push(session); continue; }
    const age = now - Date.parse(session.updatedAt);
    if (pref.keptAt === undefined && Number.isFinite(age) && age > autoAfter) { stale.push(session); continue; }
    out.active.push(session);
  }
  // 旧的空闲会话（已按新到旧排好）：先补满最少行数，其余收进「已完成」。
  for (const session of stale) {
    if (out.pinned.length + out.active.length < minVisible) out.active.push(session);
    else out.done.push(session);
  }
  out.done.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  out.pinned.sort((a, b) => (input.prefs[a.id]?.pinnedAt || 0) - (input.prefs[b.id]?.pinnedAt || 0));
  return out;
}

/** 稍后处理的几个选项（时间按本地时区算）。 */
export type SnoozeChoice = 'hour' | 'evening' | 'tomorrow' | 'activity';

export function snoozeUntil(choice: SnoozeChoice, now = Date.now()): number {
  if (choice === 'activity') return 0;
  if (choice === 'hour') return now + 60 * 60 * 1000;
  const date = new Date(now);
  if (choice === 'evening') {
    date.setHours(19, 0, 0, 0);
    // 已经过了晚上 7 点：算明早。
    if (date.getTime() <= now) { date.setDate(date.getDate() + 1); date.setHours(9, 0, 0, 0); }
    return date.getTime();
  }
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return date.getTime();
}

export function snoozeChoiceLabel(choice: SnoozeChoice, language: 'en' | 'zho' = 'zho'): string {
  const zh = language === 'zho';
  switch (choice) {
    case 'hour': return zh ? '1 小时后' : 'In 1 hour';
    case 'evening': return zh ? '今晚 7 点' : 'This evening';
    case 'tomorrow': return zh ? '明早 9 点' : 'Tomorrow 9 am';
    default: return zh ? '有新动静时' : 'When there is new activity';
  }
}

/** 稍后处理的会话在行尾写什么：「有动静时」/「19:00」/「明天 09:00」。 */
export function snoozeWakeLabel(pref: SessionSidebarPref | undefined, language: 'en' | 'zho' = 'zho', now = Date.now()): string {
  const zh = language === 'zho';
  if (!pref || pref.snoozeUntil === undefined) return '';
  if (pref.snoozeUntil === 0) return zh ? '有动静时' : 'on activity';
  const at = new Date(pref.snoozeUntil);
  const today = new Date(now);
  const hhmm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  if (at.toDateString() === today.toDateString()) return hhmm;
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (at.toDateString() === tomorrow.toDateString()) return zh ? `明天 ${hhmm}` : `tmrw ${hhmm}`;
  return zh ? `${at.getMonth() + 1}月${at.getDate()}日` : `${at.getMonth() + 1}/${at.getDate()}`;
}
