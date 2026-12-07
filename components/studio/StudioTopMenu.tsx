import { Languages, Settings, User, Download, RefreshCw, Loader2, Plus, Trash2, Pencil, Check, X, ChevronDown, Search, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../../hooks/useAuth';
import { useUpdaterStore } from '../../stores/useUpdaterStore';
import { useAgentConnectionStore } from '../../stores/useAgentConnectionStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { toLocalLinkPublicStatus } from '../../tools/iris/public-status';
import { AuthModal } from '../auth/AuthModal';
import { CanvasLogoMenu } from './CanvasLogoMenu';
import '../../styles/studio.css';
import '../../styles/projectCanvasBar.css';
import { canvasSwitchOriginFromEvent, type CanvasSwitchOrigin } from './canvasSwitchTransition';
import { useListboxKeyboard, useMenuKeyboard } from '../../hooks/useListboxKeyboard';
import { brandLogoImg } from '../../utils/brandLogo';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useProjectSidebarDock } from '../project/projectSidebarOverlay';

export interface StudioMenuStatus {
  tone: 'ready' | 'warning';
  label: string;
  detail: string;
}

export interface StudioMenuProjectRef {
  id: string;
  title: string;
}

export type StudioMode = 'workflow' | 'agent';

export interface StudioMenuModel {
  mode: StudioMode;
  title: string;
  language: 'en' | 'zho';
  status: StudioMenuStatus;
  actions: {
    changeMode: (mode: StudioMode) => void;
    toggleLanguage: () => void;
    openSettings: () => void;
  };
  // 当前项目的画布（一个项目多张画布，2026-12-02）：projectList 只含当前项目的画布（按顺序），title 是当前画布名，
  // projectTitle 是项目名。不传 projectList / projectActions 时顶栏只显示 title。
  projectTitle?: string;
  projectList?: StudioMenuProjectRef[];
  activeProjectIndex?: number;
  projectActions?: {
    /** 在当前项目里新建画布并切过去。 */
    create: () => void;
    /** 删除当前画布（项目只剩一张画布时不可用）。 */
    remove: () => void;
    /** 重命名当前画布。 */
    rename: (newTitle: string) => void;
    /** 重命名项目。 */
    renameProject?: (newTitle: string) => void;
    /** origin：点击点（键盘触发时为切换器中心），驱动切换画布的冲击波揭示。 */
    setActiveByIndex: (index: number, origin?: CanvasSwitchOrigin | null) => void;
  };
}

export interface StudioTopMenuProps {
  model: StudioMenuModel;
}

// 顶栏三视图（2026-12-01 用户决定，取代 画布 · Cut · Agent）：聊天 = 右侧抽屉同一个 Agent 对话铺满全页；
// 画布 = 无限画布；连接 = 本地 Agent 连接页。Cut 与故事版不再有入口（文件保留、不挂载）。
const TOP_VIEWS = [
  { view: 'chat', zho: '聊天', en: 'Chat' },
  { view: 'spatial', zho: '画布', en: 'Canvas' },
  { view: 'connections', zho: '连接', en: 'Connections' },
] as const;

export const StudioTopMenu: React.FC<StudioTopMenuProps> = ({ model }) => {
  const { actions, language, mode, status, title, projectTitle, projectList, activeProjectIndex, projectActions } = model;
  const navigate = useNavigate();
  const isChinese = language === 'zho';
  // The real view switch (Canvas vs Table) lives here in the single top bar —
  // not on a second row. Read it straight from the workspace store.
  const canvasView = useWorkspaceStore(s => s.canvasView);
  // 聊天视图：Home 旁边一枚侧栏开关（像 Hark 左上角），侧栏收起时整个不见，靠它再打开。
  const sidebarNarrow = useMediaQuery('(max-width: 1023px)');
  const sidebarWideCollapsed = useProjectSidebarDock(s => s.wideCollapsed);
  const sidebarNarrowOpen = useProjectSidebarDock(s => s.narrowOpen);
  const setSidebarWideCollapsed = useProjectSidebarDock(s => s.setWideCollapsed);
  const setSidebarNarrowOpen = useProjectSidebarDock(s => s.setNarrowOpen);
  const sidebarOpen = sidebarNarrow ? sidebarNarrowOpen : !sidebarWideCollapsed;
  const toggleSidebar = () => (sidebarNarrow ? setSidebarNarrowOpen(!sidebarNarrowOpen) : setSidebarWideCollapsed(!sidebarWideCollapsed));
  const setCanvasView = useWorkspaceStore(s => s.setCanvasView);
  const settingsLabel = isChinese ? '设置' : 'Settings';
  const { user, isLoggedIn } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  const isTauri = Boolean((window as any)?.__TAURI__ || (window as any)?.__TAURI_INTERNALS__);
  // 项目 › 画布：当前项目的画布标签页 + 画布菜单（切换 / 搜索 / 新建 / 重命名 / 删除）。
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [projectQuery, setProjectQuery] = useState('');
  const projectMenuRef = useRef<HTMLDivElement>(null);
  // UX-HEU-01: deleting the current workflow is the most destructive action in
  // the app — it must not fire on a single misclick. Gate it behind an inline
  // confirmation inside the same popover so the user sees the project title
  // they are about to lose.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const closeProjectMenu = () => {
    setProjectMenuOpen(false);
    setConfirmingDelete(false);
    setProjectQuery('');
  };
  useEffect(() => {
    if (!projectMenuOpen) return;
    const onClick = (event: MouseEvent) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(event.target as Node)) closeProjectMenu();
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeProjectMenu(); };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [projectMenuOpen]);

  // 项目名 / 画布名 inline 编辑
  const projectName = projectTitle || title || (isChinese ? '未命名项目' : 'Untitled project');
  const [isEditingTitle, setIsEditingTitle] = useState<false | 'project' | 'canvas'>(false);
  const sameNameSingleCanvas = (projectList?.length ?? 0) === 1 && (projectList?.[0]?.title || '').trim() === projectName.trim() && isEditingTitle !== 'canvas';
  const editingValue = isEditingTitle === 'project' ? projectName : title;
  const [titleDraft, setTitleDraft] = useState(title);
  // 只在进入编辑时取一次初值（编辑中项目 / 画布名变化不覆盖草稿）。
  useEffect(() => { if (isEditingTitle) setTitleDraft(editingValue); }, [isEditingTitle]);

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== editingValue) {
      if (isEditingTitle === 'project') projectActions?.renameProject?.(trimmed);
      else projectActions?.rename(trimmed);
    }
    setIsEditingTitle(false);
  };
  const cancelTitle = () => { setIsEditingTitle(false); };

  const canManageProjects = Boolean(projectList && projectActions);
  const projectIndex = activeProjectIndex ?? 0;
  const canRemoveCanvas = (projectList?.length || 0) > 1;
  // 画布标签页：WAI-ARIA tabs 的 ←/→/Home/End（只移焦点，Enter / 空格 / 点击才切换画布）。
  const onTabsKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0 || !tabs.length) return;
    const next = event.key === 'ArrowRight' ? (at + 1) % tabs.length
      : event.key === 'ArrowLeft' ? (at - 1 + tabs.length) % tabs.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    tabs[next].focus();
  };
  // 当前画布的标签滚进可见区域（标签多时横向滚动）。
  useEffect(() => {
    const active = projectMenuRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [projectIndex, projectList?.length]);
  const normalizedQuery = projectQuery.trim().toLowerCase();
  const filteredProjects = (projectList || [])
    .map((project, index) => ({ project, index }))
    .filter(({ project }) => !normalizedQuery || (project.title || '').toLowerCase().includes(normalizedQuery));
  // 切换器：打开即可输入筛选，↑/↓ 高亮，Enter 切换，Esc 先清空再关闭。
  const projectListbox = useListboxKeyboard({
    items: filteredProjects,
    open: projectMenuOpen && canManageProjects,
    query: projectQuery,
    onQueryChange: setProjectQuery,
    onClose: closeProjectMenu,
    initialIndex: filteredProjects.findIndex(({ index }) => index === projectIndex),
    onSelect: ({ index }) => {
      if (index !== projectIndex) projectActions!.setActiveByIndex(index, canvasSwitchOriginFromEvent({ currentTarget: projectMenuRef.current }));
      closeProjectMenu();
    },
  });
  const upStatus = useUpdaterStore(s => s.status);
  const upVersion = useUpdaterStore(s => s.availableVersion);
  const upProgress = useUpdaterStore(s => s.downloadProgress);
  const checkForUpdates = useUpdaterStore(s => s.checkForUpdates);
  const applyUpdate = useUpdaterStore(s => s.applyUpdate);
  const upBusy = upStatus === 'checking' || upStatus === 'downloading';
  const upClick = () => (upStatus === 'available' ? applyUpdate() : checkForUpdates());
  const upTitle = upStatus === 'available'
    ? (isChinese ? `更新到 v${upVersion}` : `Update to v${upVersion}`)
    : upStatus === 'downloading'
      ? (isChinese ? `下载中 ${Math.round(upProgress * 100)}%` : `Downloading ${Math.round(upProgress * 100)}%`)
      : upStatus === 'checking'
        ? (isChinese ? '检查更新中...' : 'Checking...')
        : upStatus === 'up-to-date'
          ? (isChinese ? '已是最新版本' : 'Up to date')
          : (isChinese ? '检查更新' : 'Check for updates');
  const agentConnectionStatus = useAgentConnectionStore(state => state.status);
  const agentPublicStatus = toLocalLinkPublicStatus({
    ready: agentConnectionStatus === 'ready',
    agent: { status: agentConnectionStatus === 'auth_failed' ? 'auth_failed' : agentConnectionStatus },
    browserConnected: agentConnectionStatus === 'ready',
  });
  const agentReady = agentPublicStatus.state === 'ready';
  const agentLabel = isChinese
    ? agentPublicStatus.label
    : ({ ready: 'Ready', needs_setup: 'Needs setup', needs_login: 'Needs login', offline: 'Offline' }[agentPublicStatus.state]);
  const agentColor = agentReady ? 'var(--isl-mint-deep)' : agentPublicStatus.state === 'needs_login' || agentPublicStatus.state === 'offline' ? 'var(--isl-coral-deep)' : 'var(--isl-ink-soft)';

  return (
    <>
    <header
      className="studio-top-menu theme-aware relative z-50 grid min-h-12 shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1 px-2 py-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:px-4"
    >
      <div className='studio-top-menu__leading flex min-w-0 items-center gap-2'>
        {/* 画布视图：logo 是菜单（原项目侧栏图标栏的全部动作从这里展开，见 CanvasLogoMenu）；其他视图仍是返回首页。 */}
        {canvasView === 'spatial' ? <CanvasLogoMenu language={language} /> : (
        <button
          type='button'
          className='flex shrink-0 items-center gap-2 rounded-lg p-0.5 transition hover:bg-black/5'
          aria-label={isChinese ? '返回首页' : 'Back to home'}
          title={isChinese ? '返回首页' : 'Back to home'}
          // 项目首页（#/home）：恢复上次的选中项；当前的视图 / 项目都保留，从首页再进来回到原处。
          onClick={() => navigate('/home')}
        >
          <img {...brandLogoImg(28)} className='h-7 w-7 rounded-lg' />
          <span className='hidden text-sm font-black tracking-[-0.03em] sm:inline' style={{ color: 'var(--isl-ink)' }}>Iris</span>
        </button>
        )}
        {canvasView === 'chat' && (
          <button
            type='button'
            className='studio-top-menu__sidebar-toggle'
            aria-label={sidebarOpen ? (isChinese ? '收起侧栏' : 'Collapse sidebar') : (isChinese ? '展开侧栏' : 'Expand sidebar')}
            title={sidebarOpen ? (isChinese ? '收起侧栏' : 'Collapse sidebar') : (isChinese ? '展开侧栏' : 'Expand sidebar')}
            aria-expanded={sidebarOpen}
            data-testid='chat-sidebar-toggle'
            onClick={toggleSidebar}
          >
            {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
        )}
        <span className='hidden h-4 w-px sm:block' style={{ background: 'var(--isl-border)' }} />
        {canManageProjects ? (
          // 项目 › 画布（2026-12-02）：一个项目多张画布。项目名 + 本项目全部画布的标签页 + 新建 + 画布菜单（搜索 / 重命名 / 删除）。
          // 列表只含当前项目的画布（不是所有项目的扁平列表）；新项目从首页建。
          <div ref={projectMenuRef} className='project-canvas-bar relative flex min-w-0 items-center gap-1' data-testid='project-canvas-bar' data-single-name={sameNameSingleCanvas ? 'true' : undefined}>
            {isEditingTitle === 'project' ? (
              <input
                autoFocus
                value={titleDraft}
                onChange={event => setTitleDraft(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') commitTitle(); if (event.key === 'Escape') cancelTitle(); }}
                onBlur={commitTitle}
                className='project-canvas-bar__input'
                aria-label={isChinese ? '项目名称' : 'Project name'}
              />
            ) : (
              <button
                type='button'
                className='project-canvas-bar__project'
                title={isChinese ? `项目「${projectName}」· 双击重命名` : `Project “${projectName}” · double-click to rename`}
                aria-label={isChinese ? `项目：${projectName}` : `Project: ${projectName}`}
                onDoubleClick={() => { closeProjectMenu(); setIsEditingTitle('project'); }}
                data-testid='project-canvas-bar-project'
              >
                {projectName}
              </button>
            )}
            {/* 只有一张画布、名字又和项目一样（新项目 / 示例）时，「项目 › 画布」会把同一个名字写两遍：只留项目名，
                新建画布（+）和画布菜单（切换 / 重命名 / 删除）照旧。2026-12-07 用户截图。 */}
            {!sameNameSingleCanvas && <span aria-hidden='true' className='project-canvas-bar__sep'>›</span>}
            {!sameNameSingleCanvas && <div
              role='tablist'
              aria-label={isChinese ? '本项目的画布' : 'Canvases in this project'}
              className='project-canvas-bar__tabs'
              data-testid='project-canvas-tabs'
              onKeyDown={onTabsKeyDown}
            >
              {(projectList || []).map((canvas, index) => {
                const isActive = index === projectIndex;
                const label = canvas.title || (isChinese ? '未命名画布' : 'Untitled canvas');
                if (isActive && isEditingTitle === 'canvas') {
                  return (
                    <input
                      key={canvas.id}
                      autoFocus
                      value={titleDraft}
                      onChange={event => setTitleDraft(event.target.value)}
                      onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') commitTitle(); if (event.key === 'Escape') cancelTitle(); }}
                      onBlur={commitTitle}
                      className='project-canvas-bar__input'
                      aria-label={isChinese ? '画布名称' : 'Canvas name'}
                    />
                  );
                }
                return (
                  <button
                    key={canvas.id}
                    type='button'
                    role='tab'
                    aria-selected={isActive}
                    tabIndex={isActive ? 0 : -1}
                    className='project-canvas-bar__tab'
                    title={isActive ? (isChinese ? `${label} · 双击重命名` : `${label} · double-click to rename`) : label}
                    onClick={event => { if (!isActive) projectActions!.setActiveByIndex(index, canvasSwitchOriginFromEvent(event)); }}
                    onDoubleClick={() => { if (isActive) { closeProjectMenu(); setIsEditingTitle('canvas'); } }}
                    data-testid='project-canvas-tab'
                    data-canvas-id={canvas.id}
                  >
                    <span className='project-canvas-bar__tab-label'>{label}</span>
                  </button>
                );
              })}
            </div>}
            <button
              type='button'
              className='project-canvas-bar__icon'
              aria-label={isChinese ? '新建画布' : 'New canvas'}
              title={isChinese ? '在这个项目里新建画布' : 'New canvas in this project'}
              onClick={() => { closeProjectMenu(); projectActions!.create(); }}
              data-testid='project-canvas-new'
            >
              <Plus size={13} />
            </button>
            <button
              type='button'
              className='project-canvas-bar__icon'
              aria-haspopup='menu'
              aria-expanded={projectMenuOpen}
              aria-label={isChinese ? '画布菜单' : 'Canvas menu'}
              title={isChinese ? '切换、搜索、重命名或删除画布' : 'Switch, search, rename or delete canvases'}
              onClick={() => { if (projectMenuOpen) closeProjectMenu(); else setProjectMenuOpen(true); }}
              data-testid='project-canvas-menu-trigger'
            >
              <ChevronDown size={13} />
            </button>
            {projectMenuOpen && (
              <div
                role='menu'
                aria-label={isChinese ? '画布菜单' : 'Canvas menu'}
                className='isl-pop absolute left-0 top-full z-[90] mt-1.5 w-[260px] p-1.5'
                onPointerDown={event => event.stopPropagation()}
                onKeyDown={projectListbox.getContainerProps().onKeyDown}
                data-testid='project-canvas-menu'
              >
                <button type='button' role='menuitem' className='isl-opt flex w-full items-center gap-2' onClick={() => { projectActions!.create(); closeProjectMenu(); }}>
                  <Plus size={14} />
                  <span className='min-w-0 flex-1 text-left text-xs font-bold'>{isChinese ? '新建画布' : 'New canvas'}</span>
                </button>
                <label className='mx-1 my-1 flex items-center gap-1.5 rounded-md border px-2 py-1' style={{ borderColor: 'var(--isl-border)', background: 'var(--isl-surface-2)' }}>
                  <Search size={12} className='shrink-0 opacity-60' />
                  <input
                    {...projectListbox.getInputProps({
                      value: projectQuery,
                      onChange: event => setProjectQuery(event.target.value),
                      placeholder: isChinese ? '搜索画布' : 'Search canvases',
                      'aria-label': isChinese ? '搜索画布' : 'Search canvases',
                      className: 'min-w-0 flex-1 bg-transparent text-xs outline-none',
                      style: { color: 'var(--isl-ink)' },
                    })}
                  />
                </label>
                <div {...projectListbox.getListboxProps({ className: 'max-h-[280px] overflow-y-auto', 'aria-label': isChinese ? `「${projectName}」的 ${(projectList || []).length} 张画布` : `${(projectList || []).length} canvases in “${projectName}”` })}>
                  {filteredProjects.map(({ project, index }, position) => {
                    const isActive = index === projectIndex;
                    return (
                      <button
                        key={project.id}
                        type='button'
                        tabIndex={-1}
                        {...projectListbox.getOptionProps(position)}
                        aria-selected={isActive}
                        className={'isl-opt flex w-full items-center gap-2' + (isActive ? ' isl-opt--active' : '')}
                        title={project.title}
                        onClick={event => { if (!isActive) projectActions!.setActiveByIndex(index, canvasSwitchOriginFromEvent(event)); closeProjectMenu(); }}
                      >
                        <span aria-hidden='true' className='h-1.5 w-1.5 shrink-0 rounded-full' style={{ background: isActive ? 'var(--isl-mint)' : 'var(--isl-ink-ghost)' }} />
                        <span className='min-w-0 flex-1 truncate text-left text-xs font-bold'>{project.title || (isChinese ? '未命名画布' : 'Untitled canvas')}</span>
                        {isActive && <Check size={11} className='shrink-0 opacity-70' />}
                      </button>
                    );
                  })}
                  {filteredProjects.length === 0 && (
                    <p className='m-0 px-2 py-1.5 text-[11px]' style={{ color: 'var(--isl-ink-ghost)' }}>
                      {isChinese ? '没有匹配的画布' : 'No matching canvases'}
                    </p>
                  )}
                </div>
                <div className='mx-1 my-1 h-px' style={{ background: 'var(--isl-border)' }} />
                <button type='button' role='menuitem' className='isl-opt flex w-full items-center gap-2' onClick={() => { closeProjectMenu(); setIsEditingTitle('canvas'); }}>
                  <Pencil size={14} />
                  <span className='min-w-0 flex-1 text-left text-xs font-bold'>{isChinese ? '重命名当前画布' : 'Rename canvas'}</span>
                </button>
                <button
                  type='button'
                  role='menuitem'
                  className='isl-opt flex w-full items-center gap-2'
                  disabled={!canRemoveCanvas}
                  title={canRemoveCanvas ? undefined : (isChinese ? '项目至少要有一张画布；删除整个项目请回首页' : 'A project keeps at least one canvas; delete the whole project from Home')}
                  style={{ color: canRemoveCanvas ? 'var(--isl-coral-deep)' : 'var(--isl-ink-ghost)' }}
                  onClick={() => setConfirmingDelete(true)}
                >
                  <Trash2 size={14} />
                  <span className='min-w-0 flex-1 text-left text-xs font-bold'>{isChinese ? '删除当前画布' : 'Delete canvas'}</span>
                </button>
                {confirmingDelete && canRemoveCanvas && (
                  <div
                    role='alertdialog'
                    aria-label={isChinese ? '删除画布确认' : 'Confirm canvas delete'}
                    className='mx-1 mb-1 rounded-md border p-2'
                    style={{ borderColor: 'var(--isl-border)', background: 'var(--isl-surface-2)' }}
                  >
                    <p className='m-0 text-[11px] leading-4' style={{ color: 'var(--isl-ink-soft)' }}>
                      {isChinese ? '确定删除画布“' + (title || '当前画布') + '”？画布里的节点会删除，不能撤销；项目里的其他画布不受影响。' : 'Delete canvas “' + (title || 'current canvas') + '”? Its nodes are removed and this cannot be undone; the other canvases stay.'}
                    </p>
                    <div className='mt-1.5 flex justify-end gap-1.5'>
                      <button type='button' className='isl-opt text-[11px] font-semibold' onClick={() => setConfirmingDelete(false)}>{isChinese ? '取消' : 'Cancel'}</button>
                      <button
                        type='button'
                        className='isl-opt rounded px-2 py-0.5 text-[11px] font-semibold'
                        style={{ background: 'var(--isl-coral-deep)', color: '#fff' }}
                        onClick={() => { projectActions!.remove(); closeProjectMenu(); }}
                      >{isChinese ? '删除' : 'Delete'}</button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <strong className='min-w-0 truncate text-xs font-semibold' style={{ color: 'var(--isl-ink-soft)' }}>
            {title || 'Workflow'}
          </strong>
        )}
      </div>

      <nav className="studio-top-menu__modes flex min-w-0 items-center justify-center gap-0.5" aria-label={isChinese ? '工作区视图' : 'Workspace view'} role="tablist">
        {TOP_VIEWS.map(({ view, zho, en }) => {
          const isActive = canvasView === view;
          const label = isChinese ? zho : en;
          return (
            <button
              key={view}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setCanvasView(view)}
              className="studio-top-menu__mode shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-bold transition"
            >
              {label}
            </button>
          );
        })}
      </nav>

      <div className="studio-top-menu__actions flex min-w-0 items-center justify-end gap-0.5 sm:gap-1">
        {import.meta.env.DEV && (
          <span
            title="开发构建标识：刷新后时间变化即代表加载了最新代码"
            className="hidden items-center rounded px-1.5 py-0.5 text-[9px] font-semibold lg:inline-flex"
            style={{ color: 'var(--isl-ink-ghost)', background: 'var(--isl-surface-2)' }}
          >
            dev {new Date().toLocaleTimeString('zh-CN', { hour12: false })}
          </span>
        )}
        <button
          type="button"
          className="isl-icon-btn max-sm:!hidden h-8 items-center gap-1.5 px-2 sm:!flex"
          onClick={() => setAuthOpen(true)}
          title={isLoggedIn ? user?.username : (isChinese ? '登录' : 'Login')}
          aria-label={isChinese ? '登录' : 'Login'}
        >
          <User size={15} />
          {isLoggedIn && <span className="hidden text-[11px] font-semibold sm:inline" style={{ color: 'var(--isl-ink-soft)' }}>{user?.username}</span>}
        </button>
        {isTauri && (
          <button
            type="button"
            className="isl-icon-btn flex h-8 items-center gap-1.5 px-2"
            onClick={upClick}
            disabled={upBusy}
            title={upTitle}
            aria-label={upTitle}
            style={upStatus === 'available' ? { color: 'var(--isl-mint-deep)' } : upStatus === 'error' ? { color: 'var(--isl-coral-deep)' } : undefined}
          >
            {upStatus === 'available'
              ? <Download size={15} />
              : upStatus === 'downloading'
                ? <Loader2 size={15} className="animate-spin" />
                : upStatus === 'checking'
                  ? <Loader2 size={15} className="animate-spin" />
                  : <RefreshCw size={15} />}
            {upStatus === 'available' && (
              <span className="hidden text-[11px] font-semibold lg:inline">{isChinese ? '更新' : 'Update'}</span>
            )}
          </button>
        )}
        {/* One honest status line (Gyroflow-style): the AI service decides
            whether you can generate; the optional local Agent rides in the
            tooltip and as a second word only when connected. Not configured
            is a setup step, not an error, so it is never red; it opens
            Settings because that is the one thing to do about it. */}
        {(() => {
          const ready = status.tone === 'ready';
          const label = ready && agentReady ? `${status.label} · Agent` : status.label;
          const color = ready ? 'var(--isl-mint-deep)' : 'var(--isl-ink-soft)';
          const title = `${status.detail}${isChinese ? `\nAgent：${agentLabel}（在 Agent 页面管理）` : `\nAgent: ${agentLabel} (manage in the Agent page)`}`;
          const content = <>
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: ready ? 'var(--isl-mint)' : 'var(--isl-ink-ghost)' }} />
            <span className="whitespace-nowrap text-[11px] font-semibold">{label}</span>
          </>;
          // 就绪后仍可点：用户需要随时回到设置换 Key / 改模型映射，不能因为已配置就变成不可交互的文字。
          return (
            <button type="button" data-testid="runtime-status-chip" aria-label={label + ': ' + status.detail} title={title} onClick={actions.openSettings} className="isl-icon-btn flex h-8 w-auto shrink-0 items-center gap-1.5 px-2" style={{ color }}>{content}</button>
          );
        })()}
        <button type="button" className="isl-icon-btn h-8 w-8 shrink-0" onClick={actions.toggleLanguage} title={isChinese ? 'Switch to English' : '切换到中文'}>
          <Languages size={15} />
          <span className="sr-only">{isChinese ? 'Switch to English' : '切换到中文'}</span>
        </button>
        <button type="button" className="isl-icon-btn h-8 w-8 shrink-0" onClick={actions.openSettings} title={settingsLabel} aria-label={settingsLabel}>
          <Settings size={15} />
        </button>
      </div>
    </header>
    <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  );
};
