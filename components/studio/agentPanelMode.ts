// 画布 Agent 面板的两种摆法（照 Notion AI「Switch chat mode」：Sidebar ↔ Floating，2026-12-07 用户「又有悬浮又有原来的两个版本，学 notion ai」）。
// docked = 原来的右侧面板（停靠时让出画布）；floating = 同一个面板浮成右下角窗口，不挤画布、可拖动。
// 选择与窗口位置记在 localStorage；窄屏（< FLOATING_MIN_VIEWPORT）一律回到原来的面板 / 底部抽屉。
import { useCallback, useState } from 'react';

export type AgentPanelMode = 'docked' | 'floating';

export const AGENT_PANEL_MODE_KEY = 'iris-agent-panel-mode';
export const AGENT_PANEL_POS_KEY = 'iris-agent-panel-pos';
/** 悬浮窗口固定宽（Notion 的悬浮聊天约 400px）。 */
export const FLOATING_WIDTH = 400;
/** 悬浮窗口最高；视口更矮时收到视口内。 */
export const FLOATING_MAX_HEIGHT = 640;
/** 离视口边的最小间距，也是默认的右下角留白。 */
export const FLOATING_MARGIN = 16;
/** 视口窄于这个宽度就不提供悬浮（回落到原来的面板）。 */
export const FLOATING_MIN_VIEWPORT = 768;
/** 方向键移动窗口的步长；Shift 加速。 */
export const FLOATING_KEY_STEP = 16;
export const FLOATING_KEY_STEP_FAST = 64;

/** 窗口锚在右下角：right / bottom 是离视口右边、下边的距离。锚右下，窗口变大变小时它仍贴着角。 */
export interface FloatingOffset { right: number; bottom: number }

export const DEFAULT_FLOATING_OFFSET: FloatingOffset = { right: FLOATING_MARGIN, bottom: FLOATING_MARGIN };

export function readAgentPanelMode(storage: Pick<Storage, 'getItem'> | null = safeStorage()): AgentPanelMode {
  try { return storage?.getItem(AGENT_PANEL_MODE_KEY) === 'floating' ? 'floating' : 'docked'; } catch { return 'docked'; }
}

export function readFloatingOffset(storage: Pick<Storage, 'getItem'> | null = safeStorage()): FloatingOffset {
  try {
    const raw = JSON.parse(storage?.getItem(AGENT_PANEL_POS_KEY) || 'null') as Partial<FloatingOffset> | null;
    if (raw && Number.isFinite(raw.right) && Number.isFinite(raw.bottom)) return { right: Number(raw.right), bottom: Number(raw.bottom) };
  } catch { /* 坏值当没有 */ }
  return DEFAULT_FLOATING_OFFSET;
}

/** 窗口实际高度：不超过 FLOATING_MAX_HEIGHT，也不超过视口（扣掉顶栏与上下留白）。 */
export function floatingHeight(viewportHeight: number, topInset: number, bottomInset = 0): number {
  return Math.max(240, Math.min(FLOATING_MAX_HEIGHT, viewportHeight - topInset - bottomInset - 2 * FLOATING_MARGIN));
}

/** 夹到视口里：窗口整块留在视口内、不钻到顶栏下面、不压底部状态栏（bottomInset）；视口比窗口还小时贴右下角。 */
export function clampFloatingOffset(offset: FloatingOffset, size: { width: number; height: number }, viewport: { width: number; height: number }, topInset = 0, bottomInset = 0): FloatingOffset {
  const minBottom = FLOATING_MARGIN + bottomInset;
  const maxRight = Math.max(FLOATING_MARGIN, viewport.width - size.width - FLOATING_MARGIN);
  const maxBottom = Math.max(minBottom, viewport.height - size.height - topInset - FLOATING_MARGIN);
  return {
    right: Math.round(Math.min(maxRight, Math.max(FLOATING_MARGIN, offset.right))),
    bottom: Math.round(Math.min(maxBottom, Math.max(minBottom, offset.bottom))),
  };
}

/** 方向键把窗口挪一步（← 向左 = right 变大）。不是方向键返回 null。 */
export function nudgeFloatingOffset(offset: FloatingOffset, key: string, fast: boolean): FloatingOffset | null {
  const step = fast ? FLOATING_KEY_STEP_FAST : FLOATING_KEY_STEP;
  switch (key) {
    case 'ArrowLeft': return { ...offset, right: offset.right + step };
    case 'ArrowRight': return { ...offset, right: offset.right - step };
    case 'ArrowUp': return { ...offset, bottom: offset.bottom + step };
    case 'ArrowDown': return { ...offset, bottom: offset.bottom - step };
    default: return null;
  }
}

/** 面板摆法 + 记忆。 */
export function useAgentPanelMode(): [AgentPanelMode, (mode: AgentPanelMode) => void] {
  const [mode, setModeState] = useState<AgentPanelMode>(() => readAgentPanelMode());
  const setMode = useCallback((next: AgentPanelMode) => {
    setModeState(next);
    try { safeStorage()?.setItem(AGENT_PANEL_MODE_KEY, next); } catch { /* 隐私模式：本次会话内仍生效 */ }
  }, []);
  return [mode, setMode];
}

export function saveFloatingOffset(offset: FloatingOffset): void {
  try { safeStorage()?.setItem(AGENT_PANEL_POS_KEY, JSON.stringify(offset)); } catch { /* 同上 */ }
}

function safeStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/**
 * 悬浮窗口压到画布底部工具条时，工具条要往左让多少（px，≤ 0）。窗口不在工具条那一行、或横向不重叠时为 0；
 * 让完以后工具条左边不越过 minLeft（画布左边 + 8）。只是平移（CSS translate），不改工具条自己的居中逻辑。
 */
export function toolbarShiftForFloating(toolbar: { left: number; right: number; top: number; bottom: number }, panel: { left: number; right: number; top: number; bottom: number }, minLeft: number, gap = 8): number {
  if (panel.bottom <= toolbar.top || panel.top >= toolbar.bottom) return 0;
  if (panel.left >= toolbar.right + gap || panel.right <= toolbar.left) return 0;
  const want = panel.left - gap - toolbar.right;
  const floor = minLeft - toolbar.left;
  return Math.round(Math.min(0, Math.max(want, floor)));
}

/**
 * 窗口与底部工具条打架时怎么让：先让工具条往左挪（shift ≤ 0）；挪到画布左边都让不开（窄屏），工具条不动，
 * 改为把窗口抬到工具条上面（lift = 窗口底边离视口底的最小距离）。不重叠时两者都是 0。
 */
export function resolveToolbarClash(toolbar: { left: number; right: number; top: number; bottom: number }, panel: { left: number; right: number; top: number; bottom: number }, minLeft: number, viewportHeight: number, gap = 8): { shift: number; lift: number } {
  const shift = toolbarShiftForFloating(toolbar, panel, minLeft, gap);
  if (shift === 0) {
    const overlaps = !(panel.bottom <= toolbar.top || panel.top >= toolbar.bottom || panel.left >= toolbar.right + gap || panel.right <= toolbar.left);
    return overlaps ? { shift: 0, lift: Math.round(viewportHeight - toolbar.top + gap) } : { shift: 0, lift: 0 };
  }
  if (toolbar.right + shift <= panel.left - gap) return { shift, lift: 0 };
  return { shift: 0, lift: Math.round(viewportHeight - toolbar.top + gap) };
}
