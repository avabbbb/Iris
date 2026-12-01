import type { WorkflowDocumentOperation, WorkflowNode } from './types';

export const CONTEXT_CARD_TYPE = 'plugin:context-card';
export const CONTEXT_CARD_PLUGIN_ID = 'iris.context-card';
export const CONTEXT_CARD_READ_ONLY_MESSAGE = 'Context Card 是用户定稿（Commit）的创作结论：只读，当作上下文阅读，不能连线、改写或删除。';

export function isContextCardNode(node: Pick<WorkflowNode, 'type'> | undefined): boolean {
  return node?.type === CONTEXT_CARD_TYPE;
}

/** 非 UI 来源（Agent / CLI / 外部宿主）不能新建、改写、删除或连线 Context Card：它是用户定稿的结论，只读。 */
export function contextCardWriteViolation(
  source: string,
  operations: readonly WorkflowDocumentOperation[],
  nodes: readonly WorkflowNode[],
): boolean {
  if (source === 'ui' || source === 'promptbar') return false;
  const cardIds = new Set(nodes.filter(isContextCardNode).map(node => node.id));
  return operations.some(op => {
    if (op.type === 'add_node' || op.type === 'create_connected_node') {
      return isContextCardNode(op.node) || (op.type === 'create_connected_node' && cardIds.has(op.fromNodeId));
    }
    if (op.type === 'update_node') return cardIds.has(op.id);
    if (op.type === 'delete_nodes') return op.ids.some(id => cardIds.has(id));
    if (op.type === 'connect_nodes') return cardIds.has(op.fromNodeId) || cardIds.has(op.toNodeId);
    return false;
  });
}

export const AGENT_SESSION_TYPE = 'plugin:agent-session';
export const AGENT_SESSION_PLUGIN_ID = 'iris.agent-session';
export const AGENT_SESSION_READ_ONLY_MESSAGE = 'Agent 会话卡是会话的投影：只读，不能连线、改写或删除；在 Drawer 里继续这个会话。';

export function isAgentSessionNode(node: Pick<WorkflowNode, 'type'> | undefined): boolean {
  return node?.type === AGENT_SESSION_TYPE;
}

/** 非 UI 来源（Agent / CLI / 外部宿主）不能新建、改写、删除或连线会话卡：它是 Session 的投影，由面板维护。 */
export function agentSessionWriteViolation(
  source: string,
  operations: readonly WorkflowDocumentOperation[],
  nodes: readonly WorkflowNode[],
): boolean {
  if (source === 'ui' || source === 'promptbar') return false;
  const cardIds = new Set(nodes.filter(isAgentSessionNode).map(node => node.id));
  return operations.some(op => {
    if (op.type === 'add_node' || op.type === 'create_connected_node') {
      return isAgentSessionNode(op.node) || (op.type === 'create_connected_node' && cardIds.has(op.fromNodeId));
    }
    if (op.type === 'update_node') return cardIds.has(op.id);
    if (op.type === 'delete_nodes') return op.ids.some(id => cardIds.has(id));
    if (op.type === 'connect_nodes') return cardIds.has(op.fromNodeId) || cardIds.has(op.toNodeId);
    return false;
  });
}
