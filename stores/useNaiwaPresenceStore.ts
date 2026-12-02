// 奶蛙在画布上的「在场」（Phase 0 动画系统，DESIGN.md §16.5）：每个 Agent 站在它正在处理的节点上沿。
// 这里只存显示用的位置与状态（不落盘）；谁来驱动：新手教程的脚本回放、或真实会话把自己的写入目标报上来。
// 不模拟光标、不编造进度：progress 只在调用方真的知道进度时才给。
import { create } from 'zustand';
import type { NaiwaState, NaiwaTint } from '../components/brand/naiwaAgentModel';

export type NaiwaPresenceTarget = { nodeId: string } | { x: number; y: number };

export interface NaiwaPresenceAgent {
  id: string;
  /** 只在这张画布（WorkflowProject id）上显示；缺省 = 任何画布。 */
  canvasId?: string;
  name: string;
  tint: NaiwaTint;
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
}

interface NaiwaPresenceStore {
  agents: Record<string, NaiwaPresenceAgent>;
  upsert: (agent: NaiwaPresenceAgent) => void;
  /** 走到新目标：先进 moving，身体平移（smooth 520ms），到达后变 arriveAs。 */
  moveTo: (id: string, target: NaiwaPresenceTarget, arriveAs?: NaiwaState) => void;
  patch: (id: string, patch: Partial<Omit<NaiwaPresenceAgent, 'id'>>) => void;
  remove: (id: string) => void;
  clear: (canvasId?: string) => void;
}

export const NAIWA_MOVE_MS = 520;
const moveTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const useNaiwaPresenceStore = create<NaiwaPresenceStore>((set, get) => ({
  agents: {},
  upsert: agent => set(state => ({ agents: { ...state.agents, [agent.id]: { ...state.agents[agent.id], ...agent } } })),
  moveTo: (id, target, arriveAs) => {
    const current = get().agents[id];
    if (!current) return;
    const next = arriveAs || current.arriveAs || 'working';
    clearTimeout(moveTimers.get(id));
    set(state => ({ agents: { ...state.agents, [id]: { ...current, target, state: 'moving', arriveAs: next } } }));
    moveTimers.set(id, setTimeout(() => {
      moveTimers.delete(id);
      const live = get().agents[id];
      if (live && live.state === 'moving') set(state => ({ agents: { ...state.agents, [id]: { ...live, state: next } } }));
    }, NAIWA_MOVE_MS));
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
}));
