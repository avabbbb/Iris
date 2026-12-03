import { History, MessageSquare, PanelRightClose, SlidersHorizontal } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { DrawerChromeContext, type StudioDrawerTab } from './drawerChrome';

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
  children,
}) => {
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
  const chrome = chromeInline && !page ? { tabs, activeTab, onTabChange, onCollapse: () => onOpenChange(false) } : null;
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
    ...(docked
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
          : `isl-panel compact-right-panel theme-aware ${docked ? 'relative' : 'absolute'} z-[78] flex min-h-0 flex-col overflow-hidden ${resizing ? 'is-resizing select-none' : 'transition-[transform,opacity] duration-200'} ${flush ? 'compact-right-panel--flush' : ''}`}
        data-open={open ? 'true' : 'false'}
        data-page={page ? 'true' : undefined}
        data-docked={docked ? 'true' : 'false'}
        style={page ? { display: open ? undefined : 'none' } : drawerStyle}
      >
        {!page && <div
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
            <button
              type="button"
              className="iris-chat-page__dock-toggle"
              aria-expanded={asideOpen}
              title={pageAsideLabel}
              data-testid="chat-page-aside-toggle"
              onClick={() => setAsideOpen(value => !value)}
            >
              <i className="iris-chat-page__dock-dot" aria-hidden="true" />
              <span>{pageAsideStatus ? `${pageAsideStatus} · ${pageAsideLabel}` : pageAsideLabel}</span>
            </button>
          </div>
        ) : null}
        <div className={page ? 'iris-chat-page__main' : 'min-h-0 flex-1 overflow-hidden'}><DrawerChromeContext.Provider value={chrome}>{children}</DrawerChromeContext.Provider></div>
      </aside>
    </>
  );
};
