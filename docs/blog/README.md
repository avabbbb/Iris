# Iris 产品与工程架构博客索引

本目录收录 Iris 每次重要架构演进、产品策略取舍、高度可视化验收与真实工程实测复盘。写作原则：
- 站在产品负责人与系统架构师高度讲清 **为什么这么做、为什么刻意不那么做、核心取舍与真实证据（含失败案例与线上抓出的 Bug）**，严格区分 **已实现 / 已验证 / NOT_RUN locally / 规划中**；
- **高度可视化交付**：凡涉及 UI / 交互 / 插件 / 工作流体验的大 Push，必须在 `docs/blog/assets/<日期>-<主题>/` 附带真实 **Before / After 截图、交互 GIF 或 `.webm`/`.mp4` 实操录屏** 以及独立 `preview.html` 可视化验收页，在博客正文直接嵌入展示并在 push 前打开给用户直观验收。

| 日期 | 标题 | 核心主题 |
| --- | --- | --- |
| 2026-12-08 | [示例教程写进对话](2026-12-08-sample-tutorial-chat.md) | 新手示例「用奶蛙做一个 LOGO」每走一步，右侧对话同步出现你说的话、折叠的步骤和一句示例回复；报告 [docs/reports/2026-12-08-sample-tutorial-chat](../reports/2026-12-08-sample-tutorial-chat/README.md) |
| 2026-12-08 | [奶蛙 N 号按会话固定](2026-12-08-naiwa-number-stable.md) | 删掉一张同色会话卡后，别的卡的「奶蛙 N 号」不再跳号；任务条、节点标记、完成提醒共用一份发号记录；报告 [docs/reports/2026-12-08-naiwa-number-stable](../reports/2026-12-08-naiwa-number-stable/README.md) |
| 2026-12-08 | [输入框提示改成教用法 · 计划卡「改一下」](2026-12-08-plan-amend.md) | Agent 输入框提示写明 / 与 @；跑完 / 出错 / 选了手动的生成计划卡多一个「改一下」，把这一轮原话放回输入框；报告 [docs/reports/2026-12-08-plan-amend](../reports/2026-12-08-plan-amend/README.md) |
| 2026-12-08 | [灯箱「在画布上定位」](2026-12-08-lightbox-locate.md) | 全屏看大图时关闭键左边多一个「在画布上定位」，点了关灯箱、视口移到节点并选中；报告 [docs/reports/2026-12-08-lightbox-locate](../reports/2026-12-08-lightbox-locate/README.md) |
| 2026-12-08 | [画布完成提醒](2026-12-08-canvas-agent-notice.md) | 没在看的会话卡做完 / 出错 / 开始等你时，画布右上角一条「奶蛙 N 号 做完了」，去看看 = 定位节点，知道了 = 收走；报告 [docs/reports/2026-12-08-canvas-agent-notice](../reports/2026-12-08-canvas-agent-notice/README.md) |
| 2026-12-08 | [提问卡答完折成一行](2026-12-08-ask-answered-line.md) | 答完的提问卡在工具收据下面留一行「问题 → 你的回答 · 还有 N 题」，点开看全部问答；报告 [docs/reports/2026-12-08-ask-answered-line](../reports/2026-12-08-ask-answered-line/README.md) |
| 2026-12-08 | [总管先规划：计划卡 → 派发子 Agent → 收结论](2026-12-08-coordinator-plan.md) | agentCoordinator 接进主流程：只给意图的子任务先弹计划卡（谁做 · 做什么 · 等谁），点「开始」才按依赖分层派发，上游结论交给下游，一行一个结论回到对话；报告 [docs/reports/2026-12-08-coordinator-plan](../reports/2026-12-08-coordinator-plan/README.md) |
| 2026-12-08 | [真正会思考的子 Agent：iris_delegate_subagent 接上 worker](2026-12-08-real-subagents.md) | 子 Agent 自己跑「想 → 调工具 → 汇报」循环（受限工具、可注入模型），进度进任务条，要改画布先弹确认卡；没 Key 给清楚的一句话；报告 [docs/reports/2026-12-08-real-subagents](../reports/2026-12-08-real-subagents/README.md) |
| 2026-12-08 | [P1 收尾：画布批准键带价格、会话卡节点标记、奶蛙编号不重复](2026-12-08-p1-small-gaps.md) | 会话卡批准键与生成计划卡主按钮写「生成 · 约 ¥x / 费用未知」；会话卡在生成的节点写「奶蛙 N 号 · 生成中」；撞色不重号；报告 [docs/reports/2026-12-08-p1-small-gaps](../reports/2026-12-08-p1-small-gaps/README.md) |
| 2026-12-08 | [花钱前确认：价格写在主按钮上](2026-12-08-confirm-cost-button.md) | 确认卡主按钮写「生成 · 约 ¥x」/「生成 · 费用未知」（差距报告 A4 · P1）；报告 [docs/reports/2026-12-08-confirm-cost-button](../reports/2026-12-08-confirm-cost-button/README.md) |
| 2026-12-08 | [节点标题旁的 Agent 标记：谁在生成、谁在等你](2026-12-08-agent-node-badge.md) | Agent 在生成 / 等你确认的节点，标题旁写明是哪个 Agent（差距报告 A3 · P1）；报告 [docs/reports/2026-12-08-agent-node-badge](../reports/2026-12-08-agent-node-badge/README.md) |
| 2026-12-08 | [输入框上方的任务条：一份 AgentRun，一行一个 Agent](2026-12-08-agent-run-strip.md) | 主面板这一轮 + 画布会话卡合成一份 AgentRun，输入框上方一行一个（差距报告 A2 / A3 · P1）；报告 [docs/reports/2026-12-08-agent-run-strip](../reports/2026-12-08-agent-run-strip/README.md) |
| 2026-12-08 | [工具步骤：一行汇总，点开是一条时间线](2026-12-08-tool-steps-timeline.md) | 跑完一律「完成了 N 个操作 · Ns ›」（画布面板与聊天页同写法），点开是一条时间线：已思考并进第一行、每步带结果句、失败是灰色（失败）后缀；报告 [docs/reports/2026-12-08-tool-steps-timeline](../reports/2026-12-08-tool-steps-timeline/README.md) |
| 2026-12-08 | [画布上出了什么，对话里就说一句](2026-12-08-canvas-results-in-chat.md) | Agent 改了画布 / 出了图：工具收据下面一行「✓ 已放到画布 · N 个节点」+ 节点缩略图卡，点了在画布上定位；报告 [docs/reports/2026-12-08-canvas-results-in-chat](../reports/2026-12-08-canvas-results-in-chat/README.md) |
| 2026-12-08 | [Agent 形象只用原画奶蛙：去掉像素 / 黏土皮肤](2026-12-08-naiwa-original-only.md) | 偏好里删掉「3D 黏土 / 像素奶家人」皮肤卡，存档迁到原画；多个 Agent = 同一只奶蛙 + 身份色细环 + 常驻名字；报告 [docs/reports/2026-12-08-naiwa-original-only](../reports/2026-12-08-naiwa-original-only/README.md) |
| 2026-12-08 | [聊天页只做深色：壁纸不再渐变成浅灰](2026-12-08-chat-dark-wallpaper.md) | 聊天页壁纸 #1b2b55 → #0e1324 全程深色，测试守卫每个色标相对亮度 < 0.05；报告 [docs/reports/2026-12-08-chat-dark-wallpaper](../reports/2026-12-08-chat-dark-wallpaper/README.md) |
| 2026-12-08 | [Iris 离「超级 Agent」还差几步：逐帧对照 TapNow / Hark](2026-12-08-superagent-gap.md) | 13 项差距分 P0–P4：总管规划、子 Agent、统一状态、花钱前看价格、结果回对话、工具步骤一行汇总、只用原画奶蛙、聊天页只做深色；报告 [docs/reports/2026-12-08-superagent-gap](../reports/2026-12-08-superagent-gap/README.md) |
| 2026-12-08 | [节点小工具条：一眼就知道每个按钮干嘛](2026-12-08-node-toolbar-libtv.md) | 图片节点 高清/扩图/重绘/抠图/打光/灰度 带字，视频节点 剪辑/解析/截帧；提示词条放大；报告 [docs/reports/2026-12-08-node-toolbar-libtv](../reports/2026-12-08-node-toolbar-libtv/README.md) |
| 2026-12-08 | [画在坐标上的框，迟早会变成垃圾](2026-12-08-canvas-ghost-frames-tabs.md) | 上传图片 / 视频不再画跟不上图的金边框；添加面板去掉「代码动画」；顶部三标签所有页面统一成聊天页样式；报告 [docs/reports/2026-12-08-canvas-ghost-frames-tabs](../reports/2026-12-08-canvas-ghost-frames-tabs/README.md) |
| 2026-12-05 | [Agent 的脸就该是 logo 那张脸：用原画拆层做动态](2026-12-05-naiwa-logo-face.md) | 不重画：原图拆成脸 + 两只眼珠三层，8 个状态 = 这几层的位移 / 缩放 / 旋转；报告 [docs/reports/2026-12-05-naiwa-logo-face](../reports/2026-12-05-naiwa-logo-face/README.md) |
| 2026-12-05 | [能找到，才算存在：聊天页去掉「悬停才出现」和多余的框](2026-12-05-chat-home-deframe.md) | 左上角固定 Home + 侧栏开关（收起整个不见）、会话头常驻、空会话没接服务也有引导、画布标签 / 起手式 / 状态胶囊去框；报告 [docs/reports/2026-12-05-chat-home-deframe](../reports/2026-12-05-chat-home-deframe/README.md) |
| 2026-12-05 | [照着录屏取色，然后为了 AA 故意偏一点：主聊天 Hark 复刻 v2 复盘](2026-12-05-hark-chat-replica.md) | 录屏取色（用户气泡炭色 ≈30% 无青色 → 37% + 2% 薄荷过 AA、composer 颜色来自壁纸）；会话头 / 已思考 / composer 按钮静止不出现；±4° 链接卡斜叠；有意不同（圆角 18、小字暗底）与没量到的动效；报告 [docs/reports/2026-12-05-hark-replica-v2](../reports/2026-12-05-hark-replica-v2/README.md) |
| 2026-12-05 | [晚的那一帧不在挂载，在 opacity 0：画布手感 v2 复盘](2026-12-05-tapnow-canvas-v2.md) | 工具条选中帧半出 80ms、悬停只描边、把手 0ms / 离边 22px；奶蛙可拖 + tether、迷你卡两行、多 Agent 派活（TapNow 无参考，自行设计）；画布面板问答卡 / 「完成了 N 个操作 · Ns」；报告 [docs/reports/2026-12-05-tapnow-canvas-v2](../reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 2026-12-05 | [首页这次照着录屏对，而不是照着印象做](2026-12-05-home-tapnow-1to1.md) | 首页按 TapNow 录屏 1:1 重排：小黑卡、横穿舞台的货架（选中格居中）、地平线光带 + 静态透视点阵、逐帧量出的动效；报告 [docs/reports/2026-12-05-home-tapnow-1to1](../reports/2026-12-05-home-tapnow-1to1/README.md) |
| 2026-12-05 | [66 毫秒：照着竞品录屏一帧一帧调画布手感](2026-12-05-tapnow-canvas-feel.md) | TapNow 录屏逐帧计数 → 工具条 120ms、选中细框 40ms 无光圈、奶蛙悬停会话迷你卡、静止态零虚线、`canvasFit` 共用可见区；如实记录「以为是 bug 其实不是」 |
| 2026-12-04 | [把 logo 还给奶蛙，再用奶蛙教新手](2026-12-04-naiwa-logo-tutorial.md) | 像素 logo 撤回（56 个图标逐字节恢复 + `utils/brandLogo.ts` 单一来源 + SHA-256 守卫）；新手示例「用奶蛙做一个 LOGO」脚本回放不花钱、复用 NaiFamily 引导；`focusBounds` 避开停靠面板、70%–100% 取景、封面 `data-fit=contain`；Before/After 报告 [docs/reports/2026-12-04-logo-tutorial](../reports/2026-12-04-logo-tutorial/README.md) |
| 2026-12-02 | [先搭奶蛙动画系统，再做新手教程](2026-12-02-naiwa-anim-system.md) | 一张状态表（11 种）、一个渲染件、一个画布在场层；身份 = 环色、等待 = 静止、失败 = 断环不变红；三处旧奶蛙迁移 |
| 2026-12-02 | [一个项目多张画布，这次在顶栏看得见](2026-12-02-multi-canvas-tabs.md) | 真机诊断：数据对、界面仍是「项目 = 画布」（顶栏扁平工作流列表、只写画布名、首页总落第一张）；顶栏「项目 › 画布」标签、只列本项目画布的菜单、记住上次画布 |
| 2026-12-01 | [只有暗色：像 TapNow 一样，Iris 不再有浅色主题](2026-12-01-dark-only.md) | 删除顶栏 / 首页主题开关与 store 里的 light / system，浅色 token 块与浅色专用规则清零，暗色 token 并进 `:root`，存档 v6 迁移，系统浅色下截图证明仍是暗色 |
| 2026-12-01 | [审美纠偏与浏览器扩展重构：把「开发测试壳」做成真正的 ZZZ 漫画工业风创作台](2026-12-01-zzz-frontend-and-extension-upgrade.md) | 5 站视觉对标与去开发腔重构（消除双空黑栏、ZZZ 双框硬件卡、炭黑文件夹、去设置页空洞与裸 Emoji）、浏览器扩展 ZZZ 暗色升级、Companion/宿主实时遥测、右键菜单收敛与反推路由修复 |
| 2026-12-01 | [拒绝在 `main` 上造第二套轮子：Hark 式受控本地执行、外部 Personal Agent 委派与真正的 DAG Coordinator 收敛复盘](2026-12-01-hark-local-exec-external-agents-and-dag-coordinator.md) | 零重复嫁接主干 `openModelRegistry` / `sharedAssetPartitionStore`、Tier 2 受控本地执行（真实 `ffmpeg` + 目录沙箱 + 密钥环境清洗）、Tier 3 外部 `codex` / `claude` 委派与自动回收入库、真正 DAG 多 Agent Coordinator（动态限流 / Self-QA 自动切策略恢复 / 空间在场 / 中途改需求）与 Resolve/AE 共享心跳连接器 |
| 2026-12-01 | [新模型零等待：Iris 四层开放模型能力与适配架构，以及一次诚实的 Prompt Cache 验证复盘](2026-12-01-open-model-capability-and-adapter-architecture.md) | 4 层 Provider / Model+Channel / Capability Schema / Live Execution Adapter 解耦、Seedream 5.5 修复与中转站渠道隔离、MAGI-2 OpenAPI 3.x 零代码导入、Schema 驱动 SettingsPanel + PromptBar、统一 Agent Assets 闭环、`promptCacheKey` 接线修复与真 API 探针 |
| 2026-12-01 | [打穿最后一公里：渐进式 ToolSearch / SkillSearch、零 Eval 高速 TS 沙箱、100 并发子 Agent 派发与扩展-宿主双向同步复盘](2026-12-01-progressive-tool-search-ts-sandbox-subagent-and-companion-sync.md) | 4 层渐进式工具与 Skill 检索 + 模型工艺能力卡、零 Eval TypedArray 高速 TS 沙箱（114.44 MPix/s）与 100→1 PTC、总台 `iris_delegate_subagent` 与 100-Agent 并发接线、无损 98.24× 内存压缩、Web ⇄ 扩展 ⇄ Companion 双向同步与剪映只读草稿、Agent 资产实时汇聚与 `iris.adapter/1` 实盘执行 |
| 2026-12-01 | [画布 Batch C：让工具退到作品后面](2026-12-01-canvas-batch-c-tools-that-get-out-of-the-way.md) | 节点图标工具条与截取当前帧、翻面提示词、圈画标注、画布偏好卡、多 Agent 奶蛙在场 |
| 2026-12-01 | [把 Prompt Cache 从 0% 拉到 100%，让 100 个 Agent 在同一张画布上零活锁并发：Iris 纯后端高并发引擎复盘](2026-12-01-prompt-cache-and-100-agent-canvas-concurrency.md) | L0–L3 单调前缀 Prompt Cache（0%→100% 前缀稳定、本地 97.6× 提速）、100-Agent 不相交写集自动 Rebase + 微批合并（100× 写放大削减 / 104.4× 提速）、10-bit 4:2:2 兼容引擎、Agent 资产血缘与 `iris.adapter/1` |
| 2026-12-01 | [顶栏改成「聊天 · 画布 · 连接」：为什么聊天页不是第二个聊天，而是同一个面板换了位置](2026-12-01-chat-canvas-connections-one-panel.md) | 同一个 `IrisAgentPanel` 实例在抽屉 / 整页间切换（不重连、不打断回复）、旧视图值迁移、顶栏标签对比度 |
| 2026-11-30 | [为什么 Iris 拒绝“网页版 + 桌面版双产品”：Web-First、One Workspace 与本机专业宿主双向桥接的工程取舍](2026-11-30-web-first-one-workspace-and-live-host-bridge.md) | Web-First + Iris Connect 轻量桥接、One Workspace（`iris.workspace/1` + Hybrid Asset ID + 乐观锁合并）、实测抓出的 CORS 鉴权头断裂与 CSS 裁切 Bug |
| 2026-11-30 | [为什么我们删掉了自己 59% 的 Agent Harness 代码：打造「薄内核 + 厚创作上下文」的 Personal Creative Agent](2026-11-30-building-a-thin-creative-agent-harness.md) | Less-is-More 架构减法、防空转熔断与 Skill 安全扫描、盲测公平性（H12–H14）与 Resolve/AE 护城河定位 |

返回总文档地图：[docs/index.md](../index.md)。
