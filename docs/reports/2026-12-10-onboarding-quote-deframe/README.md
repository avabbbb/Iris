# 新手引导卡：去掉「框套框」引用样式（2026-12-10）

> 一句话：示例「用奶蛙做一个 LOGO」走到 **第 3 步 · 奶蛙在出图（示例）** 时，卡片里那句「把奶蛙做成极简黑白 logo」原来被包在一个小框里（深色底 + 左边一条青色竖线 + 两侧「」看着像竖杠）。用户说「不要有这种样式」。现在它就是卡片里的普通一行字。
> 只改了这一处样式。底部工具栏、缩放、小地图、左侧工具栏、画布节点都没动。

## 先用大白话说清楚

引导卡像一张便利贴。便利贴上本来写两行字：标题、说明。
以前第三行那句「要跟 Agent 说的话」，被单独装进了一个**小盒子**里——盒子有底色、左边贴了一条青色胶带、字两边还夹着两个括号。
便利贴里再套一个盒子，看着乱，也像一个能点的输入框（其实点不了）。

现在把小盒子拿掉了：

- 没有底色、没有边框、没有左边的青色竖线；
- 两边的「」也去掉了（小字号下它们看着像竖杠 / 光标），换成普通的弯引号 “ ”；
- 字号和说明一样（11.5px），颜色比说明亮一档（`--isl-ink`，说明是 `--isl-ink-soft`），读起来就是「说明的下一行，重点那句」。

第 2 步「问 Agent」、第 2 步「奶蛙在做」、第 3 步「奶蛙在出图」三张卡用的是**同一个组件同一个样式**（`nf-guide-bubble__quote`），所以改一处三张卡一起变，不用分别改。

## 前后对比

![改前 / 改后](cmp.png)

上排是卡片放大，下排是整屏（1440×900）。两张都是 Playwright 在新手示例画布里正常点「下一步 → 发送 → 确认」走到第 3 步截的，没有注入脚本。

## 改了什么（文件:行）

| # | 改动 | 位置 |
| --- | --- | --- |
| 1 | 引用样式改成普通一行字：`padding:0; border:0; background:none; box-shadow:none;` 字号 11.5px、颜色 `--isl-ink`；`margin-top:-4px` 让它贴着说明 | `styles/naiwaSprite.css:539-551` |
| 2 | 去掉两侧 `「」` 两个 span，改成 `“…”` 纯文字 | `components/workflow/NaiFamilyHudOverlay.tsx:181-183` |
| 3 | 新增守卫测试：引用是纯文字、没有子元素、没有「」；CSS 里没有底色 / 阴影竖线 / 圆角 / 薄荷色 | `tests/sampleLogoTutorial.test.tsx:283-297` |

## 检查

- `npx tsc --noEmit -p .`：通过。
- `npx vitest run tests/sampleLogoTutorial.test.tsx tests/tapnowCanvasMotion.test.ts tests/sampleTutorialTranscript.test.ts tests/workflowSampleStart.test.tsx tests/naiwaPresencePeek.test.tsx`：全部通过（新增 1 条，共 37 条）。
- 截图用端口 37600，截完已关闭。

## 没做 / 待定

- 引号用的是 “ ”。如果连引号也不想要（只要光秃秃一行字），删掉 `NaiFamilyHudOverlay.tsx:182` 两边的引号即可，测试同步改一下。
