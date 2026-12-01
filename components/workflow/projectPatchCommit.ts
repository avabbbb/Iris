import { nanoid } from 'nanoid';
import { applyWorkflowMutation, workflowDocumentOperationsFromFrames } from './draftAuthority';
import { useWorkflowStore } from './store';
import type { WorkflowProject } from './types';

export interface WorkflowPatchResult {
  ok: boolean;
  error?: string;
}

/** Apply a node/connection patch through the draft-authority mutation path so undo + receipts stay intact. */
export function commitWorkflowProjectPatch(
  projectId: string,
  patch: Partial<WorkflowProject>,
  intent: string,
): WorkflowPatchResult {
  const current = useWorkflowStore.getState().projects.find(project => project.id === projectId);
  if (!current) return { ok: false, error: '项目不存在或已删除。' };
  const ops = workflowDocumentOperationsFromFrames(
    { nodes: current.nodes, connections: current.connections },
    { nodes: patch.nodes || current.nodes, connections: patch.connections || current.connections },
  );
  if (!ops.length) {
    useWorkflowStore.getState().updateProject(projectId, patch);
    return { ok: true };
  }
  const result = applyWorkflowMutation(current, {
    projectId,
    expectedRevision: current.draftVersion || 1,
    mutationId: nanoid(),
    source: 'ui',
    intent,
    ops,
  });
  if (result.ok === false) return { ok: false, error: result.error.message };
  useWorkflowStore.getState().updateProject(projectId, {
    nodes: result.project.nodes,
    connections: result.project.connections,
    selectedNodeIds: patch.selectedNodeIds || result.project.selectedNodeIds,
    viewport: patch.viewport || result.project.viewport,
    draftVersion: result.project.draftVersion,
    draftChangeSets: result.project.draftChangeSets,
    draftRedoStack: result.project.draftRedoStack,
    workflowMutationReceipts: result.project.workflowMutationReceipts,
  });
  return { ok: true };
}
