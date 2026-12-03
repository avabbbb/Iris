// 奶蛙 Agent 动画系统的纯数据层（Phase 0，2026-12-02，规格见 docs/design/DESIGN.md §16.5）。
// 一套状态、一张动效表、四档尺寸、一组身份色（2026-12-03 起没有外环）；渲染件只有 NaiwaAgent.tsx，画布在场只有 NaiwaPresenceLayer.tsx。
// 真实 Agent（对话胶囊、画布会话卡、侧栏头像）与新手教程的脚本回放都从这里取状态，不另建第二套。
import { NAIWA_STATES, NAIWA_TINTS, type NaiwaState, type NaiwaTint } from '../../types/naiwa';
import { NAIWA_CHARACTERS, NAIWA_TINT_CHARACTER, type NaiwaCharacter, type NaiwaLod } from './naiwaPixelArt';

export { NAIWA_CHARACTERS, NAIWA_STATES, NAIWA_TINTS, NAIWA_TINT_CHARACTER, type NaiwaCharacter, type NaiwaState, type NaiwaTint };

type OrbStateLike =
  | 'breathing'
  | 'solving'
  | 'listening'
  | 'searching'
  | 'working'
  | 'weaving'
  | 'composing'
  | 'shaping'
  | 'connecting';

type SessionStatusLike = 'running' | 'approval' | 'error' | 'conflict' | 'unread' | 'seen' | 'idle';

export type NaiwaSize = 'avatar' | 'composer' | 'body' | 'guide';
/**
 * 四档尺寸（px）：侧栏头像 / 对话胶囊 / 画布身体 / 教程气泡。小于 20 认不出奶蛙，不提供。
 * 像素精灵只做整数倍缩放：guide 72 → 64（16 格 × 4）；avatar 用 10 格简化版 × 2。
 * body（画布身体）2026-12-03 二改 48 → 32（16 格 × 2）：TapNow 画布上的小生物只有约 24–28px（身体本身 12 格 × 2 ≈ 24px），小而锐。
 */
export const NAIWA_SIZE_PX: Record<NaiwaSize, number> = { avatar: 20, composer: 32, body: 32, guide: 64 };
/** 每档用哪套网格（LOD）与每格几像素：20 = 10 格 × 2；32 = 16 × 2；64 = 16 × 4。 */
export const NAIWA_SIZE_PIXEL: Record<NaiwaSize, { lod: NaiwaLod; scale: number }> = {
  avatar: { lod: 'micro', scale: 2 },
  composer: { lod: 'full', scale: 2 },
  body: { lod: 'full', scale: 2 },
  guide: { lod: 'full', scale: 4 },
};

/** 身份 = 哪个家人 + 身上一小块身份色（2026-12-03 起没有外环）。奶家人都是暖黄的一团；阳光 / 珊瑚留给「!」/ 失败，不做身份色。 */

/** 按会话 id 稳定取一个身份色（第一个总是 mint 的概率与其他相同；需要固定色时直接传 tint）。 */
export function naiwaTintFor(id: string): NaiwaTint {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  return NAIWA_TINTS[hash % NAIWA_TINTS.length];
}

export const naiwaTintVar = (tint: NaiwaTint) => `var(--naiwa-tint-${tint})`;

/** 并发 Agent 的身份：身份色按 id 稳定取，家人跟着身份色走（mint 永远是奶蛙）。 */
export function naiwaIdentityFor(id: string): { tint: NaiwaTint; character: NaiwaCharacter } {
  const tint = naiwaTintFor(id);
  return { tint, character: NAIWA_TINT_CHARACTER[tint] };
}

/**
 * 精灵旁边的小像素字形（2026-12-03 起代替外环与徽标圆点，画在精灵条里，见 naiwaPixelArt.ts 的 overlay）：
 * … 想 · ? 卡住等你回答 · ! 卡住等你确认 · ✓ 完成 · × 出错（× 眼 + 汗滴）· zZ 排队睡着 · ) 在听 · 速度线 飞。null = 只靠动作本身（干活的敲手、待命的点头）。
 */
export type NaiwaCue = '…' | '?' | '!' | '✓' | '×' | 'zZ' | ')' | '≡' | null;

export interface NaiwaMotion {
  /** 循环 / 一次性 / 静止。 */
  kind: 'loop' | 'once' | 'still';
  /** 主动画时长（ms）；静止态是进场时长。 */
  durationMs: number;
  /** CSS 曲线 token。 */
  easing: string;
  /** 精灵旁边的小字形（没有环、没有徽标）。 */
  cue: NaiwaCue;
  /** 一次性动作跑完后回到哪个状态（null = 回到进入前的状态）。 */
  settleTo?: NaiwaState | null;
  /** 一次性动作的总时长（含停留），useNaiwaState 按它回落。 */
  holdMs?: number;
  label: { zho: string; en: string };
}

/** 状态 → 动效（数值与 DESIGN §16.5 一致；表情与字形在 naiwaPixelArt.NAIWA_STRIPS，CSS 只管 steps() 播放）。 */
export const NAIWA_MOTION: Record<NaiwaState, NaiwaMotion> = {
  idle: { kind: 'loop', durationMs: 4800, easing: 'var(--ease-standard)', cue: null, label: { zho: '空闲', en: 'Idle' } },
  queued: { kind: 'still', durationMs: 320, easing: 'var(--ease-standard)', cue: 'zZ', label: { zho: '排队中', en: 'Queued' } },
  listening: { kind: 'loop', durationMs: 1400, easing: 'var(--ease-soft-out)', cue: ')', label: { zho: '正在听', en: 'Listening' } },
  thinking: { kind: 'loop', durationMs: 3600, easing: 'ease-in-out', cue: '…', label: { zho: '正在思考', en: 'Thinking' } },
  working: { kind: 'loop', durationMs: 1600, easing: 'linear', cue: null, label: { zho: '正在处理', en: 'Working' } },
  moving: { kind: 'once', durationMs: 520, easing: 'var(--naiwa-flight)', cue: '≡', settleTo: null, holdMs: 520, label: { zho: '正在过去', en: 'Moving' } },
  placing: { kind: 'once', durationMs: 420, easing: 'var(--spring-expressive)', cue: null, settleTo: null, holdMs: 420, label: { zho: '已放到画布', en: 'Placed on canvas' } },
  asking: { kind: 'still', durationMs: 200, easing: 'var(--ease-soft-out)', cue: '?', label: { zho: '等你回答', en: 'Waiting for your answer' } },
  approval: { kind: 'still', durationMs: 200, easing: 'var(--ease-soft-out)', cue: '!', label: { zho: '等你确认', en: 'Waiting for your approval' } },
  done: { kind: 'once', durationMs: 480, easing: 'var(--spring-expressive)', cue: '✓', settleTo: 'idle', holdMs: 1600, label: { zho: '完成', en: 'Done' } },
  error: { kind: 'still', durationMs: 200, easing: 'var(--ease-soft-out)', cue: '×', label: { zho: '出错了', en: 'Something failed' } },
  stopped: { kind: 'still', durationMs: 320, easing: 'var(--ease-standard)', cue: null, label: { zho: '已停止', en: 'Stopped' } },
};

export const naiwaLabel = (state: NaiwaState, language: 'en' | 'zho' = 'zho') => NAIWA_MOTION[state].label[language === 'en' ? 'en' : 'zho'];

/** 两个状态之间怎么过：循环之间交叉淡化；进一次性动作直接起跳；离开一次性动作等它跑完（由 useNaiwaState 管）。 */
export function naiwaTransition(from: NaiwaState, to: NaiwaState): 'none' | 'crossfade' | 'play' {
  if (from === to) return 'none';
  return NAIWA_MOTION[to].kind === 'once' ? 'play' : 'crossfade';
}

/** 对话胶囊的工作阶段（agentWorkingPhase 的九种 data-state）→ 奶蛙状态。 */
export function naiwaStateFromOrb(state: OrbStateLike): NaiwaState {
  switch (state) {
    case 'breathing':
    case 'solving':
      return 'thinking';
    case 'listening':
      return 'asking';
    case 'searching':
    case 'working':
    case 'weaving':
    case 'composing':
    case 'shaping':
    case 'connecting':
    default:
      return 'working';
  }
}

/** 画布 Agent 会话卡的状态（deriveAgentSessionStatus）→ 奶蛙状态。冲突也是「等你处理」，用 asking。 */
export function naiwaStateFromSessionStatus(status: SessionStatusLike, options: { stopped?: boolean; queued?: boolean } = {}): NaiwaState {
  if (options.stopped) return 'stopped';
  if (options.queued) return 'queued';
  switch (status) {
    case 'running': return 'working';
    case 'approval': return 'approval';
    case 'error': return 'error';
    case 'conflict': return 'asking';
    case 'unread': return 'done';
    case 'seen':
    case 'idle':
    default:
      return 'idle';
  }
}

/** 侧栏会话行：运行中 = working，有未读 = done（勾），其余 idle。 */
export function naiwaStateForSessionRow(input: { running: boolean; unread: boolean }): NaiwaState {
  if (input.running) return 'working';
  return input.unread ? 'done' : 'idle';
}
