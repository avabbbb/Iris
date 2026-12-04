import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { createWorkflowNode } from '../components/workflow/constants';
import { InfiniteWorkflow } from '../components/workflow/InfiniteWorkflow';
import { WorkflowNode } from '../components/workflow/WorkflowNode';
import { WorkflowImageToolDialogs } from '../components/workflow/WorkflowImageToolDialogs';
import { WorkflowGenerationCapabilitiesProvider } from '../components/workflow/WorkflowConfigPanel';
import { workflowMediaStorage } from '../components/workflow/storage';
import type { WorkflowProject } from '../components/workflow/types';
import * as imageToolService from '../services/workflowImageOperations';

function overflowAction(name: string) {
  const promoted = screen.queryAllByRole('button', { name })[0];
  if (promoted) return promoted;
  const more = screen.queryAllByRole('button', { name: '更多' }).find(button => button.getAttribute('aria-expanded') !== 'true');
  if (more) fireEvent.click(more);
  return screen.getByRole('menuitem', { name });
}

const image = createWorkflowNode('image', 'image', { x: 0, y: 0 }, { href: 'data:image/png;base64,AA==', mimeType: 'image/png', filters: { brightness: 120 } });

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await workflowMediaStorage.clear();
});

function ImageHarness({ initial }: { initial: WorkflowProject }) {
  const [project, setProject] = useState(initial);
  const output = project.nodes.find(node => node.type !== 'operation' && (node.metadata.operation || node.metadata.sourceOperationNodeId));
  return <WorkflowGenerationCapabilitiesProvider>
    <InfiniteWorkflow project={project} updateProject={patch => setProject(current => ({ ...current, ...patch }))} onRunNode={vi.fn()} />
    <output
      data-testid="image-harness-state"
      data-operation-count={project.nodes.filter(node => node.type === 'operation').length}
      data-result-count={project.nodes.filter(node => node.type !== 'operation' && node.metadata.operation).length}
      data-output-storage-key={output?.metadata.storageKey || ''}
      data-connection-count={project.connections.length}
    />
  </WorkflowGenerationCapabilitiesProvider>;
}

function imageProject(filters: WorkflowProject['nodes'][number]['metadata']['filters'] = {}) {
  return {
    id: 'image-project', title: '图片工具', nodes: [{ ...image, metadata: { ...image.metadata, filters } }], connections: [], selectedNodeIds: ['image'], viewport: { x: 0, y: 0, k: 1 }, backgroundMode: 'dots' as const,
    agentSessions: [], activeAgentSessionId: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  } satisfies WorkflowProject;
}

function imageNode(id: string, x: number) {
  return { ...image, id, position: { x, y: 0 }, metadata: { ...image.metadata, name: id } };
}

describe('workflow image tools UI', () => {
  it('renders persisted filters on image nodes', () => {
    render(<WorkflowNode node={image} selected onPointerDown={vi.fn()} onConnectStart={vi.fn()} onResizeStart={vi.fn()} onChangeText={vi.fn()} onChangeMetadata={vi.fn()} onRun={vi.fn()} onContextMenu={vi.fn()} onReplaceMedia={vi.fn()} onRemoveMedia={vi.fn()} />);
    expect(screen.getByRole('img')).toHaveStyle({ filter: 'brightness(1.2)' });
  });

  it('supports keyboard selection, context menu, connection, and resize actions', () => {
    const onKeyboardSelect = vi.fn();
    const onKeyboardContextMenu = vi.fn();
    const onKeyboardConnectStart = vi.fn();
    const onKeyboardConnectTarget = vi.fn();
    const onKeyboardResize = vi.fn();
    render(<WorkflowNode
      node={image}
      selected={false}
      language="en"
      onPointerDown={vi.fn()}
      onConnectStart={vi.fn()}
      onResizeStart={vi.fn()}
      onChangeText={vi.fn()}
      onChangeMetadata={vi.fn()}
      onRun={vi.fn()}
      onContextMenu={vi.fn()}
      onReplaceMedia={vi.fn()}
      onRemoveMedia={vi.fn()}
      onKeyboardSelect={onKeyboardSelect}
      onKeyboardContextMenu={onKeyboardContextMenu}
      onKeyboardConnectStart={onKeyboardConnectStart}
      onKeyboardConnectTarget={onKeyboardConnectTarget}
      onKeyboardResize={onKeyboardResize}
    />);

    const node = screen.getByRole('group', { name: '图片 workflow node' });
    node.focus();
    fireEvent.keyDown(node, { key: 'Enter' });
    fireEvent.keyDown(node, { key: 'ContextMenu' });
    fireEvent.click(screen.getByRole('button', { name: `Connect from ${image.title}` }));
    fireEvent.click(screen.getByRole('button', { name: `Connect to ${image.title}` }));
    fireEvent.keyDown(screen.getByRole('button', { name: `Resize ${image.title}` }), { key: 'ArrowRight', shiftKey: true });

    expect(onKeyboardSelect).toHaveBeenCalledOnce();
    expect(onKeyboardContextMenu).toHaveBeenCalledOnce();
    expect(onKeyboardConnectStart).toHaveBeenCalledOnce();
    expect(onKeyboardConnectTarget).toHaveBeenCalledOnce();
    expect(onKeyboardResize).toHaveBeenCalledWith(64, 0);
  });

  it('opens crop, filter, upscale, outpaint, mask and split interfaces with real confirmations', () => {
    const onConfirm = vi.fn();
    const { rerender } = render(<WorkflowImageToolDialogs tool={{ kind: 'crop', nodeId: 'image' }} node={image} mediaUrl={image.metadata.href!} busy={false} error={null} onClose={vi.fn()} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: '应用裁剪' }));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ kind: 'crop', crop: expect.any(Object) }));
    for (const [kind, action] of [['filter', '完成调色'], ['upscale', '开始放大'], ['outpaint', '开始扩展'], ['mask', 'AI 修改'], ['split', '拆分图层']] as const) {
      rerender(<WorkflowImageToolDialogs tool={{ kind, nodeId: 'image' }} node={image} mediaUrl={image.metadata.href!} busy={false} error={null} onClose={vi.fn()} onConfirm={onConfirm} />);
      expect(screen.getByRole('button', { name: action })).toBeInTheDocument();
    }
  }, 15_000);

  it('streams filter changes to the canonical node and keeps submit single-shot while busy', () => {
    const onPreview = vi.fn();
    const onConfirm = vi.fn();
    const view = render(<WorkflowImageToolDialogs tool={{ kind: 'filter', nodeId: 'image' }} node={image} mediaUrl={image.metadata.href!} busy={false} error={null} onClose={vi.fn()} onPreview={onPreview} onConfirm={onConfirm} />);
    fireEvent.change(document.querySelector('.image-filter-panel input[type="range"]')!, { target: { value: '130' } });
    expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({ brightness: 130 }));
    const submit = screen.getByRole('button', { name: '完成调色' });
    fireEvent.click(submit);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    view.rerender(<WorkflowImageToolDialogs tool={{ kind: 'filter', nodeId: 'image' }} node={image} mediaUrl={image.metadata.href!} busy error={null} onClose={vi.fn()} onPreview={onPreview} onConfirm={onConfirm} />);
    expect(screen.getByRole('button', { name: /完成调色/ })).toBeDisabled();
  });

  it('previews filters on the canvas, confirms one history entry, and restores them on cancel', async () => {
    render(<ImageHarness initial={imageProject()} />);
    fireEvent.click(overflowAction('图片调色'));
    fireEvent.change(document.querySelector('.image-filter-panel input[type="range"]')!, { target: { value: '135' } });
    await waitFor(() => expect(screen.getByRole('img', { name: '图片' })).toHaveStyle({ filter: 'brightness(1.35)' }));
    expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '完成调色' }));
    expect(screen.getByRole('button', { name: '撤销' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(screen.getByRole('img', { name: '图片' }).style.filter).toBe('');

    fireEvent.click(overflowAction('图片调色'));
    fireEvent.change(document.querySelector('.image-filter-panel input[type="range"]')!, { target: { value: '145' } });
    fireEvent.click(document.querySelector('.image-filter-panel button')!);
    await waitFor(() => expect(screen.getByRole('img', { name: '图片' }).style.filter).toBe(''));
    expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled();
  }, 15_000);

  it('crops as source -> result node directly, keeps the source untouched, and undoes the whole action', async () => {
    class TestImage {
      naturalWidth = 800; naturalHeight = 600; onload: null | (() => void) = null; onerror = null;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    }
    vi.stubGlobal('Image', TestImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['crop'], { type: 'image/png' })));
    render(<ImageHarness initial={imageProject()} />);
    fireEvent.click(overflowAction('裁剪图片'));
    fireEvent.click(screen.getByRole('button', { name: '应用裁剪' }));
    const state = screen.getByTestId('image-harness-state');
    await waitFor(() => expect(state).toHaveAttribute('data-output-storage-key', expect.stringMatching(/^workflow-media-/)));
    expect(state).toHaveAttribute('data-connection-count', '1');
    expect(state).toHaveAttribute('data-operation-count', '0');
    expect(state).toHaveAttribute('data-result-count', '1');
    expect(document.querySelector('[data-workflow-node-id="image"]')).toHaveStyle({ width: '340px', height: '240px' });
    const imageNodes = document.querySelectorAll<HTMLElement>('.workflow-node--image');
    expect(imageNodes).toHaveLength(2);
    expect(imageNodes[1]).toHaveStyle({ width: '420px', height: '315px' });
    expect(screen.queryByTestId('workflow-operation-card')).not.toBeInTheDocument();
    const stored = state.getAttribute('data-output-storage-key');
    expect(await workflowMediaStorage.get(stored!)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    await waitFor(() => {
      expect(state).toHaveAttribute('data-result-count', '0');
      expect(state).toHaveAttribute('data-connection-count', '0');
      expect(document.querySelectorAll('.workflow-node--image')).toHaveLength(1);
    });
  }, 15_000);

  it('does not report success or add history after a project switch makes the provider result stale', async () => {
    let finish!: (value: imageToolService.WorkflowImageToolOutcome) => void;
    vi.spyOn(imageToolService, 'runWorkflowRemoveBackgroundOperation').mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const projectA = imageProject();
    const projectB = { ...imageProject(), id: 'other-project', nodes: [], selectedNodeIds: [] };
    const view = render(<WorkflowGenerationCapabilitiesProvider><InfiniteWorkflow project={projectA} updateProject={vi.fn()} onRunNode={vi.fn()} /></WorkflowGenerationCapabilitiesProvider>);
    fireEvent.click(overflowAction('移除背景'));
    await waitFor(() => expect(imageToolService.runWorkflowRemoveBackgroundOperation).toHaveBeenCalled());
    view.rerender(<WorkflowGenerationCapabilitiesProvider><InfiniteWorkflow project={projectB} updateProject={vi.fn()} onRunNode={vi.fn()} /></WorkflowGenerationCapabilitiesProvider>);
    finish({ status: 'stale', project: projectB });
    expect(screen.queryByText('背景移除完成')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled();
  });

  it('keeps one image-tool transaction so pending node A blocks node B and records only A origin', async () => {
    let finish!: (value: imageToolService.WorkflowImageToolOutcome) => void;
    let runtime!: imageToolService.WorkflowImageOperationRuntime;
    vi.spyOn(imageToolService, 'runWorkflowRemoveBackgroundOperation').mockImplementation((_projectId, _nodeId, nextRuntime) => {
      runtime = nextRuntime;
      return new Promise(resolve => { finish = resolve; });
    });
    const project = { ...imageProject(), nodes: [imageNode('image-a', 0), imageNode('image-b', 440)], selectedNodeIds: ['image-a'] };
    render(<ImageHarness initial={project} />);

    fireEvent.click(overflowAction('移除背景'));
    fireEvent.pointerDown(document.querySelector('[data-workflow-node-id="image-b"]')!, { button: 0, pointerId: 2, clientX: 520, clientY: 120 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 520, clientY: 120 });
    const filterButton = (await screen.findAllByRole('button', { name: '更多' }), overflowAction('图片调色'));
    expect(filterButton).toBeDisabled();
    fireEvent.click(filterButton);
    // 调色对话框没开（「图片调色」文字本身可能留在「更多」菜单里，所以看对话框的预览图）。
    expect(screen.queryByAltText('滤镜预览')).not.toBeInTheDocument();
    expect(imageToolService.runWorkflowRemoveBackgroundOperation).toHaveBeenCalledTimes(1);
    expect(imageToolService.runWorkflowRemoveBackgroundOperation).toHaveBeenCalledWith(project.id, 'image-a', expect.any(Object));

    const completed = { ...project, nodes: project.nodes.map(node => node.id === 'image-a' ? { ...node, metadata: { ...node.metadata, href: 'data:image/png;base64,BB==' } } : node) };
    await act(async () => {
      runtime.onProjectChange(completed);
      finish({ status: 'committed', project: completed });
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByText('背景移除完成')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(document.querySelector('[data-workflow-node-id="image-a"] img')).toHaveAttribute('src', image.metadata.href);
  }, 15_000);

  it('does not let an old transaction finally release a newer project transaction', async () => {
    const pending = new Map<string, (value: imageToolService.WorkflowImageToolOutcome) => void>();
    vi.spyOn(imageToolService, 'runWorkflowRemoveBackgroundOperation').mockImplementation(projectId => new Promise(resolve => { pending.set(projectId, resolve); }));
    const projectA = { ...imageProject(), id: 'project-a', nodes: [imageNode('image-a', 0)], selectedNodeIds: ['image-a'] };
    const projectB = { ...imageProject(), id: 'project-b', nodes: [imageNode('image-b', 0)], selectedNodeIds: ['image-b'] };
    const view = render(<WorkflowGenerationCapabilitiesProvider><InfiniteWorkflow project={projectA} updateProject={vi.fn()} onRunNode={vi.fn()} /></WorkflowGenerationCapabilitiesProvider>);
    fireEvent.click(overflowAction('移除背景'));

    view.rerender(<WorkflowGenerationCapabilitiesProvider><InfiniteWorkflow project={projectB} updateProject={vi.fn()} onRunNode={vi.fn()} /></WorkflowGenerationCapabilitiesProvider>);
    fireEvent.click(overflowAction('移除背景'));
    expect(imageToolService.runWorkflowRemoveBackgroundOperation).toHaveBeenCalledTimes(2);
    await act(async () => {
      pending.get('project-a')?.({ status: 'stale', project: projectA });
      await Promise.resolve();
    });

    const filterButton = overflowAction('图片调色');
    expect(filterButton).toBeDisabled();
    fireEvent.click(filterButton);
    expect(screen.queryByAltText('滤镜预览')).not.toBeInTheDocument();
    await act(async () => { pending.get('project-b')?.({ status: 'stale', project: projectB }); });
  }, 15_000);
});
