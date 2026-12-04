// 项目首页（logo → 首页）的纯数据层：一条选择带 = 最近项目 · 「+」空白画布 · 示例。
// 不存第二份项目：项目全部来自 Workflow store（components/workflow/store.ts），这里只排序、选默认、找封面。
import type { ImageFilters } from '../../types';
import type { WorkflowArtifactRef, WorkflowNode, WorkflowProject } from '../workflow/types';
import { projectGroups } from '../workflow/projectCanvases';

export type HomeItemKind = 'project' | 'blank' | 'sample';

export interface HomeStripItem {
  key: string;
  kind: HomeItemKind;
  project?: WorkflowProject;
}

export const HOME_BLANK_KEY = 'blank';
export const HOME_SAMPLE_KEY = 'sample';
/** 首页「上次选中」只是极小的界面配置，放 localStorage（业务数据仍在 IndexedDB）。 */
export const HOME_SELECTION_STORAGE_KEY = 'iris.home.selection.v1';
export const HOME_SIDEBAR_STORAGE_KEY = 'iris.home.sidebarOpen.v1';
/** 选择带里最多放几个最近项目；完整列表在左侧栏。 */
export const HOME_RECENT_LIMIT = 12;

export const homeProjectKey = (id: string) => `project:${id}`;

function updatedAtOf(project: WorkflowProject) {
  const time = Date.parse(project.updatedAt || project.createdAt || '');
  return Number.isFinite(time) ? time : 0;
}

/**
 * 首页按「项目」显示（一个项目多张画布，components/workflow/projectCanvases.ts）：每个项目一条只读的显示投影——
 * id / title 取第一张画布（打开、重命名、删除都按它），updatedAt 取全部画布里最近的一次，nodes 是全部画布的节点
 * （最近改过的画布排在最后，封面 / 预填因此取到整个项目最新的输出）。canvasCount 给信息卡用。不要把投影写回 store。
 */
export type HomeProject = WorkflowProject & { canvasCount: number; canvasIds: string[] };

export function homeProjects(projects: WorkflowProject[]): HomeProject[] {
  return projectGroups(projects).map(group => {
    const byRecent = [...group.canvases].sort((a, b) => updatedAtOf(a) - updatedAtOf(b));
    return {
      ...group.head,
      updatedAt: group.updatedAt,
      nodes: group.canvases.length > 1 ? byRecent.flatMap(canvas => canvas.nodes) : group.head.nodes,
      canvasCount: group.canvases.length,
      canvasIds: group.canvases.map(canvas => canvas.id),
    };
  });
}

/**
 * 首页小地图画哪张画布：项目里最近改过的那张（多画布项目的 nodes 是全部画布拼起来的，位置会互相重叠，不能直接画）。
 * records 是 store 里全部画布；找不到就退回项目投影自己。
 */
export function homePreviewCanvas(project: WorkflowProject | null | undefined, records: readonly WorkflowProject[]): Pick<WorkflowProject, 'id' | 'nodes' | 'connections' | 'updatedAt'> | null {
  if (!project) return null;
  const ids = (project as Partial<HomeProject>).canvasIds?.length ? (project as HomeProject).canvasIds : [project.id];
  const byId = new Map(records.map(record => [record.id, record]));
  const canvases = ids.map(id => byId.get(id)).filter((canvas): canvas is WorkflowProject => Boolean(canvas));
  if (!canvases.length) return project;
  return canvases.reduce((best, canvas) => (updatedAtOf(canvas) > updatedAtOf(best) ? canvas : best));
}

/** 某张画布所在项目在首页的 id（项目第一张画布的 id）。 */
export function homeProjectIdOf(projects: WorkflowProject[], canvasId: string | null | undefined): string | null {
  if (!canvasId) return null;
  return projectGroups(projects).find(group => group.canvases.some(canvas => canvas.id === canvasId))?.head.id || null;
}

/** 项目按最近修改排序（新的在前），供侧栏列表用。 */
export function sortProjectsByRecent(projects: WorkflowProject[]): WorkflowProject[] {
  return [...projects].sort((a, b) => updatedAtOf(b) - updatedAtOf(a));
}

/**
 * 「最近」一行的顺序（2026-12-03 content-first）：用户的作品在前、最新的最靠左（阅读起点），然后「+」空白画布，最后示例。
 */
export function buildHomeStrip(projects: WorkflowProject[]): HomeStripItem[] {
  const recent = sortProjectsByRecent(projects).slice(0, HOME_RECENT_LIMIT);
  // 已经开过示例（选择带里有一张示例画布）：不再并排放第二张同名的「示例」入口，打开那张就是继续示例。
  const sampleOpened = recent.some(project => isSampleProject(project));
  return [
    // 时间从左往右流向「现在」（TapNow）：最旧的在最左，最近改过的紧挨着「+」。
    ...[...recent].reverse().map(project => ({ key: homeProjectKey(project.id), kind: 'project' as const, project })),
    { key: HOME_BLANK_KEY, kind: 'blank' },
    ...(sampleOpened ? [] : [{ key: HOME_SAMPLE_KEY, kind: 'sample' as const }]),
  ];
}

/** 这个项目是「用奶蛙做一个 LOGO」示例画布（有示例照片节点）。和 naiFamilySampleLogoTrack.isSampleLogoCanvas 同一个判据，这里不引入教程模块。 */
export function isSampleProject(project: Pick<WorkflowProject, 'nodes'>): boolean {
  return (project.nodes || []).some(node => node.metadata?.sampleRole === 'naiwa-logo:photo' && node.isVisible !== false);
}

/**
 * 选中哪一项：上次的选择仍存在就恢复；否则选当前活动项目；再否则选最近的项目；没有项目时选「+」。
 * 上次选中的项目已不在选择带里（被删除或挤出最近 12 个）时，同样回落。有作品时不恢复「+」——落点永远是用户的作品（content first）。
 */
export function resolveHomeSelection(items: HomeStripItem[], saved: string | null | undefined, activeProjectId: string | null | undefined): string {
  const projects = items.filter(item => item.kind === 'project');
  if (saved && items.some(item => item.key === saved) && !(saved === HOME_BLANK_KEY && projects.length)) return saved;
  if (activeProjectId) {
    const key = homeProjectKey(activeProjectId);
    if (items.some(item => item.key === key)) return key;
  }
  return projects.at(-1)?.key || HOME_BLANK_KEY; // 最近的项目紧挨着「+」，在最右
}

/** ←/→：在选择带里移动，到两端停住（不循环）。 */
export function stepHomeSelection(items: HomeStripItem[], current: string, delta: -1 | 1): string {
  const index = items.findIndex(item => item.key === current);
  if (index < 0) return items[0]?.key || HOME_BLANK_KEY;
  const next = Math.min(items.length - 1, Math.max(0, index + delta));
  return items[next].key;
}

export interface HomeProjectMedia {
  type: 'image' | 'video';
  /** 设为项目封面的图片（多半是 logo / 方图）：整张放进卡片、不裁切。 */
  fit?: 'contain';
  /** 图片节点上原地调过的色（node.metadata.filters，如新手示例 LOGO 的「反相」深色底）：首页照样显示调过的样子。 */
  filters?: Partial<ImageFilters>;
  storageKey?: string;
  href?: string;
  artifactRef?: WorkflowArtifactRef;
  posterStorageKey?: string;
  poster?: string;
  name?: string;
}

function hasMedia(node: WorkflowNode) {
  const meta = node.metadata || {};
  return Boolean(meta.storageKey || meta.href || meta.artifactRef);
}

/**
 * 项目的「最新输出」：设为封面的那个节点；否则最后一个有媒体、未失败、未在导入 / 生成中的图片或视频节点（节点按落盘顺序追加）。
 * 没有就返回 null，首页显示安静的占位。
 */
export function latestProjectMedia(project: Pick<WorkflowProject, 'nodes'> | null | undefined): HomeProjectMedia | null {
  const nodes = project?.nodes || [];
  // 「设为项目封面」的节点优先（新手示例最后一步就是这个）；没有就用最新输出。
  const cover = nodes.findIndex(node => node.metadata?.projectCover && (node.type === 'image' || node.type === 'video') && hasMedia(node) && node.metadata.status !== 'error');
  const order = [...nodes.keys(), ...(cover >= 0 ? [cover] : [])]; // 从后往前看：封面排在最后 = 最先看
  for (let at = order.length - 1; at >= 0; at -= 1) {
    const node = nodes[order[at]];
    if (node.type !== 'image' && node.type !== 'video') continue;
    const meta = node.metadata || {};
    if (meta.status === 'error' || meta.status === 'loading' || meta.uploading) continue;
    if (!hasMedia(node)) continue;
    return {
      type: node.type === 'video' ? 'video' : 'image',
      ...(meta.projectCover && node.type === 'image' ? { fit: 'contain' as const } : {}),
      ...(node.type === 'image' && meta.filters && Object.keys(meta.filters).length ? { filters: meta.filters } : {}),
      storageKey: meta.storageKey,
      href: meta.href,
      artifactRef: meta.artifactRef,
      posterStorageKey: meta.posterStorageKey,
      poster: meta.poster,
      name: meta.name || node.title,
    };
  }
  return null;
}

/** 项目里的素材数：有媒体（本地存储 / 链接 / 生成产物）的图片、视频、音频节点；失败的不算。首页信息卡用。 */
export function homeProjectAssetCount(project: Pick<WorkflowProject, 'nodes'> | null | undefined): number {
  return (project?.nodes || []).filter(node => (node.type === 'image' || node.type === 'video' || node.type === 'audio')
    && node.metadata?.status !== 'error' && hasMedia(node)).length;
}

/** 项目里最近一条写过的提示词，用作首页输入框的预填建议（没有就留空，只显示占位）。 */
export function latestProjectPrompt(project: Pick<WorkflowProject, 'nodes'> | null | undefined): string {
  const nodes = project?.nodes || [];
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const prompt = nodes[index].metadata?.prompt;
    if (typeof prompt === 'string' && prompt.trim()) return prompt.trim();
  }
  return '';
}

export function homePrimaryLabel(kind: HomeItemKind, zh: boolean): string {
  if (kind === 'project') return zh ? '接着做 →' : 'Continue →';
  if (kind === 'sample') return zh ? '打开示例 →' : 'Open sample →';
  return zh ? '上传图片或视频' : 'Upload image or video';
}

export function readHomeSelection(): string | null {
  try { return localStorage.getItem(HOME_SELECTION_STORAGE_KEY); } catch { return null; }
}

export function writeHomeSelection(key: string) {
  try { localStorage.setItem(HOME_SELECTION_STORAGE_KEY, key); } catch { /* storage may be unavailable */ }
}
