import { create } from 'zustand';

/**
 * 项目侧栏的「会话目录」：IrisAgentPanel 把它已经读到的会话列表（kernel.listSessions()）与当前会话投影到这里，
 * 侧栏只读、只经面板注册的动作去「新对话 / 打开会话」。不存消息、不落盘，会话的唯一权威仍是
 * services/browserAgentKernel.ts 的 iris.agent.sessions.<projectId>（不是第二个聊天数据库）。
 *
 * 未读：某会话 updatedAt 晚于用户最后一次在对话里看到它的时间。只在内存里——刷新后第一次看到的会话都算已读。
 */
export interface AgentSessionDirectoryItem {
  id: string;
  title: string;
  updatedAt: string;
}

export interface AgentSessionDirectoryHandlers {
  open: (sessionId: string) => void | Promise<void>;
  create: () => void | Promise<void>;
}

interface AgentSessionDirectoryState {
  projectId: string | null;
  sessions: AgentSessionDirectoryItem[];
  activeId: string;
  busy: boolean;
  seenAt: Record<string, string>;
  handlers: AgentSessionDirectoryHandlers | null;
  publish: (input: { projectId: string; sessions: AgentSessionDirectoryItem[]; activeId: string; busy: boolean }) => void;
  markSeen: (sessionId: string, updatedAt: string) => void;
  register: (handlers: AgentSessionDirectoryHandlers) => () => void;
  clear: (projectId: string) => void;
}

export const useAgentSessionDirectoryStore = create<AgentSessionDirectoryState>((set, get) => ({
  projectId: null,
  sessions: [],
  activeId: '',
  busy: false,
  seenAt: {},
  handlers: null,
  publish: ({ projectId, sessions, activeId, busy }) => set(state => {
    // 第一次看到的会话按「已读」入账；之后它再更新（Agent 回复了）而用户没在看，就是未读。
    let seenAt = state.seenAt;
    sessions.forEach(session => {
      if (seenAt[session.id] === undefined) seenAt = { ...seenAt, [session.id]: session.updatedAt };
    });
    return { projectId, sessions: sessions.map(session => ({ ...session, title: cleanAgentSessionTitle(session.title) })), activeId, busy, seenAt };
  }),
  markSeen: (sessionId, updatedAt) => set(state => (state.seenAt[sessionId] && state.seenAt[sessionId] >= updatedAt ? state : { seenAt: { ...state.seenAt, [sessionId]: updatedAt } })),
  register: handlers => {
    set({ handlers });
    return () => { if (get().handlers === handlers) set({ handlers: null }); };
  },
  clear: projectId => set(state => (state.projectId === projectId ? { projectId: null, sessions: [], activeId: '', busy: false } : state)),
}));

/** 旧版本存下的标题可能以只给模型看的 <iris_turn_context> 开头（且被截断、没有闭合）：这种标题当作没有标题。 */
export function cleanAgentSessionTitle(title: string): string {
  const stripped = (title || '').replace(/<iris_turn_context>[\s\S]*?(<\/iris_turn_context>|$)/g, '').trim();
  return stripped;
}

export function isAgentSessionUnread(session: AgentSessionDirectoryItem, seenAt: Record<string, string>): boolean {
  const seen = seenAt[session.id];
  return seen !== undefined && session.updatedAt > seen;
}

/** 并行会话用同一只奶蛙区分：按会话 id 稳定地取一个 --isl-* 色作为头像外环。 */
export const AGENT_SESSION_RING_TOKENS = ['--isl-mint', '--isl-sun', '--isl-coral', '--isl-mint-deep', '--isl-ink-soft'] as const;

export function agentSessionRingToken(sessionId: string): (typeof AGENT_SESSION_RING_TOKENS)[number] {
  let hash = 0;
  for (let index = 0; index < sessionId.length; index += 1) hash = (hash * 31 + sessionId.charCodeAt(index)) >>> 0;
  return AGENT_SESSION_RING_TOKENS[hash % AGENT_SESSION_RING_TOKENS.length];
}
