// 守卫：奶蛙悬停迷你卡（TapNow 逐帧 2026-12-05）——悬停 / 聚焦奶蛙出会话标题 + 最近一句，「打开」只调登记处；
// 画布会话卡投影带 peek（不编造：流式最后一行 → 这一轮的问题）；进 80ms / 出 60ms，减弱动效不动。
import { act, fireEvent, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NaiwaPresenceLayer } from '../components/brand/NaiwaPresenceLayer';
import { canvasPresencePeek } from '../components/workflow/CanvasAgentPresenceBridge';
import { createWorkflowNode } from '../components/workflow/constants';
import { useNaiwaPresenceStore } from '../stores/useNaiwaPresenceStore';

const hero = { ...createWorkflowNode('img-hero', 'image', { x: 300, y: 100 }, { href: 'data:image/png;base64,AAAA', status: 'success' }), title: '示例 · 主角', width: 200, height: 260 };

afterEach(() => { useNaiwaPresenceStore.setState({ agents: {}, approvalHandlers: {}, openHandlers: {}, stopHandlers: {} }); });

describe('naiwa peek card', () => {
  it('hover shows title + latest line; 打开 runs the registered opener; keyboard focus opens it too', () => {
    const opener = vi.fn();
    useNaiwaPresenceStore.getState().upsert({ id: 'card:a', name: '奶蛙', tint: 'mint', state: 'working', target: { nodeId: 'img-hero' }, peek: { title: '示例 · 海报', line: '正在换背景' } });
    useNaiwaPresenceStore.getState().registerOpen('card:a', opener);
    const view = render(<NaiwaPresenceLayer nodes={[hero]} zoom={1} language={'zho'} />);
    const hit = view.getByTestId('naiwa-peek-hit');
    const wrap = hit.parentElement!;
    expect(wrap.hasAttribute('data-open')).toBe(false);
    fireEvent.pointerEnter(wrap);
    expect(wrap.hasAttribute('data-open')).toBe(true);
    expect(view.getByTestId('naiwa-peek-card').textContent).toContain('示例 · 海报');
    expect(view.getByTestId('naiwa-peek-card').textContent).toContain('正在换背景');
    fireEvent.pointerLeave(wrap);
    expect(wrap.hasAttribute('data-open')).toBe(false);
    fireEvent.focus(hit);
    expect(wrap.hasAttribute('data-open')).toBe(true);
    fireEvent.click(hit);
    expect(opener).toHaveBeenCalledTimes(1);
  });

  it('no peek → no hit area (tutorial / other presence stays click-through)', () => {
    useNaiwaPresenceStore.getState().upsert({ id: 'tut', name: '奶蛙', tint: 'mint', state: 'working', target: { nodeId: 'img-hero' } });
    const view = render(<NaiwaPresenceLayer nodes={[hero]} zoom={1} />);
    expect(view.queryByTestId('naiwa-peek-hit')).toBeNull();
  });

  it('projection: latest streamed line, else the prompt; clipped, never invented', () => {
    const base = { phase: 'running' as const, preview: '', updatedAt: 0 };
    expect(canvasPresencePeek('海报', { ...base, preview: '第一行\n  第二行  \n' }, true)).toEqual({ title: '海报', line: '第二行' });
    expect(canvasPresencePeek('', { ...base, prompt: '把背景换成夜景' }, true)).toEqual({ title: 'Agent 会话', line: '把背景换成夜景' });
    expect(canvasPresencePeek('海报', base, true)).toEqual({ title: '海报' });
    expect(canvasPresencePeek('x', { ...base, preview: 'a'.repeat(80) }, true).line).toHaveLength(60);
  });

  it('motion: in 80ms ease-out, out 60ms, reduced motion = none; rounded rectangle, not a pill', () => {
    const css = readFileSync('styles/naiwaPresence.css', 'utf8');
    expect(css).toMatch(/\.naiwa-peek\[data-open\] \.naiwa-peek__card \{[^}]*transition: opacity 80ms var\(--craft-ease-out\)/);
    expect(css).toMatch(/\.naiwa-peek__card \{[^}]*transition: opacity 60ms/);
    expect(css).toMatch(/\.naiwa-peek__card \{[^}]*border-radius: var\(--craft-r-sm, 12px\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.naiwa-peek__card, \.naiwa-peek\[data-open\] \.naiwa-peek__card \{ transition: none; \} \}/);
  });

  it('v2 card (TapNow 78.85): avatar · title · ◉ stop · ⤢ open on one row, latest line below; stop only when registered', () => {
    const stopper = vi.fn();
    useNaiwaPresenceStore.getState().upsert({ id: 'card:s', name: '奶蛙', tint: 'mint', state: 'working', target: { nodeId: 'img-hero' }, peek: { title: '示例 · 海报', line: '正在换背景' } });
    const view = render(<NaiwaPresenceLayer nodes={[hero]} zoom={1} language={'zho'} />);
    expect(view.getByTestId('naiwa-peek-avatar')).toBeTruthy();
    expect(view.queryByTestId('naiwa-peek-stop')).toBeNull();
    act(() => { useNaiwaPresenceStore.getState().registerStop('card:s', stopper); });
    fireEvent.click(view.getByTestId('naiwa-peek-stop'));
    expect(stopper).toHaveBeenCalledTimes(1);
  });

  it('drag (TapNow 1:16–1:18): past 4px the 奶蛙 leaves its node and follows the pointer — no tether line is drawn; the click after a drag does not open the session', () => {
    const opener = vi.fn();
    useNaiwaPresenceStore.getState().upsert({ id: 'card:d', name: '奶蛙', tint: 'mint', state: 'working', target: { nodeId: 'img-hero' }, peek: { title: '示例 · 海报' } });
    useNaiwaPresenceStore.getState().registerOpen('card:d', opener);
    const view = render(<NaiwaPresenceLayer nodes={[hero]} zoom={1} language={'zho'} />);
    const hit = view.getByTestId('naiwa-peek-hit');
    fireEvent.pointerDown(hit, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 102, clientY: 101 });
    expect(view.container.querySelector('.naiwa-presence__body')!.hasAttribute('data-drag')).toBe(false);
    fireEvent.pointerMove(hit, { pointerId: 1, clientX: 40, clientY: 160 });
    expect(view.container.querySelector('.naiwa-presence__body')!.getAttribute('data-drag')).toBe('drag');
    expect(view.queryByTestId('naiwa-presence-tether')).toBeNull();
    expect(view.container.querySelector('.naiwa-presence__tether, svg line')).toBeNull();
    expect(hit.parentElement!.hasAttribute('data-dragging')).toBe(true);
    fireEvent.pointerUp(hit, { pointerId: 1, clientX: 40, clientY: 160 });
    fireEvent.click(hit);
    expect(opener).not.toHaveBeenCalled();
    fireEvent.click(hit);
    expect(opener).toHaveBeenCalledTimes(1);
  });

  it('drag draws no tether (user 2026-12-05: 「不用那个线吧」) — no tether CSS or markup left; follow 90ms / hold 600ms / return 320ms', () => {
    const css = readFileSync('styles/naiwaPresence.css', 'utf8');
    const src = readFileSync('components/brand/NaiwaPresenceLayer.tsx', 'utf8');
    expect(css).not.toMatch(/naiwa-presence__tether|--tether-w/);
    expect(src).not.toMatch(/naiwa-presence__tether|naiwa-presence-tether|--tether-w/);
    expect(src).toContain('export const NAIWA_DRAG_FOLLOW_MS = 90;');
    expect(src).toContain('export const NAIWA_DRAG_HOLD_MS = 600;');
    expect(src).toContain('export const NAIWA_DRAG_RETURN_MS = 320;');
    expect(src).toMatch(/if \(prefersReducedMotion\(\)\) \{ live\.current = next; setOffset\(next\); \}/);
  });
});
