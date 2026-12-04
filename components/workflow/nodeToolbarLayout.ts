// 节点工具条的「渐进披露」排版（2026-12-04，参考 LibTV 画布）：
// 常用动作 = 图标 + 短文字露出；不常用的收进「更多」；下载 / 全屏这类通用动作只露图标，放在最右。
// 节点在屏幕上变窄时按顺序退：① 全部带文字 → ② 仍带文字，把最不常用的挪进「更多」（至少留 2 个带文字的）
// → ③ 去掉文字只留图标 → ④ 图标也挤不下就继续挪进「更多」。工具条永远不比可用宽度宽（只剩「更多」时除外）。
// 纯函数：宽度按设计尺寸估算（36px 图标键、12px 字、2px 间距），jsdom 和真浏览器给出同一个结果，测试可以直接断言。

export interface NodeToolbarSlot {
  key: string;
  /** 露出时显示的短文字（「调色」「抠图」）；没有就用完整名。 */
  text: string;
  /** primary = 有文字的常用动作；icon = 只露图标（下载 / 全屏 / 标签…）。 */
  kind: 'primary' | 'icon';
  /** 退无可退时也不挪走（停止 / 重试这种当下状态）。 */
  pinned?: boolean;
}

export interface NodeToolbarPlan {
  /** 常用动作带不带文字。 */
  labels: boolean;
  /** 留在工具条上的 slot key（其余挪进「更多」，按挪走的先后排在菜单最前）。 */
  visible: string[];
  moved: string[];
  /** 估算宽度（px），守卫测试用。 */
  width: number;
}

/** 设计尺寸：与 WorkflowToolbarActions / WorkflowToolbarMenu 的 class 对齐（h-9 w-9、px-2.5 gap-1.5、12px 字、chevron 12px）。 */
export const NODE_TOOLBAR_METRICS = {
  icon: 36,
  /** 有文字的键：左右 10 + 图标 18 + 间距 6 + 字宽 + 边框 2（真浏览器量出来「调色」= 70px）。 */
  labelledBase: 46,
  cjk: 12,
  latin: 7,
  /** 「更多 ▾」比普通有字键多 chevron 与间距（量出来 88px）。 */
  chevron: 18,
  gap: 2,
  /** 外壳内边距 4×2 + 边框 1×2。 */
  chrome: 10,
  /** 分隔线 1px + 左右 margin 2px + 它自己也占一个 flex 间距。 */
  divider: 7,
} as const;

/** 带文字这一档至少留几个常用动作；再少就整排改成只露图标（文字少了反而难认）。 */
export const MIN_LABELLED = 2;

export function nodeToolbarTextWidth(text: string): number {
  let width = 0;
  for (const char of text) width += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(char) ? NODE_TOOLBAR_METRICS.cjk : NODE_TOOLBAR_METRICS.latin;
  return Math.ceil(width);
}

function slotWidth(slot: NodeToolbarSlot, labels: boolean) {
  return slot.kind === 'primary' && labels ? NODE_TOOLBAR_METRICS.labelledBase + nodeToolbarTextWidth(slot.text) : NODE_TOOLBAR_METRICS.icon;
}

/** 一排工具条的估算宽度：常用动作 · 「更多」 │ 图标动作。 */
export function nodeToolbarWidth(slots: readonly NodeToolbarSlot[], labels: boolean, moreText: string, hasMore = true): number {
  const m = NODE_TOOLBAR_METRICS;
  const items = slots.reduce((sum, slot) => sum + slotWidth(slot, labels), 0);
  const more = hasMore ? (labels ? m.labelledBase + nodeToolbarTextWidth(moreText) + m.chevron : m.icon) : 0;
  const count = slots.length + (hasMore ? 1 : 0);
  const hasIcons = slots.some(slot => slot.kind === 'icon');
  const hasLead = slots.some(slot => slot.kind === 'primary') || hasMore;
  return m.chrome + items + more + Math.max(0, count - 1) * m.gap + (hasIcons && hasLead ? m.divider : 0);
}

/**
 * 在 available 宽度里排一排工具条。dropOrder = 挤不下时先挪走谁（最不常用的排前面）；不在里面的最后才挪，pinned 永远不挪。
 * available 不给（Infinity）= 不受限，全部带文字露出。
 */
export function planNodeToolbar(slots: readonly NodeToolbarSlot[], options: { available?: number; moreText: string; dropOrder?: readonly string[] }): NodeToolbarPlan {
  const available = options.available && Number.isFinite(options.available) ? options.available : Infinity;
  const fit = (list: readonly NodeToolbarSlot[], labels: boolean) => nodeToolbarWidth(list, labels, options.moreText) <= available;
  if (fit(slots, true)) return { labels: true, visible: slots.map(slot => slot.key), moved: [], width: nodeToolbarWidth(slots, true, options.moreText) };
  const order = [
    ...(options.dropOrder || []).filter(key => slots.some(slot => slot.key === key)),
    ...slots.slice().reverse().map(slot => slot.key).filter(key => !(options.dropOrder || []).includes(key)),
  ].filter(key => !slots.find(slot => slot.key === key)?.pinned);
  const primaries = (list: readonly NodeToolbarSlot[]) => list.filter(slot => slot.kind === 'primary').length;
  // ② 还带文字：先把最不常用的挪进「更多」，但至少留 MIN_LABELLED 个带文字的常用动作和一个图标动作（通常是下载）。
  let kept = slots.slice();
  const moved: string[] = [];
  for (const key of order) {
    if (fit(kept, true)) break;
    const slot = kept.find(item => item.key === key);
    if (!slot) continue;
    if (slot.kind === 'primary' && primaries(kept) <= MIN_LABELLED) continue;
    if (slot.kind === 'icon' && kept.filter(item => item.kind === 'icon').length <= 1) continue; // 下载这类通用图标至少留一个
    kept = kept.filter(item => item.key !== key);
    moved.push(key);
  }
  if (fit(kept, true) && primaries(kept) >= Math.min(MIN_LABELLED, primaries(slots))) return { labels: true, visible: kept.map(slot => slot.key), moved, width: nodeToolbarWidth(kept, true, options.moreText) };
  // ③ 只留图标（全部回来）→ ④ 还挤不下就按同样的顺序挪进「更多」。
  kept = slots.slice();
  moved.length = 0;
  for (const key of order) {
    if (fit(kept, false)) break;
    kept = kept.filter(slot => slot.key !== key);
    moved.push(key);
  }
  return { labels: false, visible: kept.map(slot => slot.key), moved, width: nodeToolbarWidth(kept, false, options.moreText) };
}
