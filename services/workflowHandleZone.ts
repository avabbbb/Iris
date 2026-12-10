/**
 * 连接吸附区（.workflow-handle-zone）的尺寸：唯一来源。
 *
 * 吸附区从节点左右边各伸出一段（outer），再往节点内覆盖 12px（inner）。伸出多少按设备的主指针决定
 * （2026-12-10 用户决定「响应式布局适配多种设备」）：
 * - 鼠标 / 触控板（pointer: fine）：40px。指针准，40px 足够从边上拉线，也刚好盖住静止时离边 30px 的 ⊕ 把手；
 * - 触屏 / 手写笔（pointer: coarse）：72px，手指要大的命中区。
 *
 * 一键整理、Agent 自动落位、iris_canvas_layout 的横向间距都取 2 × outer + 24：相邻两节点的出口区与入口区之间
 * 至少留 24px，从出口拖线不会被右邻节点的入口截走（基线 S3「不能连接节点自身」）。
 * CSS 读自定义属性 --wf-handle-zone（installWorkflowHandleZoneCssVar 写到 :root），没写时按 72px 兜底。
 */

export type WorkflowPointerKind = 'fine' | 'coarse';

/** 鼠标 / 触控板的吸附区伸出宽度（px）。 */
export const WORKFLOW_HANDLE_ZONE_FINE = 40;
/** 触屏 / 手写笔的吸附区伸出宽度（px）。 */
export const WORKFLOW_HANDLE_ZONE_COARSE = 72;
/** 吸附区伸进节点内的宽度（px）。 */
export const WORKFLOW_HANDLE_ZONE_INNER = 12;
/** 相邻节点两侧吸附区之间至少留的空隙（px）。 */
export const WORKFLOW_HANDLE_ZONE_CLEARANCE = 24;
/** CSS 自定义属性名。 */
export const WORKFLOW_HANDLE_ZONE_CSS_VAR = '--wf-handle-zone';
export const WORKFLOW_COARSE_POINTER_QUERY = '(pointer: coarse)';

type MatchMediaLike = (query: string) => { matches: boolean; addEventListener?: (type: 'change', listener: () => void) => void; removeEventListener?: (type: 'change', listener: () => void) => void };

function defaultMatchMedia(): MatchMediaLike | undefined {
  return typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia.bind(globalThis) as MatchMediaLike : undefined;
}

/** 当前设备的主指针类型；没有 matchMedia（Node / 测试）时按 fine。 */
export function workflowPointerKind(matchMedia: MatchMediaLike | undefined = defaultMatchMedia()): WorkflowPointerKind {
  try {
    return matchMedia?.(WORKFLOW_COARSE_POINTER_QUERY).matches ? 'coarse' : 'fine';
  } catch {
    return 'fine';
  }
}

/** 吸附区伸出节点边的宽度（px）。 */
export function workflowHandleZoneOuter(kind: WorkflowPointerKind = workflowPointerKind()): number {
  return kind === 'coarse' ? WORKFLOW_HANDLE_ZONE_COARSE : WORKFLOW_HANDLE_ZONE_FINE;
}

/** 左右相邻节点的横向间距：2 × 吸附区 + 24（fine 104px，coarse 168px）。 */
export function workflowLayoutGapX(kind: WorkflowPointerKind = workflowPointerKind()): number {
  return workflowHandleZoneOuter(kind) * 2 + WORKFLOW_HANDLE_ZONE_CLEARANCE;
}

/**
 * 把当前设备的吸附区宽度写到 root 的 --wf-handle-zone，并在主指针类型变化（外接鼠标 / 平板切换）时更新。
 * 返回取消监听的函数。
 */
export function installWorkflowHandleZoneCssVar(
  root: { style: { setProperty: (name: string, value: string) => void } } | undefined = typeof document !== 'undefined' ? document.documentElement : undefined,
  matchMedia: MatchMediaLike | undefined = defaultMatchMedia(),
): () => void {
  if (!root) return () => undefined;
  const apply = () => root.style.setProperty(WORKFLOW_HANDLE_ZONE_CSS_VAR, workflowHandleZoneOuter(workflowPointerKind(matchMedia)) + 'px');
  apply();
  let query: ReturnType<MatchMediaLike> | undefined;
  try { query = matchMedia?.(WORKFLOW_COARSE_POINTER_QUERY); } catch { query = undefined; }
  query?.addEventListener?.('change', apply);
  return () => query?.removeEventListener?.('change', apply);
}

/**
 * 两节点的吸附区仍然重叠时（手动摆得很近），出口优先：按下点同时落在别的节点的出口区里，
 * 返回那个节点的 id，由画布改成从它的出口拉线；否则 null。
 */
export function sourceHandleOwnerAt(
  clientX: number,
  clientY: number,
  excludeNodeId: string,
  doc: { elementsFromPoint?: (x: number, y: number) => Element[] } | undefined = typeof document !== 'undefined' ? document : undefined,
): string | null {
  const stack = doc?.elementsFromPoint?.(clientX, clientY) ?? [];
  for (const element of stack) {
    const zone = element.closest?.('.workflow-handle-zone--source');
    if (!zone) continue;
    const owner = zone.closest('[data-workflow-node-id]')?.getAttribute('data-workflow-node-id');
    if (owner && owner !== excludeNodeId) return owner;
  }
  return null;
}
