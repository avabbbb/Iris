// 守卫：画布完成提醒（差距报告 B8）——只在「变化的那一下」提醒（做完 / 出错 / 新的确认），在看的不提醒、停止的不提醒、
// 看过的不提醒；「去看看」定位到产物 / 确认目标 / 卡片自己，「知道了」收走；确认被处理后提醒自己消失。
import { act, fireEvent, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CanvasAgentNotices } from '../components/workflow/CanvasAgentNotices';
import { canvasAgentNoticeFor, canvasAgentNoticeStillValid } from '../components/workflow/canvasAgentNoticeModel';
import { createWorkflowNode } from '../components/workflow/constants';
import { useCanvasAgentStore, type CanvasAgentLive } from '../stores/useCanvasAgentStore';
import type { WorkflowNode } from '../components/workflow/types';

const running: CanvasAgentLive = { phase: 'running', preview: '', updatedAt: 0 };
const ids = new Set(['card-a', 'img-1']);
const base = { cardId: 'card-a', nodeIds: ids, drawerOpen: false, language: 'zho' as const, title: '示例 · 海报' };

describe('canvasAgentNoticeFor', () => {
  it('done after running → notice targeting the latest artifact on canvas', () => {
    const live: CanvasAgentLive = { phase: 'done', preview: '第一行\n示例 · 换好了背景', completedKey: 'e1', updatedAt: 1, trace: { artifacts: [{ nodeId: 'img-1' }, { nodeId: 'gone' }] } as never };
    const notice = canvasAgentNoticeFor({ ...base, previous: running, live });
    expect(notice).toMatchObject({ kind: 'done', key: 'done:e1', line: '示例 · 换好了背景', targetNodeId: 'img-1', title: '示例 · 海报' });
    expect(notice!.name).toMatch(/奶蛙 \d 号/);
  });
  it('no notice: already done before (reload), seen, stopped, watching in drawer, card not on canvas', () => {
    const done: CanvasAgentLive = { phase: 'done', preview: '', completedKey: 'e1', updatedAt: 1 };
    expect(canvasAgentNoticeFor({ ...base, previous: undefined, live: done })).toBeNull();
    expect(canvasAgentNoticeFor({ ...base, previous: running, live: done, seen: 'e1' })).toBeNull();
    expect(canvasAgentNoticeFor({ ...base, previous: running, live: { ...done, stopped: true } })).toBeNull();
    expect(canvasAgentNoticeFor({ ...base, previous: running, live: done, drawerOpen: true })).toBeNull();
    expect(canvasAgentNoticeFor({ ...base, cardId: 'other', previous: running, live: done })).toBeNull();
    // 后台运行时跑的卡：对话页开着也不一定在看它 → 仍提醒。
    expect(canvasAgentNoticeFor({ ...base, previous: running, live: { ...done, background: true }, drawerOpen: true })).not.toBeNull();
  });
  it('new approval / ask → waiting / asking once per approval id; error after running', () => {
    const waiting: CanvasAgentLive = { ...running, approval: { id: 'ap1', title: '示例 · 生成 1 张图', targetNodeId: 'img-1' } };
    expect(canvasAgentNoticeFor({ ...base, previous: running, live: waiting })).toMatchObject({ kind: 'waiting', key: 'wait:ap1', targetNodeId: 'img-1', line: '示例 · 生成 1 张图' });
    expect(canvasAgentNoticeFor({ ...base, previous: waiting, live: { ...waiting, updatedAt: 2 } })).toBeNull();
    expect(canvasAgentNoticeFor({ ...base, previous: running, live: { ...running, approval: { id: 'q', title: '问题', ask: true } } })).toMatchObject({ kind: 'asking', targetNodeId: 'card-a' });
    expect(canvasAgentNoticeFor({ ...base, previous: running, live: { phase: 'error', preview: '', error: '示例 · 没有配置模型', updatedAt: 3 } })).toMatchObject({ kind: 'error', line: '示例 · 没有配置模型' });
  });
  it('still valid only while the thing is unresolved', () => {
    const notice = canvasAgentNoticeFor({ ...base, previous: running, live: { ...running, approval: { id: 'ap1', title: 't' } } })!;
    expect(canvasAgentNoticeStillValid(notice, { ...running, approval: { id: 'ap1', title: 't' } }, undefined, false)).toBe(true);
    expect(canvasAgentNoticeStillValid(notice, running, undefined, false)).toBe(false);
  });
});

const nodes = [
  { ...createWorkflowNode('card-a', 'text', { x: 0, y: 0 }, {}), title: '示例 · 海报' },
  { ...createWorkflowNode('img-1', 'image', { x: 300, y: 0 }, {}), title: '示例 · 主图' },
] as unknown as WorkflowNode[];

afterEach(() => { useCanvasAgentStore.setState({ live: {}, seen: {}, drawerOpen: false }); });

describe('CanvasAgentNotices', () => {
  it('pops on the transition, 去看看 focuses the target, 知道了 dismisses; resolved approval disappears', () => {
    const focus = vi.fn();
    const store = useCanvasAgentStore.getState();
    act(() => { store.setLive('card-a', { projectId: 'p1', phase: 'running', preview: '' }); });
    const view = render(<CanvasAgentNotices projectId="p1" nodes={nodes} onFocusNode={focus} />);
    expect(view.queryByTestId('canvas-agent-notice')).toBeNull();
    act(() => { store.setLive('card-a', { projectId: 'p1', phase: 'running', preview: '', approval: { id: 'ap1', title: '示例 · 生成 1 张图', targetNodeId: 'img-1' } }); });
    expect(view.getByTestId('canvas-agent-notice').textContent).toContain('等你确认');
    act(() => { store.setLive('card-a', { projectId: 'p1', phase: 'running', preview: '' }); });
    expect(view.queryByTestId('canvas-agent-notice')).toBeNull();
    act(() => { store.setLive('card-a', { projectId: 'p1', phase: 'done', preview: '示例 · 好了', completedKey: 'e9' }); });
    expect(view.getByTestId('canvas-agent-notice').textContent).toContain('做完了');
    fireEvent.click(view.getByTestId('canvas-agent-notice-look'));
    expect(focus).toHaveBeenCalledWith('card-a');
    expect(view.queryByTestId('canvas-agent-notice')).toBeNull();
    act(() => { store.setLive('card-a', { projectId: 'p1', phase: 'running', preview: '' }); });
    act(() => { store.setLive('card-a', { projectId: 'p1', phase: 'error', preview: '', error: '示例 · 失败' }); });
    fireEvent.click(view.getByTestId('canvas-agent-notice-dismiss'));
    expect(view.queryByTestId('canvas-agent-notice')).toBeNull();
  });
  it('other canvas does not notify; css is dark-only tokens', () => {
    const store = useCanvasAgentStore.getState();
    act(() => { store.setLive('card-a', { projectId: 'p2', phase: 'running', preview: '' }); });
    const view = render(<CanvasAgentNotices projectId="p1" nodes={nodes} onFocusNode={() => {}} />);
    act(() => { store.setLive('card-a', { projectId: 'p2', phase: 'done', preview: '', completedKey: 'x' }); });
    expect(view.queryByTestId('canvas-agent-notice')).toBeNull();
    const css = readFileSync('styles/canvasAgentNotice.css', 'utf8');
    expect(css).not.toMatch(/data-theme|#[0-9a-f]{3,6}\b/i);
  });
});
