// MagicOS 防信息垃圾场（Prototype/Sequence ⇄ 探索分支归档与候选折叠）
// 严守单权威与无损原则：
// - 直接复用 Iris 既有 metadata.alternates（WorkflowAlternatesStack ↗ N张）与 metadata.archived；
// - 归档探索绝不删除原始资产或提示词，随时一键恢复；
// - 多节点一键折叠为候选栈返回原子 patch / ops，支持单步 Ctrl+Z 撤销。
import { nanoid } from 'nanoid';
import type {
  WorkflowConnection,
  WorkflowMediaAlternate,
  WorkflowNode,
  WorkflowNodeMetadata,
} from './types';

export function isArchivedExplorationNode(node: WorkflowNode): boolean {
  return Boolean(node.metadata?.archived);
}

/**
 * 判断节点是否属于「成片 Sequence」视图中展示的采用成果：
 * - 已归档或手动隐藏的节点不进入成片视图；
 * - 显式标记 sequenceAdopted === true 的节点一定进入；
 * - 带有有效媒体或沙箱工程输出的 image / video / plugin:code-project 节点默认作为可审阅成果进入成片视图；
 * - 临时便签（text）、素材分诊回执、Agent 会话卡等探索过程留在「全部」视图里。
 */
export function isSequenceDeliverableNode(node: WorkflowNode): boolean {
  if (isArchivedExplorationNode(node) || node.isVisible === false) return false;
  if (node.metadata?.sequenceAdopted === true) return true;
  if (node.metadata?.sequenceAdopted === false) return false;
  if (node.type === 'plugin:code-project') {
    return Boolean(node.metadata?.codeProject);
  }
  if (node.type === 'image' || node.type === 'video') {
    return Boolean(
      node.metadata?.href
      || node.metadata?.storageKey
      || node.metadata?.artifactRef?.taskId
      || (node.metadata?.alternates && node.metadata.alternates.length > 0),
    );
  }
  return false;
}

/** 判断选中的多个节点是否可一键折叠为同一个原生 WorkflowAlternatesStack 候选栈（2+ 个同类型未锁定 image/video） */
export function canFoldSelectionIntoAlternates(
  nodes: readonly WorkflowNode[],
  selectedIds: readonly string[],
): { ok: boolean; mediaType?: 'image' | 'video'; candidates: WorkflowNode[] } {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const picked = selectedIds
    .map(id => byId.get(id))
    .filter((n): n is WorkflowNode => Boolean(n && !n.isLocked && !isArchivedExplorationNode(n)));
  if (picked.length < 2) return { ok: false, candidates: [] };
  const firstType = picked[0].type;
  if (firstType !== 'image' && firstType !== 'video') return { ok: false, candidates: [] };
  const mediaType: 'image' | 'video' = firstType === 'image' ? 'image' : 'video';
  if (!picked.every(n => n.type === mediaType)) return { ok: false, candidates: [] };
  return { ok: true, mediaType, candidates: picked };
}

function stripNestedAlternates(meta: WorkflowNodeMetadata): WorkflowNodeMetadata {
  const { alternates: _ignored, ...rest } = meta;
  return rest;
}

/**
 * 把选中的多个同类型探索变体节点无损折叠到主节点的 metadata.alternates 里（供原生 WorkflowAlternatesStack 展示）：
 * - 主节点（第一个选中节点，优先取已有媒体的节点）保留位置与已有连线；
 * - 其余变体节点及其自身已有 alternates 全部变成主节点的 alternates 成员（零资产丢失）；
 * - 指向被折叠节点的边自动改接到主节点（去重），避免断线。
 */
export function foldSelectionIntoAlternatesPatch(
  nodes: readonly WorkflowNode[],
  connections: readonly WorkflowConnection[],
  selectedIds: readonly string[],
): {
  primaryId: string;
  foldedCount: number;
  nextNodes: WorkflowNode[];
  nextConnections: WorkflowConnection[];
} | null {
  const check = canFoldSelectionIntoAlternates(nodes, selectedIds);
  if (!check.ok || !check.mediaType) return null;

  const { candidates, mediaType } = check;
  const primary = candidates.find(n => Boolean(n.metadata.href || n.metadata.storageKey)) || candidates[0];
  const others = candidates.filter(n => n.id !== primary.id);
  if (!others.length) return null;

  const batchId = primary.batchId || `alt-fold-${nanoid(6)}`;
  const existingAlternates = Array.isArray(primary.metadata.alternates) ? [...primary.metadata.alternates] : [];
  const addedAlternates: WorkflowMediaAlternate[] = [];

  for (const other of others) {
    addedAlternates.push({
      id: other.metadata.mediaVariantId || other.id,
      type: mediaType,
      title: other.title,
      batchId,
      createdAt: Date.now(),
      metadata: stripNestedAlternates(other.metadata),
    });
    if (Array.isArray(other.metadata.alternates)) {
      for (const nested of other.metadata.alternates) {
        addedAlternates.push({ ...nested, batchId: nested.batchId || batchId });
      }
    }
  }

  const foldedIdSet = new Set(others.map(n => n.id));
  const nextNodes = nodes
    .filter(node => !foldedIdSet.has(node.id))
    .map(node => node.id !== primary.id ? node : {
      ...node,
      batchId,
      metadata: {
        ...node.metadata,
        sequenceAdopted: true,
        alternates: [...existingAlternates, ...addedAlternates],
      },
    });

  // 改接指向被折叠节点的边到主节点并去重，同时剔除自环
  const seenEdge = new Set<string>();
  const nextConnections: WorkflowConnection[] = [];
  for (const conn of connections) {
    const fromNodeId = foldedIdSet.has(conn.fromNodeId) ? primary.id : conn.fromNodeId;
    const toNodeId = foldedIdSet.has(conn.toNodeId) ? primary.id : conn.toNodeId;
    if (fromNodeId === toNodeId) continue;
    const key = `${fromNodeId}->${toNodeId}:${conn.kind || ''}`;
    if (seenEdge.has(key)) continue;
    seenEdge.add(key);
    nextConnections.push({ ...conn, fromNodeId, toNodeId });
  }

  return {
    primaryId: primary.id,
    foldedCount: others.length,
    nextNodes,
    nextConnections,
  };
}

/** 归档或恢复探索分支节点（无损：仅切换 metadata.archived 与 isVisible） */
export function setNodesArchivedState(
  nodes: readonly WorkflowNode[],
  ids: readonly string[],
  archived: boolean,
): WorkflowNode[] {
  const idSet = new Set(ids);
  return nodes.map(node => {
    if (!idSet.has(node.id) || node.isLocked) return node;
    return {
      ...node,
      isVisible: !archived,
      metadata: {
        ...node.metadata,
        archived: archived || undefined,
      },
    };
  });
}
