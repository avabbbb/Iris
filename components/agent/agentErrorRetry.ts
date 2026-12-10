import type { AgentMessageReference, WorkflowAgentDisplayAttachment } from '../../services/agentDisplayTypes';
import { toolCallMaySpend } from '../../services/agentPaidToolCalls';
import { editableTurnText } from './agentConversationNavModel';
import { splitQuote } from './agentQuote';

/**
 * 错误卡上的「重试」：把失败那一轮的用户消息原样再发一次（原话 + 引用块 + @引用 + 本地图片附件），走正常发送路径，
 * 付费 / 删除照样弹确认卡。
 *
 * 两种情况不给整轮重试：
 * - 失败那一轮里已经提交 / 开始 / 完成过付费调用（生成、付费节点工具、整组运行、后台任务…）：整轮重发很可能
 *   再生成一次，自动审批下就是重复扣费。错误卡上改成一行说明（kind=paid），让用户先看画布上已有的结果。
 * - 原消息的附件取不回（视频附件、预览地址失效）：重发会悄悄少了画面，结果和原来不一样，干脆不给按钮。
 */
export type ErrorRetryTarget =
  | {
    kind: 'retry';
    /** 显示「重试」按钮的那张错误卡。 */
    errorId: string;
    /** 被重发的用户消息。 */
    userMessageId: string;
    /** 用户原话（去掉引用块 / 引用行 / 附件行）。 */
    text: string;
    /** 原消息的引用块（引用回复）；没有为 null。 */
    quote: string | null;
    /** 原消息里 @ 的节点 / 素材（已去掉画布上 / 素材库里已不存在的）。 */
    references: AgentMessageReference[];
    /** 原消息的本地图片附件（气泡里的缩略图，重发时据此取回图片）。 */
    attachments: WorkflowAgentDisplayAttachment[];
  }
  | {
    kind: 'paid';
    errorId: string;
    userMessageId: string;
    /** 这一轮里可能已经花钱的工具（工具名，去重）。 */
    paidTools: string[];
  };

interface RetryMessageLike {
  id: string;
  role: string;
  text: string;
  references?: AgentMessageReference[];
  attachments?: WorkflowAgentDisplayAttachment[];
  toolName?: string;
  args?: unknown;
  status?: string;
  /** 内核快照按审批闸口径标的「这次调用可能已花钱」；没有时按工具名 + 参数现算。 */
  spend?: boolean;
}

/** 不是「某一轮失败」的固定错误卡（配置 / 连接 / Skill 绑定）：重发帮不上忙，先去修配置。 */
const SETUP_ERROR_IDS = new Set(['agent-text-config', 'connection-error', 'skill-binding-error']);

/** 能从气泡缩略图取回原图的附件：本地 object URL 或快照里的图片 data URL；视频（只有首帧封面）取不回。 */
export function recoverableAttachment(attachment: WorkflowAgentDisplayAttachment): boolean {
  return attachment.kind !== 'video' && /^(blob:|data:image\/)/.test(attachment.previewUrl || '');
}

/** 这张工具卡是否表示一次可能已经花钱的调用（被拒绝的不算：没有提交）。 */
export function toolCardMaySpend(message: RetryMessageLike): boolean {
  if (message.role !== 'tool' || message.status === 'denied') return false;
  return message.spend ?? toolCallMaySpend(message.toolName, message.args);
}

/**
 * 只有对话最后一个实质事件是错误卡时才给重试：错误之后用户或 Agent 又说过话，就不再给。
 * 系统提示（截断留痕、停止等）不算实质事件。错误卡前面必须有一条用户消息，且有可重发的内容。
 * referenceExists：@引用的节点 / 素材还在不在（不在的从重发里去掉）。
 */
export function errorRetryTarget(
  messages: readonly RetryMessageLike[],
  { referenceExists = () => true }: { referenceExists?: (reference: AgentMessageReference) => boolean } = {},
): ErrorRetryTarget | null {
  let errorIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const role = messages[index].role;
    if (role === 'system') continue;
    if (role === 'error') errorIndex = index;
    break;
  }
  if (errorIndex < 0) return null;
  const error = messages[errorIndex];
  if (SETUP_ERROR_IDS.has(error.id)) return null;
  for (let index = errorIndex - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== 'user') continue;
    const turn = messages.slice(index + 1, errorIndex);
    const paidTools = [...new Set(turn.filter(toolCardMaySpend).map(card => card.toolName || 'tool'))];
    if (paidTools.length) return { kind: 'paid', errorId: error.id, userMessageId: message.id, paidTools };
    const { quote, body } = splitQuote(message.text);
    // 「附件：」行只在有取不回的附件（视频，或快照没带回缩略图）时才留在气泡正文里。
    if (body.split(/\n{2,}/).some(block => /^附件：/.test(block.trim()))) return null;
    const attachments = message.attachments || [];
    if (!attachments.every(recoverableAttachment)) return null;
    const text = editableTurnText(message.text);
    const references = (message.references || []).filter(reference => Boolean(reference.id) && referenceExists(reference));
    if (!text && !quote && references.length === 0 && attachments.length === 0) return null;
    return { kind: 'retry', errorId: error.id, userMessageId: message.id, text, quote: quote ?? null, references, attachments };
  }
  return null;
}

/** 气泡缩略图 → 重发用的图片文件（object URL / data URL 都能 fetch）。取不回时抛错，调用方不发送。 */
export async function attachmentFile(attachment: WorkflowAgentDisplayAttachment, fetcher: typeof fetch = fetch): Promise<File> {
  const response = await fetcher(attachment.previewUrl);
  if (!response.ok) throw new Error('附件已失效：' + attachment.name);
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('附件不是图片：' + attachment.name);
  return new File([blob], attachment.name || 'image', { type: blob.type });
}
