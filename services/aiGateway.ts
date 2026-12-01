import { recordTokenUsage } from './tokenUsage';
import { readSseJson } from './sse';
import { commitStreamUsage, createStreamUsageAccumulator, streamOutcome, type StreamUsageProtocol } from './streamUsage';
import { fetchStreamWithUsageOptIn } from './streamUsageOptIn';
import type { AICapability, AIProvider, ProductModelMode, PromptEnhanceRequest, PromptEnhanceResult, UserApiKey } from '../types';
import { editImage, enhancePromptWithGemini, generateImageFromText, generateVideo, validateGeminiApiKey, getGeminiRestBaseUrl } from './geminiService';
import { CANNOT_CONNECT_MESSAGE, fetchModelsWithCache, isNetworkFailure, type FetchModelsResult } from './modelFetcher';
import { normalizeProviderBaseUrl } from './baseUrl';
import { assertRunningHubModelEndpoint, rhUploadDataUrl, rhUploadFile } from './runningHubService';
import { explainReferenceCompatibility, sanitizeProductGenerationParams } from './productModelCatalog';
import { getRouteSchema, getRouteDurations, type RouteCapabilitySchema, type RouteMediaSpec, type RouteParamSpec } from './runningHubRouteCatalog';
import { runRuntimeMediaGeneration } from './runtimeGeneration';
import type { GenerationTransfer, WorkflowArtifactRef } from '../components/workflow/types';
import type { CanonicalGenerationInput, WorkflowGenerationCapability } from '../components/workflow/inputResolver';
import type { ProviderMaterializedReference } from './providerGenerationAdapter';
import { validateLegacyProviderRequest } from './providerGenerationAdapter';
import { executeUserScriptProvider, getUserScriptProviderForKey } from './userScriptProviderAdapter';
import { openModelRegistry } from './openModelRegistry';
import { executeScriptableModelAdapter } from './scriptableModelAdapter';
import { loadWorkflowMediaBlob } from '../components/workflow/media';
import { loadRuntimeArtifactBlob } from './runtimeArtifacts';
import { displayError } from './displayError';
import { fetchRemoteMediaBlob, RemoteMediaFetchError } from './desktopNetwork';
import { startLatencySpan, trackLatency, type LatencySpan } from './providerLatency';
import { readBodyWithProgress, requestWithUpload } from './fetchProgress';

function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const value = reader.result;
            if (typeof value === 'string') resolve(value);
            else reject(new Error('无法读取生成结果'));
        };
        reader.onerror = () => reject(new Error('读取生成结果失败'));
        reader.readAsDataURL(blob);
    });
}

// 供应商内部进度回调：文案必填；detail 是传输明细；progress 只在上游给出真实百分比时传。
type ProviderProgress = (message: string, detail?: GenerationTransfer, progress?: number) => void;

type ProgressFields = { progress?: unknown; percent?: unknown; progress_percent?: unknown; data?: ProgressFields; output?: ProgressFields };

// 上游轮询响应里的真实进度字段（progress / percent / progress_percent），兼容 0-1 与 0-100；没有就返回 undefined，不编造百分比。
function extractReportedProgress(json: unknown): number | undefined {
    // 上游 JSON 未校验：只读可选字段，下面逐个做类型检查。
    const root = (json && typeof json === 'object' ? json : {}) as ProgressFields;
    for (const candidate of [root.progress, root.percent, root.progress_percent, root.data?.progress, root.data?.percent, root.output?.progress]) {
        const value = typeof candidate === 'string' ? Number.parseFloat(candidate) : candidate;
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue;
        // 小于 1 视为 0-1 比例；0-100 量纲下的 1 不能被当成 100%。
        return Math.min(100, value < 1 ? value / 0.01 : value);
    }
    return undefined;
}

type ImageInput = { href: string; mimeType: string };

export type MultimodalSlotKind = 'image' | 'video' | 'audio';
export type MultimodalSlotRole =
    | 'first_frame'
    | 'last_frame'
    | 'reference_image'
    | 'reference_video'
    | 'reference_audio'
    | 'style_ref'
    | 'control_net'
    | 'unassigned';

export type MultimodalSlot = {
    kind: MultimodalSlotKind;
    href: string;
    mimeType: string;
    artifactRef?: WorkflowArtifactRef;
    role?: MultimodalSlotRole | string;
    label?: string;
};

export type VideoImage = ImageInput & { artifactRef?: WorkflowArtifactRef; slotRole?: string; label?: string; sourceName?: string; elementId?: string };

type ProviderModelMap = { text: string[]; image: string[]; video: string[] };

type IgnitionReference = {
    type: 'image' | 'video' | 'audio' | 'text' | 'shape';
    href?: string;
    mimeType?: string;
    slotRole?: string;
    label?: string;
    sourceName?: string;
    text?: string;
    artifactRef?: WorkflowArtifactRef;
    elementId?: string;
};

export class UnsupportedGenerationInputError extends Error {
    readonly code = 'UNSUPPORTED_INPUT_MODE';

    constructor(message: string) {
        super(message);
        this.name = 'UnsupportedGenerationInputError';
    }
}

export function buildRuntimeVideoArgs(input: {
    prompt: string;
    productModel: string;
    credentialId: string;
    options?: {
        durationSec?: number;
        aspectRatio?: VideoAspectRatio;
        resolution?: string;
        generateAudio?: boolean;
        generationSubmode?: ProductModelMode;
        references?: VideoImage[];
        slots?: MultimodalSlot[];
    };
}): Record<string, unknown> {
    const options = input.options;
    const base: Record<string, unknown> = {
        prompt: input.prompt,
        productModel: input.productModel,
        credentialId: input.credentialId,
        durationSec: options?.durationSec,
        aspectRatio: options?.aspectRatio || '16:9',
        resolution: options?.resolution || '720p',
        generateAudio: options?.generateAudio ?? false,
    };
    const references = options?.references || [];
    const slots = options?.slots || [];
    const mediaSlots = slots.length > 0 ? slots : references.map(reference => ({
        kind: 'image' as const,
        href: reference.href,
        mimeType: reference.mimeType,
        artifactRef: reference.artifactRef,
        role: reference.slotRole,
    }));
    if (options?.generationSubmode === 'text-to-video') return base;
    if (options?.generationSubmode === 'image-to-video' && mediaSlots.length === 0) {
        throw new UnsupportedGenerationInputError('图生视频至少需要 1 张图片。');
    }
    if (options?.generationSubmode === 'first-last-frame' && mediaSlots.filter(slot => slot.kind === 'image').length < 2) {
        throw new UnsupportedGenerationInputError('首尾帧模式需要 2 个可寻址图片 Artifact。');
    }
    if (options?.generationSubmode === 'reference-to-video' && mediaSlots.length === 0) {
        throw new UnsupportedGenerationInputError('全能参考至少需要 1 个可寻址媒体 Artifact。');
    }
    if (mediaSlots.length === 0) return base;
    if (input.productModel !== 'flovart:grok-imagine-video-1.5') {
        throw new UnsupportedGenerationInputError(`Runtime 当前线路不支持 ${options?.generationSubmode || '参考媒体'} 输入；请切换到支持 Artifact 图生视频的线路。`);
    }
    if (mediaSlots.some(slot => slot.kind !== 'image')) {
        throw new UnsupportedGenerationInputError('Runtime 当前线路只接受图片 Artifact，不支持视频或音频参考输入。');
    }
    const sourceImageIds = mediaSlots.map(slot => slot.artifactRef?.taskId).filter((taskId): taskId is string => Boolean(taskId));
    if (sourceImageIds.length !== mediaSlots.length) {
        throw new UnsupportedGenerationInputError('Runtime 图生视频需要可寻址 Artifact；当前图片只有预览地址，无法作为生产输入。');
    }
    return { ...base, sourceImageIds };
}

export type ProviderTaskLifecycleEvent =
    | { phase: 'submitted'; providerTaskId: string; submittedAt: number }
    | { phase: 'running'; providerTaskId: string; remoteStatus?: string }
    | { phase: 'cancelled'; providerTaskId: string; canceled: boolean; upstreamStillRunning?: boolean; message?: string }
    | { phase: 'usage'; providerTaskId: string; status: SeedanceVideoReconcileResult['status']; amount?: number; currency?: string; totalTokens?: number };

/**
 * RunningHub 任务成功后用其返回的实际扣费回填用量（billableState: unknown → actual）。
 * 拿不到金额时不发事件，用量保持 unknown；回填失败不影响产物交付。
 */
export async function reportRunningHubTaskCost(
    result: { taskId?: string; usage?: unknown } | null | undefined,
    onLifecycle?: (event: ProviderTaskLifecycleEvent) => void | Promise<void>,
): Promise<void> {
    if (!onLifecycle || !result?.taskId) return;
    const { runningHubTaskCost } = await import('./runningHubService');
    const cost = runningHubTaskCost(result as never);
    if (!cost) return;
    try {
        await onLifecycle({ phase: 'usage', providerTaskId: result.taskId, status: 'succeeded', amount: cost.amount, currency: cost.currency });
    } catch (error) {
        console.warn('[RunningHub] cost backfill failed', error instanceof Error ? error.message : String(error));
    }
}

export interface UnifiedIgnitionInput {
    elementId: string;
    prompt: string;
    modelId: string;
    productModelId?: string;
    apiKeyPayload?: UserApiKey;
    aspectRatio?: VideoAspectRatio;
    durationSec?: number;
    resolution?: string;
    quality?: string;
    generationSubmode?: ProductModelMode;
    generationCapability?: WorkflowGenerationCapability;
    generateAudio?: boolean;
    watermark?: boolean;
    webSearch?: boolean;
    realPersonCheck?: boolean;
    references?: IgnitionReference[];
    /** User Script Provider 只能消费这份 canonical manifest，不接收 Canvas/React 状态。 */
    canonicalInput?: CanonicalGenerationInput;
    materializedReferences?: readonly ProviderMaterializedReference[];
    /** 仅供运行时/测试夹具缩短异步视频轮询上限；默认保持生产超时。 */
    videoPollTimeoutMs?: number;
    /** 浏览器刷新后仅恢复既有供应商任务，不重新提交生成请求。 */
    resumeProviderTaskId?: string;
    signal?: AbortSignal;
    onProgress?: (progress: number | undefined, message: string, detail?: GenerationTransfer) => void;
    onProviderTaskLifecycle?: (event: ProviderTaskLifecycleEvent) => void | Promise<void>;
}

export type UnifiedIgnitionResult =
    | { ok: true; elementId: string; mediaUrl: string; mimeType: string; capability: ElementMediaCapability; textResponse?: string | null; /** 仅供溯源：远端已下载结果的原始 URL（RunningHub 等 24h 临时链接）。持久化层据此保留来源，节点媒体仍以本地存储为准。 */ remoteMediaUrl?: string }
    | { ok: false; elementId: string; errorMessage: string; capability: ElementMediaCapability; /** 用户停止（非超时）导致的失败；调用方据此区分停止与真实失败，不要匹配文案。 */ aborted?: boolean; /** 提交已发出但结果未知：禁止自动重提。 */ submissionUnknown?: boolean; /** 供应商已生成完成但下载失败：用此任务 ID 重新下载。 */ downloadPendingTaskId?: string };

export type ElementMediaCapability = 'image' | 'video';

function mediaCapabilityForGeneration(capability?: WorkflowGenerationCapability): ElementMediaCapability | undefined {
    if (capability === 'text-to-image' || capability === 'image-edit') return 'image';
    if (capability === 'text-to-video' || capability === 'image-to-video' || capability === 'reference-to-video' || capability === 'first-last-frame' || capability === 'video-extension') return 'video';
    return undefined;
}

export interface ModelParamSchema {
    hasSeed: boolean;
    hasCfgScale: boolean;
    hasAspectRatio: boolean;
    defaultAspectRatio?: VideoAspectRatio;
}

export const DEFAULT_PROVIDER_MODELS: Partial<Record<AIProvider, ProviderModelMap>> = {
    google: {
        text: ['gemini-3-flash-preview', 'gemini-3.1-pro-preview', 'gemini-3.1-flash-lite-preview', 'gemini-2.5-pro', 'gemini-2.5-flash'],
        image: ['gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image', 'gemini-3-pro-image'],
        video: ['veo-3.1-generate-preview', 'veo-3.1-fast-generate-preview', 'veo-3.1-lite-generate-preview'],
    },
    openai: {
        text: ['gpt-5.4', 'gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-4o-mini'],
        image: ['gpt-image-2', 'gpt-image-1.5', 'gpt-image-1', 'dall-e-3'],
        video: [],
    },
    anthropic: {
        text: ['claude-opus-4-6', 'claude-sonnet-4-6', 'claude-haiku-4-5'],
        image: [],
        video: [],
    },
    qwen: {
        text: ['qwen-max'],
        image: [],
        video: [],
    },
    deepseek: {
        text: ['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'],
        image: [],
        video: [],
    },
    siliconflow: {
        text: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
        image: [],
        video: [],
    },
    keling: {
        text: [],
        image: [],
        video: [],
    },
    flux: {
        text: [],
        image: [],
        video: [],
    },
    midjourney: {
        text: [],
        image: [],
        video: [],
    },
    runningHub: {
        text: [],
        image: [],
        video: [],
    },
    minimax: {
        text: ['MiniMax-Text-01', 'abab6.5s-chat'],
        image: ['minimax-image-01'],
        video: ['video-01'],
    },
    volcengine: {
        text: ['doubao-1.5-pro-256k', 'doubao-1.5-pro-32k'],
        image: [],
        video: [],
    },
    openrouter: {
        text: ['openrouter/auto', 'google/gemini-3-flash-preview', 'anthropic/claude-opus-4-6', 'deepseek/deepseek-r1'],
        image: ['openai/gpt-image-1'],
        video: [],
    },
    openai_compatible: {
        text: [],
        image: [],
        video: [],
    },
    xai: {
        text: ['grok-4-fast', 'grok-4'],
        image: ['grok-2-image'],
        video: ['grok-imagine-video', 'grok-imagine-video-1.5'],
    },
};

export interface ApiKeyValidationResult {
    ok: boolean;
    message?: string;
    /** network：没连上服务（断网 / CORS / 超时），Key 未被判定为无效；UI 不能显示「Key 无效」。 */
    reason?: 'network';
    endpointFlavor?: FetchModelsResult['endpointFlavor'];
    modelDiscovery?: FetchModelsResult['modelDiscovery'];
    capabilitySummary?: AICapability[];
    effectiveBaseUrl?: string;
    models?: FetchModelsResult['models'];
}

type CustomProviderExtraConfig = Record<string, string> | undefined;

export type VideoAspectRatio = '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '3:2' | '2:3' | '4:5' | '5:4' | '1:4' | '4:1' | '1:8' | '8:1' | '21:9' | '9:21' | 'adaptive';

// 别名供 Tokenhub 等中转使用；官方方舟需要的带版本号 ID（doubao-seedance-2-0-260128）由 volcengine 预设提供，用户显式选择。
const DEFAULT_SEEDANCE_MODEL = 'doubao-seedance-2.0';
const SEEDANCE_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
const SEEDANCE_RATIOS: VideoAspectRatio[] = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive'];
const SEEDANCE_REFERENCE_LIMITS: Record<MultimodalSlotKind, number> = {
    image: 9,
    video: 3,
    audio: 3,
};

export type CapabilityDictionary = {
    multimodalSlots: Partial<Record<MultimodalSlotKind, {
        max: number;
        roles: string[];
    }>>;
    requestParams: string[];
    aspectRatios?: VideoAspectRatio[];
    resolutions?: string[];
    durations?: number[];
    defaults?: Record<string, unknown>;
    endpoint?: 'images/generations' | 'images/edits' | 'contents/generations/tasks';
    responseFormat?: 'b64_json' | 'url' | 'implicit';
    outputFormat?: 'png' | 'jpeg' | 'webp';
};

const OPENAI_GPT_IMAGE_CAPABILITY: CapabilityDictionary = {
    multimodalSlots: {
        image: { max: 16, roles: ['reference_image', 'first_frame', 'last_frame', 'style_ref', 'unassigned'] },
    },
    requestParams: ['size', 'quality', 'background', 'moderation', 'output_format', 'output_compression'],
    defaults: {
        size: '1024x1024',
        quality: 'auto',
        output_format: 'png',
    },
    aspectRatios: ['1:1', '3:2', '2:3', '16:9', '9:16'],
    endpoint: 'images/generations',
    responseFormat: 'implicit',
    outputFormat: 'png',
};

const DEFAULT_VIDEO_CAPABILITY: CapabilityDictionary = {
    multimodalSlots: {
        image: { max: 1, roles: ['first_frame', 'reference_image', 'unassigned'] },
    },
    requestParams: ['ratio'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
};

const DEFAULT_IMAGE_RATIOS: VideoAspectRatio[] = ['1:1', '3:2', '2:3', '16:9', '9:16', '4:3', '3:4'];
const OPENAI_IMAGE_SIZES: Record<'1K' | '2K' | '4K', Record<string, string>> = {
    '1K': { '1:1': '1024x1024', '3:2': '1536x1024', '2:3': '1024x1536', '16:9': '1792x1024', '9:16': '1024x1792', '4:3': '1344x1008', '3:4': '1008x1344' },
    '2K': { '1:1': '2048x2048', '3:2': '2048x1360', '2:3': '1360x2048', '16:9': '2048x1152', '9:16': '1152x2048', '4:3': '2048x1536', '3:4': '1536x2048' },
    '4K': { '1:1': '2880x2880', '3:2': '3520x2352', '2:3': '2352x3520', '16:9': '3840x2160', '9:16': '2160x3840', '4:3': '3312x2480', '3:4': '2480x3312' },
};

function getOpenAIImageSize(resolution?: string, aspectRatio?: VideoAspectRatio): string {
    const tier = resolution?.toUpperCase() === '4K' ? '4K' : resolution?.toUpperCase() === '2K' ? '2K' : '1K';
    return OPENAI_IMAGE_SIZES[tier][aspectRatio || '1:1'] || OPENAI_IMAGE_SIZES[tier]['1:1'];
}

const DEFAULT_IMAGE_CAPABILITY: CapabilityDictionary = {
    multimodalSlots: {
        image: { max: 8, roles: ['reference_image', 'first_frame', 'last_frame', 'style_ref', 'unassigned'] },
    },
    requestParams: ['size', 'aspect_ratio', 'ratio'],
    aspectRatios: [...DEFAULT_IMAGE_RATIOS],
};

const SEEDANCE_CAPABILITY: CapabilityDictionary = {
    multimodalSlots: {
        image: { max: 9, roles: ['reference_image', 'first_frame', 'last_frame', 'style_ref', 'unassigned'] },
        video: { max: 3, roles: ['reference_video', 'unassigned'] },
        audio: { max: 3, roles: ['reference_audio', 'unassigned'] },
    },
    requestParams: [
        'ratio',
        'duration',
        'resolution',
        'frames',
        'seed',
        'camera_fixed',
        'watermark',
        'return_last_frame',
        'generate_audio',
        'service_tier',
        'safety_identifier',
    ],
    aspectRatios: SEEDANCE_RATIOS,
    resolutions: [...SEEDANCE_RESOLUTIONS],
    durations: [-1, 4, 5, 6, 8, 10, 12, 15],
    defaults: {
        generate_audio: true,
        duration: 5,
        watermark: false,
    },
    endpoint: 'contents/generations/tasks',
};

export function getCapabilityDictionary(model: string, provider: AIProvider = inferProviderFromModel(model)): CapabilityDictionary {
    const normalized = normalizeModelName(model);
    if (provider === 'volcengine' || normalized.includes('seedance') || isRunningHubSeedance20Model(normalized)) {
        return SEEDANCE_CAPABILITY;
    }
    if (provider === 'runningHub' && (inferCapabilityFromModelName(model) === 'video' || isRunningHubVideoEndpoint(normalized))) {
        return { ...DEFAULT_VIDEO_CAPABILITY, durations: resolveRunningHubVideoDurations(normalized) };
    }
    if (provider === 'openrouter' && inferCapabilityFromModelName(model) === 'image') {
        return OPENAI_GPT_IMAGE_CAPABILITY;
    }
    if ((provider === 'openai' || provider === 'custom' || provider === 'openai_compatible') && isOpenAIImageEditModel(model)) {
        return OPENAI_GPT_IMAGE_CAPABILITY;
    }
    if (inferCapabilityFromModelName(model) === 'image') {
        return DEFAULT_IMAGE_CAPABILITY;
    }
    return DEFAULT_VIDEO_CAPABILITY;
}

export function getSupportedDurations(model: string, key?: UserApiKey): number[] {
    const provider = resolveGenerationProvider(model, key);
    const capability = getCapabilityDictionary(model, provider);
    return capability?.durations ?? [];
}

export function getSupportedImageRatios(model: string, key?: UserApiKey): VideoAspectRatio[] {
    const provider = resolveGenerationProvider(model, key);
    const capability = getCapabilityDictionary(model, provider);
    return capability?.aspectRatios ?? DEFAULT_IMAGE_RATIOS;
}

export { DEFAULT_IMAGE_RATIOS };

function normalizeMultimodalRole(slot: MultimodalSlot): string {
    if (slot.kind === 'image') return slot.role && slot.role !== 'unassigned' ? String(slot.role) : 'reference_image';
    if (slot.kind === 'video') return slot.role && slot.role !== 'unassigned' ? String(slot.role) : 'reference_video';
    if (slot.kind === 'audio') return slot.role && slot.role !== 'unassigned' ? String(slot.role) : 'reference_audio';
    return 'unassigned';
}

function filterMultimodalSlots(slots: MultimodalSlot[], capability: CapabilityDictionary): MultimodalSlot[] {
    const counts: Partial<Record<MultimodalSlotKind, number>> = {};
    return slots.filter((slot) => {
        const slotCapability = capability.multimodalSlots[slot.kind];
        if (!slotCapability || !slot.href) return false;
        const count = counts[slot.kind] || 0;
        if (count >= slotCapability.max) return false;
        const role = normalizeMultimodalRole(slot);
        if (
            slotCapability.roles.length > 0
            && !slotCapability.roles.includes(role)
            && !slotCapability.roles.includes(String(slot.role || ''))
        ) {
            return false;
        }
        counts[slot.kind] = count + 1;
        return true;
    });
}

function isSeedanceFastModel(model: string): boolean {
    const normalized = normalizeModelName(model);
    return normalized.includes('seedance') && normalized.includes('fast');
}

function normalizeSeedanceResolution(value: string | undefined, model = ''): string {
    const token = String(value || '720p').trim().toLowerCase();
    const normalized = token === 'low'
        ? '480p'
        : token === 'auto' || token === 'medium' || token === 'high'
            ? '720p'
            : `${(token.replace(/p$/i, '') || '720')}p`;

    if (isSeedanceFastModel(model) && normalized === '1080p') return '720p';
    return (SEEDANCE_RESOLUTIONS as readonly string[]).includes(normalized) ? normalized : '720p';
}

function normalizeSeedanceDuration(value: number | string | undefined): number {
    if (String(value ?? '').trim() === '-1') return -1;
    const seconds = Math.floor(Number(value) || 5);
    return Math.max(4, Math.min(15, seconds));
}

function normalizeSeedanceRatio(value: string | undefined): VideoAspectRatio {
    const raw = String(value || '').trim();
    if (!raw || raw === 'auto' || raw === 'adaptive') return 'adaptive';
    if ((SEEDANCE_RATIOS as string[]).includes(raw)) return raw as VideoAspectRatio;

    const match = raw.match(/^(\d+)x(\d+)$/);
    if (!match) return 'adaptive';
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (!width || !height) return 'adaptive';

    const ratio = width / height;
    const options: Array<[Exclude<VideoAspectRatio, 'adaptive'>, number]> = [
        ['16:9', 16 / 9],
        ['4:3', 4 / 3],
        ['1:1', 1],
        ['3:4', 3 / 4],
        ['9:16', 9 / 16],
        ['21:9', 21 / 9],
    ];
    return options.reduce((best, item) => (
        Math.abs(item[1] - ratio) < Math.abs(best[1] - ratio) ? item : best
    ), options[0])[0];
}

function validateSeedanceSlots(slots: MultimodalSlot[], capability: CapabilityDictionary): void {
    const counts: Partial<Record<MultimodalSlotKind, number>> = {};
    for (const slot of slots) {
        if (!slot.href) continue;
        counts[slot.kind] = (counts[slot.kind] || 0) + 1;
    }

    for (const kind of Object.keys(SEEDANCE_REFERENCE_LIMITS) as MultimodalSlotKind[]) {
        const count = counts[kind] || 0;
        const max = capability.multimodalSlots[kind]?.max ?? SEEDANCE_REFERENCE_LIMITS[kind];
        if (count > max) {
            const label = kind === 'image' ? '图片' : kind === 'video' ? '视频' : '音频';
            throw new Error(`Seedance 参考${label}最多支持 ${max} 个，当前传入 ${count} 个。`);
        }
    }

    if ((counts.audio || 0) > 0 && (counts.image || 0) === 0 && (counts.video || 0) === 0) {
        throw new Error('Seedance 参考音频不能单独使用，请同时添加参考图或参考视频。');
    }
}

async function resolveSeedanceSlotUrls(slots: MultimodalSlot[]): Promise<MultimodalSlot[]> {
    return Promise.all(slots.map(async slot => {
        const href = slot.href?.trim() || '';
        if (!href) return slot;
        if (/^https?:\/\//i.test(href) || href.startsWith('asset://')) return slot;
        if (slot.kind === 'video' || slot.kind === 'audio') {
            throw new Error(`Seedance 参考${slot.kind === 'video' ? '视频' : '音频'}必须使用公网 URL 或 asset:// 素材 ID`);
        }
        if (href.startsWith('data:')) return slot;
        if (href.startsWith('blob:')) {
            const dataUrl = await blobToDataUrl(href);
            return { ...slot, href: dataUrl };
        }
                throw new Error(`Seedance 参考${slot.kind === 'image' ? '图片' : slot.kind === 'video' ? '视频' : '音频'}地址无法解析，请使用公网 URL、asset:// 素材或本地工作流节点。`);
    }));
}

function withSupportedParams(
    capability: CapabilityDictionary,
    input: Record<string, unknown>,
): Record<string, unknown> {
    const allowed = new Set(capability.requestParams);
    const output: Record<string, unknown> = {};
    for (const [key, value] of Object.entries({ ...(capability.defaults || {}), ...input })) {
        if (!allowed.has(key)) continue;
        if (value === undefined || value === null || value === '') continue;
        output[key] = value;
    }
    return output;
}

/**
 * Provider → supported video aspect ratios.
 * If a provider is not listed, all 6 ratios are assumed to pass through as-is (custom/openrouter).
 */
export const PROVIDER_VIDEO_RATIOS: Partial<Record<AIProvider, VideoAspectRatio[]>> = {
    google:     ['16:9', '9:16'],                               // Veo 3.1 documented ratios
    minimax:    ['16:9', '9:16', '1:1'],                        // MiniMax only supports 16:9/9:16/1:1
    keling:     ['16:9', '9:16', '1:1'],                        // Kling AI: 16:9/9:16/1:1
    volcengine: SEEDANCE_RATIOS,                                // Seedance 2.0
    xai:       ['1:1', '16:9', '9:16', '4:3', '3:4', '2:3', '3:2'], // Grok Imagine Video
};

/** Check whether a given ratio is supported by the inferred video provider. */
export function isRatioSupportedByProvider(ratio: VideoAspectRatio, model: string, key?: UserApiKey): boolean {
    const provider = resolveGenerationProvider(model, key);
    const allowed = PROVIDER_VIDEO_RATIOS[provider];
    if (!allowed) return true; // unknown / custom provider → allow all
    return allowed.includes(ratio);
}

/** Return the list of supported ratios for a given video model. */
export function getSupportedRatios(model: string, key?: UserApiKey): VideoAspectRatio[] {
    const provider = resolveGenerationProvider(model, key);
    return PROVIDER_VIDEO_RATIOS[provider] ?? ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
}

/**
 * 通用 API Key 验证 — 根据 provider 调用对应的验证逻辑
 */
/** 验证请求抛异常时：网络/CORS/超时归为 network（不判定 Key 无效），其余保留原文。 */
function validationFailureFromError(err: unknown): ApiKeyValidationResult {
    if (isNetworkFailure(err)) return { ok: false, reason: 'network', message: CANNOT_CONNECT_MESSAGE };
    return { ok: false, message: err instanceof Error ? err.message : '网络错误' };
}

export async function validateApiKey(provider: AIProvider, apiKey: string, baseUrl?: string, extraConfig?: CustomProviderExtraConfig): Promise<ApiKeyValidationResult> {
    const normalizedInputBaseUrl = baseUrl ? normalizeProviderBaseUrl(provider, baseUrl) : undefined;

    // 自定义配置协议：请求由绑定的适配脚本描述，端点未必有 /models，不做在线探测。
    const scriptExtra = extraConfig as { protocolPreset?: string; providerScriptId?: string; userScriptProviderId?: string } | undefined;
    if (provider === 'custom' && (scriptExtra?.protocolPreset === 'user-script' || scriptExtra?.providerScriptId || scriptExtra?.userScriptProviderId)) {
        if (!scriptExtra?.providerScriptId && !scriptExtra?.userScriptProviderId) {
            return { ok: false, message: '请先在「自定义配置」里保存并绑定适配脚本' };
        }
        return { ok: true, message: '已绑定适配脚本', effectiveBaseUrl: normalizedInputBaseUrl };
    }

    if (provider === 'custom' && extraConfig?.requestFormat === 'anthropic') {
        try {
            const url = normalizeProviderBaseUrl(provider, baseUrl || '').replace(/\/$/, '');
            const res = await fetch(`${url}/messages`, {
                method: 'POST',
                headers: buildProviderHeaders(apiKey, { id: 'validation', provider, capabilities: ['text'], key: apiKey, extraConfig, createdAt: 0, updatedAt: 0 }, { anthropic: true }),
                body: JSON.stringify({ model: 'claude-3-haiku-20240307', max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] }),
            });
            if (res.ok || res.status === 200) return { ok: true, capabilitySummary: ['text'], effectiveBaseUrl: url };
            if (res.status === 401 || res.status === 403) return { ok: false, message: 'API Key 无效或权限不足' };
            return { ok: true, capabilitySummary: ['text'], effectiveBaseUrl: url };
        } catch (err) {
            return validationFailureFromError(err);
        }
    }

    if (provider === 'google') {
        const result = await fetchModelsWithCache(provider, apiKey, baseUrl, true);
        if (!result.ok) return { ok: false, message: result.error, ...(result.reason ? { reason: result.reason } : {}) };
        return {
            ok: true,
            message: result.capabilitySummary?.length
                ? `已验证，可用能力：${result.capabilitySummary.join(' / ')}${result.effectiveBaseUrl && result.effectiveBaseUrl !== normalizedInputBaseUrl ? `，已自动识别 API 根：${result.effectiveBaseUrl}` : ''}`
                : '已验证',
            endpointFlavor: result.endpointFlavor,
            modelDiscovery: result.modelDiscovery,
            capabilitySummary: result.capabilitySummary,
            effectiveBaseUrl: result.effectiveBaseUrl,
            models: result.models,
        };
    }

    // OpenAI-compatible: 不仅检查鉴权，还拿到能力摘要和协议类型
    if (provider === 'openai' || provider === 'qwen' || provider === 'deepseek' || provider === 'siliconflow' || provider === 'minimax' || provider === 'volcengine' || provider === 'openrouter' || provider === 'openai_compatible' || provider === 'custom') {
        const result = await fetchModelsWithCache(provider, apiKey, baseUrl, true);
        if (!result.ok) return { ok: false, message: result.error, ...(result.reason ? { reason: result.reason } : {}) };
        return {
            ok: true,
            message: result.capabilitySummary?.length
                ? `已验证，可用能力：${result.capabilitySummary.join(' / ')}${result.effectiveBaseUrl && result.effectiveBaseUrl !== normalizedInputBaseUrl ? `，已自动识别 API 根：${result.effectiveBaseUrl}` : ''}`
                : '已验证，但端点未返回模型列表',
            endpointFlavor: result.endpointFlavor,
            modelDiscovery: result.modelDiscovery,
            capabilitySummary: result.capabilitySummary,
            effectiveBaseUrl: result.effectiveBaseUrl,
            models: result.models,
        };
    }

    // Anthropic: 调用 /messages 会返回 401 如果 key 无效
    if (provider === 'anthropic') {
        try {
            const url = (baseUrl || DEFAULT_BASE_URLS.anthropic).replace(/\/$/, '');
            const res = await fetch(`${url}/messages`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                },
                body: JSON.stringify({ model: 'claude-3-haiku-20240307', max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] }),
            });
            if (res.ok || res.status === 200) return { ok: true };
            if (res.status === 401 || res.status === 403) return { ok: false, message: 'API Key 无效或权限不足' };
            return { ok: true, capabilitySummary: ['text'] }; // 其他错误可能是模型不存在，但 key 是对的
        } catch (err) {
            return validationFailureFromError(err);
        }
    }

    // Keling / Flux / Midjourney: OpenAI-compatible 验证
    if (provider === 'keling' || provider === 'flux' || provider === 'midjourney') {
        try {
            const url = normalizeProviderBaseUrl(provider, baseUrl || DEFAULT_BASE_URLS[provider]);
            const res = await fetch(`${url}/models`, {
                method: 'GET',
                headers: { Authorization: `Bearer ${apiKey}` },
            });
            if (res.ok) return { ok: true, capabilitySummary: inferCapabilitiesByProvider(provider) };
            if (res.status === 401 || res.status === 403) return { ok: false, message: 'API Key 无效或权限不足' };
            return { ok: true, message: '已保存（无法确认在线状态，但格式正确）', capabilitySummary: inferCapabilitiesByProvider(provider) };
        } catch (err) {
            return validationFailureFromError(err);
        }
    }

    // RunningHub: 32位 hex key 验证
    if (provider === 'runningHub') {
        try {
            const result = await fetchModelsWithCache(provider, apiKey, normalizedInputBaseUrl, true);
            if (!result.ok) return { ok: false, message: result.error || 'API Key 无效或权限不足', ...(result.reason ? { reason: result.reason } : {}) };
            return {
                ok: true,
                message: result.models.length > 0
                    ? `RunningHub Key 已验证，已获取 ${result.models.length} 个标准模型。`
                    : 'RunningHub Key 已验证，可用于标准模型生成。',
                capabilitySummary: result.capabilitySummary || ['image', 'video'],
                effectiveBaseUrl: result.effectiveBaseUrl || normalizedInputBaseUrl || DEFAULT_BASE_URLS.runningHub,
                models: result.models,
            };
        } catch (err) {
            return validationFailureFromError(err);
        }
    }

    // 其他 provider: 简单格式校验
    if (apiKey.length < 10) return { ok: false, message: 'API Key 太短' };
    return { ok: true, message: '已保存（格式校验通过，未做在线验证）', capabilitySummary: inferCapabilitiesByProvider(provider) };
}

const DEFAULT_BASE_URLS: Record<AIProvider, string> = {
    openai: 'https://api.openai.com/v1',
    anthropic: 'https://api.anthropic.com/v1',
    google: 'https://generativelanguage.googleapis.com/v1beta',
    qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    deepseek: 'https://api.deepseek.com',
    siliconflow: 'https://api.siliconflow.cn/v1',
    keling: 'https://api.klingai.com/v1',
    flux: 'https://api.bfl.ml/v1',
    midjourney: 'https://api.midjourney.com/v1',
    runningHub: 'https://www.runninghub.cn/openapi/v2',
    minimax: 'https://api.minimax.chat/v1',
    volcengine: 'https://ark.cn-beijing.volces.com/api/v3',
    openrouter: 'https://openrouter.ai/api/v1',
    openai_compatible: '',
    xai: 'https://api.x.ai/v1',
    custom: '',
};

/**
 * 根据 API Key 格式自动推断 Provider（用于粘贴时自动识别）
 */
export function inferProviderFromKey(apiKey: string): AIProvider | null {
    const trimmed = apiKey.trim();
    if (/^AIzaSy/i.test(trimmed)) return 'google';
    if (/^sk-ant-/i.test(trimmed)) return 'anthropic';
    if (/^sk-or-/i.test(trimmed)) return 'openrouter';
    // OpenAI 与 DeepSeek 的旧版 Key 都可能只以 sk- 开头，不能靠长度或字符集猜 Provider。
    // 只有带有明确前缀的 Key 才自动切换，其他 Key 由用户选择预设后验证。
    if (/^sk-proj-/i.test(trimmed)) return 'openai';
    // Stability AI removed — sa- prefix keys no longer auto-detected
    if (/^sk-sf/i.test(trimmed)) return 'siliconflow';
    if (/^xai-/i.test(trimmed)) return 'xai';
    if (/^eyJ/i.test(trimmed)) return 'minimax'; // MiniMax keys start with eyJ (JWT-like)
    // 32 位十六进制不是 RunningHub 独有格式（MD5/各类代理 key 都是），不自动推断。
    return null;
}

/**
 * Provider 默认 capabilities 推断
 */
export function inferCapabilitiesByProvider(provider: AIProvider): import('../types').AICapability[] {
    if (provider === 'runningHub') return ['image', 'video'];
    const caps = DEFAULT_PROVIDER_MODELS[provider];
    if (!caps) return ['text', 'image'];
    const result: import('../types').AICapability[] = [];
    if (caps.text?.length) result.push('text');
    if (caps.image?.length) result.push('image');
    if (caps.video?.length) result.push('video');
    return result.length ? result : ['text'];
}

/** Provider 可读标签 */
export const PROVIDER_LABELS: Record<AIProvider, string> = {
    google: 'Google Gemini',
    openai: 'OpenAI',
    anthropic: 'Anthropic Claude',
    qwen: 'Qwen 通义千问',
    deepseek: 'DeepSeek 深度求索',
    siliconflow: 'SiliconFlow 硅基流动',
    keling: 'Keling 可灵',
    flux: 'Flux (BFL)',
    midjourney: 'Midjourney',
    runningHub: 'RunningHub',
    minimax: 'MiniMax',
    volcengine: '火山引擎 (豆包)',
    openrouter: 'OpenRouter',
    openai_compatible: 'OpenAI Compatible',
    xai: 'xAI Grok',
    custom: '自定义',
};

function getBaseUrl(provider: AIProvider, key?: UserApiKey) {
    return normalizeProviderBaseUrl(provider, key?.baseUrl || DEFAULT_BASE_URLS[provider]);
}

function requireApiKey(provider: AIProvider, key?: UserApiKey) {
    if (!key?.key) {
        throw new Error(`未配置 ${provider} 的 API Key。请先在设置中保存。`);
    }
    return key.key;
}

function parseModelMappings(config: CustomProviderExtraConfig): Record<string, string> {
    const raw = config?.modelMappingsJson;
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

function stripModelSelectionRef(model: string): string {
    const index = model.indexOf('::');
    return index >= 0 ? model.slice(index + 2) : model;
}

function assertResolvedUpstreamModel(model: string): void {
    if (stripModelSelectionRef(model).trim().toLowerCase().startsWith('flovart:')) {
        throw new Error(`产品模型 ${model} 尚未解析为供应商上游模型。请检查该产品模型的 BYOK 映射。`);
    }
}

function mapProviderModel(model: string, key?: UserApiKey): string {
    const bareModel = stripModelSelectionRef(model);
    return parseModelMappings(key?.extraConfig)[bareModel] || bareModel;
}

function buildProviderHeaders(
    apiKey: string,
    key?: UserApiKey,
    options: { contentType?: boolean; anthropic?: boolean } = { contentType: true },
): Record<string, string> {
    const headers: Record<string, string> = {};
    if (options.contentType !== false) headers['Content-Type'] = 'application/json';

    const headerName = key?.extraConfig?.authHeaderName || 'Authorization';
    const authScheme = key?.extraConfig?.authScheme ?? 'Bearer';
    headers[headerName] = authScheme === '' ? apiKey : `${authScheme || 'Bearer'} ${apiKey}`;

    if (options.anthropic) {
        headers['anthropic-version'] = '2023-06-01';
    }
    return headers;
}

function usesAnthropicRequestFormat(key?: UserApiKey): boolean {
    return key?.provider === 'custom' && key.extraConfig?.requestFormat === 'anthropic';
}

function normalizeModelName(model: string): string {
    return stripModelSelectionRef(model).trim().toLowerCase();
}

function stripModelProviderPrefix(model: string): string {
    const normalized = normalizeModelName(model);
    const parts = normalized.split('/');
    return parts.length > 1 ? parts.slice(1).join('/') : normalized;
}

export function inferCapabilityFromModel(model: string): AICapability | undefined {
    const normalized = stripModelProviderPrefix(model);
    if (!normalized) return undefined;
    if (normalized.includes('seedance')) return 'video';
    if (/^(veo([-.\d]|$)|video|wan|seedance|vidu|pika|runway|higgsfield|luma|kling|keling|sora|sdols|hailuo|qwen-video|liveportrait|videoretalk|emo(?:[-_.\d]|$)|gemini-omni|happyhorse|ltx|pixverse|skyreels)/.test(normalized)) return 'video';
    if (/(^|[-_/])(text|image|reference|start|end|multimodal)?-?to-video|video-edit|edit-video|motion-control|video-extend/.test(normalized)) return 'video';
    if (/^(rhart-image|runninghub-image|imagen|dall-e|gpt-image|flux|stable-diffusion|sdxl|midjourney|recraft|ideogram|qwen-image|seedream|seededit|nano-banana|jimeng|doubao-image|omni-image|grok-image|f-|z-image|xai\/rhart|xai\/grok-imagine-image)/.test(normalized)) return 'image';
    if (/(^|[-_/])(text|image)-to-image|image-edit|edit-channel|edit-official|\/edit(?:-|$)/.test(normalized)) return 'image';
    if (/^gemini/.test(normalized)) return normalized.includes('image') ? 'image' : 'text';
    if (/^(gpt|o\d|claude|qwen|deepseek|llama|command|mistral|doubao|abab|minimax)/.test(normalized)) return 'text';
    return undefined;
}

export function inferCapabilityFromModelName(modelName: string): ElementMediaCapability {
    // 先用完整 ID 做精确推断；只取末段做子串匹配会把 xxx/video-upscale-image、emoji-* 等误判为视频。
    const precise = inferCapabilityFromModel(modelName);
    if (precise === 'video' || precise === 'image') return precise;
    const stripped = stripModelProviderPrefix(modelName);
    const normalized = stripped.includes('/') ? stripped.split('/').pop() || stripped : stripped;

    if (normalized.includes('seedance')) {
        return 'video';
    }

    if (/^(veo([-.\d]|$)|video|wan|seedance|vidu|pika|runway|higgsfield|luma|kling|keling|sora|sdols|hailuo|qwen-video|liveportrait|videoretalk|emo(?:[-_.\d]|$)|cogvideo|hunyuan-video)/.test(normalized)) {
        return 'video';
    }

    if (normalized.includes('video') || normalized.includes('movie') || normalized.includes('motion-control')) {
        return 'video';
    }

    return 'image';
}

export function getDynamicParamSchema(modelName: string): ModelParamSchema {
    const capability = inferCapabilityFromModelName(modelName);
    const normalized = normalizeModelName(modelName);

    if (capability === 'video') {
        return {
            hasSeed: true,
            hasCfgScale: false,
            hasAspectRatio: true,
            defaultAspectRatio: '16:9',
        };
    }

    return {
        hasSeed: true,
        hasCfgScale: !normalized.includes('flux'),
        hasAspectRatio: false,
    };
}

function getImageReferencesForIgnition(references: IgnitionReference[] = []): VideoImage[] {
    return references
        .filter((reference): reference is IgnitionReference & { type: 'image'; href: string; mimeType: string } => (
            reference.type === 'image' && typeof reference.href === 'string' && reference.href.length > 0
        ))
        .map(reference => ({
            href: reference.href,
            mimeType: reference.mimeType || 'image/png',
            artifactRef: reference.artifactRef,
            slotRole: reference.slotRole,
            label: reference.label,
            sourceName: reference.sourceName,
            elementId: reference.elementId,
        }));
}

function getMultimodalSlotsForIgnition(references: IgnitionReference[] = []): MultimodalSlot[] {
    return references
        .filter((reference): reference is IgnitionReference & { type: 'image' | 'video' | 'audio'; href: string; mimeType: string } => (
            (reference.type === 'image' || reference.type === 'video' || reference.type === 'audio')
            && typeof reference.href === 'string'
            && reference.href.length > 0
        ))
        .map(reference => ({
            kind: reference.type,
            href: reference.href,
            mimeType: reference.mimeType || (reference.type === 'audio' ? 'audio/mpeg' : reference.type === 'video' ? 'video/mp4' : 'image/png'),
            artifactRef: reference.artifactRef,
            role: reference.slotRole,
            label: reference.label || reference.sourceName,
        }));
}

function multimodalSlotsFromLegacyReferences(references: VideoImage[] = []): MultimodalSlot[] {
    return references.map(reference => ({
        kind: 'image',
        href: reference.href,
        mimeType: reference.mimeType || 'image/png',
        role: reference.slotRole,
        label: reference.label || reference.sourceName,
    }));
}

function adaptVideoSlotsForMode(slots: MultimodalSlot[], mode?: ProductModelMode, provider?: AIProvider, routeId?: string): MultimodalSlot[] {
    if (!mode) return slots;
    const images = slots.filter(slot => slot.kind === 'image');
    if (mode === 'text-to-video') return [];
    if (mode === 'image-to-video') {
        if (!images[0]) throw new Error('图生视频至少需要 1 张图片。');
        const routeImageSpec = provider === 'runningHub'
            ? getRouteSchema(routeId || '')?.media.find(spec => spec.kind === 'image' && spec.mapping === 'all_references')
            : undefined;
        if (routeImageSpec) return images.slice(0, routeImageSpec.max).map((image, index) => ({ ...image, role: index === 0 ? 'first_frame' : 'reference_image' }));
        return [{ ...images[0], role: 'first_frame' }];
    }
    if (mode === 'first-last-frame') {
        if (provider === 'keling') throw new Error('当前可灵 API 线路尚未适配首尾帧，请切换模式或重新映射线路。');
        if (images.length < 2) throw new Error('首尾帧模式需要 2 张图片。');
        return [{ ...images[0], role: 'first_frame' }, { ...images[1], role: 'last_frame' }];
    }
    if (mode === 'reference-to-video') {
        if (provider === 'keling') throw new Error('当前可灵 API 线路尚未适配全能参考，请切换模式或重新映射线路。');
        const references = provider === 'google' ? images.slice(0, 3) : slots;
        if (!references.length) throw new Error(provider === 'google' ? 'Veo 全能参考至少需要 1 张图片。' : '全能参考至少需要 1 个媒体素材。');
        return references.map(slot => ({
            ...slot,
            role: slot.kind === 'video' ? 'reference_video' : slot.kind === 'audio' ? 'reference_audio' : 'reference_image',
        }));
    }
    return slots;
}

function referenceOrdinalLabel(kind: MultimodalSlotKind | 'text' | 'shape', index: number): string {
    if (kind === 'image') return `图片${index + 1}`;
    if (kind === 'video') return `视频${index + 1}`;
    if (kind === 'audio') return `音频${index + 1}`;
    if (kind === 'text') return `文本${index + 1}`;
    return `形状${index + 1}`;
}

function normalizeMentionLabel(label?: string): string {
    const trimmed = label?.trim();
    if (!trimmed) return '';
    return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function trimReferenceText(value?: string): string {
    const normalized = value?.replace(/\s+/g, ' ').trim() || '';
    if (normalized.length <= 500) return normalized;
    return `${normalized.slice(0, 500)}...`;
}

function buildPromptWithReferenceBindings(prompt: string, references: IgnitionReference[] = []): string {
    const text = prompt.trim();
    const counts: Record<MultimodalSlotKind | 'text' | 'shape', number> = {
        image: 0,
        video: 0,
        audio: 0,
        text: 0,
        shape: 0,
    };
    const lines: string[] = [];

    for (const reference of references) {
        if (reference.type === 'image' || reference.type === 'video' || reference.type === 'audio') {
            if (!reference.href) continue;
        }
        const index = counts[reference.type]++;
        const ordinal = referenceOrdinalLabel(reference.type, index);
        const mention = normalizeMentionLabel(reference.label || reference.sourceName) || `@${ordinal}`;
        const nameNote = reference.sourceName && reference.sourceName !== mention.replace(/^@/, '')
            ? `（节点: ${reference.sourceName}）`
            : '';
        if (reference.type === 'text' || reference.type === 'shape') {
            const referenceText = trimReferenceText(reference.text);
            lines.push(referenceText
                ? `${ordinal} = ${mention}${nameNote}: ${referenceText}`
                : `${ordinal} = ${mention}${nameNote}`);
        } else {
            const role = reference.slotRole && reference.slotRole !== 'unassigned' ? `，slot=${reference.slotRole}` : '';
            lines.push(`${ordinal} = ${mention}${nameNote}${role}`);
        }
    }

    if (lines.length === 0) return text;
    return [
        '引用绑定（请严格按这些绑定理解提示词中的 @名称，尤其不要混淆不同角色、主体、首尾帧或风格参考）：',
        ...lines.map(line => `- ${line}`),
        '',
        '用户提示词：',
        text,
    ].join('\n');
}

function parseTextResponseContent(json: any): string {
    const anthropicContent = Array.isArray(json?.content)
        ? json.content.map((item: { text?: string }) => item.text || '').join('\n').trim()
        : '';
    if (anthropicContent) return anthropicContent;

    const openAIContent = json?.choices?.[0]?.message?.content;
    if (typeof openAIContent === 'string') return openAIContent.trim();

    if (typeof json?.text === 'string') return json.text.trim();
    return '';
}

// 改写、反推、结构化输出、工具调用等有标准答案的任务默认低温；创作类调用方显式传更高的 temperature。
export const STABLE_TEXT_TEMPERATURE = 0.2;

const JSON_OBJECT_PROVIDERS = new Set<AIProvider>(['openai', 'deepseek', 'qwen', 'siliconflow', 'volcengine', 'xai']);

export async function generateTextWithProvider(
    prompt: string,
    model: string,
    key?: UserApiKey,
    options?: {
        systemPrompt?: string;
        temperature?: number;
        maxTokens?: number;
        // 仅 Google 与 OpenAI 兼容接口透传；Anthropic 无 seed 参数。第三方 API 即使固定 seed 也只保证尽力复现。
        seed?: number;
        signal?: AbortSignal;
        // 要求供应商原生输出 JSON：Google 用 responseMimeType；已知支持 json_object 的 OpenAI 兼容供应商用 response_format；
        // Anthropic 与自定义/聚合端点可能拒绝该参数，仍依赖提示词 + 调用方校验。
        jsonMode?: boolean;
    },
): Promise<string> {
    assertResolvedUpstreamModel(model);
    const provider = resolveGenerationProvider(model, key);
    const apiKey = requireApiKey(provider, key);
    const baseUrl = getBaseUrl(provider, key);
    const mappedModel = mapProviderModel(model, key);
    const nativeJsonObject = Boolean(options?.jsonMode) && JSON_OBJECT_PROVIDERS.has(provider);

    return trackLatency({ op: 'text', provider, model: mappedModel }, options?.signal, async span => {
        if (provider === 'google') {
            const googleBase = key?.baseUrl ? normalizeProviderBaseUrl('google', key.baseUrl) : getGeminiRestBaseUrl();
            const response = await fetch(`${googleBase}/models/${encodeURIComponent(mappedModel)}:generateContent`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                signal: options?.signal,
                body: JSON.stringify({
                    systemInstruction: options?.systemPrompt ? { parts: [{ text: options.systemPrompt }] } : undefined,
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: options?.temperature ?? STABLE_TEXT_TEMPERATURE,
                        maxOutputTokens: options?.maxTokens ?? 4096,
                        ...(options?.seed !== undefined ? { seed: options.seed } : {}),
                        ...(options?.jsonMode ? { responseMimeType: 'application/json' } : {}),
                    },
                }),
            });
            span.mark('ttfb');
            if (!response.ok) throw new Error(await readErrorResponse(response, 'Google LLM 请求失败'));
            const json = await readJsonResponse<any>(response, 'Google LLM 响应');
            recordTokenUsage({ provider, model: mappedModel, source: 'text', raw: json });
            return json?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || '').join('\n').trim() || '';
        }

        if (provider === 'anthropic' || usesAnthropicRequestFormat(key)) {
            const response = await fetch(`${baseUrl}/messages`, {
                method: 'POST',
                headers: buildProviderHeaders(apiKey, key, { anthropic: true }),
                signal: options?.signal,
                body: JSON.stringify({
                    model: mappedModel,
                    max_tokens: options?.maxTokens ?? 4096,
                    temperature: options?.temperature ?? STABLE_TEXT_TEMPERATURE,
                    system: options?.systemPrompt,
                    messages: [{ role: 'user', content: prompt }],
                }),
            });
            span.mark('ttfb');
            if (!response.ok) throw new Error(await readErrorResponse(response, 'Anthropic LLM 请求失败'));
            const json = await readJsonResponse<any>(response, 'Anthropic LLM 响应');
            recordTokenUsage({ provider, model: mappedModel, source: 'text', raw: json });
            return parseTextResponseContent(json);
        }

        const response = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers: provider === 'openrouter' ? buildOpenRouterHeaders(apiKey) : buildProviderHeaders(apiKey, key),
            signal: options?.signal,
            body: JSON.stringify({
                model: mappedModel,
                temperature: options?.temperature ?? STABLE_TEXT_TEMPERATURE,
                max_tokens: options?.maxTokens ?? 4096,
                ...(options?.seed !== undefined ? { seed: options.seed } : {}),
                ...(nativeJsonObject ? { response_format: { type: 'json_object' } } : {}),
                messages: [
                    ...(options?.systemPrompt ? [{ role: 'system', content: options.systemPrompt }] : []),
                    { role: 'user', content: prompt },
                ],
            }),
        });
        span.mark('ttfb');
        if (!response.ok) throw new Error(await readErrorResponse(response, `${PROVIDER_LABELS[provider] || provider} LLM 请求失败`));
        const json = await readJsonResponse<any>(response, `${PROVIDER_LABELS[provider] || provider} LLM 响应`);
        recordTokenUsage({ provider, model: mappedModel, source: 'text', raw: json });
        return parseTextResponseContent(json);
    });
}

export function isGoogleImageEditModel(model: string): boolean {
    const normalized = normalizeModelName(model);
    return inferProviderFromModel(model) === 'google' && /^gemini/.test(normalized) && normalized.includes('image');
}

export function isGoogleTextToImageModel(model: string): boolean {
    return inferProviderFromModel(model) === 'google' && /^imagen/.test(normalizeModelName(model));
}

function isOpenAIImageEditModel(model: string): boolean {
    const normalized = normalizeModelName(model).replace(/^openai\//, '');
    return /^(gpt-image-2|gpt-image-1\.5|gpt-image-1(?:-mini)?|gpt-image-1)$/.test(normalized);
}

const GPT_IMAGE_INPUT_IMAGE_LIMIT = 16;

function limitProviderImageInputs<T>(images: T[], provider: AIProvider, model: string, key?: UserApiKey): T[] {
    const mappedModel = mapProviderModel(model, key);
    const capability = getCapabilityDictionary(mappedModel, provider);
    const maxImages = capability.multimodalSlots.image?.max;
    if (maxImages) {
        return images.slice(0, maxImages);
    }
    return images;
}

export function supportsReferenceImageEditing(model: string): boolean {
    const provider = inferProviderFromModel(model);
    if (provider === 'google') return isGoogleImageEditModel(model);
    return true;
}

export function supportsMaskImageEditing(model: string): boolean {
    const provider = inferProviderFromModel(model);
    if (provider === 'google') return isGoogleImageEditModel(model);
    if (provider === 'openai' || provider === 'custom' || provider === 'openai_compatible') return isOpenAIImageEditModel(model);
    return false;
}

function parseDataUrl(dataUrl: string, fallbackMimeType = 'image/png') {
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
        return { mimeType: match[1], base64: match[2] };
    }

    const parts = dataUrl.split(',');
    return {
        mimeType: fallbackMimeType,
        base64: parts.length > 1 ? parts[1] : parts[0],
    };
}

function createBlobFromBase64(base64: string, mimeType: string) {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
}

function buildOpenAIImageRequestParams(
    capability: CapabilityDictionary,
    input: Record<string, unknown>,
): Record<string, unknown> {
    const params = withSupportedParams(capability, input);
    if (capability.outputFormat && !params.output_format) {
        params.output_format = capability.outputFormat;
    }
    return params;
}

function appendOpenAIImageFormParams(formData: FormData, params: Record<string, unknown>) {
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === '') continue;
        formData.append(key, String(value));
    }
}

function decodeDataUrlImage(dataUrl: string) {
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
        throw new Error('模型返回了无法识别的图片数据格式。');
    }

    return {
        newImageMimeType: match[1],
        newImageBase64: match[2],
        textResponse: null,
    };
}

function parseProviderJsonObject(raw: string | undefined, label: string): Record<string, unknown> {
    const trimmed = raw?.trim();
    if (!trimmed) return {};
    try {
        const parsed = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error(`${label} 必须是 JSON 对象。`);
        }
        return parsed as Record<string, unknown>;
    } catch (error) {
        if (error instanceof Error && error.message.includes(label)) throw error;
        throw new Error(`${label} 不是有效 JSON，请检查逗号和引号。`);
    }
}

function isRunningHubSeedance20Model(modelEndpoint: string) {
    return /(?:sparkvideo|seedance)-2\.0/i.test(modelEndpoint);
}

function isRunningHubVideoEndpoint(modelEndpoint: string) {
    return /rhart-video[-\/]|skyreels-v4|image-to-video|start-end-to-video|reference-to-video|multimodal-video/i.test(modelEndpoint);
}

function resolveRunningHubVideoDurations(model: string): number[] {
    const catalogDurations = getRouteDurations(model);
    return catalogDurations ?? [];
}

function assertRunningHubPublicUrl(href: string | undefined, fieldName: string) {
    const url = href?.trim() || '';
    if (!/^https?:\/\//i.test(url)) {
        throw new Error(`RunningHub ${fieldName} 需要公网 http(s) URL，当前为空或仍是本地引用。`);
    }
    return url;
}

function uniqueLimitedUrls(urls: string[], max: number) {
    return Array.from(new Set(urls)).slice(0, max);
}

async function blobToDataUrl(href: string): Promise<string> {
    const res = await fetch(href);
    const blob = await res.blob();
    const buffer = typeof blob.arrayBuffer === 'function'
        ? await blob.arrayBuffer()
        : await new Promise<ArrayBuffer>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                if (reader.result instanceof ArrayBuffer) resolve(reader.result);
                else reject(new Error('无法读取本地媒体'));
            };
            reader.onerror = () => reject(reader.error || new Error('无法读取本地媒体'));
            reader.readAsArrayBuffer(blob);
        });
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    const mimeType = blob.type || res.headers.get('content-type') || 'application/octet-stream';
    return `data:${mimeType};base64,${btoa(binary)}`;
}

/**
 * 本地媒体地址前缀 → 材质化入口。与 components/workflow/media.ts 的 loadFallbackMediaBlob
 * 支持清单保持一致；不在清单内的地址视为不可物化，走保底错误。
 */
const LOCAL_MATERIALIZABLE_PREFIXES = ['local-folder:', 'asset-library:', 'cold-media:', 'idb:', 'idb-video:', 'iris-browser-import:'];

function uploadFileNameFor(mimeType: string | undefined, label: string | undefined, fallbackBase: string) {
    const extension = (mimeType || '').split('/')[1]?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
    const base = (label || fallbackBase).replace(/[\\/:*?"<>|]/g, '_').trim() || fallbackBase;
    return `${base}.${extension}`;
}

/**
 * 将一个本地参考（local-folder/asset-library/cold-media/idb/browser-import href 或
 * 引用 artifact 的 WorkflowArtifactRef）物化为 Blob 并上传；无法物化返回 null。
 */
async function uploadLocalRunningHubReference(
    apiKey: string,
    ref: { href: string; mimeType: string; artifactRef?: WorkflowArtifactRef; label?: string },
    options?: { baseUrl?: string; signal?: AbortSignal; onUploadProgress?: (loaded: number, total?: number) => void },
): Promise<string | null> {
    let blob: Blob | null = null;
    try {
        blob = ref.artifactRef?.taskId
            ? await loadRuntimeArtifactBlob(ref.artifactRef.taskId, ref.artifactRef.mimeType || ref.mimeType)
            : LOCAL_MATERIALIZABLE_PREFIXES.some(prefix => ref.href.startsWith(prefix))
                ? await loadWorkflowMediaBlob(undefined, ref.href)
                : null;
    } catch {
        blob = null;
    }
    if (!blob) return null;
    return rhUploadFile(apiKey, blob, uploadFileNameFor(blob.type || ref.mimeType, ref.label, 'reference'), options);
}

async function prepareRunningHubReferences(
    apiKey: string,
    references: VideoImage[] = [],
    options?: { baseUrl?: string; signal?: AbortSignal; onUploadProgress?: (loaded: number, total?: number) => void },
): Promise<VideoImage[]> {
    if (references.length === 0) return [];
    return Promise.all(references.map(async ref => {
        if (/^https?:\/\//i.test(ref.href)) return ref;
        if (ref.href.startsWith('data:')) {
            return { ...ref, href: assertRunningHubPublicUrl(await rhUploadDataUrl(apiKey, ref.href, options), 'uploaded image URL') };
        }
        if (ref.href.startsWith('blob:')) {
            const dataUrl = await blobToDataUrl(ref.href);
            return { ...ref, href: assertRunningHubPublicUrl(await rhUploadDataUrl(apiKey, dataUrl, options), 'uploaded image URL') };
        }
        const uploaded = await uploadLocalRunningHubReference(apiKey, ref, options);
        if (uploaded) return { ...ref, href: assertRunningHubPublicUrl(uploaded, 'uploaded image URL') };
        throw new Error(`RunningHub 标准模型的参考媒体需要公网 URL；无法从本地引用「${ref.label || ref.href.slice(0, 48)}」读取媒体文件，请重新导入或改用公网链接。`);
    }));
}

async function prepareRunningHubSlots(
    apiKey: string,
    slots: MultimodalSlot[] = [],
    options?: { baseUrl?: string; signal?: AbortSignal; onUploadProgress?: (loaded: number, total?: number) => void },
): Promise<MultimodalSlot[]> {
    if (slots.length === 0) return [];
    return Promise.all(slots.map(async slot => {
        if (/^https?:\/\//i.test(slot.href)) return slot;
        if (slot.href.startsWith('data:')) {
            return { ...slot, href: assertRunningHubPublicUrl(await rhUploadDataUrl(apiKey, slot.href, options), 'uploaded slot URL') };
        }
        if (slot.href.startsWith('blob:')) {
            const dataUrl = await blobToDataUrl(slot.href);
            return { ...slot, href: assertRunningHubPublicUrl(await rhUploadDataUrl(apiKey, dataUrl, options), 'uploaded slot URL') };
        }
        const uploaded = await uploadLocalRunningHubReference(apiKey, slot, options);
        if (uploaded) return { ...slot, href: assertRunningHubPublicUrl(uploaded, 'uploaded slot URL') };
        throw new Error(`RunningHub 标准模型的参考媒体需要公网 URL；无法从本地引用「${slot.label || slot.href.slice(0, 48)}」读取媒体文件，请重新导入或改用公网链接。`);
    }));
}

function buildRouteMediaFields(
    schema: RouteCapabilitySchema,
    references: VideoImage[],
    slots: MultimodalSlot[],
): Record<string, unknown> {
    const output: Record<string, unknown> = {};
    for (const spec of schema.media) {
        if (spec.mapping === 'all_references') {
            if (spec.required && references.length === 0) {
                throw new Error(`RunningHub ${schema.routeId} 需要至少一张参考图，请连接图片节点或拖入图片后再生成。`);
            }
            const urls = references.map((ref, i) => assertRunningHubPublicUrl(ref.href, `${spec.field}[${i}]`));
            if (spec.serialization === 'array') {
                if (urls.length > spec.max) console.warn(`[RunningHub] ${schema.routeId} ${spec.field} 仅支持最多 ${spec.max} 张，已截断 ${urls.length} → ${spec.max}`);
                output[spec.field] = uniqueLimitedUrls(urls, spec.max);
            } else if (urls[0]) {
                output[spec.field] = assertRunningHubPublicUrl(urls[0], spec.field);
            }
        } else if (spec.mapping === 'first_last_frame') {
            const first = references.find(ref => ref.slotRole === 'first_frame') || references[0];
            const last = references.find(ref => ref.slotRole === 'last_frame') || references[1];
            // 动态文档线路的首尾帧字段名各异（firstImageUrl / endImageUrl …），由 spec.role 指明。
            const role = spec.role ?? (spec.field === 'firstFrameUrl' ? 'first' : spec.field === 'lastFrameUrl' ? 'last' : undefined);
            if (role === 'first') {
                if (spec.required && !first?.href) {
                    throw new Error(`RunningHub ${schema.routeId} 需要首帧图片。`);
                }
                if (first?.href) output[spec.field] = assertRunningHubPublicUrl(first.href, spec.field);
            } else if (role === 'last') {
                if (spec.required && !last?.href) {
                    throw new Error(`RunningHub ${schema.routeId} 需要尾帧图片。`);
                }
                if (last?.href) output[spec.field] = assertRunningHubPublicUrl(last.href, spec.field);
            }
        } else if (spec.mapping === 'first_frame_only') {
            const first = references[0];
            if (spec.required && !first?.href) {
                throw new Error(`RunningHub ${schema.routeId} 需要一张参考图（${spec.field}）。`);
            }
            if (first?.href) {
                output[spec.field] = assertRunningHubPublicUrl(first.href, spec.field);
            }
        } else if (spec.mapping === 'reference_images') {
            if (spec.required && references.length === 0) {
                throw new Error(`RunningHub ${schema.routeId} 需要至少一张参考图。`);
            }
            const urls = references.map((ref, i) => assertRunningHubPublicUrl(ref.href, `${spec.field}[${i}]`));
            if (urls.length > spec.max) console.warn(`[RunningHub] ${schema.routeId} ${spec.field} 仅支持最多 ${spec.max} 张，已截断 ${urls.length} → ${spec.max}`);
            output[spec.field] = uniqueLimitedUrls(urls, spec.max);
        } else if (spec.mapping === 'multimodal') {
            const imageUrls = [
                ...references.map(ref => ref.href),
                ...slots.filter(slot => slot.kind === 'image').map(slot => slot.href),
            ].map((href, i) => assertRunningHubPublicUrl(href, `${spec.field}[${i}]`));
            const videoUrls = slots.filter(slot => slot.kind === 'video').map((slot, i) => assertRunningHubPublicUrl(slot.href, `${spec.field}[${i}]`));
            const audioUrls = slots.filter(slot => slot.kind === 'audio').map((slot, i) => assertRunningHubPublicUrl(slot.href, `${spec.field}[${i}]`));
            const urls = spec.kind === 'image' ? imageUrls : spec.kind === 'video' ? videoUrls : audioUrls;
            if (urls.length > 0) {
                // 单值字段（如可灵 o1 的 videoUrl）只收第一条。
                output[spec.field] = spec.serialization === 'single' ? urls[0] : uniqueLimitedUrls(urls, spec.max);
            } else if (spec.required) {
                throw new Error(`RunningHub ${schema.routeId} 需要至少一个${spec.kind === 'image' ? '图片' : spec.kind === 'video' ? '视频' : '音频'}参考（${spec.field}）。`);
            }
        }
    }
    return output;
}

const RESOLUTION_LONG_EDGE: Record<string, number> = { '1k': 1024, '1.5k': 1536, '2k': 2048, '4k': 4096 };

/**
 * 线路要求的最小输出面积（宽×高）。官方文档 schema 只写了单边下限，面积下限来自真实报错：
 * 2026-11-16 RunningHub Seedream 5 Flash 1K + 16:9（1024×576）返回 1007「image area is too small, minimum 921600」。
 */
const ROUTE_MIN_PIXELS: ReadonlyArray<[prefix: string, minPixels: number]> = [
    ['seedream-v5-flash/', 921_600],
];

export function routeMinPixels(routeId: string): number {
    const id = routeId.trim().toLowerCase();
    return ROUTE_MIN_PIXELS.find(([prefix]) => id.startsWith(prefix))?.[1] ?? 0;
}

function gcd(a: number, b: number): number {
    return b === 0 ? a : gcd(b, a % b);
}

/**
 * 只收 width/height 的线路（Seedream）：把比例换成精确的整数宽高。
 * - 宽高严格等于约分后的比例 × k，不做四舍五入，所以输出比例与请求完全一致；
 * - 长边取请求的 resolution（1K / 1.5K / 2K / 4K），没有则取线路默认宽高；
 * - 遵守官方 schema 的 minimum / maximum / multipleOf。
 * 导出供测试逐个比例断言。
 */
export function sizeFromAspectRatio(
    aspectRatio: string,
    params: RouteParamSpec[],
    resolution?: string,
    minPixels = 0,
): { width: number; height: number } | null {
    const widthParam = params.find(param => param.field === 'width');
    const heightParam = params.find(param => param.field === 'height');
    const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(aspectRatio || '').trim());
    if (!widthParam || !heightParam || !match) return null;
    // 小数比例（如 2.39:1）放大成整数再约分
    let a = Math.round(Number(match[1]) * 100);
    let b = Math.round(Number(match[2]) * 100);
    if (!(a > 0 && b > 0)) return null;
    const divisor = gcd(a, b);
    a /= divisor;
    b /= divisor;
    const minimum = Math.max(widthParam.minimum ?? 64, heightParam.minimum ?? 64);
    const maximum = Math.min(widthParam.maximum ?? 8192, heightParam.maximum ?? 8192);
    const step = Math.max(widthParam.multipleOf ?? 8, heightParam.multipleOf ?? 8);
    const requestedLongEdge = resolution ? RESOLUTION_LONG_EDGE[resolution.trim().toLowerCase()] : undefined;
    const longEdge = Math.min(
        maximum,
        requestedLongEdge || Math.max(Number(widthParam.default) || 2048, Number(heightParam.default) || 2048),
    );
    const fits = (k: number) => a * k % step === 0 && b * k % step === 0;
    const bigEnough = (k: number) => Math.min(a, b) * k >= minimum && a * b * k * k >= minPixels;
    // 先找不超过长边的最大 k；比例太极端、短边或总面积低于下限时再往上找满足下限的最小 k（保持比例放大）。
    for (let k = Math.floor(longEdge / Math.max(a, b)); k >= 1; k -= 1) {
        if (fits(k) && bigEnough(k)) return { width: a * k, height: b * k };
    }
    const startK = Math.max(Math.ceil(minimum / Math.min(a, b)), Math.ceil(Math.sqrt(minPixels / (a * b))), 1);
    for (let k = startK; Math.max(a, b) * k <= maximum; k += 1) {
        if (fits(k) && bigEnough(k)) return { width: a * k, height: b * k };
    }
    return null;
}

function snapDuration(requested: number, allowed: number[]): number {
    return allowed.reduce((best, v) => Math.abs(v - requested) < Math.abs(best - requested) ? v : best, allowed[0]);
}

function buildRunningHubRoutePayload(
    prompt: string,
    schema: RouteCapabilitySchema,
    key: UserApiKey | undefined,
    options: {
        aspectRatio?: VideoAspectRatio;
        durationSec?: number;
        resolution?: string;
        references?: VideoImage[];
        slots?: MultimodalSlot[];
        userParams?: Record<string, unknown>;
    },
): Record<string, unknown> {
    const extra = key?.extraConfig || {};
    const disableDefaults = extra.runningHubDisableDefaultPayload === 'true';
    const configuredPayload = {
        ...parseProviderJsonObject(extra.configJson, 'RunningHub 配置 JSON'),
        ...parseProviderJsonObject(extra.runningHubDefaultPayloadJson, 'RunningHub 默认载荷 JSON'),
    };
    const promptField = extra.runningHubPromptField || schema.promptField;

    const payload: Record<string, unknown> = {};

    if (!disableDefaults) {
        if (schema.resolutionDefault) payload.resolution = schema.resolutionDefault;
        if (schema.durationDefault !== undefined) payload.duration = schema.durationDefault;
        if (schema.aspectRatioField && schema.aspectRatioValues?.[0]) payload[schema.aspectRatioField] = schema.aspectRatioValues[0];
        for (const param of schema.params) {
            if (param.default !== undefined) {
                if (param.type === 'string' && param.default === 'all') {
                    payload[param.field] = ['all'];
                } else {
                    payload[param.field] = param.default;
                }
            }
        }
    }

    Object.assign(payload, configuredPayload);

    payload[promptField] = prompt;

    let sizedFromAspectRatio = false;
    if (schema.aspectRatioField && options?.aspectRatio) {
        payload[schema.aspectRatioField] = options.aspectRatio;
    } else if (options?.aspectRatio && !disableDefaults) {
        // 没有比例字段、只收 width/height 的线路（Seedream）：按比例换算精确宽高。
        // 官方 schema 写明 resolution 优先级高于 width/height，留着 resolution 宽高就会被忽略、
        // 比例由模型自己决定，所以换算成功后去掉 resolution，只发宽高（resolution 只用来定长边）。
        const size = sizeFromAspectRatio(options.aspectRatio, schema.params, options.resolution || String(payload.resolution || ''), routeMinPixels(schema.routeId));
        if (size) {
            Object.assign(payload, size);
            delete payload.resolution;
            sizedFromAspectRatio = true;
        }
    }

    if (schema.durationType && options?.durationSec && options.durationSec > 0) {
        if (schema.durationValues && schema.durationValues.length > 0) {
            const allowed = schema.durationValues.map(v => Number(v)).filter(n => !isNaN(n));
            if (allowed.length > 0) {
                if (schema.durationType === 'string') {
                    payload.duration = String(snapDuration(options.durationSec, allowed));
                } else {
                    payload.duration = snapDuration(options.durationSec, allowed);
                }
            }
        } else if (schema.durationType === 'string') {
            payload.duration = String(options.durationSec);
        } else {
            payload.duration = options.durationSec;
        }
    }

    if (options?.resolution && !sizedFromAspectRatio) {
        payload.resolution = options.resolution;
    }

    if (options?.userParams) {
        const schemaFields = new Set(schema.params.map(p => p.field));
        for (const [key, value] of Object.entries(options.userParams)) {
            if (value !== undefined && schemaFields.has(key)) {
                payload[key] = value;
            }
        }
    }

    Object.assign(payload, buildRouteMediaFields(schema, options?.references || [], options?.slots || []));

    if (extra.runningHubOutputFormatField && extra.runningHubOutputFormat) {
        payload[extra.runningHubOutputFormatField] = extra.runningHubOutputFormat;
    }

    return payload;
}

function buildRunningHubStandardPayload(
    prompt: string,
    modelEndpoint: string,
    key?: UserApiKey,
    options?: {
        aspectRatio?: VideoAspectRatio;
        durationSec?: number;
        resolution?: string;
        references?: VideoImage[];
        slots?: MultimodalSlot[];
        userParams?: Record<string, unknown>;
    },
): Record<string, unknown> {
    const routeSchema = getRouteSchema(modelEndpoint);
    if (routeSchema) {
        return buildRunningHubRoutePayload(prompt, routeSchema, key, options || {});
    }
    throw new Error(`RunningHub 路由 ${modelEndpoint} 未通过验证（未在 Route Catalog 中登记），暂不可执行。请在设置里对该 RunningHub 服务点「获取模型」，从官方文档同步线路能力后再使用。`);
}

function extractRunningHubMediaUrl(
    result: { results?: Array<{ url?: string; outputType?: string; text?: string | null }> | null },
    kind: 'image' | 'video',
) {
    const items = result.results?.filter(item => item.url) || [];
    // 只接受类型匹配的结果；类型无法判断时才允许回退，绝不把 txt/json/另一种媒体当作结果。
    const classify = (item: { url?: string; outputType?: string }): 'image' | 'video' | 'other' | 'unknown' => {
        const type = (item.outputType || '').trim().toLowerCase();
        const path = (item.url || '').split(/[?#]/)[0].toLowerCase();
        const ext = path.includes('.') ? path.slice(path.lastIndexOf('.') + 1) : '';
        const hint = type || ext;
        if (!hint) return 'unknown';
        if (/^(mp4|mov|webm|m4v|video)/.test(hint)) return 'video';
        if (/^(png|jpe?g|webp|gif|bmp|avif|image)/.test(hint)) return 'image';
        return type ? 'other' : 'unknown';
    };
    const typed = items.find(item => classify(item) === kind);
    return typed?.url || items.find(item => classify(item) === 'unknown')?.url || null;
}

/**
 * 下载远程图片 URL 并转为 base64
 */
async function fetchImageUrlToBase64(url: string, externalSignal?: AbortSignal): Promise<{ newImageBase64: string; newImageMimeType: string; textResponse: null }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const abortFromCaller = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener('abort', abortFromCaller, { once: true });
    try {
        // 桌面端经 Rust IPC 下载绕过 WebView CORS；Web 端跨域拦截归一为可理解的 RemoteMediaFetchError。
        let blob: Blob;
        try {
            blob = await fetchRemoteMediaBlob(url, { signal: controller.signal });
        } catch (error) {
            if (error instanceof RemoteMediaFetchError && error.status !== undefined) {
                throw new Error(`下载图片失败 (${error.status}): ${url}`);
            }
            throw error;
        }
        const mimeType = blob.type || 'image/png';
        // 代理/CDN 出错时常以 200 返回 HTML 或 JSON，不能当作图片入库。
        if (blob.type && !/^image\//i.test(blob.type) && !/^(application\/octet-stream|binary\/octet-stream)$/i.test(blob.type)) {
            throw new Error('下载结果不是图片（' + blob.type + '）。');
        }
        if (typeof blob.arrayBuffer !== 'function') {
            const dataUrl = await blobToBase64(blob);
            const separator = dataUrl.indexOf(',');
            if (separator < 0) throw new Error('下载图片后无法读取图片数据。');
            return { newImageBase64: dataUrl.slice(separator + 1), newImageMimeType: mimeType, textResponse: null };
        }
        const arrayBuffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        // 分块转换避免 call stack 溢出（大图片 >3MB 时 spread 会爆栈）
        const chunks: string[] = [];
        for (let i = 0; i < bytes.length; i += 8192) {
            chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
        }
        return { newImageBase64: btoa(chunks.join('')), newImageMimeType: mimeType, textResponse: null };
    } finally {
        clearTimeout(timeout);
        externalSignal?.removeEventListener('abort', abortFromCaller);
    }
}

async function materializeOpenAIImageReferences(images: readonly VideoImage[], signal?: AbortSignal): Promise<VideoImage[]> {
    return Promise.all(images.map(async image => {
        if (/^data:/i.test(image.href)) return image;
        const result = await fetchImageUrlToBase64(image.href, signal);
        return {
            ...image,
            href: `data:${result.newImageMimeType};base64,${result.newImageBase64}`,
            mimeType: result.newImageMimeType,
        };
    }));
}

/**
 * 统一解析 OpenAI/Custom 图片生成响应 — 兼容多种格式：
 * 1. 标准 /images/generations → data[0].b64_json (纯 base64)
 * 2. 代理/聚合端点返回 data:URL 在 b64_json 字段
 * 3. data[0].url 远程图片链接
 * 4. chat/completions 响应 → markdown 图片链接
 */
async function parseOpenAIImageResponse(json: any): Promise<{ newImageBase64: string | null; newImageMimeType: string | null; textResponse: string | null }> {
    // 尝试 /images/generations 标准格式
    const firstImage = json?.data?.[0];
    if (firstImage) {
        // b64_json 字段可能是纯 base64 或 data:URL
        if (firstImage.b64_json) {
            const dataUrlMatch = firstImage.b64_json.match(/^data:([^;]+);base64,(.+)$/);
            if (dataUrlMatch) {
                return { newImageBase64: dataUrlMatch[2], newImageMimeType: dataUrlMatch[1], textResponse: null };
            }
            return { newImageBase64: firstImage.b64_json, newImageMimeType: 'image/png', textResponse: null };
        }
        // url 字段
        if (firstImage.url) {
            if (firstImage.url.startsWith('data:')) return decodeDataUrlImage(firstImage.url);
            return fetchImageUrlToBase64(firstImage.url);
        }
    }

    // 尝试 chat/completions 格式 — 代理用 chat 接口生图
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content === 'string') {
        // 提取 markdown 图片链接 ![...](https://...)
        const mdMatch = content.match(/!\[.*?\]\((https?:\/\/[^\s)]+)\)/);
        if (mdMatch) return fetchImageUrlToBase64(mdMatch[1]);
        // 纯 URL
        const urlMatch = content.match(/(https?:\/\/\S+\.(?:png|jpg|jpeg|webp|gif))/i);
        if (urlMatch) return fetchImageUrlToBase64(urlMatch[1]);
    }

    return { newImageBase64: null, newImageMimeType: null, textResponse: content || null };
}

function buildOpenRouterHeaders(apiKey: string) {
    return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': globalThis.location?.origin || 'https://iris.app',
        'X-OpenRouter-Title': 'Iris',
    };
}

function truncateResponseSnippet(text: string, maxLength = 200) {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (normalized.length <= maxLength) return normalized;
    return `${normalized.slice(0, maxLength)}...`;
}

function looksLikeHtmlResponse(text: string) {
    return /^\s*<(?:!doctype|html|head|body)\b/i.test(text);
}

async function readJsonResponse<T>(response: Response, requestLabel: string): Promise<T> {
    const contentLength = Number(response.headers?.get?.('content-length') || 0);
    if (contentLength > 50 * 1024 * 1024) {
        throw new Error(`${requestLabel} 响应体过大 (${(contentLength / 1024 / 1024).toFixed(1)} MB)，已跳过解析。`);
    }
    const text = await response.text().catch(() => '');
    if (!text) {
        const json = await response.json?.().catch(() => undefined);
        return (json ?? {}) as T;
    }

    if (looksLikeHtmlResponse(text)) {
        throw new Error(`${requestLabel} 返回了 HTML 页面，请检查 Base URL 是否指向 API 接口而不是网站首页。`);
    }

    try {
        return JSON.parse(text) as T;
    } catch {
        const contentType = response.headers?.get?.('Content-Type') || 'unknown';
        throw new Error(`${requestLabel} 返回了非 JSON 响应 (${contentType})：${truncateResponseSnippet(text)}`);
    }
}

async function readErrorResponse(response: Response, requestLabel: string): Promise<string> {
    const text = await response.text().catch(() => '');
    if (!text) return `${requestLabel} (${response.status}): ${response.statusText}`;

    if (looksLikeHtmlResponse(text)) {
        return `${requestLabel} (${response.status}): 返回了 HTML 页面，请检查 Base URL 是否指向 API 接口而不是网站首页。`;
    }

    try {
        const json = JSON.parse(text);
        const detail = json?.error?.message || json?.message || json?.detail || json?.status_msg;
        if (detail) return `${requestLabel} (${response.status}): ${detail}`;
    } catch {
        // Fall back to plain text below.
    }

    return `${requestLabel} (${response.status}): ${truncateResponseSnippet(text)}`;
}

function resolveGenerationProvider(model: string, key?: UserApiKey): AIProvider {
    if (key?.provider === 'custom') {
        const endpointFlavor = key.extraConfig?.endpointFlavor;
        if (endpointFlavor === 'openrouter-compatible') return 'openrouter';
        // 所有 custom key 统一走 OpenAI-compatible 路径，
        // 不再 fallthrough 到 inferProviderFromModel（否则 gemini-xxx 会误路由到 Google SDK）
        return 'custom';
    }
    if (key?.provider) return key.provider;
    return inferProviderFromModel(model);
}

function inferPromptModeHint(request: PromptEnhanceRequest) {
    const modeHintMap: Record<PromptEnhanceRequest['mode'], string> = {
        smart: 'Do intelligent enhancement with richer cinematic details, composition, and lighting.',
        style: `Rewrite with strong style intent. Preferred style preset: ${request.stylePreset || 'cinematic'}.`,
        precise: 'Preserve user intent strictly; only optimize clarity and structure.',
        translate: 'Translate and optimize prompt for model friendliness while preserving semantics.',
    };

    return [
        'You are a professional prompt engineer for image and video generation.',
        'Return ONLY valid JSON with keys: enhancedPrompt, negativePrompt, suggestions, notes.',
        'Keep enhancedPrompt concise but vivid. Do not use markdown.',
        'negativePrompt should be a comma-separated phrase list.',
        'suggestions should be short keyword phrases.',
        modeHintMap[request.mode],
    ].join('\n');
}

// 严格解析：JSON 损坏或缺少 enhancedPrompt 视为格式失败，返回 undefined，由调用方决定重试或降级。
function parsePromptResult(raw: string): PromptEnhanceResult | undefined {
    const clean = raw
        .replace(/^```json\s*/i, '')
        .replace(/^```/i, '')
        .replace(/```$/i, '')
        .trim();

    let parsed: unknown;
    try {
        parsed = JSON.parse(clean);
    } catch {
        return undefined;
    }
    if (!parsed || typeof parsed !== 'object' || !('enhancedPrompt' in parsed) || typeof parsed.enhancedPrompt !== 'string' || !parsed.enhancedPrompt.trim()) return undefined;
    const fields: { enhancedPrompt: unknown; negativePrompt?: unknown; suggestions?: unknown; notes?: unknown } = parsed;
    return {
        enhancedPrompt: parsed.enhancedPrompt.trim(),
        negativePrompt: typeof fields.negativePrompt === 'string' ? fields.negativePrompt.trim() : '',
        suggestions: Array.isArray(fields.suggestions)
            ? fields.suggestions.filter((item): item is string => typeof item === 'string' && item.trim() !== '').slice(0, 8)
            : [],
        notes: typeof fields.notes === 'string' ? fields.notes.trim() : '',
    };
}

export function inferProviderFromModel(model: string): AIProvider {
    const normalized = normalizeModelName(model);
    if (/^(rhart-image|rhart-video|runninghub\/|runninghub-image|runninghub-video)/i.test(normalized)) return 'runningHub';
    if (/^(gemini|imagen|veo)/.test(normalized)) return 'google';
    if (/^(dall-e|gpt-image|gpt-5|gpt-4o|gpt-4\.1|o\d)/.test(normalized)) return 'openai';
    if (/^claude/i.test(model)) return 'anthropic';
    if (/^qwen/i.test(model)) return 'qwen';
    if (/^deepseek/i.test(model)) return 'deepseek';
    if (/^(siliconflow|deepseek-ai|Qwen)/i.test(model)) return 'siliconflow';
    if (/^(kling|keling)/i.test(model)) return 'keling';
    if (/^flux/i.test(model)) return 'flux';
    if (/^midjourney/i.test(model)) return 'midjourney';
    if (/^(grok-|xai)/i.test(model)) return 'xai';
    if (/^(minimax|abab|video-01)/i.test(model)) return 'minimax';
    if (/^(doubao|skylark|ep-|seedance|dreamina-seedance|doubao-seedance)/i.test(model) || normalized.includes('seedance')) return 'volcengine';
    if (/^(openrouter\/|google\/|anthropic\/|openai\/|meta-llama\/|x-ai\/)/i.test(model)) return 'openrouter';
    return 'custom';
}

function abortError(signal?: AbortSignal): Error {
    const reason = signal?.reason;
    if (reason instanceof Error) return reason;
    if (typeof DOMException !== 'undefined') {
        return new DOMException(typeof reason === 'string' ? reason : '生成已停止', 'AbortError');
    }
    const error = new Error(typeof reason === 'string' ? reason : '生成已停止');
    error.name = 'AbortError';
    return error;
}

function throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) throw abortError(signal);
}

function sleep(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
            reject(abortError(signal));
            return;
        }
        let timeout: ReturnType<typeof setTimeout>;
        const onAbort = () => {
            clearTimeout(timeout);
            reject(abortError(signal));
        };
        timeout = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

function uniqueUrls(values: Array<string | undefined>) {
    return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
}

function getUnifiedApiBaseCandidates(baseUrl: string) {
    const trimmed = baseUrl.replace(/\/+$/, '');
    const direct = trimmed.replace(/\/(?:api\/)?v1$/i, '');

    try {
        const parsed = new URL(trimmed);
        const pathname = parsed.pathname.replace(/\/+$/, '');
        const pathnameWithoutVersion = pathname.replace(/\/(?:api\/)?v1$/i, '');
        const pathBase = pathnameWithoutVersion && pathnameWithoutVersion !== '/' ? `${parsed.origin}${pathnameWithoutVersion}` : parsed.origin;
        return uniqueUrls([direct, pathBase, parsed.origin]);
    } catch {
        return uniqueUrls([direct]);
    }
}

function extractTaskId(payload: any) {
    return payload?.task_id
        || payload?.data?.task_id
        || payload?.id
        || payload?.data?.id
        || payload?.task?.id
        || payload?.data?.task?.id;
}

function normalizeSeedanceModel(model: string) {
    const normalized = normalizeModelName(model);
    if (normalized === 'seedance-2.0' || normalized === 'seedance-2-0') {
        return DEFAULT_SEEDANCE_MODEL;
    }
    return model || DEFAULT_SEEDANCE_MODEL;
}

function extractSeedanceQueryTaskId(payload: any) {
    return payload?.id
        || payload?.data?.id
        || payload?.task?.id
        || payload?.data?.task?.id
        || payload?.task_id
        || payload?.data?.task_id;
}

function extractSeedanceUpstreamTaskId(payload: any) {
    return payload?.task_id
        || payload?.data?.task_id
        || payload?.metadata?.upstream_task_id
        || payload?.data?.metadata?.upstream_task_id;
}

function extractVideoStatus(payload: any) {
    const rawStatus = payload?.status
        || payload?.data?.status
        || payload?.data?.task_status
        || payload?.state
        || payload?.task?.status
        || payload?.data?.task?.status;
    const normalized = typeof rawStatus === 'string' ? rawStatus.toLowerCase() : '';
    if (['success', 'succeed', 'succeeded', 'completed', 'complete', 'done'].includes(normalized)) return 'succeeded';
    if (['fail', 'failed', 'error', 'cancelled', 'canceled', 'expired'].includes(normalized)) return 'failed';
    if (['queued', 'pending', 'running', 'processing', 'in_progress', 'created', 'submitted'].includes(normalized)) return 'running';
    return normalized;
}

function extractFailureReason(payload: any) {
    return payload?.fail_reason || payload?.data?.fail_reason || payload?.message || payload?.error?.message || payload?.data?.task_status_msg || payload?.status_msg;
}

function extractVideoOutputUrl(payload: any) {
    return payload?.data?.output
        || payload?.data?.outputs?.[0]
        || payload?.output
        || payload?.outputs?.[0]
        || payload?.content?.video_url
        || payload?.data?.video_url
        || payload?.data?.content?.video_url
        || payload?.video?.url
        || payload?.data?.video?.url
        || payload?.result?.video_url
        || payload?.data?.result?.video_url
        || payload?.result?.videos?.[0]?.url
        || payload?.data?.result?.videos?.[0]?.url
        || payload?.data?.task_result?.videos?.[0]?.url;
}

function unifiedVideoRequestSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
    const timeout = AbortSignal.timeout(timeoutMs);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function generateVideoWithUnifiedAsyncApi(
    prompt: string,
    model: string,
    key: UserApiKey,
    options?: {
        aspectRatio?: VideoAspectRatio;
        onProgress?: ProviderProgress;
        references?: VideoImage[];
        signal?: AbortSignal;
        pollTimeoutMs?: number;
        durationSec?: number;
        resolution?: string;
        generateAudio?: boolean;
        resumeProviderTaskId?: string;
        onProviderTaskLifecycle?: (event: ProviderTaskLifecycleEvent) => void | Promise<void>;
    },
): Promise<{ videoBlob: Blob; mimeType: string }> {
    const apiKey = requireApiKey('custom', key);
    const normalizedBaseUrl = getBaseUrl('custom', key);
    const apiBaseCandidates = getUnifiedApiBaseCandidates(normalizedBaseUrl);
    const aspectRatio = options?.aspectRatio || '16:9';
    const onProgress = options?.onProgress || (() => {});
    let lastError: Error | null = null;
    const span = startLatencySpan({ op: 'video-unified', provider: 'custom', model });

    for (const apiBase of apiBaseCandidates) {
        // 任务一旦在某个候选地址创建（或正在恢复），换下一个地址只会重复提交、重复扣费。
        let taskCommitted = Boolean(options?.resumeProviderTaskId);
        // 供应商已明确拒绝（非 404/405）：换地址只会重复请求，直接报错。
        let definitive = false;
        try {
            let taskId = options?.resumeProviderTaskId;
            if (!taskId) {
                onProgress('Submitting video generation task...');
                const createBody: Record<string, unknown> = {
                    model,
                    prompt,
                    aspect_ratio: aspectRatio,
                };

                // 画布上设置的时长、分辨率、音频必须原样到达供应商，否则计划卡按的参数与实际扣费不一致。
                if (options?.durationSec != null && options.durationSec > 0) createBody.duration = options.durationSec;
                if (options?.resolution) createBody.resolution = options.resolution;
                if (options?.generateAudio !== undefined) createBody.generate_audio = options.generateAudio;

                const references = (options?.references ?? []).filter(r => Boolean(r.href));
                if (references.length) {
                    createBody.images = references.map(r => r.href);
                    const roles = references.map(r => {
                        const tagged = r as { slotRole?: string; role?: string };
                        return tagged.slotRole || tagged.role || 'reference';
                    });
                    createBody.reference_roles = roles;
                }

                let createRes: Response;
                try {
                    createRes = await fetch(apiBase + '/v2/videos/generations', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Authorization: 'Bearer ' + apiKey,
                        },
                        body: JSON.stringify(createBody),
                        signal: unifiedVideoRequestSignal(options?.signal, 60_000),
                    });
                } catch (submitError) {
                    if (options?.signal?.aborted) throw submitError;
                    // 请求已发出却没拿到响应：上游可能已建任务并计费，禁止换地址重提。
                    taskCommitted = true;
                    throw new ProviderSubmissionUnknownError('视频任务提交结果未知：请求已发出但未收到响应，供应商可能已创建任务并计费。已禁止自动重试或切换线路，请先到供应商任务记录核对。', submitError);
                }

                if (!createRes.ok) {
                    const failure = await readErrorResponse(createRes, '统一视频接口提交失败');
                    if (createRes.status === 404 || createRes.status === 405) {
                        lastError = new Error(failure);
                        continue;
                    }
                    definitive = true;
                    throw new Error(failure);
                }
                taskCommitted = true;
                span.mark('submitted');

                let createJson: unknown;
                try {
                    createJson = await readJsonResponse<unknown>(createRes, '统一视频接口提交响应');
                } catch (parseError) {
                    throw new ProviderSubmissionUnknownError('视频任务提交结果未知：供应商响应无法解析，可能已创建任务并计费。已禁止自动重试，请先到供应商任务记录核对。', parseError);
                }
                taskId = extractTaskId(createJson);
                if (!taskId) {
                    throw new ProviderSubmissionUnknownError('视频任务提交结果未知：供应商未返回 task_id，可能已创建任务并计费。已禁止自动重试，请先到供应商任务记录核对。');
                }
            }
            await options?.onProviderTaskLifecycle?.({
                phase: 'running',
                providerTaskId: taskId,
                ...(options?.resumeProviderTaskId ? { remoteStatus: '恢复任务轮询' } : {}),
            });

            let delay = 2000;
            const pollStart = Date.now();
            let polls = 0;
            const MAX_POLL_MS = options?.pollTimeoutMs ?? 600_000; // 10 分钟超时
            while (true) {
                throwIfAborted(options?.signal);
                if (Date.now() - pollStart > MAX_POLL_MS) {
                    throw new Error(options?.pollTimeoutMs ? '视频生成超时，请稍后重试。' : '视频生成超时（已等待超过 10 分钟）');
                }
                polls += 1;
                const queued = delay <= 2000;
                onProgress(queued ? '任务已提交，正在排队...' : '正在生成视频，请稍候...', { phase: queued ? 'queue' : 'generate', polls });
                const queryRes = await fetch(`${apiBase}/v2/videos/generations/${encodeURIComponent(taskId)}`, {
                    headers: { Authorization: `Bearer ${apiKey}` },
                    signal: unifiedVideoRequestSignal(options?.signal, 30_000),
                });
                span.poll();

                if (!queryRes.ok) {
                    throw new Error(await readErrorResponse(queryRes, '统一视频接口查询失败'));
                }

                const queryJson = await readJsonResponse<any>(queryRes, '统一视频接口查询响应');
                const status = extractVideoStatus(queryJson);
                const reportedProgress = extractReportedProgress(queryJson);
                if (reportedProgress !== undefined && status !== 'succeeded') onProgress('正在生成视频，请稍候...', { phase: 'generate', polls }, reportedProgress);

                if (status === 'failed') {
                    throw new Error(`视频生成失败: ${extractFailureReason(queryJson) || 'Unknown error'}`);
                }

                if (status === 'succeeded') {
                    span.mark('generated');
                    const outputUrl = extractVideoOutputUrl(queryJson);
                    if (!outputUrl) {
                        throw new Error('视频生成完成但未返回下载链接');
                    }

                    onProgress('Downloading generated video...');
                    let videoBlob: Blob;
                    let mimeType: string;
                    try {
                        const videoRes = await fetch(outputUrl, { signal: unifiedVideoRequestSignal(options?.signal, 120_000) });
                        if (!videoRes.ok) {
                            throw new Error(('HTTP ' + videoRes.status + ' ' + videoRes.statusText).trim());
                        }
                        videoBlob = await readBodyWithProgress(videoRes, (loaded, total) => onProgress('Downloading generated video...', { phase: 'download', loaded, total }), options?.signal);
                        mimeType = videoRes.headers.get('Content-Type') || 'video/mp4';
                    } catch (downloadError) {
                        if (options?.signal?.aborted) throw downloadError;
                        const reason = downloadError instanceof Error ? downloadError.message : String(downloadError);
                        throw new ProviderDownloadError('视频已生成，但下载失败：' + reason + '。可重试下载，不会重新提交。', taskId, outputUrl, downloadError);
                    }
                    span.end();
                    return { videoBlob, mimeType };
                }

                await sleep(delay, options?.signal);
                delay = Math.min(delay * 2, 8000);
            }
        } catch (error) {
            if (options?.signal?.aborted || taskCommitted || definitive) {
                span.fail(error, options?.signal);
                throw error;
            }
            lastError = error instanceof Error ? error : new Error(String(error));
        }
    }

    const failure = lastError || new Error('当前自定义端点未暴露可用的视频统一接口。');
    span.fail(failure);
    throw failure;
}

function seedanceReferenceLabel(kind: MultimodalSlotKind, index: number): string {
    if (kind === 'image') return `图片${index + 1}`;
    if (kind === 'video') return `视频${index + 1}`;
    return `音频${index + 1}`;
}

// 火山方舟官方示例：提示词直接用 图片N / 视频N / 音频N（也可写作 @图片N）指代 content 中同类素材的先后顺序，
// 不需要额外的编号说明。这里把画布上的引用名一次性改写为该素材在本次 content 里的序号，
// 避免画布上的编号（如上游第 2 张图）与实际传参顺序错位。
// - @名称：任意画布标题都改写，结果保留 @。
// - 纯文本 图片N / 视频N / 音频N（未按 Tab 转成引用）：仅当它正是某个已传素材的画布标签时改写，结果保持纯文本；
//   自定义标题只认 @ 形式，避免误伤正文。
// 单遍扫描，改写结果不会被二次匹配；标签后紧跟数字时不匹配（图片1 不吞掉 图片12），中文正文可直接紧跟在引用后。
const SEEDANCE_ORDINAL_LABEL = /^(?:图片|视频|音频)\p{N}+$/u;

export function buildSeedancePromptText(prompt: string, slots: MultimodalSlot[]): string {
    const counts: Partial<Record<MultimodalSlotKind, number>> = {};
    const aliasToLabel = new Map<string, string>();
    for (const slot of slots) {
        const index = counts[slot.kind] || 0;
        counts[slot.kind] = index + 1;
        const alias = normalizeMentionLabel(slot.label)?.replace(/^@/, '');
        if (alias && !aliasToLabel.has(alias)) aliasToLabel.set(alias, seedanceReferenceLabel(slot.kind, index));
    }
    const text = prompt.trim();
    if (!aliasToLabel.size) return text;
    // 长名优先
    const aliases = [...aliasToLabel.keys()].sort((left, right) => right.length - left.length);
    const plainAliases = aliases.filter(alias => SEEDANCE_ORDINAL_LABEL.test(alias));
    const digit = /\p{N}/u;
    const matchAt = (candidates: string[], start: number) => candidates.find(alias => text.startsWith(alias, start) && !digit.test(text.charAt(start + alias.length)));
    let output = '';
    let cursor = 0;
    while (cursor < text.length) {
        const mentionHit = text[cursor] === '@' ? matchAt(aliases, cursor + 1) : undefined;
        if (mentionHit) {
            output += '@' + aliasToLabel.get(mentionHit);
            cursor += 1 + mentionHit.length;
            continue;
        }
        const plainHit = text[cursor] !== '@' && !digit.test(text.charAt(cursor - 1)) ? matchAt(plainAliases, cursor) : undefined;
        if (plainHit) {
            output += aliasToLabel.get(plainHit);
            cursor += plainHit.length;
            continue;
        }
        output += text[cursor];
        cursor += 1;
    }
    return output;
}

function buildSeedanceContentItems(prompt: string, slots: MultimodalSlot[], capability: CapabilityDictionary): Array<Record<string, unknown>> {
    const filteredSlots = filterMultimodalSlots(slots, capability);
    const text = buildSeedancePromptText(prompt, filteredSlots);
    const contentItems: Array<Record<string, unknown>> = text ? [{ type: 'text', text }] : [];
    for (const slot of filteredSlots) {
        const role = normalizeMultimodalRole(slot);
        if (slot.kind === 'image') {
            contentItems.push({
                type: 'image_url',
                image_url: { url: slot.href },
                role,
            });
        } else if (slot.kind === 'video') {
            contentItems.push({
                type: 'video_url',
                video_url: { url: slot.href },
                role,
            });
        } else if (slot.kind === 'audio') {
            contentItems.push({
                type: 'audio_url',
                audio_url: { url: slot.href },
                role,
            });
        }
    }
    return contentItems;
}

/** 返回模型支持的能力标签（emoji 形式） */
export function getModelCapabilityTags(model: string): string {
    const provider = inferProviderFromModel(model);
    const caps = DEFAULT_PROVIDER_MODELS[provider];
    if (!caps) return '';
    const tags: string[] = [];
    if (caps.text?.includes(model)) tags.push('💬');
    if (caps.image?.includes(model)) tags.push('🖼️');
    if (caps.video?.includes(model)) tags.push('🎬');
    return tags.join('');
}

async function requestPromptEnhanceOpenAICompatible(
    request: PromptEnhanceRequest,
    model: string,
    provider: AIProvider,
    key?: UserApiKey
): Promise<string> {
    const apiKey = requireApiKey(provider, key);
    const baseUrl = getBaseUrl(provider, key);
    const headers: Record<string, string> = provider === 'openrouter'
        ? buildOpenRouterHeaders(apiKey)
        : {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        };
    const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            model,
            temperature: STABLE_TEXT_TEMPERATURE,
            messages: [
                { role: 'system', content: inferPromptModeHint(request) },
                { role: 'user', content: request.prompt },
            ],
        }),
    });

    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`${provider} LLM 请求失败 (${response.status}): ${text || response.statusText}`);
    }

    const json = await response.json();
    recordTokenUsage({ provider, model, source: 'prompt-enhance', raw: json });
    return json?.choices?.[0]?.message?.content || '';
}

async function requestPromptEnhanceAnthropic(
    request: PromptEnhanceRequest,
    model: string,
    key?: UserApiKey
): Promise<string> {
    const apiKey = requireApiKey('anthropic', key);
    const baseUrl = getBaseUrl('anthropic', key);
    const response = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
            model,
            max_tokens: 1024,
            temperature: STABLE_TEXT_TEMPERATURE,
            system: inferPromptModeHint(request),
            messages: [{ role: 'user', content: request.prompt }],
        }),
    });

    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`Anthropic 请求失败 (${response.status}): ${text || response.statusText}`);
    }

    const json = await response.json();
    recordTokenUsage({ provider: 'anthropic', model, source: 'prompt-enhance', raw: json });
    const raw = Array.isArray(json?.content)
        ? json.content.map((item: { text?: string }) => item.text || '').join('\n')
        : '';
    return raw;
}

/**
 * 【函数】统一的提示词润色入口
 *
 * 根据模型名称自动推断 provider，路由到对应的润色实现。
 * 所有 provider 都通过 key 参数即时传入 API Key，避免依赖全局状态。
 *
 * @param request  - 润色请求（原始提示词 + 模式）
 * @param model    - 模型名称（用于推断 provider）
 * @param key      - 用户配置的 API Key（可选，从 App.tsx state 传入）
 */
export async function enhancePromptWithProvider(
    request: PromptEnhanceRequest,
    model: string,
    key?: UserApiKey
): Promise<PromptEnhanceResult> {
    const provider = resolveGenerationProvider(model, key);

    if (provider === 'google') {
        // 传入 key?.key 确保使用用户配置的 API Key，而非仅依赖全局 runtimeConfig
        return enhancePromptWithGemini(request, key?.key);
    }

    const requestRaw = () => provider === 'anthropic'
        ? requestPromptEnhanceAnthropic(request, model, key)
        : requestPromptEnhanceOpenAICompatible(request, model, provider, key);

    // 低温仍可能输出损坏的 JSON：格式失败只重试一次；HTTP/网络错误直接抛出，避免放大时延与费用。
    const firstRaw = await requestRaw();
    const result = parsePromptResult(firstRaw) ?? parsePromptResult(await requestRaw());
    return result ?? { enhancedPrompt: request.prompt, negativePrompt: '', suggestions: [], notes: firstRaw || 'No response content returned by model.' };
}

// 反推的系统指令、请求体、端点与响应解析抽到无依赖纯模块，网页与浏览器插件共用同一份。
// ESM import 会被提升，放在使用处旁便于定位抽取边界。
import {
    buildReversePromptBody,
    buildReversePromptInstruction,
    parseReversePromptResponse,
    reversePromptEndpoint,
} from '../extension/background/reverse-prompt-core.js';

/**
 * 【函数】图片反推提示词（Reverse Prompt / Describe Image）— 非流式版本
 *
 * 根据用户配置的 text model 路由到支持 vision 的 LLM，传入图片并返回描述提示词。
 * 当前支持：google、openai（及兼容接口）、anthropic、openrouter。
 */
export async function reversePromptWithProvider(
    imageHref: string,
    mimeType: string,
    model: string,
    key?: UserApiKey,
    lang: 'en' | 'zho' = 'en',
    meta?: { width?: number; height?: number },
): Promise<string> {
    const instruction = buildReversePromptInstruction(lang, meta);
    const provider = resolveGenerationProvider(model, key);

    // 统一物化非 data: 输入（blob: 与远程 URL），避免把整串 URL 当 base64 发给供应商
    if (!imageHref.startsWith('data:')) {
        const fetched = await fetchImageUrlToBase64(imageHref);
        imageHref = `data:${fetched.newImageMimeType};base64,${fetched.newImageBase64}`;
        mimeType = fetched.newImageMimeType;
    }

    if (provider === 'google') {
        const apiKey = requireApiKey(provider, key);
        const effectiveModel = model || 'gemini-2.5-flash';
        const googleBase = key?.baseUrl ? normalizeProviderBaseUrl('google', key.baseUrl) : getGeminiRestBaseUrl();
        const response = await fetch(reversePromptEndpoint('google', googleBase, effectiveModel), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify(buildReversePromptBody('google', {
                model: effectiveModel, instruction, imageDataUrl: imageHref, mimeType, temperature: STABLE_TEXT_TEMPERATURE,
            })),
        });
        if (!response.ok) {
            const text = await response.text().catch(() => '');
            throw new Error(`Google Vision 请求失败 (${response.status}): ${text || response.statusText}`);
        }
        const json = await response.json();
        recordTokenUsage({ provider, model: effectiveModel, source: 'reverse-prompt', raw: json });
        return parseReversePromptResponse('google', json);
    }

    if (provider === 'anthropic') {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const response = await fetch(reversePromptEndpoint('anthropic', baseUrl), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify(buildReversePromptBody('anthropic', {
                model: model || 'claude-sonnet-4-6', instruction, imageDataUrl: imageHref, mimeType, temperature: STABLE_TEXT_TEMPERATURE,
            })),
        });
        if (!response.ok) {
            const text = await response.text().catch(() => '');
            throw new Error(`Anthropic Vision 请求失败 (${response.status}): ${text || response.statusText}`);
        }
        const json = await response.json();
        recordTokenUsage({ provider, model: model || 'claude-sonnet-4-6', source: 'reverse-prompt', raw: json });
        return parseReversePromptResponse('anthropic', json);
    }

    if (usesAnthropicRequestFormat(key)) {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const response = await fetch(reversePromptEndpoint('anthropic', baseUrl), {
            method: 'POST',
            headers: buildProviderHeaders(apiKey, key, { anthropic: true }),
            body: JSON.stringify(buildReversePromptBody('anthropic', {
                model: mapProviderModel(model, key), instruction, imageDataUrl: imageHref, mimeType, temperature: STABLE_TEXT_TEMPERATURE,
            })),
        });
        if (!response.ok) {
            const text = await response.text().catch(() => '');
            throw new Error(`Anthropic Vision 请求失败 (${response.status}): ${text || response.statusText}`);
        }
        const json = await response.json();
        recordTokenUsage({ provider, model: mapProviderModel(model, key), source: 'reverse-prompt', raw: json });
        return parseReversePromptResponse('anthropic', json);
    }

    // OpenAI / OpenRouter / Custom / DeepSeek / Qwen / etc. (OpenAI-compatible vision)
    const apiKey = requireApiKey(provider, key);
    const baseUrl = getBaseUrl(provider, key);
    const headers: Record<string, string> = provider === 'openrouter'
        ? buildOpenRouterHeaders(apiKey)
        : buildProviderHeaders(apiKey, key);

    const response = await fetch(reversePromptEndpoint('openai', baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify(buildReversePromptBody('openai', {
            model: mapProviderModel(model || 'gpt-5.4-mini', key), instruction, imageDataUrl: imageHref, mimeType, temperature: STABLE_TEXT_TEMPERATURE,
        })),
    });
    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`${PROVIDER_LABELS[provider] || provider} Vision 请求失败 (${response.status}): ${text || response.statusText}`);
    }
    const json = await response.json();
    recordTokenUsage({ provider, model: mapProviderModel(model || 'gpt-5.4-mini', key), source: 'reverse-prompt', raw: json });
    return parseReversePromptResponse('openai', json);
}

/**
 * 【函数】图片反推提示词 — 流式版本 (SSE Streaming)
 *
 * 逐 token 回传文本到 onChunk 回调，配合 AbortSignal 支持随时取消。
 * Google 使用 streamGenerateContent，OpenAI/Anthropic 使用 SSE stream。
 * 返回完整文本（所有 chunk 拼接）。
 */
export async function reversePromptStreamWithProvider(
    imageHref: string,
    mimeType: string,
    model: string,
    key: UserApiKey | undefined,
    onChunk: (text: string) => void,
    signal?: AbortSignal,
    lang: 'en' | 'zho' = 'en',
    meta?: { width?: number; height?: number },
): Promise<string> {
    const instruction = buildReversePromptInstruction(lang, meta);
    const provider = resolveGenerationProvider(model, key);

    // 统一物化非 data: 输入（blob: 与远程 URL），避免把整串 URL 当 base64 发给供应商；物化耗时不计入供应商时延。
    if (!imageHref.startsWith('data:')) {
        const fetched = await fetchImageUrlToBase64(imageHref, signal);
        imageHref = `data:${fetched.newImageMimeType};base64,${fetched.newImageBase64}`;
        mimeType = fetched.newImageMimeType;
    }

    return trackLatency({ op: 'vision-stream', provider, model: model || 'default' }, signal, span => streamReversePrompt({
        provider, instruction, imageHref, mimeType, model, key, signal, span,
        onChunk: chunk => { span.mark('firstChunk'); onChunk(chunk); },
    }));
}

interface ReversePromptStreamRequest {
    provider: AIProvider;
    instruction: string;
    imageHref: string;
    mimeType: string;
    model: string;
    key: UserApiKey | undefined;
    signal: AbortSignal | undefined;
    span: LatencySpan;
    onChunk: (text: string) => void;
}

async function streamReversePrompt({ provider, instruction, imageHref, mimeType, model, key, signal, span, onChunk }: ReversePromptStreamRequest): Promise<string> {

    if (provider === 'google') {
        const apiKey = requireApiKey(provider, key);
        const effectiveModel = model || 'gemini-2.5-flash';
        const base64Data = imageHref.includes(',') ? imageHref.split(',')[1] : imageHref;
        const googleBase = key?.baseUrl ? normalizeProviderBaseUrl('google', key.baseUrl) : getGeminiRestBaseUrl();
        const url = `${googleBase}/models/${encodeURIComponent(effectiveModel)}:streamGenerateContent?alt=sse`;
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            signal,
            body: JSON.stringify({
                contents: [{
                    parts: [
                        { text: instruction },
                        { inlineData: { mimeType, data: base64Data } },
                    ],
                }],
                generationConfig: { temperature: STABLE_TEXT_TEMPERATURE },
            }),
        });
        span.mark('ttfb');
        if (!response.ok) {
            const text = await response.text().catch(() => '');
            throw new Error(`Google Vision 请求失败 (${response.status}): ${text || response.statusText}`);
        }
        return consumeReversePromptStream(response, 'gemini', json => json?.candidates?.[0]?.content?.parts?.[0]?.text || '', { provider, model: effectiveModel, source: REVERSE_PROMPT_STREAM_SOURCE }, signal, onChunk);
    }

    if (provider === 'anthropic') {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const base64Data = imageHref.includes(',') ? imageHref.split(',')[1] : imageHref;
        const mediaType = mimeType || 'image/png';
        const response = await fetch(`${baseUrl}/messages`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
            },
            signal,
            body: JSON.stringify({
                model: model || 'claude-sonnet-4-6',
                max_tokens: 1024,
                temperature: STABLE_TEXT_TEMPERATURE,
                stream: true,
                messages: [{
                    role: 'user',
                    content: [
                        { type: 'text', text: instruction },
                        { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Data } },
                    ],
                }],
            }),
        });
        span.mark('ttfb');
        if (!response.ok) {
            const text = await response.text().catch(() => '');
            throw new Error(`Anthropic Vision 请求失败 (${response.status}): ${text || response.statusText}`);
        }
        return consumeReversePromptStream(response, 'anthropic', json => (json?.type === 'content_block_delta' ? json.delta?.text || '' : ''), { provider, model: model || 'claude-sonnet-4-6', source: REVERSE_PROMPT_STREAM_SOURCE }, signal, onChunk);
    }

    // OpenAI / OpenRouter / Custom / DeepSeek / Qwen / etc. (OpenAI-compatible SSE)
    const apiKey = requireApiKey(provider, key);
    const baseUrl = getBaseUrl(provider, key);
    const headers: Record<string, string> = provider === 'openrouter'
        ? buildOpenRouterHeaders(apiKey)
        : buildProviderHeaders(apiKey, key);

    const imageContent = { type: 'image_url' as const, image_url: { url: imageHref } };

    const response = await fetchStreamWithUsageOptIn(`${baseUrl}/chat/completions`, { method: 'POST', headers, signal }, {
        model: mapProviderModel(model || 'gpt-5.4-mini', key),
        max_tokens: 1024,
        temperature: STABLE_TEXT_TEMPERATURE,
        stream: true,
        messages: [{
            role: 'user',
            content: [
                { type: 'text', text: instruction },
                imageContent,
            ],
        }],
    }, key?.streamUsage);
    span.mark('ttfb');
    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`${PROVIDER_LABELS[provider] || provider} Vision 请求失败 (${response.status}): ${text || response.statusText}`);
    }
    return consumeReversePromptStream(response, 'openai', json => json?.choices?.[0]?.delta?.content || '', { provider, model: mapProviderModel(model || 'gpt-5.4-mini', key), source: REVERSE_PROMPT_STREAM_SOURCE }, signal, onChunk);
}

const REVERSE_PROMPT_STREAM_SOURCE = 'reverse-prompt-stream';

/** 三家流式 chunk 里只读的文本字段；全部可选，形态不符时取到的是 undefined → ''。 */
interface StreamChunk {
    type?: string;
    delta?: { text?: string };
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    choices?: Array<{ delta?: { content?: string } }>;
}

/**
 * 流式反推的公共消费循环：统一 SSE 解析（L2）、被动累积 usage（L1）、结束时只提交一次（L3）。
 * 供应商错误事件仍抛 SseStreamError；取消/出错也会记录（已消耗的 Token 可能已计费）。
 */
async function consumeReversePromptStream(
    response: Response,
    protocol: StreamUsageProtocol,
    pick: (json: StreamChunk) => string,
    meta: { provider: string; model: string; source: string },
    signal: AbortSignal | undefined,
    onChunk: (text: string) => void,
): Promise<string> {
    const usage = createStreamUsageAccumulator(protocol);
    let full = '';
    let outcome: 'ok' | 'aborted' | 'error' = 'error';
    try {
        for await (const json of readSseJson(response)) {
            const streamError = sseErrorMessage(json);
            if (streamError) throw new SseStreamError(streamError);
            usage.feed(json);
            // 已经过 JSON.parse 的供应商对象；pick 只用可选链读取，字段缺失时返回 ''。
            const chunk = pick((json ?? {}) as StreamChunk);
            if (chunk) { full += chunk; onChunk(chunk); }
        }
        outcome = 'ok';
        return full.trim();
    } catch (error) {
        outcome = streamOutcome(error, signal);
        throw error;
    } finally {
        commitStreamUsage(meta, usage, outcome);
    }
}

/** 供应商在流中下发的错误事件；与“单行 JSON 损坏”区分，必须抛给调用方而不是静默返回半截文本。 */
class SseStreamError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SseStreamError';
    }
}

function sseErrorMessage(json: unknown): string | undefined {
    if (!json || typeof json !== 'object') return undefined;
    const record = json as { type?: unknown; error?: unknown };
    if (record.error === undefined && record.type !== 'error') return undefined;
    const error = record.error;
    if (typeof error === 'string' && error) return error;
    if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' && error.message) return error.message;
    return '供应商流式响应返回错误。';
}

/**
 * 【函数】统一的图片生成入口
 *
 * 根据模型名称路由到 Google Imagen / OpenAI DALL-E 等。
 * 当前支持：google、openai、custom。
 *
 * @param prompt - 图片描述提示词
 * @param model  - 模型名称
 * @param key    - 用户 API Key
 */
export async function generateImageWithProvider(
    prompt: string,
    model: string,
    key?: UserApiKey,
    images?: VideoImage[],
    options?: { signal?: AbortSignal; aspectRatio?: VideoAspectRatio; resolution?: string; quality?: string; webSearch?: boolean; realPersonCheck?: boolean; resumeProviderTaskId?: string; onProviderTaskLifecycle?: (event: ProviderTaskLifecycleEvent) => void | Promise<void>; onProgress?: ProviderProgress },
): Promise<{ newImageBase64: string | null; newImageMimeType: string | null; textResponse: string | null; /** 仅供溯源：远端图片原始 URL（RunningHub 等 24h 临时链接）；本地 base64 仍为内容来源。 */ remoteMediaUrl?: string }> {
    assertResolvedUpstreamModel(model);
    const provider = resolveGenerationProvider(model, key);

    // Runtime 托管的网页 Key：明文在系统 Keyring，经 Runtime 执行并读回产物。
    if (key?.runtimeManaged) {
        const productModel = model.startsWith('flovart:') ? model : (key.defaultModel || model);
        const result = await runRuntimeMediaGeneration({
            command: 'generate.image',
            args: {
                prompt,
                productModel,
                credentialId: key.runtimeManaged.credentialId,
                aspectRatio: options?.aspectRatio,
                resolution: options?.resolution || '1k',
            },
            signal: options?.signal,
        });
        const base64 = await blobToBase64(result.blob);
        return { newImageBase64: base64, newImageMimeType: result.mimeType, textResponse: null };
    }
    const refs = limitProviderImageInputs(images ?? [], provider, model, key);

    // 统一物化 blob: 等本地引用（非 data: / 非 http(s)）为 data: URL，避免直接发给远程供应商。
    // http(s) 与 data: 可直传 openrouter/generic 分支；RunningHub/OpenAI 分支有自己的物化流程。
    const materializedRefs = provider === 'runningHub'
        ? refs
        : await Promise.all(refs.map(async image => {
            if (/^data:/i.test(image.href) || /^https?:\/\//i.test(image.href)) return image;
            const fetched = await fetchImageUrlToBase64(image.href, options?.signal);
            return { ...image, href: `data:${fetched.newImageMimeType};base64,${fetched.newImageBase64}`, mimeType: fetched.newImageMimeType };
        }));

    if (provider === 'google') {
        if (isGoogleImageEditModel(model)) {
            return editImage(materializedRefs, prompt, undefined, key?.key, options?.signal, {
                model,
                aspectRatio: options?.aspectRatio === 'adaptive' ? undefined : options?.aspectRatio,
                imageSize: options?.resolution,
                webSearch: options?.webSearch,
                baseUrl: key?.baseUrl,
            });
        }
        return generateImageFromText(prompt, key?.key, options?.signal, { model, baseUrl: key?.baseUrl });
    }

    if (provider === 'runningHub') {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const modelEndpoint = assertRunningHubModelEndpoint(mapProviderModel(model, key) || key?.defaultModel || model);
        const runningHubRefs = await prepareRunningHubReferences(apiKey, materializedRefs, {
            baseUrl,
            signal: options?.signal,
            onUploadProgress: options?.onProgress
                ? (loaded, total) => options.onProgress?.('Uploading references...', { phase: 'upload', loaded, total })
                : undefined,
        });
        const { rhRunTask } = await import('./runningHubService');
        const result = await rhRunTask(apiKey, modelEndpoint, buildRunningHubStandardPayload(prompt, modelEndpoint, key, {
            references: runningHubRefs,
            aspectRatio: options?.aspectRatio,
            resolution: options?.resolution,
            userParams: {
                ...(options?.webSearch !== undefined ? { webSearch: options.webSearch } : {}), ...(options?.realPersonCheck !== undefined ? { realPersonMode: options.realPersonCheck } : {}),
                ...(options?.quality !== undefined ? { hd: options.quality === 'hd' || options.quality === 'high' } : {}),
            },
        }), {
            baseUrl,
            signal: options?.signal,
            // Persist the provider task id + honor resume so a restart mid-image-run
            // rejoins the same paid task instead of orphaning it (mirrors the video
            // path; without this an image submit leaves no taskId to resume).
            resumeTaskId: options?.resumeProviderTaskId,
            onTaskId: taskId => options?.onProviderTaskLifecycle?.({ phase: 'submitted', providerTaskId: taskId, submittedAt: Date.now() }),
            ...(options?.onProgress ? { onProgress: (status: string, attempt: number) => options.onProgress!('RunningHub ' + status + ' (' + attempt + ')', { phase: status === 'QUEUED' ? 'queue' : 'generate', polls: attempt }) } : {}),
        });
        await reportRunningHubTaskCost(result, options?.onProviderTaskLifecycle);
        const imageUrl = extractRunningHubMediaUrl(result, 'image');
        if (!imageUrl) {
            return {
                newImageBase64: null,
                newImageMimeType: null,
                textResponse: result.results?.map(item => item.text).filter(Boolean).join('\n') || 'RunningHub 未返回图片 URL。',
            };
        }
        const downloaded = await fetchImageUrlToBase64(imageUrl);
        return { ...downloaded, remoteMediaUrl: imageUrl };
    }

    if (provider === 'openrouter') {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const content: any[] = [{ type: 'text', text: prompt }];
        for (const image of materializedRefs) {
            content.push({ type: 'image_url', image_url: { url: image.href } });
        }
        const response = await fetch(`${baseUrl}/chat/completions`, {
            signal: options?.signal,
            method: 'POST',
            headers: buildOpenRouterHeaders(apiKey),
            body: JSON.stringify({
                model,
                messages: [{ role: 'user', content }],
                modalities: ['image', 'text'],
                stream: false,
            }),
        });

        if (!response.ok) {
            throw new Error(await readErrorResponse(response, 'OpenRouter 图片生成失败'));
        }

        const json = await readJsonResponse<any>(response, 'OpenRouter 图片生成响应');
        const imageUrl = json?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
        if (!imageUrl) {
            return {
                newImageBase64: null,
                newImageMimeType: null,
                textResponse: json?.choices?.[0]?.message?.content || 'OpenRouter 未返回图片结果。',
            };
        }

        return decodeDataUrlImage(imageUrl);
    }

    if (provider === 'openai' || provider === 'custom' || provider === 'openai_compatible') {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const mappedModel = mapProviderModel(model, key);
        const capability = getCapabilityDictionary(mappedModel, provider);
        const officialGptImage = provider === 'openai' && isOpenAIImageEditModel(mappedModel);
        const imageSize = getOpenAIImageSize(options?.resolution, options?.aspectRatio);

        // With reference images: use /images/edits (multipart) or chat/completions fallback
        if (materializedRefs.length > 0) {
            const formRefs = await materializeOpenAIImageReferences(materializedRefs, options?.signal);
            const formData = new FormData();
            formData.append('model', mappedModel);
            formData.append('prompt', prompt);
            if (!officialGptImage) {
                formData.append('response_format', provider === 'custom' ? 'url' : 'b64_json');
            }
            appendOpenAIImageFormParams(formData, buildOpenAIImageRequestParams(capability, {
                size: imageSize,
                quality: options?.quality || key?.extraConfig?.imageQuality,
                background: key?.extraConfig?.imageBackground,
                moderation: key?.extraConfig?.moderation,
                output_format: key?.extraConfig?.outputFormat,
                output_compression: key?.extraConfig?.outputCompression ? Number(key.extraConfig.outputCompression) : undefined,
            }));

            formRefs.forEach((image, index) => {
                const parsed = parseDataUrl(image.href, image.mimeType);
                formData.append(
                    'image',
                    createBlobFromBase64(parsed.base64, image.mimeType),
                    `reference-${index}.${image.mimeType.split('/')[1] || 'png'}`,
                );
            });

            try {
                const editsRes = await requestWithUpload(baseUrl + '/images/edits', {
                    signal: options?.signal,
                    method: 'POST',
                    headers: buildProviderHeaders(apiKey, key, { contentType: false }),
                    body: formData,
                }, options?.onProgress
                    ? (loaded, total) => options.onProgress?.('Uploading references...', { phase: 'upload', loaded, total })
                    : undefined);
                if (editsRes.ok) {
                    const json = await readJsonResponse<any>(editsRes, `${PROVIDER_LABELS[provider]} 图片编辑响应`);
                    const parsed = await parseOpenAIImageResponse(json);
                    if (parsed.newImageBase64) return parsed;
                }
                if (provider !== 'custom') {
                    throw new Error(await readErrorResponse(editsRes, `${PROVIDER_LABELS[provider]} 图片生成失败`));
                }
            } catch (err) {
                if (options?.signal?.aborted) throw err;
                if (provider !== 'custom') throw err;
            }

            // Custom fallback: chat/completions with images
            if (provider === 'custom') {
                const chatContent: any[] = [{ type: 'text', text: prompt }];
                for (const image of formRefs) {
                    chatContent.push({ type: 'image_url', image_url: { url: image.href } });
                }
                const chatResponse = await fetch(`${baseUrl}/chat/completions`, {
                    signal: options?.signal,
                    method: 'POST',
                    headers: buildProviderHeaders(apiKey, key),
                    body: JSON.stringify({
                        model: mappedModel,
                        messages: [{ role: 'user', content: chatContent }],
                        stream: false,
                    }),
                });
                if (!chatResponse.ok) {
                    throw new Error(await readErrorResponse(chatResponse, `${PROVIDER_LABELS[provider]} 图片生成失败`));
                }
                const chatJson = await readJsonResponse<any>(chatResponse, `${PROVIDER_LABELS[provider]} 图片生成响应`);
                return parseOpenAIImageResponse(chatJson);
            }

            return { newImageBase64: null, newImageMimeType: null, textResponse: null };
        }

        // Text-only: try /images/generations first
        const preferredFormat = provider === 'custom' ? 'url' : 'b64_json';
        const imageParams = buildOpenAIImageRequestParams(capability, {
            size: imageSize,
            quality: options?.quality || key?.extraConfig?.imageQuality,
            background: key?.extraConfig?.imageBackground,
            moderation: key?.extraConfig?.moderation,
            output_format: key?.extraConfig?.outputFormat,
            output_compression: key?.extraConfig?.outputCompression ? Number(key.extraConfig.outputCompression) : undefined,
        });
        try {
            const response = await fetch(`${baseUrl}/images/generations`, {
                signal: options?.signal,
                method: 'POST',
                headers: buildProviderHeaders(apiKey, key),
                body: JSON.stringify({
                    model: mappedModel,
                    prompt,
                    ...imageParams,
                    ...(!officialGptImage ? { response_format: preferredFormat } : {}),
                }),
            });

            if (response.ok) {
                const json = await readJsonResponse<any>(response, `${PROVIDER_LABELS[provider]} 图片生成响应`);
                const parsed = await parseOpenAIImageResponse(json);
                if (parsed.newImageBase64) return parsed;
            }

            if (provider !== 'custom') {
                throw new Error(await readErrorResponse(response, `${PROVIDER_LABELS[provider]} 图片生成失败`));
            }
        } catch (err) {
            if (options?.signal?.aborted) throw err;
            if (provider !== 'custom') throw err;
        }

        // Custom fallback: chat/completions text-only
        if (provider === 'custom') {
            const chatResponse = await fetch(`${baseUrl}/chat/completions`, {
                signal: options?.signal,
                method: 'POST',
                headers: buildProviderHeaders(apiKey, key),
                body: JSON.stringify({
                    model: mappedModel,
                    messages: [{ role: 'user', content: prompt }],
                    stream: false,
                }),
            });

            if (!chatResponse.ok) {
                throw new Error(await readErrorResponse(chatResponse, `${PROVIDER_LABELS[provider]} 图片生成失败`));
            }

            const chatJson = await readJsonResponse<any>(chatResponse, `${PROVIDER_LABELS[provider]} 图片生成响应`);
            return parseOpenAIImageResponse(chatJson);
        }

        return { newImageBase64: null, newImageMimeType: null, textResponse: null };
    }

    // Generic chat/completions path for all other providers (anthropic, qwen, deepseek, siliconflow, volcengine, etc.)
    const apiKey = requireApiKey(provider, key);
    const baseUrl = getBaseUrl(provider, key);
    const mappedModel = mapProviderModel(model, key);
    const content: any[] = [{ type: 'text', text: prompt }];
    for (const image of materializedRefs) {
        content.push({ type: 'image_url', image_url: { url: image.href } });
    }

    const response = await fetch(`${baseUrl}/chat/completions`, {
        signal: options?.signal,
        method: 'POST',
        headers: buildProviderHeaders(apiKey, key),
        body: JSON.stringify({
            model: mappedModel,
            messages: [{ role: 'user', content }],
            stream: false,
        }),
    });

    if (!response.ok) {
        throw new Error(await readErrorResponse(response, `${PROVIDER_LABELS[provider] || provider} 图片生成失败`));
    }

    const json = await readJsonResponse<any>(response, `${PROVIDER_LABELS[provider] || provider} 图片生成响应`);
    return parseOpenAIImageResponse(json);
}

export async function editImageWithProvider(
    images: ImageInput[],
    prompt: string,
    model: string,
    key?: UserApiKey,
    options?: { mask?: ImageInput; onUploadProgress?: (loaded: number, total?: number) => void }
): Promise<{ newImageBase64: string | null; newImageMimeType: string | null; textResponse: string | null }> {
    assertResolvedUpstreamModel(model);
    const provider = resolveGenerationProvider(model, key);
    const inputImages = limitProviderImageInputs(images, provider, model, key);

    if (provider === 'google') {
        if (!supportsReferenceImageEditing(model)) {
            throw new Error('当前 Google 图片模型只支持纯文本生图，请切换到 Gemini 图像编辑模型。');
        }
        return editImage(inputImages, prompt, options?.mask, key?.key, undefined, { model, baseUrl: key?.baseUrl });
    }

    if (provider === 'openrouter') {
        if (options?.mask) {
            throw new Error('OpenRouter 当前不支持遮罩局部重绘。请切换到 Google Gemini 或 OpenAI GPT Image 模型。');
        }

        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const content = [
            { type: 'text', text: prompt },
            ...inputImages.map((image) => ({
                type: 'image_url',
                image_url: { url: image.href },
            })),
        ];

        const response = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers: buildOpenRouterHeaders(apiKey),
            body: JSON.stringify({
                model,
                messages: [{ role: 'user', content }],
                modalities: ['image', 'text'],
                stream: false,
            }),
        });

        if (!response.ok) {
            throw new Error(await readErrorResponse(response, 'OpenRouter 参考图生成失败'));
        }

        const json = await readJsonResponse<any>(response, 'OpenRouter 参考图生成响应');
        const imageUrl = json?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
        if (!imageUrl) {
            return {
                newImageBase64: null,
                newImageMimeType: null,
                textResponse: json?.choices?.[0]?.message?.content || 'OpenRouter 未返回图片结果。',
            };
        }

        return decodeDataUrlImage(imageUrl);
    }

    if (provider === 'openai' || provider === 'custom' || provider === 'openai_compatible') {
        // custom/openai_compatible provider 跳过模型名检测——聚合端点的模型名不一定匹配 OpenAI 命名规则
        if (provider === 'openai') {
            if (!supportsReferenceImageEditing(model)) {
                throw new Error('当前 OpenAI 图片模型不支持参考图编辑。请切换到 GPT Image 模型。');
            }
            if (options?.mask && !supportsMaskImageEditing(model)) {
                throw new Error('当前模型不支持遮罩局部重绘。请切换到支持编辑的 GPT Image 或 Gemini 模型。');
            }
        }

        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const mappedModel = mapProviderModel(model, key);
        const capability = getCapabilityDictionary(mappedModel, provider);
        const officialGptImage = provider === 'openai' && isOpenAIImageEditModel(mappedModel);
        const formData = new FormData();
        formData.append('model', mappedModel);
        formData.append('prompt', prompt);
        if (!officialGptImage) {
            formData.append('response_format', provider === 'custom' || provider === 'openai_compatible' ? 'url' : 'b64_json');
        }
        appendOpenAIImageFormParams(formData, buildOpenAIImageRequestParams(capability, {
            size: '1024x1024',
            quality: key?.extraConfig?.imageQuality,
            background: key?.extraConfig?.imageBackground,
            moderation: key?.extraConfig?.moderation,
            output_format: key?.extraConfig?.outputFormat,
            output_compression: key?.extraConfig?.outputCompression ? Number(key.extraConfig.outputCompression) : undefined,
        }));

        inputImages.forEach((image, index) => {
            const parsed = parseDataUrl(image.href, image.mimeType);
            formData.append(
                'image',
                createBlobFromBase64(parsed.base64, image.mimeType),
                `reference-${index}.${image.mimeType.split('/')[1] || 'png'}`,
            );
        });

        if (options?.mask) {
            const parsedMask = parseDataUrl(options.mask.href, options.mask.mimeType);
            formData.append(
                'mask',
                createBlobFromBase64(parsedMask.base64, options.mask.mimeType),
                `mask.${options.mask.mimeType.split('/')[1] || 'png'}`,
            );
        }

        // 尝试 /images/edits 标准端点
        try {
            const response = await requestWithUpload(baseUrl + '/images/edits', {
                method: 'POST',
                headers: buildProviderHeaders(apiKey, key, { contentType: false }),
                body: formData,
            }, options?.onUploadProgress);

            if (response.ok) {
                const json = await readJsonResponse<any>(response, `${PROVIDER_LABELS[provider]} 图片编辑响应`);
                const parsed = await parseOpenAIImageResponse(json);
                if (parsed.newImageBase64) return parsed;
            }

            if (provider !== 'custom' && provider !== 'openai_compatible') {
                throw new Error(await readErrorResponse(response, `${PROVIDER_LABELS[provider]} 图片编辑失败`));
            }
        } catch (err) {
            if (provider !== 'custom' && provider !== 'openai_compatible') throw err;
        }

        // Custom fallback: 通过 chat/completions 进行图片编辑
        if (provider === 'custom' || provider === 'openai_compatible') {
            const content: any[] = [{ type: 'text', text: prompt }];
            for (const image of inputImages) {
                content.push({ type: 'image_url', image_url: { url: image.href } });
            }
            if (options?.mask) {
                content.push({ type: 'image_url', image_url: { url: options.mask.href } });
            }

            const chatResponse = await fetch(`${baseUrl}/chat/completions`, {
                method: 'POST',
                headers: buildProviderHeaders(apiKey, key),
                body: JSON.stringify({
                    model: mappedModel,
                    messages: [{ role: 'user', content }],
                    stream: false,
                }),
            });

            if (!chatResponse.ok) {
                throw new Error(await readErrorResponse(chatResponse, `${PROVIDER_LABELS[provider]} 图片编辑失败`));
            }

            const chatJson = await readJsonResponse<any>(chatResponse, `${PROVIDER_LABELS[provider]} 图片编辑响应`);
            return parseOpenAIImageResponse(chatJson);
        }

        return {
            newImageBase64: null,
            newImageMimeType: null,
            textResponse: '图片编辑请求成功，但未返回图片结果。',
        };
    }

    throw new Error(`当前模型 ${model} 暂不支持参考图编辑。`);
}

export interface SeedanceVideoTaskHandle {
    providerId: 'volcengine';
    modelId: string;
    taskId: string;
    baseUrl: string;
    createdAt: number;
    metadata?: Record<string, unknown>;
}

export type SeedanceVideoPollResult =
    | { status: 'running'; remoteStatus?: string; raw?: unknown }
    | { status: 'succeeded'; videoUrl: string; raw?: unknown }
    | { status: 'failed'; error: string; remoteStatus?: string; raw?: unknown };

export class SeedanceSubmissionUnknownError extends Error {
    readonly code = 'SEEDANCE_SUBMISSION_UNKNOWN';
    constructor(cause?: unknown) {
        super('Seedance 提交结果未知：供应商可能已经创建并计费。已禁止自动重试或切换线路，请先到任务记录核对。', { cause });
        this.name = 'SeedanceSubmissionUnknownError';
    }
}

/** 提交请求已发出但结果未知（无响应、响应无法解析或缺 task_id）。禁止自动重试或切换线路。 */
export class ProviderSubmissionUnknownError extends Error {
    readonly code = 'PROVIDER_SUBMISSION_UNKNOWN';
    constructor(message: string, cause?: unknown) {
        super(message, { cause });
        this.name = 'ProviderSubmissionUnknownError';
    }
}

/** 供应商已生成完成，但下载结果失败。携带任务 ID，重试时只重新查询并下载，不重新提交。 */
export class ProviderDownloadError extends Error {
    readonly code = 'PROVIDER_DOWNLOAD_FAILED';
    readonly providerTaskId: string;
    readonly outputUrl: string;
    constructor(message: string, providerTaskId: string, outputUrl: string, cause?: unknown) {
        super(message, { cause });
        this.name = 'ProviderDownloadError';
        this.providerTaskId = providerTaskId;
        this.outputUrl = outputUrl;
    }
}

export async function submitSeedanceVideoTask(
    prompt: string,
    model: string,
    key?: UserApiKey,
    options?: {
        aspectRatio?: VideoAspectRatio;
        slots?: MultimodalSlot[];
        references?: VideoImage[];
        durationSec?: number;
        resolution?: string;
        frames?: number;
        seed?: number;
        cameraFixed?: boolean;
        watermark?: boolean;
        returnLastFrame?: boolean;
        generateAudio?: boolean;
        serviceTier?: string;
        safetyIdentifier?: string;
        generationSubmode?: ProductModelMode;
        signal?: AbortSignal;
        onProviderTaskLifecycle?: (event: ProviderTaskLifecycleEvent) => void | Promise<void>;
    },
): Promise<SeedanceVideoTaskHandle> {
    throwIfAborted(options?.signal);
    const apiKey = requireApiKey('volcengine', key);
    const baseUrl = getBaseUrl('volcengine', key);
    const mappedModel = normalizeSeedanceModel(mapProviderModel(model || DEFAULT_SEEDANCE_MODEL, key));
    const capability = getCapabilityDictionary(mappedModel, 'volcengine');
    const rawSlots = options?.slots?.length ? options.slots : multimodalSlotsFromLegacyReferences(options?.references ?? []);
    const slots = adaptVideoSlotsForMode(rawSlots, options?.generationSubmode, 'volcengine');
    validateSeedanceSlots(slots, capability);
    const resolvedSlots = await resolveSeedanceSlotUrls(slots);
    throwIfAborted(options?.signal);

    const createBody: Record<string, unknown> = {
        model: mappedModel,
        content: buildSeedanceContentItems(prompt, resolvedSlots, capability),
        ...withSupportedParams(capability, {
            ratio: normalizeSeedanceRatio(options?.aspectRatio || '16:9'),
            duration: normalizeSeedanceDuration(options?.durationSec),
            resolution: normalizeSeedanceResolution(options?.resolution, mappedModel),
            frames: options?.frames,
            seed: options?.seed,
            camera_fixed: options?.cameraFixed,
            watermark: options?.watermark,
            return_last_frame: options?.returnLastFrame,
            generate_audio: options?.generateAudio,
            service_tier: options?.serviceTier,
            safety_identifier: options?.safetyIdentifier,
        }),
    };

    let createRes: Response;
    try {
        createRes = await fetch(`${baseUrl}/contents/generations/tasks`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            signal: options?.signal,
            body: JSON.stringify(createBody),
        });
    } catch (error) {
        throw new SeedanceSubmissionUnknownError(error);
    }
    if (!createRes.ok) {
        throw new Error(await readErrorResponse(createRes, 'Seedance 视频生成请求失败'));
    }
    const createJson = await readJsonResponse<any>(createRes, 'Seedance 视频生成创建响应');
    const taskId = extractSeedanceQueryTaskId(createJson);
    const upstreamTaskId = extractSeedanceUpstreamTaskId(createJson);
    if (!taskId) throw new Error('Seedance 视频生成未返回任务 id');

    return {
        providerId: 'volcengine',
        modelId: mappedModel,
        taskId: String(taskId),
        baseUrl,
        createdAt: Date.now(),
        metadata: {
            rawSubmission: createJson,
            upstreamTaskId: upstreamTaskId ? String(upstreamTaskId) : undefined,
        },
    };
}

export async function pollSeedanceVideoTask(
    handle: SeedanceVideoTaskHandle,
    key?: UserApiKey,
    options?: { signal?: AbortSignal },
): Promise<SeedanceVideoPollResult> {
    throwIfAborted(options?.signal);
    const apiKey = requireApiKey('volcengine', key);
    const baseUrl = handle.baseUrl || getBaseUrl('volcengine', key);
    const queryRes = await fetch(`${baseUrl}/contents/generations/tasks/${encodeURIComponent(handle.taskId)}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: options?.signal,
    });
    if (!queryRes.ok) {
        throw new Error(await readErrorResponse(queryRes, 'Seedance 任务查询失败'));
    }
    const queryJson = await readJsonResponse<any>(queryRes, 'Seedance 任务查询响应');
    const status = extractVideoStatus(queryJson);

    if (status === 'failed') {
        return {
            status: 'failed',
            error: extractFailureReason(queryJson) || 'Unknown error',
            remoteStatus: status,
            raw: queryJson,
        };
    }

    if (status === 'succeeded') {
        const videoUrl = extractVideoOutputUrl(queryJson);
        if (!videoUrl) {
            return {
                status: 'failed',
                error: 'Seedance 视频生成完成但未返回下载链接',
                remoteStatus: status,
                raw: queryJson,
            };
        }
        return { status: 'succeeded', videoUrl, raw: queryJson };
    }

    return { status: 'running', remoteStatus: status || undefined, raw: queryJson };
}

export async function downloadSeedanceVideoResult(videoUrl: string, options?: { signal?: AbortSignal; onProgress?: (loaded: number, total?: number) => void }): Promise<{ videoBlob: Blob; mimeType: string }> {
    throwIfAborted(options?.signal);
    const response = await fetch(videoUrl, { signal: options?.signal });
    if (!response.ok) {
        throw new Error(`视频下载失败: ${response.statusText}`);
    }
    const blob = await readBodyWithProgress(response, options?.onProgress, options?.signal);
    const mimeType = response.headers.get('Content-Type') || 'video/mp4';
    return { videoBlob: blob, mimeType };
}

/**
 * 区分官方 Ark 与第三方 OpenAI-compatible 网关：
 * - Ark 官方：baseUrl 含 `ark.*.volces.com` 或路径含 `/api/v3`，惯例 DELETE `/contents/generations/tasks/{id}`
 * - 网关（如 Scnet）：路径含 `/api/llm/v1`，惯例 POST `/tasks/{id}/cancel`
 * - 其他：fallback 到 Ark 风格（保留向后兼容）。
 */
function detectSeedanceCancelRoute(baseUrl: string): 'ark' | 'gateway' {
    let url: URL;
    try {
        url = new URL(baseUrl);
    } catch {
        return 'ark';
    }
    const pathname = url.pathname.toLowerCase();
    if (pathname.includes('/api/llm/v1') || pathname.includes('/v1/tasks')) return 'gateway';
    const hostname = url.hostname.toLowerCase();
    if (hostname === 'volces.com' || hostname.endsWith('.volces.com') || pathname.includes('/api/v3')) return 'ark';
    return 'ark';
}

export type SeedanceVideoCancelResult = {
    canceled: boolean;
    reason: 'ok' | 'not_queued' | 'not_cancellable' | 'unsupported' | 'network_error';
    upstreamStillRunning?: boolean;
    message?: string;
    raw?: unknown;
};

/**
 * 取消 Seedance 上游任务。仅对 queued 阶段的成功取消返回 `canceled: true`。
 * 上游已开始 processing、或上游不支持取消时返回 `canceled:false, upstreamStillRunning:true`，
 * 让前端走“放弃等待”的退路（仅本地 abortSignal 不再轮询上游）。
 */
export async function cancelSeedanceVideoTask(
    handle: SeedanceVideoTaskHandle,
    key?: UserApiKey,
    options?: { signal?: AbortSignal; reason?: string },
): Promise<SeedanceVideoCancelResult> {
    throwIfAborted(options?.signal);
    const apiKey = requireApiKey('volcengine', key);
    const baseUrl = (handle.baseUrl || getBaseUrl('volcengine', key)).replace(/\/$/, '');
    const route = detectSeedanceCancelRoute(baseUrl);
    const taskId = encodeURIComponent(handle.taskId);

    let res: Response;
    try {
        if (route === 'ark') {
            // 官方 Ark：DELETE /contents/generations/tasks/{id}。409=不可取消；200/204=已取消。
            res = await fetch(`${baseUrl}/contents/generations/tasks/${taskId}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${apiKey}` },
                signal: options?.signal,
            });
        } else {
            // 网关风格：POST /tasks/{id}/cancel；body 可携带 reason。
            res = await fetch(`${baseUrl}/tasks/${taskId}/cancel`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
                body: JSON.stringify({ reason: options?.reason || 'user_abort' }),
                signal: options?.signal,
            });
        }
    } catch (error) {
        return {
            canceled: false,
            reason: 'network_error',
            upstreamStillRunning: true,
            message: error instanceof Error ? error.message : '网络错误，无法确认取消结果',
        };
    }

    if (res.status === 405 || res.status === 404) {
        // 网关/官方未实现取消端点
        return {
            canceled: false,
            reason: 'unsupported',
            upstreamStillRunning: true,
            message: '当前 Seedance 渠道不支持取消，请等待完成或放弃等待',
        };
    }

    let raw: any = undefined;
    try {
        raw = await res.json();
    } catch {
        // 204 No Content 等成功无 body 的情况
    }

    if (res.ok) {
        // Scnet 风格可能返回 { code: 0 } 或 { success: true }; Ark 200 返回 { cancelled: true }
        // 兼容两种解析：cancelled=true / code===0 / success===true 视为成功
        const okFlag =
            raw?.cancelled === true
            || raw?.data?.cancelled === true
            || raw?.code === 0
            || raw?.success === true
            || (route === 'ark' && (res.status === 200 || res.status === 204) && raw == null);
        return {
            canceled: Boolean(okFlag),
            reason: okFlag ? 'ok' : 'not_cancellable',
            upstreamStillRunning: !okFlag,
            message: okFlag ? undefined : (raw?.message || raw?.msg || '上游响应未确认取消'),
            raw,
        };
    }

    if (res.status === 409 || res.status === 400) {
        // Ark: 409 task_not_cancellable (已 processing)；网关: 400 已开始
        return {
            canceled: false,
            reason: 'not_cancellable',
            upstreamStillRunning: true,
            message: raw?.message || raw?.msg || '任务已开始执行，上游无法取消',
            raw,
        };
    }

    return {
        canceled: false,
        reason: 'not_cancellable',
        upstreamStillRunning: true,
        message: raw?.message || raw?.msg || `上游返回 ${res.status}`,
        raw,
    };
}

export type SeedanceVideoReconcileResult = {
    status: 'succeeded' | 'failed' | 'cancelled' | 'expired' | 'unknown';
    amount?: number;
    currency?: string;
    totalTokens?: number;
    reason?: string;
    raw?: unknown;
};

function parseSeedanceVideoUsage(raw: any, fallbackStatus: SeedanceVideoReconcileResult['status'] = 'unknown'): SeedanceVideoReconcileResult {
    const remoteStatus = String(raw?.status || raw?.data?.status || raw?.data?.task_status || raw?.task?.status || raw?.state || '').toLowerCase();
    let status: SeedanceVideoReconcileResult['status'] = fallbackStatus;
    if (['succeeded', 'succeed', 'success', 'completed', 'complete', 'done'].includes(remoteStatus)) status = 'succeeded';
    else if (['cancelled', 'canceled'].includes(remoteStatus)) status = 'cancelled';
    else if (['failed', 'fail', 'error'].includes(remoteStatus)) status = 'failed';
    else if (['expired', 'timeout'].includes(remoteStatus)) status = 'expired';
    const billingRaw = raw?.data?.billing || raw?.data?.usage?.billing || raw?.billing || raw?.usage?.billing;
    const amount = typeof billingRaw?.amount === 'number' ? billingRaw.amount : undefined;
    const currency = typeof billingRaw?.currency === 'string' ? billingRaw.currency : raw?.data?.currency || raw?.currency;
    const totalTokens = typeof raw?.usage?.total_tokens === 'number' ? raw.usage.total_tokens
        : typeof raw?.data?.usage?.total_tokens === 'number' ? raw.data.usage.total_tokens
        : typeof raw?.usage?.token_usage?.total_tokens === 'number' ? raw.usage.token_usage.total_tokens
        : undefined;
    return { status, amount, currency, totalTokens, raw };
}

/**
 * 查询上游任务的真实账单/token 使用量。复用 GET 任务查询接口；不修改 handle。
 *
 * - 网关（Scnet/Lemondata）常见字段：`data.billing.amount` / `data.usage.billing.amount` + `currency`
 * - Volcengine Ark 官方常见字段：`usage.total_tokens`（仅 token，无 billing 金额）
 *
 * 调用方拿到返回值后：
 *   - amount 存在 → actualCost = amount，billableState = 'actual'
 *   - 仅 totalTokens → actualTokens = totalTokens，billableState 保持 'unknown'
 *   - status === 'unknown' → 不变更 usageRecord
 */
export async function reconcileSeedanceVideoUsage(
    handle: SeedanceVideoTaskHandle,
    key?: UserApiKey,
    options?: { signal?: AbortSignal },
): Promise<SeedanceVideoReconcileResult> {
    throwIfAborted(options?.signal);
    const apiKey = requireApiKey('volcengine', key);
    const baseUrl = (handle.baseUrl || getBaseUrl('volcengine', key)).replace(/\/$/, '');
    const taskId = encodeURIComponent(handle.taskId);

    let res: Response;
    try {
        res = await fetch(`${baseUrl}/contents/generations/tasks/${taskId}`, {
            headers: { Authorization: `Bearer ${apiKey}` },
            signal: options?.signal,
        });
    } catch (error) {
        return { status: 'unknown', reason: error instanceof Error ? error.message : '网络错误' };
    }
    if (!res.ok) {
        return { status: 'unknown', reason: `上游返回 ${res.status}` };
    }
    let raw: any;
    try {
        raw = await res.json();
    } catch {
        return { status: 'unknown', reason: '响应不是合法 JSON' };
    }

    return parseSeedanceVideoUsage(raw);
}

/**
 * 【函数】统一的视频生成入口
 *
 * 根据模型名称路由到 Google Veo / MiniMax video-01 等。
 * 当前支持：google、minimax、custom（OpenAI-compatible /videos）。
 *
 * @param prompt  - 视频描述提示词
 * @param model   - 模型名称（如 veo-3.1-generate-preview, video-01）
 * @param key     - 用户 API Key
 * @param options - 可选参数：aspectRatio、onProgress、image（首帧图）
 */
export async function generateVideoWithProvider(
    prompt: string,
    model: string,
    key?: UserApiKey,
    options?: {
        aspectRatio?: VideoAspectRatio;
        onProgress?: ProviderProgress;
        references?: VideoImage[];
        slots?: MultimodalSlot[];
        durationSec?: number;
        resolution?: string;
        frames?: number;
        seed?: number;
        cameraFixed?: boolean;
        watermark?: boolean;
        returnLastFrame?: boolean; realPersonCheck?: boolean;
       generateAudio?: boolean;
       serviceTier?: string;
       safetyIdentifier?: string;
       generationSubmode?: ProductModelMode;
        resumeProviderTaskId?: string;
       pollTimeoutMs?: number;
       signal?: AbortSignal;
        onProviderTaskLifecycle?: (event: ProviderTaskLifecycleEvent) => void | Promise<void>;
    },
): Promise<{ videoBlob: Blob; mimeType: string; /** 仅供溯源：远端视频原始 URL（RunningHub 等 24h 临时链接）；videoBlob 仍为内容来源。 */ remoteMediaUrl?: string }> {
    assertResolvedUpstreamModel(model);
    const provider = resolveGenerationProvider(model, key);

    // Runtime 托管的网页 Key：明文在系统 Keyring，经 Runtime 执行并读回产物 Blob。
    if (key?.runtimeManaged) {
        const productModel = model.startsWith('flovart:') ? model : (key.defaultModel || model);
        const result = await runRuntimeMediaGeneration({
            command: 'generate.video',
            args: buildRuntimeVideoArgs({ prompt, productModel, credentialId: key.runtimeManaged.credentialId, options }),
            onProgress: options?.onProgress,
            signal: options?.signal,
        });
        return { videoBlob: result.blob, mimeType: result.mimeType };
    }
    const onProgress = options?.onProgress || (() => {});
    const aspectRatio = options?.aspectRatio || '16:9';
    const runningHubEndpoint = provider === 'runningHub'
        ? assertRunningHubModelEndpoint(mapProviderModel(model, key) || key?.defaultModel || model)
        : undefined;
    const legacyReferences = options?.references ?? [];
    const hasExplicitSlots = !!options?.slots?.length;
    const rawSlots = hasExplicitSlots ? options.slots! : multimodalSlotsFromLegacyReferences(legacyReferences);
    const multimodalSlots = adaptVideoSlotsForMode(rawSlots, options?.generationSubmode, provider, runningHubEndpoint);
    const references: VideoImage[] = multimodalSlots.filter(slot => slot.kind === 'image').map(slot => ({
        href: slot.href,
        mimeType: slot.mimeType,
        slotRole: String(slot.role || 'unassigned'),
        label: slot.label,
    }));
    const firstImageSlot = multimodalSlots.find(slot => slot.kind === 'image' && slot.role === 'first_frame')
        || multimodalSlots.find(slot => slot.kind === 'image');
    const usesFirstFrame = !options?.generationSubmode || options.generationSubmode === 'image-to-video' || options.generationSubmode === 'first-last-frame';
    const rawFirstFrame = usesFirstFrame
        ? references.find(r => r.slotRole === 'first_frame')
            || references[0]
            || (firstImageSlot ? { href: firstImageSlot.href, mimeType: firstImageSlot.mimeType, slotRole: String(firstImageSlot.role || 'unassigned') } : undefined)
        : undefined;
    // 物化 blob: 引用为 data: URL — MiniMax/Keling/xAI 直传分支无法访问本地 blob:
    const firstFrame = rawFirstFrame && /^blob:/i.test(rawFirstFrame.href)
        ? { ...rawFirstFrame, href: await blobToDataUrl(rawFirstFrame.href) }
        : rawFirstFrame;
    throwIfAborted(options?.signal);

    if (provider === 'runningHub') {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const modelEndpoint = runningHubEndpoint!;
        const allImageRefs = references;
        const uploadOptions = {
            baseUrl,
            signal: options?.signal,
            onUploadProgress: options?.onProgress
                ? (loaded: number, total?: number) => onProgress('Uploading references...', { phase: 'upload', loaded, total })
                : undefined,
        };
        const runningHubRefs = await prepareRunningHubReferences(apiKey, allImageRefs, uploadOptions);
        const runningHubSlots = await prepareRunningHubSlots(apiKey, hasExplicitSlots ? multimodalSlots : [], uploadOptions);
        const { rhRunTask } = await import('./runningHubService');
        onProgress(options?.resumeProviderTaskId ? '恢复 RunningHub 视频任务轮询...' : 'Submitting RunningHub video task...');
        const result = await rhRunTask(apiKey, modelEndpoint, buildRunningHubStandardPayload(prompt, modelEndpoint, key, {
            aspectRatio,
            durationSec: options?.durationSec,
            resolution: options?.resolution,
            references: runningHubRefs,
            slots: runningHubSlots,
            userParams: {
                ...(options?.generateAudio !== undefined ? { generateAudio: options.generateAudio } : {}),
                ...(options?.seed !== undefined ? { seed: options.seed } : {}),
                ...(options?.returnLastFrame !== undefined ? { returnLastFrame: options.returnLastFrame } : {}), ...(options?.realPersonCheck !== undefined ? { realPersonMode: options.realPersonCheck } : {}),
            },
        }), {
            baseUrl,
            signal: options?.signal,
            resumeTaskId: options?.resumeProviderTaskId,
            onTaskId: taskId => options?.onProviderTaskLifecycle?.({ phase: 'submitted', providerTaskId: taskId, submittedAt: Date.now() }),
            onProgress: (status, attempt) => onProgress('RunningHub ' + status + ' (' + attempt + ')', { phase: status === 'QUEUED' ? 'queue' : 'generate', polls: attempt }),
        });
        await reportRunningHubTaskCost(result, options?.onProviderTaskLifecycle);
        const videoUrl = extractRunningHubMediaUrl(result, 'video');
        if (!videoUrl) {
            throw new Error(result.results?.map(item => item.text).filter(Boolean).join('\n') || 'RunningHub 视频任务完成但未返回视频 URL。');
        }
        onProgress('Downloading generated video...');
        const downloaded = await downloadSeedanceVideoResult(videoUrl, { signal: options?.signal, onProgress: (loaded, total) => onProgress('Downloading generated video...', { phase: 'download', loaded, total }) });
        return { ...downloaded, remoteMediaUrl: videoUrl };
    }

    if (provider === 'google') {
        const lastFrameSlot = options?.generationSubmode === 'first-last-frame'
            ? multimodalSlots.find(slot => slot.kind === 'image' && slot.role === 'last_frame')
            : undefined;
        const referenceImages = options?.generationSubmode === 'reference-to-video'
            ? multimodalSlots.filter(slot => slot.kind === 'image' && slot.role !== 'first_frame' && slot.role !== 'last_frame').slice(0, 3)
            : [];
        return generateVideo(prompt, aspectRatio === '9:16' ? '9:16' : '16:9', onProgress, firstFrame, key?.key, {
            model,
            pollTimeoutMs: options?.pollTimeoutMs,
            durationSec: options?.durationSec,
            resolution: options?.resolution,
            generateAudio: options?.generateAudio,
            signal: options?.signal,
            lastFrame: lastFrameSlot ? { href: lastFrameSlot.href, mimeType: lastFrameSlot.mimeType } : undefined,
            referenceImages: referenceImages.map(reference => ({ href: reference.href, mimeType: reference.mimeType })),
            baseUrl: key?.baseUrl,
        });
    }

    if (provider === 'minimax') {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);

        // Step 1: Submit video generation task
        onProgress('Submitting video generation task...');
        const createBody: Record<string, unknown> = { model, prompt };
        if (firstFrame) {
            createBody.first_frame_image = firstFrame.href;
        }

        const createRes = await fetch(`${baseUrl}/video_generation`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify(createBody),
            signal: options?.signal,
        });

        if (!createRes.ok) {
            throw new Error(await readErrorResponse(createRes, 'MiniMax 视频生成请求失败'));
        }

        const createJson = await readJsonResponse<any>(createRes, 'MiniMax 视频生成创建响应');
        const taskId = createJson?.task_id;
        if (!taskId) {
            throw new Error('MiniMax 视频生成未返回 task_id');
        }

        // Step 2: Poll for completion
        const progressMessages = ['Rendering frames...', 'Compositing video...', 'Applying final touches...', 'Almost there...'];
        let messageIndex = 0;
        onProgress('Generation started, this may take a few minutes.');

        let fileId: string | undefined;
        const miniMaxPollStart = Date.now();
        let miniMaxPolls = 0;
        let miniMaxPhase: GenerationTransfer['phase'] = 'queue';
        while (true) {
            if (Date.now() - miniMaxPollStart > (options?.pollTimeoutMs ?? 600_000)) {
                throw new Error('MiniMax 视频生成超时（已等待超过 10 分钟）');
            }
            onProgress(progressMessages[messageIndex % progressMessages.length], { phase: miniMaxPhase, polls: miniMaxPolls });
            messageIndex++;
            await sleep(10000, options?.signal);

            const queryRes = await fetch(`${baseUrl}/query/video_generation?task_id=${encodeURIComponent(taskId)}`, {
                headers: { Authorization: `Bearer ${apiKey}` },
                signal: options?.signal,
            });
            if (!queryRes.ok) {
                throw new Error(await readErrorResponse(queryRes, 'MiniMax 任务查询失败'));
            }
            const queryJson = await readJsonResponse<any>(queryRes, 'MiniMax 任务查询响应');
            const status = queryJson?.status;
            miniMaxPolls += 1;
            // MiniMax 状态：Preparing / Queueing 仍在排队，Processing 才是生成中。
            miniMaxPhase = status === 'Preparing' || status === 'Queueing' ? 'queue' : 'generate';
            const miniMaxProgress = extractReportedProgress(queryJson);
            if (miniMaxProgress !== undefined) onProgress(progressMessages[messageIndex % progressMessages.length], { phase: miniMaxPhase, polls: miniMaxPolls }, miniMaxProgress);

            if (status === 'Fail' || status === 'fail') {
                throw new Error(`MiniMax 视频生成失败: ${queryJson?.status_msg || 'Unknown error'}`);
            }
            if (status === 'Success' || status === 'success') {
                fileId = queryJson?.file_id;
                break;
            }
            // Otherwise still processing, continue polling
        }

        if (!fileId) {
            throw new Error('MiniMax 视频生成完成但未返回 file_id');
        }

        // Step 3: Download via file retrieve endpoint
        onProgress('Downloading generated video...');
        const fileRes = await fetch(`${baseUrl}/files/retrieve?file_id=${encodeURIComponent(fileId)}`, {
            headers: { Authorization: `Bearer ${apiKey}` },
            signal: options?.signal,
        });
        if (!fileRes.ok) {
            throw new Error(await readErrorResponse(fileRes, 'MiniMax 文件下载失败'));
        }
        const fileJson = await readJsonResponse<any>(fileRes, 'MiniMax 文件下载响应');
        const downloadUrl = fileJson?.file?.download_url;
        if (!downloadUrl) {
            throw new Error('MiniMax 未返回视频下载链接');
        }

        const videoRes = await fetch(downloadUrl, { signal: options?.signal });
        if (!videoRes.ok) {
            throw new Error(`视频下载失败: ${videoRes.statusText}`);
        }
        const videoBlob = await readBodyWithProgress(videoRes, (loaded, total) => onProgress('Downloading generated video...', { phase: 'download', loaded, total }), options?.signal);
        const mimeType = videoRes.headers.get('Content-Type') || 'video/mp4';
        return { videoBlob, mimeType };
    }

    if (provider === 'keling') {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);

        // Kling AI video generation
        onProgress('Submitting video generation task...');
        const createBody: Record<string, unknown> = {
            model_name: model || 'kling-v1',
            prompt,
            cfg_scale: 0.5,
            mode: options?.resolution?.toLowerCase() === '1080p' ? 'pro' : 'std',
            aspect_ratio: aspectRatio,
            duration: String(options?.durationSec || 5),
        };
        if (firstFrame) {
            createBody.image = firstFrame.href;
            createBody.type = 'img2video';
        } else {
            createBody.type = 'text2video';
        }

        const createRes = await fetch(`${baseUrl}/videos/generations`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify(createBody),
            signal: options?.signal,
        });

        if (!createRes.ok) {
            throw new Error(await readErrorResponse(createRes, 'Keling 视频生成请求失败'));
        }

        const createJson = await readJsonResponse<any>(createRes, 'Keling 视频生成创建响应');
        const taskId = createJson?.data?.task_id;
        if (!taskId) throw new Error('Keling 视频生成未返回 task_id');

        // Poll for completion
        const progressMessages = ['Rendering frames...', 'Compositing video...', 'Applying final touches...', 'Almost there...'];
        let messageIndex = 0;
        onProgress('Generation started, this may take a few minutes.');

        let videoUrl: string | undefined;
        const kelingPollStart = Date.now();
        while (true) {
            if (Date.now() - kelingPollStart > (options?.pollTimeoutMs ?? 600_000)) {
                throw new Error('Keling 视频生成超时（已等待超过 10 分钟）');
            }
            onProgress(progressMessages[messageIndex % progressMessages.length]);
            messageIndex++;
            await sleep(10000, options?.signal);

            const queryRes = await fetch(`${baseUrl}/videos/generations/${encodeURIComponent(taskId)}`, {
                headers: { Authorization: `Bearer ${apiKey}` },
                signal: options?.signal,
            });
            if (!queryRes.ok) {
                throw new Error(await readErrorResponse(queryRes, 'Keling 任务查询失败'));
            }
            const queryJson = await readJsonResponse<any>(queryRes, 'Keling 任务查询响应');
            const status = queryJson?.data?.task_status;

            if (status === 'failed') {
                throw new Error(`Keling 视频生成失败: ${queryJson?.data?.task_status_msg || 'Unknown error'}`);
            }
            if (status === 'succeed') {
                videoUrl = queryJson?.data?.task_result?.videos?.[0]?.url;
                break;
            }
        }

        if (!videoUrl) throw new Error('Keling 视频生成完成但未返回下载链接');

        onProgress('Downloading generated video...');
        const videoRes = await fetch(videoUrl, { signal: options?.signal });
        if (!videoRes.ok) throw new Error(`视频下载失败: ${videoRes.statusText}`);
        const videoBlob = await readBodyWithProgress(videoRes, (loaded, total) => onProgress('Downloading generated video...', { phase: 'download', loaded, total }), options?.signal);
        const mimeType = videoRes.headers.get('Content-Type') || 'video/mp4';
        return { videoBlob, mimeType };
    }

    if (provider === 'xai') {
        const apiKey = requireApiKey(provider, key);
        const baseUrl = getBaseUrl(provider, key);
        const submode: ProductModelMode = options?.generationSubmode || 'text-to-video';

        onProgress('Submitting video generation task...');
        let createPath: string;
        const createBody: Record<string, unknown> = { model, prompt };

        if (submode === 'video-extension') {
            createPath = `${baseUrl}/videos/extensions`;
            const videoSlot = multimodalSlots.find(slot => slot.kind === 'video');
            if (!videoSlot) {
                throw new Error('xAI 视频扩展至少需要 1 个视频素材作为驱动视频。');
            }
            // 物化 blob: 引用为 data: URL — xAI 直传分支无法访问本地 blob:
            createBody.video = { url: /^blob:/i.test(videoSlot.href) ? await blobToDataUrl(videoSlot.href) : videoSlot.href };
            if (options?.durationSec != null) {
                createBody.duration = options.durationSec;
            }
        } else {
            createPath = `${baseUrl}/videos/generations`;
            if (aspectRatio) {
                createBody.aspect_ratio = aspectRatio;
            }
            if (options?.resolution) {
                createBody.resolution = options.resolution;
            }
            if (options?.durationSec != null) {
                createBody.duration = options.durationSec;
            }
            if (firstFrame) {
                createBody.image = { url: firstFrame.href };
            }
        }

        const createRes = await fetch(createPath, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify(createBody),
            signal: options?.signal,
        });

        if (!createRes.ok) {
            throw new Error(await readErrorResponse(createRes, 'xAI 视频生成请求失败'));
        }

        const createJson = await readJsonResponse<any>(createRes, 'xAI 视频生成创建响应');
        const requestId = createJson?.request_id;
        if (!requestId) {
            throw new Error('xAI 视频生成未返回 request_id');
        }

        const progressMessages = ['Rendering frames...', 'Compositing video...', 'Applying final touches...', 'Almost there...'];
        let messageIndex = 0;
        onProgress('Generation started, this may take a few minutes.');

        let videoUrl: string | undefined;
        const xaiPollStart = Date.now();
        while (true) {
            if (Date.now() - xaiPollStart > (options?.pollTimeoutMs ?? 600_000)) {
                throw new Error('xAI 视频生成超时（已等待超过 10 分钟）');
            }
            onProgress(progressMessages[messageIndex % progressMessages.length], { phase: 'generate', polls: messageIndex });
            messageIndex++;
            await sleep(10000, options?.signal);

            const queryRes = await fetch(`${baseUrl}/videos/${encodeURIComponent(requestId)}`, {
                headers: { Authorization: `Bearer ${apiKey}` },
                signal: options?.signal,
            });
            if (!queryRes.ok) {
                throw new Error(await readErrorResponse(queryRes, 'xAI 任务查询失败'));
            }
            const queryJson = await readJsonResponse<any>(queryRes, 'xAI 任务查询响应');
            const status = queryJson?.status;

            if (status === 'failed') {
                throw new Error(`xAI 视频生成失败: ${queryJson?.error || queryJson?.message || 'Unknown error'}`);
            }
            if (status === 'done') {
                videoUrl = queryJson?.output?.url;
                break;
            }
            // Otherwise still processing, continue polling
        }

        if (!videoUrl) {
            throw new Error('xAI 视频生成完成但未返回视频 URL');
        }

        onProgress('Downloading generated video...');
        return downloadSeedanceVideoResult(videoUrl, { signal: options?.signal, onProgress: (loaded, total) => onProgress('Downloading generated video...', { phase: 'download', loaded, total }) });
    }

    if (provider === 'volcengine') {
        const handle = await submitSeedanceVideoTask(prompt, model, key, {
            ...options,
            aspectRatio,
            slots: multimodalSlots,
        });
        await options?.onProviderTaskLifecycle?.({ phase: 'submitted', providerTaskId: handle.taskId, submittedAt: handle.createdAt });
        const seedanceProgressMessages = ['Rendering frames...', 'Compositing video...', 'Applying final touches...', 'Almost there...'];
        let seedanceMsgIndex = 0;
        onProgress('Generation started, this may take a few minutes.');
        const seedancePollStart = Date.now();
        let seedancePhase: GenerationTransfer['phase'] = 'queue';
        let cancelPromise: Promise<SeedanceVideoCancelResult> | undefined;
        const requestUpstreamCancel = () => cancelPromise ||= cancelSeedanceVideoTask(handle, key, { reason: 'user_abort' }).then(async result => {
            await options?.onProviderTaskLifecycle?.({ phase: 'cancelled', providerTaskId: handle.taskId, canceled: result.canceled, upstreamStillRunning: result.upstreamStillRunning, message: result.message });
            const usage = await reconcileSeedanceVideoUsage(handle, key);
            if (usage.status !== 'unknown' || usage.amount !== undefined || usage.totalTokens !== undefined) {
                await options?.onProviderTaskLifecycle?.({ phase: 'usage', providerTaskId: handle.taskId, status: usage.status, amount: usage.amount, currency: usage.currency, totalTokens: usage.totalTokens });
            }
            return result;
        });
        const handleAbort = () => { void requestUpstreamCancel(); };
        options?.signal?.addEventListener('abort', handleAbort, { once: true });

        try {
            while (true) {
                if (Date.now() - seedancePollStart > (options?.pollTimeoutMs ?? 600_000)) {
                    throw new Error('Seedance 视频生成超时（已等待超过 10 分钟）');
                }
                onProgress(seedanceProgressMessages[seedanceMsgIndex % seedanceProgressMessages.length], { phase: seedancePhase, polls: seedanceMsgIndex });
                seedanceMsgIndex++;
                await sleep(10000, options?.signal);

                const result = await pollSeedanceVideoTask(handle, key, { signal: options?.signal });
                if (result.status === 'failed') {
                    const usage = parseSeedanceVideoUsage(result.raw, 'failed');
                    await options?.onProviderTaskLifecycle?.({ phase: 'usage', providerTaskId: handle.taskId, status: usage.status, amount: usage.amount, currency: usage.currency, totalTokens: usage.totalTokens });
                    throw new Error(`Seedance 视频生成失败: ${result.error || 'Unknown error'}`);
                }
                if (result.status === 'succeeded') {
                    const usage = parseSeedanceVideoUsage(result.raw, 'succeeded');
                    await options?.onProviderTaskLifecycle?.({ phase: 'usage', providerTaskId: handle.taskId, status: usage.status, amount: usage.amount, currency: usage.currency, totalTokens: usage.totalTokens });
                    onProgress('Downloading generated video...');
                    return downloadSeedanceVideoResult(result.videoUrl, { signal: options?.signal, onProgress: (loaded, total) => onProgress('Downloading generated video...', { phase: 'download', loaded, total }) });
                }
                seedancePhase = result.remoteStatus === 'queued' ? 'queue' : 'generate';
                await options?.onProviderTaskLifecycle?.({ phase: 'running', providerTaskId: handle.taskId, remoteStatus: result.remoteStatus });
            }
        } catch (error) {
            if (options?.signal?.aborted || error instanceof Error && error.name === 'AbortError') await requestUpstreamCancel();
            throw error;
        } finally {
            options?.signal?.removeEventListener('abort', handleAbort);
        }
    }

    if (provider === 'custom') {
        if (!key) {
            throw new Error('未配置自定义视频端点的 API Key。');
        }
        return generateVideoWithUnifiedAsyncApi(prompt, model, key, options);
    }

    throw new Error(
        `当前暂不支持使用 ${PROVIDER_LABELS[provider] || provider} 进行视频生成。` +
        `请切换到 Google Veo、MiniMax video-01、Keling 或 Seedance 视频模型。`
    );
}

export async function executeUnifiedIgnition(input: UnifiedIgnitionInput): Promise<UnifiedIgnitionResult> {
    const capability = mediaCapabilityForGeneration(input.generationCapability) || inferCapabilityFromModelName(input.modelId);
    const prompt = input.prompt.trim();
    const userScriptProvider = getUserScriptProviderForKey(input.apiKeyPayload);
    const openAdapterSpec = !userScriptProvider
        ? openModelRegistry.resolveAdapterForKey(input.apiKeyPayload, input.productModelId, input.modelId, input.generationSubmode)
        : undefined;

    if (!prompt) {
        return { ok: false, elementId: input.elementId, capability, errorMessage: '请输入提示词后再点火。' };
    }

    try {
        if (input.signal?.aborted) throw input.signal.reason || new DOMException('生成已停止', 'AbortError');
        const params = sanitizeProductGenerationParams(input.productModelId, {
            mode: input.generationSubmode,
            aspectRatio: input.aspectRatio,
            resolution: input.resolution,
            quality: input.quality,
            durationSec: input.durationSec,
            generateAudio: input.generateAudio,
            webSearch: input.webSearch,
            realPersonCheck: input.realPersonCheck,
            referenceCount: input.references?.length || 0,
            mediaType: capability === 'video' ? 'video' : capability === 'image' ? 'image' : undefined,
        }, { provider: input.apiKeyPayload?.provider, routeId: input.modelId });
        if (input.generationCapability) {
            if (input.generationSubmode && params.mode !== input.generationSubmode) {
                throw new UnsupportedGenerationInputError(`当前 AI 服务未实现「${input.generationSubmode}」，不能自动改成「${params.mode || '未知模式'}」。`);
            }
            const providerContext = {
                provider: resolveGenerationProvider(input.modelId, input.apiKeyPayload),
                routeId: input.modelId,
                productModelId: input.productModelId,
            };
            const providerValidation = userScriptProvider && input.canonicalInput
                ? userScriptProvider.validate(input.canonicalInput, providerContext)
                : openAdapterSpec
                    ? { ok: true as const, errors: [] }
                    : validateLegacyProviderRequest({
                    capability: input.generationCapability,
                    generationSubmode: params.mode,
                    references: (input.references || [])
                        .filter((reference): reference is IgnitionReference & { type: 'image' | 'video' | 'audio' } => reference.type === 'image' || reference.type === 'video' || reference.type === 'audio')
                        .map(reference => ({ type: reference.type, slotRole: reference.slotRole })),
                }, providerContext);
            if (!providerValidation.ok) {
                throw new UnsupportedGenerationInputError(providerValidation.errors[0]?.message || '当前 AI 服务不支持该生成输入。');
            }
        }
        if (capability === 'video') {
            const referenceKinds = (input.references || [])
                .filter((reference): reference is IgnitionReference & { type: 'image' | 'video' | 'audio' } => reference.type === 'image' || reference.type === 'video' || reference.type === 'audio')
                .map(reference => reference.type);
            const issue = explainReferenceCompatibility(input.productModelId, params.mode as ProductModelMode, referenceKinds, { provider: input.apiKeyPayload?.provider, routeId: input.modelId });
            if (issue) throw new Error(issue);
        }
        // Seedance（火山方舟）由 buildSeedancePromptText 把 @名称 改写为 content 顺序编号，不再叠加通用的中文绑定前言。
        const effectivePrompt = resolveGenerationProvider(input.modelId, input.apiKeyPayload) === 'volcengine'
            ? prompt.trim()
            : buildPromptWithReferenceBindings(prompt, input.references);
        if (userScriptProvider) {
            if (!input.canonicalInput || !input.materializedReferences) {
                throw new UnsupportedGenerationInputError('自定义 AI 服务必须通过 Iris 的统一生成输入进入 Workflow。');
            }
            const scriptResult = await executeUserScriptProvider(
                userScriptProvider,
                input.canonicalInput,
                input.materializedReferences,
                {
                    provider: resolveGenerationProvider(input.modelId, input.apiKeyPayload),
                    routeId: input.modelId,
                    productModelId: input.productModelId,
                },
                {
                    credential: input.apiKeyPayload?.key
                        ? { referenceId: input.apiKeyPayload.id, read: () => input.apiKeyPayload?.key }
                        : undefined,
                    signal: input.signal,
                },
            );
            if (capability === 'video') {
                const mediaUrl = scriptResult.result.mediaUrl;
                if (!mediaUrl) throw new Error(scriptResult.result.text || '自定义 AI 服务未返回视频结果。');
                let videoBlob: Blob;
                let mimeType = scriptResult.result.mimeType || 'video/mp4';
                if (mediaUrl.startsWith('data:')) {
                    const parsed = parseDataUrl(mediaUrl, mimeType);
                    videoBlob = createBlobFromBase64(parsed.base64, parsed.mimeType);
                    mimeType = parsed.mimeType;
                } else {
                    const response = await fetch(mediaUrl, { signal: input.signal });
                    if (!response.ok) throw new Error(`自定义 AI 服务的视频结果下载失败 (${response.status})`);
                    videoBlob = await response.blob();
                    mimeType = videoBlob.type || mimeType;
                }
                return { ok: true, elementId: input.elementId, mediaUrl: URL.createObjectURL(videoBlob), mimeType, capability };
            }
            const imageResult = scriptResult.result.mediaUrl;
            if (!imageResult) {
                return { ok: false, elementId: input.elementId, capability, errorMessage: scriptResult.result.text || '自定义 AI 服务未返回图片结果。' };
            }
            const image = imageResult.startsWith('data:')
                ? decodeDataUrlImage(imageResult)
                : await fetchImageUrlToBase64(imageResult);
            return { ok: true, elementId: input.elementId, mediaUrl: `data:${image.newImageMimeType};base64,${image.newImageBase64}`, mimeType: image.newImageMimeType, capability };
        }
        if (openAdapterSpec) {
            const refImages = (input.references || [])
                .filter((r): r is IgnitionReference & { href: string } => r.type === 'image' && Boolean(r.href))
                .map(r => r.href);
            const firstFrame = (input.references || []).find(r => r.slotRole === 'first_frame' && r.href)?.href || refImages[0];
            const lastFrame = (input.references || []).find(r => r.slotRole === 'last_frame' && r.href)?.href || refImages[1];
            const sourceVideo = (input.references || []).find(r => r.type === 'video' && r.href)?.href;
            const liveResult = await executeScriptableModelAdapter(
                openAdapterSpec,
                {
                    prompt: effectivePrompt,
                    aspectRatio: params.aspectRatio,
                    durationSec: params.durationSec,
                    referenceImages: refImages,
                    firstFrameUrl: firstFrame,
                    lastFrameUrl: lastFrame,
                    sourceVideoUrl: sourceVideo,
                    params: (input.canonicalInput?.parameters as Record<string, unknown> | undefined) || {},
                },
                {
                    // executeUnifiedIgnition is invoked ONLY after workflow human/mandate spend approval.
                    spendApproved: true,
                    resolveSecret: () => input.apiKeyPayload?.key || null,
                    signal: input.signal,
                    ...(input.videoPollTimeoutMs !== undefined
                        ? { pollIntervalMs: Math.min(1500, Math.max(5, Math.floor(input.videoPollTimeoutMs / 4))) }
                        : {}),
                },
            );
            if (!liveResult.ok) {
                return {
                    ok: false,
                    elementId: input.elementId,
                    capability,
                    errorMessage: liveResult.error?.message || `自定义模型适配器 ${openAdapterSpec.name} 执行失败。`,
                };
            }
            const resolvedUrl = liveResult.outputUrl || (liveResult.outputBase64
                ? `data:${capability === 'video' ? 'video/mp4' : 'image/png'};base64,${liveResult.outputBase64}`
                : '');
            if (!resolvedUrl) {
                return { ok: false, elementId: input.elementId, capability, errorMessage: `自定义模型适配器 ${openAdapterSpec.name} 未返回媒体地址。` };
            }
            if (capability === 'video') {
                if (resolvedUrl.startsWith('data:')) {
                    const parsed = parseDataUrl(resolvedUrl, 'video/mp4');
                    const blob = createBlobFromBase64(parsed.base64, parsed.mimeType);
                    return { ok: true, elementId: input.elementId, mediaUrl: URL.createObjectURL(blob), mimeType: parsed.mimeType, capability };
                }
                const response = await fetch(resolvedUrl, { signal: input.signal });
                if (!response.ok) throw new Error(`自定义适配器视频结果下载失败 (${response.status})`);
                const videoBlob = await response.blob();
                return { ok: true, elementId: input.elementId, mediaUrl: URL.createObjectURL(videoBlob), mimeType: videoBlob.type || 'video/mp4', capability };
            }
            const image = resolvedUrl.startsWith('data:')
                ? decodeDataUrlImage(resolvedUrl)
                : await fetchImageUrlToBase64(resolvedUrl);
            return { ok: true, elementId: input.elementId, mediaUrl: `data:${image.newImageMimeType};base64,${image.newImageBase64}`, mimeType: image.newImageMimeType, capability };
        }
        if (capability === 'video') {
            const videoRefs = getImageReferencesForIgnition(input.references);
            const videoSlots = getMultimodalSlotsForIgnition(input.references);
            const result = await generateVideoWithProvider(effectivePrompt, input.modelId, input.apiKeyPayload, {
                aspectRatio: params.aspectRatio || getDynamicParamSchema(input.modelId).defaultAspectRatio || '16:9',
                durationSec: params.durationSec,
                resolution: params.resolution,
                generateAudio: params.generateAudio, realPersonCheck: params.realPersonCheck,
                watermark: input.watermark,
                generationSubmode: params.mode,
                references: videoRefs,
                slots: videoSlots,
               signal: input.signal,
               pollTimeoutMs: input.videoPollTimeoutMs,
               onProgress: (message, detail, progress) => input.onProgress?.(progress, message, detail),
               onProviderTaskLifecycle: input.onProviderTaskLifecycle,
                resumeProviderTaskId: input.resumeProviderTaskId,
           });
            const mediaUrl = URL.createObjectURL(result.videoBlob);
            return { ok: true, elementId: input.elementId, mediaUrl, mimeType: result.mimeType, capability, remoteMediaUrl: result.remoteMediaUrl };
        }

        const imageReferences = getImageReferencesForIgnition(input.references);
        const result = await generateImageWithProvider(effectivePrompt, input.modelId, input.apiKeyPayload, imageReferences, {
            signal: input.signal,
            aspectRatio: params.aspectRatio,
            resolution: params.resolution,
            quality: params.quality,
            webSearch: params.webSearch, realPersonCheck: params.realPersonCheck,
            resumeProviderTaskId: input.resumeProviderTaskId,
            onProviderTaskLifecycle: input.onProviderTaskLifecycle,
            onProgress: (message, detail, progress) => input.onProgress?.(progress, message, detail),
        });

        if (!result.newImageBase64 || !result.newImageMimeType) {
            return {
                ok: false,
                elementId: input.elementId,
                capability,
                errorMessage: result.textResponse || '生成网关未返回可用图片。',
            };
        }
        return {
            ok: true,
            elementId: input.elementId,
            mediaUrl: `data:${result.newImageMimeType};base64,${result.newImageBase64}`,
            mimeType: result.newImageMimeType,
            capability,
            textResponse: result.textResponse,
            remoteMediaUrl: result.remoteMediaUrl,
        };
    } catch (error) {
        const reason = input.signal?.aborted ? input.signal.reason : error;
        const aborted = input.signal?.aborted || (error instanceof Error && error.name === 'AbortError');
        const message = error instanceof Error ? error.message : '多模态点火失败。';
        const timedOut = reason instanceof Error && reason.name === 'TimeoutError';
        return {
            ok: false,
            elementId: input.elementId,
            capability,
            aborted: Boolean(aborted) && !timedOut,
            errorMessage: aborted
                ? (timedOut ? (reason as Error).message : '生成已停止，可重新发起。')
                : displayError(message, message),
            ...(!aborted && (error instanceof ProviderSubmissionUnknownError || error instanceof SeedanceSubmissionUnknownError) ? { submissionUnknown: true } : {}),
            ...(!aborted && error instanceof ProviderDownloadError ? { downloadPendingTaskId: error.providerTaskId, errorMessage: error.message } : {}),
        };
    }
}


export interface ImageToolInput {
    href: string;
    mimeType: string;
}

export interface ImageToolLayer {
    name: string;
    dataUrl: string;
    width: number;
    height: number;
    offsetX: number;
    offsetY: number;
}

export type ImageToolTask = 'upscale' | 'remove-background' | 'enhance';

export interface ImageToolResult {
    dataUrl: string;
    mimeType: string;
    width: number;
    height: number;
}

function getAgentBaseUrl(provider: AIProvider, key?: UserApiKey): string {
    return getBaseUrl(provider, key).replace(/\/$/, '');
}

function dataUrlFromMaybeBase64(value: unknown, mimeType: string): string | null {
    if (typeof value !== 'string' || !value) return null;
    return value.startsWith('data:') ? value : `data:${mimeType};base64,${value}`;
}

export async function splitImageLayersWithProvider(
    image: ImageToolInput,
    model: string,
    key?: UserApiKey,
): Promise<ImageToolLayer[]> {
    const provider = key?.provider || resolveGenerationProvider(model, key);
    if (!key?.baseUrl) {
        throw new Error('未配置图像工具端点 Base URL。请在供应商设置中填写支持 /split-layers 的 API 地址。');
    }

    const apiKey = requireApiKey(provider, key);
    const base64Payload = image.href.includes(',') ? image.href.split(',')[1] : image.href;
    const response = await fetch(`${getAgentBaseUrl(provider, key)}/split-layers`, {
        method: 'POST',
        headers: buildProviderHeaders(apiKey, key),
        body: JSON.stringify({
            model: mapProviderModel(model, key),
            task: 'layer-segmentation',
            image: { data: base64Payload, mimeType: image.mimeType },
        }),
    });
    if (!response.ok) throw new Error(await readErrorResponse(response, '图层拆分请求失败'));
    const json = await readJsonResponse<any>(response, '图层拆分响应');
    const rawLayers = (json.layers || json.results || json.data || []) as Array<Record<string, any>>;
    return rawLayers.map((layer, index) => {
        const mimeType = layer.mimeType || layer.mime_type || image.mimeType || 'image/png';
        const dataUrl = dataUrlFromMaybeBase64(layer.imageBase64 || layer.base64 || layer.image_data || layer.dataUrl || layer.image_url, mimeType);
        if (!dataUrl) return null;
        return {
            name: layer.name || layer.label || `Layer ${index + 1}`,
            dataUrl,
            width: Number(layer.width || layer.bbox?.width || layer.box?.width || layer.bounds?.width || 0),
            height: Number(layer.height || layer.bbox?.height || layer.box?.height || layer.bounds?.height || 0),
            offsetX: Number(layer.x || layer.bbox?.x || layer.box?.x || layer.bounds?.x || 0),
            offsetY: Number(layer.y || layer.bbox?.y || layer.box?.y || layer.bounds?.y || 0),
        };
    }).filter((layer): layer is ImageToolLayer => !!layer);
}

export async function runImageAgentWithProvider(
    image: ImageToolInput,
    task: ImageToolTask,
    model: string,
    key?: UserApiKey,
    options?: Record<string, unknown>,
): Promise<ImageToolResult> {
    const provider = key?.provider || resolveGenerationProvider(model, key);
    if (!key?.baseUrl) {
        throw new Error('未配置图像工具端点 Base URL。请在供应商设置中填写支持 /agent 的 API 地址。');
    }

    const apiKey = requireApiKey(provider, key);
    const base64Payload = image.href.includes(',') ? image.href.split(',')[1] : image.href;
    const response = await fetch(`${getAgentBaseUrl(provider, key)}/agent`, {
        method: 'POST',
        headers: buildProviderHeaders(apiKey, key),
        body: JSON.stringify({
            model: mapProviderModel(model, key),
            task,
            image: { data: base64Payload, mimeType: image.mimeType },
            options: options || {},
        }),
    });
    if (!response.ok) throw new Error(await readErrorResponse(response, '图片代理请求失败'));
    const json = await readJsonResponse<any>(response, '图片代理响应');
    const raw = json.result || json.image || json.data || json;
    const mimeType = raw.mimeType || raw.mime_type || image.mimeType || 'image/png';
    const dataUrl = dataUrlFromMaybeBase64(raw.imageBase64 || raw.base64 || raw.image_data || raw.dataUrl || raw.image_url, mimeType);
    if (!dataUrl) throw new Error('图片代理未返回可用图片数据。');
    return {
        dataUrl,
        mimeType,
        width: Number(raw.width || 0),
        height: Number(raw.height || 0),
    };
}

/**
 * 自省诊断 — 根据用户已配置的 API Key 集合，检查各能力覆盖情况并返回警告
 *
 * @param keys - 用户当前所有 API Key（来自 App.tsx state: userApiKeys）
 * @returns covered: 已覆盖能力列表，missing: 缺失的能力，warnings: 具体提示信息
 */
export function diagnoseKeyCapabilities(keys: UserApiKey[]): {
    covered: AICapability[];
    missing: AICapability[];
    warnings: string[];
} {
    const ALL_CAPS: AICapability[] = ['text', 'image', 'video'];
    const coveredSet = new Set<AICapability>();
    const warnings: string[] = [];

    for (const key of keys) {
        const caps = key.capabilities?.length ? key.capabilities : inferCapabilitiesByProvider(key.provider);
        for (const c of caps) coveredSet.add(c);
    }

    const covered = ALL_CAPS.filter(c => coveredSet.has(c));
    const missing = ALL_CAPS.filter(c => !coveredSet.has(c));

    if (missing.includes('text')) warnings.push('未配置文本模型 API Key — 提示词润色、AI 对话功能不可用');
    if (missing.includes('image')) warnings.push('未配置图片模型 API Key — AI 绘图、图片编辑功能不可用');
    if (missing.includes('video')) warnings.push('未配置视频模型 API Key — AI 视频生成功能不可用');

    // 检查是否有 Google key (核心能力依赖)
    const hasGoogle = keys.some(k => k.provider === 'google' && k.key);
    if (!hasGoogle && keys.length > 0) {
        warnings.push('建议配置 Google API Key — Gemini 3 / Imagen 4 / Veo 3.1 是当前最强图像和视频模型');
    }

    if (keys.length === 0) {
        warnings.push('尚未配置任何 API Key — 所有 AI 功能不可用，请先在设置中添加');
    }

    return { covered, missing, warnings };
}

// --- Structured capability reasons ---------------------------------------------------

export type CapabilityStatus = {
    capability: AICapability;
    supported: boolean;
    reason: string;
};

/**
 * Return per-capability support status **with human-readable reasons**.
 * Unlike `diagnoseKeyCapabilities` (which is consumed by DiagnosticBar),
 * this function is intended for panels that need to explain *why*
 * a capability is available or missing.
 */
export function explainKeyCapabilities(keys: UserApiKey[]): CapabilityStatus[] {
    const covered = new Set<AICapability>(
        keys.flatMap(key =>
            key.capabilities?.length
                ? key.capabilities
                : inferCapabilitiesByProvider(key.provider),
        ),
    );

    return [
        {
            capability: 'text',
            supported: covered.has('text'),
            reason: covered.has('text')
                ? '至少一个文本模型 Key 可用。'
                : '未找到文本模型 Key — 提示词润色、AI 对话不可用。',
        },
        {
            capability: 'image',
            supported: covered.has('image'),
            reason: covered.has('image')
                ? '至少一个图片模型 Key 可用。'
                : '未找到图片模型 Key — AI 绘图、图片编辑不可用。',
        },
        {
            capability: 'video',
            supported: covered.has('video'),
            reason: covered.has('video')
                ? '至少一个视频模型 Key 可用。'
                : '未找到视频模型 Key — AI 视频生成不可用。',
        },
    ];
}
