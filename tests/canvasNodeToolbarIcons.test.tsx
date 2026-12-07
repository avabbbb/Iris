import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import type { WorkflowProject } from '../components/workflow/types';
import { WORKFLOW_QUICK_DROP_ORDER, WorkflowNodeToolbar } from '../components/workflow/WorkflowNodeToolbar';
import { NODE_TOOLBAR_METRICS, planNodeToolbar, type NodeToolbarSlot } from '../components/workflow/nodeToolbarLayout';
import { readFileSync } from 'node:fs';
import { setVideoPlayhead } from '../components/workflow/videoPlayhead';
import { loadWorkflowArtifact } from '../services/studio/artifactRegistry';
import { runWorkflowVideoExtractFrameOperation } from '../services/workflowVideoOperations';

vi.mock('../components/workflow/media', async importOriginal => ({
  ...(await importOriginal<typeof import('../components/workflow/media')>()),
  loadWorkflowMediaBlob: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
}));

const image = createWorkflowNode('img', 'image', { x: 0, y: 0 }, { href: 'data:image/png;base64,AA==', name: 'a.png', status: 'success' });
const video = createWorkflowNode('vid', 'video', { x: 0, y: 0 }, { href: 'data:video/mp4;base64,AA==', name: 'a.mp4', status: 'success' });
const quickNames = () => Array.from(screen.getByTestId('workflow-node-toolbar').querySelectorAll(':scope > button, :scope > a, :scope > .workflow-toolbar-menu > button')).map(el => el.getAttribute('aria-label')).filter(name => name !== '更多');

const generated = createWorkflowNode('gen', 'image', { x: 0, y: 0 }, { href: 'data:image/png;base64,AA==', name: 'g.png', status: 'success', prompt: '雨天街角' });
const labelOf = (el: Element) => el.querySelector('span:not(.workflow-tag-swatch)')?.textContent || null;

describe('canvas node toolbar · LibTV-style progressive disclosure (2026-12-04, replaces C1 icon-only)', () => {
  it('image node (2026-12-08, LibTV): 高清 / 扩图 / 重绘 / 抠图 / 打光 / 灰度 labelled, 「更多」, then 标签 / 裁剪 / 圈画 / 下载 / 全屏查看 as icons; the rest in 更多', () => {
    const onToggleGrayscale = vi.fn();
    render(<WorkflowNodeToolbar nodes={[image]} onCopy={vi.fn()} onDelete={vi.fn()} onTogglePin={vi.fn()} onSaveMedia={vi.fn()} onAnnotate={vi.fn()} onReplaceMedia={vi.fn()} onPreviewMedia={vi.fn()} onDiscussWithAgent={vi.fn()} onToggleGrayscale={onToggleGrayscale} imageTools={{ filter: vi.fn(), localCutoutQa: vi.fn(), upscale: vi.fn(), outpaint: vi.fn(), mask: vi.fn(), relight: vi.fn(), splitGrid: vi.fn(), crop: vi.fn() }} />);
    expect(quickNames()).toEqual(['高清放大', '扩图（扩展画面）', '重绘（蒙版编辑）', '本地抠图', '重新打光', '灰度图', '标签', '裁剪图片', '圈画', '下载', '全屏查看']);
    const toolbar = screen.getByTestId('workflow-node-toolbar');
    expect(toolbar).toHaveAttribute('role', 'group');
    expect(toolbar).toHaveAccessibleName('节点工具');
    // 常用动作带短文字，且短文字包含在可访问名里（WCAG 2.5.3 label in name）；图标动作只露图标、有 tooltip。
    const buttons = Array.from(toolbar.querySelectorAll(':scope > button')) as HTMLButtonElement[];
    expect(buttons.slice(0, 6).map(labelOf)).toEqual(['高清', '扩图', '重绘', '抠图', '打光', '灰度']);
    buttons.slice(0, 6).forEach(button => expect(button.getAttribute('aria-label')).toContain(labelOf(button)!));
    buttons.slice(6).forEach(button => { expect(labelOf(button)).toBeNull(); expect(button.getAttribute('title')).toBeTruthy(); });
    expect(screen.getByRole('button', { name: '更多' })).toHaveTextContent('更多');
    expect(within(toolbar).queryByRole('button', { name: '复制' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '灰度图' }));
    expect(onToggleGrayscale).toHaveBeenCalledWith('img');
    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    ['复制', '删除节点', '与 Agent 讨论', '收藏', '快速切分', '图片调色'].forEach(name => expect(screen.getByRole('menuitem', { name })).toBeInTheDocument());
  });

  it('灰度图 shows as pressed once the node is grayscale (click again restores colour)', () => {
    const grey = { ...image, metadata: { ...image.metadata, filters: { grayscale: 100 } } };
    render(<WorkflowNodeToolbar nodes={[grey]} onCopy={vi.fn()} onDelete={vi.fn()} onToggleGrayscale={vi.fn()} />);
    const button = screen.getByRole('button', { name: '灰度图' });
    expect(button.getAttribute('aria-pressed') === 'true' || button.className.includes('active') || button.dataset.active === 'true').toBe(true);
  });

  it('hides actions without a backend instead of rendering dead buttons', () => {
    render(<WorkflowNodeToolbar nodes={[image]} onCopy={vi.fn()} onDelete={vi.fn()} onTogglePin={vi.fn()} />);
    expect(quickNames()).toEqual(['标签', '下载']);
  });

  it('再生成 only on a generated image (prompt + success) and never on a 示例 node (the sample costs nothing)', () => {
    const onRun = vi.fn();
    const { unmount } = render(<WorkflowNodeToolbar nodes={[generated]} onCopy={vi.fn()} onDelete={vi.fn()} onRun={onRun} imageTools={{ filter: vi.fn() }} />);
    fireEvent.click(screen.getByRole('button', { name: '再生成' }));
    expect(onRun).toHaveBeenCalledWith('gen');
    unmount();
    const { unmount: unmount2 } = render(<WorkflowNodeToolbar nodes={[image]} onCopy={vi.fn()} onDelete={vi.fn()} onRun={onRun} />);
    expect(screen.queryByRole('button', { name: '再生成' })).toBeNull(); // 上传的图没有提示词
    unmount2();
    render(<WorkflowNodeToolbar nodes={[{ ...generated, metadata: { ...generated.metadata, sampleRole: 'naiwa-logo:logo' } }]} onCopy={vi.fn()} onDelete={vi.fn()} onRun={onRun} />);
    expect(screen.queryByRole('button', { name: '再生成' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    expect(screen.queryByRole('menuitem', { name: '再生成' })).toBeNull();
  });

  it('video node: 截取当前帧 / 剪辑 labelled, grabs the current playhead frame', () => {
    const extractFrame = vi.fn();
    setVideoPlayhead('vid', 7.25);
    render(<WorkflowNodeToolbar nodes={[video]} onCopy={vi.fn()} onDelete={vi.fn()} onTogglePin={vi.fn()} onSaveMedia={vi.fn()} onReplaceMedia={vi.fn()} onPreviewMedia={vi.fn()} videoTools={{ extractFrame, avSplit: vi.fn(), trim: vi.fn() }} />);
    expect(quickNames()).toEqual(['视频剪辑', '截取当前帧', '标签', '下载', '全屏查看']);
    // 2026-12-08：解析（反推提示词）排在剪辑之后，有媒体地址和处理函数时才出现。
    const toolbar = screen.getByTestId('workflow-node-toolbar');
    expect(Array.from(toolbar.querySelectorAll(':scope > button')).slice(0, 2).map(labelOf)).toEqual(['剪辑', '截取当前帧']);
    fireEvent.click(screen.getByRole('button', { name: '截取当前帧' }));
    expect(extractFrame).toHaveBeenCalledWith('vid', 'current', 7.25);
  });

  it('narrow node: drops labels, then moves the least-used actions into 更多 — never wider than the room it is given', () => {
    const tools = { outpaint: vi.fn(), localCutoutQa: vi.fn(), upscale: vi.fn(), splitGrid: vi.fn() };
    const props = { onCopy: vi.fn(), onDelete: vi.fn(), onTogglePin: vi.fn(), onAnnotate: vi.fn(), onPreviewMedia: vi.fn(), onRun: vi.fn(), imageTools: tools };
    // 320 宽的生成图（100%）：仍带文字，全屏 / 圈画 / 标签 / 再生成 先挪进「更多」。
    const { unmount } = render(<WorkflowNodeToolbar nodes={[generated]} {...props} availableWidth={368} />);
    expect(screen.getByTestId('workflow-node-toolbar')).toHaveClass('workflow-node-toolbar--labelled');
    expect(quickNames()).toEqual(['高清放大', '扩图（扩展画面）', '本地抠图', '下载']);
    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    expect(screen.getAllByRole('menuitem').slice(0, 4).map(item => item.getAttribute('aria-label'))).toEqual(['全屏查看', '圈画', '提示词', '再生成']);
    unmount();
    // 新手示例 70% 下 280 宽的节点（≈196px）：只露图标，最不常用的挪进「更多」。
    render(<WorkflowNodeToolbar nodes={[generated]} {...props} availableWidth={196 + 48} />);
    const bar = screen.getByTestId('workflow-node-toolbar');
    expect(bar).toHaveClass('workflow-node-toolbar--icons');
    bar.querySelectorAll(':scope > button').forEach(button => expect(labelOf(button)).toBeNull());
    expect(quickNames()).toEqual(['高清放大', '扩图（扩展画面）', '本地抠图', '再生成', '下载']);
  });

  it('2026-12-04: 添加到 Agent leads the image and video toolbars; 提示词 is a toolbar icon that flips the node', () => {
    const onAddToAgent = vi.fn();
    const flips: string[] = [];
    const onFlip = (event: Event) => flips.push((event as CustomEvent<string>).detail);
    window.addEventListener('iris:workflow-flip-prompt', onFlip);
    const { unmount } = render(<WorkflowNodeToolbar nodes={[generated]} onCopy={vi.fn()} onDelete={vi.fn()} onAddToAgent={onAddToAgent} imageTools={{ crop: vi.fn(), filter: vi.fn() }} />);
    expect(quickNames().slice(0, 2)).toEqual(['添加到 Agent', '裁剪图片']);
    fireEvent.click(screen.getByRole('button', { name: /添加到 Agent/ }));
    expect(onAddToAgent).toHaveBeenCalledWith(['gen']);
    fireEvent.click(screen.getByRole('button', { name: '提示词' }));
    expect(flips).toEqual(['gen']);
    unmount();
    window.removeEventListener('iris:workflow-flip-prompt', onFlip);
    render(<WorkflowNodeToolbar nodes={[video]} onCopy={vi.fn()} onDelete={vi.fn()} onAddToAgent={vi.fn()} videoTools={{ extractFrame: vi.fn(), trim: vi.fn() }} />);
    expect(quickNames().slice(0, 3)).toEqual(['添加到 Agent', '视频剪辑', '截取当前帧']);
  });

  it('planNodeToolbar: estimated width never exceeds the room (down to 「更多」 + two icons), labels only while ≥2 labelled fit', () => {
    const slots: NodeToolbarSlot[] = [
      { key: 'filter', text: '调色', kind: 'primary' }, { key: 'local-cutout-qa', text: '抠图', kind: 'primary' }, { key: 'upscale', text: '高清', kind: 'primary' }, { key: 'regenerate', text: '再生成', kind: 'primary' },
      { key: 'tag-menu', text: '标签', kind: 'icon' }, { key: 'annotate', text: '圈画', kind: 'icon' }, { key: 'download', text: '下载', kind: 'icon' }, { key: 'preview', text: '全屏查看', kind: 'icon' },
    ];
    expect(planNodeToolbar(slots, { moreText: '更多' })).toMatchObject({ labels: true, moved: [] });
    for (let room = 120; room <= 1200; room += 4) {
      const plan = planNodeToolbar(slots, { available: room, moreText: '更多', dropOrder: WORKFLOW_QUICK_DROP_ORDER });
      expect(plan.width, String(room)).toBeLessThanOrEqual(room);
      expect(plan.visible.length + plan.moved.length).toBe(slots.length);
      if (plan.labels) expect(plan.visible.filter(key => slots.find(slot => slot.key === key)!.kind === 'primary').length).toBeGreaterThanOrEqual(2);
    }
    // 宽度估算和样式对齐：36px 图标键、12px 字、外壳 4px 内边距、2px 间距。
    expect(NODE_TOOLBAR_METRICS).toMatchObject({ icon: 36, cjk: 12, gap: 2 });
    const css = readFileSync('styles/workflow.css', 'utf8');
    expect(css).toMatch(/\.workflow-node-toolbar-glass\.workflow-node-toolbar-glass \{ gap: 2px; \}/);
    expect(css).toMatch(/\.workflow-toolbar-labelled \{[^}]*font-size: 12px/);
  });

  it('2026-12-08 LibTV: the toolbar may be wider than the node — it only has to fit the canvas (min 120px)', () => {
    const workflow = readFileSync('components/workflow/InfiniteWorkflow.tsx', 'utf8');
    expect(workflow).toMatch(/availableWidth=\{Math\.max\(NODE_TOOLBAR_MIN_WIDTH, workflowWidth - 16\)\}/);
    expect(workflow).not.toMatch(/NODE_TOOLBAR_OVERHANG/);
    expect(workflow).toMatch(/const NODE_TOOLBAR_MIN_WIDTH = 120;/);
  });

  it('places the grabbed frame below the video, wired by an edge, and registers the artifact', async () => {
    let current: WorkflowProject = {
      id: 'p', title: 'p', nodes: [createWorkflowNode('v', 'video', { x: 100, y: 100 }, { storageKey: 'k', name: 'c.mp4', mimeType: 'video/mp4', status: 'success' })],
      connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots', agentSessions: [], activeAgentSessionId: null, createdAt: '', updatedAt: '', draftVersion: 1,
    };
    let i = 0;
    await runWorkflowVideoExtractFrameOperation('p', 'v', 'current', {
      getProject: () => current,
      onProjectChange: next => { current = next; },
      loadMedia: async () => new Blob(['v'], { type: 'video/mp4' }),
      ingestMedia: async (file: File) => ({ type: 'image' as const, storageKey: 'frame-key', name: file.name, mimeType: file.type, bytes: file.size, naturalWidth: 1280, naturalHeight: 720 }),
      executeVideoFrame: vi.fn().mockResolvedValue({ blob: new Blob(['f'], { type: 'image/png' }), width: 1280, height: 720 }),
      createId: () => `id-${i++}`,
    }, 3.5);
    const source = current.nodes.find(n => n.id === 'v')!;
    const frame = current.nodes.find(n => n.type === 'image')!;
    expect(frame.position.x).toBe(source.position.x);
    expect(frame.position.y).toBeGreaterThan(source.position.y + source.height);
    expect(current.connections).toEqual([expect.objectContaining({ fromNodeId: 'v', toNodeId: frame.id })]);
    expect(await loadWorkflowArtifact(frame.id)).toMatchObject({ kind: 'image', mimeType: 'image/png' });
  });
});
