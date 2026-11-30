// 内置 Agent 的分层记忆存储（个人跨项目记忆 + 项目记忆），localforage 持久化。
// 支持完整的 Hark / OfferU 记忆治理闭环：
//   pending（候选待确认，不注入提示词）→ confirm（一键生效）→ remove（忘记）→ undoForget（可撤销恢复）。
import { create } from 'zustand';
import localforage from 'localforage';
import {
  addMemoryEntry,
  confirmMemoryEntry,
  PERSONAL_MEMORY_SCOPE,
  removeMemoryEntry,
  restoreMemoryEntry,
  type AddMemoryResult,
  type AgentMemoryAuthor,
  type AgentMemoryBackend,
  type AgentMemoryEntry,
  type AgentMemoryEvidence,
  type AgentMemoryScope,
  type AgentMemoryStatus,
  type MemoryCaller,
} from '../services/agentProjectMemory';

const memoryStore = localforage.createInstance({ name: 'iris', storeName: 'agent-memory' });
const memoryKey = (scopeId: string) => (scopeId === PERSONAL_MEMORY_SCOPE ? 'personal.global' : `project.${scopeId}`);

export interface MemoryChangeRecord {
  id: string;
  scopeId: string;
  action: 'add' | 'confirm' | 'forget' | 'restore';
  entry: AgentMemoryEntry;
  at: number;
}

interface AgentMemoryState {
  byProject: Record<string, AgentMemoryEntry[]>;
  /** 最近被忘记/变更的记录（供 UI 显示「撤销忘记」条，最多保留 20 条）。 */
  recentChanges: MemoryChangeRecord[];
  load: (scopeId: string) => Promise<AgentMemoryEntry[]>;
  loadPersonal: () => Promise<AgentMemoryEntry[]>;
  add: (scopeId: string, input: {
    text: string;
    tags?: string[];
    scope?: AgentMemoryScope;
    status?: AgentMemoryStatus;
    author?: AgentMemoryAuthor;
    evidence?: AgentMemoryEvidence;
  }, options?: { caller?: MemoryCaller }) => Promise<AddMemoryResult>;
  addPersonal: (input: {
    text: string;
    tags?: string[];
    status?: AgentMemoryStatus;
    author?: AgentMemoryAuthor;
    evidence?: AgentMemoryEvidence;
  }, options?: { caller?: MemoryCaller }) => Promise<AddMemoryResult>;
  confirm: (scopeId: string, id: string) => Promise<AgentMemoryEntry | null>;
  remove: (scopeId: string, id: string, options?: { caller?: MemoryCaller }) => Promise<AgentMemoryEntry | null>;
  undoForget: (changeId: string) => Promise<AgentMemoryEntry | null>;
  clear: (scopeId: string) => Promise<void>;
}

const loaded = new Set<string>();
const queues = new Map<string, Promise<unknown>>();
function serial<T>(scopeId: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(scopeId) || Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  queues.set(scopeId, next);
  return next;
}

function recordChange(
  changes: MemoryChangeRecord[],
  scopeId: string,
  action: MemoryChangeRecord['action'],
  entry: AgentMemoryEntry,
): MemoryChangeRecord[] {
  const item: MemoryChangeRecord = {
    id: `${action}_${entry.id}_${Date.now()}`,
    scopeId,
    action,
    entry,
    at: Date.now(),
  };
  return [item, ...changes].slice(0, 20);
}

export const useAgentMemoryStore = create<AgentMemoryState>((set, get) => ({
  byProject: {},
  recentChanges: [],

  load: async (scopeId) => {
    if (loaded.has(scopeId)) return get().byProject[scopeId] || [];
    const stored = await memoryStore.getItem<AgentMemoryEntry[]>(memoryKey(scopeId)).catch(() => null);
    const entries = Array.isArray(stored) ? stored : [];
    loaded.add(scopeId);
    set(state => ({ byProject: { ...state.byProject, [scopeId]: entries } }));
    return entries;
  },

  loadPersonal: () => get().load(PERSONAL_MEMORY_SCOPE),

  add: (scopeId, input, options) => serial(scopeId, async () => {
    const current = await get().load(scopeId);
    const scope = scopeId === PERSONAL_MEMORY_SCOPE ? 'personal' : (input.scope ?? 'project');
    const result = addMemoryEntry(current, { ...input, scope }, options);
    if (!result.ok) return result;
    set(state => ({
      byProject: { ...state.byProject, [scopeId]: result.entries },
      recentChanges: recordChange(state.recentChanges, scopeId, 'add', result.entry),
    }));
    await memoryStore.setItem(memoryKey(scopeId), result.entries);
    return result;
  }),

  addPersonal: (input, options) => get().add(PERSONAL_MEMORY_SCOPE, { ...input, scope: 'personal' }, options),

  confirm: (scopeId, id) => serial(scopeId, async () => {
    const current = await get().load(scopeId);
    const { entries, confirmed } = confirmMemoryEntry(current, id);
    if (!confirmed) return null;
    set(state => ({
      byProject: { ...state.byProject, [scopeId]: entries },
      recentChanges: recordChange(state.recentChanges, scopeId, 'confirm', confirmed),
    }));
    await memoryStore.setItem(memoryKey(scopeId), entries);
    return confirmed;
  }),

  remove: (scopeId, id, options) => serial(scopeId, async () => {
    const current = await get().load(scopeId);
    const { entries, removed } = removeMemoryEntry(current, id, options);
    set(state => ({
      byProject: { ...state.byProject, [scopeId]: entries },
      ...(removed ? { recentChanges: recordChange(state.recentChanges, scopeId, 'forget', removed) } : {}),
    }));
    await memoryStore.setItem(memoryKey(scopeId), entries);
    return removed;
  }),

  undoForget: (changeId) => {
    const target = get().recentChanges.find(item => item.id === changeId && item.action === 'forget');
    if (!target) return Promise.resolve(null);
    return serial(target.scopeId, async () => {
      const current = await get().load(target.scopeId);
      const entries = restoreMemoryEntry(current, target.entry);
      set(state => ({
        byProject: { ...state.byProject, [target.scopeId]: entries },
        recentChanges: recordChange(
          state.recentChanges.filter(item => item.id !== changeId),
          target.scopeId,
          'restore',
          target.entry,
        ),
      }));
      await memoryStore.setItem(memoryKey(target.scopeId), entries);
      return target.entry;
    });
  },

  clear: (scopeId) => serial(scopeId, async () => {
    set(state => ({ byProject: { ...state.byProject, [scopeId]: [] } }));
    await memoryStore.removeItem(memoryKey(scopeId));
  }),
}));

/** 测试用：重置内存缓存标记（不清空其他项目，除非显式 clear）。 */
export function resetAgentMemoryLoadedCache(): void {
  loaded.clear();
}

/** 内核用的分层记忆读写接口（与面板共用同一个 store）。 */
export const agentMemoryStoreBackend: AgentMemoryBackend = {
  list: projectId => useAgentMemoryStore.getState().load(projectId),
  add: (projectId, input, options) => useAgentMemoryStore.getState().add(projectId, input, options),
  remove: (projectId, id, options) => useAgentMemoryStore.getState().remove(projectId, id, options),
  listPersonal: () => useAgentMemoryStore.getState().loadPersonal(),
  addPersonal: (input, options) => useAgentMemoryStore.getState().addPersonal(input, options),
  removePersonal: (id, options) => useAgentMemoryStore.getState().remove(PERSONAL_MEMORY_SCOPE, id, options),
};
