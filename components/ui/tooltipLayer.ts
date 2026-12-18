import { useEffect } from 'react';
import '../../styles/tooltip.css';

/**
 * 共享提示（2026-12-18）：替代原生 `title=`。原生 title 由浏览器画在光标旁边，常被光标本身挡住；
 * 这里学 macOS：提示贴着控件（不是光标）出现——底部输入栏里的控件默认在上方，其余默认在下方，
 * 放不下就翻到另一侧、左右挤回视口内。
 *
 * 用法：控件上写 `data-tip="说明"`（可选 `data-tip-placement="top" | "bottom"`），整页只有一个提示层：
 * - 第一次悬停 500ms 后出现；提示刚消失的 800ms 内移到另一个带提示的控件上立刻出现（「热」状态）。
 * - 按下指针、滚动、Esc、窗口失焦即隐藏；按下后在离开该控件前不再弹出。
 * - 键盘聚焦（:focus-visible）同样出现；出现期间控件挂上 aria-describedby，消失后还原。
 * - 动效只是 120ms 淡入，减弱动效时没有过渡（styles/tooltip.css）。
 * aria-label 仍由各控件自己写；提示只是补充说明，不承担可访问名称。
 */

export const TIP_ATTR = 'data-tip';
export const TIP_PLACEMENT_ATTR = 'data-tip-placement';
export const TOOLTIP_ID = 'iris-tooltip';
export const TOOLTIP_SHOW_DELAY_MS = 500;
export const TOOLTIP_WARM_WINDOW_MS = 800;
/** 这些容器里的控件默认把提示放在上方（底部输入栏一行）。 */
const TOP_ZONES = '.agent-composer, .workflow-canvas-empty__ask, [data-tip-zone="top"]';
const GAP = 6;
const MARGIN = 8;

export type TooltipPlacement = 'top' | 'bottom';
interface Size { width: number; height: number }
interface AnchorRect { left: number; top: number; right: number; bottom: number; width: number; height: number }

/** 纯计算：按首选方向放；放不下而另一侧放得下就翻转；水平居中于控件并挤回视口内。 */
export function placeTooltip(anchor: AnchorRect, tip: Size, viewport: Size, preferred: TooltipPlacement): { left: number; top: number; placement: TooltipPlacement } {
  const fitsTop = anchor.top - GAP - tip.height >= MARGIN;
  const fitsBottom = anchor.bottom + GAP + tip.height <= viewport.height - MARGIN;
  let placement = preferred;
  if (preferred === 'top' && !fitsTop && fitsBottom) placement = 'bottom';
  if (preferred === 'bottom' && !fitsBottom && fitsTop) placement = 'top';
  const top = placement === 'top' ? anchor.top - GAP - tip.height : anchor.bottom + GAP;
  const centered = anchor.left + anchor.width / 2 - tip.width / 2;
  const maxLeft = Math.max(MARGIN, viewport.width - MARGIN - tip.width);
  const left = Math.min(Math.max(centered, MARGIN), maxLeft);
  return { left: Math.round(left), top: Math.round(Math.max(MARGIN, top)), placement };
}

export function preferredPlacement(anchor: Element): TooltipPlacement {
  const explicit = anchor.closest(`[${TIP_PLACEMENT_ATTR}]`)?.getAttribute(TIP_PLACEMENT_ATTR);
  if (explicit === 'top' || explicit === 'bottom') return explicit;
  return anchor.closest(TOP_ZONES) ? 'top' : 'bottom';
}

function tipAnchor(target: EventTarget | null): HTMLElement | null {
  const element = target instanceof Element ? target : null;
  const anchor = element?.closest(`[${TIP_ATTR}]`) as HTMLElement | null;
  return anchor && anchor.getAttribute(TIP_ATTR)?.trim() ? anchor : null;
}

interface Layer { uninstall: () => void; refs: number }
const layers = new WeakMap<Document, Layer>();

/** 在文档上挂一个委托式提示层（引用计数，多处调用只挂一次）。返回卸载函数。 */
export function installTooltipLayer(doc: Document = document): () => void {
  const existing = layers.get(doc);
  if (existing) {
    existing.refs += 1;
    return () => release(doc);
  }
  const view = doc.defaultView || window;
  let tip: HTMLDivElement | null = null;
  let anchor: HTMLElement | null = null;
  let pending: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watch: ReturnType<typeof setInterval> | undefined;
  let observer: MutationObserver | null = null;
  let suppressed: HTMLElement | null = null;
  let lastHiddenAt = -Infinity;
  let previousDescribedBy: string | null = null;

  const ensureTip = () => {
    if (tip && tip.isConnected) return tip;
    tip = doc.createElement('div');
    tip.id = TOOLTIP_ID;
    tip.className = 'iris-tooltip';
    tip.setAttribute('role', 'tooltip');
    tip.hidden = true;
    doc.body.appendChild(tip);
    return tip;
  };

  const clearTimer = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; pending = null; };

  const position = () => {
    if (!anchor || !tip) return;
    const rect = anchor.getBoundingClientRect();
    const box = tip.getBoundingClientRect();
    const placed = placeTooltip(rect, { width: box.width, height: box.height }, { width: view.innerWidth, height: view.innerHeight }, preferredPlacement(anchor));
    tip.style.left = `${placed.left}px`;
    tip.style.top = `${placed.top}px`;
    tip.dataset.placement = placed.placement;
  };

  const hide = () => {
    clearTimer();
    if (!anchor) return;
    const was = anchor;
    anchor = null;
    lastHiddenAt = Date.now();
    if (previousDescribedBy === null) was.removeAttribute('aria-describedby');
    else was.setAttribute('aria-describedby', previousDescribedBy);
    previousDescribedBy = null;
    observer?.disconnect();
    if (watch !== undefined) clearInterval(watch);
    watch = undefined;
    if (tip) { tip.classList.remove('is-visible'); tip.hidden = true; tip.textContent = ''; }
  };

  const show = (target: HTMLElement) => {
    clearTimer();
    if (anchor === target) return;
    if (anchor) hide();
    const text = target.getAttribute(TIP_ATTR)?.trim();
    if (!text || !target.isConnected) return;
    const el = ensureTip();
    anchor = target;
    el.textContent = text;
    el.hidden = false;
    position();
    el.classList.add('is-visible');
    previousDescribedBy = target.getAttribute('aria-describedby');
    const ids = new Set((previousDescribedBy || '').split(/\s+/).filter(Boolean));
    ids.add(TOOLTIP_ID);
    target.setAttribute('aria-describedby', [...ids].join(' '));
    // 文字变了就跟着变；控件被移除就收起。
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        const next = target.getAttribute(TIP_ATTR)?.trim();
        if (!next) { hide(); return; }
        if (tip && next !== tip.textContent) { tip.textContent = next; position(); }
      });
      observer.observe(target, { attributes: true, attributeFilter: [TIP_ATTR] });
    }
    watch = setInterval(() => { if (!target.isConnected) hide(); }, 250);
  };

  const request = (target: HTMLElement) => {
    if (target === anchor || target === pending) return;
    const warm = !!anchor || Date.now() - lastHiddenAt < TOOLTIP_WARM_WINDOW_MS;
    if (warm) { show(target); return; }
    clearTimer();
    pending = target;
    timer = setTimeout(() => { timer = undefined; const next = pending; pending = null; if (next) show(next); }, TOOLTIP_SHOW_DELAY_MS);
  };

  const onPointerOver = (event: PointerEvent | MouseEvent) => {
    if ((event as PointerEvent).pointerType === 'touch') return;
    const target = tipAnchor(event.target);
    if (!target) return;
    if (suppressed === target) return;
    request(target);
  };
  const onPointerOut = (event: PointerEvent | MouseEvent) => {
    const from = tipAnchor(event.target);
    if (!from) return;
    const to = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (to && from.contains(to)) return;
    if (suppressed === from) suppressed = null;
    if (pending === from) clearTimer();
    if (anchor === from) hide();
  };
  const onPointerDown = (event: PointerEvent | MouseEvent) => {
    suppressed = tipAnchor(event.target);
    hide();
  };
  const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && (anchor || pending)) hide(); };
  const onFocusIn = (event: FocusEvent) => {
    const target = tipAnchor(event.target);
    if (!target || target !== event.target) return;
    let visible = false;
    try { visible = target.matches(':focus-visible'); } catch { visible = false; }
    if (visible) request(target);
  };
  const onFocusOut = (event: FocusEvent) => {
    const from = tipAnchor(event.target);
    if (from && (anchor === from || pending === from)) hide();
  };
  // 只有包住这个控件的容器滚动才收起（对话流式自动滚到底时，输入栏上的提示不跟着闪）。
  const onScroll = (event: Event) => {
    const current = anchor || pending;
    if (!current) return;
    const scroller = event.target;
    if (scroller === doc || scroller === view || (scroller instanceof Node && scroller.contains(current))) hide();
  };
  const onResize = () => hide();
  const onBlur = () => hide();

  doc.addEventListener('pointerover', onPointerOver, true);
  doc.addEventListener('pointerout', onPointerOut, true);
  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('keydown', onKeyDown, true);
  doc.addEventListener('focusin', onFocusIn, true);
  doc.addEventListener('focusout', onFocusOut, true);
  doc.addEventListener('scroll', onScroll, true);
  view.addEventListener('blur', onBlur);
  view.addEventListener('resize', onResize);

  const uninstall = () => {
    hide();
    doc.removeEventListener('pointerover', onPointerOver, true);
    doc.removeEventListener('pointerout', onPointerOut, true);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('focusin', onFocusIn, true);
    doc.removeEventListener('focusout', onFocusOut, true);
    doc.removeEventListener('scroll', onScroll, true);
    view.removeEventListener('blur', onBlur);
    view.removeEventListener('resize', onResize);
    tip?.remove();
    tip = null;
  };
  layers.set(doc, { uninstall, refs: 1 });
  return () => release(doc);
}

function release(doc: Document) {
  const layer = layers.get(doc);
  if (!layer) return;
  layer.refs -= 1;
  if (layer.refs > 0) return;
  layers.delete(doc);
  layer.uninstall();
}

/** React 入口：挂载期间保证文档上有提示层。 */
export function useTooltipLayer() {
  useEffect(() => (typeof document === 'undefined' ? undefined : installTooltipLayer(document)), []);
}
