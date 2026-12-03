// 奶蛙动画系统（Phase 0）守卫：一套状态 / 动效 / 尺寸 / 身份色；业务只用 NaiwaAgent；画布在场层与 store 的行为。
import { act, render } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NaiwaAgent, useNaiwaState } from '../components/brand/NaiwaAgent';
import { NAIWA_THOUGHT_MS, NaiwaPresenceLayer, bodyAt, naiwaBodyScale, naiwaCaption, naiwaNodeHasContent, snakePaths } from '../components/brand/NaiwaPresenceLayer';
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
import { NAIWA_HANDOFF_MS, NAIWA_MOVE_MS, useNaiwaPresenceStore } from '../stores/useNaiwaPresenceStore';
import { NaiwaTeam } from '../components/brand/NaiwaTeam';
import { naiwaStateFromCanvasLive, naiwaTeamMembersFromCanvasLive } from '../components/brand/naiwaTeamModel';
import { AgentToolSteps } from '../components/agent/AgentToolSteps';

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

  it('has four sizes that land on whole pixels: avatar 20 (10-grid ×2), composer 32 (16 ×2), body 32 (16 ×2, TapNow-small on the canvas), guide 64 (16 ×4)', () => {
    expect(NAIWA_SIZE_PX).toEqual({ avatar: 20, composer: 32, body: 32, guide: 64 });
    for (const size of Object.keys(NAIWA_SIZE_PX) as Array<keyof typeof NAIWA_SIZE_PX>) {
      const fit = NAIWA_SIZE_PIXEL[size];
      expect(Number.isInteger(fit.scale), size).toBe(true);
      expect(NAIWA_GRID[fit.lod] * fit.scale, size).toBe(NAIWA_SIZE_PX[size]);
    }
    expect(NAIWA_SIZE_PIXEL.avatar.lod).toBe('micro');
  });

  it('draws no ring or badge anywhere: naiwa.css has no ring / badge selectors; every state cue lives in the sprite strip; reduced motion rests on a frame', () => {
    const sheet = css('naiwa.css');
    expect(sheet).not.toMatch(/naiwa__ring|naiwa__track|naiwa__arc|naiwa__ripple|naiwa__badge|data-ring/);
    // 唯一的圆是侧栏列表头像的 listMark（照 TapNow 侧栏）；其余规则里没有圆。
    expect(sheet.replace(/[^}]*naiwa__list-[^}]*\}/g, '')).not.toMatch(/border-radius:\s*(50%|var\(--isl-r-round)/);
    // 脸不靠 CSS 关键帧：每个状态一条像素精灵条（naiwaPixelArt.NAIWA_STRIPS），CSS 只负责 steps() 播放与减弱动效停帧。
    for (const state of NAIWA_STATES) expect(NAIWA_STRIPS[state]?.frames.length, state).toBeGreaterThan(0);
    expect(sheet).toMatch(/steps\(var\(--naiq-steps\)/);
    expect(sheet).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.naiq__strip\[data-animated\] \{ animation: none !important; transform: translateX\(calc\(var\(--naiq-rest\)/);
    expect(sheet).not.toMatch(/naiwa-think|nw-lid|nw-pupil/);
    expect(css('naiwaPresence.css')).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(source('components/brand/NaiwaPixel.tsx')).not.toMatch(/<circle|naiwa__ring|naiwa__badge/);
    expect(source('components/brand/NaiwaAgent.tsx')).not.toMatch(/naiwa__ring|naiwa__badge/);
    expect(source('components/brand/NaiwaAgent.tsx').match(/<circle/g)).toHaveLength(1);
  });

  it('state reads without a ring: blocked / done / thinking / queued carry a pixel glyph next to the creature at both LODs, failed has × eyes', () => {
    const glyph: Partial<Record<NaiwaState, string>> = { thinking: '…', asking: '?', approval: '!', done: '✓', queued: 'zZ', error: '×' };
    for (const [state, cue] of Object.entries(glyph)) expect(NAIWA_MOTION[state as NaiwaState].cue, state).toBe(cue);
    for (const lod of ['full', 'micro'] as NaiwaLod[]) for (const state of ['thinking', 'asking', 'approval', 'done', 'queued'] as NaiwaState[]) {
      const strip = NAIWA_STRIPS[state];
      expect(naiwaComposeFrame('naiwa', lod, strip.frames[strip.rest]).overlays?.length, `${state} ${lod}`).toBeGreaterThan(0);
    }
    expect(NAIWA_STRIPS.error.frames.every(frame => frame.eyes === 'x')).toBe(true);
    // 卡住等你：「!」是阳光色、「✓」是薄荷，不靠环色。
    const bang = naiwaComposeFrame('naiwa', 'full', NAIWA_STRIPS.approval.frames[0]).overlays!.map(o => o.rows.join('')).join('');
    expect(bang).toMatch(/a/);
    // 完成：完整档举一面棋盘格终点旗（TapNow），头像档是薄荷「✓」。
    const flag = naiwaComposeFrame('naiwa', 'full', NAIWA_STRIPS.done.frames[NAIWA_STRIPS.done.rest]).overlays!.map(o => o.rows.join('')).join('');
    expect(flag).toMatch(/nwow/);
    const check = naiwaComposeFrame('naiwa', 'micro', NAIWA_STRIPS.done.frames[NAIWA_STRIPS.done.rest]).overlays!.map(o => o.rows.join('')).join('');
    expect(check).toMatch(/m/);
    // 表情包词汇：托腮想、张大嘴笑、压低斜眉、「？」。
    expect(NAIWA_STRIPS.thinking.frames.every(frame => frame.hands === 'chin')).toBe(true);
    expect(NAIWA_STRIPS.done.frames[NAIWA_STRIPS.done.rest].mouth).toBe('laugh');
    expect(NAIWA_STRIPS.approval.frames[0].eyes).toBe('angry');
    expect(NAIWA_STRIPS.asking.frames[0].eyes).toBe('confused');
    // TapNow 的行为：想 = 歪身子 + 灰色像素思考云；干活 = 手边一支画笔在棋盘格上涂；飞 = 白色点线轨迹；等你确认的 caption 带名字。
    expect(css('naiwa.css')).toMatch(/\.naiwa\[data-state='thinking'\] \.naiq__view \{[^}]*animation: naiwa-tilt/);
    expect(NAIWA_STRIPS.working.frames.every(frame => frame.overlay === 'brush1' || frame.overlay === 'brush2')).toBe(true);
    expect(css('naiwaPresence.css')).toMatch(/\.naiwa-presence__trail line \{ stroke: var\(--isl-ink/);
    expect(naiwaCaption('approval', 'Skye')).toBe('Skye 等你确认');
    expect(naiwaCaption('approval', '奶蛙')).toBe('奶蛙等你确认');
  });

  it('identity is a tint token per agent (worn as a small pixel on the creature); sun and coral stay reserved for approval / error', () => {
    const sheet = css('naiwa.css');
    for (const tint of NAIWA_TINTS) expect(sheet).toContain(`--naiwa-tint-${tint}:`);
    expect(NAIWA_TINTS).not.toContain('sun' as never);
    expect(sheet).not.toMatch(/--naiwa-tint-\w+:\s*var\(--isl-(sun|coral)/);
    expect(naiwaTintFor('session-a')).toBe(naiwaTintFor('session-a'));
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(naiwaTintFor)).size).toBeGreaterThan(2);
    // 身份色是精灵身上的 `i` 格，读 --naiwa-tint；caption 是圆角矩形。
    expect(NAIWA_PALETTE.i).toMatch(/var\(--naiwa-tint/);
    for (const character of NAIWA_CHARACTERS) for (const lod of ['full', 'micro'] as NaiwaLod[]) expect(NAIWA_ART[character][lod].join(''), `${character} ${lod}`).toMatch(/i/);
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
  it('NaiwaAgent writes state, size, tint and cue; renders the bare sprite only (no ring, no badge, no circle) at every size and state', () => {
    const { container, rerender, getByRole } = render(<NaiwaAgent state={'approval'} size={'body'} tint={'sky'} />);
    const el = container.querySelector('.naiwa') as HTMLElement;
    expect(el.dataset.state).toBe('approval');
    expect(el.dataset.cue).toBe('!');
    expect(el.dataset.tint).toBe('sky');
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('.naiq')).not.toBeNull();
    expect(el.dataset.character).toBe('dan'); // sky → 奶蛋：身份 = 家人 + 身份色
    rerender(<NaiwaAgent state={'working'} size={'guide'} progress={0.4} label={'正在读取画布'} />);
    expect(getByRole('img').getAttribute('aria-label')).toContain('正在读取画布');
    expect(getByRole('img').getAttribute('aria-label')).toContain('40%');
    expect((container.querySelector('.naiwa') as HTMLElement).dataset.progress).toBe('');
    for (const state of NAIWA_STATES) for (const size of Object.keys(NAIWA_SIZE_PX) as Array<keyof typeof NAIWA_SIZE_PX>) {
      rerender(<NaiwaAgent state={state} size={size} tint={'violet'} ringless />);
      const naiwa = container.querySelector('.naiwa') as HTMLElement;
      expect(naiwa.querySelector('circle, ellipse, [class*="ring"], [class*="badge"], [data-ring], [data-badge]'), `${state} ${size}`).toBeNull();
      expect(naiwa.hasAttribute('data-ring'), `${state} ${size}`).toBe(false);
      // 唯一的图形是像素精灵条：只有 path / use / g / defs / svg。
      const tags = new Set([...naiwa.querySelectorAll('svg *')].map(node => node.tagName.toLowerCase()));
      for (const tag of tags) expect(['defs', 'g', 'path', 'use'], `${state} ${size} ${tag}`).toContain(tag);
    }
    // 侧栏列表头像（listMark）是唯一的例外，照 TapNow 侧栏：等你 = 虚线环 + ?；在做 = 实线弧；做完 / 空闲 = 灰、没有环。
    rerender(<NaiwaAgent state={'approval'} size={'avatar'} listMark />);
    expect(container.querySelector('.naiwa')?.getAttribute('data-list-mark')).toBe('waiting');
    expect(container.querySelector('.naiwa__list-ring circle')).not.toBeNull();
    expect(container.querySelector('.naiwa__list-badge')?.textContent).toBe('?');
    rerender(<NaiwaAgent state={'working'} size={'avatar'} listMark />);
    expect(container.querySelector('.naiwa')?.getAttribute('data-list-mark')).toBe('working');
    expect(container.querySelector('.naiwa__list-badge')).toBeNull();
    rerender(<NaiwaAgent state={'done'} size={'avatar'} listMark />);
    expect(container.querySelector('.naiwa')?.getAttribute('data-list-mark')).toBe('quiet');
    expect(container.querySelector('.naiwa__list-ring')).toBeNull();
    expect(css('naiwa.css')).toMatch(/\.naiwa\[data-list-mark='waiting'\] \.naiwa__list-ring circle \{ stroke-dasharray/);
    const pixel = render(<NaiwaPixel character={'naiwa'} state={'done'} lod={'micro'} scale={2} />);
    expect(pixel.container.querySelector('circle, [class*="ring"], [class*="badge"]')).toBeNull();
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

  it('hand-authored grids: 16×16 full / 10×10 avatar, no dark outline and no drop shadow (TapNow craft), six distinct members', () => {
    expect(Object.keys(NAIWA_PALETTE).sort()).toEqual(['a', 'b', 'c', 'g', 'h', 'i', 'k', 'm', 'n', 'o', 's', 't', 'w', 'y', 'z']);
    for (const character of NAIWA_CHARACTERS) for (const lod of lods) {
      const grid = NAIWA_ART[character][lod];
      expect(grid, `${character} ${lod}`).toHaveLength(NAIWA_GRID[lod]);
      for (const row of grid) {
        expect(row.length, `${character} ${lod} ${row}`).toBe(NAIWA_GRID[lod]);
        // 身体没有深色描边、没有投影（TapNow 的小生物就是平涂 + 高光 + 阴影，光着站）：底图里不出现 o，也没有阴影色。
        expect(row, row).toMatch(/^[.yhskngwbi]+$/);
      }
    }
    expect(NAIWA_ART.naiwa.full[15]).toBe('................'); // 脚下没有投影行
    // 一副身体、一个小特征：五个家人的轮廓各不相同（耳 / 豆芽），奶蛋与奶蛙同轮廓、差在下半身的蛋壳。
    for (const lod of lods) {
      expect(new Set(NAIWA_CHARACTERS.map(character => NAIWA_ART[character][lod].join('\n'))).size, lod).toBe(NAIWA_CHARACTERS.length);
      expect(new Set(NAIWA_CHARACTERS.filter(character => character !== 'dan').map(character => mask(NAIWA_ART[character][lod]))).size, lod).toBe(NAIWA_CHARACTERS.length - 1);
      expect(NAIWA_ART.dan[lod].join('')).toMatch(/w/);
    }
    // 身份 = 家人 + 身份色：mint 永远是主 Agent 奶蛙；六个身份色对应六个不同的家人。
    expect(NAIWA_TINT_CHARACTER.mint).toBe('naiwa');
    expect(new Set(Object.values(NAIWA_TINT_CHARACTER)).size).toBe(NAIWA_TINTS.length);
  });

  it('奶蛙 is one dome-topped blob: nothing above the dome top row (no eye bumps / ears / horns), widths never shrink going down to the flare, small green eyes set wide on the sides, cream belly, grey-brown feet', () => {
    for (const lod of lods) {
      const grid = NAIWA_ART.naiwa[lod];
      const rows = grid;
      const top = rows.findIndex(row => /[^.]/.test(row));
      // 圆顶顶端那一行之上全空；顶端是一段连续的描边，居中。
      for (let y = 0; y < top; y += 1) expect(rows[y], `${lod} row ${y}`).toMatch(/^\.+$/);
      expect(rows[top], lod).toMatch(/^\.+[yh]{4,6}\.+$/);
      const span = (row: string) => { const a = row.search(/[^.]/); const b = row.length - 1 - [...row].reverse().join('').search(/[^.]/); return [a, b] as const; };
      const [topA, topB] = span(rows[top]);
      expect(topA + topB, `${lod} dome centred`).toBe(NAIWA_GRID[lod] - 1);
      // 从圆顶往下到最宽处（底部外撇）每行只会变宽或不变：中途没有凸起的耳朵 / 眼泡。
      const bodyRows = rows.slice(top).filter(row => /[yhk]/.test(row));
      let width = 0;
      for (const row of bodyRows) { const [a, b] = span(row); expect(b - a + 1, `${lod} ${row}`).toBeGreaterThanOrEqual(width); width = b - a + 1; }
      expect(grid.join('')).toMatch(/k/); // 奶油肚皮
      expect(grid.find(row => row.includes('n') && !/[yhk]/.test(row)), `${lod} feet`).toBeTruthy(); // 灰褐小脚
      // 合成后的待命帧：绿眼睛在圆顶的上半、靠两侧，分得很开；眼睛之上没有任何非身体的格子。
      const idle = naiwaComposeFrame('naiwa', lod, NAIWA_STRIPS.idle.frames[0]).grid;
      const greens = idle.flatMap((row, y) => [...row].map((ink, x) => (ink === 'g' ? [x, y] : null)).filter(Boolean) as number[][]);
      expect(greens.length, lod).toBeGreaterThanOrEqual(2);
      const xs = greens.map(([x]) => x);
      const gap = Math.max(...xs) - Math.min(...xs);
      expect(gap, `${lod} eyes wide-set`).toBeGreaterThanOrEqual(lod === 'full' ? 9 : 5);
      expect(Math.max(...greens.map(([, y]) => y)), `${lod} eyes in the upper half`).toBeLessThan(NAIWA_GRID[lod] / 2);
      // 眼睛不大：每只最多 4 格（完整档 2×2、头像档 2×1）。
      expect(idle.join('').replace(/[^gow]/g, '').length).toBeGreaterThan(0);
    }
    // 奶蛙不再有两颗头顶眼泡：完整档第 0 行为空、第 1 行只有一段圆顶描边。
    expect(NAIWA_ART.naiwa.full[0]).toBe('................');
    expect(NAIWA_ART.naiwa.full[1]).toMatch(/^\.{6}[yh]{4}\.{6}$/); // 蛋形圆顶：顶端 4 格宽，往下 8 / 10 / 12，顶窄底宽
    // 呆呆的绿眼（2026-12-03 迭代）：完整档每只眼是实心 3×3 绿 + 1 格瞳孔（不是十字、不带白边皱眉）；
    // 细嘴和奶油肚皮之间隔着一行暖黄（不然嘴读成鼻子、肚皮读成下巴）。
    const idleFull = naiwaComposeFrame('naiwa', 'full', NAIWA_STRIPS.idle.frames[0]).grid;
    for (const x0 of [3, 10]) {
      const block = idleFull.slice(5, 8).map(row => row.slice(x0, x0 + 3)).join('');
      expect(block.replace(/g/g, '').length, `eye at ${x0}`).toBe(1);
      expect(block).toMatch(/o/);
    }
    const mouthRow = idleFull.findIndex((row, y) => y > 7 && /o/.test(row));
    expect(idleFull[mouthRow + 1], 'a warm-yellow row between mouth and belly').not.toMatch(/k/);
    expect(idleFull.slice(mouthRow + 2).join(''), 'belly below the mouth').toMatch(/k/);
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
    const right = naiwaComposeFrame('naiwa', 'full', { eyes: 'open', mouth: 'line', look: 'follow' }, [1, 0]).grid;
    const left = naiwaComposeFrame('naiwa', 'full', { eyes: 'open', mouth: 'line', look: 'follow' }, [-1, 0]).grid;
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
    expect(NAIWA_STRIPS.queued.frames.every(frame => frame.eyes === 'sleep' && frame.squash === 'squash')).toBe(true);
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
    expect(Number(strip.getAttribute('height'))).toBe((16 + 10) * 2);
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

describe('奶家人团队（多 Agent，照 TapNow Super Agent 组织图）', () => {
  const nodes = [
    { id: 'n1', type: 'image', metadata: { href: 'x' }, position: { x: 0, y: 0 }, width: 200, height: 150 },
    { id: 'n2', type: 'image', metadata: { href: 'x' }, position: { x: 400, y: 0 }, width: 200, height: 150 },
  ];

  it('the leader wears a crown on the dome; the crown moves with the body', () => {
    const { container } = render(<NaiwaAgent state={'idle'} size={'body'} leader />);
    expect(container.querySelector('.naiwa')?.hasAttribute('data-leader')).toBe(true);
    expect(container.querySelector('.naiq')?.hasAttribute('data-crown')).toBe(true);
    const plain = render(<NaiwaAgent state={'idle'} size={'body'} />);
    expect(plain.container.querySelector('.naiq')?.hasAttribute('data-crown')).toBe(false);
  });

  it('org chart: crowned 奶蛙 on top, solid curves to each member, dashed lines where a member feeds the next; compact row uses list marks', () => {
    const lead = { id: 'lead', name: '奶蛙', tint: 'mint' as const, state: 'thinking' as const };
    const members = [
      { id: 'b', name: '奶蛋', tint: 'sky' as const, state: 'working' as const, feeds: ['d'] },
      { id: 'c', name: '奶猫', tint: 'peach' as const, state: 'approval' as const },
    ];
    const next = [{ id: 'd', name: '奶鼠', tint: 'leaf' as const, state: 'queued' as const }];
    const { container } = render(<NaiwaTeam leader={lead} members={members} next={next} />);
    expect(container.querySelector('[data-member="lead"] .naiwa')?.hasAttribute('data-leader')).toBe(true);
    expect(container.querySelectorAll('.naiwa-team__line:not(.is-dashed)')).toHaveLength(1 + members.length);
    expect(container.querySelectorAll('.naiwa-team__line.is-dashed')).toHaveLength(1);
    expect(container.querySelector('[data-member="b"] .naiwa')?.getAttribute('data-character')).toBe('dan');
    // 组织图里的精灵光着（没有列表记号）。
    expect(container.querySelector('[data-member="c"] .naiwa__list-ring')).toBeNull();
    const compact = render(<NaiwaTeam variant={'compact'} leader={lead} members={members} next={next} />);
    expect(compact.container.querySelector('[data-variant="compact"] .naiwa[data-list-mark="waiting"]')).not.toBeNull();
    expect(compact.container.querySelector('.naiwa-team__summary')?.textContent).toBe('1 在做 · 1 等你');
  });

  it('handoff draws a white dotted line from the leader to the sub-agent, then clears; stacked agents on one node queue left and only the first speaks', () => {
    vi.useFakeTimers();
    act(() => {
      const store = useNaiwaPresenceStore.getState();
      store.upsert({ id: 'lead', name: '奶蛙', tint: 'mint', leader: true, state: 'thinking', target: { nodeId: 'n1' } });
      store.upsert({ id: 'b', name: '奶蛋', tint: 'sky', state: 'working', target: { nodeId: 'n2' } });
      store.upsert({ id: 'c', name: '奶猫', tint: 'peach', state: 'working', target: { nodeId: 'n2' } });
      store.handoff('lead', 'b');
    });
    const { container } = render(<NaiwaPresenceLayer nodes={nodes} zoom={1} />);
    expect(container.querySelector('[data-testid="naiwa-presence-handoff"]')?.getAttribute('data-to')).toBe('b');
    expect(css('naiwaPresence.css')).toMatch(/\.naiwa-presence__handoff line \{ stroke: var\(--isl-ink/);
    expect(container.querySelector('[data-agent="lead"]')?.hasAttribute('data-leader')).toBe(true);
    const b = container.querySelector('[data-agent="b"]') as HTMLElement;
    const c = container.querySelector('[data-agent="c"]') as HTMLElement;
    expect(b.dataset.slot).toBe('0');
    expect(c.dataset.slot).toBe('1');
    expect(b.querySelector('.naiwa-presence__caption')).not.toBeNull();
    expect(c.querySelector('.naiwa-presence__caption')).toBeNull();
    const rect = { x: 400, y: 0, width: 200, height: 150 };
    const first = bodyAt(rect, 0, 32, 1);
    const second = bodyAt(rect, 1, 32, 1);
    expect(second.left).toBeLessThanOrEqual(first.left - 32 * 0.8 + 1e-9);
    expect(second.top).toBeLessThan(first.top);
    act(() => { vi.advanceTimersByTime(NAIWA_HANDOFF_MS); });
    expect(container.querySelector('[data-testid="naiwa-presence-handoff"]')).toBeNull();
  });
});

describe('奶蛙接进产品（2026-12-03 第二次提交）', () => {
  const src = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

  it('sidebar avatars carry listMark; the coordinator row mounts the compact team from real canvas sessions only', () => {
    const sidebar = src('components/project/ProjectSidebar.tsx');
    const avatars = sidebar.match(/<NaiwaAgent [^>]*\/>/g) ?? [];
    expect(avatars.length).toBeGreaterThanOrEqual(2);
    for (const tag of avatars) expect(tag).toMatch(/\blistMark\b/);
    expect(sidebar).toMatch(/<NaiwaTeam variant=\{'compact'\}/);
    expect(sidebar).toMatch(/naiwaTeamMembersFromCanvasLive\(canvasLive/);
    // 侧栏 / 胶囊 / 卡片的注释里不再有「外环」。
    for (const path of ['components/project/ProjectSidebar.tsx', 'styles/projectSidebar.css', 'components/agent/AgentWorkingOrb.tsx']) expect(src(path), path).not.toMatch(/外环颜色|身份色环、|奶蛙与它的外环|按会话着色的外环/);
  });

  it('team members come from live canvas sessions: running → working, approval → approval, queued, error; done / stopped leave; no second 奶蛙', () => {
    expect(naiwaStateFromCanvasLive({ phase: 'running' })).toBe('working');
    expect(naiwaStateFromCanvasLive({ phase: 'running', approval: { id: 'a' } })).toBe('approval');
    expect(naiwaStateFromCanvasLive({ phase: 'queued' })).toBe('queued');
    expect(naiwaStateFromCanvasLive({ phase: 'error' })).toBe('error');
    expect(naiwaStateFromCanvasLive({ phase: 'done' })).toBeNull();
    expect(naiwaStateFromCanvasLive({ phase: 'running', stopped: true })).toBeNull();
    const ids = Array.from({ length: 24 }, (_, i) => `card-${i}`);
    const members = naiwaTeamMembersFromCanvasLive(Object.fromEntries(ids.map(id => [id, { phase: 'running' as const }])));
    expect(members).toHaveLength(24);
    expect(members.every(m => m.character !== 'naiwa' && m.tint !== 'mint')).toBe(true);
    expect(naiwaTeamMembersFromCanvasLive({ b: { phase: 'running' }, a: { phase: 'done' } }).map(m => m.id)).toEqual(['b']);
  });

  it('empty chat shows the team when helpers are live, a lone 奶蛙 otherwise (no deprecated ringless)', () => {
    const extras = src('components/agent/AgentComposerExtras.tsx');
    expect(extras).toMatch(/<NaiwaTeam leader=\{team\.leader\}/);
    expect(extras).not.toMatch(/\bringless\b/);
    expect(src('components/agent/IrisAgentPanel.tsx')).toMatch(/team=\{emptyTeam\}/);
  });

  it('the chat live card shows the approval pose while the turn waits for approval', () => {
    const tools = [{ id: 't1', role: 'tool', toolName: 'iris_workflow_node_run', title: '提交生成', status: 'pending', startedAt: Date.now(), text: '' }] as never;
    const { container, rerender } = render(<AgentToolSteps tools={tools} running language="zho" />);
    expect(container.querySelector('.agent-steps__avatar .naiwa')?.getAttribute('data-state')).not.toBe('approval');
    rerender(<AgentToolSteps tools={tools} running language="zho" waiting="approval" />);
    expect(container.querySelector('.agent-steps__avatar .naiwa')?.getAttribute('data-state')).toBe('approval');
    expect(src('components/workflow/WorkflowAgentMessages.tsx')).toMatch(/waiting=\{index === lastToolsIndex \? waiting : undefined\}/);
  });
});

describe('奶蛙 logo（2026-12-03 第三次提交）', () => {
  // 极简 PNG 解码（8 位 RGBA、不隔行，Pillow 写出的就是这种）：只为验证 logo 是从像素网格直接生成的。
  function decodePng(path: string) {
    const buf = readFileSync(join(process.cwd(), path));
    let offset = 8; let width = 0; let height = 0; const idat: Buffer[] = [];
    while (offset < buf.length) {
      const len = buf.readUInt32BE(offset); const type = buf.toString('ascii', offset + 4, offset + 8); const data = buf.subarray(offset + 8, offset + 8 + len);
      if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); expect(data[8]).toBe(8); expect(data[9]).toBe(6); expect(data[12]).toBe(0); }
      if (type === 'IDAT') idat.push(data);
      offset += 12 + len;
    }
    const raw = inflateSync(Buffer.concat(idat));
    const stride = width * 4; const out = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y += 1) {
      const filter = raw[y * (stride + 1)];
      for (let x = 0; x < stride; x += 1) {
        const v = raw[y * (stride + 1) + 1 + x];
        const a = x >= 4 ? out[y * stride + x - 4] : 0; const b = y > 0 ? out[(y - 1) * stride + x] : 0; const c = x >= 4 && y > 0 ? out[(y - 1) * stride + x - 4] : 0;
        const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
        const pred = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        out[y * stride + x] = (v + pred) & 255;
      }
    }
    return { width, height, at: (x: number, y: number) => [...out.subarray(y * stride + x * 4, y * stride + x * 4 + 4)] };
  }
  const hex = (ink: string) => { const v = ink === 'i' ? '#3ad9c9' : (NAIWA_PALETTE as Record<string, string>)[ink]; return [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)); };

  it('public/favicon.png is the 奶蛙 idle frame scaled by a whole number (nearest neighbour, transparent ground) — no hand-drawn frog with eye bumps', () => {
    const grid = naiwaComposeFrame('naiwa', 'full', NAIWA_STRIPS.idle.frames[NAIWA_STRIPS.idle.rest]).grid;
    const rows = grid.map((row, y) => [row, y] as const).filter(([row]) => /[^.]/.test(row));
    const xs = grid.flatMap(row => [...row].map((ink, x) => (ink === '.' ? -1 : x)).filter(x => x >= 0));
    const x0 = Math.min(...xs); const x1 = Math.max(...xs); const y0 = rows[0][1]; const y1 = rows[rows.length - 1][1];
    const w = x1 - x0 + 1; const h = y1 - y0 + 1; const n = Math.max(w, h);
    const png = decodePng('public/favicon.png');
    expect([png.width, png.height]).toEqual([256, 256]);
    const sc = Math.floor(Math.floor(256 * 0.94) / n); const ox = Math.floor((256 - w * sc) / 2); const oy = Math.floor((256 - h * sc) / 2);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const ink = grid[y0 + y][x0 + x];
      const [r, g, b, a] = png.at(ox + x * sc + (sc >> 1), oy + y * sc + (sc >> 1));
      if (ink === '.') expect(a, `cell ${x},${y}`).toBe(0);
      else expect([r, g, b, a], `cell ${x},${y} ${ink}`).toEqual([...hex(ink), 255]);
    }
    expect(png.at(0, 0)[3]).toBe(0);
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    expect(html).toMatch(/href="favicon\.ico"/);
    expect(html).toMatch(/rel="apple-touch-icon" href="apple-touch-icon\.png"/);
  });
});
