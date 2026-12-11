// 首页「地面」（照 TapNow 首页，2026-12-05）：货架那条线是地平线，线下是一片透视点阵——越靠地平线越密、越亮，
// 越往近处点越大、越稀、越暗，左右往两边淡出。只画一帧（窗口变化时重画），不做粒子动画，低配机器也不掉帧。
// 只是背景：不接指针、对读屏隐藏；没有 canvas 2D（jsdom）时什么也不画。
import { useEffect, useRef } from 'react';

/** 第 k 排（0 = 地平线）的纵向位置（0–1）：近似透视，地平线附近挤在一起。纯函数，测得到。 */
export function groundRowY(k: number, rows: number): number {
  const t = rows <= 1 ? 1 : k / (rows - 1);
  return Math.pow(t, 1.9);
}

export function HomeDotGround({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d') ?? null;
    if (!canvas || !ctx) return;
    const draw = () => {
      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const rows = Math.max(20, Math.round(height / 9));
      const cx = width / 2;
      for (let k = 0; k < rows; k += 1) {
        const ty = groundRowY(k, rows);
        const y = 2 + ty * (height - 4);
        const near = ty; // 0 = 地平线，1 = 脚下
        const step = 4.5 + near * 10; // 点间距：远处密、近处稀
        const size = 1 + near * 1.6;
        const rowAlpha = 0.85 * (1 - near) * (1 - near) * (1 - near) + 0.14;
        // 行内错开半格，读起来像一片网格而不是竖条
        const offset = (k % 2) * step * 0.5;
        for (let x = cx - Math.floor(cx / step) * step - step + offset; x < width + step; x += step) {
          const dx = Math.abs(x - cx) / (width / 2);
          const side = Math.max(0, 1 - dx * dx * (0.9 + 0.5 * (1 - near)));
          // 一点稳定的抖动：按位置伪随机，不随时间变
          const jitter = ((Math.sin(x * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
          const alpha = rowAlpha * side * (0.55 + 0.45 * jitter);
          if (alpha < 0.02) continue;
          ctx.fillStyle = `rgba(236, 226, 210, ${alpha.toFixed(3)})`;
          ctx.fillRect(x, y, size, size);
        }
      }
    };
    draw();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => draw()) : null;
    observer?.observe(canvas);
    return () => observer?.disconnect();
  }, []);
  return <canvas ref={ref} className={`iris-home__ground ${className}`.trim()} aria-hidden={'true'} data-testid={'home-ground'} />;
}
