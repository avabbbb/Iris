// 新手示例「用奶蛙做一个 LOGO」守卫（2026-12-04）：同一套奶家人向导 / 进度 / 奶蛙在场 / 等你确认 / 斜叠多结果，
// 全程脚本回放（预先做好的结果，不调用模型），每个节点与结果都标「示例」，最后设为项目封面。
import { act, fireEvent, render, screen } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latestProjectMedia } from '../components/home/homeModel';
import { nodeAlternates, usesAlternateStack } from '../components/workflow/batchAlternates';
import type { ChoreographyHostCallbacks } from '../components/workflow/naiFamilyOnboardingChoreographer';
import {
  SAMPLE_LOGO_AGENT_ID,
  SAMPLE_LOGO_TIMING,
  advanceSampleLogoTutorial,
  armSampleLogoTutorial,
  isSampleLogoCanvas,
  noteSampleLogoNodes,
  resetSampleLogoTutorial,
  sampleLogoTutorialStep,
} from '../components/workflow/naiFamilySampleLogoTrack';
import { NaiFamilyHudOverlay } from '../components/workflow/NaiFamilyHudOverlay';
import { SAMPLE_LOGO_FACES, buildSampleCanvasSeed, sampleLogoMarkFile } from '../components/workflow/templates';
import type { WorkflowDocumentOperation, WorkflowNode } from '../components/workflow/types';
import { useNaiFamilyChoreographyStore } from '../stores/useNaiFamilyChoreographyStore';
import { runNaiwaApproval, useNaiwaPresenceStore } from '../stores/useNaiwaPresenceStore';

const root = join(__dirname, '..');

function makeHost(initial: WorkflowNode[]) {
  let nodes = initial.map(node => ({ ...node, metadata: { ...node.metadata } }));
  const connections: Array<{ from: string; to: string }> = [];
  const applyOps = vi.fn((ops: WorkflowDocumentOperation[]) => {
    for (const op of ops) {
      if (op.type === 'add_node') nodes = [...nodes, op.node];
      else if (op.type === 'connect_nodes') connections.push({ from: op.fromNodeId, to: op.toNodeId });
      else if (op.type === 'update_node') nodes = nodes.map(node => (node.id === op.id ? { ...node, ...(op.patch || {}), metadata: { ...node.metadata, ...(op.metadata || {}) } } : node));
    }
    return true;
  });
  const host: ChoreographyHostCallbacks = {
    language: 'zho',
    getNodes: () => nodes,
    applyOps,
    selectNodes: vi.fn(),
    focusBounds: vi.fn(),
    focusNode: vi.fn(),
    askAgentAt: vi.fn(),
    discussWithAgent: vi.fn(),
    pickOwnImageFile: vi.fn(),
    setNotice: vi.fn(),
    collapseAlternates: vi.fn(),
  };
  return { host, nodes: () => nodes, setNodes: (next: WorkflowNode[]) => { nodes = next; }, connections, applyOps };
}

beforeEach(() => {
  vi.useFakeTimers();
  useNaiFamilyChoreographyStore.getState().setProjectScope('sample-p');
});
afterEach(() => {
  resetSampleLogoTutorial();
  useNaiFamilyChoreographyStore.setState({ projectId: null });
  useNaiFamilyChoreographyStore.getState().resetVisuals();
  vi.useRealTimers();
});

describe('新手示例 · 用奶蛙做一个 LOGO', () => {
  it('ships the user’s own photo and three marks (each with a white-on-dark copy) as sample assets', () => {
    expect(existsSync(join(root, 'public/assets/samples/naiwa-logo/photo.webp'))).toBe(true);
    for (const face of SAMPLE_LOGO_FACES) {
      expect(existsSync(join(root, 'public/assets/samples/naiwa-logo', sampleLogoMarkFile(face))), face).toBe(true);
      expect(existsSync(join(root, 'public/assets/samples/naiwa-logo', sampleLogoMarkFile(face, true))), `${face} dark`).toBe(true);
    }
  });

  it('runs upload → ask → thinking/working → 等你确认 → three results in the AlternatesStack → pick → project cover, all labelled 示例', () => {
    const seed = buildSampleCanvasSeed('zho');
    expect(isSampleLogoCanvas(seed.nodes)).toBe(true);
    const h = makeHost(seed.nodes);
    render(<NaiFamilyHudOverlay projectId="sample-p" nodes={[]} language="zho" onAction={action => { if (action === 'sample-logo:next') advanceSampleLogoTutorial(h.host); }} />);

    act(() => { armSampleLogoTutorial(h.host, 'sample-p'); });
    expect(sampleLogoTutorialStep()).toBe('upload');
    expect(screen.getByTestId('naifamily-guide-bubble')).toHaveTextContent('示例：用奶蛙做一个 LOGO');
    expect(screen.getByTestId('naifamily-guide-primary')).toHaveTextContent('Tab');
    expect(screen.getByTestId('naifamily-progress-pill')).toHaveTextContent('上传照片');

    fireEvent.click(screen.getByTestId('naifamily-guide-primary'));
    expect(sampleLogoTutorialStep()).toBe('ask');
    expect(screen.getByTestId('naifamily-guide-quote')).toHaveTextContent('把奶蛙做成极简黑白 logo');

    fireEvent.click(screen.getByTestId('naifamily-guide-primary'));
    expect(sampleLogoTutorialStep()).toBe('working');
    expect(useNaiwaPresenceStore.getState().agents[SAMPLE_LOGO_AGENT_ID]?.state).toBe('thinking');
    expect(screen.queryByTestId('naifamily-guide-primary')).toBeNull(); // 在做的时候没有按钮

    act(() => { vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.think); });
    const logo = h.nodes().find(node => node.metadata.sampleRole === 'naiwa-logo:logo')!;
    expect(logo.title).toBe('示例 · 奶蛙 logo');
    expect(logo.metadata.href).toBeUndefined();
    expect(h.connections).toContainEqual({ from: seed.nodes[0].id, to: logo.id });
    expect(useNaiwaPresenceStore.getState().agents[SAMPLE_LOGO_AGENT_ID]?.target).toEqual({ nodeId: logo.id });

    act(() => { vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.work + 600); });
    expect(sampleLogoTutorialStep()).toBe('approval');
    const waiting = useNaiwaPresenceStore.getState().agents[SAMPLE_LOGO_AGENT_ID]!;
    expect(waiting.state).toBe('approval');
    expect(waiting.approval?.detail).toMatch(/示例.*不调用模型、不花钱/);
    expect(waiting.approval!.detail!.length).toBeLessThanOrEqual(16); // 一行说完
    // 「改一下」/「先不」只说明，不往前走；「确认」才出结果。
    act(() => { runNaiwaApproval(SAMPLE_LOGO_AGENT_ID, 'revise'); runNaiwaApproval(SAMPLE_LOGO_AGENT_ID, 'decline'); });
    expect(sampleLogoTutorialStep()).toBe('approval');
    act(() => { expect(runNaiwaApproval(SAMPLE_LOGO_AGENT_ID, 'confirm')).toBe(true); });
    act(() => { vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.finish); });

    expect(sampleLogoTutorialStep()).toBe('pick');
    const filled = h.nodes().find(node => node.id === logo.id)!;
    expect(filled.metadata.href).toMatch(/mark-neutral\.webp$/);
    expect(usesAlternateStack(filled)).toBe(true);
    expect(nodeAlternates(filled).map(item => item.metadata.href?.match(/mark-(\w+)\.webp/)?.[1])).toEqual(['thinking', 'laughing']);
    expect(nodeAlternates(filled).every(item => item.title?.startsWith('示例'))).toBe(true);

    // 在斜叠卡里「设为首图」= 换了 mediaVariantId 与媒体：当作选定，旁边放深色背景版。
    const thinking = nodeAlternates(filled)[0];
    h.setNodes(h.nodes().map(node => (node.id === logo.id ? { ...node, metadata: { ...node.metadata, ...thinking.metadata, mediaVariantId: thinking.id } } : node)));
    act(() => { noteSampleLogoNodes(h.host, h.nodes()); });
    expect(sampleLogoTutorialStep()).toBe('finish');
    const dark = h.nodes().find(node => node.metadata.sampleRole === 'naiwa-logo:dark')!;
    expect(dark.title).toBe('示例 · 深色背景版');
    expect(dark.metadata.href).toMatch(/mark-thinking-dark\.webp$/);
    // 向导从不替你选中节点（不弹提示词条压住向导卡）；选定后斜叠卡收起；每次移视图都限定 70%–100%。
    expect(vi.mocked(h.host.selectNodes).mock.calls.every(([ids]) => ids.length === 0)).toBe(true);
    expect(h.host.collapseAlternates).toHaveBeenCalledWith(logo.id);
    expect(vi.mocked(h.host.focusBounds).mock.calls.length).toBeGreaterThanOrEqual(3);
    for (const [, zoom] of vi.mocked(h.host.focusBounds).mock.calls) expect(zoom).toEqual({ min: 0.7, max: 1 });
    expect(dark.position.x).toBeGreaterThan(filled.position.x + filled.width); // 深色版在右边
    expect(screen.getByTestId('naifamily-guide-secondary')).toHaveTextContent('导出');

    fireEvent.click(screen.getByTestId('naifamily-guide-primary'));
    expect(sampleLogoTutorialStep()).toBe('done');
    expect(h.nodes().find(node => node.id === dark.id)?.metadata.projectCover).toBe(true); // 暗色界面：封面用深色背景版
    expect(latestProjectMedia({ nodes: h.nodes() })).toMatchObject({ fit: 'contain', href: expect.stringMatching(/mark-thinking-dark\.webp$/) });
    expect(h.nodes().every(node => node.title.startsWith('示例'))).toBe(true);
  });

  it('reopening a finished sample canvas lands on the last step instead of replaying', () => {
    const seed = buildSampleCanvasSeed('zho');
    const h = makeHost(seed.nodes);
    armSampleLogoTutorial(h.host, 'sample-p');
    advanceSampleLogoTutorial(h.host);
    advanceSampleLogoTutorial(h.host);
    vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.think + SAMPLE_LOGO_TIMING.work);
    runNaiwaApproval(SAMPLE_LOGO_AGENT_ID, 'confirm');
    vi.advanceTimersByTime(SAMPLE_LOGO_TIMING.finish);
    advanceSampleLogoTutorial(h.host);
    advanceSampleLogoTutorial(h.host);
    resetSampleLogoTutorial();
    armSampleLogoTutorial(h.host, 'sample-p');
    expect(sampleLogoTutorialStep()).toBe('done');
    expect(useNaiwaPresenceStore.getState().agents[SAMPLE_LOGO_AGENT_ID]).toBeUndefined();
  });

  it('is scripted: no model / agent run / network calls in the track; reuses the shared guide, presence and alternates machinery', () => {
    const track = readFileSync(join(root, 'components/workflow/naiFamilySampleLogoTrack.ts'), 'utf8');
    expect(track).not.toMatch(/\bfetch\(|runAgent|requestGeneration|providerCall|runWorkflowNode/);
    expect(track).toMatch(/useNaiFamilyChoreographyStore/);
    expect(track).toMatch(/useNaiwaPresenceStore/);
    expect(track).toMatch(/alternates/);
    const workflow = readFileSync(join(root, 'components/workflow/InfiniteWorkflow.tsx'), 'utf8');
    expect(workflow).toMatch(/isSampleLogoCanvas\(project\.nodes\)/);
    expect(workflow).toMatch(/const seed = buildSampleCanvasSeed\(language\)/); // 空画布「打开示例」与首页同一份示例
  });

  it('the pending result node says 示例 · 等奶蛙出图 (no upload CTA), legibly at the tutorial’s 70% framing', () => {
    const node = readFileSync(join(root, 'components/workflow/WorkflowNode.tsx'), 'utf8');
    expect(node).toMatch(/sampleRole === 'naiwa-logo:logo'[\s\S]{0,200}workflow-node__empty is-pending[\s\S]{0,120}示例 · 等奶蛙出图/);
    const css = readFileSync(join(root, 'styles/glass.css'), 'utf8');
    expect(Number(css.match(/\.workflow-node__empty\.is-pending \{ font-size: (\d+)px/)?.[1])).toBeGreaterThanOrEqual(14);
    // 进度胶囊在顶栏下方
    expect(readFileSync(join(root, 'styles/naiwaSprite.css'), 'utf8')).toMatch(/\.nf-progress-pill \{[^}]*top: calc\(var\(--topbar-h, 48px\) \+ 8px\)/);
  });
});
