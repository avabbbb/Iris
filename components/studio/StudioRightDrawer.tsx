import { History, Layers, MessageSquare, PanelRightClose, SlidersHorizontal } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DrawerChromeContext, type DrawerChrome, type StudioDrawerTab } from './drawerChrome';
import '../../styles/agentPanelFloating.css';
import { clampFloatingOffset, FLOATING_MARGIN, FLOATING_WIDTH, resolveToolbarClash, floatingHeight, nudgeFloatingOffset, readFloatingOffset, saveFloatingOffset, type AgentPanelMode, type FloatingOffset } from './agentPanelMode';

export type { StudioDrawerTab };

export interface StudioRightDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  outerGap: number;
  width: number;
  minWidth: number;
  maxWidth: number;
  onWidthChange: (width: number) => void;
  tabs: StudioDrawerTab[];
  activeTab: string;
  onTabChange: (id: string) => void;
  flush?: boolean;
  /**
   * Docked = in-flow panel that reflows the workspace beside it instead of an
   * absolute overlay that can cover the selected node. The caller owns the
   * flex row; the aside switches from `absolute` to `relative` positioning.
   */
  docked?: boolean;
  // 这些标签页由子级顶栏渲染标签与收起按钮（DrawerChromeContext），抽屉不再单独占一行。
  inlineChromeTabs?: string[];
  /**
   * 整页模式（顶栏「聊天」视图）：同一个 aside 铺满工作区，子树不变（对话不重挂载）；
   * 换成 .iris-chat-page 版式（不带抽屉的卡片外壳 / 磨砂），不能拖宽、没有收起按钮（离开整页走顶栏），
   * 版式见 styles/agentChatPage.css。
   */
  page?: boolean;
  /** 整页模式左栏（一列小卡片）；只在 page 时渲染，占固定位置，不影响 children 的挂载。 */
  pageAside?: React.ReactNode;
  /** 整页「聊天」里素材与连接面板的开关名（渐进披露：默认收起，点 composer 旁的小指示才浮出）。 */
  pageAsideLabel?: string;
  /** 指示器上的一句状态（例如引擎名），只读。 */
  pageAsideStatus?: string;
  /** 指示点的语气：on = 引擎就绪（薄荷），warn = 还没接上 AI 服务，idle = 未知。 */
  pageAsideTone?: 'on' | 'warn' | 'idle';
  /**
   * 悬浮模式（照 Notion AI 的 Floating）：同一个 aside、同一棵子树（对话不重挂载），只是换成右下角 400px 窗口，
   * position: fixed，不占画布的 flex 列，可拖动 / 方向键移动，位置记在 localStorage。见 ./agentPanelMode.ts。
   */
  floating?: boolean;
  /** 给了才在子级顶栏画「停靠 ↔ 悬浮」切换钮（整页聊天、窄屏不给）。 */
  onModeChange?: (mode: AgentPanelMode) => void;
  zh?: boolean;
  children: React.ReactNode;
}

/** 停靠态最多占父容器的比例，与 styles/adaptive.css 的 42% 上限一致。 */
const DOCKED_MAX_SHARE = 0.42;

/**
 * 拖拽时可用的最大宽度：停靠 = 父容器 42%；浮动 = 父容器（没有就视口）减两侧外边距。
 * 旧版只夹在 minWidth / maxWidth 之间，窗口变窄时浮动面板会被拖出视口。
 */
export function availableDrawerWidth(aside: HTMLElement | null, docked: boolean, outerGap: number): number {
  const host = aside?.parentElement?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 0);
  if (!host) return Number.POSITIVE_INFINITY;
  return docked ? host * DOCKED_MAX_SHARE : host - 2 * outerGap;
}

/** 夹到 [minWidth, min(maxWidth, available)]；可用宽度比 minWidth 还小时取可用宽度（CSS 同样收窄，不溢出）。 */
export function clampDrawerWidth(raw: number, minWidth: number, maxWidth: number, available: number): number {
  const ceiling = Math.max(0, Math.min(maxWidth, available));
  const floor = Math.min(minWidth, ceiling);
  return Math.round(Math.min(ceiling, Math.max(floor, raw)));
}

/** 拖过最小宽度多少像素后，松手即收起为图标。 */
const SNAP_COLLAPSE_PX = 72;

export const StudioRightDrawer: React.FC<StudioRightDrawerProps> = ({
  open,
  onOpenChange,
  outerGap,
  width,
  minWidth,
  maxWidth,
  onWidthChange,
  tabs,
  activeTab,
  onTabChange,
  flush = false,
  docked = false,
  inlineChromeTabs,
  page = false,
  pageAside,
  pageAsideLabel = '素材与连接',
  pageAsideStatus,
  pageAsideTone = 'idle',
  floating = false,
  onModeChange,
  zh = true,
  children,
}) => {
  const isFloating = floating && !page;
  const [offset, setOffset] = useState<FloatingOffset>(() => readFloatingOffset());
  const [viewport, setViewport] = useState(() => ({ width: typeof window === 'undefined' ? 1440 : window.innerWidth, height: typeof window === 'undefined' ? 900 : window.innerHeight }));
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef({ x: 0, y: 0, right: 0, bottom: 0 });
  useEffect(() => {
    if (!isFloating) return;
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isFloating]);
  const topInset = typeof document === 'undefined' ? 48 : (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 48);
  // 底部状态栏（StudioNavigationFrame 的 25px 一条）不让窗口压住。
  const bottomInset = typeof document === 'undefined' ? 0 : (document.querySelector<HTMLElement>('.studio-navigation-frame__status')?.offsetHeight ?? 0);
  const floatSize = { width: Math.min(FLOATING_WIDTH, viewport.width - 32), height: floatingHeight(viewport.height, topInset, bottomInset) };
  const placed = clampFloatingOffset(offset, floatSize, viewport, topInset, bottomInset);
  // 窄屏时工具条让不开，窗口抬到工具条上面并相应变矮（只影响摆放，不改记住的位置）。
  const [lift, setLift] = useState(0);
  const shown = { right: placed.right, bottom: Math.max(placed.bottom, lift) };
  const placedRef = useRef(placed);
  placedRef.current = placed;
  const shownHeight = Math.max(240, Math.min(floatSize.height, viewport.height - topInset - FLOATING_MARGIN - shown.bottom));
  const commitOffset = useCallback((next: FloatingOffset) => {
    const clamped = clampFloatingOffset(next, floatSize, viewport, topInset, bottomInset);
    setOffset(clamped);
    saveFloatingOffset(clamped);
  }, [floatSize.height, floatSize.width, topInset, bottomInset, viewport]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!dragging) return;
    const move = (event: PointerEvent) => {
      const d = dragRef.current;
      const next = clampFloatingOffset({ right: d.right - (event.clientX - d.x), bottom: d.bottom - (event.clientY - d.y) }, floatSize, viewport, topInset, bottomInset);
      // 拖动时直接写 DOM，松手再 commit（同宽度拖拽）
      const aside = asideRef.current;
      placedRef.current = next;
      if (aside) { aside.style.right = `${next.right}px`; aside.style.bottom = `${Math.max(next.bottom, 0)}px`; avoidToolbar(); }
    };
    const stop = () => {
      setDragging(false);
      const aside = asideRef.current;
      if (aside) commitOffset({ right: parseFloat(aside.style.right) || placed.right, bottom: parseFloat(aside.style.bottom) || placed.bottom });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [dragging]); // eslint-disable-line react-hooks/exhaustive-deps
  // 悬浮窗口压到画布左下缩放胶囊（C03）时，胶囊让开或窗口上抬（--agent-float-shift → styles/agentPanelFloating.css 的 translate）。
  const avoidToolbar = useCallback(() => {
    const toolbars = Array.from(document.querySelectorAll<HTMLElement>('.workflow-workspace .workflow-zoombar'));
    const aside = asideRef.current;
    let needLift = 0;
    for (const bar of toolbars) {
      if (!isFloating || !open || !aside) { bar.style.removeProperty('--agent-float-shift'); continue; }
      const current = parseFloat(bar.style.getPropertyValue('--agent-float-shift')) || 0;
      const r = bar.getBoundingClientRect();
      if (!r.width) continue;
      const host = bar.offsetParent?.getBoundingClientRect();
      const natural = { left: r.left - current, right: r.right - current, top: r.top, bottom: r.bottom };
      // 按记住的位置（不含抬升）判断，抬升本身不会让判断来回跳。
      const a = aside.getBoundingClientRect();
      const vw = window.innerWidth; const vh = window.innerHeight;
      const panel = { left: vw - placedRef.current.right - a.width, right: vw - placedRef.current.right, top: vh - placedRef.current.bottom - floatSize.height, bottom: vh - placedRef.current.bottom };
      const { shift, lift: need } = resolveToolbarClash(natural, panel, (host?.left ?? 0) + 8, vh);
      if (shift) bar.style.setProperty('--agent-float-shift', `${shift}px`); else bar.style.removeProperty('--agent-float-shift');
      needLift = Math.max(needLift, need);
    }
    setLift(prev => (prev === needLift ? prev : needLift));
  }, [isFloating, open, floatSize.height]);
  useEffect(() => {
    avoidToolbar();
    if (!isFloating || !open) return;
    const frame = window.requestAnimationFrame(avoidToolbar);
    return () => window.cancelAnimationFrame(frame);
  });
  useEffect(() => () => {
    document.querySelectorAll<HTMLElement>('.workflow-workspace .workflow-zoombar').forEach(bar => bar.style.removeProperty('--agent-float-shift'));
  }, []);
  const startDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { x: event.clientX, y: event.clientY, right: placed.right, bottom: placed.bottom };
    setDragging(true);
    event.preventDefault();
  };
  const onGripKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const next = nudgeFloatingOffset(placed, event.key, event.shiftKey);
    if (!next) return;
    event.preventDefault();
    commitOffset(next);
  };
  /** 悬浮时拖顶栏的空白处也能移动（按钮、菜单、输入框除外）。 */
  const onHeaderPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (!isFloating) return;
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.agent-conversation__header, .agent-drawer-header')) return;
    if (target.closest('button, a, input, textarea, select, [role="menu"], [contenteditable="true"]')) return;
    startDrag(event);
  };
  const [asideOpen, setAsideOpen] = useState(false);
  const asidePanelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!asideOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setAsideOpen(false); };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && asidePanelRef.current?.parentElement?.contains(target)) return;
      setAsideOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown); };
  }, [asideOpen]);
  const [resizing, setResizing] = useState(false);
  const asideRef = useRef<HTMLElement>(null);
  const startRef = useRef({ x: 0, width });

  useEffect(() => {
    if (!resizing) return;
    const move = (event: PointerEvent) => {
      const raw = startRef.current.width + startRef.current.x - event.clientX;
      const next = clampDrawerWidth(raw, minWidth, maxWidth, availableDrawerWidth(asideRef.current, docked, flush ? 0 : outerGap));
      // 拖拽期间直接操作 DOM，避免每帧触发 Workflow 巨型画布重渲染；松手时一次性 commit
      const aside = asideRef.current;
      if (aside) {
        // 拖到最小宽度以下一段距离 → 进入“吸附收起”预览，松手后收成右上角图标（同 macOS 侧栏）
        if (raw < minWidth - SNAP_COLLAPSE_PX) aside.dataset.snap = 'collapse';
        else delete aside.dataset.snap;
        aside.style.setProperty('--drawer-width', `${next}px`);
        aside.style.width = `${next}px`;
      }
    };
    const stop = () => {
      setResizing(false);
      const aside = asideRef.current;
      if (aside?.dataset.snap === 'collapse') {
        delete aside.dataset.snap;
        onWidthChange(minWidth);
        onOpenChange(false);
        return;
      }
      const widthNow = asideRef.current ? parseFloat(asideRef.current.style.width) : Number.NaN;
      if (Number.isFinite(widthNow)) onWidthChange(clampDrawerWidth(widthNow, minWidth, maxWidth, availableDrawerWidth(asideRef.current, docked, flush ? 0 : outerGap)));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
  }, [docked, flush, maxWidth, minWidth, onOpenChange, onWidthChange, outerGap, resizing]);

  const chromeInline = Boolean(inlineChromeTabs?.includes(activeTab));
  const chrome: DrawerChrome | null = chromeInline && !page ? {
    tabs, activeTab, onTabChange, onCollapse: () => onOpenChange(false), zh,
    mode: isFloating ? 'floating' : 'docked',
    onModeChange,
    onGripPointerDown: isFloating ? startDrag : undefined,
    onGripKeyDown: isFloating ? onGripKeyDown : undefined,
  } : null;
  const safeWidth = Math.min(maxWidth, Math.max(minWidth, Number.isFinite(width) ? width : minWidth));
  const drawerStyle: React.CSSProperties = {
    ['--drawer-width' as string]: `${safeWidth}px`,
    ['--drawer-min-width' as string]: `${minWidth}px`,
    ['--drawer-max-width' as string]: `${maxWidth}px`,
    ['--drawer-outer-gap' as string]: `${flush ? 0 : outerGap}px`,
    // Keep collapsed content out of hit-testing/layout even before stylesheets
    // hydrate (tests, cold loads, embedded hosts). CSS owns sizing; this only
    // owns the binary visibility state.
    display: open ? undefined : 'none',
    pointerEvents: open ? 'auto' : 'none',
    ...(isFloating
      ? {
        position: 'fixed',
        right: shown.right,
        bottom: shown.bottom,
        width: floatSize.width,
        height: shownHeight,
        ['--drawer-width' as string]: `${floatSize.width}px`,
      }
      : docked
      ? {
        position: 'relative',
        alignSelf: 'stretch',
      }
      : {
        top: flush ? 0 : outerGap,
        right: flush ? 0 : outerGap,
        bottom: flush ? 0 : outerGap,
      }),
  };

  return (
    <>
      {/* No floating launcher: the canvas toolbar's Agent button opens this drawer. */}

      <aside
        ref={asideRef}
        className={page
          ? 'iris-chat-page theme-aware relative flex min-h-0 min-w-0 flex-1'
          : `isl-panel compact-right-panel theme-aware ${isFloating ? 'fixed' : docked ? 'relative' : 'absolute'} z-[78] flex min-h-0 flex-col overflow-hidden ${resizing || dragging ? 'is-resizing select-none' : 'transition-[transform,opacity] duration-200'} ${flush ? 'compact-right-panel--flush' : ''}`}
        data-open={open ? 'true' : 'false'}
        data-page={page ? 'true' : undefined}
        data-docked={docked && !isFloating ? 'true' : 'false'}
        data-floating={isFloating ? 'true' : undefined}
        data-dragging={dragging ? 'true' : undefined}
        aria-label={isFloating ? (zh ? 'Agent 悬浮窗口' : 'Agent floating window') : undefined}
        onPointerDown={onHeaderPointerDown}
        style={page ? { display: open ? undefined : 'none' } : drawerStyle}
      >
        {!page && !isFloating && <div
          role="separator"
          aria-orientation="vertical"
          className="absolute inset-y-0 left-0 z-[85] w-2 -translate-x-1/2 cursor-ew-resize"
          onPointerDown={event => {
            if (event.button !== 0) return;
            startRef.current = { x: event.clientX, width };
            setResizing(true);
            event.preventDefault();
          }}
        />}
        {!chromeInline && !page && (
        <div className={flush ? 'compact-right-panel__quicktabs compact-right-panel__quicktabs--icons' : 'flex shrink-0 items-center gap-1.5 border-b px-2 py-2'} style={{ borderColor: 'var(--isl-border)' }}>
          <div className={`isl-tabbar isl-tabbar--ac min-w-0 ${flush ? 'compact-right-panel__quicktabs-icons' : 'flex-1'}`}>
            {tabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                className={`isl-tab min-w-0 flex-1 justify-center gap-1.5 ${activeTab === tab.id ? 'isl-tab--active' : ''}`}
                onClick={() => onTabChange(tab.id)}
                aria-label={tab.label}
                title={tab.label}
              >
                {tab.icon || (tab.id === 'history' ? <History size={15} /> : tab.id === 'context' ? <SlidersHorizontal size={15} /> : <MessageSquare size={15} />)}
                <span className={flush ? 'compact-right-panel__quicktab-label' : 'truncate'}>{tab.label}</span>
              </button>
            ))}
          </div>
          <button type="button" className="isl-icon-btn isl-tabbar--ac-collapse h-8 w-8 shrink-0" onClick={() => onOpenChange(false)} title="收起右侧面板" aria-label="收起右侧面板">
            <PanelRightClose size={16} />
          </button>
        </div>
        )}
        {page && pageAside ? (
          <div className="iris-chat-page__dock" data-open={asideOpen ? 'true' : 'false'} data-tone={pageAsideTone}>
            {asideOpen && <div ref={asidePanelRef} className="iris-chat-page__aside craft-float" role="dialog" aria-label={pageAsideLabel} data-testid="chat-page-aside">{pageAside}</div>}
            {/* 2026-12-07（聊天空状态优化）：Hark 没有这一行字。这里只剩一枚安静的图标入口；「未接 AI 服务」只在右上角状态里说一次，
                这里不再重复（读屏和悬停提示仍带上状态）。接上引擎时角上一枚薄荷点。 */}
            <button
              type="button"
              className="iris-chat-page__dock-toggle"
              aria-expanded={asideOpen}
              aria-label={pageAsideStatus ? `${pageAsideLabel} · ${pageAsideStatus}` : pageAsideLabel}
              title={pageAsideStatus ? `${pageAsideLabel} · ${pageAsideStatus}` : pageAsideLabel}
              data-testid="chat-page-aside-toggle"
              onClick={() => setAsideOpen(value => !value)}
            >
              <Layers size={16} aria-hidden="true" />
              {pageAsideTone === 'on' ? <i className="iris-chat-page__dock-dot" aria-hidden="true" /> : null}
            </button>
          </div>
        ) : null}
        <div className={page ? 'iris-chat-page__main' : 'min-h-0 flex-1 overflow-hidden'}><DrawerChromeContext.Provider value={chrome}>{children}</DrawerChromeContext.Provider></div>
      </aside>
    </>
  );
};
