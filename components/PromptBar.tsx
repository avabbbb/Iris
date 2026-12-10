import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { motion, Reorder } from 'motion/react';
import { KeyRound, Maximize2, Minimize2 } from 'lucide-react';
import { openModelRegistry } from '../services/openModelRegistry';
import type {
    AssetFolder,
    AssetLibrary,
    CharacterLockProfile,
    ChatAttachment,
    GenerationMode,
    PromptEnhanceMode,
    PromptEnhanceResult,
    ProductModelMode,
    UserApiKey,
    UserEffect,
} from '../types';
import RichPromptEditor, { resolveEditorMentions, type RichPromptEditorHandle } from './RichPromptEditor';
import type { AssetSuggestion, MentionItem } from './MentionList';
export type { MentionItem } from './MentionList';
import { extractMentions, type MentionData } from './MediaMentionExtension';
import type { ImageReferenceChip } from './workflow/references';
import { useWorkflowMediaUrl } from './workflow/media';
import { regionChipBackground } from './workflow/referenceRegion';
import { createPromptBarGenerationPolicy, PROMPT_IMAGE_MODE_ORDER, PROMPT_VIDEO_MODE_ORDER, type VideoAspectRatio } from '../services/promptBarPolicy';

import { readColdMedia } from '../utils/mediaIndexedDB';
import { displayError } from '../services/displayError';
import { AssetReferencePicker, type ReferencePickerWorkflowItem } from './studio/AssetReferencePicker';
import { ResponsivePopover } from './ResponsivePopover';
import { useListboxKeyboard } from '../hooks/useListboxKeyboard';

export interface PromptBarProps {
    t: (key: string, ...args: any[]) => string;
    theme: 'light' | 'dark';
    language?: 'en' | 'zho';
    compactMode?: boolean;
    prompt: string;
    promptDocument?: Record<string, unknown>;
    setPrompt: (prompt: string) => void;
    onGenerate: () => void;
    onStop?: () => void;
    isLoading: boolean;
    isSelectionActive: boolean;
    selectedElementCount: number;
    userEffects: UserEffect[];
    onAddUserEffect: (effect: UserEffect) => void;
    onDeleteUserEffect: (id: string) => void;
    generationMode: GenerationMode;
    setGenerationMode: (mode: GenerationMode) => void;
    /** 参考图 chip 面板：由 WorkflowNodePromptBar 派生，连线即面板条目 */
    imageReferenceChips?: ImageReferenceChip[];
    onImageReferenceReorder?: (ids: string[]) => void;
    onImageReferenceRemove?: (id: string) => void;
    /** 打开区域引用弹层（只引用图片的一块区域）；不传则不显示入口。 */
    onImageReferenceFocus?: (id: string) => void;
    videoAspectRatio: VideoAspectRatio;
    setVideoAspectRatio: (ratio: VideoAspectRatio) => void;
    imageAspectRatio?: VideoAspectRatio;
    setImageAspectRatio?: (ratio: VideoAspectRatio) => void;
    videoDurationSec?: number;
    onVideoDurationSecChange?: (durationSec: number) => void;
    videoResolution?: string;
    onVideoResolutionChange?: (resolution: string) => void;
    videoGenerateAudio?: boolean;
    onVideoGenerateAudioChange?: (enabled: boolean) => void;
    videoWatermark?: boolean;
    onVideoWatermarkChange?: (enabled: boolean) => void;
    generationSubmode?: ProductModelMode;
    onGenerationSubmodeChange?: (mode: ProductModelMode) => void;
    generationQuality?: string;
    onGenerationQualityChange?: (quality: string) => void;
    webSearchEnabled?: boolean;
    onWebSearchToggle?: (enabled: boolean) => void;
    realPersonCheckEnabled?: boolean;
    onRealPersonCheckToggle?: (enabled: boolean) => void;
    /** 图生图/图生视频时是否锁定参考图原始比例（覆盖用户在比例选择中设置）。 */
    preserveReferenceAspectRatio?: boolean;
    onPreserveReferenceAspectRatioChange?: (enabled: boolean) => void;
    selectedTextModel?: string;
    selectedImageModel?: string;
    selectedVideoModel?: string;
    textModelOptions?: string[];
    imageModelOptions?: string[];
    videoModelOptions?: string[];
    onTextModelChange?: (model: string) => void;
    onImageModelChange?: (model: string) => void;
    onVideoModelChange?: (model: string) => void;
    mentionItems?: MentionItem[];
    attachments?: ChatAttachment[];
    onAddAttachments?: (files: FileList | File[]) => void;
    onRemoveAttachment?: (id: string) => void;
    onMentionedElementIds?: (ids: string[]) => void;
    onPromptDocumentChange?: (document: Record<string, unknown>) => void;
    onPromptInputChange?: (payload: { plainText: string; document: Record<string, unknown>; mentionedElementIds: string[] }) => void;
    onResolvePastedMentions?: (mentions: MentionData[]) => Array<MentionData | null>;
    onPasteUnresolvedMentions?: (labels: string[]) => void;
    onEnhancePrompt?: (payload: { prompt: string; mode: PromptEnhanceMode; stylePreset?: string }) => Promise<PromptEnhanceResult>;
    isEnhancingPrompt?: boolean;
    isAutoEnhanceEnabled?: boolean;
    onAutoEnhanceToggle?: () => void;
    onLockCharacterFromSelection?: (name?: string) => void;
    canLockCharacter?: boolean;
    characterLocks?: CharacterLockProfile[];
    activeCharacterLockId?: string | null;
    onSetActiveCharacterLock?: (id: string | null) => void;
    // API 配置管理（统一使用 UserApiKey）
    apiConfigs?: UserApiKey[];
    activeApiConfigId?: string | null;
    activeApiModelId?: string | null;
    onApiConfigChange?: (id: string) => void;
    onApiModelChange?: (modelId: string) => void;
    // API Key 联动
    userApiKeys?: UserApiKey[];
    onOpenSettings?: () => void;
    // 批量生成
    batchCount?: number;
    onBatchCountChange?: (count: number) => void;
    allowVideoBatch?: boolean;
    variant?: 'global' | 'inline';
    className?: string;
    shellClassName?: string;
    modeOptions?: GenerationMode[];
    popoverDirection?: 'auto' | 'up' | 'down';
    onRetry?: () => void;
    error?: string | null;
    progressStage?: string;
    providerUsageLabel?: string;
    runWithoutPrompt?: boolean;
    providerOptional?: boolean;
    hideGenerationOptions?: boolean;
    /** 选项行（模型 · 参数之后）的附加入口，例如节点的「镜头」；拿到与选项行同款的按钮 class，避免另起一条浮在输入框上方的 chip 条。 */
    renderOptionsExtra?: (triggerClass: string) => React.ReactNode;
    /** 润色/翻译还原快照的宿主键（如节点 id）；给出后快照在 PromptBar 重挂载后保留。 */
    promptSnapshotKey?: string;
    runLabel?: string;
    autoFocus?: boolean;
    focusSignal?: number;
    assetFolders?: AssetFolder[];
    assetItems?: AssetSuggestion[];
    assetLibrary?: AssetLibrary;
    referenceItems?: ReferencePickerWorkflowItem[];
    onSelectWorkflowReference?: (nodeId: string) => string | undefined;
    onAddReferenceFiles?: (files: File[]) => void | Promise<void>;
    onSelectAsset?: (assetId: string) => string | undefined;
    /** 放大编辑：右上角切换按钮；放大后的位置与尺寸由宿主决定 */
    expanded?: boolean;
    onToggleExpanded?: () => void;
    /** Schema 驱动的模型扩展动态参数（由开放模型清单声明，如运镜预设、编辑强度等） */
    dynamicParams?: Record<string, string | number | boolean>;
    onDynamicParamsChange?: (next: Record<string, string | number | boolean>) => void;
}

type ExpandPanel = 'model' | 'submode' | 'parameters' | 'more' | 'batch' | null;

/** LibTV 式顶部工具条：点开后把常用描述词追加到提示词末尾（不调用任何服务）。 */
const PROMPT_SNIPPET_GROUPS: Record<'image' | 'video', Array<{ id: string; zho: string; en: string; items: string[] }>> = {
    image: [
        { id: 'style', zho: '风格', en: 'Style', items: ['电影感画面', '写实摄影', '日系动漫', '3D 渲染', '水彩插画', '赛博朋克', '极简扁平', '胶片颗粒质感'] },
        { id: 'light', zho: '光影', en: 'Lighting', items: ['柔和自然光', '黄金时刻逆光', '霓虹夜景灯光', '棚拍柔光', '高对比硬光', '丁达尔光束'] },
        { id: 'framing', zho: '构图', en: 'Framing', items: ['特写', '中景', '全景', '俯拍视角', '仰拍视角', '对称构图'] },
    ],
    video: [
        { id: 'camera', zho: '运镜', en: 'Camera', items: ['固定镜头', '缓慢推镜头', '缓慢拉镜头', '横向平移', '环绕运镜', '跟拍主体', '航拍俯冲', '手持轻微晃动'] },
        { id: 'effect', zho: '特效', en: 'Effects', items: ['慢动作', '延时摄影', '粒子飘散', '光晕闪烁', '烟雾弥漫', '雨滴飘落'] },
        { id: 'subject', zho: '主体', en: 'Subject', items: ['主体保持一致', '人物自然眨眼', '人物缓慢转头', '衣物随风摆动'] },
    ],
};

const PRODUCT_MODE_LABELS: Record<ProductModelMode, { zho: string; en: string }> = {
    'text-to-image': { zho: '文生图', en: 'Text to image' },
    'image-to-image': { zho: '图生图', en: 'Image to image' },
    'image-inpaint': { zho: '局部编辑', en: 'Inpaint edit' },
    'image-layer-split': { zho: '图层拆分', en: 'Layer split' },
    'text-to-video': { zho: '文生视频', en: 'Text to video' },
    'image-to-video': { zho: '图生视频', en: 'Image to video' },
    'reference-to-video': { zho: '全能参考', en: 'Reference to video' },
    'first-last-frame': { zho: '首尾帧', en: 'First / last frame' },
    'video-extension': { zho: '视频扩展', en: 'Video extension' },
    'video-edit': { zho: '视频编辑', en: 'Video edit' },
    'camera-control': { zho: '运镜控制', en: 'Camera control' },
    'motion-transfer': { zho: '动作迁移', en: 'Motion transfer' },
};

const productModeLabel = (mode: ProductModelMode, language: 'en' | 'zho') => PRODUCT_MODE_LABELS[mode][language];

function promptReasonCopy(message: string | null | undefined, language: 'en' | 'zho'): string | null {
    if (!message || language === 'zho') return message || null;
    const exact: Record<string, string> = {
        '该模型不支持图生图': 'This model does not support image-to-image.',
        '该模型不支持纯文生图': 'This model does not support text-to-image.',
        '该模式当前不存在': 'This mode is not available.',
        '该模型不支持多模态参考输入': 'This model does not support multimodal references.',
        '该模型不支持显式首尾帧': 'This model does not support explicit first and last frames.',
        '该模型不支持视频扩展': 'This model does not support video extension.',
        '该模型不支持图生视频': 'This model does not support image-to-video.',
        '该模型不支持该生成方式': 'This model does not support this generation mode.',
        '当前模式下此选项不可用': 'This option is unavailable in the current mode.',
        '请先选择模型': 'Choose a model first.',
        '图生视频需要添加 1 张图片': 'Add one image for image-to-video.',
        '首尾帧需要按顺序添加 2 张图片': 'Add two images in order for first and last frames.',
        '全能参考需要添加至少 1 个素材': 'Add at least one reference asset.',
    };
    if (exact[message]) return exact[message];
    const inputLimit = message.match(/^当前 AI 服务最多接收 (\d+) 个 @(图片|视频|音频) 参考$/);
    if (inputLimit) {
        const kind = inputLimit[2] === '图片' ? 'image' : inputLimit[2] === '视频' ? 'video' : 'audio';
        return `This AI service accepts up to ${inputLimit[1]} ${kind} reference${inputLimit[1] === '1' ? '' : 's'}.`;
    }
    const blockedKind = message.match(/^当前 AI 服务不接收 @(图片|视频|音频) 参考$/);
    if (blockedKind) {
        const kind = blockedKind[1] === '图片' ? 'image' : blockedKind[1] === '视频' ? 'video' : 'audio';
        return `This AI service does not accept ${kind} references.`;
    }
    return /\p{Script=Han}/u.test(message) ? 'This option is unavailable with the current model or route.' : message;
}

function ReferenceChipPreview({ chip }: { chip: ImageReferenceChip }) {
    const media = useWorkflowMediaUrl(chip.storageKey, chip.thumbnail);
    if (chip.elementType === 'audio') return <div className="flex h-full w-full items-center justify-center text-[10px] font-bold" style={{ color: 'var(--isl-mint-deep)', background: 'var(--isl-mint-bg)' }}>AU</div>;
    if (!media.url) return <div className="flex h-full w-full items-center justify-center text-[10px]">{chip.elementType === 'video' ? '🎬' : '🖼'}</div>;
    if (chip.elementType === 'image' && chip.region) {
        // 带区域的引用：chip 只露出被框选的部分
        return <div role="img" aria-label={chip.label} data-testid="reference-chip-region" className="h-full w-full" style={{ backgroundImage: `url("${media.url}")`, backgroundRepeat: 'no-repeat', ...regionChipBackground(chip.region) }} />;
    }
    return chip.elementType === 'video'
        ? <video src={media.url} className="h-full w-full object-cover" muted playsInline preload="metadata" />
        : <img src={media.url} alt={chip.label} className="h-full w-full object-cover" />;
}

const MenuOptionButton: React.FC<{ label: string; active?: boolean; description?: string; onClick: () => void }> = ({ label, active = false, description, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        className={`isl-opt ${active ? 'isl-opt--active' : ''}`}
    >
        <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-bold">{label}</span>
            {description && <span className="mt-0.5 block text-[10px]" style={{ color: 'var(--isl-ink-soft)' }}>{description}</span>}
        </span>
        {active && (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <path d="m5 13 4 4L19 7" />
            </svg>
        )}
    </button>
);

const isSupportedAttachment = (type: string) => type.startsWith('image/') || type.startsWith('video/') || type.startsWith('audio/');

const SEEDANCE_RESOLUTIONS = ['480p', '720p', '1080p'] as const;

const EMPTY_ATTACHMENTS: ChatAttachment[] = [];
/** 润色/翻译前的提示词快照，按 promptSnapshotKey 保存，组件重挂载后仍可还原。 */
const PRE_EDIT_PROMPT_SNAPSHOTS = new Map<string, string>();
/** 一次润色/翻译请求的起点：结果落地时据此判断是否仍然有效。 */
export interface EnhanceRequest {
    id: number;
    basePrompt: string;
    snapshotKey?: string;
}
/** 结果只在「仍是最新请求、宿主键未切换、用户期间未改文本」时才可写回。 */
export const isEnhanceResultCurrent = (
    request: EnhanceRequest,
    live: { latestRequestId: number; snapshotKey?: string; prompt: string },
): boolean => request.id === live.latestRequestId
    && request.snapshotKey === live.snapshotKey
    && request.basePrompt === live.prompt;


export const PromptBar: React.FC<PromptBarProps> = ({
    t,
    theme,
    language = 'zho',
    compactMode = false,
    prompt,
    promptDocument,
    setPrompt,
    onGenerate,
    onStop,
    isLoading,
    isSelectionActive,
    selectedElementCount,
    userEffects,
    onAddUserEffect,
    onDeleteUserEffect,
    generationMode,
    setGenerationMode,
    imageReferenceChips,
    onImageReferenceReorder,
    onImageReferenceRemove,
    onImageReferenceFocus,
    videoAspectRatio,
    setVideoAspectRatio,
    imageAspectRatio = '1:1',
    setImageAspectRatio,
    videoDurationSec = 5,
    onVideoDurationSecChange,
    videoResolution = '720p',
    onVideoResolutionChange,
    videoGenerateAudio = true,
    onVideoGenerateAudioChange,
    videoWatermark = false,
    onVideoWatermarkChange,
    generationSubmode,
    onGenerationSubmodeChange,
    generationQuality = 'high',
    onGenerationQualityChange,
    webSearchEnabled = false,
    onWebSearchToggle,
    realPersonCheckEnabled = true,
    onRealPersonCheckToggle,
    preserveReferenceAspectRatio = false,
    onPreserveReferenceAspectRatioChange,
    selectedTextModel,
    selectedImageModel,
    selectedVideoModel,
    textModelOptions = [],
    imageModelOptions = [],
    videoModelOptions = [],
    onTextModelChange,
    onImageModelChange,
    onVideoModelChange,
    mentionItems,
    attachments = EMPTY_ATTACHMENTS,
    onAddAttachments,
    onRemoveAttachment,
    onMentionedElementIds,
    onPromptDocumentChange,
    onPromptInputChange,
    onResolvePastedMentions,
    onPasteUnresolvedMentions,
    onEnhancePrompt,
    isEnhancingPrompt = false,
    isAutoEnhanceEnabled = false,
    onAutoEnhanceToggle,
    onLockCharacterFromSelection,
    canLockCharacter = false,
    characterLocks = [],
    activeCharacterLockId = null,
    onSetActiveCharacterLock,
    apiConfigs = [],
    activeApiConfigId = null,
    activeApiModelId = null,
    onApiConfigChange,
    onApiModelChange,
    userApiKeys = [],
    onOpenSettings,
    batchCount = 1,
    onBatchCountChange,
    allowVideoBatch = false,
    variant = 'global',
    className,
    shellClassName,
    popoverDirection = 'auto',
    modeOptions = ['image', 'video', 'keyframe'],
    onRetry,
    error,
    progressStage,
    providerUsageLabel,
    runWithoutPrompt = false,
    providerOptional = false,
    hideGenerationOptions = false,
    renderOptionsExtra,
    promptSnapshotKey,
    runLabel,
    autoFocus = false,
    focusSignal,
    assetFolders = [],
    assetItems = [],
    assetLibrary,
    referenceItems = [],
    onSelectWorkflowReference,
    onAddReferenceFiles,
    onSelectAsset,
    expanded = false,
    onToggleExpanded,
    dynamicParams,
    onDynamicParamsChange,
}) => {
    const ui = useCallback((zho: string, en: string) => language === 'zho' ? zho : en, [language]);
    // 放大态按 Esc 收起；提及菜单等已消费 Esc（defaultPrevented）时不抢。
    useEffect(() => {
        if (!expanded || !onToggleExpanded) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented) onToggleExpanded();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [expanded, onToggleExpanded]);
    const isDark = theme === 'dark';
    const getParamDisabledReason = (kind: 'resolution' | 'aspectRatio' | 'durationSec', value: string | number) => promptReasonCopy(paramDisabledReason(kind, value), language);
    const rootRef = useRef<HTMLDivElement>(null);
    const richEditorRef = useRef<RichPromptEditorHandle>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const dragDepthRef = useRef(0);
    const latestPromptRef = useRef(prompt);
    // 防止提交链（@ 解析 + 生成）重入：双击发送/Enter 与按钮同帧触发时只生效一次
    const submittingRef = useRef(false);
    // 提交链 await 之后读取实时值：闭包里的旧 isLoading/readyState 会让 Enter 与点击各触发一次生成
    const isLoadingRef = useRef(isLoading);
    isLoadingRef.current = isLoading;

    const [expandedPanel, setExpandedPanel] = useState<ExpandPanel>(null);
    const [popoverAnchor, setPopoverAnchor] = useState<HTMLElement | null>(null);
    // 稳定的锚点包装对象：避免每次渲染新建 { current } 导致 ResponsivePopover 定位 effect 反复执行
    const popoverAnchorBoxRef = useRef<HTMLElement | null>(null);
    // 面板从触发按钮旁自然展开（锚定按钮而非整个 PromptBar 根）
    const togglePanel = (panel: ExpandPanel, trigger: HTMLElement) => {
        setExpandedPanel(previous => (previous === panel ? null : panel));
        popoverAnchorBoxRef.current = trigger;
        setPopoverAnchor(trigger);
    };
    const [isDragActive, setIsDragActive] = useState(false);
    const [referencePickerOpen, setReferencePickerOpen] = useState(false);
    const [referencesExpanded, setReferencesExpanded] = useState(false);
    const [resolvedAttachmentHrefs, setResolvedAttachmentHrefs] = useState<Record<string, string>>({});
    const [modelCapabilityFilter, setModelCapabilityFilter] = useState<ProductModelMode | 'all'>('all');
    const [activeModelFamily, setActiveModelFamily] = useState('');
    // 润色与翻译互斥：同一时刻只有一个改写请求在途，用一个显式阶段表示，而不是两个可同时为真的布尔值。
    const [enhancePhase, setEnhancePhase] = useState<'idle' | 'polishing' | 'translating'>('idle');
    const enhanceBusy = enhancePhase !== 'idle';
    // 同步防重入：同一次渲染内连点两下时 state 还未更新，靠 ref 拦住第二次请求。
    const enhanceInFlightRef = useRef(false);
    // 每次改写请求的序号与当前宿主键；结果落地时只接受最新、同键、文本未变的请求
    const enhanceRequestIdRef = useRef(0);
    const promptSnapshotKeyRef = useRef(promptSnapshotKey);
    promptSnapshotKeyRef.current = promptSnapshotKey;
    const [preEditPrompt, setPreEditPromptState] = useState<string | null>(() => (promptSnapshotKey ? PRE_EDIT_PROMPT_SNAPSHOTS.get(promptSnapshotKey) ?? null : null));
    const setPreEditPrompt = useCallback((value: string | null) => {
        if (promptSnapshotKey) {
            if (value == null) PRE_EDIT_PROMPT_SNAPSHOTS.delete(promptSnapshotKey);
            else PRE_EDIT_PROMPT_SNAPSHOTS.set(promptSnapshotKey, value);
        }
        setPreEditPromptState(value);
    }, [promptSnapshotKey]);
    useEffect(() => {
        setPreEditPromptState(promptSnapshotKey ? PRE_EDIT_PROMPT_SNAPSHOTS.get(promptSnapshotKey) ?? null : null);
    }, [promptSnapshotKey]);
    const [snippetMenu, setSnippetMenu] = useState<string | null>(null);

    const triggerClass = 'inline-flex items-center gap-1.5 rounded-lg border border-transparent bg-transparent px-2 font-medium text-[var(--isl-ink-soft)] transition-colors hover:bg-[var(--isl-surface-2)] hover:text-[var(--isl-ink)] ' + (compactMode ? 'h-7 text-[11px]' : 'h-8 text-[12px]');
    const activeTriggerClass = '!border-[var(--isl-mint)] !bg-[var(--isl-mint-bg)] !text-[var(--isl-mint-deep)]';
    const popoverWidth = expandedPanel === 'model' ? 340 : expandedPanel === 'submode' ? 360 : expandedPanel === 'parameters' ? 360 : expandedPanel === 'more' ? 480 : expandedPanel === 'batch' ? 100 : 400;
    const shellClass = 'isl-shell';

    const editorReferenceItems = useMemo<MentionItem[]>(() => mentionItems || [], [mentionItems]);
    const pasteReferenceItems = useMemo<MentionItem[]>(() => {
        const tiers: MentionItem[][] = [
            editorReferenceItems,
            referenceItems.map(item => ({
                id: item.id,
                label: item.label,
                thumbnail: item.thumbnail || '',
                elementType: item.elementType,
                description: item.description,
                sourceType: 'connected',
            })),
            assetItems.map(item => ({
                id: `asset:${item.id}`,
                label: item.name || '未命名素材',
                thumbnail: item.thumbnail,
                elementType: item.elementType,
                sourceType: 'assetLibrary',
                assetId: item.id,
            })),
        ];
        const claimedLabels = new Set<string>();
        const result: MentionItem[] = [];
        for (const tier of tiers) {
            const grouped = new Map<string, MentionItem[]>();
            for (const item of tier) {
                const key = item.label.trim().toLocaleLowerCase();
                if (!key || claimedLabels.has(key)) continue;
                const identity = `${item.id}|${item.assetId || ''}`;
                const current = grouped.get(key) || [];
                if (!current.some(candidate => `${candidate.id}|${candidate.assetId || ''}` === identity)) grouped.set(key, [...current, item]);
            }
            for (const [key, items] of grouped) {
                claimedLabels.add(key);
                result.push(...items);
            }
        }
        return result;
    }, [assetItems, editorReferenceItems, referenceItems]);

    const openModelsVersion = useSyncExternalStore(
        cb => openModelRegistry.subscribe(cb),
        () => openModelRegistry.getVersion(),
        () => openModelRegistry.getVersion(),
    );
    const [localDynamicParams, setLocalDynamicParams] = useState<Record<string, string | number | boolean>>({});
    const effectiveDynamicParams = dynamicParams ?? localDynamicParams;
    const setDynamicParamValue = useCallback((key: string, value: string | number | boolean) => {
        const next = { ...effectiveDynamicParams, [key]: value };
        if (onDynamicParamsChange) onDynamicParamsChange(next);
        else setLocalDynamicParams(next);
    }, [effectiveDynamicParams, onDynamicParamsChange]);

    /** 当前生效的比例 setter：图片用 imageAspectRatio，视频用 videoAspectRatio */
    const activeRatio = generationMode === 'image' ? imageAspectRatio : videoAspectRatio;
    const setActiveRatio = (ratio: VideoAspectRatio) => {
        if (generationMode === 'image') setImageAspectRatio?.(ratio);
        else setVideoAspectRatio(ratio);
    };
    const policy = useMemo(() => createPromptBarGenerationPolicy({
        generationMode, selectedTextModel, selectedImageModel, selectedVideoModel,
        textModelOptions, imageModelOptions, videoModelOptions, userApiKeys, generationSubmode,
        imageReferenceChips, modelCapabilityFilter, activeModelFamily, generationQuality,
        videoResolution, activeRatio, videoDurationSec, batchCount, preserveReferenceAspectRatio,
    }), [activeModelFamily, activeRatio, batchCount, generationMode, generationQuality, generationSubmode, imageReferenceChips, imageModelOptions, modelCapabilityFilter, openModelsVersion, preserveReferenceAspectRatio, selectedImageModel, selectedTextModel, selectedVideoModel, textModelOptions, userApiKeys, videoDurationSec, videoModelOptions, videoResolution]);
    const {
        videoLikeMode, activeModel, activeProductModel, activeSubmode, activeRoute, activeRouteContext,
        activeCapabilities, dynamicParameters, productModels, productModelGroups, modelCapabilityFilters, filteredProductModelGroups, displayedModelGroup,
        paramSummary, paramChipLabel, effectiveResolution, isSeedanceVideoModel, isSeedanceFastModel, routedVideoModes, routedImageModes, activeKey,
        estimatedCostLabel, mentionedReferences, mentionedImageCount, effectiveReferenceLimits, videoInputRequirement,
        paramDisabledReason, currentModelOptions,
    } = policy;

    // 依赖用字符串而非对象：policy 每次渲染都会重建 productModelGroups，
    // 以对象为依赖时 effect 每帧执行并 setState，选中已映射模型后会触发无限更新（Maximum update depth）。
    const selectedModelFamily = activeProductModel
        ? productModelGroups.find(group => group.models.some(product => product.id === activeProductModel.id))?.family
        : undefined;
    useEffect(() => {
        if (selectedModelFamily) setActiveModelFamily(selectedModelFamily);
    }, [selectedModelFamily]);
    const changeActiveModel = (model: string) => generationMode === 'text' ? onTextModelChange?.(model) : videoLikeMode ? onVideoModelChange?.(model) : onImageModelChange?.(model);
    // 模型浮层：打开即可输入筛选，↑/↓ 高亮，Enter 选中，Esc 先清空再关闭（hooks/useListboxKeyboard）。
    const [modelQuery, setModelQuery] = useState('');
    useEffect(() => { if (expandedPanel !== 'model') setModelQuery(''); }, [expandedPanel]);
    const normalizedModelQuery = modelQuery.trim().toLowerCase();
    const visibleProductModels = useMemo(() => filteredProductModelGroups.flatMap(group => group.models)
        .filter(product => !normalizedModelQuery || [product.name, product.id, product.description, product.company].some(value => String(value || '').toLowerCase().includes(normalizedModelQuery))),
    [filteredProductModelGroups, normalizedModelQuery]);
    const visibleModelOptions = useMemo(() => currentModelOptions.filter(model => !normalizedModelQuery || model.toLowerCase().includes(normalizedModelQuery) || policy.modelLabel(model).toLowerCase().includes(normalizedModelQuery)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentModelOptions, normalizedModelQuery]);
    const pickProductModel = (productId: string) => {
        if (!policy.isProductModelConfigured(productId)) { onOpenSettings?.(); setExpandedPanel(null); return; }
        changeActiveModel(productId);
        setExpandedPanel(null);
    };
    const modelListItems: string[] = productModels.length > 0 ? visibleProductModels.map(product => product.id) : generationMode === 'text' ? [] : visibleModelOptions;
    const modelListbox = useListboxKeyboard({
        items: modelListItems,
        open: expandedPanel === 'model' && modelListItems.length + (normalizedModelQuery ? 1 : 0) > 0,
        query: modelQuery,
        onQueryChange: setModelQuery,
        onClose: () => setExpandedPanel(null),
        initialIndex: modelListItems.findIndex(id => id === activeModel || id === activeProductModel?.id),
        resetKey: modelCapabilityFilter,
        onSelect: id => {
            if (productModels.length > 0) pickProductModel(id);
            else { changeActiveModel(id); setExpandedPanel(null); }
        },
    });
    const promptCharCount = prompt.trim().length;
    const promptReady = runWithoutPrompt || Boolean(prompt.trim());
    const localizedVideoInputRequirement = promptReasonCopy(videoInputRequirement, language);
    const missingMediaModel = !providerOptional && generationMode !== 'text' && !activeProductModel;
    const readyState = missingMediaModel || (!providerOptional && (!activeKey || (activeProductModel && !activeRoute)))
        ? 'missing-key'
        : error
            ? 'error'
            : !promptReady
                ? 'empty'
                : videoInputRequirement
                    ? 'invalid-input'
                : isLoading
                    ? 'generating'
                    : 'ready';
    const readyStateRef = useRef(readyState);
    readyStateRef.current = readyState;
    const videoInputRequirementRef = useRef(videoInputRequirement);
    videoInputRequirementRef.current = videoInputRequirement;
    const setupRequired = readyState === 'missing-key' && Boolean(onOpenSettings);
    const setupLabel = userApiKeys.length ? t('promptBarExtra.configureService') : t('promptBarExtra.addService');
    const readyCopy = readyState === 'missing-key'
        ? (!userApiKeys.length ? t('promptBarExtra.addServiceHint') : missingMediaModel ? t('promptBarExtra.pickModelFirst') : t('promptBarExtra.mapRouteFirst'))
        : readyState === 'error'
            ? (promptReasonCopy(error, language) || t('promptBarExtra.generateFailed'))
            : readyState === 'empty'
                ? t('promptBarExtra.emptyPromptHint')
                : readyState === 'invalid-input'
                    ? localizedVideoInputRequirement
                : readyState === 'generating'
            ? (progressStage || t('promptBarExtra.generatingHint'))
                    : t('promptBarExtra.readyHint');
    const promptHints = isSelectionActive
        ? [t('promptBarExtra.selectedElements', selectedElementCount), t('promptBarExtra.describeChangeHint')]
        : attachments.length > 0
            ? [t('promptBarExtra.attachedRefs', attachments.length), t('promptBarExtra.mentionNodeHint')]
            : [t('promptBarExtra.dropMediaHint'), t('promptBarExtra.mentionNodeHint')];
    const placeholder = useMemo(() => {
        if (!isSelectionActive) return t('promptBarExtra.placeholderDefault');
        if (selectedElementCount === 1) return t('promptBarExtra.placeholderSingle');
        return t('promptBarExtra.placeholderMultiple', selectedElementCount);
    }, [isSelectionActive, selectedElementCount, t]);
    const addReferenceFiles = onAddReferenceFiles || (onAddAttachments ? ((files: File[]) => onAddAttachments(files)) : undefined);
    const canOpenReferencePicker = Boolean(onSelectWorkflowReference || onSelectAsset || addReferenceFiles);

    /** 编辑器文本 + mention 变化时同步到父组件 */
    const handleEditorChange = useCallback((plainText: string, json: Record<string, unknown>) => {
        const mentions = extractMentions(json);
        const uniqueIds = [...new Set(mentions.map(m => m.id))];
        latestPromptRef.current = plainText;
        if (onPromptInputChange) {
            onPromptInputChange({ plainText, document: json, mentionedElementIds: uniqueIds });
            return;
        }
        setPrompt(plainText);
        onPromptDocumentChange?.(json);
        onMentionedElementIds?.(uniqueIds);
    }, [setPrompt, onPromptDocumentChange, onMentionedElementIds, onPromptInputChange]);

    /** 编辑器 Enter 提交 */
    const handleEditorSubmit = useCallback(async () => {
        if (submittingRef.current) return;
        submittingRef.current = true;
        try {
            // 提交前：把提示词里纯文本的 @名称 解析为真实引用（用户可能手动输入 @资产1 而未走选择器）
            if (richEditorRef.current) {
                resolveEditorMentions(richEditorRef.current, pasteReferenceItems, onResolvePastedMentions);
                // 等 editor 文档更新回流到 prompt 状态，再触发生成
                await new Promise<void>(resolve => setTimeout(resolve, 0));
            }
            if (!(runWithoutPrompt || latestPromptRef.current.trim()) || isLoadingRef.current || videoInputRequirementRef.current) return;
            if (readyStateRef.current === 'missing-key') {
                onOpenSettings?.();
                return;
            }
            onGenerate();
        } finally {
            submittingRef.current = false;
        }
    }, [onGenerate, onOpenSettings, pasteReferenceItems, onResolvePastedMentions, runWithoutPrompt]);

    // 润色/翻译/还原共用的程序化写回：先写纯文本，再把 @名称 还原为 mention chip（与提交前解析同一套逻辑），
    // 最后按编辑器真实文档回流宿主；不再用扁平文档覆盖，避免裸 @ 文本触发 mention 建议弹层。
    const replacePrompt = useCallback((value: string) => {
        latestPromptRef.current = value;
        const editor = richEditorRef.current;
        if (editor) {
            editor.setText(value);
            if (value.includes('@')) resolveEditorMentions(editor, pasteReferenceItems, onResolvePastedMentions);
            handleEditorChange(editor.getText(), editor.getJSON());
            return;
        }
        const document = { type: 'doc', content: value ? [{ type: 'paragraph', content: [{ type: 'text', text: value }] }] : [] };
        if (onPromptInputChange) {
            onPromptInputChange({ plainText: value, document, mentionedElementIds: [] });
        } else {
            setPrompt(value);
            onPromptDocumentChange?.(document);
            onMentionedElementIds?.([]);
        }
    }, [handleEditorChange, onMentionedElementIds, onPromptDocumentChange, onPromptInputChange, onResolvePastedMentions, pasteReferenceItems, setPrompt]);

    // ✧ 润色 / 翻译共用一条流程：idle → polishing|translating → idle。结果直接写回输入框，并共用一份编辑前快照，随时可「还原」。
    const runEnhance = useCallback(async (mode: 'smart' | 'translate') => {
        if (!onEnhancePrompt || !prompt.trim() || enhanceInFlightRef.current) return;
        enhanceInFlightRef.current = true;
        const previous = prompt;
        const request: EnhanceRequest = { id: ++enhanceRequestIdRef.current, basePrompt: latestPromptRef.current, snapshotKey: promptSnapshotKey };
        setEnhancePhase(mode === 'translate' ? 'translating' : 'polishing');
        try {
            const result = await onEnhancePrompt({ prompt: prompt.trim(), mode });
            // 期间用户改了文本、切换了宿主键或已有更新请求：结果过期，既不写回也不记快照
            if (!isEnhanceResultCurrent(request, { latestRequestId: enhanceRequestIdRef.current, snapshotKey: promptSnapshotKeyRef.current, prompt: latestPromptRef.current })) return;
            if (result.enhancedPrompt?.trim()) {
                setPreEditPrompt(preEditPrompt ?? previous);
                replacePrompt(result.enhancedPrompt.trim());
            }
        } catch (error) {
            // 改写线路异常（限流/网络/Key 失效等）：经 displayError 映射为可展示文案后提示，不再静默吞掉
            alert(displayError(error, mode === 'translate'
                ? ui('翻译失败，请稍后重试。', 'Translation failed. Please try again.')
                : ui('润色失败，请稍后重试。', 'Enhancement failed. Please try again.')));
        } finally {
            enhanceInFlightRef.current = false;
            setEnhancePhase('idle');
        }
    }, [onEnhancePrompt, preEditPrompt, prompt, promptSnapshotKey, replacePrompt, setPreEditPrompt, ui]);
    const handleTranslatePrompt = useCallback(() => runEnhance('translate'), [runEnhance]);
    const handlePolishPrompt = useCallback(() => runEnhance('smart'), [runEnhance]);

    const handleRevertTranslate = useCallback(() => {
        if (preEditPrompt == null) return;
        replacePrompt(preEditPrompt);
        setPreEditPrompt(null);
    }, [preEditPrompt, replacePrompt, setPreEditPrompt]);

    useEffect(() => {
        if (!activeCapabilities || generationMode === 'text') return;
        const capabilities = activeCapabilities;
        // 未选模型时不回写分辨率：回写会产生一条 undo 历史；显示用的有效分辨率由 policy 按通用能力推导
        if (!activeProductModel) return;
        const availableModes = generationMode === 'video' && routedVideoModes.length ? routedVideoModes
            : generationMode === 'image' && routedImageModes.length ? routedImageModes
            : capabilities.modes;
        if (!availableModes.includes(activeSubmode)) {
            onGenerationSubmodeChange?.(availableModes[0]);
        }
        // 线路未声明比例（如 Seedream 只收 width/height）时 aspectRatios 为空：不回写，否则 setActiveRatio(undefined) 与默认值互相覆盖，无限更新。
        if (activeRatio && capabilities.aspectRatios.length > 0 && !capabilities.aspectRatios.includes(activeRatio)) {
            setActiveRatio(capabilities.aspectRatios[0]);
        }
        const normalized = policy.sanitizeParameters(activeSubmode, activeRatio, videoResolution, videoDurationSec);
        if (normalized.resolution && normalized.resolution !== videoResolution) {
            onVideoResolutionChange?.(normalized.resolution);
        }
        if (generationMode === 'video' && normalized.durationSec !== undefined && normalized.durationSec !== videoDurationSec) {
            onVideoDurationSecChange?.(normalized.durationSec);
        }
    }, [activeCapabilities, activeProductModel, activeRatio, activeSubmode, generationMode, onGenerationSubmodeChange, onVideoDurationSecChange, onVideoResolutionChange, policy, routedVideoModes, setActiveRatio, videoDurationSec, videoResolution]);

    const prevFocusSignalRef = useRef<number | undefined>(undefined);
    useEffect(() => {
        if (prevFocusSignalRef.current === undefined) {
            prevFocusSignalRef.current = focusSignal;
            if (autoFocus) richEditorRef.current?.focus();
            return;
        }
        if (prevFocusSignalRef.current !== focusSignal) richEditorRef.current?.focus();
        prevFocusSignalRef.current = focusSignal;
    }, [autoFocus, focusSignal]);

    /** 外部 prompt 被清空时（如切换画板、生成完成后），同步清空富文本编辑器 */
    useEffect(() => {
        latestPromptRef.current = prompt;
        if (!richEditorRef.current) return;

        const editor = richEditorRef.current;
        if (promptDocument) {
            const currentDocument = editor.getJSON();
            if (JSON.stringify(currentDocument) !== JSON.stringify(promptDocument)) {
                editor.setDocument(promptDocument);
            }
            return;
        }

        const editorText = editor.getText();
        if (!prompt && editorText) {
            editor.clear();
            return;
        }
        if (prompt && editorText !== prompt) {
            editor.setText(prompt);
        }
    }, [prompt, promptDocument]);

    useEffect(() => {
        const handleOutsideClick = (event: MouseEvent) => {
            const target = event.target as Node;
            const isInsideFloatingPanel = target instanceof window.Element && !!target.closest('[data-prompt-floating-panel]');
            if (rootRef.current && !rootRef.current.contains(target) && !isInsideFloatingPanel) {
                setExpandedPanel(null);
            }
        };
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setExpandedPanel(null);
        };

        document.addEventListener('mousedown', handleOutsideClick);
        document.addEventListener('keydown', handleEscape);
        return () => {
            document.removeEventListener('mousedown', handleOutsideClick);
            document.removeEventListener('keydown', handleEscape);
        };
    }, []);

    useEffect(() => {
        if (!attachments.length) {
            setResolvedAttachmentHrefs(current => Object.keys(current).length ? {} : current);
            return;
        }
        let isMounted = true;
        const resolvePreviews = async () => {
            const entries = await Promise.all(attachments.map(async attachment => {
                if (!attachment.href.startsWith('cold-media:')) return [attachment.id, attachment.href] as const;
                const hydrated = await readColdMedia(attachment.href.slice('cold-media:'.length));
                return [attachment.id, hydrated || attachment.href] as const;
            }));
            if (isMounted) setResolvedAttachmentHrefs(Object.fromEntries(entries));
        };
        void resolvePreviews();
        return () => { isMounted = false; };
    }, [attachments]);

    const handleSaveEffect = useCallback(() => {
        if (!prompt.trim()) return;
        const name = window.prompt(ui('给这个提示词起个名字', 'Name this prompt'), ui(`我的效果 ${userEffects.length + 1}`, `My effect ${userEffects.length + 1}`));
        if (!name?.trim()) return;

        onAddUserEffect({
            id: `effect_${Date.now()}`,
            name: name.trim(),
            value: prompt.trim(),
        });
    }, [language, onAddUserEffect, prompt, userEffects.length, ui]);

    const handleDropFiles = useCallback((files: FileList | File[]) => {
        if (!onAddAttachments) return;
        const media = Array.from(files).filter(file => isSupportedAttachment(file.type));
        if (media.length > 0) {
            onAddAttachments(media);
        }
    }, [onAddAttachments]);

    // 拖拽在 PromptBar 外结束（松手在别处或按 Esc）不会触发本元素的 dragleave/drop，用全局事件收起遮罩
    useEffect(() => {
        if (!isDragActive) return;
        const reset = () => {
            dragDepthRef.current = 0;
            setIsDragActive(false);
        };
        window.addEventListener('dragend', reset);
        window.addEventListener('drop', reset);
        return () => {
            window.removeEventListener('dragend', reset);
            window.removeEventListener('drop', reset);
        };
    }, [isDragActive]);

    return (
        <div ref={rootRef} className={`theme-aware w-full ${className || ''}`.trim()}>
            <div
                className={('relative overflow-visible border transition-all duration-300 ' + shellClass + ' prompt-libtv ' + (compactMode ? 'prompt-glass ' : '') + (shellClassName || '') + ' ' + (isDragActive ? (isDark ? 'scale-[1.01] border-[#4B5B78]' : 'scale-[1.01] border-[#B2CCFF]') : '')).trim()}
                onDragEnter={event => {
                    if (!Array.from(event.dataTransfer.items).some(item => isSupportedAttachment(item.type))) return;
                    event.preventDefault();
                    dragDepthRef.current += 1;
                    setIsDragActive(true);
                }}
                onDragOver={event => {
                    if (!Array.from(event.dataTransfer.items).some(item => isSupportedAttachment(item.type))) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'copy';
                }}
                onDragLeave={event => {
                    if (!Array.from(event.dataTransfer.items).some(item => isSupportedAttachment(item.type))) return;
                    event.preventDefault();
                    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
                    if (dragDepthRef.current === 0) setIsDragActive(false);
                }}
                onDrop={event => {
                    event.preventDefault();
                    dragDepthRef.current = 0;
                    setIsDragActive(false);
                    if (event.dataTransfer.files?.length) handleDropFiles(event.dataTransfer.files);
                }}
            >
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*,audio/*"
                    multiple
                    className="hidden"
                    title={ui('上传参考媒体', 'Upload reference media')}
                    aria-label={ui('上传参考媒体', 'Upload reference media')}
                    onChange={event => {
                        if (event.target.files?.length) {
                            handleDropFiles(event.target.files);
                            event.target.value = '';
                        }
                    }}
                />

                {isDragActive && (
                    <div className="pointer-events-none absolute inset-3 z-20 rounded-[20px] border-[1.5px] border-dashed backdrop-blur-sm" style={{ borderColor: 'var(--isl-mint)', background: 'var(--isl-mint-bg)' }}>
                        <div className="flex h-full items-center justify-center">
                            <div className="isl-chip px-4 py-2 text-sm">{ui('松手上传参考媒体', 'Release to upload reference media')}</div>
                        </div>
                    </div>
                )}

                <div
                    className={`relative ${compactMode ? 'prompt-glass-editor pl-11 pr-3 pt-2.5' : 'px-3.5 pt-3'}`}
                    style={{
                        '--prompt-editor-color': 'var(--isl-ink)',
                        '--prompt-editor-placeholder': 'var(--isl-ink-ghost)',
                        '--prompt-editor-caret': 'var(--isl-mint-deep)',
                        '--prompt-editor-scrollbar': isDark ? '#4a3a26' : '#e3d7bd',
                        '--prompt-editor-min-height': expanded ? 'min(360px, 48vh)' : compactMode ? '76px' : '56px',
                        '--prompt-editor-max-height': expanded ? 'min(420px, 58vh)' : undefined,
                        '--prompt-editor-font-size': '14px',
                        '--prompt-editor-line-height': compactMode ? '1.4' : '1.5',
                    } as React.CSSProperties}
                >
                    {compactMode && (
                        <span
                            className={'prompt-orb' + (isLoading ? ' is-loading' : '')}
                            data-testid="prompt-orb"
                            aria-hidden="true"
                        >
                            <span className="prompt-orb__sphere" />
                            <span className="prompt-orb__dots"><i /><i /><i /><i /></span>
                        </span>
                    )}
                    {onToggleExpanded && (
                        <button
                            type="button"
                            className="absolute right-2 top-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--isl-ink-soft)] transition-colors hover:bg-[var(--isl-surface-2)] hover:text-[var(--isl-ink)]"
                            data-testid="prompt-expand-toggle"
                            aria-pressed={expanded}
                            aria-label={expanded ? ui('收起编辑框', 'Collapse editor') : ui('放大编辑框', 'Expand editor')}
                            title={expanded ? ui('收起（Esc）', 'Collapse (Esc)') : ui('放大编辑', 'Expand editor')}
                            onClick={onToggleExpanded}
                        >
                            {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                        </button>
                    )}
                    {generationMode !== 'text' && (canOpenReferencePicker || Boolean(onAddAttachments) || !hideGenerationOptions) && (
                        <div className="prompt-toolrow" data-testid="prompt-tool-row" style={onToggleExpanded ? { paddingRight: 28 } : undefined}>
                            {(onAddAttachments || canOpenReferencePicker) && (
                                <button type="button" className="prompt-toolchip" onClick={() => (onAddAttachments ? fileInputRef.current?.click() : setReferencePickerOpen(true))} title={ui('上传本地图片、视频或音频', 'Upload a local image, video, or audio file')}>
                                    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>{ui('上传', 'Upload')}
                                </button>
                            )}
                            {canOpenReferencePicker && (
                                <button type="button" className="prompt-toolchip" onClick={() => setReferencePickerOpen(true)} data-testid="prompt-reference-add" aria-label={ui('添加工作流参考', 'Add workflow reference')} title={ui('从工作流节点、资产管理或本地上传添加参考', 'Add a reference from a workflow node, asset library, or local file')}>
                                    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="3" /><path d="m3 16 5-5 4 4 3-3 6 6" /></svg>{ui('画布参考', 'Canvas reference')}
                                </button>
                            )}
                            {!hideGenerationOptions && PROMPT_SNIPPET_GROUPS[videoLikeMode ? 'video' : 'image'].map(group => (
                                <button key={group.id} type="button" className={'prompt-toolchip' + (snippetMenu === group.id ? ' is-active' : '')} aria-expanded={snippetMenu === group.id} onClick={() => setSnippetMenu(current => (current === group.id ? null : group.id))}>{ui(group.zho, group.en)}</button>
                            ))}
                        </div>
                    )}
                    {snippetMenu && !hideGenerationOptions && (() => {
                        const group = PROMPT_SNIPPET_GROUPS[videoLikeMode ? 'video' : 'image'].find(item => item.id === snippetMenu);
                        if (!group) return null;
                        return (
                            <div className="prompt-snippets" role="menu" aria-label={ui(group.zho, group.en)}>
                                {group.items.map(item => (
                                    <button key={item} type="button" role="menuitem" onClick={() => { const base = prompt.trim(); replacePrompt(base ? `${base}，${item}` : item); setSnippetMenu(null); }}>{item}</button>
                                ))}
                            </div>
                        );
                    })()}
                    {(imageReferenceChips?.length || 0) > 0 && (
                        <div
                            className={`${compactMode ? 'mb-1.5' : 'mb-2'} prompt-image-refs flex items-center overflow-x-auto overflow-y-hidden px-2 pt-2 pb-2`}
                            data-testid="prompt-image-refs"
                            data-layout={(imageReferenceChips?.length || 0) > 1 ? 'jimeng-stack' : 'single'}
                            onMouseEnter={() => setReferencesExpanded(true)}
                            onMouseLeave={() => setReferencesExpanded(false)}
                        >
                            {imageReferenceChips && imageReferenceChips.length > 0 && onImageReferenceReorder && (
                              <Reorder.Group
                                axis="x"
                                values={imageReferenceChips}
                                onReorder={next => onImageReferenceReorder(next.map(chip => chip.id))}
                                className="m-0 flex list-none items-center p-0 pr-2"
                                data-expanded={referencesExpanded}
                              >
                                {imageReferenceChips.map((chip, index) => {
                                    const routeRejectsChip = generationMode === 'video' && chip.mentioned && effectiveReferenceLimits[chip.elementType] === 0;
                                    return (
                                    <Reorder.Item
                                        key={chip.id}
                                        value={chip}
                                        layout
                                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                        className="group relative flex h-10 w-10 shrink-0 list-none items-center overflow-visible rounded-[8px] border shadow-sm"
                                        style={{
                                            borderColor: chip.mentioned ? 'var(--isl-mint)' : 'var(--isl-border)',
                                            background: chip.mentioned ? 'var(--isl-mint-bg)' : 'var(--isl-surface-2)',
                                            cursor: 'grab',
                                            marginLeft: index === 0 ? 0 : referencesExpanded || imageReferenceChips.length === 1 ? 6 : -22,
                                            zIndex: index + 1,
                                            transform: referencesExpanded || imageReferenceChips.length === 1 ? 'rotate(0deg)' : `rotate(${index % 2 ? 5 : -5}deg)`,
                                        }}
                                        title={routeRejectsChip ? `${chip.label} · ${ui('当前 AI 服务不接收此类参考', 'This AI service does not accept this reference type')}` : chip.mentioned ? `${chip.label} · ${ui('已加入生成参考', 'Included as a generation reference')}` : `${chip.label} · ${ui('已连线，输入 @ 可加入生成参考', 'Connected. Type @ to include it as a generation reference')}`}
                                        whileDrag={{ scale: 1.06, boxShadow: '0 6px 18px rgba(99,102,241,0.18)' }}
                                    >
                                        <div className="h-full w-full overflow-hidden rounded-[9px]">
                                            <ReferenceChipPreview chip={chip} />
                                        </div>
                                        <span className="absolute bottom-0.5 left-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-black shadow" style={{ background: chip.mentioned ? 'var(--isl-mint-deep)' : 'var(--isl-surface)', color: chip.mentioned ? '#fff' : 'var(--isl-ink-soft)' }}>{index + 1}</span>
                                        {onImageReferenceFocus && chip.elementType === 'image' && (
                                            <button
                                                type="button"
                                                data-testid="reference-chip-focus"
                                                onClick={event => { event.stopPropagation(); onImageReferenceFocus(chip.id); }}
                                                onPointerDown={event => event.stopPropagation()}
                                                className={`absolute -bottom-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full border shadow transition ${chip.region ? 'opacity-100' : imageReferenceChips.length === 1 || referencesExpanded ? 'opacity-0 group-hover:opacity-100' : 'pointer-events-none opacity-0'}`}
                                                style={{ color: chip.region ? '#fff' : 'var(--isl-ink)', borderColor: 'var(--isl-border)', background: chip.region ? 'var(--isl-mint-deep)' : 'var(--isl-surface)' }}
                                                title={chip.region ? ui('已只引用局部区域，点击调整', 'Using a region of this image. Click to adjust') : ui('只引用这张图的一块区域', 'Use only a region of this image')}
                                                aria-label={ui(`框选 ${chip.label} 的区域`, `Select a region of ${chip.label}`)}
                                            >
                                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M3 8V5a2 2 0 0 1 2-2h3" /><path d="M16 3h3a2 2 0 0 1 2 2v3" /><path d="M21 16v3a2 2 0 0 1-2 2h-3" /><path d="M8 21H5a2 2 0 0 1-2-2v-3" /></svg>
                                            </button>
                                        )}
                                        {onImageReferenceRemove && (
                                            <button
                                                type="button"
                                                onClick={event => { event.stopPropagation(); onImageReferenceRemove(chip.id); }}
                                                onPointerDown={event => event.stopPropagation()}
                                                className={`absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border shadow transition ${imageReferenceChips.length === 1 || referencesExpanded ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                                                style={{ color: 'var(--isl-ink)', borderColor: 'var(--isl-border)', background: 'var(--isl-surface)' }}
                                                title={ui('断开该参考图连线', 'Disconnect this reference')}
                                                aria-label={ui(`移除参考图 ${chip.label}`, `Remove reference ${chip.label}`)}
                                            >
                                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
                                            </button>
                                        )}
                                    </Reorder.Item>
                                    );
                                })}
                              </Reorder.Group>
                            )}
                        </div>
                    )}

                    <RichPromptEditor
                        ref={richEditorRef}
                        referenceItems={editorReferenceItems}
                        pasteReferenceItems={pasteReferenceItems}
                        placeholder={placeholder}
                        onTextChange={handleEditorChange}
                        onSubmit={handleEditorSubmit}
                        initialText={prompt}
                        initialDocument={promptDocument}
                        assetFolders={assetFolders}
                        assetItems={assetItems}
                        onSelectAsset={onSelectAsset}
                        onResolvePastedMentions={onResolvePastedMentions}
                        onPasteUnresolvedMentions={onPasteUnresolvedMentions}
                    />

                    {variant !== 'inline' && (
                        <div className="mt-1.5 flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--isl-ink-soft)', fontFamily: 'var(--isl-font)' }}>
                            <span
                                className="inline-block h-1.5 w-1.5 rounded-full"
                                style={{ background: readyState === 'ready' ? 'var(--isl-mint)' : readyState === 'error' ? 'var(--isl-coral)' : readyState === 'missing-key' ? 'var(--isl-coral)' : readyState === 'generating' ? 'var(--isl-sun)' : 'var(--isl-ink-ghost)' }}
                            />
                            <span className="truncate font-semibold">{readyState === 'ready' ? promptHints[0] : readyCopy}</span>
                            {promptCharCount > 0 && <span className="ml-auto tabular-nums" style={{ color: 'var(--isl-ink-ghost)' }}>{promptCharCount}</span>}
                        </div>
                    )}

                    {attachments.length > 0 && (
                        <div className={`space-y-2 pb-1 ${compactMode ? 'mt-2' : 'mt-2.5'}`}>
                            <div className="flex flex-wrap gap-1.5">
                                {attachments.map(attachment => (
                                    <div
                                        key={attachment.id}
                                        className="group flex items-center gap-2 rounded-[14px] border-[1.5px] px-2 py-1.5 transition-all duration-200 hover:-translate-y-0.5"
                                        style={{ borderColor: 'var(--isl-border)', background: 'var(--isl-surface-2)' }}
                                    >
                                        <div className="h-8 w-8 overflow-hidden rounded-lg border bg-white" style={{ borderColor: 'var(--isl-border)' }}>
                                            {attachment.mimeType.startsWith('audio/') ? (
                                                <div className="flex h-full w-full items-center justify-center text-xs font-bold" style={{ color: 'var(--isl-mint-deep)', background: 'var(--isl-mint-bg)' }}>AU</div>
                                            ) : attachment.mimeType.startsWith('video/') ? (
                                                <video src={resolvedAttachmentHrefs[attachment.id] || attachment.href} className="h-full w-full object-cover" muted playsInline />
                                            ) : (
                                                <img src={resolvedAttachmentHrefs[attachment.id] || attachment.href} alt={attachment.name} className="h-full w-full object-cover" />
                                            )}
                                        </div>
                                        <div className="min-w-0">
                                            <div className="max-w-[120px] truncate text-xs font-bold" style={{ color: 'var(--isl-ink)' }}>{attachment.name}</div>
                                            <div className="text-[10px]" style={{ color: 'var(--isl-ink-soft)' }}>{attachment.mimeType.startsWith('audio/') ? ui('参考音频', 'Audio reference') : attachment.mimeType.startsWith('video/') ? ui('参考视频', 'Video reference') : ui('参考图', 'Image reference')}</div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => onRemoveAttachment?.(attachment.id)}
                                            className="flex h-6 w-6 items-center justify-center rounded-full transition hover:bg-black/5"
                                            style={{ color: 'var(--isl-ink-soft)' }}
                                            title={ui('移除参考媒体', 'Remove reference media')}
                                        >
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                <path d="M18 6 6 18" />
                                                <path d="m6 6 12 12" />
                                            </svg>
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {expandedPanel && (
                    <ResponsivePopover
                        anchorRef={popoverAnchor ? popoverAnchorBoxRef : rootRef}
                        preferredSide={popoverDirection}
                        width={popoverWidth}
                        ariaLabel={expandedPanel === 'model' ? ui('选择模型', 'Choose model') : expandedPanel === 'submode' ? ui('生成方式', 'Generation mode') : expandedPanel === 'parameters' ? ui('生成参数', 'Generation settings') : expandedPanel === 'batch' ? ui('批量方案数量', 'Number of variations') : ui('更多操作', 'More options')}
                        onRequestClose={() => setExpandedPanel(null)}
                        dataTestId="prompt-floating-panel"
                    >
                        <div
                            data-panel={expandedPanel}
                            className="isl-pop"
                            onKeyDown={expandedPanel === 'model' ? modelListbox.getContainerProps().onKeyDown : undefined}
                        >
                            <div className='p-2.5' onWheel={event => event.stopPropagation()}>
                            {expandedPanel === 'model' && (
                                <>
                                    <div className="mb-2 flex items-center justify-between gap-2 px-1"><span className="text-[12px] font-semibold" style={{ color: 'var(--isl-ink)' }}>{ui('选择模型', 'Choose model')}</span><span className="inline-flex max-w-[60%] items-center gap-1.5 truncate rounded-full bg-[var(--isl-surface-2)] px-2 py-0.5 text-[10px] font-medium" style={{ color: 'var(--isl-ink-soft)' }}><span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: activeRoute ? 'var(--isl-mint)' : 'var(--isl-ink-ghost)' }} /><span className="truncate">{ui('当前', 'Current')} · {policy.modelLabelForMode() || (videoLikeMode ? ui('选择视频模型', 'Choose video model') : ui('选择图片模型', 'Choose image model'))}</span></span></div>
                                    {(productModels.length > 0 || (generationMode !== 'text' && currentModelOptions.length > 0)) && (
                                        <label className="prompt-model-search">
                                            <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                                            <input {...modelListbox.getInputProps({ value: modelQuery, onChange: event => setModelQuery(event.target.value), placeholder: t('promptBarExtra.searchModels'), 'aria-label': t('promptBarExtra.searchModels') })} />
                                        </label>
                                    )}
                                    <div data-testid="prompt-model-progressive" data-density="compact" className="flex flex-col overflow-hidden" style={{ maxHeight: 'min(360px, 68dvh, calc(var(--flv-popover-max-h, 400px) - 88px))' }}>
                        {productModels.length > 0 ? (
                            <>
                                {modelCapabilityFilters.length > 1 && (
                                    <div className="flex flex-wrap gap-1 px-1 pb-1.5">
                                        <button type="button" onClick={() => setModelCapabilityFilter('all')} className={'h-6 rounded-full px-2 text-[10px] font-semibold ' + (modelCapabilityFilter === 'all' ? 'isl-chip--active' : 'isl-chip')}>{ui('全部', 'All')}</button>
                                        {modelCapabilityFilters.map(mode => <button key={mode} type="button" onClick={() => setModelCapabilityFilter(mode)} className={'h-6 rounded-full px-2 text-[10px] font-semibold ' + (modelCapabilityFilter === mode ? 'isl-chip--active' : 'isl-chip')}>{productModeLabel(mode, language)}</button>)}
                                    </div>
                                )}
                                {/* LibTV 式：单列模型列表，图标 + 名称 + 标签；悬停或选中时展开一行描述 */}
                                <div {...modelListbox.getListboxProps({ className: 'min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-0.5 isl-scrollbar', 'aria-label': ui('选择模型', 'Choose model') })}>
                                    {visibleProductModels.length === 0 && <div className="px-4 py-6 text-center text-xs" style={{ color: 'var(--isl-ink-soft)' }}>{t('promptBarExtra.noMatchingModels')}</div>}
                                    {visibleProductModels.map((product, index) => {
                                        const configured = policy.isProductModelConfigured(product.id);
                                        const selected = activeModel === product.id || activeProductModel?.id === product.id;
                                        return <button key={product.id} type="button" tabIndex={-1} title={ui(product.description, '') || undefined} {...modelListbox.getOptionProps(index)} aria-selected={selected} onClick={() => pickProductModel(product.id)} className={'prompt-model-row' + (selected ? ' is-active' : '') + (configured ? '' : ' opacity-55')}>
                                            <span aria-hidden="true" className="prompt-model-icon">{product.name.slice(0, 1)}</span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-[12px] font-semibold">{product.name}</span>
                                                {ui(product.description, '') && <span className="prompt-model-desc">{ui(product.description, '')}</span>}
                                            </span>
                                            <span className="prompt-model-badge">{configured ? (product.badge || ui('已连接', 'Connected')) : ui('去配置', 'Configure')}</span>
                                        </button>;
                                    })}
                                </div>
                            </>
                        ) : (
                            <div className="w-full p-2">
                                {generationMode === 'text' ? <>
                                    <div className="px-2 pb-2 text-[11px] font-semibold" style={{ color: 'var(--isl-ink-soft)' }}>{ui('Agent 文本映射', 'Agent text route')}</div>
                                    <div className="rounded-[6px] bg-[var(--isl-surface-2)] px-3 py-2.5 text-xs" style={{ color: 'var(--isl-ink)' }}>{activeRoute ? (activeRoute.key.name || activeRoute.key.provider) + ' · ' + activeRoute.routeId : t('promptBarExtra.agentRouteMissing')}</div>
                                    <button type="button" onClick={() => { onOpenSettings?.(); setExpandedPanel(null); }} className="mt-2 w-full rounded-[6px] border border-[var(--isl-border)] px-3 py-2 text-xs font-semibold">{t('promptBarExtra.openModelMapping')}</button>
                                </> : <>
                                    <div className="px-2 pb-2 text-[11px] font-semibold" style={{ color: 'var(--isl-ink-soft)' }}>{t('promptBarExtra.pickModel')}</div>
                                    <div {...modelListbox.getListboxProps({ 'aria-label': t('promptBarExtra.pickModel') })}>
                                    {visibleModelOptions.map((model, index) => <button key={model} type="button" tabIndex={-1} {...modelListbox.getOptionProps(index)} aria-selected={activeModel === model} onClick={() => { changeActiveModel(model); setExpandedPanel(null); }} className={'prompt-model-row' + (activeModel === model ? ' is-active' : '')}><span aria-hidden="true" className="prompt-model-icon">{policy.modelLabel(model).slice(0, 1)}</span><span className="min-w-0 flex-1 truncate text-[12px] font-semibold">{policy.modelLabel(model)}</span></button>)}
                                    </div>
                                    {currentModelOptions.length === 0 && <div className="px-4 py-12 text-center text-xs" style={{ color: 'var(--isl-ink-soft)' }}>{ui('没有可用模型', 'No models available')}</div>}
                                    {currentModelOptions.length > 0 && visibleModelOptions.length === 0 && <div className="px-4 py-6 text-center text-xs" style={{ color: 'var(--isl-ink-soft)' }}>{t('promptBarExtra.noMatchingModels')}</div>}
                                </>}
                            </div>
                        )}
                    </div>
                    {!activeRoute && activeProductModel && (
                                        <button type="button" onClick={onOpenSettings} className="mx-1 mt-1 flex w-[calc(100%-0.5rem)] items-center justify-between rounded-[6px] bg-[var(--isl-surface-2)] px-2.5 py-1.5 text-[11px] font-semibold">
                                            <span>{t('promptBarExtra.modelNotMapped', activeProductModel.name)}</span><span>{t('promptBarExtra.goConfigure')}</span>
                                        </button>
                                    )}
                                </>
                            )}
                            {expandedPanel === 'submode' && generationMode === 'video' && (
                                <div data-testid="prompt-video-mode-panel" data-density="compact">
                                    <div className="mb-2 px-1 text-xs font-extrabold" style={{ color: 'var(--isl-ink)' }}>{ui('生成方式', 'Generation mode')}</div>
                                    <div className="flex flex-col gap-1 px-0.5 pb-0.5">
                                        {PROMPT_VIDEO_MODE_ORDER.filter(mode => {
                                            const core = mode === 'text-to-video' || mode === 'image-to-video' || mode === 'reference-to-video' || mode === 'first-last-frame' || mode === 'video-extension';
                                            return core || activeSubmode === mode || routedVideoModes.includes(mode) || Boolean(activeProductModel?.capabilities.modes.includes(mode));
                                        }).map(mode => {
                                            const supported = !!activeProductModel && routedVideoModes.includes(mode);
                                            const reason = !activeProductModel
                                                ? ui('请先选择视频模型', 'Choose a video model first')
                                                : (promptReasonCopy(policy.explainUnsupportedVideoMode(mode), language) || ui('未映射该模式的 API 线路，请在设置中配置', 'No API route is mapped for this mode. Configure one in Settings.'));
                                            return (
                                                <button
                                                    key={mode}
                                                    type="button"
                                                    aria-pressed={activeSubmode === mode}
                                                    disabled={!supported}
                                                    title={!supported ? reason : undefined}
                                                    onClick={() => { if (!supported) return; onGenerationSubmodeChange?.(mode); setExpandedPanel(null); }}
                                                    className={`h-8 w-full rounded-[6px] px-2 text-left text-[11px] font-medium transition ${!supported ? 'cursor-not-allowed opacity-35' : ''} ${activeSubmode === mode ? 'isl-chip--active' : 'isl-chip'}`}
                                                >
                                                    {productModeLabel(mode, language)}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <div className="mt-1.5 rounded-[10px] bg-[var(--isl-surface-2)] px-2.5 py-2 text-[10px] leading-4 text-[var(--isl-ink-soft)]">
                                        {activeSubmode === 'image-to-video' && ui('第一个有序图片引用作为首帧。', 'The first ordered image reference is used as the first frame.')}
                                        {activeSubmode === 'reference-to-video' && ui('图片、视频或音频作为主体与风格参考，不当作首帧。', 'Images, video, and audio guide subject and style; they are not treated as the first frame.')}
                                        {activeSubmode === 'first-last-frame' && ui('按引用顺序使用前两张图片作为首帧和尾帧。', 'The first two image references are used as the first and last frames.')}
                                        {activeSubmode === 'video-extension' && ui('使用上游视频作为扩展输入。', 'Use the upstream video as the extension input.')}
                                        {activeSubmode === 'video-edit' && ui('使用上游视频与提示词进行视频级局部重绘或编辑。', 'Edit an upstream video guided by the text prompt and optional references.')}
                                        {activeSubmode === 'camera-control' && ui('按声明的运镜参数或控制信号生成镜头运动。', 'Drive camera movement using the model camera-control parameters.')}
                                        {activeSubmode === 'motion-transfer' && ui('将参考视频的动作轨迹迁移到目标主体。', 'Transfer motion from a reference video onto the target subject.')}
                                        {activeSubmode === 'text-to-video' && ui('只使用文字提示生成视频。', 'Generate video from the text prompt only.')}
                                        {localizedVideoInputRequirement && <div className="mt-1 font-bold text-[var(--isl-coral-deep)]">{localizedVideoInputRequirement}</div>}
                                    </div>
                                </div>
                            )}
                            {expandedPanel === 'submode' && generationMode === 'image' && (
                                <div data-testid="prompt-image-mode-panel" data-density="compact">
                                    <div className="mb-2 px-1 text-xs font-extrabold" style={{ color: 'var(--isl-ink)' }}>{ui('生成方式', 'Generation mode')}</div>
                                    <div className="flex flex-col gap-1 px-0.5 pb-0.5">
                                        {PROMPT_IMAGE_MODE_ORDER.filter(mode => {
                                            const core = mode === 'text-to-image' || mode === 'image-to-image';
                                            return core || activeSubmode === mode || routedImageModes.includes(mode) || Boolean(activeProductModel?.capabilities.modes.includes(mode));
                                        }).map(mode => {
                                            const supported = !!activeProductModel && routedImageModes.includes(mode);
                                            const reason = !activeProductModel
                                                ? ui('请先选择图片模型', 'Choose an image model first')
                                                : (promptReasonCopy(policy.explainUnsupportedImageMode(mode), language) || ui('未映射该模式的 API 线路，请在设置中配置', 'No API route is mapped for this mode. Configure one in Settings.'));
                                            return (
                                                <button
                                                    key={mode}
                                                    type="button"
                                                    aria-pressed={activeSubmode === mode}
                                                    disabled={!supported}
                                                    title={!supported ? reason : undefined}
                                                    onClick={() => { if (!supported) return; onGenerationSubmodeChange?.(mode); setExpandedPanel(null); }}
                                                    className={`h-8 w-full rounded-[6px] px-2 text-left text-[11px] font-medium transition ${!supported ? 'cursor-not-allowed opacity-35' : ''} ${activeSubmode === mode ? 'isl-chip--active' : 'isl-chip'}`}
                                                >
                                                    {productModeLabel(mode, language)}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <div className="mt-1.5 rounded-[10px] bg-[var(--isl-surface-2)] px-2.5 py-2 text-[10px] leading-4 text-[var(--isl-ink-soft)]">
                                        {activeSubmode === 'image-to-image' && ui('按引用顺序上传参考图，最多 10 张；不写 @ 引用则不发送。', 'References are sent in order, up to 10 images. Only referenced items are sent.')}
                                        {activeSubmode === 'image-inpaint' && ui('基于参考图与局部遮罩/提示词进行像素级局部编辑。', 'Edit a localized region of the reference image using mask and prompt.')}
                                        {activeSubmode === 'image-layer-split' && ui('将参考图拆分为可独立编辑的前景、背景或透明图层。', 'Split the reference image into editable foreground, background, or alpha layers.')}
                                        {activeSubmode === 'text-to-image' && ui('只使用文字提示生成图片，不读取参考图。', 'Generate from the text prompt only; references are ignored.')}
                                    </div>
                                </div>
                            )}
                            {expandedPanel === 'parameters' && activeCapabilities && (
                                <>
                                    <div className="mb-1.5 px-1 text-[11px] font-semibold" style={{ color: 'var(--isl-ink)' }}>{ui('生成参数', 'Generation settings')}</div>
                                    <div data-testid="prompt-parameter-panel" data-density="compact" className="space-y-2 overflow-y-auto px-0.5 pb-0.5 isl-scrollbar" style={{ maxHeight: 'min(320px, calc(var(--flv-popover-max-h, 360px) - 60px))' }}>
                                        {!activeProductModel && (
                                            <div className="flex items-center justify-between gap-2 rounded-[6px] bg-[var(--isl-surface-2)] px-2 py-1.5 text-[10px] leading-4 text-[var(--isl-ink-soft)]">
                                                <span>{activeRoute ? ui('当前模型不在产品目录中，显示通用参数；实际支持以供应商为准。', 'This model is not in the catalog, so generic settings are shown. Provider support may vary.') : ui('尚未选择模型，当前显示通用参数。', 'No model selected yet; generic settings are shown.')}</span>
                                                <button type="button" className="isl-chip h-6 shrink-0 rounded-[6px] px-2 text-[10px] font-medium" onClick={() => setExpandedPanel('model')}>{ui('选择模型', 'Choose model')}</button>
                                            </div>
                                        )}
                                        {activeCapabilities.qualities.length > 0 && (
                                            <div>
                                                <div className="prompt-seglabel">{ui('画质', 'Quality')}</div>
                                                <div className="prompt-seg">
                                                    {activeCapabilities.qualities.map(quality => (
                                                        <button key={quality} type="button" onClick={() => onGenerationQualityChange?.(quality)} className={`h-7 rounded-[6px] px-2 text-[11px] font-medium ${generationQuality === quality ? 'isl-chip--active' : 'isl-chip'}`}>{quality === 'low' ? ui('低画质', 'Low') : quality === 'medium' ? ui('标准画质', 'Standard') : ui('高画质', 'High')}</button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
{activeCapabilities.resolutions.length > 0 && (
                                            <div>
                                                <div className="prompt-seglabel">{generationMode === 'video' ? ui('分辨率', 'Resolution') : ui('尺寸', 'Size')}</div>
                                                <div className="prompt-seg">
                                                    {activeCapabilities.resolutions.map(resolution => {
                                                        const disabledReason = getParamDisabledReason('resolution', resolution);
                                                        return (
                                                            <button
                                                                key={resolution}
                                                                type="button"
                                                                disabled={!!disabledReason}
                                                                title={disabledReason || undefined}
                                                                onClick={() => { if (!disabledReason) onVideoResolutionChange?.(resolution); }}
                                                                className={'h-7 rounded-[6px] px-2 text-[11px] font-medium transition ' + (disabledReason ? 'cursor-not-allowed opacity-35 ' : '') + (effectiveResolution === resolution ? 'isl-chip--active' : 'isl-chip')}
                                                            >
                                                                {resolution}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                        {activeCapabilities.aspectRatios.length > 0 && (
                                            <div>
                                                <div className="prompt-seglabel">{ui('比例', 'Aspect ratio')}</div>
                                                <div className="prompt-seg prompt-ratio-grid">
                                                    {activeCapabilities.aspectRatios.map(ratio => {
                                                        const disabledReason = getParamDisabledReason('aspectRatio', ratio);
                                                        const isActive = activeRatio === ratio && !preserveReferenceAspectRatio;
                                                        const dimClass = disabledReason ? 'cursor-not-allowed opacity-35' : preserveReferenceAspectRatio ? 'opacity-50' : '';
                                                        return (
                                                            <button
                                                                key={ratio}
                                                                type="button"
                                                                disabled={!!disabledReason}
                                                                title={disabledReason || undefined}
                                                                onClick={() => { if (!disabledReason) { setActiveRatio(ratio); onPreserveReferenceAspectRatioChange?.(false); } }}
                                                                className={'h-7 rounded-[6px] px-2 text-[11px] font-medium transition prompt-ratio-tile ' + dimClass + ' ' + (isActive ? 'isl-chip--active' : 'isl-chip')}
                                                            >
                                                                {ratio !== 'adaptive' && (() => { const [rw, rh] = String(ratio).split(':').map(Number); const scale = 14 / Math.max(rw || 1, rh || 1); return <span aria-hidden="true" className="prompt-ratio-shape" style={{ width: Math.max(5, Math.round((rw || 1) * scale)), height: Math.max(5, Math.round((rh || 1) * scale)) }} />; })()}
                                                                {ratio === 'adaptive' ? ui('自适应', 'Adaptive') : ratio}
                                                            </button>
                                                        );
                                                    })}
                                                    {(generationMode === 'image' || generationMode === 'video') && onPreserveReferenceAspectRatioChange && (
                                                        <button
                                                            type="button"
                                                            disabled={(imageReferenceChips?.length || 0) === 0}
                                                            onClick={() => { if ((imageReferenceChips?.length || 0) > 0) onPreserveReferenceAspectRatioChange?.(true); }}
                                                            title={(imageReferenceChips?.length || 0) === 0 ? ui('请先添加参考图，才能使用原始宽高比', 'Add a reference image to use its original aspect ratio') : preserveReferenceAspectRatio ? ui('恢复手动选择比例', 'Return to manual aspect ratio') : ui('使用第一张参考图的原始宽高比，自动匹配最接近的支持比例', 'Match the closest supported ratio to the first reference image')}
                                                            className={'h-7 rounded-[6px] px-2 text-[11px] font-medium transition prompt-ratio-tile ' + (preserveReferenceAspectRatio ? 'isl-chip--active' : 'isl-chip') + ((imageReferenceChips?.length || 0) === 0 ? ' cursor-not-allowed opacity-40' : '')}
                                                        >
                                                            <span aria-hidden="true" className="prompt-ratio-shape prompt-ratio-shape--original" style={{ width: 12, height: 12 }} />
                                                            {ui('原比例', 'Original')}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        )}
{generationMode === 'video' && activeCapabilities.durations.length > 0 && (
                                            <div>
                                                <div className="prompt-seglabel">{ui('视频时长', 'Duration')}</div>
                                                {(() => {
                                                    // LibTV 式：连续可选的时长用滑块；只有少数固定档位时保留分段按钮。
                                                    const durations = activeCapabilities.durations.filter(duration => duration > 0);
                                                    const allowsAuto = activeCapabilities.durations.includes(-1);
                                                    // 档位多于 3 个就用滑块 + 秒数输入；-1（不限/自适应）单独做开关，不再让滑块整体退化成按钮。
                                                    const useSlider = durations.length > 3;
                                                    if (useSlider) {
                                                        const isAuto = videoDurationSec === -1;
                                                        const current = videoDurationSec !== undefined && durations.includes(videoDurationSec) ? videoDurationSec : durations[0];
                                                        const index = Math.max(0, durations.indexOf(current));
                                                        const pick = (next: number | undefined) => { if (next !== undefined && !getParamDisabledReason('durationSec', next)) onVideoDurationSecChange?.(next); };
                                                        const nearest = (value: number) => durations.reduce((best, item) => (Math.abs(item - value) < Math.abs(best - value) ? item : best), durations[0]);
                                                        return (
                                                            <div className="prompt-duration" data-testid="prompt-duration-slider">
                                                                <input
                                                                    type="range"
                                                                    min={0}
                                                                    max={durations.length - 1}
                                                                    step={1}
                                                                    value={index}
                                                                    disabled={isAuto}
                                                                    aria-label={ui('视频时长', 'Video duration')}
                                                                    aria-valuetext={durations[index] + 's'}
                                                                    onChange={event => pick(durations[Number(event.target.value)])}
                                                                />
                                                                <span className="prompt-duration-value">
                                                                    <input
                                                                        key={isAuto ? 'auto' : current}
                                                                        type="number"
                                                                        className="prompt-duration-input"
                                                                        data-testid="prompt-duration-input"
                                                                        min={durations[0]}
                                                                        max={durations[durations.length - 1]}
                                                                        step={1}
                                                                        disabled={isAuto}
                                                                        defaultValue={isAuto ? '' : current}
                                                                        aria-label={ui('时长（秒）', 'Duration (seconds)')}
                                                                        onBlur={event => { const value = Number(event.target.value); if (event.target.value !== '' && Number.isFinite(value)) pick(nearest(value)); }}
                                                                        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                                                                    />
                                                                    <small>{ui('秒', 's')}</small>
                                                                </span>
                                                                {allowsAuto && (
                                                                    <button type="button" aria-pressed={isAuto} onClick={() => pick(isAuto ? current : -1)} title={ui('由模型自动决定时长', 'Let the model choose the length')} className={'h-7 shrink-0 rounded-[6px] px-2 text-[11px] font-medium ' + (isAuto ? 'isl-chip--active' : 'isl-chip')}>{ui('不限', 'Auto')}</button>
                                                                )}
                                                            </div>
                                                        );
                                                    }
                                                    return (
                                                        <div className="prompt-seg">
                                                            {activeCapabilities.durations.map(duration => {
                                                                const disabledReason = getParamDisabledReason('durationSec', duration);
                                                                return (
                                                                    <button
                                                                        key={duration}
                                                                        type="button"
                                                                        disabled={!!disabledReason}
                                                                        title={disabledReason || (duration === -1 ? ui('不限', 'Unlimited') : duration + ' ' + ui('秒', 'seconds'))}
                                                                        onClick={() => { if (!disabledReason) onVideoDurationSecChange?.(duration); }}
                                                                        className={'h-7 rounded-[6px] px-2 text-[11px] font-medium transition ' + (disabledReason ? 'cursor-not-allowed opacity-35 ' : '') + (videoDurationSec === duration ? 'isl-chip--active' : 'isl-chip')}
                                                                    >
                                                                        {duration === -1 ? ui('不限', 'Unlimited') : duration + 's'}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    );
                                                })()}
                                            </div>
                                        )}
                                        {generationMode === 'video' && activeCapabilities.audioControl === 'optional' && (
                                            <div>
                                                <div className="prompt-seglabel">{ui('生成音频', 'Generated audio')}</div>
                                                <div className="prompt-seg">
                                                    <button type="button" aria-pressed={videoGenerateAudio} onClick={() => onVideoGenerateAudioChange?.(true)} className={`h-7 rounded-[6px] px-2 text-[11px] font-medium ${videoGenerateAudio ? 'isl-chip--active' : 'isl-chip'}`}>{ui('开启', 'On')}</button>
                                                    <button type="button" aria-pressed={!videoGenerateAudio} onClick={() => onVideoGenerateAudioChange?.(false)} className={`h-7 rounded-[6px] px-2 text-[11px] font-medium ${!videoGenerateAudio ? 'isl-chip--active' : 'isl-chip'}`}>{ui('关闭', 'Off')}</button>
                                                </div>
                                            </div>
                                        )}
                                        {generationMode === 'video' && activeCapabilities.audioControl === 'always' && <div className="rounded-[14px] bg-[var(--isl-surface-2)] px-3 py-2 text-xs font-bold text-[var(--isl-ink-soft)]">{ui('该模型始终生成原生音频', 'This model always generates native audio.')}</div>}
                                        {activeProductModel?.id.startsWith('flovart:veo-3.1') && (activeSubmode === 'reference-to-video' || videoResolution?.toLowerCase() !== '720p') && <div className="rounded-[14px] bg-[var(--isl-mint-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--isl-mint-deep)]">{ui('当前 Veo 组合按官方约束固定为 8 秒。', 'This Veo configuration is fixed at 8 seconds by the model requirements.')}</div>}
                                        {(generationMode === 'image' || (generationMode === 'video' && allowVideoBatch)) && onBatchCountChange && (
                                            <div>
                                                <div className="prompt-seglabel">{ui('生成数量', 'Count')}</div>
                                                <div className="prompt-seg">
                                                    {[1, 2, 4].map(count => (
                                                        <button key={count} type="button" aria-pressed={batchCount === count} onClick={() => onBatchCountChange(count)} title={count === 1 ? ui('单张方案', 'One variation') : ui(`输出 ${count} 张方案`, `Generate ${count} variations`)} className={`h-7 rounded-[6px] px-2 text-[11px] font-medium ${batchCount === count ? 'isl-chip--active' : 'isl-chip'}`}>{generationMode === 'video' ? ui(`${count} 个`, `${count}`) : ui(`${count} 张`, `${count}`)}</button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                        {dynamicParameters.length > 0 && (
                                            <div className="space-y-2 border-t border-[var(--isl-border)] pt-2" data-testid="prompt-dynamic-params">
                                                <div className="prompt-seglabel">{ui('模型扩展参数', 'Model schema parameters')}</div>
                                                {dynamicParameters.map(param => {
                                                    if (param.showWhen) {
                                                        const depVal = effectiveDynamicParams[param.showWhen.key]
                                                            ?? dynamicParameters.find(item => item.key === param.showWhen?.key)?.default;
                                                        if (depVal !== param.showWhen.equals) return null;
                                                    }
                                                    const currentVal = effectiveDynamicParams[param.key] ?? param.default;
                                                    if (param.type === 'boolean') {
                                                        return (
                                                            <label key={param.key} className="prompt-advanced-row" title={param.description}>
                                                                <span>{param.label}</span>
                                                                <input
                                                                    type="checkbox"
                                                                    role="switch"
                                                                    checked={Boolean(currentVal)}
                                                                    onChange={event => setDynamicParamValue(param.key, event.target.checked)}
                                                                />
                                                            </label>
                                                        );
                                                    }
                                                    if (param.type === 'enum' && param.options?.length) {
                                                        return (
                                                            <div key={param.key}>
                                                                <div className="prompt-seglabel">{param.label}</div>
                                                                <div className="prompt-seg">
                                                                    {param.options.map(option => (
                                                                        <button
                                                                            key={String(option.value)}
                                                                            type="button"
                                                                            aria-pressed={currentVal === option.value}
                                                                            onClick={() => setDynamicParamValue(param.key, option.value)}
                                                                            className={`h-7 rounded-[6px] px-2 text-[11px] font-medium ${currentVal === option.value ? 'isl-chip--active' : 'isl-chip'}`}
                                                                        >
                                                                            {option.label || String(option.value)}
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        );
                                                    }
                                                    return (
                                                        <label key={param.key} className="flex items-center justify-between gap-2 text-[11px] text-[var(--isl-ink-soft)]" title={param.description}>
                                                            <span className="shrink-0 font-medium">{param.label}</span>
                                                            <input
                                                                type={param.type === 'number' ? 'number' : 'text'}
                                                                min={param.min}
                                                                max={param.max}
                                                                step={param.step}
                                                                value={currentVal === undefined ? '' : String(currentVal)}
                                                                onChange={event => setDynamicParamValue(
                                                                    param.key,
                                                                    param.type === 'number' ? Number(event.target.value) : event.target.value,
                                                                )}
                                                                className="isl-well h-7 w-28 px-2 text-xs text-[var(--isl-ink)] outline-none"
                                                            />
                                                        </label>
                                                    );
                                                })}
                                            </div>
                                        )}
                                        {(activeCapabilities.supportsWebSearch || activeCapabilities.supportsRealPersonCheck) && (
                                            <div className="prompt-advanced" data-testid="prompt-advanced-inline">
                                                <div className="prompt-seglabel">{ui('高级设置', 'Advanced')}</div>
                                                {activeCapabilities.supportsWebSearch && (
                                                    <label className="prompt-advanced-row">
                                                        <span>{ui('联网搜索', 'Web search')}</span>
                                                        <input type="checkbox" role="switch" checked={!!webSearchEnabled} onChange={event => onWebSearchToggle?.(event.target.checked)} />
                                                    </label>
                                                )}
                                                {activeCapabilities.supportsRealPersonCheck && (
                                                    <label className="prompt-advanced-row">
                                                        <span>{ui('真人素材预检测', 'Real-person content check')}</span>
                                                        <input type="checkbox" role="switch" checked={!!realPersonCheckEnabled} onChange={event => onRealPersonCheckToggle?.(event.target.checked)} />
                                                    </label>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                            {expandedPanel === 'parameters' && !activeCapabilities && (
                                <div className="flex flex-col items-start gap-2 px-1 py-1" data-testid="prompt-parameter-empty">
                                    <div className="text-[11px] leading-4" style={{ color: 'var(--isl-ink-soft)' }}>{ui('先选一个模型，才能设置比例、尺寸和时长。', 'Pick a model to set ratio, size, and duration.')}</div>
                                    <button type="button" className="isl-chip h-7 rounded-[6px] px-2.5 text-[11px] font-medium" onClick={() => setExpandedPanel('model')}>{ui('选择模型', 'Choose model')}</button>
                                </div>
                            )}
                            {expandedPanel === 'more' && (
                                <>
                                    {activeProductModel && activeCapabilities && (activeCapabilities.supportsWebSearch || activeCapabilities.supportsRealPersonCheck) && (
                                        <div className="mb-2 space-y-1 border-b border-[var(--isl-border)] pb-2">
                                            <div className="px-1 pb-1 text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--isl-ink-soft)' }}>{ui('高级选项', 'Advanced options')}</div>
                                            {activeCapabilities.supportsWebSearch && (
                                                <button type="button" onClick={() => onWebSearchToggle?.(!webSearchEnabled)} className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs font-bold transition-colors hover:bg-[var(--isl-surface-2)] ${webSearchEnabled ? 'text-[var(--isl-mint-deep)]' : ''}`}><span>{ui('联网搜索', 'Web search')}</span><span>{webSearchEnabled ? 'ON' : 'OFF'}</span></button>
                                            )}
                                            {activeCapabilities.supportsRealPersonCheck && (
                                                <button type="button" onClick={() => onRealPersonCheckToggle?.(!realPersonCheckEnabled)} className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs font-bold transition-colors hover:bg-[var(--isl-surface-2)] ${realPersonCheckEnabled ? 'text-[var(--isl-mint-deep)]' : ''}`}><span>{ui('真人素材预检测', 'Real-person content check')}</span><span>{realPersonCheckEnabled ? 'ON' : 'OFF'}</span></button>
                                            )}
                                        </div>
                                    )}
                                    <div className="px-1 pb-1 text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--isl-ink-soft)' }}>{ui('更多操作', 'More options')}</div>
                                    {onAutoEnhanceToggle && (
                                        <button type="button" aria-pressed={isAutoEnhanceEnabled} onClick={onAutoEnhanceToggle} title={ui('开启后每次生成前自动用 LLM 优化提示词', 'Automatically enhance the prompt with an LLM before each generation')} className={'mb-1 flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs font-bold transition-colors hover:bg-[var(--isl-surface-2)]' + (isAutoEnhanceEnabled ? ' text-[var(--isl-mint-deep)]' : '')}><span>{ui('生成前自动润色', 'Auto-enhance before generating')}</span><span>{isAutoEnhanceEnabled ? 'ON' : 'OFF'}</span></button>
                                    )}
                                    {isSeedanceVideoModel && !activeProductModel && (
                                        <div className="mx-1 mb-2 rounded-[18px] border-[1.5px] p-3" style={{ borderColor: 'var(--isl-border)', background: 'var(--isl-surface-2)' }}>
                                            <div className="flex items-center justify-between gap-3">
                                                <div>
                                                    <div className="text-xs font-bold" style={{ color: 'var(--isl-ink)' }}>{ui('Seedance 视频参数', 'Seedance video settings')}</div>
                                                    <div className="mt-0.5 text-[10px]" style={{ color: 'var(--isl-ink-soft)' }}>{ui('分辨率、声音、水印', 'Resolution, audio, watermark')}</div>
                                                </div>
                                                {isSeedanceFastModel && (
                                                    <span className="rounded-full px-2 py-1 text-[10px] font-bold" style={{ color: 'var(--isl-sun-deep)', background: 'rgba(251,191,36,0.14)' }}>
                                                        {ui('Fast 最高 720p', 'Fast: up to 720p')}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="mt-3">
                                                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: 'var(--isl-ink-soft)' }}>{ui('分辨率', 'Resolution')}</div>
                                                <div className="flex flex-wrap gap-1.5">
                                                    {SEEDANCE_RESOLUTIONS.map(resolution => {
                                                        const disabled = isSeedanceFastModel && resolution === '1080p';
                                                        return (
                                                            <button
                                                                key={resolution}
                                                                type="button"
                                                                disabled={disabled}
                                                                onClick={() => onVideoResolutionChange?.(resolution)}
                                                                className={`rounded-[12px] px-2 py-1.5 text-xs font-bold transition ${disabled ? 'cursor-not-allowed opacity-35' : ''} ${effectiveResolution === resolution ? 'isl-chip--active' : 'isl-chip'}`}
                                                                title={disabled ? ui('Fast 模型不支持 1080p，会自动降到 720p', 'Fast does not support 1080p; it will use 720p.') : resolution}
                                                            >
                                                                {resolution}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                            <div className="mt-3 grid grid-cols-2 gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => onVideoGenerateAudioChange?.(!videoGenerateAudio)}
                                                    className={`rounded-[12px] px-3 py-2 text-left text-xs font-bold transition ${videoGenerateAudio ? 'isl-chip--active' : 'isl-chip'}`}
                                                    aria-pressed={videoGenerateAudio}
                                                >
                                                    {ui('生成声音', 'Audio')} {videoGenerateAudio ? 'ON' : 'OFF'}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onVideoWatermarkChange?.(!videoWatermark)}
                                                    className={`rounded-[12px] px-3 py-2 text-left text-xs font-bold transition ${videoWatermark ? 'isl-chip--active' : 'isl-chip'}`}
                                                    aria-pressed={videoWatermark}
                                                >
                                                    {ui('水印', 'Watermark')} {videoWatermark ? 'ON' : 'OFF'}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                    <div className="space-y-1">
                                        {userApiKeys.length > 0 && (
                                            <MenuOptionButton
                                                label={ui(`AI 服务 · ${userApiKeys.length} 个`, `AI services · ${userApiKeys.length}`)}
                                                description={userApiKeys.find(k => k.isDefault)?.name || ui('点击打开设置管理访问凭证与模型路线', 'Open Settings to manage credentials and model routes')}
                                                onClick={() => { onOpenSettings?.(); setExpandedPanel(null); }}
                                            />
                                        )}
                                        {canOpenReferencePicker && (
                                            <MenuOptionButton
                                            label={ui('添加工作流参考', 'Add workflow reference')}
                                            description={ui('从工作流节点、资产管理或本地上传', 'From a workflow node, asset library, or local file')}
                                                onClick={() => {
                                                    setReferencePickerOpen(true);
                                                    setExpandedPanel(null);
                                                }}
                                            />
                                        )}

                                        {onLockCharacterFromSelection && (
                                            <MenuOptionButton
                                                label={ui('从当前选择锁定角色', 'Lock character from selection')}
                                                description={canLockCharacter ? ui('把当前图片保存为后续生成参考', 'Save the selected image as a future generation reference') : ui('先选中一张图片元素', 'Select an image element first')}
                                                onClick={() => onLockCharacterFromSelection()}
                                            />
                                        )}

                                        {characterLocks.length > 0 && (
                                            <>
                                                <div className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#98A2B3]">{ui('角色锁定', 'Character lock')}</div>
                                                <MenuOptionButton label={ui('不使用角色锁定', 'No character lock')} active={activeCharacterLockId == null} onClick={() => onSetActiveCharacterLock?.(null)} />
                                                {characterLocks.map(lock => <MenuOptionButton key={lock.id} label={lock.name} active={activeCharacterLockId === lock.id} onClick={() => onSetActiveCharacterLock?.(lock.id)} />)}
                                            </>
                                        )}

                                        {variant !== 'inline' && (
                                            <MenuOptionButton label={ui('保存当前提示词', 'Save current prompt')} description={ui('存成一个可复用效果', 'Save as a reusable effect')} onClick={handleSaveEffect} />
                                        )}

                                        {userEffects.length > 0 && (
                                            <div className="max-h-40 space-y-1 overflow-y-auto pt-2 pr-1">
                                                {userEffects.map(effect => (
                                                    <div key={effect.id} className="flex items-center gap-2 rounded-2xl px-3 py-2" style={{ background: 'var(--isl-surface-2)' }}>
                                                        <button
                                                            type="button"
                                                            className="min-w-0 flex-1 text-left"
                                                            onClick={() => {
                                                                replacePrompt(effect.value);
                                                                setExpandedPanel(null);
                                                            }}
                                                        >
                                                            <div className="truncate text-sm font-bold" style={{ color: 'var(--isl-ink)' }}>{effect.name}</div>
                                                            <div className="truncate text-xs" style={{ color: 'var(--isl-ink-soft)' }}>{effect.value}</div>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => onDeleteUserEffect(effect.id)}
                                                            className="flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-black/5"
                                                            style={{ color: 'var(--isl-ink-soft)' }}
                                                            title={ui('删除已保存提示词', 'Delete saved prompt')}
                                                        >
                                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                                <path d="M18 6 6 18" />
                                                                <path d="m6 6 12 12" />
                                                            </svg>
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {editorReferenceItems.length > 0 && (
                                            <div className="rounded-2xl px-3 py-3 text-sm" style={{ background: 'var(--isl-surface-2)', color: 'var(--isl-ink-soft)' }}>
                                                {ui('在输入框里输入 ', 'Type ')}<span className="font-bold" style={{ color: 'var(--isl-mint-deep)' }}>@</span>{ui('，可直接引用工作流节点或资产。', ' to reference workflow nodes or assets.')}
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                            {expandedPanel === 'batch' && onBatchCountChange && (
                                <div className="flex flex-col items-center px-1">
                                    <div className="mb-1.5 px-1 text-[11px] font-semibold" style={{ color: 'var(--isl-ink)' }}>{ui('批量方案数量', 'Number of variations')}</div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {[1, 2, 4].map(count => {
                                            const active = batchCount === count;
                                            return (
                                                <button
                                                    key={count}
                                                    type="button"
                                                    onClick={() => { onBatchCountChange(count); setExpandedPanel(null); }}
                                                    className={`flex h-8 w-[76px] items-center justify-center rounded-[6px] px-2 text-xs font-semibold transition ${active ? 'isl-chip--active' : 'isl-chip'}`}
                                                    style={active ? undefined : { color: 'var(--isl-ink-soft)' }}
                                                    aria-pressed={active}
                                                    title={count === 1 ? ui('单张方案', 'One variation') : ui(`输出 ${count} 张方案`, `Generate ${count} variations`)}
                                                >
                                                    ×{count}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                            </div>
                        </div>
                    </ResponsivePopover>
                )}

                <div className={'relative flex items-center gap-2 ' + (compactMode ? 'px-2.5 pb-2 pt-1' : 'px-3 pb-3 pt-1.5')}>
                    <div className="min-w-0 flex-1 overflow-hidden">
                        <div className="flex flex-nowrap items-center gap-1 overflow-hidden">
                            {!hideGenerationOptions && (() => {
                                const keyCount = userApiKeys.length;
                                if (keyCount === 0) {
                                    return (
                                        <button
                                            type="button"
                                            onClick={onOpenSettings}
                                            className={`${triggerClass} shrink-0 ${compactMode ? 'h-7 w-7 px-0 text-[11px]' : 'h-8 px-3 text-xs'}`}
                                            style={{ color: 'var(--isl-ink)', opacity: 0.55 }}
                                            aria-label={t('promptBarExtra.configureService')}
                                            title={t('promptBarExtra.noServiceTitle')}
                                        >
                                            <KeyRound size={14} aria-hidden="true" /><span className={compactMode ? 'sr-only' : 'ml-1'}>{t('promptBarExtra.noServiceChip')}</span>
                                        </button>
                                    );
                                }
                                return null;
                            })()}

                            {/* 模型按钮宽度跟随内容（2026-12-10 用户：「自动判断这些模型还是挺不错的，但 UI 不够响应式布局」）：
                                外层不写固定宽度 / min-width，短名（GPT）后面不再空出一截，「文生图 · 1:1 · 1K」紧跟按钮、间距统一由行的 gap 决定。
                                长名由文字 span 的 max-w + truncate 截断，title 给全名；行太窄时只有这颗按钮会收缩。
                                未选模型的占位「视频模型 / 图片模型」不截断（shrink-0），保持 TapNow 对照 #16「不被挤成『选择…』」。 */}
                            {!hideGenerationOptions && <div className="prompt-model-trigger relative inline-flex min-w-0 shrink">
                                <button type="button" aria-haspopup="dialog" aria-expanded={expandedPanel === 'model'} onClick={event => togglePanel('model', event.currentTarget)} className={triggerClass + ' min-w-0 max-w-full ' + (expandedPanel === 'model' ? activeTriggerClass : '')} title={policy.modelLabelForMode() || (videoLikeMode ? ui('选择视频模型', 'Choose video model') : ui('选择图片模型', 'Choose image model'))}>
                                    <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: activeRoute ? 'var(--isl-mint)' : 'var(--isl-ink-ghost)' }} />
                                    <span className={'max-w-[150px] truncate font-semibold text-[var(--isl-ink)] ' + (policy.modelShortLabelForMode() ? 'min-w-0' : 'shrink-0')}>{policy.modelShortLabelForMode() || (videoLikeMode ? ui('视频模型', 'Video model') : ui('图片模型', 'Image model'))}</span>
                                    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-60"><path d="m6 9 6 6 6-6" /></svg>
                                </button>
                            </div>}

                            {!hideGenerationOptions && generationMode === 'video' && PROMPT_VIDEO_MODE_ORDER.length > 1 && (
                                <button type="button" aria-haspopup="dialog" aria-expanded={expandedPanel === 'submode'} onClick={event => togglePanel('submode', event.currentTarget)} className={`${triggerClass} shrink-0 ${expandedPanel === 'submode' ? activeTriggerClass : ''}`} title={ui('视频生成方式', 'Video generation mode')}>
                                    <span>{productModeLabel(activeSubmode, language)}</span>

                                </button>
                            )}

                            {!hideGenerationOptions && generationMode === 'image' && routedImageModes.length > 1 && (
                                <button type="button" aria-haspopup="dialog" aria-expanded={expandedPanel === 'submode'} onClick={event => togglePanel('submode', event.currentTarget)} className={`${triggerClass} shrink-0 ${expandedPanel === 'submode' ? activeTriggerClass : ''}`} title={ui('图片生成方式', 'Image generation mode')}>
                                    <span>{productModeLabel(activeSubmode, language)}</span>

                                </button>
                            )}

                            {!hideGenerationOptions && generationMode !== 'text' && (
                                <button type="button" aria-haspopup="dialog" aria-expanded={expandedPanel === 'parameters'} onClick={event => togglePanel('parameters', event.currentTarget)} className={triggerClass + ' shrink-0 whitespace-nowrap' + (expandedPanel === 'parameters' ? ' ' + activeTriggerClass : '')} title={ui('生成参数', 'Generation settings')} data-summary={paramSummary || undefined}>
                                    <svg aria-hidden="true" className="shrink-0" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></svg>
                                    <span className="prompt-param-chip__label">{paramChipLabel || ui('参数', 'Settings')}</span>
                                </button>
                            )}
                            {!hideGenerationOptions && renderOptionsExtra?.(triggerClass)}

                        </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                            {!hideGenerationOptions && <button
                                type="button"
                                onClick={() => void handlePolishPrompt()}
                                disabled={!onEnhancePrompt || !prompt.trim() || enhanceBusy}
                                title={ui('润色提示词（结果写回输入框，可还原）', 'Enhance prompt (written back, can be restored)')}
                                className={triggerClass + ' shrink-0 disabled:cursor-not-allowed disabled:opacity-40' + (enhancePhase === 'polishing' ? ' animate-pulse' : '')}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3Z" />
                                </svg>
                                <span className="sr-only">{ui('润色提示词', 'Enhance prompt')}</span>
                            </button>}

                            {!hideGenerationOptions && <button type="button" onClick={() => void handleTranslatePrompt()} disabled={!onEnhancePrompt || !prompt.trim() || enhanceBusy} className={triggerClass + ' shrink-0 disabled:cursor-not-allowed disabled:opacity-40'} title={ui('翻译提示词', 'Translate prompt')}>
                                <span className="text-sm font-black">{enhancePhase === 'translating' ? '…' : ui('译', 'EN')}</span><span className="sr-only">{ui('翻译提示词', 'Translate prompt')}</span>
                            </button>}
                            {preEditPrompt != null && (
                                <button type="button" onClick={handleRevertTranslate} className={`${triggerClass} shrink-0`} title={ui('还原到润色/翻译前的提示词', 'Restore prompt before enhance/translate')}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-15-6.7L3 13" /></svg>
                                    <span className="sr-only">{ui('还原提示词', 'Restore prompt')}</span>
                                </button>
                            )}

                            {!hideGenerationOptions && <div className="relative">
                                <button type="button" aria-haspopup="dialog" aria-expanded={expandedPanel === 'more'} aria-label={ui('更多操作', 'More options')} onClick={event => togglePanel('more', event.currentTarget)} className={`${triggerClass} shrink-0 ${expandedPanel === 'more' ? activeTriggerClass : ''}`} title={ui('更多操作', 'More options')}>
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
                                </button>
                            </div>}
                        {!hideGenerationOptions && activeProductModel && (
                            <div className="flex h-8 shrink-0 items-center px-2.5 text-[11px] font-bold" title={providerUsageLabel ? ui('供应商返回的本次用量', 'Usage reported by provider') : estimatedCostLabel ? ui('按当前 API Key 计价规则估算；最终以供应商账单或 Token 回执为准', 'Estimated from the current API key pricing; provider billing or token usage is final') : ui('当前 API Key 尚未配置可计算的计价规则', 'No pricing rule is configured for the current API key')}>
                                <span className="inline-flex items-center gap-1" style={{ color: providerUsageLabel || estimatedCostLabel ? 'var(--isl-ink-soft)' : 'var(--isl-ink-ghost)' }}><svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /></svg>{providerUsageLabel || estimatedCostLabel || '--'}</span>
                            </div>
                        )}

                        {error && onRetry && (
                            <button
                                type="button"
                                onClick={() => onRetry()}
                                className={`${triggerClass} ${compactMode ? 'h-9 px-3 text-xs' : 'h-10 px-4 text-sm'}`}
                                style={{ color: 'var(--isl-coral-deep)' }}
                                title={isSeedanceVideoModel ? ui('创建新的 Seedance 任务，可能再次扣费', 'Create a new Seedance task; this may use credits again') : ui('使用相同参数重新生成', 'Generate again with the same settings')}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 4v6h6"/><path d="M3.5 16.5A9 9 0 1 0 2 12"/></svg>
                                <span className="ml-1">{t('promptBarExtra.retry')}</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => {
                                if (isLoading && onStop) onStop();
                                else if (setupRequired) onOpenSettings?.();
                                else if (promptReady && readyState !== 'missing-key' && !videoInputRequirement) void handleEditorSubmit();
                            }}
                            disabled={(isLoading && !onStop) || (!isLoading && (setupRequired ? false : (!promptReady || readyState === 'missing-key' || Boolean(videoInputRequirement))))}
                            aria-label={isLoading && onStop ? (isSeedanceVideoModel ? t('promptBarExtra.stopSeedance') : t('promptBarExtra.stopGeneration')) : setupRequired ? setupLabel : runLabel || t('promptBar.generate')}
                            title={isLoading && onStop ? (isSeedanceVideoModel ? t('promptBarExtra.stopSeedanceTitle') : t('promptBarExtra.stopGeneration')) : setupRequired ? ui(`${setupLabel}以开始生成`, `${setupLabel} to start generation`) : localizedVideoInputRequirement || runLabel || t('promptBar.generate')}
                            className="isl-go prompt-go h-9 w-9 min-w-9 rounded-full p-0"
                        >
                            {isLoading && !onStop ? (
                                <svg className="h-3.5 w-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                                    <circle className="opacity-30" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                    <path className="opacity-80" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" />
                                </svg>
                            ) : isLoading ? (
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
                            ) : (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>
                            )}
                        </button>
                    </div>
                </div>
            </div>
            <AssetReferencePicker
                open={referencePickerOpen}
                language={language}
                workflowItems={referenceItems}
                connectedIds={imageReferenceChips?.map(chip => chip.id)}
                library={assetLibrary}
                onClose={() => setReferencePickerOpen(false)}
                onSelectWorkflow={onSelectWorkflowReference}
                onSelectAsset={onSelectAsset}
                onUploadFiles={addReferenceFiles}
            />
        </div>
    );
};
