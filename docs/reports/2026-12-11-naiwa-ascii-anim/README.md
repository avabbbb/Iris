# 首页奶蛙：静态点阵 → 大笑 ASCII 点阵动画（2026-12-11）

分支 `feat/home-naiwa-ascii-anim`，基于 main `764b22d7`。

![main 与新效果对比，1440×900](cmp-main-vs-new.jpg)

## 素材与授权（规则例外）

- 来源：B 站 [BV1JBuB6PEMF「奶蛙大笑（额外扩展版）」](https://www.bilibili.com/video/BV1JBuB6PEMF/)，78s，3D 黄色奶蛙，白底，全身。
- **用户说明：视频是 AI 生成的、没有版权，同意拿来用。这是对「奶蛙只用用户原画」规则的一次明确例外，只适用于这个视频、这个首页背景。**
- 视频本身不入库，只入库预渲染好的字符帧和生成脚本。
- 下载：yt-dlp 2025.04.30 被 B 站页面返回 412；改用 B 站 `x/web-interface/view` 拿 cid，再 `x/player/playurl` 拿 DASH 地址（未登录最高 480p，852×480 30fps），默认镜像 403/567，换成 `upos-sz-mirrorali` 镜像下载成功，ffmpeg 合并音视频。

## 用的哪一段

- **32.467s – 33.800s（第 974–1013 帧，40 帧，1.33s）**：双手捂着肚子张嘴大笑，肚子一抖一抖。
- 怎么挑的：整段视频是一个约 5.43s 的动作反复出现；在全片里找「首尾两帧差最小、中间动作最大」的 1.2–3s 区间，这一段首尾平均像素差 0.74/255，可以无缝循环。

## 怎么做的

`tools/naiwa-anim/build.py`（numpy / scipy / Pillow）：

1. 固定裁切框里抠图：从四条边洪水填充低彩度像素当白底；补洞；再把两腿之间被围住的白底、脚下的暖灰阴影去掉。
2. 每帧压成 48 列 × 52 行字符（等宽字 0.6em 宽），分类上字：
   - 眼睛、嘴、手、脚（暗色）→ 最重的 `@ # %`，运行时用强调色满亮度画，一眼看到在大笑；
   - 奶白肚皮 → `o O 0`，较亮的一档，圆肚子清楚；
   - 黄色身体 → `: ; + *` 按明暗选，轮廓格用 `+` 保证剪影干净。
3. 输出 `public/assets/naiwa/naiwa-laugh-anim.json`：40 帧，30fps。

运行时 `components/home/HomeNaiwaBackdrop.tsx`：

- 一个 `<canvas>`，每帧逐行 `fillText`，分三层上色（身体 / 肚皮 / 眼嘴手脚）；按设备像素比清晰绘制。
- 位置：货架顶 + 188px（= 操作行底 + 16px），水平居中；高度 = 视口底以上剩下的空间，夹在 120–340px。不压标题、提示、按钮。
- `prefers-reduced-motion: reduce` → 只画第 0 帧，不启动循环；页面切到后台（`visibilitychange` hidden）→ 停；回来接着播。
- `pointer-events: none`、`aria-hidden`；没有 canvas 2D（jsdom）时什么也不画。

## 两版配色

![预览（奶黄版）](preview-cream.gif)

| 版本 | 身体 / 肚皮 / 眼嘴手脚 | 结论 |
| --- | --- | --- |
| A 奶黄（**默认，推荐**） | `rgba(243,228,182,.74)` / `rgba(252,242,214,.95)` / `rgba(255,248,225,1)` | 最像奶蛙本身的颜色；和标题、按钮的白不抢，深底上最自然 |
| B 薄荷 `#3ad9c9` | `rgba(58,217,201,.72)` / `rgba(140,240,228,.95)` / `rgba(190,255,246,1)` | 和品牌色呼应，但整只奶蛙变青色，没那么像奶蛙；首页的薄荷点缀已经够多 |

切换：`HOME_NAIWA_TONE` 改成 `'mint'`。

## 体积与性能

| 项 | 数值 |
| --- | --- |
| 帧数 | 40 帧，30fps，1.33s 循环 |
| 网格 | 48 列 × 52 行 |
| `naiwa-laugh-anim.json` 原始 | 104,169 B（约 102KB） |
| gzip -9 后 | 10,564 B（约 10KB，目标 < 150KB） |
| 每帧绘制 | 最多 52 行 × 3 层 `fillText` |

## 三个尺寸核对

![1440×900 / 1280×720 / 1920×1080](sizes-3.jpg)

| 视口 | 奶蛙（x, y, 宽, 高） | 操作行底 | 标题 |
| --- | --- | --- | --- |
| 1440×900 | 776, 610, 152×274 | 594 | 708, 502 |
| 1280×720 | 729, 549, 86×155 | 533 | 648, 441 |
| 1920×1080 | 998, 708, 188×340 | 692 | 922, 600 |

旧版 1440×900 是 510×612、从 585 开始并被视口截断；新版都比旧版小，顶边都在操作行下方 16px，整只在视口里。

浏览器里还核对了：

- 动画在播（`data-playing=true`）；模拟页面隐藏后 `data-playing=false`、画面 500ms 内不变；恢复后接着播。
- 减弱动效：`data-playing=false`，相隔 0.5s 以上的两张截图奶蛙区域像素完全一样，且有画面（不是空白）。
- 奶蛙中心点 `elementFromPoint` 命中的是后面的 `iris-home__center`，不接指针。

## 测试

- `npx tsc --noEmit -p tsconfig.json`：通过。
- `npx vitest run`（相关 8 个文件，51 个测试）：全部通过。`tests/homeNaiwaBackdrop.test.tsx` 已改成测动画：帧文件结构与体积、三层拆分、默认播放 / 后台暂停 / 恢复、减弱动效一帧静止且不调 `requestAnimationFrame`、CSS 不接指针。

## 文件

- 改：`components/home/HomeNaiwaBackdrop.tsx`、`styles/projectHome.css`（`.iris-home__naiwa`）、`tests/homeNaiwaBackdrop.test.tsx`、`components/home/ProjectHome.tsx`（注释）、`tests/homeEntrance.test.tsx`（注释）
- 新：`public/assets/naiwa/naiwa-laugh-anim.json`、`tools/naiwa-anim/build.py`、本报告
- 删：`public/assets/naiwa/naiwa-ascii.svg`、`naiwa-halftone.svg`、`naiwa-laugh-cutout.webp`、`tools/naiwa-bg/build.py`（旧静态版的产物和脚本）。用户原画 `naiwa-laugh-src.webp` 保留。

## 没验证到的

- 只在 Linux 无头 Chromium 里看过；macOS / Windows 的等宽字体不同，代码会横向缩放到 0.6em 保持比例，但实际观感没看过。Safari、Firefox 没测。
- 只看了「没有项目」的首页；有最近项目时货架和操作行的相对位置按代码不变，但没有截图核对。
- 1280×720 时剩余空间只有约 170px，奶蛙只有 86×155，字符很小，更像点阵纹理。
- 视频只拿到 480p（1080p 需要登录 B 站）；对 52 行的字符网格够用。
- 长时间运行的 CPU 占用没测。
