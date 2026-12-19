// 首页「水面」（2026-12-18）：替换原来的透视点阵地面。小格那排还是地平线，线下改成一片 ASCII 字符画的海——
// 越靠地平线字越小越密越亮，越往近处字越大越稀越暗；字随一个缓慢的波场换（ .·-~≈），几条小鱼（><>）慢慢游，其中一条薄荷色。
// 思路参考 Claude Code 社区的 ASCII 壁纸（Handsher/ascii-wallpapers、ascii.rest 的 aquarium，均 MIT），画面与代码是 Iris 自己的。
// 只是背景：不接指针、对读屏隐藏；~8fps、页面不可见时停；减弱动效 = 只画一帧；没有 canvas 2D（jsdom）时什么也不画。
// 每行拼成一个字符串画一次（不是逐字 fillText），左右淡出用一次 destination-in 渐变，低配机器也不掉帧。
import { useEffect, useRef } from 'react';
import { groundRowY } from './HomeDotGround';

/** 由暗到亮的字。空格 = 这格不画。 */
export const SEA_RAMP = [' ', '.', '·', ':', '~', '≈'] as const;
export const SEA_FRAME_MS = 120;

/** 0–1 的稳定伪随机（按位置，不随时间）。 */
function hash01(a: number, b: number): number {
  return ((Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1 + 1) % 1;
}

/**
 * 第 k 排（0 = 地平线）在时刻 t（秒）的一行字。纯函数，测得到。
 * 波场 = 两道反向慢波 + 一点按位置的颗粒；远处整体更亮（更多高位字），近处更稀。
 */
export function seaRowText(cols: number, k: number, rows: number, t: number): string {
  const near = groundRowY(k, rows); // 0 = 地平线，1 = 脚下
  let out = '';
  for (let c = 0; c < cols; c += 1) {
    const x = c / Math.max(1, cols);
    const wave = Math.sin(x * 22 + t * 0.9 + k * 0.7) * 0.55 + Math.sin(x * 9 - t * 0.55 + k * 1.3) * 0.45;
    const grain = hash01(c, k) * 0.6;
    const level = (wave * 0.5 + 0.5) * 0.6 + grain - near * 0.5 - 0.08;
    const idx = Math.max(0, Math.min(SEA_RAMP.length - 1, Math.floor(level * SEA_RAMP.length)));
    out += SEA_RAMP[idx];
  }
  return out;
}

export interface SeaFish {
  /** 所在的排（0 = 地平线）。 */
  row: number;
  /** 0–1 的横向位置。 */
  x: number;
  dir: 1 | -1;
  glyph: string;
  mint: boolean;
}

const FISH = [
  { depth: 0.5, speed: 0.012, dir: 1 as const, glyph: '><>', mint: false, start: 0.15 },
  { depth: 0.64, speed: 0.008, dir: -1 as const, glyph: '<°)))><', mint: true, start: 0.7 },
  { depth: 0.8, speed: 0.015, dir: 1 as const, glyph: '><(((°>', mint: false, start: 0.45 },
];

/** 时刻 t 的鱼：深度按排数换算，横向匀速游、出界从另一边回来。纯函数，测得到。 */
export function seaFishAt(rows: number, t: number): SeaFish[] {
  return FISH.map(f => {
    const travel = ((f.start + f.dir * f.speed * t) % 1 + 1) % 1;
    // 深度（0–1，按透视后的位置）→ 最接近的排
    let row = 0;
    for (let k = 0; k < rows; k += 1) if (groundRowY(k, rows) <= f.depth) row = k;
    return { row, x: travel * 1.2 - 0.1, dir: f.dir, glyph: f.glyph, mint: f.mint };
  });
}

export function HomeAsciiSea({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d') ?? null;
    if (!canvas || !ctx) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const font = (px: number) => `${px.toFixed(1)}px ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace`;
    const started = performance.now();
    let timer = 0;
    const draw = (t: number) => {
      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, width, height);
      ctx.textBaseline = 'middle';
      const rows = Math.max(16, Math.round(height / 13));
      const fish = seaFishAt(rows, t);
      for (let k = 0; k < rows; k += 1) {
        const near = groundRowY(k, rows);
        const y = 3 + near * (height - 6);
        const size = 8 + near * 7;
        ctx.font = font(size);
        const charW = ctx.measureText('M').width || size * 0.6;
        const cols = Math.ceil(width / charW) + 1;
        const alpha = 0.6 * (1 - near) * (1 - near) * (1 - near) + 0.16;
        ctx.fillStyle = `rgba(236, 226, 210, ${alpha.toFixed(3)})`;
        ctx.fillText(seaRowText(cols, k, rows, t), 0, y);
        for (const f of fish) {
          if (f.row !== k) continue;
          ctx.fillStyle = f.mint ? `rgba(58, 217, 201, ${Math.min(0.85, alpha * 2.4 + 0.2).toFixed(3)})` : `rgba(246, 240, 230, ${Math.min(0.8, alpha * 2.2 + 0.15).toFixed(3)})`;
          // 鱼下面先擦掉一小段水，读起来像游在水里而不是叠在字上
          const fx = f.x * width;
          const fw = ctx.measureText(f.glyph).width;
          ctx.clearRect(fx - 3, y - size * 0.7, fw + 6, size * 1.4);
          ctx.font = font(size * 1.15);
          ctx.fillText(f.glyph, fx, y);
          ctx.font = font(size);
        }
      }
      // 左右淡出（中间实、两边透明），一次画完
      ctx.globalCompositeOperation = 'destination-in';
      const fade = ctx.createLinearGradient(0, 0, width, 0);
      fade.addColorStop(0, 'rgba(0,0,0,0)');
      fade.addColorStop(0.18, 'rgba(0,0,0,0.85)');
      fade.addColorStop(0.5, 'rgba(0,0,0,1)');
      fade.addColorStop(0.82, 'rgba(0,0,0,0.85)');
      fade.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';
    };
    const now = () => (performance.now() - started) / 1000;
    const tick = () => {
      if (document.visibilityState !== 'hidden') draw(now());
      timer = window.setTimeout(tick, SEA_FRAME_MS);
    };
    draw(reduce ? 0 : now());
    if (!reduce) timer = window.setTimeout(tick, SEA_FRAME_MS);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => draw(reduce ? 0 : now())) : null;
    observer?.observe(canvas);
    return () => { window.clearTimeout(timer); observer?.disconnect(); };
  }, []);
  return <canvas ref={ref} className={`iris-home__ground iris-home__sea ${className}`.trim()} aria-hidden={'true'} data-testid={'home-ground'} />;
}
