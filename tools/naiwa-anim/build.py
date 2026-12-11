#!/usr/bin/env python3
"""首页背景「奶蛙大笑 ASCII 点阵动画」预渲染（2026-12-11）。

素材：B 站 BV1JBuB6PEMF「奶蛙大笑（额外扩展版）」，852×480 / 30fps。
用户说明该视频为 AI 生成、无版权，同意用于 Iris 首页——这是「奶蛙只用用户原画」规则的一次明确例外，
见 docs/reports/2026-12-11-naiwa-ascii-anim/README.md。视频本身不入库。

取 32.467s 起 40 帧（第 974–1013 帧，1.33s）：双手捂肚子大笑、肚子抖，首尾两帧几乎一样，可无缝循环。

用法（先用 ffmpeg 抽帧）：
  ffmpeg -i naiwa.mp4 -vf "select='between(n\\,974\\,1013)'" -vsync 0 frames/f%03d.png
  python3 tools/naiwa-anim/build.py frames/          → public/assets/naiwa/naiwa-laugh-anim.json

抠图：白底是低彩度的近白 / 浅灰（含脚下阴影），从四条边洪水填充只走低彩度像素；
被身体包住的黑嘴、灰手不会被连到。然后补洞、去碎块、腐蚀 1px 去白边。

字符：每格算覆盖率、亮度、彩度。
  - 眼睛、嘴、手、脚（暗色）→ 最重的字符 @ # %，运行时用「强调色」满亮度画，一眼看出在大笑；
  - 黄身体 → 中等字符，按明暗选；肚皮（奶白）→ 较轻的字符，形成一圈圆肚子；
  - 轮廓格 → 用覆盖率选字符，保证剪影干净。
JSON 每帧是 rows 行等宽字符串；运行时 @ # % 用强调色，其余用主色。

需要 numpy / scipy / Pillow。
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/assets/naiwa/naiwa-laugh-anim.json'

CHROMA = 30          # 背景彩度上限
CROP = (330, 80, 562, 464)  # 852×480 原帧里的固定裁切框（所有帧并集 + 边距），奶蛙在框里原地抖
ROWS = 56
CELL_ASPECT = 0.6    # 等宽字宽 / 行高
FPS = 30
FILL_MOUTH = True   # True：嘴、眼整块用 @（最重）；False：只描一圈 @、里面留空

# 由轻到重。运行时分三档上色：HEAVY（眼、嘴、手、脚）= 强调色满亮度；BELLY 的 o O 0 = 主色较亮；其余 = 主色较暗。
BODY = ' .:;+*'
BELLY = ' ooO0'
HEAVY = '%#@'


def cutout(rgb):
    a = rgb.astype(np.int16)
    mx, mn = a.max(2), a.min(2)
    low = (mx - mn) < CHROMA
    lab, _ = ndimage.label(low)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(border))
    # 下 30% 里被腿、脚围住的浅色无彩块（两腿之间的白底和脚下阴影）也算背景；
    # 上面的黑嘴、白牙、眼白不动。
    fg = ndimage.binary_fill_holes(~bg)
    for i in set(np.unique(lab)) - border - {0}:
        h = lab == i
        if np.nonzero(h)[0].mean() > 0.7 * h.shape[0] and (mx[h] > 160).mean() > 0.6:
            fg &= ~h
    # 脚下的暖灰阴影彩度到 40 左右，比白底高；只在最下 25% 里按「亮 + 低彩度」去掉（腿是饱和黄、脚是深色，不受影响）
    low_band = np.zeros_like(fg)
    low_band[int(0.75 * fg.shape[0]):] = True
    fg &= ~(low_band & (mx > 200) & ((mx - mn) < 48))
    lab, n = ndimage.label(fg)
    if n > 1:
        sizes = ndimage.sum(fg, lab, range(1, n + 1))
        fg = lab == (1 + int(np.argmax(sizes)))
    fg = ndimage.binary_erosion(fg, iterations=1)
    return fg


def frame_to_rows(path, cols):
    rgb = np.asarray(Image.open(path).convert('RGB'))[CROP[1]:CROP[3], CROP[0]:CROP[2]]
    fg = cutout(rgb)
    a = rgb.astype(np.float32) / 255
    lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
    sat = (a.max(2) - a.min(2)) / np.maximum(a.max(2), 1e-3)   # HSV 饱和度：黄身体≈0.85，奶白肚皮≈0.2
    H, W = fg.shape
    ch, cw = H / ROWS, W / cols
    kind = np.zeros((ROWS, cols), np.int8)   # 0 空 1 轮廓 2 身体 3 肚皮 4 手脚 5 嘴眼（很黑）
    val = np.zeros((ROWS, cols), np.float32)
    for r in range(ROWS):
        y0, y1 = int(round(r * ch)), int(round((r + 1) * ch))
        for c in range(cols):
            x0, x1 = int(round(c * cw)), int(round((c + 1) * cw))
            m = fg[y0:y1, x0:x1]
            cov = m.mean()
            if cov < 0.3:
                continue
            L = lum[y0:y1, x0:x1][m]
            S = sat[y0:y1, x0:x1][m]
            black = (L < 0.22).mean()
            dark = ((L < 0.36) | ((L < 0.5) & (S < 0.6))).mean()   # 灰手、深棕脚；阴影里的橙黄腿亮度和彩度都高，不算
            belly = ((S < 0.45) & (L > 0.45)).mean()
            if black > 0.3:
                kind[r, c] = 5
            elif dark > 0.45:
                kind[r, c] = 4
            elif cov < 0.62:
                kind[r, c] = 1
            elif belly > 0.5:
                kind[r, c] = 3
            else:
                kind[r, c] = 2
            val[r, c] = L.mean()
    # 轮廓上的高光边会被白底冲淡、像奶白肚皮；贴着空格 / 轮廓格的「肚皮」格算回身体
    outside = ndimage.binary_dilation(kind <= 1, structure=np.ones((3, 3)))
    kind[(kind == 3) & outside] = 2
    # 嘴、眼：黑区边缘一圈用最重的 @，里面留空——亮圈里一个黑洞，一眼就是张大的嘴
    blk = kind == 5
    inner = ndimage.binary_erosion(blk, structure=np.ones((3, 3)), border_value=0)
    rows = []
    for r in range(ROWS):
        line = []
        for c in range(cols):
            k = kind[r, c]
            if k == 0:
                line.append(' ')
            elif k == 5:
                line.append('@' if FILL_MOUTH or not inner[r, c] else ' ')
            elif k == 4:
                line.append('%' if val[r, c] < 0.33 else '#')
            elif k == 1:
                line.append('+')   # 轮廓：和亮身体同一档，剪影边清楚
            elif k == 3:
                t = float(np.clip((val[r, c] - 0.55) / 0.3, 0, 1))
                line.append(BELLY[min(len(BELLY) - 1, 1 + int(t * (len(BELLY) - 1)))])
            else:
                t = float(np.clip((val[r, c] - 0.45) / 0.35, 0, 1))
                line.append(BODY[min(len(BODY) - 1, 3 + int(t * (len(BODY) - 3)))])
        rows.append(''.join(line))
    return rows


def main():
    src = Path(sys.argv[1] if len(sys.argv) > 1 else 'frames')
    files = sorted(src.glob('*.png'))
    W, H = CROP[2] - CROP[0], CROP[3] - CROP[1]
    cols = int(round(W / (H / ROWS) / CELL_ASPECT))
    frames = [frame_to_rows(f, cols) for f in files]
    # 去掉所有帧都空的边，省体积
    top = min(next(i for i, l in enumerate(fr) if l.strip()) for fr in frames)
    bot = max(max(i for i, l in enumerate(fr) if l.strip()) for fr in frames)
    left = min(min(len(l) - len(l.lstrip()) for l in fr if l.strip()) for fr in frames)
    right = max(max(len(l.rstrip()) for l in fr) for fr in frames)
    frames = [[l[left:right] for l in fr[top:bot + 1]] for fr in frames]
    data = {
        'source': 'bilibili BV1JBuB6PEMF 32.467s-33.800s (frames 974-1013 @30fps)',
        'fps': FPS,
        'cols': right - left,
        'rows': bot - top + 1,
        'heavy': HEAVY,
        'frames': ['\n'.join(fr) for fr in frames],
    }
    OUT.write_text(json.dumps(data, ensure_ascii=True, separators=(',', ':')), encoding='utf-8')
    print(OUT, data['cols'], 'x', data['rows'], len(frames), 'frames', OUT.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
