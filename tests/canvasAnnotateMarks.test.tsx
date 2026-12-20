// C3 守卫：圈画多处编号 ①②、空白处先澄清不直接执行、全部标注一次发给 Agent。
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { CanvasAnnotateOverlay, canvasAnnotationPrompt, circledNumber } from '../components/workflow/CanvasAnnotateOverlay';

const hero = { ...createWorkflowNode('n-hero', 'image', { x: 50, y: 50 }), width: 300, height: 200, title: '咖啡杯特写' };

function stroke(overlay: HTMLElement, from: [number, number], to: [number, number]) {
  fireEvent.pointerDown(overlay, { clientX: from[0], clientY: from[1], pointerId: 1 });
  fireEvent.pointerMove(overlay, { clientX: to[0], clientY: to[1], pointerId: 1 });
  fireEvent.pointerUp(overlay, { clientX: to[0], clientY: to[1], pointerId: 1 });
}

function setup() {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  render(<CanvasAnnotateOverlay active viewport={{ x: 0, y: 0, k: 1 }} nodes={[hero]} language="zho" onClose={onClose} onSubmit={onSubmit} />);
  return { onSubmit, onClose, overlay: screen.getByTestId('canvas-annotate-overlay') };
}

describe('C3 · 圈画 numbered marks', () => {
  it('two strokes on the node → ① ② white badges, both sent in one go with the note', () => {
    const { onSubmit, onClose, overlay } = setup();
    stroke(overlay, [100, 100], [160, 140]);
    fireEvent.change(screen.getByLabelText('圈画修改指令'), { target: { value: '杯子换成玻璃' } });
    fireEvent.keyDown(screen.getByLabelText('圈画修改指令'), { key: 'Enter' });
    expect(screen.getByTestId('canvas-annotate-send')).toBeInTheDocument();
    stroke(overlay, [250, 180], [300, 220]);
    expect(screen.getByTestId('canvas-annotate-pin-2')).toHaveTextContent('2');
    // 写第二处时发送条先收起，不和卡片叠在一起。
    expect(screen.queryByTestId('canvas-annotate-send')).toBeNull();
    fireEvent.change(screen.getByLabelText('圈画修改指令'), { target: { value: '背景压暗' } });
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(screen.getByRole('button', { name: /标注 1：杯子换成玻璃/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /标注 2：背景压暗/ })).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('给 Agent 的补充'), { target: { value: '整体保持写实' } });
    fireEvent.click(screen.getByRole('button', { name: '发送给 Agent' }));
    const payload = onSubmit.mock.calls[0][0];
    expect(payload.marks.map((mark: { index: number; instruction: string }) => [mark.index, mark.instruction])).toEqual([[1, '杯子换成玻璃'], [2, '背景压暗']]);
    expect(payload.note).toBe('整体保持写实');
    expect(onClose).toHaveBeenCalled();
  });

  it('circling blank canvas does not execute: a clarification card asks what goes here first', () => {
    const { onSubmit, overlay } = setup();
    stroke(overlay, [600, 500], [660, 560]);
    const card = screen.getByTestId('canvas-annotate-clarify');
    expect(card).toHaveTextContent('这里要做什么？');
    const confirm = screen.getByRole('button', { name: '确认' });
    expect(confirm).toBeDisabled();
    expect(screen.getAllByRole('radio').map(item => item.textContent)).toEqual(['1在这里新建一张图片', '2在这里写一段文字', '3在这里放一段视频']);
    expect(screen.getByLabelText('其他想法')).toHaveAttribute('placeholder', '其他：直接写你的想法');
    // 跳过 = 这一处不算。
    fireEvent.click(screen.getByRole('button', { name: '跳过' }));
    expect(screen.queryByTestId('canvas-annotate-clarify')).toBeNull();
    expect(screen.queryByTestId('canvas-annotate-send')).toBeNull();
    stroke(overlay, [600, 500], [660, 560]);
    fireEvent.click(screen.getByRole('radio', { name: /在这里新建一张图片/ }));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '发送给 Agent' }));
    expect(onSubmit.mock.calls[0][0].marks[0]).toEqual(expect.objectContaining({ index: 1, hitNode: null, instruction: '在这里新建一张图片' }));
  });

  it('the prompt the Agent gets lists every mark by number, node, region and coordinates', () => {
    const text = canvasAnnotationPrompt([
      { index: 1, instruction: '杯子换成玻璃', worldPoint: { x: 130, y: 120 }, hitNode: hero, region: { x: 0.25, y: 0.25, w: 0.2, h: 0.2 } },
      { index: 2, instruction: '在这里新建一张图片', worldPoint: { x: 630.4, y: 530.6 }, hitNode: null },
    ], '整体保持写实');
    expect(text.split('\n')).toEqual([
      '[圈画标注]',
      '① 「咖啡杯特写」 区域 (25%,25% 20%×20%)：杯子换成玻璃',
      '② 空白画布 (630, 531)：在这里新建一张图片',
      '补充：整体保持写实',
    ]);
    expect(circledNumber(21)).toBe('(21)');
  });

  it('the canvas hands all marks to the Agent in one group (InfiniteWorkflow handler)', () => {
    const source = readFileSync('components/workflow/InfiniteWorkflow.tsx', 'utf8');
    const start = source.indexOf('const handleCanvasAnnotationSubmit');
    const handler = source.slice(start, source.indexOf('}, [closeCreateMenu, language, onOpenAgent, onShowAgent]);', start));
    expect(handler).toMatch(/canvasAnnotationPrompt\(marks, payload\.note, language\)/);
    expect(handler.match(/pushAgentGroup\(/g)).toHaveLength(1);
  });
});
