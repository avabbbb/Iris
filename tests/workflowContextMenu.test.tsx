import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { WorkflowContextMenu, type WorkflowContextMenuState } from '../components/workflow/WorkflowContextMenu';

function MenuHarness({ state }: { state: WorkflowContextMenuState }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)}>Open menu</button>
    {open && <WorkflowContextMenu state={state} onCopy={vi.fn()} onDelete={vi.fn()} onRun={vi.fn()} onClose={() => setOpen(false)} />}
  </>;
}

describe('WorkflowContextMenu', () => {
  it.each([
    ['top-left', 0, 0, '8px', '8px'],
    ['top-right', 310, 0, '112px', '8px'],
    ['bottom-left', 0, 490, '8px', '192px'],
    ['bottom-right', 310, 490, '112px', '192px'],
  ])('clamps the menu at the %s viewport corner', (_corner, x, y, expectedLeft, expectedTop) => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 320 });
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 500 });
    const getRect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 300, width: 200, height: 300,
      toJSON: () => ({}),
    }));
    render(<MenuHarness state={{ type: 'node', id: 'node-1', x, y }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(screen.getByRole('menu')).toHaveStyle({ left: expectedLeft, top: expectedTop });
    getRect.mockRestore();
  });

  it('keeps the menu inside a small viewport and supports keyboard navigation and Escape', () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 320 });
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 500 });
    const getRect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 300, width: 200, height: 300,
      toJSON: () => ({}),
    }));
    const view = render(<MenuHarness state={{ type: 'node', id: 'node-1', x: 310, y: 490 }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    const menu = screen.getByRole('menu', { name: '节点菜单' });
    expect(menu).toHaveStyle({ left: '112px', top: '192px', maxHeight: '484px' });
    const first = screen.getByRole('menuitem', { name: '复制' });
    const second = screen.getByRole('menuitem', { name: '运行节点' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    getRect.mockRestore();
    view.unmount();
  });

  it('closes on outside pointer interaction and restores trigger focus', () => {
    const getRect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0, y: 0, left: 0, top: 0, right: 180, bottom: 180, width: 180, height: 180,
      toJSON: () => ({}),
    }));
    render(<MenuHarness state={{ type: 'connection', id: 'edge-1', x: 20, y: 20 }} />);
    const trigger = screen.getByRole('button', { name: 'Open menu' });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    getRect.mockRestore();
  });

  it('offers canvas actions on the pane menu without node-only or destructive items', () => {
    const onAddNode = vi.fn();
    const onPaste = vi.fn();
    const onSelectAll = vi.fn();
    const onFitView = vi.fn();
    render(<WorkflowContextMenu state={{ type: 'pane', x: 20, y: 20 }} onCopy={vi.fn()} onDelete={vi.fn()} onRun={vi.fn()} onAddNode={onAddNode} onPaste={onPaste} onSelectAll={onSelectAll} onFitView={onFitView} onClose={vi.fn()} />);
    expect(screen.getByRole('menu', { name: '画布菜单' })).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem').map(item => item.querySelector('.wf-ctx-label')?.textContent)).toEqual(['更多节点…', '粘贴', '全选', '适应视图']);
    fireEvent.click(screen.getByRole('menuitem', { name: '更多节点…' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '粘贴' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '全选' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '适应视图' }));
    expect([onAddNode, onPaste, onSelectAll, onFitView].map(fn => fn.mock.calls.length)).toEqual([1, 1, 1, 1]);
  });

  it('shows the selection count on node delete', () => {
    render(<WorkflowContextMenu state={{ type: 'node', id: 'node-1', x: 20, y: 20 }} count={3} language="en" onCopy={vi.fn()} onDelete={vi.fn()} onRun={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('menuitem', { name: 'Delete (3)' })).toBeInTheDocument();
  });
  it('shows Send to timeline only when the handler is given', () => {
    const onSendToCut = vi.fn();
    const view = render(<WorkflowContextMenu state={{ type: 'node', id: 'n1', x: 0, y: 0 }} language="en" onCopy={vi.fn()} onDelete={vi.fn()} onRun={vi.fn()} onClose={vi.fn()} onSendToCut={onSendToCut} />);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Send to timeline' }));
    expect(onSendToCut).toHaveBeenCalledTimes(1);
    view.unmount();
    render(<WorkflowContextMenu state={{ type: 'node', id: 'n1', x: 0, y: 0 }} language="en" onCopy={vi.fn()} onDelete={vi.fn()} onRun={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole('menuitem', { name: 'Send to timeline' })).toBeNull();
  });

  it('pane menu mirrors the 添加 panel: 文本 T / 图片 I / 视频 V / 音频 A / 上传 U at the click point, letter keys work', () => {
    const onCreateType = vi.fn();
    const onUpload = vi.fn();
    render(<WorkflowContextMenu state={{ type: 'pane', x: 20, y: 20 }} onCopy={vi.fn()} onDelete={vi.fn()} onRun={vi.fn()} onCreateType={onCreateType} onUpload={onUpload} onPaste={vi.fn()} onClose={vi.fn()} />);
    const labels = screen.getAllByRole('menuitem').map(item => item.querySelector('.wf-ctx-label')?.textContent);
    expect(labels.slice(0, 5)).toEqual(['文本', '图片', '视频', '音频', '上传']);
    fireEvent.click(screen.getByRole('menuitem', { name: '视频' }));
    expect(onCreateType).toHaveBeenCalledWith('video');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'u' });
    expect(onUpload).toHaveBeenCalled();
    expect(screen.getByRole('menuitem', { name: '粘贴' })).toHaveAttribute('aria-keyshortcuts', 'Control+V Meta+V');
  });
});
