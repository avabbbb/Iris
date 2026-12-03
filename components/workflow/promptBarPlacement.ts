// 选中节点的提示词条放哪（屏幕坐标）。原来下方放不下就一律翻到节点上方，正好压住上面那个节点（TapNow 规则：
// 绝不让浮起来的大输入框压住邻居）。现在按 下方 → 上方 → 右侧 → 左侧 依次找一个既在画布可见区里、
// 又不压住其他节点的位置；都压的话取压得最少的那个；连一个放得下的都没有时退回原来的上 / 下翻转。纯函数，测得到。

export interface ScreenRect { left: number; top: number; right: number; bottom: number }
export type PromptBarSide = 'below' | 'above' | 'right' | 'left';
export interface PromptBarPlacement { side: PromptBarSide; left: number; top: number }

/** 估计高度（量到真实高度之前用；紧凑态的提示词条约 200px）。 */
export const PROMPT_BAR_EST_HEIGHT = 220;

const overlap = (a: ScreenRect, b: ScreenRect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

export function placePromptBar(input: {
  /** 选中节点（含下方备选）在屏幕上的框。 */
  anchor: ScreenRect;
  /** 节点工具条顶（屏幕 y）：放上方时要在工具条之上。 */
  toolbarTop: number;
  width: number;
  height?: number;
  rootWidth: number;
  rootHeight: number;
  /** 其他可见节点在屏幕上的框（不含选中的）。 */
  obstacles: readonly ScreenRect[];
  /** 底部 dock 让出的高度。 */
  bottomReserve?: number;
  gap?: number;
}): PromptBarPlacement {
  const { anchor, toolbarTop, width, rootWidth, rootHeight, obstacles } = input;
  const height = input.height && input.height > 0 ? input.height : PROMPT_BAR_EST_HEIGHT;
  const bottomLimit = rootHeight - (input.bottomReserve ?? 64);
  const gap = input.gap ?? 12;
  const centerX = (anchor.left + anchor.right) / 2;
  const clampX = (x: number) => Math.max(8, Math.min(x, rootWidth - width - 8));
  const clampY = (y: number) => Math.max(8, Math.min(y, bottomLimit - height));
  const candidates: PromptBarPlacement[] = [
    { side: 'below', left: clampX(centerX - width / 2), top: anchor.bottom + gap },
    { side: 'above', left: clampX(centerX - width / 2), top: toolbarTop - 8 - height },
    { side: 'right', left: anchor.right + gap + 4, top: clampY(anchor.top) },
    { side: 'left', left: anchor.left - gap - 4 - width, top: clampY(anchor.top) },
  ];
  const fits = (c: PromptBarPlacement) => c.top >= 8 && c.top + height <= bottomLimit && c.left >= 8 && c.left + width <= rootWidth - 8;
  const cost = (c: PromptBarPlacement) => {
    const rect = { left: c.left, top: c.top, right: c.left + width, bottom: c.top + height };
    // 也不压住选中节点本身（左右两侧的候选夹 y 后可能还压着它）。
    return obstacles.reduce((sum, ob) => sum + overlap(rect, ob), 0) + overlap(rect, anchor) * 4;
  };
  const fitting = candidates.filter(fits);
  const clear = fitting.find(c => cost(c) === 0);
  if (clear) return clear;
  if (fitting.length) return fitting.reduce((best, c) => (cost(c) < cost(best) ? c : best));
  // 都放不下：原来的规则（下方放不下就翻到上方）。
  return anchor.bottom + gap + height > bottomLimit ? candidates[1] : candidates[0];
}
