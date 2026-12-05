// 奶蛙在画布上的「在场」（Phase 0 动画系统，DESIGN.md §16.5）：每个 Agent 站在它正在处理的节点上沿。
// 这里只存显示用的位置与状态（不落盘）；谁来驱动：新手教程的脚本回放、或真实会话把自己的写入目标报上来。
// 不模拟光标、不编造进度：progress 只在调用方真的知道进度时才给。
import { create } from 'zustand';
import type { NaiwaCharacter, NaiwaState, NaiwaTint } from '../types/naiwa';

export type NaiwaPresenceTarget = { nodeId: string } | { x: number; y: number };

/** 「<名字> 等你确认」卡（TapNow 式，挂在等待的节点上）：一句要确认什么 + 先不 / 改一下 / 确认。 */
export interface NaiwaPresenceApproval {
  /** 要确认的事（一句人话，同 Drawer 确认卡的标题）。 */
  title: string;
  /** 第二行：费用、原因（可选）。 */
  detail?: string;
  /** 主按钮文字（缺省「确认」；付费生成写「确认 · 预估 …」）。 */
  confirmLabel?: string;
  /** 主按钮不能点（缺省可点）。 */
  confirmDisabled?: boolean;
  /** 主按钮不是「批准」而是「去看看」（预算门挡住时）：中性底色，不用薄荷。 */
  confirmTone?: 'accent' | 'neutral';
  /** Agent 在提问（不是审批）：标题写「在问你」，主按钮「去回答」。 */
  ask?: boolean;
}

/** 确认卡上的三个按钮。 */
export type NaiwaApprovalAction = 'decline' | 'revise' | 'confirm';
/** 谁在等确认，谁注册处理函数（画布会话桥、新手教程…）；返回 false = 没处理（过期的确认）。 */
export type NaiwaApprovalHandler = (action: NaiwaApprovalAction) => boolean | void;

export interface NaiwaPresenceAgent {
  id: string;
  /** 只在这张画布（WorkflowProject id）上显示；缺省 = 任何画布。 */
  canvasId?: string;
  name: string;
  tint: NaiwaTint;
  /** 奶家人角色（缺省按 tint 取：mint 奶蛙、sky 奶蛋 …）。 */
  character?: NaiwaCharacter;
  state: NaiwaState;
  target: NaiwaPresenceTarget;
  /** 身体旁的一行字（缺省按状态给「奶蛙正在处理…」之类）。 */
  caption?: string;
  /** 目标是一组节点时在框四角画身份色角标（TapNow 式分组框）。 */
  bracket?: boolean;
  /** 0–1，确定进度时给。 */
  progress?: number;
  /** 移动到新目标后回到的状态（缺省 working）。 */
  arriveAs?: NaiwaState;
  /** 上一个目标（moveTo 时记下，用来画飞行的虚线轨迹）。 */
  from?: NaiwaPresenceTarget;
  /** 头顶思考气泡：一句（≤12 字为宜）；给数组时每 3s 换一句。只在 thinking / working 时显示。 */
  thought?: string | string[];
  /** 领队（主 Agent）：戴王冠；把活交给家人时从它身上拉一条白色点线到接手的家人。 */
  leader?: boolean;
  /** 刚从谁手里接过活（agent id）：画一条从那位身上到自己身上的白色点线，NAIWA_HANDOFF_MS 后消失。 */
  handoffFrom?: string;
  /** 在等你（approval / asking）时节点上挂的确认卡；按钮调 approvalHandlers[id]。 */
  approval?: NaiwaPresenceApproval;
  /** 子 Agent 属于哪位领队（领队 id，多 Agent 派活，2026-12-05 v2）：收回时按它找家人；飞行 / 离场时不出字、不画轨迹。不画任何连线。 */
  familyOf?: string;
  /** 从领队脚边生出来（scale .6→1 + 淡入 160ms），而不是从节点后升起。 */
  spawned?: boolean;
  /** 正在回到领队身上、马上离场：缩回 .6 + 淡出 120ms。 */
  leaving?: boolean;
  /** 悬停 / 聚焦奶蛙时的会话迷你卡（TapNow 逐帧 2026-12-05）：会话标题 + 最近一句；点「打开」调 openHandlers[id]。 */
  peek?: NaiwaPresencePeek;
}

export interface NaiwaPresencePeek { title: string; line?: string }

interface NaiwaPresenceStore {
  agents: Record<string, NaiwaPresenceAgent>;
  upsert: (agent: NaiwaPresenceAgent) => void;
  /** 飞到新目标：先进 moving，身体按 --naiwa-flight 弹簧平移 520ms（蓄力 → 冲过头 → 回稳）并留一条淡出的虚线轨迹，到达后变 arriveAs（精灵先落地压扁一下）。 */
  moveTo: (id: string, target: NaiwaPresenceTarget, arriveAs?: NaiwaState) => void;
  patch: (id: string, patch: Partial<Omit<NaiwaPresenceAgent, 'id'>>) => void;
  /** 交接：from（通常是领队奶蛙）把活交给 to；to 记下 handoffFrom，画布上出现一条从 from 到 to 的白色点线，一会儿消失。 */
  handoff: (fromId: string, toId: string) => void;
  remove: (id: string) => void;
  clear: (canvasId?: string) => void;
  /** 确认卡按钮的处理函数登记处（按 Agent id）：卡片只调这里，不认识背后是哪条审批流。 */
  approvalHandlers: Record<string, NaiwaApprovalHandler>;
  /** 登记一个 Agent 的确认处理函数；返回注销函数（只注销自己登记的那一个）。 */
  registerApproval: (id: string, handler: NaiwaApprovalHandler) => () => void;
  /** 迷你卡「打开」的处理函数（按 Agent id），与 approvalHandlers 同一种登记方式。 */
  openHandlers: Record<string, () => void>;
  registerOpen: (id: string, handler: () => void) => () => void;
  /** 迷你卡「停止」的处理函数（TapNow 卡上第二个图标 ◉）：只停这一位的这一轮；没登记就不画停止。 */
  stopHandlers: Record<string, () => void>;
  registerStop: (id: string, handler: () => void) => () => void;
}

/** 与 styles/naiwa.css 的 --naiwa-flight-ms、moving 精灵条、craft --craft-d-4 一致。 */
export const NAIWA_MOVE_MS = 520;
const moveTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** 交接点线停留多久（点线沿线流动一遍再淡出）。 */
export const NAIWA_HANDOFF_MS = 1600;
const handoffTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const useNaiwaPresenceStore = create<NaiwaPresenceStore>((set, get) => ({
  agents: {},
  upsert: agent => set(state => ({ agents: { ...state.agents, [agent.id]: { ...state.agents[agent.id], ...agent } } })),
  moveTo: (id, target, arriveAs) => {
    const current = get().agents[id];
    if (!current) return;
    const next = arriveAs || current.arriveAs || 'working';
    clearTimeout(moveTimers.get(id));
    set(state => ({ agents: { ...state.agents, [id]: { ...current, from: current.target, target, state: 'moving', arriveAs: next } } }));
    moveTimers.set(id, setTimeout(() => {
      moveTimers.delete(id);
      const live = get().agents[id];
      if (live && live.state === 'moving') set(state => ({ agents: { ...state.agents, [id]: { ...live, state: next } } }));
    }, NAIWA_MOVE_MS));
  },
  handoff: (fromId, toId) => {
    if (!get().agents[fromId] || !get().agents[toId]) return;
    clearTimeout(handoffTimers.get(toId));
    set(state => ({ agents: { ...state.agents, [toId]: { ...state.agents[toId], handoffFrom: fromId } } }));
    handoffTimers.set(toId, setTimeout(() => {
      handoffTimers.delete(toId);
      const live = get().agents[toId];
      if (live && live.handoffFrom === fromId) set(state => ({ agents: { ...state.agents, [toId]: { ...live, handoffFrom: undefined } } }));
    }, NAIWA_HANDOFF_MS));
  },
  patch: (id, patch) => set(state => (state.agents[id] ? { agents: { ...state.agents, [id]: { ...state.agents[id], ...patch } } } : state)),
  remove: id => set(state => {
    if (!state.agents[id]) return state;
    clearTimeout(moveTimers.get(id));
    const { [id]: _removed, ...rest } = state.agents;
    return { agents: rest };
  }),
  clear: canvasId => set(state => ({
    agents: canvasId ? Object.fromEntries(Object.entries(state.agents).filter(([, agent]) => agent.canvasId && agent.canvasId !== canvasId)) : {},
  })),
  openHandlers: {},
  registerOpen: (id, handler) => {
    set(state => ({ openHandlers: { ...state.openHandlers, [id]: handler } }));
    return () => set(state => {
      if (state.openHandlers[id] !== handler) return state;
      const { [id]: _gone, ...rest } = state.openHandlers;
      return { openHandlers: rest };
    });
  },
  stopHandlers: {},
  registerStop: (id, handler) => {
    set(state => ({ stopHandlers: { ...state.stopHandlers, [id]: handler } }));
    return () => set(state => {
      if (state.stopHandlers[id] !== handler) return state;
      const { [id]: _gone, ...rest } = state.stopHandlers;
      return { stopHandlers: rest };
    });
  },
  approvalHandlers: {},
  registerApproval: (id, handler) => {
    set(state => ({ approvalHandlers: { ...state.approvalHandlers, [id]: handler } }));
    return () => set(state => {
      if (state.approvalHandlers[id] !== handler) return state;
      const { [id]: _gone, ...rest } = state.approvalHandlers;
      return { approvalHandlers: rest };
    });
  },
}));

/** 确认卡按钮 → 登记的处理函数。没有登记（或处理函数说没处理）返回 false。 */
export function runNaiwaApproval(id: string, action: NaiwaApprovalAction): boolean {
  const handler = useNaiwaPresenceStore.getState().approvalHandlers[id];
  if (!handler) return false;
  return handler(action) !== false;
}
