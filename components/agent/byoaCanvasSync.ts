// BYOA 多模态素材落盘桥接：将外部 Agent（Codex / Claude Code / DSH 等）自带 GenAI 产出的
// 真实二进制图片 / 视频 / 音频经本机 Bridge `/agent-inbox/:assetId/content` 拉回浏览器 IndexedDB，
// 并以单一权威（applyWorkflowDraftChangeSet）落成 Iris 画布持久节点（不存 base64，不移动用户已有节点）。
import { nanoid } from 'nanoid';
import { applyWorkflowDraftChangeSet } from '../workflow/draftAuthority';
import { createWorkflowNode } from '../workflow/constants';
import { ingestWorkflowMedia } from '../workflow/media';
import { useWorkflowStore } from '../workflow/store';
import type { WorkflowNodeType } from '../workflow/types';
import { pushAgentGroup } from '../../stores/useAgentGroupInboxStore';
import type { PartitionedAssetRecord } from '../../services/agentAssetLineage';
import { fetchByoaAssetBlob, type ByoaSharedTurn } from '../../services/localExecBridgeClient';
import type { ManagedAgentConnection } from '../../services/managedAgentConnection';

function mapAssetKindToNodeType(kind: PartitionedAssetRecord['kind']): WorkflowNodeType {
  if (kind === 'video') return 'video';
  if (kind === 'audio') return 'audio';
  if (kind === 'image') return 'image';
  return 'text';
}

export async function promoteByoaAssetToCanvas(
  projectId: string,
  asset: PartitionedAssetRecord,
  options: {
    attachToChat?: boolean;
    connection?: ManagedAgentConnection | null;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<{ ok: true; nodeId: string; title: string; downloadedBytes: number } | { ok: false; error: string }> {
  const store = useWorkflowStore.getState();
  const project = store.projects.find(item => item.id === projectId);
  if (!project) return { ok: false, error: '找不到当前画布项目。' };

  const nodeType = mapAssetKindToNodeType(asset.kind);
  let storageKey = asset.storageKey;
  let mimeType = asset.mimeType;
  let bytes = asset.bytes || 0;
  let naturalWidth: number | undefined;
  let naturalHeight: number | undefined;

  if (!storageKey && (nodeType === 'image' || nodeType === 'video' || nodeType === 'audio')) {
    const pulled = await fetchByoaAssetBlob(asset.assetId, options.connection, options.fetchImpl);
    if (pulled.ok === false) {
      return { ok: false, error: pulled.error };
    }
    const file = new File([pulled.blob], asset.filename, { type: pulled.mimeType || asset.mimeType || 'application/octet-stream' });
    const media = await ingestWorkflowMedia(file);
    storageKey = media.storageKey;
    mimeType = media.mimeType || pulled.mimeType;
    bytes = media.bytes || pulled.blob.size;
    naturalWidth = media.naturalWidth;
    naturalHeight = media.naturalHeight;
  }

  const maxX = project.nodes.length > 0
    ? Math.max(...project.nodes.map(n => n.position.x + (n.width || 320)))
    : 40;
  const baseY = project.nodes.length > 0 ? project.nodes[0].position.y : 120;
  const node = createWorkflowNode(`byoa_${nanoid(8)}`, nodeType, { x: Math.round(maxX + 120), y: Math.round(baseY) }, {
    name: asset.filename,
    origin: 'agent',
    status: 'success',
    ...(storageKey ? { storageKey } : {}),
    ...(mimeType ? { mimeType } : {}),
    ...(bytes ? { bytes } : {}),
    ...(naturalWidth ? { naturalWidth } : {}),
    ...(naturalHeight ? { naturalHeight } : {}),
    ...(asset.lineage?.prompt ? { prompt: asset.lineage.prompt } : {}),
    ...(nodeType === 'text' ? { content: asset.lineage?.prompt || asset.filename } : {}),
  });
  node.title = `${asset.filename} · ${asset.origin}`;

  const applied = applyWorkflowDraftChangeSet(project, {
    actor: 'agent',
    intent: `从外部 BYOA（${asset.origin}）收入多模态素材「${asset.filename}」`,
    ops: [{ type: 'add_node', node }],
  });
  if (applied.ok === false) {
    return { ok: false, error: applied.error.message };
  }
  store.updateProject(projectId, applied.project);

  if (options.attachToChat) {
    pushAgentGroup({
      nodeIds: [node.id],
      label: node.title,
    });
  }

  return { ok: true, nodeId: node.id, title: node.title, downloadedBytes: bytes };
}

/** 将外部 BYOA 的一轮共享对话整理为简洁接力上下文，带入 Iris 共享对话继续处理（不建第二套聊天库）。 */
export function buildByoaContinuationPrompt(turn: ByoaSharedTurn, language: 'zho' | 'en' = 'zho'): string {
  const artifactLine = turn.artifacts.length > 0
    ? (language === 'en'
      ? `Harvested assets: ${turn.artifacts.map(a => `${a.filename} (${a.kind})`).join(', ')}`
      : `已捕获外部产物：${turn.artifacts.map(a => `${a.filename}（${a.kind}）`).join('、')}`)
    : '';
  if (language === 'en') {
    return [
      `[Shared BYOA context · ${turn.agent}]`,
      turn.prompt ? `Previous goal: ${turn.prompt}` : '',
      turn.summary ? `Summary: ${turn.summary}` : '',
      artifactLine,
      'Continue from this shared context on the current Iris canvas:',
    ].filter(Boolean).join('\n');
  }
  return [
    `[共享 BYOA 对话上下文 · ${turn.agent}]`,
    turn.prompt ? `原任务：${turn.prompt}` : '',
    turn.summary ? `外部结论：${turn.summary}` : '',
    artifactLine,
    '请基于以上外部 Agent 的共享对话与素材上下文，在当前画布继续处理：',
  ].filter(Boolean).join('\n');
}
