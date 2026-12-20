import { create } from 'zustand';
import type { ApprovalMode } from '../services/agentToolPolicy';

/**
 * 这段对话里「不用再问」的授权（会话授权 + 付费授权）的只读投影：IrisAgentPanel 授权时写进来、换对话时清掉，
 * 设置里的「已保存的允许」读它，撤销时调用面板注册的动作（面板删掉自己 sessionGrantsRef 里的那一条 / 收回付费授权）。
 * 权威仍是面板内存里的那份；这里不落盘（会话授权本来就只管这段对话）。
 */
export interface AgentSessionGrant {
  key: string;
  label: string;
  projectId: string;
  sessionId: string;
  grantedAt: number;
}

export interface AgentMandateGrant {
  projectId: string;
  sessionId: string;
  maxTasks: number;
  usedTasks: number;
  grantedAt: number;
}

export interface AgentApprovalGrantHandlers {
  revokeSessionGrant: (key: string) => void;
  revokeMandate: () => void;
  /** 把这段对话的权限模式改回「询问」（2026-12-20）。 */
  resetSessionMode?: () => void;
}

interface AgentApprovalGrantsState {
  sessionTitle: string;
  sessionGrants: AgentSessionGrant[];
  mandate: AgentMandateGrant | null;
  /** 这段对话现在的权限模式（面板写进来；没有打开的对话时为 null）。 */
  sessionMode: ApprovalMode | null;
  handlers: AgentApprovalGrantHandlers | null;
  setSessionMode: (mode: ApprovalMode | null) => void;
  resetSessionMode: () => void;
  addSessionGrant: (grant: AgentSessionGrant) => void;
  setMandate: (mandate: AgentMandateGrant | null) => void;
  setSessionTitle: (title: string) => void;
  clearSession: () => void;
  register: (handlers: AgentApprovalGrantHandlers) => () => void;
  revokeSessionGrant: (key: string) => void;
  revokeMandate: () => void;
}

export const useAgentApprovalGrantsStore = create<AgentApprovalGrantsState>((set, get) => ({
  sessionTitle: '',
  sessionGrants: [],
  mandate: null,
  sessionMode: null,
  handlers: null,
  setSessionMode: sessionMode => set(state => (state.sessionMode === sessionMode ? state : { sessionMode })),
  resetSessionMode: () => {
    get().handlers?.resetSessionMode?.();
    set({ sessionMode: 'always-ask' });
  },
  addSessionGrant: grant => set(state => ({ sessionGrants: [...state.sessionGrants.filter(item => item.key !== grant.key), grant] })),
  setMandate: mandate => set({ mandate }),
  setSessionTitle: sessionTitle => set(state => (state.sessionTitle === sessionTitle ? state : { sessionTitle })),
  clearSession: () => set(state => (state.sessionGrants.length || state.mandate ? { sessionGrants: [], mandate: null } : state)),
  register: handlers => {
    set({ handlers });
    return () => { if (get().handlers === handlers) set({ handlers: null }); };
  },
  revokeSessionGrant: key => {
    get().handlers?.revokeSessionGrant(key);
    set(state => ({ sessionGrants: state.sessionGrants.filter(item => item.key !== key) }));
  },
  revokeMandate: () => {
    get().handlers?.revokeMandate();
    set({ mandate: null });
  },
}));
