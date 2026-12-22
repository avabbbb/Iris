import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AtSign, BookMarked, Box, Check, ChevronDown, ChevronLeft, Copy, FolderOpen, Hand, Image as ImageIcon, KeyRound, LayoutGrid, Mic, MicOff, Paperclip, Plus, Quote, RotateCw, Send, Sparkles, Square, Trash2, Video, X, Zap } from 'lucide-react';
import { playNaiwaChime } from '../../services/naiwaSpriteAudio';
import { useVoiceInput } from '../../hooks/useVoiceInput';
import { AgentVoiceRibbon } from './AgentVoiceRibbon';
import { AgentComposerContext } from './AgentComposerContext';
import { AgentDropCard } from './AgentDropCard';
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { AGENT_ATTACHMENT_MAX, composerAttachmentsToImages, createComposerAttachment, mergeComposerAttachments, releaseComposerAttachment, type AgentComposerAttachment } from '../../services/agentComposerAttachments';
import { getManagedAgentConnection } from '../../services/managedAgentConnection';
import { isTauri } from '@tauri-apps/api/core';
import {
  ManagedIrisAgentClient,
  type IrisAgentSnapshot,
  type IrisAgentTurnEvent,
} from '../../services/managedIrisAgent';
import { setAgentGateKeysProvider, WorkflowAgentBridge } from '../../services/workflowAgentBridge';
import { notifyAgentLinkDecision, notifyAgentLinkRunner, registerAgentLinkHost } from '../../services/link/agentLinkHost';
import { WorkflowAgentMessages, type WorkflowAgentDisplayMessage } from '../workflow/WorkflowAgentMessages';
import { AgentChangesCard } from './AgentChangesCard';
import { AgentSubagentCards } from './AgentSubagentCard';
import { subagentCardsByTurn, turnChangeReceipts, type SubagentCardModel, type TurnChangeReceipt } from './agentTurnReceipts';
import { AgentStepsVariantContext } from './agentStepsVariant';
import type { AgentCompactionLive } from './AgentCompaction';
import type { WorkflowNode, WorkflowProject } from '../workflow/types';
import { useWorkflowStore } from '../workflow/store';
import { isSampleLogoCanvas, sampleLogoTutorialApproved, sampleLogoTutorialStep } from '../workflow/naiFamilySampleLogoTrack';
import { SAMPLE_LOGO_PROMPT } from '../workflow/templates';
import { sampleTutorialMessages } from './sampleTutorialTranscript';
import { useNaiFamilyChoreographyStore } from '../../stores/useNaiFamilyChoreographyStore';
import { insertLocalImagesIntoProject } from '../workflow/WorkflowWorkspace';
import type { AgentPanelStatus } from './agentWorkspaceStore';
import { consumeSpendMandate, createSpendMandate, defaultMandateTasks, describeMandateDenial, evaluateSpendMandate, planBlocked, spendDemand, type AgentConfirmRequest, type AgentSpendMandate } from '../../services/agentSpendMandate';
import { ProductionSkillDeck } from './ProductionSkillDeck';
import {
  createProductionSkillAttachment,
  createSkillAttachment,
  getBundledProductionSkill,
  type ProductionSkillAttachment,
} from '../../services/productionSkillCatalog';
import { canvasSkillDraftPayload, canvasSkillId, createLocalSkillRegistry, skillRegistryErrorMessage } from '../../services/localSkillRegistry';
import { consumePendingProductionSkill } from '../../stores/useProductionSkillComposerStore';
import { useAgentSessionDirectoryStore } from '../../stores/useAgentSessionDirectoryStore';
import { BROWSER_DEFAULT_SYSTEM_PROMPT, resolveBrowserAgentTextRoute, type AgentAskRequest, type AgentAskResult } from '../../services/browserAgentKernel';
import { BrowserAgentRuntime } from '../../services/browserAgentRuntime';
import { loadAgentNodeMedia } from '../../services/agentMediaView';
import { formatReceiptContext } from '../../services/agentReceipts';
import { useAgentReceiptStore } from '../../stores/useAgentReceiptStore';
import { useAgentMemoryStore } from '../../stores/useAgentMemoryStore';
import { displayError as toDisplayError } from '../../services/displayError';
import { agentSetupMessage, classifyAgentSetupError, type AgentSetupBlocker } from '../../services/runtimeHealth';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { translations } from '../../utils/translations';
import type { AssetLibrary, UserApiKey } from '../../types';
import { naiwaTeamLeader, naiwaTeamMembersFromCanvasLive } from '../brand/naiwaTeamModel';
import { AgentEmptyState, CreationModeMenuSection, CreationModeTag, PermissionModePicker, type AgentModelSelection, type AgentQuickAction } from './AgentComposerExtras';
import { AgentModelPicker } from './AgentModelPicker';
import { CodexQuotaMeter } from './ByoaUsageChip';
import { resolveAgentTextRoutes } from '../../services/agentTextRoutes';
import { isComposingEvent, useMenuKeyboard } from '../../hooks/useListboxKeyboard';
import { applyAgentTurnPreamble, recipeFromNodes, skillFromRecipe, type AgentCreationMode } from '../../services/canvasSkillRecipe';
import { formatVisualRegionDirective, useAgentGroupInboxStore, type AgentGroupPayload } from '../../stores/useAgentGroupInboxStore';
import { useUserSkillsStore } from '../../stores/useUserSkillsStore';
import { isUserSkillAttachment, skillSystemContext, turnSkillsBlock } from '../../services/userSkillContext';
import { AgentReferenceChip } from './AgentReferenceChip';
import { CanvasSelectionChips, canvasSelectionReferenceNodes } from './CanvasSelectionChips';
import { ContextCardReview, defaultContextCardTitle, type ContextCardReviewDraft } from './ContextCardReview';
import { commitContextCard, planContinueDiscussion, type ContextCardSourceMessage } from '../workflow/contextCard';
import { agentSessionTurnReferences, bindAgentSessionCard, isAgentSessionNode, recordAgentSessionTurn } from '../workflow/agentSessionCard';
import { canvasLiveFor, useCanvasAgentStore, type CanvasAgentApprovalHandler, type CanvasAgentStopHandler } from '../../stores/useCanvasAgentStore';
import { agentHarnessIdentity, currentTurnMessages, reduceAgentSessionTrace, resolveCardApprovalDecision, type AgentSessionApproval } from '../workflow/agentSessionTrace';
import { CanvasSessionRunners, defaultRunnerStorage, type CanvasRunnerRequest, type CanvasRunnerState, type CanvasSessionRunnerDeps } from './canvasSessionRunners';
import { cardApprovalFrom, pendingToolTargets, runnerLive } from './canvasRunnerProjection';
import { consumeWorkflowAgentDrawerTarget, subscribeWorkflowAgentDrawer } from '../workflow/agentDrawerRequest';
import { agentThinkingVersion, availableThinkingLevels, effectiveAgentThinkingLevel, subscribeAgentThinking } from '../../services/agentThinking';
import { thinkingLevelText } from './ThinkingLevelBadge';
import type { AgentMessageReference } from './agentMessageRefs';
import { copyToClipboard, transcriptMarkdown } from './agentTranscript';
import { resolveSearchCredential } from '../../services/agentWebSearch';
import { addProjectGrant, approvalModeForSession, hasProjectGrant, readApprovalMode, readUserToolPolicy, rememberDefaultApprovalMode, resolveToolApproval, sessionGrantKey, toolApprovalFor, writeSessionApprovalMode, writeUserToolPolicy, type ApprovalContext, type ApprovalMode, type ToolPolicy } from '../../services/agentToolPolicy';
import { AgentHeaderBelowContext, AgentHeaderLeadingContext } from './agentHeaderSlot';
import { AgentNextStepChips } from './AgentNextStepChips';
import { nextStepChips } from './agentNextSteps';
import { notifyToolPolicyChanged, TOOL_POLICY_EVENT, TOOL_POLICY_TOOLS } from './agentApprovalGrants';
import { AgentRunChip } from './AgentRunChip';
import { useAgentThreadFeedStore } from './agentThreadFeedStore';
import { useAgentApprovalGrantsStore } from '../../stores/useAgentApprovalGrantsStore';
import { DrawerChromeCollapse, DrawerChromeGrip, DrawerChromeMode, DrawerChromeTabs } from '../studio/drawerChrome';
import { AgentConfirmCard } from './AgentConfirmCard';
import { ReferencePreview } from './AgentReferencePreview';
import { AgentMentionMenu, MentionPillLayer, type MentionMenuCategory, type MentionMenuFocus, type MentionMenuItem } from './AgentMentionMenu';
import { SKILL_COPY, SkillMark, resolveSkillAttachment, skillMatches, useSkillCatalog, type DeckSkill } from './skillHubParts';
import { getLocalFolderPermission, isLocalFolderSupported, listLocalFolderSources, pickLocalFolder, readLocalFolderFile, requestLocalFolderPermission, scanLocalFolder, type LocalFolderEntry } from '../../services/localFolderSource';
import { matchesReference, nextHighlight } from './pickerNavigation';
import { disambiguateLabels, hasMentionToken, insertMentionText, mentionQueryBeforeCaret, mentionsInTextOrder, mentionTokenBeforeCaret, removeMentionToken, renameMentionToken, uniqueMentionLabel } from './agentInlineMentions';
import { AgentAskCard } from './AgentAskCard';
import '../../styles/agentComposer.css';
import '../../styles/hoverFeedback.css';
import '../../styles/agentChatQuiet.css';
import '../../styles/chatGlassMotion.css';
import '../../styles/canvasAgentPanelTapnow.css';
// 聊天整页空会话与外框（2026-12-07）：在共用玻璃层之后，覆盖它的空会话规则；只管 .iris-chat-page，不碰画布框。
import '../../styles/chatEmptyHark.css';
import { parseAgentAskHtml, type AgentAskForm } from './agentAskForm';
import { confirmGrantKey, confirmScopeLabel, confirmScopesFor, type AgentConfirmScope } from './agentConfirmCopy';
import { displayUserTurnText, agentToolLabel, userAttachmentThumbs, withoutAttachmentLine } from './agentTurnText';
import { applyThinkingDelta, applyTextDelta, carryLiveState, finishThinking } from './agentStreamMessages';
import { agentWorkingMeta, agentWorkingPhase } from './agentWorkingPhase';
import { AgentMediaTiles } from './AgentMediaTiles';
import { referenceLineLabels, splitMentions, turnSkillsContextBlock, userTurnReferences, userTurnSkills } from './agentMessageRefs';
import type { ImageContent } from '@earendil-works/pi-ai';
import { buildTurnContextDraft, sentNodeMedia, turnContextReferences, type NodeMediaSent, type TurnContextDraft, type TurnContextRecord } from '../../services/turnContext';
import { abortedNoticeText, isAbortMessage } from './agentAbort';
import { AgentInputQueueTray } from './AgentInputQueueTray';
import { agentRunsFrom } from './agentRuns';
import { draftHasContent, draftIsEmpty, draftPreview, mergeDrafts, moveToFront, popLastQueued, promoteToSteer, queuedCount, removeInput, requeueSteers, routeRunningSubmit, shiftQueued, trayOrder, type ComposerDraft, type DraftSkill, type PendingInput, type RunningSubmitKey } from './agentInputQueue';
import { AgentRunPlanCard } from './AgentRunPlanCard';
import { isRunPlanRequest, runPlanApproved, runPlanNodeIds, type RunPlanDecision } from './agentRunPlan';
import { clearRunPlans, readRunPlans, saveRunPlan } from './agentRunPlanStore';
import { clearPendingConfirm, interruptedAnswerMessage, interruptedResumeMessage, readPendingConfirm, restoreInterruptedCard, savePendingConfirm, DROP_CHOICE, RESUME_CHOICE, type InterruptedCard, type InterruptedToolCallLike } from './agentInterruptedCard';
import { readConfirmVerdict, runPlanDenialNote, type AgentConfirmVerdict } from '../../services/runApproval';
import { AgentScrollToLatest, AgentTurnTimeline, activeMessageScroller, messageScrollers, smoothScrollTo } from './AgentConversationNav';
import { isAwayFromBottom, nextStickToBottom, editableTurnText, splitConversationTurns } from './agentConversationNavModel';
import { quotePreview, withQuote } from './agentQuote';
import { agentSlashCommands, insertSlashCommand, type AgentSlashCommand } from './agentSlashCommands';
import { DEFAULT_KEEP_RECENT_TURNS, parseCompactCommand } from '../../services/agentCompaction';
import { AgentContextMeter, type AgentContextMeterCopy } from './AgentContextMeter';
import { useTooltipLayer } from '../ui/tooltipLayer';
import { attachmentFile, errorRetryTarget } from './agentErrorRetry';
import { activityAfterConfirmation, advanceConfirmation, agentLayerReducer, blockerAfterCredentialSignal, closedLayers, denyAllPendingConfirmations, enqueueConfirmation, needsCredential, rejectAllConfirmations, useAgentTurn, type ConfirmationQueue } from './agentPanelState';

interface IrisAgentPanelProps {
  project: WorkflowProject;
  onActivityChange: (status: AgentPanelStatus) => void;
  onOpenSettings: () => void;
  assetLibrary?: AssetLibrary;
  onFocusNode?: (nodeId: string) => void;
  /** 浏览器内置 PI 内核的 agent-text 线路来源（OpenAI 兼容 Key 的模型映射） */
  userApiKeys?: UserApiKey[];
  /** 模型选择器里新增 Key / 切换 agent-text 模型，直接写入全局 AI 服务设置 */
  onAddApiKey?: (payload: Omit<UserApiKey, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateApiKey?: (id: string, patch: Partial<Omit<UserApiKey, 'id' | 'createdAt'>>) => void;
  /** 就绪且空闲时输入框的占位文案（Iris 故事版用「开始你的创作，或者 @ 引用…」）；缺省为抽屉文案。 */
  composerPlaceholder?: string;
  /** Hark 主页或主动建议卡交接过来的一条待发送提示词（消费后由 onConsumedPendingPrompt 清空）。 */
  pendingPrompt?: { id: string; text: string; projectId?: string; autoSend?: boolean } | null;
  onConsumedPendingPrompt?: () => void;
  /**
   * 版式：drawer = 画布右侧抽屉（默认，外观不变）；page = 顶栏「聊天」整页（Hark 式：窄消息列 + 底部胶囊输入框，
   * 样式在 styles/agentChatPage.css）。只换 className 与占位文案，会话、消息、发送、模型逻辑完全同一份，切换不重挂载。
   */
  variant?: 'drawer' | 'page';
}

interface AgentReference {
  id: string;
  type: 'node' | 'asset';
  label: string;
  mediaType?: string;
  /** 来自画布「添加到 Agent」分组：发送时冻结进本轮来源记录。 */
  group?: { label: string; batchId?: string };
  /** 经由输入框里的 @ 选中：正文里有对应的「@名称」token，token 删掉时引用一并移除（同 Prompt Bar）。 */
  inline?: boolean;
}

/** @ 菜单的一级分类（顺序即显示顺序）；local 只在浏览器支持本地文件夹直读时出现。 */
type MentionCategoryId = 'upload' | 'canvas' | 'skill' | 'assets' | 'local';
/** @ 菜单里能选的一项：画布节点 / 保存资产（引用）、技能、本地文件夹里的文件。上传文件是动作，不在列表里。 */
type MentionCandidate =
  | { kind: 'reference'; reference: AgentReference }
  | { kind: 'skill'; skill: DeckSkill }
  | { kind: 'local'; entry: LocalFolderEntry };

function isAgentTextConfigurationError(error?: string) {
  const message = String(error || '').toLowerCase();
  return message.includes('no agent-text route')
    || message.includes('no configured agent-text credential');
}

function agentMessageText(error: string, language: 'en' | 'zho') {
  return isAgentTextConfigurationError(error) ? translations[language].agentPanel.textRouteRequired : toDisplayError(error);
}

function localizedAgentSetupMessage(kind: AgentSetupBlocker, cause: unknown, language: 'en' | 'zho') {
  if (kind === 'credential') return translations[language].agentPanel.setupCredential;
  if (kind === 'offline') return translations[language].agentPanel.setupOffline;
  return agentSetupMessage(kind, cause);
}

function formatSessionTime(value: string, language: 'en' | 'zho') {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return '';
  const delta = Date.now() - time;
  if (language === 'en') {
    if (delta < 60_000) return 'Just now';
    if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} min ago`;
    if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} hr ago`;
  } else {
    if (delta < 60_000) return '刚刚';
    if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`;
    if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`;
  }
  return new Date(time).toLocaleDateString(language === 'en' ? 'en-US' : 'zh-CN', { month: 'numeric', day: 'numeric' });
}

function snapshotNeedsConfiguration(snapshot: IrisAgentSnapshot) {
  const latestAssistant = [...snapshot.messages].reverse().find(message => message.role === 'assistant');
  return isAgentTextConfigurationError(latestAssistant?.error);
}

/** 这一轮是否失败：只看最新一条助手消息，且用户停止不算失败（历史里的旧错误不能让之后每轮都标红）。 */
function latestTurnFailed(snapshot: { messages: Array<{ role: string; error?: string }> }) {
  const latest = [...snapshot.messages].reverse().find(message => message.role === 'assistant');
  return Boolean(latest?.error && !isAbortMessage(latest.error));
}

/** 自动压缩发生在一轮开头：只把快照里新出现的分隔条插到现有消息里（不打断本轮的流式消息）。 */
function mergeCompactionDivider(items: WorkflowAgentDisplayMessage[], fromSnapshot: WorkflowAgentDisplayMessage[]) {
  const known = new Set(items.map(item => item.id));
  const fresh = fromSnapshot.filter(item => item.compaction && !known.has(item.id));
  if (!fresh.length) return items;
  // 放在最后一条用户消息之前（压缩发生在发送这一条之前），没有就放末尾。
  let at = items.length;
  for (let index = items.length - 1; index >= 0; index -= 1) if (items[index].role === 'user') { at = index; break; }
  return [...items.slice(0, at), ...fresh, ...items.slice(at)];
}

type OutputTruncationNoteLike = { outcome: 'recovered' | 'failed'; toolNames: string[]; fromMaxTokens: number; toMaxTokens?: number };

/** 截断留痕（内核 iris.output_truncation）：一轮结束后留在对话里的一行紧凑说明，刷新后仍在。 */
export function truncationNoteText(note: OutputTruncationNoteLike, language: 'en' | 'zho'): string {
  const tools = note.toolNames.join(language === 'en' ? ', ' : '、');
  if (language === 'en') {
    return note.outcome === 'recovered'
      ? `Output was cut off (${tools}); retried once with max_tokens ${note.fromMaxTokens} → ${note.toMaxTokens} and recovered.`
      : note.toMaxTokens
        ? `Output was cut off (${tools}); a retry with max_tokens ${note.fromMaxTokens} → ${note.toMaxTokens} was still not enough. Nothing was executed.`
        : `Output was cut off (${tools}) at max_tokens ${note.fromMaxTokens} with no higher limit to retry. Nothing was executed.`;
  }
  return note.outcome === 'recovered'
    ? `输出曾被截断（${tools}）：已把上限 ${note.fromMaxTokens} → ${note.toMaxTokens} 重试一次，已恢复。`
    : note.toMaxTokens
      ? `输出被截断（${tools}）：上限 ${note.fromMaxTokens} → ${note.toMaxTokens} 重试一次仍不够，未执行。`
      : `输出被截断（${tools}）：上限 ${note.fromMaxTokens} 已到顶，没有重试，未执行。`;
}

function displayMessages(snapshot: {
  messages: Array<{ id: string; role: string; text: string; thinking?: string; toolName?: string; toolCallId?: string; isError?: boolean; timestamp?: number; error?: string; images?: Array<{ mimeType: string; data: string }>; compaction?: { tokensBefore: number }; turnContext?: TurnContextRecord; usage?: { input: number; output: number; reasoning?: number }; spend?: boolean; truncation?: OutputTruncationNoteLike }>;
  boundProductionSkill?: ProductionSkillAttachment | null;
}, language: 'en' | 'zho'): WorkflowAgentDisplayMessage[] {
  return snapshot.messages.map(message => {
    const thumbs = message.role === 'user' && !message.error ? userAttachmentThumbs(message.text, message.images) : [];
    return {
    id: message.id,
    // 用户停止显示为中性的「已中止」，不进红色错误卡。
    role: (message.error ? (isAbortMessage(message.error) ? 'system' : 'error') : message.role) as WorkflowAgentDisplayMessage['role'],
    text: message.error ? (isAbortMessage(message.error) ? abortedNoticeText(language) : agentMessageText(message.error, language)) : message.role === 'user' ? (thumbs.length ? withoutAttachmentLine(displayUserTurnText(message.text)) : displayUserTurnText(message.text)) : message.truncation ? truncationNoteText(message.truncation, language) : message.text,
    // 快照里的思考都已结束：收起显示（thinkingDone）。
    ...(message.role === 'assistant' && !message.error && message.thinking ? { thinking: message.thinking, thinkingDone: true } : {}),
    title: message.role === 'tool' ? agentToolLabel(message.toolName, language) : undefined,
    status: message.role === 'tool' ? message.isError ? 'error' : 'success' : undefined,
    createdAt: message.timestamp ? new Date(message.timestamp).toISOString() : undefined,
    ...(message.role === 'tool' ? { toolName: message.toolName, toolCallId: message.toolCallId, ...(typeof message.spend === 'boolean' ? { spend: message.spend } : {}) } : {}),
    // 结构化来源记录优先（P0）；旧会话没有记录时才从文本里的「引用上下文」解析。
    ...(message.role === 'user' ? (message.turnContext?.sources.length ? { references: turnContextReferences(message.turnContext) } : userReferences(message.text)) : {}),
    ...(message.role === 'user' ? userSkills(message.text) : {}),
    ...(thumbs.length ? { attachments: thumbs } : {}),
    ...(message.compaction ? { compaction: message.compaction } : {}),
    ...(message.role === 'assistant' && message.usage ? { usage: message.usage } : {}),
  };
  });
}

/** 用户消息里的画布引用：优先读带 nodeId 的「引用上下文」，旧消息只剩「引用：@…」时按名字。 */
function userReferences(storedText: string): Pick<WorkflowAgentDisplayMessage, 'references'> {
  const withIds = userTurnReferences(storedText);
  if (withIds.length) return { references: withIds };
  const labels = referenceLineLabels(displayUserTurnText(storedText));
  return labels.length ? { references: labels.map(label => ({ kind: 'node' as const, label })) } : {};
}

/** 用户消息里 @ 的技能（「本轮技能：」段）：气泡里正文的 @名称 画成技能胶囊。 */
function userSkills(storedText: string): Pick<WorkflowAgentDisplayMessage, 'skills'> {
  const skills = userTurnSkills(storedText);
  return skills.length ? { skills } : {};
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error || 'Iris Agent 运行失败');
}

function toolResultText(result: unknown, language: 'en' | 'zho') {
  const content = (result as { content?: Array<{ type?: string; text?: string }> })?.content;
  return content?.filter(item => item.type === 'text').map(item => item.text).filter(Boolean).join('\n') || (language === 'en' ? 'Workflow operation completed.' : 'Workflow 操作已完成');
}

export function IrisAgentPanel({ project, onActivityChange, onOpenSettings, assetLibrary, onFocusNode, userApiKeys = [], onAddApiKey, onUpdateApiKey, composerPlaceholder, pendingPrompt, onConsumedPendingPrompt, variant = 'drawer' }: IrisAgentPanelProps) {
  const client = useRef<ManagedIrisAgentClient | undefined>(undefined);
  const kernelRef = useRef<BrowserAgentRuntime | undefined>(undefined);
  const unsubscribeRef = useRef<(() => void) | undefined>(undefined);
  const unregisterLinkRef = useRef<(() => void) | undefined>(undefined);
const userApiKeysRef = useRef(userApiKeys);
  userApiKeysRef.current = userApiKeys;
  // 内核只在 route 变化时重建：无 Key 打开面板后再导入 Key/切模型，必须重新解析 route，否则一直停在 credential 阻塞。
  const searchCredential = useMemo(() => resolveSearchCredential(userApiKeys), [userApiKeys]);
  const browserRouteSignature = useMemo(() => {
    const route = resolveBrowserAgentTextRoute(userApiKeys);
    const search = resolveSearchCredential(userApiKeys);
    // 搜索凭证也决定工具集：换 Key 时必须重建内核，否则 iris_web_search 不会出现。
    const searchSignature = search ? search.baseUrl + '\u0000' + search.key : '';
    return route ? [route.provider, route.baseUrl, route.model, route.apiKey, route.streamUsage ?? '', searchSignature].join('\u0000') : '';
  }, [userApiKeys]);
  const workspaceBridge = useRef<WorkflowAgentBridge | undefined>(undefined);
  const abort = useRef<AbortController | undefined>(undefined);
  // 托管 Agent 当前回合的 id：停止只取消这一轮。
  const managedTurnId = useRef<string | undefined>(undefined);
  type PendingConfirmation = { id?: string; summary: string; resolve: (verdict: AgentConfirmVerdict) => void; request?: AgentConfirmRequest; offerMandate?: boolean; blocked?: boolean; turnIndex?: number };
  // 生成计划卡：用户做出选择后仍留在这一轮里，按画布节点实时显示「生成中 n/N → 已完成」。
  type TrackedRunPlan = { id: string; request: AgentConfirmRequest; decision: RunPlanDecision; decidedAt: number; turnIndex: number };
  type PendingAsk = { id: string; form: AgentAskForm; resolve: (result: AgentAskResult) => void };
  const composer = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  // 跟随到底部：贴近底部（或刚发送）时，新消息和流式增量自动滚到底；用户上翻阅读历史时不打扰。
  const stickToBottom = useRef(true);
  const skillAttachmentDirty = useRef(false);
  const activity = useRef(onActivityChange);
  // 审批模式（OMP approval mode）：always-ask / write（默认）/ yolo，存本机；旧的 manual/auto 自动迁移。
  const [initialMode] = useState<ApprovalMode>(() => readApprovalMode());
  const modeRef = useRef<ApprovalMode>(initialMode);
  const confirmationRef = useRef<ConfirmationQueue<PendingConfirmation>>({ current: undefined, waiting: [] });
  const [queuedConfirmations, setQueuedConfirmations] = useState(0);
  const askRef = useRef<PendingAsk | undefined>(undefined);
  // 自动模式付费授权：第一次生成时确认上限，之后上限内的生成自动批准。
  const mandateRef = useRef<AgentSpendMandate | null>(null);
  // 画布会话卡的后台运行（canvasSessionRunners）：面板忙时卡片请求不再排在面板后面。
  const runnersRef = useRef<CanvasSessionRunners | null>(null);
  // 这一轮是用户停下的（面板或卡片上的停止）：卡片显示「已停止」而不是出错 / 未读。
  const turnStoppedRef = useRef(false);
  const prepareCanvasRunRef = useRef<(request: CanvasRunnerRequest) => Promise<{ text: string; images?: ImageContent[]; turnContext?: TurnContextDraft | null }>>(async request => ({ text: request.text }));
  const projectRunnerRef = useRef<(state: CanvasRunnerState) => void>(() => undefined);
  const finishRunnerRef = useRef<(state: CanvasRunnerState) => void>(() => undefined);
  // 会话授权：「本会话总是允许此工具」覆盖同一工具、同一 tier 的后续调用；切换会话或项目时清空。
  const sessionGrantsRef = useRef(new Set<string>());
  // 按工具的用户策略（allow | deny | prompt），存本机，每种模式都生效，但绕不过工具自身的 deny 与安全覆盖。
  const [userToolPolicy, setUserToolPolicy] = useState<Record<string, ToolPolicy>>(() => readUserToolPolicy());
  const userToolPolicyRef = useRef(userToolPolicy);
  userToolPolicyRef.current = userToolPolicy;
  // 设置里撤销了一条「始终允许」（或别的标签页改了）：重读，不用刷新页面。
  useEffect(() => {
    const reload = () => setUserToolPolicy(readUserToolPolicy());
    const onStorage = (event: StorageEvent) => { if (!event.key || event.key === 'iris.agent.toolApproval') reload(); };
    window.addEventListener(TOOL_POLICY_EVENT, reload);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener(TOOL_POLICY_EVENT, reload); window.removeEventListener('storage', onStorage); };
  }, []);
  const approvalContext = useRef((): ApprovalContext => ({
    mode: modeRef.current,
    userPolicy: userToolPolicyRef.current,
    // 「只在这个项目」的始终允许（本机存值）也算；只在按 tier 询问的那一步生效，碰不到硬闸和本机动作。
    isGranted: (tool, tier) => sessionGrantsRef.current.has(sessionGrantKey(tool, tier)) || hasProjectGrant(projectRef.current.id, sessionGrantKey(tool, tier)),
  })).current;
  /** 会话授权或项目授权已覆盖这一类确认（askConfirmation 的快速放行与排队里的同类卡共用）。 */
  const grantCovers = (key: string | null) => Boolean(key && (sessionGrantsRef.current.has(key) || hasProjectGrant(projectRef.current.id, key)));
  // 内核工具（media_view）在会话期间读取最新画布节点。
  const projectRef = useRef(project);
  projectRef.current = project;
  const assetLibraryRef = useRef(assetLibrary);
  assetLibraryRef.current = assetLibrary;
  const [messages, setMessages] = useState<WorkflowAgentDisplayMessage[]>([]);
  // 计划卡挂在发起它的那一轮末尾：确认弹出时记下当前是第几轮。
  const userTurnCountRef = useRef(0);
  userTurnCountRef.current = messages.filter(message => message.role === 'user').length;
  const [prompt, setPrompt] = useState('');
  const consumedPendingIdRef = useRef<string | null>(null);
  // 项目首页交过来的一句话（autoSend）：等这个项目的会话连好再按正常发送路径发出（同一套审批 / 预算闸门）；
  // 缺文本模型等阻断时只留在输入框，不自动发。
  const autoSendRef = useRef<{ projectId: string; text: string } | null>(null);
  const sendRef = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    if (!pendingPrompt?.text || pendingPrompt.id === consumedPendingIdRef.current) return;
    if (pendingPrompt.projectId && pendingPrompt.projectId !== project.id) return;
    consumedPendingIdRef.current = pendingPrompt.id;
    setPrompt(pendingPrompt.text);
    autoSendRef.current = pendingPrompt.autoSend ? { projectId: project.id, text: pendingPrompt.text } : null;
    onConsumedPendingPrompt?.();
  }, [pendingPrompt, onConsumedPendingPrompt, project.id]);
  const [skillAttachment, setSkillAttachment] = useState<ProductionSkillAttachment>();
  const [status, setStatus] = useState<'connecting' | 'ready' | 'error'>('connecting');
  const [workspaceStatus, setWorkspaceStatus] = useState<'connecting' | 'ready' | 'error'>('connecting');
  // 一轮对话的显式状态：idle | sending | awaitingConfirmation | stopping；sending 只是派生值。
  const { turn, turnRef, dispatchTurn } = useAgentTurn();
  const sending = turn.phase !== 'idle';
  // 内核只在空闲时换线路：运行中改 Key / 切模型不能销毁内核（那会 abort 正在跑的一轮，
  // 会话里留下 "signal is aborted without reason"），等这一轮结束再重建。
  const [kernelRouteSignature, setKernelRouteSignature] = useState(browserRouteSignature);
  useEffect(() => {
    if (!sending) setKernelRouteSignature(browserRouteSignature);
  }, [browserRouteSignature, sending]);
  const [turnStartedAt, setTurnStartedAt] = useState<number>();
  const [confirmation, setConfirmation] = useState<PendingConfirmation>();
  const [pendingAsk, setPendingAsk] = useState<PendingAsk>();
  // 刷新 / 重开前被打断的提问卡、确认卡（内核快照 interrupted + 本机记录找回；见 agentInterruptedCard）。
  const [interruptedCard, setInterruptedCard] = useState<InterruptedCard | null>(null);
  const [mandate, setMandate] = useState<AgentSpendMandate | null>(null);
  const [mandateTasks, setMandateTasks] = useState(10);
  const [mode, setMode] = useState<ApprovalMode>(initialMode);
  // 会话 id 还没落定（新对话第一轮之前）时选的模式：落定后记到这段对话上。
  const pendingSessionModeRef = useRef<ApprovalMode | null>(null);
  const applyApprovalMode = (item: ApprovalMode) => {
    modeRef.current = item;
    // 询问模式不使用付费授权；切过去时撤销已有授权。
    if (item === 'always-ask') { mandateRef.current = null; setMandate(null); }
    setMode(item);
  };
  // 权限模式只有这一个入口：输入框的 询问 / 自动 / 完全访问 按钮与底部三段开关都走这里。
  // 2026-12-20 起按对话记（writeSessionApprovalMode）；新对话的默认跟着最近一次选择，但完全访问不往外带。
  const selectApprovalMode = (item: ApprovalMode) => {
    applyApprovalMode(item);
    const sessionId = activeSessionIdRef.current;
    if (sessionId) writeSessionApprovalMode(projectRef.current.id, sessionId, item);
    else pendingSessionModeRef.current = item;
    rememberDefaultApprovalMode(item);
  };
  const hasMessages = messages.length > 0;
  // 「回到最新消息」：离底超过 1/3 屏时显示。跟随底部只在用户没往上翻时生效，流式输出不会把人拉回底部。
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  useLayoutEffect(() => {
    const scrollers = messageScrollers(messagesRef.current);
    const lastTop = new WeakMap<HTMLElement, number>();
    const onScroll = (event: Event) => {
      const el = event.currentTarget as HTMLElement;
      if (el !== activeMessageScroller(messagesRef.current)) return;
      const metrics = { scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
      stickToBottom.current = nextStickToBottom(stickToBottom.current, metrics, lastTop.get(el) ?? el.scrollTop);
      lastTop.set(el, el.scrollTop);
      setAwayFromBottom(isAwayFromBottom(metrics));
    };
    scrollers.forEach(el => el.addEventListener('scroll', onScroll, { passive: true }));
    return () => scrollers.forEach(el => el.removeEventListener('scroll', onScroll));
  }, [hasMessages]);
  const [trackedPlans, setTrackedPlans] = useState<TrackedRunPlan[]>([]);
  const trackedPlansRef = useRef<TrackedRunPlan[]>([]);
  trackedPlansRef.current = trackedPlans;
  useLayoutEffect(() => {
    if (!stickToBottom.current) {
      const el = activeMessageScroller(messagesRef.current);
      if (el) setAwayFromBottom(isAwayFromBottom({ scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }));
      return;
    }
    for (const el of messageScrollers(messagesRef.current)) el.scrollTop = el.scrollHeight;
    setAwayFromBottom(false);
  }, [messages, sending, confirmation, trackedPlans]);
  const scrollToLatest = () => {
    stickToBottom.current = true;
    setAwayFromBottom(false);
    const el = activeMessageScroller(messagesRef.current);
    if (el) smoothScrollTo(el, el.scrollHeight);
  };
  // 引用回复：输入框上方的引用条；发送时以 Markdown 引用块拼进这条用户消息。
  const [quote, setQuote] = useState<{ messageId: string; text: string } | null>(null);
  // 面板内所有浮层共用一个 openLayer：同一时刻只开一个，Escape/外部点击统一关闭。
  const [layers, dispatchLayer] = useReducer(agentLayerReducer, closedLayers);
  const { layer: openLayer, slashQuery } = layers;
  const modeOpen = openLayer === 'mode';
  const sessionsOpen = openLayer === 'sessions';
  const mentionOpen = openLayer === 'mention';
  const attachmentOpen = openLayer === 'attachment';
  const modelPickerOpen = openLayer === 'modelPicker';
  // 历史对话菜单：打开即聚焦，↑/↓ 在条目间移动，首字母跳转，Esc 关闭。
  const sessionMenuKeys = useMenuKeyboard({ open: sessionsOpen, onClose: () => dispatchLayer({ type: 'close', layer: 'sessions' }) });
  // 「+」菜单（引用 / 创作模式）：↑/↓ 在条目间移动，Esc 关闭。
  const attachmentMenuKeys = useMenuKeyboard({ open: attachmentOpen, onClose: () => dispatchLayer({ type: 'close', layer: 'attachment' }) });
  const skillOpen = openLayer === 'skill';
  const [references, setReferences] = useState<AgentReference[]>([]);
  // TapNow 式「选中即上下文」（只在画布抽屉里）：画布选中的节点作为缩略方块出现在 composer 顶部并随消息发送；
  // × 只排除这一组选中里的某个节点，选中变化时排除清零。
  const [selectionExcluded, setSelectionExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const selectionKey = (project.selectedNodeIds || []).join('\u0000');
  useEffect(() => { setSelectionExcluded(new Set()); }, [selectionKey]);
  const selectionNodes = variant === 'drawer'
    ? canvasSelectionReferenceNodes(project.nodes, project.selectedNodeIds, selectionExcluded, new Set(references.filter(reference => reference.type === 'node').map(reference => reference.id)))
    : [];
  const selectionReferences: AgentReference[] = selectionNodes.map(node => ({ id: node.id, type: 'node' as const, label: node.title || '未命名节点', mediaType: node.type }));
  // 对话框本地附件（粘贴截图 / 拖入视频）：只在当轮对话里作为图片内容发送，不写画布。
  const [attachments, setAttachments] = useState<AgentComposerAttachment[]>([]);
  // 复制反馈：按钮短暂显示「已复制」。
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attachmentsRef = useRef<AgentComposerAttachment[]>([]);
  attachmentsRef.current = attachments;
  const [attachDragActive, setAttachDragActive] = useState(false);
  const [attachDragCount, setAttachDragCount] = useState(0);
  const attachDragDepth = useRef(0);
  const [mentionQuery, setMentionQuery] = useState('');
  const [creationMode, setCreationMode] = useState<AgentCreationMode>('all');
  const [preferredModel, setPreferredModel] = useState<AgentModelSelection | null>(null);
  // ProductionSkillDeck 注册的键盘处理：返回 true 表示该按键已被 Skill 列表消费。
  const skillNav = useRef<((key: string) => boolean) | null>(null);
  const [groupBanner, setGroupBanner] = useState<(AgentGroupPayload & { saved?: boolean; installed?: boolean; evaluationNote?: string }) | null>(null);
  const presentConfirmation = (next: PendingConfirmation) => {
    const pending = next.id ? next : { ...next, id: crypto.randomUUID() };
    // 并行工具调用的确认排队逐张出，不顶替（顶替会把前一张静默判成拒绝）。
    const shown = enqueueConfirmation(confirmationRef.current, pending);
    setQueuedConfirmations(confirmationRef.current.waiting.length);
    if (!shown) return;
    // 记下这张待确认的卡：刷新 / 关页后能找回「刚才在等你确认什么」（不会自动重跑）。
    savePendingConfirm(projectRef.current.id, activeSessionIdRef.current, { summary: pending.summary, request: pending.request });
    setConfirmation(pending);
    dispatchTurn({ type: 'confirmRequested' });
    activity.current('waiting');
  };
  const settleConfirmation = (pending: PendingConfirmation, approved: AgentConfirmVerdict) => {
    if (confirmationRef.current.current !== pending) return;
    const nextActivity = activityAfterConfirmation(turnRef.current.phase);
    pending.resolve(approved);
    // 刚授予的本会话授权覆盖排队里的同类调用：直接放行，不再弹同一张卡。
    const following = advanceConfirmation(confirmationRef.current, item => {
      const key = confirmGrantKey(item.request);
      return Boolean(key && !item.blocked && confirmScopesFor(item.request).includes('session') && grantCovers(key));
    });
    setQueuedConfirmations(confirmationRef.current.waiting.length);
    setConfirmation(following);
    if (following) {
      savePendingConfirm(projectRef.current.id, activeSessionIdRef.current, { summary: following.summary, request: following.request });
      return;
    }
    clearPendingConfirm(projectRef.current.id, activeSessionIdRef.current);
    dispatchTurn({ type: 'confirmResolved' });
    if (nextActivity) activity.current(nextActivity);
  };
  const rejectConfirmations = () => {
    rejectAllConfirmations(confirmationRef.current);
    setQueuedConfirmations(0);
    setConfirmation(undefined);
    clearPendingConfirm(projectRef.current.id, activeSessionIdRef.current);
  };
  /**
   * 「全部拒绝」与「直接打字 = 拒绝并告诉它怎么改」（2026-12-20，Raycast taste 审批余项）：
   * 这一轮里所有等你确认的项（当前这张 + 排队的，包括子 Agent 经主面板确认卡排进来的）一起拒绝，这一轮继续往下走。
   * 带说明时说明回给 Agent（不是笼统的「用户拒绝」）。返回拒绝了几项。
   */
  const denyAllConfirmations = (note?: string): number => {
    const queue = confirmationRef.current;
    if (!queue.current) return 0;
    const nextActivity = activityAfterConfirmation(turnRef.current.phase);
    const count = denyAllPendingConfirmations(queue, note ? { approved: false, note } : false);
    setQueuedConfirmations(0);
    setConfirmation(undefined);
    clearPendingConfirm(projectRef.current.id, activeSessionIdRef.current);
    dispatchTurn({ type: 'confirmResolved' });
    if (nextActivity) activity.current(nextActivity);
    return count;
  };
  const presentAsk = (request: AgentAskRequest): Promise<AgentAskResult> => {
    // 结构化提问已在内核里校验成表单；旧的 html 契约仍按受控字段解析。
    const parsed = request.form ? { ok: true as const, form: request.form } : parseAgentAskHtml(request.html || '');
    if ('error' in parsed) return Promise.resolve({ ok: false, error: parsed.error });
    askRef.current?.resolve({ ok: false, error: '新的提问替换了本次提问。' });
    return new Promise(resolve => {
      const pending = { id: crypto.randomUUID(), form: parsed.form, resolve };
      askRef.current = pending;
      setPendingAsk(pending);
      dispatchTurn({ type: 'confirmRequested' });
      activity.current('waiting');
    });
  };
  const settleAsk = (pending: PendingAsk, result: AgentAskResult) => {
    if (askRef.current?.id !== pending.id) return;
    const nextActivity = activityAfterConfirmation(turnRef.current.phase);
    askRef.current = undefined;
    pending.resolve(result);
    setPendingAsk(undefined);
    dispatchTurn({ type: 'confirmResolved' });
    if (nextActivity) activity.current(nextActivity);
  };
  const decideConfirmation = (pending: PendingConfirmation, approved: boolean, scope: AgentConfirmScope) => {
    if (approved && scope !== 'once') {
      const request = pending.request;
      if (pending.offerMandate && request?.kind === 'generation') {
        // 本次对话的付费授权仍走任务上限：上限内自动批准，超出再问。
        const granted = consumeSpendMandate(createSpendMandate({ maxTasks: Math.max(mandateTasks, spendDemand(request.gates).tasks) }), request);
        mandateRef.current = granted;
        setMandate(granted);
      } else {
        const key = confirmGrantKey(request);
        if (key && scope === 'project') {
          // 「只在这个项目」：存本机，这个项目的每段对话都生效；设置里可撤销。本机动作拿不到这个选项（addProjectGrant 也会拒绝）。
          addProjectGrant({ projectId: projectRef.current.id, key, label: confirmScopeLabel(request, language === 'zho' ? 'zho' : 'en') || request?.tool || request?.command || key, grantedAt: Date.now() });
        }
        if (key && scope === 'session') {
          sessionGrantsRef.current.add(key);
          // 设置里「已保存的允许」能看到并撤销它（范围：只在这段对话）。
          useAgentApprovalGrantsStore.getState().addSessionGrant({ key, label: confirmScopeLabel(request, language === 'zho' ? 'zho' : 'en') || request?.tool || request?.command || key, projectId: projectRef.current.id, sessionId: activeSessionIdRef.current, grantedAt: Date.now() });
        }
      }
    }
    settleConfirmation(pending, approved);
  };
  // 设置里「已保存的允许」：撤销这段对话的会话授权 / 付费授权（面板内存里的那份才是权威）。
  useEffect(() => useAgentApprovalGrantsStore.getState().register({
    revokeSessionGrant: key => { sessionGrantsRef.current.delete(key); },
    revokeMandate: () => { mandateRef.current = null; setMandate(null); },
    resetSessionMode: () => selectApprovalMode('always-ask'),
  }), []);
  /** 生成计划卡的三个选择：仍是同一个确认请求；只有「创建并自动生成」批准，另两个带说明拒绝。 */
  const decideRunPlan = (pending: PendingConfirmation, decision: RunPlanDecision, options: { session: boolean }) => {
    const request = pending.request;
    if (request) {
      const tracked: TrackedRunPlan = { id: pending.id || crypto.randomUUID(), request, decision, decidedAt: Date.now(), turnIndex: pending.turnIndex ?? 0 };
      setTrackedPlans(current => [...current.filter(item => item.id !== tracked.id), tracked]);
      // 计划卡随会话保存：切换会话、刷新后回到这段对话仍挂在原来那一轮。
      saveRunPlan(projectRef.current.id, activeSessionIdRef.current, tracked);
    }
    if (runPlanApproved(decision)) {
      decideConfirmation(pending, true, options.session ? 'session' : 'once');
      return;
    }
    settleConfirmation(pending, { approved: false, note: runPlanDenialNote(decision === 'manual' ? 'manual' : 'adjust', runPlanNodeIds(request).length) });
    if (decision === 'adjust') focusComposer();
  };
  const askConfirmation = useRef((summary: string, request?: AgentConfirmRequest): Promise<AgentConfirmVerdict> => {
    // 停止中的轮次不再弹确认卡：直接拒绝，让内核尽快收尾。
    if (turnRef.current.phase === 'stopping') return Promise.resolve(false);
    const current = mandateRef.current;
    // 付费授权只在 write / yolo 模式生效；手动确认模式逐次询问。
    if (modeRef.current !== 'always-ask' && current && request && evaluateSpendMandate(current, request).allow) {
      const next = consumeSpendMandate(current, request);
      mandateRef.current = next;
      setMandate(next);
      return Promise.resolve(true);
    }
    const grantKey = confirmGrantKey(request);
    if (grantKey && !planBlocked(request) && confirmScopesFor(request).includes('session') && grantCovers(grantKey)) {
      return Promise.resolve(true);
    }
    return new Promise<AgentConfirmVerdict>(resolve => {
      const offerMandate = modeRef.current !== 'always-ask' && request?.kind === 'generation' && (request.gates?.length ?? 0) > 0 && !planBlocked(request);
      if (offerMandate) setMandateTasks(defaultMandateTasks(request));
      // 有计划时由 GenerationPlanCard 展示，文本摘要只给 CLI/无宿主。
      presentConfirmation({ summary: request?.gates?.length ? '' : summary, resolve, request, offerMandate, blocked: planBlocked(request), turnIndex: Math.max(0, userTurnCountRef.current - 1) });
    });
  }).current;
  // 只认批准 / 拒绝的入口（托管 Agent 的可逆写入确认）用这个；bridge 的生成确认直接拿带说明的结果。
  const askConfirmationBoolean = useRef((summary: string, request?: AgentConfirmRequest): Promise<boolean> =>
    askConfirmation(summary, request).then(verdict => readConfirmVerdict(verdict).approved)).current;
  useEffect(() => {
    setAgentGateKeysProvider(() => userApiKeysRef.current);
    return () => setAgentGateKeysProvider(null);
  }, []);
  const [replaceTarget, setReplaceTarget] = useState<AgentReference | null>(null);
  const [sessionList, setSessionList] = useState<Array<{ id: string; title: string; updatedAt: string }>>([]);
  // 会话菜单里切换「历史对话 / 项目记忆」两种列表；项目记忆与内置 Agent 共用同一个 store。
  const [sessionMenuView, setSessionMenuView] = useState<'sessions' | 'memory'>('sessions');
  const memoryEntries = useAgentMemoryStore(state => state.byProject[project.id]);
  useEffect(() => { void useAgentMemoryStore.getState().load(project.id).catch(() => undefined); }, [project.id]);
  const [activeSessionId, setActiveSessionId] = useState('');
  const activeSessionIdRef = useRef('');
  activeSessionIdRef.current = activeSessionId;
  useEffect(() => { sessionGrantsRef.current.clear(); useAgentApprovalGrantsStore.getState().clearSession(); }, [activeSessionId]);
  // 权限模式按对话：换到一段对话就用它记下的模式（没记过用默认）；会话 id 落定前选的模式记到这段新对话上。
  useEffect(() => {
    if (!activeSessionId) return;
    const pending = pendingSessionModeRef.current;
    pendingSessionModeRef.current = null;
    if (pending) { writeSessionApprovalMode(project.id, activeSessionId, pending); applyApprovalMode(pending); return; }
    applyApprovalMode(approvalModeForSession(project.id, activeSessionId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId, project.id]);
  // 设置「Agent 已保存的允许」显示这段对话的权限模式，可以改回「询问」。
  useEffect(() => { useAgentApprovalGrantsStore.getState().setSessionMode(activeSessionId ? mode : null); }, [mode, activeSessionId]);
  // 换会话 / 项目：引用条不跟过来（会话 id 第一次落定时不算换）；计划卡换成那段会话自己保存的。
  const previousSessionId = useRef('');
  useEffect(() => {
    const previous = previousSessionId.current;
    if (previous && previous !== activeSessionId) setQuote(null);
    previousSessionId.current = activeSessionId;
    if (!activeSessionId) { setTrackedPlans([]); return; }
    // 会话 id 第一次落定前已选择的卡（例如新会话的第一轮）归到这段会话，不丢。
    if (!previous) trackedPlansRef.current.forEach(plan => saveRunPlan(project.id, activeSessionId, plan));
    setTrackedPlans(readRunPlans(project.id, activeSessionId));
  }, [activeSessionId, project.id]);
  useEffect(() => { setQuote(null); }, [project.id]);
  // Lane15 first-run UX: setupBlocker classifies a cold-open/send failure via
  // the executor taxonomy (runtimeHealth) instead of raw strings, so the panel
  // can render a real next step ('Add API key') instead of a jargon dead end.
  const [setupBlocker, setSetupBlocker] = useState<AgentSetupBlocker | null>(null);
  const needsConfiguration = needsCredential(setupBlocker);
  const language = useWorkspaceStore(s => s.language);
  const voiceInput = useVoiceInput({
    language,
    onFinalTranscript: transcript => {
      setPrompt(prev => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
    },
  });
  // 确认卡按节点标题描述操作：读画布的实时节点，Agent 刚建的节点也能叫出名字。
  const liveNodes = useWorkflowStore(s => s.projects.find(item => item.id === project.id)?.nodes) || project.nodes;
  // 「改动」回执读画布的最新 ChangeSet（写入在 store 里，props 上的 project 可能慢一拍）。
  const liveChangeSets = useWorkflowStore(s => s.projects.find(item => item.id === project.id)?.draftChangeSets) || project.draftChangeSets;
  const languageRef = useRef(language);
  languageRef.current = language;
  const t = useCallback((key: string, ...args: Array<number | string>): string => {
    const dict = translations[language] || translations.en;
    const value = key.split('.').reduce<unknown>((current, part) => {
      if (!current || typeof current !== 'object' || !(part in current)) return undefined;
      return (current as Record<string, unknown>)[part];
    }, dict as unknown);
    if (typeof value === 'function') return String(value(...args));
    return value === undefined ? key : String(value);
  }, [language]);
  useTooltipLayer();
  const contextMeterCopy = useMemo<AgentContextMeterCopy>(() => ({
    title: t('agentPanel.compactContext'),
    usage: (used, max, percent) => t('agentPanel.compactConfirmUsage', used, max, percent),
    hint: t('agentPanel.compactContextHint'),
    notNeeded: t('agentPanel.compactNotNeeded'),
    compact: t('agentPanel.compactConfirmAction'),
    cancel: t('agentPanel.compactConfirmCancel'),
    skip: t('agentPanel.compactConfirmSkip'),
    meterTip: (used, max, percent) => t('agentPanel.contextMeterTip', used, max, percent),
  }), [t]);

  const untitledAsset = t('agentPanel.referenceUntitledAsset');
  const referenceGroups = useMemo(() => {
    // @ 后实时筛选：名称子串（忽略空格）或类型词（图片 / 视频 / image…），见 pickerNavigation。
    const matches = (item: { label: string; mediaType?: string }) => matchesReference(item, mentionQuery);
    // 同名（如默认标题都叫「图片」）先编号成 图片1 / 图片2：@ 菜单、chip、正文 token、引用上下文用同一个名字，
    // 正文里的「@图片1」才能唯一对上某个节点。编号在筛选前做，输入查询时名字不跳。
    const all = disambiguateLabels<AgentReference>([
      ...project.nodes
        .filter(node => node.isVisible !== false)
        .map(node => ({ id: node.id, type: 'node' as const, label: node.title || '未命名节点', mediaType: node.type })),
      ...(assetLibrary?.items || [])
        .map(item => ({ id: item.id, type: 'asset' as const, label: item.name || untitledAsset, mediaType: item.mimeType })),
    ]);
    return {
      labels: all.map(item => item.label),
      // 图片/视频节点排在前面，方便 @ 引用画面素材。
      nodes: all
        .filter(item => item.type === 'node')
        .filter(matches)
        .sort((a, b) => Number(a.mediaType !== 'image' && a.mediaType !== 'video') - Number(b.mediaType !== 'image' && b.mediaType !== 'video'))
        .slice(0, 60),
      assets: all
        .filter(item => item.type === 'asset')
        .filter(matches)
        .slice(0, 60),
    };
  }, [assetLibrary?.items, mentionQuery, project.nodes, untitledAsset]);
  // ── 统一的 @ 菜单：上传文件 / 画布素材 / 技能 / 保存资产 / 本地文件 ──
  // 每个分类给出同一种候选（MentionCandidate），选中都走 pickMention：加进本轮上下文 + 在光标处写入 @token。
  const skillCopy = SKILL_COPY[language];
  const skillCatalog = useSkillCatalog(skillCopy);
  const mentionSkills = useMemo(
    () => [...skillCatalog.mine, ...skillCatalog.installed].filter(skill => skill.enabled && skill.installed && skillMatches(skill, mentionQuery)).slice(0, 60),
    [skillCatalog.mine, skillCatalog.installed, mentionQuery],
  );
  const localFolderAvailable = isLocalFolderSupported();
  const [localFiles, setLocalFiles] = useState<{ status: 'idle' | 'loading' | 'ready' | 'no-folder' | 'needs-permission' | 'error'; entries: LocalFolderEntry[]; pendingFolderIds: string[]; error?: string }>({ status: 'idle', entries: [], pendingFolderIds: [] });
  const mentionLocalEntries = useMemo(() => {
    const query = mentionQuery.trim().toLowerCase();
    return localFiles.entries.filter(entry => !query || entry.name.toLowerCase().includes(query) || entry.relativePath.toLowerCase().includes(query)).slice(0, 60);
  }, [localFiles.entries, mentionQuery]);
  const mentionCandidates = useMemo<Record<MentionCategoryId, MentionCandidate[] | undefined>>(() => ({
    upload: undefined,
    canvas: referenceGroups.nodes.map(reference => ({ kind: 'reference', reference })),
    skill: mentionSkills.map(skill => ({ kind: 'skill', skill })),
    assets: referenceGroups.assets.map(reference => ({ kind: 'reference', reference })),
    local: localFolderAvailable ? mentionLocalEntries.map(entry => ({ kind: 'local', entry })) : undefined,
  }), [referenceGroups, mentionSkills, mentionLocalEntries, localFolderAvailable]);
  const mentionCategoryIds = useMemo<MentionCategoryId[]>(() => (['upload', 'canvas', 'skill', 'assets', 'local'] as const).filter(id => id !== 'local' || localFolderAvailable), [localFolderAvailable]);
  const [mentionCategory, setMentionCategory] = useState<MentionCategoryId>('canvas');
  const replaceTargetRef = useRef<AgentReference | null>(null);
  replaceTargetRef.current = replaceTarget;
  // 从「+ → 节点 / 素材」打开时已经选好分类，打开时不再重置。
  const pickerOpenedFromButton = useRef(false);
  const [mentionFocus, setMentionFocus] = useState<MentionMenuFocus>('sub');
  const [mentionHighlight, setMentionHighlight] = useState(-1);
  const mentionListId = useId();
  const mentionOptionId = (categoryId: string, key: string) => `${mentionListId}-${categoryId}-${key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const activeCandidates = mentionCandidates[mentionCategory] || [];
  // 打开菜单：默认停在「画布素材」列表第一项（Enter 直接选中最可能的那个，与原来的 @ 列表一致）；
  // 输入 @查询 后当前分类没有匹配时，跳到第一个有匹配的分类。
  const mentionWasOpen = useRef(false);
  useEffect(() => {
    const justOpened = openLayer === 'mention' && !mentionWasOpen.current;
    mentionWasOpen.current = openLayer === 'mention';
    if (openLayer !== 'mention') return;
    if (justOpened && !replaceTargetRef.current && !pickerOpenedFromButton.current) {
      setMentionFocus('sub');
      setMentionCategory(mentionCandidates.canvas?.length ? 'canvas' : mentionCategoryIds.find(id => mentionCandidates[id]?.length) || 'canvas');
      return;
    }
    pickerOpenedFromButton.current = false;
    setMentionCategory(current => {
      if (mentionCandidates[current]?.length) return current;
      return mentionCategoryIds.find(id => mentionCandidates[id]?.length) || current;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mentionQuery, openLayer]);
  useEffect(() => { setMentionHighlight(activeCandidates.length ? 0 : -1); }, [mentionQuery, openLayer, mentionCategory, activeCandidates.length]);
  const highlightedCandidate = mentionFocus === 'sub' && mentionHighlight >= 0 ? activeCandidates[mentionHighlight] : undefined;
  const highlightedReference = highlightedCandidate?.kind === 'reference' ? highlightedCandidate.reference : undefined;
  const candidateKey = (candidate: MentionCandidate) => candidate.kind === 'reference'
    ? `${candidate.reference.type}:${candidate.reference.id}`
    : candidate.kind === 'skill' ? `skill:${candidate.skill.key}` : `local:${candidate.entry.folderId}/${candidate.entry.relativePath}`;

  useEffect(() => { activity.current = onActivityChange; }, [onActivityChange]);

  // UX-AGT-02: every popover in the agent panel (生成模式 menu, 历史对话 list,
  // @ picker, Skill picker) must dismiss on Escape and on outside click — the
  // standard transient-layer contract. While open they cover the composer
  // textarea, so leaving them pinned is a real blocker.
  useEffect(() => {
    if (openLayer === null) return;
    const closeAll = () => dispatchLayer({ type: 'closeAll' });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAll();
    };
    const onPointer = (event: PointerEvent) => {
      const root = rootRef.current;
      if (!root) return;
      const target = event.target as Node | null;
      if (target && root.contains(target)) {
        // Click inside the panel — only dismiss if it landed outside the
        // popover/menu itself so clicks on menu items still register.
        const el = target as Element;
        if (el.closest?.('.agent-mode-menu, .agent-session-menu, .agent-mention-menu, .agent-reference-picker, .agent-attachment-menu, .agent-skill-picker, .studio-hub-layer, [aria-expanded="true"]')) return;
      }
      closeAll();
    };
    document.addEventListener('keydown', onKey);
    // pointerdown (not mousedown): the canvas uses React synthetic pointer
    // events that may preventDefault the mousedown that would follow, so a
    // mousedown listener can be flaky here — pointerdown is the reliable one.
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [openLayer]);
  useEffect(() => {
    // 与下方主连接 effect 相同的 active 防护：异步 settle 后组件可能已卸载/切换项目
    let active = true;
    skillAttachmentDirty.current = false;
    setSkillAttachment(undefined);
    setReferences([]);
    dispatchLayer({ type: 'close', layer: 'mention' });
    const pending = consumePendingProductionSkill(project.id);
    if (!pending) return () => { active = false; };
    setPrompt(pending.prompt);
    const showError = (message: string) => {
      if (!active) return;
      skillAttachmentDirty.current = false;
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: message }]);
    };
    const bundled = getBundledProductionSkill(pending.skillId);
    if (bundled && bundled.version === pending.skillVersion) {
      skillAttachmentDirty.current = true;
      void createProductionSkillAttachment(bundled)
        .then(attachment => {
          if (active) setSkillAttachment(attachment);
        })
        .catch(error => showError(errorMessage(error)));
      return () => { active = false; };
    }
    void (async () => {
      try {
        const registry = await createLocalSkillRegistry();
        if (!active) return;
        if (!registry) throw new Error('本机 Skill 需要桌面端 Managed Agent 连接。');
        const manifest = await registry.getSkillManifest(pending.skillId);
        if (!active) return;
        if (manifest.version !== pending.skillVersion) {
          throw new Error(`制作 Skill 版本不匹配：${pending.skillId}@${pending.skillVersion}`);
        }
        skillAttachmentDirty.current = true;
        setSkillAttachment(createSkillAttachment({
          id: manifest.id,
          version: manifest.version,
          contentHash: manifest.contentHash,
          displayName: manifest.displayName,
          trustTier: manifest.trustTier,
        }));
      } catch (error) {
        showError(errorMessage(error));
      }
    })();
    return () => { active = false; };
  }, [project.id]);
  useEffect(() => {
    let active = true;
    client.current = undefined;
    kernelRef.current = undefined;
    setConfirmation(undefined);
    askRef.current?.resolve({ ok: false, cancelled: true });
    askRef.current = undefined;
    setPendingAsk(undefined);
    mandateRef.current = null;
    sessionGrantsRef.current.clear();
    useAgentApprovalGrantsStore.getState().clearSession();
    setMandate(null);
    setStatus('connecting');
    setSetupBlocker(null);

    const startBrowserKernel = async () => {
      const route = resolveBrowserAgentTextRoute(userApiKeysRef.current);
      if (!route) {
        if (!active) return;
        setStatus('ready');
        setWorkspaceStatus('ready');
        setSetupBlocker('credential');
        setMessages([{ id: 'agent-text-config', role: 'error', text: translations[language].agentPanel.textRouteRequired }]);
        activity.current('error');
        return;
      }
      const confirm = askConfirmation;
      // Shared project receipts are read-only reference text, never merged memory.
      const receiptContext = formatReceiptContext(useAgentReceiptStore.getState().byProject[project.id] || []);
      const kernel = await BrowserAgentRuntime.connect({
        projectId: project.id,
        route,
        confirm,
        ask: presentAsk,
        systemPrompt: BROWSER_DEFAULT_SYSTEM_PROMPT + receiptContext,
        getNodes: () => projectRef.current.nodes,
        webSearch: searchCredential ?? undefined,
        getApproval: approvalContext,
        getDraftVersion: () => projectRef.current.draftVersion,
      });
      if (!active) { await kernel.close(); return; }
      kernelRef.current = kernel;
      // 画布会话卡的后台运行：面板忙时卡片请求交给这里（同一条线路、同一套工具策略 / 付费授权，不登记为项目活动运行时）。
      // 后台运行时工厂：画布会话卡与 Iris Link（CLI 发起的回合）共用这一份（同一条线路、系统提示、Tool Policy）。
      const connectBackground: CanvasSessionRunnerDeps['connect'] = ({ session, confirm: runnerConfirm, ask }) => BrowserAgentRuntime.connect({
        projectId: project.id,
        route,
        confirm: runnerConfirm,
        ask,
        systemPrompt: BROWSER_DEFAULT_SYSTEM_PROMPT + receiptContext,
        getNodes: () => projectRef.current.nodes,
        webSearch: searchCredential ?? undefined,
        // 每个会话单独审批：用这段会话自己记下的权限模式（没记过用默认），沿用按工具策略，不继承面板会话的「本会话总是允许」。
        getApproval: () => ({ mode: session && session !== 'new' ? approvalModeForSession(project.id, session.id) : readApprovalMode(), userPolicy: userToolPolicyRef.current }),
        getDraftVersion: () => projectRef.current.draftVersion,
      }, { register: false, session });
      const runnerMandate = {
        get: () => mandateRef.current,
        set: (next: AgentSpendMandate) => { mandateRef.current = next; setMandate(next); },
        enabled: () => modeRef.current !== 'always-ask',
      };
      const isSessionBusy = (sessionId: string) => turnRef.current.phase !== 'idle' && activeSessionIdRef.current === sessionId;
      const runners = new CanvasSessionRunners({
        projectId: project.id,
        language: language === 'zho' ? 'zho' : 'en',
        connect: connectBackground,
        prepare: request => prepareCanvasRunRef.current(request),
        toDisplay: snap => displayMessages(snap as IrisAgentSnapshot, languageRef.current),
        mandate: runnerMandate,
        isSessionBusy,
        onChange: state => { projectRunnerRef.current(state); notifyAgentLinkRunner(project.id, state); },
        onSession: async (cardNodeId, sessionId, request) => {
          const bound = await bindAgentSessionCard({ projectId: project.id, nodeId: cardNodeId, sessionId, prompt: request.text });
          if (bound.ok === false) throw new Error(bound.error);
        },
        onFinished: state => { finishRunnerRef.current(state); notifyAgentLinkRunner(project.id, state); },
        storage: defaultRunnerStorage(),
        toolLabel: name => agentToolLabel(name, languageRef.current === 'zho' ? 'zho' : 'en'),
        toolResultText: result => toolResultText(result, languageRef.current),
      });
      runnersRef.current = runners;
      runners.restore();
      // Iris Link：把这些现成能力登记给 CLI 命令（本机 loopback 或线上中继进来的）；Key 只在 connectBackground 里使用。
      unregisterLinkRef.current?.();
      unregisterLinkRef.current = registerAgentLinkHost({
        projectId: project.id,
        language: languageRef.current === 'zho' ? 'zho' : 'en',
        connectBackground,
        prepare: request => prepareCanvasRunRef.current(request),
        toDisplay: snap => displayMessages(snap as IrisAgentSnapshot, languageRef.current),
        listSessions: () => kernel.listSessions(),
        canvasRunners: runners,
        mandate: runnerMandate,
        approval: () => ({ mode: modeRef.current, userPolicy: userToolPolicyRef.current }),
        isSessionBusy,
        model: () => ({ id: route.model, provider: route.provider }),
        toolLabel: name => agentToolLabel(name, languageRef.current === 'zho' ? 'zho' : 'en'),
        toolResultText: result => toolResultText(result, languageRef.current),
      });
      const snapshot = await kernel.snapshot() as IrisAgentSnapshot;
      const unsubscribe = kernel.subscribe(event => {
        if (!active) return;
        mapKernelEvent(event);
      });
      unsubscribeRef.current = unsubscribe;
      setMessages(displayMessages(snapshot, language));
      if (snapshot.contextUsage) setContextUsage(snapshot.contextUsage);
      if (snapshot.boundProductionSkill) setSkillAttachment(snapshot.boundProductionSkill);
      restoreInterruptedRef.current(snapshot);
      setStatus('ready');
      setWorkspaceStatus('ready');
      setSetupBlocker(null);
      activity.current(snapshot.messages.length ? 'done' : 'idle');
      void refreshSessions();
    };

    void getManagedAgentConnection()
      .then(async connection => {
        // 网页端没有桌面 Runtime：托管 Agent 的文本出口（/v1/agent-text/stream）不可用。
        // 有可用的浏览器文本线路时，对话走浏览器内核，Key 直连；桌面端仍走托管 Agent。
        if (!connection || (!isTauri() && resolveBrowserAgentTextRoute(userApiKeysRef.current))) return startBrowserKernel();
        const next = new ManagedIrisAgentClient(connection);
        const snapshot = await next.session(project.id);
        if (!active) return;
        client.current = next;
        if (typeof EventSource === 'function') {
          const bridge = new WorkflowAgentBridge({
            url: connection.url,
            token: connection.token,
            // 计划卡的「创建后手动生成 / 调整后再创建」带说明回给托管 Agent（DEFERRED_BY_USER），不是笼统的拒绝。
            confirm: askConfirmation,
            // 托管 Agent 的可逆写入走同一个审批解析器；删除 / 付费由 bridge 的高风险确认单独处理。
            confirmWrite: (summary, request) => {
              if (!request) return askConfirmationBoolean(summary, request);
              const tool = request.tool || request.command;
              const resolution = resolveToolApproval({ ...approvalContext(), tool, decision: toolApprovalFor(request.command, { ...(request.args || {}) }) });
              if (resolution.action === 'allow') return true;
              if (resolution.action === 'deny') return false;
              return askConfirmationBoolean(summary, { ...request, tool, tier: resolution.tier, grantable: resolution.grantable, ...(resolution.reason ? { reason: resolution.reason } : {}) });
            },
            onStatus: nextStatus => {
              if (!active) return;
              setWorkspaceStatus(nextStatus === 'connected' ? 'ready' : nextStatus === 'error' ? 'error' : 'connecting');
            },
          });
          workspaceBridge.current = bridge;
          bridge.connect();
          await bridge.pushSnapshot(project);
        }
        setMessages(displayMessages(snapshot, language));
        if (!skillAttachmentDirty.current) setSkillAttachment(snapshot.boundProductionSkill);
        if (snapshot.productionSkillBindingError) {
          setMessages(items => [...items, { id: 'skill-binding-error', role: 'error', text: snapshot.productionSkillBindingError! }]);
        }
        setStatus('ready');
        // 旧会话里残留的「No agent-text route」错误不能在已有可用线路后继续拦截；真缺线路时发送会再报错并重新拦截。
        const configurationNeeded = !browserRouteSignature && snapshotNeedsConfiguration(snapshot);
        setSetupBlocker(configurationNeeded ? 'credential' : null);
        activity.current(configurationNeeded ? 'error' : snapshot.messages.length ? 'done' : 'idle');
      })
      .catch(error => {
        if (!active) return;
        // Cold-open failure: classify via the executor/host taxonomy so the
        // panel can offer a real next step instead of a jargon dead end.
        // 网页端没有可用的文本模型时，托管 Agent 也只能转发给桌面 Runtime：真正缺的是文本模型 Key，
        // 不是「协作方离线」（只配了图片 / 视频服务时以前会误报需要 Codex / Claude / OpenCode）。
        if (!isTauri() && !resolveBrowserAgentTextRoute(userApiKeysRef.current)) {
          setStatus('ready');
          setWorkspaceStatus('ready');
          setSetupBlocker('credential');
          setMessages([{ id: 'agent-text-config', role: 'error', text: translations[language].agentPanel.textRouteRequired }]);
          activity.current('error');
          return;
        }
        const blocker = classifyAgentSetupError(error);
        setStatus('error');
        setWorkspaceStatus('error');
        setSetupBlocker(blocker === 'unknown' ? 'offline' : blocker);
        setMessages([{ id: 'connection-error', role: 'error', text: localizedAgentSetupMessage(blocker === 'unknown' ? 'offline' : blocker, error, language) }]);
        activity.current('error');
      });
    return () => {
      active = false;
      abort.current?.abort();
      rejectConfirmations();
      workspaceBridge.current?.disconnect();
      workspaceBridge.current = undefined;
      unsubscribeRef.current?.();
      unsubscribeRef.current = undefined;
      unregisterLinkRef.current?.();
      unregisterLinkRef.current = undefined;
      void runnersRef.current?.dispose();
      runnersRef.current = null;
      void kernelRef.current?.close();
      kernelRef.current = undefined;
    };
  }, [project.id, kernelRouteSignature]);
  // 首页 autoSend：声明在连接 effect 之后——换项目的那次提交里它已把 kernel / client 清空，这里不会拿旧会话发送。
  useEffect(() => {
    const pending = autoSendRef.current;
    if (!pending) return;
    if (pending.projectId !== project.id) { autoSendRef.current = null; return; }
    if (status !== 'ready') return;
    if (setupBlocker) { autoSendRef.current = null; return; }
    if (!kernelRef.current && !client.current) return;
    if (turn.phase !== 'idle' || prompt.trim() !== pending.text.trim()) { if (prompt.trim() !== pending.text.trim()) autoSendRef.current = null; return; }
    autoSendRef.current = null;
    void sendRef.current();
  }, [status, setupBlocker, prompt, project.id, turn.phase]);

  useEffect(() => {
    if (workspaceBridge.current) void workspaceBridge.current.pushSnapshot(project).catch(() => setWorkspaceStatus('error'));
  }, [project]);

  const handleEventRef = useRef<(event: IrisAgentTurnEvent, assistantId: string) => void>(() => undefined);
  /** 打开 / 切换会话后：会话停在一个没有结果的提问或确认上，就把卡片找回来（只在空闲时，内核才给 interrupted）。 */
  const restoreInterruptedRef = useRef((snapshot: unknown) => {
    const snap = snapshot as { sessionId?: string; interrupted?: InterruptedToolCallLike | null };
    const sessionId = String(snap?.sessionId || activeSessionIdRef.current || '');
    const lang = languageRef.current === 'en' ? 'en' : 'zho';
    setInterruptedCard(restoreInterruptedCard(snap?.interrupted, readPendingConfirm(projectRef.current.id, sessionId), lang));
  });
  // 一条助手消息对应一个流式气泡：message_start 时换新 id，同一消息的 text_delta 共用。
  const streamIdRef = useRef('stream-' + crypto.randomUUID());
  // 回复正文正在流式输出（可能就是最终回复）：此时 Enter 排队而不插话（codex #12569 的竞态）。
  const answerStreamingRef = useRef(false);
  // 插话被模型循环取走（内核 steer_delivered）时由面板处理：移出托盘、在对话里补上这条用户消息。
  const steerDeliveredRef = useRef<(id: string) => void>(() => undefined);
  // 上下文压缩：实时卡状态（running → done/error 停一下再收起，换成快照里的分隔条）。
  const [compaction, setCompaction] = useState<AgentCompactionLive | null>(null);
  const [contextUsage, setContextUsage] = useState<{ usedTokens: number; maxTokens: number; ratio: number } | null>(null);
  // 上下文小签悬停时写明是 Iris 自己的哪个模型（与模型胶囊同一解析）；外部 Agent 的额度在旁边 CodexQuotaMeter。
  const irisModelName = useMemo(() => resolveAgentTextRoutes(userApiKeys)[0]?.model ?? null, [userApiKeys]);
  const contextMeterCopyWithModel = useMemo<AgentContextMeterCopy>(() => ({
    ...contextMeterCopy,
    meterTip: (used, max, percent) => `${irisModelName ? `Iris · ${irisModelName}` : 'Iris'} · ${contextMeterCopy.meterTip(used, max, percent)}`,
  }), [contextMeterCopy, irisModelName]);
  const compactionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (compactionTimer.current) clearTimeout(compactionTimer.current); }, []);
  // 内置 PI 内核事件（pi-agent-core）→ 面板事件流（与 Managed Agent 的 SSE 事件同构）
  const mapKernelEvent = useCallback((event: { type: string; [key: string]: unknown }) => {
    if (event.type === 'message_start') {
      streamIdRef.current = 'stream-' + crypto.randomUUID();
      answerStreamingRef.current = false;
      return;
    }
    if (event.type === 'steer_delivered') {
      steerDeliveredRef.current(String(event.steerId || ''));
      return;
    }
    if (event.type === 'compaction_start') {
      if (compactionTimer.current) clearTimeout(compactionTimer.current);
      const reason = (event.reason === 'overflow' || event.reason === 'manual' || event.reason === 'midturn' ? event.reason : 'threshold') as AgentCompactionLive['reason'];
      setCompaction({ phase: 'running', reason, startedAt: Date.now() });
      return;
    }
    if (event.type === 'compaction_end') {
      const failed = Boolean(event.error);
      setCompaction(live => live ? {
        ...live,
        phase: failed ? 'error' : 'done',
        tokensBefore: Number(event.tokensBefore || 0) || undefined,
        error: failed ? String(event.error) : undefined,
      } : live);
      // 成功：刷新快照让分隔条就位；实时卡停留一拍（看清「已折成摘要」）后收起。
      const kernel = kernelRef.current;
      if (!failed && event.compacted && kernel) void kernel.snapshot().then(snapshot => {
        setMessages(items => mergeCompactionDivider(items, displayMessages(snapshot as IrisAgentSnapshot, languageRef.current)));
      });
      if (compactionTimer.current) clearTimeout(compactionTimer.current);
      compactionTimer.current = setTimeout(() => setCompaction(null), failed ? 3200 : 1500);
      return;
    }
    if (event.type === 'message_update') {
      const update = (event as { assistantMessageEvent?: { type: string; delta?: string } }).assistantMessageEvent;
      if (update?.type === 'text_delta' && update.delta) {
        handleEventRef.current({ type: 'text-delta', delta: update.delta }, streamIdRef.current);
      } else if (update?.type === 'thinking_delta' && update.delta) {
        handleEventRef.current({ type: 'thinking-delta', delta: update.delta }, streamIdRef.current);
      }
      return;
    }
    if (event.type === 'agent_start') {
      activity.current('running');
      return;
    }
    if (event.type === 'tool_execution_start') {
      handleEventRef.current({
        type: 'tool-start',
        id: String(event.toolCallId || ''),
        name: String(event.toolName || ''),
        args: event.args,
      }, `tool-${event.toolCallId || ''}`);
      return;
    }
    if (event.type === 'tool_execution_update') {
      handleEventRef.current({
        type: 'tool-update',
        id: String(event.toolCallId || ''),
        name: String(event.toolName || ''),
        partial: event.partialResult,
      }, 'tool-' + String(event.toolCallId || ''));
      return;
    }
    if (event.type === 'tool_execution_end') {
      handleEventRef.current({
        type: 'tool-end',
        id: String(event.toolCallId || ''),
        name: String(event.toolName || ''),
        result: event.result,
        isError: Boolean(event.isError),
      }, `tool-${event.toolCallId || ''}`);
      return;
    }
    if (event.type === 'context_usage') {
      const usedTokens = Number(event.usedTokens || 0);
      const maxTokens = Math.max(1, Number(event.maxTokens || 128_000));
      const ratio = Number(event.ratio ?? Math.min(1, usedTokens / maxTokens));
      setContextUsage({ usedTokens, maxTokens, ratio });
      return;
    }
    if (event.type === 'output_truncation') {
      // 截断恢复（内核 createBrowserAgentStream）：重试 / 恢复 / 失败各给一行系统提示，截断的工具参数从不执行。
      const en = languageRef.current === 'en';
      const tools = Array.isArray(event.toolNames) ? (event.toolNames as unknown[]).map(String).join(', ') : '';
      const text = event.phase === 'retrying'
        ? (en
          ? `Output was cut off mid tool call (${tools}). Retrying once with max_tokens ${event.fromMaxTokens} → ${event.toMaxTokens}${event.thinkingDisabled ? ', thinking off' : ''}. Nothing was executed.`
          : `输出在工具调用中途被截断（${tools}），正在把输出上限 ${event.fromMaxTokens} → ${event.toMaxTokens}${event.thinkingDisabled ? '、关闭思考' : ''}重试一次；截断的部分没有执行。`)
        : event.phase === 'recovered'
          ? (en ? 'Retry finished: the tool call is complete now.' : '重试成功：这次工具调用已完整。')
          : '';
      if (text) setMessages(items => [...items, { id: 'truncation-' + crypto.randomUUID(), role: 'system', text }]);
      return;
    }
    if (event.type === 'empty_reply_retry' || event.type === 'bad_tool_call_returned') {
      // R4 / R2：运行中的一行状态（一轮结束后由快照替换）。
      const en = languageRef.current === 'en';
      const attempt = `${Number(event.attempt || 1)}/${Number(event.max || 2)}`;
      const text = event.type === 'bad_tool_call_returned'
        ? (en ? `A tool call came back cut off or malformed and was not executed; asking the model to redo it smaller (${attempt}).` : `有工具调用的参数被截断或格式不对，没有执行；已退回给模型，让它改小后重来（${attempt}）。`)
        : event.reason === 'length'
          ? (en ? `The reply hit the output limit without calling a tool; reminding the model to continue (${attempt}).` : `回复在输出上限处被截断、没有调用工具；已提醒模型继续（${attempt}）。`)
          : (en ? `The model only thought and said nothing; reminding it to continue (${attempt}).` : `模型只思考、没有给出回复；已提醒它继续（${attempt}）。`);
      setMessages(items => [...items, { id: 'recovery-' + crypto.randomUUID(), role: 'system', text }]);
      return;
    }
    if (event.type === 'harness_circuit_breaker') {
      const text = String(event.message || (languageRef.current === 'en' ? 'Loop guard triggered.' : '已触发防空转熔断，请更换方案或继续。'));
      setMessages(items => [...items, { id: 'guard-' + crypto.randomUUID(), role: 'system', text }]);
      return;
    }
    if (event.type === 'session_switched') {
      const kernel = kernelRef.current;
      if (kernel) void kernel.snapshot().then(snapshot => {
        const snap = snapshot as IrisAgentSnapshot;
        setMessages(displayMessages(snap, languageRef.current));
        if (snap.contextUsage) setContextUsage(snap.contextUsage);
        restoreInterruptedRef.current(snap);
      });
      return;
    }
  }, []);

  const refreshSessions = useCallback(async () => {
    const kernel = kernelRef.current;
    if (!kernel) return;
    try {
      setSessionList(await kernel.listSessions());
      const snapshot = await kernel.snapshot();
      setActiveSessionId(String((snapshot as { sessionId?: string }).sessionId || ''));
    } catch { /* 会话列表读取失败时保持现状 */ }
  }, []);

  // 项目侧栏的会话目录：只投影这里已读到的列表与当前会话；侧栏的「新对话 / 打开会话」回到下面两个现成的处理函数。
  useEffect(() => {
    useAgentSessionDirectoryStore.getState().publish({ projectId: project.id, sessions: sessionList, activeId: activeSessionId, busy: sending });
  }, [project.id, sessionList, activeSessionId, sending]);
  useEffect(() => () => useAgentSessionDirectoryStore.getState().clear(project.id), [project.id]);
  const sessionDirectoryRef = useRef({ open: (_id: string) => undefined as void | Promise<void>, create: () => undefined as void | Promise<void> });
  useEffect(() => useAgentSessionDirectoryStore.getState().register({
    open: id => sessionDirectoryRef.current.open(id),
    create: () => sessionDirectoryRef.current.create(),
  }), []);

  const handleNewConversation = async () => {
    const kernel = kernelRef.current;
    if (!kernel) return;
    try {
      await kernel.newSession();
      await refreshSessions();
      dispatchLayer({ type: 'close', layer: 'sessions' });
    } catch (error) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) }]);
    }
  };

  const handleOpenSession = async (sessionId: string) => {
    const kernel = kernelRef.current;
    if (!kernel || sending) return;
    try {
      abort.current?.abort();
      await kernel.openSessionById(sessionId);
      await refreshSessions();
      dispatchLayer({ type: 'close', layer: 'sessions' });
    } catch (error) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) }]);
    }
  };

  sessionDirectoryRef.current = { open: handleOpenSession, create: handleNewConversation };

  /**
   * 手动压缩：/compact [聚焦说明]，或点输入框旁的用量（先弹确认卡，见 AgentContextMeter）。只对浏览器内置内核可用，运行中不压缩。
   * 聚焦说明拼进摘要要求；最近几轮保留原文；过程由末尾的奶蛙压缩胶囊表示（compaction_start / compaction_end）。
   */
  const handleCompactContext = async (focus?: string) => {
    const kernel = kernelRef.current;
    dispatchLayer({ type: 'close', layer: 'sessions' });
    if (!kernel) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'system', text: t('agentPanel.compactUnsupported') }]);
      return;
    }
    if (sending || turnRef.current.phase !== 'idle') {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'system', text: t('agentPanel.compactBusy') }]);
      return;
    }
    stickToBottom.current = true;
    try {
      const result = await kernel.compactContext(focus);
      const snapshot = await kernel.snapshot();
      setMessages(displayMessages(snapshot as IrisAgentSnapshot, languageRef.current));
      if (!result.compacted) flashCopied(t('agentPanel.compactNotNeeded'));
    } catch (error) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) }]);
    }
  };

  const openMemoryView = () => {
    setSessionMenuView('memory');
    void useAgentMemoryStore.getState().load(project.id);
  };

  const handleDeleteSession = async (sessionId: string) => {
    const kernel = kernelRef.current;
    if (!kernel) return;
    try {
      await kernel.deleteSession(sessionId);
      clearRunPlans(project.id, sessionId);
      await refreshSessions();
    } catch (error) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) }]);
    }
  };

  const flashCopied = (label: string) => {
    setCopiedNotice(label);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopiedNotice(null), 1600);
  };

  const copyConversation = async () => {
    const text = transcriptMarkdown(transcriptMessages, { language, title: activeSessionTitle });
    if (await copyToClipboard(text)) flashCopied(language === 'zho' ? '已复制对话' : 'Transcript copied');
  };

  const copyMessage = async (message: WorkflowAgentDisplayMessage) => {
    const text = transcriptMarkdown([message], { language });
    if (await copyToClipboard(text)) flashCopied(language === 'zho' ? '已复制' : 'Copied');
  };

  /** 从某条助手消息处分出新会话：复制到该消息为止，原会话不变。 */
  const branchFromMessage = async (message: WorkflowAgentDisplayMessage) => {
    const kernel = kernelRef.current;
    if (!kernel || sending) return;
    // 点击的消息可能只存在于 UI（流式临时 id），也可能已被压缩；从它开始向前找第一个仍存在的分支点。
    const index = transcriptMessages.indexOf(message);
    const candidates = transcriptMessages
      .slice(0, index < 0 ? transcriptMessages.length : index + 1)
      .map(item => item.id)
      .filter(id => id && !id.startsWith('stream-') && !id.startsWith('tool-'))
      .reverse();
    try {
      await kernel.branchSession(activeSessionId, candidates.length ? candidates : [message.id]);
      await refreshSessions();
      flashCopied(language === 'zho' ? '已创建分支' : 'Branch created');
    } catch (error) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) }]);
    }
  };

  // 「钉到画布」：审查步骤（可改标题 / 正文、看见来源 Chip），明确 Commit 才写画布。
  const [pinDraft, setPinDraft] = useState<(ContextCardReviewDraft & { sourceMessage: ContextCardSourceMessage }) | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState('');
  const openPinReview = (message: WorkflowAgentDisplayMessage) => {
    const index = transcriptMessages.indexOf(message);
    // 来源 = 这条回复所回答的那条用户消息的显式来源（结构化记录优先），不自动增添其他来源。
    const user = [...transcriptMessages.slice(0, index < 0 ? transcriptMessages.length : index)].reverse().find(item => item.role === 'user');
    const sources: AgentMessageReference[] = (user?.references || []).filter(ref => ref.id);
    const persistedId = message.id && !message.id.startsWith('stream-') ? message.id : undefined;
    setPinError('');
    setPinDraft({
      messageId: message.id,
      title: defaultContextCardTitle(message.text),
      body: message.text,
      sources,
      sourceMessage: kernelRef.current
        ? { host: 'iris', ...(activeSessionId ? { sessionId: activeSessionId } : {}), ...(persistedId ? { messageId: persistedId } : {}) }
        : { host: 'external', ...(persistedId ? { messageId: persistedId } : {}) },
    });
  };
  const commitPin = async (result: { title: string; body: string; sources: AgentMessageReference[] }) => {
    if (!pinDraft) return;
    setPinBusy(true);
    setPinError('');
    try {
      const committed = await commitContextCard({
        projectId: project.id,
        title: result.title,
        body: result.body,
        sourceMessage: pinDraft.sourceMessage,
        sources: result.sources.filter(ref => ref.id).map(ref => ({ kind: ref.kind, id: ref.id!, label: ref.label })),
        assets: assetLibraryRef.current?.items,
      });
      if (committed.ok === false) { setPinError(committed.error); return; }
      setPinDraft(null);
      onFocusNode?.(committed.nodeId);
      flashCopied(committed.status === 'existing' ? (language === 'zho' ? '卡片已在画布上' : 'Card already on canvas') : (language === 'zho' ? '已钉到画布' : 'Pinned to canvas'));
    } finally {
      setPinBusy(false);
    }
  };

  // 「继续讨论」：原内置会话还在就打开并定位到那条消息；否则开新会话，以卡片定稿 + 仍有效的来源作为输入框种子（不自动发送）。
  const [jumpToMessage, setJumpToMessage] = useState<string | null>(null);
  const pendingDiscussion = useAgentGroupInboxStore(state => state.pendingDiscussion);
  useEffect(() => {
    if (!pendingDiscussion || pendingDiscussion.projectId !== project.id || status === 'connecting' || sending) return;
    const payload = useAgentGroupInboxStore.getState().consumeDiscussion();
    if (!payload) return;
    // 卡片刚由画布写入：以 Workflow store 为准（面板的 project prop 可能还没刷新）。
    const liveNodes = useWorkflowStore.getState().projects.find(item => item.id === payload.projectId)?.nodes || projectRef.current.nodes;
    const card = liveNodes.find(node => node.id === payload.cardNodeId);
    if (!card) return;
    void (async () => {
      const kernel = kernelRef.current;
      try {
        const sessions = kernel ? await kernel.listSessions() : [];
        const plan = planContinueDiscussion(card, { sessionExists: id => sessions.some(item => item.id === id), nodes: liveNodes, assets: assetLibraryRef.current?.items });
        if (plan.mode === 'open' && kernel) {
          await kernel.openSessionById(plan.sessionId);
          setMessages(displayMessages(await kernel.snapshot() as IrisAgentSnapshot, languageRef.current));
          await refreshSessions();
          if (plan.messageId) { stickToBottom.current = false; setJumpToMessage(plan.messageId); }
          return;
        }
        if (plan.mode === 'new') {
          if (kernel) {
            await kernel.newSession();
            setMessages(displayMessages(await kernel.snapshot() as IrisAgentSnapshot, languageRef.current));
            await refreshSessions();
          }
          setPrompt('');
          setQuote({ messageId: '', text: (plan.title ? plan.title + '\n\n' : '') + plan.body });
          setReferences(plan.references.map(ref => ({ id: ref.id, type: ref.kind, label: ref.label, mediaType: ref.kind === 'node' ? liveNodes.find(node => node.id === ref.id)?.type : assetLibraryRef.current?.items.find(item => item.id === ref.id)?.mimeType })));
          focusComposer();
        }
      } catch (error) {
        setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) }]);
      }
    })();
  }, [pendingDiscussion, project.id, status, sending]);
  useEffect(() => {
    if (!jumpToMessage) return;
    // 「toolcall:<id>」= 工具调用（卡片轨迹行），其余是消息 entry id。
    const selector = jumpToMessage.startsWith('toolcall:')
      ? `[data-tool-call-id="${CSS.escape(jumpToMessage.slice(9))}"]`
      : `[data-message-id="${CSS.escape(jumpToMessage)}"]`;
    const target = messagesRef.current?.querySelector<HTMLElement>(selector);
    if (!target) return;
    target.scrollIntoView?.({ block: 'center' });
    target.setAttribute('data-jump-target', '');
    const timer = window.setTimeout(() => target.removeAttribute('data-jump-target'), 1600);
    setJumpToMessage(null);
    return () => window.clearTimeout(timer);
  }, [jumpToMessage, messages]);

  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);

  useEffect(() => { handleEventRef.current = handleEvent; });

  const handleEvent = (event: IrisAgentTurnEvent, assistantId: string) => {
    if (event.type === 'text-delta') {
      answerStreamingRef.current = true;
      setSetupBlocker(current => blockerAfterCredentialSignal(current, false));
      const now = Date.now();
      setMessages(items => applyTextDelta(items, assistantId, event.delta, now));
    } else if (event.type === 'thinking-delta') {
      const now = Date.now();
      setMessages(items => applyThinkingDelta(items, assistantId, event.delta, now));
    } else if (event.type === 'snapshot') {
      setSetupBlocker(current => blockerAfterCredentialSignal(current, snapshotNeedsConfiguration(event.snapshot)));
      const next = displayMessages(event.snapshot, language);
      setMessages(items => carryLiveState(items, next));
      skillAttachmentDirty.current = false;
      setSkillAttachment(event.snapshot.boundProductionSkill);
    } else if (event.type === 'tool-start') {
      answerStreamingRef.current = false;
      const needsApproval = /production_(?:approve|run)|task_cancel/.test(event.name);
      const productionTool = /production_|workflow_projection|provider_status|task_get/.test(event.name);
      const now = Date.now();
      // 转去调工具 = 这一段思考结束：定格用时并收起。
      setMessages(items => [...items.map(item => finishThinking(item, now)), {
        id: `tool-${event.id}`,
        role: 'tool',
        toolName: event.name,
        args: event.args,
        startedAt: now,
        title: agentToolLabel(event.name, language === 'zho' ? 'zho' : 'en'),
        text: needsApproval ? translations[language].agentPanel.toolWaitingApproval : productionTool ? translations[language].agentPanel.toolPreparingPlan : translations[language].agentPanel.toolUpdatingDraft,
        detail: event.args,
        status: 'pending',
      }]);
    } else if (event.type === 'tool-end') {
      const endedAt = Date.now();
      setMessages(items => items.map(item => item.id === `tool-${event.id}` ? {
        ...item,
        text: toolResultText(event.result, language),
        detail: event.result,
        endedAt,
        status: event.isError ? 'error' : 'success',
      } : item));
    } else if (event.type === 'tool-update') {
      setMessages(items => items.map(item => item.id === 'tool-' + event.id ? { ...item, detail: event.partial } : item));
    } else if (event.type === 'error' && isAbortMessage(event.message)) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'system', text: abortedNoticeText(language) }]);
    } else if (event.type === 'error') {
      // Mid-turn errors are usually transient; only a credential wall earns the
      // guided-action card — everything else stays a plain message.
      const blocker = classifyAgentSetupError(event.message);
      if (blocker === 'credential' || isAgentTextConfigurationError(event.message)) setSetupBlocker('credential');
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: agentMessageText(event.message, language) }]);
    }
  };

  const addAttachmentFiles = (files: FileList | File[] | null | undefined) => {
    if (!files) return;
    const incoming = Array.from(files).map(file => createComposerAttachment(file)).filter((item): item is AgentComposerAttachment => Boolean(item));
    if (!incoming.length) return;
    const { kept, rejected } = mergeComposerAttachments(attachmentsRef.current, incoming, AGENT_ATTACHMENT_MAX);
    rejected.forEach(releaseComposerAttachment);
    attachmentsRef.current = kept;
    setAttachments(kept);
    focusComposer();
  };

  // 拖进输入框的图片：先像拖到画布一样建成图片节点，再作为 @节点 引用加入本轮；
  // Agent 按节点 id 使用它（看图走 media_view，纯文本模型也能把它连成参考）。视频与放画布失败的图片仍作为本轮附件。
  const dropComposerFiles = async (files: File[]) => {
    const images = files.filter(file => file.type.startsWith('image/'));
    const others = files.filter(file => !file.type.startsWith('image/'));
    if (others.length) addAttachmentFiles(others);
    if (!images.length) return;
    const placed = await insertLocalImagesIntoProject(project.id, images);
    if (!placed.ok || !placed.nodes?.length) {
      addAttachmentFiles(images);
      return;
    }
    placed.nodes.forEach(node => addReference({ id: node.id, type: 'node', label: node.title, mediaType: 'image' }));
  };

  const removeAttachment = (attachment: AgentComposerAttachment, options: { keepToken?: boolean } = {}) => {
    releaseComposerAttachment(attachment);
    const next = attachmentsRef.current.filter(item => item !== attachment);
    attachmentsRef.current = next;
    setAttachments(next);
    // 从附件托盘删掉 @ 加入的文件：正文里的 @文件名 一起去掉（同删引用 chip）。
    const label = attachment.mentionLabel;
    if (label && !options.keepToken) setPrompt(current => removeMentionToken(current, label));
  };

  // 卸载时释放剩余附件的 object URL，避免内存泄漏。
  useEffect(() => () => {
    attachmentsRef.current.forEach(releaseComposerAttachment);
    attachmentsRef.current = [];
  }, []);

  // 运行中发出的消息（照 openai/codex）：Enter 插话（steer，下一个工具 / 结果边界注入当前这一轮），
  // Tab 排队（这一轮空闲后按先后自动发送）；两者在送达前都显示在输入框上方的「待发送」托盘里。
  type OutgoingTurn = {
    id: string;
    requestText: string;
    displayText: string;
    references: AgentReference[];
    attachments: AgentComposerAttachment[];
    messageReferences: Array<{ id: string; kind: AgentReference['type']; label: string }>;
    displayAttachments: Array<{ id: string; name: string; previewUrl: string }>;
    /** 这条消息 @ 的技能（正文顺序、去重）：只这一轮加载，气泡里显示成技能胶囊。 */
    skills: DraftSkill[];
  };
  /** 对话里这条用户消息（发送、排队补回、插话送达三处共用）。 */
  const userMessageOf = (outgoing: OutgoingTurn): WorkflowAgentDisplayMessage => ({
    id: outgoing.id,
    role: 'user',
    text: outgoing.displayText,
    ...(outgoing.messageReferences.length ? { references: outgoing.messageReferences } : {}),
    ...(outgoing.displayAttachments.length ? { attachments: outgoing.displayAttachments } : {}),
    ...(outgoing.skills.length ? { skills: outgoing.skills } : {}),
  });
  type QueueDraft = ComposerDraft<AgentReference, AgentComposerAttachment>;
  /** 待发送的一条：原始草稿（取回编辑 / 停止退回用）；插话还带着已解析好的请求（送达时显示）。 */
  type QueuedInput = PendingInput<AgentReference, AgentComposerAttachment> & { outgoing?: OutgoingTurn };

  // 每个会话一份待发送队列，只在内存里（刷新即丢）。
  const [inputQueues, setInputQueues] = useState<Record<string, QueuedInput[]>>({});
  const inputQueuesRef = useRef<Record<string, QueuedInput[]>>({});
  const [inputQueueCollapsed, setInputQueueCollapsed] = useState(false);
  const conversationKey = activeSessionId || project.id;
  const conversationKeyRef = useRef(conversationKey);
  conversationKeyRef.current = conversationKey;
  const turnConversationKey = useRef(conversationKey);
  const pendingInputs = inputQueues[conversationKey] || [];
  const updateInputQueue = (key: string, update: (items: QueuedInput[]) => QueuedInput[]) => {
    const next = { ...inputQueuesRef.current, [key]: update(inputQueuesRef.current[key] || []) };
    inputQueuesRef.current = next;
    setInputQueues(next);
  };

  const composerDraft = (): QueueDraft => {
    const text = prompt.trim();
    // 本条消息的技能 = 正文里还在的 @技能 token（正文顺序、去重；对齐 oh-my-pi 的 /skill:<name>）。
    const skills = mentionsInTextOrder(text, inlineSkillsRef.current, knownMentionLabels(), skill => skill.id);
    return { text, quote: quote?.text ?? null, references: [...references, ...selectionReferences], attachments: attachmentsRef.current, ...(skills.length ? { skills } : {}) };
  };
  const clearComposer = () => {
    setPrompt('');
    // @ 的技能只作用于发出的这一条：输入框清掉，下一条不再带（要用再 @）。/ 选的技能不在这里，照旧随会话绑定。
    inlineSkillsRef.current = [];
    setInlineSkills([]);
    setQuote(null);
    setReferences([]);
    attachmentsRef.current = [];
    setAttachments([]);
    dispatchLayer({ type: 'close', layer: 'mention' });
  };
  /** 把草稿放回输入框（停止退回 / 取回编辑）。 */
  const fillComposer = (draft: QueueDraft) => {
    setPrompt(draft.text);
    setQuote(draft.quote ? { messageId: '', text: draft.quote } : null);
    setReferences(draft.references);
    attachmentsRef.current = draft.attachments;
    setAttachments(draft.attachments);
    inlineSkillsRef.current = draft.skills || [];
    setInlineSkills(draft.skills || []);
    focusComposer();
  };
  // 带媒体（附件、@图片节点）需要异步取画面，不能插话，只能排队。
  const draftHasMedia = (draft: QueueDraft) => draft.attachments.length > 0 || draft.references.some(reference => reference.type === 'node');

  /** 连接未就绪 / 缺凭证：给出引导并返回 true（不发送）。 */
  const connectionBlocked = () => {
    if (client.current || kernelRef.current) return false;
    // Agents-offline / credential wall: never dump '仅桌面端可用'. When the
    // missing piece is an agent-text route the blocker is credential (a key
    // fixes it); otherwise the managed host is simply not running (offline).
    const missingTextRoute = !isTauri() && !browserRouteSignature;
    const blocker: AgentSetupBlocker = needsConfiguration || missingTextRoute ? 'credential' : 'offline';
    setSetupBlocker(blocker);
    setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: missingTextRoute ? translations[language].agentPanel.textRouteRequired : localizedAgentSetupMessage(blocker, undefined, language) }]);
    return true;
  };

  /** 草稿 → 一轮请求。排队的消息到出队时才解析（创作模式、偏好模型取那一刻的值）。 */
  const buildOutgoing = (draft: QueueDraft, id: string = crypto.randomUUID()): OutgoingTurn => {
    // 引用回复：引文以 Markdown 引用块放在正文前，进入模型上下文，气泡里显示为引用块。
    const text = withQuote(draft.text, draft.quote ?? undefined);
    const draftReferences = draft.references;
    const referenceContext = draftReferences.length ? `引用上下文：\n${draftReferences.map(reference => `- @${reference.label}（${reference.type === 'node' ? `工作流节点 nodeId=${reference.id}` : `我的素材 assetId=${reference.id}`}）`).join('\n')}` : '';
    const turnAttachments = draft.attachments;
    const attachmentContext = turnAttachments.length
      ? `本轮附带的本地媒体（画面已作为图片内容一并发给你）：\n${turnAttachments.map(item => `- ${item.kind === 'image' ? '图片' : '视频'}「${item.name}」${item.mentionLabel ? `（正文里的 @${item.mentionLabel}）` : ''}`).join('\n')}`
      : '';
    const draftSkills = draft.skills || [];
    // 与「引用上下文」同理：把正文里的 @技能 对上技能 id；技能原文由内核 / 托管通道在这一轮注入。
    const skillContext = turnSkillsContextBlock(draftSkills);
    const requestText = applyAgentTurnPreamble([text, referenceContext, skillContext, attachmentContext].filter(Boolean).join('\n\n'), {
      creationMode,
      preferredModel: preferredModel ? { capability: preferredModel.capability, name: preferredModel.name } : null,
    });
    const displayText = [
      text,
      draftReferences.length ? `引用：${draftReferences.map(reference => `@${reference.label}`).join('、')}` : '',
      // 图片附件直接显示缩略图；视频暂无封面，仍列名字（快照回来后换成首帧封面）。
      turnAttachments.some(item => item.kind === 'video') ? `附件：${turnAttachments.filter(item => item.kind === 'video').map(item => item.name).join('、')}` : '',
    ].filter(Boolean).join('\n\n');
    // 气泡用独立的 object URL：附件本身的 URL 发送后就会被释放。
    const displayAttachments = turnAttachments.filter(item => item.kind === 'image').map(item => ({ id: item.id, name: item.name, previewUrl: URL.createObjectURL(item.file) }));
    return {
      id,
      requestText,
      displayText,
      references: [...draftReferences],
      attachments: turnAttachments,
      messageReferences: draftReferences.map(reference => ({ id: reference.id, kind: reference.type, label: reference.label })),
      displayAttachments,
      skills: [...draftSkills],
    };
  };

  /** 一轮要带给模型的画面：本地附件优先，@引用的图片 / 视频节点随后补位（最多 6 张）。发送与插话共用。 */
  const loadTurnMedia = async (references: QueueDraft['references'], attachments: QueueDraft['attachments']) => {
    const referencedNodes = references.flatMap(reference => {
      if (reference.type !== 'node') return [];
      const node = projectRef.current.nodes.find(item => item.id === reference.id);
      return node ? [node] : [];
    });
    const nodeMedia = referencedNodes.length > 0 ? await loadAgentNodeMedia(referencedNodes) : { images: [], notes: [] };
    const attachmentMedia = attachments.length ? await composerAttachmentsToImages(attachments) : { images: [], notes: [] };
    return {
      images: [...attachmentMedia.images, ...nodeMedia.images].slice(0, 6),
      notes: [...attachmentMedia.notes, ...nodeMedia.notes],
      // 本地附件排在前面，节点画面从其后计数；超过 6 张的部分没有送达。
      nodeSent: sentNodeMedia('sources' in nodeMedia ? nodeMedia.sources : undefined, attachmentMedia.images.length, 6),
    };
  };

  /** Spatial Context P0：本轮显式来源（发送那一刻冻结），内核在用户消息落盘后按真实 id 写入会话。 */
  const turnContextFor = (references: QueueDraft['references'], nodeSent?: NodeMediaSent): TurnContextDraft | null => buildTurnContextDraft({
    projectId: projectRef.current.id,
    projectRevision: projectRef.current.draftVersion || 1,
    references,
    nodes: projectRef.current.nodes,
    assets: assetLibraryRef.current?.items,
    media: nodeSent,
  });

  // 正在准备画面、还没交给内核的插话；期间被删掉的不再送出。
  const steerPreparing = useRef(new Set<string>());

  /**
   * 把一条草稿作为插话交给内核（在下一个步骤边界送达）。带 @节点 / 附件时先读出画面再插话，
   * 和正常发送一样把画面随消息带上。内核不接受（这一轮已结束 / 托管 Agent）返回 null。
   */
  const steerDraft = async (draft: QueueDraft, outgoing: OutgoingTurn, key: string): Promise<boolean> => {
    const id = outgoing.id;
    if (!kernelRef.current) return false;
    if (!draftHasMedia(draft)) return kernelRef.current.steer(outgoing.requestText, [], id, turnContextFor(draft.references));
    steerPreparing.current.add(id);
    try {
      const media = await loadTurnMedia(draft.references, draft.attachments);
      // 读画面期间被删掉，或这一轮已结束、它被退回排队（甚至已作为下一轮发出）：不再插话，免得发两次。
      if (!steerPreparing.current.has(id)) return false;
      const current = (inputQueuesRef.current[key] || []).find(entry => entry.id === id);
      if (!current || current.kind !== 'steer') return false;
      const text = media.notes.length > 0 ? outgoing.requestText + '\n\n已附带画面：\n' + media.notes.join('\n') : outgoing.requestText;
      return Boolean(kernelRef.current?.steer(text, media.images, id, turnContextFor(draft.references, media.nodeSent)));
    } catch {
      return false;
    } finally {
      steerPreparing.current.delete(id);
    }
  };

  /** 插话没被接受：退回排队（排在排队消息最前），这一轮结束后第一个发出。 */
  const demoteSteer = (key: string, id: string) => {
    updateInputQueue(key, list => requeueSteers(list, [id]));
  };

  /** 运行中提交：按 Enter / Tab 与当前状态决定插话还是排队，放进托盘。 */
  const enqueueWhileRunning = (draft: QueueDraft, key: RunningSubmitKey) => {
    const id = crypto.randomUUID();
    const queueKey = conversationKeyRef.current;
    // 带 @技能 的消息要在自己那一轮加载技能，插话通道带不了：排队。
    const kind = routeRunningSubmit({ key, answerStreaming: answerStreamingRef.current, steerable: Boolean(kernelRef.current) && !draft.skills?.length });
    // 插话的气泡内容先备好：送达事件（steer_delivered）可能紧跟着就到。
    const outgoing = kind === 'steer' ? buildOutgoing(draft, id) : undefined;
    updateInputQueue(queueKey, items => [...items, { id, kind, draft, ...(outgoing ? { outgoing } : {}) }]);
    setInputQueueCollapsed(false);
    if (!outgoing) return;
    const accepted = steerDraft(draft, outgoing, queueKey);
    void accepted.then(ok => { if (!ok) demoteSteer(queueKey, id); });
  };

  /** 斜杠菜单里选中命令：run=true（输入已是完整的 /compact）直接执行，否则写进输入框等用户补聚焦说明。 */
  const handleSlashCommand = (command: AgentSlashCommand, options: { run: boolean }) => {
    dispatchLayer({ type: 'clearSlash' });
    dispatchLayer({ type: 'close', layer: 'skill' });
    if (command.id !== 'compact') return;
    if (options.run) {
      setPrompt('');
      void handleCompactContext();
      return;
    }
    setPrompt(current => insertSlashCommand(current, command));
    focusComposer();
  };

  /** 找回的卡片：回答 / 重新发起 = 发一条新消息（付费照常重新弹卡）；不用了 = 记进会话，之后不再显示。 */
  const settleInterrupted = async (card: InterruptedCard, data: Record<string, unknown> | null) => {
    setInterruptedCard(null);
    const lang = language === 'en' ? 'en' : 'zho';
    const kernel = kernelRef.current;
    if (card.kind === 'confirm') clearPendingConfirm(projectRef.current.id, activeSessionIdRef.current);
    const decision = data ? data.decision : undefined;
    const drop = !data || (card.kind === 'confirm' && decision === DROP_CHOICE);
    if (drop) {
      await kernel?.dismissPendingAsk(card.toolCallId).catch(() => undefined);
      return;
    }
    const text = card.kind === 'ask'
      ? interruptedAnswerMessage(card.form, data!, lang)
      : decision === RESUME_CHOICE ? interruptedResumeMessage(card.stored, lang) : String(decision || '');
    if (!text.trim() || turnRef.current.phase !== 'idle' || connectionBlocked()) return;
    await dispatchOutgoing(buildOutgoing({ text, quote: null, references: [], attachments: [] }));
  };

  const send = async (key: RunningSubmitKey = 'enter') => {
    const draft = composerDraft();
    if (draftIsEmpty(draft)) return;
    // /compact [聚焦说明]：不发给模型，走手动压缩（omp 风格）。带引用 / 附件时按普通消息处理。
    const compactCommand = !draft.quote && !draft.references.length && !draft.attachments.length ? parseCompactCommand(draft.text) : null;
    if (compactCommand) {
      setPrompt('');
      dispatchLayer({ type: 'closeAll' });
      await handleCompactContext(compactCommand.focus);
      return;
    }
    // 连接中不发送（按钮本就禁用）；不再在发送时强行把连接状态改成 ready。
    if (status === 'connecting') return;
    const phase = turnRef.current.phase;
    if (phase === 'stopping') return;
    if (connectionBlocked()) return;
    // 单个节点的「已加入上下文」提示随这一轮发出而结束；分组提示保留（还能保存为 Skill）。
    setGroupBanner(current => (current && current.nodeIds.length <= 1 ? null : current));
    clearComposer();
    if (phase !== 'idle') {
      // 有确认卡在等你时直接打字发送 = 拒绝（这一轮里等确认的都拒绝）+ 把这句话作为插话交给 Agent（先排插话，再拒绝，
      // 这样拒绝结果回到模型循环时插话已经在边界上等着）。Tab 仍是排队，不碰确认卡。
      const steeringAway = key === 'enter' && Boolean(confirmationRef.current.current) && draftHasContent(draft);
      enqueueWhileRunning(draft, key);
      if (steeringAway) denyAllConfirmations(steerDenialNote(languageRef.current === 'en' ? 'en' : 'zho'));
      return;
    }
    await dispatchOutgoing(buildOutgoing(draft));
  };
  sendRef.current = () => send();

  /** 空闲时发出一轮：显示用户消息并开跑。不碰输入框。 */
  const dispatchOutgoing = async (outgoing: OutgoingTurn) => {
    stickToBottom.current = true;
    // 用户已经往下说了：找回的卡片作废（内核那边对话也往下走了，不会再算「被打断」）。
    setInterruptedCard(null);
    setMessages(items => [...items, userMessageOf(outgoing)]);
    await runTurn(outgoing);
  };


  // 插话被模型循环取走：移出托盘，在对话里补上这条用户消息（落在它真正进入上下文的位置）。
  steerDeliveredRef.current = (id: string) => {
    answerStreamingRef.current = false;
    for (const [key, items] of Object.entries(inputQueuesRef.current)) {
      const item = items.find(entry => entry.id === id);
      if (!item) continue;
      updateInputQueue(key, list => removeInput(list, id));
      item.draft.attachments.forEach(releaseComposerAttachment);
      const outgoing = item.outgoing;
      if (outgoing) {
        stickToBottom.current = true;
        setMessages(list => list.some(entry => entry.id === outgoing.id) ? list : [...list, userMessageOf(outgoing)]);
      }
      return;
    }
  };

  /** 这一轮空闲后：取排队的第一条发出（一次一条，下一条等它结束）。只发当前打开的会话的队列。 */
  const drainInputQueue = (key: string) => {
    if (key !== conversationKeyRef.current) return;
    const { next, rest } = shiftQueued(inputQueuesRef.current[key] || []);
    if (!next) return;
    updateInputQueue(key, () => rest);
    void dispatchOutgoing(buildOutgoing(next.draft, next.id));
  };

  /** 托盘 ↑：排队的一条立即发送。运行中能插话就转成插话；不能（托管 Agent / 带媒体）就挪到队首；空闲时直接发。 */
  const sendPendingNow = (id: string) => {
    const key = conversationKeyRef.current;
    const item = (inputQueuesRef.current[key] || []).find(entry => entry.id === id);
    if (!item || item.kind !== 'queued') return;
    const phase = turnRef.current.phase;
    if (phase === 'stopping' || status === 'connecting') return;
    if (phase === 'idle') {
      if (connectionBlocked()) return;
      updateInputQueue(key, list => removeInput(list, id));
      void dispatchOutgoing(buildOutgoing(item.draft, item.id));
      return;
    }
    if (kernelRef.current && !item.draft.skills?.length) {
      // 先在托盘里变成插话（行上显示「下一步工具结束后送达」），带画面的读完画面再交给内核。
      const outgoing = buildOutgoing(item.draft, item.id);
      updateInputQueue(key, list => promoteToSteer(list, id).map(entry => (entry.id === id ? { ...entry, outgoing } : entry)));
      void steerDraft(item.draft, outgoing, key).then(ok => {
        if (ok) return;
        // 这一轮刚好结束了：已经空闲就直接发，否则排到队首。
        demoteSteer(key, id);
        if (turnRef.current.phase === 'idle') drainInputQueue(key);
        else flashCopied(t('agentPanel.inputQueueSendNext'));
      });
      return;
    }
    updateInputQueue(key, list => moveToFront(list, id));
    flashCopied(t('agentPanel.inputQueueSendNext'));
  };

  /** 托盘 🗑：删除一条。插话只能在到达步骤边界前撤回；已被取走的撤不回（马上会出现在对话里）。 */
  const deletePendingInput = (id: string) => {
    const key = conversationKeyRef.current;
    const item = (inputQueuesRef.current[key] || []).find(entry => entry.id === id);
    if (!item) return;
    if (item.kind === 'steer' && !steerPreparing.current.delete(id) && !kernelRef.current?.withdrawSteer(id)) return;
    item.draft.attachments.forEach(releaseComposerAttachment);
    updateInputQueue(key, list => removeInput(list, id));
    focusComposer();
  };

  /** Alt+↑ / Shift+←：把最后一条排队消息取回输入框编辑（接在正在写的内容前面）。 */
  const popQueuedToComposer = () => {
    const key = conversationKeyRef.current;
    const { item, rest } = popLastQueued(inputQueuesRef.current[key] || []);
    if (!item) return false;
    updateInputQueue(key, () => rest);
    fillComposer(mergeDrafts([item.draft], composerDraft()));
    return true;
  };

  // 卸载时释放队列里附件的 object URL。
  useEffect(() => () => {
    Object.values(inputQueuesRef.current).flat().forEach(item => item.draft.attachments.forEach(releaseComposerAttachment));
  }, []);

  const runTurn = async (outgoing: OutgoingTurn) => {
    turnStoppedRef.current = false;
    const { requestText, attachments: turnAttachments, references: turnReferences } = outgoing;
    const assistantId = `stream-${crypto.randomUUID()}`;
    const turnKey = conversationKeyRef.current;
    turnConversationKey.current = turnKey;
    answerStreamingRef.current = false;
    // 排队的消息可能被上一轮结束时的快照刷掉：重新补上这条用户消息。
    setMessages(items => items.some(item => item.id === outgoing.id) ? items : [...items, userMessageOf(outgoing)]);
    const { turnId } = dispatchTurn({ type: 'send' });
    setTurnStartedAt(Date.now());
    setSetupBlocker(null);
    activity.current('running');
    // 每轮一个新的 AbortController：停止只作用于这一轮，不复用已 abort 的控制器。
    const controller = new AbortController();
    abort.current = controller;
    let failed = false;
    try {
      const turnSkills = await resolveTurnSkills(outgoing.skills);
      if (kernelRef.current) {
        // 浏览器内置 PI 内核：事件已通过 subscribe 实时推送，这里只需等待完成并同步 snapshot
        // @引用的图片/视频节点自动附带画面（图片 ≤1024px，视频首/中/尾帧，最多 6 张）。
        const media = await loadTurnMedia(turnReferences, turnAttachments);
        turnAttachments.forEach(releaseComposerAttachment);
        const kernelText = media.notes.length > 0 ? requestText + '\n\n已附带画面：\n' + media.notes.join('\n') : requestText;
        const turnContext = turnContextFor(turnReferences, media.nodeSent);
        // @ 的技能只给这一轮（第 5 个参数），/ 绑定的技能照旧走 skillAttachment。
        if (turnSkills.length) await kernelRef.current.send(kernelText, media.images, skillAttachment, turnContext, turnSkills);
        else if (turnContext) await kernelRef.current.send(kernelText, media.images, skillAttachment, turnContext);
        else await kernelRef.current.send(kernelText, media.images, skillAttachment);
        const snapshot = await kernelRef.current.snapshot() as IrisAgentSnapshot;
        if (latestTurnFailed(snapshot)) failed = true;
        handleEvent({ type: 'snapshot', snapshot: snapshot as IrisAgentSnapshot }, assistantId);
      } else {
        turnAttachments.forEach(releaseComposerAttachment);
        // 托管 Agent 的 /turn 只收文本，无法随消息带图片；明确告知而不是假装看过画面。
        const mediaText = turnAttachments.length
          ? requestText + '\n\n注意：本轮附带的本地媒体（' + turnAttachments.map(item => item.name).join('、') + '）无法通过当前托管通道传给 Agent，请先让用户上传到画布或改用内置 Agent。'
          : requestText;
        // 我的 Skill 只存在浏览器里，本机 Agent 的包注册表解析不到：把指令随本轮文本带过去，不绑定包。
        const userSkill = isUserSkillAttachment(skillAttachment);
        // @ 的技能：托管通道的 skillAttachment 会绑定到会话，所以不走它，原文随本轮文本带过去（只这一轮）。
        const withTurnSkills = turnSkills.length ? turnSkillsBlock(turnSkills) + '\n\n' + mediaText : mediaText;
        const managedText = userSkill && skillAttachment ? skillSystemContext(skillAttachment) + '\n\n' + withTurnSkills : withTurnSkills;
        const remoteTurnId = crypto.randomUUID();
        managedTurnId.current = remoteTurnId;
        try {
          await client.current!.turn(project.id, managedText, event => {
            if ((event.type === 'error' && !isAbortMessage(event.message)) || (event.type === 'snapshot' && latestTurnFailed(event.snapshot))) failed = true;
            handleEvent(event, assistantId);
          }, controller.signal, userSkill ? undefined : skillAttachment, remoteTurnId);
        } finally {
          if (managedTurnId.current === remoteTurnId) managedTurnId.current = undefined;
        }
      }
      activity.current(failed ? 'error' : 'done');
    } catch (error) {
      if (controller.signal.aborted || isAbortMessage(errorMessage(error))) {
        setMessages(items => [...items, { id: crypto.randomUUID(), role: 'system', text: abortedNoticeText(language) }]);
      } else {
        const message = errorMessage(error);
        const blocker = classifyAgentSetupError(error);
        if (blocker === 'credential' || isAgentTextConfigurationError(message)) setSetupBlocker('credential');
        setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: agentMessageText(message, language) }]);
        activity.current('error');
      }
    } finally {
      if (abort.current === controller) abort.current = undefined;
      dispatchTurn({ type: 'settled', turnId });
      // 会话标题由内核在 persist 时从首条用户消息派生；回合结束后主动刷新，
      // 否则标题要等用户点开会话菜单才更新。
      void refreshSessions();
      answerStreamingRef.current = false;
      // 这一轮结束时还没被取走的插话（这一轮在步骤边界之前就结束 / 出错了）：从内核取回，
      // 转成排在最前的排队消息，作为下一轮重新提交。停止时托盘已经清空、内容退回了输入框。
      kernelRef.current?.takePendingSteers?.();
      updateInputQueue(turnKey, items => requeueSteers(items));
      drainInputQueue(turnKey);
    }
  };

  // 停止：本轮进入 stopping；发送 promise 结束或取消请求结束，先到者把输入框收回 idle，停止按钮不会卡住。
  const stop = () => {
    const { phase, turnId } = turnRef.current;
    if (phase !== 'sending' && phase !== 'awaitingConfirmation') return;
    turnStoppedRef.current = true;
    dispatchTurn({ type: 'stop' });
    // 停止就是结束这一轮：插话与排队都退回输入框（排在正在写的内容前面），一条也不发；内核的插话缓冲在 cancel 里清空。
    const stopKey = turnConversationKey.current;
    const pending = trayOrder(inputQueuesRef.current[stopKey] || []);
    if (pending.length) {
      updateInputQueue(stopKey, () => []);
      fillComposer(mergeDrafts(pending.map(item => item.draft), composerDraft()));
    }
    rejectConfirmations();
    askRef.current?.resolve({ ok: false, cancelled: true });
    askRef.current = undefined;
    setPendingAsk(undefined);
    abort.current?.abort();
    activity.current('idle');
    const cancelled = kernelRef.current ? kernelRef.current.cancel() : client.current?.cancel(project.id, managedTurnId.current);
    void Promise.resolve(cancelled).catch(() => undefined).finally(() => dispatchTurn({ type: 'settled', turnId }));
  };

  // 正在输入的 @查询在正文里的区间（光标前的 @xxx），选中时用 token 替换它。
  const mentionRange = useRef<{ start: number; end: number } | null>(null);
  // 经由 @ 选中的技能（可以多个）：正文里有它的 @token；token 删掉就不再带上。只作用于发出的这一条消息
  // （对齐 oh-my-pi 的 /skill:<name>），与 / 技能浮层的会话绑定（skillAttachment）互不相干。
  const [inlineSkills, setInlineSkills] = useState<DraftSkill[]>([]);
  const inlineSkillsRef = useRef(inlineSkills);
  inlineSkillsRef.current = inlineSkills;
  /** 选中时就开始解析的技能附件（按技能 id），发送时取用；同一个技能下次再 @ 直接复用。 */
  const turnSkillAttachments = useRef(new Map<string, Promise<ProductionSkillAttachment>>());
  const mentionFileInput = useRef<HTMLInputElement>(null);
  /** 正文里由 @ 写入、要显示成胶囊并原子删除的 token 名（引用 / 技能 / 附件共用一套）。 */
  const inlineMentionLabels = [
    ...references.filter(item => item.inline).map(item => item.label),
    ...inlineSkills.map(item => item.label),
    ...attachments.flatMap(item => (item.mentionLabel ? [item.mentionLabel] : [])),
  ];
  /** 正文里可能出现的所有 @ 名称（判断 @图片1 / @图片10 这类前缀遮挡）。 */
  const knownMentionLabels = () => [...referenceGroups.labels, ...references.map(item => item.label), ...inlineMentionLabels];
  // 输入框里的 @token 画成胶囊：textarea 下面垫一层同排版的镜像（MentionPillLayer），只给 token 加底色。
  const inlineLabelKey = inlineMentionLabels.join('\u0000');
  const pillSegments = useMemo(() => {
    if (!inlineLabelKey) return [];
    const inline = new Set(inlineLabelKey.split('\u0000'));
    return splitMentions(prompt, [...referenceGroups.labels, ...inline])
      .map(segment => (segment.type === 'mention' && !inline.has(segment.label) ? { type: 'text' as const, text: `@${segment.label}` } : segment));
  }, [prompt, inlineLabelKey, referenceGroups.labels]);
  const showPills = pillSegments.some(segment => segment.type === 'mention');
  const pillLayer = useRef<HTMLDivElement>(null);
  const [pillStyle, setPillStyle] = useState<React.CSSProperties>();
  useLayoutEffect(() => {
    const el = textarea.current;
    if (!showPills || !el) return;
    const measure = () => {
      const css = window.getComputedStyle(el);
      setPillStyle({
        top: el.offsetTop + el.clientTop,
        left: el.offsetLeft + el.clientLeft,
        width: el.clientWidth,
        height: el.clientHeight,
        paddingTop: css.paddingTop,
        paddingRight: css.paddingRight,
        paddingBottom: css.paddingBottom,
        paddingLeft: css.paddingLeft,
        fontFamily: css.fontFamily,
        fontSize: css.fontSize,
        fontWeight: css.fontWeight as React.CSSProperties['fontWeight'],
        lineHeight: css.lineHeight,
        letterSpacing: css.letterSpacing,
        textIndent: css.textIndent,
        tabSize: css.tabSize as React.CSSProperties['tabSize'],
      });
      if (pillLayer.current) pillLayer.current.scrollTop = el.scrollTop;
    };
    measure();
    const onScroll = () => { if (pillLayer.current) pillLayer.current.scrollTop = el.scrollTop; };
    el.addEventListener('scroll', onScroll);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => { el.removeEventListener('scroll', onScroll); observer?.disconnect(); };
  }, [showPills, prompt]);
  const setComposerCaret = (caret: number) => window.requestAnimationFrame(() => {
    const el = textarea.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(caret, caret);
  });
  /** 当前要替换的区间：打 @ 时是 @查询；从按钮打开时是光标（选区）。 */
  const currentMentionRange = () => {
    if (mentionRange.current) return mentionRange.current;
    const el = textarea.current;
    const end = el ? el.selectionEnd ?? prompt.length : prompt.length;
    return { start: el ? el.selectionStart ?? end : end, end };
  };
  /** 在区间处写入 insertion（同时去掉 stripLabels 的旧 token），光标放到写入内容之后。 */
  const writeMention = (range: { start: number; end: number }, insertion: string, stripLabels: string[] = []) => {
    const next = insertMentionText(prompt, range.start, range.end, insertion, stripLabels, knownMentionLabels());
    setPrompt(next.text);
    setComposerCaret(next.caret);
  };
  const closeMentionMenu = () => {
    mentionRange.current = null;
    dispatchLayer({ type: 'close', layer: 'mention' });
    setMentionQuery('');
  };

  const updatePrompt = (value: string, caret: number = value.length) => {
    setPrompt(value);
    const mention = mentionQueryBeforeCaret(value, caret);
    mentionRange.current = mention ? { start: mention.start, end: caret } : null;
    setMentionQuery(mention?.query || '');
    const slash = mention ? null : value.match(/(?:^|\s)\/([^\s/]*)$/);
    dispatchLayer({ type: 'promptChanged', mention: mention ? mention.query : null, slash: slash ? slash[1] : null });
    setReplaceTarget(null);
    // 行内 @ 加入的东西跟着正文走：token 被删掉（Backspace / 选中删除 / 剪切 / 改写）就不再带上（同 Prompt Bar 删 chip）。
    const labels = knownMentionLabels();
    setReferences(current => {
      const kept = current.filter(item => !item.inline || hasMentionToken(value, item.label, labels));
      return kept.length === current.length ? current : kept;
    });
    const keptSkills = inlineSkillsRef.current.filter(item => hasMentionToken(value, item.label, labels));
    if (keptSkills.length !== inlineSkillsRef.current.length) {
      inlineSkillsRef.current = keptSkills;
      setInlineSkills(keptSkills);
    }
    attachmentsRef.current
      .filter(item => item.mentionLabel && !hasMentionToken(value, item.mentionLabel, labels))
      .forEach(item => removeAttachment(item, { keepToken: true }));
  };

  const addReference = (reference: AgentReference) => {
    const range = mentionRange.current;
    if (replaceTarget) {
      // 替换模式：用新引用顶替目标 chip（保持原位置与类型）；行内引用连正文里的 @旧名 一起换掉。
      const target = replaceTarget;
      setReferences(current => current.map(item => item === target ? { ...reference, inline: target.inline } : item));
      if (target.inline) setPrompt(current => renameMentionToken(current, target.label, reference.label, knownMentionLabels()));
      setReplaceTarget(null);
      setPrompt(current => current.replace(/@([^@\s]*)$/, ''));
      closeMentionMenu();
      window.requestAnimationFrame(() => textarea.current?.focus());
    } else if (range) {
      // 输入框里打 @ 选中（同 Prompt Bar）：既加进引用上下文，也在光标处写入「@名称 」，可以接着写「@图片1 换成夜景」。
      setReferences(current => current.some(item => item.id === reference.id && item.type === reference.type) ? current : [...current, { ...reference, inline: true }]);
      writeMention(range, `@${reference.label}`);
      closeMentionMenu();
    } else {
      // 从「+ → 节点 / 素材」打开的选择器：只加引用 chip，不改正文。
      setReferences(current => current.some(item => item.id === reference.id && item.type === reference.type) ? current : [...current, reference]);
      setPrompt(current => current.replace(/@([^@\s]*)$/, ''));
      closeMentionMenu();
      window.requestAnimationFrame(() => textarea.current?.focus());
    }
  };

  /** 技能附件：选中时已开始解析的直接复用；没有（如取回编辑的旧草稿）就按 id 在技能目录里找到再解析。 */
  const skillAttachmentFor = (skill: DraftSkill): Promise<ProductionSkillAttachment> => {
    const cached = turnSkillAttachments.current.get(skill.id);
    if (cached) return cached;
    const deck = [...skillCatalog.mine, ...skillCatalog.installed].find(item => item.id === skill.id);
    if (!deck) return Promise.reject(new Error(skillCopy.noMatch + ': ' + skill.label));
    const pending = resolveSkillAttachment(deck, skillCopy).then(result => result.attachment);
    turnSkillAttachments.current.set(skill.id, pending);
    pending.catch(() => { if (turnSkillAttachments.current.get(skill.id) === pending) turnSkillAttachments.current.delete(skill.id); });
    return pending;
  };
  /** 发送时：这条消息 @ 的技能 → 附件（正文顺序）。解析失败的跳过并提示，不拦这一轮。 */
  const resolveTurnSkills = async (skills: readonly DraftSkill[]): Promise<ProductionSkillAttachment[]> => {
    const settled = await Promise.allSettled(skills.map(skillAttachmentFor));
    const out: ProductionSkillAttachment[] = [];
    settled.forEach((result, index) => {
      if (result.status === 'fulfilled') out.push(result.value);
      else setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: `${skills[index].label}：${skillRegistryErrorMessage(result.reason)}` }]);
    });
    return out;
  };

  /**
   * @ → 技能：写入「使用 @技能 技能 」，这个技能只随这一条消息加载（对齐 oh-my-pi 的 /skill:<name>）。
   * 可以 @ 多个，按正文顺序都生效；删掉 token 就不再带上。不碰 / 技能浮层的会话绑定。
   */
  const pickSkill = (skill: DeckSkill) => {
    const range = currentMentionRange();
    writeMention(range, t('agentPanel.mentionSkillPhrase', skill.name));
    closeMentionMenu();
    const entry: DraftSkill = { id: skill.id, label: skill.name };
    const next = inlineSkillsRef.current.some(item => item.id === skill.id) ? inlineSkillsRef.current : [...inlineSkillsRef.current, entry];
    inlineSkillsRef.current = next;
    setInlineSkills(next);
    // 先解析好（读包清单 / 校验哈希），发送时不用再等；失败就撤掉这个 token 并提示。
    void skillAttachmentFor(entry).catch(error => {
      const kept = inlineSkillsRef.current.filter(item => item.id !== skill.id);
      inlineSkillsRef.current = kept;
      setInlineSkills(kept);
      setPrompt(current => removeMentionToken(current, skill.name, knownMentionLabels()));
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: skillRegistryErrorMessage(error) }]);
    });
  };

  /** @ → 上传文件 / 本地文件：作为本轮附件（画面随消息发给模型），并在正文写入「@文件名」。 */
  const attachMentionFiles = (files: File[], range: { start: number; end: number }) => {
    const taken = new Set(knownMentionLabels());
    const incoming = files.map(file => {
      const attachment = createComposerAttachment(file);
      if (!attachment) return null;
      const mentionLabel = uniqueMentionLabel(attachment.name, taken);
      taken.add(mentionLabel);
      return { ...attachment, mentionLabel };
    }).filter((item): item is AgentComposerAttachment & { mentionLabel: string } => Boolean(item));
    if (!incoming.length) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: t('agentPanel.mentionLocalUnsupported') }]);
      return;
    }
    const { kept, rejected } = mergeComposerAttachments(attachmentsRef.current, incoming, AGENT_ATTACHMENT_MAX);
    rejected.forEach(releaseComposerAttachment);
    attachmentsRef.current = kept;
    setAttachments(kept);
    const added = incoming.filter(item => kept.includes(item));
    if (added.length) writeMention(range, added.map(item => `@${item.mentionLabel}`).join(' '));
  };
  const uploadRange = useRef<{ start: number; end: number } | null>(null);
  const openMentionUpload = () => {
    uploadRange.current = currentMentionRange();
    closeMentionMenu();
    mentionFileInput.current?.click();
  };
  const pickLocalEntry = async (entry: LocalFolderEntry) => {
    const range = currentMentionRange();
    closeMentionMenu();
    try {
      const file = await readLocalFolderFile(entry.folderId, entry.relativePath);
      attachMentionFiles([file.type ? file : new File([file], entry.name, { type: entry.mimeType })], range);
    } catch (error) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) }]);
    }
  };

  /** 本地文件：读已关联、已授权的文件夹里的图片 / 视频（只读目录，不复制字节）。 */
  const loadLocalFiles = useCallback(async () => {
    setLocalFiles(current => ({ ...current, status: 'loading' }));
    try {
      const folders = await listLocalFolderSources();
      if (!folders.length) { setLocalFiles({ status: 'no-folder', entries: [], pendingFolderIds: [] }); return; }
      const entries: LocalFolderEntry[] = [];
      const pendingFolderIds: string[] = [];
      for (const folder of folders) {
        if (await getLocalFolderPermission(folder.id) !== 'granted') { pendingFolderIds.push(folder.id); continue; }
        entries.push(...(await scanLocalFolder(folder.id)).filter(entry => entry.kind === 'image' || entry.kind === 'video'));
      }
      setLocalFiles({ status: entries.length || !pendingFolderIds.length ? 'ready' : 'needs-permission', entries, pendingFolderIds });
    } catch (error) {
      setLocalFiles({ status: 'error', entries: [], pendingFolderIds: [], error: errorMessage(error) });
    }
  }, []);
  useEffect(() => {
    if (openLayer === 'mention' && mentionCategory === 'local' && localFiles.status === 'idle') void loadLocalFiles();
  }, [openLayer, mentionCategory, localFiles.status, loadLocalFiles]);
  const linkLocalFolder = async () => {
    try { await pickLocalFolder(); } catch (error) { if ((error as Error)?.name !== 'AbortError') setLocalFiles(current => ({ ...current, status: 'error', error: errorMessage(error) })); return; }
    void loadLocalFiles();
  };
  const grantLocalFolders = async () => {
    for (const id of localFiles.pendingFolderIds) await requestLocalFolderPermission(id);
    void loadLocalFiles();
  };

  /** 统一入口：@ 菜单里选中任意一项。 */
  const pickMention = (candidate: MentionCandidate) => {
    if (candidate.kind === 'reference') addReference(candidate.reference);
    else if (candidate.kind === 'skill') pickSkill(candidate.skill);
    else void pickLocalEntry(candidate.entry);
  };
  const activateMentionCategory = (id: MentionCategoryId) => {
    if (id === 'upload') { openMentionUpload(); return; }
    setMentionCategory(id);
    setMentionFocus('sub');
  };
  /** @ 菜单键盘（输入框与菜单搜索框共用）：↑↓ 移动；← 回到分类列、→ / Enter 进入分类；Enter / Tab 选中。返回 true 表示已消费。 */
  const mentionMenuKey = (key: string): boolean => {
    if (mentionFocus === 'root') {
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        const index = mentionCategoryIds.indexOf(mentionCategory);
        const next = mentionCategoryIds[(index + (key === 'ArrowDown' ? 1 : -1) + mentionCategoryIds.length) % mentionCategoryIds.length];
        setMentionCategory(next);
        return true;
      }
      if (key === 'ArrowRight' || key === 'Enter' || key === 'Tab') { activateMentionCategory(mentionCategory); return true; }
      return false;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      setMentionHighlight(index => nextHighlight(index, activeCandidates.length, key === 'ArrowDown' ? 1 : -1));
      return true;
    }
    if (key === 'ArrowLeft' && !replaceTarget) { setMentionFocus('root'); return true; }
    if ((key === 'Enter' || key === 'Tab') && highlightedCandidate) { pickMention(highlightedCandidate); return true; }
    return false;
  };
  /** 菜单里的搜索框：改的就是正文里那段 @查询（两处始终一致）。 */
  const updateMentionSearch = (value: string) => {
    const range = mentionRange.current;
    const query = value.replace(/[@\s]/g, '');
    if (!range) { setMentionQuery(query); return; }
    const next = prompt.slice(0, range.start) + '@' + query + prompt.slice(range.end);
    mentionRange.current = { start: range.start, end: range.start + 1 + query.length };
    setPrompt(next);
    setMentionQuery(query);
  };

  const removeReference = (reference: AgentReference) => {
    setReferences(current => current.filter(item => item !== reference));
    // 删 chip = 取消引用：正文里对应的 @名称 一起去掉，免得留下指向不明的 @。
    if (reference.inline) setPrompt(current => removeMentionToken(current, reference.label, knownMentionLabels()));
  };

  const openReferencePicker = (type?: AgentReference['type']) => {
    mentionRange.current = null;
    setMentionQuery('');
    setMentionCategory(type === 'asset' ? 'assets' : 'canvas');
    setMentionFocus('sub');
    pickerOpenedFromButton.current = true;
    dispatchLayer({ type: 'open', layer: 'mention' });
    if (type === 'asset') setPrompt(current => current.replace(/@([^@\s]*)$/, ''));
    window.requestAnimationFrame(() => textarea.current?.focus());
  };

  const startReplace = (reference: AgentReference) => {
    setReplaceTarget(reference);
    openReferencePicker(reference.type);
  };

  const referenceIcon = (reference: AgentReference) => reference.type === 'asset'
    ? reference.mediaType?.startsWith('video/') ? <Video size={13} /> : <ImageIcon size={13} />
    : reference.mediaType === 'video' ? <Video size={13} /> : reference.mediaType === 'image' ? <ImageIcon size={13} /> : <Box size={13} />;


  // 画布「添加到 Agent」：分组节点变成引用 chip，并可保存为可复用的 Skill。
  const pendingGroup = useAgentGroupInboxStore(state => state.pendingGroup);
  useEffect(() => {
    if (!pendingGroup) return;
    const payload = useAgentGroupInboxStore.getState().consume();
    if (!payload) return;
    const byId = new Map(project.nodes.map(node => [node.id, node]));
    const groupRefs = payload.nodeIds.flatMap(id => {
      const node = byId.get(id);
      return node ? [{ id: node.id, type: 'node' as const, label: node.title || '未命名节点', mediaType: node.type, group: { label: payload.label, ...(payload.batchId ? { batchId: payload.batchId } : {}) } }] : [];
    });
    if (groupRefs.length > 0) {
      setReferences(current => [...current, ...groupRefs.filter(ref => !current.some(item => item.type === 'node' && item.id === ref.id))]);
      setGroupBanner({ ...payload, nodeIds: groupRefs.map(ref => ref.id) });
    }
    if (payload.visualRegion) {
      const directive = formatVisualRegionDirective(payload.visualRegion);
      setPrompt(current => (current.trim() ? `${directive}\n${current.trim()}` : directive));
      focusComposer();
    } else if (payload.prompt?.trim()) {
      const incoming = payload.prompt.trim();
      // autoSend（空画布输入框）：输入框是空的才自动发，走与首页一句话同一条 autoSendRef → send() 路径；有草稿时只追加。
      if (payload.autoSend && !prompt.trim()) autoSendRef.current = { projectId: project.id, text: incoming };
      setPrompt(current => (current.trim() ? `${current.trim()}\n${incoming}` : incoming));
      focusComposer();
    } else if (groupRefs.length > 0) {
      focusComposer();
    }
  }, [pendingGroup, project.nodes]);

  // ── 画布 Agent 会话卡（plugin:agent-session）：卡片只是这个面板会话的投影 ──
  // 卡片把「发送 / 打开」放进 useCanvasAgentStore.requests；这里用同一个内核与会话执行（不另起运行时），
  // 并把绑定会话的实时进度写回 live，一轮结束只把 entryId + 摘录记到节点上。
  const canvasRequests = useCanvasAgentStore(state => state.requests);
  // 多 Agent 空状态（DESIGN §16.5 团队图）：画布上活动中的 Agent 会话卡 = 领队奶蛙带着的家人，只读 live 投影。
  const canvasLive = useCanvasAgentStore(state => state.live);
  const emptyTeamLanguage: 'en' | 'zho' = language === 'zho' ? 'zho' : 'en';
  const emptyTeam = useMemo(() => {
    // 只算这张画布上的卡片（live 按卡片 id 存，别的画布上的 Agent 不进这里的团队）。
    const members = naiwaTeamMembersFromCanvasLive(canvasLiveFor(canvasLive, project.id, new Set(liveNodes.map(node => node.id))), emptyTeamLanguage);
    return members.length ? { leader: naiwaTeamLeader('idle', emptyTeamLanguage), members } : undefined;
  }, [canvasLive, emptyTeamLanguage, project.id, liveNodes]);
  // 任务条（差距报告 A2 / A3）：主面板这一轮 + 画布会话卡合成一份 AgentRun，画布上有会话卡在活动时才出现在输入框上方
  // （只有主面板一轮时，它的进度已经在下面的对话里，不重复）。
  const mainRun = useCanvasAgentStore(state => state.mainRun);
  const subRuns = useCanvasAgentStore(state => state.subRuns);
  const agentRuns = useMemo(
    () => agentRunsFrom({ main: mainRun, live: canvasLive, subs: subRuns, projectId: project.id, cardIds: new Set(liveNodes.map(node => node.id)), language: emptyTeamLanguage }),
    [mainRun, canvasLive, subRuns, project.id, liveNodes, emptyTeamLanguage],
  );
  const canvasBusyRef = useRef(false);
  // 刚由画布发起的一轮：会话 id 写进节点前（或托管 Agent 没有会话 id）也能找到对应卡片。
  const canvasTurnRef = useRef<{ cardId: string; sessionId: string } | null>(null);
  // 本面板里跑过一轮的卡片：只为这些卡片记录摘要（单纯打开旧会话不写画布）。
  const canvasTurnCards = useRef(new Set<string>());
  const canvasRecorded = useRef(new Set<string>());
  const boundCardId = useMemo(() => {
    const viaTurn = canvasTurnRef.current && canvasTurnRef.current.sessionId === activeSessionId ? canvasTurnRef.current.cardId : null;
    if (viaTurn && liveNodes.some(node => node.id === viaTurn)) return viaTurn;
    if (!activeSessionId) return null;
    return liveNodes.find(node => isAgentSessionNode(node) && node.metadata.agentSession?.sessionId === activeSessionId)?.id ?? null;
  }, [liveNodes, activeSessionId]);
  useEffect(() => {
    if (status === 'connecting') return;
    const store = useCanvasAgentStore.getState();
    const nodes = useWorkflowStore.getState().projects.find(item => item.id === project.id)?.nodes || projectRef.current.nodes;
    const runners = runnersRef.current;
    // 逐个看队列：能当场处理的（打开当前会话、交给后台运行）立刻处理；暂时不能的跳过，不挡后面的请求（排队修复）。
    let request: (typeof canvasRequests)[number] | undefined;
    let card: WorkflowNode | undefined;
    let meta: NonNullable<WorkflowNode['metadata']['agentSession']> | undefined;
    for (const candidate of canvasRequests) {
      if (candidate.projectId !== project.id) continue;
      const candidateCard = nodes.find(node => node.id === candidate.cardNodeId);
      const candidateMeta = candidateCard?.metadata.agentSession;
      if (!candidateCard || !candidateMeta) { store.take(candidate.id); continue; }
      // 「展开」：卡片的会话正在跑时它本来就是当前会话，直接放行。
      // 还没有会话的卡（菜单「+ 新增奶家人」刚建的）不再丢掉：面板空闲时给它开一个新会话并切过去（见下方 open 分支）。
      if (candidate.kind === 'open' && candidateMeta.sessionId && candidateMeta.sessionId === activeSessionIdRef.current) { store.take(candidate.id); continue; }
      // 会话正在画布后台运行（Session Authority 认领中）：这一轮结束前不能在 Drawer 里打开写入。
      if (candidate.kind === 'open' && candidateMeta.sessionId && runners?.isRunningSession(candidateMeta.sessionId)) {
        store.take(candidate.id);
        flashCopied(language === 'zho' ? '这个会话正在画布上运行，结束后可在这里查看完整记录' : 'This conversation is running on the canvas; open it here when it finishes');
        continue;
      }
      // 卡片的会话就是面板正在跑的这个会话：等面板这一轮结束再在面板里接着跑（同一会话不能两个运行时同时写）；跳过，不挡后面的请求。
      if (candidate.kind === 'send' && (sending || canvasBusyRef.current) && candidateMeta.sessionId && candidateMeta.sessionId === activeSessionIdRef.current && !runners?.isActive(candidateCard.id)) continue;
      // 面板忙（正在跑 / 等审批）或这张卡已经在后台跑：发送交给后台运行时，不排在面板后面干等。
      if (candidate.kind === 'send' && runners && (sending || canvasBusyRef.current || runners.isActive(candidateCard.id))) {
        store.take(candidate.id);
        const liveNow = useWorkflowStore.getState().projects.find(item => item.id === project.id)?.nodes || nodes;
        canvasTurnCards.current.delete(candidateCard.id);
        runners.enqueue({
          id: candidate.id,
          cardNodeId: candidateCard.id,
          ...(candidateMeta.sessionId ? { sessionId: candidateMeta.sessionId } : {}),
          text: candidate.text,
          references: agentSessionTurnReferences(candidateMeta, liveNow),
        });
        continue;
      }
      if (sending || canvasBusyRef.current) continue;
      if (!request) { request = candidate; card = candidateCard; meta = candidateMeta; }
    }
    if (!request || !card || !meta) return;
    store.take(request.id);
    canvasBusyRef.current = true;
    const target = { request, card, meta };
    void (async () => {
      const { request, card, meta } = target;
      const kernel = kernelRef.current;
      try {
        if (request.kind === 'open') {
          if (!kernel) {
            if (!meta.sessionId) flashCopied(language === 'zho' ? '还没有可用的对话模型，接上 AI 服务后就能和它对话' : 'No chat model yet; connect an AI service to talk to it');
            return;
          }
          if (!meta.sessionId) {
            // 新成员：独占的新会话（fresh，不复用领队那份空会话），绑到卡上；之后输入框里的话就是对它说的。
            await kernel.newSession({ fresh: true });
            const snapshot = await kernel.snapshot() as IrisAgentSnapshot;
            const sessionId = String((snapshot as { sessionId?: string }).sessionId || '');
            setMessages(displayMessages(snapshot, languageRef.current));
            setActiveSessionId(sessionId);
            if (sessionId) {
              const bound = await bindAgentSessionCard({ projectId: project.id, nodeId: card.id, sessionId });
              if (bound.ok === false) throw new Error(bound.error);
            }
            await refreshSessions();
            return;
          }
          const sessions = await kernel.listSessions();
          if (!sessions.some(item => item.id === meta.sessionId)) { flashCopied(language === 'zho' ? '这张卡片的会话已删除' : 'This card\'s conversation was deleted'); return; }
          await kernel.openSessionById(meta.sessionId);
          setMessages(displayMessages(await kernel.snapshot() as IrisAgentSnapshot, languageRef.current));
          await refreshSessions();
          return;
        }
        if (!kernel && !client.current) {
          // 没有可用模型 / 本机 Agent 离线：面板里给出原有的引导，卡片上给一句话和去处。
          connectionBlocked();
          const missingModel = !isTauri() && !browserRouteSignature;
          store.setLive(card.id, { projectId: project.id,
            phase: 'error',
            preview: '',
            prompt: request.text,
            error: missingModel ? (language === 'zho' ? '还没有可用的文本模型。' : 'No text model is configured yet.') : (language === 'zho' ? 'Agent 暂时连不上。' : 'Agent is not reachable.'),
            errorKind: missingModel ? 'no-model' : 'failed',
          });
          return;
        }
        let sessionId = '';
        if (kernel) {
          const sessions = await kernel.listSessions();
          if (meta.sessionId && sessions.some(item => item.id === meta.sessionId)) {
            if (activeSessionIdRef.current !== meta.sessionId) await kernel.openSessionById(meta.sessionId);
          } else {
            await kernel.newSession();
          }
          const snapshot = await kernel.snapshot() as IrisAgentSnapshot;
          sessionId = String((snapshot as { sessionId?: string }).sessionId || '');
          setMessages(displayMessages(snapshot, languageRef.current));
          setActiveSessionId(sessionId);
          if (sessionId) {
            const bound = await bindAgentSessionCard({ projectId: project.id, nodeId: card.id, sessionId, prompt: request.text });
            if (bound.ok === false) throw new Error(bound.error);
          }
        }
        canvasTurnRef.current = { cardId: card.id, sessionId };
        canvasTurnCards.current.add(card.id);
        store.setLive(card.id, { projectId: project.id, phase: 'running', preview: '', prompt: request.text });
        const liveNow = useWorkflowStore.getState().projects.find(item => item.id === project.id)?.nodes || nodes;
        await dispatchOutgoing(buildOutgoing({ text: request.text, quote: null, references: agentSessionTurnReferences(meta, liveNow), attachments: [] }));
      } catch (error) {
        store.setLive(card.id, { projectId: project.id, phase: 'error', preview: '', prompt: request.kind === 'send' ? request.text : undefined, error: errorMessage(error), errorKind: 'failed' });
      } finally {
        canvasBusyRef.current = false;
        // 处理完一个后让 effect 再看一眼队列（同一 tick 里到达的请求）。
        useCanvasAgentStore.setState(state => ({ requests: [...state.requests] }));
      }
    })();
  }, [canvasRequests, project.id, status, sending]);
  // 把绑定会话的这一轮投影到卡片：进度 + 前几行 + 运行轨迹（思考 / 工具 / Skill / 记忆）+ 审批；结束后记 entryId + 摘录（同一 entryId 只写一次）。
  // 轨迹只从面板已有的显示消息与确认队列归约（agentSessionTrace），不另建存储。
  const drawerOpen = useCanvasAgentStore(state => state.drawerOpen);
  useEffect(() => {
    const cardId = boundCardId;
    if (!cardId) return;
    const { prompt: userMessage, after } = currentTurnMessages(messages);
    if (!userMessage) return;
    const prompt = String(userMessage.text || '').split(/\n\n引用：|\n\n附件：/)[0];
    const assistant = [...after].reverse().find(item => item.role === 'assistant' && item.text);
    const failure = after.find(item => item.role === 'error');
    const store = useCanvasAgentStore.getState();
    const lang = language === 'zho' ? 'zho' : 'en';
    const trace = reduceAgentSessionTrace(after, { running: sending, nodes: liveNodes, language: lang, prompt: userMessage });
    if (sending) {
      // 在 Drawer 里继续这个会话也算：这一轮结束后同样更新卡片摘要。
      canvasTurnCards.current.add(cardId);
      let approval: AgentSessionApproval | undefined;
      if (turn.phase === 'awaitingConfirmation' && confirmation) {
        // 普通工具的询问（按审批模式 / tier）：标题用「工具 · 目标」；付费 / 删除仍用确认卡的那句人话（与后台运行共用 cardApprovalFrom）。
        approval = cardApprovalFrom({
          id: confirmation.id || '',
          ...(confirmation.request ? { request: confirmation.request } : {}),
          summary: confirmation.summary,
          blocked: confirmation.blocked,
          queued: queuedConfirmations,
          trace,
          nodes: liveNodes,
          language: lang,
        });
      } else if (turn.phase === 'awaitingConfirmation' && pendingAsk) {
        approval = { id: pendingAsk.id, title: lang === 'en' ? 'The agent has a question for you' : 'Agent 在问你问题', ask: true };
      }
      const tool = turn.phase === 'awaitingConfirmation'
        ? (language === 'zho' ? '等待你确认' : 'awaiting approval')
        : [...after].reverse().find(item => item.role === 'tool' && item.status === 'pending')?.title;
      const targetNodeIds = approval ? [] : pendingToolTargets(after, liveNodes);
      store.setLive(cardId, { projectId: project.id, phase: 'running', preview: assistant?.text || '', prompt, trace, ...(approval ? { approval } : {}), ...(tool ? { tool } : {}), ...(targetNodeIds.length ? { targetNodeIds } : {}) });
      return;
    }
    if (!canvasTurnCards.current.has(cardId)) return;
    const previous = store.live[cardId];
    const traceKey = (value: unknown) => JSON.stringify(value ?? null);
    if (failure) {
      const completedKey = failure.id;
      if (previous?.phase !== 'error' || traceKey(previous.trace) !== traceKey(trace)) store.setLive(cardId, { projectId: project.id, phase: 'error', preview: '', prompt, error: failure.text, errorKind: setupBlocker === 'credential' ? 'no-model' : 'failed', trace, completedKey });
      if (drawerOpen) store.markSeen(cardId, completedKey);
      return;
    }
    // 用户停下了这一轮（面板或卡片上的停止）：面板会补一条「已停止」系统消息。
    const aborted = turnStoppedRef.current || after.some(item => item.role === 'system' && item.text === abortedNoticeText(language));
    if (!assistant) {
      // 这一轮结束了但没有正文（停在思考 / 工具中途，或模型只调了工具）：卡片不能一直挂着「运行中」。
      if (previous?.phase === 'running' || previous?.phase === 'queued') store.setLive(cardId, { projectId: project.id, phase: 'done', preview: '', prompt, trace, completedKey: userMessage.id, ...(aborted ? { stopped: true } : {}) });
      return;
    }
    const entryId = assistant.id && !assistant.id.startsWith('stream-') ? assistant.id : undefined;
    const completedKey = previous?.completedKey && previous.phase === 'done' && !entryId ? previous.completedKey : (entryId || assistant.id);
    if (previous?.phase !== 'done' || previous.preview !== assistant.text || traceKey(previous.trace) !== traceKey(trace) || previous.completedKey !== completedKey || Boolean(previous.stopped) !== aborted) {
      store.setLive(cardId, { projectId: project.id, phase: 'done', preview: assistant.text, prompt, trace, completedKey, ...(aborted ? { stopped: true } : {}) });
    }
    // Drawer 正显示这个会话：完成即已读。
    if (drawerOpen) store.markSeen(cardId, completedKey);
    const recordKey = cardId + ':' + (entryId || assistant.id) + ':' + assistant.text.length;
    if (canvasRecorded.current.has(recordKey)) return;
    canvasRecorded.current.add(recordKey);
    void recordAgentSessionTurn({ projectId: project.id, nodeId: cardId, turn: { ...(entryId ? { entryId } : {}), prompt, reply: assistant.text, status: 'done', at: new Date().toISOString() } });
  }, [boundCardId, messages, sending, turn.phase, project.id, setupBlocker, language, confirmation, pendingAsk, queuedConfirmations, liveNodes, drawerOpen]);

  // 主面板这一轮 → useCanvasAgentStore.mainRun（2026-12-08，差距报告 A3）：任务条 / 团队与会话卡读同一份 AgentRun。
  // 绑定了会话卡的一轮已经写在那张卡的 live 上，这里不再重复登记。
  useEffect(() => {
    const store = useCanvasAgentStore.getState();
    if (!sending || boundCardId) { store.setMainRun(null); return; }
    const pendingTool = [...messages].reverse().find(message => message.role === 'tool' && (message.status || 'pending') === 'pending');
    const lastUser = [...messages].reverse().find(message => message.role === 'user');
    const args = pendingTool?.args && typeof pendingTool.args === 'object' ? pendingTool.args as { nodeId?: unknown; nodeIds?: unknown } : undefined;
    const targets = [args?.nodeId, ...(Array.isArray(args?.nodeIds) ? args!.nodeIds : [])].filter((id): id is string => typeof id === 'string' && id.length > 0);
    store.setMainRun({
      projectId: project.id,
      phase: pendingAsk ? 'asking' : confirmation ? 'approval' : 'running',
      tool: pendingTool?.title,
      prompt: lastUser?.text.split('\n')[0],
      ...(targets.length ? { targetNodeIds: targets } : {}),
      startedAt: turnStartedAt,
    });
  }, [sending, boundCardId, messages, pendingAsk, confirmation, project.id, turnStartedAt]);
  useEffect(() => () => useCanvasAgentStore.getState().setMainRun(null), []);

  // 卡片上的「批准 / 拒绝」：按确认 id 对上当前确认，走与 Drawer 确认卡同一个入口（decideConfirmation / decideRunPlan → runApproval 的 verdict）。
  // 预算门挡住的批次不能从卡片批准；卡片只给「仅这一次」，会话授权 / 付费授权仍在 Drawer 里给。
  const canvasApprovalRef = useRef<CanvasAgentApprovalHandler>(() => false);
  canvasApprovalRef.current = ({ cardNodeId, approvalId, approved }) => {
    // 后台运行的卡片：审批在它自己的会话队列里（A 等审批不挡 B）。
    // 先告诉 Iris Link 是谁、批还是拒（decide 会同步推进运行状态，轨迹里要记下这次决定）。
    if (runnersRef.current?.get(cardNodeId)?.approval?.id === approvalId) notifyAgentLinkDecision(project.id, { cardNodeId, approvalId, approved });
    if (runnersRef.current?.decide(cardNodeId, approvalId, approved)) return true;
    const pending = confirmationRef.current.current;
    if (!pending) {
      const ask = askRef.current;
      if (ask && ask.id === approvalId && !approved) { settleAsk(ask, { ok: false, cancelled: true }); return true; }
      return false;
    }
    const decision = resolveCardApprovalDecision({ pendingId: pending.id, approvalId, approved, plan: isRunPlanRequest(pending.request), blocked: pending.blocked });
    if (decision.kind === 'ignored') return false;
    if (decision.kind === 'plan') decideRunPlan(pending, decision.decision, { session: false });
    else decideConfirmation(pending, decision.approved, decision.scope);
    return true;
  };
  useEffect(() => {
    const handler: CanvasAgentApprovalHandler = input => canvasApprovalRef.current(input);
    useCanvasAgentStore.getState().setApprovalHandler(handler);
    return () => { if (useCanvasAgentStore.getState().approvalHandler === handler) useCanvasAgentStore.getState().setApprovalHandler(null); };
  }, []);

  // 卡片上的「停止」：后台运行的卡片只取消它自己的运行时；面板主运行时那一轮（卡片绑定的就是当前会话）走面板的停止。
  const canvasStopRef = useRef<CanvasAgentStopHandler>(() => false);
  canvasStopRef.current = cardNodeId => {
    if (runnersRef.current?.cancel(cardNodeId)) return true;
    if (boundCardId === cardNodeId && sending) { stop(); return true; }
    return false;
  };
  useEffect(() => {
    const handler: CanvasAgentStopHandler = cardNodeId => canvasStopRef.current(cardNodeId);
    useCanvasAgentStore.getState().setStopHandler(handler);
    return () => { if (useCanvasAgentStore.getState().stopHandler === handler) useCanvasAgentStore.getState().setStopHandler(null); };
  }, []);
  // 后台运行 → 卡片投影；结束时把摘录记到节点（与面板那一轮同一个 recordAgentSessionTurn）。
  projectRunnerRef.current = state => {
    const nodes = useWorkflowStore.getState().projects.find(item => item.id === project.id)?.nodes || projectRef.current.nodes;
    useCanvasAgentStore.getState().setLive(state.request.cardNodeId, { projectId: project.id, ...runnerLive(state, { nodes, language: languageRef.current === 'zho' ? 'zho' : 'en' }) });
  };
  finishRunnerRef.current = state => {
    if (state.phase !== 'done') return;
    const reply = [...state.messages].reverse().find(item => item.role === 'assistant' && item.text);
    if (!reply) return;
    const entryId = reply.id.startsWith('stream-') ? undefined : reply.id;
    void recordAgentSessionTurn({ projectId: project.id, nodeId: state.request.cardNodeId, turn: { ...(entryId ? { entryId } : {}), prompt: state.request.text, reply: reply.text, status: 'done', at: new Date().toISOString() } });
    // 刚结束的会话若正是 Drawer 里列表的一项：刷新标题。
    void refreshSessions();
  };
  // 后台轮次要发给内核的文本 / 画面 / turn context：与面板发送同一口径（引用上下文 + @引用画面 + turnContextFor）。
  prepareCanvasRunRef.current = async request => {
    const references = request.references || [];
    const outgoing = buildOutgoing({ text: request.text, quote: null, references, attachments: [] }, request.id);
    const media = await loadTurnMedia(references, []);
    const text = media.notes.length > 0 ? outgoing.requestText + '\n\n已附带画面：\n' + media.notes.join('\n') : outgoing.requestText;
    return { text, images: media.images, turnContext: turnContextFor(references, media.nodeSent) };
  };
  // 面板这一轮结束（会话空出来）：让排在后台队列里、等这个会话的请求重新调度。
  useEffect(() => { if (!sending) runnersRef.current?.pump(); }, [sending]);

  // 卡片轨迹行 → Drawer 定位：agentDrawerRequest 带上 entryId / toolCallId，面板取走后滚到对应消息或工具卡。
  useEffect(() => {
    const take = () => {
      const target = consumeWorkflowAgentDrawerTarget();
      if (!target) return;
      stickToBottom.current = false;
      setJumpToMessage(target.toolCallId ? 'toolcall:' + target.toolCallId : target.entryId || null);
    };
    take();
    return subscribeWorkflowAgentDrawer(take);
  }, []);

  // 头部身份行：当前运行时（浏览器内核 / 本机 Tauri runtime / 外部 harness）· 模型 · 思考档位。所有内置会话卡共用这一份。
  const thinkingVersion = useSyncExternalStore(subscribeAgentThinking, agentThinkingVersion, agentThinkingVersion);
  useEffect(() => {
    const store = useCanvasAgentStore.getState();
    if (status !== 'ready') return;
    const lang = language === 'zho' ? 'zho' : 'en';
    const route = resolveBrowserAgentTextRoute(userApiKeys);
    if (kernelRef.current && route) {
      const level = effectiveAgentThinkingLevel(route.model);
      const mode = availableThinkingLevels(route.modelInfo ?? route.model).mode;
      store.setHarness(agentHarnessIdentity({ runtime: 'browser', model: route.model, thinkingLabel: thinkingLevelText(level, lang, mode), language: lang }));
    } else if (client.current) {
      store.setHarness(agentHarnessIdentity({ runtime: isTauri() ? 'tauri' : 'external', ...(workspaceBridge.current ? { scope: lang === 'en' ? 'workspace-lease · this project' : 'workspace-lease · 当前项目' } : {}), language: lang }));
    } else {
      store.setHarness(null);
    }
  }, [status, kernelRouteSignature, userApiKeys, language, thinkingVersion]);

  const saveGroupAsSkill = async () => {
    if (!groupBanner) return;
    try {
      const recipe = recipeFromNodes(project, groupBanner.nodeIds);
      const skill = skillFromRecipe(recipe, { name: groupBanner.label, slug: groupBanner.label, description: language === 'zho' ? `画布分组「${groupBanner.label}」的操作流程（${recipe.steps.length} 步）` : `Canvas group "${groupBanner.label}" (${recipe.steps.length} steps)` });
      await useUserSkillsStore.getState().save(skill);
      setGroupBanner(current => (current ? { ...current, saved: true } : current));
      // 有本地 Agent 服务时同时编译成标准 Skill 包（带验收），外部 Agent 与 Skill Hub 都能用；没有服务时只留「我的」配方。
      const registry = await createLocalSkillRegistry().catch(() => null);
      if (registry?.draftFromCanvas) {
        const result = await registry.draftFromCanvas({
          id: canvasSkillId(),
          name: groupBanner.label,
          description: skill.description,
          install: true,
          ...canvasSkillDraftPayload(project, groupBanner.nodeIds),
        }).catch(error => ({ installed: false, evaluation: { ok: false, checks: [{ id: 'request', ok: false, message: errorMessage(error) }] } }));
        const failed = result.evaluation.checks.find(check => !check.ok);
        setGroupBanner(current => (current ? { ...current, installed: result.installed, evaluationNote: failed?.message } : current));
      }
    } catch (error) {
      setMessages(items => [...items, { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) }]);
    }
  };

  const focusComposer = () => window.requestAnimationFrame(() => textarea.current?.focus());
  // 斜杠命令只在输入框以「/」开头时出现（/compact 只认开头），且只对浏览器内置内核可用。
  const slashCommands = /^\s*\/[^\s/]*$/.test(prompt) ? agentSlashCommands(language === 'en' ? 'en' : 'zho', { builtin: Boolean(kernelRef.current) }) : [];
  const runQuickAction = (action: Exclude<AgentQuickAction, 'adapt'>) => {
    const zho = language === 'zho';
    if (action === 'perceive') {
      setPrompt(zho ? '请读取当前画布（优先看已引用和已选节点），总结现状，并给出接下来的创作步骤建议。' : 'Read the current canvas (referenced and selected nodes first), summarize it, and propose the next creative steps.');
    } else if (action === 'preset') {
      setCreationMode('storyboard');
      setPrompt(zho ? '从爆款预设开始原创剧本：先给我 3 个当下热门的短片题材方向（每个含一句话梗概和看点），我选定后再展开分镜。' : 'Start an original script from a hit preset: give me 3 trending short-film directions (one-line logline and hook each); I will pick one before you break it into shots.');
    } else {
      const mediaRefs = project.nodes
        .filter(node => node.isVisible !== false && (node.type === 'image' || node.type === 'video'))
        .slice(0, 12)
        .map(node => ({ id: node.id, type: 'node' as const, label: node.title || '未命名节点', mediaType: node.type }));
      setReferences(current => (current.length ? current : mediaRefs));
      setPrompt(zho ? '请批量优化引用的图片/视频节点的提示词：保持原意，补全主体、镜头、光影、风格，并直接更新到对应节点。' : 'Optimize the prompts of the referenced image/video nodes: keep the intent, add subject, camera, lighting and style, and update each node directly.');
    }
    focusComposer();
  };
  const activeSessionTitle = sessionList.find(session => session.id === activeSessionId)?.title || t('agentPanel.newChat');
  useEffect(() => { useAgentApprovalGrantsStore.getState().setSessionTitle(activeSessionTitle); }, [activeSessionTitle]);
  useEffect(() => {
    useAgentApprovalGrantsStore.getState().setMandate(mandate ? { projectId: project.id, sessionId: activeSessionId, maxTasks: mandate.maxTasks, usedTasks: mandate.usedTasks, grantedAt: mandate.grantedAt } : null);
  }, [mandate, project.id, activeSessionId]);
  // 奶蛙轻提示音联动（默认静音，仅用户开启后按收到/完成/等待播放 0KB Web Audio 柔音）
  const prevSendingRef = useRef(sending);
  const prevConfirmIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!prevSendingRef.current && sending) playNaiwaChime('ack');
    else if (prevSendingRef.current && !sending) playNaiwaChime('done');
    prevSendingRef.current = sending;
  }, [sending]);
  useEffect(() => {
    const nextId = confirmation?.id ?? null;
    if (nextId && nextId !== prevConfirmIdRef.current) playNaiwaChime('waiting');
    prevConfirmIdRef.current = nextId;
  }, [confirmation?.id]);
  const headerLeading = useContext(AgentHeaderLeadingContext);
  const headerBelow = useContext(AgentHeaderBelowContext);
  const conversationEmpty = !messages.some(message => message.role === 'user' || message.role === 'assistant' || message.role === 'tool');
  const setupGate = Boolean(setupBlocker);
  // 新手示例「用奶蛙做一个 LOGO」全程脚本回放、不花钱：教程还在走、你也还没发过消息时，不弹「添加 API Key」。
  const sampleTutorialRunning = useNaiFamilyChoreographyStore(state => state.onboardingTrack === 'sample-logo' && Boolean(state.guide?.visible));
  const hideKeyPrompt = sampleTutorialRunning && setupBlocker === 'credential' && conversationEmpty && isSampleLogoCanvas(project.nodes);
  // 空会话的引导（今天想做点什么 + 起手式）：聊天整页即使还没接 AI 服务也照样显示，不留一页空白（2026-12-05 用户）。
  // 示例教程写进对话（P5）：教程每走一步（guide 换一次），按当前这一步合成只读的示例消息——你说的话 + 折叠步骤 + 一句回复；
  // 只在这张示例画布、你还没发过消息时显示，不写进会话存档。
  const sampleGuide = useNaiFamilyChoreographyStore(state => (state.onboardingTrack === 'sample-logo' ? state.guide : null));
  const sampleThread = useMemo(() => {
    if (!sampleGuide?.visible || !conversationEmpty || !isSampleLogoCanvas(project.nodes)) return [];
    const lang = language === 'zho' ? 'zho' : 'en';
    return sampleTutorialMessages(sampleLogoTutorialStep(), sampleLogoTutorialApproved(), lang, lang === 'zho' ? SAMPLE_LOGO_PROMPT.zho : SAMPLE_LOGO_PROMPT.eng);
  }, [sampleGuide, conversationEmpty, project.nodes, language]);
  const showEmptyState = conversationEmpty && !sampleThread.length && (!setupGate || variant === 'page');
  // 复制与渲染用同一份可见消息：设置引导卡里的重复错误不导出。
  const transcriptMessages = useMemo(() => (setupGate ? messages.filter(message => message.id !== 'agent-text-config') : messages), [setupGate, messages]);
  const uiLanguage: 'en' | 'zho' = language === 'zho' ? 'zho' : 'en';
  const conversationTurns = useMemo(() => splitConversationTurns(transcriptMessages), [transcriptMessages]);
  // 每一轮的回执（Raycast taste P1）：这个会话（含它派出的子 Agent）写进画布的 ChangeSet → 「改动」卡；子 Agent → 一行卡。
  const turnReceipts = useMemo(() => (sampleThread.length ? new Map<number, TurnChangeReceipt>() : turnChangeReceipts({
    changeSets: liveChangeSets,
    sessionId: activeSessionId,
    messages: transcriptMessages,
    runningStartedAt: sending ? turnStartedAt : undefined,
    language: uiLanguage,
  })), [sampleThread.length, liveChangeSets, activeSessionId, transcriptMessages, sending, turnStartedAt, uiLanguage]);
  const turnSubagents = useMemo(() => (sampleThread.length ? new Map<number, SubagentCardModel[]>() : subagentCardsByTurn({
    messages: transcriptMessages,
    subRuns,
    sessionId: activeSessionId,
    projectId: project.id,
  })), [sampleThread.length, transcriptMessages, subRuns, activeSessionId, project.id]);
  // 抽屉「任务」标签读这一份：这个会话的子 Agent 卡（含刷新后还在的回执）+ 排队的输入；动作经面板注册（Raycast taste 余项）。
  const threadSubagents = useMemo(() => [...turnSubagents.values()].flat(), [turnSubagents]);
  const threadQueue = useMemo(() => trayOrder(pendingInputs).map(item => ({ id: item.id, kind: item.kind, text: draftPreview(item.draft) })), [pendingInputs]);
  useEffect(() => {
    useAgentThreadFeedStore.getState().publish({ projectId: project.id, sessionId: activeSessionId, subagents: threadSubagents, queue: threadQueue });
  }, [project.id, activeSessionId, threadSubagents, threadQueue]);
  useEffect(() => () => useAgentThreadFeedStore.getState().clear(project.id), [project.id]);
  const feedActionsRef = useRef({ stop: () => undefined as void, remove: (_id: string) => undefined as void });
  feedActionsRef.current = { stop: () => stop(), remove: (id: string) => deletePendingInput(id) };
  useEffect(() => useAgentThreadFeedStore.getState().register({
    stopMain: () => feedActionsRef.current.stop(),
    removeQueued: id => feedActionsRef.current.remove(id),
  }), []);
  // 最后一轮回复下面的下一步胶囊：只看这一轮成功跑过的工具，不调模型。
  const nextSteps = useMemo(() => (sending || sampleThread.length ? [] : nextStepChips(transcriptMessages, uiLanguage)), [sending, sampleThread.length, transcriptMessages, uiLanguage]);
  // 待选择的生成计划卡：有对应的轮次就挂在那一轮末尾；没有（例如外部 Agent 直接发起）就放回确认卡的位置，绝不让它不显示。
  const pendingPlan = confirmation && isRunPlanRequest(confirmation.request) ? confirmation : undefined;
  const pendingPlanInline = Boolean(pendingPlan && (pendingPlan.turnIndex ?? 0) < conversationTurns.length);
  const pendingPlanCard = pendingPlan?.request ? <AgentRunPlanCard
    key={pendingPlan.id}
    request={pendingPlan.request}
    nodes={liveNodes}
    language={uiLanguage}
    blocked={pendingPlan.blocked}
    offerMandate={pendingPlan.offerMandate}
    planMandateNote={describeMandateDenial(mandate, pendingPlan.request)}
    mandateTasks={mandateTasks}
    onMandateTasksChange={setMandateTasks}
    onDecide={(decision, options) => decideRunPlan(pendingPlan, decision, options)}
    onFocusNode={onFocusNode}
  /> : null;
  // 每轮末尾：这一轮已选择过的计划卡（按时间），再加正在等待选择的那张。
  // 「改一下」（差距报告 A1 · P5）：把这一轮的原话放回输入框，用户改完再发；不调模型、不花钱。运行中不给。
  const amendTurn = (turnIndex: number) => {
    const turn = conversationTurns[turnIndex];
    const message = turn ? transcriptMessages.find(item => item.id === turn.userMessageId) : undefined;
    const text = message ? editableTurnText(message.text) : '';
    if (!text) return;
    setPrompt(text);
    focusComposer();
  };
  // 错误卡「重试」（agentErrorRetry）：最后一个实质事件是失败时，把失败那一轮的原话、引用块、@引用（去掉已不存在的）和本地图片附件
  // 原样再发一次，走正常发送路径（付费照样弹确认卡）。这一轮已提交过付费调用时不给重试，只说明原因，避免重复扣费。
  const retryTarget = useMemo(() => errorRetryTarget(transcriptMessages, {
    referenceExists: reference => reference.kind === 'node'
      ? project.nodes.some(node => node.id === reference.id)
      : !assetLibrary || assetLibrary.items.some(item => item.id === reference.id),
  }), [transcriptMessages, project.nodes, assetLibrary]);
  const retryFailedTurn = async () => {
    if (!retryTarget || retryTarget.kind !== 'retry' || turnRef.current.phase !== 'idle' || status !== 'ready' || connectionBlocked()) return;
    const liveNodes = projectRef.current.nodes;
    const references: AgentReference[] = retryTarget.references.map(reference => ({
      id: reference.id!,
      type: reference.kind,
      label: reference.label,
      mediaType: reference.kind === 'node' ? liveNodes.find(node => node.id === reference.id)?.type : assetLibraryRef.current?.items.find(item => item.id === reference.id)?.mimeType,
    }));
    let attachments: AgentComposerAttachment[] = [];
    try {
      const files = await Promise.all(retryTarget.attachments.map(item => attachmentFile(item)));
      attachments = files.map(file => createComposerAttachment(file)).filter((item): item is AgentComposerAttachment => Boolean(item));
      if (attachments.length !== retryTarget.attachments.length) throw new Error('附件取不回');
    } catch {
      // 附件取不回：不悄悄少图重发，把能取回的内容放回输入框，由用户补图后再发。
      attachments.forEach(releaseComposerAttachment);
      fillComposer({ text: retryTarget.text, quote: retryTarget.quote, references, attachments: [] });
      return;
    }
    stickToBottom.current = true;
    void dispatchOutgoing(buildOutgoing({ text: retryTarget.text, quote: retryTarget.quote, references, attachments }));
  };
  const renderTurnPlans = (turnIndex: number) => {
    const done = trackedPlans.filter(plan => plan.turnIndex === turnIndex);
    const pendingHere = pendingPlanInline && (pendingPlan?.turnIndex ?? 0) === turnIndex;
    const subagents = turnSubagents.get(turnIndex) || [];
    const receipt = turnReceipts.get(turnIndex);
    const lastTurn = transcriptMessages.filter(message => message.role === 'user').length - 1;
    const steps = turnIndex === lastTurn ? nextSteps : [];
    if (!done.length && !pendingHere && !subagents.length && !receipt && !steps.length) return null;
    return <>
      {done.map(plan => <AgentRunPlanCard
        key={plan.id}
        request={plan.request}
        nodes={liveNodes}
        language={uiLanguage}
        decision={plan.decision}
        decidedAt={plan.decidedAt}
        onFocusNode={onFocusNode}
        onAmend={sending ? undefined : () => amendTurn(turnIndex)}
      />)}
      {pendingHere && pendingPlanCard}
      {subagents.length > 0 && <AgentSubagentCards cards={subagents} language={uiLanguage} />}
      {receipt && <AgentChangesCard
        receipt={receipt}
        projectId={project.id}
        nodes={liveNodes}
        running={sending && turnIndex === lastTurn}
        language={uiLanguage}
        onFocusNode={onFocusNode}
      />}
      {steps.length > 0 && <AgentNextStepChips chips={steps} language={uiLanguage} onPick={chip => { setPrompt(chip.prompt); focusComposer(); }} />}
    </>;
  };
  return (
    <div ref={rootRef} className={`workflow-agent is-embedded agent-conversation${variant === 'page' ? ' agent-conversation--page' : ''}`} data-variant={variant} data-empty={showEmptyState ? '' : undefined}>
      <header className="workflow-agent__utility agent-conversation__header">
        {headerLeading}
        <button
          type="button"
          className="agent-header-title"
          aria-label={t('agentPanel.history')}
          aria-expanded={sessionsOpen}
          data-tip={t('agentPanel.history')}
          onClick={() => { dispatchLayer({ type: 'toggle', layer: 'sessions' }); setSessionMenuView('sessions'); if (!sessionsOpen) void refreshSessions(); }}
        ><span>{activeSessionTitle}</span><ChevronDown size={13} /></button>
        {sessionsOpen && (
          <div className="agent-session-menu agent-header-menu is-left" role="menu" aria-label={t('agentPanel.history')} {...sessionMenuKeys}>
            {sessionMenuView === 'memory' ? (
              <>
                <button type="button" role="menuitem" onClick={() => setSessionMenuView('sessions')}><ChevronLeft size={14} /><span><strong>{t('agentPanel.backToHistory')}</strong><small>{t('agentPanel.projectMemoryHint', memoryEntries?.length || 0)}</small></span></button>
                <div className="agent-session-menu__list" aria-label={t('agentPanel.projectMemory')}>
                  {!memoryEntries?.length && <p className="agent-session-menu__empty">{t('agentPanel.memoryEmpty')}</p>}
                  {(memoryEntries || []).map(entry => (
                    <div key={entry.id} className="agent-session-menu__item">
                      <button type="button" data-tip={entry.text} onClick={() => undefined}>
                        <strong>{entry.text}</strong>
                        <small>{formatSessionTime(new Date(entry.updatedAt).toISOString(), language)}{entry.tags?.length ? ' · ' + entry.tags.join('、') : ''}</small>
                      </button>
                      <button type="button" aria-label={`${t('agentPanel.deleteMemory')} ${entry.text}`} data-tip={t('agentPanel.deleteMemory')} onClick={() => void useAgentMemoryStore.getState().remove(project.id, entry.id)}><Trash2 size={12} /></button>
                    </div>
                  ))}
                </div>
              </>
            ) : (<>
            <button type="button" role="menuitem" onClick={() => void handleNewConversation()}><Plus size={14} /><span><strong>{t('agentPanel.newChat')}</strong><small>{t('agentPanel.newChatHint')}</small></span></button>
            {kernelRef.current && <button type="button" role="menuitem" onClick={openMemoryView}><BookMarked size={14} /><span><strong>{t('agentPanel.projectMemory')}</strong><small>{t('agentPanel.projectMemoryHint', memoryEntries?.length || 0)}</small></span></button>}
            <div className="agent-session-menu__list">
              {sessionList.length === 0 && <p className="agent-session-menu__empty">{t('agentPanel.noHistory')}</p>}
              {sessionList.map(session => (
                <div key={session.id} className={`agent-session-menu__item${session.id === activeSessionId ? ' is-active' : ''}`}>
                  <button type="button" role="menuitem" onClick={() => void handleOpenSession(session.id)}>
                    <strong>{session.title || t('agentPanel.newChat')}</strong>
                    <small>{formatSessionTime(session.updatedAt, language)}</small>
                  </button>
                  <button type="button" aria-label={`删除对话 ${session.title}`} onClick={() => void handleDeleteSession(session.id)}><Trash2 size={12} /></button>
                </div>
              ))}
            </div>
            </>)}
          </div>
        )}
        <DrawerChromeTabs />
        {copiedNotice && <span className="agent-header-notice" role="status">{copiedNotice}</span>}
        <span className="agent-header-actions">
          <button
            type="button"
            className="agent-new-chat-btn is-icon"
            aria-label={language === 'zho' ? '复制整个对话' : 'Copy conversation'}
            data-tip={language === 'zho' ? '复制整个对话（Markdown）' : 'Copy conversation as Markdown'}
            disabled={transcriptMessages.length === 0}
            onClick={() => void copyConversation()}
          ><Copy size={15} /></button>
          <button type="button" className="agent-new-chat-btn is-icon" aria-label={t('agentPanel.newChat')} data-tip={t('agentPanel.newChat')} onClick={() => void handleNewConversation()}><Plus size={15} /></button>
          <DrawerChromeGrip />
          <DrawerChromeMode />
          <DrawerChromeCollapse />
        </span>
      </header>
      {headerBelow}
      {/* 拖文件到整段对话（消息区或输入框）上：立体拖放卡；松手走现有 dropComposerFiles（图片上画布并引用，视频作附件）。 */}
      <section
        className="workflow-agent__body"
        data-drop-active={attachDragActive ? '' : undefined}
        onDragEnter={event => {
          const media = Array.from(event.dataTransfer.items).filter(item => item.kind === 'file' && (item.type.startsWith('image/') || item.type.startsWith('video/')));
          if (!media.length) return;
          event.preventDefault();
          attachDragDepth.current += 1;
          setAttachDragCount(media.length);
          setAttachDragActive(true);
        }}
        onDragOver={event => {
          if (!Array.from(event.dataTransfer.items).some(item => item.kind === 'file' && (item.type.startsWith('image/') || item.type.startsWith('video/')))) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={event => {
          if (!Array.from(event.dataTransfer.items).some(item => item.kind === 'file' && (item.type.startsWith('image/') || item.type.startsWith('video/')))) return;
          event.preventDefault();
          attachDragDepth.current = Math.max(0, attachDragDepth.current - 1);
          if (attachDragDepth.current === 0) setAttachDragActive(false);
        }}
        onDrop={event => {
          if (!event.dataTransfer.files?.length) return;
          event.preventDefault();
          attachDragDepth.current = 0;
          setAttachDragActive(false);
          void dropComposerFiles(Array.from(event.dataTransfer.files));
        }}
      >
        {attachDragActive && <AgentDropCard language={language} count={attachDragCount} />}
        {/* When setup is the blocker, the setup card is the one thing to read: drop the duplicate red config error and the browse/skill decks under it. */}
        <div className="agent-conversation__viewport">
        <div ref={messagesRef} className="agent-conversation__messages"><AgentStepsVariantContext.Provider value={variant === 'page' ? 'chat' : 'canvas'}><WorkflowAgentMessages
          messages={sampleThread.length ? sampleThread : transcriptMessages}
          running={sending}
          working={sending ? agentWorkingPhase({
            turnPhase: turn.phase,
            awaitingAsk: Boolean(pendingAsk),
            awaitingConfirmation: Boolean(confirmation),
            messages: transcriptMessages,
            language: language === 'zho' ? 'zho' : 'en',
          }) : undefined}
          turnStartedAt={sending ? turnStartedAt : undefined}
          nodes={project.nodes}
          onOpenReference={reference => { if (reference.kind === 'node' && reference.id) onFocusNode?.(reference.id); }}
          language={language}
          onCopyMessage={copyMessage}
          onBranchMessage={kernelRef.current ? branchFromMessage : undefined}
          branchDisabled={sending}
          onQuoteMessage={message => { setQuote({ messageId: message.id, text: message.text }); focusComposer(); }}
          onPinMessage={openPinReview}
          pinDisabled={sending}
          renderTurnFooter={renderTurnPlans}
          compaction={compaction}
          onStop={sending ? stop : undefined}
          retryErrorId={retryTarget?.kind === 'retry' ? retryTarget.errorId : undefined}
          onRetryError={sampleThread.length ? undefined : () => { void retryFailedTurn(); }}
          retryDisabled={sending || status !== 'ready' || Boolean(setupBlocker)}
          retryWithheld={!sampleThread.length && retryTarget?.kind === 'paid' ? { errorId: retryTarget.errorId, tools: retryTarget.paidTools.map(tool => agentToolLabel(tool, language) || tool) } : undefined}
        /></AgentStepsVariantContext.Provider></div>
        <AgentTurnTimeline rootRef={messagesRef} turns={conversationTurns} language={uiLanguage} onJump={() => { stickToBottom.current = false; }} />
        <AgentScrollToLatest visible={awayFromBottom && hasMessages} language={uiLanguage} onClick={scrollToLatest} />
        </div>
        {setupBlocker && !hideKeyPrompt && (!showEmptyState) && (
          <div role="alert" data-testid="agent-setup-card" className="agent-setup-card agent-card-on-shell mx-3 mb-2 rounded-2xl px-3.5 py-3">
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.7, color: 'var(--isl-ink-soft)' }}>{localizedAgentSetupMessage(setupBlocker, undefined, language)}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              <button type="button" onClick={onOpenSettings} className="isl-chip flex items-center gap-1 px-3 py-1.5 text-xs font-semibold" style={{ color: 'var(--isl-mint-deep)' }}><KeyRound size={13} />{t('agentPanel.addApiKey')} →</button>
            </div>
          </div>
        )}
        {showEmptyState && <AgentEmptyState
          language={language}
          onSetup={setupGate && !hideKeyPrompt ? onOpenSettings : undefined}
          team={emptyTeam}
          onAction={runQuickAction}
          onStoryText={text => { setPrompt(`${language === 'zho' ? '请把以下故事改编为分镜脚本：' : 'Adapt the following story into a shot-by-shot script:'}\n${text}`); setCreationMode('storyboard'); focusComposer(); }}
        />}
        {groupBanner && <div className="agent-group-tiles" role="status">
          <div className="agent-group-tiles__head">
            <LayoutGrid size={14} />
            <span>{groupBanner.nodeIds.length === 1
              ? (language === 'zho' ? '已加入上下文' : 'Added to context')
              : (language === 'zho' ? `已添加分组「${groupBanner.label}」（${groupBanner.nodeIds.length} 个节点）` : `Added group "${groupBanner.label}" (${groupBanner.nodeIds.length} nodes)`)}</span>
            {groupBanner.nodeIds.length <= 1 ? null : groupBanner.saved
              ? <small data-tip={groupBanner.evaluationNote}>{groupBanner.installed
                ? (language === 'zho' ? '已保存，并装入本机 Skill 注册表' : 'Saved and installed as a local Skill')
                : groupBanner.evaluationNote
                  ? (language === 'zho' ? `已保存到「我的」；未装入注册表：${groupBanner.evaluationNote}` : `Saved to My Skills; not installed: ${groupBanner.evaluationNote}`)
                  : (language === 'zho' ? '已保存到「我的」Skill' : 'Saved to My Skills')}</small>
              : <button type="button" onClick={() => void saveGroupAsSkill()}>{language === 'zho' ? '保存为 Skill' : 'Save as Skill'}</button>}
            <button type="button" aria-label={language === 'zho' ? '关闭' : 'Dismiss'} onClick={() => setGroupBanner(null)}><X size={12} /></button>
          </div>
          <AgentMediaTiles
            refs={groupBanner.nodeIds.map(id => ({ id, kind: 'node' as const, label: project.nodes.find(node => node.id === id)?.title || id }))}
            nodes={project.nodes}
            max={8}
            language={language === 'zho' ? 'zho' : 'en'}
            onOpen={reference => { if (reference.id) onFocusNode?.(reference.id); }}
            onRemove={reference => {
              setReferences(current => current.filter(item => !(item.type === 'node' && item.id === reference.id)));
              setGroupBanner(current => {
                if (!current) return current;
                const nodeIds = current.nodeIds.filter(id => id !== reference.id);
                return nodeIds.length ? { ...current, nodeIds } : null;
              });
            }}
          />
        </div>}
        {pinDraft && <ContextCardReview
          key={pinDraft.messageId}
          draft={pinDraft}
          nodes={project.nodes}
          language={language === 'zho' ? 'zho' : 'en'}
          busy={pinBusy}
          error={pinError}
          onCommit={result => void commitPin(result)}
          onCancel={() => setPinDraft(null)}
        />}
        {pendingAsk && <AgentAskCard
          key={pendingAsk.id}
          form={pendingAsk.form}
          language={language === 'zho' ? 'zho' : 'en'}
          variant={variant === 'page' ? 'chat' : 'canvas'}
          onSubmit={data => settleAsk(pendingAsk, { ok: true, data })}
          onCancel={() => settleAsk(pendingAsk, { ok: false, cancelled: true })}
        />}
        {!pendingAsk && interruptedCard && <AgentAskCard
          key={'interrupted-' + interruptedCard.toolCallId}
          form={interruptedCard.form}
          language={language === 'zho' ? 'zho' : 'en'}
          variant={variant === 'page' ? 'chat' : 'canvas'}
          onSubmit={data => void settleInterrupted(interruptedCard, data)}
          onCancel={() => void settleInterrupted(interruptedCard, null)}
        />}
        {pendingPlan && !pendingPlanInline && pendingPlanCard}
        {confirmation && !isRunPlanRequest(confirmation.request) && <AgentConfirmCard
          key={confirmation.id}
          summary={confirmation.summary}
          request={confirmation.request}
          offerMandate={confirmation.offerMandate}
          blocked={confirmation.blocked}
          nodes={liveNodes}
          language={language === 'zho' ? 'zho' : 'en'}
          planMandateNote={confirmation.request ? describeMandateDenial(mandate, confirmation.request) : undefined}
          mandateTasks={mandateTasks}
          onMandateTasksChange={setMandateTasks}
          queued={queuedConfirmations}
          onDecide={(approved, scope) => decideConfirmation(confirmation, approved, scope)}
          onDenyAll={() => { denyAllConfirmations(); }}
          offerProjectScope
          steerHint
        />}
        {/* 「谁在做什么」只在侧栏（会话状态列）和对话（子 Agent 卡）完整列出；这里只留一颗「N 运行中 · M 需要你」，点一下跳过去。 */}
        <AgentRunChip runs={agentRuns} subagents={threadSubagents} language={emptyTeamLanguage} messagesRef={messagesRef} />
        <AgentInputQueueTray
          items={trayOrder(pendingInputs).map(item => ({ id: item.id, kind: item.kind, text: draftPreview(item.draft) }))}
          collapsed={inputQueueCollapsed}
          onToggle={() => setInputQueueCollapsed(value => !value)}
          onSendNow={sendPendingNow}
          onRemove={deletePendingInput}
          copy={{
            title: t('agentPanel.inputQueueTitle', pendingInputs.length),
            collapse: t('agentPanel.inputQueueCollapse'),
            expand: t('agentPanel.inputQueueExpand'),
            steerMeta: t('agentPanel.inputQueueSteerMeta'),
            sendNow: t('agentPanel.inputQueueSendNow'),
            remove: t('agentPanel.inputQueueRemove'),
            editHint: t('agentPanel.inputQueueEditHint'),
          }}
        />
        <div
          ref={composer}
          className="workflow-agent__composer agent-composer"
          data-testid="agent-composer"
        >
          {quote && <div className="agent-quote-bar" role="group" aria-label={t('agentPanel.quoteReply')} data-testid="agent-quote-bar">
            <div className="agent-quote-bar__head"><Quote size={12} aria-hidden="true" /><strong>{t('agentPanel.quoteReply')}</strong></div>
            <p className="agent-quote-bar__text" data-tip={quote.text}>&gt; {quotePreview(quote.text)}</p>
            <button type="button" className="agent-quote-bar__close" aria-label={t('agentPanel.quoteCancel')} data-tip={t('agentPanel.quoteCancel')} onClick={() => { setQuote(null); focusComposer(); }}><X size={12} /></button>
          </div>}
          {/* 语音听写中：薄荷丝带 + 实时转写行；浏览器不支持时麦克风不显示，这里也不出现。 */}
          <AgentVoiceRibbon listening={voiceInput.listening} transcript={voiceInput.interimTranscript} error={voiceInput.error} language={language} />
          <ProductionSkillDeck
            attachment={skillAttachment}
            onChange={value => {
              skillAttachmentDirty.current = true;
              setSkillAttachment(value);
              if (value && slashQuery !== null) setPrompt(current => current.replace(/(^|\s)\/[^\s/]*$/, '$1'));
              dispatchLayer({ type: 'clearSlash' });
              if (value) focusComposer();
            }}
            dropTargetRef={composer}
            open={skillOpen}
            onOpenChange={next => dispatchLayer(next ? { type: 'open', layer: 'skill' } : { type: 'close', layer: 'skill' })}
            searchQuery={slashQuery ?? undefined}
            keyboardRef={skillNav}
            commands={slashCommands}
            onCommand={handleSlashCommand}
          />
          {mentionOpen && (() => {
            const emptyText = (fallback: string) => mentionQuery ? t('agentPanel.mentionNoMatch', mentionQuery) : fallback;
            const localEmpty = localFiles.status === 'loading' || localFiles.status === 'idle' ? t('agentPanel.mentionLocalLoading')
              : localFiles.status === 'no-folder' ? <>{t('agentPanel.mentionLocalNoFolder')}<button type="button" className="agent-mention-menu__empty-action" onMouseDown={event => event.preventDefault()} onClick={() => void linkLocalFolder()}>{t('agentPanel.mentionLocalLink')}</button></>
                : localFiles.status === 'needs-permission' ? <>{t('agentPanel.mentionLocalPermission')}<button type="button" className="agent-mention-menu__empty-action" onMouseDown={event => event.preventDefault()} onClick={() => void grantLocalFolders()}>{t('agentPanel.mentionLocalGrant')}</button></>
                  : localFiles.status === 'error' ? (localFiles.error || t('agentPanel.mentionLocalEmpty'))
                    : emptyText(t('agentPanel.mentionLocalEmpty'));
            const toItem = (candidate: MentionCandidate): MentionMenuItem => candidate.kind === 'reference'
              ? { key: candidateKey(candidate), label: candidate.reference.label, description: candidate.reference.type === 'node' ? candidate.reference.mediaType : candidate.reference.mediaType?.replace(/^\w+\//, ''), icon: referenceIcon(candidate.reference) }
              : candidate.kind === 'skill'
                ? { key: candidateKey(candidate), label: candidate.skill.name, description: candidate.skill.description, icon: <SkillMark seed={candidate.skill.seed} cover={candidate.skill.cover} /> }
                : { key: candidateKey(candidate), label: candidate.entry.name, description: candidate.entry.relativePath, icon: candidate.entry.kind === 'video' ? <Video size={13} /> : <ImageIcon size={13} /> };
            const meta: Record<MentionCategoryId, { label: string; icon: React.ReactNode; search?: string; empty?: React.ReactNode }> = {
              upload: { label: t('agentPanel.mentionUpload'), icon: <Paperclip size={15} /> },
              canvas: { label: t('agentPanel.mentionCanvas'), icon: <Box size={15} />, search: t('agentPanel.mentionSearchCanvas'), empty: emptyText(t('agentPanel.referenceNoNodes')) },
              skill: { label: t('agentPanel.mentionSkill'), icon: <Sparkles size={15} />, search: t('agentPanel.mentionSearchSkill'), empty: emptyText(t('agentPanel.mentionNoSkills')) },
              assets: { label: t('agentPanel.mentionAssets'), icon: <ImageIcon size={15} />, search: t('agentPanel.mentionSearchAssets'), empty: emptyText(assetLibrary?.items.length ? t('agentPanel.referenceNoAssets') : t('agentPanel.referenceAssetsEmpty')) },
              local: { label: t('agentPanel.mentionLocal'), icon: <FolderOpen size={15} />, search: t('agentPanel.mentionSearchLocal'), empty: localEmpty },
            };
            // 替换引用时只给同类分类。
            const ids = replaceTarget ? mentionCategoryIds.filter(id => id === (replaceTarget.type === 'asset' ? 'assets' : 'canvas')) : mentionCategoryIds;
            const categories: MentionMenuCategory[] = ids.map(id => ({
              id,
              label: meta[id].label,
              icon: meta[id].icon,
              searchPlaceholder: meta[id].search,
              empty: meta[id].empty,
              items: mentionCandidates[id]?.map(toItem) ?? (id === 'upload' ? undefined : []),
            }));
            return <AgentMentionMenu
              id={mentionListId}
              ariaLabel={t('agentPanel.mentionMenu')}
              categories={categories}
              activeId={mentionCategory}
              focus={mentionFocus}
              highlight={mentionHighlight}
              query={mentionQuery}
              header={replaceTarget ? <div className="agent-mention-menu__hint"><AtSign size={12} />{t('agentPanel.referenceReplace', replaceTarget.label)}</div> : undefined}
              preview={highlightedReference ? <ReferencePreview language={language} reference={highlightedReference} nodes={project.nodes} assets={assetLibrary?.items || []} /> : undefined}
              optionId={mentionOptionId}
              onQueryChange={updateMentionSearch}
              onSearchKeyDown={event => {
                if (isComposingEvent(event)) return;
                if (event.key === 'Escape') { event.preventDefault(); closeMentionMenu(); setReplaceTarget(null); focusComposer(); return; }
                // 搜索框里 ←→ 照常移动光标。
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') return;
                if (mentionMenuKey(event.key)) event.preventDefault();
              }}
              onHoverCategory={id => { setMentionCategory(id as MentionCategoryId); setMentionFocus('root'); }}
              onActivateCategory={id => activateMentionCategory(id as MentionCategoryId)}
              onHoverItem={index => { setMentionFocus('sub'); setMentionHighlight(index); }}
              onPickItem={(id, index) => { const candidate = mentionCandidates[id as MentionCategoryId]?.[index]; if (candidate) pickMention(candidate); }}
            />;
          })()}
          <input
            ref={mentionFileInput}
            type="file"
            accept="image/*,video/*"
            multiple
            hidden
            data-testid="agent-mention-upload"
            onChange={event => {
              const files = Array.from(event.target.files || []);
              event.target.value = '';
              const range = uploadRange.current;
              uploadRange.current = null;
              if (files.length) attachMentionFiles(files, range || { start: prompt.length, end: prompt.length });
            }}
          />
          {preferredModel && <div className="agent-reference-chips" aria-label={language === 'zho' ? '创作设置' : 'Creation settings'}>
            {preferredModel && <span className="agent-setting-chip">{preferredModel.capability === 'video' ? <Video size={11} /> : <ImageIcon size={11} />}{preferredModel.name}<button type="button" aria-label={language === 'zho' ? `移除模型 ${preferredModel.name}` : `Remove model ${preferredModel.name}`} onClick={() => setPreferredModel(null)}><X size={11} /></button></span>}
          </div>}
          <CanvasSelectionChips nodes={selectionNodes} language={language === 'en' ? 'en' : 'zho'} onExclude={id => setSelectionExcluded(current => new Set([...current, id]))} />
          {references.length > 0 && <div className="agent-reference-chips" aria-label="已引用内容">{references.map(reference => <AgentReferenceChip
            key={reference.type + ':' + reference.id}
            node={reference.type === 'node' ? project.nodes.find(item => item.id === reference.id) : undefined}
            icon={referenceIcon(reference)}
            label={reference.label}
            targetLabel={reference.type === 'node' ? '定位节点 ' + reference.label : '已引用资产 ' + reference.label}
            onTarget={() => { if (reference.type === 'node') onFocusNode?.(reference.id); }}
            onReplace={() => startReplace(reference)}
            onRemove={() => removeReference(reference)}
          />)}</div>}
          {(() => {
            if (!references.length) return null;
            const refNodes = references
              .filter(ref => ref.type === 'node')
              .map(ref => project.nodes.find(item => item.id === ref.id))
              .filter((item): item is WorkflowNode => Boolean(item));
            const hasImg = refNodes.some(n => n.type === 'image');
            const hasVid = refNodes.some(n => n.type === 'video');
            const hasAud = refNodes.some(n => n.type === 'audio');
            if (!hasImg && !hasVid && !hasAud) return null;
            const quickOps: Array<{ id: string; label: string; text: string }> = [];
            if (hasImg) {
              quickOps.push({
                id: 'cutout',
                label: language === 'zho' ? '抠图质检' : 'Cutout QA',
                text: language === 'zho' ? '对引用的图片执行本地 $0 抠图与黑白红三底边缘质检（iris_local_cutout_composite）。' : 'Run $0 local cutout and 3-backdrop edge inspection on the referenced image.',
              });
              quickOps.push({
                id: 'reverse',
                label: language === 'zho' ? '反推提示词' : 'Reverse prompt',
                text: language === 'zho' ? '请反推引用图片的构图、光影与镜头提示词。' : 'Reverse-engineer the prompt, lighting, and camera specs of the referenced image.',
              });
            }
            if (hasVid) {
              quickOps.push({
                id: 'cut',
                label: language === 'zho' ? '剪辑拆镜' : 'Cut & split',
                text: language === 'zho' ? '请对引用视频执行拆镜抽帧并规划时间线精剪方案（iris_video_shot_breakdown / iris_video_tool）。' : 'Break down shots and plan a rough cut for the referenced video.',
              });
              quickOps.push({
                id: 'voiceover',
                label: language === 'zho' ? '配旁白' : 'Voiceover',
                text: language === 'zho' ? '请先查询可用配音音色（iris_voiceover list_voices），再为引用视频生成对应节奏的旁白配音节点（不自动扣费）。' : 'Check available TTS voices with iris_voiceover and create a synced voiceover node for the referenced video.',
              });
            }
            if (hasAud) {
              quickOps.push({
                id: 'stems',
                label: language === 'zho' ? '人声分离' : 'Split stems',
                text: language === 'zho' ? '请对引用音频执行人声与伴奏分离（iris_audio_tool）。' : 'Split vocals and instrumental stems on the referenced audio.',
              });
            }
            return (
              <div className="agent-connector-actions" data-testid="hark-connector-quick-ops" aria-label={language === 'zho' ? '素材处理快捷指令' : 'Quick media actions'}>
                {quickOps.slice(0, 4).map(op => (
                  <button
                    key={op.id}
                    type="button"
                    className="agent-connector-action-btn"
                    onClick={() => {
                      setPrompt(current => (current.trim() ? `${current.trim()}\n${op.text}` : op.text));
                      focusComposer();
                    }}
                  >
                    {op.label}
                  </button>
                ))}
              </div>
            );
          })()}
          {showPills && <MentionPillLayer segments={pillSegments} style={pillStyle} innerRef={pillLayer} />}
          <textarea
            ref={textarea}
            className={showPills ? 'has-mention-pills' : undefined}
            value={prompt}
            aria-controls={mentionOpen ? mentionListId : undefined}
            aria-activedescendant={mentionOpen && highlightedCandidate ? mentionOptionId(mentionCategory, candidateKey(highlightedCandidate)) : undefined}
            onChange={event => updatePrompt(event.target.value, event.target.selectionStart ?? event.target.value.length)}
            onKeyDown={event => {
              // 输入法组字中的 Enter / 方向键 / Esc 属于输入法：不发送、不移动列表高亮。
              if (isComposingEvent(event)) return;
              if (event.key === 'Escape' && skillOpen) { event.preventDefault(); dispatchLayer({ type: 'close', layer: 'skill' }); return; }
              if (skillOpen && !event.nativeEvent.isComposing && skillNav.current?.(event.key)) { event.preventDefault(); return; }
              if (event.key === 'Escape' && mentionOpen) { event.preventDefault(); closeMentionMenu(); setReplaceTarget(null); return; }
              if (mentionOpen && !event.nativeEvent.isComposing && mentionMenuKey(event.key)) { event.preventDefault(); return; }
              if (event.key === 'Backspace' && !prompt && references.length) { event.preventDefault(); setReferences(current => current.slice(0, -1)); return; }
              // 光标紧跟在行内「@名称」后：一次 Backspace 删掉整个 token 并移除这条引用（同 Prompt Bar 的 mention 原子节点）。
              if (event.key === 'Backspace' && !event.altKey && !event.ctrlKey && !event.metaKey) {
                const el = event.currentTarget;
                const caret = el.selectionStart ?? 0;
                if (caret === (el.selectionEnd ?? caret) && caret > 0) {
                  const token = mentionTokenBeforeCaret(prompt, caret, inlineMentionLabels);
                  if (token) {
                    event.preventDefault();
                    updatePrompt(prompt.slice(0, token.start) + prompt.slice(token.end), token.start);
                    setComposerCaret(token.start);
                    return;
                  }
                }
              }
              // Alt+↑ / Shift+←（光标在开头时）：取回最后一条排队消息编辑。
              if (queuedCount(pendingInputs) > 0 && ((event.altKey && event.key === 'ArrowUp')
                || (event.shiftKey && !event.altKey && event.key === 'ArrowLeft' && event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === 0))) {
                event.preventDefault();
                popQueuedToComposer();
                return;
              }
              // 运行中 Tab = 排队（输入框为空时不拦，保留 Tab 移动焦点）。
              if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && sending && turn.phase !== 'stopping' && draftHasContent(composerDraft())) {
                event.preventDefault();
                void send('tab');
                return;
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send('enter');
              }
            }}
            placeholder={variant === 'page' && !sending ? (language === 'zho' ? '给 Iris 发消息' : 'Message Iris') : hideKeyPrompt ? (language === 'zho' ? '示例教程全程免费，跟着向导走就好' : 'The sample tutorial is free: just follow the guide') : needsConfiguration ? t('agentPanel.composerNeedConfig') : status === 'ready' ? (sending ? t('agentPanel.inputQueueRunningHint') : composerPlaceholder || t('agentPanel.composerPlaceholder')) : t('agentPanel.composerOffline')}
            aria-label={t('agentPanel.composerAria')}
            onPaste={event => {
              const files = Array.from(event.clipboardData?.files || []);
              if (!files.length) return;
              // 有文件时阻止默认，避免把图片当成 HTML 文本塞进输入框；纯文本粘贴不受影响。
              event.preventDefault();
              addAttachmentFiles(files);
            }}
            disabled={status === 'connecting'}
          />
          <ComposerAttachmentTray
            attachments={attachments}
            label={language === 'zho' ? '本轮附件' : 'Attachments'}
            removeLabel={language === 'zho' ? '移除附件' : 'Remove attachment'}
            kindLabel={kind => (kind === 'image' ? '图片' : '视频')}
            onRemove={item => removeAttachment(item)}
          />
          <div className="agent-composer__controls">
            <div className="agent-composer__tools">
              <div className="agent-attachment-control">
                <button type="button" aria-label={t('agentPanel.addAttachment')} aria-expanded={attachmentOpen} onClick={() => dispatchLayer({ type: 'toggle', layer: 'attachment' })}><Plus size={17} /></button>
                {attachmentOpen && <div className="agent-attachment-menu" role="menu" aria-label={t('agentPanel.addAttachment')} {...attachmentMenuKeys}>
                  <button type="button" role="menuitem" onClick={() => openReferencePicker('node')}><Box size={15} /><span><strong>{t('agentPanel.referenceNodes')}</strong><small>{t('agentPanel.referenceNodesHint')}</small></span></button>
                  <button type="button" role="menuitem" onClick={() => openReferencePicker('asset')}><ImageIcon size={15} /><span><strong>{t('agentPanel.referenceAssets')}</strong><small>{t('agentPanel.referenceAssetCount', assetLibrary?.items.length || 0)}</small></span></button>
                  <div role="separator" className="agent-attachment-menu__sep" />
                  <CreationModeMenuSection value={creationMode} onChange={mode => { setCreationMode(mode); dispatchLayer({ type: 'close', layer: 'attachment' }); focusComposer(); }} language={language} />
                </div>}
              </div>
              <AgentModelPicker userApiKeys={userApiKeys} onAddApiKey={onAddApiKey} onUpdateApiKey={onUpdateApiKey} open={modelPickerOpen} onOpenChange={open => dispatchLayer(open ? { type: 'open', layer: 'modelPicker' } : { type: 'close', layer: 'modelPicker' })} language={language} />
              {/* 权限模式（按对话）：带字的小按钮，一眼看到当前是 询问 / 自动 / 完全访问；菜单底部仍是按工具策略和硬闸说明。 */}
              <PermissionModePicker
                mode={mode}
                open={modeOpen}
                onOpenChange={open => dispatchLayer(open ? { type: 'open', layer: 'mode' } : { type: 'close', layer: 'mode' })}
                onSelect={selectApprovalMode}
                language={language === 'zho' ? 'zho' : 'en'}
                ariaName={t('agentPanel.approvalMode')}
              >
                  <details className="agent-mode-menu__policies">
                    <summary style={{ padding: '6px 12px', fontSize: 11, cursor: 'pointer', color: 'var(--isl-ink-soft)' }}>{t('agentPanel.toolPolicies')}{Object.keys(userToolPolicy).length ? ` · ${Object.keys(userToolPolicy).length}` : ''}</summary>
                    {TOOL_POLICY_TOOLS.map(tool => <label key={tool.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '3px 12px', fontSize: 11 }}>
                      <span>{language === 'zho' ? tool.zho : tool.en}</span>
                      <select aria-label={language === 'zho' ? tool.zho : tool.en} value={userToolPolicy[tool.key] || ''} onChange={event => {
                        const value = event.target.value as ToolPolicy | '';
                        const next = { ...userToolPolicyRef.current };
                        if (value) next[tool.key] = value; else delete next[tool.key];
                        userToolPolicyRef.current = next;
                        writeUserToolPolicy(next);
                        setUserToolPolicy(next);
                        notifyToolPolicyChanged();
                      }}>
                        <option value="">{t('agentPanel.toolPolicyDefault')}</option>
                        <option value="allow">{t('agentPanel.toolPolicyAllow')}</option>
                        <option value="prompt">{t('agentPanel.toolPolicyPrompt')}</option>
                        <option value="deny">{t('agentPanel.toolPolicyDeny')}</option>
                      </select>
                    </label>)}
                    {Object.keys(userToolPolicy).length > 0 && <button type="button" role="menuitem" onClick={() => { userToolPolicyRef.current = {}; writeUserToolPolicy({}); setUserToolPolicy({}); notifyToolPolicyChanged(); }}><X size={17} /><span><strong>{t('agentPanel.resetToolPolicies')}</strong></span></button>}
                  </details>
                  <p style={{ margin: 0, padding: '6px 12px 8px', fontSize: 10, lineHeight: 1.6, color: 'var(--isl-ink-ghost)' }}>{t('agentPanel.approvalHardGates')}</p>
              </PermissionModePicker>
              <CreationModeTag value={creationMode} onReset={() => setCreationMode('all')} language={language} />
              {contextUsage && contextUsage.usedTokens > 0 && kernelRef.current && (
                <AgentContextMeter
                  usage={contextUsage}
                  disabled={sending}
                  tooShort={userTurnCountRef.current <= DEFAULT_KEEP_RECENT_TURNS}
                  copy={contextMeterCopyWithModel}
                  onCompact={() => void handleCompactContext()}
                />
              )}
              <CodexQuotaMeter language={language === 'zho' ? 'zho' : 'en'} />
              {voiceInput.supported && <button
                type="button"
                className={`hark-voice-btn${voiceInput.listening ? ' is-listening' : ''}`}
                data-testid="agent-composer-voice-btn"
                aria-pressed={voiceInput.listening}
                data-tip={voiceInput.listening ? (language === 'zho' ? '停止语音输入' : 'Stop voice input') : (language === 'zho' ? '语音输入指令' : 'Voice dictation')}
                aria-label={voiceInput.listening ? (language === 'zho' ? '停止语音输入' : 'Stop voice input') : (language === 'zho' ? '语音输入' : 'Voice input')}
                onClick={voiceInput.toggle}
              >
                {voiceInput.listening ? <MicOff size={15} /> : <Mic size={15} />}
              </button>}
            </div>
            {sending
              ? <span className="agent-composer__running">
                  {/* 运行中也能发：插话进当前这一轮或排在它之后；停止是独立按钮。「运行中」状态只在消息流的思考指示里显示。 */}
                  {(prompt.trim() || references.length > 0 || attachments.length > 0) && turn.phase !== 'stopping'
                    ? <button type="button" className="agent-composer__send agent-composer__send--queue" aria-label={t('agentPanel.inputQueueSendRunning')} data-tip={t('agentPanel.inputQueueSendRunningTitle')} onClick={() => void send('enter')}><Send size={15} /></button>
                    : null}
                  <span className="agent-composer__stop">
                    <span className="agent-composer__send-ring" aria-hidden="true" />
                    <button type="button" className="agent-composer__send agent-composer__send--stop" aria-label="停止" onClick={stop}><Square size={13} /></button>
                  </span>
                </span>
              : <button type="button" className="agent-composer__send" aria-label="发送" onClick={() => void send()} disabled={status !== 'ready' || (!prompt.trim() && references.length === 0 && selectionReferences.length === 0 && attachments.length === 0)}><Send size={16} /></button>}
          </div>
          <AgentComposerContext
            language={language}
            projectTitle={project.title}
            nodeCount={liveNodes.length}
            referenceCount={references.length + attachments.length}
            mode={mode}
            hints={{ 'always-ask': t(APPROVAL_MODE_COPY['always-ask'].hint), write: t(APPROVAL_MODE_COPY.write.hint), yolo: t(APPROVAL_MODE_COPY.yolo.hint) }}
            onModeChange={selectApprovalMode}
          />
        </div>
      </section>
    </div>
  );
}

/** 打字改方向时回给 Agent 的拒绝说明（写给模型，不是界面文案）：用户的新说法就是紧跟着的那条插话。 */
export function steerDenialNote(language: 'en' | 'zho'): string {
  return language === 'en'
    ? 'The user did not approve this step. Their next message says what to do instead — follow it.'
    : '用户没有批准这一步，并在接下来的消息里说了要怎么改——照那条消息做。';
}

const APPROVAL_MODE_COPY: Record<ApprovalMode, { label: string; hint: string; icon: typeof Hand }> = {
  'always-ask': { label: 'agentPanel.approvalAlwaysAsk', hint: 'agentPanel.approvalAlwaysAskHint', icon: Hand },
  write: { label: 'agentPanel.approvalWrite', hint: 'agentPanel.approvalWriteHint', icon: RotateCw },
  yolo: { label: 'agentPanel.approvalYolo', hint: 'agentPanel.approvalYoloHint', icon: Zap },
};
/** 可设置按工具策略的工具：键与审批层的工具名一致（命令名或内置工具名）。 */

/** 输入框附件托盘：大圆角方块，1-2 张两列、3 张起三列；进出带错落缩放，托盘高度随内容平滑伸缩。纯展示，不改附件逻辑。 */
function ComposerAttachmentTray({ attachments, label, removeLabel, kindLabel, onRemove }: {
  attachments: AgentComposerAttachment[];
  label: string;
  removeLabel: string;
  kindLabel: (kind: AgentComposerAttachment['kind']) => string;
  onRemove: (attachment: AgentComposerAttachment) => void;
}) {
  const reduce = useReducedMotion();
  const grid = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | 'auto'>('auto');
  useLayoutEffect(() => {
    const node = grid.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const measure = () => setHeight(node.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [attachments.length > 0]);
  const ease = [0.22, 1, 0.36, 1] as const;
  const spring = reduce ? { duration: 0 } : { type: 'spring' as const, stiffness: 520, damping: 38, mass: 0.8 };
  const columns = attachments.length <= 2 ? 2 : 3;
  return (
    <AnimatePresence initial={false}>
      {attachments.length > 0 && <motion.div
        key="tray"
        className="workflow-agent__attachments"
        aria-label={label}
        initial={{ height: 0, opacity: 0 }}
        animate={{ height, opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        transition={reduce ? { duration: 0 } : { height: { duration: 0.28, ease }, opacity: { duration: 0.18 } }}
      >
        <div ref={grid} className="workflow-agent__attachments-grid" data-columns={columns}>
          <AnimatePresence mode="popLayout" initial>
            {attachments.map((item, index) => <motion.div
              key={item.id}
              layout={!reduce}
              className="workflow-agent__attachment"
              data-tip={`${item.name} · ${kindLabel(item.kind)}`}
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: reduce ? { duration: 0 } : { ...spring, delay: Math.min(index, 5) * 0.045 } }}
              exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: 0.88, transition: { duration: 0.16, ease } }}
              transition={spring}
            >
              {item.kind === 'image'
                ? <img src={item.previewUrl} alt={item.name} draggable={false} />
                : <video src={item.previewUrl} muted playsInline preload="metadata" />}
              <button type="button" aria-label={`${removeLabel} ${item.name}`} onClick={() => onRemove(item)}><X size={11} strokeWidth={2.4} /></button>
            </motion.div>)}
          </AnimatePresence>
        </div>
      </motion.div>}
    </AnimatePresence>
  );
}

