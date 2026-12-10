import type { AgentMessageReference } from '../../services/agentDisplayTypes';
import { editableTurnText } from './agentConversationNavModel';

/** 错误卡上的「重试」：重发失败的那一轮用户原话（不调模型以外的任何东西，不改画布）。 */
export interface ErrorRetryTarget {
  /** 显示「重试」按钮的那张错误卡。 */
  errorId: string;
  /** 被重发的用户消息。 */
  userMessageId: string;
  /** 用户原话（去掉引用 / 附件块）。 */
  text: string;
  /** 原消息里 @ 的节点 / 素材：重发时一并带上。 */
  references: AgentMessageReference[];
}

interface RetryMessageLike {
  id: string;
  role: string;
  text: string;
  references?: AgentMessageReference[];
}

/** 不是「某一轮失败」的固定错误卡（配置 / 连接 / Skill 绑定）：重发帮不上忙，先去修配置。 */
const SETUP_ERROR_IDS = new Set(['agent-text-config', 'connection-error', 'skill-binding-error']);

/**
 * 只有对话最后一个实质事件是错误卡时才可重试：错误之后用户或 Agent 又说过话，就不再给按钮。
 * 系统提示（截断重试、停止等）不算实质事件。错误卡前面必须有一条用户消息，且原话非空。
 */
export function errorRetryTarget(messages: readonly RetryMessageLike[]): ErrorRetryTarget | null {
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
    const text = editableTurnText(message.text);
    const references = (message.references || []).filter(reference => Boolean(reference.id));
    if (!text && references.length === 0) return null;
    return { errorId: error.id, userMessageId: message.id, text, references };
  }
  return null;
}
