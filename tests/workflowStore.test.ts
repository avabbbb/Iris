import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createWorkflowProject,
  flushWorkflowPersistence,
  getWorkflowPersistenceError,
  subscribeWorkflowPersistenceError,
  useWorkflowStore,
  workflowPersistStorage,
  WORKFLOW_STORE_KEY,
  WORKFLOW_UNLOAD_JOURNAL_KEY,
  type PersistedWorkflowState,
} from '../components/workflow/store';
import { createWorkflowNode } from '../components/workflow/constants';
import { migrateWorkflowProject } from '../components/workflow/migrations';
import { beginWorkflowOperationTake, completeWorkflowOperationTake, createWorkflowOperationInputBinding, createWorkflowOperationNode, workflowOperationInputConnections } from '../components/workflow/operations';
import type { WorkflowProject } from '../components/workflow/types';
import { workflowMediaStorage, workflowStorage } from '../components/workflow/storage';

const metadata: WorkflowProject['nodes'][number]['metadata'] = {
  content: '视频说明',
  prompt: '海边日落',
  richTextDocument: { type: 'doc', content: [{ type: 'paragraph' }] },
  storageKey: 'workflow/media/video-1',
  mimeType: 'video/mp4',
  bytes: 1024,
  naturalWidth: 1920,
  naturalHeight: 1080,
  durationMs: 5000,
  generationRequestId: 'request-1',
  generationHistoryId: 'history-1',
  status: 'error',
  error: 'provider unavailable',
  progress: 72,
  config: {
    mode: 'video',
    providerId: 'openai',
    modelId: 'sora',
    aspectRatio: '16:9',
    resolution: '1080p',
    durationSec: 5,
    quality: 'high',
    count: 1,
    generateAudio: true,
    watermark: false,
    audioVoice: 'alloy',
    audioFormat: 'mp3',
    audioSpeed: '1.0',
    audioInstructions: '保持自然语速',
  },
};

const agentSessions: WorkflowProject['agentSessions'] = [{
  id: 'session-1',
  title: '视频会话',
  messages: [{ id: 'message-1', role: 'assistant', text: '已创建', createdAt: '2026-01-01T00:00:00.000Z' }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:01.000Z',
}];

const videoNode = () => ({
  id: 'video-1',
  type: 'video' as const,
  title: '视频',
  position: { x: 0, y: 0 },
  width: 420,
  height: 236,
  metadata,
});

describe('workflow project persistence', () => {
  beforeAll(async () => {
    await workflowStorage.clear();
    await workflowMediaStorage.clear();
  });

  beforeEach(async () => {
    // 只模拟 debounce 和系统时间；fake-indexeddb 依赖 setImmediate 投递事务事件。
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    localStorage.removeItem(WORKFLOW_UNLOAD_JOURNAL_KEY);
    useWorkflowStore.setState({ hydrated: true, projects: [], activeProjectId: null });
    const resetWrite = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, {
      state: { projects: [], activeProjectId: null },
    });
    await vi.advanceTimersByTimeAsync(400);
    await resetWrite;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await vi.runOnlyPendingTimersAsync();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('creates projects with isolated graph state', () => {
    const project = createWorkflowProject('镜头工作流');

    expect(project.title).toBe('镜头工作流');
    expect(project.nodes).toEqual([]);
    expect(project.connections).toEqual([]);
    expect('elements' in project).toBe(false);
  });

  it('persists media, provider config, rich prompt, and session metadata', async () => {
    const projectId = useWorkflowStore.getState().createProject('A');
    useWorkflowStore.getState().updateProject(projectId, {
      nodes: [videoNode()],
      selectedNodeIds: ['video-1'],
      agentSessions,
      activeAgentSessionId: 'session-1',
    });

    await vi.advanceTimersByTimeAsync(400);
    const persisted = await workflowStorage.get<{
      state: { projects: WorkflowProject[]; activeProjectId: string | null };
    }>(WORKFLOW_STORE_KEY);

    expect(persisted?.state.activeProjectId).toBe(projectId);
    expect(persisted?.state.projects[0].nodes[0].metadata).toEqual(metadata);
    expect(persisted?.state.projects[0].selectedNodeIds).toEqual(['video-1']);
    expect(persisted?.state.projects[0].agentSessions).toEqual(agentSessions);
    expect(persisted?.state.projects[0].activeAgentSessionId).toBe('session-1');
  });

  it('fully rehydrates canonical project metadata and normalizes selection', async () => {
    vi.setSystemTime(new Date('2026-01-02T03:04:05.000Z'));
    const projectId = useWorkflowStore.getState().createProject('A');
    useWorkflowStore.getState().updateProject(projectId, {
      nodes: [videoNode()],
      selectedNodeIds: ['missing', 'video-1'],
      backgroundMode: 'lines',
      agentSessions,
      activeAgentSessionId: 'session-1',
    });
    await vi.advanceTimersByTimeAsync(400);

    useWorkflowStore.setState({ hydrated: false, projects: [], activeProjectId: null });
    await useWorkflowStore.persist.rehydrate();

    expect(useWorkflowStore.getState()).toMatchObject({ hydrated: true, activeProjectId: projectId });
    expect(useWorkflowStore.getState().projects[0]).toEqual({
      id: projectId,
      title: 'A',
      nodes: [{ ...videoNode(), objectVersion: 1, isVisible: true, isLocked: false }],
      connections: [],
      // 选中不跨刷新恢复（clearRestoredSelection）；失效 id 的过滤见下方 migrateWorkflowProject 单测。
      selectedNodeIds: [],
      viewport: { x: 0, y: 0, k: 1 },
      backgroundMode: 'lines',
      agentSessions,
      activeAgentSessionId: 'session-1',
      draftLog: [],
      draftChangeSets: [],
      draftRedoStack: [],
      draftVersion: 1,
      workflowMutationReceipts: [],
      // 多画布迁移：旧项目自成一个项目、它的画布是第一张画布。
      groupId: projectId,
      canvasOrder: 0,
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
    });
  });

  it('rehydrates operation recipes, bindings, snapshots, and takes as one durable chain', async () => {
    const source = createWorkflowNode('source-image', 'image', { x: 0, y: 0 }, { storageKey: 'source-key', status: 'success' });
    const binding = createWorkflowOperationInputBinding('crop-input', source.id, 'source_image', 0);
    let operation = await createWorkflowOperationNode({
      id: 'crop-operation', capabilityId: 'image.crop@1', position: { x: 400, y: 0 },
      parameters: { x: .1, y: .1, width: .8, height: .8 }, inputBindings: [binding], now: '2026-08-06T00:00:00.000Z',
    });
    const started = await beginWorkflowOperationTake(operation, { id: 'take-1', snapshotId: 'snapshot-1', now: '2026-08-06T00:01:00.000Z' });
    operation = completeWorkflowOperationTake(started.node, started.take.id, ['crop-output'], { now: '2026-08-06T00:02:00.000Z' });
    const output = createWorkflowNode('crop-output', 'image', { x: 800, y: 0 }, {
      storageKey: 'crop-key', status: 'success', sourceOperationNodeId: operation.id, operationTakeId: started.take.id,
    });
    const projectId = useWorkflowStore.getState().createProject('Operation 恢复');
    useWorkflowStore.getState().updateProject(projectId, {
      nodes: [source, operation, output],
      connections: [
        ...workflowOperationInputConnections(operation),
        { id: 'crop-output-edge', fromNodeId: operation.id, toNodeId: output.id, kind: 'operation-output' },
      ],
      selectedNodeIds: [operation.id],
      draftVersion: 4,
    });
    await vi.advanceTimersByTimeAsync(400);

    useWorkflowStore.setState({ hydrated: false, projects: [], activeProjectId: null });
    await useWorkflowStore.persist.rehydrate();

    const restored = useWorkflowStore.getState().projects[0];
    const restoredOperation = restored.nodes.find(node => node.id === operation.id);
    // 选中不跨刷新恢复。
    expect(restored).toMatchObject({ draftVersion: 4, selectedNodeIds: [] });
    expect(restoredOperation?.metadata.operation).toMatchObject({
      capabilityId: 'image.crop@1',
      recipe: { inputBindings: [binding], parameters: { x: .1, y: .1, width: .8, height: .8 } },
      selectedTakeId: started.take.id,
      takes: [{ id: started.take.id, status: 'success', snapshot: { id: 'snapshot-1' }, outputNodeIds: [output.id] }],
    });
    expect(restored.connections).toEqual([
      { id: binding.id, fromNodeId: source.id, toNodeId: operation.id, kind: 'operation-input', role: 'source_image', order: 0, objectVersion: 1 },
      { id: 'crop-output-edge', fromNodeId: operation.id, toNodeId: output.id, kind: 'operation-output', objectVersion: 1 },
    ]);
  });

  it('coalesces debounced writes and resolves every waiter after the final value is stored', async () => {
    const set = vi.spyOn(workflowStorage, 'set').mockResolvedValue();
    const firstProject = createWorkflowProject('first');
    const lastProject = createWorkflowProject('last');
    const first = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, {
      state: { projects: [firstProject], activeProjectId: firstProject.id },
    });
    const lastValue: { state: PersistedWorkflowState } = {
      state: { projects: [lastProject], activeProjectId: lastProject.id },
    };
    const last = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, lastValue);

    await vi.advanceTimersByTimeAsync(400);

    await expect(Promise.all([first, last])).resolves.toEqual([undefined, undefined]);
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(WORKFLOW_STORE_KEY, lastValue);
  });

  it('flushes a durable task checkpoint before the debounce window expires', async () => {
    const set = vi.spyOn(workflowStorage, 'set').mockResolvedValue();
    const initialProject = createWorkflowProject('initial');
    const checkpointProject = createWorkflowProject('checkpoint');
    const initial = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, {
      state: { projects: [initialProject], activeProjectId: initialProject.id },
    });
    const checkpointValue: { state: PersistedWorkflowState } = {
      state: { projects: [checkpointProject], activeProjectId: checkpointProject.id },
    };
    const checkpoint = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, checkpointValue);

    await flushWorkflowPersistence();

    await expect(Promise.all([initial, checkpoint])).resolves.toEqual([undefined, undefined]);
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(WORKFLOW_STORE_KEY, checkpointValue);
    await vi.advanceTimersByTimeAsync(400);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('exposes persistence failures without an unhandled rejection', async () => {
    const failure = new Error('storage unavailable');
    vi.spyOn(workflowStorage, 'set').mockRejectedValue(failure);
    const listener = vi.fn();
    const unsubscribe = subscribeWorkflowPersistenceError(listener);
    const project = createWorkflowProject('A');
    const pending = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, {
      state: { projects: [project], activeProjectId: project.id },
    });

    await vi.advanceTimersByTimeAsync(400);
    await pending;
    expect(getWorkflowPersistenceError()).toEqual({ operation: 'write', error: failure });
    expect(listener).toHaveBeenLastCalledWith({ operation: 'write', error: failure });
    unsubscribe();
  });

  it('clearStorage cancels a queued write and resolves its waiter', async () => {
    const set = vi.spyOn(workflowStorage, 'set').mockResolvedValue();
    const remove = vi.spyOn(workflowStorage, 'remove').mockResolvedValue();
    const project = createWorkflowProject('A');
    const pending = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, {
      state: { projects: [project], activeProjectId: project.id },
    });

    useWorkflowStore.persist.clearStorage();

    await expect(pending).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(400);
    expect(set).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith(WORKFLOW_STORE_KEY);
  });

  it('finishes hydration with an empty state when storage reads fail', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(workflowStorage, 'get').mockRejectedValue(new Error('storage unavailable'));
    useWorkflowStore.setState({ hydrated: false, projects: [], activeProjectId: null });

    await useWorkflowStore.persist.rehydrate();

    expect(useWorkflowStore.getState()).toMatchObject({ hydrated: true, projects: [], activeProjectId: null });
    expect(useWorkflowStore.persist.hasHydrated()).toBe(true);
    expect(getWorkflowPersistenceError()).toMatchObject({ operation: 'read' });
  });

  it('migrateWorkflowProject removes missing node ids from the selection', () => {
    const project = createWorkflowProject('A');
    project.nodes = [{ id: 'text-1', type: 'text', title: '文本', position: { x: 0, y: 0 }, width: 340, height: 220, metadata: {} }];
    project.selectedNodeIds = ['missing', 'text-1'];
    expect(migrateWorkflowProject(project).selectedNodeIds).toEqual(['text-1']);
  });

  it('rehydrating migrated (v1) projects starts with no selection', async () => {
    const project = createWorkflowProject('A');
    project.nodes = [{ id: 'text-1', type: 'text', title: '文本', position: { x: 0, y: 0 }, width: 340, height: 220, metadata: {} }];
    project.selectedNodeIds = ['missing', 'text-1'];

    await workflowStorage.set(WORKFLOW_STORE_KEY, {
      state: { projects: [project], activeProjectId: project.id },
      version: 1,
    });
    // v1 数据触发迁移，迁移后 persist 会等待防抖写回；fake timers 下需推进计时器。
    const rehydrating = useWorkflowStore.persist.rehydrate();
    await vi.waitFor(async () => {
      await vi.advanceTimersByTimeAsync(400);
      expect(useWorkflowStore.persist.hasHydrated()).toBe(true);
    });
    await rehydrating;

    // 页面加载的第一次水合清空选中（含失效 id）；迁移层的失效 id 过滤由上一条 migrateWorkflowProject 单测覆盖。
    expect(useWorkflowStore.getState().projects[0].selectedNodeIds).toEqual([]);
  });

  it('prunes media from deleted projects without touching remaining project media', async () => {
    const deletedId = useWorkflowStore.getState().createProject('删除');
    const keptId = useWorkflowStore.getState().createProject('保留');
    await workflowMediaStorage.set('deleted-media', new Blob(['deleted']));
    await workflowMediaStorage.set('kept-media', new Blob(['kept']));
    useWorkflowStore.getState().updateProject(deletedId, {
      nodes: [{ ...videoNode(), id: 'deleted-node', metadata: { storageKey: 'deleted-media' } }],
    });
    useWorkflowStore.getState().updateProject(keptId, {
      nodes: [{ ...videoNode(), id: 'kept-node', metadata: { storageKey: 'kept-media' } }],
    });

    useWorkflowStore.getState().deleteProjects([deletedId]);
    await vi.waitFor(async () => expect(await workflowMediaStorage.get('deleted-media')).toBeNull());

    expect(await workflowMediaStorage.get('kept-media')).not.toBeNull();
  });

  // F4（保存后重开）：刷新/关标签页时 IndexedDB 写入会被浏览器中止，防抖窗口内的最后一次编辑必须靠卸载日志保住。
  it('journals the unsaved snapshot on pagehide and hydrates from it after an aborted write', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const aborted = vi.spyOn(workflowStorage, 'set').mockRejectedValue(new Error('transaction aborted by unload'));
    const project = createWorkflowProject('最后一次编辑');
    const value: { state: PersistedWorkflowState } = { state: { projects: [project], activeProjectId: project.id } };
    const pending = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, value);

    window.dispatchEvent(new Event('pagehide'));
    await pending;

    expect(aborted).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(WORKFLOW_UNLOAD_JOURNAL_KEY) || 'null')).toMatchObject({ name: WORKFLOW_STORE_KEY, value });

    aborted.mockRestore();
    const set = vi.spyOn(workflowStorage, 'set').mockResolvedValue();
    await expect(workflowPersistStorage.getItem(WORKFLOW_STORE_KEY)).resolves.toEqual(value);
    await vi.advanceTimersByTimeAsync(400);
    expect(set).toHaveBeenCalledWith(WORKFLOW_STORE_KEY, value);
    expect(localStorage.getItem(WORKFLOW_UNLOAD_JOURNAL_KEY)).toBeNull();
  });

  it('removes the journal once the same snapshot reaches IndexedDB', async () => {
    const set = vi.spyOn(workflowStorage, 'set').mockResolvedValue();
    const project = createWorkflowProject('切后台');
    const value: { state: PersistedWorkflowState } = { state: { projects: [project], activeProjectId: project.id } };
    const pending = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, value);
    await vi.advanceTimersByTimeAsync(50);

    window.dispatchEvent(new Event('pagehide'));
    await pending;

    expect(set).toHaveBeenCalledWith(WORKFLOW_STORE_KEY, value);
    expect(localStorage.getItem(WORKFLOW_UNLOAD_JOURNAL_KEY)).toBeNull();
  });

  it('drops an older journal when a newer write lands and never lets it shadow IndexedDB', async () => {
    const stale = createWorkflowProject('旧日志');
    localStorage.setItem(WORKFLOW_UNLOAD_JOURNAL_KEY, JSON.stringify({
      name: WORKFLOW_STORE_KEY,
      value: { state: { projects: [stale], activeProjectId: stale.id } },
      at: Date.now() - 1000,
    }));
    const fresh = createWorkflowProject('新写入');
    const freshValue = { state: { projects: [fresh], activeProjectId: fresh.id }, version: 1 };
    const pending = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, freshValue);
    await vi.advanceTimersByTimeAsync(400);
    await pending;

    expect(localStorage.getItem(WORKFLOW_UNLOAD_JOURNAL_KEY)).toBeNull();
    await expect(workflowPersistStorage.getItem(WORKFLOW_STORE_KEY)).resolves.toEqual(freshValue);
  });

  it('ignores a journal for another key or a malformed journal', async () => {
    localStorage.setItem(WORKFLOW_UNLOAD_JOURNAL_KEY, '{not json');
    const project = createWorkflowProject('正常');
    const value = { state: { projects: [project], activeProjectId: project.id }, version: 1 };
    const pending = workflowPersistStorage.setItem(WORKFLOW_STORE_KEY, value);
    await vi.advanceTimersByTimeAsync(400);
    await pending;
    await expect(workflowPersistStorage.getItem(WORKFLOW_STORE_KEY)).resolves.toEqual(value);
    localStorage.setItem(WORKFLOW_UNLOAD_JOURNAL_KEY, JSON.stringify({ name: 'other-key', value: { state: {} }, at: Date.now() }));
    await expect(workflowPersistStorage.getItem(WORKFLOW_STORE_KEY)).resolves.toEqual(value);
  });
});
