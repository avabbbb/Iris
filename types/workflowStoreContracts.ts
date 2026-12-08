/**
 * 跨层共享的纯类型契约（供 stores/ 与 components/workflow/ 共用，保持 stores/ 不反向依赖 components/）。
 */

/** 点选主体的提示：点 / 框都是相对原图的 0-1 坐标；label 1 = 包含，0 = 排除。 */
export interface WorkflowReferenceRegionPick {
  points: Array<{ x: number; y: number; label: 0 | 1 }>;
  box?: { x: number; y: number; w: number; h: number };
  /** 采用的候选蒙版序号（模型通常给 3 个）。 */
  candidate?: number;
  /** 产生蒙版的引擎标识，如 `slimsam-77-uniform`。 */
  engine?: string;
}

export interface WorkflowReferenceRegion {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 与框同尺寸的 RGBA PNG：alpha=255 为主体、alpha=0 为排除（执行层按 alpha 做 destination-in）。 */
  mask?: { storageKey?: string; href?: string };
  /** 点选主体的提示（弹层重开时恢复点位用）；不参与身份键。 */
  pick?: WorkflowReferenceRegionPick;
}

export type AgentTraceStepStatus = 'running' | 'success' | 'error' | 'denied' | 'waiting';
export type AgentTraceStepKind = 'tool' | 'skill' | 'memory';

export interface AgentTraceStep {
  /** 显示消息 id（实时 tool-<callId>，快照里是 entry id）。 */
  id: string;
  /** 工具调用 id：点击行时 Drawer 据此定位工具卡。 */
  toolCallId?: string;
  /** 快照里的持久 entry id（实时卡没有）。 */
  entryId?: string;
  kind: AgentTraceStepKind;
  toolName: string;
  label: string;
  /** 目标：素材名、文件名、Skill id 或记忆查询。 */
  target?: string;
  status: AgentTraceStepStatus;
  startedAt?: number;
  endedAt?: number;
  /** 已结束的耗时（毫秒）；运行中的由卡片按 startedAt 走表。 */
  ms?: number;
  /** 结果里的冲突（REVISION_CONFLICT / LEASE_TARGET_CHANGED）。 */
  conflict?: boolean;
  error?: string;
}

export interface AgentTraceThinking {
  /** 本轮出现过思考（provider 给了 reasoning）。 */
  present: boolean;
  /** 正在思考（最后一段思考还没结束）。 */
  active: boolean;
  /** 正在思考那一段的开始时间（卡片走表）。 */
  startedAt?: number;
  /** 已结束各段思考的用时合计。 */
  ms: number;
  /** reasoning 的最后一句；provider 没给 reasoning 时为空，只显示计时。 */
  summary: string;
  /** 含最新思考的那条助手消息：点击思考行时定位。 */
  messageId?: string;
}

export interface AgentTraceSkill { id: string; label: string; toolCallId?: string }
export interface AgentTraceMemory { count: number; titles: string[]; toolCallId?: string }

export interface AgentTraceContextItem { kind: 'node' | 'asset'; id?: string; label: string }
export interface AgentTraceArtifact { nodeId: string; label: string; type?: string; toolCallId?: string }
export interface AgentTraceBudget {
  /** provider 报的 token（没报为 undefined，不估算）。 */
  tokens?: { input: number; output: number; reasoning?: number };
  /** 本轮成功发起的付费生成次数（session-budget 的 paidUnits）。 */
  paidRuns: number;
}

export interface AgentSessionTrace {
  /** 本轮实际发给模型的素材（turn_context 的来源）。 */
  context: AgentTraceContextItem[];
  budget: AgentTraceBudget;
  /** 本轮写入 / 生成的画布节点（还在画布上的）。 */
  artifacts: AgentTraceArtifact[];
  thinking: AgentTraceThinking;
  steps: AgentTraceStep[];
  skills: AgentTraceSkill[];
  memory: AgentTraceMemory;
  conflicts: number;
  /** 本轮最后一条有正文的助手消息（持久 entry id 优先）：点击摘录时定位。 */
  replyId?: string;
  /** 本轮开始的时间（第一条有时间戳的消息），用于「运行中」总计时。 */
  startedAt?: number;
}

export type AgentHarnessRuntime = 'browser' | 'tauri' | 'external';

export interface AgentHarnessIdentity {
  /** 内置 / Codex / Claude Code … */
  name: string;
  model?: string;
  /** 思考档位的显示文字；不思考时为空。 */
  thinking?: string;
  runtime: AgentHarnessRuntime;
  /** 运行环境徽标文字。 */
  env: string;
  /** 沙箱 / 租约范围（workspace-lease 等），可选。 */
  scope?: string;
  /** 悬停时显示的完整信息。 */
  title: string;
}

export interface AgentSessionApproval {
  /** 面板确认队列里这一项的 id：卡片批准 / 拒绝时据此对上，过期的点击无效。 */
  id: string;
  /** 一句人话（同 Drawer 确认卡的标题）。 */
  title: string;
  /** 工具名（人话）。 */
  tool?: string;
  /** 为什么要问：可能产生费用 / 删除内容 / 修改画布。 */
  reason?: string;
  /** 费用（只有付费生成才有）。 */
  cost?: string;
  /** 批准键上的字：「生成 · 约 ¥0.12」/「生成 · 费用未知」（与对话确认卡主按钮同一份估算）；不是生成就没有。 */
  primaryLabel?: string;
  /** 预算门挡住（有节点不可生成 / 超出授权）：卡片不给「批准」，只能在 Drawer 里看明细。 */
  blocked?: boolean;
  /** 生成计划卡（三选一）：卡片上「批准」= 创建并自动生成。 */
  plan?: boolean;
  /** 排队中的其它确认数。 */
  queued?: number;
  /** Agent 在用表单提问（iris_ask）：卡片不代答，只给「去回答」。 */
  ask?: boolean;
  /** 这次确认落在哪个画布节点上（命令参数里的 nodeId / nodeIds 第一个，且还在画布上）：奶蛙停在这个节点上等你。 */
  targetNodeId?: string;
}

export interface WorkflowClipPayload<TNode = unknown, TConnection = unknown> {
  sourceProjectId: string;
  nodes: TNode[];
  connections: TConnection[];
  copiedAt: number;
}
