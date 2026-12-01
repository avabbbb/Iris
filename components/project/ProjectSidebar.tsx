import { Hash, Library, PanelLeftClose, PanelLeftOpen, Plus, Search, SquarePen, User, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../../hooks/useAuth';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import { agentSessionRingToken, isAgentSessionUnread, useAgentSessionDirectoryStore } from '../../stores/useAgentSessionDirectoryStore';
import { useStudioHubStore } from '../../stores/useStudioHubStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { AuthModal } from '../auth/AuthModal';
import { NaiwaThinking } from '../brand/NaiwaThinking';
import { requestWorkflowAgentDrawer } from '../workflow/agentDrawerRequest';
import { useWorkflowStore } from '../workflow/store';
import { timelineRelativeTime } from '../workflow/timeline';
import '../../styles/projectSidebar.css';

export const PROJECT_SIDEBAR_STORAGE_KEY = 'iris.projectSidebar.collapsed.v1';

function readCollapsed(): boolean {
  try { return localStorage.getItem(PROJECT_SIDEBAR_STORAGE_KEY) === 'true'; } catch { return false; }
}

/**
 * 项目内左侧栏（TapNow 式，Iris 皮肤；画布与聊天视图显示）：logo 返回首页 + 项目名 + 收起；
 * 新对话 / 搜索 / 素材库；「画布」分区列出本项目的画布（Iris 一个项目一张画布），其下嵌套这张画布的 Agent 会话
 * （会话目录由 IrisAgentPanel 投影，见 stores/useAgentSessionDirectoryStore.ts），每条一个奶蛙头像（按会话着色的外环）
 * 与未读点；底部是用户。只调用现有动作，不碰画布内部。
 */
export function ProjectSidebar({ language }: { language: 'en' | 'zho' }) {
  const zh = language === 'zho';
  const navigate = useNavigate();
  const narrow = useMediaQuery('(max-width: 1023px)');
  const [wideCollapsed, setWideCollapsed] = useState(readCollapsed);
  const [narrowOpen, setNarrowOpen] = useState(false);
  const collapsed = narrow ? !narrowOpen : wideCollapsed;
  const setCollapsed = (next: boolean) => {
    if (narrow) { setNarrowOpen(!next); return; }
    setWideCollapsed(next);
    try { localStorage.setItem(PROJECT_SIDEBAR_STORAGE_KEY, String(next)); } catch { /* storage may be unavailable */ }
  };

  const projects = useWorkflowStore(state => state.projects);
  const activeProjectId = useWorkflowStore(state => state.activeProjectId);
  const createProject = useWorkflowStore(state => state.createProject);
  const project = projects.find(item => item.id === activeProjectId) || null;
  const canvasView = useWorkspaceStore(state => state.canvasView);
  const setCanvasView = useWorkspaceStore(state => state.setCanvasView);
  const openHub = useStudioHubStore(state => state.openHub);
  const { user, isLoggedIn } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);

  const directory = useAgentSessionDirectoryStore();
  const drawerVisible = useCanvasAgentStore(state => state.drawerOpen);
  const sessions = useMemo(() => (directory.projectId === activeProjectId ? [...directory.sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : []), [activeProjectId, directory.projectId, directory.sessions]);
  // 正在看的会话（对话可见且是当前会话）随时算已读。
  const active = sessions.find(session => session.id === directory.activeId);
  useEffect(() => {
    if (drawerVisible && active) directory.markSeen(active.id, active.updatedAt);
  }, [active, directory, drawerVisible]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const visibleSessions = q ? sessions.filter(session => (session.title || '').toLowerCase().includes(q)) : sessions;
  const canvasTitle = project?.title || (zh ? '未命名画布' : 'Untitled canvas');
  const canvasMatches = !q || canvasTitle.toLowerCase().includes(q);

  const showConversation = () => {
    if (canvasView === 'spatial') requestWorkflowAgentDrawer();
  };
  const newConversation = () => {
    void directory.handlers?.create();
    showConversation();
    if (narrow) setNarrowOpen(false);
  };
  const openSession = (id: string) => {
    void directory.handlers?.open(id);
    showConversation();
    if (narrow) setNarrowOpen(false);
  };
  const newCanvas = () => {
    createProject(zh ? '未命名工作流' : 'Untitled workflow');
    setCanvasView('spatial');
  };
  const userLabel = isLoggedIn ? (user?.username || (zh ? '已登录' : 'Signed in')) : (zh ? '登录' : 'Sign in');

  return (
    <>
      {narrow && !collapsed && <button type={'button'} className={'project-sidebar__scrim'} aria-label={zh ? '收起侧栏' : 'Collapse sidebar'} onClick={() => setCollapsed(true)} />}
      <aside className={'project-sidebar'} data-collapsed={collapsed ? 'true' : 'false'} data-narrow={narrow ? 'true' : 'false'} aria-label={zh ? '项目侧栏' : 'Project sidebar'} data-testid={'project-sidebar'}>
        <div className={'project-sidebar__head'}>
          <button type={'button'} className={'project-sidebar__logo'} aria-label={zh ? '返回首页' : 'Back to home'} title={zh ? '返回首页' : 'Back to home'} onClick={() => navigate('/home')}>
            <img src={import.meta.env.BASE_URL + 'favicon.png'} alt={''} />
          </button>
          {!collapsed && <strong className={'project-sidebar__project'} title={canvasTitle}>{canvasTitle}</strong>}
          <button type={'button'} className={'project-sidebar__icon'} aria-label={collapsed ? (zh ? '展开侧栏' : 'Expand sidebar') : (zh ? '收起侧栏' : 'Collapse sidebar')} title={collapsed ? (zh ? '展开侧栏' : 'Expand sidebar') : (zh ? '收起侧栏' : 'Collapse sidebar')} onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>

        <nav className={'project-sidebar__nav'}>
          <button type={'button'} className={'project-sidebar__item'} onClick={newConversation} disabled={!directory.handlers} title={zh ? '新对话' : 'New chat'}><SquarePen size={14} /><span>{zh ? '新对话' : 'New chat'}</span></button>
          <button type={'button'} className={'project-sidebar__item' + (searchOpen ? ' is-active' : '')} aria-expanded={searchOpen} title={zh ? '搜索' : 'Search'} onClick={() => { if (collapsed) { setCollapsed(false); setSearchOpen(true); return; } setSearchOpen(open => !open); if (searchOpen) setQuery(''); }}><Search size={14} /><span>{zh ? '搜索' : 'Search'}</span></button>
          <button type={'button'} className={'project-sidebar__item'} title={zh ? '素材库' : 'Library'} onClick={() => openHub('library')}><Library size={14} /><span>{zh ? '素材库' : 'Library'}</span></button>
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
        <ul className={'project-sidebar__tree'}>
          {project && (canvasMatches || visibleSessions.length > 0) && (
            <li>
              <button type={'button'} className={'project-sidebar__item project-sidebar__canvas' + (canvasView === 'spatial' ? ' is-current' : '')} aria-current={canvasView === 'spatial' ? 'page' : undefined} title={canvasTitle} onClick={() => setCanvasView('spatial')}>
                <Hash size={14} /><span>{canvasTitle}</span>
              </button>
              {!collapsed && visibleSessions.length > 0 && (
                <ul className={'project-sidebar__sessions'} aria-label={zh ? 'Agent 会话' : 'Agent sessions'}>
                  {visibleSessions.map(session => {
                    const isActive = session.id === directory.activeId;
                    const running = isActive && directory.busy;
                    const unread = !isActive || !drawerVisible ? isAgentSessionUnread(session, directory.seenAt) : false;
                    return (
                      <li key={session.id}>
                        <button
                          type={'button'}
                          className={'project-sidebar__session' + (isActive ? ' is-active' : '')}
                          onClick={() => openSession(session.id)}
                          title={session.title}
                          data-testid={'project-session'}
                        >
                          <span className={'project-sidebar__avatar'} style={{ '--ring': `var(${agentSessionRingToken(session.id)})` } as CSSProperties} aria-hidden={'true'}>
                            {running ? <NaiwaThinking size={20} bubble={false} /> : <img src={import.meta.env.BASE_URL + 'favicon.png'} alt={''} />}
                          </span>
                          <span className={'project-sidebar__session-title'}>{session.title || (zh ? '新对话' : 'New chat')}</span>
                          {unread
                            ? <span className={'project-sidebar__unread'} role={'status'} aria-label={zh ? '有新回复' : 'New reply'} />
                            : <span className={'project-sidebar__time'}>{running ? (zh ? '进行中' : 'Running') : timelineRelativeTime(session.updatedAt, zh ? 'zho' : 'en')}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          )}
          {!collapsed && project && q && !canvasMatches && !visibleSessions.length && <li className={'project-sidebar__empty'}>{zh ? '没有匹配的对话' : 'No matching chats'}</li>}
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
