# 首页背景：透视点阵地面 → 奶蛙点阵（2026-12-10）

> 分支 `fix/home-naiwa-ascii`，基于 main `49452e8b`。只换首页背景层；版面、文案、按钮、货架、像素地平线都没动。
> 画布里的底部工具栏、缩放、小地图、左侧工具栏没有碰。

## 一句话

首页货架下面那片「透视点阵地面 + 暖白聚光」，换成用户给的奶蛙捧腹大笑原画做成的点阵：
奶蛙从操作行下面探出上半身，低亮度奶黄，往下淡出；作品、标题、输入区仍然是最亮的。

## 对比

![before | a | b](cmp-home.jpg)

*1440×900，正常 UI 首页（新访客 → 点「示例」格，和用户截图同一画面）。左：before；中：a ASCII 字符（推荐，已设为默认）；右：b 圆点半调。*

![局部放大 @2x](cmp-zoom-2x.jpg)

*同一区域 @2x（deviceScaleFactor 2）裁 460×260：a 的字符 `@#%*+=-:.` 在 2x 下每个都清楚，不糊；b 是六角排列的圆点。*

## 换掉的是哪里（main `49452e8b` 的出处）

| 东西 | 位置 |
|---|---|
| 透视点阵地面（canvas，每次窗口变化重画） | `components/home/HomeDotGround.tsx:1-56`，挂在 `components/home/ProjectHome.tsx:41`（import）、`:789`（`<HomeDotGround />`，在 `.iris-home__shelf` 里） |
| 地面的定位 / 淡出 | `styles/projectHome.css:1247-1258`（`.iris-home__ground`） |
| 暖白聚光（贴着货架的光带 + 薄雾） | `styles/projectHome.css:1233-1246`（`.iris-home__shelf::before`） |

没动：`components/home/HomePixelHorizon.tsx`（舞台最底部那条很暗的抖动像素地平线，`ProjectHome.tsx:754`），它不是地面也不是聚光，且有自己的测试；如果也想去掉，另说一声。

## 怎么做的

1. **素材**：用户提供的原画入库为 `public/assets/naiwa/naiwa-laugh-src.webp`（不重画、不 AI 生成、没用 TapNow 素材）。
2. **抠白底**：`tools/naiwa-bg/build.py`。原画背景是近白 / 灰的无彩色，奶蛙是饱和黄 + 奶白肚皮 + 灰手；
   从四条边洪水填充「低彩度」像素 = 背景，补洞、去碎块、腐蚀 3px 去白边。结果 `public/assets/naiwa/naiwa-laugh-cutout.webp`（只做核对，页面不加载）。
3. **点阵**：同一个脚本把抠好的奶蛙按格子取亮度（减一点彩度，让肚皮 / 身体 / 手分得开），在奶蛙内部做直方图均衡，再映射成：
   - **a** `public/assets/naiwa/naiwa-ascii.svg`：72×48 格，`' .:-=+*#%@'` 等宽字符，每行 `<text textLength>` 锁宽度（各平台等宽字体不同也不会歪）。
   - **b** `public/assets/naiwa/naiwa-halftone.svg`：63×76 六角网点，直径 0.5–4.8px 分 0.5 一档，每档一条 `path`（`M x y h0` + 圆头描边 = 圆点）。
   颜色统一奶黄 `rgb(236,226,210)`（和旧地面同一个暖白），亮度在 CSS 里再压。
4. **上页面**：`components/home/HomeNaiwaBackdrop.tsx` 就是一个 `<img aria-hidden alt="">`，替换 `<HomeDotGround />` 的同一位置。
   `styles/projectHome.css` 的 `.iris-home__naiwa`：居中，顶在货架下方 184px（= 操作行下面，不压标题和输入），
   高 `clamp(300px, 56cqh, 540px)`，不透明度 a 0.22 / b 0.18，`mask-image` 往下淡出；不接指针、无动画。只有深色，不写 `data-theme=light`。

选了**预渲染静态 SVG**，没用 canvas：零运行时计算；没有动效，所以 `prefers-reduced-motion` 天然满足。

## 推荐：a（ASCII 字符）

- 就是用户要的「ASCII 点阵」，字符在 1x / 2x 下都清楚，靠近看有「代码感」，远看是奶蛙的头和张大的嘴。
- 最轻：6.7 KB（gzip 1.3 KB），b 是 34 KB（gzip 9.3 KB）。
- b 的轮廓更「实」，远看奶蛙的圆头更好认，但整团网点更重，抢眼程度比 a 高一点，所以把它的不透明度压到 0.18。想换 b：把 `HomeNaiwaBackdrop.tsx` 里 `HOME_NAIWA_VARIANT` 改成 `'halftone'`（资源已入库）。

## 性能

| | before | a（默认） | b |
|---|---|---|---|
| 首屏多出的资源 | 0（canvas 现画） | `naiwa-ascii.svg` 6,728 B（gzip 1,349 B） | `naiwa-halftone.svg` 34,268 B（gzip 9,256 B） |
| 运行时计算 | 挂载 + 每次窗口变化在 canvas 里逐点 `fillRect` 重画整片地面 | 无（浏览器解码一张 SVG） | 无 |
| 动画 | 无 | 无 | 无 |

（抠图和原画两个 webp 只入库，页面不请求。）

## 测试

- `npx tsc --noEmit -p tsconfig.json`：通过。
- vitest（14 个文件 / 115 个用例全过）：新增 `tests/homeNaiwaBackdrop.test.tsx`（渲染出一张装饰图、在货架里、没有旧地面 canvas；默认 ASCII；两份资源都在且够小；`HomeDotGround.tsx` 已删、`.iris-home__shelf::before` 聚光已删、`.iris-home__naiwa` 静态低亮、不写浅色模式），
  以及 homeEntrance / homeHeroBackdrop / projectHome / themeDarkOnly / themeZzzDark / homeInfoCards / naiwaAgentSystem / homeFlyingMenu / homeFolderCards / homeDropFolder / sampleLogoTutorial / visualCraft / canvasLogoMenu。
- 没有锁旧地面的测试（`HomeDotGround`、`groundRowY`、`.iris-home__ground`、`shelf::before` 在 tests/ 里都没出现），所以没有删改断言；
  只改了 `tests/homeEntrance.test.tsx` 第 2、41 行的注释：「首页没有奶蛙」→「首页没有奶蛙角色（背景奶蛙点阵是静态图）」，断言本身（没有 `.naiwa / .naiq / naiwa-presence` 元素）不变、仍然成立。

## 没验证到的

- 只在 Linux Chromium（DejaVu Sans Mono）截了图；macOS（SF Mono / Menlo）、Windows（Consolas）的字形会略有不同，`textLength` 保证行宽一致，但字符粗细没实看。
- 只截了 1440×900；更矮 / 更宽的窗口、窄屏（≤560px）布局下奶蛙的位置没逐个截图核对。
- 选中「有作品的项目」时首页背后还有一层模糊的小地图背景（`.iris-home__backdrop`），奶蛙叠在它上面的观感没截图（新访客没有项目）。
- Tauri 桌面版没跑。
