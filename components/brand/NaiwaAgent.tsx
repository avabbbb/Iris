// 奶蛙 Agent：Iris 里唯一的 Agent 形象渲染件（动画系统规格 docs/design/DESIGN.md §16.5）。
// 脸 = 奶家人像素精灵（NaiwaPixel：手画的大头 Q 版像素角色，每个状态一条 steps() 逐帧精灵条）；状态 = 平滑矢量外环 + 精灵表情 + 小徽标 + 文字。
// 身份 = 角色轮廓 + 外环颜色（tint；不给 character 时按 tint 取家人）。环的动效在 styles/naiwa.css，减弱动效时停在最好认的那一帧。
import { Check, Mic, ShieldQuestion, Square } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { NaiwaPixel } from './NaiwaPixel';
import { NAIWA_MOTION, NAIWA_SIZE_PIXEL, NAIWA_SIZE_PX, naiwaLabel, naiwaTintVar, type NaiwaSize, type NaiwaState, type NaiwaTint } from './naiwaAgentModel';
import { NAIWA_TINT_CHARACTER, type NaiwaCharacter, type NaiwaLook } from './naiwaPixelArt';
import '../../styles/naiwa.css';

export interface NaiwaAgentProps {
  state: NaiwaState;
  tint?: NaiwaTint;
  /** 奶家人角色；缺省按 tint 取（mint = 奶蛙，sky = 奶蛋 …），身份 = 角色 + 环色。 */
  character?: NaiwaCharacter;
  /** 瞳孔看向（-1 / 0 / 1）：飞行目标、正在处理的节点。 */
  look?: NaiwaLook;
  /** 头顶「…」点点（旁边已有思考气泡时关掉）。 */
  bubble?: boolean;
  size?: NaiwaSize;
  /** 读屏名（给了就是 role="img"）；没给时整只奶蛙对读屏隐藏，由旁边的文字承担。 */
  label?: string;
  /** 0–1：working 时把绕圈的 dash 换成确定进度弧。 */
  progress?: number;
  /** 不画外环（例如头像外面已有别的选中框）。 */
  ringless?: boolean;
  className?: string;
  language?: 'en' | 'zho';
  testId?: string;
}

function Badge({ state, px }: { state: NaiwaState; px: number }) {
  const badge = NAIWA_MOTION[state].badge;
  if (!badge) return null;
  // 头像档只在需要用户注意的状态（问 / 批 / 错）显示徽标，否则 20px 上太挤。
  if (px <= 20 && !['question', 'shield', 'alert'].includes(badge)) return null;
  const icon = Math.max(6, Math.round(px * 0.2));
  const glyph = badge === 'mic' ? <Mic size={icon} strokeWidth={2.6} />
    : badge === 'shield' ? <ShieldQuestion size={icon} strokeWidth={2.6} />
    : badge === 'check' ? <Check size={icon} strokeWidth={3} />
    : badge === 'stop' ? <Square size={Math.max(5, icon - 2)} strokeWidth={0} fill={'currentColor'} />
    : <span className={'naiwa__glyph'}>{badge === 'question' ? '?' : '!'}</span>;
  return <span className={'naiwa__badge'} data-badge={badge} aria-hidden={'true'}>{glyph}</span>;
}

export function NaiwaAgent({ state, tint = 'mint', character, look, bubble = true, size = 'composer', label, progress, ringless, className = '', language = 'zho', testId }: NaiwaAgentProps) {
  const px = NAIWA_SIZE_PX[size];
  const who = character ?? NAIWA_TINT_CHARACTER[tint];
  const fit = NAIWA_SIZE_PIXEL[size];
  const motion = NAIWA_MOTION[state];
  const determinate = state === 'working' && typeof progress === 'number' && Number.isFinite(progress);
  const style = {
    '--naiwa-px': `${px}px`,
    '--naiwa-tint': naiwaTintVar(tint),
    '--naiwa-ms': `${motion.durationMs}ms`,
    ...(determinate ? { '--naiwa-progress': String(Math.round(Math.min(1, Math.max(0, progress as number)) * 100)) } : {}),
  } as CSSProperties;
  const spoken = label ?? undefined;
  return (
    <span
      className={`naiwa ${className}`.trim()}
      data-state={state}
      data-size={size}
      data-tint={tint}
      data-character={who}
      data-ring={ringless ? 'none' : motion.ring}
      data-progress={determinate ? '' : undefined}
      style={style}
      role={spoken ? 'img' : undefined}
      aria-label={spoken ? `${spoken}${spoken === naiwaLabel(state, language) ? '' : ' · ' + naiwaLabel(state, language)}` : undefined}
      aria-hidden={spoken ? undefined : true}
      data-testid={testId}
    >
      {!ringless && (
        <svg className={'naiwa__ring'} viewBox={'0 0 40 40'} aria-hidden={'true'}>
          <circle className={'naiwa__ripple'} cx={'20'} cy={'20'} r={'18'} />
          <circle className={'naiwa__ripple is-late'} cx={'20'} cy={'20'} r={'18'} />
          <circle className={'naiwa__track'} cx={'20'} cy={'20'} r={'18'} pathLength={100} />
          <circle className={'naiwa__arc'} cx={'20'} cy={'20'} r={'18'} pathLength={100} />
        </svg>
      )}
      <span className={'naiwa__face'}>
        <NaiwaPixel character={who} state={state} lod={fit.lod} scale={fit.scale} box={px} look={look} bubble={bubble && fit.lod === 'full'} />
      </span>
      <Badge state={state} px={px} />
    </span>
  );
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
