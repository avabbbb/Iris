// BYOA 产物「对应位置」落位（2026-12-14，方案 C 第一段）：
// 选中一个同类型空节点 → 填进去；有选中 / 血缘来源节点 → 放右边并尽量连线；都没有 → 画布最右侧。
// 一次落位 = 一个 ChangeSet，可撤销；画布之后又改过就拒绝撤销，免得撤错。
import { beforeEach, describe, expect, it } from 'vitest';
import { promoteByoaAssetToCanvas, resolveByoaPlacement, undoByoaPlacement } from '../components/agent/byoaCanvasSync';
import { createWorkflowNode } from '../components/workflow/constants';
import { applyWorkflowDraftChangeSet } from '../components/workflow/draftAuthority';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import type { PartitionedAssetRecord } from '../services/agentAssetLineage';

const asset = (over: Partial<PartitionedAssetRecord> = {}): PartitionedAssetRecord => ({
  assetId: 'asset_1',
  partition: 'agent',
  origin: 'codex',
  projectId: 'p',
  kind: 'image',
  filename: 'keyframe.png',
  mimeType: 'image/png',
  bytes: 1234,
  storageKey: 'store-key-1', // 已有 storageKey：不走网络下载
  lineage: { prompt: '奶蛙站在薄荷色背景前' },
  createdAt: '2026-12-14T00:00:00.000Z',
  ...over,
});

function seed(selected: string[] = []) {
  const project = createWorkflowProject('落位');
  project.nodes = [
    createWorkflowNode('src', 'image', { x: 0, y: 0 }, { storageKey: 'k-src', status: 'success' }),
    createWorkflowNode('empty', 'image', { x: 0, y: 600 }, {}),
    createWorkflowNode('vid', 'video', { x: 1200, y: 0 }, {}),
    createWorkflowNode('note', 'text', { x: 0, y: 1200 }, { content: '备注' }),
  ];
  project.selectedNodeIds = selected;
  useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });
  return project;
}
const current = () => useWorkflowStore.getState().projects[0];

describe('resolveByoaPlacement', () => {
  it('fills a single selected empty node of the same type', () => {
    expect(resolveByoaPlacement(seed(['empty']), 'image')).toEqual({ mode: 'fill', nodeId: 'empty' });
  });

  it('does not fill a node that already has media, or one of another type', () => {
    expect(resolveByoaPlacement(seed(['src']), 'image').mode).toBe('beside');
    expect(resolveByoaPlacement(seed(['vid']), 'image').mode).toBe('beside');
  });

  it('places right of the selected node, stepping down past occupied space, and connects when allowed', () => {
    const project = seed(['src']);
    project.nodes.push(createWorkflowNode('blocker', 'image', { x: project.nodes[0].width + 80, y: 0 }, {}));
    const placed = resolveByoaPlacement(project, 'image');
    expect(placed).toMatchObject({ mode: 'beside', anchorNodeId: 'src', connect: true });
    if (placed.mode !== 'beside') throw new Error('unreachable');
    expect(placed.position.x).toBe(project.nodes[0].width + 80);
    expect(placed.position.y).toBeGreaterThan(0);
  });

  it('uses lineage parent when nothing is selected, and skips the edge for a text anchor', () => {
    expect(resolveByoaPlacement(seed(), 'image', ['src'])).toMatchObject({ mode: 'beside', anchorNodeId: 'src', connect: true });
    expect(resolveByoaPlacement(seed(['note']), 'image')).toMatchObject({ mode: 'beside', anchorNodeId: 'note', connect: false });
  });

  it('falls back to the right edge of the canvas', () => {
    const placed = resolveByoaPlacement(seed(), 'image', ['gone']);
    expect(placed.mode).toBe('append');
  });
});

describe('promoteByoaAssetToCanvas placement', () => {
  beforeEach(() => seed());

  it('fill: writes media into the selected empty node, no new node, keeps its own prompt', async () => {
    const project = seed(['empty']);
    useWorkflowStore.getState().updateProject(project.id, {
      ...project,
      nodes: project.nodes.map(node => (node.id === 'empty' ? { ...node, metadata: { ...node.metadata, prompt: '用户自己的提示词' } } : node)),
    });
    const before = current().nodes.length;
    const res = await promoteByoaAssetToCanvas(project.id, asset());
    expect(res).toMatchObject({ ok: true, nodeId: 'empty', placement: 'fill', connected: false });
    const node = current().nodes.find(item => item.id === 'empty')!;
    expect(current().nodes).toHaveLength(before);
    expect(node.metadata).toMatchObject({ storageKey: 'store-key-1', status: 'success', prompt: '用户自己的提示词' });
  });

  it('beside: creates a connected node from the selected source', async () => {
    const project = seed(['src']);
    const res = await promoteByoaAssetToCanvas(project.id, asset());
    if (res.ok !== true) throw new Error(res.error);
    expect(res).toMatchObject({ placement: 'beside', connected: true });
    expect(current().connections.some(edge => edge.fromNodeId === 'src' && edge.toNodeId === res.nodeId)).toBe(true);
  });

  it('undo removes exactly the placement, and refuses once the canvas changed afterwards', async () => {
    const project = seed(['src']);
    const res = await promoteByoaAssetToCanvas(project.id, asset());
    if (res.ok !== true) throw new Error(res.error);
    expect(undoByoaPlacement(project.id, res.changeSetId)).toEqual({ ok: true });
    expect(current().nodes.some(node => node.id === res.nodeId)).toBe(false);
    expect(current().connections.some(edge => edge.toNodeId === res.nodeId)).toBe(false);

    const again = await promoteByoaAssetToCanvas(project.id, asset({ assetId: 'asset_2' }));
    if (again.ok !== true) throw new Error(again.error);
    const later = applyWorkflowDraftChangeSet(current(), {
      actor: 'ui',
      intent: '用户之后又移动了节点',
      ops: [{ type: 'move_nodes', positions: [{ id: 'src', position: { x: 10, y: 10 } }] }],
    });
    if (later.ok !== true) throw new Error(later.error.message);
    useWorkflowStore.getState().updateProject(project.id, later.project);
    const refused = undoByoaPlacement(project.id, again.changeSetId);
    expect(refused.ok).toBe(false);
    expect(current().nodes.some(node => node.id === again.nodeId)).toBe(true);
  });
});
