import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { clearRestoredSelection, flushWorkflowPersistence, useWorkflowStore } from '../components/workflow/store';
import { workflowStorage } from '../components/workflow/storage';
import type { WorkflowProject } from '../components/workflow/types';

function fixture(selected: string[]): WorkflowProject {
  const a = createWorkflowNode('a', 'image', { x: 0, y: 0 });
  const b = createWorkflowNode('b', 'text', { x: 400, y: 0 });
  return {
    id: 'sel-reload', title: 'Selection reload', nodes: [a, b], connections: [],
    selectedNodeIds: selected, viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots',
    agentSessions: [], activeAgentSessionId: null, draftChangeSets: [], draftRedoStack: [], draftVersion: 1,
    workflowMutationReceipts: [], createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z',
  };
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

  it('a project saved with a selection rehydrates with none, nodes intact', async () => {
    const project = fixture(['a']);
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
    useWorkflowStore.getState().updateProject(project.id, { selectedNodeIds: ['a'] });
    await flushWorkflowPersistence();
    expect(useWorkflowStore.getState().projects[0].selectedNodeIds).toEqual(['a']);

    useWorkflowStore.setState({ hydrated: false, projects: [], activeProjectId: null });
    await useWorkflowStore.persist.rehydrate();
    const restored = useWorkflowStore.getState().projects[0];
    expect(restored.id).toBe(project.id);
    expect(restored.nodes.map(node => node.id)).toEqual(['a', 'b']);
    expect(restored.selectedNodeIds).toEqual([]);
    expect(useWorkflowStore.getState().activeProjectId).toBe(project.id);
  });
});
