import { create } from 'zustand';
import type { SubagentCardModel } from './agentTurnReceipts';

/**
 * Agent 抽屉「任务」标签读的会话投影（2026-12-20，Raycast taste 余项）：IrisAgentPanel 把这个会话的子 Agent 卡（含刷新后还在的回执）
 * 和排队的输入投影到这里，并注册「停止这一轮 / 删掉一条排队」两个动作。不存消息、不落盘；权威仍在面板与内核里。
 */
export interface AgentThreadQueueItem {
  id: string;
  kind: string;
  text: string;
}

export interface AgentThreadFeedHandlers {
  stopMain?: () => void;
  removeQueued?: (id: string) => void;
}

interface AgentThreadFeedState {
  projectId: string | null;
  sessionId: string;
  subagents: SubagentCardModel[];
  queue: AgentThreadQueueItem[];
  handlers: AgentThreadFeedHandlers;
  publish: (input: { projectId: string; sessionId: string; subagents: SubagentCardModel[]; queue: AgentThreadQueueItem[] }) => void;
  register: (handlers: AgentThreadFeedHandlers) => () => void;
  clear: (projectId: string) => void;
}

/**
 * 同一份内容再投影一次不写 store（2026-12-22 线上 React #185）：面板每次渲染都可能算出新数组（引用变、内容没变），
 * 抽屉订阅整个 store、又包着面板——引用一变就互相触发，最后「Maximum update depth exceeded」。这里按内容比，不按引用比。
 */
export function sameThreadFeed(
  state: Pick<AgentThreadFeedState, 'projectId' | 'sessionId' | 'subagents' | 'queue'>,
  input: { projectId: string; sessionId: string; subagents: SubagentCardModel[]; queue: AgentThreadQueueItem[] },
): boolean {
  if (state.projectId !== input.projectId || state.sessionId !== input.sessionId) return false;
  if (state.subagents !== input.subagents && JSON.stringify(state.subagents) !== JSON.stringify(input.subagents)) return false;
  if (state.queue !== input.queue && JSON.stringify(state.queue) !== JSON.stringify(input.queue)) return false;
  return true;
}

export const useAgentThreadFeedStore = create<AgentThreadFeedState>((set, get) => ({
  projectId: null,
  sessionId: '',
  subagents: [],
  queue: [],
  handlers: {},
  publish: input => { if (!sameThreadFeed(get(), input)) set(input); },
  register: handlers => {
    set({ handlers });
    return () => { if (get().handlers === handlers) set({ handlers: {} }); };
  },
  clear: projectId => set(state => (state.projectId === projectId ? { projectId: null, sessionId: '', subagents: [], queue: [] } : state)),
}));
