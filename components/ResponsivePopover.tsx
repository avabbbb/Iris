import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { focusInitialMenuItem, handleMenuKeyDown } from '../hooks/useListboxKeyboard';

export type ResponsivePopoverSide = 'up' | 'down';

interface ResponsivePopoverProps {
  anchorRef: React.RefObject<HTMLElement | null>;
  /** 'right' opens beside the anchor (LibTV left rail, 2026-12-08); falls back to up/down when there is no room. */
  preferredSide?: 'auto' | ResponsivePopoverSide | 'right';
  width?: number;
  children: React.ReactNode;
  className?: string;
  role?: 'dialog' | 'menu';
  ariaLabel?: string;
  onRequestClose?: () => void;
  dataTestId?: string;
}

/**
 * A single popup primitive for prompt/config controls.
 * It stays viewport-safe on desktop and becomes a bottom sheet on narrow screens.
 */
export function ResponsivePopover({
  anchorRef,
  preferredSide = 'auto',
  width = 320,
  children,
  className = '',
  role = 'dialog',
  ariaLabel,
  onRequestClose,
  dataTestId,
}: ResponsivePopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRequestRef = useRef(onRequestClose);
  const restoreFocusRef = useRef(true);
  const typeaheadRef = useRef({ text: '', at: 0 });
  const [position, setPosition] = useState({ left: 12, top: 12, maxHeight: 320, side: 'up' as ResponsivePopoverSide, ready: false });
  closeRequestRef.current = onRequestClose;

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const anchor = anchorRef.current;
    if (!panel || !anchor) return;

    let frame = 0;
    const measure = () => {
      frame = 0;
      const anchorRect = anchor.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportWidth = viewport?.width || document.documentElement.clientWidth;
      const viewportHeight = viewport?.height || document.documentElement.clientHeight;
      const viewportLeft = viewport?.offsetLeft || 0;
      const viewportTop = viewport?.offsetTop || 0;
      const margin = Math.min(16, Math.max(10, viewportWidth * 0.03));
      const gap = 10;
      const spaceAbove = anchorRect.top - viewportTop - margin - gap;
      const spaceBelow = viewportTop + viewportHeight - anchorRect.bottom - margin - gap;
      const desiredHeight = Math.max(180, panelRect.height);
      const preferredFits = preferredSide === 'up'
        ? spaceAbove >= desiredHeight
        : preferredSide === 'down'
          ? spaceBelow >= desiredHeight
          : false;
      const side: ResponsivePopoverSide = preferredSide === 'auto' || preferredSide === 'right'
        ? (spaceBelow >= desiredHeight || spaceBelow >= spaceAbove ? 'down' : 'up')
        : preferredFits
          ? preferredSide
          : preferredSide === 'up'
            ? 'down'
            : 'up';
      const availableHeight = Math.max(160, side === 'up' ? spaceAbove : spaceBelow);
      const renderedHeight = Math.min(panelRect.height, availableHeight);
      const panelWidth = Math.min(width, Math.max(0, viewportWidth - margin * 2));
      const idealLeft = anchorRect.left + Math.min(16, Math.max(0, anchorRect.width - panelWidth));
      const maxLeft = Math.max(viewportLeft + margin, viewportLeft + viewportWidth - panelWidth - margin);
      const left = Math.min(Math.max(idealLeft, viewportLeft + margin), maxLeft);
      let top = side === 'up'
        ? Math.max(viewportTop + margin, anchorRect.top - gap - renderedHeight)
        : Math.min(anchorRect.bottom + gap, viewportTop + viewportHeight - renderedHeight - margin);
      let finalLeft = left;
      let finalMax = availableHeight;
      if (preferredSide === 'right' && anchorRect.right + gap + panelWidth <= viewportLeft + viewportWidth - margin) {
        finalLeft = anchorRect.right + gap;
        finalMax = Math.max(160, viewportHeight - margin * 2);
        const h = Math.min(panelRect.height, finalMax);
        top = Math.min(Math.max(viewportTop + margin, anchorRect.top), viewportTop + viewportHeight - h - margin);
      }

      setPosition(previous => {
        const next = { left: finalLeft, top, maxHeight: finalMax, side, ready: true };
        return previous.left === next.left && previous.top === next.top && previous.maxHeight === next.maxHeight && previous.side === next.side && previous.ready
          ? previous
          : next;
      });
    };
    const updatePosition = () => {
      if (frame) return;
      if (typeof window.requestAnimationFrame === 'function') frame = window.requestAnimationFrame(measure);
      else measure();
    };

    // Measure the first frame synchronously so the panel is keyboard/queryable
    // immediately after opening. Later viewport changes stay frame-batched.
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updatePosition);
    observer?.observe(anchor);
    observer?.observe(panel);
    // Positioning depends on the visual viewport and the anchor/panel boxes.
    // ResizeObserver covers embedded hosts and document viewport changes;
    // visualViewport covers mobile browser chrome/keyboard changes. This is
    // deliberately scoped to the open popover and does not drive page layout.
    const documentObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updatePosition);
    documentObserver?.observe(document.documentElement);
    window.addEventListener('scroll', updatePosition, true);
    window.visualViewport?.addEventListener('resize', updatePosition);
    window.visualViewport?.addEventListener('scroll', updatePosition);
    return () => {
      if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
      observer?.disconnect();
      documentObserver?.disconnect();
      window.removeEventListener('scroll', updatePosition, true);
      window.visualViewport?.removeEventListener('resize', updatePosition);
      window.visualViewport?.removeEventListener('scroll', updatePosition);
    };
  }, [anchorRef, preferredSide, width]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !position.ready) return;
    // 内容自己已经放好焦点（如列表浮层的搜索框）时不抢。
    if (panel.contains(document.activeElement) && document.activeElement !== panel) return;
    // 菜单：焦点给当前选中项（或第一项），↑/↓ 从那里开始。
    if (role === 'menu' && focusInitialMenuItem(panel)) return;
    // 列表浮层：先给搜索框（打开即可输入筛选，见 hooks/useListboxKeyboard）。
    const search = panel.querySelector<HTMLElement>('input[role="combobox"]:not(:disabled)');
    if (search) { search.focus({ preventScroll: true }); return; }
    const firstControl = panel.querySelector<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    (firstControl ?? panel).focus({ preventScroll: true });
  }, [position.ready]);

  useEffect(() => {
    const panel = panelRef.current;
    const anchor = anchorRef.current;
    if (!panel || !anchor || !closeRequestRef.current) return;

    const closeFromOutside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || panel.contains(target) || anchor.contains(target)) return;
      restoreFocusRef.current = false;
      closeRequestRef.current?.();
    };
    const closeFromEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // 浮层里的搜索框有内容时，Esc 先由列表键盘（useListboxKeyboard）清空搜索，第二次 Esc 才关闭。
      const target = event.target as HTMLElement | null;
      if (target instanceof HTMLInputElement && target.getAttribute('role') === 'combobox' && target.value && panel.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      restoreFocusRef.current = true;
      closeRequestRef.current?.();
      anchor.focus({ preventScroll: true });
    };

    document.addEventListener('pointerdown', closeFromOutside, true);
    document.addEventListener('keydown', closeFromEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeFromOutside, true);
      document.removeEventListener('keydown', closeFromEscape, true);
      if (restoreFocusRef.current && panel.contains(document.activeElement)) anchor.focus({ preventScroll: true });
      restoreFocusRef.current = true;
    };
  }, [anchorRef]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      {onRequestClose && (
        <div
          className="flv-responsive-popover__backdrop"
          aria-hidden="true"
          onPointerDown={event => {
            event.stopPropagation();
            onRequestClose();
          }}
        />
      )}
      <motion.div
        ref={panelRef}
        role={role}
        aria-label={ariaLabel}
        data-responsive-popover
        data-prompt-floating-panel={dataTestId === 'prompt-floating-panel' ? true : undefined}
        data-testid={dataTestId}
        tabIndex={-1}
        data-side={position.side}
        data-preferred-side={preferredSide}
        className={`theme-aware flv-responsive-popover isl-scrollbar ${className}`.trim()}
        style={{
          left: position.left,
          top: position.top,
          width: `min(${width}px, calc(100% - 24px))`,
          maxHeight: position.maxHeight,
          // 暴露可用高度给内部滚动区，使内层列表收敛到浮层内，避免外层与内层双滚动条
          ...({ '--flv-popover-max-h': position.maxHeight + 'px' } as {}),
          visibility: position.ready ? 'visible' : 'hidden',
          overflowY: 'auto',
          overflowX: 'hidden',
          overscrollBehavior: 'contain',
          borderRadius: 16,
          transformOrigin: position.side === 'up' ? 'bottom left' : 'top left',
        }}
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: position.ready ? 1 : 0, scale: position.ready ? 1 : 0.97 }}
        transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }}
        onPointerDown={event => event.stopPropagation()}
        onKeyDown={role === 'menu' ? event => { if (panelRef.current) handleMenuKeyDown(panelRef.current, event, { typeahead: typeaheadRef.current }); } : undefined}
        onWheel={event => event.stopPropagation()}
      >
        {children}
      </motion.div>
    </>,
    document.body,
  );
}
