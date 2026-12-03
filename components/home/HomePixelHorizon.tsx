// 首页底部的抖动像素「地平线」（照 TapNow 首页的 dithered horizon）：舞台底部一条由 3px 方块组成的点阵，
// 越往下越密（4×4 Bayer 有序抖动），亮暗格子一直在轻轻闪（每 ~140ms 换一帧，不是一次性的入场）。
// 只是背景：低透明度、不接指针、对读屏隐藏；少数格子带一点薄荷。减弱动效 = 只画一帧静止；页面不可见时停。
// 没有 canvas 2D（jsdom）时什么也不画。
import { useEffect, useRef } from 'react';

/** 4×4 Bayer 阈值（0–1）。 */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(value => (value + 0.5) / 16);
/** 每格 4px（3px 方块 + 1px 缝）。 */
export const HORIZON_CELL = 4;
/** 换帧间隔。 */
export const HORIZON_FRAME_MS = 140;

/** 一格亮不亮：密度按高度从 0（上沿）升到 ~0.62（底），再叠一点随时间起伏的闪烁，与 Bayer 阈值比。纯函数，测得到。 */
export function horizonCellLit(col: number, row: number, rows: number, phase: number): boolean {
  const t = rows <= 1 ? 1 : row / (rows - 1);
  const density = 0.62 * t * t * (3 - 2 * t);
  const flicker = 0.16 * Math.sin(col * 12.9898 + row * 78.233 + phase * (1.3 + ((col * 7 + row * 3) % 5) * 0.37));
  return density + flicker > BAYER4[(row % 4) * 4 + (col % 4)];
}

/** 这一格是不是带薄荷（约 6%，按位置稳定，不随帧变）。 */
export function horizonCellMint(col: number, row: number): boolean {
  return (((col * 73856093) ^ (row * 19349663)) >>> 0) % 97 < 6;
}

export function HomePixelHorizon({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d') ?? null;
    if (!canvas || !ctx) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cols = 0;
    let rows = 0;
    let timer = 0;
    let phase = 0;
    const draw = () => {
      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      cols = Math.ceil(width / HORIZON_CELL);
      rows = Math.ceil(height / HORIZON_CELL);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      for (let row = 0; row < rows; row += 1) {
        // 越往下越亮一点（但整体很暗，盖在上面的字仍过 AA）。
        const alpha = 0.035 + 0.075 * (row / Math.max(1, rows - 1));
        for (let col = 0; col < cols; col += 1) {
          if (!horizonCellLit(col, row, rows, phase)) continue;
          ctx.fillStyle = horizonCellMint(col, row) ? `rgba(58, 217, 201, ${Math.min(0.32, alpha * 3).toFixed(3)})` : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
          ctx.fillRect(col * HORIZON_CELL, row * HORIZON_CELL, HORIZON_CELL - 1, HORIZON_CELL - 1);
        }
      }
    };
    const tick = () => {
      if (document.visibilityState !== 'hidden') { phase += 1; draw(); }
      timer = window.setTimeout(tick, HORIZON_FRAME_MS);
    };
    draw();
    if (!reduce) timer = window.setTimeout(tick, HORIZON_FRAME_MS);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => draw()) : null;
    observer?.observe(canvas);
    return () => { window.clearTimeout(timer); observer?.disconnect(); };
  }, []);
  return <canvas ref={ref} className={`iris-home__horizon ${className}`.trim()} aria-hidden={'true'} data-testid={'home-horizon'} />;
}
