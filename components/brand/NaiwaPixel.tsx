// 奶家人像素精灵的渲染件（数据在 naiwaPixelArt.ts）。NaiwaAgent 与 NaiwaSprite（奶家人精灵）都用它画，不另画一份。
// 没有外环、没有徽标圆点（2026-12-03）：精灵光着站在画布 / 列表上，状态全在逐帧动作 + 旁边的小像素字形里，身份色是身上那一小块 `i`（读 --naiwa-tint）。
// 一个状态 = 一条横向精灵条：每个不同的帧在 <defs> 里画一次（每种颜色一条 path），条上用 <use> 排开，CSS 用 steps() 一格一格地平移。
// 只做整数倍缩放（每格 1–4px），shape-rendering: crispEdges，像素永远不糊。头按视觉重心（不是包围盒）对齐到框的正中。
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { NaiwaState } from '../../types/naiwa';
import {
  NAIWA_GRID,
  NAIWA_LAND_MS,
  NAIWA_LAND_STRIP,
  NAIWA_PALETTE,
  NAIWA_STRIPS,
  naiwaComposeFrame,
  naiwaFramePaths,
  naiwaOpticalOffset,
  naiwaStripMs,
  naiwaWithCrown,
  type NaiwaCharacter,
  type NaiwaExpr,
  type NaiwaLod,
  type NaiwaOverlay,
  type NaiwaLook,
  type NaiwaStrip,
} from './naiwaPixelArt';
import '../../styles/naiwa.css';

/** 旁边的小字形（… ? ! ✓ zZ、星星、汗滴、速度线）需要的边距（格）：完整档 5 格，头像档 3 格（只画 … ? ! ✓ z 汗滴）。 */
export const NAIWA_PIXEL_MARGIN: Record<NaiwaLod, number> = { full: 5, micro: 3 };

export interface NaiwaPixelProps {
  character: NaiwaCharacter;
  state: NaiwaState;
  lod: NaiwaLod;
  /** 每格多少 CSS 像素（整数）。 */
  scale: number;
  /** 框的边长（px）；精灵居中放在里面，缺省 = 格数 × scale。 */
  box?: number;
  /** 瞳孔看向（-1 / 0 / 1），跟随型帧才用。 */
  look?: NaiwaLook;
  /** 关掉旁边的「…」点点（旁边已经有一句思考气泡时）。 */
  bubble?: boolean;
  /** 领队：圆顶上戴一顶金色小王冠。 */
  crown?: boolean;
  className?: string;
}

/** 按像素框选档：≥ 32px 用 16 格完整档（取最大整数倍），更小用 10 格头像档。 */
export function naiwaPixelFit(px: number): { lod: NaiwaLod; scale: number } {
  if (px >= 32) return { lod: 'full', scale: Math.max(2, Math.floor(px / NAIWA_GRID.full)) };
  if (px >= 16) return { lod: 'full', scale: 1 };
  return { lod: 'micro', scale: Math.max(1, Math.floor(px / NAIWA_GRID.micro)) };
}

/** 从 moving 换到别的状态时先播落地（压扁 → 拉长 → 站好）；渲染件只管这一小段，其余回落由 useNaiwaState 管。 */
function useLanding(state: NaiwaState): boolean {
  const previous = useRef(state);
  const [landing, setLanding] = useState(false);
  useEffect(() => {
    const was = previous.current;
    previous.current = state;
    if (was === 'moving' && state !== 'moving') {
      setLanding(true);
      const timer = window.setTimeout(() => setLanding(false), NAIWA_LAND_MS);
      return () => window.clearTimeout(timer);
    }
    setLanding(false);
    return undefined;
  }, [state]);
  return landing;
}

const DOTS = new Set<NaiwaOverlay>(['dot1', 'dot2', 'dot3']);
/** 旁边已有一句思考气泡时，去掉精灵自己的「…」。 */
function withoutDots(expr: NaiwaExpr): NaiwaExpr {
  if (!expr.overlay) return expr;
  const list = (Array.isArray(expr.overlay) ? expr.overlay : [expr.overlay]).filter(name => !DOTS.has(name));
  return { ...expr, overlay: list.length ? list : undefined };
}

export function NaiwaPixel({ character, state, lod, scale, box, look = [0, 0], bubble = true, crown = false, className = '' }: NaiwaPixelProps) {
  const landing = useLanding(state);
  const strip: NaiwaStrip = landing ? NAIWA_LAND_STRIP : NAIWA_STRIPS[state];
  const grid = NAIWA_GRID[lod];
  const margin = NAIWA_PIXEL_MARGIN[lod];
  const frameCells = grid + margin * 2;
  const raw = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const lookKey = `${look[0]},${look[1]}`;
  const { defs, order } = useMemo(() => {
    const unique = new Map<string, { id: string; paths: ReturnType<typeof naiwaFramePaths> }>();
    const sequence: string[] = [];
    strip.frames.forEach(expr => {
      const shown = bubble ? expr : withoutDots(expr);
      const base = naiwaComposeFrame(character, lod, shown, look);
      const frame = crown ? naiwaWithCrown(base, lod, shown) : base;
      const paths = naiwaFramePaths(frame);
      const key = paths.map(path => path.ink + path.d).join('|');
      if (!unique.has(key)) unique.set(key, { id: `naiq-${raw}-${unique.size}`, paths });
      sequence.push(unique.get(key)!.id);
    });
    return { defs: [...unique.values()], order: sequence };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strip, character, lod, bubble, crown, lookKey, raw]);
  const optical = useMemo(() => naiwaOpticalOffset(character, lod), [character, lod]);
  const size = box ?? grid * scale;
  const spritePx = grid * scale;
  // 整像素：先把精灵居中到框里，再按视觉重心挪，最后四舍五入。
  const left = Math.round((size - spritePx) / 2 + optical.x * scale) - margin * scale;
  const top = Math.round((size - spritePx) / 2 + optical.y * scale) - margin * scale;
  const frameW = frameCells * scale;
  const steps = strip.loop ? order.length : Math.max(1, order.length - 1);
  const style = {
    width: size,
    height: size,
    '--naiq-fw': `${frameW}px`,
    '--naiq-steps': String(steps),
    '--naiq-dur': `${naiwaStripMs(strip)}ms`,
    '--naiq-iter': strip.loop ? 'infinite' : '1',
    '--naiq-rest': String(strip.rest),
  } as CSSProperties;
  const animated = order.length > 1;
  return (
    <span className={`naiq ${className}`.trim()} data-character={character} data-lod={lod} data-frames={order.length} data-crown={crown ? '' : undefined} data-landing={landing ? '' : undefined} style={style} aria-hidden={'true'}>
      <span className={'naiq__view'} style={{ left, top, width: frameW, height: frameW }}>
        <svg
          key={`${state}-${landing ? 'land' : ''}-${character}-${lod}-${lookKey}-${crown ? 'c' : ''}`}
          className={'naiq__strip'}
          data-animated={animated ? '' : undefined}
          width={frameW * order.length}
          height={frameW}
          viewBox={`0 0 ${frameCells * order.length} ${frameCells}`}
          shapeRendering={'crispEdges'}
          focusable={'false'}
        >
          <defs>
            {defs.map(frame => (
              <g key={frame.id} id={frame.id} transform={`translate(${margin} ${margin})`}>
                {frame.paths.map(path => <path key={path.ink} d={path.d} data-ink={path.ink} style={{ fill: NAIWA_PALETTE[path.ink] }} />)}
              </g>
            ))}
          </defs>
          {order.map((id, index) => <use key={index} href={`#${id}`} x={index * frameCells} />)}
        </svg>
      </span>
    </span>
  );
}
