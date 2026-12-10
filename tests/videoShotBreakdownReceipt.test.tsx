// 守卫（2026-12-10，视频黄金链路）：iris_video_shot_breakdown 落了 1 张联系表 + N 张关键帧，
// 对话里那段工具收据下面要有「✓ 已放到画布 · N+1 个节点」回执（AgentCanvasResultCard 只读通用 createdNodeIds）；
// 刷新 / 重开会话后快照只剩结果文字，回执要能从文字回读；同一次工具调用重放不重复落节点。
// 媒体解码 / 抽帧 / 拼图是浏览器能力，这里替成确定性桩：只验证回执与幂等的接线，不冒充真实抽帧（真实抽帧见 e2e）。
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../components/workflow/media', async importOriginal => {
  const actual = await importOriginal<typeof import('../components/workflow/media')>();
  let n = 0;
  return {
    ...actual,
    loadWorkflowMediaBlob: vi.fn(async () => new Blob([new Uint8Array([0, 0, 0, 24])], { type: 'video/mp4' })),
    ingestWorkflowMedia: vi.fn(async (file: File) => ({ storageKey: `media_${++n}`, mimeType: file.type, name: file.name, bytes: file.size, naturalWidth: 640, naturalHeight: 360 })),
  };
});
vi.mock('../services/videoSceneSplit', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/videoSceneSplit')>()),
  // 12 秒、两个硬切（4s / 8s）→ 3 个镜头。
  analyzeVideoSceneCuts: vi.fn(async () => ({ durationSec: 12, deltas: [
    { timeSec: 1, delta: 0.02 }, { timeSec: 4, delta: 0.9 }, { timeSec: 6, delta: 0.03 }, { timeSec: 8, delta: 0.85 }, { timeSec: 10, delta: 0.02 },
  ] })),
}));
vi.mock('../services/videoFrameExtractor', () => ({
  extractVideoFramesAt: vi.fn(async (_blob: Blob, times: () => number[], onFrame: (video: HTMLVideoElement, time: number, index: number) => Promise<void>) => {
    const video = { videoWidth: 640, videoHeight: 360 } as HTMLVideoElement;
    const list = times();
    for (let i = 0; i < list.length; i++) await onFrame(video, list[i], i);
  }),
}));
vi.mock('../components/workflow/gridComposer', () => ({
  composeImageGrid: vi.fn(async () => new Blob(['sheet'], { type: 'image/png' })),
}));

import { createCreativeWorkbenchTools } from '../services/creativeAgentTools';
import { useWorkflowStore } from '../components/workflow/store';
import { createWorkflowNode } from '../components/workflow/constants';
import { canvasResultFromTools, canvasResultHeadline } from '../components/agent/agentCanvasResult';
import { WorkflowAgentMessages, type WorkflowAgentDisplayMessage } from '../components/workflow/WorkflowAgentMessages';

const realGetContext = HTMLCanvasElement.prototype.getContext;
const realToBlob = HTMLCanvasElement.prototype.toBlob;
const realCreate = URL.createObjectURL;
const realRevoke = URL.revokeObjectURL;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: () => undefined })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.toBlob = function toBlob(cb: BlobCallback) { cb(new Blob(['png'], { type: 'image/png' })); };
  URL.createObjectURL = () => 'blob:test';
  URL.revokeObjectURL = () => undefined;
});
afterAll(() => {
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLCanvasElement.prototype.toBlob = realToBlob;
  URL.createObjectURL = realCreate;
  URL.revokeObjectURL = realRevoke;
});

function setup() {
  const video = { ...createWorkflowNode('vid-src', 'video', { x: 0, y: 0 }, { storageKey: 'media_src', mimeType: 'video/mp4', name: 'src.mp4', status: 'success' }), title: '源视频' };
  const projectId = useWorkflowStore.getState().createProject('Shot breakdown receipt', { nodes: [video], connections: [] });
  const tool = createCreativeWorkbenchTools({ projectId }).find(t => t.name === 'iris_video_shot_breakdown')!;
  const nodes = () => useWorkflowStore.getState().projects.find(p => p.id === projectId)!.nodes;
  return { tool, nodes };
}

const toolMessage = (id: string, extra: Partial<WorkflowAgentDisplayMessage>): WorkflowAgentDisplayMessage => ({
  id: 'tool-' + id, role: 'tool', toolName: 'iris_video_shot_breakdown', toolCallId: id, title: '视频拆镜', text: '', status: 'success', args: { nodeId: 'vid-src' }, ...extra,
});

describe('video shot breakdown → canvas receipt', () => {
  it('returns generic createdNodeIds (contact sheet first, then keyframes) alongside the legacy fields', async () => {
    const { tool, nodes } = setup();
    const result = await tool.execute('call_vgp_1', { nodeId: 'vid-src' });
    const details = result.details as { contactSheetNodeId: string; keyframeNodeIds: string[]; createdNodeIds: string[]; manifest: { shots: unknown[] } };
    // 兼容字段原样保留
    expect(details.manifest.shots).toHaveLength(3);
    expect(details.keyframeNodeIds).toHaveLength(3);
    expect(typeof details.contactSheetNodeId).toBe('string');
    // 通用回执字段：1 + 3，顺序稳定
    expect(details.createdNodeIds).toEqual([details.contactSheetNodeId, ...details.keyframeNodeIds]);
    expect(nodes()).toHaveLength(5);

    // 经过 agentCanvasResult：解析出 4 个新节点 + 回执标题
    const live = toolMessage('call_vgp_1', { detail: result });
    const out = canvasResultFromTools([live], nodes());
    expect(out.created.map(ref => ref.id)).toEqual(details.createdNodeIds);
    expect(out.changed).toEqual([]);
    expect(canvasResultHeadline(out)).toBe('已放到画布 · 4 个节点');

    // 复用现成结果卡：工具收据下面出「✓ 已放到画布 · 4 个节点」+ 4 张节点卡
    render(<WorkflowAgentMessages messages={[{ id: 'u', role: 'user', text: '提取关键帧' }, live, { id: 'a', role: 'assistant', text: '好了' }]} nodes={nodes()} language="zho" />);
    const card = screen.getByTestId('agent-canvas-result');
    expect(card.textContent).toContain('已放到画布 · 4 个节点');
    expect(card.querySelectorAll('.agent-media-tile')).toHaveLength(4);
  });

  it('reads the receipt back after refresh / reopen, when the snapshot tool card only has result text', async () => {
    const { tool, nodes } = setup();
    const result = await tool.execute('call_vgp_2', { nodeId: 'vid-src' });
    const text = (result.content[0] as { text: string }).text;
    const restored = toolMessage('call_vgp_2', { text });
    expect(restored.detail).toBeUndefined();
    const out = canvasResultFromTools([restored], nodes());
    expect(out.created.map(ref => ref.id)).toEqual((result.details as { createdNodeIds: string[] }).createdNodeIds);
    expect(out.created).toHaveLength(4);
    // 非 JSON 文字、失败的调用都不出回执
    expect(canvasResultFromTools([toolMessage('x', { text: '视频分镜完成' })], nodes()).created).toEqual([]);
    expect(canvasResultFromTools([toolMessage('y', { text, status: 'error' })], nodes()).created).toEqual([]);
  });

  it('is idempotent per tool call: replaying the same toolCallId reuses the placed nodes', async () => {
    const { tool, nodes } = setup();
    const first = await tool.execute('call_vgp_3', { nodeId: 'vid-src' });
    const count = nodes().length;
    const again = await tool.execute('call_vgp_3', { nodeId: 'vid-src' });
    expect(nodes()).toHaveLength(count);
    const a = first.details as { createdNodeIds: string[]; contactSheetNodeId: string; keyframeNodeIds: string[]; manifest: unknown };
    const b = again.details as typeof a & { reused?: boolean };
    expect(b.reused).toBe(true);
    expect(b.createdNodeIds).toEqual(a.createdNodeIds);
    expect(b.contactSheetNodeId).toBe(a.contactSheetNodeId);
    expect(b.keyframeNodeIds).toEqual(a.keyframeNodeIds);
    expect(b.manifest).toEqual(a.manifest);
    // 稳定 key：toolCallId + 镜头 id + 代表帧时间
    const keys = nodes().map(n => n.metadata.agentResultKey).filter(Boolean);
    expect(keys).toContain('call_vgp_3:contact-sheet');
    expect(keys.filter(k => /^call_vgp_3:shot_\d{2}@\d+\.\d{3}$/.test(String(k)))).toHaveLength(3);
    // 另一次调用照常新建
    await tool.execute('call_vgp_4', { nodeId: 'vid-src' });
    expect(nodes()).toHaveLength(count + 4);
  });
});
