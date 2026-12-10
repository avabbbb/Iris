// 首页背景（2026-12-10，替换透视点阵地面 HomeDotGround + 货架后的暖白聚光）：用户给的奶蛙捧腹大笑原画，
// 抠掉白底后预渲染成点阵（tools/naiwa-bg/build.py → public/assets/naiwa/），运行时只是一张静态 SVG：
// 不跑 canvas、不做动画，减弱动效下天然静止；低亮度奶黄，作品、标题、输入区仍是最显眼的。
// 两个变体都入库：a = 等宽 ASCII 字符（默认），b = 圆点半调。只是背景：不接指针、对读屏隐藏。
export type HomeNaiwaVariant = 'ascii' | 'halftone';

/** 选定的变体（对比见 docs/reports/2026-12-10-home-naiwa-ascii/）。 */
export const HOME_NAIWA_VARIANT: HomeNaiwaVariant = 'ascii';

export function homeNaiwaSrc(variant: HomeNaiwaVariant): string {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '/');
  return `${base}assets/naiwa/${variant === 'ascii' ? 'naiwa-ascii.svg' : 'naiwa-halftone.svg'}`;
}

export function HomeNaiwaBackdrop({ variant = HOME_NAIWA_VARIANT }: { variant?: HomeNaiwaVariant }) {
  return (
    <img
      className={'iris-home__naiwa'}
      data-variant={variant}
      src={homeNaiwaSrc(variant)}
      alt={''}
      aria-hidden={'true'}
      draggable={false}
      decoding={'async'}
      data-testid={'home-naiwa-bg'}
    />
  );
}
