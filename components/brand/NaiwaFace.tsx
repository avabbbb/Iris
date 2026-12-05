// 奶蛙 Agent 的脸（2026-12-05 用户：像素版太怪、太丑，照我的 logo 多做几个动作）。
// 照用户自己画的「托腮奶蛙」logo（public/favicon.png）与示例里的三张表情（呆脸 / 托腮 / 大笑）矢量重画：
// 暖黄圆脸 + 深色描边、两只鼓出来的绿眼圈 + 黑眼珠、一字嘴。每个 Agent 状态是一个表情 + 一个小动作（CSS，styles/naiwa.css），
// 不是逐帧像素。身份色（并行的家人）只换眼圈颜色；默认奶蛙是 logo 原色的鼠尾草绿。
import type { NaiwaState } from '../../types/naiwa';

export type NaiwaExpression = 'neutral' | 'thinking' | 'working' | 'listening' | 'asking' | 'happy' | 'error' | 'sleepy';

export function naiwaExpression(state: NaiwaState): NaiwaExpression {
  switch (state) {
    case 'thinking': return 'thinking';
    case 'working':
    case 'moving':
    case 'placing': return 'working';
    case 'listening': return 'listening';
    case 'asking':
    case 'approval': return 'asking';
    case 'done': return 'happy';
    case 'error': return 'error';
    case 'queued': return 'sleepy';
    default: return 'neutral';
  }
}

const INK = '#1f1f1f';
const SKIN = '#f6d77c';

export function NaiwaFace({ state, box, look = [0, 0], crown = false, className = '' }: {
  state: NaiwaState;
  box: number;
  /** 眼珠看向（-1 / 0 / 1）。 */
  look?: readonly [number, number] | [number, number];
  crown?: boolean;
  className?: string;
}) {
  const expr = naiwaExpression(state);
  const lx = (look?.[0] ?? 0) * 3;
  const ly = (look?.[1] ?? 0) * 3;
  const eyeOpen = expr !== 'happy';
  return (
    <svg
      className={`naiwa-face ${className}`.trim()}
      data-expression={expr}
      width={box}
      height={box}
      viewBox={'0 0 100 100'}
      aria-hidden={'true'}
      focusable={'false'}
    >
      <g className={'naiwa-face__body'}>
        <circle cx={50} cy={54} r={36} fill={SKIN} stroke={INK} strokeWidth={3.5} />
        {crown && (
          <path className={'naiwa-face__crown'} d={'M36 21 l-2 -15 l9 7 l7 -10 l7 10 l9 -7 l-2 15 z'} fill={'#f2c94c'} stroke={INK} strokeWidth={2.5} strokeLinejoin={'round'} />
        )}
        {eyeOpen ? (
          <g className={'naiwa-face__eyes'}>
            <circle cx={27} cy={42} r={14} fill={'var(--naiwa-eye, #b7cc85)'} stroke={INK} strokeWidth={3.5} />
            <circle cx={73} cy={42} r={14} fill={'var(--naiwa-eye, #b7cc85)'} stroke={INK} strokeWidth={3.5} />
            <g className={'naiwa-face__pupils'} transform={`translate(${lx} ${ly})`}>
              <g className={'naiwa-face__pupils-move'}>
                <circle cx={27} cy={42} r={expr === 'error' ? 3.5 : 8.5} fill={INK} />
                <circle cx={73} cy={42} r={expr === 'error' ? 3.5 : 8.5} fill={INK} />
              </g>
            </g>
            {expr === 'sleepy' && (
              <g fill={SKIN} stroke={INK} strokeWidth={3.5}>
                <path d={'M13 42 a14 14 0 0 1 28 0 z'} />
                <path d={'M59 42 a14 14 0 0 1 28 0 z'} />
              </g>
            )}
          </g>
        ) : (
          <g fill={'none'} stroke={INK} strokeWidth={4.5} strokeLinecap={'round'}>
            <path d={'M18 42 q9 -10 18 0'} />
            <path d={'M64 42 q9 -10 18 0'} />
          </g>
        )}
        {expr === 'happy' ? (
          <g>
            <path d={'M30 60 h40 q-2 22 -20 22 q-18 0 -20 -22 z'} fill={INK} />
            <path d={'M39 76 q11 -7 22 0 q-11 6 -22 0 z'} fill={'#f19a8e'} />
          </g>
        ) : expr === 'listening' ? (
          <ellipse cx={50} cy={68} rx={5} ry={6} fill={INK} />
        ) : expr === 'error' ? (
          <path d={'M38 70 l4 -4 l4 4 l4 -4 l4 4 l4 -4 l4 4'} fill={'none'} stroke={INK} strokeWidth={3.5} strokeLinecap={'round'} strokeLinejoin={'round'} />
        ) : expr === 'asking' ? (
          <path d={'M42 69 q8 -4 16 0'} fill={'none'} stroke={INK} strokeWidth={4} strokeLinecap={'round'} />
        ) : (
          <path className={'naiwa-face__mouth'} d={'M41 66 h18'} stroke={INK} strokeWidth={4} strokeLinecap={'round'} />
        )}
        {expr === 'thinking' && (
          // 托腮的手：照 logo 右下那只指着下巴的手。
          <path
            className={'naiwa-face__hand'}
            d={'M30 92 c-7 -3 -9 -12 -4 -17 l-3 -9 c-1 -4 4 -6 6 -2 l5 7 c7 -5 15 -8 25 -10 c5 -1 7 5 2 7 l-12 5 c4 1 5 6 1 7 c3 2 2 7 -2 7 c1 4 -3 7 -8 7 c-4 3 -7 4 -10 4 z'}
            fill={SKIN}
            stroke={INK}
            strokeWidth={3}
            strokeLinejoin={'round'}
          />
        )}
      </g>
    </svg>
  );
}
