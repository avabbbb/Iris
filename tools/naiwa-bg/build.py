#!/usr/bin/env python3
"""首页背景「奶蛙 + 点阵」预渲染（2026-12-10）。

输入：public/assets/naiwa/naiwa-laugh-src.webp（用户提供的奶蛙捧腹大笑原画，白底）。
输出（全部入库，运行时不再计算）：
  public/assets/naiwa/naiwa-laugh-cutout.webp  抠掉白底后的奶蛙（只做核对用，页面不加载）
  public/assets/naiwa/naiwa-ascii.svg          变体 a：等宽 ASCII 字符点阵
  public/assets/naiwa/naiwa-halftone.svg       变体 b：圆点半调

抠图：原画是近白 / 灰色的无彩背景，奶蛙是饱和的黄色 + 奶白肚皮 + 灰手。
从四条边做洪水填充，只走「低彩度」像素（max-min < CHROMA）；被身体包住的灰手、黑嘴不会被连到。
然后补洞、去掉小碎块、腐蚀 3px 去白边。

需要 numpy / scipy / Pillow：  python3 tools/naiwa-bg/build.py
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'public/assets/naiwa/naiwa-laugh-src.webp'
OUT = ROOT / 'public/assets/naiwa'

CHROMA = 22          # 背景彩度上限
INK = (236, 226, 210)  # 奶黄（与旧地面同一个暖白），透明度在 CSS 里再压

# 变体 a：字符网格。等宽字宽 ≈ 0.6em；格子 5×9（viewBox 单位 = CSS px 设计尺寸）
A_CELL_W, A_CELL_H, A_FONT = 5, 9, 8.4
A_RAMP = ' .:-=+*#%@'
# 变体 b：圆点网格
B_PITCH = 6


def cutout():
    im = Image.open(SRC).convert('RGB')
    a = np.asarray(im).astype(np.int16)
    chroma = a.max(axis=2) - a.min(axis=2)
    bg_like = chroma < CHROMA
    lab, _ = ndimage.label(bg_like)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    border = border[border > 0]
    bg = np.isin(lab, border)
    fg = ~bg
    fg = ndimage.binary_opening(fg, iterations=2)
    fg = ndimage.binary_fill_holes(fg)
    lab2, n = ndimage.label(fg)
    if n > 1:
        sizes = ndimage.sum(fg, lab2, range(1, n + 1))
        fg = lab2 == (int(np.argmax(sizes)) + 1)
    fg = ndimage.binary_erosion(fg, iterations=3)
    rgba = np.dstack([a.astype(np.uint8), (fg * 255).astype(np.uint8)])
    Image.fromarray(rgba, 'RGBA').save(OUT / 'naiwa-laugh-cutout.webp', quality=88, method=6)
    # 裁到奶蛙外框
    ys, xs = np.where(fg)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    lum = (0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]) / 255.0
    # 黄身体和奶白肚皮亮度几乎一样：减一点彩度，让肚皮比身体亮、身体比灰手亮，轮廓才读得出来。
    sat = (a.max(axis=2) - a.min(axis=2)) / 255.0
    feat = lum * (1 - 0.55 * sat)
    return feat[y0:y1, x0:x1], fg[y0:y1, x0:x1]


def cells(lum, fg, cols, rows):
    h, w = lum.shape
    bright = np.zeros((rows, cols))
    cover = np.zeros((rows, cols))
    for r in range(rows):
        for c in range(cols):
            ys, ye = int(r * h / rows), max(int(r * h / rows) + 1, int((r + 1) * h / rows))
            xs, xe = int(c * w / cols), max(int(c * w / cols) + 1, int((c + 1) * w / cols))
            m = fg[ys:ye, xs:xe]
            cover[r, c] = m.mean()
            bright[r, c] = lum[ys:ye, xs:xe][m].mean() if m.any() else 0
    return bright, cover


def tone(bright):
    # 拉开对比：身体黄（~0.75）和肚皮（~0.72）接近，嘴、眼、手的暗部才是轮廓。
    # 只在奶蛙里面做直方图均衡：每一档字符 / 网点大小用到的格子差不多一样多，嘴、眼、手、肚皮的边界都分得开。
    inside = bright > 0
    vals = np.sort(bright[inside])
    t = np.zeros_like(bright)
    t[inside] = np.searchsorted(vals, bright[inside], side='right') / len(vals)
    return t


def variant_a(lum, fg):
    h, w = lum.shape
    rows = 48
    cols = round(rows * A_CELL_H * w / h / A_CELL_W)
    bright, cover = cells(lum, fg, cols, rows)
    t = tone(bright)
    width, height = cols * A_CELL_W, rows * A_CELL_H
    lines = []
    for r in range(rows):
        chars = []
        for c in range(cols):
            if cover[r, c] < 0.35:
                chars.append(' ')
                continue
            idx = 1 + int(round(t[r, c] * (len(A_RAMP) - 2)))
            chars.append(A_RAMP[idx])
        s = ''.join(chars)
        if not s.strip():
            continue
        lead = len(s) - len(s.lstrip(' '))
        body = s.strip(' ')
        x = lead * A_CELL_W
        esc = body.replace('&', '&amp;').replace('<', '&lt;').replace(' ', '&#160;')
        y = (r + 1) * A_CELL_H - 2
        lines.append(f'<text x="{x}" y="{y}" textLength="{len(body) * A_CELL_W}">{esc}</text>')
    fill = 'rgb(%d,%d,%d)' % INK
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">'
        f'<g fill="{fill}" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,\'DejaVu Sans Mono\',\'Liberation Mono\',monospace" '
        f'font-size="{A_FONT}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">'
        + ''.join(lines) + '</g></svg>'
    )
    # lengthAdjust 要写在 text 上才生效
    svg = svg.replace('<text ', '<text lengthAdjust="spacingAndGlyphs" ')
    (OUT / 'naiwa-ascii.svg').write_text(svg, encoding='utf-8')
    return cols, rows, width, height


def variant_b(lum, fg):
    h, w = lum.shape
    rows = 76
    cols = round(rows * w / h)
    bright, cover = cells(lum, fg, cols, rows)
    t = tone(bright)
    width, height = cols * B_PITCH, rows * B_PITCH
    levels = {}
    for r in range(rows):
        for c in range(cols):
            if cover[r, c] < 0.35:
                continue
            d = round((0.6 + t[r, c] ** 1.3 * 4.2) * 2) / 2  # 直径 0.5–4.8px，0.5 一档
            cx = c * B_PITCH + B_PITCH / 2
            cy = r * B_PITCH + B_PITCH / 2
            # 奇数行错开半格 → 六角半调网点
            if r % 2:
                cx += B_PITCH / 2
            levels.setdefault(d, []).append((cx, cy))
    paths = []
    fill = 'rgb(%d,%d,%d)' % INK
    for d, pts in sorted(levels.items()):
        dpath = ''.join(f'M{x:g} {y:g}h0' for x, y in pts)
        paths.append(f'<path stroke-width="{d:g}" d="{dpath}"/>')
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width + B_PITCH // 2} {height}" width="{width + B_PITCH // 2}" height="{height}">'
        f'<g fill="none" stroke="{fill}" stroke-linecap="round">' + ''.join(paths) + '</g></svg>'
    )
    (OUT / 'naiwa-halftone.svg').write_text(svg, encoding='utf-8')
    return cols, rows, width, height


if __name__ == '__main__':
    lum, fg = cutout()
    print('cutout', fg.shape)
    print('ascii', variant_a(lum, fg), (OUT / 'naiwa-ascii.svg').stat().st_size)
    print('halftone', variant_b(lum, fg), (OUT / 'naiwa-halftone.svg').stat().st_size)
