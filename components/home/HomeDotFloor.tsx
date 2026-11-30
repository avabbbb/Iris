import { useEffect, useRef } from 'react';

// 首页的点阵「地面」：一张 <canvas> 铺满视口，选择带附近最亮，向上下淡出；缓慢的空闲微光。
// 省电约束：整页只有这一张 canvas；rAF 节流到 ~15fps；标签页隐藏时暂停；减弱动效时只画一帧静态图。
// 颜色只读主题 token：亮色 = 墨点 + 薄荷点（暖纸底由 --app-bg 承担）；暗色 = 暖白点（--isl-ink 在暗色下即暖白）。

export const DOT_FLOOR_FRAME_MS = 66;
const SPACING = 18;
const ALPHA_LEVELS = 10;

export interface DotFloorPalette {
  dot: string;
  accent: string;
  /** 亮色主题用薄荷点混入，暗色主题只用暖白。 */
  accentShare: number;
  peak: number;
}

function cssVar(element: Element, name: string, fallback: string) {
  const value = getComputedStyle(element).getPropertyValue(name).trim();
  return value || fallback;
}

export function readDotFloorPalette(element: Element, theme: 'light' | 'dark'): DotFloorPalette {
  return theme === 'dark'
    ? { dot: cssVar(element, '--isl-ink', '#f4f2ec'), accent: cssVar(element, '--isl-ink', '#f4f2ec'), accentShare: 0, peak: 0.5 }
    : { dot: cssVar(element, '--isl-ink', '#1f1d1a'), accent: cssVar(element, '--isl-mint', '#19c8b9'), accentShare: 0.3, peak: 0.55 };
}

/** 亮带：以 horizon（0–1，相对高度）为中心的柔和高斯带，上方淡得更快。 */
export function dotFloorBand(yRatio: number, horizon: number) {
  const d = yRatio - horizon;
  const width = d < 0 ? 0.2 : 0.3;
  return Math.exp(-(d * d) / (2 * width * width));
}

function hash(ix: number, iy: number) {
  const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function HomeDotFloor({ theme, horizon = 0.66 }: { theme: 'light' | 'dark'; horizon?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let palette = readDotFloorPalette(canvas, theme);
    let width = 0;
    let height = 0;
    let raf = 0;
    let last = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (time: number) => {
      ctx.clearRect(0, 0, width, height);
      const t = time / 1000;
      const cols = Math.ceil(width / SPACING) + 1;
      const rows = Math.ceil(height / SPACING) + 1;
      const offsetX = (width - (cols - 1) * SPACING) / 2;
      // 按透明度分桶批量画：每桶一次 fill，避免逐点换 fillStyle。
      const buckets: Array<Array<[number, number, number]>> = Array.from({ length: ALPHA_LEVELS * 2 }, () => []);
      for (let iy = 0; iy < rows; iy += 1) {
        const y = iy * SPACING;
        const band = dotFloorBand(y / height, horizon);
        if (band < 0.03) continue;
        for (let ix = 0; ix < cols; ix += 1) {
          const seed = hash(ix, iy);
          const shimmer = reduced ? 0.75 : 0.62 + 0.38 * Math.sin(t * 0.55 + seed * 6.283 + ix * 0.18 - iy * 0.11);
          const alpha = palette.peak * band * shimmer;
          const level = Math.min(ALPHA_LEVELS - 1, Math.floor((alpha / palette.peak) * ALPHA_LEVELS));
          if (level <= 0) continue;
          const accent = seed < palette.accentShare ? 1 : 0;
          const size = band > 0.6 ? 2 : 1.5;
          buckets[accent * ALPHA_LEVELS + level].push([offsetX + ix * SPACING, y, size]);
        }
      }
      buckets.forEach((dots, index) => {
        if (!dots.length) return;
        const accent = index >= ALPHA_LEVELS;
        const level = index % ALPHA_LEVELS;
        ctx.globalAlpha = (level / ALPHA_LEVELS) * palette.peak * (accent ? 1.6 : 1);
        ctx.fillStyle = accent ? palette.accent : palette.dot;
        ctx.beginPath();
        dots.forEach(([x, y, s]) => ctx.rect(x - s / 2, y - s / 2, s, s));
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    };

    const loop = (time: number) => {
      raf = 0;
      if (document.visibilityState === 'hidden') return;
      if (time - last >= DOT_FLOOR_FRAME_MS) {
        last = time;
        draw(time);
      }
      raf = requestAnimationFrame(loop);
    };

    const start = () => {
      if (reduced) { draw(0); return; }
      if (!raf && document.visibilityState !== 'hidden') raf = requestAnimationFrame(loop);
    };

    resize();
    draw(0);
    start();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { resize(); draw(last); });
    observer?.observe(canvas);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      } else start();
    };
    document.addEventListener('visibilitychange', onVisibility);
    // 主题 token 变化（切换亮暗）后重新取色。
    const themeObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { palette = readDotFloorPalette(canvas, theme); draw(last); });
    themeObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer?.disconnect();
      themeObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [theme, horizon]);

  return <canvas ref={canvasRef} className={'iris-home__floor'} aria-hidden={'true'} data-testid={'home-dot-floor'} />;
}
