import { create } from 'zustand';
import type { AgentHarnessIdentity, AgentSessionApproval, AgentSessionTrace } from '../types/workflowStoreContracts';

/**
 * 画布会话卡 ↔ 对话面板（IrisAgentPanel）之间的收件箱与实时投影，只在内存里。
 * 运行时与会话只有面板那一份：卡片把「发送 / 打开」请求放进 requests，面板取走后用自己的内核执行；
 * 面板把绑定会话的实时状态（进度、前几行）写进 live，卡片只读。持久的只有节点上的 sessionId 与摘录。
 */
export interface CanvasAgentReference {
  kind: 'node' | 'asset';
  id: string;
  label: string;
}

export type CanvasAgentRequest =
  | { id: string; kind: 'send'; projectId: string; cardNodeId: string; text: string; references: CanvasAgentReference[] }
  | { id: string; kind: 'open'; projectId: string; cardNodeId: string };

export type CanvasAgentLivePhase = 'queued' | 'running' | 'done' | 'error';

export interface CanvasAgentLive {
  /** 卡片所在的画布（WorkflowProject id）。卡片 id 只在一张画布里唯一：读的一方按它只看当前画布（缺省 = 旧写入，按节点是否在这张画布上判断）。 */
  projectId?: string;
  phase: CanvasAgentLivePhase;
  /** 流式回复的前几行（纯文本）。 */
  preview: string;
  /** 正在进行的工具（只显示名字，不单独成卡）。 */
  tool?: string;
  /** 正在进行的工具在处理哪些节点（只来自真实工具参数 nodeId / nodeIds）：节点标题旁写「奶蛙 N 号 · 生成中」。 */
  targetNodeIds?: string[];
  /** 这一轮的问题（发出后立即显示，不等持久化）。 */
  prompt?: string;
  error?: string;
  /** 错误的类别：没有模型 / 外部 Agent / 其他。卡片据此给出下一步。 */
  errorKind?: 'no-model' | 'external' | 'failed';
  /** 运行轨迹：从面板的显示消息归约（agentSessionTrace），只在内存里。 */
  trace?: AgentSessionTrace;
  /** 这一轮正在等用户批准：卡片上直接给批准 / 拒绝。 */
  approval?: AgentSessionApproval;
  /** 本页里完成的这一轮的标识（entryId 或完成时间）：与 seen 比较得出「未读」。 */
  completedKey?: string;
  /** 这一轮在画布后台运行时里跑（canvasSessionRunners）：面板忙时卡片的请求不再排在面板后面。 */
  background?: boolean;
  /** 用户在卡片上停止了这一轮。 */
  stopped?: boolean;
  updatedAt: number;
}

/**
 * 主面板（对话里那一轮）的运行状态（2026-12-08，差距报告 A3 / P1）：和会话卡的 live 放在同一个仓库，
 * 读的一方（components/agent/agentRuns.ts）把两者合成一份 AgentRun 列表，任务条 / 团队 / 在场都读它。
 */
export interface CanvasAgentMainRun {
  projectId?: string;
  phase: 'running' | 'approval' | 'asking';
  /** 正在进行的工具（显示名）。 */
  tool?: string;
  /** 这一轮的问题（用户最后一条消息的开头）。 */
  prompt?: string;
  /** 工具正在处理的节点（只来自真实工具参数）。 */
  targetNodeIds?: string[];
  startedAt?: number;
}

/**
 * 主面板派出去的子 Agent（iris_delegate_subagent 的真 worker，2026-12-08，差距报告 A2 · P2）：
 * 和会话卡、主面板同一个仓库，agentRunsFrom 合成任务条的一行。只在内存里，做完 / 出错一段时间后由派发方清掉。
 * 2026-12-20（Raycast taste P1-2）：父对话里每个子 Agent 一张一行卡片（AgentSubagentCard）——记下父会话、起止时间与走过的步骤，
 * 可以单独停止（registerSubRunStop / stopSubRun，只停这一个子 Agent）。
 */
export interface CanvasAgentSubRun {
  projectId?: string;
  /** 派出它的主面板会话（父对话只显示自己派出的子 Agent）。旧写入没有。 */
  parentSessionId?: string;
  /** 角色（总管给的名字，如「分镜」）。 */
  role: string;
  /** 这件事（总管给的意图）。 */
  intent: string;
  phase: 'running' | 'waiting' | 'done' | 'error' | 'stopped';
  tool?: string;
  targetNodeIds?: string[];
  /** 结束时的一句结论 / 出错原因。 */
  summary?: string;
  /** 第一次报进度的时间（毫秒）：卡片上的用时。 */
  startedAt?: number;
  /** 做完 / 出错 / 停止的时间（毫秒）。 */
  endedAt?: number;
  /** 走过的步骤（工具换了 / 说了新的一句就记一行，最多留最近 12 步）：卡片展开时列出来。 */
  steps?: CanvasAgentSubRunStep[];
  updatedAt: number;
}

export interface CanvasAgentSubRunStep {
  /** 工具的人话名（「写备注」「思考」）。 */
  label: string;
  /** 子 Agent 这一步说的一句话（模型原话，截断）。 */
  say?: string;
  at: number;
}

/** setSubRun 的输入：起止时间与步骤由仓库自己记，say 只进步骤。 */
export type CanvasAgentSubRunUpdate = Omit<CanvasAgentSubRun, 'updatedAt' | 'startedAt' | 'endedAt' | 'steps'> & { say?: string; startedAt?: number };

const SUB_RUN_STEP_LIMIT = 12;
const isTerminalSubPhase = (phase: CanvasAgentSubRun['phase']) => phase === 'done' || phase === 'error' || phase === 'stopped';

function mergeSubRun(prev: CanvasAgentSubRun | undefined, run: CanvasAgentSubRunUpdate, now: number): CanvasAgentSubRun {
  const { say, startedAt, ...rest } = run;
  const steps = [...(prev?.steps || [])];
  const last = steps[steps.length - 1];
  if (!isTerminalSubPhase(run.phase) && run.tool && (!last || last.label !== run.tool || (say && say !== last.say))) {
    steps.push({ label: run.tool, ...(say ? { say } : {}), at: now });
  }
  return {
    ...rest,
    startedAt: startedAt ?? prev?.startedAt ?? now,
    ...(isTerminalSubPhase(run.phase) ? { endedAt: prev?.endedAt && isTerminalSubPhase(prev.phase) ? prev.endedAt : now } : {}),
    ...(steps.length ? { steps: steps.slice(-SUB_RUN_STEP_LIMIT) } : {}),
    updatedAt: now,
  };
}

/** 卡片「批准 / 拒绝」交给面板：面板注册处理函数，按确认 id 对上当前确认后走 Drawer 同一入口。 */
export type CanvasAgentApprovalHandler = (input: { cardNodeId: string; approvalId: string; approved: boolean }) => boolean;
/** 卡片「停止」交给面板：后台运行的卡片取消它自己的运行时，面板主运行时那一轮走面板的停止。 */
export type CanvasAgentStopHandler = (cardNodeId: string) => boolean;

interface CanvasAgentState {
  requests: CanvasAgentRequest[];
  live: Record<string, CanvasAgentLive>;
  /** 主面板这一轮；空闲时为 null。 */
  mainRun: CanvasAgentMainRun | null;
  setMainRun: (run: CanvasAgentMainRun | null) => void;
  /** 子 Agent（按 subagentId）。 */
  subRuns: Record<string, CanvasAgentSubRun>;
  setSubRun: (subagentId: string, run: CanvasAgentSubRunUpdate | null) => void;
  push: (request: CanvasAgentRequest) => void;
  take: (id: string) => CanvasAgentRequest | null;
  setLive: (cardNodeId: string, live: Omit<CanvasAgentLive, 'updatedAt'> | null) => void;
  /** 双击「问 Agent」/「与 Agent 讨论」刚建的卡片：挂载时把光标放进输入框一次。 */
  focusCardId: string | null;
  requestFocus: (cardNodeId: string | null) => void;
  /** 面板当前的运行环境身份（所有内置会话卡共用同一个面板运行时）。 */
  harness: AgentHarnessIdentity | null;
  setHarness: (harness: AgentHarnessIdentity | null) => void;
  /** 每张卡片在 Drawer 里看过的那一轮（completedKey）。只在内存里：刷新后旧的一轮都算已查看。 */
  seen: Record<string, string>;
  markSeen: (cardNodeId: string, key: string) => void;
  /** Drawer（对话页）当前是否可见：可见且正显示这个会话时，完成即已读。 */
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  approvalHandler: CanvasAgentApprovalHandler | null;
  setApprovalHandler: (handler: CanvasAgentApprovalHandler | null) => void;
  stopHandler: CanvasAgentStopHandler | null;
  setStopHandler: (handler: CanvasAgentStopHandler | null) => void;
}

export const useCanvasAgentStore = create<CanvasAgentState>((set, get) => ({
  requests: [],
  live: {},
  mainRun: null,
  setMainRun: run => set(state => (sameMainRun(state.mainRun, run) ? state : { mainRun: run })),
  subRuns: {},
  setSubRun: (subagentId, run) => set(state => {
    if (!run) {
      if (!state.subRuns[subagentId]) return state;
      const { [subagentId]: _removed, ...rest } = state.subRuns;
      return { subRuns: rest };
    }
    return { subRuns: { ...state.subRuns, [subagentId]: mergeSubRun(state.subRuns[subagentId], run, Date.now()) } };
  }),
  focusCardId: null,
  harness: null,
  seen: {},
  drawerOpen: false,
  approvalHandler: null,
  stopHandler: null,
  setStopHandler: handler => set({ stopHandler: handler }),
  setHarness: harness => set(state => (sameHarness(state.harness, harness) ? state : { harness })),
  markSeen: (cardNodeId, key) => set(state => (state.seen[cardNodeId] === key ? state : { seen: { ...state.seen, [cardNodeId]: key } })),
  setDrawerOpen: open => set(state => (state.drawerOpen === open ? state : { drawerOpen: open })),
  setApprovalHandler: handler => set({ approvalHandler: handler }),
  push: request => set(state => {
    // 同一张卡片同一时刻只留一个待发送请求（连点发送不会发两遍）。
    if (request.kind === 'send' && state.requests.some(item => item.kind === 'send' && item.cardNodeId === request.cardNodeId)) return state;
    return { requests: [...state.requests.filter(item => !(item.kind === 'open' && item.cardNodeId === request.cardNodeId && request.kind === 'open')), request] };
  }),
  take: id => {
    const request = get().requests.find(item => item.id === id) || null;
    if (request) set(state => ({ requests: state.requests.filter(item => item.id !== id) }));
    return request;
  },
  setLive: (cardNodeId, live) => set(state => {
    const next = { ...state.live };
    if (live) next[cardNodeId] = { ...live, updatedAt: Date.now() };
    else delete next[cardNodeId];
    return { live: next };
  }),
  requestFocus: cardNodeId => set({ focusCardId: cardNodeId }),
}));

function sameHarness(a: AgentHarnessIdentity | null, b: AgentHarnessIdentity | null) {
  return a === b || Boolean(a && b && a.title === b.title && a.env === b.env && a.name === b.name);
}

let requestSeq = 0;
export function canvasAgentRequestId(): string {
  requestSeq += 1;
  return 'cag-' + Date.now().toString(36) + '-' + requestSeq.toString(36);
}

/** 卡片「发送」：卡片先显示排队中，面板空闲后取走并在这个会话里发出。 */
export function pushCanvasAgentSend(input: { projectId: string; cardNodeId: string; text: string; references: CanvasAgentReference[] }) {
  const text = input.text.trim();
  if (!text) return false;
  const state = useCanvasAgentStore.getState();
  if (state.requests.some(item => item.kind === 'send' && item.cardNodeId === input.cardNodeId)) return false;
  const live = state.live[input.cardNodeId];
  if (live && (live.phase === 'queued' || live.phase === 'running')) return false;
  state.push({ id: canvasAgentRequestId(), kind: 'send', projectId: input.projectId, cardNodeId: input.cardNodeId, text, references: input.references });
  state.setLive(input.cardNodeId, { projectId: input.projectId, phase: 'queued', preview: '', prompt: text });
  return true;
}

/** 卡片「展开」：让面板切到这张卡片的会话（打开 Drawer 由调用方 requestWorkflowAgentDrawer 负责）。 */
export function pushCanvasAgentOpen(input: { projectId: string; cardNodeId: string }) {
  useCanvasAgentStore.getState().push({ id: canvasAgentRequestId(), kind: 'open', projectId: input.projectId, cardNodeId: input.cardNodeId });
}

/** 卡片上的「批准 / 拒绝」：交给面板的确认队列（与 Drawer 确认卡同一入口，不绕过预算门）。面板不在时返回 false。 */
export function decideCanvasAgentApproval(input: { cardNodeId: string; approvalId: string; approved: boolean }): boolean {
  const handler = useCanvasAgentStore.getState().approvalHandler;
  return handler ? handler(input) : false;
}

/** 卡片上的「停止」：只停这一张卡片的这一轮。面板不在时返回 false。 */
export function stopCanvasAgentRun(cardNodeId: string): boolean {
  const handler = useCanvasAgentStore.getState().stopHandler;
  return handler ? handler(cardNodeId) : false;
}

/**
 * 子 Agent 的停止入口（只在内存里，按 subagentId）：worker 开跑时登记自己的 abort，结束时撤掉。
 * 停止只 abort 这一个子 Agent 的信号，不碰同批的其它子 Agent，也不停主面板这一轮。
 */
const subRunStops = new Map<string, () => void>();

export function registerSubRunStop(subagentId: string, stop: () => void): () => void {
  subRunStops.set(subagentId, stop);
  return () => { if (subRunStops.get(subagentId) === stop) subRunStops.delete(subagentId); };
}

/** 这个子 Agent 现在能停吗（正在跑、且登记了停止入口）。 */
export function subRunStoppable(subagentId: string): boolean {
  const run = useCanvasAgentStore.getState().subRuns[subagentId];
  return Boolean(subRunStops.has(subagentId) && run && (run.phase === 'running' || run.phase === 'waiting'));
}

/** 卡片上的「停止」：只停这一个子 Agent。没有登记停止入口（已经结束 / 派发方不支持）时返回 false。 */
export function stopSubRun(subagentId: string): boolean {
  const stop = subRunStops.get(subagentId);
  if (!stop) return false;
  stop();
  return true;
}

/** 这一条实时投影属于这张画布吗：写了 projectId 就按它比；没写（旧写入）时退回「卡片节点在这张画布上」。 */
export function canvasLiveBelongsTo(live: CanvasAgentLive | undefined, projectId: string | null | undefined, cardOnCanvas?: boolean): live is CanvasAgentLive {
  if (!live) return false;
  if (!projectId) return true;
  if (live.projectId) return live.projectId === projectId;
  return cardOnCanvas !== false;
}

/** 只留当前画布的实时投影（团队图、侧栏、在场层都只看当前画布，不把别的画布上的 Agent 算进来）。 */
export function canvasLiveFor(live: Record<string, CanvasAgentLive>, projectId: string | null | undefined, cardIds?: ReadonlySet<string>): Record<string, CanvasAgentLive> {
  if (!projectId) return live;
  const out: Record<string, CanvasAgentLive> = {};
  for (const [cardId, entry] of Object.entries(live)) {
    if (canvasLiveBelongsTo(entry, projectId, cardIds ? cardIds.has(cardId) : undefined)) out[cardId] = entry;
  }
  return out;
}

function sameMainRun(a: CanvasAgentMainRun | null, b: CanvasAgentMainRun | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.projectId === b.projectId && a.phase === b.phase && a.tool === b.tool && a.prompt === b.prompt && a.startedAt === b.startedAt
    && (a.targetNodeIds || []).join('|') === (b.targetNodeIds || []).join('|');
}
