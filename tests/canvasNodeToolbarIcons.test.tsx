import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import type { WorkflowProject } from '../components/workflow/types';
import { WorkflowNodeToolbar } from '../components/workflow/WorkflowNodeToolbar';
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

describe('canvas C1 · icon-only node toolbar', () => {
  it('image node shows 标签 / 收藏 / 快速切分 / 圈画 / 下载 / 全屏查看 as icons (TapNow order), rest in ⋯', () => {
    render(<WorkflowNodeToolbar nodes={[image]} onCopy={vi.fn()} onDelete={vi.fn()} onTogglePin={vi.fn()} onSaveMedia={vi.fn()} onAnnotate={vi.fn()} onReplaceMedia={vi.fn()} onPreviewMedia={vi.fn()} onDiscussWithAgent={vi.fn()} imageTools={{ splitGrid: vi.fn(), crop: vi.fn() }} />);
    expect(quickNames()).toEqual(['标签', '收藏', '快速切分', '圈画', '下载', '全屏查看']);
    const toolbar = screen.getByTestId('workflow-node-toolbar');
    // icon-only: no visible text labels inside the quick buttons, but every one has a tooltip.
    toolbar.querySelectorAll(':scope > button').forEach(button => {
      expect(button.querySelector('span')).toBeNull();
      expect(button.getAttribute('title')).toBeTruthy();
    });
    expect(within(toolbar).queryByRole('button', { name: '复制' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    expect(screen.getByRole('menuitem', { name: '复制' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: '删除节点' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: '与 Agent 讨论' })).toBeInTheDocument();
  });

  it('hides actions without a backend instead of rendering dead icons', () => {
    render(<WorkflowNodeToolbar nodes={[image]} onCopy={vi.fn()} onDelete={vi.fn()} onTogglePin={vi.fn()} />);
    expect(quickNames()).toEqual(['标签', '下载']);
  });

  it('video node grabs the current playhead frame from the icon row', () => {
    const extractFrame = vi.fn();
    setVideoPlayhead('vid', 7.25);
    render(<WorkflowNodeToolbar nodes={[video]} onCopy={vi.fn()} onDelete={vi.fn()} onTogglePin={vi.fn()} onSaveMedia={vi.fn()} onReplaceMedia={vi.fn()} onPreviewMedia={vi.fn()} videoTools={{ extractFrame, avSplit: vi.fn() }} />);
    expect(quickNames()).toEqual(['标签', '收藏', '截取当前帧', '下载', '全屏查看']);
    fireEvent.click(screen.getByRole('button', { name: '截取当前帧' }));
    expect(extractFrame).toHaveBeenCalledWith('vid', 'current', 7.25);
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
