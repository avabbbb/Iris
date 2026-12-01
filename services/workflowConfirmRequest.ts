import { groupRunOrder } from '../components/workflow/canvasGroups';
import { useWorkflowStore } from '../components/workflow/store';
import type { WorkflowNode, WorkflowProject } from '../components/workflow/types';
import type { UserApiKey as GateApiKey } from '../types';
import { setAgentModelKeysProvider } from './agentModelCatalog';
import type { AgentConfirmRequest } from './agentSpendMandate';
import { buildGenerationGateSummary, type GenerationGateDetails } from './generationGate';
import { planGenerationGate } from './generationPlan';
import { getWorkflowUserApiKeys, type WorkflowCommandEnvelope } from './workflowDispatcher';

let agentGateKeysProvider: () => GateApiKey[] = () => [];

/** 面板注入当前 API Key，让 Agent 确认摘要能估算费用；未注入时费用显示为未知。 */
export function setAgentGateKeysProvider(provider: (() => GateApiKey[]) | null) {
  agentGateKeysProvider = provider || (() => []);
  // 同一份 Key 让 inspect 的模型目录标出已配好线路的模型。
  setAgentModelKeysProvider(provider);
}

export function getAgentGateKeys(): GateApiKey[] {
  try {
    const keys = agentGateKeysProvider();
    return keys.length ? keys : getWorkflowUserApiKeys();
  } catch {
    return getWorkflowUserApiKeys();
  }
}

export function workflowRunNodes(envelope: WorkflowCommandEnvelope) {
  const state = useWorkflowStore.getState();
  const projectId = String(envelope.args.projectId || state.activeProjectId || '');
  const project = state.projects.find(item => item.id === projectId);
  const rawIds = envelope.args.nodeIds;
  const nodeIds = Array.isArray(rawIds)
    ? rawIds.map(String)
    : typeof rawIds === 'string'
      ? rawIds.split(',').map(value => value.trim()).filter(Boolean)
      : [String(envelope.args.nodeId || envelope.args.id || '')];
  const nodes = nodeIds.flatMap(nodeId => {
    const node = project?.nodes.find(item => item.id === nodeId);
    return node ? [node] : [];
  });
  return { nodeIds, nodes, project };
}

/** 与画布入口同一份计划（planGenerationGate）：门禁详情 + 提交前检查。 */
export function agentPlanGate(
  node: WorkflowNode,
  project: WorkflowProject | undefined,
): GenerationGateDetails {
  return planGenerationGate(node, project, getAgentGateKeys());
}

/** CLI/无宿主时的文本 body：与卡同一份计划，blocker 与提醒逐条列出。 */
export function planGateText(details: GenerationGateDetails) {
  return [
    buildGenerationGateSummary(details),
    ...(details.blockers ?? []).map(item => '无法生成：' + item.message),
    ...(details.warnings ?? []).map(item => '注意：' + item.message),
  ].join('\n');
}

/** 结构化确认请求：自动模式的付费授权只认 generation，且要求每个目标节点都能解析。 */
export function workflowConfirmRequest(envelope: WorkflowCommandEnvelope): AgentConfirmRequest {
  if (envelope.command === 'workflow.node.run') {
    const { nodeIds, nodes, project } = workflowRunNodes(envelope);
    return {
      kind: 'generation',
      command: envelope.command,
      args: envelope.args,
      gates: nodes.length === nodeIds.length ? nodes.map(node => agentPlanGate(node, project)) : [],
    };
  }
  if (envelope.command === 'workflow.group.run') {
    // 整组执行与 node.run 同属付费生成：卡上要有每个成员的计划与合计费用，自动模式的付费授权才能按额度判断。
    const state = useWorkflowStore.getState();
    const project = state.projects.find(item => item.id === String(envelope.args.projectId || state.activeProjectId || ''));
    const order = project ? groupRunOrder(project.nodes, project.connections, String(envelope.args.groupId || '')) : [];
    const nodes = order.flatMap(nodeId => project?.nodes.filter(node => node.id === nodeId) || []);
    return {
      kind: 'generation',
      command: envelope.command,
      args: envelope.args,
      gates: order.length && nodes.length === order.length ? nodes.map(node => agentPlanGate(node, project)) : [],
    };
  }
  if (envelope.command.endsWith('.delete')) return { kind: 'destructive', command: envelope.command, args: envelope.args };
  const operations = envelope.args.operations || envelope.args.ops;
  if (envelope.command === 'workflow.apply' && Array.isArray(operations)
    && operations.some(op => (op as { type?: string } | null)?.type === 'delete_nodes')) {
    return { kind: 'destructive', command: envelope.command, args: envelope.args };
  }
  return { kind: 'other', command: envelope.command, args: envelope.args };
}
