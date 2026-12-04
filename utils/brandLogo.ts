// 奶蛙 logo（2026-12-04 改回）：用户自己画的「托腮奶蛙」，不是像素精灵。
// 每个 logo 位（顶栏 / 侧栏头 / 抽屉头 / logo 菜单 / 首页）都用这里的同一张图：
// logo-64.png 是 favicon.png（256，原图）的平滑缩小版，24–32px 的位置在 1x / 2x 下都不必让浏览器从 256 硬缩；
// 3x 屏取 256 原图。不加 image-rendering: pixelated，保持原图的平滑线条。
const base = import.meta.env.BASE_URL;

export const BRAND_LOGO_SRC = `${base}logo-64.png`;
export const BRAND_LOGO_SRCSET = `${base}logo-64.png 64w, ${base}favicon.png 256w`;

/** `<img {...brandLogoImg(28)} />` — sizes 按位置的 CSS 宽度给，浏览器据此挑 64 或 256。 */
export function brandLogoImg(cssPx: number) {
  return { src: BRAND_LOGO_SRC, srcSet: BRAND_LOGO_SRCSET, sizes: `${cssPx}px`, alt: '', decoding: 'async' as const, draggable: false };
}
