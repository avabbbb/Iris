# {画布手感 v2} TapNow 逐帧复刻 · 第二轮报告（2026-12-05）

```
// CANVAS FEEL ROOT · v2
const SOURCE = ["Tapnow.mp4 90.7s @30fps (V1)", "Tapnow2.mp4 144.2s @24fps (V2)"];  // 用户 2026-12-05 给的两段录屏
const BASE   = "abf5c5cd";   // 上一轮报告的「之后」= 这一轮的「之前」
const AFTER  = "96dd97db";   // 本轮最后一个画布 commit
mission = ["画布手感", "奶蛙 ↔ 画布", "多 Agent", "画布 Agent 面板", "收尾"];   // 首页由另一个 agent 负责
```

> 上一轮见 [2026-12-05-tapnow-canvas](../2026-12-05-tapnow-canvas/README.md)。上一轮之后用户的话是「差得远了」，所以这一轮推翻了「工具条保留 120ms 方向感」的取舍，改以「同帧可见」为准。
> **更新（2026-12-05，报告之后）**：按用户要求（「不用那个线吧」）去掉了奶蛙的连线——拖奶蛙不再画 tether 点线（拖拽、跟随、停、弹回不变），多 Agent 派活的身份色牵线也去掉，家人只是飞。下面 #5 / #7 的图与录屏仍是去线之前的样子。
> TapNow 的画面是对方产品，**不进仓库**：下面每张图只放 Iris 之前 / 之后，TapNow 一栏的数字写在 ▲ 图注里（逐帧数出来的）。三栏版（TapNow | Iris 之前 | Iris 之后）留在项目笔记。

## 一眼看完

| 指标 | 上一轮（`abf5c5cd`） | 本轮之后 | TapNow（帧数） |
| --- | --- | --- | --- |
| 选中 → 工具条 | 120ms，从 opacity 0 起步（看起来晚 1 帧） | **选中帧就半出，80ms 定格** | 第 1 帧半出，第 2 帧（≈66ms）定格 |
| 选中细框 / ⊕ 把手 | 40ms / 80ms | **0ms 瞬切**，把手离边 22px、中性灰 | 同帧出现，把手在节点外 ≈22px |
| 悬停 | 描边 + 把手 | **只有 1px 浅描边** | 只有描边 |
| 奶蛙 | 钉在节点角上 | **可拖，点线 tether，600ms 停 + 320ms 弹回** | 跟手，快拖落后 ≈1/10 秒 |
| 会话迷你卡 | 标题 + 最近一句 + ⤢ | **头像 · 标题 · ◉ 停止 · ⤢ + 最近一句** | 同（V1 78.85s） |
| 画布面板步骤行 | 结果句、失败标红 | **「完成了 N 个操作 · Ns」整行灰** | 「完成了 2 个操作 · 11s」 |

## {体验图景}

### / 画布手感 /

**定位 POSITION**：点下去那一帧就有反应；悬停只说「这里可以点」，不抢戏。

#### #1 悬停 · 把手 · 选中 · 工具条

![悬停 / 选中 / 逐帧 0–100ms，Iris 之前 / 之后](img/board-01-hover-select.webp)

▲ 1 TapNow（V1 80.50 / 80.83s）：悬停 1 帧（≈33ms）出 1px 浅灰描边，⊕ 把手不出；单击后第 1 帧工具条半出（横向 ≈90%），第 2 帧（≈66ms）定格，把手与「提示词」角标同帧出现。2 Iris 之前：悬停描边过渡、悬停就出把手；工具条从 opacity 0 起步，第一帧看不见。3 Iris 之后（第 3 轮，`a7b61956`）：悬停只有 1px 浅描边；选中细框与 ⊕ 把手 0ms 瞬切，把手静止离边 22px、中性灰（悬停转薄荷）；工具条选中帧就半出（opacity .5 + 横向 .94 起步），80ms 定格。

**核心表现**：rAF 实测工具条在选中那一帧已经挂载，「晚 1 帧」不是挂载时机，而是从 opacity 0 起步——第一帧画出来是透明的。改成 `@keyframes craft-toolbar-rise { from { opacity: .5; transform: scaleX(.94) } }`、80ms。把手只在选中、或指针进到节点边上的吸附区时出现，所以**不选中也能从边上拉线**（这一点有意不照抄 TapNow）。缩放角与尺寸字静止不画。

#### #2 框选 → 编组框

![框选松手后的编组框，Iris 之前 / 之后](img/board-02-group-box.webp)

▲ 1 TapNow：松手同帧出编组框（浅色虚线 + 四角点）与共享工具条。2 Iris 之前：200ms 淡入、1px 虚线。3 Iris 之后（第 3 轮：虚线 → 实线 → 实线发丝 + 同帧出工具条）：实线发丝、四角点，框与工具条同帧，多选工具条抬 12px 不压框线。有意与 TapNow 不同：Iris 规则「静止不用虚线」。

#### #3 F / 回到节点

![按 F 后的落点，Iris 之前 / 之后](img/board-03-fit.webp)

▲ 1 TapNow：约 400ms 平移缩放，落点避开左右面板。2 Iris 之前：`fitView` 按整块画布算。3 Iris 之后（第 2 轮）：F / 回到节点 / 小地图重置与 `focusBounds` 共用 `canvasFit`。默认布局下画布本来就在两块面板之间，截图看不出差别；差别只在面板「停靠盖在画布上」时出现（单测覆盖）。

#### #4 同一时刻只有一个浮层

![双击空白：之前三层叠，之后只剩菜单](img/board-04-menu.webp)

▲ 1 TapNow：拖线 / 双击松手同帧弹「添加」菜单，画面上只有这一个浮层。2 Iris 之前：菜单压在「从一个节点开始」卡和奶蛙引导气泡上。3 Iris 之后（第 2 轮）：菜单打开期间两者 80ms 淡出（`data-floating-menu`），关菜单再回来。

### / 奶蛙 ↔ 画布 /

**定位 POSITION**：画布上的 Agent 是能摸到的东西：拖得动，悬停就知道它在干什么、能当场叫停。

#### #5 拖动奶蛙 + tether

![拖动中 / 松手停住 / 弹回原位，Iris 之后](img/board-05-drag-tether.webp)

▲ 1 TapNow（V1 76.4 / 77.2 / 78.6 / 79.4s）：小人跟手，快拖时落后指针 ≈1/10 秒；身后一根浅色点线连回原位；松手先停一下再收回。2 Iris 之前：奶蛙只能看，不能拖。3 Iris 之后（第 3 轮，`3feb70d3`）：拖过 4px 才离开节点，≈90ms 跟随；拖拽态才用点线 tether（带暗色衬底，浅色图上也看得见）；松手停 600ms，再 320ms 弹簧回位、线跟着收；拖过不会误触打开会话。减弱动效：1:1 跟手、瞬移回位。

录屏：[docs/media/2026-12-05-canvas-v2-drag-tether.mp4](../../media/2026-12-05-canvas-v2-drag-tether.mp4)

> 之后按用户要求（2026-12-05「不用那个线吧」）去掉了 tether：现在拖奶蛙不画线，拖拽、跟随、停、弹回不变。

#### #6 悬停奶蛙 → 会话迷你卡

![悬停奶蛙出迷你卡，Iris 之前 / 之后](img/board-06-session-card.webp)

▲ 1 TapNow（V1 78.85s）：两行——小人头像 · 会话标题 · 停止 · 放大；第二行最近一句。1 帧出、1–2 帧收。2 Iris 之前（v1）：只有标题 + 最近一句 + ⤢，没有头像和停止。3 Iris 之后（第 2 轮，`3feb70d3`）：像素头像 · 标题（身份色淡）· ◉ 停止（只在还在跑时，调 `stopCanvasAgentRun`）· ⤢ + 最近一句（14px 白），80ms 出 / 60ms 收；键盘 Tab 到奶蛙同样出卡。

### / 多 Agent /

**定位 POSITION**：一眼看出谁在领队、谁去了哪个节点、什么时候回来。

#### #7 多 Agent 派活

![派活全过程，Iris 之前 / 之后](img/board-07-multi-agent.webp)

▲ 1 TapNow：录屏里**没有多 Agent 帧**，这段动画是我们按它单个小人的动作语言（飞去节点、蹲在卡角、迷你卡在上，V1 80–88s）自己设计的。2 Iris 之前（v2 第 1 轮）：领队与家人同时出现，飞行点线与牵线叠在一起，太乱。3 Iris 之后（第 4 轮，`3feb70d3`）：戴王冠的领队想一下 → 家人从脚边生出（160ms，scale .6→1）→ 白色点线交接 → 牵着身份色 1.25px 实线飞到各自节点（520ms 弹簧，线头钉在身上）→ 并行 → `recallNaiwaFamily` 飞回、缩回离场（120ms）；牵着时不出字、不画飞行点线。

录屏：[docs/media/2026-12-05-canvas-v2-multi-agent.mp4](../../media/2026-12-05-canvas-v2-multi-agent.mp4)

### / 画布 Agent 面板 /

**定位 POSITION**：面板退到画布后面——灰字记账，只有要你拿主意的地方才有分量。主聊天页保持 Hark 风格，不受影响。

#### #8 问答卡 · 步骤行 · 用户气泡

![步骤行与用户气泡、问答卡，Iris 之前 / 之后](img/board-08-panel.webp)

▲ 1 TapNow（V2 0:20 / 1:16）：步骤行「完成了 2 个操作 · 11s」整行 12px 灰；用户消息中性灰底无边；问答卡无卡头，选项 = 加粗方案 + 灰色说明，「跳过」纯文字 + 小号主按钮。2 Iris 之前：步骤收据写结果句、失败标红；用户气泡带薄荷顶边高光；问答卡有图标卡头、字母键方块、薄荷选中框。3 Iris 之后（第 4 轮）：问答卡与灰色步骤行（`a9f1c177`，字母键不画但键盘仍可选，选中 = 6% 白底 + 薄荷字）；用户气泡无边（`8c7db97a`）；「完成了 4 个操作（1 个失败） · 6s」（`02b7f7b3`，`AgentStepsVariantContext` 只由画布抽屉提供）。截图用 mock LLM 的 `ask` 计划，不调用真模型。

### / 收尾 /

#### #9 模型按钮 · 比例按钮 · 「提示词库」按钮

![视频节点 / 图片节点提示词条，Iris 之前 / 之后](img/board-09-leftovers.webp)

▲ 1 TapNow（V1 80.4–81.5s）：节点条上的文字不截断，提示词条外没有浮着的按钮。2 Iris 之前：模型按钮被挤成「选择…」，比例按钮截成「16:9 · 7…」，镜头 / 草稿图标被裁；📖 按钮浮在提示词条上沿外 30px，压在展开的备选叠卡上。3 Iris 之后（第 2 轮）：未选模型写「视频模型」、最窄 6.5rem，📖 挪进提示词条工具行（`3c3d1a6d`）；参数按钮只放短标签「16:9 · 5s」且不收缩（`cbb0a98a`）；视频节点提示词条最窄 560px——实测这一行要 363px（`96dd97db`）。

## {研发基建}

| commit | 改动 | 主要文件 | 守卫 |
| --- | --- | --- | --- |
| `a7b61956` | 手感 v2：工具条半出 80ms、悬停只描边、把手 0ms / 离边 22px、编组框同帧 | `styles/workflow.css`、`InfiniteWorkflow.tsx` | `tests/tapnowCanvasMotion.test.ts`、`tests/canvasCraft.test.ts` |
| `3feb70d3` | 奶蛙拖动 + tether、迷你卡两行、多 Agent 派活 | `components/brand/naiwaFamilyDispatch.ts`、`NaiwaPresenceLayer.tsx`、`stores/useNaiwaPresenceStore.ts` | `tests/naiwaPresencePeek.test.tsx`、`tests/naiwaFamilyDispatch.test.tsx` |
| `3c3d1a6d` | 模型按钮不再「选择…」、📖 进工具行 | `components/PromptBar.tsx`、`styles/workflow.css` | `tests/tapnowCanvasMotion.test.ts` |
| `a9f1c177` | 面板问答卡、灰色步骤行、mock LLM `ask` | `components/agent/AgentAskCard.tsx`、`styles/canvasAgentPanelTapnow.css`、`scripts/e2e-cli-link-mock-llm.mjs` | `tests/canvasAgentPanelTapnow.test.ts` |
| `8c7db97a` | 面板用户气泡去边 | `styles/canvasAgentPanelTapnow.css` | 同上 |
| `cbb0a98a` · `96dd97db` | 比例按钮短标签不收缩；视频提示词条最窄 560px | `services/promptBarPolicy.ts`（`paramChipLabel`）、`components/PromptBar.tsx`、`InfiniteWorkflow.tsx` | `tests/tapnowCanvasMotion.test.ts` |
| `02b7f7b3` | 「完成了 N 个操作 · Ns」 | `components/agent/agentStepsVariant.ts`、`IrisAgentPanel.tsx` | `tests/agentStepsCanvasVariant.test.tsx` |

迭代轮数（每轮 = 改 → 录 → 逐帧对照）：悬停 / 把手 / 选中 / 工具条 3，编组框 3，F 2，菜单 2，拖动 + tether 3，会话卡 2，多 Agent 4，面板 4，收尾 2。

## 未完成

- **多 Agent 没有 TapNow 参考**：录屏里没有多个小人同屏的帧，#7 的派活动画是我们自己的设计，不是复刻；节奏数值（160 / 520 / 120ms）没有对方数据可对。
- **会话迷你卡只迭代了 2 轮**：布局已对上 V1 78.85s，但 TapNow 是 1 帧出、1–2 帧收，我们是 80 / 60ms，没有再逐帧收紧。
- **F / 回到节点、单浮层菜单各只 2 轮**：F 在默认布局下看不出差别，只有单测覆盖；菜单只处理了「引导卡 / 奶蛙气泡让开」，其他浮层（如小地图悬停卡）没有逐个核对。
- **首页不在本报告范围**：首页由另一个 agent 负责，见 [2026-12-05-home-tapnow-1to1](../2026-12-05-home-tapnow-1to1/README.md)。
- 有意不同（不算缺口）：编组框不用虚线；把手在边上吸附区也会出现（保住不选中也能拉线）。
