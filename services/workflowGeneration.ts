import { planAnchorConnections } from './anchorLock';
import { nanoid } from 'nanoid';
import { CAMERA_MOVEMENTS, createWorkflowNode, STYLE_PRESETS } from '../components/workflow/constants';
import { buildCanonicalGenerationInput, resolveWorkflowInputs, type CanonicalGenerationInput, type WorkflowAssetReferenceInput } from '../components/workflow/inputResolver';
import { promptIntentFromNode, type PromptIntent } from '../components/workflow/promptIntent';
import { createWorkflowVideoPoster, discardWorkflowMediaRecord, fitWorkflowMediaSize, ingestWorkflowMedia, isWorkflowMediaKeyReferenced, releaseWorkflowMediaRecord, workflowDataUrlToBlob, type WorkflowMediaRecord } from '../components/workflow/media';
import type { GenerationTransfer, WorkflowGenerationMode, WorkflowNode, WorkflowProject } from '../components/workflow/types';
import type { ProductModelMode, UserApiKey } from '../types';
import { learnRouteAvailabilityFromError, markRouteAvailable } from './modelAvailability';
import { executeUnifiedIgnition, generateTextWithProvider, ProviderDownloadError, ProviderSubmissionUnknownError, ProviderTaskStatusUnknownError, SeedanceSubmissionUnknownError, type UnifiedIgnitionInput, type UnifiedIgnitionResult } from './aiGateway';
import { getGenerationCapability } from './generationCapabilities';
import { runPreflight } from './promptPreflight';
import { getProductModel, getRoutedImageModes, getRoutedVideoModes, sanitizeProductGenerationParams } from './productModelCatalog';
import { usePromptHistoryStore } from '../stores/usePromptHistoryStore';
import { refundApiUsage, reserveApiUsage, updateApiUsage } from '../utils/usageMonitor';
import { resolveRouteMappingForSubmit, type RouteFallbackResolution } from './routeMapping';
import { requireWorkflowResourceHref, type CreativeHostResourceLocator } from './workflowResourceResolver';
import { alternateFromNode, prependAlternates } from '../components/workflow/batchAlternates';
import { applySelectedTakeMedia, beginWorkflowOperationTake, completeWorkflowOperationTake, pickTakeMedia } from '../components/workflow/operations';
import { validateWorkflowOperationOutputs } from '../components/workflow/operationRegistry';
import type { ProviderMaterializedReference } from './providerGenerationAdapter';
import { applyReferenceTranscodes, planReferenceTranscodes, type ReferenceTranscodePlanItem, type ReferenceTranscodeRequest } from './referenceTranscode';
import { deriveProductMode } from './generationPlan';
import { requestUiConfirm } from './uiConfirm';
import { resolveProviderGenerationExtension } from './userScriptProviderAdapter';
import { openModelRegistry } from './openModelRegistry';
import { sharedAssetPartitionStore } from './agentAssetLineage';
import { displayError } from './displayError';
import { isKeyDirectModelId } from './keyDirectModelId';
import { learnFromKeyDirectRejection } from './keyDirectCapabilities';
import { fetchRemoteMediaBlob } from './desktopNetwork';

export interface WorkflowHistoryPayload {
  name?: string;
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  prompt: string;
  mediaType?: 'image' | 'video';
}

export interface WorkflowGenerationRuntime {
  userApiKeys: UserApiKey[];
  confirmRouteFallback?: (resolution: RouteFallbackResolution) => boolean | Promise<boolean>;
  // 参考视频分辨率越界（1521）时询问是否转码；未提供时用全局确认弹窗，无 ConfirmHost（headless）时返回 false，不转码直接报错。
  confirmReferenceTranscode?: (request: ReferenceTranscodeRequest) => boolean | Promise<boolean>;
  // 测试/桌面端可注入；默认走浏览器 ffmpeg.wasm（videoTools.scaleVideoToPixelRange）。
  transcodeReferenceVideo?: (blob: Blob, item: ReferenceTranscodePlanItem) => Promise<Blob>;
  executeMedia?: (input: UnifiedIgnitionInput) => Promise<UnifiedIgnitionResult>;
  executeText?: typeof generateTextWithProvider;
  runId?: string;
  onCanonicalInput?: (input: CanonicalGenerationInput) => void;
 /** 可由 PromptBar/Agent 传入；未提供时从当前 Draft 节点生成同一稳定意图投影。 */
 promptIntent?: PromptIntent;
  /** 刷新后恢复已提交的视频任务；只传给支持 resume 的 Provider adapter。 */
  resumeProviderTaskId?: string;
 getProject?: () => WorkflowProject | null;
  onProjectChange?: (project: WorkflowProject) => void | Promise<void>;
  saveHistory?: (payload: WorkflowHistoryPayload) => void | Promise<void>;
  createId?: () => string;
  assets?: readonly WorkflowAssetReferenceInput[];
  loadMedia?: (storageKey: string) => Promise<Blob | null>;
  loadCreativeHostResource?: (locator: CreativeHostResourceLocator) => Promise<Blob | null>;
  fetchMedia?: (href: string) => Promise<Blob>;
  ingestMedia?: (file: File) => Promise<WorkflowMediaRecord>;
  encodeDataUrl?: (blob: Blob) => Promise<string>;
  createVideoPoster?: (blob: Blob) => Promise<Blob | null>;
}

interface ActiveRequest {
  requestId: string;
  controller: AbortController;
  runtime: WorkflowGenerationRuntime;
}

/**
 * 提交时冻结的执行目标：run 期间允许画布继续编辑其它节点/切换选择，
 * 产物落点只认 submit 瞬间捕获的 nodeId/位置/引用快照。沿用 draftVersion
 * 乐观并发令牌，与 draftAuthority/StudioRunRequest 同一机制。
 */
export interface WorkflowExecutionTarget {
  readonly projectId: string;
  readonly nodeId: string;
  /** submit 时发起节点快照（位置/尺寸/配置冻结） */
  readonly selectionSnapshot: WorkflowNode;
  /** submit 时解析出的图上游引用 */
  readonly references: readonly unknown[];
  /** 产物落点：非批量原位替换用此 center/尺寸；批量结果节点由此向右排布 */
  readonly outputTarget: { readonly nodeId: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly hostTarget: 'workflow';
  readonly revision: number;
}

const activeRequests = new Map<string, ActiveRequest>();
const requestKey = (projectId: string, nodeId: string) => `${projectId}:${nodeId}`;
const isAbort = (error: unknown) => Boolean(error && typeof error === 'object' && 'name' in error && error.name === 'AbortError');
const abortError = () => new DOMException('生成已停止', 'AbortError');

function modeFor(node: WorkflowNode): WorkflowGenerationMode {
  if (node.type === 'config') return node.metadata.config?.mode || 'image';
  if (node.type === 'text') return node.metadata.config?.mode || 'text';
  if (node.type === 'video') return node.metadata.config?.mode || 'video';
  if (node.type === 'audio') return 'audio';
  return node.metadata.config?.mode || 'image';
}

async function materializeCanonicalReferences(
  input: CanonicalGenerationInput,
  runtime: WorkflowGenerationRuntime,
  temporaryUrls: string[],
  allowArtifactReference: boolean,
  overrides?: ReadonlyMap<string, string>,
): Promise<ProviderMaterializedReference[]> {
  return Promise.all(input.references.map(async ({ resource, role, label, order }) => {
    const kind = resource.kind as 'image' | 'video' | 'audio';
    const override = overrides?.get(resource.resourceId);
    const href = override || await requireWorkflowResourceHref(resource, { loadMedia: runtime.loadMedia, loadCreativeHostResource: runtime.loadCreativeHostResource }, temporaryUrls, { allowArtifactReference });
    return {
      resourceId: resource.resourceId,
      type: kind,
      href,
      artifactRef: override ? undefined : resource.artifactRef,
      mimeType: override ? 'video/mp4' : resource.mimeType,
      label: label || resource.title,
      sourceName: resource.title,
      elementId: resource.sourceNodeId,
      role,
      order,
    };
  }));
}

async function defaultTranscodeReferenceVideo(blob: Blob, item: ReferenceTranscodePlanItem): Promise<Blob> {
  // 保留动态 import：videoTools 依赖浏览器 ffmpeg.wasm，静态引入会把 wasm 加载链带进 headless/Agent 与测试路径。
  const { scaleVideoToPixelRange } = await import('./videoTools');
  const result = await scaleVideoToPixelRange(blob, item.fromWidth, item.fromHeight, item.range, item.title);
  return result.blob;
}

function defaultConfirmReferenceTranscode(request: ReferenceTranscodeRequest): Promise<boolean> {
  const lines = request.items.map(item => '「' + item.title + '」' + item.fromWidth + '×' + item.fromHeight + ' → ' + item.toWidth + '×' + item.toHeight);
  return requestUiConfirm({
    title: '参考视频分辨率不符合要求',
    body: '将在本机用 ffmpeg 转码后再提交：' + lines.join('；') + '。转码本身不收费，参考视频变大可能影响生成计费。',
    confirmLabel: '转码并继续',
    cancelLabel: '取消',
  });
}

function patchInitiator(project: WorkflowProject, nodeId: string, metadata: Record<string, unknown>): WorkflowProject {
  return { ...project, nodes: project.nodes.map(node => node.id === nodeId ? { ...node, metadata: { ...node.metadata, ...metadata } } : node) };
}

async function publish(runtime: WorkflowGenerationRuntime, project: WorkflowProject) {
  const result = runtime.onProjectChange?.(project);
  await result;
  return project;
}

function canonical(runtime: WorkflowGenerationRuntime, fallback: WorkflowProject) {
  return runtime.getProject?.() || fallback;
}

async function toDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader === 'undefined') return '';
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('无法读取生成结果'));
    reader.readAsDataURL(blob);
  });
}

async function mediaResult(
  result: Extract<UnifiedIgnitionResult, { ok: true }>,
  mode: 'image' | 'video',
  runtime: WorkflowGenerationRuntime,
  signal?: AbortSignal,
) {
  let record: WorkflowMediaRecord | undefined;
  try {
    const blob = /^data:/i.test(result.mediaUrl)
      ? await workflowDataUrlToBlob(result.mediaUrl)
      : await (runtime.fetchMedia || (href => fetchRemoteMediaBlob(href, {
        // 桌面端通过 Rust IPC 下载远程产物，绕过 WebView CORS；Web 端仍使用浏览器 fetch。
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(120_000)])
          : AbortSignal.timeout(120_000),
        fallbackMimeType: result.mimeType,
      })))(result.mediaUrl);
    const extension = mode === 'video' ? 'mp4' : 'png';
    const file = typeof File === 'undefined' ? Object.assign(blob, { name: `workflow-result.${extension}`, lastModified: Date.now() }) as File : new File([blob], `workflow-result.${extension}`, { type: result.mimeType || blob.type, lastModified: Date.now() });
    record = await (runtime.ingestMedia || ingestWorkflowMedia)(file);
    // 远端临时 URL（RunningHub 等 24h 链接）只进 provenance；节点媒体以本地 storageKey 为准。
    return { blob, record: result.remoteMediaUrl ? { ...record, remoteUrl: result.remoteMediaUrl } : record };
  } finally {
    // 外层已中止时丢弃刚入库的半成品引用，避免悬挂媒体残留。
    if (signal?.aborted && record) await discardWorkflowMediaRecord(record.storageKey).catch(() => undefined);
    if (result.mediaUrl.startsWith('blob:')) URL.revokeObjectURL(result.mediaUrl);
  }
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal) {
  if (signal.aborted) return Promise.reject<T>(abortError());
  return Promise.race([promise, new Promise<T>((_, reject) => signal.addEventListener('abort', () => reject(abortError()), { once: true }))]);
}

/** True while this session holds a live request for the node (used to tell real runs from interrupted ones). */
export function isWorkflowGenerationActive(projectId: string, nodeId: string) {
  return activeRequests.has(requestKey(projectId, nodeId));
}

const STOPPED_BILLING_UNKNOWN = '已停止本地等待；上游可能仍在运行并计费，请在用量记录中核对后再重跑。';

/** 生成结局：每种终态只在 terminalGenerationPatch 一处构造。 */
export type WorkflowGenerationOutcome =
  | { readonly kind: 'succeeded' }
  | { readonly kind: 'failed'; readonly error: string; readonly download?: { readonly providerTaskId: string | undefined }; readonly resume?: { readonly providerTaskId: string } }
  | { readonly kind: 'stopped'; readonly node: WorkflowNode | undefined }
  | { readonly kind: 'interrupted'; readonly error: string; readonly resume?: { readonly providerTaskId: string } };

// 在途字段：任何终态都必须清空，否则残留 requestId/文案会让节点看起来仍在跑。
// generationProviderTaskId 不在此列：终态上的残留任务 ID 只作溯源，不会被恢复（见 resumeProviderTaskId 注释）。
const IN_FLIGHT_CLEARED = { generationRequestId: undefined, generationStartedAt: undefined, generationMessage: undefined, generationTransfer: undefined } as const;

export function terminalGenerationPatch(outcome: WorkflowGenerationOutcome): Partial<WorkflowNode['metadata']> {
  switch (outcome.kind) {
    case 'succeeded':
      return { ...IN_FLIGHT_CLEARED, status: 'success', error: undefined, progress: 100, generationDownloadPending: undefined, generationResumePending: undefined };
    case 'failed':
      // 下载失败：保留上游任务并标记待下载，重试只查询下载、不重新提交。
      if (outcome.download) return { ...IN_FLIGHT_CLEARED, status: 'error', error: outcome.error, progress: undefined, generationProviderTaskId: outcome.download.providerTaskId, generationDownloadPending: true, generationResumePending: undefined };
      // 查不到状态（断网、轮询预算耗尽）：上游多半仍在跑，重试只续查原任务。
      if (outcome.resume) return { ...IN_FLIGHT_CLEARED, status: 'error', error: outcome.error, progress: undefined, generationProviderTaskId: outcome.resume.providerTaskId, generationResumePending: true, generationDownloadPending: undefined };
      return { ...IN_FLIGHT_CLEARED, status: 'error', error: outcome.error, progress: undefined, generationDownloadPending: undefined, generationResumePending: undefined };
    case 'interrupted':
      // 刷新 / 关页中断：已有任务 ID 的节点重试时续查原任务，不能重提（否则重复扣费）。
      return outcome.resume
        ? { ...IN_FLIGHT_CLEARED, status: 'error', error: outcome.error, progress: undefined, generationProviderTaskId: outcome.resume.providerTaskId, generationResumePending: true }
        : { ...IN_FLIGHT_CLEARED, status: 'error', error: outcome.error, progress: undefined };
    case 'stopped': {
      // 停止不能掩盖可能的上游计费：已提交且未退款的任务保持可见的错误态。
      const meta = outcome.node?.metadata;
      const billingUnknown = meta?.generationBillableState === 'unknown'
        || (Boolean(meta?.generationProviderTaskId) && meta?.generationBillableState !== 'refunded');
      return billingUnknown
        ? { ...IN_FLIGHT_CLEARED, progress: undefined, status: 'error', error: STOPPED_BILLING_UNKNOWN, generationBillableState: 'unknown' }
        : { ...IN_FLIGHT_CLEARED, progress: undefined, status: 'idle', error: undefined };
    }
  }
}

export function cancelWorkflowGeneration(projectId: string, nodeId: string) {
  const key = requestKey(projectId, nodeId);
  const active = activeRequests.get(key);
  if (!active) return false;
  activeRequests.delete(key);
  active.controller.abort();
  const project = active.runtime.getProject?.();
  if (project) publish(active.runtime, patchInitiator(project, nodeId, terminalGenerationPatch({ kind: 'stopped', node: project.nodes.find(item => item.id === nodeId) })))
    .catch(error => console.warn('[Workflow] Stop state publish failed.', error));
  return true;
}

/**
 * 本会话没有在途请求的 loading 节点（中断、丢失标签页、恢复放弃）被停止时的终态：
 * 与 UI 停止走同一计费感知补丁。非 loading 节点返回 null（无事可做）。
 */
export function stopOrphanedWorkflowNode(project: WorkflowProject, nodeId: string): WorkflowProject | null {
  const node = project.nodes.find(item => item.id === nodeId);
  if (node?.metadata.status !== 'loading') return null;
  return patchInitiator(project, nodeId, terminalGenerationPatch({ kind: 'stopped', node }));
}

/**
 * 刷新后仍是 loading、本会话没有对应执行中请求、且无法续接上游视频任务的节点。
 * 这些节点不会再有任何回调把它们拉出 loading，必须显式转为错误态。
 */
export function findInterruptedWorkflowNodes(project: WorkflowProject, options: { readonly canResume: boolean }): WorkflowNode[] {
  return project.nodes.filter(node => node.metadata.status === 'loading'
    && !activeRequests.has(requestKey(project.id, node.id))
    && !(options.canResume && isResumableGenerationNode(node)));
}

/** 有供应商任务 ID 的图片 / 视频节点：刷新后可续查原任务（RunningHub 与桌面 Runtime 都支持 resumeProviderTaskId）。 */
export function isResumableGenerationNode(node: Pick<WorkflowNode, 'metadata'>): boolean {
  const mode = node.metadata.config?.mode;
  return (mode === 'video' || mode === 'image') && Boolean(node.metadata.generationProviderTaskId);
}

export async function runWorkflowGeneration(project: WorkflowProject, nodeId: string, runtime: WorkflowGenerationRuntime): Promise<WorkflowProject> {
  const initialNode = project.nodes.find(node => node.id === nodeId);
  if (!initialNode) return project;
  if (activeRequests.has(requestKey(project.id, nodeId))) return canonical(runtime, project);
  // 生成记录挂在结果节点上（image 节点本身），不看节点类型。
  const isImageOperation = initialNode.metadata.operation?.capabilityId === 'image.generate@1';
  if (initialNode.metadata.operation && !isImageOperation) {
    return publish(runtime, patchInitiator(canonical(runtime, project), nodeId, { status: 'error', error: '该结果节点需要对应的处理执行器重跑', progress: undefined }));
  }
  if (initialNode.type === 'script') return publish(runtime, patchInitiator(canonical(runtime, project), nodeId, { status: 'error', error: '脚本节点请双击打开编辑器进行拆解和批量生成', progress: undefined }));
  const mode = modeFor(initialNode);
  if (mode === 'audio') {
    return publish(runtime, patchInitiator(canonical(runtime, project), nodeId, { status: 'error', error: '音频生成暂未支持', progress: undefined }));
  }
  // 角色/风格锁定：镜头节点生成前，把已批准锚点接成可见连线；锚点未批准/缺失则不生成。
  if (initialNode.shot) {
    const base = canonical(runtime, project);
    const plan = planAnchorConnections(base.nodes, base.connections, () => nanoid());
    const blocking = plan.issues.filter(issue => issue.shotNodeId === nodeId);
    if (blocking.length > 0) {
      return publish(runtime, patchInitiator(base, nodeId, { status: 'error', error: blocking.map(issue => issue.message).join('；'), progress: undefined }));
    }
    const added = plan.connections.filter(connection => connection.toNodeId === nodeId);
    if (added.length > 0) {
      const withAnchors: WorkflowProject = { ...base, connections: [...base.connections, ...added] };
      await publish(runtime, withAnchors);
      project = withAnchors;
    }
  }

  // 同一节点已有在途请求：忽略重复触发（连击、Agent 重放），绝不取消旧请求后重新提交。停止走 cancelWorkflowGeneration。
  if (activeRequests.has(requestKey(project.id, nodeId))) return canonical(runtime, project);
  const key = requestKey(project.id, nodeId);
  const requestId = runtime.runId || nanoid();
  const controller = new AbortController();
  activeRequests.set(key, { requestId, controller, runtime });
  let current = patchInitiator(canonical(runtime, project), nodeId, { status: 'loading', error: undefined, progress: 0, generationRequestId: requestId, generationStartedAt: Date.now(), generationMessage: undefined });
  await publish(runtime, current);
  const temporaryUrls: string[] = [];
  const preparedNodes: WorkflowNode[] = [];
  const preparedConnections: WorkflowProject['connections'] = [];
  const preparedHistory: WorkflowHistoryPayload[] = [];
  let committed = false;
  let operationTakeId: string | undefined;
  let singleTextContent: string | undefined;
  let singleMediaRecord: WorkflowMediaRecord | undefined;

  const stillActive = () => {
    if (activeRequests.get(key)?.requestId !== requestId || controller.signal.aborted) return false;
    return canonical(runtime, current).nodes.some(node => node.id === nodeId && node.metadata.generationRequestId === requestId);
  };
  try {
    const initiating = canonical(runtime, current).nodes.find(node => node.id === nodeId) || initialNode;
    const config = initiating.metadata.config || { mode };
    const modelRef = config.modelId || '';
    if (mode !== 'text' && !modelRef) {
      throw new Error(`请先在 PromptBar 明确选择${mode === 'video' ? '视频' : '图片'}产品模型。`);
    }
    const productModel = mode === 'text' ? undefined : getProductModel(modelRef);
    if (mode !== 'text' && productModel?.capability !== mode) {
      throw new Error(`Workflow ${mode === 'video' ? '视频' : '图片'}生成仅支持平台预设产品模型，请重新选择模型。`);
    }
    const selectionRef = productModel?.id || modelRef;
    const source = canonical(runtime, current);
    const promptIntent = runtime.promptIntent?.targetNodeId === initiating.id
      ? runtime.promptIntent
      : promptIntentFromNode(initiating, 'generate');
    const resolvedInputs = resolveWorkflowInputs(initiating, source.nodes, source.connections, { assets: runtime.assets, promptIntent });
    // ── 冻结 ExecutionTarget：run 期间画布可以继续编辑/切换选择，
    // 产物落点、批量排布、引用身份都只认 submit 瞬间这份快照。───
    const executionTarget: WorkflowExecutionTarget = Object.freeze({
      projectId: project.id,
      nodeId,
      selectionSnapshot: Object.freeze({ ...initiating, metadata: Object.freeze({ ...initiating.metadata }), position: Object.freeze({ ...initiating.position }) }),
      references: Object.freeze(resolvedInputs.references.slice()),
      outputTarget: Object.freeze({
        nodeId,
        x: initiating.position.x,
        y: initiating.position.y,
        width: initiating.width,
        height: initiating.height,
      }),
      hostTarget: 'workflow',
      revision: project.draftVersion || 1,
    });
    let productMode: ProductModelMode = deriveProductMode(
      mode,
      config.submode as ProductModelMode | undefined,
      productModel,
      resolvedInputs.references.map(reference => reference.resource),
    );
    const resolved = await resolveRouteMappingForSubmit(
      mode === 'text'
        ? { kind: 'runtime-capability', capability: 'agent-text' }
        : { kind: 'product-mode', productModelId: selectionRef, mode: productMode },
      runtime.userApiKeys,
      runtime.confirmRouteFallback,
    );
    const providerExtension = resolveProviderGenerationExtension(resolved.key);
    const hasOpenModelAdapter = Boolean(openModelRegistry.resolveAdapterForKey(resolved.key, selectionRef, resolved.routeId, productMode));
    if (providerExtension.kind === 'official' && mode === 'video' && productModel && config.submode) {
      const routedModes = getRoutedVideoModes(productModel.id, resolved.key.provider, resolved.routeId, resolved.key.id);
      if (!routedModes.includes(config.submode as ProductModelMode)) {
        const label = config.submode === 'first-last-frame' ? '首尾帧' : config.submode === 'reference-to-video' ? '全能参考' : config.submode === 'image-to-video' ? '图生视频' : config.submode === 'video-edit' ? '视频编辑' : '文生视频';
        throw new Error(`当前 API 线路不支持${label}，请更换生成方式或重新映射支持该能力的 Provider。`);
      }
    }
    if (providerExtension.kind === 'official' && mode === 'image' && productModel && config.submode) {
      const routedModes = getRoutedImageModes(productModel.id, resolved.key.provider, resolved.routeId, resolved.key.id);
      if (!routedModes.includes(config.submode as ProductModelMode)) {
        const label = config.submode === 'image-to-image' ? '图生图' : config.submode === 'image-inpaint' ? '局部编辑' : config.submode === 'image-layer-split' ? '图层拆分' : '文生图';
        throw new Error(`当前 API 线路不支持${label}，请更换生成方式或重新映射支持该能力的 Provider。`);
      }
    }

    const mediaLabels = mode === 'text'
      ? resolvedInputs.resources.filter(resource => resource.kind !== 'text').map(resource => `[参考媒体: ${resource.title} (${resource.kind})]`)
      : [];
    const stylePreset = config.styleId ? STYLE_PRESETS.find(s => s.id === config.styleId) : undefined;
    const cameraPrefix = config.camera ? [config.camera.camera, config.camera.lens, config.camera.focalLength, config.camera.aperture].filter(Boolean).join(', ') : '';
    const movement = mode === 'video' && config.cameraMovement ? CAMERA_MOVEMENTS.find(m => m.id === config.cameraMovement) : undefined;
    const movementKeyword = movement?.promptKeyword || (mode === 'video' ? config.customMovement : '');
    const promptPrefix = [stylePreset?.promptPrefix, cameraPrefix, movementKeyword].filter(Boolean).join(', ');
    const prompt = [promptPrefix, resolvedInputs.prompt, ...mediaLabels]
      .map(value => value?.trim()).filter(Boolean).join('\n\n');
    if (!prompt) throw new Error('请填写提示词。');

    usePromptHistoryStore.getState().record({
        prompt,
        mode: mode === 'video' ? 'video' : mode === 'text' ? 'text' : 'image',
        source: 'workflow',
    });

    const preflight = await runPreflight(prompt, resolved.routeId, runtime.userApiKeys, mode, {
      optimize: Boolean(config.enhancePrompt),
      localComplianceCheck: config.realPersonCheck !== false,
      confirmRouteFallback: runtime.confirmRouteFallback,
    });
    const effectivePrompt = preflight.optimizedPrompt;
    if (preflight.complianceWarnings.length > 0) {
      current = patchInitiator(canonical(runtime, current), nodeId, terminalGenerationPatch({ kind: 'failed', error: `合规警告：检测到敏感关键词 ${preflight.complianceWarnings.join(', ')}，请修改提示词后重试。` }));
      await publish(runtime, current);
      throw new Error(`合规校验未通过：${preflight.complianceWarnings.join(', ')}`);
    }

    const capability = getGenerationCapability(runtime.userApiKeys, mode, selectionRef);
    let effectiveAspectRatio = config.aspectRatio as UnifiedIgnitionInput['aspectRatio'];
    if (config.preserveReferenceAspectRatio && resolvedInputs.references.some(reference => reference.resource.kind === 'image' && reference.resource.available)) {
      const firstImageReference = resolvedInputs.references.find(reference => reference.resource.kind === 'image' && reference.resource.available);
      if (firstImageReference) {
        const refNode = source.nodes.find(node => node.id === firstImageReference.resource.sourceNodeId);
        const naturalWidth = refNode?.metadata.naturalWidth;
        const naturalHeight = refNode?.metadata.naturalHeight;
        if (naturalWidth && naturalHeight && naturalHeight > 0) {
          const targetRatio = naturalWidth / naturalHeight;
          const candidates = (capability.aspectRatios || []).filter(ratio => ratio !== 'adaptive');
          const matched = candidates.length > 0
            ? candidates.reduce<{ ratio: string; diff: number }>((best, ratio) => {
                const [w, h] = ratio.split(':').map(Number);
                if (!w || !h) return best;
                const diff = Math.abs(w / h - targetRatio);
                return diff < best.diff ? { ratio, diff } : best;
              }, { ratio: candidates[0], diff: Infinity }).ratio
            : undefined;
          if (matched) effectiveAspectRatio = matched as UnifiedIgnitionInput['aspectRatio'];
        }
      }
    }
    let canonicalInput = buildCanonicalGenerationInput({
      targetNode: initiating,
      inputs: resolvedInputs,
      prompt: effectivePrompt,
      mode,
      submode: productMode,
      parameters: {
        modelId: selectionRef,
        aspectRatio: effectiveAspectRatio,
        durationSec: config.durationSec,
        resolution: config.resolution,
        quality: config.quality,
        generateAudio: config.generateAudio,
        watermark: config.watermark,
      },
    });
    const inputError = canonicalInput.diagnostics.find(item => item.severity === 'error');
    if (inputError) throw new Error(inputError.message);
    runtime.onCanonicalInput?.(canonicalInput);
    const providerContext = {
      provider: resolved.key.provider,
      routeId: resolved.routeId,
      productModelId: selectionRef,
    };
    let referenceOverrides: Map<string, string> | undefined;
    if (mode !== 'text' && !hasOpenModelAdapter) {
      let providerValidation = providerExtension.generation.validate(canonicalInput, providerContext);
      const transcodePlan = providerValidation.ok ? null : planReferenceTranscodes(canonicalInput, providerValidation.errors);
      if (transcodePlan && await (runtime.confirmReferenceTranscode || defaultConfirmReferenceTranscode)({ items: transcodePlan })) {
        if (!stillActive()) throw abortError();
        current = patchInitiator(canonical(runtime, current), nodeId, { status: 'loading', generationRequestId: requestId, generationMessage: '正在转码参考视频…' });
        await publish(runtime, current);
        const transcode = runtime.transcodeReferenceVideo || defaultTranscodeReferenceVideo;
        referenceOverrides = new Map();
        for (const item of transcodePlan) {
          const reference = canonicalInput.references.find(entry => entry.resource.resourceId === item.resourceId);
          if (!reference) throw new Error('参考视频「' + item.title + '」已不存在，无法转码。');
          const sourceHref = await requireWorkflowResourceHref(reference.resource, { loadMedia: runtime.loadMedia, loadCreativeHostResource: runtime.loadCreativeHostResource }, temporaryUrls, { allowArtifactReference: false });
          const sourceBlob = /^(?:blob|data):/i.test(sourceHref)
            ? await fetch(sourceHref).then(response => response.blob())
            : await (runtime.fetchMedia || (href => fetchRemoteMediaBlob(href, { signal: controller.signal })))(sourceHref);
          const output = await transcode(sourceBlob, item);
          if (!stillActive()) throw abortError();
          const outputUrl = URL.createObjectURL(output);
          temporaryUrls.push(outputUrl);
          referenceOverrides.set(item.resourceId, outputUrl);
        }
        canonicalInput = applyReferenceTranscodes(canonicalInput, transcodePlan);
        runtime.onCanonicalInput?.(canonicalInput);
        providerValidation = providerExtension.generation.validate(canonicalInput, providerContext);
      }
      if (!providerValidation.ok) throw new Error(providerValidation.errors[0]?.message || '当前 AI 服务不支持该生成输入。');
    }
    const materializedReferences = await materializeCanonicalReferences(canonicalInput, runtime, temporaryUrls, Boolean(resolved.key.runtimeManaged), referenceOverrides);
    const providerRequest = providerExtension.generation.serialize(canonicalInput, materializedReferences, providerContext);
    const generationSubmode = providerRequest.generationSubmode;
    const references = providerRequest.references;

    const createId = runtime.createId || nanoid;
    if (isImageOperation) {
      const latest = canonical(runtime, current);
      const operation = latest.nodes.find(node => node.id === nodeId);
      if (!operation) throw new Error('图片生成 Operation 已不存在');
      const started = await beginWorkflowOperationTake(operation, {
        id: createId(),
        snapshotId: createId(),
        renderedPrompt: effectivePrompt,
        routeId: resolved.routeId,
      });
      operationTakeId = started.take.id;
      // beginWorkflowOperationTake 会 await（recipe 哈希）；期间批量运行的其他节点可能已写回。
      // 创建新 Take 时必须基于此刻的最新状态，只替换本节点，不能用 await 之前的快照整体覆盖。
      const fresh = canonical(runtime, latest);
      current = { ...fresh, nodes: fresh.nodes.map(node => node.id === nodeId ? started.node : node) };
      await publish(runtime, current);
    }
    const count = mode === 'text' ? 1 : Math.max(1, Math.min(4, config.count || 1));
    const batched = count > 1;
    const batchId = batched ? createId() : undefined;
    const previousStorageKey = executionTarget.selectionSnapshot.metadata.storageKey;
    // 运行期间用户换了该节点的媒体（选了别的版本、重新上传）：结果另存为新节点并连线，绝不覆盖用户的选择。
    let detachedResult = false;
    const userReplacedMedia = () => {
      const liveKey = canonical(runtime, current).nodes.find(node => node.id === nodeId)?.metadata.storageKey;
      return liveKey !== previousStorageKey && liveKey !== singleMediaRecord?.storageKey;
    };
    // 多张生成：第一张原位替换源节点（首图），其余作为首图节点的备选（metadata.alternates），不是画布节点；
    // 画布上总数 ≤4 显示成首图后面的斜叠卡片，更多是节点下方的网格（DESIGN 01 §13.3）。stackedIds 记录这些“待成为备选”的结果。
    let singleMediaPushed = false;
    const stackedIds = new Set<string>();
    const sourcePromptMetadata = (() => {
      const source = canonical(runtime, current).nodes.find(node => node.id === nodeId) || initialNode;
      return { prompt: source.metadata.prompt, richTextDocument: source.metadata.richTextDocument };
    })();
    // 原位替换以节点的最新位置为锚（运行期间用户可能拖动过节点），保持中心点不变。
    const liveAnchorCenter = () => {
      const live = canonical(runtime, current).nodes.find(node => node.id === nodeId);
      const box = live && typeof live.width === 'number' && typeof live.height === 'number'
        ? { x: live.position.x, y: live.position.y, width: live.width, height: live.height }
        : executionTarget.outputTarget;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const pushResultNode = (record: WorkflowMediaRecord, index: number) => {
      const resultSize = fitWorkflowMediaSize(mode as 'image' | 'video', record.naturalWidth, record.naturalHeight);
      const stacked = batched && !detachedResult;
      const anchor = liveAnchorCenter();
      const anchorCenterX = anchor.x;
      const anchorCenterY = anchor.y;
      const resultPosition = stacked
        ? { x: anchorCenterX - resultSize.width / 2, y: anchorCenterY - resultSize.height / 2 }
        : { x: executionTarget.outputTarget.x + executionTarget.outputTarget.width + 80, y: executionTarget.outputTarget.y + index * 48 };
      const resultNode = {
        ...createWorkflowNode(createId(), mode, resultPosition, {
          // 同批结果继承源节点的提示词，便于展开后单独查看或重跑。
          prompt: sourcePromptMetadata.prompt ?? effectivePrompt,
          ...(sourcePromptMetadata.richTextDocument ? { richTextDocument: sourcePromptMetadata.richTextDocument } : {}),
          ...record,
          href: undefined,
          status: 'success',
          config: executionTarget.selectionSnapshot.metadata.config,
          sourceOperationNodeId: isImageOperation ? nodeId : undefined,
          operationTakeId: isImageOperation ? operationTakeId : undefined,
          operationOutputRole: isImageOperation ? 'result_image' : undefined,
        }),
        ...resultSize,
      };
      resultNode.title = mode === 'video' ? '生成视频' : '生成图片';
      preparedNodes.push(resultNode);
      if (!stillActive()) throw abortError();
      // 同批的其余结果是首图的备选，不是源节点的下游，不连线（否则重跑会把它们当成输入/输出链）。
      if (stacked) { stackedIds.add(resultNode.id); return; }
      preparedConnections.push({
        id: createId(), fromNodeId: nodeId, toNodeId: resultNode.id,
        kind: isImageOperation ? 'operation-output' : 'data',
        role: isImageOperation ? 'result_image' : undefined,
        order: isImageOperation ? index : undefined,
      });
    };

    // 一次运行多张时节点上的费用是整批合计（之前每张覆盖一次，2 张、4 张都只显示单张价）。
    let runEstimatedTotal = 0;
    let runActualTotal = 0;
    let runActualKnown = false;
    for (let index = 0; index < count; index += 1) {
      if (!stillActive()) throw abortError();
      // 单节点没有真实百分比，不写 0%；批量时按已完成张数给出进度。
      current = patchInitiator(canonical(runtime, current), nodeId, { status: 'loading', progress: batched ? Math.round(index / count * 90) : undefined, generationTransfer: undefined, generationRequestId: requestId, generationStartedAt: Date.now(), generationMessage: undefined, error: undefined });
      await publish(runtime, current);

      if (mode === 'text') {
        const content = await (runtime.executeText || generateTextWithProvider)(effectivePrompt, resolved.routeId, resolved.key, { signal: controller.signal });
        if (!stillActive()) throw abortError();
        if (batched) {
          const resultNode = createWorkflowNode(createId(), 'text', { x: executionTarget.outputTarget.x + executionTarget.outputTarget.width + 80, y: executionTarget.outputTarget.y + index * 48 }, { content, status: 'success' });
          resultNode.title = '生成文本';
          preparedNodes.push(resultNode);
          if (!stillActive()) throw abortError();
          preparedConnections.push({ id: createId(), fromNodeId: nodeId, toNodeId: resultNode.id });
        } else {
          singleTextContent = content;
          const latest = canonical(runtime, current);
          current = {
            ...latest,
            nodes: latest.nodes.map(node => node.id === nodeId
              ? { ...node, type: 'text', metadata: { ...node.metadata, content, status: 'loading' as const, error: undefined, progress: 100 } }
              : node),
          };
        }
        if (!stillActive()) throw abortError();
        const dataUrl = await (runtime.encodeDataUrl || toDataUrl)(new Blob([content], { type: 'text/plain' })).catch(() => '');
        if (!stillActive()) throw abortError();
        preparedHistory.push({ name: '生成文本', dataUrl, mimeType: 'text/plain', width: 0, height: 0, prompt: effectivePrompt, mediaType: undefined });
        continue;
      }

      // 计费按清洗后的参数预估：供应商会回落不支持的分辨率/时长，-1（自动）不计入预估时长。
      const billed = sanitizeProductGenerationParams(providerRequest.productModelId, {
        mode: generationSubmode as Parameters<typeof sanitizeProductGenerationParams>[1]['mode'],
        aspectRatio: providerRequest.aspectRatio as UnifiedIgnitionInput['aspectRatio'],
        resolution: providerRequest.resolution, quality: providerRequest.quality, durationSec: providerRequest.durationSec,
        mediaType: mode === 'video' ? 'video' : 'image',
      }, { provider: resolved.key.provider, routeId: resolved.routeId });
      const reservedDuration = typeof billed.durationSec === 'number' && billed.durationSec > 0 ? billed.durationSec : undefined;
      const usage = runtime.executeMedia ? null : await reserveApiUsage({ key: resolved.key, productModelId: selectionRef, routeId: resolved.routeId, type: mode === 'video' ? 'video' : 'image', durationSec: reservedDuration, count: 1, resolution: billed.resolution, quality: billed.quality });
      let usageReconciled = false;
      // 上游任务一旦提交，本地停止只是不再等待；没有供应商确认取消时，计费状态只能是 unknown。
      let submittedProviderTaskId: string | undefined;
      if (usage) {
        current = patchInitiator(canonical(runtime, current), nodeId, {
          generationUsageRecordId: usage.id,
          generationEstimatedCost: typeof usage.estimatedCost === 'number' ? (runEstimatedTotal += usage.estimatedCost) : usage.estimatedCost,
          generationCurrency: usage.currency,
          generationBillableState: usage.billableState,
        });
        await publish(runtime, current);
      }
      // 字节进度回调很密：同一阶段下字节增长不足约 1% 且距上次写入不足 250ms 时跳过，避免撤销栈与整张画布被高频刷新。
      let lastTransfer: GenerationTransfer | undefined;
      let lastTransferAt = 0;
      let result: UnifiedIgnitionResult;
      try {
        const provider = (runtime.executeMedia || executeUnifiedIgnition)({
          elementId: nodeId, prompt: effectivePrompt, modelId: resolved.routeId, apiKeyPayload: resolved.key,
          productModelId: providerRequest.productModelId,
          generationCapability: providerRequest.capability,
          generationSubmode,
          aspectRatio: providerRequest.aspectRatio as UnifiedIgnitionInput['aspectRatio'], durationSec: providerRequest.durationSec,
          resolution: providerRequest.resolution, quality: providerRequest.quality, generateAudio: providerRequest.generateAudio, watermark: providerRequest.watermark,
          webSearch: config.webSearch, realPersonCheck: config.realPersonCheck, references,
         canonicalInput,
         materializedReferences,
         signal: controller.signal,
          // 恢复优先级：调用方显式传入（启动恢复）> 节点上仍在跑的持久化任务。
          // 必须看 initialNode（本次 run 前的持久化快照）：current 已在 L173 被强制置 loading，
          // 用它判断会把"已完成/已失败"节点误当成在途。仅 run 前就是 'loading' 才说明
          // 供应商任务可能仍在跑；success/error/idle 是终态，其上残留的 generationProviderTaskId
          // 指向已完结的上游任务，恢复它会跳过正常重跑。
          // loading 中断或仅下载失败时恢复原任务：只查询并下载，绝不重新提交。
          resumeProviderTaskId: runtime.resumeProviderTaskId
            || (initialNode.metadata.status === 'loading' || initialNode.metadata.generationDownloadPending || initialNode.metadata.generationResumePending ? initialNode.metadata.generationProviderTaskId : undefined),
          onProgress: (progress, message, detail) => {
            if (!stillActive()) return;
            const now = Date.now();
            if (progress === undefined && detail && lastTransfer?.phase === detail.phase && detail.loaded !== undefined && detail.loaded !== detail.total) {
              const grown = detail.loaded - (lastTransfer.loaded ?? 0);
              if (now - lastTransferAt < 250 && !(detail.total && grown >= detail.total / 100)) return;
            }
            lastTransfer = detail;
            lastTransferAt = now;
            const startedAt = current.nodes.find(node => node.id === nodeId)?.metadata.generationStartedAt || now;
            // progress 为 undefined 表示上游没有真实百分比：保留原值，只更新文案与传输明细。
            current = patchInitiator(canonical(runtime, current), nodeId, { status: 'loading', ...(progress === undefined ? {} : { progress: Math.max(0, Math.min(99, progress)) }), generationTransfer: detail, generationRequestId: requestId, generationMessage: message, generationStartedAt: startedAt });
            void publish(runtime, current);
           },
          onProviderTaskLifecycle: async event => {
            if (!usage) return;
            if (event.phase === 'submitted' || event.phase === 'running') submittedProviderTaskId = event.providerTaskId;
            if (event.phase === 'submitted') {
              await updateApiUsage(usage.id, { status: 'queued', providerTaskId: event.providerTaskId, submitTime: event.submittedAt });
              current = patchInitiator(canonical(runtime, current), nodeId, { generationProviderTaskId: event.providerTaskId, generationMessage: '任务已提交，等待供应商处理' });
              // 任务 ID 必须立刻落盘：否则提交后、下一次进度前刷新会丢失任务，只能重提并重复扣费。
              await publish(runtime, current);
            } else if (event.phase === 'running') {
              await updateApiUsage(usage.id, { status: 'running', providerTaskId: event.providerTaskId, startTime: Date.now() });
              current = patchInitiator(canonical(runtime, current), nodeId, { generationProviderTaskId: event.providerTaskId, generationMessage: event.remoteStatus || '供应商正在生成' });
              await publish(runtime, current);
            } else if (event.phase === 'cancelled') {
              if (event.canceled) {
                await refundApiUsage(usage.id, '供应商已确认取消');
                current = patchInitiator(canonical(runtime, current), nodeId, { generationBillableState: 'refunded', generationMessage: '供应商已确认取消' });
              } else {
                await updateApiUsage(usage.id, { status: 'submission_unknown', billableState: 'unknown', providerTaskId: event.providerTaskId, error: event.message });
                current = patchInitiator(canonical(runtime, current), nodeId, { generationBillableState: 'unknown', generationMessage: event.upstreamStillRunning ? '已停止本地等待；上游可能仍在运行并计费' : event.message });
              }
            } else {
              usageReconciled = true;
              const currency = event.currency === 'USD' || event.currency === 'CNY' ? event.currency : undefined;
              await updateApiUsage(usage.id, {
                status: event.status === 'succeeded' ? 'succeeded' : event.status === 'cancelled' ? 'canceled' : event.status === 'failed' || event.status === 'expired' ? 'failed' : 'polling_unknown',
                billableState: event.amount !== undefined ? 'actual' : 'unknown',
                actualCost: event.amount,
                actualTokens: event.totalTokens,
                currency,
                finishTime: Date.now(),
              });
              if (event.amount !== undefined) {
                runActualTotal += event.amount;
                runActualKnown = true;
              }
              current = patchInitiator(canonical(runtime, current), nodeId, {
                generationActualCost: runActualKnown ? runActualTotal : event.amount,
                generationActualTokens: event.totalTokens,
                generationCurrency: currency || usage.currency,
                generationBillableState: event.amount !== undefined ? 'actual' : 'unknown',
              });
            }
            await publish(runtime, current);
          },
        });
        result = await raceAbort(provider, controller.signal);
      } catch (error) {
        const isSeedance = resolved.routeId.toLowerCase().includes('seedance');
        // 用户停止后供应商可能抛出非 AbortError（如 fetch 中断的 TypeError），以 signal 状态为准。
        const aborted = isAbort(error) || controller.signal.aborted;
        if (usage) await updateApiUsage(usage.id, {
          // 下载失败时供应商已生成完成：计费与生成状态记为成功，与本地保存分开。
          status: error instanceof ProviderDownloadError ? 'succeeded'
            : error instanceof SeedanceSubmissionUnknownError || error instanceof ProviderSubmissionUnknownError || error instanceof ProviderTaskStatusUnknownError || (aborted && (isSeedance || submittedProviderTaskId)) ? 'submission_unknown'
            : aborted ? 'canceled' : 'failed',
          ...(error instanceof ProviderDownloadError || error instanceof ProviderTaskStatusUnknownError ? { providerTaskId: error.providerTaskId } : submittedProviderTaskId ? { providerTaskId: submittedProviderTaskId } : {}),
          ...(usageReconciled ? {} : { billableState: 'unknown' as const }),
          error: aborted ? '生成已停止' : error instanceof Error ? error.message : '生成失败',
        });
        throw aborted && !isAbort(error) ? abortError() : error;
      }
      if (controller.signal.aborted) throw abortError();
      if (!result.ok) {
        // 供应商侧已把用户停止归一成 aborted；不能记为失败，也不能把节点置为 error。
        if ('aborted' in result && result.aborted) {
          if (usage) await updateApiUsage(usage.id, { status: submittedProviderTaskId ? 'submission_unknown' : 'canceled', ...(usageReconciled ? {} : { billableState: 'unknown' as const }), error: '生成已停止' });
          throw abortError();
        }
        const errorMessage = 'errorMessage' in result ? result.errorMessage : '生成失败';
        if ('downloadPendingTaskId' in result && result.downloadPendingTaskId) {
          // 生成已完成，只是下载失败：用量记成功，节点保留任务 ID 供重新下载。
          if (usage) await updateApiUsage(usage.id, { status: 'succeeded', providerTaskId: result.downloadPendingTaskId, error: errorMessage });
          throw new ProviderDownloadError(errorMessage, result.downloadPendingTaskId, '');
        }
        if ('statusPendingTaskId' in result && result.statusPendingTaskId) {
          // 查不到状态 ≠ 失败：计费未知，保留任务 ID；重试只续查，不重提。
          if (usage) await updateApiUsage(usage.id, { status: 'submission_unknown', billableState: 'unknown', providerTaskId: result.statusPendingTaskId, error: errorMessage });
          throw new ProviderTaskStatusUnknownError(errorMessage, result.statusPendingTaskId);
        }
        if ('submissionUnknown' in result && result.submissionUnknown) {
          if (usage) await updateApiUsage(usage.id, { status: 'submission_unknown', billableState: 'unknown', ...(submittedProviderTaskId ? { providerTaskId: submittedProviderTaskId } : {}), error: errorMessage });
          throw new ProviderSubmissionUnknownError(errorMessage);
        }
        if (usage) await updateApiUsage(usage.id, { status: 'failed', billableState: 'unknown', error: errorMessage });
        // 渠道线路明确不可用（停服 / 区域不可用）：记到这条线路上，默认推荐暂时跳过它；不影响别的渠道和用户手动选择。
        learnRouteAvailabilityFromError({ provider: resolved.key.provider, keyId: resolved.key.id, routeId: resolved.routeId, error: errorMessage });
        // 「我的模型」：供应商明确拒绝某项能力/参数时收缩这张卡，下次不再给出这个选项。
        const learnedNote = providerRequest.productModelId && isKeyDirectModelId(providerRequest.productModelId)
          ? learnFromKeyDirectRejection(providerRequest.productModelId, {
            mode: generationSubmode,
            imageReferences: resolvedInputs.references.filter(reference => reference.resource.kind === 'image').length,
            durationSec: providerRequest.durationSec,
            aspectRatio: typeof providerRequest.aspectRatio === 'string' ? providerRequest.aspectRatio : undefined,
            resolution: providerRequest.resolution,
          }, errorMessage)
          : null;
        throw new Error(learnedNote ? `${errorMessage}\n${learnedNote}` : errorMessage);
      }
      if (usage) await updateApiUsage(usage.id, { status: 'succeeded' });
      markRouteAvailable({ provider: resolved.key.provider, keyId: resolved.key.id, routeId: resolved.routeId });
      if (!stillActive()) throw abortError();
      const { blob, record } = await raceAbort(mediaResult(result, mode, runtime, controller.signal), controller.signal);
      if (!stillActive()) {
        await discardWorkflowMediaRecord(record.storageKey);
        throw abortError();
      }

      if (!detachedResult && userReplacedMedia()) {
        // 运行期间用户换了源节点的媒体：已原位写入的结果改为另存新节点，绝不覆盖用户的选择。
        detachedResult = true;
        if (singleMediaRecord && !singleMediaPushed) { singleMediaPushed = true; pushResultNode(singleMediaRecord, 0); }
      }
      if (detachedResult || singleMediaRecord) {
        pushResultNode(record, index);
      } else {
        const size = fitWorkflowMediaSize(mode, record.naturalWidth, record.naturalHeight);
        const center = liveAnchorCenter();
        singleMediaRecord = record;
        const latest = canonical(runtime, current);
        current = {
          ...latest,
          nodes: latest.nodes.map(node => node.id === nodeId
            ? {
                ...node,
                type: mode,
                position: { x: center.x - size.width / 2, y: center.y - size.height / 2 },
                width: size.width,
                height: size.height,
                metadata: {
                  ...node.metadata,
                  ...record,
                  href: undefined,
                  status: 'loading' as const,
                  error: undefined,
                  progress: 100,
                  ...(operationTakeId ? { operationTakeId, sourceOperationNodeId: nodeId } : {}),
                },
              }
            : node),
        };
        if (previousStorageKey && previousStorageKey !== record.storageKey) {
          // 旧图可能同时被隐藏输入、克隆节点或撤销历史引用（storageKey 无引用计数），
          // 只有确认无任何其它持有者时才物理删除，否则交给 prune 按可达性回收。
          const latestProject = canonical(runtime, current);
          if (!isWorkflowMediaKeyReferenced(previousStorageKey, [latestProject])) {
            await discardWorkflowMediaRecord(previousStorageKey);
          }
        }
        // 新生成结果在 commit success 之前必须留在 pendingReferences 里保活：
        // 非批量路径会把新 storageKey 提前写进 `current`（节点状态仍是 loading），
        // 而 store 的 updateProject 与 InfiniteWorkflow 的 nodes effect 都会触发
        // 异步 pruneWorkflowMedia。RunningHub 这类慢速轮询路径上，progress 回调
        // 会反复 publish 带 new storageKey 的 loading 节点，每次都触发一次 prune。
        // 若在此处提前 release，new key 既脱离 pending 保护、又可能在 canonicalReferences
            // 重建之前被某次 prune 命中，导致刚存入 IDB 的结果被删，工作流读不到图片。
        // 因此 release 推迟到 commit success 之后（见下方非批量分支收尾处）。
      }

      if (!stillActive()) throw abortError();
      const historySize = { width: record.naturalWidth || 320, height: record.naturalHeight || 180 };
      const historyBlob = mode === 'video' ? await (runtime.createVideoPoster || createWorkflowVideoPoster)(blob).catch(() => null) : blob;
      if (!stillActive()) throw abortError();
      const dataUrl = historyBlob ? await (runtime.encodeDataUrl || toDataUrl)(historyBlob).catch(() => '') : '';
      if (!stillActive()) throw abortError();
      preparedHistory.push({ name: mode === 'video' ? '生成视频' : '生成图片', dataUrl, mimeType: mode === 'video' ? 'image/jpeg' : record.mimeType, ...historySize, prompt: effectivePrompt, mediaType: mode });
      // 自动回流到统一「Agent 资产」双分区账本（Chat / Canvas / 外部 Agent 共享同一资产空间，刷新后保留）。
      sharedAssetPartitionStore.ingest({
        projectId: source.id,
        partition: 'agent',
        origin: runtime.runId ? 'canvas-agent' : 'chat',
        kind: mode === 'video' ? 'video' : 'image',
        filename: record.name || (mode === 'video' ? `${nodeId}.mp4` : `${nodeId}.png`),
        mimeType: record.mimeType,
        bytes: record.bytes,
        storageKey: record.storageKey,
        lineage: {
          prompt: effectivePrompt,
          model: selectionRef,
          parentNodeIds: resolvedInputs.references
            .map(ref => ref.resource.sourceNodeId)
            .filter((id): id is string => Boolean(id)),
        },
      });
      void sharedAssetPartitionStore.persistToStorage();
    }

    // 原位替换时源节点是批次第 0 张（折叠样式的封面），新结果从 1 开始编号。
    const batchHeadInPlace = Boolean(batchId) && !detachedResult && Boolean(singleMediaRecord);
    if (batchId) preparedNodes.forEach((node, index) => { node.batchId = batchId; node.batchIndex = batchHeadInPlace ? index + 1 : index; });

    if (!stillActive()) throw abortError();
    // 提交后、提交前最后一刻再查一次：用户在结果落盘后才换了媒体，也不覆盖。
    if (!detachedResult && singleMediaRecord && userReplacedMedia()) {
      detachedResult = true;
      if (!singleMediaPushed) { singleMediaPushed = true; pushResultNode(singleMediaRecord, 0); }
    }
    if (detachedResult) {
      // 用户中途换了媒体：所有结果另存为连线的新节点；之前按“备选”准备的结果也一样排开并连线，不叠在源节点上。
      preparedNodes.forEach((node, index) => {
        // 各自连线的独立结果，不再是同一节点的多份结果：不带批次字段，画布按普通节点显示。
        node.batchId = undefined;
        node.batchIndex = undefined;
        if (!stackedIds.has(node.id)) return;
        node.position = { x: executionTarget.outputTarget.x + executionTarget.outputTarget.width + 80, y: executionTarget.outputTarget.y + index * 48 };
        preparedConnections.push({
          id: createId(), fromNodeId: nodeId, toNodeId: node.id,
          kind: isImageOperation ? 'operation-output' : 'data',
          role: isImageOperation ? 'result_image' : undefined,
          order: isImageOperation ? index : undefined,
        });
      });
      stackedIds.clear();
      const latest = canonical(runtime, current);
      current = {
        ...latest,
        nodes: [...latest.nodes.map(node => node.id === nodeId ? { ...node, metadata: { ...node.metadata, ...terminalGenerationPatch({ kind: 'succeeded' }) } } : node), ...preparedNodes],
        connections: [...latest.connections, ...preparedConnections],
      };
    } else {
      const latest = canonical(runtime, current);
      const size = singleMediaRecord
        ? fitWorkflowMediaSize(mode as 'image' | 'video', singleMediaRecord.naturalWidth, singleMediaRecord.naturalHeight)
        : undefined;
      const center = liveAnchorCenter();
      const alternates = preparedNodes.filter(node => stackedIds.has(node.id)).map(node => alternateFromNode(node, { createdAt: Date.now() }));
      const standalone = preparedNodes.filter(node => !stackedIds.has(node.id));
      current = {
        ...latest,
        nodes: latest.nodes.map(node => {
          if (node.id !== nodeId) return node;
          if (mode === 'text') {
            return {
              ...node,
              type: 'text' as const,
              metadata: {
                ...node.metadata,
                content: singleTextContent ?? node.metadata.content,
                ...terminalGenerationPatch({ kind: 'succeeded' }),
              },
            };
          }
          if (!singleMediaRecord || !size) {
            return {
              ...node,
              metadata: {
                ...node.metadata,
                ...terminalGenerationPatch({ kind: 'succeeded' }),
              },
            };
          }
          const replaced: WorkflowNode = {
            ...node,
            type: mode as 'image' | 'video',
            position: { x: center.x - size.width / 2, y: center.y - size.height / 2 },
            width: size.width,
            height: size.height,
            metadata: {
              ...node.metadata,
              ...singleMediaRecord,
              href: undefined,
              // 新的首图媒体有了自己的身份：清掉上一次“设为首图”留下的变体 ID 与旧指针。
              mediaVariantId: undefined,
              primaryImageId: undefined,
              ...terminalGenerationPatch({ kind: 'succeeded' }),
              ...(operationTakeId ? { operationTakeId, sourceOperationNodeId: nodeId } : {}),
            },
          };
          // 其余结果挂成首图的备选（新一批在前，旧备选保留）。
          return prependAlternates(replaced, alternates);
        }).concat(standalone),
        connections: preparedConnections.length > 0 ? [...latest.connections, ...preparedConnections] : latest.connections,
      };
    }
    if (operationTakeId) {
      const operation = current.nodes.find(node => node.id === nodeId);
      if (operation) {
        // 原位替换的第一张 = 节点自身；其余（或用户换图后另存的）= 新建结果节点
        const replacedInPlace = !detachedResult && Boolean(singleMediaRecord);
        const outputNodeIds = [...(replacedInPlace ? [nodeId] : []), ...preparedNodes.map(node => node.id)];
        if (outputNodeIds.length === 0) outputNodeIds.push(nodeId);
        validateWorkflowOperationOutputs('image.generate@1', outputNodeIds.map(() => ({ role: 'result_image' as const, nodeType: 'image' as const })));
        const completed = applySelectedTakeMedia(completeWorkflowOperationTake(operation, operationTakeId, outputNodeIds, {
          providerTaskId: operation.metadata.generationProviderTaskId,
          usageRecordId: operation.metadata.generationUsageRecordId,
          ...(replacedInPlace && singleMediaRecord ? { outputMedia: pickTakeMedia(singleMediaRecord) } : {}),
        }));
        current = { ...current, nodes: current.nodes.map(node => node.id === nodeId ? completed : node) };
      }
    }
    activeRequests.delete(key);
    await publish(runtime, current);
    committed = true;
    preparedNodes.forEach(node => { if (node.metadata.storageKey) releaseWorkflowMediaRecord(node.metadata.storageKey); });
    // 非批量路径的结果直接替换了原节点（不在 preparedNodes 里），需在此补一次 release，
    // 与批量路径在 commit 后释放 pending 引用的时机对齐。
    if (!detachedResult) {
      const committedNode = current.nodes.find(node => node.id === nodeId);
      if (committedNode?.metadata.storageKey) releaseWorkflowMediaRecord(committedNode.metadata.storageKey);
    }
    if (runtime.saveHistory) for (const history of preparedHistory) {
      try { await runtime.saveHistory(history); }
      catch (error) { console.warn('[Workflow] Generation succeeded but history persistence failed.', error); }
    }
    return current;
  } catch (error) {
    const aborted = isAbort(error) || controller.signal.aborted;
    const active = activeRequests.get(key);
    if (!committed) {
      await Promise.all([
        ...preparedNodes.map(node => node.metadata.storageKey ? discardWorkflowMediaRecord(node.metadata.storageKey) : Promise.resolve()),
        singleMediaRecord?.storageKey ? discardWorkflowMediaRecord(singleMediaRecord.storageKey) : Promise.resolve(),
      ]);
    }
    if (active && active.requestId !== requestId) return canonical(runtime, current);
    if (activeRequests.get(key)?.requestId === requestId) activeRequests.delete(key);
    let latest = canonical(runtime, current);
    if (operationTakeId) {
      const operation = latest.nodes.find(node => node.id === nodeId);
      if (operation) {
        const completed = completeWorkflowOperationTake(operation, operationTakeId, [], {
          canceled: aborted,
          error: aborted ? '生成已停止' : displayError(error, '生成失败，请重试。'),
          providerTaskId: operation.metadata.generationProviderTaskId,
          usageRecordId: operation.metadata.generationUsageRecordId,
        });
        latest = { ...latest, nodes: latest.nodes.map(node => node.id === nodeId ? completed : node) };
      }
    }
    current = patchInitiator(latest, nodeId, terminalGenerationPatch(aborted
      ? { kind: 'stopped', node: latest.nodes.find(node => node.id === nodeId) }
      : error instanceof ProviderDownloadError
        ? { kind: 'failed', error: displayError(error, '视频已生成，但下载失败，可重试下载。'), download: { providerTaskId: error.providerTaskId } }
        : error instanceof ProviderTaskStatusUnknownError
          ? { kind: 'failed', error: error.message, resume: { providerTaskId: error.providerTaskId } }
          : { kind: 'failed', error: displayError(error, '生成失败，请重试。') }));
    return publish(runtime, current);
  } finally {
    temporaryUrls.forEach(url => URL.revokeObjectURL(url));
  }
}
