import { AlarmClock, Check, ChevronRight, Hash, Library, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Pin, PinOff, Plus, Search, SquarePen, Trash2, Undo2, User, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../../hooks/useAuth';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { listBrowserAgentSessions } from '../../services/browserAgentKernel';
import { requestUiConfirm } from '../../services/uiConfirm';
import { canvasLiveFor, useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import { cleanAgentSessionTitle, isAgentSessionUnread, useAgentSessionDirectoryStore, type AgentSessionDirectoryItem } from '../../stores/useAgentSessionDirectoryStore';
import { useStudioHubStore } from '../../stores/useStudioHubStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { AuthModal } from '../auth/AuthModal';
import { NaiwaAgent } from '../brand/NaiwaAgent';
import { naiwaStateForSessionRow, naiwaTintFor } from '../brand/naiwaAgentModel';
import { requestWorkflowAgentDrawer } from '../workflow/agentDrawerRequest';
import { agentSessionCardIndex, deriveSidebarSessionStatus, sidebarSessionStatusLabel, type SidebarSessionCardState, type SidebarSessionStatus } from '../workflow/agentSessionTrace';
import { canvasLabel, projectCanvases } from '../workflow/projectCanvases';
import { useWorkflowStore } from '../workflow/store';
import type { WorkflowProject } from '../workflow/types';
import { timelineRelativeTime } from '../workflow/timeline';
import { useProjectSidebarDock, useProjectSidebarOverlay } from './projectSidebarOverlay';
import { arrangeSidebarSessions, snoozeChoiceLabel, snoozeUntil, snoozeWakeLabel, type SnoozeChoice } from './sessionSidebarArrange';
import { useSessionSidebarPrefsStore, type SessionSidebarPref } from '../../stores/useSessionSidebarPrefsStore';
import '../../styles/projectSidebar.css';
import { brandLogoImg } from '../../utils/brandLogo';

export { PROJECT_SIDEBAR_STORAGE_KEY } from './projectSidebarOverlay';

/**
 * 会话行尾 14px 的状态列（Raycast taste P0-1，颜色用 Iris 自己的 token）：
 * 需要你 = 暖橙圆 + 三个小点 · 出错 = 珊瑚点 · 运行中 = 转动的虚线圈 · 有新结果 = 薄荷点 · 空闲 = 空位（保持对齐）。
 */
function SessionStatusMark({ status, language }: { status: SidebarSessionStatus; language: 'en' | 'zho' }) {
  const label = sidebarSessionStatusLabel(status, language);
  return (
    <span className={'project-sidebar__status'} data-status={status} data-testid={'project-session-status'} {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}>
      {status === 'approval' && <><i /><i /><i /></>}
    </span>
  );
}

/**
 * 项目内左侧栏（TapNow 式，Iris 皮肤；画布与聊天视图显示）：logo 返回首页 + 项目名 + 收起；
 * 新对话 / 搜索 / 素材库；「画布」分区列出本项目的全部画布（一个项目多张画布，components/workflow/projectCanvases.ts），
 * 每张画布下嵌套它自己的 Agent 会话（会话按画布 id 存）。当前画布的会话
 * （会话目录由 IrisAgentPanel 投影，见 stores/useAgentSessionDirectoryStore.ts），每条一个奶家人头像（按会话 id 稳定取家人与身份色，
 * 带 TapNow 侧栏的列表记号 listMark：在做 = 身份色弧、做完 / 空闲 = 灰下去）与行尾状态列；底部是用户。只调用现有动作，不碰画布内部。
 * 2026-12-20（Raycast taste 余项）：侧栏是「谁在做什么」的主位置之一（另一处是对话里的子 Agent 卡），原来的「总台」行
 * （它发的打开事件早已没有监听者，点了没反应）和团队行（与状态列重复）去掉；会话可以置顶、稍后处理、标为完成，
 * 「稍后处理 N ›」「已完成 N ›」收在列表底部，7 天没动的空闲会话也自动收进「已完成」，列表保持短。
 *
 * overlay：画布视图不常驻这个侧栏（不再有 48px 图标栏）；左上角 logo 菜单（components/studio/CanvasLogoMenu.tsx）
 * 的「项目侧栏 / 搜索」把它以展开的浮层打开，收起 = 关掉浮层（Esc、遮罩、收起按钮、打开画布或会话后都会关）。
 */
export function ProjectSidebar({ language, overlay = false }: { language: 'en' | 'zho'; overlay?: boolean }) {
  const zh = language === 'zho';
  const navigate = useNavigate();
  const narrowQuery = useMediaQuery('(max-width: 1023px)');
  const hideOverlay = useProjectSidebarOverlay(state => state.hide);
  const overlaySearch = useProjectSidebarOverlay(state => state.search);
  // 浮层与窄屏抽屉同一种形态：覆盖在内容上、下面一层遮罩，收起即关闭。
  const narrow = narrowQuery || overlay;
  const wideCollapsed = useProjectSidebarDock(state => state.wideCollapsed);
  const narrowOpen = useProjectSidebarDock(state => state.narrowOpen);
  const setWideCollapsed = useProjectSidebarDock(state => state.setWideCollapsed);
  const setNarrowOpen = useProjectSidebarDock(state => state.setNarrowOpen);
  const collapsed = overlay ? false : narrow ? !narrowOpen : wideCollapsed;
  const setCollapsed = (next: boolean) => {
    if (overlay) { if (next) hideOverlay(); return; }
    if (narrow) { setNarrowOpen(!next); return; }
    setWideCollapsed(next);
  };

  const projects = useWorkflowStore(state => state.projects);
  const activeProjectId = useWorkflowStore(state => state.activeProjectId);
  const setActiveProject = useWorkflowStore(state => state.setActiveProject);
  const createCanvas = useWorkflowStore(state => state.createCanvas);
  const renameCanvas = useWorkflowStore(state => state.renameCanvas);
  const deleteProjects = useWorkflowStore(state => state.deleteProjects);
  const project = projects.find(item => item.id === activeProjectId) || null;
  const canvases = useMemo(() => projectCanvases(projects, activeProjectId), [activeProjectId, projects]);
  const projectTitle = canvases[0]?.title || (zh ? '未命名项目' : 'Untitled project');
  const canvasView = useWorkspaceStore(state => state.canvasView);
  const setCanvasView = useWorkspaceStore(state => state.setCanvasView);
  const openHub = useStudioHubStore(state => state.openHub);
  const { user, isLoggedIn } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);

  const directory = useAgentSessionDirectoryStore();

  const canvasLive = useCanvasAgentStore(state => state.live);
  const drawerVisible = useCanvasAgentStore(state => state.drawerOpen);
  const cardSeen = useCanvasAgentStore(state => state.seen);
  const mainRun = useCanvasAgentStore(state => state.mainRun);
  // 每张画布：会话 id → 绑定它的会话卡此刻的实时状态（前台面板或画布后台运行时写进 live）。
  // 会话目录只有标题 / 时间；运行中 / 等你 / 新结果从 useCanvasAgentStore 按卡片 metadata.agentSession.sessionId 对上，不另存状态。
  const cardStatesByCanvas = useMemo(() => {
    const result = new Map<string, Map<string, SidebarSessionCardState[]>>();
    for (const canvas of canvases) {
      const index = agentSessionCardIndex(canvas.nodes);
      if (!index.size) continue;
      const lives = canvasLiveFor(canvasLive, canvas.id, new Set(canvas.nodes.map(node => node.id)));
      const bySession = new Map<string, SidebarSessionCardState[]>();
      index.forEach((cardIds, sessionId) => {
        const states = cardIds.flatMap(cardId => {
          const live = lives[cardId];
          if (!live) return [];
          return [{
            phase: live.phase,
            approvalPending: Boolean(live.approval),
            conflicts: live.trace?.conflicts || 0,
            ...(live.completedKey ? { completedKey: live.completedKey } : {}),
            ...(cardSeen[cardId] ? { seenKey: cardSeen[cardId] } : {}),
          }];
        });
        if (states.length) bySession.set(sessionId, states);
      });
      if (bySession.size) result.set(canvas.id, bySession);
    }
    return result;
  }, [canvases, canvasLive, cardSeen]);
  const sessionStatus = (canvasId: string, sessionId: string, input: { panelActive: boolean; directoryUnread: boolean }): SidebarSessionStatus => deriveSidebarSessionStatus({
    panelActive: input.panelActive,
    panelBusy: input.panelActive && directory.projectId === canvasId && directory.busy,
    ...(input.panelActive && mainRun && (!mainRun.projectId || mainRun.projectId === canvasId) ? { panelPhase: mainRun.phase } : {}),
    cards: cardStatesByCanvas.get(canvasId)?.get(sessionId) || [],
    directoryUnread: input.directoryUnread,
  });
  const sessions = useMemo(() => (directory.projectId === activeProjectId ? [...directory.sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : []), [activeProjectId, directory.projectId, directory.sessions]);
  // 正在看的会话（对话可见且是当前会话）随时算已读。
  const active = sessions.find(session => session.id === directory.activeId);
  useEffect(() => {
    if (drawerVisible && active) directory.markSeen(active.id, active.updatedAt);
  }, [active, directory, drawerVisible]);

  // 其他画布的会话目录：与内核 listSessions() 同一条读取路径，只读、只在画布列表变化时读一次。
  const [otherSessions, setOtherSessions] = useState<Record<string, AgentSessionDirectoryItem[]>>({});
  const canvasIdsKey = canvases.map(canvas => canvas.id).join('|');
  useEffect(() => {
    let cancelled = false;
    const others = canvases.filter(canvas => canvas.id !== activeProjectId);
    void Promise.all(others.map(async canvas => [canvas.id, await listBrowserAgentSessions(canvas.id).catch(() => [])] as const)).then(entries => {
      if (cancelled) return;
      setOtherSessions(Object.fromEntries(entries.map(([id, list]) => [id, list.map(item => ({ ...item, title: cleanAgentSessionTitle(item.title) })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))])));
    });
    return () => { cancelled = true; };
  }, [activeProjectId, canvasIdsKey]);

  const [searchOpen, setSearchOpen] = useState(overlay && overlaySearch);
  useEffect(() => {
    if (!overlay) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) hideOverlay(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [hideOverlay, overlay]);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const matches = (title: string) => !q || (title || '').toLowerCase().includes(q);

  const showConversation = () => {
    if (canvasView === 'spatial') requestWorkflowAgentDrawer();
  };
  const newConversation = () => {
    void directory.handlers?.create();
    showConversation();
    if (narrow) setCollapsed(true);
  };
  // 打开别的画布上的会话：先切画布，等面板为新画布投影出会话目录后再打开。
  const pendingOpen = useRef<{ projectId: string; sessionId: string } | null>(null);
  useEffect(() => {
    const pending = pendingOpen.current;
    if (!pending || directory.projectId !== pending.projectId || !directory.handlers) return;
    if (!directory.sessions.some(session => session.id === pending.sessionId)) return;
    pendingOpen.current = null;
    if (directory.activeId !== pending.sessionId) void directory.handlers.open(pending.sessionId);
  }, [directory.activeId, directory.handlers, directory.projectId, directory.sessions]);
  const openSession = (canvasId: string, id: string) => {
    if (canvasId !== activeProjectId) {
      pendingOpen.current = { projectId: canvasId, sessionId: id };
      setActiveProject(canvasId);
    } else {
      void directory.handlers?.open(id);
    }
    showConversation();
    if (narrow) setCollapsed(true);
  };
  const openCanvas = (canvasId: string) => {
    if (canvasId !== activeProjectId) setActiveProject(canvasId);
    setCanvasView('spatial');
    if (overlay) hideOverlay();
  };
  const newCanvas = () => {
    if (!activeProjectId) return;
    if (createCanvas(activeProjectId, zh ? `画布 ${canvases.length + 1}` : `Canvas ${canvases.length + 1}`)) setCanvasView('spatial');
  };
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const commitRename = () => {
    if (renamingId && renameDraft.trim()) renameCanvas(renamingId, renameDraft);
    setRenamingId(null);
  };
  const removeCanvas = async (canvas: WorkflowProject) => {
    const label = canvasLabel(canvas);
    const ok = await requestUiConfirm({
      title: zh ? `删除画布「${label}」？` : `Delete canvas “${label}”?`,
      body: zh ? '这张画布的节点和本地媒体会删除，项目里的其他画布不受影响。不能撤销。' : 'Its nodes and local media are removed; other canvases in this project stay. This cannot be undone.',
      confirmLabel: zh ? '删除' : 'Delete',
      cancelLabel: zh ? '取消' : 'Cancel',
      tone: 'danger',
      timeoutMs: 0,
    });
    if (ok) deleteProjects([canvas.id]);
  };

  // —— 会话列表：置顶 / 稍后处理 / 已完成（Raycast taste 余项）——
  const prefs = useSessionSidebarPrefsStore(state => state.prefs);
  const prefActions = useSessionSidebarPrefsStore.getState;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, []);
  const [folds, setFolds] = useState<Record<string, { snoozed?: boolean; done?: boolean }>>({});
  const toggleFold = (canvasId: string, lane: 'snoozed' | 'done') => setFolds(current => ({ ...current, [canvasId]: { ...current[canvasId], [lane]: !current[canvasId]?.[lane] } }));
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const menuRootRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (!menuFor) return;
    const onDown = (event: MouseEvent) => { if (!menuRootRef.current?.contains(event.target as Node)) setMenuFor(null); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setMenuFor(null); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [menuFor]);
  const SNOOZE_CHOICES: SnoozeChoice[] = ['hour', 'evening', 'tomorrow', 'activity'];

  const renderSessionRow = (canvas: WorkflowProject, session: AgentSessionDirectoryItem, status: SidebarSessionStatus, lane: 'main' | 'snoozed' | 'done', isCurrent: boolean) => {
    const isActive = isCurrent && session.id === directory.activeId;
    const pref: SessionSidebarPref | undefined = prefs[session.id];
    const pinned = pref?.pinnedAt !== undefined;
    const title = session.title || (zh ? '新对话' : 'New chat');
    const key = `${canvas.id}\u0000${session.id}`;
    const menuOpen = menuFor === key;
    const close = () => setMenuFor(null);
    const trailing = status !== 'idle' ? null : lane === 'snoozed' ? snoozeWakeLabel(pref, language, now) : timelineRelativeTime(session.updatedAt, zh ? 'zho' : 'en', now);
    return (
      <li key={session.id} className={'project-sidebar__session-item'} data-lane={lane} data-menu-open={menuOpen ? 'true' : undefined} ref={menuOpen ? menuRootRef : undefined}>
        <button
          type={'button'}
          className={'project-sidebar__session' + (isActive ? ' is-active' : '')}
          onClick={() => openSession(canvas.id, session.id)}
          title={session.title}
          aria-current={isActive ? 'true' : undefined}
          data-state={status !== 'idle' ? status : isActive ? 'active' : 'idle'}
          data-pinned={pinned ? 'true' : undefined}
          data-testid={'project-session'}
        >
          <span className={'project-sidebar__avatar'} aria-hidden={'true'}>
            <NaiwaAgent state={naiwaStateForSessionRow({ running: status === 'running', unread: status === 'unread' })} tint={naiwaTintFor(session.id)} size={'avatar'} listMark />
          </span>
          <span className={'project-sidebar__session-title'}>{title}</span>
          {pinned && <Pin size={10} className={'project-sidebar__pin'} aria-label={zh ? '已置顶' : 'Pinned'} />}
          {trailing && <span className={'project-sidebar__time'}>{trailing}</span>}
          <SessionStatusMark status={status} language={language} />
        </button>
        <button
          type={'button'}
          className={'project-sidebar__session-more'}
          aria-label={zh ? `更多操作：${title}` : `More actions: ${title}`}
          title={zh ? '置顶 / 稍后 / 完成' : 'Pin / snooze / done'}
          aria-haspopup={'menu'}
          aria-expanded={menuOpen}
          data-testid={'project-session-more'}
          onClick={() => setMenuFor(menuOpen ? null : key)}
        ><MoreHorizontal size={13} /></button>
        {menuOpen && (
          <div className={'project-sidebar__session-menu'} role={'menu'} aria-label={zh ? `${title} 的操作` : `Actions for ${title}`} data-testid={'project-session-menu'}>
            <button type={'button'} role={'menuitem'} onClick={() => { prefActions().pin(session.id, !pinned); close(); }}>{pinned ? <PinOff size={13} /> : <Pin size={13} />}<span>{pinned ? (zh ? '取消置顶' : 'Unpin') : (zh ? '置顶' : 'Pin to top')}</span></button>
            {lane === 'snoozed'
              ? <button type={'button'} role={'menuitem'} onClick={() => { prefActions().unsnooze(session.id); close(); }}><Undo2 size={13} /><span>{zh ? '取消稍后，放回列表' : 'Unsnooze'}</span></button>
              : <>
                <div className={'project-sidebar__session-menu-label'} role={'presentation'}>{zh ? '稍后处理' : 'Snooze'}</div>
                {SNOOZE_CHOICES.map(choice => (
                  <button key={choice} type={'button'} role={'menuitem'} data-snooze={choice} onClick={() => { prefActions().snooze(session.id, { until: snoozeUntil(choice, Date.now()), updatedAt: session.updatedAt }); close(); }}><AlarmClock size={13} /><span>{snoozeChoiceLabel(choice, language)}</span></button>
                ))}
              </>}
            <div className={'project-sidebar__session-menu-sep'} role={'separator'} />
            {lane === 'done'
              ? <button type={'button'} role={'menuitem'} onClick={() => { prefActions().reopen(session.id); close(); }}><Undo2 size={13} /><span>{zh ? '移回列表' : 'Move back'}</span></button>
              : <button type={'button'} role={'menuitem'} onClick={() => { prefActions().markDone(session.id, session.updatedAt); close(); }}><Check size={13} /><span>{zh ? '标为完成' : 'Mark as done'}</span></button>}
          </div>
        )}
      </li>
    );
  };

  const renderSessionList = (canvas: WorkflowProject, label: string, list: AgentSessionDirectoryItem[], isCurrent: boolean) => {
    // 当前画布：面板状态 + 目录未读；别的画布：没有面板，也没有目录未读，只看这张画布上会话卡（后台运行时）的实时状态。
    const statusOf = (session: AgentSessionDirectoryItem): SidebarSessionStatus => {
      if (!isCurrent) return sessionStatus(canvas.id, session.id, { panelActive: false, directoryUnread: false });
      const isActive = session.id === directory.activeId;
      const directoryUnread = !isActive || !drawerVisible ? isAgentSessionUnread(session, directory.seenAt) : false;
      return sessionStatus(canvas.id, session.id, { panelActive: isActive, directoryUnread });
    };
    const statuses = new Map(list.map(session => [session.id, statusOf(session)]));
    // 搜索时全部摊开（找得到稍后 / 已完成里的会话）。
    const arranged = q
      ? { pinned: [], active: list, snoozed: [], done: [] }
      : arrangeSidebarSessions({ sessions: list, prefs, statusOf: session => statuses.get(session.id) || 'idle', activeId: isCurrent ? directory.activeId : undefined, now });
    const fold = folds[canvas.id] || {};
    const lanes: Array<{ lane: 'snoozed' | 'done'; rows: AgentSessionDirectoryItem[]; text: string }> = [
      { lane: 'snoozed', rows: arranged.snoozed, text: zh ? `稍后处理 ${arranged.snoozed.length}` : `Snoozed ${arranged.snoozed.length}` },
      { lane: 'done', rows: arranged.done, text: zh ? `已完成 ${arranged.done.length}` : `Done ${arranged.done.length}` },
    ];
    return (
      <ul className={'project-sidebar__sessions'} aria-label={zh ? `${label} 的 Agent 会话` : `Agent sessions in ${label}`}>
        {[...arranged.pinned, ...arranged.active].map(session => renderSessionRow(canvas, session, statuses.get(session.id) || 'idle', 'main', isCurrent))}
        {lanes.filter(item => item.rows.length > 0).map(item => (
          <li key={item.lane} className={'project-sidebar__fold'} data-lane={item.lane}>
            <button type={'button'} className={'project-sidebar__fold-toggle'} aria-expanded={Boolean(fold[item.lane])} data-testid={`project-sidebar-${item.lane}-toggle`} onClick={() => toggleFold(canvas.id, item.lane)}>
              <span>{item.text}</span><ChevronRight size={12} aria-hidden={'true'} />
            </button>
            {fold[item.lane] && <ul className={'project-sidebar__sessions project-sidebar__fold-list'}>{item.rows.map(session => renderSessionRow(canvas, session, statuses.get(session.id) || 'idle', item.lane, isCurrent))}</ul>}
          </li>
        ))}
      </ul>
    );
  };

  const userLabel = isLoggedIn ? (user?.username || (zh ? '已登录' : 'Signed in')) : (zh ? '登录' : 'Sign in');

  // 聊天视图（非浮层）收起 = 整个不见（不留图标栏）；开关和 Home 在顶栏左上角（StudioTopMenu）。
  if (!overlay && collapsed) return null;

  return (
    <>
      {narrow && !collapsed && <button type={'button'} className={'project-sidebar__scrim'} aria-label={zh ? '收起侧栏' : 'Collapse sidebar'} onClick={() => setCollapsed(true)} />}
      <aside className={'project-sidebar'} data-overlay={overlay ? 'true' : undefined} data-collapsed={collapsed ? 'true' : 'false'} data-narrow={narrow ? 'true' : 'false'} aria-label={zh ? '项目侧栏' : 'Project sidebar'} data-testid={'project-sidebar'}>
        {overlay && <div className={'project-sidebar__head'}>
          <button type={'button'} className={'project-sidebar__logo'} aria-label={zh ? '返回首页' : 'Back to home'} title={zh ? '返回首页' : 'Back to home'} onClick={() => navigate('/home')}>
            <img {...brandLogoImg(26)} />
          </button>
          {!collapsed && <strong className={'project-sidebar__project'} title={projectTitle}>{projectTitle}</strong>}
          <button type={'button'} className={'project-sidebar__icon'} aria-label={collapsed ? (zh ? '展开侧栏' : 'Expand sidebar') : (zh ? '收起侧栏' : 'Collapse sidebar')} title={collapsed ? (zh ? '展开侧栏' : 'Expand sidebar') : (zh ? '收起侧栏' : 'Collapse sidebar')} onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>}

        <nav className={'project-sidebar__nav'}>
          <button type={'button'} className={'project-sidebar__item'} onClick={newConversation} disabled={!directory.handlers} title={zh ? '新对话' : 'New chat'}><SquarePen size={14} /><span>{zh ? '新对话' : 'New chat'}</span></button>
          <button type={'button'} className={'project-sidebar__item' + (searchOpen ? ' is-active' : '')} aria-expanded={searchOpen} title={zh ? '搜索' : 'Search'} onClick={() => { if (collapsed) { setCollapsed(false); setSearchOpen(true); return; } setSearchOpen(open => !open); if (searchOpen) setQuery(''); }}><Search size={14} /><span>{zh ? '搜索' : 'Search'}</span></button>
          <button type={'button'} className={'project-sidebar__item'} title={zh ? '素材库' : 'Library'} onClick={() => { openHub('library'); if (overlay) hideOverlay(); }}><Library size={14} /><span>{zh ? '素材库' : 'Library'}</span></button>
        </nav>
        {searchOpen && !collapsed && (
          <label className={'project-sidebar__search'}>
            <Search size={12} aria-hidden={'true'} />
            <input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder={zh ? '搜索对话' : 'Search chats'} aria-label={zh ? '搜索对话' : 'Search chats'} onKeyDown={event => { if (event.key === 'Escape') { setQuery(''); setSearchOpen(false); } }} />
            {query && <button type={'button'} className={'project-sidebar__icon'} aria-label={zh ? '清空' : 'Clear'} onClick={() => setQuery('')}><X size={12} /></button>}
          </label>
        )}

        <div className={'project-sidebar__section'}>
          <span>{zh ? '画布' : 'Canvas'}</span>
          <button type={'button'} className={'project-sidebar__icon'} aria-label={zh ? '新建画布' : 'New canvas'} title={zh ? '新建画布' : 'New canvas'} onClick={newCanvas}><Plus size={13} /></button>
        </div>
        <ul className={'project-sidebar__tree'} data-testid={'project-canvases'}>
          {canvases.map(canvas => {
            const isCurrent = canvas.id === activeProjectId;
            const label = canvasLabel(canvas) || (zh ? '未命名画布' : 'Untitled canvas');
            const list = isCurrent
              ? (directory.projectId === canvas.id ? [...directory.sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : [])
              : otherSessions[canvas.id] || [];
            const visible = q ? list.filter(session => matches(session.title)) : list;
            if (q && !matches(label) && !visible.length) return null;
            return (
              <li key={canvas.id} data-testid={'project-canvas'} data-canvas-id={canvas.id}>
                {renamingId === canvas.id && !collapsed ? (
                  <input
                    autoFocus
                    className={'project-sidebar__rename'}
                    value={renameDraft}
                    aria-label={zh ? '画布名称' : 'Canvas name'}
                    onChange={event => setRenameDraft(event.target.value)}
                    onBlur={commitRename}
                    onKeyDown={event => { if (event.key === 'Enter') commitRename(); if (event.key === 'Escape') setRenamingId(null); }}
                  />
                ) : (
                  <div className={'project-sidebar__canvas-row'}>
                    <button
                      type={'button'}
                      className={'project-sidebar__item project-sidebar__canvas' + (isCurrent && canvasView === 'spatial' ? ' is-current' : '') + (isCurrent ? ' is-open' : '')}
                      aria-current={isCurrent ? 'page' : undefined}
                      title={label}
                      onClick={() => openCanvas(canvas.id)}
                      onDoubleClick={() => { setRenameDraft(label); setRenamingId(canvas.id); }}
                    >
                      <Hash size={14} /><span>{label}</span>
                    </button>
                    {!collapsed && (
                      <span className={'project-sidebar__canvas-actions'}>
                        <button type={'button'} className={'project-sidebar__icon'} aria-label={zh ? `重命名画布 ${label}` : `Rename canvas ${label}`} title={zh ? '重命名' : 'Rename'} onClick={() => { setRenameDraft(label); setRenamingId(canvas.id); }}><Pencil size={12} /></button>
                        {canvases.length > 1 && <button type={'button'} className={'project-sidebar__icon'} aria-label={zh ? `删除画布 ${label}` : `Delete canvas ${label}`} title={zh ? '删除画布' : 'Delete canvas'} onClick={() => void removeCanvas(canvas)}><Trash2 size={12} /></button>}
                      </span>
                    )}
                  </div>
                )}
                {!collapsed && (isCurrent || visible.length > 0) && renderSessionList(canvas, label, visible, isCurrent)}
              </li>
            );
          })}
          {!collapsed && project && q && !canvases.some(canvas => matches(canvasLabel(canvas))) && !directory.sessions.some(session => matches(session.title)) && !Object.values(otherSessions).some(list => list.some(session => matches(session.title))) && <li className={'project-sidebar__empty'}>{zh ? '没有匹配的画布或对话' : 'No matching canvases or chats'}</li>}
        </ul>

        <button type={'button'} className={'project-sidebar__item project-sidebar__user'} onClick={() => setAuthOpen(true)} title={userLabel}>
          <span className={'project-sidebar__user-avatar'} aria-hidden={'true'}>{isLoggedIn && user?.username ? user.username.slice(0, 1).toUpperCase() : <User size={12} />}</span>
          <span>{userLabel}</span>
        </button>
      </aside>
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  );
}
