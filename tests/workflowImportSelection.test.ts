import { describe, expect, it } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { keepSelectionAfterImport } from '../components/workflow/importSelection';
import { applyWorkflowMutation } from '../components/workflow/draftAuthority';
import type { WorkflowProject } from '../components/workflow/types';

function project(selected: string[]): WorkflowProject {
  return {
    id: 'p', title: 'P', nodes: [createWorkflowNode('old', 'image', { x: 0, y: 0 })], connections: [],
    selectedNodeIds: selected, viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots',
    agentSessions: [], activeAgentSessionId: null, draftChangeSets: [], draftRedoStack: [], draftVersion: 1,
    workflowMutationReceipts: [], createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z',
  };
}

const importImage = (base: WorkflowProject, id: string) => {
  const result = applyWorkflowMutation(base, {
    projectId: base.id, expectedRevision: base.draftVersion || 1, mutationId: 'm-' + id, source: 'ui', intent: '导入图片',
    ops: [{ type: 'add_node', node: createWorkflowNode(id, 'image', { x: 400, y: 0 }) }],
  });
  if (result.ok === false) throw new Error(result.error.message);
  return result.project;
};

describe('imported images are not auto-selected (so they are not auto-attached to the next Agent message)', () => {
  it('add_node alone selects the new node — the behaviour the import path opts out of', () => {
    expect(importImage(project([]), 'img-1').selectedNodeIds).toEqual(['img-1']);
  });

  it('after importing several images nothing new is selected', () => {
    let current = project([]);
    for (const id of ['img-1', 'img-2', 'img-3']) current = keepSelectionAfterImport(importImage(current, id), current.selectedNodeIds);
    expect(current.nodes.map(node => node.id)).toEqual(['old', 'img-1', 'img-2', 'img-3']);
    expect(current.selectedNodeIds).toEqual([]);
  });

  it('keeps what the user had selected before the import (if it still exists)', () => {
    const before = project(['old']);
    expect(keepSelectionAfterImport(importImage(before, 'img-1'), before.selectedNodeIds).selectedNodeIds).toEqual(['old']);
    const after = importImage(before, 'img-2');
    expect(keepSelectionAfterImport({ ...after, nodes: after.nodes.filter(node => node.id !== 'old') }, ['old']).selectedNodeIds).toEqual([]);
  });

  it('returns the same object when the selection is already right', () => {
    const same = project(['old']);
    expect(keepSelectionAfterImport(same, ['old'])).toBe(same);
  });
});
