// 「打开示例」的唯一实现：起始页（WorkflowStartScreen）与项目首页的示例格共用。
// 示例数据由 buildSampleCanvasSeed 生成，节点标题都带「示例」前缀；每次打开都是一份新的可编辑副本。
import { useWorkflowStore } from './store';
import { buildSampleCanvasSeed, workflowFitOnOpen } from './templates';

export function sampleCanvasTitle(language: string): string {
  return buildSampleCanvasSeed(language).title;
}

export function createSampleCanvasProject(language: string): string {
  const sample = buildSampleCanvasSeed(language);
  const id = useWorkflowStore.getState().createProject(sample.title, { nodes: sample.nodes, connections: sample.connections });
  workflowFitOnOpen.add(id);
  return id;
}
