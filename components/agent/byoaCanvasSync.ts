// BYOA 多模态素材落盘桥接：将外部 Agent（Codex / Claude Code / DSH 等）自带 GenAI 产出的
// 真实二进制图片 / 视频 / 音频经本机 Bridge `/agent-inbox/:assetId/content` 拉回浏览器 IndexedDB，
// 并以单一权威（applyWorkflowDraftChangeSet）落成 Iris 画布持久节点（不存 base64，不移动用户已有节点）。
import { nanoid } from 'nanoid';
import { applyWorkflowDraftChangeSet, undoWorkflowDraftChangeSet } from '../workflow/draftAuthority';
import { createWorkflowNode } from '../workflow/constants';
import { ingestWorkflowMedia } from '../workflow/media';
import { nodeSearchStatus } from '../workflow/nodeSearch';
import { validateWorkflowConnection } from '../workflow/ops';
import { useWorkflowStore } from '../workflow/store';
import type { WorkflowDocumentOperation, WorkflowNode, WorkflowNodeType, WorkflowPoint, WorkflowProject } from '../workflow/types';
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

/**
 * 「对应位置」落位（2026-12-14，BYOA 方案 C 第一段）：外部 Agent 的产物放到画布哪里。
 * - fill：只选中了一个同类型、还没有内容的节点 → 直接填进这个节点（不新建）。
 * - beside：有选中的节点，或产物血缘里带来源节点（lineage.parentNodeIds）→ 放在它右边，能连线就连一条。
 * - append：都没有 → 照旧放在画布最右侧。
 * 纯函数，只读传入的工程；所有写入仍走 applyWorkflowDraftChangeSet，一次落位 = 一个 ChangeSet，可撤销。
 */
export type ByoaPlacement =
  | { mode: 'fill'; nodeId: string }
  | { mode: 'beside'; anchorNodeId: string; position: WorkflowPoint; connect: boolean }
  | { mode: 'append'; position: WorkflowPoint };

const MEDIA_TYPES = new Set<WorkflowNodeType>(['image', 'video', 'audio']);
const PLACE_GAP = 80;
const DEFAULT_SIZE = 320;

function overlaps(nodes: readonly WorkflowNode[], pos: WorkflowPoint, width: number, height: number) {
  return nodes.some(node => {
    const w = node.width || DEFAULT_SIZE;
    const h = node.height || DEFAULT_SIZE;
    return pos.x < node.position.x + w && pos.x + width > node.position.x && pos.y < node.position.y + h && pos.y + height > node.position.y;
  });
}

export function resolveByoaPlacement(
  project: Pick<WorkflowProject, 'id' | 'title' | 'nodes' | 'connections' | 'selectedNodeIds'>,
  nodeType: WorkflowNodeType,
  parentNodeIds: readonly string[] = [],
): ByoaPlacement {
  const byId = new Map(project.nodes.map(node => [node.id, node]));
  const selected = (project.selectedNodeIds || []).map(id => byId.get(id)).filter((node): node is WorkflowNode => Boolean(node));

  if (selected.length === 1 && MEDIA_TYPES.has(nodeType) && selected[0].type === nodeType && nodeSearchStatus(selected[0]) === 'empty') {
    return { mode: 'fill', nodeId: selected[0].id };
  }

  const anchor = selected[0] || parentNodeIds.map(id => byId.get(id)).find((node): node is WorkflowNode => Boolean(node));
  if (anchor) {
    const x = Math.round(anchor.position.x + (anchor.width || DEFAULT_SIZE) + PLACE_GAP);
    let y = Math.round(anchor.position.y);
    // 右边被占了就往下挪，最多挪 20 格；还占着就叠放（不移动用户已有节点）。
    for (let i = 0; i < 20 && overlaps(project.nodes, { x, y }, DEFAULT_SIZE, DEFAULT_SIZE); i++) y += DEFAULT_SIZE + 40;
    const probe = createWorkflowNode('__byoa_probe__', nodeType, { x, y });
    const connect = validateWorkflowConnection(
      { projectId: project.id, title: project.title, nodes: [...project.nodes, probe], connections: project.connections, selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 } },
      anchor.id,
      probe.id,
    ).ok;
    return { mode: 'beside', anchorNodeId: anchor.id, position: { x, y }, connect };
  }

  const maxX = project.nodes.length > 0
    ? Math.max(...project.nodes.map(n => n.position.x + (n.width || DEFAULT_SIZE)))
    : 40;
  const baseY = project.nodes.length > 0 ? project.nodes[0].position.y : 120;
  return { mode: 'append', position: { x: Math.round(maxX + 120), y: Math.round(baseY) } };
}

export type PromoteByoaResult =
  | { ok: true; nodeId: string; title: string; downloadedBytes: number; placement: ByoaPlacement['mode']; connected: boolean; changeSetId: string }
  | { ok: false; error: string };

export async function promoteByoaAssetToCanvas(
  projectId: string,
  asset: PartitionedAssetRecord,
  options: {
    attachToChat?: boolean;
    connection?: ManagedAgentConnection | null;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<PromoteByoaResult> {
  const store = useWorkflowStore.getState();
  if (!store.projects.some(item => item.id === projectId)) return { ok: false, error: '找不到当前画布项目。' };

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

  // 下载期间用户可能改了选择或画布：落位按「现在」的工程算。
  const project = useWorkflowStore.getState().projects.find(item => item.id === projectId);
  if (!project) return { ok: false, error: '找不到当前画布项目。' };

  const media = {
    ...(storageKey ? { storageKey } : {}),
    ...(mimeType ? { mimeType } : {}),
    ...(bytes ? { bytes } : {}),
    ...(naturalWidth ? { naturalWidth } : {}),
    ...(naturalHeight ? { naturalHeight } : {}),
  };
  const placement = resolveByoaPlacement(project, nodeType, asset.lineage?.parentNodeIds || []);
  const changeSetId = `byoa_place_${nanoid(10)}`;
  const intent = `从外部 BYOA（${asset.origin}）收入多模态素材「${asset.filename}」`;

  let ops: WorkflowDocumentOperation[];
  let nodeId: string;
  let title: string;
  let connected = false;
  if (placement.mode === 'fill') {
    const target = project.nodes.find(node => node.id === placement.nodeId)!;
    nodeId = target.id;
    title = target.title;
    const hasPrompt = typeof (target.metadata as { prompt?: unknown }).prompt === 'string' && Boolean(String((target.metadata as { prompt?: unknown }).prompt).trim());
    ops = [{
      type: 'update_node',
      id: target.id,
      metadata: {
        ...media,
        status: 'success',
        ...(!hasPrompt && asset.lineage?.prompt ? { prompt: asset.lineage.prompt } : {}),
      },
    }];
  } else {
    const node = createWorkflowNode(`byoa_${nanoid(8)}`, nodeType, placement.position, {
      name: asset.filename,
      origin: 'agent',
      status: 'success',
      ...media,
      ...(asset.lineage?.prompt ? { prompt: asset.lineage.prompt } : {}),
      ...(nodeType === 'text' ? { content: asset.lineage?.prompt || asset.filename } : {}),
    });
    node.title = `${asset.filename} · ${asset.origin}`;
    nodeId = node.id;
    title = node.title;
    connected = placement.mode === 'beside' && placement.connect;
    ops = connected && placement.mode === 'beside'
      ? [{ type: 'create_connected_node', fromNodeId: placement.anchorNodeId, node }]
      : [{ type: 'add_node', node }];
  }

  const applied = applyWorkflowDraftChangeSet(project, { id: changeSetId, actor: 'agent', intent, ops });
  if (applied.ok === false) {
    return { ok: false, error: applied.error.message };
  }
  store.updateProject(projectId, applied.project);

  if (options.attachToChat) {
    pushAgentGroup({
      nodeIds: [nodeId],
      label: title,
    });
  }

  return { ok: true, nodeId, title, downloadedBytes: bytes, placement: placement.mode, connected, changeSetId: applied.changeSet.id };
}

/**
 * 撤销一次落位：只有它仍是画布上最近一次可撤销的改动时才撤（之后又改过就让用户用画布自己的撤销，免得撤错别人的改动）。
 */
export function undoByoaPlacement(projectId: string, changeSetId: string): { ok: true } | { ok: false; error: string } {
  const store = useWorkflowStore.getState();
  const project = store.projects.find(item => item.id === projectId);
  if (!project) return { ok: false, error: '找不到当前画布项目。' };
  const latest = [...(project.draftChangeSets || [])].reverse().find(item => item.status === 'completed' || item.status === 'partial');
  if (!latest || latest.id !== changeSetId) return { ok: false, error: '画布在这之后又改过了，请在画布里撤销。' };
  const undone = undoWorkflowDraftChangeSet(project);
  if (undone.ok === false) return { ok: false, error: undone.error.message };
  store.updateProject(projectId, undone.project);
  return { ok: true };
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
