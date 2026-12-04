# {画布手感} TapNow 逐帧复刻 · 阶段报告（2026-12-05）

```
// CANVAS FEEL ROOT
const SOURCE = ["Tapnow.mp4 90.7s @30fps", "Tapnow2.mp4 144.2s @24fps"];  // 用户 2026-12-05 00:12 给的两段录屏
const BASE   = "68818ffb";   // Iris Before
const AFTER  = "abf5c5cd";   // Iris After（本报告截图）
mission = ["画布手感", "Agent ↔ 画布", "多 Agent", "画布 Agent 面板"];   // 首页由另一个 agent 负责
```

> 用户原话：「看看我们要如何复刻他做得好的部分、好的处理」「逐帧检查对比截图」。录屏是主要依据；TapNow 的画面是对方产品，**不进仓库**——
> 仓库里的对照板只放 Iris 之前 / 之后，TapNow 一栏的数字写在图注里（逐帧数出来的）。三栏版（TapNow | Iris 之前 | Iris 之后）留在项目笔记。

## 一眼看完

| 指标 | 之前 | 之后 | TapNow（帧数） |
| --- | --- | --- | --- |
| 选中 → 工具条可用 | 330ms 弹簧，上浮 8px | **120ms**，2px | 2 帧 ≈ 66ms |
| 选中反馈 | 5px 薄荷光圈闪 ≈200ms | **1.5px 浅色细框 40ms，无光圈** | 同帧细框，无光圈 |
| 悬停 Agent 小人 | 无 | **80ms 出会话迷你卡 / 60ms 收** | 1 帧出 / 1–2 帧收 |
| 画布上的虚线（静止态） | 编组框、空节点内框、上传层 | **0**（只剩拖拽态） | 编组框虚线（Iris 规则不照抄） |

## {体验图景}

### / 画布手感 /

**定位 POSITION**：点一下就能用；同一时刻只有一个浮层。

#### #1 选中 → 工具条

![选中 → 工具条，Iris 之前 / 之后逐帧](img/board-1.webp)

▲ 1 TapNow 点击后第 1 帧工具条半出（横向 ≈90%），第 2 帧定格；⊕ 把手、「提示词」角标同帧出现。2 TapNow 选中只有 1.5px 浅色细框。3 Iris 之前先闪薄荷光圈，工具条弹簧上浮。4 Iris 之后：细框 40ms、无光圈，工具条 120ms / 2px。

**核心表现**：`craft-toolbar-rise` 330ms 弹簧 → `var(--craft-d-1)` 120ms ease-out、`translateY(2px) scale(.98)`；画布内节点 `transition-duration: 40ms`（进）/ 120ms（出），去掉 `workflow-select-in` 的薄荷闪光；把手 80ms。为什么不是 66ms：保留一点「从节点长出来」的方向感，120ms 仍在「即时」档内。
录屏（0.5 倍速，左之前右之后）：[docs/media/2026-12-05-canvas-select-before-after.mp4](../../media/2026-12-05-canvas-select-before-after.mp4)

#### #2 同一时刻只一个浮层 · F 看全部

![双击空白：之前三层叠，之后只剩菜单](img/board-4.webp)

▲ 1 之前：空画布双击 / 右键时，菜单压在「从一个节点开始」卡和奶蛙引导气泡上。2 之后：菜单打开期间两者 80ms 淡出（`data-floating-menu`）。

**核心表现**：F / 回到节点 / 小地图「重置」改用新 `components/workflow/canvasFit.ts`，与 `focusBounds` 共用同一份「停靠面板盖住多少」的计算（之前 `fitView` 按整块画布算）。**实测说明**：默认布局下画布本身已在两侧面板之间，截图看不出差别；差别只在面板「停靠盖在画布上」时出现（单测覆盖）。

#### #3 空节点 & 编组框

![空节点内框：之前虚线，之后静止无框](img/board-3.webp)

▲ 2 之前：空图片 / 视频节点 1.5px 虚线框，悬停变薄荷。3 之后：静止无内框（TapNow 空卡是实底无框），悬停 / 选中 1px 中性发丝，**拖文件进来**才是薄荷虚线。框选后的编组框同样改成实线发丝；上传玻璃层改实线。

### / Agent ↔ 画布 /

**定位 POSITION**：不用打开面板，就能知道画布上的 Agent 在干什么。

#### #4 悬停奶蛙 → 会话迷你卡

![悬停奶蛙：之前只有 caption，之后出迷你卡](img/board-2.webp)

▲ 3 之前：奶蛙站在节点角上，只有「奶蛙正在处理…」。4 之后：悬停或 Tab 聚焦奶蛙，80ms 出卡（会话标题 + 流式回复最后一行 / 这一轮的问题），身旁 caption 让位；点奶蛙或右上放大图标 → 在抽屉里打开这个会话。
录屏：[docs/media/2026-12-05-canvas-naiwa-peek.mp4](../../media/2026-12-05-canvas-naiwa-peek.mp4)

**核心能力**：复用现有在场系统（`CanvasAgentPresenceBridge` → `useNaiwaPresenceStore` → `NaiwaPresenceLayer`），只加 `peek` 字段和 `registerOpen` 登记处（与确认卡 `registerApproval` 同一种写法），不另起一套。文字只取真实数据，不编造进度。

### / 画布 Agent 面板 /

`styles/canvasAgentPanelTapnow.css`：只作用于画布里的面板（主聊天页保持 Hark 风格），覆盖 `--chat-*` token——实底无毛玻璃、助手正文无底、用户消息中性灰 12px 圆角矩形、消息出现 160ms / 4px。**未截图验证**：沙盒里没有可用的模型 Key，面板发不出消息，只有守卫测试（`tests/canvasAgentPanelTapnow.test.ts`）。

## {研发基建}

| 改动 | 文件 | 守卫 |
| --- | --- | --- |
| 可见区计算 | `components/workflow/canvasFit.ts`、`InfiniteWorkflow.tsx` | `tests/tapnowCanvasMotion.test.ts` |
| 手感数值、编组框、单浮层 | `styles/workflow.css` | 同上 + `canvasCraft` / `tapnowCanvasReplica` 更新 |
| 空节点 / 上传层 | `styles/glass.css`、`styles/generation.css` | 同上 |
| 奶蛙迷你卡 | `stores/useNaiwaPresenceStore.ts`、`components/brand/NaiwaPresenceLayer.tsx`、`CanvasAgentPresenceBridge.tsx`、`styles/naiwaPresence.css` | `tests/naiwaPresencePeek.test.tsx` |
| 面板 TapNow 层 | `styles/canvasAgentPanelTapnow.css`、`IrisAgentPanel.tsx` | `tests/canvasAgentPanelTapnow.test.ts` |

验证：每次提交 `tsc --noEmit` = 0（最后一次纯 CSS 提交未重跑 tsc）、相关 vitest、`guard:portability` / `module-case` / `architecture`、`docs:check`。

## 未完成 / 局限

- **首页 / 入场动效**：由另一个 agent 负责，本线没碰。
- **多 Agent 动画**：两段录屏里没有多只小人同屏、交接、出生 / 离场的画面（缺参考帧）；Iris 已有王冠队长 + 交接点线 + 飞行轨迹，本轮未改。
- **拖动小人 + 细线（tether）**：TapNow 可以拖小人（V1 1:17–1:18 跟手 1:1，身后细线回连），Iris 没做。
- **迷你卡的小人头像**：TapNow 卡片标题前有小人图标，Iris 卡片没有。
- **Agent 写节点时节点里的骨架扫光**：Iris 已有生成网格 / 微光骨架，未按 TapNow 改。
- **工具条仍比 TapNow 晚约 1 帧**：工具条在选中后的下一次渲染才挂载。
- **面板 TapNow 层**未在真机截图验证（见上）；问答卡、折叠步骤行「完成了 N 个操作 · Ns ›」的形状没改（在 Hark 层里，属另一条线）。
- 视频节点模型名截断成「选择…」、提示词库按钮贴着备选叠卡：未处理。

## 下一步（可选）

| 选项 | 做什么 | 后果 |
| --- | --- | --- |
| A | 工具条与选中同帧挂载 | 追平最后 1 帧，需要动 `WorkflowNodeToolbar` 挂载时机 |
| B | 小人可拖 + tether | 体验更「活」，要写在场状态的用户覆盖，L 级 |
| C | 面板问答卡 / 步骤行照 TapNow | 要和 Hark 层的负责人对齐，避免两套 |

*仅作表现展示：TapNow 数值为录屏逐帧计数（录屏经剪辑放大的段落只取时间不取像素），推断处已注明。*
