// C2 守卫：生成节点原地翻面看 / 改提示词（TapNow 显示提示词 ⇄ 回到图片），不在旁边浮大输入框。
import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { WorkflowNode } from '../components/workflow/WorkflowNode';
import { PROMPT_FLIP_HALF_MS, WORKFLOW_FLIP_PROMPT_EVENT, workflowNodeHasPromptFace } from '../components/workflow/WorkflowNodePromptFace';

// 2026-12-04：图上不再有「提示词」小标；入口是节点工具条「提示词」，它发 WORKFLOW_FLIP_PROMPT_EVENT（detail = nodeId）。
const flipFromToolbar = (id = 'img-gen') => act(() => { window.dispatchEvent(new CustomEvent(WORKFLOW_FLIP_PROMPT_EVENT, { detail: id })); });

const generated = createWorkflowNode('img-gen', 'image', { x: 0, y: 0 }, { href: 'data:image/png;base64,AA==', name: 'a.png', status: 'success', prompt: '橘白小猫，夜景，暖灯' });

function renderNode(node = generated, onChangeMetadata = vi.fn()) {
  render(<WorkflowNode
    node={node}
    selected
    onPointerDown={vi.fn()}
    onConnectStart={vi.fn()}
    onResizeStart={vi.fn()}
    onChangeText={vi.fn()}
    onChangeMetadata={onChangeMetadata}
    onRun={vi.fn()}
    onContextMenu={vi.fn()}
    onReplaceMedia={vi.fn()}
    onRemoveMedia={vi.fn()}
  />);
  return onChangeMetadata;
}

afterEach(() => { vi.useRealTimers(); });

describe('C2 · prompt flip card on generated nodes', () => {
  it('only image / video nodes with media and a prompt have a back face', () => {
    expect(workflowNodeHasPromptFace(generated, true)).toBe(true);
    expect(workflowNodeHasPromptFace(generated, false)).toBe(false);
    expect(workflowNodeHasPromptFace({ ...generated, metadata: { ...generated.metadata, prompt: '  ' } }, true)).toBe(false);
    expect(workflowNodeHasPromptFace({ ...generated, type: 'text' }, true)).toBe(false);
  });

  it('flips in place: toolbar 提示词 → back face with the prompt, edits write metadata.prompt, 回到图片 flips back', () => {
    vi.useFakeTimers();
    const onChangeMetadata = renderNode();
    expect(screen.queryByTestId('workflow-node-prompt-face')).toBeNull();
    flipFromToolbar();
    const body = document.querySelector('.workflow-node__body')!;
    expect(body.getAttribute('data-flip')).toBe('out');
    act(() => { vi.advanceTimersByTime(PROMPT_FLIP_HALF_MS); });
    expect(body.getAttribute('data-flip')).toBe('in');
    expect(body.getAttribute('data-face')).toBe('prompt');
    // 背面在节点盒子里面（原地），不是画布上的浮层。
    const face = screen.getByTestId('workflow-node-prompt-face');
    expect(body.contains(face)).toBe(true);
    const area = screen.getByRole('textbox', { name: '提示词' }) as HTMLTextAreaElement;
    expect(area.value).toBe('橘白小猫，夜景，暖灯');
    expect(screen.getByRole('button', { name: /复制提示词/ })).toBeInTheDocument();
    fireEvent.change(area, { target: { value: '橘白小猫，白天，杂志感' } });
    fireEvent.click(screen.getByTestId('workflow-node-flip-back'));
    expect(onChangeMetadata).toHaveBeenCalledWith(expect.objectContaining({ prompt: '橘白小猫，白天，杂志感' }));
    act(() => { vi.advanceTimersByTime(PROMPT_FLIP_HALF_MS * 2); });
    expect(screen.queryByTestId('workflow-node-prompt-face')).toBeNull();
    expect(body.getAttribute('data-flip')).toBeNull();
  });

  it('Esc on the back face flips back', () => {
    vi.useFakeTimers();
    renderNode();
    flipFromToolbar();
    act(() => { vi.advanceTimersByTime(PROMPT_FLIP_HALF_MS * 2); });
    fireEvent.keyDown(screen.getByRole('textbox', { name: '提示词' }), { key: 'Escape' });
    act(() => { vi.advanceTimersByTime(PROMPT_FLIP_HALF_MS * 2); });
    expect(screen.queryByTestId('workflow-node-prompt-face')).toBeNull();
  });

  it('no 提示词 chip on the image surface (2026-12-04); a node without a prompt ignores the flip event', () => {
    renderNode();
    expect(screen.queryByTestId('workflow-node-flip-prompt')).toBeNull();
    expect(document.querySelector('.workflow-node__flip')).toBeNull();
  });

  it('a node without a prompt does not flip', () => {
    vi.useFakeTimers();
    renderNode({ ...generated, metadata: { ...generated.metadata, prompt: undefined } });
    flipFromToolbar();
    act(() => { vi.advanceTimersByTime(PROMPT_FLIP_HALF_MS * 2); });
    expect(screen.queryByTestId('workflow-node-prompt-face')).toBeNull();
  });

  it('flip is a 320ms rotateY that reduced motion skips', () => {
    const css = readFileSync('styles/workflowNodePromptFace.css', 'utf8');
    expect(PROMPT_FLIP_HALF_MS * 2).toBe(320);
    expect(css).toMatch(/rotateY\(90deg\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*data-flip\][\s\S]*animation: none/);
  });
});
