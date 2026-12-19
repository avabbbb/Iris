// 首页背景（2026-12-20 改）：整块舞台铺一层平的、很暗的 ASCII 字符水纹——不再是「地平线 + 暖白光带 + 线下透视地面」
// （那套是照 TapNow 首页做的，用户不想背景和 TapNow 像；布局不变）。字号统一、没有透视、没有光带；
// 字随一个缓慢的波场换（ .·:~≈），几条小鱼（><>）在整屏不同高度慢慢游，其中一条薄荷色。中间（卡片那块）压暗，字不抢内容。
// 思路参考 Claude Code 社区的 ASCII 壁纸（Handsher/ascii-wallpapers、ascii.rest 的 aquarium，均 MIT），画面与代码是 Iris 自己的。
// 只是背景：不接指针、对读屏隐藏；~8fps、页面不可见时停；减弱动效 = 只画一帧；没有 canvas 2D（jsdom）时什么也不画。
import { useEffect, useRef } from 'react';

/** 由暗到亮的字。空格 = 这格不画。 */
export const SEA_RAMP = [' ', '.', '·', ':', '~', '≈'] as const;
export const SEA_FRAME_MS = 120;

/** 0–1 的稳定伪随机（按位置，不随时间）。 */
function hash01(a: number, b: number): number {
  return ((Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1 + 1) % 1;
}

/**
 * 第 k 排在时刻 t（秒）的一行字。纯函数，测得到。
 * 波场 = 两道斜向慢波 + 一点按位置的颗粒；整屏一样稀，没有远近之分（不做透视）。
 */
export function seaRowText(cols: number, k: number, rows: number, t: number): string {
  const y = k / Math.max(1, rows);
  let out = '';
  for (let c = 0; c < cols; c += 1) {
    const x = c / Math.max(1, cols);
    const wave = Math.sin(x * 14 + y * 9 + t * 0.6) * 0.55 + Math.sin(x * 6 - y * 17 - t * 0.4) * 0.45;
    const grain = hash01(c, k) * 0.55;
    const level = (wave * 0.5 + 0.5) * 0.55 + grain - 0.38;
    const idx = Math.max(0, Math.min(SEA_RAMP.length - 1, Math.floor(level * SEA_RAMP.length)));
    out += SEA_RAMP[idx];
  }
  return out;
}

export interface SeaFish {
  /** 所在的排（0 = 最上）。 */
  row: number;
  /** 0–1 的横向位置。 */
  x: number;
  dir: 1 | -1;
  glyph: string;
  mint: boolean;
}

const FISH = [
  { depth: 0.1, speed: 0.012, dir: 1 as const, glyph: '><>', mint: false, start: 0.15 },
  { depth: 0.8, speed: 0.008, dir: -1 as const, glyph: '<°)))><', mint: true, start: 0.7 },
  { depth: 0.93, speed: 0.015, dir: 1 as const, glyph: '><(((°>', mint: false, start: 0.45 },
];

/** 时刻 t 的鱼：高度（0–1）按排数换算，横向匀速游、出界从另一边回来。纯函数，测得到。 */
export function seaFishAt(rows: number, t: number): SeaFish[] {
  return FISH.map(f => {
    const travel = ((f.start + f.dir * f.speed * t) % 1 + 1) % 1;
    const row = Math.max(1, Math.min(rows - 2, Math.round(f.depth * (rows - 1))));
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
      const size = 12;
      const lineH = 15;
      ctx.font = font(size);
      const charW = ctx.measureText('M').width || size * 0.6;
      const cols = Math.ceil(width / charW) + 1;
      const rows = Math.max(8, Math.ceil(height / lineH));
      const fish = seaFishAt(rows, t);
      const alpha = 0.3;
      for (let k = 0; k < rows; k += 1) {
        const y = k * lineH + lineH / 2;
        ctx.fillStyle = `rgba(214, 218, 222, ${alpha})`;
        ctx.fillText(seaRowText(cols, k, rows, t), 0, y);
        for (const f of fish) {
          if (f.row !== k) continue;
          ctx.fillStyle = f.mint ? 'rgba(58, 217, 201, 0.6)' : 'rgba(236, 238, 240, 0.42)';
          // 鱼下面先擦掉一小段水，读起来像游在水里而不是叠在字上
          const fx = f.x * width;
          const fw = ctx.measureText(f.glyph).width;
          ctx.clearRect(fx - 4, y - lineH / 2, fw + 8, lineH);
          ctx.fillText(f.glyph, fx, y);
        }
      }
      // 中间压暗（卡片和小格那块），四边保留；一次画完
      ctx.globalCompositeOperation = 'destination-out';
      const hole = ctx.createRadialGradient(width / 2, height * 0.42, 0, width / 2, height * 0.42, Math.max(width, height) * 0.5);
      hole.addColorStop(0, 'rgba(0,0,0,0.7)');
      hole.addColorStop(0.45, 'rgba(0,0,0,0.35)');
      hole.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = hole;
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
  return <canvas ref={ref} className={`iris-home__sea ${className}`.trim()} aria-hidden={'true'} data-testid={'home-ground'} />;
}
