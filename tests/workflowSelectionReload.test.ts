import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { clearRestoredSelection, flushWorkflowPersistence, keepLiveSelection, resetInitialWorkflowHydrationForTests, retryWorkflowPersistence, useWorkflowStore, WORKFLOW_STORE_KEY } from '../components/workflow/store';
import { workflowStorage } from '../components/workflow/storage';
import type { WorkflowProject } from '../components/workflow/types';

function fixture(selected: string[]): WorkflowProject {
  const a = createWorkflowNode('a', 'image', { x: 0, y: 0 });
  const b = createWorkflowNode('b', 'text', { x: 400, y: 0 });
  return {
    id: 'sel-reload', title: 'Selection reload', nodes: [a, b], connections: [],
    selectedNodeIds: selected, viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots',
    agentSessions: [], activeAgentSessionId: null, draftChangeSets: [], draftRedoStack: [], draftVersion: 1,
    workflowMutationReceipts: [], createdAt: 'Thu 2026-12-10 8:00 AM (UTC+08:00)', updatedAt: 'Thu 2026-12-10 8:00 AM (UTC+08:00)',
  };
}

/** 存储里写入一份「别的标签页」保存的项目（带它自己的选中）。 */
async function persistFromAnotherTab(project: WorkflowProject) {
  await workflowStorage.set(WORKFLOW_STORE_KEY, { state: { projects: [project], activeProjectId: project.id }, version: useWorkflowStore.persist.getOptions().version });
}

describe('canvas selection does not survive a reload (export defaults to the whole canvas)', () => {
  beforeEach(async () => { await flushWorkflowPersistence(); await workflowStorage.clear(); useWorkflowStore.setState({ hydrated: true, projects: [], activeProjectId: null }); });
  afterEach(async () => { await flushWorkflowPersistence(); await workflowStorage.clear(); });

  it('clearRestoredSelection drops selection and keeps untouched projects by identity', () => {
    const selected = fixture(['a', 'b']);
    const plain = { ...fixture([]), id: 'plain' };
    const [first, second] = clearRestoredSelection([selected, plain]);
    expect(first.selectedNodeIds).toEqual([]);
    expect(first.nodes).toBe(selected.nodes);
    expect(second).toBe(plain);
  });

  it('keepLiveSelection keeps this tab\'s selection (minus deleted nodes) instead of the stored one', () => {
    const stored = { ...fixture(['b']), nodes: [createWorkflowNode('a', 'image', { x: 0, y: 0 })] };
    const live = fixture(['a', 'b']);
    expect(keepLiveSelection([stored], [live])[0].selectedNodeIds).toEqual(['a']);
    expect(keepLiveSelection([stored], [])[0].selectedNodeIds).toEqual([]);
    const same = fixture(['a']);
    expect(keepLiveSelection([same], [fixture(['a'])])[0]).toBe(same);
  });

  it('the first hydration after a page load clears a stored selection, nodes intact', async () => {
    const project = fixture(['a']);
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
    useWorkflowStore.getState().updateProject(project.id, { selectedNodeIds: ['a'] });
    await flushWorkflowPersistence();
    expect(useWorkflowStore.getState().projects[0].selectedNodeIds).toEqual(['a']);

    resetInitialWorkflowHydrationForTests(); // 新的页面加载
    useWorkflowStore.setState({ hydrated: false, projects: [], activeProjectId: null });
    await useWorkflowStore.persist.rehydrate();
    const restored = useWorkflowStore.getState().projects[0];
    expect(restored.id).toBe(project.id);
    expect(restored.nodes.map(node => node.id)).toEqual(['a', 'b']);
    expect(restored.selectedNodeIds).toEqual([]);
    expect(useWorkflowStore.getState().activeProjectId).toBe(project.id);
  });

  it('the first hydration clears selection even when this tab already holds one', async () => {
    await persistFromAnotherTab(fixture(['b']));
    resetInitialWorkflowHydrationForTests();
    useWorkflowStore.setState({ projects: [fixture(['a'])], activeProjectId: 'sel-reload' });
    await useWorkflowStore.persist.rehydrate();
    expect(useWorkflowStore.getState().projects[0].selectedNodeIds).toEqual([]);
  });

  it('writer-lock reader sync / becomeWriter (later rehydrates) keep this tab\'s selection', async () => {
    resetInitialWorkflowHydrationForTests();
    await useWorkflowStore.persist.rehydrate(); // 页面加载那一次（空存储）
    useWorkflowStore.setState({ projects: [fixture(['a'])], activeProjectId: 'sel-reload' });

    // 别的标签页改了画布并写盘（它自己的选中是 b）；本标签页按 writerLock 的 reloadFromStorage 重新水合。
    await persistFromAnotherTab({ ...fixture(['b']), title: 'Renamed in the writer tab' });
    await useWorkflowStore.persist.rehydrate();
    const synced = useWorkflowStore.getState().projects[0];
    expect(synced.title).toBe('Renamed in the writer tab');
    expect(synced.selectedNodeIds).toEqual(['a']);

    // 被选中的节点在别的标签页里删掉了：只去掉它。
    await persistFromAnotherTab({ ...fixture([]), nodes: [createWorkflowNode('b', 'text', { x: 400, y: 0 })] });
    await useWorkflowStore.persist.rehydrate();
    expect(useWorkflowStore.getState().projects[0].selectedNodeIds).toEqual([]);
  });

  it('retryWorkflowPersistence after a failed first read does not clear the live selection', async () => {
    resetInitialWorkflowHydrationForTests();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const read = vi.spyOn(workflowStorage, 'get').mockRejectedValueOnce(new Error('storage unavailable'));
    try {
      await useWorkflowStore.persist.rehydrate(); // 第一次读失败：以空状态打开
      useWorkflowStore.setState({ projects: [fixture(['a'])], activeProjectId: 'sel-reload' });
      await persistFromAnotherTab(fixture(['b']));
      await retryWorkflowPersistence();
      expect(read).toHaveBeenCalledTimes(2);
      expect(useWorkflowStore.getState().projects[0].selectedNodeIds).toEqual(['a']);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
