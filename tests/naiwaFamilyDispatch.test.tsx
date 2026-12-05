// 守卫：多 Agent 派活（2026-12-05 v2）——领队奶蛙把活一件件交给家人：从领队身上生出 → 交接点线 → 飞到各自节点（不牵线，用户 2026-12-05「不用那个线吧」）→ 并行干活 → 飞回领队 → 缩回离场。
// 只写显示层，不编造进度；减弱动效由 CSS 关掉飞行 / 生出（时间线照走）。
import { act, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NaiwaPresenceLayer } from '../components/brand/NaiwaPresenceLayer';
import { NAIWA_DESPAWN_MS, NAIWA_DISPATCH_HANDOFF_MS, NAIWA_DISPATCH_STAGGER_MS, NAIWA_SPAWN_MS, cancelNaiwaFamily, dispatchNaiwaFamily, recallNaiwaFamily } from '../components/brand/naiwaFamilyDispatch';
import { NAIWA_MOVE_MS, useNaiwaPresenceStore } from '../stores/useNaiwaPresenceStore';

const node = (id: string, x: number) => ({ id, position: { x, y: 0 }, width: 160, height: 160, type: 'image', metadata: { href: 'x' } });
const nodes = [node('lead-node', 0), node('n1', 400), node('n2', 800)];
const jobs = [
  { id: 'k1', name: '奶蛋', tint: 'sky' as const, nodeId: 'n1', thought: '画 A' },
  { id: 'k2', name: '奶猫', tint: 'peach' as const, nodeId: 'n2' },
];

beforeEach(() => { vi.useFakeTimers(); useNaiwaPresenceStore.getState().upsert({ id: 'lead', name: '奶蛙', tint: 'mint', state: 'idle', target: { nodeId: 'lead-node' } }); });
afterEach(() => { cancelNaiwaFamily('lead'); vi.useRealTimers(); useNaiwaPresenceStore.setState({ agents: {} }); });

describe('naiwa family dispatch', () => {
  it('spawns each member on the leader, hands off, then flies it to its node (family of the leader); staggered', () => {
    const total = dispatchNaiwaFamily('lead', jobs);
    expect(total).toBe(NAIWA_DISPATCH_STAGGER_MS + NAIWA_SPAWN_MS + NAIWA_DISPATCH_HANDOFF_MS + NAIWA_MOVE_MS);
    expect(useNaiwaPresenceStore.getState().agents.lead.leader).toBe(true);
    act(() => { vi.advanceTimersByTime(0); });
    const k1 = useNaiwaPresenceStore.getState().agents.k1;
    expect(k1).toMatchObject({ familyOf: 'lead', spawned: true, handoffFrom: 'lead', target: { nodeId: 'lead-node' } });
    expect(useNaiwaPresenceStore.getState().agents.k2).toBeUndefined();
    act(() => { vi.advanceTimersByTime(NAIWA_SPAWN_MS + NAIWA_DISPATCH_HANDOFF_MS); });
    expect(useNaiwaPresenceStore.getState().agents.k1).toMatchObject({ state: 'moving', target: { nodeId: 'n1' } });
    act(() => { vi.advanceTimersByTime(total); });
    expect(useNaiwaPresenceStore.getState().agents.k1.state).toBe('working');
    expect(useNaiwaPresenceStore.getState().agents.k2).toMatchObject({ state: 'working', target: { nodeId: 'n2' } });
    expect(useNaiwaPresenceStore.getState().agents.lead.state).toBe('working');
  });

  it('draws no tether or flight trail for the family — they just fly; recall flies them back, shrinks them and removes them', () => {
    const view = render(<NaiwaPresenceLayer nodes={nodes} zoom={1} />);
    const total = dispatchNaiwaFamily('lead', jobs);
    act(() => { vi.advanceTimersByTime(NAIWA_SPAWN_MS + NAIWA_DISPATCH_HANDOFF_MS + 1); });
    expect(useNaiwaPresenceStore.getState().agents.k1.state).toBe('moving');
    expect(view.queryAllByTestId('naiwa-presence-family-tether')).toHaveLength(0);
    expect(view.queryAllByTestId('naiwa-presence-trail')).toHaveLength(0);
    expect(view.container.querySelector('.naiwa-presence__family')).toBeNull();
    act(() => { vi.advanceTimersByTime(total + 10); });
    expect(view.getAllByTestId('naiwa-presence').map(el => el.getAttribute('data-agent'))).toEqual(['lead', 'k1', 'k2']);
    expect(view.queryAllByTestId('naiwa-presence-family-tether')).toHaveLength(0);
    const end = recallNaiwaFamily('lead');
    act(() => { vi.advanceTimersByTime(NAIWA_MOVE_MS + 1); });
    expect(useNaiwaPresenceStore.getState().agents.k1).toMatchObject({ leaving: true, target: { nodeId: 'lead-node' } });
    act(() => { vi.advanceTimersByTime(end); });
    expect(Object.keys(useNaiwaPresenceStore.getState().agents)).toEqual(['lead']);
    expect(useNaiwaPresenceStore.getState().agents.lead.state).toBe('done');
    expect(view.queryAllByTestId('naiwa-presence-family-tether')).toHaveLength(0);
    expect(NAIWA_DESPAWN_MS).toBe(120);
  });

  it('no leader → nothing happens', () => {
    expect(dispatchNaiwaFamily('ghost', jobs)).toBe(0);
    expect(recallNaiwaFamily('ghost')).toBe(0);
  });

  it('no tether anywhere: no family-line CSS or source, no tetherTo field; spawn 160ms / despawn 120ms; reduced motion = opacity only', () => {
    const css = readFileSync('styles/naiwaPresence.css', 'utf8');
    const src = readFileSync('components/brand/NaiwaPresenceLayer.tsx', 'utf8') + readFileSync('components/brand/naiwaFamilyDispatch.ts', 'utf8') + readFileSync('stores/useNaiwaPresenceStore.ts', 'utf8');
    expect(css).not.toMatch(/naiwa-presence__family|--family-w/);
    expect(src).not.toMatch(/tetherTo|naiwa-presence-family-tether|naiwa-presence__family/);
    expect(css).toMatch(/@keyframes naiwa-spawn \{ from \{ opacity: 0; scale: \.6; \}/);
    expect(css).toMatch(/\.naiwa-presence\[data-spawned\] \.naiwa-presence__rise \{ animation: naiwa-spawn 160ms/);
    expect(css).toMatch(/\.naiwa-presence\[data-leaving\] \.naiwa-presence__rise \{ animation: naiwa-despawn 120ms/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\n  \.naiwa-presence\[data-spawned\] \.naiwa-presence__rise, \.naiwa-presence\[data-leaving\] \.naiwa-presence__rise \{ animation: naiwa-fade 120ms linear both; \}/);
  });
});
