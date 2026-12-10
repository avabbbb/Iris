import { AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, ArrowUpToLine, AudioLines, ChevronsDown, ChevronsUp, Copy, CornerDownRight, Crop, Download, Eraser, Expand, FastForward, FilePenLine, Frame, Grid2x2, Group, Layers, Layers3, Lock, Maximize2, MessageSquareText, Pin, Play, RefreshCw, RotateCw, ScanLine, ScanText, Scissors, SlidersHorizontal, SplitSquareHorizontal, Square, Trash2, Ungroup, Unlock, ZoomIn, Gauge, PenTool } from 'lucide-react';
import { AlignHorizontalSpaceAround, AlignVerticalSpaceAround, Bot, Box, Camera, Focus, LayoutGrid, Mic, Mountain, Music, Sparkles, StretchHorizontal, StretchVertical, Space, UserRound } from 'lucide-react';
import { sequencedFileNames, type WorkflowAlignment, type WorkflowArrangeLayout, type WorkflowDistributeAxis } from './arrange';
import { useRef, useState } from 'react';
import { MessageSquarePlus, MoreHorizontal, Star, Brush, Aperture, Tag, X, FileText, Contrast, Sun, Wand2 } from 'lucide-react';
import { WORKFLOW_FLIP_PROMPT_EVENT } from './WorkflowNodePromptFace';
import { getVideoPlayhead } from './videoPlayhead';
import { saveMediaUrl } from '../../services/desktopNetwork';
import { WorkflowToolbarActions, WorkflowToolbarMenu, WorkflowToolbarShell, type WorkflowToolbarAction } from './WorkflowToolbarPrimitives';
import { useWorkflowMediaUrl } from './media';
import { WORKFLOW_NODE_TOOL_LABELS } from './nodeToolCatalog';
import type { WorkflowNode, WorkflowNodeColorTag } from './types';
import { WORKFLOW_TAG_SWATCHES } from './nodeColorTags';
import { WORKFLOW_TEXT_ASSET_KINDS, canGenerateTextAssets, type WorkflowTextAssetKind } from './textAssets';
import { planNodeToolbar, type NodeToolbarSlot } from './nodeToolbarLayout';
import { isRetryableGenerationError } from '../../services/generationErrorKind';


type Alignment = WorkflowAlignment;

export interface WorkflowImageToolHandlers {
  crop?: (id: string) => void;
  filter?: (id: string) => void;
  localCutoutQa?: (id: string) => void;
  upscale?: (id: string) => void;
  removeBackground?: (id: string) => void;
  outpaint?: (id: string) => void;
  mask?: (id: string) => void;
  splitLayers?: (id: string) => void;
  rotate?: (id: string) => void;
  splitGrid?: (id: string) => void;
  vectorize?: (id: string) => void;
  layer?: (id: string) => void;
  /** 打光（重新打光，调用图片编辑模型，花钱前确认）。 */
  relight?: (id: string) => void;
  storyboard?: (ids: string[]) => void;
}

export type WorkflowAvSplitAudio = 'full' | 'vocals' | 'background';

export interface WorkflowVideoToolHandlers {
  trim?: (id: string) => void;
  avSplit?: (id: string, audio?: WorkflowAvSplitAudio) => void;
  merge?: (ids: string[]) => void;
  extractFrame?: (id: string, position: 'first' | 'current' | 'last', currentTimeSec?: number) => void;
  extractFrameAt?: (id: string) => void;
  /** TapNow 智能拆条：本地镜头切点识别并拆分为独立视频节点。 */
  smartSplit?: (id: string) => void;
  /** TapNow 延长镜头：非破坏性派生连线延长视频节点。 */
  extend?: (id: string) => void;
  /** TapNow 视频重拍：非破坏性派生重拍视频节点。 */
  retake?: (id: string) => void;
}

export interface WorkflowAudioToolHandlers {
  trim?: (id: string) => void;
  speed?: (id: string) => void;
  pitch?: (id: string) => void;
  stemSplit?: (id: string) => void;
}

// LibTV 式：常用媒体工具直接带文字露出，其余收进「更多」。
const PRIMARY_KEYS = new Set(['discuss-agent', 'focus-region-agent', 'local-cutout-qa', 'video-smart-split', 'stop', 'run', 'copy', 'group', 'execute-group', 'ungroup', 'add-to-agent', 'export-selection', 'delete', 'upscale', 'remove-background', 'split', 'reverse-prompt', 'video-trim', 'video-merge']);
const ARRANGE_GAPS = [0, 16, 24, 48, 96] as const;
// LibTV 式：下载 / 放大预览放在工具条最右侧，只显示图标。
const ICON_KEYS = new Set(['download', 'preview']);
const TEXT_ASSET_ICONS: Record<WorkflowTextAssetKind, typeof Box> = { character: UserRound, scene: Mountain, prop: Box };
const TOOL_LABELS_EN: Record<string, string> = {
  crop: 'Crop', upscale: 'Upscale', 'remove-background': 'Remove background', 'split-layers': 'Split layers', rotate: 'Rotate / flip',
  'split-grid': 'Split grid', 'video-trim': 'Trim video', 'video-merge': 'Merge videos', 'audio-trim': 'Trim audio', 'audio-speed': 'Audio speed', 'audio-stem-split': 'Split stems',
};

export function WorkflowNodeToolbar({ nodes, onSetColorTag, onCopy, onDelete, onExport, onRun, onStop, onPromptFocus, onSaveMedia, onReversePrompt, onReplaceMedia, onToggleFreeResize, onToggleLock, onTogglePin, onAlign, onDistribute, onLayer, onGroup, onUngroup, onExecuteGroup, onArrange, onSequencedExport, onDiscussWithAgent, onAddToAgent, onFocusRegionForAgent, onAnnotate, onGenerateAsset, onMergeNotePrompt, onToggleGrayscale, toolHints, onPreviewMedia, onFrameSelection, imageTools, imageToolBusy = false, videoTools, videoToolBusy = false, audioTools, audioToolBusy = false, language = 'zho', availableWidth }: {
  nodes: WorkflowNode[];
  /** TapNow 「标签」：颜色标签（与右键菜单同一份数据 metadata.colorTag）；钉选也收在这里。 */
  onSetColorTag?: (ids: string[], tag: WorkflowNodeColorTag | undefined) => void;
  onCopy: (ids: string[]) => void;
  onDelete: (ids: string[]) => void;
  onExport?: (nodes: WorkflowNode[]) => void;
  onRun?: (id: string) => void;
  onStop?: (id: string) => void;
  onPromptFocus?: (id: string) => void;
  onSaveMedia?: (id: string) => void;
  onReversePrompt?: (id: string, mediaUrl: string) => void;
  onReplaceMedia?: (id: string, file: File) => void;
  onToggleFreeResize?: (id: string) => void;
  onToggleLock?: (ids: string[]) => void;
  onTogglePin?: (ids: string[]) => void;
  onAlign?: (alignment: Alignment) => void;
  onDistribute?: (direction: WorkflowDistributeAxis) => void;
  onLayer?: (position: 'front' | 'back') => void;
  onGroup?: (ids: string[]) => void;
  onUngroup?: (ids: string[]) => void;
  onExecuteGroup?: (ids: string[]) => void;
  /** 打组排列：网格 / 一行 / 一列，按阅读顺序，锁定节点不动。 */
  onArrange?: (ids: string[], layout: WorkflowArrangeLayout, gap: number) => void;
  /** 按排列顺序批量下载，文件名 prefix_01、prefix_02… */
  onSequencedExport?: (ids: string[], prefix: string) => void;
  /** 选区旁放一张 Agent 会话卡，选中素材绑定为这一轮的引用。 */
  onDiscussWithAgent?: (ids: string[]) => void;
  onAddToAgent?: (ids: string[]) => void;
  /** 圈选局部区域给 Agent（打开 ReferenceRegionPopover → 将归一化坐标 + 节点注入 Agent 上下文）。 */
  onFocusRegionForAgent?: (id: string) => void;
  /** 圈画：进入画笔标注模式，笔画编号 + 指令气泡发给 Agent（C3）。未接线时不显示。 */
  onAnnotate?: (id: string) => void;
  /** 文本节点「生成资产」：派生一个连好线的图片生成节点（不自动运行）。 */
  onGenerateAsset?: (id: string, kind: WorkflowTextAssetKind) => void;
  /** 旧文本提示词节点迁移后，把备注内容一次性并入下游节点 prompt。 */
  onMergeNotePrompt?: (id: string) => void;
  /** 灰度图：一键原地切换（滤镜 grayscale 100% ↔ 0），不生成新图、不花钱，可撤销。 */
  onToggleGrayscale?: (id: string) => void;
  /** Readiness reasons keyed by toolbar action; disabled actions expose the hint. */
  toolHints?: Partial<Record<'reverse-prompt' | 'split' | 'upscale' | 'remove-background' | 'splitGrid' | 'outpaint' | 'mask' | 'vectorize' | 'annotate' | 'relight' | 'restyle' | 'move-object' | 'layer', string>>;
  onPreviewMedia?: (id: string) => void;
  /** 聚焦选中节点（Frame Selection，快捷键 F）。 */
  onFrameSelection?: () => void;
  // 设计元素：多选形状做布尔运算；画板按自动布局排列内部节点。
  imageTools?: WorkflowImageToolHandlers;
  imageToolBusy?: boolean;
  videoTools?: WorkflowVideoToolHandlers;
  videoToolBusy?: boolean;
  audioTools?: WorkflowAudioToolHandlers;
  audioToolBusy?: boolean;
  language?: 'en' | 'zho';
  /** 单个图片 / 视频节点：工具条最多能占多宽（屏幕 px，≈ 节点在屏幕上的宽度）。不给 = 不受限，常用动作全部带文字。 */
  availableWidth?: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [arrangeGap, setArrangeGap] = useState<number>(24);
  const [namingOpen, setNamingOpen] = useState(false);
  const [namePrefix, setNamePrefix] = useState('');
  // Hook 必须在任何提前 return 之前无条件调用；nodes 为空时入参为 undefined。
  const node = nodes.length === 1 ? nodes[0] : null;
  const media = node && (node.type === 'image' || node.type === 'video' || node.type === 'audio') ? node : null;
  const mediaUrl = useWorkflowMediaUrl(media?.metadata.storageKey, media?.metadata.href, media?.metadata.artifactRef).url;
  // 有媒体来源就显示媒体工具；mediaUrl 仍在解析（大文件/远端）时置灰，避免工具栏只剩「复制节点」。
  const hasMediaSource = Boolean(media && (media.metadata.storageKey || media.metadata.href || media.metadata.artifactRef?.taskId));
  const mediaPending = hasMediaSource && !mediaUrl;
  if (!nodes.length) return null;
  const ids = nodes.map(node => node.id);
  const selectedMedia = nodes.filter(item => item.type === 'image' || item.type === 'video' || item.type === 'audio');
  const advancedToolBusy = imageToolBusy || node?.metadata.status === 'loading';
  const en = language === 'en';
  const L = (zh: string, enText: string) => (en ? enText : zh);
  const toolLabel = (key: keyof typeof WORKFLOW_NODE_TOOL_LABELS) => (en ? TOOL_LABELS_EN[key] || WORKFLOW_NODE_TOOL_LABELS[key] : WORKFLOW_NODE_TOOL_LABELS[key]);
  const actions: Array<WorkflowToolbarAction | null | false | undefined> = [
    onFrameSelection && { key: 'frame-selection', label: L('聚焦选中 (F)', 'Frame selection (F)'), icon: <Focus size={18} />, onClick: () => onFrameSelection() },
    onDiscussWithAgent && nodes.some(item => item.type !== 'plugin:agent-session') && { key: 'discuss-agent', label: L('与 Agent 讨论', 'Discuss with Agent'), icon: <MessageSquarePlus size={18} />, onClick: () => onDiscussWithAgent(ids) },
    { key: 'copy', label: L('复制', 'Copy'), icon: <Copy size={18} />, onClick: () => onCopy(ids) },
    nodes.length > 1 && onGroup && { key: 'group', label: L('打组 (Ctrl+G)', 'Group (Ctrl+G)'), icon: <Group size={18} />, onClick: () => onGroup(ids) },
    nodes.length > 1 && onExecuteGroup && { key: 'execute-group', label: L('整组执行', 'Run group'), icon: <Play size={18} />, onClick: () => onExecuteGroup(ids) },
    onUngroup && nodes.some(n => (nodes.length > 1 && n.batchId) || (n.type === 'subgraph' && n.metadata.groupKind === 'group')) && { key: 'ungroup', label: L('取消打组', 'Ungroup'), icon: <Ungroup size={18} />, onClick: () => onUngroup(ids) },
    nodes.length > 1 && selectedMedia.length > 0 && onExport && { key: 'export-selection', label: L('批量导出所选媒体', 'Export selected media'), icon: <Download size={18} />, onClick: () => onExport(nodes) },
    (nodes.length > 1 || Boolean(node)) && onAddToAgent && nodes.some(item => item.type !== 'plugin:agent-session') && { key: 'add-to-agent', label: L('添加到 Agent', 'Add to Agent'), short: L('加到 Agent', 'To Agent'), icon: <Bot size={18} />, onClick: () => onAddToAgent(ids) },
    node?.type === 'image' && hasMediaSource && onFocusRegionForAgent && { key: 'focus-region-agent', label: L('圈选区域', 'Focus region'), icon: <ScanLine size={18} />, onClick: () => onFocusRegionForAgent(node.id) },
    nodes.length > 1 && onArrange && { key: 'arrange-grid', label: L('网格排列', 'Arrange in grid'), icon: <LayoutGrid size={18} />, onClick: () => onArrange(ids, 'grid', arrangeGap) },
    nodes.length > 1 && onArrange && { key: 'arrange-row', label: L('横向排成一行', 'Arrange in a row'), icon: <StretchVertical size={18} />, onClick: () => onArrange(ids, 'row', arrangeGap) },
    nodes.length > 1 && onArrange && { key: 'arrange-column', label: L('纵向排成一列', 'Arrange in a column'), icon: <StretchHorizontal size={18} />, onClick: () => onArrange(ids, 'column', arrangeGap) },
    nodes.length > 1 && onArrange && { key: 'arrange-gap', label: L('排列间距 ', 'Arrange gap ') + arrangeGap + 'px', icon: <Space size={18} />, onClick: () => setArrangeGap(gap => ARRANGE_GAPS[(ARRANGE_GAPS.indexOf(gap as typeof ARRANGE_GAPS[number]) + 1) % ARRANGE_GAPS.length]) },
    nodes.length > 1 && selectedMedia.length > 0 && onSequencedExport && { key: 'sequenced-export', label: L('按顺序批量下载…', 'Download in order…'), icon: <Download size={18} />, active: namingOpen, onClick: () => setNamingOpen(open => !open) },
    onLayer && { key: 'front', label: L('移到最前', 'Bring to front'), icon: <ChevronsUp size={18} />, onClick: () => onLayer('front') },
    onLayer && { key: 'back', label: L('移到最后', 'Send to back'), icon: <ChevronsDown size={18} />, onClick: () => onLayer('back') },
    (media?.type === 'image' || media?.type === 'video') && hasMediaSource && Boolean(media.metadata.prompt?.trim()) && { key: 'prompt-face', label: L('提示词', 'Prompt'), hint: L('翻到背面看 / 改提示词', 'Flip to see or edit the prompt'), icon: <FileText size={18} />, onClick: () => window.dispatchEvent(new CustomEvent(WORKFLOW_FLIP_PROMPT_EVENT, { detail: media.id })) },
    node && onPromptFocus && node.type !== 'audio' && node.type !== 'script' && { key: 'prompt', label: L('编辑提示词', 'Edit prompt'), icon: <MessageSquareText size={18} />, onClick: () => onPromptFocus(node.id) },
    media && hasMediaSource && { key: 'download', label: L('下载', 'Download'), icon: <Download size={18} />, group: 'output', disabled: !mediaUrl, onClick: () => { if (mediaUrl) void saveMediaUrl(mediaUrl, media.metadata.name || media.id).catch(error => console.warn('[Workflow] Media download failed.', error)); } },
    (media?.type === 'image' || media?.type === 'video') && hasMediaSource && onSaveMedia && { key: 'save', label: L('收藏', 'Favorite'), hint: L('收藏到素材库', 'Save to media library'), icon: <Star size={18} />, group: 'output', onClick: () => onSaveMedia(media.id) },
    media?.type === 'image' && hasMediaSource && onAnnotate && { key: 'annotate', label: L('圈画', 'Annotate'), hint: L('圈画给 Agent', 'Draw for the Agent'), icon: <Brush size={18} />, disabled: !mediaUrl, onClick: () => onAnnotate(media.id) },
    media?.type === 'video' && hasMediaSource && videoTools?.extractFrame && { key: 'video-frame-current', label: L('截取当前帧', 'Grab current frame'), icon: <Aperture size={18} />, disabled: videoToolBusy || mediaPending || media.metadata.status === 'loading', onClick: () => videoTools.extractFrame?.(media.id, 'current', getVideoPlayhead(media.id)) },
    media && hasMediaSource && onPreviewMedia && { key: 'preview', label: L('全屏查看', 'View full screen'), icon: <Maximize2 size={18} />, group: 'output', disabled: !mediaUrl, onClick: () => onPreviewMedia(media.id) },
    (media?.type === 'image' || media?.type === 'video') && mediaUrl && onReversePrompt && { key: 'reverse-prompt', label: media?.type === 'video' ? L('解析（反推提示词）', 'Analyse (reverse prompt)') : L('反推提示词', 'Reverse prompt'), short: media?.type === 'video' ? L('解析', 'Analyse') : L('反推', 'Reverse'), icon: <ScanText size={18} />, group: 'ai', disabled: advancedToolBusy || Boolean(toolHints?.['reverse-prompt']), hint: toolHints?.['reverse-prompt'], onClick: () => onReversePrompt(media.id, mediaUrl) },
    // 再生成：只给「有提示词、已经生成好」的图片 / 视频（同一提示词再跑一次，会调用模型）；示例节点不给——示例全程不花钱。
    (media?.type === 'image' || media?.type === 'video') && onRun && media.metadata.status === 'success' && Boolean(media.metadata.prompt?.trim()) && !media.metadata.sampleRole && { key: 'regenerate', label: L('再生成', 'Regenerate'), hint: L('再生成：同一提示词再跑一次（会调用模型）', 'Regenerate: run the same prompt again (calls the model)'), icon: <RefreshCw size={18} />, group: 'ai', onClick: () => onRun(media.id) },
    media && onReplaceMedia && { key: 'replace', label: L('替换', 'Replace'), icon: <FilePenLine size={18} />, group: 'output', onClick: () => inputRef.current?.click() },
    node?.type === 'image' && mediaUrl && imageTools?.crop && { key: 'crop', label: toolLabel('crop'), short: L('裁剪', 'Crop'), icon: <Crop size={18} />, group: 'local', disabled: advancedToolBusy, onClick: () => imageTools.crop?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.localCutoutQa && { key: 'local-cutout-qa', label: L('本地抠图', 'Local cutout'), short: L('抠图', 'Cutout'), hint: L('本地抠图：在这台电脑上算，不花钱', 'Cut out locally on this computer, no cost'), icon: <Scissors size={18} />, group: 'local', disabled: advancedToolBusy, onClick: () => imageTools.localCutoutQa?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.filter && { key: 'filter', label: L('图片调色', 'Adjust colours'), short: L('调色', 'Adjust'), hint: L('图片调色：亮度 / 对比 / 反相…原地改，不生成新图、不花钱', 'Adjust in place: brightness, contrast, invert… no new image, no cost'), icon: <SlidersHorizontal size={18} />, group: 'local', disabled: advancedToolBusy, onClick: () => imageTools.filter?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.upscale && { key: 'upscale', label: toolLabel('upscale'), short: L('高清', 'Upscale'), icon: <ZoomIn size={18} />, group: 'ai', disabled: advancedToolBusy || Boolean(toolHints?.upscale), hint: toolHints?.upscale, onClick: () => imageTools.upscale?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.removeBackground && { key: 'remove-background', label: toolLabel('remove-background'), icon: <Eraser size={18} />, group: 'ai', disabled: advancedToolBusy || Boolean(toolHints?.['remove-background']), hint: toolHints?.['remove-background'], onClick: () => imageTools.removeBackground?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.outpaint && { key: 'outpaint', label: L('扩图（扩展画面）', 'Outpaint'), short: L('扩图', 'Outpaint'), icon: <Expand size={18} />, group: 'ai', disabled: advancedToolBusy || Boolean(toolHints?.outpaint), hint: toolHints?.outpaint, onClick: () => imageTools.outpaint?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.mask && { key: 'mask', label: L('重绘（蒙版编辑）', 'Inpaint (mask)'), short: L('重绘', 'Inpaint'), icon: <Wand2 size={18} />, group: 'ai', disabled: advancedToolBusy || Boolean(toolHints?.mask), hint: toolHints?.mask || L('重绘：涂出要改的地方，再写一句要改成什么（会调用模型）', 'Inpaint: paint the area, say what it should become (calls the model)'), onClick: () => imageTools.mask?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.relight && { key: 'relight', label: L('重新打光', 'Relight'), short: L('打光', 'Relight'), icon: <Sun size={18} />, group: 'ai', disabled: advancedToolBusy || Boolean(toolHints?.relight), hint: toolHints?.relight, onClick: () => imageTools.relight?.(node.id) },
    node?.type === 'image' && mediaUrl && onToggleGrayscale && { key: 'grayscale', label: L('灰度图', 'Grayscale'), short: L('灰度', 'Grayscale'), hint: (node.metadata.filters?.grayscale || 0) >= 100 ? L('恢复彩色（原地改，不花钱）', 'Back to colour (in place, no cost)') : L('灰度图：原地变黑白，不生成新图、不花钱，再点一次恢复', 'Grayscale in place, no new image, no cost; click again to undo'), icon: <Contrast size={18} />, group: 'local', active: (node.metadata.filters?.grayscale || 0) >= 100, disabled: advancedToolBusy, onClick: () => onToggleGrayscale(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.splitLayers && { key: 'split', label: toolLabel('split-layers'), icon: <Layers3 size={18} />, group: 'ai', disabled: advancedToolBusy || Boolean(toolHints?.split), hint: toolHints?.split, onClick: () => imageTools.splitLayers?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.rotate && { key: 'rotate', label: toolLabel('rotate'), icon: <RotateCw size={18} />, group: 'local', disabled: advancedToolBusy, onClick: () => imageTools.rotate?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.vectorize && { key: 'vectorize', label: L('矢量化', 'Vectorize'), icon: <PenTool size={18} />, group: 'local', disabled: advancedToolBusy, onClick: () => imageTools.vectorize?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.splitGrid && { key: 'splitGrid', label: L('快速切分', 'Quick split'), icon: <Grid2x2 size={18} />, group: 'output', disabled: advancedToolBusy || Boolean(toolHints?.splitGrid), hint: toolHints?.splitGrid, onClick: () => imageTools.splitGrid?.(node.id) },
    node?.type === 'image' && mediaUrl && imageTools?.layer && { key: 'layer', label: L('叠加层', 'Overlay layer'), icon: <Layers size={18} />, group: 'ai', disabled: advancedToolBusy || Boolean(toolHints?.layer), hint: toolHints?.layer, onClick: () => imageTools.layer?.(node.id) },
    node?.type === 'text' && (node.metadata.noteMergeTargetIds?.length || 0) > 0 && onMergeNotePrompt && { key: 'merge-note-prompt', label: L('并入下游提示词', 'Merge into downstream prompt'), icon: <CornerDownRight size={18} />, onClick: () => onMergeNotePrompt(node.id) },
    selectedMedia.length > 1 && selectedMedia.every(n => n.type === 'image') && imageTools?.storyboard && { key: 'storyboard', label: L('分镜组拼接', 'Storyboard sheet'), icon: <Frame size={18} />, disabled: advancedToolBusy, onClick: () => imageTools.storyboard?.(ids) },
    node?.type === 'video' && videoTools?.trim && { key: 'video-trim', label: hasMediaSource ? toolLabel('video-trim') : toolLabel('video-trim') + L('（请先上传视频）', ' (upload a video first)'), short: L('剪辑', 'Trim'), icon: <Scissors size={18} />, disabled: videoToolBusy || mediaPending || !hasMediaSource, onClick: () => videoTools.trim?.(node.id) },
    node?.type === 'video' && videoTools?.smartSplit && { key: 'video-smart-split', label: L('智能拆条', 'Smart split'), icon: <SplitSquareHorizontal size={18} />, disabled: videoToolBusy || mediaPending || !hasMediaSource, onClick: () => videoTools.smartSplit?.(node.id) },
    node?.type === 'video' && videoTools?.extend && { key: 'video-extend', label: L('延长镜头', 'Extend clip'), icon: <FastForward size={18} />, disabled: videoToolBusy || mediaPending || !hasMediaSource, onClick: () => videoTools.extend?.(node.id) },
    node?.type === 'video' && videoTools?.retake && { key: 'video-retake', label: L('视频重拍', 'Retake'), icon: <RefreshCw size={18} />, disabled: videoToolBusy || mediaPending || !hasMediaSource, onClick: () => videoTools.retake?.(node.id) },
    selectedMedia.length > 1 && selectedMedia.every(n => n.type === 'video') && videoTools?.merge && { key: 'video-merge', label: toolLabel('video-merge'), icon: <Frame size={18} />, disabled: videoToolBusy, onClick: () => videoTools.merge?.(ids) },
    onTogglePin && { key: 'pin-node', label: nodes.every(item => item.metadata.pinned) ? L('取消 Pin', 'Unpin') : L('Pin', 'Pin'), icon: <Pin size={18} />, active: nodes.every(item => item.metadata.pinned), onClick: () => onTogglePin(ids) },
    onToggleLock && { key: 'lock-node', label: nodes.every(item => item.isLocked) ? L('解锁节点', 'Unlock') : L('锁定节点', 'Lock node'), icon: nodes.every(item => item.isLocked) ? <Unlock size={18} /> : <Lock size={18} />, active: nodes.every(item => item.isLocked), onClick: () => onToggleLock(ids) },
    node?.type === 'audio' && mediaUrl && audioTools?.trim && { key: 'audio-trim', label: toolLabel('audio-trim'), icon: <Scissors size={18} />, disabled: audioToolBusy, onClick: () => audioTools.trim?.(node.id) },
    node?.type === 'audio' && mediaUrl && audioTools?.speed && { key: 'audio-speed', label: toolLabel('audio-speed'), icon: <Gauge size={18} />, disabled: audioToolBusy, onClick: () => audioTools.speed?.(node.id) },
    node?.type === 'audio' && mediaUrl && audioTools?.pitch && { key: 'audio-pitch', label: L('变调', 'Pitch'), icon: <Music size={18} />, disabled: audioToolBusy, onClick: () => audioTools.pitch?.(node.id) },
    node?.type === 'audio' && mediaUrl && audioTools?.stemSplit && { key: 'audio-stem-split', label: toolLabel('audio-stem-split'), icon: <AudioLines size={18} />, disabled: audioToolBusy, onClick: () => audioTools.stemSplit?.(node.id) },
    node && (node.type === 'image' || node.type === 'video') && onToggleFreeResize && { key: 'resize', label: L('切换自由缩放', 'Toggle free resize'), icon: <Expand size={18} />, active: Boolean(node.freeResize), onClick: () => onToggleFreeResize(node.id) },
    // Generate lives in the prompt bar. The toolbar only carries the state
    // change you need right now: Stop while running, Retry after a failure.
    node && node.type !== 'audio' && node.type !== 'script' && node.metadata.status === 'loading' && onStop
      ? { key: 'stop', label: L('停止节点', 'Stop node'), short: L('停止', 'Stop'), icon: <Square size={17} />, onClick: () => onStop(node.id) }
      : node && node.type !== 'audio' && node.type !== 'script' && node.metadata.status === 'error' && onRun && (node.metadata.generationDownloadPending || node.metadata.generationResumePending || isRetryableGenerationError(node.metadata.error)) && { key: 'run', label: L('重试节点', 'Retry node'), short: L('重试', 'Retry'), icon: <RefreshCw size={18} />, onClick: () => onRun(node.id) },
    { key: 'delete', label: L('删除节点', 'Delete node'), icon: <Trash2 size={18} />, danger: true, onClick: () => onDelete(ids) },
  ];
  // LibTV 式：分离音视频与截帧各自收成一个下拉。空视频节点或媒体还在加载时置灰，而不是整组消失。
  const videoNode = node?.type === 'video' ? node : null;
  const videoBusy = videoToolBusy || mediaPending || !hasMediaSource || videoNode?.metadata.status === 'loading';
  const avSplitActions: WorkflowToolbarAction[] = videoNode && videoTools?.avSplit ? [
    { key: 'video-av-split', label: L('分离音视频', 'Split audio & video'), icon: <AudioLines size={16} />, disabled: videoBusy, onClick: () => videoTools.avSplit?.(videoNode.id, 'full') },
    { key: 'video-vocals', label: L('人声提取', 'Extract vocals'), icon: <Mic size={16} />, disabled: videoBusy, onClick: () => videoTools.avSplit?.(videoNode.id, 'vocals') },
    { key: 'video-background', label: L('背景音提取', 'Extract background audio'), icon: <Music size={16} />, disabled: videoBusy, onClick: () => videoTools.avSplit?.(videoNode.id, 'background') },
  ] : [];
  const frameActions: WorkflowToolbarAction[] = (videoNode ? [
    videoTools?.extractFrame && { key: 'video-frame-first', label: L('截取首帧', 'First frame'), icon: <ArrowUpToLine size={16} />, disabled: videoBusy, onClick: () => videoTools.extractFrame?.(videoNode.id, 'first') },
    videoTools?.extractFrame && { key: 'video-frame-last', label: L('截取尾帧', 'Last frame'), icon: <ArrowDownToLine size={16} />, disabled: videoBusy, onClick: () => videoTools.extractFrame?.(videoNode.id, 'last') },
    videoTools?.extractFrameAt && { key: 'video-frame-at', label: L('截取指定帧…', 'Frame at time…'), icon: <Frame size={16} />, disabled: videoBusy, onClick: () => videoTools.extractFrameAt?.(videoNode.id) },
  ] as Array<WorkflowToolbarAction | false | undefined> : []).filter((action): action is WorkflowToolbarAction => Boolean(action));
  const textNode = node?.type === 'text' ? node : null;
  const textAssetReady = canGenerateTextAssets(textNode);
  const assetActions: WorkflowToolbarAction[] = textNode && onGenerateAsset ? WORKFLOW_TEXT_ASSET_KINDS.map(kind => {
    const Icon = TEXT_ASSET_ICONS[kind.id];
    return { key: 'text-asset-' + kind.id, label: kind.label, icon: <Icon size={16} />, disabled: !textAssetReady, onClick: () => onGenerateAsset(textNode.id, kind.id) };
  }) : [];
  const alignActions: WorkflowToolbarAction[] = nodes.length > 1 && onAlign ? [
    { key: 'left', label: L('左对齐节点', 'Align left'), icon: <AlignLeft size={16} />, onClick: () => onAlign('left') },
    { key: 'horizontal-center', label: L('水平居中节点', 'Align horizontal centers'), icon: <AlignCenter size={16} />, onClick: () => onAlign('horizontal-center') },
    { key: 'right', label: L('右对齐节点', 'Align right'), icon: <AlignRight size={16} />, onClick: () => onAlign('right') },
    { key: 'top', label: L('顶部对齐节点', 'Align top'), icon: <ArrowUpToLine size={16} />, onClick: () => onAlign('top') },
    { key: 'vertical-center', label: L('垂直居中节点', 'Align vertical centers'), icon: <AlignCenter size={16} />, onClick: () => onAlign('vertical-center') },
    { key: 'bottom', label: L('底部对齐节点', 'Align bottom'), icon: <ArrowDownToLine size={16} />, onClick: () => onAlign('bottom') },
    ...(nodes.length > 2 && onDistribute ? [
      { key: 'distribute-horizontal', label: L('水平等距分布', 'Distribute horizontally'), icon: <AlignHorizontalSpaceAround size={16} />, onClick: () => onDistribute('horizontal') },
      { key: 'distribute-vertical', label: L('垂直等距分布', 'Distribute vertically'), icon: <AlignVerticalSpaceAround size={16} />, onClick: () => onDistribute('vertical') },
    ] : []),
  ] : [];
  // 单个图片 / 视频节点（2026-12-04，LibTV 式渐进披露）：
  // 常用动作 = 图标 + 短文字（图片：调色 / 抠图 / 高清 / 再生成；视频：截取当前帧 / 剪辑 / 再生成）· 「更多 ▾」│ 只露图标的 标签 / 圈画 / 下载 / 全屏查看。
  // 节点在屏幕上窄了先去文字、再把最不常用的挪进「更多」（nodeToolbarLayout.planNodeToolbar），工具条不比 availableWidth 宽。
  // 没接线的动作不渲染；其余已有动作（复制、删除、收藏、快速切分、AI 工具、分离音视频、首尾帧…）都在「更多」里，不删。
  const present = actions.filter((action): action is WorkflowToolbarAction => Boolean(action));
  const quickOrder = workflowNodeQuickActionKeys(node);
  const stateKeys = new Set(['stop', 'run']);
  const tagActions: WorkflowToolbarAction[] = quickOrder ? [
    ...(onSetColorTag ? WORKFLOW_TAG_SWATCHES.map(swatch => ({
      key: 'tag-' + swatch.id,
      label: en ? swatch.en : swatch.zho,
      icon: <span className="workflow-tag-swatch" style={{ background: swatch.color }} aria-hidden="true" />,
      active: nodes.every(item => item.metadata.colorTag === swatch.id),
      onClick: () => onSetColorTag(ids, swatch.id),
    })) : []),
    ...(onSetColorTag && nodes.some(item => item.metadata.colorTag) ? [{ key: 'tag-clear', label: L('清除标签', 'Clear tag'), icon: <X size={16} />, onClick: () => onSetColorTag(ids, undefined) }] : []),
    ...present.filter(action => action.key === 'pin-node'),
  ] : [];
  const tagKeys = new Set(tagActions.map(action => action.key));
  const find = (key: string) => present.find(action => action.key === key);
  const primaryActions = quickOrder ? [
    ...present.filter(action => stateKeys.has(action.key)),
    ...quickOrder.primary.map(find).filter((action): action is WorkflowToolbarAction => Boolean(action)),
  ] : [];
  const iconActions = quickOrder ? quickOrder.icons.map(find).filter((action): action is WorkflowToolbarAction => Boolean(action)) : [];
  const TAG_MENU = 'tag-menu';
  const slots: NodeToolbarSlot[] = quickOrder ? [
    ...primaryActions.map(action => ({ key: action.key, text: action.short || action.label, kind: 'primary' as const, pinned: stateKeys.has(action.key) })),
    ...(tagActions.length ? [{ key: TAG_MENU, text: L('标签', 'Tag'), kind: 'icon' as const }] : []),
    ...iconActions.map(action => ({ key: action.key, text: action.label, kind: 'icon' as const })),
  ] : [];
  const plan = quickOrder ? planNodeToolbar(slots, { available: availableWidth, moreText: L('更多', 'More'), dropOrder: WORKFLOW_QUICK_DROP_ORDER }) : null;
  const shown = new Set(plan?.visible || []);
  const movedActions = (plan?.moved || []).flatMap(key => key === TAG_MENU ? [] : present.filter(action => action.key === key));
  const movedTag = Boolean(plan?.moved.includes(TAG_MENU));
  const quick = quickOrder ? primaryActions.filter(action => shown.has(action.key)) : present.filter(action => PRIMARY_KEYS.has(action.key) && action.key !== 'delete');
  const quickIcons = iconActions.filter(action => shown.has(action.key));
  const quickKeys = new Set([...primaryActions, ...iconActions].map(action => action.key));
  const trailing = quickOrder ? [] : [...present.filter(action => ICON_KEYS.has(action.key)), ...present.filter(action => action.key === 'delete')];
  const trailingKeys = new Set(trailing.map(action => action.key));
  const menuGroups = quickOrder ? [...assetActions, ...avSplitActions, ...frameActions] : [];
  const overflow = [
    ...movedActions,
    ...present.filter(action => (quickOrder ? !quickKeys.has(action.key) : !quick.includes(action)) && !trailingKeys.has(action.key) && !tagKeys.has(action.key)),
    ...menuGroups,
    ...alignActions,
    ...(movedTag ? tagActions : []),
  ];
  const labels = Boolean(plan?.labels);
  const showTag = quickOrder && tagActions.length > 0 && shown.has(TAG_MENU);
  const hasRight = showTag || quickIcons.length > 0;
  return (
    <WorkflowToolbarShell testId="workflow-node-toolbar" className={quickOrder ? (labels ? 'workflow-node-toolbar--labelled' : 'workflow-node-toolbar--icons') : 'workflow-node-toolbar--icons'} label={L('节点工具', 'Node tools')}>
      {media && onReplaceMedia && <>
        <input ref={inputRef} hidden type="file" accept={`${media.type}/*`} onChange={event => { const file = event.target.files?.[0]; if (file) onReplaceMedia(media.id, file); event.target.value = ''; }} />
      </>}
      {!quickOrder && assetActions.length > 0 && <WorkflowToolbarMenu variant="icon-chevron" label={L('生成资产', 'Generate asset')} icon={<Sparkles size={16} />} actions={assetActions} disabled={!textAssetReady} />}
      <WorkflowToolbarActions actions={quick} showLabels={labels} />
      {!quickOrder && avSplitActions.length > 0 && <WorkflowToolbarMenu variant="icon-chevron" label={L('分离音视频', 'Split audio & video')} icon={<AudioLines size={16} />} actions={avSplitActions} disabled={videoBusy} />}
      {!quickOrder && frameActions.length > 0 && <WorkflowToolbarMenu variant="icon-chevron" label={L('视频截帧', 'Extract frame')} icon={<Camera size={16} />} actions={frameActions} />}
      {trailing.length > 0 && <WorkflowToolbarActions actions={trailing} />}
      {overflow.length > 0 && <WorkflowToolbarMenu label={L('更多', 'More')} variant={labels ? 'labelled' : 'icon'} icon={<MoreHorizontal size={18} />} actions={overflow} />}
      {quickOrder && hasRight && (quick.length > 0 || overflow.length > 0) && <span className="workflow-toolbar-divider" role="separator" aria-orientation="vertical" />}
      {showTag && <WorkflowToolbarMenu label={L('标签', 'Tag')} icon={<Tag size={18} />} actions={tagActions} />}
      {quickOrder && <WorkflowToolbarActions actions={quickIcons} />}
      {namingOpen && onSequencedExport && selectedMedia.length > 0 && (
        <form
          className="workflow-group-naming flv-glass flv-glass--thick"
          aria-label={L('批量下载命名', 'Batch download naming')}
          style={{ position: 'absolute', top: 'calc(100% + 8px)', left: '50%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 12, color: 'var(--isl-ink)', whiteSpace: 'nowrap', zIndex: 2 }}
          onSubmit={event => { event.preventDefault(); onSequencedExport(ids, namePrefix); setNamingOpen(false); }}
        >
          <input aria-label={L('文件名前缀', 'File name prefix')} autoFocus value={namePrefix} placeholder="iris" onChange={event => setNamePrefix(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setNamingOpen(false); event.stopPropagation(); }} style={{ width: 140 }} />
          <small>{sequencedFileNames(namePrefix, selectedMedia.length)[0]} … {L('共 ' + selectedMedia.length + ' 个', selectedMedia.length + ' total')}</small>
          <button type="submit">{L('下载', 'Download')}</button>
        </form>
      )}
    </WorkflowToolbarShell>
  );
}

/** 单个图片 / 视频节点的工具条：primary = 带文字露出的常用动作，icons = 只露图标的通用动作（标签菜单排在 icons 之前）。其他选择返回 null。 */
export function workflowNodeQuickActionKeys(node: WorkflowNode | null): { primary: readonly string[]; icons: readonly string[] } | null {
  if (node?.type === 'image') return { primary: WORKFLOW_IMAGE_PRIMARY_ACTIONS, icons: WORKFLOW_IMAGE_ICON_ACTIONS };
  if (node?.type === 'video') return { primary: WORKFLOW_VIDEO_PRIMARY_ACTIONS, icons: WORKFLOW_VIDEO_ICON_ACTIONS };
  return null;
}
/** 图片：调色（原地、$0）/ 抠图（本地、$0）/ 高清（放大）/ 再生成（有提示词的生成图）。 */
// 2026-12-04 用户反馈：最常用的是「添加到 Agent」和「裁切」，排最前；提示词从图上的小标挪进工具条图标。
// 2026-12-08 用户：图片 / 视频节点上的小工具参考 LibTV——高清、扩图、重绘、抠图、打光、灰度图带字露出；裁剪 / 画笔 / 下载 / 全屏只露图标。
export const WORKFLOW_IMAGE_PRIMARY_ACTIONS = ['add-to-agent', 'upscale', 'outpaint', 'mask', 'local-cutout-qa', 'relight', 'grayscale', 'regenerate'] as const;
export const WORKFLOW_IMAGE_ICON_ACTIONS = ['crop', 'annotate', 'prompt-face', 'download', 'preview'] as const;
/** 视频：截取当前帧 / 剪辑 / 再生成。 */
export const WORKFLOW_VIDEO_PRIMARY_ACTIONS = ['add-to-agent', 'video-trim', 'reverse-prompt', 'video-frame-current', 'regenerate'] as const;
export const WORKFLOW_VIDEO_ICON_ACTIONS = ['prompt-face', 'download', 'preview'] as const;
/** 挤不下时先挪进「更多」的顺序（最不常用的在前）；下载与第一个常用动作最后才挪。 */
export const WORKFLOW_QUICK_DROP_ORDER = ['preview', 'annotate', 'tag-menu', 'prompt-face', 'regenerate', 'grayscale', 'relight', 'crop', 'reverse-prompt', 'video-frame-current', 'local-cutout-qa', 'mask', 'outpaint', 'upscale', 'video-trim', 'download', 'add-to-agent'] as const;
