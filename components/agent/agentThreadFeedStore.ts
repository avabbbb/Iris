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

export const useAgentThreadFeedStore = create<AgentThreadFeedState>((set, get) => ({
  projectId: null,
  sessionId: '',
  subagents: [],
  queue: [],
  handlers: {},
  publish: input => set(input),
  register: handlers => {
    set({ handlers });
    return () => { if (get().handlers === handlers) set({ handlers: {} }); };
  },
  clear: projectId => set(state => (state.projectId === projectId ? { projectId: null, sessionId: '', subagents: [], queue: [] } : state)),
}));
