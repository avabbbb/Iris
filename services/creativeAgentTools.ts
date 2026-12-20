// Creative Workbench Built-in Agent Tools (H1-H7 deterministic local productivity layer).
// All canvas writes flow through useWorkflowStore + applyWorkflowDraftChangeSet / snapshots
// (single workflow authority, reversible, zero silent paid API calls, strict agentToolPolicy tiers).

import type { AgentTool } from '@earendil-works/pi-agent-core';
import { Type } from 'typebox';
import { nanoid } from 'nanoid';
import { createWorkflowNode } from '../components/workflow/constants';
import { CODE_PROJECT_NODE_TYPE } from './codeProject';
import {
  applyWorkflowDraftChangeSet,
  redoWorkflowDraftChangeSet,
  undoWorkflowDraftChangeSet,
} from '../components/workflow/draftAuthority';
import { composeImageGrid } from '../components/workflow/gridComposer';
import { ingestWorkflowMedia, loadWorkflowMediaBlob } from '../components/workflow/media';
import {
  addWorkflowSnapshot,
  createWorkflowSnapshot,
  workflowSnapshotFrame,
} from '../components/workflow/snapshots';
import {
  buildWorkflowHostSendPatch,
  listWorkflowHostClips,
  listWorkflowHostSendRequests,
  workflowHostSendEligibility,
} from '../components/workflow/hostLink';
import {
  dispatchLiveHostAction,
  fetchJianyingDrafts,
  fetchLiveCreativeHosts,
  type AllowedLiveHostAction,
  type LiveCreativeHostId,
} from './studio/liveHostBridgeClient';
import { useWorkflowStore } from '../components/workflow/store';
import type { WorkflowDraftAgentAttribution, WorkflowNode, WorkflowProject } from '../components/workflow/types';
import { cutStore } from './cut/cutStore';
import { projectDuration } from './cut/timeline';
import { triageAssetBatch, type TriageInputFile } from './assetTriage';
import {
  buildEditableMotionHtml,
  CODE_PROJECT_IFRAME_SANDBOX,
  commitCodeProjectRevision,
  createCodeProject,
  diffCodeProjectRevisions,
  getCurrentCodeRevision,
  rollbackCodeProjectRevision,
  verifySeekToFrameContract,
} from './codeProject';
import {
  analyzeShotsExposureRgba,
  applyMaskedCompositeBackAndDiff,
  buildEdgeCheckStripRgba,
  buildFeatheredMaskRgba,
  compositeForegroundRgba,
  cutoutUniformBackdropRgba,
  repairMaskedRegionRgba,
  type MaskRegion,
  type RgbaImage,
} from './localImageProcessing';
import { extractVideoFramesAt } from './videoFrameExtractor';
import {
  auditImageCompatibility,
  auditVideoCompatibility,
} from './mediaCompatibility';
import {
  analyzeCanvasBrushRegion,
  exportCanvasLineageMemory,
  sharedAssetPartitionStore,
  type AgentAssetOrigin,
} from './agentAssetLineage';
import { getManagedAgentConnection } from './managedAgentConnection';
import {
  dryRunModelAdapter,
  sharedModelAdapterRegistry,
  type ModelAdapterCapability,
  type ScriptableModelAdapterSpec,
} from './scriptableModelAdapter';
import {
  importOpenApiModelSchema,
  openModelRegistry,
  type OpenModelManifest,
} from './openModelRegistry';
import {
  globalProgressiveRegistry,
  ProgressiveSessionActivator,
  type HarnessCapabilityLayer,
} from './progressiveRegistry';
import {
  globalTsSandbox,
  type SandboxPipelineKind,
} from './tsSandboxEngine';
import {
  CoalescedCanvasProjectCoordinator,
  CoordinatorSubagentDispatcher,
  type SubagentTaskSpec,
} from './subagentDelegation';
import { MergedSkillCatalog } from './agentSkillCatalog';
import type { AgentSkillCatalog } from './agentSkills';
import { createModelSubagentWorker, type SubagentModelClient } from './subagentWorker';
import { runPlannedDelegation, subRunProgressReporter } from './subagentPlanner';
import { registerSubRunStop } from '../stores/useCanvasAgentStore';
import type { ApprovalContext } from './agentToolPolicy';
import type { AgentConfirmRequest } from './agentSpendMandate';
import { readConfirmVerdict, type AgentConfirmVerdict } from './runApproval';
import { analyzeVideoSceneCuts } from './videoSceneSplit';
import { buildVideoShotBreakdownManifest } from './videoShotBreakdown';
import { VOICE_CATALOG, findVoice } from './voiceCatalog';

export const CREATIVE_WORKBENCH_TOOL_NAMES = [
  'iris_video_shot_breakdown',
  'iris_local_cutout_composite',
  'iris_localized_repair_qa',
  'iris_asset_triage',
  'iris_code_project',
  'iris_workflow_history',
  'iris_studio_host_context',
  'iris_media_compatibility',
  'iris_canvas_lineage',
  'iris_voiceover',
  'iris_tool_search',
  'iris_skill_search',
  'iris_ts_sandbox',
  'iris_delegate_subagent',
] as const;

export const CREATIVE_WORKBENCH_TOOL_DOCS = `## 确定性创作、剪辑配音、渐进式发现、沙箱批处理与宿主桥接工具（免费本地算力，不触发付费生成）
- iris_voiceover（配音音色查询与旁白节点编排）：list_voices 只读列出可用 MiniMax / OpenAI TTS 配音音色（可按 provider / gender / query 过滤）；create_voiceover_node 在画布上新建已配置台词、音色与语速的 audio 配音节点并连线源镜头/脚本（不静默扣费，真正合成走付费确认；后续可用 iris_audio_tool 做裁剪、变速、变调与人声分离）。
- iris_tool_search（按需工具与工艺能力卡检索）：按任务意图检索 4 层工具目录（atomic/composite/skill/app）、使用示例（ToolUseExample）与模型工艺能力卡（原地保真、首尾帧、全能参考、白模深度控制、10-bit 兼容等），渐进式加载不膨胀系统提示词。
- iris_skill_search（按需 Skill 检索）：检索内置/本地已安装 Skill 与垂直工作流包，返回精简匹配与 iris_skill_read 建议，再按需加载完整 SKILL.md。
- iris_ts_sandbox（高速零 eval TypeScript 沙箱与程序化批处理）：基于 TypedArray 零拷贝缓冲池，在 1 次调用内完成百项媒体兼容批量审计（batch_media_compat_audit）、交付前强制 Self-QA 门禁（pre_delivery_qa_gate，拦截黑场/蒙版外漂移/10-bit 异常）、字幕 SRT 编译（storyboard_to_srt）与资产去重规划（batch_asset_dedup_plan）。严禁任意 JS eval 或 Shell。
- iris_delegate_subagent（总台多子 Agent 并发派发）：复用 MultiAgentScheduler + 不相交自动 Rebase 微批落盘 + 共享预算闸门，将多镜头/多步骤任务并发派发给 2–N 个子 Agent 并返回每条 1 行的折叠回执（不绕过付费/删除硬闸，不建第二套会话库）。
- iris_studio_host_context（宿主/时间线/剪映只读草稿上下文）：inspect 读取 DaVinci Resolve / After Effects / Premiere / Photoshop 实时在线宿主；inspect_jianying_drafts 只读查看本地剪映/CapCut 草稿列表；analyze_exposure 分析多镜头 Rec.709 曝光一致性；queue_send_to_host 安全登记回传 Media Pool。
- iris_media_compatibility（兼容转码与 BYOK 适配脚本）：audit_video 检测 10-bit/4:2:2 视频并输出 8-bit 4:2:0 H.264 转码计划；audit_image 检测超大 RAW/JPEG 压缩方案；dry_run_model_adapter / register_model_adapter / list_model_adapters 校验并管理 iris.adapter/1 脚本（严禁明文密钥）。
- iris_canvas_lineage（血缘记忆、Agent 资产库与圈选区分析）：export_lineage 导出节点历史提示词/版本与快照；list_agent_assets / ingest_agent_asset 同步读写双分区 Agent 资产库；analyze_brush_region 对画布圈选坐标做 O(1) 命中检测与空白画布多选澄清。
- iris_video_shot_breakdown（H1）：视频硬切检测、稳定代表帧提取与分镜联系表。
- iris_local_cutout_composite（H2）：纯本地棚拍抠图、去溢色、光线合成与黑白红三底边缘质检条。
- iris_localized_repair_qa（H3）：羽化蒙版创建、$0 局部修复与蒙版外 0 像素漂移锁死回贴 + 差异热力图。
- iris_asset_triage（H4/H7 只读）：魔数头/SHA-256/奇数尺寸嗅探与非破坏性隔离分诊。
- iris_code_project（H5/H6）：严格 sandbox="allow-scripts" 可编辑 HTML/JS 动效工程（plugin:code-project，支持 seekToFrame 与无损 Diff 回滚）。
- iris_workflow_history（H6）：画布命名快照、变更历史与可逆 undo/redo。`;

export interface CreativeAgentToolDependencies {
  projectId: string;
  skillCatalog?: AgentSkillCatalog;
  /** 子 Agent 要做需要确认的事时弹主面板的确认卡（与其它工具同一个 confirm）。不给 = fail closed。 */
  confirm?: (summary: string, request?: AgentConfirmRequest) => Promise<AgentConfirmVerdict>;
  /** 当前审批上下文（模式 / 按工具策略 / 会话授权），子 Agent 的写操作按它判断要不要问。 */
  getApproval?: () => ApprovalContext;
  /** 子 Agent 的模型客户端（主面板当前线路）；没有 = 没配模型，子 Agent 不运行并说明原因。 */
  subagentModel?: () => SubagentModelClient | null;
  /** 当前回合的会话署名（主面板会话）：子 Agent 的写入以它为父会话署名，任务卡记下 parentSessionId。 */
  getAgentAttribution?: () => WorkflowDraftAgentAttribution | undefined;
}

function requireProject(projectId: string): WorkflowProject {
  const project = useWorkflowStore.getState().projects.find(p => p.id === projectId);
  if (!project) throw new Error(`找不到画布项目：${projectId}`);
  return project;
}

function nextNodePos(project: WorkflowProject, anchor?: WorkflowNode, dx = 420, dy = 0): { x: number; y: number } {
  if (anchor) return { x: Math.round(anchor.position.x + dx), y: Math.round(anchor.position.y + dy) };
  if (project.nodes.length === 0) return { x: 120, y: 120 };
  const maxX = Math.max(...project.nodes.map(n => n.position.x + n.width));
  return { x: Math.round(maxX + 120), y: Math.round(project.nodes[0].position.y) };
}

function commitNodesViaAuthority(
  projectId: string,
  intent: string,
  nodes: WorkflowNode[],
  connections: Array<{ fromNodeId: string; toNodeId: string }> = [],
) {
  const project = requireProject(projectId);
  const ops = [
    ...nodes.map(node => ({ type: 'add_node' as const, node })),
    ...connections.map(conn => ({
      type: 'connect_nodes' as const,
      id: `conn_${nanoid(8)}`,
      fromNodeId: conn.fromNodeId,
      toNodeId: conn.toNodeId,
    })),
  ];
  const res = applyWorkflowDraftChangeSet(project, { actor: 'agent', intent, ops });
  if (res.ok === false) throw new Error(res.error.message);
  useWorkflowStore.getState().updateProject(projectId, res.project);
  if (nodes.length > 0) {
    for (const node of nodes) {
      const meta = (node.metadata || {}) as Record<string, unknown>;
      const kind = node.type === 'video' ? 'video' : node.type === 'audio' ? 'audio' : node.type === 'image' ? 'image' : 'document';
      sharedAssetPartitionStore.ingest({
        projectId,
        partition: 'agent',
        origin: 'local-tool',
        kind,
        filename: String(meta.name || node.title || `${node.id}.${kind === 'image' ? 'png' : kind === 'video' ? 'mp4' : 'json'}`),
        mimeType: typeof meta.mimeType === 'string' ? meta.mimeType : undefined,
        bytes: typeof meta.bytes === 'number' ? meta.bytes : undefined,
        storageKey: typeof meta.storageKey === 'string' ? meta.storageKey : undefined,
        lineage: { prompt: intent, parentNodeIds: [node.id] },
      });
    }
    void sharedAssetPartitionStore.persistToStorage();
  }
  return res.project;
}

async function decodeBlobToRgba(blob: Blob): Promise<RgbaImage> {
  if (typeof document === 'undefined') throw new Error('浏览器 Canvas 不可用，无法解码图像像素');
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('图片解码失败'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法创建 2D Canvas 上下文');
    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data: imageData.data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function encodeRgbaToPngBlob(image: RgbaImage): Promise<Blob> {
  if (typeof document === 'undefined') throw new Error('浏览器 Canvas 不可用，无法编码 PNG');
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 2D Canvas 上下文');
  const imgData = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
  ctx.putImageData(imgData, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png');
  });
}

async function createPersistedImageNode(
  title: string,
  fileName: string,
  blob: Blob,
  pos: { x: number; y: number },
  extraMeta: Partial<WorkflowNode['metadata']> = {},
): Promise<WorkflowNode> {
  const file = new File([blob], fileName, { type: blob.type || 'image/png' });
  const media = await ingestWorkflowMedia(file);
  const node = createWorkflowNode(`node_${nanoid(8)}`, 'image', pos);
  node.title = title;
  node.metadata = {
    ...node.metadata,
    storageKey: media.storageKey,
    mimeType: media.mimeType,
    name: media.name,
    bytes: media.bytes,
    naturalWidth: media.naturalWidth,
    naturalHeight: media.naturalHeight,
    status: 'success',
    origin: 'agent',
    ...extraMeta,
  };
  return node;
}

/** 工具结果给模型的文字：紧凑 JSON（缩进版多约 47% token，2026-12-10 实测），完整对象另放 details 给面板。 */
export function jsonText(payload: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(payload) }], details: payload };
}

export function createCreativeWorkbenchTools(dependencies: CreativeAgentToolDependencies): AgentTool[] {
  const { projectId } = dependencies;

  const shotBreakdownTool: AgentTool = {
    name: 'iris_video_shot_breakdown',
    label: 'video.shot_breakdown',
    description: '对画布视频节点自动检测镜头硬切点，批量提取每个镜头的代表帧图片节点，并拼成带时间码标注的分镜联系表节点（免费本地计算，零付费）。',
    parameters: Type.Object({
      nodeId: Type.String({ description: '源视频节点 id' }),
      threshold: Type.Optional(Type.Number({ description: '切点灵敏度阈值 0.08–0.7，默认 0.28' })),
      minSegmentSec: Type.Optional(Type.Number({ description: '最短镜头时长（秒），默认 1.0' })),
      fps: Type.Optional(Type.Number({ description: '视频帧率（用于时间码与帧号），默认 30' })),
      createKeyframeNodes: Type.Optional(Type.Boolean({ description: '是否为每个镜头新建独立关键帧图片节点，默认 true' })),
    }),
    execute: async (_id, rawParams, signal) => {
      const params = rawParams as { nodeId: string; threshold?: number; minSegmentSec?: number; fps?: number; createKeyframeNodes?: boolean };
      const project = requireProject(projectId);
      const source = project.nodes.find(n => n.id === params.nodeId && n.type === 'video');
      if (!source) throw new Error(`找不到视频节点：${params.nodeId}`);

      const blob = await loadWorkflowMediaBlob(source.metadata.storageKey, source.metadata.href, source.metadata.artifactRef);
      const mediaUrl = URL.createObjectURL(blob);
      try {
        const analysis = await analyzeVideoSceneCuts(mediaUrl, {
          threshold: params.threshold,
          minSegmentSec: params.minSegmentSec,
          signal,
        });
        const manifest = buildVideoShotBreakdownManifest({
          sourceName: source.metadata.name || source.title || `${source.id}.mp4`,
          durationSec: analysis.durationSec,
          fps: params.fps ?? 30,
          deltas: analysis.deltas,
          detectionOptions: { threshold: params.threshold, minSegmentSec: params.minSegmentSec },
        });

        const repTimes = manifest.shots.map(s => s.representativeTimeSec);
        const extractedBlobs: Array<Blob | null> = new Array(repTimes.length).fill(null);
        await extractVideoFramesAt(blob, () => repTimes, async (video, _time, index) => {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth || 1280;
          canvas.height = video.videoHeight || 720;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          extractedBlobs[index] = await new Promise<Blob | null>(resolve => canvas.toBlob(b => resolve(b), 'image/png'));
        });
        const createdNodes: WorkflowNode[] = [];
        const connections: Array<{ fromNodeId: string; toNodeId: string }> = [];
        const gridSources: Array<{ storageKey?: string; href?: string }> = [];

        const basePos = nextNodePos(project, source, 460, 0);
        const wantIndividual = params.createKeyframeNodes !== false;

        for (let i = 0; i < manifest.shots.length; i++) {
          const shot = manifest.shots[i];
          const frameBlob = extractedBlobs[i];
          if (!frameBlob) continue;
          const node = await createPersistedImageNode(
            `${shot.id} (${shot.startSec.toFixed(1)}s–${shot.endSec.toFixed(1)}s)`,
            shot.keyframeFileName,
            frameBlob,
            { x: basePos.x + (i % 4) * 340, y: basePos.y + Math.floor(i / 4) * 260 },
            { content: shot.label },
          );
          gridSources.push({ storageKey: node.metadata.storageKey });
          if (wantIndividual) {
            createdNodes.push(node);
            connections.push({ fromNodeId: source.id, toNodeId: node.id });
          }
        }

        let contactSheetNodeId: string | null = null;
        if (gridSources.length > 0) {
          const cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(gridSources.length))));
          const sheetBlob = await composeImageGrid(gridSources, {
            cols,
            cellWidth: 640,
            cellHeight: 360,
            labels: manifest.shots.map(s => s.label),
          });
          const sheetNode = await createPersistedImageNode(
            `${source.title || '视频'} · 分镜联系表`,
            'contact_sheet.png',
            sheetBlob,
            { x: basePos.x, y: basePos.y - 310 },
            { content: JSON.stringify(manifest) },
          );
          contactSheetNodeId = sheetNode.id;
          createdNodes.unshift(sheetNode);
          connections.unshift({ fromNodeId: source.id, toNodeId: sheetNode.id });
        }

        commitNodesViaAuthority(projectId, `视频分镜拆解（${manifest.shots.length} 镜头）`, createdNodes, connections);
        return jsonText({
          ok: true,
          contactSheetNodeId,
          keyframeNodeIds: createdNodes.filter(n => n.id !== contactSheetNodeId).map(n => n.id),
          manifest,
        });
      } finally {
        URL.revokeObjectURL(mediaUrl);
      }
    },
  };

  const localCutoutCompositeTool: AgentTool = {
    name: 'iris_local_cutout_composite',
    label: 'image.local_cutout_composite',
    description: '纯本地像素保真抠图与场景合成（零付费、零重绘漂移）：支持均匀背景洪泛抠图+去溢色（产出透明前景与黑白蒙版）以及窗光方向调色合成+黑/白/红三底边缘质检图。',
    parameters: Type.Object({
      mode: Type.Union([Type.Literal('cutout'), Type.Literal('composite'), Type.Literal('cutout_and_composite')]),
      subjectNodeId: Type.String({ description: '前景/人物图片节点 id' }),
      backgroundNodeId: Type.Optional(Type.String({ description: '背景场景图片节点 id（composite / cutout_and_composite 时必填）' })),
      bgThreshold: Type.Optional(Type.Number({ description: '背景色距离阈值（默认 28）' })),
      featherPx: Type.Optional(Type.Number({ description: '边缘羽化像素（默认 2）' })),
      centerX: Type.Optional(Type.Number({ description: '合成水平位置 0–1（默认 0.68）' })),
      bottomY: Type.Optional(Type.Number({ description: '合成底边位置 0–1（默认 1.0）' })),
      heightRatio: Type.Optional(Type.Number({ description: '前景占背景高度比例 0.1–1.5（默认 0.85）' })),
      lightDirection: Type.Optional(Type.Union([Type.Literal('left'), Type.Literal('right'), Type.Literal('none')])),
      backgroundBlurPx: Type.Optional(Type.Number({ description: '背景柔和景深模糊像素（默认 2）' })),
    }),
    execute: async (_id, rawParams) => {
      const params = rawParams as {
        mode: 'cutout' | 'composite' | 'cutout_and_composite';
        subjectNodeId: string;
        backgroundNodeId?: string;
        bgThreshold?: number;
        featherPx?: number;
        centerX?: number;
        bottomY?: number;
        heightRatio?: number;
        lightDirection?: 'left' | 'right' | 'none';
        backgroundBlurPx?: number;
      };
      const project = requireProject(projectId);
      const subjectNode = project.nodes.find(n => n.id === params.subjectNodeId && n.type === 'image');
      if (!subjectNode) throw new Error(`找不到前景图片节点：${params.subjectNodeId}`);

      const subjectBlob = await loadWorkflowMediaBlob(subjectNode.metadata.storageKey, subjectNode.metadata.href, subjectNode.metadata.artifactRef);
      const subjectRgba = await decodeBlobToRgba(subjectBlob);
      const createdNodes: WorkflowNode[] = [];
      const connections: Array<{ fromNodeId: string; toNodeId: string }> = [];
      const basePos = nextNodePos(project, subjectNode, 420, 0);

      let foregroundRgba = subjectRgba;
      let cutoutStats: Record<string, unknown> | undefined;

      if (params.mode === 'cutout' || params.mode === 'cutout_and_composite') {
        const res = cutoutUniformBackdropRgba(subjectRgba, {
          bgThreshold: params.bgThreshold,
          featherPx: params.featherPx,
        });
        foregroundRgba = res.cutout;
        cutoutStats = { backdropRgb: res.backdropRgb, ...res.stats };
        const cutoutNode = await createPersistedImageNode('主体透明抠图', 'subject_cutout.png', await encodeRgbaToPngBlob(res.cutout), basePos);
        const maskNode = await createPersistedImageNode('Alpha 蒙版', 'subject_mask.png', await encodeRgbaToPngBlob(res.mask), { x: basePos.x, y: basePos.y + 280 });
        createdNodes.push(cutoutNode, maskNode);
        connections.push({ fromNodeId: subjectNode.id, toNodeId: cutoutNode.id }, { fromNodeId: subjectNode.id, toNodeId: maskNode.id });
        if (params.mode === 'cutout') {
          const edgeStrip = buildEdgeCheckStripRgba(res.cutout, 360);
          const edgeNode = await createPersistedImageNode('三底边缘质检（黑/白/红）', 'edgecheck.png', await encodeRgbaToPngBlob(edgeStrip), { x: basePos.x + 360, y: basePos.y });
          createdNodes.push(edgeNode);
          connections.push({ fromNodeId: cutoutNode.id, toNodeId: edgeNode.id });
        }
      }

      if (params.mode === 'composite' || params.mode === 'cutout_and_composite') {
        if (!params.backgroundNodeId) throw new Error('composite 模式需要提供 backgroundNodeId');
        const bgNode = project.nodes.find(n => n.id === params.backgroundNodeId && n.type === 'image');
        if (!bgNode) throw new Error(`找不到背景图片节点：${params.backgroundNodeId}`);
        const bgBlob = await loadWorkflowMediaBlob(bgNode.metadata.storageKey, bgNode.metadata.href, bgNode.metadata.artifactRef);
        const bgRgba = await decodeBlobToRgba(bgBlob);
        const comp = compositeForegroundRgba(bgRgba, foregroundRgba, {
          centerX: params.centerX,
          bottomY: params.bottomY,
          heightRatio: params.heightRatio,
          lightDirection: params.lightDirection,
          backgroundBlurPx: params.backgroundBlurPx,
        });
        const compNode = await createPersistedImageNode('场景合成成品', 'composite_result.png', await encodeRgbaToPngBlob(comp.composite), { x: basePos.x + 380, y: basePos.y });
        const edgeNode = await createPersistedImageNode('三底边缘质检（黑/白/红）', 'edgecheck.png', await encodeRgbaToPngBlob(comp.edgeCheck), { x: basePos.x + 380, y: basePos.y + 280 });
        createdNodes.push(compNode, edgeNode);
        connections.push({ fromNodeId: bgNode.id, toNodeId: compNode.id }, { fromNodeId: subjectNode.id, toNodeId: compNode.id });
      }

      commitNodesViaAuthority(projectId, `本地确定性抠图合成（${params.mode}）`, createdNodes, connections);
      return jsonText({
        ok: true,
        mode: params.mode,
        createdNodeIds: createdNodes.map(n => ({ id: n.id, title: n.title })),
        ...(cutoutStats ? { cutoutStats } : {}),
      });
    },
  };

  const localizedRepairQaTool: AgentTool = {
    name: 'iris_localized_repair_qa',
    label: 'image.localized_repair_qa',
    description: '局部精细修复与零漂移护栏工具（零付费）：支持直接接收画布圈选的归一化 region {x,y,w,h} 或多边形 regions。action="local_repair" 直接在本地执行零付费确定性纹理修复并数学锁死蒙版外 0 像素漂移，同时产出红色像素差异热力图；action="create_mask" 生成羽化蒙版 PNG 节点；action="composite_back" 把候选修复图与原图按蒙版回贴并审计。',
    parameters: Type.Object({
      action: Type.Union([Type.Literal('local_repair'), Type.Literal('create_mask'), Type.Literal('composite_back')]),
      sourceNodeId: Type.String({ description: '原图节点 id' }),
      editedNodeId: Type.Optional(Type.String({ description: '候选修复图节点 id（仅 composite_back 必填）' })),
      maskNodeId: Type.Optional(Type.String({ description: '蒙版图片节点 id（可选；未传时可由 region/regions 自动构造羽化蒙版）' })),
      region: Type.Optional(Type.Object({
        x: Type.Number({ description: '归一化左上角 x (0..1)' }),
        y: Type.Number({ description: '归一化左上角 y (0..1)' }),
        w: Type.Number({ description: '归一化宽度 w (0..1)' }),
        h: Type.Number({ description: '归一化高度 h (0..1)' }),
      }, { description: '画布圈选传来的单个归一化矩形区域' })),
      regions: Type.Optional(Type.Array(Type.Object({
        kind: Type.Union([Type.Literal('box'), Type.Literal('polygon')]),
        x: Type.Optional(Type.Number()),
        y: Type.Optional(Type.Number()),
        width: Type.Optional(Type.Number()),
        height: Type.Optional(Type.Number()),
        points: Type.Optional(Type.Array(Type.Object({ x: Type.Number(), y: Type.Number() }))),
      }))),
      featherPx: Type.Optional(Type.Number({ description: '羽化像素（默认 4）' })),
    }),
    execute: async (_id, rawParams) => {
      const params = rawParams as {
        action: 'local_repair' | 'create_mask' | 'composite_back';
        sourceNodeId: string;
        editedNodeId?: string;
        maskNodeId?: string;
        region?: { x: number; y: number; w: number; h: number };
        regions?: MaskRegion[];
        featherPx?: number;
      };
      const project = requireProject(projectId);
      const sourceNode = project.nodes.find(n => n.id === params.sourceNodeId && n.type === 'image');
      if (!sourceNode) throw new Error(`找不到原图节点：${params.sourceNodeId}`);
      const sourceBlob = await loadWorkflowMediaBlob(sourceNode.metadata.storageKey, sourceNode.metadata.href, sourceNode.metadata.artifactRef);
      const sourceRgba = await decodeBlobToRgba(sourceBlob);
      const basePos = nextNodePos(project, sourceNode, 420, 0);

      const resolvedRegions: MaskRegion[] = [
        ...(params.regions || []),
        ...(params.region ? [{ kind: 'box' as const, x: params.region.x, y: params.region.y, width: params.region.w, height: params.region.h }] : []),
      ];

      if (params.action === 'create_mask') {
        if (!resolvedRegions.length) throw new Error('create_mask 需要 region {x,y,w,h} 或至少一个 box/polygon 区域');
        const maskRgba = buildFeatheredMaskRgba(sourceRgba.width, sourceRgba.height, resolvedRegions, { featherPx: params.featherPx });
        const maskNode = await createPersistedImageNode('局部修复蒙版', 'repair_mask.png', await encodeRgbaToPngBlob(maskRgba), basePos);
        commitNodesViaAuthority(projectId, '生成程序化局部修复蒙版', [maskNode], [{ fromNodeId: sourceNode.id, toNodeId: maskNode.id }]);
        return jsonText({ ok: true, maskNodeId: maskNode.id, width: maskRgba.width, height: maskRgba.height });
      }

      if (params.action === 'local_repair') {
        let maskRgba: RgbaImage;
        if (params.maskNodeId) {
          const maskNode = project.nodes.find(n => n.id === params.maskNodeId && n.type === 'image');
          if (!maskNode) throw new Error('找不到 maskNodeId 对应的图片节点');
          maskRgba = await decodeBlobToRgba(await loadWorkflowMediaBlob(maskNode.metadata.storageKey, maskNode.metadata.href, maskNode.metadata.artifactRef));
        } else if (resolvedRegions.length) {
          maskRgba = buildFeatheredMaskRgba(sourceRgba.width, sourceRgba.height, resolvedRegions, { featherPx: params.featherPx ?? 4 });
        } else {
          throw new Error('local_repair 需要 region {x,y,w,h}、regions 或 maskNodeId');
        }
        const t0 = performance.now();
        const res = repairMaskedRegionRgba(sourceRgba, maskRgba);
        const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
        const repairedNode = await createPersistedImageNode('本地零漂移局部修复（$0）', 'repaired_local_zero_drift.png', await encodeRgbaToPngBlob(res.repaired), basePos);
        const heatNode = await createPersistedImageNode('像素变化热力图（红=改动）', 'pixel_diff_heatmap.png', await encodeRgbaToPngBlob(res.diffHeatmap), { x: basePos.x, y: basePos.y + 300 });
        commitNodesViaAuthority(projectId, `本地零漂移局部修复（${elapsedMs}ms · 蒙版外 0 漂移）`, [repairedNode, heatNode], [
          { fromNodeId: sourceNode.id, toNodeId: repairedNode.id },
          { fromNodeId: repairedNode.id, toNodeId: heatNode.id },
        ]);
        return jsonText({
          ok: true,
          elapsedMs,
          strategy: res.strategy,
          repairedNodeId: repairedNode.id,
          diffHeatmapNodeId: heatNode.id,
          audit: res.audit,
        });
      }

      if (!params.editedNodeId) throw new Error('composite_back 需要 editedNodeId');
      const editedNode = project.nodes.find(n => n.id === params.editedNodeId && n.type === 'image');
      if (!editedNode) throw new Error('找不到 editedNodeId 对应的图片节点');

      const editedRgba = await decodeBlobToRgba(await loadWorkflowMediaBlob(editedNode.metadata.storageKey, editedNode.metadata.href, editedNode.metadata.artifactRef));
      let maskRgba: RgbaImage;
      if (params.maskNodeId) {
        const maskNode = project.nodes.find(n => n.id === params.maskNodeId && n.type === 'image');
        if (!maskNode) throw new Error('找不到 maskNodeId 对应的图片节点');
        maskRgba = await decodeBlobToRgba(await loadWorkflowMediaBlob(maskNode.metadata.storageKey, maskNode.metadata.href, maskNode.metadata.artifactRef));
      } else if (resolvedRegions.length) {
        maskRgba = buildFeatheredMaskRgba(sourceRgba.width, sourceRgba.height, resolvedRegions, { featherPx: params.featherPx });
      } else {
        throw new Error('composite_back 需要 maskNodeId 或 region/regions 参数');
      }

      const res = applyMaskedCompositeBackAndDiff(sourceRgba, editedRgba, maskRgba);
      const repairedNode = await createPersistedImageNode('零漂移局部修复成品', 'repaired_pixel_locked.png', await encodeRgbaToPngBlob(res.repaired), basePos);
      const heatNode = await createPersistedImageNode('像素变化热力图（红=改动）', 'pixel_diff_heatmap.png', await encodeRgbaToPngBlob(res.diffHeatmap), { x: basePos.x, y: basePos.y + 280 });
      commitNodesViaAuthority(projectId, '蒙版外像素零漂移回贴与差异质检', [repairedNode, heatNode], [
        { fromNodeId: sourceNode.id, toNodeId: repairedNode.id },
        { fromNodeId: editedNode.id, toNodeId: repairedNode.id },
        { fromNodeId: repairedNode.id, toNodeId: heatNode.id },
      ]);
      return jsonText({
        ok: true,
        repairedNodeId: repairedNode.id,
        diffHeatmapNodeId: heatNode.id,
        audit: res.audit,
      });
    },
  };

  const assetTriageTool: AgentTool = {
    name: 'iris_asset_triage',
    label: 'assets.triage',
    description: '只读批量素材体检与异常诊断工具：检查画布全部（或指定）节点的真实魔数格式、SHA-256 精确去重、0 字节/截断损坏、伪后缀、极低清图、奇数 H.264 尺寸与 JSON 尾逗号，输出结构化 iris.triage/1 分诊与规范命名清单（不删除任何原素材）。',
    parameters: Type.Object({
      nodeIds: Type.Optional(Type.Array(Type.String(), { description: '可选：限定检查的节点 id 列表；留空检查整个当前项目' })),
      lowResShortEdgePx: Type.Optional(Type.Number({ description: '低清短边阈值（默认 128）' })),
    }),
    execute: async (_id, rawParams) => {
      const params = rawParams as { nodeIds?: string[]; lowResShortEdgePx?: number };
      const project = requireProject(projectId);
      const idSet = params.nodeIds?.length ? new Set(params.nodeIds) : null;
      const targets = project.nodes.filter(n => !idSet || idSet.has(n.id));
      const inputs: TriageInputFile[] = [];

      for (const node of targets) {
        if (node.metadata.storageKey || node.metadata.href || node.metadata.artifactRef) {
          try {
            const blob = await loadWorkflowMediaBlob(node.metadata.storageKey, node.metadata.href, node.metadata.artifactRef);
            const buf = new Uint8Array(await blob.arrayBuffer());
            inputs.push({
              path: node.metadata.name || `${node.id}.${node.type === 'video' ? 'mp4' : node.type === 'audio' ? 'wav' : 'png'}`,
              bytes: buf,
              ...(node.metadata.naturalWidth && node.metadata.naturalHeight
                ? { knownDimensions: { width: node.metadata.naturalWidth, height: node.metadata.naturalHeight } }
                : {}),
            });
          } catch {
            inputs.push({ path: node.metadata.name || `${node.id}.bin`, bytes: new Uint8Array(0) });
          }
        } else if (typeof node.metadata.content === 'string' && node.metadata.content.trim()) {
          const isJson = node.metadata.content.trim().startsWith('{') || node.metadata.content.trim().startsWith('[');
          inputs.push({
            path: node.metadata.name || `${node.id}.${isJson ? 'json' : 'txt'}`,
            bytes: new TextEncoder().encode(node.metadata.content),
          });
        }
      }

      const manifest = await triageAssetBatch(inputs, { lowResShortEdgePx: params.lowResShortEdgePx });
      return jsonText({ ok: true, checkedNodes: inputs.length, manifest });
    },
  };

  const codeProjectTool: AgentTool = {
    name: 'iris_code_project',
    label: 'code_project.manage',
    description: '在画布创建、迭代修改、查看 Diff 或无损回滚沙箱 HTML/JS Motion 工程节点（plugin:code-project，强制 sandbox="allow-scripts"，暴露 window.seekToFrame 逐帧定位协议）。',
    parameters: Type.Object({
      action: Type.Union([Type.Literal('create'), Type.Literal('revise'), Type.Literal('diff'), Type.Literal('rollback')]),
      nodeId: Type.Optional(Type.String({ description: '已有 CodeProject 节点 id（revise / diff / rollback 必填）' })),
      title: Type.Optional(Type.String({ description: '工程标题' })),
      html: Type.Optional(Type.String({ description: '完整 HTML/JS 源码（create 时可选，省略则按 params 生成标准可编辑模板；revise 时必填）' })),
      summary: Type.Optional(Type.String({ description: '本轮修改说明' })),
      params: Type.Optional(Type.Object({
        width: Type.Optional(Type.Number()),
        height: Type.Optional(Type.Number()),
        fps: Type.Optional(Type.Number()),
        durationSec: Type.Optional(Type.Number()),
        theme: Type.Optional(Type.Union([Type.Literal('dark'), Type.Literal('light'), Type.Literal('custom')])),
        bgColor: Type.Optional(Type.String()),
        textColor: Type.Optional(Type.String()),
        accentColor: Type.Optional(Type.String()),
        secondaryAccent: Type.Optional(Type.String()),
        headline: Type.Optional(Type.String()),
        subheadline: Type.Optional(Type.String()),
      })),
      fromVersion: Type.Optional(Type.Number({ description: 'diff 起始版本号' })),
      toVersion: Type.Optional(Type.Number({ description: 'diff 目标版本号' })),
      targetVersion: Type.Optional(Type.Number({ description: 'rollback 目标版本号' })),
    }),
    execute: async (_id, rawParams) => {
      const p = rawParams as {
        action: 'create' | 'revise' | 'diff' | 'rollback';
        nodeId?: string;
        title?: string;
        html?: string;
        summary?: string;
        params?: Record<string, unknown>;
        fromVersion?: number;
        toVersion?: number;
        targetVersion?: number;
      };
      const project = requireProject(projectId);

      if (p.action === 'create') {
        const mergedParams = {
          width: Number(p.params?.width) || 1920,
          height: Number(p.params?.height) || 1080,
          fps: Number(p.params?.fps) || 30,
          durationSec: Number(p.params?.durationSec) || 10,
          ...(p.params || {}),
        };
        const html = p.html?.trim() || buildEditableMotionHtml(mergedParams);
        const contract = verifySeekToFrameContract(html);
        const state = await createCodeProject({
          id: `cp_${nanoid(8)}`,
          title: p.title || 'Editable Motion Project',
          html,
          params: mergedParams,
          summary: p.summary || 'v1 初始版本',
        });
        const pos = nextNodePos(project);
        const node = createWorkflowNode(`node_${nanoid(8)}`, CODE_PROJECT_NODE_TYPE, pos);
        node.width = 480;
        node.height = 340;
        node.title = state.title;
        node.metadata = { ...node.metadata, status: 'success', origin: 'agent', codeProject: state };
        commitNodesViaAuthority(projectId, `新建可编辑代码动画节点「${state.title}」`, [node]);
        return jsonText({
          ok: true,
          nodeId: node.id,
          version: state.currentVersion,
          sandbox: CODE_PROJECT_IFRAME_SANDBOX,
          seekToFrameContract: contract,
        });
      }

      if (!p.nodeId) throw new Error(`${p.action} 需要 nodeId`);
      const targetNode = project.nodes.find(n => n.id === p.nodeId && n.metadata.codeProject);
      if (!targetNode?.metadata.codeProject) throw new Error(`找不到 CodeProject 节点：${p.nodeId}`);
      const cp = targetNode.metadata.codeProject;

      if (p.action === 'diff') {
        const fromV = p.fromVersion ?? Math.max(1, cp.currentVersion - 1);
        const toV = p.toVersion ?? cp.currentVersion;
        const fromRev = cp.revisions.find(r => r.version === fromV);
        const toRev = cp.revisions.find(r => r.version === toV);
        if (!fromRev || !toRev) throw new Error(`版本号不存在：v${fromV} / v${toV}`);
        return jsonText({
          ok: true,
          nodeId: targetNode.id,
          currentVersion: cp.currentVersion,
          totalRevisions: cp.revisions.length,
          diff: diffCodeProjectRevisions(fromRev, toRev),
        });
      }

      let nextState = cp;
      let diffSummary: unknown = null;
      if (p.action === 'revise') {
        const head = getCurrentCodeRevision(cp);
        const nextHtml = p.html?.trim() || buildEditableMotionHtml({ ...head.params, ...(p.params || {}) });
        const committed = await commitCodeProjectRevision(cp, {
          html: nextHtml,
          params: p.params,
          summary: p.summary || `v${cp.revisions.length + 1} 修订`,
        });
        nextState = committed.next;
        diffSummary = committed.diff;
      } else {
        const tv = p.targetVersion ?? 1;
        const rolled = rollbackCodeProjectRevision(cp, tv);
        nextState = rolled.next;
        diffSummary = rolled.diff;
      }

      const applied = applyWorkflowDraftChangeSet(project, {
        actor: 'agent',
        intent: p.action === 'revise' ? `修订代码动画至 v${nextState.currentVersion}` : `回滚代码动画至 v${nextState.currentVersion}`,
        ops: [{ type: 'update_node', id: targetNode.id, metadata: { ...targetNode.metadata, codeProject: nextState } }],
      });
      if (applied.ok === false) throw new Error(applied.error.message);
      useWorkflowStore.getState().updateProject(projectId, applied.project);

      return jsonText({
        ok: true,
        nodeId: targetNode.id,
        currentVersion: nextState.currentVersion,
        totalRevisions: nextState.revisions.length,
        diff: diffSummary,
      });
    },
  };

  const workflowHistoryTool: AgentTool = {
    name: 'iris_workflow_history',
    label: 'workflow.history',
    description: '画布版本历史与无损回滚工具：支持 list_snapshots（列出快照与最近变更）、create_snapshot（保存命名快照）、undo（撤销最近一次变更）、redo（重做）与 restore_snapshot（恢复到指定快照）。',
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal('list_snapshots'),
        Type.Literal('create_snapshot'),
        Type.Literal('restore_snapshot'),
        Type.Literal('undo'),
        Type.Literal('redo'),
      ]),
      name: Type.Optional(Type.String({ description: 'create_snapshot 的快照名称' })),
      snapshotId: Type.Optional(Type.String({ description: 'restore_snapshot 的目标快照 id' })),
    }),
    execute: async (_id, rawParams) => {
      const p = rawParams as { action: 'list_snapshots' | 'create_snapshot' | 'restore_snapshot' | 'undo' | 'redo'; name?: string; snapshotId?: string };
      const project = requireProject(projectId);

      if (p.action === 'list_snapshots') {
        return jsonText({
          ok: true,
          draftVersion: project.draftVersion || 1,
          snapshots: (project.snapshots || []).map(s => ({ id: s.id, name: s.name, createdAt: s.createdAt, nodeCount: s.nodes.length })),
          recentChangeSets: (project.draftChangeSets || []).slice(-10).map(c => ({
            id: c.id,
            actor: c.actor,
            intent: c.intent,
            status: c.status,
            resultDraftVersion: c.resultDraftVersion,
            nodeChangesCount: c.nodeChanges.length,
          })),
        });
      }

      if (p.action === 'create_snapshot') {
        const snap = createWorkflowSnapshot(project, p.name || 'Agent 里程碑快照');
        const snapshots = addWorkflowSnapshot(project.snapshots, snap);
        useWorkflowStore.getState().updateProject(projectId, { snapshots });
        return jsonText({ ok: true, snapshot: { id: snap.id, name: snap.name, createdAt: snap.createdAt, nodeCount: snap.nodes.length } });
      }

      if (p.action === 'undo') {
        const res = undoWorkflowDraftChangeSet(project);
        if (res.ok === false) throw new Error(res.error.message);
        useWorkflowStore.getState().updateProject(projectId, res.project);
        return jsonText({ ok: true, undoneChangeSetId: res.changeSet.id, draftVersion: res.project.draftVersion });
      }

      if (p.action === 'redo') {
        const res = redoWorkflowDraftChangeSet(project);
        if (res.ok === false) throw new Error(res.error.message);
        useWorkflowStore.getState().updateProject(projectId, res.project);
        return jsonText({ ok: true, redoneChangeSetId: res.changeSet.id, draftVersion: res.project.draftVersion });
      }

      const targetSnap = (project.snapshots || []).find(s => s.id === p.snapshotId);
      if (!targetSnap) throw new Error(`找不到快照：${p.snapshotId}`);
      const frame = workflowSnapshotFrame(targetSnap);
      useWorkflowStore.getState().updateProject(projectId, {
        nodes: frame.nodes,
        connections: frame.connections,
        selectedNodeIds: [],
        draftVersion: (project.draftVersion || 1) + 1,
      });
      return jsonText({ ok: true, restoredSnapshotId: targetSnap.id, restoredName: targetSnap.name, nodeCount: frame.nodes.length });
    },
  };

  const studioHostContextTool: AgentTool = {
    name: 'iris_studio_host_context',
    label: 'studio.host_context',
    description: '读取画布关联及本机实时在线的 DaVinci Resolve / After Effects / Premiere / Photoshop 宿主上下文与 Cut 时间线，分析多镜头曝光/色温一致性（Rec.709 EV/IRE），将画布结果登记回传，或经已配对本机 Bridge 下发受控双向宿主操作（仅白名单动作，离线时如实汇报不伪造）。',
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal('inspect'),
        Type.Literal('inspect_jianying_drafts'),
        Type.Literal('analyze_exposure'),
        Type.Literal('queue_send_to_host'),
        Type.Literal('dispatch_host_action'),
      ]),
      nodeIds: Type.Optional(Type.Array(Type.String(), { description: 'analyze_exposure 要对比的镜头关键帧/图片节点 id 列表（省略时自动取画布内所有图片镜头节点）' })),
      sourceNodeId: Type.Optional(Type.String({ description: 'analyze_exposure 时可选的源视频/Resolve 片段节点 id（自动收集其下游关键帧）' })),
      resultNodeId: Type.Optional(Type.String({ description: 'queue_send_to_host 时要登记回传到宿主的下游产物节点 id' })),
      evTolerance: Type.Optional(Type.Number({ description: '曝光异常阈值（EV 偏差，默认 0.4）' })),
      host: Type.Optional(Type.Union([
        Type.Literal('resolve'),
        Type.Literal('after-effects'),
        Type.Literal('premiere'),
        Type.Literal('photoshop'),
        Type.Literal('jianying'),
      ])),
      hostAction: Type.Optional(Type.Union([
        Type.Literal('refresh_context'),
        Type.Literal('export_current_frame'),
        Type.Literal('import_media_pool_candidate'),
        Type.Literal('apply_native_effect'),
      ])),
      expectedDocumentId: Type.Optional(Type.String({ description: '冻结的宿主工程/合成 ID，防止宿主切工程后误写' })),
      payload: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    }),
    execute: async (_id, rawParams) => {
      const params = rawParams as {
        action: 'inspect' | 'inspect_jianying_drafts' | 'analyze_exposure' | 'queue_send_to_host' | 'dispatch_host_action';
        nodeIds?: string[];
        sourceNodeId?: string;
        resultNodeId?: string;
        evTolerance?: number;
        host?: LiveCreativeHostId;
        hostAction?: AllowedLiveHostAction;
        expectedDocumentId?: string;
        payload?: Record<string, unknown>;
      };
      const project = requireProject(projectId);

      if (params.action === 'inspect_jianying_drafts') {
        const drafts = await fetchJianyingDrafts();
        return jsonText({ ok: true, ...drafts });
      }

      if (params.action === 'inspect') {
        const hostClips = listWorkflowHostClips(project);
        const sendRequests = listWorkflowHostSendRequests(project);
        const liveBridge = await fetchLiveCreativeHosts();
        const cutState = cutStore.getState();
        const cutDoc = cutState.projectId === project.id ? cutState.doc.present : null;
        const cutSummary = cutDoc ? {
          durationSec: Number(projectDuration(cutDoc).toFixed(2)),
          trackCount: cutDoc.tracks.length,
          clipCount: cutDoc.clips.length,
          subtitleCount: cutDoc.clips.filter(c => c.kind === 'subtitle').length,
          fps: cutDoc.fps,
          resolution: `${cutDoc.width}x${cutDoc.height}`,
        } : null;

        return jsonText({
          ok: true,
          projectId: project.id,
          projectTitle: project.title,
          bridgeOnline: liveBridge.bridgeOnline,
          ...(liveBridge.reason ? { bridgeNote: liveBridge.reason } : {}),
          liveHosts: liveBridge.hosts,
          hostClips,
          sendRequests,
          cutTimeline: cutSummary,
        });
      }

      if (params.action === 'dispatch_host_action') {
        if (!params.host || !params.hostAction) {
          return jsonText({ ok: false, isError: true, message: 'dispatch_host_action 需要提供 host 与 hostAction。' });
        }
        const dispatched = await dispatchLiveHostAction({
          host: params.host,
          action: params.hostAction,
          expectedDocumentId: params.expectedDocumentId,
          idempotencyKey: `${project.id}:${params.host}:${params.hostAction}:${nanoid(6)}`,
          payload: params.payload,
          wait: true,
        });
        if (!dispatched.ok) {
          return jsonText({ ok: false, isError: true, error: dispatched.error });
        }
        return jsonText({
          ok: true,
          applied: dispatched.action?.status === 'confirmed',
          replayed: dispatched.replayed,
          action: dispatched.action,
          updatedHost: dispatched.host,
        });
      }

      if (params.action === 'analyze_exposure') {
        let targetNodes: WorkflowNode[] = [];
        if (params.nodeIds?.length) {
          const wanted = new Set(params.nodeIds);
          targetNodes = project.nodes.filter(n => wanted.has(n.id) && n.type === 'image');
        } else if (params.sourceNodeId) {
          const connectedIds = new Set(
            project.connections
              .filter(c => c.fromNodeId === params.sourceNodeId)
              .map(c => c.toNodeId),
          );
          targetNodes = project.nodes.filter(n => connectedIds.has(n.id) && n.type === 'image' && !/联系表|热力图|蒙版|mask|edgecheck/i.test(n.title || ''));
        } else {
          targetNodes = project.nodes.filter(n => n.type === 'image' && n.isVisible !== false && !/联系表|热力图|蒙版|mask|edgecheck/i.test(n.title || '')).slice(0, 16);
        }

        if (targetNodes.length < 2) {
          return jsonText({
            ok: false,
            isError: true,
            message: `需要至少 2 个镜头图片/关键帧节点才能对比曝光一致性（当前找到 ${targetNodes.length} 个）。请先运行 iris_video_shot_breakdown 抽帧或指定 nodeIds。`,
          });
        }

        const shots: Array<{ id: string; label: string; image: RgbaImage }> = [];
        for (const node of targetNodes) {
          try {
            const blob = await loadWorkflowMediaBlob(node.metadata.storageKey, node.metadata.href, node.metadata.artifactRef);
            const image = await decodeBlobToRgba(blob);
            shots.push({ id: node.id, label: node.title || node.id, image });
          } catch {
            // Skip unreadable nodes without crashing the whole timeline audit
          }
        }
        const report = analyzeShotsExposureRgba(shots, { evTolerance: params.evTolerance });
        return jsonText({ ok: true, report });
      }

      // queue_send_to_host: strictly uses official hostLink Media Pool candidate request (never overwrites host timeline directly!)
      const resultNodeId = String(params.resultNodeId || '').trim();
      if (!resultNodeId) throw new Error('queue_send_to_host 需要提供 resultNodeId');
      const eligibility = workflowHostSendEligibility(project, resultNodeId);
      if (eligibility.ok === false) {
        return jsonText({ ok: false, isError: true, reason: eligibility.reason, message: `节点 ${resultNodeId} 当前无法回传宿主：${eligibility.reason}` });
      }
      const patch = buildWorkflowHostSendPatch(project, resultNodeId, {
        requestId: `host-send-${nanoid(8)}`,
        now: new Date().toISOString(),
      });
      if (!patch) throw new Error('无法构造宿主回传请求');
      const applied = applyWorkflowDraftChangeSet(project, {
        actor: 'agent',
        intent: `登记将产物 ${resultNodeId} 安全回传至 ${eligibility.source.host} Media Pool`,
        ops: [{ type: 'update_node', id: resultNodeId, metadata: patch }],
      });
      if (applied.ok === false) throw new Error(applied.error.message);
      useWorkflowStore.getState().updateProject(projectId, applied.project);
      return jsonText({
        ok: true,
        applied: true,
        resultNodeId,
        hostSend: patch.hostSend,
        draftVersion: applied.project.draftVersion,
        note: `已安全登记到 ${eligibility.source.host} 候选队列（默认导入 Media Pool，不覆盖原时间线，需在宿主面板确认）。`,
      });
    },
  };

  const mediaCompatibilityTool: AgentTool = {
    name: 'iris_media_compatibility',
    label: '媒体兼容转码与开放模型适配管理',
    description: '检测 10-bit/4:2:2 视频并生成 8-bit 4:2:0 H.264 兼容转码计划、超大 RAW/JPEG 缩尺寸与压缩方案，或干跑校验/登记/导入 OpenAPI/导出/回滚用户或 Agent 编写的开放模型映射与 BYOK 模型适配脚本（iris.open-model/1 + iris.adapter/1，严禁明文密钥）。为用户 Key 里的「我的模型」补能力时，officialModelIds 填该 Key 里的模型 ID，登记后卡片即按清单显示模式与参数。',
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal('audit_video'),
        Type.Literal('audit_image'),
        Type.Literal('dry_run_model_adapter'),
        Type.Literal('register_model_adapter'),
        Type.Literal('list_model_adapters'),
        Type.Literal('register_open_model'),
        Type.Literal('import_openapi_model'),
        Type.Literal('list_open_models'),
        Type.Literal('export_open_models'),
        Type.Literal('rollback_open_model'),
      ]),
      video: Type.Optional(Type.Object({
        filename: Type.String(),
        codec: Type.Optional(Type.String()),
        pixelFormat: Type.Optional(Type.String()),
        bitDepth: Type.Optional(Type.Number()),
        chromaSubsampling: Type.Optional(Type.String()),
        width: Type.Number(),
        height: Type.Number(),
        bytes: Type.Optional(Type.Number()),
      })),
      image: Type.Optional(Type.Object({
        filename: Type.String(),
        mimeType: Type.Optional(Type.String()),
        width: Type.Number(),
        height: Type.Number(),
        bytes: Type.Number(),
        maxEdgePx: Type.Optional(Type.Number()),
        maxBytes: Type.Optional(Type.Number()),
      })),
      adapterSpec: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
      openModelManifest: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
      openApiSchema: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
      openApiMeta: Type.Optional(Type.Object({
        id: Type.String(),
        name: Type.String(),
        capability: Type.Union([Type.Literal('image'), Type.Literal('video')]),
        company: Type.Optional(Type.String()),
        modelId: Type.Optional(Type.String()),
        endpointUrl: Type.Optional(Type.String()),
        secretRef: Type.Optional(Type.String()),
      })),
      modelId: Type.Optional(Type.String()),
      targetVersion: Type.Optional(Type.Number()),
      capability: Type.Optional(Type.String()),
      samplePrompt: Type.Optional(Type.String()),
      sampleResponseJson: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    }),
    execute: async (_id, raw) => {
      const params = (raw || {}) as Record<string, unknown>;
      const action = String(params.action || '');
      if (action === 'audit_video') {
        const video = params.video as Parameters<typeof auditVideoCompatibility>[0] | undefined;
        if (!video) throw new Error('audit_video 需要提供 video 元数据');
        return jsonText({ ok: true, report: auditVideoCompatibility(video) });
      }
      if (action === 'audit_image') {
        const image = params.image as Parameters<typeof auditImageCompatibility>[0] | undefined;
        if (!image) throw new Error('audit_image 需要提供 image 元数据');
        return jsonText({ ok: true, report: auditImageCompatibility(image) });
      }
      if (action === 'dry_run_model_adapter') {
        const spec = params.adapterSpec as unknown as ScriptableModelAdapterSpec;
        const result = dryRunModelAdapter(
          spec,
          { prompt: String(params.samplePrompt || 'studio portrait test') },
          params.sampleResponseJson,
        );
        return jsonText(result);
      }
      if (action === 'register_model_adapter') {
        const spec = params.adapterSpec as unknown as ScriptableModelAdapterSpec;
        const registered = sharedModelAdapterRegistry.register(spec);
        return jsonText(registered);
      }
      if (action === 'list_model_adapters') {
        const cap = typeof params.capability === 'string' ? (params.capability as ModelAdapterCapability) : undefined;
        return jsonText({ ok: true, adapters: sharedModelAdapterRegistry.list(cap) });
      }
      if (action === 'register_open_model') {
        const raw = params.openModelManifest as unknown as OpenModelManifest;
        const manifest = raw && typeof raw === 'object' && !raw.origin ? { ...raw, origin: 'agent' as const } : raw;
        const res = openModelRegistry.upsert(manifest);
        return jsonText(res);
      }
      if (action === 'import_openapi_model') {
        const schema = params.openApiSchema as Record<string, unknown> | undefined;
        const meta = params.openApiMeta as Parameters<typeof importOpenApiModelSchema>[1] | undefined;
        if (!schema || !meta) throw new Error('import_openapi_model 需要提供 openApiSchema 与 openApiMeta');
        const manifest = { ...importOpenApiModelSchema(schema, meta), origin: 'agent' as const };
        const res = openModelRegistry.upsert(manifest);
        return jsonText(res);
      }
      if (action === 'list_open_models') {
        return jsonText({ ok: true, models: openModelRegistry.list() });
      }
      if (action === 'export_open_models') {
        return jsonText({ ok: true, bundle: openModelRegistry.exportBundle() });
      }
      if (action === 'rollback_open_model') {
        const id = String(params.modelId || '');
        const restored = openModelRegistry.rollback(id, typeof params.targetVersion === 'number' ? params.targetVersion : undefined);
        return jsonText(restored ? { ok: true, manifest: restored } : { ok: false, error: '没有可回滚的版本记录' });
      }
      throw new Error(`未知 action: ${action}`);
    },
  };

  const canvasLineageTool: AgentTool = {
    name: 'iris_canvas_lineage',
    label: '画布血缘记忆、Agent 资产与圈选分析',
    description: '导出当前画布全部节点的历史提示词、版本血缘与操作快照（供外部 Personal Agent 互通），读写双分区 Agent 资产库，或对画布圈选坐标做 O(1) 节点命中检测（圈中空白区时自动生成结构化多选澄清选项）。',
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal('export_lineage'),
        Type.Literal('analyze_brush_region'),
        Type.Literal('list_agent_assets'),
        Type.Literal('ingest_agent_asset'),
        Type.Literal('sync_bridge_assets'),
        Type.Literal('promote_agent_asset_to_canvas'),
      ]),
      assetId: Type.Optional(Type.String({ description: 'promote_agent_asset_to_canvas 时要推上画布的 Agent 资产 ID' })),
      brushRect: Type.Optional(Type.Object({
        x: Type.Number(),
        y: Type.Number(),
        width: Type.Number(),
        height: Type.Number(),
      })),
      asset: Type.Optional(Type.Object({
        filename: Type.String(),
        kind: Type.Union([Type.Literal('image'), Type.Literal('video'), Type.Literal('audio'), Type.Literal('document')]),
        origin: Type.Optional(Type.String()),
        sha256: Type.Optional(Type.String()),
        bytes: Type.Optional(Type.Number()),
        prompt: Type.Optional(Type.String()),
        model: Type.Optional(Type.String()),
      })),
    }),
    execute: async (_id, raw) => {
      const params = (raw || {}) as Record<string, unknown>;
      const project = requireProject(projectId);
      const action = String(params.action || 'export_lineage');
      if (action === 'analyze_brush_region') {
        const rect = params.brushRect as { x: number; y: number; width: number; height: number } | undefined;
        if (!rect) throw new Error('analyze_brush_region 需要提供 brushRect { x, y, width, height }');
        return jsonText({ ok: true, analysis: analyzeCanvasBrushRegion(project, rect) });
      }
      if (action === 'list_agent_assets') {
        const assets = sharedAssetPartitionStore.list({ projectId: project.id, partition: 'agent' });
        return jsonText({ ok: true, projectId: project.id, count: assets.length, assets });
      }
      if (action === 'ingest_agent_asset') {
        const a = params.asset as { filename: string; kind: 'image' | 'video' | 'audio' | 'document'; origin?: string; sha256?: string; bytes?: number; prompt?: string; model?: string } | undefined;
        if (!a?.filename) throw new Error('ingest_agent_asset 需要提供 asset.filename 与 asset.kind');
        const res = sharedAssetPartitionStore.ingest({
          projectId: project.id,
          partition: 'agent',
          origin: (a.origin as AgentAssetOrigin) || 'canvas-agent',
          kind: a.kind,
          filename: a.filename,
          sha256: a.sha256,
          bytes: a.bytes,
          lineage: { prompt: a.prompt, model: a.model },
        });
        void sharedAssetPartitionStore.persistToStorage();
        return jsonText({ ok: true, ...res });
      }
      if (action === 'sync_bridge_assets') {
        const connection = await getManagedAgentConnection().catch(() => null);
        const synced = await sharedAssetPartitionStore.syncFromLocalInbox(connection, project.id);
        const assets = sharedAssetPartitionStore.list({ projectId: project.id, partition: 'agent' });
        return jsonText({ ok: true, bridgeOnline: Boolean(connection), ...synced, count: assets.length, assets });
      }
      if (action === 'promote_agent_asset_to_canvas') {
        const targetId = String(params.assetId || '').trim();
        if (!targetId) throw new Error('promote_agent_asset_to_canvas 需要提供 assetId');
        const asset = sharedAssetPartitionStore.list({ projectId: project.id }).find(it => it.assetId === targetId)
          || sharedAssetPartitionStore.list({}).find(it => it.assetId === targetId);
        if (!asset) return jsonText({ ok: false, isError: true, error: `找不到 Agent 资产：${targetId}` });
        const nodeType: WorkflowNode['type'] = asset.kind === 'video' ? 'video' : asset.kind === 'audio' ? 'audio' : asset.kind === 'image' ? 'image' : 'text';
        const node = createWorkflowNode(`node_${nanoid(8)}`, nodeType, nextNodePos(project));
        node.title = asset.filename;
        node.metadata = {
          ...node.metadata,
          name: asset.filename,
          mimeType: asset.mimeType,
          bytes: asset.bytes,
          storageKey: asset.storageKey,
          ...(asset.lineage?.prompt ? { prompt: asset.lineage.prompt } : {}),
          ...(asset.kind === 'document' ? { content: `Agent Asset: ${asset.filename}\nOrigin: ${asset.origin}\nAssetId: ${asset.assetId}${asset.relativePath ? `\nPath: ${asset.relativePath}` : ''}` } : {}),
          ...(asset.kind !== 'document' ? {
            artifactRef: {
              taskId: `agent-asset:${asset.assetId}`,
              artifactId: asset.assetId,
              kind: asset.kind,
              mimeType: asset.mimeType,
              sha256: asset.sha256,
              byteSize: asset.bytes,
            },
          } : {}),
          status: 'success',
          origin: 'agent',
        };
        const updated = applyWorkflowDraftChangeSet(project, {
          actor: 'agent',
          intent: `将 Agent 资产 ${asset.filename}（来源：${asset.origin}）引入画布`,
          ops: [{ type: 'add_node', node }],
        });
        if (updated.ok === false) return jsonText({ ok: false, isError: true, error: updated.error.message });
        useWorkflowStore.getState().updateProject(project.id, updated.project);
        return jsonText({ ok: true, nodeId: node.id, nodeTitle: node.title, assetId: asset.assetId, draftVersion: updated.project.draftVersion });
      }
      const agentAssets = sharedAssetPartitionStore.list({ projectId: project.id, partition: 'agent' });
      return jsonText({ ok: true, lineage: exportCanvasLineageMemory(project, agentAssets) });
    },
  };

  const sessionActivator = new ProgressiveSessionActivator();
  const skillCatalog = dependencies.skillCatalog ?? new MergedSkillCatalog();

  const toolSearchTool: AgentTool = {
    name: 'iris_tool_search',
    label: '渐进式工具与模型工艺检索',
    description: '按创作意图渐进式检索 4 层工具目录（atomic/composite/skill/app）、ToolUseExample 使用示例与模型工艺能力卡（原地保真、首尾帧、全能参考、白模控制、10-bit 兼容等），避免系统提示词膨胀并保持 Prompt Cache 稳定。',
    parameters: Type.Object({
      query: Type.String({ description: '检索意图，如「人物替换 零漂移」「首尾帧转场」「10-bit 转码」「批量抽帧」' }),
      layer: Type.Optional(Type.Union([
        Type.Literal('atomic'),
        Type.Literal('composite'),
        Type.Literal('skill'),
        Type.Literal('app'),
      ])),
      costTier: Type.Optional(Type.Union([Type.Literal('free'), Type.Literal('spend')])),
      limit: Type.Optional(Type.Number()),
    }),
    execute: async (_id, raw) => {
      const params = (raw || {}) as { query?: string; layer?: HarnessCapabilityLayer; costTier?: 'free' | 'spend'; limit?: number };
      const hits = globalProgressiveRegistry.searchTools(String(params.query || ''), {
        layer: params.layer,
        costTier: params.costTier,
        limit: params.limit,
      });
      sessionActivator.recordToolActivation(hits.tools.map(h => h.item.name));
      return jsonText({
        ok: true,
        query: params.query || '',
        tools: hits.tools.map(h => ({
          id: h.item.id,
          name: h.item.name,
          layer: h.item.layer,
          costTier: h.item.costTier,
          score: h.score,
          description: h.item.description,
          examples: h.item.examples,
        })),
        craftCards: hits.craftCards.map(c => ({
          id: c.item.id,
          title: c.item.title,
          craftDomain: c.item.craftDomain,
          score: c.score,
          summary: c.item.summary,
          recommendedTools: c.item.recommendedTools,
          preferredModelCapabilities: c.item.preferredModelCapabilities,
          verificationChecklist: c.item.verificationChecklist,
        })),
        sessionProgress: sessionActivator.getSnapshot(),
      });
    },
  };

  const skillSearchTool: AgentTool = {
    name: 'iris_skill_search',
    label: '渐进式 Skill 检索',
    description: '按任务场景检索已安装的垂直创作 Skill（含 references/scripts/evals 结构提示），命中后再用 iris_skill_read 加载完整 SKILL.md。',
    parameters: Type.Object({
      query: Type.String({ description: '任务场景关键词，如「静止系 MAD」「剪贴画解说」「人物替换」「棚拍抠图」' }),
      limit: Type.Optional(Type.Number()),
    }),
    execute: async (_id, raw) => {
      const params = (raw || {}) as { query?: string; limit?: number };
      const hits = globalProgressiveRegistry.searchSkills(String(params.query || ''), skillCatalog, {
        limit: params.limit,
      });
      sessionActivator.recordSkillActivation(hits.map(h => h.id));
      return jsonText({
        ok: true,
        query: params.query || '',
        skills: hits,
        sessionProgress: sessionActivator.getSnapshot(),
      });
    },
  };

  const tsSandboxTool: AgentTool = {
    name: 'iris_ts_sandbox',
    label: '高速安全 TS 沙箱与批量编排',
    description: '基于 TypedArray 零拷贝池的确定性 TypeScript 沙箱（零 eval / 零 shell）：1 轮完成百项媒体兼容审计（batch_media_compat_audit）、交付前强制 Self-QA 门禁（pre_delivery_qa_gate）、字幕 SRT 编译（storyboard_to_srt）、资产去重规划（batch_asset_dedup_plan）或像素吞吐压测（benchmark_rgba_throughput）。',
    parameters: Type.Object({
      pipeline: Type.Union([
        Type.Literal('batch_media_compat_audit'),
        Type.Literal('pre_delivery_qa_gate'),
        Type.Literal('storyboard_to_srt'),
        Type.Literal('batch_asset_dedup_plan'),
        Type.Literal('benchmark_rgba_throughput'),
      ]),
      payload: Type.Record(Type.String(), Type.Unknown()),
    }),
    execute: async (_id, raw, signal) => {
      const params = (raw || {}) as { pipeline: SandboxPipelineKind; payload?: Record<string, unknown> };
      const outcome = await globalTsSandbox.run(
        { pipeline: params.pipeline, payload: params.payload || {} },
        signal,
      );
      return jsonText(outcome);
    },
  };

  const delegateSubagentTool: AgentTool = {
    name: 'iris_delegate_subagent',
    label: '总台多子 Agent 并发派发',
    description: '将多镜头/多模块子任务并发派发给 2–N 个子 Agent 并行执行（复用 MultiAgentScheduler + 不相交自动 Rebase 微批落盘 + 共享预算闸门），返回每条 1 行的折叠回执。只给 role + intent（可加 dependsOn 与 goal）的子任务：先弹计划卡给用户点「开始」，再按依赖分层派发，上游结论交给下游，由子 Agent 自己思考执行（受限工具：read_canvas / read_node / write_note / update_prompt / move_nodes / create_html_node；写画布经协调器，同节点并发写被拒；给了 targetNodeIds 时只能移动这些节点；maxTier=read 只读），写画布按用户审批模式先问；给了 operations 的直接提交。子 Agent 不能生成、不能删除；严禁绕过付费生成或删除硬闸。可给 context 作为这批子任务共享的背景。步数用完没做完的回执是 [PARTIAL]（附收尾结论，别当成已完成）；单个子 Agent 运行超过 120 秒记为 [ERROR] 超时。',
    parameters: Type.Object({
      tasks: Type.Array(Type.Object({
        id: Type.Optional(Type.String()),
        role: Type.String(),
        intent: Type.String(),
        targetNodeIds: Type.Optional(Type.Array(Type.String())),
        maxTier: Type.Optional(Type.Union([Type.Literal('read'), Type.Literal('write')])),
        estimatedCostUsd: Type.Optional(Type.Number()),
        operations: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
        dependsOn: Type.Optional(Type.Array(Type.String({ description: '要等哪些子任务（id）先做完；它们的结论会交给这个子任务' }))),
      })),
      goal: Type.Optional(Type.String({ description: '这次计划要达成的目标（一句话，显示在计划卡标题）' })),
      context: Type.Optional(Type.String({ description: '这批子任务共享的背景：整体目标、风格、约束、不要做的事（≤1500 字，每个子 Agent 都会看到；不用在每条 intent 里重复）' })),
      maxConcurrent: Type.Optional(Type.Number()),
      budgetCapUsd: Type.Optional(Type.Number()),
    }),
    execute: async (_id, raw, signal) => {
      const params = (raw || {}) as {
        tasks?: Array<SubagentTaskSpec & { dependsOn?: string[] }>;
        goal?: string;
        context?: string;
        maxConcurrent?: number;
        budgetCapUsd?: number;
      };
      const tasks = Array.isArray(params.tasks) ? params.tasks : [];
      if (tasks.length === 0) {
        return jsonText({ ok: false, isError: true, message: 'iris_delegate_subagent 需要至少 1 条子任务。' });
      }
      // 总管规划（2026-12-08，差距报告 A1 · P3）：只给 role + intent 的子任务，先算依赖与并发，弹一张计划卡，
      // 用户点「开始」才按 agentCoordinator 的 DAG 派发；事先写好 operations 的仍走下面的确定性提交。
      if (dependencies.confirm && tasks.every(task => !(task.operations && task.operations.length > 0))) {
        return jsonText(await runPlannedDelegation({
          projectId,
          getProject: () => requireProject(projectId),
          commitProject: next => useWorkflowStore.getState().updateProject(projectId, next),
          goal: params.goal,
          ...(params.context ? { context: params.context } : {}),
          tasks,
          signal,
          confirm: dependencies.confirm,
          ...(dependencies.getApproval ? { getApproval: dependencies.getApproval } : {}),
          model: dependencies.subagentModel?.() ?? null,
          budgetCapUsd: params.budgetCapUsd,
          quotaCap: params.maxConcurrent,
          ...(dependencies.getAgentAttribution ? { getParentAttribution: dependencies.getAgentAttribution } : {}),
        }));
      }
      // 父会话（派发这批子 Agent 的主面板会话）：每个子 Agent 的写入各自成一条带署名的 ChangeSet（Raycast taste P1-3）。
      const parentSessionId = dependencies.getAgentAttribution?.()?.sessionId;
      const projectCoordinator = new CoalescedCanvasProjectCoordinator({
        getProject: () => requireProject(projectId),
        commitProject: next => useWorkflowStore.getState().updateProject(projectId, next),
        ...(dependencies.getAgentAttribution ? { parentAttribution: dependencies.getAgentAttribution } : {}),
      });
      const dispatcher = new CoordinatorSubagentDispatcher({
        maxConcurrent: params.maxConcurrent ?? Math.min(100, Math.max(4, tasks.length)),
        budgetCapUsd: params.budgetCapUsd,
      });
      const confirm = dependencies.confirm;
      const askUser = confirm
        ? async (summary: string, request: AgentConfirmRequest) => readConfirmVerdict(await confirm(summary, request)).approved
        : undefined;
      // 子 Agent 的进度写进共享的 AgentRun 状态（任务条 / 节点标记读同一份）；结束后留 8 秒再清掉。
      const worker = createModelSubagentWorker({
        model: dependencies.subagentModel?.() ?? null,
        getProject: () => projectCoordinator.getLatestProject(),
        ...(dependencies.getApproval ? { getApproval: dependencies.getApproval } : {}),
        ...(askUser ? {
          approve: input => askUser(input.summary, {
            kind: input.hardGate === 'delete' ? 'destructive' : 'other',
            command: `subagent.${input.tool}`,
            args: input.args,
            tier: input.tier,
            reason: `子 Agent「${input.role}」想${input.summary.split('：').slice(1).join('：') || input.tool}`,
          }),
        } : {}),
        onProgress: subRunProgressReporter(projectId, undefined, parentSessionId),
        registerStop: registerSubRunStop,
      });
      const report = await dispatcher.dispatchBatch({
        tasks,
        ...(params.context ? { context: params.context } : {}),
        signal,
        projectCoordinator,
        worker,
        ...(askUser ? {
          approve: input => askUser(`子 Agent「${input.task.role}」：${input.reason || input.task.intent}`, {
            kind: input.hardGate === 'delete' ? 'destructive' : 'other',
            command: 'workflow.apply',
            args: { operations: input.task.operations as unknown },
            tier: input.tier,
          }),
        } : {}),
      });
      return jsonText({ ok: report.failedCount === 0 && report.blockedCount === 0, report });
    },
  };

  // 配音音色目录与画布旁白节点编排（零静默扣费：list_voices 只读，create_voiceover_node 只建节点与参数，实际合成仍走付费审批闸门）
  const voiceoverTool: AgentTool = {
    name: 'iris_voiceover',
    label: 'iris_voiceover',
    description: '配音音色目录查询与旁白音频节点编排：list_voices 列出可用 MiniMax / OpenAI TTS 配音音色；create_voiceover_node 在画布上新建配置好台词、音色与语速的 audio 配音节点（不静默扣费）。',
    parameters: Type.Object({
      action: Type.Union([Type.Literal('list_voices'), Type.Literal('create_voiceover_node')]),
      provider: Type.Optional(Type.Union([Type.Literal('minimax'), Type.Literal('openai'), Type.Literal('custom')])),
      gender: Type.Optional(Type.Union([Type.Literal('male'), Type.Literal('female'), Type.Literal('neutral')])),
      query: Type.Optional(Type.String({ description: '按音色名或描述模糊筛选' })),
      text: Type.Optional(Type.String({ description: '配音台词正文（create_voiceover_node 必填）' })),
      voiceId: Type.Optional(Type.String({ description: '音色 ID，如 Wise_Woman / alloy' })),
      speed: Type.Optional(Type.Number({ description: '语速倍率 0.5-2.0，默认 1.0' })),
      emotion: Type.Optional(Type.String({ description: '语气/情绪（如 neutral/happy/calm）' })),
      title: Type.Optional(Type.String({ description: '音频节点标题' })),
      sourceNodeId: Type.Optional(Type.String({ description: '可选：要连线的源脚本或视频镜头节点 ID' })),
    }),
    execute: async (_toolCallId, rawParams) => {
      const params = rawParams as {
        action: 'list_voices' | 'create_voiceover_node';
        provider?: 'minimax' | 'openai' | 'custom';
        gender?: 'male' | 'female' | 'neutral';
        query?: string;
        text?: string;
        voiceId?: string;
        speed?: number;
        emotion?: string;
        title?: string;
        sourceNodeId?: string;
      };
      if (params.action === 'list_voices') {
        const q = (params.query || '').trim().toLowerCase();
        const voices = VOICE_CATALOG.filter(v => {
          if (params.provider && v.provider !== params.provider) return false;
          if (params.gender && v.gender !== params.gender) return false;
          if (q && !`${v.name} ${v.voiceId} ${v.description || ''} ${v.provider}`.toLowerCase().includes(q)) return false;
          return true;
        });
        return jsonText({ ok: true, count: voices.length, voices });
      }
      const scriptText = (params.text || '').trim();
      if (!scriptText) {
        return jsonText({ ok: false, error: 'create_voiceover_node 需要提供非空的配音台词 text。' });
      }
      const project = requireProject(projectId);
      const sourceNode = params.sourceNodeId ? project.nodes.find(n => n.id === params.sourceNodeId) : undefined;
      const preset = params.voiceId ? findVoice(params.voiceId) : VOICE_CATALOG[0];
      const voiceId = preset?.voiceId || params.voiceId || 'Wise_Woman';
      const speed = typeof params.speed === 'number' && Number.isFinite(params.speed)
        ? Math.max(0.5, Math.min(2.0, params.speed))
        : 1.0;
      const pos = nextNodePos(project, sourceNode, 420, 40);
      const node = createWorkflowNode(`vo_${nanoid(8)}`, 'audio', pos, {
        prompt: scriptText,
        status: 'idle',
        origin: 'agent',
        config: {
          mode: 'audio',
          audioVoice: voiceId,
          audioSpeed: String(speed),
          ...(params.emotion ? { audioInstructions: params.emotion } : {}),
        },
      });
      node.title = (params.title || '').trim() || `配音 · ${preset?.description || voiceId}`;
      const connections = sourceNode ? [{ fromNodeId: sourceNode.id, toNodeId: node.id }] : [];
      commitNodesViaAuthority(projectId, `创建配音节点「${node.title}」`, [node], connections);
      return jsonText({
        ok: true,
        nodeId: node.id,
        title: node.title,
        voiceId,
        voiceName: preset?.name || voiceId,
        speed,
        connectedFrom: sourceNode?.id || null,
        note: '配音节点已创建（未自动扣费）；需要合成音频时请经用户确认后执行节点运行。',
      });
    },
  };

  return [
    shotBreakdownTool,
    localCutoutCompositeTool,
    localizedRepairQaTool,
    assetTriageTool,
    codeProjectTool,
    workflowHistoryTool,
    studioHostContextTool,
    mediaCompatibilityTool,
    canvasLineageTool,
    voiceoverTool,
    toolSearchTool,
    skillSearchTool,
    tsSandboxTool,
    delegateSubagentTool,
  ];
}

/**
 * Single Business Implementation (AGENTS.md §6) shared by Canvas UI toolbar & Built-in Agent:
 * runs deterministic zero-key studio cutout + 3-backdrop Black/White/Red edgecheck on any image node.
 */
export async function runCanvasLocalCutoutQa(
  projectId: string,
  sourceNodeId: string,
): Promise<{ ok: true; elapsedMs: number; createdNodeIds: Array<{ id: string; title: string }>; foregroundRatio: number }> {
  const t0 = performance.now();
  const tools = createCreativeWorkbenchTools({ projectId });
  const tool = tools.find(t => t.name === 'iris_local_cutout_composite');
  if (!tool) throw new Error('iris_local_cutout_composite unavailable');
  const res = await tool.execute('ui-local-cutout', { mode: 'cutout', subjectNodeId: sourceNodeId });
  const data = (res.details || {}) as {
    createdNodeIds?: Array<{ id: string; title: string }>;
    cutoutStats?: { foregroundRatio?: number };
  };
  return {
    ok: true,
    elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
    createdNodeIds: data.createdNodeIds || [],
    foregroundRatio: Number(data.cutoutStats?.foregroundRatio || 0),
  };
}

/**
 * Single Business Implementation (AGENTS.md §6) shared by Canvas ReferenceRegionPopover & Built-in Agent:
 * runs deterministic zero-drift localized texture repair ($0) and drops repaired + red diff heatmap nodes.
 */
export async function runCanvasLocalRegionRepair(
  projectId: string,
  sourceNodeId: string,
  region: { x: number; y: number; w: number; h: number },
  featherPx = 4,
): Promise<{
  ok: true;
  elapsedMs: number;
  strategy: string;
  repairedNodeId: string;
  diffHeatmapNodeId: string;
  outsideChangedPixels: number;
}> {
  const tools = createCreativeWorkbenchTools({ projectId });
  const tool = tools.find(t => t.name === 'iris_localized_repair_qa');
  if (!tool) throw new Error('iris_localized_repair_qa unavailable');
  const res = await tool.execute('ui-local-repair', {
    action: 'local_repair',
    sourceNodeId,
    region,
    featherPx,
  });
  const data = (res.details || {}) as {
    elapsedMs?: number;
    strategy?: string;
    repairedNodeId?: string;
    diffHeatmapNodeId?: string;
    audit?: { outsideChangedPixels?: number };
  };
  return {
    ok: true,
    elapsedMs: Number(data.elapsedMs || 1),
    strategy: String(data.strategy || 'pyramid-patchmatch'),
    repairedNodeId: String(data.repairedNodeId || ''),
    diffHeatmapNodeId: String(data.diffHeatmapNodeId || ''),
    outsideChangedPixels: Number(data.audit?.outsideChangedPixels ?? 0),
  };
}
