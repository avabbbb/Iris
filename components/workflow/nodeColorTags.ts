import type { WorkflowNodeColorTag } from './types';

/** 节点颜色标签：节点工具条「标签」菜单与右键菜单共用这一份（metadata.colorTag）。 */
export const WORKFLOW_TAG_SWATCHES: ReadonlyArray<{ id: WorkflowNodeColorTag; color: string; zho: string; en: string }> = [
  { id: 'rose', color: '#e8615a', zho: '珊瑚红', en: 'Rose' },
  { id: 'amber', color: '#f5b91c', zho: '琥珀黄', en: 'Amber' },
  { id: 'mint', color: '#19c8b9', zho: '薄荷绿', en: 'Mint' },
  { id: 'sky', color: '#3b82f6', zho: '天青蓝', en: 'Sky' },
  { id: 'violet', color: '#8b5cf6', zho: '暮光紫', en: 'Violet' },
  { id: 'slate', color: '#64748b', zho: '石板灰', en: 'Slate' },
];

/** 按 id 取色板项；未知 / 空标签返回 undefined（旧数据里可能存着不认识的字符串）。 */
export function workflowTagSwatch(tag: string | undefined | null) {
  if (!tag) return undefined;
  return WORKFLOW_TAG_SWATCHES.find(swatch => swatch.id === tag);
}
