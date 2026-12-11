# 合并三个小修：节点颜色圆点 · 提示词条模型按钮宽度 · 首页奶蛙点阵（2026-12-11）

> 一句话：用户 2026-12-11 09:04 回复「可以」，把三个各自 CI 全绿的分支合进 main；首页奶蛙按用户要求先「调亮一档、整只往上挪」再合。
> 三个分支都从 main `49452e8b` 拉出，合并时 main 仍是 `49452e8b`，三个分支改的文件互不重叠，没有冲突。

## 合了什么

| 分支 | 提交 | 改了什么 | 原报告 |
|---|---|---|---|
| `fix/node-tag-dot` | `83668229` | 节点颜色标签：去掉卡片顶上的 inset 彩边，改成标题图标前的 6px 原色圆点（图层栏同样） | [2026-12-10-node-tag-dot](../2026-12-10-node-tag-dot/README.md) |
| `fix/promptbar-model-width` | `10c5f7aa` | `components/PromptBar.tsx` 模型按钮外层去掉 `min-w-[6.5rem]`，按钮宽度跟着模型名走 | [2026-12-10-promptbar-model-width](../2026-12-10-promptbar-model-width/README.md) |
| `fix/home-naiwa-ascii` | `e590a372` | 首页背景换成大笑奶蛙的 ASCII 点阵 SVG（`HomeNaiwaBackdrop.tsx`，变体 a），删掉 `HomeDotGround.tsx` | [2026-12-10-home-naiwa-ascii](../2026-12-10-home-naiwa-ascii/README.md) |

## 奶蛙：调亮一档、整只上移（只改 `styles/projectHome.css` 的 `.iris-home__naiwa`）

用大白话：原来奶蛙只从按钮行下面探出头顶，脸和嘴在 1440×900 首屏里几乎看不到。现在整只往上提到标题下面、夹在左右两个按钮之间，稍微放大，脸和张大的嘴完整落在首屏里，到肚子、手那里才开始淡出；亮度提了一档。

| 属性 | 合并前（分支原样） | 现在 |
|---|---|---|
| `opacity`（变体 a） | `0.22` | `0.32` |
| `top` | `calc(50% + 184px)` | `calc(50% + 140px)`（上移 44px） |
| `height` | `clamp(300px, 56cqh, 540px)` | `clamp(340px, 68cqh, 640px)` |
| `mask-image` 不透明段 / 透明点 | `#000 24%` → `transparent 60%` | `#000 34%` → `transparent 58%` |
| 变体 b `halftone` 的 `opacity` | `0.18` | 未改（不是默认变体） |

1440×900 实测（首页 → 点「示例」格）：

| | 合并前 | 现在 |
|---|---|---|
| 奶蛙图框 x / y / 宽 / 高 | 642 / 629 / 420 / 504 | 597 / 585 / 510 / 612 |
| 标题 `把奶蛙做成极简黑白 logo` 底边 | 567 | 567（奶蛙头顶在它下面 18px） |
| 左按钮「从空白画布开始」/ 右侧「+」「打开示例」 | x 480–590 / 1105–1232，y 589–623 | 不变；这一高度奶蛙只有头顶（约 x 668–790），不和按钮重叠 |

另外看了 1280×720（图框 568/524/408/490，标题底边 506）和 1920×1080（图框 825/683/533/640，标题底边 666）：都在标题下方，没压到按钮。

测试同步：`tests/homeNaiwaBackdrop.test.tsx` 里「背景要安静」的上限从 `opacity ≤ 0.3` 放宽到 `≤ 0.35`（其余断言不变：不接指针、z-index −2、无动画、只深色）。

![main / 分支原样 / 现在](cmp-home-3way.jpg)

*1440×900 首页局部（1:1）。左：main `49452e8b`（旧透视点阵地面 + 暖白聚光）；中：`fix/home-naiwa-ascii` 原样（0.22，只露头顶）；右：合并后（0.32，上移放大，脸和嘴在首屏内）。*

![首页整屏 before / after](cmp-home.jpg)

*整屏缩到 960×600。作品卡片、标题、「打开示例」仍是最亮的。*

![首页局部 before / after](cmp-home-crop.jpg)

## 另外两个改动在合并后的样子

![节点圆点](cmp-canvas-tagdot.jpg)

*新手示例画布（首页 → 示例格 → 打开示例），右键节点 →「颜色标签」→「琥珀黄」。before：标题前没有点（顶边彩弧）；after：标题图标前 6px 琥珀圆点 `rgb(245, 185, 28)`，图层栏同色同点。*

![提示词条 GPT](cmp-promptbar-gpt.jpg)

*同一节点选中后的提示词条，模型选 GPT Image 2（通过正常设置流程接一个本地 Mock 中转，只为让模型列表出现）。before：按钮 75px、外层占位 104px，后面「文生图」被推开；after：外层 = 按钮 = 75px，「文生图」紧跟。*

## 检查

- `npx tsc --noEmit`：0 错误。
- vitest（和 tsc 分开跑）：
  - 第一批 6 个文件 / 45 条全过：`nodeColorTagDot` `promptBarModelWidth` `tapnowCanvasMotion` `homeNaiwaBackdrop` `homeEntrance` `tapnowFeatures`。
  - 第二批 24 个文件 / 196 条全过：三份原报告列出的相关测试（`workflowCanvasUx` `tapnowCanvasParity` `workflowNodeOverlays` `promptBarPlacement` `promptBarPolish` `promptBarSetup` `promptBarStateFlow` `promptBarUpload` `workflowPromptBarAspectRatio` `nodeOverlayChips` `uiLocaleFoundation` `referenceRegionPopover` `homeHeroBackdrop` `projectHome` `themeDarkOnly` `themeZzzDark` `homeInfoCards` `naiwaAgentSystem` `homeFlyingMenu` `homeFolderCards` `homeDropFolder` `sampleLogoTutorial` `visualCraft` `canvasLogoMenu`）。
- 截图：Playwright 1440×900，只走正常 UI；before 用 main `49452e8b`，after 用合并后的代码，两边步骤相同。
- CI / Pages：见推送后 main 上的 run。

## 没验证到 / 局限

- **脸认不认得出**受点阵分辨率限制（72×48 字符）：闭着的眼睛和张开的嘴是一片较稀的 `:.` 区域，靠轮廓和明暗认，不是线稿那种清楚；没有改 SVG 本身。
- 没有在真机浏览器、Safari / Firefox 里看；只在 Chromium（Playwright）里看了 1440×900、1280×720、1920×1080。
- 更窄的视口（比如 1024 宽）没截图，按 CSS 推断头顶仍在两个按钮之间。
