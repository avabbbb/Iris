// 画布视图左上角的 logo 菜单（2026-12-01 用户决定）：画布上不再常驻项目侧栏的 48px 图标栏，
// 它的每个动作从这里渐进展开——返回项目首页、项目侧栏、新对话、搜索、素材库、本项目画布（切换）、新建画布、账户。
// 触发器是圆角矩形（--isl-r-sm，不是胶囊）；菜单复用首页的飞出动效（components/home/FlyingMenu.tsx）。
// 键盘与 ARIA 按 WAI-ARIA menu button：Enter / 空格 / ↓ 打开并聚焦第一项，↑ 打开并聚焦最后一项；
// 菜单内 ↑/↓/Home/End/首字母；Esc、Tab、点外面都关闭，焦点回到 logo。减弱动效：不飞、不迸像素，直接开合。
import { Hash, House, Library, PanelLeftOpen, Plus, Search, SquarePen, User } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../../hooks/useAuth';
import { useMenuKeyboard } from '../../hooks/useListboxKeyboard';
import { useAgentSessionDirectoryStore } from '../../stores/useAgentSessionDirectoryStore';
import { useStudioHubStore } from '../../stores/useStudioHubStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { AuthModal } from '../auth/AuthModal';
import { PixelScatter, useFlyingMenu } from '../home/FlyingMenu';
import { useProjectSidebarOverlay } from '../project/projectSidebarOverlay';
import { requestWorkflowAgentDrawer } from '../workflow/agentDrawerRequest';
import { canvasLabel, projectCanvases } from '../workflow/projectCanvases';
import { useWorkflowStore } from '../workflow/store';
import '../../styles/projectHome.css';
import '../../styles/canvasLogoMenu.css';
import { brandLogoImg } from '../../utils/brandLogo';

/** 原图标栏（自上而下）每一项在 logo 菜单里的 key；守卫测试按它逐项核对没有功能丢失。 */
export const CANVAS_LOGO_MENU_RAIL_ACTIONS = ['home', 'sidebar', 'new-chat', 'search', 'library', 'new-canvas', 'canvases', 'account'] as const;

interface Entry {
  key: string;
  icon: ReactNode;
  label: string;
  /** 现有快捷键（原图标栏的动作目前都没有快捷键；有了就在这里写，菜单右侧显示）。 */
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

export function CanvasLogoMenu({ language }: { language: 'en' | 'zho' }) {
  const zh = language === 'zho';
  const navigate = useNavigate();
  const menu = useFlyingMenu();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const focusLast = useRef(false);
  const [authOpen, setAuthOpen] = useState(false);
  const { user, isLoggedIn } = useAuth();

  const projects = useWorkflowStore(state => state.projects);
  const activeProjectId = useWorkflowStore(state => state.activeProjectId);
  const setActiveProject = useWorkflowStore(state => state.setActiveProject);
  const createCanvas = useWorkflowStore(state => state.createCanvas);
  const canvases = useMemo(() => projectCanvases(projects, activeProjectId), [activeProjectId, projects]);
  const setCanvasView = useWorkspaceStore(state => state.setCanvasView);
  const openHub = useStudioHubStore(state => state.openHub);
  const handlers = useAgentSessionDirectoryStore(state => state.handlers);
  const showSidebar = useProjectSidebarOverlay(state => state.show);

  const close = (refocus = true) => {
    menu.close();
    if (refocus) triggerRef.current?.focus({ preventScroll: true });
  };
  // 菜单按钮模式：打开后焦点落在第一项（↑ 打开时落在最后一项），而不是当前画布那一项。
  const keys = useMenuKeyboard({ open: menu.isOpen, onClose: () => close(true), autoFocus: false });
  const focusEdge = (last: boolean) => {
    const items = keys.ref.current ? Array.from(keys.ref.current.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])')) : [];
    items[last ? items.length - 1 : 0]?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!menu.isOpen) return;
    focusEdge(focusLast.current);
    focusLast.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu.isOpen]);
  useEffect(() => {
    if (!menu.isOpen) return;
    const onDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      close(false);
      // 点外面关闭：点到的不是可聚焦元素时，焦点回到 logo。
      window.requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body || rootRef.current?.contains(active)) triggerRef.current?.focus({ preventScroll: true });
      });
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); close(true); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu.isOpen]);

  const pick = (run: () => void) => () => { close(true); run(); };
  const userLabel = isLoggedIn ? (user?.username || (zh ? '已登录' : 'Signed in')) : (zh ? '登录' : 'Sign in');
  const top: Entry[] = [
    { key: 'home', icon: <House size={14} />, label: zh ? '返回项目首页' : 'Back to projects', run: () => navigate('/home') },
    { key: 'sidebar', icon: <PanelLeftOpen size={14} />, label: zh ? '打开项目侧栏' : 'Open project sidebar', run: () => showSidebar() },
    { key: 'new-chat', icon: <SquarePen size={14} />, label: zh ? '新对话' : 'New chat', disabled: !handlers, run: () => { void handlers?.create(); requestWorkflowAgentDrawer(); } },
    { key: 'search', icon: <Search size={14} />, label: zh ? '搜索画布与对话' : 'Search canvases & chats', run: () => showSidebar({ search: true }) },
    { key: 'library', icon: <Library size={14} />, label: zh ? '素材库' : 'Library', run: () => openHub('library') },
  ];
  const newCanvas: Entry = {
    key: 'new-canvas',
    icon: <Plus size={14} />,
    label: zh ? '新建画布' : 'New canvas',
    disabled: !activeProjectId,
    run: () => { if (activeProjectId && createCanvas(activeProjectId, zh ? `画布 ${canvases.length + 1}` : `Canvas ${canvases.length + 1}`)) setCanvasView('spatial'); },
  };
  const account: Entry = { key: 'account', icon: <User size={14} />, label: zh ? `账户 · ${userLabel}` : `Account · ${userLabel}`, run: () => setAuthOpen(true) };

  let index = 0;
  const item = (entry: Entry) => (
    <button
      key={entry.key}
      type={'button'}
      role={'menuitem'}
      disabled={entry.disabled}
      tabIndex={-1}
      className={'isl-opt iris-flymenu__item canvas-logo-menu__item'}
      style={{ '--i': index++ } as CSSProperties}
      data-action={entry.key}
      onClick={pick(entry.run)}
    >
      {entry.icon}
      <span className={'canvas-logo-menu__label'}>{entry.label}</span>
      {entry.shortcut && <kbd className={'canvas-logo-menu__kbd'}>{entry.shortcut}</kbd>}
    </button>
  );

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      focusLast.current = event.key === 'ArrowUp';
      if (menu.isOpen) focusEdge(event.key === 'ArrowUp');
      else menu.open();
    }
  };
  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') { close(false); return; }
    keys.onKeyDown(event);
  };

  return (
    <div ref={rootRef} className={'canvas-logo-menu'} data-testid={'canvas-logo-menu'}>
      <button
        ref={triggerRef}
        type={'button'}
        id={'canvas-logo-menu-trigger'}
        className={'canvas-logo-menu__trigger iris-flymenu__trigger'}
        aria-haspopup={'menu'}
        aria-expanded={menu.isOpen}
        aria-controls={menu.mounted ? 'canvas-logo-menu-list' : undefined}
        aria-label={zh ? 'Iris 菜单' : 'Iris menu'}
        title={zh ? 'Iris 菜单' : 'Iris menu'}
        onClick={menu.toggle}
        onKeyDown={onTriggerKeyDown}
        data-testid={'canvas-logo-trigger'}
      >
        <img {...brandLogoImg(28)} className={'canvas-logo-menu__img'} />
        <span className={'canvas-logo-menu__word'}>Iris</span>
        <PixelScatter burst={menu.burst} />
      </button>
      {menu.mounted && (
        <div
          ref={keys.ref}
          id={'canvas-logo-menu-list'}
          role={'menu'}
          aria-labelledby={'canvas-logo-menu-trigger'}
          className={'isl-pop iris-flymenu canvas-logo-menu__list' + (menu.state === 'closing' ? ' is-closing' : '')}
          data-state={menu.state}
          aria-hidden={menu.state === 'closing' ? 'true' : undefined}
          onKeyDown={onMenuKeyDown}
          data-testid={'canvas-logo-menu-list'}
        >
          {top.map(item)}
          <div role={'separator'} className={'canvas-logo-menu__sep'} />
          <div role={'group'} aria-label={zh ? '本项目的画布' : 'Canvases in this project'} data-action={'canvases'}>
            <div className={'canvas-logo-menu__heading'} aria-hidden={'true'}>{zh ? '画布' : 'Canvases'}</div>
            {canvases.map(canvas => {
              const current = canvas.id === activeProjectId;
              const label = canvasLabel(canvas) || (zh ? '未命名画布' : 'Untitled canvas');
              return (
                <button
                  key={canvas.id}
                  type={'button'}
                  role={'menuitemradio'}
                  aria-checked={current}
                  tabIndex={-1}
                  className={'isl-opt iris-flymenu__item canvas-logo-menu__item canvas-logo-menu__canvas' + (current ? ' is-current' : '')}
                  style={{ '--i': index++ } as CSSProperties}
                  title={label}
                  onClick={pick(() => { if (!current) setActiveProject(canvas.id); setCanvasView('spatial'); })}
                >
                  <Hash size={14} />
                  <span className={'canvas-logo-menu__label'}>{label}</span>
                </button>
              );
            })}
            {item(newCanvas)}
          </div>
          <div role={'separator'} className={'canvas-logo-menu__sep'} />
          {item(account)}
        </div>
      )}
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </div>
  );
}
