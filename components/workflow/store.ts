import { nanoid } from 'nanoid';
import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import { INITIAL_WORKFLOW_VIEWPORT } from './constants';
import { pruneWorkflowMedia, setWorkflowMediaCanonicalProjects, setWorkflowMediaPruneGuard } from './media';
import { isWorkflowWriter, notifyWorkflowPersisted, startWorkflowWriterElection, whenWorkflowWriterDecided } from './writerLock';
import { migrateWorkflowPersistedState, migrateWorkflowProject, migrateWorkflowProjectsSafely, WORKFLOW_BACKUP_KEY, WORKFLOW_QUARANTINE_KEY, WORKFLOW_PERSISTENCE_VERSION } from './migrations';
import { workflowStorage } from './storage';
import type { WorkflowProject } from './types';
import { buildProjectCanvas, projectCanvases, promoteProjectHeads, rememberProjectCanvas } from './projectCanvases';

export const WORKFLOW_STORE_KEY = 'iris:workflow:projects';

export function createWorkflowProject(title = '未命名工作流'): WorkflowProject {
  const now = new Date().toISOString();
  return {
    id: nanoid(),
    title,
    nodes: [],
    connections: [],
    selectedNodeIds: [],
    viewport: { ...INITIAL_WORKFLOW_VIEWPORT },
    backgroundMode: 'dots',
    agentSessions: [],
    activeAgentSessionId: null,
    draftLog: [],
    draftChangeSets: [],
    draftRedoStack: [],
    draftVersion: 1,
    workflowMutationReceipts: [],
    createdAt: now,
    updatedAt: now,
  };
}

interface WorkflowStore {
  hydrated: boolean;
  projects: WorkflowProject[];
  activeProjectId: string | null;
  setHydrated: (hydrated: boolean) => void;
  createProject: (title?: string, seed?: Pick<WorkflowProject, 'nodes' | 'connections'>) => string;
  importProjects: (projects: WorkflowProject[]) => void;
  setActiveProject: (id: string | null) => void;
  renameProject: (id: string, title: string) => void;
  deleteProjects: (ids: string[]) => void;
  /** 在某张画布所在的项目里新建一张画布并切过去；返回新画布 id（找不到项目时返回 null）。 */
  createCanvas: (anchorId: string, title?: string) => string | null;
  /** 改画布名（第一张画布改 canvasTitle，项目名不变）。 */
  renameCanvas: (id: string, title: string) => void;
  /** 删除整个项目（它的全部画布）。 */
  deleteProjectGroup: (anchorId: string) => void;
  updateProject: (id: string, patch: Partial<Omit<WorkflowProject, 'id' | 'createdAt'>>) => void;
}

export type PersistedWorkflowState = Pick<WorkflowStore, 'projects' | 'activeProjectId'>;
export interface WorkflowPersistenceError {
  operation: 'read' | 'write' | 'remove';
  error: unknown;
}

type WorkflowPersistenceErrorListener = (error: WorkflowPersistenceError | null) => void;
type PendingPersistWrite = {
  name: string;
  value: StorageValue<PersistedWorkflowState>;
  waiters: Array<() => void>;
  /** 最近一次 setItem 的时间；用来判断卸载日志是否已被这次写入覆盖。 */
  queuedAt: number;
};

/**
 * 卸载日志（F4）：刷新/关闭标签页时，pagehide 里发起的 IndexedDB 写入会随文档销毁被浏览器中止，
 * 400ms 防抖窗口内的最后一次编辑就丢了。所以在 pagehide / 切后台时，同步把“还没确认落盘的最新快照”
 * 记进 localStorage；下次启动水合时优先用它，并走正常写入路径补写回 IndexedDB。
 * 任何一次比日志更晚排队的写入成功后即删除日志。localStorage 写不下（配额/隐私模式）就退回旧行为。
 */
export const WORKFLOW_UNLOAD_JOURNAL_KEY = 'iris:workflow:projects:unload-journal';
type UnloadJournal = { name: string; value: StorageValue<PersistedWorkflowState>; at: number };
/** 最新一份还没确认写进 IndexedDB 的快照（排队中、写入中或写入失败）。 */
let unsavedWrite: { name: string; value: StorageValue<PersistedWorkflowState> } | null = null;
/** 本标签页最近一次写进卸载日志的那份快照（同一对象写入成功即可删日志）。 */
let journaledValue: StorageValue<PersistedWorkflowState> | null = null;

function readUnloadJournal(name: string): UnloadJournal | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(WORKFLOW_UNLOAD_JOURNAL_KEY);
    if (!raw) return null;
    const journal = JSON.parse(raw) as UnloadJournal;
    return journal && journal.name === name && journal.value && typeof journal.at === 'number' ? journal : null;
  } catch {
    return null;
  }
}

function writeUnloadJournal() {
  if (!unsavedWrite || !isWorkflowWriter()) return;
  try {
    const journal: UnloadJournal = { name: unsavedWrite.name, value: unsavedWrite.value, at: Date.now() };
    localStorage.setItem(WORKFLOW_UNLOAD_JOURNAL_KEY, JSON.stringify(journal));
    journaledValue = unsavedWrite.value;
  } catch {
    // 配额不够或存储不可用：保持原有行为（只靠 IndexedDB）。
  }
}

function clearUnloadJournal(writtenQueuedAt?: number) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (writtenQueuedAt !== undefined) {
      const raw = localStorage.getItem(WORKFLOW_UNLOAD_JOURNAL_KEY);
      if (!raw) return;
      const journal = JSON.parse(raw) as Partial<UnloadJournal>;
      if (typeof journal.at === 'number' && journal.at > writtenQueuedAt) return;
    }
    localStorage.removeItem(WORKFLOW_UNLOAD_JOURNAL_KEY);
  } catch {
    // ignore
  }
}
let writeTimer: ReturnType<typeof setTimeout> | null = null;
let pendingWrite: PendingPersistWrite | null = null;
let activeWrite: Promise<void> | null = null;
let persistenceError: WorkflowPersistenceError | null = null;
let lastFailedWrite: PendingPersistWrite | null = null;
const persistenceErrorListeners = new Set<WorkflowPersistenceErrorListener>();

export const getWorkflowPersistenceError = () => persistenceError;

export function subscribeWorkflowPersistenceError(listener: WorkflowPersistenceErrorListener): () => void {
  persistenceErrorListeners.add(listener);
  return () => persistenceErrorListeners.delete(listener);
}

function setWorkflowPersistenceError(error: WorkflowPersistenceError | null) {
  if (persistenceError === error) return;
  persistenceError = error;
  persistenceErrorListeners.forEach(listener => {
    try {
      listener(error);
    } catch (listenerError) {
      console.error('[Workflow] Persistence error listener failed.', listenerError);
    }
  });
}

function cancelPendingWrite() {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  const write = pendingWrite;
  pendingWrite = null;
  unsavedWrite = null;
  clearUnloadJournal();
  write?.waiters.forEach(resolve => resolve());
}

function persistWrite(write: PendingPersistWrite): Promise<void> {
  const task = (activeWrite || Promise.resolve()).then(async () => {
    // 只读标签页不落盘：否则会用自己的旧内存状态覆盖写入者的数据。
    await whenWorkflowWriterDecided();
    if (!isWorkflowWriter()) {
      write.waiters.forEach(resolve => resolve());
      return;
    }
    try {
      await workflowStorage.set(write.name, write.value);
      if (unsavedWrite?.value === write.value) unsavedWrite = null;
      if (journaledValue === write.value) {
        journaledValue = null;
        clearUnloadJournal();
      } else {
        clearUnloadJournal(write.queuedAt);
      }
      lastFailedWrite = null;
      setWorkflowPersistenceError(null);
      notifyWorkflowPersisted();
    } catch (error) {
      lastFailedWrite = write;
      setWorkflowPersistenceError({ operation: 'write', error });
    }
    write.waiters.forEach(resolve => resolve());
  });
  activeWrite = task;
  void task.then(() => {
    if (activeWrite === task) activeWrite = null;
  });
  return task;
}

export function flushWorkflowPersistence(): Promise<void> {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  const write = pendingWrite;
  pendingWrite = null;
  return write ? persistWrite(write) : activeWrite || Promise.resolve();
}

/** 持久化失败后的重试：有新修改先落盘新的，否则重写上次失败的快照；读取失败则重新水合。 */
export async function retryWorkflowPersistence(): Promise<void> {
  if (pendingWrite) return flushWorkflowPersistence();
  if (persistenceError?.operation === 'read') {
    await useWorkflowStore.persist.rehydrate();
    return;
  }
  if (lastFailedWrite) return persistWrite({ ...lastFailedWrite, waiters: [] });
  return activeWrite || undefined;
}

// 关闭/刷新标签页或切到后台时立即落盘，避免丢失 400ms 防抖窗口内的最后一次编辑。
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // IndexedDB 写入在文档卸载时会被中止，所以先同步记一份卸载日志，再照常发起写入。
  const flushOnHide = () => {
    writeUnloadJournal();
    if (pendingWrite) void flushWorkflowPersistence();
  };
  window.addEventListener('pagehide', flushOnHide);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushOnHide(); });
}

/**
 * 刷新 / 重开后不恢复画布选中：选中是这一次操作的临时状态。以前它随项目一起持久化，刷新后仍有节点被选中，
 * 工具箱导出默认变成「导出 PNG（所选）」只导出那几个节点（基线 S3）。只用于页面加载后的第一次水合。
 */
export function clearRestoredSelection(projects: WorkflowProject[]): WorkflowProject[] {
  return projects.map(project => (project.selectedNodeIds?.length ? { ...project, selectedNodeIds: [] } : project));
}

/**
 * 之后的重新水合（多标签页 reader 同步、reader 升为 writer、读失败后的重试）：选中保持本标签页当前的，
 * 不被存储里别的标签页写的选中覆盖，也不清空；只去掉已不存在的节点。本标签页没有这个项目时为空。
 */
export function keepLiveSelection(projects: WorkflowProject[], live: readonly WorkflowProject[]): WorkflowProject[] {
  const liveSelection = new Map(live.map(project => [project.id, project.selectedNodeIds || []]));
  return projects.map(project => {
    const nodeIds = new Set(project.nodes.map(node => node.id));
    const selected = (liveSelection.get(project.id) || []).filter(id => nodeIds.has(id));
    const current = project.selectedNodeIds || [];
    return current.length === selected.length && current.every((id, index) => id === selected[index]) ? project : { ...project, selectedNodeIds: selected };
  });
}

/** 页面加载后的第一次水合还没发生（模块加载 = 页面加载）。第一次 merge 或第一次水合出错后置为 false。 */
let initialHydrationPending = true;

/** 仅测试：模拟一次新的页面加载。 */
export function resetInitialWorkflowHydrationForTests(): void {
  initialHydrationPending = true;
}

export function normalizeWorkflowProject(project: WorkflowProject): WorkflowProject {
  return migrateWorkflowProject(project);
}

export const workflowPersistStorage: PersistStorage<PersistedWorkflowState, Promise<void>> = {
  async getItem(name) {
    const journal = readUnloadJournal(name);
    if (journal) {
      // 上次卸载前没来得及落盘的最新快照：先用它水合，再走正常写入路径补写回 IndexedDB。
      setWorkflowPersistenceError(null);
      void workflowPersistStorage.setItem(name, journal.value);
      return journal.value;
    }
    try {
      const value = await workflowStorage.get<StorageValue<PersistedWorkflowState>>(name);
      setWorkflowPersistenceError(null);
      return value;
    } catch (error) {
      if (name === WORKFLOW_STORE_KEY) {
        try {
          const backup = await workflowStorage.get<{ version: number; state: PersistedWorkflowState }>(WORKFLOW_BACKUP_KEY);
          if (backup && typeof backup.version === 'number' && backup.state) {
            console.warn('[Workflow] Recovered a truncated persisted envelope from the migration backup.');
            setWorkflowPersistenceError(null);
            return { state: backup.state, version: backup.version };
          }
        } catch {
          // Preserve the original read error when the backup is unavailable too.
        }
      }
      console.warn('[Workflow] Failed to read persisted projects.', error);
      setWorkflowPersistenceError({ operation: 'read', error });
      return null;
    }
  },
  setItem(name, value) {
    return new Promise<void>(resolve => {
      const queuedAt = Date.now();
      unsavedWrite = { name, value };
      if (pendingWrite) {
        pendingWrite.name = name;
        pendingWrite.value = value;
        pendingWrite.queuedAt = queuedAt;
        pendingWrite.waiters.push(resolve);
      } else {
        pendingWrite = { name, value, waiters: [resolve], queuedAt };
      }
      if (writeTimer) clearTimeout(writeTimer);
      writeTimer = setTimeout(() => { void flushWorkflowPersistence(); }, 400);
    });
  },
  async removeItem(name) {
    cancelPendingWrite();
    if (activeWrite) await activeWrite;
    try {
      await workflowStorage.remove(name);
      setWorkflowPersistenceError(null);
    } catch (error) {
      setWorkflowPersistenceError({ operation: 'remove', error });
    }
  },
};

export const useWorkflowStore = create<WorkflowStore>()(
  persist<WorkflowStore, [], [], PersistedWorkflowState>(
    set => ({
      hydrated: false,
      projects: [],
      activeProjectId: null,
      setHydrated: hydrated => set({ hydrated }),
      createProject: (title, seed) => {
        const project = seed ? { ...createWorkflowProject(title), nodes: seed.nodes, connections: seed.connections } : createWorkflowProject(title);
        set(state => {
          const projects = [project, ...state.projects];
          setWorkflowMediaCanonicalProjects(projects);
          return { projects, activeProjectId: project.id };
        });
        return project.id;
      },
      importProjects: imported => set(state => {
        const projects = [...imported.map(normalizeWorkflowProject), ...state.projects];
        setWorkflowMediaCanonicalProjects(projects);
        return { projects, activeProjectId: imported[0]?.id || state.activeProjectId };
      }),
      setActiveProject: activeProjectId => {
        set({ activeProjectId });
        rememberProjectCanvas(useWorkflowStore.getState().projects, activeProjectId);
      },
      renameProject: (id, title) => set(state => ({
        projects: state.projects.map(project => project.id === id
          ? { ...project, title: title.trim() || project.title, updatedAt: new Date().toISOString() }
          : project),
      })),
      createCanvas: (anchorId, title) => {
        const canvas = buildProjectCanvas(useWorkflowStore.getState().projects, anchorId, title);
        if (!canvas) return null;
        set(state => {
          const projects = [canvas, ...state.projects];
          setWorkflowMediaCanonicalProjects(projects);
          return { projects, activeProjectId: canvas.id };
        });
        rememberProjectCanvas(useWorkflowStore.getState().projects, canvas.id);
        return canvas.id;
      },
      renameCanvas: (id, title) => set(state => {
        const next = title.trim();
        if (!next) return state;
        const canvas = state.projects.find(project => project.id === id);
        if (!canvas) return state;
        const isHead = projectCanvases(state.projects, id)[0]?.id === id;
        return {
          projects: state.projects.map(project => project.id === id
            ? { ...project, ...(isHead ? { canvasTitle: next } : { title: next }), updatedAt: new Date().toISOString() }
            : project),
        };
      }),
      deleteProjectGroup: anchorId => useWorkflowStore.getState().deleteProjects(projectCanvases(useWorkflowStore.getState().projects, anchorId).map(canvas => canvas.id)),
      deleteProjects: (ids) => set(state => {
        const removed = new Set(ids);
        // 删掉项目的第一张画布时，下一张画布接过项目名（projectCanvases.promoteProjectHeads），其余数据不动。
        const projects = promoteProjectHeads(state.projects, state.projects.filter(project => !removed.has(project.id)));
        const removedActive = state.activeProjectId ? state.projects.find(project => project.id === state.activeProjectId) : undefined;
        const sibling = removedActive && removed.has(removedActive.id) ? projectCanvases(projects, removedActive.groupId || removedActive.id)[0] : undefined;
        const activeProjectId = state.activeProjectId && !removed.has(state.activeProjectId)
          ? state.activeProjectId
          : sibling?.id || projects[0]?.id || null;
        setWorkflowMediaCanonicalProjects(projects);
        queueMicrotask(() => { void pruneWorkflowMedia(); });
        return { projects, activeProjectId };
      }),
      updateProject: (id, patch) => set(state => {
        const projects = state.projects.map(project => project.id === id
          ? { ...project, ...patch, updatedAt: new Date().toISOString() }
          : project);
        setWorkflowMediaCanonicalProjects(projects);
        return { projects };
      }),
    }),
    {
      name: WORKFLOW_STORE_KEY,
      version: WORKFLOW_PERSISTENCE_VERSION,
      storage: workflowPersistStorage,
      partialize: state => ({ projects: state.projects, activeProjectId: state.activeProjectId }),
      migrate: (persisted, version) => migrateWorkflowPersistedState(persisted, version),
      merge: (persisted, current) => {
        const state = persisted as Partial<PersistedWorkflowState> | undefined;
        // 逐项目容错：单个坏项目被隔离，不让整个 store 水合失败（否则所有工作流都停在「正在加载」）。
        const initial = initialHydrationPending;
        initialHydrationPending = false;
        const projects = Array.isArray(state?.projects)
          ? (initial ? clearRestoredSelection : (migrated: WorkflowProject[]) => keepLiveSelection(migrated, current.projects))(migrateWorkflowProjectsSafely(state.projects))
          : current.projects;
        setWorkflowMediaCanonicalProjects(projects);
        return {
          ...current,
          projects,
          activeProjectId: typeof state?.activeProjectId === 'string'
            ? (projects.some(project => project.id === state.activeProjectId) ? state.activeProjectId : projects[0]?.id || null)
            : state?.activeProjectId === null ? null : current.activeProjectId,
        };
      },
      // 水合出错时 state 为 undefined：仍然标记已水合，让界面打开（空列表 / 已加载部分），不永远卡在加载中。
      // 原始数据先完整备份到隔离键，再以空状态打开，避免后续写入覆盖掉无法解析的旧数据。
      onRehydrateStorage: () => (state, error) => {
        // 第一次水合读失败（没走到 merge）也算页面加载的那一次：之后 retryWorkflowPersistence 的重读不再清空选中。
        initialHydrationPending = false;
        if (state && !error) {
          state.setHydrated(true);
          return;
        }
        console.warn('[Workflow] 水合失败，原始数据已备份，按空状态打开。', error);
        void workflowStorage.get(WORKFLOW_STORE_KEY)
          .then(raw => (raw ? workflowStorage.set(WORKFLOW_QUARANTINE_KEY + ':store', { raw, createdAt: new Date().toISOString() }) : undefined))
          .catch(() => undefined)
          .finally(() => useWorkflowStore.getState().setHydrated(true));
      },
    },
  ),
);

export function getActiveWorkflowProject(): WorkflowProject | null {
  const state = useWorkflowStore.getState();
  return state.projects.find(project => project.id === state.activeProjectId) || null;
}

if (typeof window !== 'undefined') {
  setWorkflowMediaPruneGuard(isWorkflowWriter);
  startWorkflowWriterElection({
    reloadFromStorage: async () => { await useWorkflowStore.persist.rehydrate(); },
    flush: flushWorkflowPersistence,
    canHandOff: () => !useWorkflowStore.getState().projects.some(project => project.nodes.some(node => node.metadata.status === 'loading')),
  });
}
