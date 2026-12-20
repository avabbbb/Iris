import type { TurnSourceMedia } from './turnContext';

/** 用户消息里 @ 的技能。 */
export interface AgentMessageSkill {
  id: string;
  label: string;
}

export interface AgentMessageReference {
  /** nodeId / assetId；旧消息只剩名字时为空。 */
  id?: string;
  kind: 'node' | 'asset';
  label: string;
  /** 发送时的内容指纹（结构化来源记录才有）；与当前节点比较得出「来源已更新」。 */
  fingerprint?: string;
  /** 这个来源实际送进模型的画面（结构化来源记录才有）。 */
  media?: TurnSourceMedia;
}

export interface WorkflowAgentDisplayAttachment {
  id: string;
  name: string;
  previewUrl: string;
  /** 本地视频附件在气泡里只有首帧封面（取不回原视频）；没写时为图片。 */
  kind?: 'image' | 'video';
}

export interface WorkflowAgentDisplayMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool' | 'error';
  text: string;
  /** 助手的思考过程：折叠展示，不进正文。 */
  thinking?: string;
  title?: string;
  detail?: unknown;
  status?: 'pending' | 'success' | 'error' | 'denied';
  attachments?: WorkflowAgentDisplayAttachment[];
  createdAt?: string;
  /** 工具卡：原始工具名（用于摘要与点阵球状态）与调用参数；detail 是结果。 */
  toolName?: string;
  /** 快照里工具结果对应的调用 id（实时卡片的 id 是 tool-<toolCallId>）。 */
  toolCallId?: string;
  args?: unknown;
  /** 思考开始的本地时间（流式时记录，用于实时计时）。 */
  thinkingStartedAt?: number;
  /** 正文 / 工具调用 / 回合结束后为 true：思考块自动收起并定格用时。 */
  thinkingDone?: boolean;
  thinkingMs?: number;
  /** 用户消息引用的画布节点 / 素材（显示为素材卡；正文里的 @名称 显示为缩略图胶囊）。 */
  references?: AgentMessageReference[];
  /** 用户消息里 @ 的技能（只作用于那一轮）：气泡里正文的 @名称 显示成技能胶囊。 */
  skills?: AgentMessageSkill[];
  /** 工具调用的真实起止时间（毫秒时间戳），用于步骤行的用时；快照恢复的卡片没有。 */
  startedAt?: number;
  endedAt?: number;
  /** 上下文压缩分隔条（system 消息）：压缩前的 token 估算。 */
  compaction?: { tokensBefore: number };
  /** 工具卡：这次调用可能已经花钱（内核快照按审批闸口径标注，见 services/agentPaidToolCalls）。 */
  spend?: boolean;
  /** 助手消息的 token 用量（来自内核快照，provider 报了才有）。 */
  usage?: { input: number; output: number; reasoning?: number };
}
