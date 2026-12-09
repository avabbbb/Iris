import type { WorkflowNode } from './types';

// 文字节点的正文。正文字段是 metadata.content；早期子 Agent 的 write_note 写在 metadata.text，读回时兜底，不迁移旧数据。
export function textNodeContent(metadata: WorkflowNode['metadata'] | undefined): string {
  const record = (metadata || {}) as { content?: unknown; text?: unknown };
  if (typeof record.content === 'string' && record.content) return record.content;
  return typeof record.text === 'string' ? record.text : '';
}
