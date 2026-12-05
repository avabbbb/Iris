import { Hash, Library, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Radio, Search, SquarePen, Trash2, User, X } from 'lucide-react';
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
import { NaiwaTeam } from '../brand/NaiwaTeam';
import { naiwaTeamLeader, naiwaTeamMembersFromCanvasLive } from '../brand/naiwaTeamModel';
import { naiwaStateForSessionRow, naiwaTintFor } from '../brand/naiwaAgentModel';
import { requestWorkflowAgentDrawer } from '../workflow/agentDrawerRequest';
import { requestCanvasCoordinatorDesk } from '../workflow/CanvasAgentCoordinatorBar';
import { canvasLabel, projectCanvases } from '../workflow/projectCanvases';
import { useWorkflowStore } from '../workflow/store';
import type { WorkflowProject } from '../workflow/types';
import { timelineRelativeTime } from '../workflow/timeline';
import { useProjectSidebarDock, useProjectSidebarOverlay } from './projectSidebarOverlay';
import '../../styles/projectSidebar.css';
import { brandLogoImg } from '../../utils/brandLogo';

export { PROJECT_SIDEBAR_STORAGE_KEY } from './projectSidebarOverlay';

/**
 * 项目内左侧栏（TapNow 式，Iris 皮肤；画布与聊天视图显示）：logo 返回首页 + 项目名 + 收起；
 * 新对话 / 搜索 / 素材库；「画布」分区列出本项目的全部画布（一个项目多张画布，components/workflow/projectCanvases.ts），
 * 每张画布下嵌套它自己的 Agent 会话（会话按画布 id 存）。当前画布的会话
 * （会话目录由 IrisAgentPanel 投影，见 stores/useAgentSessionDirectoryStore.ts），每条一个奶家人头像（按会话 id 稳定取家人与身份色，
 * 带 TapNow 侧栏的列表记号 listMark：在做 = 身份色弧、做完 / 空闲 = 灰下去）与未读点；画布上有 Agent 会话卡在活动时，
 * 「总台」下面多一行团队（NaiwaTeam compact：领队奶蛙 + 活动中的家人 +「2 在做 · 1 等你」）；底部是用户。只调用现有动作，不碰画布内部。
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

  // 画布上活动中的 Agent 会话卡 = 领队奶蛙带着的家人（只读 useCanvasAgentStore.live，不另存状态）。

  const canvasLive = useCanvasAgentStore(state => state.live);

  // 只看当前画布上的卡片：live 按卡片 id 存，别的画布的 Agent 不进这张画布的团队行。
  const teamMembers = useMemo(() => naiwaTeamMembersFromCanvasLive(canvasLiveFor(canvasLive, activeProjectId, new Set((project?.nodes || []).map(node => node.id))), language), [canvasLive, language, activeProjectId, project?.nodes]);
  const drawerVisible = useCanvasAgentStore(state => state.drawerOpen);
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
                {!collapsed && isCurrent && (
                  <ul className={'project-sidebar__sessions'} aria-label={zh ? `${label} 的 Agent 会话` : `Agent sessions in ${label}`}>
                    <li>
                      <button
                        type={'button'}
                        className={'project-sidebar__session'}
                        data-testid={'project-sidebar-coordinator'}
                        title={zh ? '打开总台：查看并行会话与派发任务' : 'Open Coordinator Desk'}
                        onClick={() => {
                          setCanvasView('spatial');
                          requestCanvasCoordinatorDesk();
                          if (overlay) hideOverlay();
                        }}
                      >
                        <Radio size={13} aria-hidden={'true'} />
                        <span className={'project-sidebar__session-title'}>{zh ? '总台' : 'Coordinator'}</span>
                      </button>
                    </li>
                    {teamMembers.length > 0 && (
                      <li className={'project-sidebar__team'} data-testid={'project-sidebar-team'}>
                        <NaiwaTeam variant={'compact'} leader={naiwaTeamLeader(directory.busy ? 'working' : 'idle', language)} members={teamMembers} language={language} />
                      </li>
                    )}
                    {visible.map(session => {
                      const isActive = isCurrent && session.id === directory.activeId;
                      const running = isActive && directory.busy;
                      const unread = isCurrent && (!isActive || !drawerVisible) ? isAgentSessionUnread(session, directory.seenAt) : false;
                      return (
                        <li key={session.id}>
                          <button
                            type={'button'}
                            className={'project-sidebar__session' + (isActive ? ' is-active' : '')}
                            onClick={() => openSession(canvas.id, session.id)}
                            title={session.title}
                            aria-current={isActive ? 'true' : undefined}
                            data-state={running ? 'running' : unread ? 'unread' : isActive ? 'active' : 'idle'}
                            data-testid={'project-session'}
                          >
                            <span className={'project-sidebar__avatar'} aria-hidden={'true'}>
                              <NaiwaAgent state={naiwaStateForSessionRow({ running, unread })} tint={naiwaTintFor(session.id)} size={'avatar'} listMark />
                            </span>
                            <span className={'project-sidebar__session-title'}>{session.title || (zh ? '新对话' : 'New chat')}</span>
                            {running && <span className={'project-sidebar__marker'} aria-hidden={'true'} />}
                            {unread
                              ? <span className={'project-sidebar__unread project-sidebar__badge'} role={'status'} aria-label={zh ? '有新回复' : 'New reply'}>{zh ? '新' : 'New'}</span>
                              : <span className={'project-sidebar__time'}>{running ? (zh ? '进行中' : 'Running') : timelineRelativeTime(session.updatedAt, zh ? 'zho' : 'en')}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {!collapsed && !isCurrent && visible.length > 0 && (
                  <ul className={'project-sidebar__sessions'} aria-label={zh ? `${label} 的 Agent 会话` : `Agent sessions in ${label}`}>
                    {visible.map(session => {
                      return (
                        <li key={session.id}>
                          <button
                            type={'button'}
                            className={'project-sidebar__session'}
                            onClick={() => openSession(canvas.id, session.id)}
                            title={session.title}
                            data-state={'idle'}
                            data-testid={'project-session'}
                          >
                            <span className={'project-sidebar__avatar'} aria-hidden={'true'}>
                              <NaiwaAgent state={'idle'} tint={naiwaTintFor(session.id)} size={'avatar'} listMark />
                            </span>
                            <span className={'project-sidebar__session-title'}>{session.title || (zh ? '新对话' : 'New chat')}</span>
                            <span className={'project-sidebar__time'}>{timelineRelativeTime(session.updatedAt, zh ? 'zho' : 'en')}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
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
