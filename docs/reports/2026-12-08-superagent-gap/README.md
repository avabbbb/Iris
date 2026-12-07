# Iris「超级 Agent」差距报告（逐帧对照）

> 这份报告本身只做分析（写报告时没改代码）。参考帧来自 TapNow / Hark 录屏；Iris 截图来自本地开发服务器（Playwright，1440×900，深色）。本机没配 AI Key，所以 Iris 的「运行中」画面取自示例教程与 `#/cards`、`#/naiwa` 两个样张页。

**图文版报告：** [index.html](index.html)（单文件，可直接在浏览器打开）。

**七张左右对照拼图：**

![cmp-01-toolrun](img/cmp-01-toolrun.jpg)
![cmp-02-multiagent](img/cmp-02-multiagent.jpg)
![cmp-03-spend](img/cmp-03-spend.jpg)
![cmp-04-results](img/cmp-04-results.jpg)
![cmp-05-avatar](img/cmp-05-avatar.jpg)
![cmp-06-ask](img/cmp-06-ask.jpg)
![cmp-07-chatpage](img/cmp-07-chatpage.jpg)

## 一句话

Iris 已经有很多零件（确认卡、提问卡、工具步骤卡、站在节点上的奶蛙、并发调度器），但没有串成「总管先想 → 分给几个小帮手 → 每一步看得见 → 花钱先问 → 结果递回对话」这条流水线。最关键的：**子 Agent 现在不会自己思考，规划器写好了却没人调用。**

## { A } 架构 · 超级 Agent 的「大脑」

**定位：** 让一个「总管」先想清楚、再分给几个「小帮手」同时干，每一步都看得见、花钱前一定先问。

### #A1 总管先规划（Planner）（优先级 P1）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_ask_0021.jpg)<br>**TapNow2 00:21** 动手前先问清楚：对话里给出模板卡「使用此模板」+ 提问卡；同时画布上的节点已经在选模型。 | ![](img/ir_panel_empty.jpg)<br>**画布右侧 Agent 面板（IrisAgentPanel.tsx）** 只有一个会话、一个运行循环。真正的「规划器」services/agentCoordinator.ts（650 行：拆任务、算依赖、决定同时跑几个）写好了，但整个项目没有任何文件引用它。 |

- **参考在做什么：** 总管先把一句话需求拆成几步，不确定就先问你（提问卡），确定了再动手。
- **Iris 今天：** 规划器是「孤儿代码」：services/agentCoordinator.ts 没被 import；它写的 useAgentExecutionStore（stores/useAgentExecutionStore.ts）也只有它自己在用。面板里只有生成计划卡 AgentRunPlanCard（只管「这几个节点要不要生成」），不是任务规划。
- **怎么改：**
  1. services/browserAgentKernel.ts：给主运行时加一个「总管模式」，第一轮只做规划——调用 agentCoordinator 的拆解，产出 {步骤, 依赖, 谁来做}。
  2. components/agent/plan/PlanSteps.tsx + AgentRunPlanCard.tsx：把规划结果画成一张可勾选的「计划卡」（步骤 · 谁做 · 预计花费），用户点「开始」才派发。
  3. services/agentCoordinator.ts：保留 amendGoal / resumeGoal，接到面板的「改一下」「继续」按钮上。

### #A2 派发子 Agent（Sub-agent dispatch）（优先级 P0 → P2）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_multiagent_0051.jpg)<br>**TapNow1 00:51** 输入框上方叠着两条任务（头像 + 任务名 + 「等待输入」），每个子 Agent 的头像站在它负责的节点角上。 | ![](img/ir_naiwa_team.jpg)<br>**#/naiwa 样张页（NaiwaGallery.tsx）** 「领队奶蛙 + 家人」的团队图只画在样张页里，没有接真实运行。 |

- **参考在做什么：** 一句话需求 → 总管派出 2~3 个小帮手，各自有名字、头像、自己的任务条。
- **Iris 今天：** 工具 iris_delegate_subagent（services/creativeAgentTools.ts:1313）调用 CoordinatorSubagentDispatcher 时没有传 worker（services/subagentDelegation.ts:340 起），所以「子 Agent」不会自己思考：只能提交事先写好的画布操作，或回一句「只读检查」。真正能并行跑的只有画布会话卡（components/agent/canvasSessionRunners.ts，最多 2 个，而且要用户自己建卡）。
- **怎么改：**
  1. services/subagentDelegation.ts：实现 SubagentWorkerFn——每个子任务用 canvasSessionRunners 同一套方法起一个后台运行时（BrowserAgentRuntime.connect({ register:false, session })），子 Agent 有自己的会话、自己的思考和工具调用。
  2. services/creativeAgentTools.ts：iris_delegate_subagent 把上面的 worker 传进去；父 Agent 只收「1 行回执」，上下文不变胖（现有设计保留）。
  3. 先做 P0 的小步：不用新引擎，直接让总管「替用户建 2~3 张会话卡并发送」，复用 canvasSessionRunners 的并发与排队（上限从 2 调到 3）。

### #A3 每个 Agent 的状态（State）（优先级 P1）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_livestatus_0216.jpg)<br>**TapNow2 02:16** 进行中：「读取了 2 个节点」→「正在查看 1 项内容 · 18s」，每一步实时变化。 | ![](img/ir_naiwa_presence.jpg)<br>**#/naiwa「画布在场 · 五个并发家人」** 五只奶家人站在节点上干活的效果，同样只在样张页。 |
| ![](img/tn_generating_0025.jpg)<br>**TapNow2 00:25** 节点标题旁直接挂「生成中」。 |  |

- **参考在做什么：** 同一份状态同时驱动三处：对话里的步骤、画布上的头像、节点上的「生成中」。
- **Iris 今天：** 状态散在三个仓库：useCanvasAgentStore.live（按会话卡）、useAgentExecutionStore（孤儿）、useNaiwaPresenceStore（在场投影）。CanvasAgentPresenceBridge.tsx 只投影会话卡，主面板那一轮和子 Agent 不进来。
- **怎么改：**
  1. stores/useCanvasAgentStore.ts：统一成一条 AgentRun 记录 {id, parentId, 名字, 身份色, phase, 当前工具, 目标节点, 会话 id, 已花/预计}，主面板、会话卡、子 Agent 都写这里。
  2. components/workflow/CanvasAgentPresenceBridge.tsx：从 AgentRun 投影到在场层，删掉 useAgentExecutionStore 这份平行状态。
  3. components/workflow/WorkflowNode.tsx：节点标题旁读 AgentRun.phase 显示「生成中 / 等你确认」。

### #A4 花钱前确认（Cost confirmation）（优先级 P1）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_draftcost_0049.jpg)<br>**TapNow1 00:49** Agent 把提示词、比例、模型写进草稿节点，节点上写着「ⓢ 12」，用户按节点上的发送键才真正花钱。 | ![](img/ir_tut1.jpg)<br>**示例教程第 2 步（画布 + 右侧面板）** 画布上有「出 3 个 logo 方案？先不 / 改一下 / 确认」气泡（示例写着不花钱），但右侧对话是空的。 |
| ![](img/tn_confirm_0058.jpg)<br>**TapNow1 00:58** 对话底部同时出现「就这样出图？改一下 / 生成 ⓢ12」。 | ![](img/ir_cards_approval.jpg)<br>**AgentConfirmCard.tsx** 「拒绝 / 本会话总是允许 / 本次允许」——价格收在「详情」里，主界面看不到。 |

- **参考在做什么：** 花钱的那一下永远是你按的，而且按之前能看到价格。
- **Iris 今天：** 底子是对的：AgentSpendMandate（services/agentSpendMandate.ts）、生成门禁、确认卡都有。缺两样：① 价格估算（generationPlan.ts 的 workflow.cost.estimate）收在确认卡的「详情」里，按钮上看不到；② 子 Agent 是无头运行，agentToolPolicy.ts:122 把「需要询问」直接变成「拒绝」，所以子 Agent 想花钱只会失败，不会来问你。
- **怎么改：**
  1. services/agentToolPolicy.ts + canvasRunnerProjection.ts：子 Agent 的「需要询问」不再 deny，而是挂到总管的审批队列（会话卡已有按会话分开的审批，直接复用）。
  2. components/agent/AgentConfirmCard.tsx：主按钮写成「生成 · 约 ¥x / ⓢx」，费用直接用 generationPlan.ts 已有的同一份估算，从「详情」提到按钮上；估算不到就写「费用未知」。
  3. 画布确认气泡与对话确认卡用同一个 request id，任何一边点了，两边一起消失（现在教程只在画布上有）。

### #A5 结果回到画布，也回到对话（Result write-back）（优先级 P0）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_toolrun_0122.jpg)<br>**TapNow2 01:22** 回复正文里直接嵌节点 chip（带缩略图「小猫 · 夜景」），点一下就跳到画布那张卡。 | ![](img/ir_tut3.jpg)<br>**示例教程第 4 步** 画布上已经出了 3 张结果，右侧对话还是一片空白。 |
| ![](img/hk_doc_0145.jpg)<br>**Hark1 01:45** 「✓ Built your …」一行 + 文档预览卡。 |  |

- **参考在做什么：** 画布上发生了什么，对话里就有一句话 + 一张能点的卡。
- **Iris 今天：** 教程流程（NaiFamilyHudOverlay + 示例轨）只改画布，不写会话；真实运行时结果卡 AgentMediaTiles 也只在部分工具后出现。
- **怎么改：**
  1. components/workflow/WorkflowAgentMessages.tsx：Agent 每次改画布（add_node / 生成完成），在当前会话追加一段「已放到画布：[节点 chip]」，chip 用 AgentReferenceChip.tsx 并带缩略图。
  2. 示例教程的每一步也写进会话（同样的消息结构），这样新用户第一次就看到「对话 ↔ 画布」是连着的。

### { A } 对比表

| | TapNow / Hark | Iris 今天 |
|---|---|---|
| 谁来想 | 总管先拆步骤、不清楚先问 | 只有单一循环；规划器 agentCoordinator.ts 没接上 |
| 谁来做 | 2~3 个有名字的子 Agent 并行 | iris_delegate_subagent 的子 Agent 不会思考；会话卡最多 2 个、要手动建 |
| 看得见 | 对话步骤 / 画布头像 / 节点状态 三处同步 | 三个状态仓库，只有会话卡投影到画布 |
| 花钱 | 价格写在节点和按钮上，用户按才花 | 价格藏在「详情」；子 Agent 想花钱直接被拒 |
| 结果 | 对话里有节点 chip，点了跳画布 | 画布有结果，对话常常是空的 |

## { B } 界面 · 多 Agent 对话框与卡片

**定位：** 一眼看懂：现在有几个奶蛙在干活、谁在等我、刚做好了什么。只用 public/favicon.png 那只奶蛙，不用像素画；输入框保持圆角矩形；只做深色。

### #B1 多 Agent 对话面板：头像列表 + 每人一条线程（优先级 P1）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_multiagent_0051.jpg)<br>**TapNow1 00:51** 任务条堆在输入框上方：头像 · 任务名 · 状态（等待输入），点一条就切过去。 | ![](img/ir_canvas.jpg)<br>**画布 + 右侧面板头部** 头部只有「奶蛙 ▾ 新对话 ▾」，看不出有几个 Agent。 |
| ![](img/tn_capsule_0110.jpg)<br>**TapNow1 01:10** 收起面板时，任务条跟着胶囊输入走。 | ![](img/ir_history.jpg)<br>**「新对话」下拉** 只有「新对话 / 暂无历史对话」，是历史列表，不是并行的 Agent 列表。 |

- **参考在做什么：** 几个 Agent = 几个头像，状态一眼看懂；点头像就是看它那条线程。
- **Iris 今天：** 现成的零件：CanvasAgentCoordinatorBar.tsx（总台 1→3 派发）只在测试里挂载；NaiwaGallery 里的「侧栏会话组紧凑版」只是样张。
- **怎么改：**
  1. components/agent/IrisAgentPanel.tsx 头部：新增「Agent 条」——一排 24px 奶蛙头像（都用 favicon.png，靠身份色细环区分），状态环：在做 = 实线弧在转，等你 = 虚线环 + 「?」，做完 = 灰；右边写「2 在做 · 1 等你」。
  2. 点头像 = 切到该 Agent 的线程（每个子 Agent 一个 sessionId，复用 AgentConversationNav）；总管线程永远在第一个。
  3. 输入框上方加「任务条」：每个在跑的 Agent 一行（头像 · 任务名 · 状态 · 展开箭头），数据来自 A3 的 AgentRun。

### #B2 工具运行卡：一行汇总，点开是时间线（优先级 P0）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_toolrun_0122.jpg)<br>**TapNow2 01:22** 「完成了 2 个操作 · 14s ›」一行；展开后是「已思考 1s / 已查阅资产 / 已查阅资产目录 (failed)」交错的时间线。 | ![](img/ir_cards_toolrun.jpg)<br>**#/cards（AgentToolSteps.tsx）** 跑的时候是一张活卡，跑完每个工具各留一行收据——连续 5 个工具就是 5 行。 |
| ![](img/tn_livestatus_0216.jpg)<br>**TapNow2 02:16** 进行中那一行写「正在查看 1 项内容 · 18s」。 |  |

- **参考在做什么：** 再多的步骤，跑完都折成一行；想看再点开。
- **Iris 今天：** AgentToolSteps 已经会把「连续调用」叠成一张卡，但思考（AgentReasoningBlock）是单独一块、不进时间线；失败项没有「(failed)」这种轻提示。
- **怎么改：**
  1. components/agent/agentToolSummary.ts：把「思考 + 连续工具」合成一个分段，标题「完成了 N 个操作 · 用时」。
  2. components/workflow/WorkflowAgentMessages.tsx:149-161：思考块并进同一段时间线（「已思考 1s」作为一行）。
  3. AgentToolSteps.tsx：失败行用灰色「(失败)」后缀，不用红叉刷屏。

### #B3 提问卡：答完折成一行（优先级 P2）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_ask_0021.jpg)<br>**TapNow2 00:21** 数字键选项 + 「跳过 / 提交」；答完后留一行「这个文件夹 · 用它包动效素材」。 | ![](img/ir_cards_ask.jpg)<br>**AgentAskCard.tsx** 样子已经很接近（画布版有数字键），答完后的摘要没有。 |

- **参考在做什么：** 问题问完就收起来，只留答案。
- **Iris 今天：** 这一项 Iris 基本对齐，只差收尾。
- **怎么改：**
  1. components/agent/AgentAskCard.tsx：提交后渲染成一行引用块「问题 → 你的回答」，可展开。

### #B4 结果卡：照片叠放 + 大图灯箱（优先级 P1）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/hk_stack_0005.jpg)<br>**Hark2 00:05** 多张图叠成扇形放在回复下面。 | ![](img/ir_cards_photos.jpg)<br>**#/cards 照片叠放（AgentMediaTiles.tsx）** 组件已经有了。 |
| ![](img/hk_lightbox_0022.jpg)<br>**Hark2 00:22** 点开是大图灯箱：文件名、1/4、下载、左右切换。 | ![](img/ir_tut3.jpg)<br>**示例教程第 4 步** 但真实流程出图后，对话里没有这张卡。 |

- **参考在做什么：** 做好的东西直接递到你眼前，点开就能看大图、下载。
- **Iris 今天：** 零件在，没接线。灯箱目前没有「在画布上定位」按钮。
- **怎么改：**
  1. 生成完成事件 → 在发起它的 Agent 线程里追加 AgentMediaTiles（同 A5）。
  2. 灯箱加「在画布上定位」「再来一版」两个按钮；下载沿用现有导出。

### #B5 画布上的头像互动（只用 favicon 奶蛙）（优先级 P0）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_bubble_0204.jpg)<br>**TapNow2 02:04** 头像站在节点上，头顶一句「先看看 Hark 这段视频是什么」。 | ![](img/ir_avatar.jpg)<br>**画布（NaiwaPresenceLayer.tsx）** 节点右上角是 favicon 奶蛙，方向对了。 |
| ![](img/tn_draftcost_0049.jpg)<br>**TapNow1 00:49** 等你时头顶一个「?」。（TapNow 用像素小人——Iris 不照搬。） | ![](img/ir_prefs.jpg)<br>**我的偏好（CanvasPreferencesPopover.tsx）** 但还提供「像素奶家人」皮肤，而且 stores/useNaiwaSpriteStore.ts:35 默认 skin: 'pixel'。 |

- **参考在做什么：** 头像 = 这个 Agent 本人：站在它正在做的节点上，说一句它在干嘛；等你时打个问号。
- **Iris 今天：** 气泡、扫光、飞行动画在 NaiwaPresenceLayer 里都写了；问题是像素皮肤还在，而且多个 Agent 时只靠不同「家人角色」区分，和「只用 favicon 奶蛙」的要求冲突。
- **怎么改：**
  1. stores/useNaiwaSpriteStore.ts：默认改 clay，删除 pixel 选项；CanvasPreferencesPopover.tsx 去掉「像素奶家人」卡片；NaiwaPixel / naiwaPixelArt.ts 移出产品路径。
  2. 多 Agent 区分：同一只 favicon 奶蛙 + 身份色细环 + 名字标签（奶蛙 1 号 / 2 号），不再用不同角色。
  3. NaiwaPresenceLayer.tsx：气泡文字来自 AgentRun.当前工具的人话描述（不编造），等你时显示「?」并可点开确认卡。

### #B6 输入框：圆角矩形 + 任务条 + 附件行（优先级 P2）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/tn_toolrun_0122.jpg)<br>**TapNow2 01:22（底部）** 圆角矩形输入框，提示「描述创意或需求，/ 使用技能，@ 添加画布内容」，上面是附件缩略图行。 | ![](img/ir_typed.jpg)<br>**画布面板输入框** 已是圆角矩形（chatComposerPlus.css 用 --isl-r-sm），保持；缺上方的任务条与更清楚的提示语。 |

- **参考在做什么：** 输入框不变形，只在它上面多一排「正在干活的 Agent」。
- **Iris 今天：** 形状已经对，别改成胶囊。
- **怎么改：**
  1. IrisAgentPanel.tsx:2576 的 placeholder（i18n 键 agentPanel.composerPlaceholder）改为「说你想做什么，/ 用技能，@ 引用画布」；任务条挂在输入框上沿（见 B1）。
  2. 保持圆角矩形，不改 border-radius 为 pill。

### #B7 聊天页：只做深色（优先级 P0）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/hk_chat_0030.jpg)<br>**Hark1 00:30** Hark 聊天页结构：中间一列、深色玻璃气泡、内嵌活卡与表单。 | ![](img/ir_chat.jpg)<br>**Iris 聊天页（styles/chatGlassMotion.css:305）** --chat-wallpaper 从 #1b2b55 渐变到 #9d989d，下半屏变成浅灰紫，不符合「只做深色」。 |

- **参考在做什么：** 学 Hark 的布局和卡片，不学它的浅色壁纸。
- **Iris 今天：** 布局已接近 Hark；壁纸下半段太亮，还因此在 :root 里加了额外的深底补对比度。
- **怎么改：**
  1. styles/chatGlassMotion.css：--chat-wallpaper 改成深色单调渐变（例如 #0e1018 → #151826），删掉为浅底补对比的那几层。

### #B8 长任务活卡 + 完成提醒（优先级 P2）

| 参考帧 | Iris 现状 |
|---|---|
| ![](img/hk_live_0012.jpg)<br>**Hark1 00:12** 对话里的活卡带实时画面缩略图和「需要采取行动」按钮。 | ![](img/ir_cards_toolrun.jpg)<br>**#/cards 活卡** 有「写备注 · 第 3/3 步 · 停止」，没有实时预览，也没有「某个 Agent 做完了」的提醒。 |
| ![](img/tn_toast_0141.jpg)<br>**TapNow2 01:41** 某个 Agent 改完了，右上角弹「已修改 … 知道了」。 |  |

- **参考在做什么：** 你去看别的东西时，做完了会轻轻叫你一声。
- **Iris 今天：** Toast.tsx 已有，只是没接 Agent 完成事件。
- **怎么改：**
  1. AgentRun.phase 变 done/needs-you 且用户不在那条线程时，弹一条 Toast（奶蛙头像 + 一句话 + 「去看看」），点击切线程并定位节点。

### { B } 对比表

| | TapNow / Hark | Iris 今天 |
|---|---|---|
| Agent 列表 | 任务条 + 头像，状态一眼懂 | 只有「新对话」下拉 |
| 工具步骤 | 一行汇总，展开是时间线 | 每个工具一行收据，思考单独一块 |
| 结果 | 节点 chip + 照片叠放 + 灯箱 | 组件有，真实流程常不出现 |
| 头像 | 站在节点上说话、等你打问号 | 有 favicon 奶蛙，但像素皮肤还在、默认 pixel |
| 颜色 | — | 聊天页下半段偏浅，需改为纯深色 |

## { 路线图 } 从最小的一步开始

### P0 · 先让「看得见」（1~2 天）

- 聊天页壁纸改纯深色（B7）；删除像素皮肤、默认 favicon 奶蛙（B5）。
- Agent 改画布 / 出图时，对话里追加一句 + 节点 chip + 照片叠放（A5、B4 的接线部分）；示例教程也写进对话。
- 工具步骤合成「完成了 N 个操作 · 用时」一行，思考并进时间线（B2）。

### P1 · 一份状态，三处同步（3~5 天）

- 统一 AgentRun 状态（A3），面板头部 Agent 条 + 输入框上方任务条（B1）。
- 节点「生成中 / 等你确认」标记、头像气泡说当前工具（B5）。
- 确认卡显示价格，画布气泡与对话卡同一个请求（A4）。

### P2 · 真正的子 Agent（1 周）

- 先用「总管替你建 2~3 张会话卡并发送」跑通（A2 小步，复用 canvasSessionRunners）。
- 再给 iris_delegate_subagent 接上真 worker：每个子 Agent 自己的会话、思考与工具。
- 子 Agent 要花钱时挂到总管审批队列，而不是直接被拒（A4）。

### P3 · 总管规划（1 周）

- 接入 agentCoordinator.ts：拆步骤、依赖、并发度；可勾选的计划卡（A1）。
- 「改一下 / 继续」接 amendGoal / resumeGoal；刷新后能接着跑。

### P4 · 打磨（持续）

- 提问卡答完折成一行（B3）；灯箱「在画布上定位」（B4）；完成提醒 Toast（B8）。

## 不改的东西

- 只用 `public/favicon.png` 那只奶蛙，不做像素画。
- 输入框保持圆角矩形，不改胶囊。
- 只做深色。

## 文件

- `index.html`：图文报告（自包含）
- `img/cmp-*.jpg`：7 张左右对照拼图
- `img/*.jpg`：报告里用到的裁切图（参考帧来自 TapNow / Hark 录屏，仅作分析引用；Iris 截图来自本地开发服务器）
