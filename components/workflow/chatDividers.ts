/**
 * 线程里的日期 / 时间分隔（Hark 复刻 v2，2026-12-05）：Hark 的线程在换天时插一条「11月28日星期六」，
 * 隔了很久的两条消息之间插一个小时间。只在消息带 createdAt 时出现，没有时间的消息（实时流、旧快照）不插。
 * 规则：第一条带时间的消息前 = 日期；跨天 = 日期；同一天隔 ≥ 60 分钟 = 时间（HH:mm）。
 */
export const CHAT_DIVIDER_GAP_MS = 60 * 60 * 1000;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export function chatDayLabel(at: Date, language: 'en' | 'zho', now: Date = new Date()): string {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(at) === dayKey(now)) return language === 'en' ? 'Today' : '今天';
  if (dayKey(at) === dayKey(yesterday)) return language === 'en' ? 'Yesterday' : '昨天';
  const sameYear = at.getFullYear() === now.getFullYear();
  if (language === 'en') return at.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  const week = '日一二三四五六'[at.getDay()];
  return `${sameYear ? '' : `${at.getFullYear()}年`}${at.getMonth() + 1}月${at.getDate()}日 星期${week}`;
}

export function chatTimeLabel(at: Date): string {
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

/** 这条消息前要不要分隔、分隔写什么；prev / cur 是 ISO 时间（可能缺）。 */
export function chatDividerBefore(prev: string | undefined, cur: string | undefined, language: 'en' | 'zho', now: Date = new Date()): { kind: 'day' | 'time'; label: string; dateTime: string } | null {
  if (!cur) return null;
  const at = new Date(cur);
  if (Number.isNaN(at.getTime())) return null;
  const before = prev ? new Date(prev) : null;
  if (!before || Number.isNaN(before.getTime()) || dayKey(before) !== dayKey(at)) return { kind: 'day', label: chatDayLabel(at, language, now), dateTime: cur };
  if (at.getTime() - before.getTime() >= CHAT_DIVIDER_GAP_MS) return { kind: 'time', label: chatTimeLabel(at), dateTime: cur };
  return null;
}
