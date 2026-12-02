// 一个项目 = 一组有序画布（2026-12-01 用户更正：项目里不止一张画布）。
// 不另建项目表：每张画布仍是 Workflow store 里一条 WorkflowProject，同一项目的画布共用 groupId（缺省 = 自己的 id）。
// 这里只放纯函数：分组、排序、命名、新建画布、删除第一张画布后把下一张提为项目头。
import { nanoid } from 'nanoid';
import { INITIAL_WORKFLOW_VIEWPORT } from './constants';
import type { WorkflowProject } from './types';

export const projectGroupOf = (canvas: Pick<WorkflowProject, 'id' | 'groupId'>): string => canvas.groupId || canvas.id;

function timeOf(value: string | undefined) {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? time : 0;
}

function byCanvasOrder(a: WorkflowProject, b: WorkflowProject) {
  return (a.canvasOrder ?? 0) - (b.canvasOrder ?? 0) || timeOf(a.createdAt) - timeOf(b.createdAt) || a.id.localeCompare(b.id);
}

/** 某个项目（按任意一张画布的 id 或 groupId）的全部画布，按顺序。 */
export function projectCanvases(projects: WorkflowProject[], canvasOrGroupId: string | null | undefined): WorkflowProject[] {
  if (!canvasOrGroupId) return [];
  const anchor = projects.find(project => project.id === canvasOrGroupId);
  const groupId = anchor ? projectGroupOf(anchor) : canvasOrGroupId;
  return projects.filter(project => projectGroupOf(project) === groupId).sort(byCanvasOrder);
}

export interface ProjectGroupView {
  groupId: string;
  /** 第一张画布：它的 id 代表这个项目，它的 title 是项目名。 */
  head: WorkflowProject;
  canvases: WorkflowProject[];
  /** 全部画布里最近的修改时间。 */
  updatedAt: string;
}

/** 按项目分组（顺序 = 每个项目第一次出现的位置）。 */
export function projectGroups(projects: WorkflowProject[]): ProjectGroupView[] {
  const order: string[] = [];
  const buckets = new Map<string, WorkflowProject[]>();
  projects.forEach(project => {
    const groupId = projectGroupOf(project);
    if (!buckets.has(groupId)) { buckets.set(groupId, []); order.push(groupId); }
    buckets.get(groupId)!.push(project);
  });
  return order.map(groupId => {
    const canvases = buckets.get(groupId)!.sort(byCanvasOrder);
    const latest = canvases.reduce((best, canvas) => (timeOf(canvas.updatedAt || canvas.createdAt) > timeOf(best.updatedAt || best.createdAt) ? canvas : best), canvases[0]);
    return { groupId, head: canvases[0], canvases, updatedAt: latest.updatedAt || latest.createdAt };
  });
}

/** 画布的显示名：第一张画布用 canvasTitle（没有就用项目名），其他画布用 title。 */
export function canvasLabel(canvas: Pick<WorkflowProject, 'title' | 'canvasTitle'>): string {
  return canvas.canvasTitle || canvas.title;
}

/** 在 anchor 所在项目末尾新建一张空画布（只是一条新的 WorkflowProject，背景模式沿用项目头）。 */
export function buildProjectCanvas(projects: WorkflowProject[], anchorId: string, title?: string, now = new Date().toISOString()): WorkflowProject | null {
  const canvases = projectCanvases(projects, anchorId);
  if (!canvases.length) return null;
  const head = canvases[0];
  const order = Math.max(...canvases.map(canvas => canvas.canvasOrder ?? 0)) + 1;
  return {
    id: nanoid(),
    title: title?.trim() || `画布 ${canvases.length + 1}`,
    nodes: [],
    connections: [],
    selectedNodeIds: [],
    viewport: { ...INITIAL_WORKFLOW_VIEWPORT },
    backgroundMode: head.backgroundMode,
    agentSessions: [],
    activeAgentSessionId: null,
    draftLog: [],
    draftChangeSets: [],
    draftRedoStack: [],
    draftVersion: 1,
    workflowMutationReceipts: [],
    groupId: projectGroupOf(head),
    canvasOrder: order,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 删掉一些画布之后：某项目的第一张画布被删、但还剩别的画布时，把剩下的第一张提为项目头——
 * 它接过项目名（title），自己原来的名字挪进 canvasTitle。其余字段（节点、会话、revision）一律不动。
 */
export function promoteProjectHeads(before: WorkflowProject[], after: WorkflowProject[]): WorkflowProject[] {
  const oldHeads = new Map(projectGroups(before).map(group => [group.groupId, group.head]));
  const promoted = new Map<string, Pick<WorkflowProject, 'title' | 'canvasTitle'>>();
  projectGroups(after).forEach(group => {
    const oldHead = oldHeads.get(group.groupId);
    if (!oldHead || oldHead.id === group.head.id) return;
    promoted.set(group.head.id, { title: oldHead.title, canvasTitle: canvasLabel(group.head) });
  });
  if (!promoted.size) return after;
  return after.map(project => (promoted.has(project.id) ? { ...project, ...promoted.get(project.id)! } : project));
}

// 每个项目上次打开的画布（极小配置，放 localStorage；只记 groupId → 画布 id）。从首页重新打开项目时回到这张画布，
// 而不是总落在第一张画布上。读不到 / 画布已删时回到第一张画布。
export const LAST_PROJECT_CANVAS_KEY = 'iris.project.lastCanvas.v1';

function readLastCanvasMap(): Record<string, string> {
  try {
    const raw = globalThis.localStorage?.getItem(LAST_PROJECT_CANVAS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, string> : {};
  } catch {
    return {};
  }
}

/** 记下某项目当前打开的画布。 */
export function rememberProjectCanvas(projects: WorkflowProject[], canvasId: string | null | undefined): void {
  if (!canvasId) return;
  const canvas = projects.find(project => project.id === canvasId);
  if (!canvas) return;
  const groupId = projectGroupOf(canvas);
  const map = readLastCanvasMap();
  if (map[groupId] === canvasId) return;
  map[groupId] = canvasId;
  try { globalThis.localStorage?.setItem(LAST_PROJECT_CANVAS_KEY, JSON.stringify(map)); } catch { /* 存不了就只是回到第一张画布 */ }
}

/** 打开项目时该落在哪张画布：上次打开的那张（仍存在时），否则第一张；找不到项目时原样返回。 */
export function resolveProjectEntryCanvas(projects: WorkflowProject[], canvasOrGroupId: string): string {
  const canvases = projectCanvases(projects, canvasOrGroupId);
  if (!canvases.length) return canvasOrGroupId;
  const remembered = readLastCanvasMap()[projectGroupOf(canvases[0])];
  return canvases.some(canvas => canvas.id === remembered) ? remembered : canvases[0].id;
}
