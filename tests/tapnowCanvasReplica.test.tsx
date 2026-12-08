import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { WorkflowCreateMenu, WORKFLOW_CREATE_OPTIONS } from '../components/workflow/WorkflowCreateMenu';
import { workflowNodeTypeBadge } from '../components/workflow/WorkflowNode';
import { WorkflowNodeToolbar } from '../components/workflow/WorkflowNodeToolbar';
import { WorkflowMiniMap } from '../components/workflow/WorkflowMiniMap';
import { CanvasSelectionChips, canvasSelectionReferenceNodes } from '../components/agent/CanvasSelectionChips';

const css = readFileSync('styles/workflow.css', 'utf8');
const image = createWorkflowNode('img', 'image', { x: 0, y: 0 }, { href: 'data:image/png;base64,AA==', name: 'a.png', status: 'success' });

describe('TapNow canvas replica · 选中 / 悬停 / 添加', () => {
  it('添加 panel: 文本 T / 图片 I / 视频 V / 音频 A / 上传 U, letter keys create directly', () => {
    // 2026-12-08：「代码动画」不在添加面板里。
    expect(WORKFLOW_CREATE_OPTIONS.map(option => option.id)).not.toContain('plugin:code-project');
    expect(WORKFLOW_CREATE_OPTIONS.slice(0, 5).map(option => option.title + ' ' + option.key)).toEqual(['文本 T', '图片 I', '视频 V', '音频 A', '上传 U']);
    const onCreate = vi.fn();
    const onUpload = vi.fn();
    render(<WorkflowCreateMenu state={{ world: { x: 0, y: 0 }, anchor: { x: 10, y: 10 } }} onCreate={onCreate} onUpload={onUpload} onClose={vi.fn()} />);
    expect(screen.getByRole('menu', { name: '添加' })).toBeInTheDocument();
    const first = screen.getAllByRole('menuitem')[0];
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'i' });
    expect(onCreate).toHaveBeenLastCalledWith('image');
    fireEvent.keyDown(first, { key: 'T' });
    expect(onCreate).toHaveBeenLastCalledWith('text');
    fireEvent.keyDown(first, { key: 'u' });
    expect(onUpload).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('menuitem').every(item => item.getAttribute('aria-keyshortcuts'))).toBe(true);
  });

  it('upload row only appears when wired; node-sourced menus never offer upload', () => {
    render(<WorkflowCreateMenu state={{ world: { x: 0, y: 0 }, anchor: { x: 0, y: 0 }, sourceId: 'a' }} onCreate={vi.fn()} onUpload={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole('menuitem', { name: /上传/ })).toBeNull();
  });

  it('node toolbar follows LibTV order: labelled tools · 更多 │ 标签 / 圈画 / 下载 / 全屏查看 icons (rounded rect, not pill)', () => {
    const onSetColorTag = vi.fn();
    render(<WorkflowNodeToolbar nodes={[image]} onSetColorTag={onSetColorTag} onCopy={vi.fn()} onDelete={vi.fn()} onTogglePin={vi.fn()} onSaveMedia={vi.fn()} onAnnotate={vi.fn()} onReplaceMedia={vi.fn()} onPreviewMedia={vi.fn()} imageTools={{ splitGrid: vi.fn() }} />);
    const bar = screen.getByTestId('workflow-node-toolbar');
    const names = Array.from(bar.querySelectorAll(':scope > button, :scope > .workflow-toolbar-menu > button, :scope > [role=separator]')).map(el => el.getAttribute('aria-label') || '│');
    // 快速切分 / 收藏 不是常用动作：在「更多」里。
    expect(names).toEqual(['更多', '│', '标签', '圈画', '下载', '全屏查看']);
    fireEvent.click(screen.getByRole('button', { name: '标签' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '薄荷绿' }));
    expect(onSetColorTag).toHaveBeenCalledWith(['img'], 'mint');
    expect(css).not.toMatch(/\.workflow-node-toolbar-glass[^{]*\{[^}]*border-radius:\s*(999|9999)px/);
  });

  it('hover badge says 提示词 on prompted media, otherwise the node type', () => {
    expect(workflowNodeTypeBadge({ ...image, metadata: { ...image.metadata, prompt: '雨天街角' } })).toBe('提示词');
    expect(workflowNodeTypeBadge(image)).toBe('图片');
    expect(workflowNodeTypeBadge(createWorkflowNode('t', 'text', { x: 0, y: 0 }))).toBe('文本');
  });

  it('selection is a thin light frame on the node radius, handles are dark circles with a light ring', () => {
    expect(css).toMatch(/\.workflow-node\.is-selected:not\(\.is-context-card\):not\(\.is-agent-session\) \{[^}]*box-shadow: 0 0 0 1\.5px var\(--tn-frame\)/);
    expect(css).toMatch(/--tn-frame: rgba\(236, 238, 242/);
    expect(css).toMatch(/\.workflow-editor \.workflow-handle \{[^}]*background: #1b1c21/);
  });

  it('minimap panel: viewport frame + 重置 with an F key chip', () => {
    const onReset = vi.fn();
    render(<WorkflowMiniMap nodes={[image]} viewport={{ x: 0, y: 0, k: 1 }} viewportSize={{ width: 1000, height: 700 }} onCenter={vi.fn()} onReset={onReset} />);
    expect(screen.getByTestId('workflow-minimap').querySelector('.workflow-minimap__view')).not.toBeNull();
    const reset = screen.getByRole('button', { name: /重置/ });
    expect(reset).toHaveAttribute('aria-keyshortcuts', 'F');
    fireEvent.click(reset);
    expect(onReset).toHaveBeenCalled();
  });

  it('composer: selected canvas nodes become thumbnail chips; × leaves one out', () => {
    const text = createWorkflowNode('t', 'text', { x: 0, y: 0 });
    const picked = canvasSelectionReferenceNodes([image, text], ['img', 't'], new Set(['t']), new Set());
    expect(picked.map(node => node.id)).toEqual(['img']);
    expect(canvasSelectionReferenceNodes([image], ['img'], new Set(), new Set(['img']))).toEqual([]);
    const onExclude = vi.fn();
    render(<CanvasSelectionChips nodes={[image]} language="zho" onExclude={onExclude} />);
    fireEvent.click(screen.getByRole('button', { name: /这条不带上/ }));
    expect(onExclude).toHaveBeenCalledWith('img');
    expect(readFileSync('utils/translations.ts', 'utf8')).toContain("composerPlaceholder: '说你想做什么，/ 用技能，@ 引用画布'");
  });

  it('box-select: a solid hairline group box (Iris: no dashed borders outside drag) with corner dots and left/right grab handles wraps the selection', () => {
    expect(css).toMatch(/\.workflow-group-box \{[^}]*border: 1px solid rgba\(236, 238, 242, 0\.42\)/);
    expect(css).toMatch(/\.workflow-group-box__corner \{[^}]*border-radius: 50%/);
    expect(css).toMatch(/\.workflow-group-box__handle\.is-left/);
    const src = readFileSync('components/workflow/InfiniteWorkflow.tsx', 'utf8');
    expect(src).toContain('data-testid="workflow-group-box"');
    expect(src).toMatch(/workflow-group-box__handle is-left" data-workflow-overlay onPointerDown=\{grab\}/);
  });
});
