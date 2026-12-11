// 首页背景（2026-12-11，替换 12-10 的静态奶蛙点阵 SVG）：奶蛙捧着肚子大笑的 ASCII 点阵动画。
// 素材：B 站「奶蛙大笑（额外扩展版）」32.467s 起 40 帧（1.33s，首尾无缝），用户说明视频是 AI 生成、无版权、同意使用——
// 这是「奶蛙只用用户原画」的一次明确例外（docs/reports/2026-12-11-naiwa-ascii-anim/）。
// 预渲染成字符帧（tools/naiwa-anim/build.py → public/assets/naiwa/naiwa-laugh-anim.json，gzip 后约 10KB），
// 运行时只在 canvas 上逐行 fillText：深底上用奶黄（默认）或薄荷两档上色，眼、嘴、手、脚用最重的字符和强调色。
// 只是背景：不接指针、对读屏隐藏；减弱动效 = 只画一帧静止；页面在后台时停；没有 canvas 2D（jsdom）时什么也不画。
// 放在操作行下方、视口底之上的空白里，按剩余高度缩放，不压标题、输入、按钮。
import { useEffect, useRef, useState } from 'react';

export type HomeNaiwaTone = 'cream' | 'mint';

/** 选定的配色（两版对比见报告）。 */
export const HOME_NAIWA_TONE: HomeNaiwaTone = 'cream';

/** 三档颜色：dim = 身体，bright = 奶白肚皮（o O 0），accent = 眼、嘴、手、脚（HEAVY 字符）。 */
export const HOME_NAIWA_TONES: Record<HomeNaiwaTone, { dim: string; bright: string; accent: string }> = {
  cream: { dim: 'rgba(243, 228, 182, 0.74)', bright: 'rgba(252, 242, 214, 0.95)', accent: 'rgba(255, 248, 225, 1)' },
  mint: { dim: 'rgba(58, 217, 201, 0.72)', bright: 'rgba(140, 240, 228, 0.95)', accent: 'rgba(190, 255, 246, 1)' },
};

const BRIGHT_CHARS = 'oO0';
/** 减弱动效时停在这一帧（嘴张得最大、两手捂着肚子）。 */
export const HOME_NAIWA_STILL_FRAME = 0;
/** 高度按操作行下方的剩余空间算，夹在这个范围里（CSS px）。 */
export const HOME_NAIWA_MIN_H = 120;
export const HOME_NAIWA_MAX_H = 340;
/** 等宽字宽 / 行高，与 build.py 的 CELL_ASPECT 一致。 */
const CELL_ASPECT = 0.6;

export type NaiwaAnimData = { fps: number; cols: number; rows: number; heavy: string; frames: string[] };
type Layers = { dim: string[]; bright: string[]; accent: string[] };

export function homeNaiwaAnimSrc(): string {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '/');
  return `${base}assets/naiwa/naiwa-laugh-anim.json`;
}

/** 把一帧拆成三层（其它字符换成空格），每层逐行一次 fillText。纯函数，测得到。 */
export function splitNaiwaFrame(frame: string, heavy: string): Layers {
  const out: Layers = { dim: [], bright: [], accent: [] };
  for (const line of frame.split('\n')) {
    let dim = '';
    let bright = '';
    let accent = '';
    for (const ch of line) {
      const isAccent = heavy.includes(ch);
      const isBright = !isAccent && BRIGHT_CHARS.includes(ch);
      dim += isAccent || isBright ? ' ' : ch;
      bright += isBright ? ch : ' ';
      accent += isAccent ? ch : ' ';
    }
    out.dim.push(dim);
    out.bright.push(bright);
    out.accent.push(accent);
  }
  return out;
}

let dataPromise: Promise<NaiwaAnimData | null> | null = null;
function loadNaiwaAnim(): Promise<NaiwaAnimData | null> {
  if (!dataPromise) {
    dataPromise = (typeof fetch === 'function' ? fetch(homeNaiwaAnimSrc()) : Promise.reject(new Error('no fetch')))
      .then(response => (response.ok ? response.json() : null))
      .then((data: NaiwaAnimData | null) => (data && Array.isArray(data.frames) && data.frames.length ? data : null))
      .catch(() => { dataPromise = null; return null; });
  }
  return dataPromise;
}

export function HomeNaiwaBackdrop({ tone = HOME_NAIWA_TONE }: { tone?: HomeNaiwaTone }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext?.('2d') ?? null;
    if (!wrap || !canvas || !ctx) return;
    let disposed = false;
    let raf = 0;
    let layers: Layers[] = [];
    let anim: NaiwaAnimData | null = null;
    let frame = HOME_NAIWA_STILL_FRAME;
    let last = 0;
    let cssW = 0;
    let cssH = 0;
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const reduced = () => !!media?.matches;
    const colors = HOME_NAIWA_TONES[tone] ?? HOME_NAIWA_TONES.cream;

    const layout = () => {
      if (!anim) return;
      // 顶边由 CSS 定在操作行下方；高度 = 视口底以上剩下的空间，夹在 MIN–MAX 之间。
      const top = wrap.getBoundingClientRect().top;
      const avail = Math.floor((window.innerHeight || 0) - top - 16);
      const h = Math.max(HOME_NAIWA_MIN_H, Math.min(HOME_NAIWA_MAX_H, avail));
      const w = Math.round((h / anim.rows) * CELL_ASPECT * anim.cols);
      if (h === cssH && w === cssW) return;
      cssH = h;
      cssW = w;
      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      draw();
    };

    const draw = () => {
      if (!anim || !cssH) return;
      const dpr = canvas.width / Math.max(1, cssW);
      const lh = cssH / anim.rows;
      const font = `${lh.toFixed(2)}px ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace`;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.font = font;
      // 不同等宽字体字宽不一样：横向缩放到 0.6em，保证比例不变形。
      const advance = ctx.measureText('M').width || lh * CELL_ASPECT;
      ctx.setTransform(dpr * ((lh * CELL_ASPECT) / advance), 0, 0, dpr, 0, 0);
      ctx.font = font;
      ctx.textBaseline = 'top';
      const layer = layers[frame % layers.length];
      for (const key of ['dim', 'bright', 'accent'] as const) {
        ctx.fillStyle = colors[key];
        const lines = layer[key];
        for (let row = 0; row < lines.length; row += 1) {
          if (lines[row].trim()) ctx.fillText(lines[row], 0, row * lh);
        }
      }
    };

    const tick = (now: number) => {
      raf = 0;
      if (disposed || !anim) return;
      const step = 1000 / (anim.fps || 30);
      if (now - last >= step) {
        last = now - ((now - last) % step);
        frame = (frame + 1) % layers.length;
        draw();
      }
      raf = window.requestAnimationFrame(tick);
    };

    const sync = () => {
      const run = !!anim && !reduced() && document.visibilityState !== 'hidden';
      if (run && !raf) {
        last = performance.now();
        raf = window.requestAnimationFrame(tick);
      } else if (!run && raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
      if (!run && reduced()) { frame = HOME_NAIWA_STILL_FRAME; draw(); }
      wrap.dataset.frame = String(frame);
      setPlaying(run);
    };

    void loadNaiwaAnim().then(data => {
      if (disposed || !data) return;
      anim = data;
      layers = data.frames.map(f => splitNaiwaFrame(f, data.heavy || '@#%'));
      layout();
      sync();
    });

    const onResize = () => layout();
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', sync);
    media?.addEventListener?.('change', sync);
    return () => {
      disposed = true;
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', sync);
      media?.removeEventListener?.('change', sync);
    };
  }, [tone]);

  return (
    <div
      ref={wrapRef}
      className={'iris-home__naiwa'}
      data-tone={tone}
      data-playing={playing ? 'true' : 'false'}
      aria-hidden={'true'}
      data-testid={'home-naiwa-bg'}
    >
      <canvas ref={canvasRef} />
    </div>
  );
}
