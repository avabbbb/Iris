// 画布「看全部」的可见区计算（2026-12-05，TapNow 逐帧对照）：
// TapNow 按 F / 「回到节点」/ 小地图「重置」时，内容总是落在没被面板盖住的那块画布里。
// Iris 的 focusBounds 早就扣掉了停靠的图层栏 / 右侧抽屉，fitView 却按整块画布算，1440 宽时节点会躲到抽屉后面。
// 这里把「面板盖住多少」和「怎么放进可见区」抽成纯函数，focusBounds 与 fitView 共用同一份。

export interface CanvasRectLike { left: number; right: number; top: number; bottom: number; width: number; height: number }
export interface CanvasInsets { left: number; right: number }
export interface CanvasBounds { minX: number; minY: number; maxX: number; maxY: number }

/** 停靠面板盖住画布左 / 右多少像素；没有面板、面板不在画布高度范围内时为 0；最多算半块画布。 */
export function coveredInset(canvas: CanvasRectLike, panel: CanvasRectLike | null | undefined, side: 'left' | 'right'): number {
  if (!panel || panel.width <= 0 || panel.bottom <= canvas.top || panel.top >= canvas.bottom) return 0;
  const raw = side === 'left' ? panel.right - canvas.left : canvas.right - panel.left;
  return Math.max(0, Math.min(canvas.width / 2, raw));
}

/** 从 DOM 读当前停靠面板（图层栏在左、对话抽屉在右）。 */
export function readDockedInsets(canvas: CanvasRectLike, doc: Pick<Document, 'querySelector'> = document): CanvasInsets {
  const rect = (selector: string) => doc.querySelector(selector)?.getBoundingClientRect() ?? null;
  return {
    left: coveredInset(canvas, rect('.workflow-sidebar[data-docked]'), 'left'),
    right: coveredInset(canvas, rect(".compact-right-panel[data-open='true'][data-docked='true']"), 'right'),
  };
}

/** 把 bounds 放进扣掉 insets 后的可见区中央；padding 是可见区内四周留白之和。缩放限 0.12–1.5（与旧 fitView 相同）。 */
export function fitViewportToBounds(canvas: { width: number; height: number }, insets: CanvasInsets, bounds: CanvasBounds, padding = 160) {
  const availableWidth = Math.max(360, canvas.width - insets.left - insets.right);
  const k = Math.min(1.5, Math.max(0.12, Math.min(
    (availableWidth - padding) / Math.max(1, bounds.maxX - bounds.minX),
    (canvas.height - padding) / Math.max(1, bounds.maxY - bounds.minY),
  )));
  return {
    x: insets.left + availableWidth / 2 - ((bounds.minX + bounds.maxX) / 2) * k,
    y: canvas.height / 2 - ((bounds.minY + bounds.maxY) / 2) * k,
    k,
  };
}
