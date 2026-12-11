import { buildCssFilter } from '../ImageFilterPanel';
import { ArrowRight, ChevronDown, ImagePlus, Images, Loader2, Upload, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Search, Settings, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent as ReactDragEvent } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { listBrowserAgentSessions } from '../../services/browserAgentKernel';
import { requestUiConfirm } from '../../services/uiConfirm';
import { useStudioHubStore } from '../../stores/useStudioHubStore';
import { useWorkflowMediaUrl } from '../workflow/media';
import { createSampleCanvasProject, sampleCanvasTitle } from '../workflow/sampleProject';
import { CanvasMiniPreview } from './CanvasMiniPreview';
import type { MiniPreviewGraph } from './miniPreviewPlan';
import { useWorkflowStore } from '../workflow/store';
import { SAMPLE_LOGO_FACES, SAMPLE_LOGO_PROMPT, buildSampleCanvasSeed, sampleLogoAssetHref, sampleLogoFaceLabel, sampleLogoMarkFile } from '../workflow/templates';
import { timelineRelativeTime } from '../workflow/timeline';
import type { WorkflowConnection, WorkflowNode, WorkflowProject } from '../workflow/types';
import { canvasLabel } from '../workflow/projectCanvases';
import {
  HOME_BLANK_KEY,
  HOME_SIDEBAR_STORAGE_KEY,
  buildHomeStrip,
  homeProjectIdOf,
  homePreviewCanvas,
  isSampleProject,
  homeProjects,
  homePrimaryLabel,
  homeProjectKey,
  homeProjectAssetCount,
  latestProjectMedia,
  readHomeSelection,
  resolveHomeSelection,
  sortProjectsByRecent,
  stepHomeSelection,
  writeHomeSelection,
  type HomeProject,
  type HomeProjectMedia,
  type HomeStripItem,
} from './homeModel';
import { PixelScatter, useFlyingMenu } from './FlyingMenu';
import { HomePixelHorizon } from './HomePixelHorizon';
import { HomeNaiwaBackdrop } from './HomeNaiwaBackdrop';
import { BrailleLoader } from '../ui/BrailleLoader';
import { createProjectFromMediaFiles, pickHomeMediaFiles } from './homeUpload';
import { brandLogoImg } from '../../utils/brandLogo';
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
  const filter = buildCssFilter(media.filters);
  // 原地调过色的图（如示例 logo 的「反相」深色底）：filter 只给图本身，外框保留卡片的深色底——
  // CSS filter 会连元素自己的背景一起反相，直接挂在带背景的 <img> 上，深色卡片会变成浅灰框。
  if (filter) {
    return (
      <span className={className} data-fit={media.fit} style={{ display: 'block' }}>
        <img src={source.url} alt={media.name || ''} draggable={false} style={{ display: 'block', width: '100%', height: '100%', objectFit: media.fit === 'contain' ? 'contain' : 'cover', filter }} />
      </span>
    );
  }
  return <img className={className} src={source.url} alt={media.name || ''} draggable={false} data-fit={media.fit} />;
}

/**
 * 示例「用奶蛙做一个 LOGO」做完时的画布（还没打开过示例时，首页给它画小地图用）：上传的照片 → 奶蛙 logo 节点，
 * 节点首图是第一张原画，另外两张是它的候选（画布上的斜叠卡）。三张都是用户给的原画（黑线白底），原样显示、不加任何滤镜。
 */
const sampleGraphCache = new Map<string, MiniPreviewGraph>();
export function sampleMiniGraph(language: string): MiniPreviewGraph {
  const zh = language === 'zho';
  const cached = sampleGraphCache.get(language);
  if (cached) return cached;
  const [photo] = buildSampleCanvasSeed(language).nodes;
  const [first, ...rest] = SAMPLE_LOGO_FACES.map(face => ({ face, href: sampleLogoAssetHref(sampleLogoMarkFile(face)) }));
  const logo: WorkflowNode = {
    id: 'home-sample-logo',
    type: 'image',
    title: zh ? '示例 · 奶蛙 logo' : 'Sample · Naiwa logo',
    position: { x: photo.position.x + photo.width + 100, y: photo.position.y },
    width: photo.width,
    height: photo.height,
    isVisible: true,
    isLocked: false,
    metadata: {
      href: first.href,
      status: 'success',
      sampleRole: 'naiwa-logo:logo',
      alternates: rest.map(mark => ({ id: 'home-sample-' + mark.face, type: 'image' as const, title: sampleLogoFaceLabel(mark.face, zh ? 'zho' : 'en'), metadata: { href: mark.href, status: 'success' as const } })),
    },
  };
  const connection: WorkflowConnection = { id: 'home-sample-edge', fromNodeId: photo.id, toNodeId: logo.id };
  const graph = { nodes: [photo, logo], connections: [connection] };
  sampleGraphCache.set(language, graph);
  return graph;
}

/** 选择带里一项的小地图数据：项目 = 最近改过的那张画布；示例 = 做完的示例画布；「+」没有。 */
function usePreviewGraph(item: HomeStripItem | undefined, language: string): MiniPreviewGraph | null {
  const records = useWorkflowStore(state => state.projects);
  return useMemo(() => {
    if (!item) return null;
    if (item.kind === 'sample') return sampleMiniGraph(language);
    if (item.kind !== 'project') return null;
    return homePreviewCanvas(item.project, records);
  }, [item, records, language]);
}

/** 卡片里小地图后面的「封面雾」（TapNow 同款）：项目封面放大、重度模糊、压暗，只做氛围；节点、连线、点阵永远清晰。 */
function HeroHaze({ graph }: { graph: MiniPreviewGraph }) {
  // 示例：雾取上传的照片（暖黄），不拿黑线白底的 logo 原画去糊——logo 只在节点里原样出现。
  const media = latestProjectMedia({ nodes: graph.nodes.filter(node => node.metadata?.sampleRole !== 'naiwa-logo:logo') as WorkflowNode[] });
  if (!media) return null;
  return <span className={'iris-home__haze'} aria-hidden={'true'} data-testid={'home-card-haze'}><HomeMedia media={{ ...media, filters: undefined }} className={'iris-home__haze-media'} /></span>;
}

/**
 * 焦点预览（2026-12-04 小地图）：选中的作品画成它的画布小地图——真实节点位置、真缩略图、连线；后面一层封面雾。
 * 「+」不是虚线拖放框：只是一张安静的新画布，拖放在整页任何地方都能接（拖动时才出现提示）。
 */
function CardBody({ item, zh, busy, onUpload }: { item: HomeStripItem; zh: boolean; busy: string; onUpload: () => void }) {
  const graph = usePreviewGraph(item, zh ? 'zho' : 'en');
  if (item.kind === 'blank') {
    // 「+」（TapNow）：整张大卡就是上传区——拖进来或点一下选文件；「从空白画布开始」在下面的操作行。
    return (
      <button type={'button'} className={'iris-home__new'} data-testid={'home-new'} onClick={onUpload} disabled={Boolean(busy)}>
        <span className={'iris-home__new-ghosts'} aria-hidden={'true'}><i /><i /><i /></span>
        {busy ? <Loader2 size={20} className={'animate-spin'} aria-hidden={'true'} /> : <Upload size={18} strokeWidth={1.75} aria-hidden={'true'} />}
        <strong>{busy || (zh ? '把图片或视频拖到这里' : 'Drop images or videos here')}</strong>
        {!busy && <span>{zh ? '或点击上传' : 'or click to upload'}</span>}
      </button>
    );
  }
  const sample = item.kind === 'sample' || Boolean(item.project && isSampleProject(item.project));
  const title = item.kind === 'sample' ? sampleCanvasTitle(zh ? 'zho' : 'en') : (item.project?.title || (zh ? '未命名工作流' : 'Untitled workflow'));
  const count = graph?.nodes.filter(node => node.isVisible !== false && !node.parentId).length || 0;
  return (
    <div className={'iris-home__preview'} data-testid={item.kind === 'sample' ? 'home-sample-live-preview' : 'home-preview'}>
      {graph && <HeroHaze graph={graph} />}
      <CanvasMiniPreview
        graph={graph || { nodes: [] }}
        variant={'hero'}
        label={zh ? `${title} 的画布预览，${count} 个节点` : `Canvas preview of ${title}, ${count} nodes`}
        emptyLabel={{ title: zh ? '空画布' : 'Empty canvas', note: zh ? '打开后从一句话或一张图开始' : 'Open it and start from a sentence or an image' }}
      />
      {sample && <span className={'iris-home__badge'}>{zh ? '示例' : 'Sample'}</span>}
    </div>
  );
}

function BackdropLayer({ item, leaving, language }: { item: HomeStripItem | undefined; leaving: boolean; language: string }) {
  const graph = usePreviewGraph(item, language);
  if (!graph || !latestProjectMedia({ nodes: graph.nodes as WorkflowNode[] })) return null;
  return (
    <div className={'iris-home__backdrop-layer' + (leaving ? ' is-leaving' : '')} data-testid={leaving ? undefined : 'home-backdrop-layer'}>
      <CanvasMiniPreview graph={graph} variant={'backdrop'} className={'iris-home__backdrop-media'} />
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
 * 「最近」一行里的作品格（2026-12-03）：真封面缩略图 + 下方完整标题（两行内不截断），多画布的项目在封面后叠出纸边；
 * 悬停时项目里的画布以圆角缩略图从封面上沿扇形抽出（--spring-snappy ≈330ms），减弱动效时直接出现。
 */
function FolderTile({ item, selected, zh, onSelect, onOpen, onPeek }: { item: HomeStripItem; selected: boolean; zh: boolean; onSelect: () => void; onOpen: () => void; onPeek?: () => void }) {
  const records = useWorkflowStore(state => state.projects);
  const ids = (item.project as HomeProject | undefined)?.canvasIds || (item.project ? [item.project.id] : []);
  const canvases = useMemo(() => {
    const byId = new Map(records.map(record => [record.id, record]));
    return ids.map(id => byId.get(id)).filter((canvas): canvas is WorkflowProject => Boolean(canvas));
  }, [records, ids.join('|')]);
  const [hover, setHover] = useState(false);
  const open = hover && canvases.length > 1;
  const label = item.project?.title || (zh ? '未命名工作流' : 'Untitled workflow');
  const graph = usePreviewGraph(item, zh ? 'zho' : 'en');
  const shown = canvases.slice(-4);
  return (
    <span
      role={'presentation'}
      className={'iris-home__folder-wrap'}
      data-open={open ? 'true' : 'false'}
      data-stack={canvases.length > 1 ? 'true' : 'false'}
      onMouseEnter={() => { setHover(true); onPeek?.(); }}
      onMouseLeave={() => setHover(false)}
    >
      <button
        type={'button'}
        role={'option'}
        id={'home-tile-' + item.key}
        aria-selected={selected}
        aria-label={zh ? `${label}（${canvases.length} 张画布）` : `${label} (${canvases.length} canvases)`}
        tabIndex={-1}
        data-kind={item.kind}
        className={'iris-home__tile iris-home__folder' + (selected ? ' is-selected' : '')}
        onClick={onSelect}
        onDoubleClick={onOpen}
        data-testid={'home-folder'}
      >
        <span className={'iris-home__tile-thumb'} aria-hidden={'true'}>
          <CanvasMiniPreview graph={graph || { nodes: [] }} variant={'tile'} />
          {item.project && isSampleProject(item.project) ? <span className={'iris-home__badge is-tile'}>{zh ? '示例' : 'Sample'}</span> : null}
        </span>
        <span className={'iris-home__fan'} aria-hidden={'true'}>
          {open && shown.map((canvas, index) => <CanvasThumb key={canvas.id} canvas={canvas} index={index} count={shown.length} />)}
        </span>
        <span className={'iris-home__tile-label'}>
          <span className={'iris-home__folder-name'}>{label}</span>
          {canvases.length > 1 && <span className={'iris-home__folder-count'}>{zh ? `${canvases.length} 张画布` : `${canvases.length} canvases`}</span>}
        </span>
      </button>
    </span>
  );
}

function StripTile({ item, selected, zh, onSelect, onOpen, onPeek }: { item: HomeStripItem; selected: boolean; zh: boolean; onSelect: () => void; onOpen: () => void; onPeek?: () => void }) {
  const graph = usePreviewGraph(item, zh ? 'zho' : 'en');
  if (item.kind === 'project') return <FolderTile item={item} selected={selected} zh={zh} onSelect={onSelect} onOpen={onOpen} onPeek={onPeek} />;
  const label = item.kind === 'blank' ? (zh ? '现在：空白画布' : 'Now: blank canvas') : (zh ? '示例：' : 'Sample: ') + sampleCanvasTitle(zh ? 'zho' : 'en');
  const caption = item.kind === 'blank' ? (zh ? '新建' : 'New') : sampleCanvasTitle(zh ? 'zho' : 'en');
  return (
    <span role={'presentation'} className={'iris-home__folder-wrap'} onMouseEnter={onPeek}>
      <button
        type={'button'}
        role={'option'}
        id={'home-tile-' + item.key}
        aria-selected={selected}
        aria-label={label}
        tabIndex={-1}
        data-kind={item.kind}
        className={'iris-home__tile' + (selected ? ' is-selected' : '')}
        onClick={onSelect}
        onDoubleClick={onOpen}
      >
        <span className={'iris-home__tile-thumb'} aria-hidden={'true'}>
          {item.kind === 'blank'
            ? <Plus size={20} strokeWidth={1.75} />
            : <><CanvasMiniPreview graph={graph || { nodes: [] }} variant={'tile'} /><span className={'iris-home__badge is-tile'}>{zh ? '示例' : 'Sample'}</span></>}
        </span>
        <span className={'iris-home__tile-label'}><span className={'iris-home__folder-name'}>{caption}</span></span>
      </button>
    </span>
  );
}

/** 侧栏行首的小封面（没有输出时是一块安静的色块），让列表读起来是「作品」而不是一串灰字。 */
function RowThumb({ project }: { project: WorkflowProject }) {
  const media = latestProjectMedia(project);
  return <span className={'iris-home__row-thumb'} aria-hidden={'true'}>{media ? <HomeMedia media={media} className={'iris-home__row-media'} /> : null}</span>;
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
          <RowThumb project={project} />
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
  // 水合前选择带只有「+」和示例：水合完成时按真实作品重新选一次（落点是用户的作品，不是空白画布）。
  useEffect(() => {
    if (hydrated) setSelection(resolveHomeSelection(items, readHomeSelection(), activeProjectId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);
  useEffect(() => { if (hydrated) writeHomeSelection(selection); }, [hydrated, selection]);
  const selected = items.find(item => item.key === selection) || items[items.length - 2];
  // 悬停预览（TapNow）：指到货架上哪一格，大卡和标题就先换成它；移出货架回到选中项。输入框只跟选中项走，不会被悬停冲掉。
  const [peek, setPeek] = useState<string | null>(null);
  const shownKey = peek && items.some(item => item.key === peek) ? peek : (selected?.key || selection);
  const shown = items.find(item => item.key === shownKey) || selected;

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

  // 标题即输入框（TapNow，2026-12-04）：项目 = 「接着做 [项目名]」后面空着等你说想改什么；示例 = 示例里问 Agent 的那句；「+」= 空（灰字占位）。预填只是建议：用户没改过就不发送。
  const prefill = useMemo(() => {
    if (selected?.kind === 'sample') return language === 'zho' ? SAMPLE_LOGO_PROMPT.zho : SAMPLE_LOGO_PROMPT.eng;
    return '';
  }, [language, selected]);
  const [prompt, setPrompt] = useState(prefill);
  const [edited, setEdited] = useState(false);
  useEffect(() => { setPrompt(prefill); setEdited(false); }, [prefill, selection]);
  const typedPrompt = edited ? prompt.trim() : '';

  // 卡片交叉淡化：保留上一张直到新卡淡入完成。
  const [layers, setLayers] = useState<Array<{ key: string; leaving: boolean }>>(() => [{ key: shownKey, leaving: false }]);
  useEffect(() => {
    setLayers(current => {
      if (current.at(-1)?.key === shownKey) return current;
      return [...current.filter(layer => !layer.leaving).map(layer => ({ ...layer, leaving: true })), { key: shownKey, leaving: false }];
    });
    const timer = window.setTimeout(() => setLayers(current => current.filter(layer => !layer.leaving)), HOME_CROSSFADE_MS + 40);
    return () => window.clearTimeout(timer);
  }, [shownKey]);

  // 货架（TapNow）：整排横穿舞台，选中格永远在正中、卡片正下方——换选中项时整排平移（CSS 250ms expo-out）。
  const trackRef = useRef<HTMLDivElement>(null);
  const shelfRef = useRef<HTMLDivElement>(null);
  const [trackX, setTrackX] = useState(0);
  useLayoutEffect(() => {
    const place = () => {
      const shelf = shelfRef.current;
      const track = trackRef.current;
      const thumb = track?.querySelector<HTMLElement>('[aria-selected="true"] .iris-home__tile-thumb');
      if (!shelf || !track || !thumb) return;
      // 量格子缩略图本身（不是外层包裹）：去掉轨道此刻的平移量，得到它在轨道里的中心，再让它落到货架正中。
      const matrix = getComputedStyle(track).transform;
      const moved = typeof DOMMatrixReadOnly === 'function' && matrix && matrix !== 'none' ? new DOMMatrixReadOnly(matrix).m41 : 0;
      const t = thumb.getBoundingClientRect();
      const base = shelf.getBoundingClientRect();
      const inTrack = t.left + t.width / 2 - base.left - moved;
      setTrackX(Math.round(base.width / 2 - inTrack));
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [selection, items.length, sidebarOpen, hydrated]);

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
  // 拖放在整页任何地方都能接；只有拖着文件经过时才出现提示（dragenter / dragleave 计数，子元素间移动不闪）。
  const dragDepth = useRef(0);
  const hasFiles = (event: ReactDragEvent<HTMLElement>) => Array.from(event.dataTransfer?.types || []).includes('Files');
  const dragHandlers = {
    onDragEnter: (event: ReactDragEvent<HTMLElement>) => { if (!hasFiles(event)) return; event.preventDefault(); dragDepth.current += 1; setDragOver(true); },
    onDragOver: (event: ReactDragEvent<HTMLElement>) => { if (!hasFiles(event)) return; event.preventDefault(); if (!dragOver) setDragOver(true); },
    onDragLeave: (event: ReactDragEvent<HTMLElement>) => {
      if (!dragOver) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      const to = event.relatedTarget as Node | null;
      if (!dragDepth.current || !to || !rootRef.current?.contains(to)) { dragDepth.current = 0; setDragOver(false); }
    },
    onDrop: (event: ReactDragEvent<HTMLElement>) => {
      event.preventDefault();
      dragDepth.current = 0;
      setDragOver(false);
      const files = Array.from(event.dataTransfer?.files || []);
      if (!files.length) return;
      setSelection(HOME_BLANK_KEY);
      void importFiles(files);
    },
  };

  const selectedTitle = shown?.kind === 'project'
    ? (shown.project?.title || (zh ? '未命名工作流' : 'Untitled workflow'))
    : shown?.kind === 'sample' ? sampleCanvasTitle(language) : (zh ? '空白画布' : 'a blank canvas');
  const hasProjects = items.some(item => item.kind === 'project');
  const hasTemplates = items.some(item => item.kind === 'sample');

  // 细线（TapNow）：从大卡底边中点连到货架上正在显示的那一格，像「从架子上拎起来」。按格子实际位置量，窗口变化 / 滚动时重算。
  const centerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [wire, setWire] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  useEffect(() => {
    const measure = () => {
      const root = centerRef.current;
      const card = cardRef.current;
      const tile = trackRef.current?.querySelector<HTMLElement>(`[id="home-tile-${shownKey}"] .iris-home__tile-thumb`);
      if (!root || !card || !tile) { setWire(null); return; }
      const base = root.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      const t = tile.getBoundingClientRect();
      if (!c.width || !t.width) { setWire(null); return; }
      setWire({ x1: c.left + c.width / 2 - base.left, y1: c.bottom - base.top, x2: t.left + t.width / 2 - base.left, y2: t.top - base.top - 2 });
    };
    // 整排平移时细线下端跟着格子走（逐帧量），停下后自然拉直；减弱动效时只量一次。
    measure();
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const until = performance.now() + 420;
    const follow = () => { measure(); if (performance.now() < until) raf = requestAnimationFrame(follow); };
    if (!reduce) raf = requestAnimationFrame(follow);
    const late = window.setTimeout(measure, 460);
    window.addEventListener('resize', measure);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(late); window.removeEventListener('resize', measure); };
  }, [shownKey, trackX, items.length, sidebarOpen, hydrated]);

  // 项目名词块（TapNow「换一个项目」）：点一下列出最近的项目和改动时间，选一个就换过去。
  const [chipOpen, setChipOpen] = useState(false);
  const chipRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!chipOpen) return;
    const close = (event: MouseEvent) => { if (!chipRef.current?.contains(event.target as Node)) setChipOpen(false); };
    const esc = (event: KeyboardEvent) => { if (event.key === 'Escape') setChipOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [chipOpen]);
  useEffect(() => setChipOpen(false), [selection]);
  const recentProjects = useMemo(() => sortProjectsByRecent(projects).slice(0, 8), [projects]);
  // 悬停别的格子时标题先换成它（静态预览）；正在打字时不换，免得把你的话冲掉。
  const peeking = Boolean(peek && shown && selected && shown.key !== selected.key && !edited);
  const projectName = (item: HomeStripItem | undefined) => item?.project?.title || (zh ? '未命名工作流' : 'Untitled workflow');
  const samplePrompt = zh ? SAMPLE_LOGO_PROMPT.zho : SAMPLE_LOGO_PROMPT.eng;
  const blankPlaceholder = zh ? '想做一张什么样的图？' : 'What do you want to make?';
  const kicker = shown?.kind === 'sample' ? sampleCanvasTitle(language) : '';
  const headline = peeking ? (
    <h1 key={'peek-' + shownKey} className={'iris-home__title is-peek'} title={selectedTitle}>
      {shown?.kind === 'project' && <><span className={'iris-home__lead'}>{zh ? '接着做' : 'Continue'}</span><span className={'iris-home__chip is-static'}>{projectName(shown)}</span></>}
      {shown?.kind === 'sample' && <span className={'iris-home__title-text'}>{samplePrompt}</span>}
      {shown?.kind === 'blank' && <span className={'iris-home__title-text is-ghost'}>{blankPlaceholder}</span>}
      <span className={'iris-home__caret'} aria-hidden={'true'} data-testid={'home-caret'} />
    </h1>
  ) : (
    <h1 key={'live-' + selection} className={'iris-home__title is-live'} title={selectedTitle} onMouseDown={event => { const target = event.target as HTMLElement; if (target === promptRef.current || target.closest('.iris-home__chip-wrap')) return; event.preventDefault(); promptRef.current?.focus(); }}>
      {selected?.kind === 'project' && (
        <>
          <span className={'iris-home__lead'}>{zh ? '接着做' : 'Continue'}</span>
          <span className={'iris-home__chip-wrap'} ref={chipRef}>
            <button type={'button'} className={'iris-home__chip'} aria-haspopup={'listbox'} aria-expanded={chipOpen} onClick={() => setChipOpen(open => !open)} data-testid={'home-project-chip'}>
              {projectName(selected)}<ChevronDown size={14} aria-hidden={'true'} />
            </button>
            {chipOpen && (
              <div className={'isl-pop iris-home__chip-menu'} role={'listbox'} aria-label={zh ? '换一个项目' : 'Switch project'} data-testid={'home-project-menu'}>
                <span className={'iris-home__chip-head'}>{zh ? '换一个项目' : 'Switch project'}</span>
                {recentProjects.map(project => {
                  const key = homeProjectKey(project.id);
                  return (
                    <button key={key} type={'button'} role={'option'} aria-selected={key === selection} className={'isl-opt iris-home__chip-opt'} onClick={() => { select(key); setChipOpen(false); requestAnimationFrame(() => promptRef.current?.focus()); }}>
                      <span className={'iris-home__chip-name'}>{project.title || (zh ? '未命名工作流' : 'Untitled workflow')}</span>
                      <span className={'iris-home__chip-time'}>{timelineRelativeTime(project.updatedAt || project.createdAt, zh ? 'zho' : 'en')}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </span>
        </>
      )}
      <span className={'iris-home__field'} data-value={(prompt || (selected?.kind === 'project' ? '' : blankPlaceholder)) + ' '}>
        <input
          ref={promptRef}
          className={'iris-home__prompt' + (edited ? '' : ' is-suggested')}
          value={prompt}
          size={1}
          placeholder={selected?.kind === 'project' ? (zh ? '，想改点什么？' : ', what should change?') : blankPlaceholder}
          aria-label={selected?.kind === 'project'
            ? (zh ? `接着做「${projectName(selected)}」：想改什么直接打字（回车打开并发给 Agent）` : `Continue “${projectName(selected)}”: type what to change (Enter opens and sends to the Agent)`)
            : (zh ? '描述你想做的作品（回车打开并发给 Agent）' : 'Describe what you want to make (Enter opens and sends to the Agent)')}
          aria-describedby={'home-keys-hint'}
          onChange={event => { setPrompt(event.target.value); setEdited(true); }}
          onFocus={event => { if (!edited && prompt) event.currentTarget.select(); }}
          data-testid={'home-prompt'}
        />
      </span>
      {!prompt && <span className={'iris-home__caret'} aria-hidden={'true'} data-testid={'home-caret'} />}
    </h1>
  );

  return (
    // 入场（照 TapNow 首页）：水合前只有一个居中的小点阵 loader（120ms 后才出现，快的时候不闪）；水合后整页一次淡入上移，
    // 侧栏项目列表最后到；标题末尾一个闪烁的光标，底部像素地平线一直轻轻闪。减弱动效：全部静止、直接出现。首页没有奶蛙角色（操作行下方的奶蛙大笑 ASCII 点阵只是背景动画，HomeNaiwaBackdrop；减弱动效时静止）。
    <div className={'iris-home'} lang={zh ? 'zh' : 'en'} data-testid={'project-home'} data-entrance={hydrated ? 'in' : 'boot'} data-sidebar={sidebarOpen ? 'open' : 'closed'} data-narrow={narrow ? 'true' : 'false'} data-dragover={dragOver ? 'true' : undefined} ref={rootRef} {...dragHandlers}>
      {!hydrated && (
        <div className={'iris-home__boot'} role={'status'} data-testid={'home-boot'}>
          <BrailleLoader size={16} label={zh ? '正在打开' : 'Opening'} />
        </div>
      )}
      {/* 背景（2026-12-04）：选中项目画布小地图的全幅模糊副本（只有带缩略图的节点块），随选择交叉淡化；
          画布里还没有图片 / 视频时就是 --app-bg。不再是一张放大的封面。 */}
      <div className={'iris-home__backdrop'} aria-hidden={'true'} data-testid={'home-backdrop'}>
        {layers.map(layer => <BackdropLayer key={layer.key} item={items.find(entry => entry.key === layer.key)} leaving={layer.leaving} language={language} />)}
      </div>
      {narrow && sidebarOpen && <button type={'button'} className={'iris-home__scrim'} aria-label={zh ? '收起侧栏' : 'Close sidebar'} onClick={() => setSidebarOpen(false)} />}
      <aside className={'iris-home__sidebar'} aria-label={zh ? '项目侧栏' : 'Project sidebar'} hidden={!sidebarOpen}>
        <div className={'iris-home__brand'}>
          <button type={'button'} className={'iris-home__logo'} aria-label={zh ? '首页' : 'Home'} title={zh ? '首页' : 'Home'} onClick={() => setSelection(resolveHomeSelection(items, readHomeSelection(), activeProjectId))}>
            <img {...brandLogoImg(28)} />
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
        <HomePixelHorizon />
        {!sidebarOpen && (
          <button type={'button'} className={'iris-home__reopen'} aria-label={zh ? '展开侧栏' : 'Expand sidebar'} title={zh ? '展开侧栏' : 'Expand sidebar'} onClick={() => setSidebarOpen(true)}>
            <img {...brandLogoImg(24)} />
            <PanelLeftOpen size={15} />
          </button>
        )}
        <div className={'iris-home__center'} ref={centerRef}>
          <section className={'iris-home__focus'} aria-label={zh ? '当前作品' : 'Current work'}>
            <div ref={cardRef} className={'iris-home__card' + (shown?.kind === 'blank' ? ' is-new' : '')} data-kind={shown?.kind} data-testid={'home-card'}>
              {shown && shown.kind !== 'blank' && (
                // 点卡片 = 打开（TapNow：悬停卡片底边出现一颗按钮）。键盘可达，回车 / 空格打开；读屏念出要打开的作品。
                <button type={'button'} className={'iris-home__card-open'} onClick={() => openSelected(shown)} disabled={Boolean(busy)} aria-label={(zh ? '打开画布：' : 'Open canvas: ') + selectedTitle} data-testid={'home-card-open'}>
                  <span className={'iris-home__card-hint'} aria-hidden={'true'}>{shown.kind === 'sample' ? (zh ? '打开示例' : 'Open sample') : (zh ? '接着做' : 'Continue')}<ArrowRight size={13} /></span>
                </button>
              )}
              {layers.map(layer => {
                const item = items.find(entry => entry.key === layer.key);
                if (!item) return null;
                return (
                  <div key={layer.key} className={'iris-home__layer' + (layer.leaving ? ' is-leaving' : '')} data-testid={layer.leaving ? undefined : 'home-card-layer'} aria-hidden={layer.leaving ? 'true' : undefined}>
                    <CardBody item={item} zh={zh} busy={busy} onUpload={() => fileRef.current?.click()} />
                  </div>
                );
              })}
            </div>
          </section>
          {wire && (
            <svg className={'iris-home__wire'} aria-hidden={'true'} data-testid={'home-wire'}>
              <path d={`M ${wire.x1} ${wire.y1} C ${wire.x1} ${(wire.y1 + wire.y2) / 2}, ${wire.x2} ${(wire.y1 + wire.y2) / 2}, ${wire.x2} ${wire.y2}`} />
              <circle cx={wire.x1} cy={wire.y1} r={2.5} />
              <circle cx={wire.x2} cy={wire.y2} r={2.5} />
            </svg>
          )}
          <div className={'iris-home__shelf'} ref={shelfRef}>
            <HomeNaiwaBackdrop />
            <span className={'iris-home__zone is-left'} aria-hidden={'true'}>{hasProjects ? (zh ? '最近项目' : 'Recent') : (zh ? '开始' : 'Start')}</span>
            <div className={'iris-home__shelf-clip'}>
            <div
              ref={trackRef}
              role={'listbox'}
              tabIndex={0}
              aria-orientation={'horizontal'}
              aria-label={zh ? '项目：最近的项目、空白画布、示例' : 'Projects: recent, blank canvas, sample'}
              aria-activedescendant={'home-tile-' + selection}
              className={'iris-home__track'}
              data-testid={'home-strip'}
              onMouseLeave={() => setPeek(null)}
              style={{ '--home-track-x': trackX + 'px' } as CSSProperties}
            >
              {items.map(item => (
                <StripTile key={item.key} item={item} zh={zh} selected={item.key === selection} onPeek={undefined /* TapNow：悬停只冒名牌，不换大卡（逐帧核对） */} onSelect={() => { setPeek(null); select(item.key); }} onOpen={() => { select(item.key); openSelected(item); }} />
              ))}
            </div>
            </div>
            <span className={'iris-home__zone is-right'} aria-hidden={'true'}>{hasTemplates ? (zh ? '模板' : 'Templates') : ''}</span>
          </div>
          <div className={'iris-home__caption'}>
            {shown?.kind === 'project' && shown.project
              ? <HomeFacts key={shown.key} project={shown.project as HomeProject} zh={zh} />
              : kicker ? <p key={shownKey} className={'iris-home__meta'} data-testid={'home-meta'}>{kicker}</p> : null}
            {headline}
          </div>
          {/* 操作行（TapNow）：左边「从空白画布开始」，右边上传和主按钮；没有单独的输入框——标题本身就能打字。 */}
          <div className={'iris-home__actions'}>
            <button type={'button'} className={'iris-home__from-blank'} onClick={startBlank} disabled={Boolean(busy)} data-testid={'home-from-blank'}>{zh ? '从空白画布开始' : 'Start from a blank canvas'}<ArrowRight size={13} aria-hidden={'true'} /></button>
            <span className={'iris-home__actions-gap'} />
            <button type={'button'} className={'iris-home__attach'} onClick={() => fileRef.current?.click()} disabled={Boolean(busy)} aria-label={zh ? '上传图片或视频（新建项目）' : 'Upload image or video (new project)'} title={zh ? '上传图片或视频' : 'Upload image or video'} data-testid={'home-attach'}>
              <Plus size={17} strokeWidth={1.75} aria-hidden={'true'} />
            </button>
            <button type={'button'} className={'isl-go iris-home__primary'} onClick={() => openSelected()} disabled={Boolean(busy)} data-testid={'home-primary'}>
              {selected?.kind === 'blank' && typedPrompt ? (zh ? '开始制作 →' : 'Start →') : homePrimaryLabel(selected?.kind || 'blank', zh)}
            </button>
          </div>
          <p className={'iris-home__notice'} aria-live={'polite'} data-testid={'home-notice'}>{notice}</p>
          <span id={'home-keys-hint'} className={'iris-home__sr'}>{zh ? '← / → 切换作品，回车打开' : '← / → to switch work, Enter to open'}</span>
        </div>
        {dragOver && (
          <div className={'iris-home__drop-overlay'} data-testid={'home-drop-overlay'} aria-hidden={'true'}>
            <span className={'iris-home__drop-mark'}><ImagePlus size={22} strokeWidth={1.75} /></span>
            <strong>{zh ? '松手新建项目' : 'Release to start a project'}</strong>
            <span>{zh ? '图片和视频会放进一张新画布' : 'Images and videos land on a new canvas'}</span>
          </div>
        )}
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
