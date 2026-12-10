# 提示词条模型按钮：宽度跟随模型名（2026-12-10）

> 一句话：节点提示词条底部那一行，模型名短（比如 **GPT**）时，按钮后面会空出约 30px，「文生图 · 1:1 · 1K」被推开、和长名字时对不齐。现在按钮多宽由模型名决定，后面各项一律紧跟、间距一样。
> 用户原话：「自动判断这些模型还是挺不错的，但 UI 不够响应式布局」。
> 只改提示词条底部这一行的模型按钮；节点工具条、选中态没动（归另一个 Agent）。

## 先用大白话说清楚

原来像给模型名订了一个「最少 104px 的座位」（`min-w-[6.5rem]`）。名字长，坐满正好；名字短（GPT 只要 75px），座位右边就空着 29px，后面的「文生图」只能坐到空座位之后，于是看起来错位。

现在不订座位了：**名字多长，按钮就多宽**；太长的名字最多 150px，超出部分显示成「…」，鼠标悬停看全名（`title`）。后面的「文生图」「1:1 · 1K」永远在按钮右边 4px（这一行统一的 `gap-1`）。

## 问题出处（main `49452e8` 上的行号）

| 位置 | 内容 |
| --- | --- |
| `components/PromptBar.tsx:1695` | 外层 `<div className="relative min-w-[6.5rem] shrink-[2]">`：**104px 最小宽度就是错位来源** |
| `components/PromptBar.tsx:1696` | 按钮 `triggerClass + ' min-w-0 max-w-full'`（`triggerClass` 定义在 `:441`，本身就是 `inline-flex items-center gap-1.5`） |
| `components/PromptBar.tsx:1698` | 模型名 span `min-w-0 max-w-[150px] truncate` |
| `components/PromptBar.tsx:1674` | 这一行的容器 `flex flex-nowrap items-center gap-1 overflow-hidden` |
| `tests/tapnowCanvasMotion.test.ts:89-93` | 旧测试把 `min-w-[6.5rem]` 锁死 |

节点下方的提示词条是 `components/workflow/WorkflowNodePromptBar.tsx` 套的 `PromptBar`（`compactMode`），所以只改 `PromptBar.tsx` 这一处；CSS 文件里没有相关的 min-width（已 grep `styles/`）。

## 改了什么（本分支上的行号）

| # | 改动 | 位置 |
| --- | --- | --- |
| 1 | 外层改成 `prompt-model-trigger relative inline-flex min-w-0 shrink`：去掉 `min-w-[6.5rem]` / `shrink-[2]`，没有任何固定宽度 | `components/PromptBar.tsx:1698` |
| 2 | 注释说明原因、用户原话、为什么占位文字不截断 | `components/PromptBar.tsx:1694-1697` |
| 3 | 模型名 span：保留 `max-w-[150px] truncate`（长名省略号）；**选了模型时** `min-w-0`（行太窄时可截断），**没选模型的占位「图片模型 / 视频模型」** `shrink-0`（永远不被挤成「选择…」，保住 TapNow 对照 #16 的原意） | `components/PromptBar.tsx:1701` |
| — | 按钮 `title={policy.modelLabelForMode() …}` 原本就有，显示全名（如 `GPT Image 2`、`gemini-2.5-flash-image-preview`），未改 | `components/PromptBar.tsx:1699` |
| 4 | 改旧测试：不再要求 `min-w-[6.5rem]`，改为断言占位文字 `shrink-0`、且 `min-w-[6.5rem] shrink-[2]` 不再出现 | `tests/tapnowCanvasMotion.test.ts:89-96` |
| 5 | 新增守卫测试：外层必须 `inline-flex min-w-0`，外层和按钮都不许出现 `w-[..]` / `w-24` / `min-w-[..]` / `basis-*` / 内联 width；长名必须是 `max-w-[Npx] truncate`；按钮必须带 `title` | `tests/promptBarModelWidth.test.ts`（新文件） |

**为什么改旧测试**：旧测试 `the model button is never squeezed to 「选择…」` 断言字面量 `min-w-[6.5rem]`，而这个最小宽度正是本次 bug 的原因。它想保护的东西（未选模型时占位字不被截成「选择…」）现在由占位 span 的 `shrink-0` 保证，测试改成断言这一点。守卫测试验证过：把 `min-w-[6.5rem]` 塞回外层，新测试 2 条失败。

## 前后对比（真实 UI，1440×900，Playwright）

### 1. 四种长度的模型名

![四种长度](cmp-model-lengths.png)

| 模型（下拉里选的） | 按钮显示 | before：占位 / 内容 / 到「文生图」 | after：占位 / 内容 / 到「文生图」 |
| --- | --- | --- | --- |
| 短 GPT Image 2 | `GPT` | 104 / 75 / **33px** | 75 / 75 / **4px** |
| 中 Gemini Flash Image | `G Flash` | 104 / 96 / **12px** | 96 / 96 / **4px** |
| 长 Gemini Flash Lite Image | `G Flash Lite` | 123 / 123 / 4px | 123 / 123 / 4px |
| 最长 gemini-2.5-flash-image-preview | `gemini-2.5-flas…`（title 全名） | 154 / 154 / 4px | 154 / 154 / 4px |

### 2. 画布缩放（Ctrl+滚轮缩小 / 放大后重新选中节点）

![缩放](cmp-zoom.png)

缩小时提示词条行宽 405→319px，放大时 405px；after 下 GPT 与最长名到「文生图」都是 4px（before GPT 为 33px）。

### 3. 拖拽节点改宽度 + 窄视口

![节点宽度与窄视口](cmp-resize-narrow.png)

节点拖到 200px / 600px、视口缩到 960×900：after 全部 4px，before GPT 全部 33px。

另测：没有 Key 时（占位「图片模型」），after 文字宽 44px = scrollWidth 44px，没有被截断，后面「1:1 · 1K」也是 4px。

## 怎么切出不同模型名的（只走正常 UI）

- 没有真实 Key。起了一个本机假的 OpenAI 兼容端点 `http://127.0.0.1:37641/v1`，只回 `/v1/models` 列表（`gpt-image-2`、`gemini-3.1-flash-image-preview`、`gemini-3.1-flash-lite-image`、`gemini-2.5-flash-image-preview` 等），生成请求一律返回 400，**没有任何真实或付费调用**。
- 在 Iris 里点「添加 API Key → + 添加 AI 服务」，填这个地址和一个假 key，点「验证并保存」；之后在提示词条的模型下拉里点选模型。**没有往页面注入脚本改模型名**。
- 下拉里能选的只有「GPT Image 2 / Gemini Flash Image / Gemini Flash Lite Image / gemini-2.5-flash-image-preview（我的模型）」；Seedream 系列显示「去配置」（需要火山 / RunningHub 映射），所以没切到 Seedream。

## 测试

- `npx tsc --noEmit`：0 错误。
- vitest 相关 12 个文件（`promptBarModelWidth` `tapnowCanvasMotion` `promptBarPlacement` `promptBarPolish` `promptBarSetup` `promptBarStateFlow` `promptBarUpload` `workflowPromptBarAspectRatio` `nodeOverlayChips` `uiLocaleFoundation` `workflowNodeOverlays` `referenceRegionPopover`）：12 文件 / 89 条全过。
- `npm run docs:check`：OK。
- CI：见分支上的 workflow_dispatch 结果。

## 没验证到 / 局限

- **长名被行宽挤到截断**没在真实 UI 里出现：节点提示词条最窄也有 ~319px 行宽，最长的短名（产品层已截到 16 字 `gemini-2.5-flas…`，104px）放得下。视口缩到 600px 也一样（行宽 335px）。所以「行太窄时只有模型按钮收缩、其他项不被挤出」这条是按 CSS 推理（外层 `min-w-0 shrink`，其余项 `shrink-0`），没有截图证据。
- `max-w-[150px]` 的上限同理没被真实名字触发（产品层 `shortLabel` 已把名字截到 16 字）。
- 没切到 Seedream 系列名字（需要真实映射）；视频节点、首页大提示词条（同一个组件）没截图，只验证了图片节点。
- Windows / macOS 字体下的像素宽度没测，只在 Linux Chromium + Noto CJK 下测。
