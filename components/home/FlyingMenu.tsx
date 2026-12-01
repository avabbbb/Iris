// 「飞出」下拉菜单的动效部件（参考 Inspora flying-dropdown-menu，登记见 docs/design/references.md）：
// 触发器是圆角矩形（不是胶囊）；打开时列表从触发器方向飞出、逐项错开落位，触发器周围迸出一小撮像素点；
// 关闭时列表向触发器收回，同样迸一下。纯视觉：菜单内容、键盘、点外关闭仍由使用方负责。
// 减弱动效：不迸像素、不飞，直接开合（关闭不留收回时间）。只用 --isl-* token。
import { useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

export const FLYING_MENU_CLOSE_MS = 160;
export const PIXEL_SCATTER_COUNT = 12;

export type FlyingMenuState = 'closed' | 'open' | 'closing';

/** 第 i 个像素的飞散终点（确定性：同一次迸发每次渲染一样，测试可复现）。 */
export function pixelOffset(index: number, count = PIXEL_SCATTER_COUNT): { dx: number; dy: number; delay: number } {
  const angle = (index / count) * Math.PI * 2 + (index % 3) * 0.35;
  const distance = 15 + ((index * 7) % 5) * 3;
  return { dx: Math.round(Math.cos(angle) * distance), dy: Math.round(Math.sin(angle) * distance), delay: (index % 4) * 18 };
}

/** 一次像素迸发；burst 变化时重新挂载以重放。burst 为 0 时什么都不画。 */
export function PixelScatter({ burst, count = PIXEL_SCATTER_COUNT }: { burst: number; count?: number }) {
  if (!burst) return null;
  return (
    <span key={burst} className={'iris-flymenu__pixels'} aria-hidden={'true'} data-testid={'flymenu-pixels'}>
      {Array.from({ length: count }, (_, index) => {
        const { dx, dy, delay } = pixelOffset(index, count);
        return <i key={index} className={index % 3 === 2 ? 'is-soft' : undefined} style={{ '--dx': `${dx}px`, '--dy': `${dy}px`, '--d': `${delay}ms` } as CSSProperties} />;
      })}
    </span>
  );
}

/** 菜单开合状态：open → closing（收回 160ms）→ closed；每次开 / 合都迸一次像素。 */
export function useFlyingMenu() {
  const reduce = useReducedMotion();
  const [state, setState] = useState<FlyingMenuState>('closed');
  const [burst, setBurst] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const open = useCallback(() => {
    window.clearTimeout(timer.current);
    setState('open');
    if (!reduce) setBurst(value => value + 1);
  }, [reduce]);
  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    if (reduce) { setState('closed'); return; }
    setState(current => (current === 'closed' ? current : 'closing'));
    setBurst(value => value + 1);
    timer.current = window.setTimeout(() => setState(current => (current === 'closing' ? 'closed' : current)), FLYING_MENU_CLOSE_MS);
  }, [reduce]);
  const toggle = useCallback(() => { if (state === 'open') close(); else open(); }, [close, open, state]);
  return { state, isOpen: state === 'open', mounted: state !== 'closed', burst: reduce ? 0 : burst, open, close, toggle };
}
