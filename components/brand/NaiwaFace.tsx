// 奶蛙 Agent 的脸（2026-12-05 用户：基于我原来的画风，不要重画，在原来的人设上做成动态的）。
// 直接用用户的原画 logo（public/favicon.png）：脚本把原图拆成三层——脸（眼珠抠掉、眼圈补回原来的绿）、左眼珠、右眼珠，
// 都是原图像素，没有重画一笔（public/assets/naiwa/，128px 平滑缩小）。动态 = 这几层原图的位移 / 缩放 / 旋转（styles/naiwa.css）：
// 眼珠看、眨、扫，头歪、点、跳、抖。每个 Agent 状态一个动作，减弱动效时停在原图。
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

const base = import.meta.env.BASE_URL;
export const NAIWA_FACE_LAYERS = {
  face: `${base}assets/naiwa/naiwa-face.png`,
  pupilLeft: `${base}assets/naiwa/naiwa-pupil-l.png`,
  pupilRight: `${base}assets/naiwa/naiwa-pupil-r.png`,
} as const;

export function NaiwaFace({ state, box, look = [0, 0], crown = false, className = '' }: {
  state: NaiwaState;
  box: number;
  /** 眼珠看向（-1 / 0 / 1）。 */
  look?: readonly [number, number] | [number, number];
  crown?: boolean;
  className?: string;
}) {
  const expr = naiwaExpression(state);
  const lx = (look?.[0] ?? 0) * 2.5;
  const ly = (look?.[1] ?? 0) * 2.5;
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
        <image href={NAIWA_FACE_LAYERS.face} width={100} height={100} />
        <g transform={`translate(${lx} ${ly})`}>
          <g className={'naiwa-face__pupils'}>
            <image className={'naiwa-face__pupil naiwa-face__pupil--l'} href={NAIWA_FACE_LAYERS.pupilLeft} width={100} height={100} />
            <image className={'naiwa-face__pupil naiwa-face__pupil--r'} href={NAIWA_FACE_LAYERS.pupilRight} width={100} height={100} />
          </g>
        </g>
        {crown && (
          <path className={'naiwa-face__crown'} d={'M40 9 l-2 -8 l7 4 l5 -6 l5 6 l7 -4 l-2 8 z'} fill={'#f2c94c'} stroke={'#1f1f1f'} strokeWidth={2} strokeLinejoin={'round'} />
        )}
      </g>
    </svg>
  );
}
