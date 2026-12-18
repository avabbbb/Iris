// 2026-12-18 空画布（参考 LibTV 结构）：无面板框；四张玻璃卡建真实节点类型；一句话交给 Agent；示例链接保留；
// 外层不吃指针（卡片外双击仍是画布双击）；占位例子轮换，聚焦 / 输入时停，减弱动效时静止。
import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const motion = vi.hoisted(() => ({ reduce: false }));
vi.mock('motion/react', async importOriginal => ({ ...(await importOriginal<object>()), useReducedMotion: () => motion.reduce }));

import { EMPTY_CANVAS_CARDS, EMPTY_CANVAS_EXAMPLE_INTERVAL_MS, EMPTY_CANVAS_EXAMPLES, WorkflowCanvasEmpty } from '../components/workflow/WorkflowCanvasEmpty';
import { WORKFLOW_CREATE_OPTIONS } from '../components/workflow/WorkflowCreateMenu';

const css = readFileSync(resolve(__dirname, '../styles/workflow.css'), 'utf8');
const rule = (selector: string) => { const at = css.indexOf(selector + ' {'); expect(at, selector).toBeGreaterThanOrEqual(0); return css.slice(at, css.indexOf('}', at)); };

function setup() {
  const handlers = { onAddNode: vi.fn(), onAsk: vi.fn(), onOpenSample: vi.fn() };
  render(<WorkflowCanvasEmpty language="zho" {...handlers} />);
  return handlers;
}

describe('WorkflowCanvasEmpty', () => {
  afterEach(() => { vi.useRealTimers(); motion.reduce = false; });

  it('four cards create real node types from the add menu', () => {
    const { onAddNode } = setup();
    const known = new Set(WORKFLOW_CREATE_OPTIONS.map(option => option.id));
    expect(EMPTY_CANVAS_CARDS).toHaveLength(4);
    for (const card of EMPTY_CANVAS_CARDS) expect(known.has(card.type)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '生成图片' }));
    fireEvent.click(screen.getByRole('button', { name: '生成视频' }));
    fireEvent.click(screen.getByRole('button', { name: '写文本' }));
    fireEvent.click(screen.getByRole('button', { name: '添加音频' }));
    expect(onAddNode.mock.calls.map(call => call[0])).toEqual(['image', 'video', 'text', 'audio']);
    expect(screen.getByText(/双击画布/, { selector: 'p' })).toBeInTheDocument();
  });

  it('the ask field sends trimmed text on Enter or the send button and then clears; empty does nothing', () => {
    const { onAsk } = setup();
    const input = screen.getByRole('textbox', { name: '描述你想做的，交给 Iris Agent' }) as HTMLInputElement;
    const send = screen.getByRole('button', { name: '发给 Agent' });
    expect(send).toBeDisabled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onAsk).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '  给奶蛙做一个扁平 LOGO ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onAsk).toHaveBeenLastCalledWith('给奶蛙做一个扁平 LOGO');
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: '海报' } });
    fireEvent.click(send);
    expect(onAsk).toHaveBeenLastCalledWith('海报');
  });

  it('keeps the sample link (same test id)', () => {
    const { onOpenSample } = setup();
    fireEvent.click(screen.getByTestId('workflow-open-sample'));
    expect(onOpenSample).toHaveBeenCalled();
    expect(screen.getByTestId('workflow-open-sample')).toHaveTextContent('或打开示例画布，无需 Key');
  });

  it('placeholder rotates examples, stops while focused or typing', () => {
    vi.useFakeTimers();
    setup();
    const placeholder = () => screen.queryByTestId('workflow-empty-ask-placeholder');
    expect(placeholder()).toHaveTextContent(EMPTY_CANVAS_EXAMPLES.zho[0]);
    act(() => { vi.advanceTimersByTime(EMPTY_CANVAS_EXAMPLE_INTERVAL_MS); });
    expect(placeholder()).toHaveTextContent(EMPTY_CANVAS_EXAMPLES.zho[1]);
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    act(() => { vi.advanceTimersByTime(EMPTY_CANVAS_EXAMPLE_INTERVAL_MS * 3); });
    expect(placeholder()).toHaveTextContent(EMPTY_CANVAS_EXAMPLES.zho[1]);
    fireEvent.change(input, { target: { value: 'x' } });
    expect(placeholder()).toBeNull();
  });

  it('reduced motion keeps the first example static', () => {
    motion.reduce = true;
    vi.useFakeTimers();
    setup();
    act(() => { vi.advanceTimersByTime(EMPTY_CANVAS_EXAMPLE_INTERVAL_MS * 2); });
    expect(screen.getByTestId('workflow-empty-ask-placeholder')).toHaveTextContent(EMPTY_CANVAS_EXAMPLES.zho[0]);
    expect(screen.getByTestId('workflow-empty-ask-placeholder').querySelector('.is-rotating')).toBeNull();
  });

  it('pointer sheen follows the pointer via --mx / --my', () => {
    setup();
    const card = screen.getByTestId('workflow-empty-card-image');
    card.getBoundingClientRect = () => ({ left: 100, top: 50, width: 160, height: 108, right: 260, bottom: 158, x: 100, y: 50, toJSON: () => ({}) });
    fireEvent.pointerMove(card, { clientX: 130, clientY: 70 });
    expect(card.style.getPropertyValue('--mx')).toBe('30px');
    expect(card.style.getPropertyValue('--my')).toBe('20px');
  });

  it('styles: no panel box, wrapper lets double-clicks through, glass cards with a pointer sheen and a reduced-motion fallback', () => {
    const wrapper = rule('.workflow-canvas-empty');
    expect(wrapper).toMatch(/pointer-events: none/);
    expect(wrapper).not.toMatch(/border:|background:/);
    const card = rule('.workflow-canvas-empty__card');
    // 半透明：不加 backdrop 模糊，网格点直接透出来（2026-12-18 用户要更透）
    expect(card).not.toMatch(/backdrop-filter: blur\(/);
    expect(card).toMatch(/background: linear-gradient\(180deg, color-mix\(in srgb, var\(--isl-ink\) \d+%, transparent\)/);
    expect(card).toMatch(/height: 108px/);
    expect(card).toMatch(/var\(--glass-highlight/);
    expect(rule('.workflow-canvas-empty__card::before')).toMatch(/radial-gradient\(120px circle at var\(--mx, 50%\) var\(--my, 50%\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*\.workflow-canvas-empty__card::before \{ display: none; \}/);
    expect(rule('.workflow-canvas-empty__ask')).toMatch(/border-radius: var\(--isl-r-capsule\)/);
  });
});
