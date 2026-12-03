// 奶蛙动画系统（Phase 0）守卫：一套状态 / 动效 / 尺寸 / 身份色；业务只用 NaiwaAgent；画布在场层与 store 的行为。
import { act, render } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NaiwaAgent, useNaiwaState } from '../components/brand/NaiwaAgent';
import { NAIWA_THOUGHT_MS, NaiwaPresenceLayer, naiwaBodyScale, naiwaCaption, naiwaNodeHasContent, snakePaths } from '../components/brand/NaiwaPresenceLayer';
import {
  NAIWA_MOTION,
  NAIWA_SIZE_PIXEL,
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
import { NaiwaPixel, naiwaPixelFit } from '../components/brand/NaiwaPixel';
import { NaiwaSprite } from '../components/brand/NaiwaSprite';
import {
  NAIWA_ART,
  NAIWA_CHARACTERS,
  NAIWA_GRID,
  NAIWA_LAND_MS,
  NAIWA_PALETTE,
  NAIWA_STRIPS,
  NAIWA_TINT_CHARACTER,
  naiwaComposeFrame,
  naiwaLookFrom,
  naiwaOpticalOffset,
  naiwaStripMs,
  type NaiwaLod,
} from '../components/brand/naiwaPixelArt';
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

  it('has four sizes that land on whole pixels: avatar 20 (10-grid ×2), composer 32 (16 ×2), body 48 (16 ×3), guide 64 (16 ×4)', () => {
    expect(NAIWA_SIZE_PX).toEqual({ avatar: 20, composer: 32, body: 48, guide: 64 });
    for (const size of Object.keys(NAIWA_SIZE_PX) as Array<keyof typeof NAIWA_SIZE_PX>) {
      const fit = NAIWA_SIZE_PIXEL[size];
      expect(Number.isInteger(fit.scale), size).toBe(true);
      expect(NAIWA_GRID[fit.lod] * fit.scale, size).toBe(NAIWA_SIZE_PX[size]);
    }
    expect(NAIWA_SIZE_PIXEL.avatar.lod).toBe('micro');
  });

  it('styles every ring mode and every non-thinking face in naiwa.css, with a reduced-motion fallback', () => {
    const sheet = css('naiwa.css');
    const rings = new Set(Object.values(NAIWA_MOTION).map(motion => motion.ring));
    for (const ring of rings) if (ring !== 'faint') expect(sheet, ring).toContain(`[data-ring='${ring}']`);
    // 脸不再靠 CSS 关键帧：每个状态一条像素精灵条（naiwaPixelArt.NAIWA_STRIPS），CSS 只负责 steps() 播放与减弱动效停帧。
    for (const state of NAIWA_STATES) expect(NAIWA_STRIPS[state]?.frames.length, state).toBeGreaterThan(0);
    expect(sheet).toMatch(/steps\(var\(--naiq-steps\)/);
    expect(sheet).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.naiq__strip\[data-animated\] \{ animation: none !important; transform: translateX\(calc\(var\(--naiq-rest\)/);
    expect(sheet).not.toMatch(/naiwa-think|nw-lid|nw-pupil/);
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
    expect(container.querySelector('.naiq')).not.toBeNull();
    expect(el.dataset.character).toBe('dan'); // sky → 奶蛋：身份 = 角色 + 环色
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

describe('奶家人像素精灵（大头 Q 版，2026-12-03）', () => {
  const lods: NaiwaLod[] = ['full', 'micro'];
  const mask = (grid: string[]) => grid.map(row => row.replace(/[^.]/g, '#')).join('\n');
  const diff = (a: string[], b: string[]) => a.reduce((n, row, y) => n + [...row].filter((ink, x) => ink !== b[y][x]).length, 0);

  it('hand-authored grids: 16×16 full / 10×10 avatar, ≤ 8 palette inks, a dark outline, six distinct silhouettes', () => {
    expect(Object.keys(NAIWA_PALETTE).length).toBeLessThanOrEqual(8);
    for (const character of NAIWA_CHARACTERS) for (const lod of lods) {
      const grid = NAIWA_ART[character][lod];
      expect(grid, `${character} ${lod}`).toHaveLength(NAIWA_GRID[lod]);
      for (const row of grid) {
        expect(row.length, `${character} ${lod} ${row}`).toBe(NAIWA_GRID[lod]);
        expect(row, row).toMatch(/^[.oyhswbtc]+$/);
      }
      // 每个不透明格的左右邻居里，最外圈一定是描边色 o（1 格深色描边）。
      for (const row of grid) {
        const first = row.search(/[^.]/);
        const last = row.length - 1 - [...row].reverse().join('').search(/[^.]/);
        if (first >= 0) { expect(row[first], `${character} ${lod} ${row}`).toBe('o'); expect(row[last], `${character} ${lod} ${row}`).toBe('o'); }
      }
    }
    for (const lod of lods) expect(new Set(NAIWA_CHARACTERS.map(character => mask(NAIWA_ART[character][lod]))).size, lod).toBe(NAIWA_CHARACTERS.length);
    // 身份 = 角色 + 环色：mint 永远是主 Agent 奶蛙；六个环色对应六个不同的家人。
    expect(NAIWA_TINT_CHARACTER.mint).toBe('naiwa');
    expect(new Set(Object.values(NAIWA_TINT_CHARACTER)).size).toBe(NAIWA_TINTS.length);
  });

  it('every state has a sprite strip whose timing matches the motion table (loops = one cycle, one-shots = until the last frame)', () => {
    for (const state of NAIWA_STATES) {
      const strip = NAIWA_STRIPS[state];
      const motion = NAIWA_MOTION[state];
      expect(strip.rest, state).toBeLessThan(strip.frames.length);
      if (motion.kind !== 'still') expect(naiwaStripMs(strip), state).toBe(motion.durationMs);
      if (motion.kind === 'once') expect(strip.loop, state).toBe(false);
    }
    // 状态切换时长落在 craft 的 120 / 200 / 320 / 520 档上（循环本身的周期除外）。
    for (const state of NAIWA_STATES) if (NAIWA_MOTION[state].kind === 'still') expect([120, 200, 320, 520], state).toContain(NAIWA_MOTION[state].durationMs);
    expect(NAIWA_MOTION.moving.durationMs).toBe(520);
    expect(NAIWA_MOVE_MS).toBe(520);
  });

  it('expressions read at 20 and 32px: the rest frames of idle / done / error / asleep / asking differ clearly in both LODs', () => {
    const key = ['idle', 'done', 'error', 'queued', 'asking'] as const;
    for (const character of NAIWA_CHARACTERS) for (const lod of lods) {
      const frames = key.map(state => naiwaComposeFrame(character, lod, NAIWA_STRIPS[state].frames[NAIWA_STRIPS[state].rest]).grid);
      for (let i = 0; i < frames.length; i += 1) for (let j = i + 1; j < frames.length; j += 1) {
        expect(diff(frames[i], frames[j]), `${character} ${lod} ${key[i]} vs ${key[j]}`).toBeGreaterThanOrEqual(lod === 'micro' ? 3 : 4);
      }
    }
  });

  it('pupils follow a look target; done has an aha frame, a jump and a landing squash; moving anticipates then stretches', () => {
    const right = naiwaComposeFrame('naiwa', 'full', { eyes: 'open', mouth: 'smile', look: 'follow' }, [1, 0]).grid;
    const left = naiwaComposeFrame('naiwa', 'full', { eyes: 'open', mouth: 'smile', look: 'follow' }, [-1, 0]).grid;
    expect(diff(left, right)).toBeGreaterThan(0);
    expect(naiwaLookFrom(10, 0)).toEqual([1, 0]);
    expect(naiwaLookFrom(-5, 5)).toEqual([-1, 1]);
    expect(naiwaLookFrom(0, 0)).toEqual([0, 0]);
    const done = NAIWA_STRIPS.done.frames;
    expect(done[0].eyes).toBe('wide');
    expect(done.some(frame => (frame.dy ?? 0) < 0)).toBe(true);
    expect(done.some(frame => frame.squash === 'squash')).toBe(true);
    expect(NAIWA_STRIPS.moving.frames[0].squash).toBe('squash');
    expect(NAIWA_STRIPS.moving.frames[1].squash).toBe('stretch');
    expect(NAIWA_STRIPS.queued.frames.every(frame => frame.eyes === 'sleep')).toBe(true);
  });

  it('optical centring: the visual mass lands within half a pixel-cell of the box centre at every size', () => {
    for (const character of NAIWA_CHARACTERS) for (const size of Object.keys(NAIWA_SIZE_PX) as Array<keyof typeof NAIWA_SIZE_PX>) {
      const { lod, scale } = NAIWA_SIZE_PIXEL[size];
      const box = NAIWA_SIZE_PX[size];
      const g = NAIWA_GRID[lod];
      const optical = naiwaOpticalOffset(character, lod);
      const left = Math.round((box - g * scale) / 2 + optical.x * scale);
      const top = Math.round((box - g * scale) / 2 + optical.y * scale);
      // 视觉重心 = 包围盒中心 - optical；放进框后离框中心不超过半格。
      const cx = left + (g / 2 - optical.x) * scale;
      const cy = top + (g / 2 - optical.y) * scale;
      expect(Math.abs(cx - box / 2), `${character} ${size}`).toBeLessThanOrEqual(scale / 2 + 1e-9);
      expect(Math.abs(cy - box / 2), `${character} ${size}`).toBeLessThanOrEqual(scale / 2 + 1e-9);
      expect(Number.isInteger(left) && Number.isInteger(top)).toBe(true);
    }
  });

  it('renders crisp: integer cell scale, crispEdges, one <defs> entry per distinct frame; landing plays after moving', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<NaiwaAgent state={'moving'} size={'body'} />);
    const strip = container.querySelector('.naiq__strip') as SVGElement;
    expect(strip.getAttribute('shape-rendering')).toBe('crispEdges');
    expect(Number(strip.getAttribute('height'))).toBe((16 + 10) * 3);
    expect(container.querySelectorAll('.naiq__strip defs > g').length).toBeLessThanOrEqual(NAIWA_STRIPS.moving.frames.length);
    expect(container.querySelectorAll('.naiq__strip use')).toHaveLength(NAIWA_STRIPS.moving.frames.length);
    rerender(<NaiwaAgent state={'working'} size={'body'} />);
    expect(container.querySelector('.naiq')?.hasAttribute('data-landing')).toBe(true);
    act(() => { vi.advanceTimersByTime(NAIWA_LAND_MS); });
    expect(container.querySelector('.naiq')?.hasAttribute('data-landing')).toBe(false);
    expect(naiwaPixelFit(26)).toEqual({ lod: 'full', scale: 1 });
    expect(naiwaPixelFit(34)).toEqual({ lod: 'full', scale: 2 });
    expect(naiwaPixelFit(12)).toEqual({ lod: 'micro', scale: 1 });
    const pixel = render(<NaiwaPixel character={'mao'} state={'idle'} lod={'micro'} scale={2} />);
    expect(pixel.container.querySelector('.naiq')?.getAttribute('data-character')).toBe('mao');
  });

  it('flight is a spring with anticipation and overshoot; the presence body uses it; pixel art ships no raster image', () => {
    const sheet = css('naiwa.css');
    const curve = /--naiwa-flight: linear\(([^)]*)\)/.exec(sheet)?.[1] ?? '';
    const values = curve.split(',').map(part => Number.parseFloat(part.trim()));
    expect(Math.min(...values)).toBeLessThan(0);
    expect(Math.max(...values)).toBeGreaterThan(1);
    expect(sheet).toMatch(/--naiwa-flight-ms: 520ms/);
    expect(css('naiwaPresence.css')).toMatch(/transition: left var\(--naiwa-flight-ms[^;]*var\(--naiwa-flight/);
    for (const file of ['components/brand/NaiwaAgent.tsx', 'components/brand/NaiwaPixel.tsx', 'components/brand/naiwaPixelArt.ts']) {
      expect(source(file), file).not.toMatch(/\.(webp|png|jpe?g|gif)['"]/);
    }
  });

  it('NaiFamily sprites default to the same pixel family (clay stays selectable)', () => {
    const { container } = render(<NaiwaSprite character={'egg'} state={'gen'} size={32} forceVisible />);
    expect(container.querySelector('[data-skin="pixel"] .naiq')?.getAttribute('data-character')).toBe('dan');
    expect(source('stores/useNaiwaSpriteStore.ts')).toMatch(/skin: 'pixel',/);
  });
});
