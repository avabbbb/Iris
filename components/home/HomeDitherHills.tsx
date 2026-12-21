// 首页背景（2026-12-21）：Iris 自己的点阵夜景——冷灰的远山三层、一轮薄荷色的月亮、零星闪点。
// 用户要「TapNow 的布局和氛围保留，但背景图不能一样」：所以不用沙丘、不用橙色太阳、不用鱼；只借「窗口浮在一片抖动点阵风景上」这个感觉。
// 画法：4px 一格的方块，4×4 Bayer 有序抖动；山和月亮只在尺寸变化时画一次（离屏），每帧只叠闪点（~5fps）。
// 只是背景：不接指针、对读屏隐藏；页面不可见时停；减弱动效 = 只画一帧；没有 canvas 2D（jsdom）时什么也不画。
import { useEffect, useRef } from 'react';

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(value => (value + 0.5) / 16);
export const HILLS_CELL = 4;
export const HILLS_FRAME_MS = 200;

export function bayerAt(col: number, row: number): number {
  return BAYER4[(((row % 4) + 4) % 4) * 4 + (((col % 4) + 4) % 4)];
}

/** 三层山脊（0 = 最远），返回 0–1 的高度（离顶部的比例）。越近越低、越起伏。纯函数。 */
export function ridgeAt(layer: number, x: number): number {
  const base = [0.62, 0.7, 0.8][layer] ?? 0.8;
  const amp = [0.07, 0.06, 0.05][layer] ?? 0.05;
  const f = [2.1, 3.3, 4.7][layer] ?? 4.7;
  const p = [0.4, 1.9, 3.1][layer] ?? 0;
  return base - amp * (Math.sin(x * Math.PI * f + p) * 0.65 + Math.sin(x * Math.PI * f * 2.3 + p * 1.7) * 0.35);
}

/** 山的这一格：属于哪层（取最近的那层），没有山返回 -1。纯函数。 */
export function hillLayerAt(col: number, row: number, cols: number, rows: number): number {
  const x = col / Math.max(1, cols - 1);
  const y = row / Math.max(1, rows - 1);
  for (let layer = 2; layer >= 0; layer -= 1) if (y >= ridgeAt(layer, x)) return layer;
  return -1;
}

/** 一格山亮不亮：远山稀、近山密，山脊附近最亮，往下淡（像月光照在山顶）。纯函数。 */
export function hillCellLit(col: number, row: number, cols: number, rows: number): boolean {
  const layer = hillLayerAt(col, row, cols, rows);
  if (layer < 0) return false;
  const x = col / Math.max(1, cols - 1);
  const y = row / Math.max(1, rows - 1);
  const depth = y - ridgeAt(layer, x);
  const density = [0.42, 0.3, 0.2][layer] * Math.max(0.25, 1 - depth * 5);
  return density > bayerAt(col, row);
}

export interface MoonGeometry { cx: number; cy: number; r: number }

/** 月亮放在右上，避开中间的卡片。单位：格。 */
export function moonGeometry(cols: number, rows: number): MoonGeometry {
  return { cx: Math.round(cols * 0.8), cy: Math.round(rows * 0.2), r: Math.max(5, Math.round(Math.min(cols, rows) * 0.045)) };
}

/** 月亮这一格：2 = 月面，1 = 光晕（抖动），0 = 不画。纯函数。 */
export function moonCell(col: number, row: number, moon: MoonGeometry): 0 | 1 | 2 {
  const d = Math.hypot(col - moon.cx, row - moon.cy);
  if (d <= moon.r) return 2;
  const halo = 1 - (d - moon.r) / (moon.r * 1.6);
  return halo > 0 && halo * 0.35 > bayerAt(col, row) ? 1 : 0;
}

/** 闪点：只在山上方的天空里，位置稳定，亮度随相位变。纯函数。 */
export function starsAt(cols: number, rows: number, phase: number): { col: number; row: number; alpha: number }[] {
  const out: { col: number; row: number; alpha: number }[] = [];
  const count = Math.round((cols * rows) / 900);
  for (let i = 0; i < count; i += 1) {
    const col = Math.floor((((i * 2654435761) >>> 0) % 10007) / 10007 * cols);
    const row = Math.floor((((i * 40503 + 17) >>> 0) % 9973) / 9973 * rows * 0.55);
    if (hillLayerAt(col, row, cols, rows) >= 0) continue;
    const alpha = 0.06 + 0.12 * (0.5 + 0.5 * Math.sin(phase * (0.6 + (i % 5) * 0.23) + i));
    out.push({ col, row, alpha });
  }
  return out;
}

export function HomeDitherHills({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d') ?? null;
    if (!canvas || !ctx) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let layer: HTMLCanvasElement | null = null;
    let cols = 0;
    let rows = 0;
    let phase = 0;
    let timer = 0;
    const paintStatic = (width: number, height: number) => {
      layer = document.createElement('canvas');
      layer.width = width;
      layer.height = height;
      const lctx = layer.getContext('2d');
      if (!lctx) { layer = null; return; }
      cols = Math.ceil(width / HILLS_CELL);
      rows = Math.ceil(height / HILLS_CELL);
      const moon = moonGeometry(cols, rows);
      const tones = ['rgba(176, 186, 196, 0.10)', 'rgba(150, 160, 170, 0.13)', 'rgba(120, 130, 140, 0.16)'];
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const m = moonCell(col, row, moon);
          if (m) {
            lctx.fillStyle = m === 2 ? 'rgba(58, 217, 201, 0.26)' : 'rgba(58, 217, 201, 0.07)';
          } else if (hillCellLit(col, row, cols, rows)) {
            lctx.fillStyle = tones[hillLayerAt(col, row, cols, rows)];
          } else continue;
          lctx.fillRect(col * HILLS_CELL, row * HILLS_CELL, HILLS_CELL - 1, HILLS_CELL - 1);
        }
      }
    };
    const draw = () => {
      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr) || !layer || layer.width !== width || layer.height !== height) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        paintStatic(width, height);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (layer) ctx.drawImage(layer, 0, 0);
      for (const star of starsAt(cols, rows, phase)) {
        ctx.fillStyle = `rgba(236, 240, 242, ${star.alpha.toFixed(3)})`;
        ctx.fillRect(star.col * HILLS_CELL, star.row * HILLS_CELL, HILLS_CELL - 1, HILLS_CELL - 1);
      }
    };
    const tick = () => {
      if (document.visibilityState !== 'hidden') { phase += 0.35; draw(); }
      timer = window.setTimeout(tick, HILLS_FRAME_MS);
    };
    draw();
    if (!reduce) timer = window.setTimeout(tick, HILLS_FRAME_MS);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => draw()) : null;
    observer?.observe(canvas);
    return () => { window.clearTimeout(timer); observer?.disconnect(); };
  }, []);
  return <canvas ref={ref} className={`iris-home__hills ${className}`.trim()} aria-hidden={'true'} data-testid={'home-ground'} />;
}
