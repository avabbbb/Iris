// 奶蛙 Agent：Iris 里唯一的 Agent 形象渲染件（动画系统规格 docs/design/DESIGN.md §16.5）。
// 2026-12-03 起没有外环、没有徽标圆点（用户：TapNow 的像素小生物身边没有圈；唯一例外是侧栏列表头像的 listMark，照 TapNow 侧栏）：奶家人像素精灵光着站在对话 / 侧栏 / 会话卡 / 画布上，脚下一行软阴影。
// 身份 = 哪个家人 + 身上一小块身份色（叶子 / 发夹，`--naiwa-tint`）；状态 = 精灵自己的逐帧动作与姿势 + 旁边一个小像素字形（… 想、! / ? 卡住等你、✓ 完成、× 眼出错、zZ 排队）+ 读屏文字。
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { NaiwaPixel } from './NaiwaPixel';
import { NAIWA_MOTION, NAIWA_SIZE_PIXEL, NAIWA_SIZE_PX, naiwaLabel, naiwaTintVar, type NaiwaSize, type NaiwaState, type NaiwaTint } from './naiwaAgentModel';
import { NAIWA_TINT_CHARACTER, type NaiwaCharacter, type NaiwaLook } from './naiwaPixelArt';
import '../../styles/naiwa.css';

export interface NaiwaAgentProps {
  state: NaiwaState;
  tint?: NaiwaTint;
  /** 奶家人角色；缺省按 tint 取（mint = 奶蛙，sky = 奶蛋 …），身份 = 家人 + 身份色小饰物。 */
  character?: NaiwaCharacter;
  /** 瞳孔看向（-1 / 0 / 1）：飞行目标、正在处理的节点。 */
  look?: NaiwaLook;
  /** 旁边的「…」点点（旁边已有思考气泡时关掉）。 */
  bubble?: boolean;
  size?: NaiwaSize;
  /** 读屏名（给了就是 role="img"）；没给时整只奶蛙对读屏隐藏，由旁边的文字承担。 */
  label?: string;
  /** 0–1：working 的确定进度。不画环；只进读屏文字与 data 属性，进度的图形在节点的蛇形描边上（NaiwaPresenceLayer）。 */
  progress?: number;
  /** @deprecated 2026-12-03 起本来就没有环，保留只为兼容旧调用，不起作用。 */
  ringless?: boolean;
  /**
   * 列表头像的状态记号（只给侧栏 / 会话列表这类「一行一个 Agent」的头像用；画布、对话、卡片里的精灵永远光着）。
   * 照 TapNow 侧栏：等你（asking / approval）= 身份色虚线环 + 右上「?」小圆标；出错 = 虚线环 + 珊瑚「!」；
   * 在做（working / thinking / listening）= 一段 270° 的身份色实线弧（右上开口）；做完 / 空闲 / 停止 / 排队 = 灰下去，没有环。
   */
  listMark?: boolean;
  /** 领队（主 Agent 带着家人分工时）：圆顶上戴金色小王冠。 */
  leader?: boolean;
  className?: string;
  language?: 'en' | 'zho';
  testId?: string;
}

export function NaiwaAgent({ state, tint = 'mint', character, look, bubble = true, size = 'composer', label, progress, listMark = false, leader = false, className = '', language = 'zho', testId }: NaiwaAgentProps) {
  const px = NAIWA_SIZE_PX[size];
  const who = character ?? NAIWA_TINT_CHARACTER[tint];
  const fit = NAIWA_SIZE_PIXEL[size];
  const motion = NAIWA_MOTION[state];
  const determinate = state === 'working' && typeof progress === 'number' && Number.isFinite(progress);
  const percent = determinate ? Math.round(Math.min(1, Math.max(0, progress as number)) * 100) : null;
  const style = {
    '--naiwa-px': `${px}px`,
    '--naiwa-tint': naiwaTintVar(tint),
    '--naiwa-ms': `${motion.durationMs}ms`,
    ...(percent !== null ? { '--naiwa-progress': String(percent) } : {}),
  } as CSSProperties;
  const spoken = label ?? undefined;
  const status = naiwaLabel(state, language);
  const mark = listMark ? naiwaListMark(state) : null;
  return (
    <span
      className={`naiwa ${className}`.trim()}
      data-state={state}
      data-size={size}
      data-tint={tint}
      data-character={who}
      data-cue={motion.cue ?? undefined}
      data-progress={percent !== null ? '' : undefined}
      data-list-mark={mark ?? undefined}
      data-leader={leader ? '' : undefined}
      style={style}
      role={spoken ? 'img' : undefined}
      aria-label={spoken ? `${spoken}${spoken === status ? '' : ' · ' + status}${percent !== null ? ` · ${percent}%` : ''}` : undefined}
      aria-hidden={spoken ? undefined : true}
      data-testid={testId}
    >
      {mark === 'waiting' || mark === 'failed' || mark === 'working' ? (
        <svg className={'naiwa__list-ring'} viewBox={'0 0 40 40'} aria-hidden={'true'}>
          <circle cx={'20'} cy={'20'} r={'18'} pathLength={100} />
        </svg>
      ) : null}
      <span className={'naiwa__face'}>
        <NaiwaPixel character={who} state={state} lod={fit.lod} scale={fit.scale} box={px} look={look} bubble={bubble && !listMark} crown={leader} />
      </span>
      {mark === 'waiting' || mark === 'failed' ? <span className={'naiwa__list-badge'} aria-hidden={'true'}>{mark === 'failed' ? '!' : '?'}</span> : null}
    </span>
  );
}

/** 列表头像的记号（TapNow 侧栏）：waiting 虚线环 + ?、failed 虚线环 + !、working 实线 270° 弧、quiet 灰下去无环。 */
export type NaiwaListMark = 'waiting' | 'failed' | 'working' | 'quiet';
export function naiwaListMark(state: NaiwaState): NaiwaListMark {
  if (state === 'asking' || state === 'approval') return 'waiting';
  if (state === 'error') return 'failed';
  if (state === 'working' || state === 'thinking' || state === 'listening' || state === 'moving' || state === 'placing') return 'working';
  return 'quiet';
}

/**
 * 管一次性动作的回落：done 跑完回到 idle，placing / moving 跑完回到进入前的状态。
 * 渲染件不自己计时；脚本回放与真实会话都把「想显示的状态」交给这个 hook。减弱动效时也照常回落（只是没有动画）。
 */
export function useNaiwaState(target: NaiwaState): NaiwaState {
  const [shown, setShown] = useState(target);
  const before = useRef<NaiwaState>(target);
  useEffect(() => {
    const motion = NAIWA_MOTION[target];
    if (motion.kind !== 'once') {
      before.current = target;
      setShown(target);
      return;
    }
    setShown(target);
    const settle = motion.settleTo === undefined || motion.settleTo === null ? before.current : motion.settleTo;
    const timer = window.setTimeout(() => setShown(settle), motion.holdMs ?? motion.durationMs);
    return () => window.clearTimeout(timer);
  }, [target]);
  return shown;
}
