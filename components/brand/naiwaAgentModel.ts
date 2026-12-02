// 奶蛙 Agent 动画系统的纯数据层（Phase 0，2026-12-02，规格见 docs/design/DESIGN.md §16.5）。
// 一套状态、一张动效表、四档尺寸、一组身份色环；渲染件只有 NaiwaAgent.tsx，画布在场只有 NaiwaPresenceLayer.tsx。
// 真实 Agent（对话胶囊、画布会话卡、侧栏头像）与新手教程的脚本回放都从这里取状态，不另建第二套。
import type { AgentOrbState } from '../agent/agentWorkingPhase';
import type { AgentSessionCardStatus } from '../workflow/agentSessionTrace';

export const NAIWA_STATES = ['idle', 'queued', 'listening', 'thinking', 'working', 'moving', 'placing', 'asking', 'approval', 'done', 'error', 'stopped'] as const;
export type NaiwaState = (typeof NAIWA_STATES)[number];

export type NaiwaSize = 'avatar' | 'composer' | 'body' | 'guide';
/** 四档尺寸（px）：侧栏头像 / 对话胶囊 / 画布身体 / 教程气泡。小于 20 认不出奶蛙，不提供。 */
export const NAIWA_SIZE_PX: Record<NaiwaSize, number> = { avatar: 20, composer: 32, body: 44, guide: 72 };

/** 身份色：只给外环与在场描边；奶蛙本身永远是黄头（MagicOS：身份是形状与本色，状态是环）。阳光 / 珊瑚留给批准 / 失败，不做身份色。 */
export const NAIWA_TINTS = ['mint', 'sky', 'violet', 'peach', 'leaf', 'rose'] as const;
export type NaiwaTint = (typeof NAIWA_TINTS)[number];

/** 按会话 id 稳定取一个身份色（第一个总是 mint 的概率与其他相同；需要固定色时直接传 tint）。 */
export function naiwaTintFor(id: string): NaiwaTint {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  return NAIWA_TINTS[hash % NAIWA_TINTS.length];
}

export const naiwaTintVar = (tint: NaiwaTint) => `var(--naiwa-tint-${tint})`;

export type NaiwaRing = 'faint' | 'dim' | 'ripple' | 'orbit' | 'dash' | 'held' | 'flash' | 'close' | 'broken' | 'ghost';
export type NaiwaBadge = 'mic' | 'question' | 'shield' | 'check' | 'alert' | 'stop' | null;

export interface NaiwaMotion {
  /** 循环 / 一次性 / 静止。 */
  kind: 'loop' | 'once' | 'still';
  /** 主动画时长（ms）；静止态是进场时长。 */
  durationMs: number;
  /** CSS 曲线 token。 */
  easing: string;
  ring: NaiwaRing;
  badge: NaiwaBadge;
  /** 一次性动作跑完后回到哪个状态（null = 回到进入前的状态）。 */
  settleTo?: NaiwaState | null;
  /** 一次性动作的总时长（含停留），useNaiwaState 按它回落。 */
  holdMs?: number;
  /** 「…」思考气泡（只在 composer 及以上尺寸）。 */
  bubble?: boolean;
  label: { zho: string; en: string };
}

/** 状态 → 动效（数值与 notes/DESIGN 一致；CSS 在 styles/naiwa.css，按 data-state 选关键帧）。 */
export const NAIWA_MOTION: Record<NaiwaState, NaiwaMotion> = {
  idle: { kind: 'loop', durationMs: 4800, easing: 'var(--ease-standard)', ring: 'faint', badge: null, label: { zho: '空闲', en: 'Idle' } },
  queued: { kind: 'still', durationMs: 320, easing: 'var(--ease-standard)', ring: 'dim', badge: null, label: { zho: '排队中', en: 'Queued' } },
  listening: { kind: 'loop', durationMs: 1400, easing: 'var(--ease-soft-out)', ring: 'ripple', badge: 'mic', label: { zho: '正在听', en: 'Listening' } },
  thinking: { kind: 'loop', durationMs: 3600, easing: 'ease-in-out', ring: 'orbit', badge: null, bubble: true, label: { zho: '正在思考', en: 'Thinking' } },
  working: { kind: 'loop', durationMs: 1600, easing: 'linear', ring: 'dash', badge: null, label: { zho: '正在处理', en: 'Working' } },
  moving: { kind: 'once', durationMs: 640, easing: 'ease-in-out', ring: 'held', badge: null, settleTo: null, holdMs: 640, label: { zho: '正在过去', en: 'Moving' } },
  placing: { kind: 'once', durationMs: 420, easing: 'var(--spring-expressive)', ring: 'flash', badge: null, settleTo: null, holdMs: 420, label: { zho: '已放到画布', en: 'Placed on canvas' } },
  asking: { kind: 'still', durationMs: 220, easing: 'var(--ease-soft-out)', ring: 'held', badge: 'question', label: { zho: '等你回答', en: 'Waiting for your answer' } },
  approval: { kind: 'still', durationMs: 220, easing: 'var(--ease-soft-out)', ring: 'held', badge: 'shield', label: { zho: '等你确认', en: 'Waiting for your approval' } },
  done: { kind: 'once', durationMs: 480, easing: 'var(--spring-expressive)', ring: 'close', badge: 'check', settleTo: 'idle', holdMs: 1600, label: { zho: '完成', en: 'Done' } },
  error: { kind: 'still', durationMs: 220, easing: 'var(--ease-soft-out)', ring: 'broken', badge: 'alert', label: { zho: '出错了', en: 'Something failed' } },
  stopped: { kind: 'still', durationMs: 320, easing: 'var(--ease-standard)', ring: 'ghost', badge: 'stop', label: { zho: '已停止', en: 'Stopped' } },
};

export const naiwaLabel = (state: NaiwaState, language: 'en' | 'zho' = 'zho') => NAIWA_MOTION[state].label[language === 'en' ? 'en' : 'zho'];

/** 两个状态之间怎么过：循环之间交叉淡化；进一次性动作直接起跳；离开一次性动作等它跑完（由 useNaiwaState 管）。 */
export function naiwaTransition(from: NaiwaState, to: NaiwaState): 'none' | 'crossfade' | 'play' {
  if (from === to) return 'none';
  return NAIWA_MOTION[to].kind === 'once' ? 'play' : 'crossfade';
}

/** 对话胶囊的工作阶段（agentWorkingPhase 的九种 data-state）→ 奶蛙状态。 */
export function naiwaStateFromOrb(state: AgentOrbState): NaiwaState {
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
export function naiwaStateFromSessionStatus(status: AgentSessionCardStatus, options: { stopped?: boolean; queued?: boolean } = {}): NaiwaState {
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
