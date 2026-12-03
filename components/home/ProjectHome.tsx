import { ArrowRight, FolderOpen, Images, Loader2, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Search, Settings, Sparkles, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent as ReactDragEvent } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { listBrowserAgentSessions } from '../../services/browserAgentKernel';
import { requestUiConfirm } from '../../services/uiConfirm';
import { useStudioHubStore } from '../../stores/useStudioHubStore';
import { useWorkflowMediaUrl } from '../workflow/media';
import { createSampleCanvasProject, sampleCanvasTitle } from '../workflow/sampleProject';
import { useWorkflowStore } from '../workflow/store';
import { buildSampleCanvasSeed } from '../workflow/templates';
import { timelineRelativeTime } from '../workflow/timeline';
import type { WorkflowProject } from '../workflow/types';
import { canvasLabel } from '../workflow/projectCanvases';
import {
  HOME_BLANK_KEY,
  HOME_SIDEBAR_STORAGE_KEY,
  buildHomeStrip,
  homeProjectIdOf,
  homeProjects,
  homePrimaryLabel,
  homeProjectKey,
  homeProjectAssetCount,
  latestProjectMedia,
  latestProjectPrompt,
  readHomeSelection,
  resolveHomeSelection,
  sortProjectsByRecent,
  stepHomeSelection,
  writeHomeSelection,
  type HomeProject,
  type HomeProjectMedia,
  type HomeStripItem,
} from './homeModel';
import { HomeDropFolder } from './HomeDropFolder';
import { PixelScatter, useFlyingMenu } from './FlyingMenu';
import { createProjectFromMediaFiles, pickHomeMediaFiles } from './homeUpload';
import { NaiwaSprite } from '../brand/NaiwaSprite';
import '../../styles/projectHome.css';

export const HOME_CROSSFADE_MS = 420;

export interface ProjectHomeProps {
  language: 'en' | 'zho';
  onOpenSettings: () => void;
  /** 打开项目画布；prompt 非空时交给该项目已有的 Agent 会话发送（App 负责，不另起管线）。 */
  onOpenProject: (projectId: string, prompt?: string) => void;
}

function isEditable(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

function readSidebarOpen(): boolean {
  try { return localStorage.getItem(HOME_SIDEBAR_STORAGE_KEY) !== 'false'; } catch { return true; }
}

/** 项目封面：图片直接显示；视频优先用封面帧，没有封面才挂一个静音、不自动播放的 <video>。 */
function HomeMedia({ media, className }: { media: HomeProjectMedia; className: string }) {
  const usePoster = media.type === 'video' && Boolean(media.posterStorageKey || media.poster);
  const source = useWorkflowMediaUrl(
    usePoster ? media.posterStorageKey : media.storageKey,
    usePoster ? media.poster : media.href,
    usePoster ? undefined : media.artifactRef,
    { generated: Boolean(media.artifactRef) },
  );
  if (!source.url) return <span className={className + ' is-empty'} aria-hidden={'true'} />;
  if (media.type === 'video' && !usePoster) {
    return <video className={className} src={source.url} muted playsInline preload={'metadata'} aria-label={media.name} />;
  }
  return <img className={className} src={source.url} alt={media.name || ''} draggable={false} />;
}

function CardBody({ item, zh, busy, dragOver, onUpload }: { item: HomeStripItem; zh: boolean; busy: string; dragOver: boolean; onUpload: () => void }) {
  if (item.kind === 'blank') {
    return (
      <button type={'button'} className={'iris-home__drop'} onClick={onUpload} disabled={Boolean(busy)} data-testid={'home-dropzone'}>
        {busy ? <Loader2 size={22} className={'animate-spin'} /> : <HomeDropFolder active={dragOver} />}
        <strong>{busy || (dragOver ? (zh ? '松手新建项目' : 'Release to start a project') : (zh ? '从你正在创作的东西开始 · 拖入图片或视频' : "Let's create something · Drop an image or video"))}</strong>
        {!busy && <span>{dragOver ? (zh ? '图片和视频会放进一张新画布，奶蛙立刻陪你开工' : 'Media lands on a new canvas with Naiwa ready') : (zh ? '或点击上传 · 进画布立刻 $0 本机抠图 / 拆镜' : 'or click to upload · instant $0 local cutout & storyboard')}</span>}
      </button>
    );
  }
  if (item.kind === 'sample') {
    const seed = buildSampleCanvasSeed(zh ? 'zho' : 'en');
    return (
      <div className={'iris-home__placeholder is-sample'} data-testid={'home-sample-live-preview'}>
        <span className={'iris-home__badge'}>{zh ? '示例' : 'Sample'}</span>
        <div className={'iris-home-nf-stage'} aria-hidden={'true'}>
          <div className={'iris-home-nf-stage__row'}>
            <span className={'iris-home-nf-stage__buddies'}>
              <NaiwaSprite character={'naiwa'} state={'think'} tone={'amber'} size={28} forceVisible />
              <NaiwaSprite character={'egg'} state={'idle'} tone={'mint'} size={24} forceVisible />
            </span>
            <span className={'iris-home-nf-stage__pill'}>
              {zh ? '免 Key · 进画布按 Tab 试跑' : 'No-Key · Press Tab inside'}
            </span>
          </div>
          <div className={'iris-home__sample-nodes'}>
            {seed.nodes.map(node => <span key={node.id} className={node.type === 'text' ? 'is-text' : 'is-shot'}>{node.title.replace(/^示例 · |^Sample · /, '')}</span>)}
          </div>
        </div>
        <span className={'iris-home__placeholder-note'}>{zh ? `${seed.nodes.length} 个节点 · 浏览与本地处理免 Key` : `${seed.nodes.length} nodes · browse & local prep free`}</span>
      </div>
    );
  }
  const media = latestProjectMedia(item.project);
  if (media) return <HomeMedia media={media} className={'iris-home__media'} />;
  return (
    <div className={'iris-home__placeholder'}>
      <FolderOpen size={22} aria-hidden={'true'} />
      <span className={'iris-home__placeholder-note'}>
        {item.project?.nodes.length
          ? (zh ? `${item.project.nodes.length} 个节点 · 还没有图片或视频输出` : `${item.project.nodes.length} nodes · no image or video output yet`)
          : (zh ? '空画布' : 'Empty canvas')}
      </span>
    </div>
  );
}

/**
 * 预览卡底部的信息小卡（参考 Inspora japan-trip-ui）：画布数、素材数、Agent 会话数、最近修改。
 * 行高固定（CSS 预留），会话数异步读到之前显示「—」，所以数值到达时不跳动；按选择重新挂载，逐张错开淡入。
 */
export function HomeFacts({ project, zh }: { project: HomeProject; zh: boolean }) {
  const canvasIds = project.canvasIds?.length ? project.canvasIds : [project.id];
  const idsKey = canvasIds.join('|');
  const [sessions, setSessions] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setSessions(null);
    void Promise.all(canvasIds.map(id => listBrowserAgentSessions(id).catch(() => []))).then(lists => {
      if (alive) setSessions(lists.reduce((sum, list) => sum + list.length, 0));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);
  const facts: Array<{ key: string; label: string; value: string; num?: boolean }> = [
    { key: 'canvases', label: zh ? '画布' : 'Canvases', value: String(project.canvasCount || canvasIds.length), num: true },
    { key: 'assets', label: zh ? '素材' : 'Assets', value: String(homeProjectAssetCount(project)), num: true },
    { key: 'sessions', label: zh ? 'Agent 会话' : 'Agent sessions', value: sessions === null ? '—' : String(sessions), num: true },
    { key: 'edited', label: zh ? '最近修改' : 'Last edit', value: timelineRelativeTime(project.updatedAt || project.createdAt, zh ? 'zho' : 'en') },
  ];
  return (
    <ul className={'iris-home__facts'} aria-label={zh ? '项目概况' : 'Project facts'} data-testid={'home-facts'}>
      {facts.map((fact, index) => (
        <li key={fact.key} className={'iris-home__fact'} style={{ '--i': index } as CSSProperties} data-fact={fact.key}>
          <span className={'iris-home__fact-label'}>{fact.label}</span>
          <strong className={'iris-home__fact-value' + (fact.num ? ' isl-num' : '')}>{fact.value}</strong>
        </li>
      ))}
    </ul>
  );
}

/** 一张画布在扇面里的缩略图：最新的图片 / 视频输出，没有就显示画布名的头两个字。 */
function CanvasThumb({ canvas, index, count }: { canvas: WorkflowProject; index: number; count: number }) {
  const media = latestProjectMedia(canvas);
  const label = canvasLabel(canvas);
  return (
    <span className={'iris-home__fan-card'} style={{ '--i': index, '--n': count } as CSSProperties} title={label} aria-hidden={'true'}>
      {media ? <HomeMedia media={media} className={'iris-home__fan-media'} /> : <span className={'iris-home__fan-glyph'}>{Array.from(label || '·').slice(0, 2).join('')}</span>}
    </span>
  );
}

/**
 * 项目 = 一个磨砂文件夹卡（参考 Inspora interactive-folder-cards）：选中或悬停时，项目里的画布以叠放的圆角缩略图从文件夹口扇形抽出，
 * 右上角一个小 × 收起扇面（直到下次悬停 / 选中）。弹簧 --spring-snappy（≈330ms），减弱动效时直接出现。
 */
function FolderTile({ item, selected, zh, onSelect, onOpen }: { item: HomeStripItem; selected: boolean; zh: boolean; onSelect: () => void; onOpen: () => void }) {
  const records = useWorkflowStore(state => state.projects);
  const ids = (item.project as HomeProject | undefined)?.canvasIds || (item.project ? [item.project.id] : []);
  const canvases = useMemo(() => {
    const byId = new Map(records.map(record => [record.id, record]));
    return ids.map(id => byId.get(id)).filter((canvas): canvas is WorkflowProject => Boolean(canvas));
  }, [records, ids.join('|')]);
  const [hover, setHover] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => { if (!selected) setDismissed(false); }, [selected]);
  const open = (selected || hover) && !dismissed;
  const label = item.project?.title || (zh ? '未命名工作流' : 'Untitled workflow');
  const media = latestProjectMedia(item.project);
  const shown = canvases.slice(-4);
  return (
    <span
      role={'presentation'}
      className={'iris-home__folder-wrap'}
      data-open={open ? 'true' : 'false'}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); setDismissed(false); }}
    >
      <button
        type={'button'}
        role={'option'}
        id={'home-tile-' + item.key}
        aria-selected={selected}
        aria-label={zh ? `${label}（${canvases.length} 张画布）` : `${label} (${canvases.length} canvases)`}
        title={label}
        tabIndex={-1}
        data-kind={item.kind}
        className={'iris-home__tile iris-home__folder' + (selected ? ' is-selected' : '')}
        onClick={onSelect}
        onDoubleClick={onOpen}
        data-testid={'home-folder'}
      >
        <span className={'iris-home__folder-back'} aria-hidden={'true'} />
        <span className={'iris-home__folder-paper'} aria-hidden={'true'}>
          {media ? <HomeMedia media={media} className={'iris-home__tile-media'} /> : null}
        </span>
        <span className={'iris-home__fan'} aria-hidden={'true'}>
          {shown.map((canvas, index) => <CanvasThumb key={canvas.id} canvas={canvas} index={index} count={shown.length} />)}
        </span>
        <span className={'iris-home__folder-front'} aria-hidden={'true'}>
          <span className={'iris-home__folder-name'}>{label}</span>
          <span className={'iris-home__folder-count'}>{canvases.length}</span>
        </span>
      </button>
      {open && (
        <button type={'button'} className={'iris-home__fan-close'} aria-label={zh ? '收起画布' : 'Fold canvases'} title={zh ? '收起' : 'Fold'} onClick={event => { event.stopPropagation(); setDismissed(true); }} data-testid={'home-fan-close'}>
          <X size={10} />
        </button>
      )}
    </span>
  );
}

function StripTile({ item, selected, zh, onSelect, onOpen }: { item: HomeStripItem; selected: boolean; zh: boolean; onSelect: () => void; onOpen: () => void }) {
  if (item.kind === 'project') return <FolderTile item={item} selected={selected} zh={zh} onSelect={onSelect} onOpen={onOpen} />;
  const label = item.kind === 'blank' ? (zh ? '现在：空白画布' : 'Now: blank canvas') : (zh ? '示例：' : 'Sample: ') + sampleCanvasTitle(zh ? 'zho' : 'en');
  return (
    <button
      type={'button'}
      role={'option'}
      id={'home-tile-' + item.key}
      aria-selected={selected}
      aria-label={label}
      title={label}
      tabIndex={-1}
      data-kind={item.kind}
      className={'iris-home__tile' + (selected ? ' is-selected' : '')}
      onClick={onSelect}
      onDoubleClick={onOpen}
    >
      {item.kind === 'blank' ? <Plus size={16} aria-hidden={'true'} /> : <span className={'iris-home__tile-glyph'} aria-hidden={'true'}>{zh ? '示例' : 'Sample'}</span>}
    </button>
  );
}

function ProjectRow({ project, selected, zh, onSelect, onOpen }: { project: WorkflowProject; selected: boolean; zh: boolean; onSelect: () => void; onOpen: () => void }) {
  const renameProject = useWorkflowStore(state => state.renameProject);
  const deleteProjectGroup = useWorkflowStore(state => state.deleteProjectGroup);
  const canvasCount = (project as { canvasCount?: number }).canvasCount || 1;
  // 「更多」菜单（参考 Inspora flying-dropdown-menu）：圆角矩形触发器，列表飞出 + 像素迸散，收回 160ms；减弱动效直接开合。
  const menu = useFlyingMenu();
  const menuOpen = menu.isOpen;
  const setMenuOpen = (next: boolean | ((open: boolean) => boolean)) => {
    const value = typeof next === 'function' ? next(menu.isOpen) : next;
    if (value) menu.open(); else menu.close();
  };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(project.title);
  const rootRef = useRef<HTMLLIElement>(null);
  const closeMenu = menu.close;
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) closeMenu(); };
    const esc = (event: KeyboardEvent) => { if (event.key === 'Escape') closeMenu(); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [menuOpen, closeMenu]);
  const title = project.title || (zh ? '未命名工作流' : 'Untitled workflow');
  const commit = () => {
    if (draft.trim() && draft.trim() !== project.title) renameProject(project.id, draft);
    setEditing(false);
  };
  const remove = async () => {
    setMenuOpen(false);
    const ok = await requestUiConfirm({
      title: zh ? `删除「${title}」？` : `Delete “${title}”?`,
      body: canvasCount > 1
        ? (zh ? `项目里的 ${canvasCount} 张画布、节点和本地媒体都会删除，不能撤销。` : `All ${canvasCount} canvases, their nodes and local media are removed. This cannot be undone.`)
        : (zh ? '画布里的节点和本地媒体都会删除，不能撤销。' : 'Its nodes and local media are removed. This cannot be undone.'),
      confirmLabel: zh ? '删除' : 'Delete',
      cancelLabel: zh ? '取消' : 'Cancel',
      tone: 'danger',
      timeoutMs: 0,
    });
    if (ok) deleteProjectGroup(project.id);
  };
  return (
    <li ref={rootRef} className={'iris-home__row' + (selected ? ' is-selected' : '')}>
      {editing ? (
        <input
          autoFocus
          className={'iris-home__rename'}
          value={draft}
          aria-label={zh ? '项目名称' : 'Project name'}
          onChange={event => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={event => {
            if (event.key === 'Enter') commit();
            if (event.key === 'Escape') { setDraft(project.title); setEditing(false); }
          }}
        />
      ) : (
        <button type={'button'} className={'iris-home__row-main'} onClick={onSelect} onDoubleClick={onOpen} title={title} aria-current={selected ? 'true' : undefined}>
          <span className={'iris-home__row-dot'} aria-hidden={'true'} />
          <span className={'iris-home__row-title'}>{title}</span>
          {canvasCount > 1 && <span className={'iris-home__row-count'} title={zh ? `${canvasCount} 张画布` : `${canvasCount} canvases`} data-testid={'home-row-canvas-count'}>{zh ? `${canvasCount} 画布` : `${canvasCount} canvases`}</span>}
          <span className={'iris-home__row-time'}>{timelineRelativeTime(project.updatedAt || project.createdAt, zh ? 'zho' : 'en')}</span>
        </button>
      )}
      {!editing && (
        <button type={'button'} className={'iris-home__icon iris-home__row-more iris-flymenu__trigger'} aria-label={zh ? '更多操作' : 'More actions'} aria-haspopup={'menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)} data-testid={'home-row-more'}>
          <MoreHorizontal size={14} />
          <PixelScatter burst={menu.burst} />
        </button>
      )}
      {menu.mounted && (
        <div role={'menu'} className={'isl-pop iris-home__menu iris-flymenu' + (menu.state === 'closing' ? ' is-closing' : '')} data-state={menu.state} data-testid={'home-row-menu'} aria-hidden={menu.state === 'closing' ? 'true' : undefined}>
          {[
            { key: 'open', icon: <ArrowRight size={13} />, label: zh ? '打开' : 'Open', run: () => { setMenuOpen(false); onOpen(); } },
            { key: 'rename', icon: <Pencil size={13} />, label: zh ? '重命名' : 'Rename', run: () => { setMenuOpen(false); setDraft(project.title); setEditing(true); } },
            { key: 'delete', icon: <Trash2 size={13} />, label: zh ? '删除' : 'Delete', run: () => void remove(), danger: true },
          ].map((entry, index) => (
            <button key={entry.key} type={'button'} role={'menuitem'} tabIndex={menu.state === 'closing' ? -1 : undefined} className={'isl-opt iris-flymenu__item' + (entry.danger ? ' iris-home__danger' : '')} style={{ '--i': index } as CSSProperties} onClick={entry.run}>{entry.icon}{entry.label}</button>
          ))}
        </div>
      )}
    </li>
  );
}

export function ProjectHome({ language, onOpenSettings, onOpenProject }: ProjectHomeProps) {
  const zh = language === 'zho';
  const canvasRecords = useWorkflowStore(state => state.projects);
  // 首页按项目显示（多画布的项目只占一格），见 homeModel.homeProjects。
  const projects = useMemo(() => homeProjects(canvasRecords), [canvasRecords]);
  const activeCanvasId = useWorkflowStore(state => state.activeProjectId);
  const activeProjectId = useMemo(() => homeProjectIdOf(canvasRecords, activeCanvasId), [activeCanvasId, canvasRecords]);
  const hydrated = useWorkflowStore(state => state.hydrated);
  const createProject = useWorkflowStore(state => state.createProject);
  const openHub = useStudioHubStore(state => state.openHub);
  const narrow = useMediaQuery('(max-width: 1023px)');

  const items = useMemo(() => buildHomeStrip(projects), [projects]);
  const [selection, setSelection] = useState(() => resolveHomeSelection(items, readHomeSelection(), activeProjectId));
  useEffect(() => {
    // 水合完成 / 项目被删后，选择可能指向不存在的项：回落到默认。
    if (!items.some(item => item.key === selection)) setSelection(resolveHomeSelection(items, readHomeSelection(), activeProjectId));
  }, [activeProjectId, items, selection]);
  useEffect(() => { if (hydrated) writeHomeSelection(selection); }, [hydrated, selection]);
  const selected = items.find(item => item.key === selection) || items[items.length - 2];

  // 侧栏：宽屏默认展开、记住用户选择；窄屏（≤1023px）是覆盖式抽屉，默认收起。
  const [wideSidebarOpen, setWideSidebarOpen] = useState(readSidebarOpen);
  const [narrowSidebarOpen, setNarrowSidebarOpen] = useState(false);
  const sidebarOpen = narrow ? narrowSidebarOpen : wideSidebarOpen;
  const setSidebarOpen = (open: boolean) => {
    if (narrow) { setNarrowSidebarOpen(open); return; }
    setWideSidebarOpen(open);
    try { localStorage.setItem(HOME_SIDEBAR_STORAGE_KEY, String(open)); } catch { /* storage may be unavailable */ }
  };

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const listed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortProjectsByRecent(projects).filter(project => !q || (project.title || '').toLowerCase().includes(q));
  }, [projects, query]);

  // 输入框预填：项目 = 最近一条提示词，示例 = 第一个镜头的提示词，「+」= 空。预填只是建议：用户没改过就不发送。
  const prefill = useMemo(() => {
    if (selected?.kind === 'project') return latestProjectPrompt(selected.project);
    if (selected?.kind === 'sample') {
      const seed = buildSampleCanvasSeed(language);
      return String(seed.nodes.find(node => node.type === 'video')?.metadata.prompt || '');
    }
    return '';
  }, [language, selected]);
  const [prompt, setPrompt] = useState(prefill);
  const [edited, setEdited] = useState(false);
  useEffect(() => { setPrompt(prefill); setEdited(false); }, [prefill, selection]);
  const typedPrompt = edited ? prompt.trim() : '';

  // 卡片交叉淡化：保留上一张直到新卡淡入完成。
  const [layers, setLayers] = useState<Array<{ key: string; leaving: boolean }>>(() => [{ key: selection, leaving: false }]);
  useEffect(() => {
    setLayers(current => {
      if (current.at(-1)?.key === selection) return current;
      return [...current.filter(layer => !layer.leaving).map(layer => ({ ...layer, leaving: true })), { key: selection, leaving: false }];
    });
    const timer = window.setTimeout(() => setLayers(current => current.filter(layer => !layer.leaving)), HOME_CROSSFADE_MS + 40);
    return () => window.clearTimeout(timer);
  }, [selection]);

  // 选择带：把选中格平移到中线（连接线固定在卡片中点正下方）。
  const stripRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const recenter = useCallback(() => {
    const strip = stripRef.current;
    const option = trackRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    // 文件夹卡外面包了一层定位容器（扇面 + × 用），按容器在轨道里的位置居中。
    const tile = option?.closest<HTMLElement>('.iris-home__folder-wrap') || option;
    if (!strip || !tile) return;
    setOffset(strip.clientWidth / 2 - (tile.offsetLeft + tile.offsetWidth / 2));
  }, []);
  useLayoutEffect(() => { recenter(); }, [recenter, selection, items.length]);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(recenter);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [recenter]);

  const fileRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const importFiles = async (files: File[]) => {
    const { media, skipped } = pickHomeMediaFiles(files);
    if (!media.length) { setNotice(zh ? '只支持图片或视频文件' : 'Only image or video files are supported'); return; }
    setNotice('');
    try {
      const title = media.length === 1 ? media[0].name.replace(/\.[^.]+$/, '') : (zh ? `${media.length} 个素材` : `${media.length} files`);
      const result = await createProjectFromMediaFiles(media, title, (done, total) => setBusy(zh ? `正在导入 ${Math.min(done + 1, total)}/${total}…` : `Importing ${Math.min(done + 1, total)}/${total}…`));
      const failed = result.failed + skipped;
      if (failed) setNotice(zh ? `已导入 ${result.imported} 个，${failed} 个未导入` : `Imported ${result.imported}, ${failed} skipped`);
      onOpenProject(result.projectId, typedPrompt || undefined);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy('');
    }
  };

  const openSelected = (item: HomeStripItem | undefined = selected) => {
    if (!item || busy) return;
    if (item.kind === 'project' && item.project) { onOpenProject(item.project.id, typedPrompt || undefined); return; }
    if (item.kind === 'sample') { onOpenProject(createSampleCanvasProject(language), typedPrompt || undefined); return; }
    // 「+」：输入了提示词就新建空白画布并交给 Agent；否则上传图片或视频。
    if (typedPrompt) { onOpenProject(createProject(zh ? '未命名工作流' : 'Untitled workflow'), typedPrompt); return; }
    fileRef.current?.click();
  };
  const startBlank = () => {
    if (busy) return;
    onOpenProject(createProject(zh ? '未命名工作流' : 'Untitled workflow'), typedPrompt || undefined);
  };

  const select = (key: string) => setSelection(key);
  // ←/→ 与回车：首页挂着时整页生效（画布此时不挂载，没有别的全局快捷键）；
  // 焦点在输入框里只在空输入时接管 ←/→；弹窗 / Hub / 菜单打开时不接管。
  const rootRef = useRef<HTMLDivElement>(null);
  const keyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.('[role="dialog"], [role="menu"], [aria-modal="true"]')) return;
    if (useStudioHubStore.getState().open) return;
    const inPrompt = target === promptRef.current;
    if (target && !inPrompt && !rootRef.current?.contains(target) && target !== document.body) return;
    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && (!isEditable(target) || (inPrompt && !prompt))) {
      event.preventDefault();
      setSelection(current => stepHomeSelection(items, current, event.key === 'ArrowLeft' ? -1 : 1));
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && (inPrompt || target === document.body || ['listbox', 'option'].includes(target?.getAttribute('role') || ''))) {
      event.preventDefault();
      openSelected();
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keyRef.current(event);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const onDrop = (event: ReactDragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragOver(false);
    const files = Array.from(event.dataTransfer.files || []);
    if (!files.length) return;
    setSelection(HOME_BLANK_KEY);
    void importFiles(files);
  };

  const selectedTitle = selected?.kind === 'project'
    ? (selected.project?.title || (zh ? '未命名工作流' : 'Untitled workflow'))
    : selected?.kind === 'sample' ? sampleCanvasTitle(language) : (zh ? '空白画布' : 'a blank canvas');
  const metaLine = selected?.kind === 'project' && selected.project
    ? (zh ? `${timelineRelativeTime(selected.project.updatedAt || selected.project.createdAt, 'zho')}改过 · ${selectedTitle}` : `Edited ${timelineRelativeTime(selected.project.updatedAt || selected.project.createdAt, 'en')} · ${selectedTitle}`)
    : selected?.kind === 'sample' ? (zh ? '示例 · 打开会复制一份可编辑的画布' : 'Sample · opens an editable copy')
    : (zh ? '现在 · 新建空白画布' : 'Now · new blank canvas');
  const hasProjects = items.some(item => item.kind === 'project');

  return (
    <div className={'iris-home'} data-testid={'project-home'} data-sidebar={sidebarOpen ? 'open' : 'closed'} data-narrow={narrow ? 'true' : 'false'} ref={rootRef}>
      {/* 背景（参考 Inspora wafer-page）：选中项目最新输出的全幅模糊副本，随选择交叉淡化；没有输出时就是 --app-bg。 */}
      <div className={'iris-home__backdrop'} aria-hidden={'true'} data-testid={'home-backdrop'}>
        {layers.map(layer => {
          const item = items.find(entry => entry.key === layer.key);
          const media = item?.kind === 'project' ? latestProjectMedia(item.project) : null;
          if (!media) return null;
          return (
            <div key={layer.key} className={'iris-home__backdrop-layer' + (layer.leaving ? ' is-leaving' : '')} data-testid={layer.leaving ? undefined : 'home-backdrop-layer'}>
              <HomeMedia media={media} className={'iris-home__backdrop-media'} />
            </div>
          );
        })}
      </div>
      {narrow && sidebarOpen && <button type={'button'} className={'iris-home__scrim'} aria-label={zh ? '收起侧栏' : 'Close sidebar'} onClick={() => setSidebarOpen(false)} />}
      <aside className={'iris-home__sidebar'} aria-label={zh ? '项目侧栏' : 'Project sidebar'} hidden={!sidebarOpen}>
        <div className={'iris-home__brand'}>
          <button type={'button'} className={'iris-home__logo'} aria-label={zh ? '首页' : 'Home'} title={zh ? '首页' : 'Home'} onClick={() => setSelection(resolveHomeSelection(items, readHomeSelection(), activeProjectId))}>
            <img src={import.meta.env.BASE_URL + 'favicon.png'} alt={''} />
            <span>Iris</span>
          </button>
          <button type={'button'} className={'iris-home__icon'} aria-label={zh ? '收起侧栏' : 'Collapse sidebar'} title={zh ? '收起侧栏' : 'Collapse sidebar'} onClick={() => setSidebarOpen(false)}>
            <PanelLeftClose size={15} />
          </button>
        </div>
        <nav className={'iris-home__nav'} aria-label={zh ? '首页导航' : 'Home navigation'}>
          <button type={'button'} className={'iris-home__nav-item' + (selection === HOME_BLANK_KEY ? ' is-active' : '')} onClick={() => { select(HOME_BLANK_KEY); requestAnimationFrame(() => promptRef.current?.focus()); }}><Plus size={14} />{zh ? '新建' : 'New'}</button>
          <button type={'button'} className={'iris-home__nav-item' + (searchOpen ? ' is-active' : '')} aria-expanded={searchOpen} onClick={() => { setSearchOpen(open => !open); if (searchOpen) setQuery(''); }}><Search size={14} />{zh ? '搜索' : 'Search'}</button>
          <button type={'button'} className={'iris-home__nav-item'} onClick={() => openHub('library')}><Images size={14} />{zh ? '资产' : 'Assets'}</button>
          <button type={'button'} className={'iris-home__nav-item'} onClick={() => openHub('skills')}><Sparkles size={14} />Skill</button>
        </nav>
        {searchOpen && (
          <label className={'iris-home__search'}>
            <Search size={12} aria-hidden={'true'} />
            <input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder={zh ? '搜索项目' : 'Search projects'} aria-label={zh ? '搜索项目' : 'Search projects'} onKeyDown={event => { if (event.key === 'Escape') { setQuery(''); setSearchOpen(false); } }} />
            {query && <button type={'button'} className={'iris-home__icon'} aria-label={zh ? '清空' : 'Clear'} onClick={() => setQuery('')}><X size={12} /></button>}
          </label>
        )}
        <div className={'iris-home__section'}>
          <span>{zh ? '项目' : 'Projects'}</span>
          <span className={'iris-home__count'}>{projects.length}</span>
        </div>
        <ul className={'iris-home__projects'} aria-label={zh ? '全部项目' : 'All projects'}>
          {listed.map(project => (
            <ProjectRow
              key={project.id}
              project={project}
              zh={zh}
              selected={selection === homeProjectKey(project.id)}
              onSelect={() => { select(homeProjectKey(project.id)); if (narrow) setSidebarOpen(false); }}
              onOpen={() => onOpenProject(project.id)}
            />
          ))}
          {!listed.length && <li className={'iris-home__empty'}>{projects.length ? (zh ? '没有匹配的项目' : 'No matching projects') : (zh ? '还没有项目' : 'No projects yet')}</li>}
        </ul>
        <div className={'iris-home__foot'}>
          <button type={'button'} className={'iris-home__nav-item'} onClick={onOpenSettings}><Settings size={14} />{zh ? '设置' : 'Settings'}</button>
        </div>
      </aside>

      <main className={'iris-home__stage'}>
        {!sidebarOpen && (
          <button type={'button'} className={'iris-home__reopen'} aria-label={zh ? '展开侧栏' : 'Expand sidebar'} title={zh ? '展开侧栏' : 'Expand sidebar'} onClick={() => setSidebarOpen(true)}>
            <img src={import.meta.env.BASE_URL + 'favicon.png'} alt={''} />
            <PanelLeftOpen size={15} />
          </button>
        )}
        <div className={'iris-home__center'}>
          <div
            className={'iris-home__card' + (selected?.kind === 'blank' ? ' is-drop' : '') + (dragOver ? ' is-dragover' : '')}
            data-testid={'home-card'}
            onDragOver={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragOver(true); } }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false); }}
            onDrop={onDrop}
          >
            {layers.map(layer => {
              const item = items.find(entry => entry.key === layer.key);
              if (!item) return null;
              return (
                <div key={layer.key} className={'iris-home__layer' + (layer.leaving ? ' is-leaving' : '')} data-testid={layer.leaving ? undefined : 'home-card-layer'} aria-hidden={layer.leaving ? 'true' : undefined}>
                  <CardBody item={item} zh={zh} busy={busy} dragOver={dragOver} onUpload={() => fileRef.current?.click()} />
                  {item.kind === 'project' && item.project && !layer.leaving && <HomeFacts project={item.project as HomeProject} zh={zh} />}
                </div>
              );
            })}
            {dragOver && selected?.kind !== 'blank' && !busy && (
              <div className={'iris-home__drop-overlay'} data-testid={'home-drop-overlay'} aria-hidden={'true'}>
                <HomeDropFolder active />
                <strong>{zh ? '松手新建项目' : 'Release to start a project'}</strong>
                <span>{zh ? '图片和视频会放进一张新画布' : 'Images and videos land on a new canvas'}</span>
              </div>
            )}
          </div>
          <span className={'iris-home__connector'} aria-hidden={'true'} />
          <div className={'iris-home__strip'} ref={stripRef}>
            {hasProjects && <span className={'iris-home__edge is-left'}>{zh ? '最近项目' : 'Recent'}</span>}
            <div
              ref={trackRef}
              role={'listbox'}
              tabIndex={0}
              aria-orientation={'horizontal'}
              aria-label={zh ? '项目：最近的项目、空白画布、示例' : 'Projects: recent, blank canvas, sample'}
              aria-activedescendant={'home-tile-' + selection}
              className={'iris-home__track'}
              style={{ transform: `translateX(${Math.round(offset)}px)` }}
              data-testid={'home-strip'}
            >
              {items.map(item => (
                <StripTile key={item.key} item={item} zh={zh} selected={item.key === selection} onSelect={() => select(item.key)} onOpen={() => { select(item.key); openSelected(item); }} />
              ))}
            </div>
          </div>
          <div className={'iris-home__heading'}>
            <p className={'iris-home__meta'} data-testid={'home-meta'}>{metaLine}</p>
            <h1 className={'iris-home__title'}>{(zh ? '开始 ' : 'Start ') + selectedTitle}</h1>
          </div>
          <div className={'iris-home__composer'}>
            <input
              ref={promptRef}
              className={'iris-home__prompt' + (edited ? '' : ' is-suggested')}
              value={prompt}
              placeholder={zh ? '描述你想做的作品' : 'Describe what you want to make'}
              aria-label={zh ? '描述你想做的作品（回车打开并发给 Agent）' : 'Describe what you want to make (Enter opens and sends to the Agent)'}
              onChange={event => { setPrompt(event.target.value); setEdited(true); }}
              onFocus={event => { if (!edited) event.currentTarget.select(); }}
              data-testid={'home-prompt'}
            />
            <button type={'button'} className={'isl-go iris-home__primary'} onClick={() => openSelected()} disabled={Boolean(busy)} data-testid={'home-primary'}>
              {selected?.kind === 'blank' && typedPrompt ? (zh ? '新建并发送 →' : 'Create & send →') : homePrimaryLabel(selected?.kind || 'blank', zh)}
            </button>
          </div>
          <div className={'iris-home__below'}>
            <button type={'button'} className={'iris-home__blank'} onClick={startBlank} disabled={Boolean(busy)}>{zh ? '从空白画布开始 →' : 'Start from a blank canvas →'}</button>
            <p className={'iris-home__hint'} aria-live={'polite'}>
              {notice || (typedPrompt
                ? (zh ? '回车：打开画布，并把这句话发给项目的 Agent' : 'Enter: open the canvas and send this to the project Agent')
                : (zh ? '← / → 切换 · 回车打开' : '← / → to switch · Enter to open'))}
            </p>
          </div>
        </div>
        <input
          ref={fileRef}
          type={'file'}
          accept={'image/*,video/*'}
          multiple
          hidden
          data-testid={'home-file-input'}
          onChange={event => {
            const files = Array.from(event.target.files || []);
            event.target.value = '';
            if (files.length) void importFiles(files);
          }}
        />
      </main>
    </div>
  );
}
