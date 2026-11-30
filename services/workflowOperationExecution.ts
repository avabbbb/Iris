import { nanoid } from 'nanoid';
import { createWorkflowNode } from '../components/workflow/constants';
import {
  discardWorkflowMediaRecord,
  fitWorkflowMediaSize,
  ingestWorkflowMedia,
  loadWorkflowMediaBlob,
  releaseWorkflowMediaRecord,
  type WorkflowMediaRecord,
} from '../components/workflow/media';
import {
  getWorkflowOperationCapability,
  validateWorkflowOperationInputBindings,
  validateWorkflowOperationOutputs,
} from '../components/workflow/operationRegistry';
import {
  beginWorkflowOperationTake,
  completeWorkflowOperationTake,
  applySelectedTakeMedia,
  pickTakeMedia,
  createWorkflowOperationInputBinding,
  createWorkflowOperationNode,
  workflowOperationInputConnections,
  workflowOperationResultNodeType,
} from '../components/workflow/operations';
import { workflowMediaStorage } from '../components/workflow/storage';
import type {
  WorkflowNode,
  WorkflowOperationCapabilityId,
  WorkflowOperationInputRole,
  WorkflowOperationOutputRole,
  WorkflowProject,
  WorkflowRichPromptDocument,
} from '../components/workflow/types';
import { loadRuntimeArtifactBlob } from './runtimeArtifacts';
import type { CreativeHostResourceLocator } from './workflowResourceResolver';
import { displayError } from './displayError';

export interface WorkflowOperationRuntime {
  getProject: () => WorkflowProject | null;
  onProjectChange: (project: WorkflowProject) => void | Promise<void>;
  createId?: () => string;
  loadMedia?: (storageKey: string) => Promise<Blob | null>;
  loadCreativeHostResource?: (locator: CreativeHostResourceLocator) => Promise<Blob | null>;
  ingestMedia?: (file: File) => Promise<WorkflowMediaRecord>;
}

export type WorkflowOperationOutcome =
  | { status: 'committed'; project: WorkflowProject }
  | { status: 'stale'; project: WorkflowProject | null };

export interface StartedWorkflowOperation {
  sourceNodes: WorkflowNode[];
  operationId: string;
  takeId: string;
  createId: () => string;
}

export interface WorkflowOperationBlobOutput {
  blob: Blob;
  title: string;
  role: WorkflowOperationOutputRole;
  mimeType?: string;
  fileName?: string;
  offsetX?: number;
  offsetY?: number;
  column?: number;
  row?: number;
}

function requireProject(runtime: WorkflowOperationRuntime, projectId: string): WorkflowProject {
  const project = runtime.getProject();
  if (!project || project.id !== projectId) throw new Error('项目已切换或删除');
  return project;
}

const PLACEMENT_GAP = 24;

function overlaps(
  left: { x: number; y: number; width: number; height: number },
  right: { x: number; y: number; width: number; height: number },
  padding = 0,
): boolean {
  return left.x < right.x + right.width + padding
    && left.x + left.width + padding > right.x
    && left.y < right.y + right.height + padding
    && left.y + left.height + padding > right.y;
}

/** 在锚点右侧找一个不与现有节点相交的位置；固定偏移只作为首选，冲突时向下外扩。 */
function findFreePosition(
  nodes: WorkflowNode[],
  desired: { x: number; y: number },
  size: { width: number; height: number },
  padding = PLACEMENT_GAP,
): { x: number; y: number } {
  const occupied = nodes.filter(node => node.isVisible !== false);
  let position = { ...desired };
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const candidate = { ...position, ...size };
    if (!occupied.some(node => overlaps(candidate, { x: node.position.x, y: node.position.y, width: node.width, height: node.height }, padding))) return position;
    position = { x: position.x, y: position.y + size.height + padding };
    if (attempt % 6 === 5) position = { x: position.x + size.width + padding, y: desired.y };
  }
  return position;
}

export function requireWorkflowMediaNode(
  runtime: WorkflowOperationRuntime,
  projectId: string,
  nodeId: string,
  nodeType: 'image' | 'video' | 'audio',
): { project: WorkflowProject; node: WorkflowNode } {
  const project = requireProject(runtime, projectId);
  const node = project.nodes.find(item => item.id === nodeId);
  if (!node || node.type !== nodeType) throw new Error(`${nodeType} 节点不存在或已被删除`);
  if (!node.metadata.storageKey && !node.metadata.href && !node.metadata.artifactRef?.taskId && node.metadata.resourceLocator?.kind !== 'creative-host') {
    throw new Error('节点还没有可用媒体，请先生成或选择媒体。');
  }
  return { project, node };
}

export function requireWorkflowOperation(
  runtime: WorkflowOperationRuntime,
  projectId: string,
  operationNodeId: string,
): { project: WorkflowProject; operation: WorkflowNode; sourceNodes: WorkflowNode[] } {
  const project = requireProject(runtime, projectId);
  const operation = project.nodes.find(node => node.id === operationNodeId);
  if (!operation || !operation.metadata.operation) {
    throw new Error('结果节点不存在、已被删除或没有生成记录');
  }
  const sourceNodes = operation.metadata.operation.recipe.inputBindings.map(binding => {
    const source = project.nodes.find(node => node.id === binding.sourceNodeId);
    if (!source) throw new Error(`Operation 输入节点不存在：${binding.sourceNodeId}`);
    return source;
  });
  validateSourceNodes(operation.metadata.operation.capabilityId, operation.metadata.operation.recipe.inputBindings, sourceNodes);
  return { project, operation, sourceNodes };
}

function validateSourceNodes(
  capabilityId: WorkflowOperationCapabilityId,
  bindings: readonly { role: WorkflowOperationInputRole }[],
  sourceNodes: readonly WorkflowNode[],
) {
  const capability = getWorkflowOperationCapability(capabilityId);
  sourceNodes.forEach((source, index) => {
    const role = bindings[index]?.role;
    const spec = capability.inputRoles.find(input => input.role === role);
    if (!spec?.nodeTypes.includes(source.type)) throw new Error(`${capability.label}的 ${role} 不接受 ${source.type} 节点`);
  });
}

export async function loadWorkflowOperationSourceBlob(node: WorkflowNode, runtime: WorkflowOperationRuntime): Promise<Blob> {
  if (node.metadata.storageKey) {
    const blob = await (runtime.loadMedia || workflowMediaStorage.get)(node.metadata.storageKey);
    if (blob) return blob;
  }
  if (node.metadata.artifactRef?.taskId) {
    return loadRuntimeArtifactBlob(node.metadata.artifactRef.taskId, node.metadata.artifactRef.mimeType);
  }
  if (node.metadata.resourceLocator?.kind === 'creative-host') {
    const blob = await runtime.loadCreativeHostResource?.(node.metadata.resourceLocator);
    if (blob) return blob;
  }
  return loadWorkflowMediaBlob(undefined, node.metadata.href);
}

export async function startWorkflowOperation(input: {
  runtime: WorkflowOperationRuntime;
  projectId: string;
  capabilityId: WorkflowOperationCapabilityId;
  sources: Array<{ nodeId: string; role: WorkflowOperationInputRole }>;
  parameters: Record<string, unknown>;
  productModelId?: string;
  routeId?: string;
  anchorNodeId?: string;
  prompt?: string;
  richTextDocument?: WorkflowRichPromptDocument;
  additionalSourceNodes?: WorkflowNode[];
  /** 结果节点放在锚点右侧（默认）或正下方（如「截取当前帧」的子图片节点）。 */
  placement?: 'right' | 'below';
}): Promise<StartedWorkflowOperation> {
  const project = requireProject(input.runtime, input.projectId);
  const createId = input.runtime.createId || nanoid;
  const additionalSourceNodes = input.additionalSourceNodes || [];
  const nodeIds = new Set(project.nodes.map(node => node.id));
  additionalSourceNodes.forEach(node => {
    if (nodeIds.has(node.id)) throw new Error(`Operation 附加输入节点 ID 重复：${node.id}`);
    nodeIds.add(node.id);
  });
  const availableNodes = [...project.nodes, ...additionalSourceNodes];
  const sourceNodes = input.sources.map(source => {
    const node = availableNodes.find(item => item.id === source.nodeId);
    if (!node) throw new Error(`Operation 输入节点不存在：${source.nodeId}`);
    return node;
  });
  const bindings = input.sources.map((source, order) => createWorkflowOperationInputBinding(createId(), source.nodeId, source.role, order));
  validateWorkflowOperationInputBindings(input.capabilityId, bindings, { requireMinimum: true });
  validateSourceNodes(input.capabilityId, bindings, sourceNodes);
  const anchor = availableNodes.find(node => node.id === input.anchorNodeId) || sourceNodes.at(-1);
  if (!anchor) throw new Error('Operation 缺少布局锚点');
  // 直接建结果节点（不再有 operation 中间节点）：占位尺寸取结果类型的默认节点尺寸。
  const placeholder = createWorkflowNode('__placeholder__', workflowOperationResultNodeType(input.capabilityId), { x: 0, y: 0 });
  const resultSize = { width: placeholder.width, height: placeholder.height };
  const desiredPosition = input.placement === 'below'
    ? { x: anchor.position.x, y: anchor.position.y + anchor.height + 64 }
    : { x: anchor.position.x + anchor.width + 64, y: anchor.position.y + Math.max(0, (anchor.height - resultSize.height) / 2) };
  const position = findFreePosition(availableNodes, desiredPosition, resultSize);
  const operation = await createWorkflowOperationNode({
    id: createId(),
    capabilityId: input.capabilityId,
    position,
    prompt: input.prompt || '',
    richTextDocument: input.richTextDocument,
    parameters: input.parameters,
    productModelId: input.productModelId,
    inputBindings: bindings,
  });
  const started = await beginWorkflowOperationTake(operation, { id: createId(), snapshotId: createId(), routeId: input.routeId });
  const next: WorkflowProject = {
    ...project,
    nodes: [...project.nodes, ...additionalSourceNodes, started.node],
    connections: [...project.connections, ...workflowOperationInputConnections(started.node)],
    selectedNodeIds: [started.node.id],
    draftVersion: (project.draftVersion || 1) + 1,
    updatedAt: new Date().toISOString(),
  };
  await input.runtime.onProjectChange(next);
  return { sourceNodes, operationId: started.node.id, takeId: started.take.id, createId };
}

export async function restartWorkflowOperation(
  runtime: WorkflowOperationRuntime,
  projectId: string,
  operationNodeId: string,
  routeId?: string,
): Promise<StartedWorkflowOperation> {
  const { project, operation, sourceNodes } = requireWorkflowOperation(runtime, projectId, operationNodeId);
  const createId = runtime.createId || nanoid;
  const started = await beginWorkflowOperationTake(operation, { id: createId(), snapshotId: createId(), routeId });
  const next: WorkflowProject = {
    ...project,
    nodes: project.nodes.map(node => node.id === operation.id ? started.node : node),
    selectedNodeIds: [operation.id],
    draftVersion: (project.draftVersion || 1) + 1,
    updatedAt: new Date().toISOString(),
  };
  await runtime.onProjectChange(next);
  return { sourceNodes, operationId: operation.id, takeId: started.take.id, createId };
}

function outputExtension(nodeType: 'image' | 'video' | 'audio', mimeType: string) {
  if (nodeType === 'image') return mimeType.includes('jpeg') ? 'jpg' : 'png';
  if (nodeType === 'audio') return mimeType.includes('wav') ? 'wav' : 'mp3';
  return mimeType.includes('webm') ? 'webm' : 'mp4';
}

function defaultOutputMimeType(nodeType: 'image' | 'video' | 'audio') {
  return nodeType === 'image' ? 'image/png' : nodeType === 'audio' ? 'audio/mpeg' : 'video/mp4';
}

export async function commitWorkflowOperation(
  runtime: WorkflowOperationRuntime,
  projectId: string,
  started: StartedWorkflowOperation,
  outputs: WorkflowOperationBlobOutput[],
): Promise<WorkflowOperationOutcome> {
  const current = runtime.getProject();
  const operation = current?.id === projectId ? current.nodes.find(node => node.id === started.operationId) : undefined;
  if (!current || !operation?.metadata.operation) return { status: 'stale', project: current || null };
  const capability = getWorkflowOperationCapability(operation.metadata.operation.capabilityId);
  const normalized = outputs.map(output => {
    const spec = capability.outputRoles.find(item => item.role === output.role);
    if (!spec) throw new Error(`${capability.label}不允许输出 ${output.role}`);
    return { ...output, nodeType: spec.nodeType };
  });
  validateWorkflowOperationOutputs(operation.metadata.operation.capabilityId, normalized);

  const records: WorkflowMediaRecord[] = [];
  try {
    for (const output of normalized) {
      const mimeType = output.mimeType || output.blob.type || defaultOutputMimeType(output.nodeType);
      const fileName = output.fileName || `${output.title}.${outputExtension(output.nodeType, mimeType)}`;
      records.push(await (runtime.ingestMedia || ingestWorkflowMedia)(new File([output.blob], fileName, { type: mimeType, lastModified: Date.now() })));
    }
  } catch (error) {
    await Promise.all(records.map(record => discardWorkflowMediaRecord(record.storageKey)));
    throw error;
  }

  const latest = runtime.getProject();
  const latestOperation = latest?.id === projectId ? latest.nodes.find(node => node.id === started.operationId) : undefined;
  if (!latest || !latestOperation?.metadata.operation) {
    await Promise.all(records.map(record => discardWorkflowMediaRecord(record.storageKey)));
    return { status: 'stale', project: latest || null };
  }

  // 结果节点就是带生成记录的节点本身：第一个与它同类型的输出原位写回；
  // 多输出能力（宫格切分、拆图层、叠加层、音视频分离、人声伴奏分离）其余输出建成兄弟结果节点，
  // 从首个输入直接连线（operation-output），sourceOperationNodeId 指回主结果节点。
  const primaryIndexByType = normalized.findIndex(output => output.nodeType === latestOperation.type);
  const primaryIndex = primaryIndexByType >= 0 ? primaryIndexByType : 0;
  const primaryOutput = normalized[primaryIndex];
  const primaryRecord = records[primaryIndex];
  const primarySize = fitWorkflowMediaSize(primaryOutput.nodeType, primaryRecord.naturalWidth, primaryRecord.naturalHeight);
  const primaryBox = { x: latestOperation.position.x, y: latestOperation.position.y, width: primarySize.width, height: primarySize.height };
  const firstInputId = latestOperation.metadata.operation.recipe.inputBindings[0]?.sourceNodeId;

  let outputY = primaryBox.y;
  const placedOutputs: WorkflowNode[] = [];
  const siblingIndexes = normalized.map((_, index) => index).filter(index => index !== primaryIndex);
  const resizedPrimaryShadow = { ...latestOperation, width: primarySize.width, height: primarySize.height } as WorkflowNode;
  const siblingNodes = siblingIndexes.map(index => {
    const output = normalized[index];
    const record = records[index];
    const size = fitWorkflowMediaSize(output.nodeType, record.naturalWidth, record.naturalHeight);
    const gridPositioned = Number.isInteger(output.column) || Number.isInteger(output.row);
    // 网格输出（宫格切分、叠加层候选）：主结果占左上格，兄弟节点按行列排在它右侧 / 下方；其余输出排在主结果右侧一列。
    const desired = gridPositioned
      ? {
        x: primaryBox.x + (output.column || 0) * (size.width + 12) + (output.offsetX || 0),
        y: primaryBox.y + (output.row || 0) * (size.height + 12) + (output.offsetY || 0),
      }
      : { x: primaryBox.x + primaryBox.width + 64 + (output.offsetX || 0), y: outputY + (output.offsetY || 0) };
    const others = latest.nodes.filter(node => node.id !== latestOperation.id);
    const position = findFreePosition([...others, resizedPrimaryShadow, ...placedOutputs], desired, size, 12);
    const node = {
      ...createWorkflowNode(started.createId(), output.nodeType, position, {
        ...record,
        href: undefined,
        name: record.name,
        status: 'success' as const,
        config: output.nodeType === started.sourceNodes[0]?.type ? started.sourceNodes[0].metadata.config : undefined,
        sourceOperationNodeId: latestOperation.id,
        operationTakeId: started.takeId,
        operationOutputRole: output.role,
      }),
      ...size,
      title: output.title,
    };
    placedOutputs.push(node);
    if (!gridPositioned) outputY += size.height + 24;
    return { node, index };
  });

  const outputNodeIds = [latestOperation.id, ...siblingNodes.map(item => item.node.id)];
  const completed = completeWorkflowOperationTake(latestOperation, started.takeId, outputNodeIds, { outputMedia: pickTakeMedia(primaryRecord) });
  const primaryNode = applySelectedTakeMedia({
    ...completed,
    type: primaryOutput.nodeType,
    width: primarySize.width,
    height: primarySize.height,
    // 首次产出时结果节点标题沿用输出标题（如「左侧人声」）；已改名的保留用户名字。
    title: latestOperation.title === capability.label ? primaryOutput.title || latestOperation.title : latestOperation.title,
    metadata: {
      ...completed.metadata,
      ...primaryRecord,
      href: undefined,
      name: primaryRecord.name,
      status: 'success' as const,
      operationTakeId: started.takeId,
      operationOutputRole: primaryOutput.role,
    },
  });
  const connections = firstInputId
    ? siblingNodes.map(({ node, index }, order) => ({
      id: started.createId(),
      fromNodeId: firstInputId,
      toNodeId: node.id,
      kind: 'operation-output' as const,
      role: normalized[index].role,
      order,
    }))
    : [];
  const next: WorkflowProject = {
    ...latest,
    nodes: [...latest.nodes.map(node => node.id === latestOperation.id ? primaryNode : node), ...siblingNodes.map(item => item.node)],
    connections: [...latest.connections, ...connections],
    selectedNodeIds: [latestOperation.id],
    draftVersion: (latest.draftVersion || 1) + 1,
    updatedAt: new Date().toISOString(),
  };
  try {
    await runtime.onProjectChange(next);
  } finally {
    // onProjectChange 抛错（持久化失败等）也必须释放 ingest 持有的引用，避免媒体引用泄漏。
    records.forEach(record => releaseWorkflowMediaRecord(record.storageKey));
  }
  return { status: 'committed', project: next };
}

export async function failWorkflowOperation(
  runtime: WorkflowOperationRuntime,
  projectId: string,
  started: StartedWorkflowOperation,
  error: unknown,
) {
  const project = runtime.getProject();
  const operation = project?.id === projectId ? project.nodes.find(node => node.id === started.operationId) : undefined;
  if (!project || !operation) return;
  const message = displayError(error, '媒体处理失败');
  const failed = completeWorkflowOperationTake(operation, started.takeId, [], { error: message });
  await runtime.onProjectChange({
    ...project,
    nodes: project.nodes.map(node => node.id === operation.id ? failed : node),
    draftVersion: (project.draftVersion || 1) + 1,
    updatedAt: new Date().toISOString(),
  });
}
