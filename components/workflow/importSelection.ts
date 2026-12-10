import type { WorkflowProject } from './types';

/**
 * 导入媒体（文件、共享素材）后的选中：保持导入前的选中，不选中新导入的节点。
 *
 * add_node 默认把新节点设为选中；导入多张图时最后一张就一直被选中，Agent 抽屉的「选中即上下文」会把它
 * 自动作为 @引用（连同画面）带进下一条消息，白花 token（Agent 压测 S3）。导入前选中的节点仍存在时原样保留。
 */
export function keepSelectionAfterImport(project: WorkflowProject, previousSelection: readonly string[] | undefined): WorkflowProject {
  const ids = new Set(project.nodes.map(node => node.id));
  const kept = (previousSelection || []).filter(id => ids.has(id));
  const current = project.selectedNodeIds || [];
  if (current.length === kept.length && current.every((id, index) => id === kept[index])) return project;
  return { ...project, selectedNodeIds: kept };
}
