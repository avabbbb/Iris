// 首页「+」格：把拖入 / 选择的图片或视频变成一个新画布。
// 入库走画布同一条 ingestWorkflowMedia（同一存储、同一封面 / 转码逻辑），建项目走 store.createProject，不另起管线。
import { nanoid } from 'nanoid';
import { createWorkflowNode } from '../workflow/constants';
import { fitWorkflowMediaSize, ingestWorkflowMedia, releaseWorkflowMediaRecord, workflowMediaType, type WorkflowMediaRecord } from '../workflow/media';
import { useWorkflowStore } from '../workflow/store';
import { workflowFitOnOpen } from '../workflow/templates';
import type { WorkflowNode } from '../workflow/types';

export function pickHomeMediaFiles(files: File[]): { media: File[]; skipped: number } {
  const media = files.filter(file => {
    try {
      const type = workflowMediaType(file);
      return type === 'image' || type === 'video';
    } catch { return false; }
  });
  return { media, skipped: files.length - media.length };
}

export async function createProjectFromMediaFiles(
  files: File[],
  title: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ projectId: string; imported: number; failed: number }> {
  const records: WorkflowMediaRecord[] = [];
  let failed = 0;
  for (let index = 0; index < files.length; index += 1) {
    onProgress?.(index, files.length);
    try {
      records.push(await ingestWorkflowMedia(files[index]));
    } catch {
      failed += 1;
    }
  }
  onProgress?.(files.length, files.length);
  if (!records.length) throw new Error('没有可导入的图片或视频');
  let x = 0;
  const nodes: WorkflowNode[] = records.map(record => {
    const { type, warning: _warning, pendingPreview: _pending, ...metadata } = record;
    const size = fitWorkflowMediaSize(type, record.naturalWidth, record.naturalHeight);
    const node = {
      ...createWorkflowNode(nanoid(), type, { x, y: 0 }, { ...metadata, status: 'success' }),
      ...size,
      freeResize: false,
      title: record.name || type,
    };
    x += size.width + 48;
    return node;
  });
  try {
    const projectId = useWorkflowStore.getState().createProject(title, { nodes, connections: [] });
    workflowFitOnOpen.add(projectId);
    return { projectId, imported: records.length, failed };
  } finally {
    // 节点已落进项目（或创建失败）：交还 pending 引用，由 prune 按项目引用回收。
    records.forEach(record => releaseWorkflowMediaRecord(record.storageKey));
  }
}


