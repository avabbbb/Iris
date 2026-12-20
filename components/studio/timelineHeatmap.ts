// Studio Hub Timeline 头部的活动热力图（2026-12-20，Raycast taste 余项 · Activity）：最近 12 周每天有几次改动 / 生成。
// 纯函数，只数 buildWorkflowTimeline 给出的真实条目（ChangeSet 的 rev + 生成结果事件），按本地时区的自然日归组。
// 列 = 周（周一开头），行 = 周一…周日；最后一列是本周，今天以后的格子标 future（不画颜色）。
import type { WorkflowTimelineEntry } from '../workflow/timeline';

export interface HeatmapCell {
  /** 本地日期 YYYY-MM-DD。 */
  date: string;
  count: number;
  /** 0 = 没有；1–4 按当期最大值分四档。 */
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

export interface ActivityHeatmap {
  weeks: HeatmapCell[][];
  total: number;
  max: number;
  activeDays: number;
}

export function localDateKey(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function activityHeatmap(entries: readonly Pick<WorkflowTimelineEntry, 'at'>[], now = Date.now(), weekCount = 12): ActivityHeatmap {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const at = Date.parse(entry.at);
    if (!Number.isFinite(at)) continue;
    const key = localDateKey(at);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  // 本周一（getDay：周日 = 0）。
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const start = new Date(monday);
  start.setDate(monday.getDate() - (weekCount - 1) * 7);
  const todayKey = localDateKey(today.getTime());
  const cells: Omit<HeatmapCell, 'level'>[] = [];
  let reachedToday = false;
  for (let index = 0; index < weekCount * 7; index += 1) {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    const key = localDateKey(day.getTime());
    const future = reachedToday;
    if (key === todayKey) reachedToday = true;
    cells.push({ date: key, count: future ? 0 : counts.get(key) || 0, future });
  }
  const max = cells.reduce((value, cell) => Math.max(value, cell.count), 0);
  const level = (count: number): HeatmapCell['level'] => (!count || !max ? 0 : Math.max(1, Math.min(4, Math.ceil((count / max) * 4))) as HeatmapCell['level']);
  const weeks: HeatmapCell[][] = [];
  for (let week = 0; week < weekCount; week += 1) weeks.push(cells.slice(week * 7, week * 7 + 7).map(cell => ({ ...cell, level: level(cell.count) })));
  return {
    weeks,
    total: cells.reduce((sum, cell) => sum + cell.count, 0),
    max,
    activeDays: cells.filter(cell => cell.count > 0).length,
  };
}
