// 奶蛙动画系统（Phase 0）守卫：一套状态 / 动效 / 尺寸 / 身份色；业务只用 NaiwaAgent；画布在场层与 store 的行为。
import { act, render } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NaiwaAgent, useNaiwaState } from '../components/brand/NaiwaAgent';
import { NAIWA_THOUGHT_MS, NaiwaPresenceLayer, naiwaBodyScale, naiwaCaption, naiwaNodeHasContent, snakePaths } from '../components/brand/NaiwaPresenceLayer';
import {
  NAIWA_MOTION,
  NAIWA_SIZE_PX,
  NAIWA_STATES,
  NAIWA_TINTS,
  naiwaStateForSessionRow,
  naiwaStateFromOrb,
  naiwaStateFromSessionStatus,
  naiwaTintFor,
  naiwaTransition,
  type NaiwaState,
} from '../components/brand/naiwaAgentModel';
import { agentWorkingPhase } from '../components/agent/agentWorkingPhase';
import { NAIWA_MOVE_MS, useNaiwaPresenceStore } from '../stores/useNaiwaPresenceStore';

const root = join(__dirname, '..');
const css = (file: string) => readFileSync(join(root, 'styles', file), 'utf8');
const source = (file: string) => readFileSync(join(root, file), 'utf8');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.(tsx?|jsx?)$/.test(name) ? [path] : [];
  });
}

afterEach(() => {
  vi.useRealTimers();
  useNaiwaPresenceStore.getState().clear();
});

describe('奶蛙动画系统 · 状态表', () => {
  it('covers the states the brief and the research report ask for (incl. queued = asleep), each with motion, ring, label and a defined loop/once/still kind', () => {
    expect([...NAIWA_STATES]).toEqual(['idle', 'queued', 'listening', 'thinking', 'working', 'moving', 'placing', 'asking', 'approval', 'done', 'error', 'stopped']);
    for (const state of NAIWA_STATES) {
      const motion = NAIWA_MOTION[state];
      expect(motion.durationMs).toBeGreaterThan(0);
      expect(['loop', 'once', 'still']).toContain(motion.kind);
      expect(motion.label.zho && motion.label.en).toBeTruthy();
      if (motion.kind === 'once') expect(motion.holdMs).toBeGreaterThanOrEqual(motion.durationMs);
    }
    expect(NAIWA_MOTION.done.settleTo).toBe('idle');
    expect(naiwaTransition('working', 'done')).toBe('play');
    expect(naiwaTransition('thinking', 'working')).toBe('crossfade');
    expect(naiwaTransition('idle', 'idle')).toBe('none');
  });

  it('has four sizes: sidebar avatar 20, composer 32, canvas body 44, guide bubble 72', () => {
    expect(NAIWA_SIZE_PX).toEqual({ avatar: 20, composer: 32, body: 44, guide: 72 });
  });

  it('styles every ring mode and every non-thinking face in naiwa.css, with a reduced-motion fallback', () => {
    const sheet = css('naiwa.css');
    const rings = new Set(Object.values(NAIWA_MOTION).map(motion => motion.ring));
    for (const ring of rings) if (ring !== 'faint') expect(sheet, ring).toContain(`[data-ring='${ring}']`);
    for (const state of NAIWA_STATES) if (state !== 'thinking') expect(sheet, state).toMatch(new RegExp(`data-state='${state}'`));
    expect(sheet).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/);
    expect(css('naiwaPresence.css')).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });

  it('identity is a ring tint token per agent; sun and coral stay reserved for approval / error', () => {
    const sheet = css('naiwa.css');
    for (const tint of NAIWA_TINTS) expect(sheet).toContain(`--naiwa-tint-${tint}:`);
    expect(NAIWA_TINTS).not.toContain('sun' as never);
    expect(sheet).not.toMatch(/--naiwa-tint-\w+:\s*var\(--isl-(sun|coral)/);
    expect(naiwaTintFor('session-a')).toBe(naiwaTintFor('session-a'));
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(naiwaTintFor)).size).toBeGreaterThan(2);
    // 奶蛙是圆头像：只有环 / 徽标是圆；标签与 caption 是圆角矩形。
    expect(css('naiwaPresence.css')).toMatch(/\.naiwa-presence__caption \{[^}]*border-radius: var\(--isl-r-sm\)/);
  });

  it('maps real agent states: working pill phases, session card status, sidebar rows', () => {
    expect(naiwaStateFromOrb('breathing')).toBe('thinking');
    expect(naiwaStateFromOrb('searching')).toBe('working');
    expect(naiwaStateFromOrb('listening')).toBe('asking');
    expect(naiwaStateFromSessionStatus('approval')).toBe('approval');
    expect(naiwaStateFromSessionStatus('error')).toBe('error');
    expect(naiwaStateFromSessionStatus('running')).toBe('working');
    expect(naiwaStateFromSessionStatus('idle', { stopped: true })).toBe('stopped');
    expect(naiwaStateFromSessionStatus('idle', { queued: true })).toBe('queued');
    expect(naiwaStateForSessionRow({ running: false, unread: true })).toBe('done');
    expect(agentWorkingPhase({ turnPhase: 'sending', awaitingConfirmation: true, messages: [] }).naiwa).toBe('approval');
    expect(agentWorkingPhase({ turnPhase: 'sending', awaitingAsk: true, messages: [] }).naiwa).toBe('asking');
    expect(agentWorkingPhase({ turnPhase: 'stopping', messages: [] }).naiwa).toBe('stopped');
  });
});

describe('奶蛙动画系统 · 一个渲染件', () => {
  it('NaiwaAgent writes state, ring, size and badge; labelled instances are images, unlabelled are hidden', () => {
    const { container, rerender, getByRole } = render(<NaiwaAgent state={'approval'} size={'body'} tint={'sky'} />);
    const el = container.querySelector('.naiwa') as HTMLElement;
    expect(el.dataset.state).toBe('approval');
    expect(el.dataset.ring).toBe('held');
    expect(el.dataset.tint).toBe('sky');
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('[data-badge="shield"]')).not.toBeNull();
    expect(container.querySelector('.naiwa-think')).not.toBeNull();
    rerender(<NaiwaAgent state={'working'} size={'guide'} progress={0.4} label={'正在读取画布'} />);
    expect(getByRole('img').getAttribute('aria-label')).toContain('正在读取画布');
    expect((container.querySelector('.naiwa') as HTMLElement).dataset.progress).toBe('');
    expect((container.querySelector('.naiwa') as HTMLElement).style.getPropertyValue('--naiwa-progress')).toBe('40');
    // 头像档只给需要用户注意的徽标。
    rerender(<NaiwaAgent state={'done'} size={'avatar'} />);
    expect(container.querySelector('.naiwa__badge')).toBeNull();
    rerender(<NaiwaAgent state={'error'} size={'avatar'} />);
    expect(container.querySelector('[data-badge="alert"]')).not.toBeNull();
  });

  it('useNaiwaState plays one-shot states and settles: done → idle, placing → previous', () => {
    vi.useFakeTimers();
    const seen: NaiwaState[] = [];
    function Probe({ state }: { state: NaiwaState }) { seen.push(useNaiwaState(state)); return null; }
    const { rerender } = render(<Probe state={'working'} />);
    rerender(<Probe state={'placing'} />);
    act(() => { vi.advanceTimersByTime(NAIWA_MOTION.placing.holdMs as number); });
    expect(seen.at(-1)).toBe('working');
    rerender(<Probe state={'done'} />);
    expect(seen.at(-1)).toBe('done');
    act(() => { vi.advanceTimersByTime(1600); });
    expect(seen.at(-1)).toBe('idle');
  });

  it('business code no longer renders NaiwaThinking directly: sidebar, canvas session card and working pill use NaiwaAgent', () => {
    const offenders = walk(join(root, 'components'))
      .filter(path => !path.includes(join('components', 'brand')))
      .filter(path => /NaiwaThinking/.test(readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
    for (const file of ['components/project/ProjectSidebar.tsx', 'components/workflow/AgentSessionCardNode.tsx', 'components/agent/AgentWorkingOrb.tsx']) {
      expect(source(file), file).toMatch(/<NaiwaAgent /);
    }
    expect(source('components/workflow/InfiniteWorkflow.tsx')).toMatch(/<NaiwaPresenceLayer nodes=\{project\.nodes\}/);
    expect(source('RouterHost.tsx')).toMatch(/path="\/naiwa"/);
  });
});

describe('奶蛙动画系统 · 画布在场', () => {
  const nodes = [
    { id: 'frame', type: 'subgraph', position: { x: 0, y: 0 }, width: 400, height: 200 },
    { id: 'shot', type: 'video', metadata: { href: 'clip.mp4' }, position: { x: 500, y: 0 }, width: 300, height: 160 },
    { id: 'blank', type: 'image', metadata: {}, position: { x: 900, y: 0 }, width: 200, height: 200 },
  ];

  it('progress: border snake only on nodes with content, inner shimmer on a blank node; flying leaves a dotted trail; thought rotates every 3s', () => {
    vi.useFakeTimers();
    expect(naiwaNodeHasContent(nodes[0])).toBe(true);
    expect(naiwaNodeHasContent(nodes[1])).toBe(true);
    expect(naiwaNodeHasContent(nodes[2])).toBe(false);
    act(() => {
      useNaiwaPresenceStore.getState().upsert({ id: 'a', name: '奶蛙', tint: 'mint', state: 'working', target: { nodeId: 'blank' }, thought: ['先读剧本', '角色要三个'] });
    });
    const { container } = render(<NaiwaPresenceLayer nodes={nodes} zoom={1} />);
    expect(container.querySelector('[data-testid="naiwa-presence-shimmer"]')).not.toBeNull();
    expect(container.querySelector('.naiwa-presence__snake')).toBeNull();
    expect(container.querySelector('[data-testid="naiwa-presence-thought"]')?.textContent).toBe('先读剧本');
    act(() => { vi.advanceTimersByTime(NAIWA_THOUGHT_MS); });
    expect(container.querySelector('[data-testid="naiwa-presence-thought"]')?.textContent).toBe('角色要三个');
    act(() => { useNaiwaPresenceStore.getState().moveTo('a', { nodeId: 'shot' }); });
    expect(container.querySelector('[data-testid="naiwa-presence-trail"]')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(NAIWA_MOVE_MS); });
    expect(container.querySelector('[data-testid="naiwa-presence-trail"]')).toBeNull();
    expect(container.querySelector('.naiwa-presence__snake')).not.toBeNull();
  });

  it('moveTo flies (moving) and arrives as working', () => {
    vi.useFakeTimers();
    const store = useNaiwaPresenceStore.getState();
    store.upsert({ id: 'a', name: '奶蛙', tint: 'mint', state: 'thinking', target: { nodeId: 'frame' } });
    store.moveTo('a', { nodeId: 'shot' });
    expect(useNaiwaPresenceStore.getState().agents.a).toMatchObject({ state: 'moving', target: { nodeId: 'shot' } });
    vi.advanceTimersByTime(NAIWA_MOVE_MS);
    expect(useNaiwaPresenceStore.getState().agents.a.state).toBe('working');
  });

  it('draws body, caption, snake border and group brackets for each agent; skips agents whose node is gone', () => {
    act(() => {
      const store = useNaiwaPresenceStore.getState();
      store.upsert({ id: 'a', name: '奶蛙', tint: 'mint', state: 'working', target: { nodeId: 'frame' }, bracket: true });
      store.upsert({ id: 'b', name: '奶蛙 B', tint: 'sky', state: 'asking', target: { nodeId: 'shot' } });
      store.upsert({ id: 'c', name: '奶蛙 C', tint: 'violet', state: 'working', target: { nodeId: 'missing' } });
    });
    const { container } = render(<NaiwaPresenceLayer nodes={nodes} zoom={1} />);
    const agents = container.querySelectorAll('[data-testid="naiwa-presence"]');
    expect(agents).toHaveLength(2);
    const a = container.querySelector('[data-agent="a"]') as HTMLElement;
    expect(a.querySelector('.naiwa-presence__snake')).not.toBeNull();
    expect(a.querySelectorAll('.naiwa-presence__brackets i')).toHaveLength(4);
    expect(a.querySelector('.naiwa-presence__caption')?.textContent).toBe('奶蛙正在处理…');
    expect(a.querySelector('.naiwa-presence__caption')?.hasAttribute('data-shimmer')).toBe(true);
    const b = container.querySelector('[data-agent="b"]') as HTMLElement;
    // 等用户时没有蛇形描边（静止本身就是信号），caption 说清楚在等什么。
    expect(b.querySelector('.naiwa-presence__snake')).toBeNull();
    expect(b.querySelector('.naiwa-presence__caption')?.textContent).toBe('奶蛙 B 在等你回答');
    expect(b.querySelector('[role="status"]')?.textContent).toContain('奶蛙 B');
  });

  it('body scale counters zoom within bounds; snake paths start at the top-right corner and meet at the bottom-left', () => {
    expect(naiwaBodyScale(1)).toBe(1);
    expect(naiwaBodyScale(0.5)).toBe(2);
    expect(naiwaBodyScale(0.1)).toBe(2.5);
    expect(naiwaBodyScale(4)).toBe(0.6);
    const [clockwise, counter] = snakePaths(200, 100, 10);
    expect(clockwise.startsWith('M 190 0')).toBe(true);
    expect(counter.startsWith('M 190 0')).toBe(true);
    expect(clockwise.endsWith('L 10 100')).toBe(true);
    expect(counter.endsWith('10 100')).toBe(true);
    expect(naiwaCaption('idle', '奶蛙')).toBe('');
  });
});
