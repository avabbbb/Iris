# Hark 玻璃与动效 · 聊天（2026-12-04 → 12-05）

用户 2026-12-04 23:48：「要学就全学 Hark 那一套：毛玻璃、动效都学；你把原来自己的薄荷绿也去掉了，不是更不醒目了吗」。
范围：主聊天页 + 共用底层（`styles/agentChatQuiet.css`、工具卡）。画布 Agent 框（IrisAgentPanel 非 page 变体）之后由 TapNow 复刻的面板层负责，这一层不写画布框专属规则；面板层覆盖 `--chat-*` token 即可。

## 提交

| commit | 内容 |
| --- | --- |
| `76c160d6` | `styles/chatGlassMotion.css`：动效 token 一处、玻璃材质、薄荷回来；`data-streaming` / `data-just-done`；守卫 `tests/chatGlassMotion.test.ts` |
| `0ba92b00` | 去掉给画布框垫环境光的那条规则（交给面板层） |
| 本 commit | 本报告（对照板 + 动效对照视频 + 前后截图） |

## Before / After

![材质对照：Hark | Iris 之前 512a0a5a | Iris 之后](img/glass-board.webp)

1. **用户气泡**：Hark 靠透明度分层（同一深炭约 27%）。Iris 之前是中性灰、不醒目；之后是薄荷玻璃（薄荷 15% + 1px 薄荷内边 + 顶边高光），正文对比约 12:1。
2. **助手回复**：Hark 是 70% 深炭玻璃气泡；Iris 之前是无底纯文字；之后成玻璃气泡（白 4.5% + 顶边高光），宽度贴内容。
3. **composer**：Hark 是带亮边的玻璃；Iris 之后真模糊（28px + 饱和 160%，画在 `::after`，挂在里面的菜单仍能糊到后面），聚焦 = 薄荷 1px + 4px 淡环（不发光），发送薄荷。
4. **卡片**：Hark 靠顶边 1px 高光 + 下方软阴影浮起；Iris 之后结果 / 代码 / 表格 / 审批 / 提问卡同一种玻璃；正在跑的活卡真模糊 + 底部薄荷进度边，跑完原地收成收据。
5. **底**：Hark 的玻璃下面有渐变壁纸、滚动顶缘内容变糊；Iris 是纯黑，之后垫一层很暗的环境光（右上靛蓝、左下薄荷），线程顶缘遮罩淡出，最后的内容从 composer 玻璃下面经过。

动效对照（左 Hark 录屏、右 Iris 之后；10.2s，①发送 + 新内容出现 ②工具运行中 → 完成 ③展开 / 收起）：[img/motion-compare.mp4](img/motion-compare.mp4)

| 之后 · 线程 | 之后 · 活卡 + 审批卡 |
| --- | --- |
| ![](img/after-chat-1440.webp) | ![](img/after-live-card-1440.webp) |

之前的截图见 [2026-12-04-hark-quiet-chat](../2026-12-04-hark-quiet-chat/README.md)（`b51cf158`，与 `512a0a5a` 画面一致）。

## 从录屏学到的（hark2，3838×2366@60，约 2× 像素密度）

用「同一块玻璃压在两种背景上」的两组像素解出底色和不透明度（C = a·T + (1−a)·B，三通道结果一致）。

| 材质 | 底色 / 不透明度 | 模糊 | 边 / 高光 | 阴影 | Iris 的对应 |
| --- | --- | --- | --- | --- | --- |
| 助手气泡 | 深炭 rgb(26,26,27) × 0.70 | 平滑背景下量不出，推断 12–16px | 无描边 | 无 | `--chat-glass-assistant`（纯黑底上换成白 4.5%） |
| 用户气泡 | 同一深炭 × ≈0.27 | 同上 | 无 | 无 | `--chat-glass-user`（薄荷 15%） |
| composer | rgba(38,38,42,0.66) | 同上 | 1px 亮边约白 10% | 很轻 | `--chat-glass-composer` + `--chat-glass-blur-strong` |
| 结果卡 | 藏青深底约 0.75 | 约 16px | 顶边 1–2 原生 px 亮线（约白 6–8%） | 约 20px 柔和暗晕 | `--chat-glass-card` + `--chat-glass-highlight` + `--chat-glass-shadow` |
| 滚动顶缘 | 内容变暗变糊 | 约 4–6px，渐进 | — | — | 16px 遮罩淡出（长列表不叠实时模糊） |
| 遮罩 | 整体压暗 | 约 24–32px | — | — | 留给浮层的 `--chat-glass-blur-strong` |

| 动效 | 录屏时刻 | 时长（帧数） | 手感 | Iris token |
| --- | --- | --- | --- | --- |
| 看大图 | 4.3–4.75s | 15fps 6 帧 ≈ 400ms，背景先到（≈130ms） | 强减速 | `--chat-m-overlay` 400ms |
| 页面推入 | 83.2–83.8s | 前 200ms 走完大半，尾巴到 ≈600ms | expo 型 ease-out | `--chat-ease-out` |
| 卡片叠放展开 | 41–45s | ≈300ms | ease-out，逐张错开 | `--chat-m-morph` 320ms、`--chat-m-stagger` 40ms |
| 图片到位 | 75.17s | 60fps 1 帧 | 直接替换 | — |
| 新内容到底 | 75.35s | ≈300ms | 平滑减速 | — |

录屏里没有拍到：发送那一下、逐字流式、打字指示、工具卡运行 → 完成、composer 聚焦。Iris 这几项按录屏的动效语言来做（短、强减速、先透明度后位移、位移 ≤6px），属于推断。

## 实现（`styles/chatGlassMotion.css`）

- **token 一处**：`--chat-m-instant 120 / enter 240 / morph 320 / overlay 400 / stagger 40`，`--chat-ease-out`、`--chat-ease-exit`、`--chat-ease-in-out`，`--chat-rise 6px`、`--chat-scale-from .97`、`--chat-press-scale .92`。层里所有 `animation` / `transition` 只用 token（守卫逐条检查）。
- **减弱动效**：`--chat-rise 0`、`--chat-scale-from 1`、`--chat-press-scale 1`、`--chat-m-morph 0`、`--chat-m-stagger 0`、`--chat-m-enter 120ms`——关键帧只通过 token 位移 / 缩放，所以只剩透明度。
- **不透明退路**：不支持 `backdrop-filter` 时、`prefers-reduced-transparency: reduce` / `prefers-contrast: more` 时，玻璃 token 换成不透明色、模糊为 none、环境光关掉、边更亮。
- **动效**：消息进入（只最后三个孩子，打开旧会话不整页一起动）；流式——新段落淡入 + 末尾薄荷呼吸光标（`data-streaming`，`WorkflowAgentMessages`）；打字点当前一点亮薄荷；活卡 → 收据是同一个元素，填充 / 阴影 / 内边距过渡，细勾先亮薄荷再回墨色（`data-just-done`，`AgentToolSteps`）；展开 clip 落下、结果行错峰；发送就位 / 按下；浮层从锚点长出。
- **薄荷**（#3ad9c9）：用户气泡、composer 聚焦环、发送、活卡进度边 + 当前步空心圈、提问卡选中项、模型菜单选中项。没有回到旧的 45% 薄荷描边 + 外发光，没有竖线。

## 性能（实测）

1440×900 无头 Chromium（软件渲染，数值偏悲观，只看相对），主聊天 65 条消息，每帧滚 40px 共 150 帧，rAF 间隔：

| 模式 | p50 | p95 |
| --- | --- | --- |
| 关掉这一层（之前） | 16.7–16.8ms | 69–104ms |
| 这一层（之后） | 16.8–17.0ms | 88–121ms |
| 关掉所有动画 | 16.7ms | 21ms |
| 假如每个气泡都加 backdrop-filter | **134ms** | 254ms |

结论：之后与之前同一水平（p95 的尖峰来自本来就有的常驻动画，不是玻璃）；给每个气泡加实时模糊会掉到约 7fps，所以气泡只用半透明 + 高光，真模糊只给 composer、活卡（同屏最多一张）、审批 / 提问卡和浮层。

## 自查

- [x] 只有暗色；圆角矩形（圆只给点）；没有虚线、没有胶囊、没有 lime。
- [x] 用户气泡正文对比 ≈12:1（AA）；收据 / 活卡文字沿用原来的墨色。
- [x] 键盘：发送 `:focus-visible` 用薄荷焦点环；展开钮、收据仍是 button + `aria-expanded`。
- [x] 减弱动效只剩透明度；玻璃有不透明退路（守卫 `tests/chatGlassMotion.test.ts`）。
- [x] 每个 commit：`npx tsc --noEmit` = 0，相关 vitest 通过，guard:portability / guard:module-case / docs:check 通过。

## 未解决 / 缺口

- 收起没有动画（`hidden` 直接隐藏）；只做了展开。
- 流式淡入是按段落（块级），不是逐字。
- 375 / 768 / 1920 没有重拍，只看了 1440（布局只加了内边距与 −20px 叠压，流式宽度规则没动）。
- 线程顶缘用遮罩淡出，不是 Hark 那种实时模糊（长列表性能）。
- 画布 Agent 框会继续吃到共用层（气泡、composer、工具卡的玻璃与动效），之后由 TapNow 面板层覆盖。
- CI：`Deploy to GitHub Pages` 的单测在 `68818ffb`（首页 TapNow 货架）起因 `tests/themeAppleGlass.test.ts` 里 `styles/projectHome.css` 的胶囊圆角失败，不是这一层引起的。
