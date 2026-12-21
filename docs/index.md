# Iris 文档地图

四类：**current truth**（当前产品与系统的唯一依据）→ **提案 / 计划**（未接受或进行中）→ **指南与记录**（使用、进度、质量记录）→ **归档**（只读历史）。支持等级只看 [SUPPORT_MATRIX](../SUPPORT_MATRIX.md)；AI / 自动化开发约束见 [SOUL.md](../SOUL.md)、[AGENTS.md](../AGENTS.md)（SOD 流程）与 [dev/project-rules.md](dev/project-rules.md)（Iris 细则）；项目认知入口 [MEMORY.md](MEMORY.md)。

产品地图：**Iris** 是 Web-first、Local-enhanced 的开源无限画布创作工作台与 Personal Creative Agent（2026-11-20 由 Flovart 更名）。顶栏三个入口 **聊天｜画布｜连接**（Chat · Canvas · Connections，2026-12-01 起）：聊天是 Canvas 右侧 Assistant Drawer 里同一个内置 Agent 对话的整页视图（同一会话，聊天与画布共享数据）；画布是无限画布、生成节点与 Workflow；连接是 Runtime / Provider / 专业宿主连接（Iris Connect）/ One Workspace / 外部 Harness / Skill 的连接与状态中心。Cut（浏览器剪辑器与故事版）已无入口，代码保留未挂载。详见 [00](design/00-overview.md) §3。

## 1. Current truth（`docs/design/`，上限 12 份，见 [project-rules §8](dev/project-rules.md)）

| 文档 | 内容 |
| --- | --- |
| [00 总体设计](design/00-overview.md) | 一句话定位、三个 surface 与状态权威、设计原则、关键决策（含历史 ADR 摘要）、状态归属、路线图 P0–P5、对外口径、术语、品牌兼容标识 |
| [01 交互设计](design/01-interaction.md) | 交互与行为：三条总规则、状态模型、核心流程、产品地图、当前 Canvas / Cut / Drawer 交互、Spatial Context v1、Proposal / 审片、宿主上下文目标、run / trace、参考先行、交互模式 |
| [DESIGN.md](design/DESIGN.md) | 视觉与动效系统（取自 `styles/`、`components/`）：颜色、字体、间距、圆角、层级与玻璃、组件、奶蛙、Canvas / Cut / Agent 布局、动效、弹性布局 |
| [10 Canvas / Workflow](design/10-canvas-workflow.md) | 可见生产图、mutation、素材语义、分镜 / 锚点 / 拼接等制作机制 |
| [11 Cut 与 Iris Creative AgentOS](design/11-iris.md) | 现有架构（Canvas / Cut / Agent / Drawer / Runtime）与标注清楚的路线：Spatial Context、Creative Proposal、Resolve、Skill Distillation |
| [12 Agent](design/12-agent.md) | Skill + CLI、MCP 投影、Agent 连接与状态中心、内置 Agent、安全边界 |
| [13 Generation & Runtime](design/13-generation-runtime.md) | 一条生成路径、Provider 路由、任务与计划卡、素材版本、流式与媒体用量 |
| [14 Creative Hosts](design/14-creative-hosts.md) | 宿主优先级（Resolve 首发）、Resolve 产品流程、原生效果（AE / PR / PS / OFX）、当前源码与缺口、宿主上下文连接器（设计目标） |
| [15 Web, Community & Extension](design/15-web-community-extension.md) | 网站后端（现为全静态 + 无状态 Worker）、社区、浏览器导入扩展、安装与发行 |
| [20 质量与治理](design/20-quality-and-governance.md) | 证据分级、评测、文档结构与规则 |
| [references.md](design/references.md) | 设计参考登记：哪个部件借了哪件外部作品 |

[16 Agent 视频流水线](design/16-agent-video-pipeline.md) 已是归档存根（代码注释仍引用该路径），全文见 [archive/2026-11-24-agentos-alignment](archive/2026-11-24-agentos-alignment/16-agent-video-pipeline.md)。

架构决策：[ADR · Cut 视频编辑器引擎](adr/cut-editor.md)（Mediabunny + OpenCut classic UX，2026-11-20 accepted）；[ADR · 代码库架构降熵、分层边界与自动化门禁](adr/anti-entropy-architecture-governance.md)（0 循环依赖、分层门禁与读命令 SSoT，2026-12-02 accepted）。

实现附录（在代码目录内）：[Resolve 21.1 Product & UI Spec](../integrations/studio/resolve/PRODUCT_UI_SPEC.md)、[Studio host packages](../integrations/studio/README.md) 与各宿主 `*_REAL_HOST_CHECKLIST.md`、[Workflow CLI](../skills/iris/commands/workflow.md)、[数据存储](content/docs/backend/backend-database.mdx)、[DSH 插件](../dsh-plugin/README.md)、[浏览器扩展](../extension/README.md)。

## 2. 提案与进行中的计划（不是 current truth）

| 文档 | 状态 | 内容 |
| --- | --- | --- |
| [多模态 AIGC 评测平台](plans/aigc-eval-platform.md) | 进行中（M0 已在 `eval/aigc/`） | L4 题库、生成 / 评分 Schema、客观轨 grader、结果库；口径以 [eval.md](../eval/eval.md) §4.1 为准 |
| [DSH 工作台](plans/dsh-workbench.md) | 进行中（`dsh-plugin/` 可用，独立仓库 / 市场未开始） | Iris 作为 DeepSeek Harness 工作台，DSH Agent 通过工具操作画布 |
| [Iris V1 收敛与 Harness V3 蓝图](plans/iris-v1-convergence-and-harness.md) | 进行中（纯后端核心与渐进式发现/沙箱/子 Agent 派发已落地） | V1 产品形态冻结、TapNow/Hark 竞品拆解（严格区分已验证与推断）、4 层能力体系、PTC 与自主升级规范 |

（注：旧版录屏伴生工具草案 `recordly-capture-hub.md` 已于 2026-11-30 归档至 [archive/2026-11-30-positioning-reset](archive/2026-11-30-positioning-reset/)。）

## 3. 指南与记录

项目管理（内部）：[项目进度 PROJECT.md](PROJECT.md)（进行中 / 待用户决定 / 已完成 / 已知问题）· [决定日志 decisions.md](decisions.md) · [阶段报告 reports/](reports/2026-12-04-logo-tutorial/README.md)（HTML 版规范 [REPORT_STYLE.md](reports/REPORT_STYLE.md) + [模板](reports/_template/report.html)） · [操作录屏 media/](media/README.md) · [素材索引 assets/INDEX.md](assets/INDEX.md)；流程见 [AGENTS.md](../AGENTS.md) §1–§5 与 [project-rules §11](dev/project-rules.md)。

使用指南：
- [评测工作台（连接 → 评测）](dev/eval-review.md) · [自托管 Langfuse（可选）](dev/langfuse-self-host.md)
- [快速开始](overview/quick-start.md) / [Getting Started](overview/quick-start.en.md)
- [Windows 安装](overview/installation.zh-CN.md)
- [Agent Skill 使用](overview/skill-guide.md)
- [新用户操作手册](overview/user-manual.zh-CN.md)

进度（对外页面）：
- [当前功能](content/docs/overview/features.mdx) / [Features](content/docs/overview/features.en.mdx)
- [后续待办](content/docs/progress/todo.mdx)
- [待测试确认](content/docs/progress/pending-test.mdx)

评测与质量记录：
- **工程与产品技术博客（[docs/blog/README.md](blog/README.md)）**：
  - [2026-12-21 装一个技能，缓存掉到 18%：从账单追到第几个 token，再照 Oh My Pi 修好](blog/2026-12-21-prompt-cache-skills.md)：技能目录按会话冻结、绑定技能挪到本轮尾部，DeepSeek 真实重放 18.3% → 98.5%，附 [图文版](blog/assets/2026-12-21-prompt-cache-skills/preview.html)
  - [2026-12-08 Iris 离「超级 Agent」还差几步：逐帧对照 TapNow / Hark](blog/2026-12-08-superagent-gap.md)：13 项差距分 P0–P4，附 [报告](reports/2026-12-08-superagent-gap/README.md)
  - [2026-12-05 66 毫秒：照着竞品录屏一帧一帧调画布手感](blog/2026-12-05-tapnow-canvas-feel.md)：逐帧计数 → 工具条 120ms、选中无光圈、奶蛙悬停会话卡、静止态零虚线、共用可见区；如实记录未完成项。
  - [2026-12-01 只有暗色：像 TapNow 一样，Iris 不再有浅色主题](blog/2026-12-01-dark-only.md)：删掉主题开关与浅色 token、把暗色块并进 `:root`、旧存档迁移、系统浅色下逐像素对比验收
  - [2026-12-01 审美纠偏与浏览器扩展重构：把「开发测试壳」做成真正的 ZZZ 漫画工业风创作台](blog/2026-12-01-zzz-frontend-and-extension-upgrade.md)：5 站实拍对标、画布起始页去双空侧栏与 `zenless.tools`/`zzz-studio.app` 硬件双框卡片重构、首页炭黑金属文件夹与设置页精修、浏览器扩展 ZZZ 暗色升级 + Companion/宿主遥测 + 右键菜单收敛 + 反推路由修复，附 [HTML 可视化验收页](blog/assets/2026-12-01-zzz-frontend-and-extension-upgrade/preview.html) 与真实录屏
  - [2026-12-01 画布去掉左侧图标栏：功能从 logo 渐进展开](blog/2026-12-01-canvas-logo-menu.md)：为什么删栏而不是再收窄、八个动作如何一个不丢地进 logo 菜单、侧栏为什么改成浮层而不是删掉
  - [2026-12-01 首页飞出菜单：圆角矩形触发器与一小撮像素](blog/2026-12-01-home-flying-menu.md)：为什么不用胶囊、像素为什么是确定性的、收回期间如何不挡交互
  - [2026-12-01 拒绝在 `main` 上造第二套轮子：Hark 式受控本地执行、外部 Personal Agent 委派与真正的 DAG Coordinator 收敛复盘](blog/2026-12-01-hark-local-exec-external-agents-and-dag-coordinator.md)：零重复嫁接主干四层开放模型与 `sharedAssetPartitionStore`、Tier 2 受控本地执行（`/exec/run` 真实 `ffmpeg` + 目录沙箱 + 密钥清洗 + 自动回收）、Tier 3 外部 `codex`/`claude` 委派、真正 DAG 多 Agent Coordinator（动态限流 / Self-QA 策略切换 / 空间在场 / `amendGoal`）与 Resolve/AE 共享连接器
  - [2026-12-01 首页拖放目标：一个会张开的文件夹](blog/2026-12-01-home-drop-folder.md)：静止 / 拖入两种姿态、为什么不在 SVG 里做真 3D、拖离闪烁的修复
  - [2026-12-01 首页信息小卡：四个数字，叠在卡里，不挪布局](blog/2026-12-01-home-info-cards.md)：为什么叠在预览卡内而不是卡下、会话数异步占位、「新」徽标的浅色对比度修复
  - [2026-12-01 首页背景：用作品本身当氛围，而不是点阵](blog/2026-12-01-home-hero-backdrop.md)：模糊副本 + `--app-bg` 渐隐、为什么删掉 15fps 的点阵 canvas
  - [2026-12-01 首页文件夹卡：把「一个项目多张画布」放进一眼能看懂的形状](blog/2026-12-01-home-folder-cards.md)：扇面只在选中 / 悬停时出现、为什么扇面放在前后片之间
  - [2026-12-01 暗色成为默认：在用户自己的布局上，只换组件的「材质」](blog/2026-12-01-zzz-dark-default.md)：ZZZ 黑 + 酸性青柠、`--isl-on-accent` 黑字、v4→v5 把旧存档的 system 收成 dark、`styles/zzz.css` 细节词汇（切角 / 斜框 / sticker / 机械动效）不动布局、不学胶囊
  - [2026-12-01 侧栏选中态：压暗、竖条、「新」](blog/2026-12-01-sidebar-active-state.md)：三种状态各用一个最小记号，为什么不用颜色区分会话状态
  - [2026-12-02 先搭奶蛙动画系统，再做新手教程](blog/2026-12-02-naiwa-anim-system.md)：11 种状态的环 / 脸 / 徽标、四档尺寸、身份色环、画布在场层，预览页 `#/naiwa`
  - [2026-12-02 一个项目多张画布，这次在顶栏看得见](blog/2026-12-02-multi-canvas-tabs.md)：真机诊断为什么用户仍觉得只有一张画布、顶栏「项目 › 画布」标签、记住上次画布
  - [2026-12-01 一个项目多张画布：不建项目表，只给画布一个 groupId](blog/2026-12-01-multi-canvas-projects.md)：为什么画布仍是 `WorkflowProject`、迁移为什么不用改写旧数据、删除第一张画布时的项目名交接
  - [2026-12-01 浅色主题换成 Apple glass、胶囊换成圆角矩形：为什么只改 token](blog/2026-12-01-apple-glass-light-theme.md)：暖纸色退役、`--isl-glass-*` 材质与 token 层实底回退、137 处 999px 逐条归类为圆 / chip / 按钮 / 输入框、守卫测试
  - [2026-12-01 项目侧栏：会话目录是投影，不是第二个聊天库](blog/2026-12-01-project-sidebar.md)：侧栏只读 `IrisAgentPanel` 已有的会话列表、未读只在内存、长标题溢出修复
  - [2026-12-01 让输入框把「现在发生了什么」说清楚：语音、审批开关、步骤清单与拖放卡](blog/2026-12-01-chat-composer-voice-approval-steps-drop.md)：语音丝带 + 实时转写（复用 Web Speech API，不冒充电平表）、手动 / 智能 / 自动审批开关映射现有闸门、多步回合的步骤清单与停止、拖放卡复用现有附件入口
  - [2026-12-01 新模型零等待：Iris 四层开放模型能力与适配架构，以及一次诚实的 Prompt Cache 验证复盘](blog/2026-12-01-open-model-capability-and-adapter-architecture.md)：记录 4 层开放模型能力与适配注册表（`services/openModelRegistry.ts`）、Seedream 5.5 能力修复与多渠道解耦、MAGI-2 OpenAPI 3.x 零代码导入、Schema 驱动动态 UI、`aiGateway` 实盘执行 + Agent Assets 自动回流，以及 `promptCacheKey` 接线修复与真 API 探针（`scripts/verify-live-prompt-cache.mjs`）
  - [2026-12-01 打穿最后一公里：渐进式 ToolSearch / SkillSearch、零 Eval 高速 TS 沙箱、100 并发子 Agent 派发与扩展-宿主双向同步复盘](blog/2026-12-01-progressive-tool-search-ts-sandbox-subagent-and-companion-sync.md)：记录 4 层渐进式工具/Skill 发现与模型工艺能力卡、114.44 MPix/s 零 Eval TS 沙箱与 100→1 PTC、总台 `iris_delegate_subagent` 与 100-Agent 并发接线、98.24× 无损内存压缩、Web ⇄ 扩展 ⇄ Companion 双向同步、剪映只读草稿、Agent 资产实时汇聚与 `iris.adapter/1` 实盘执行
  - [2026-12-01 画布 Batch C：让工具退到作品后面](blog/2026-12-01-canvas-batch-c-tools-that-get-out-of-the-way.md)：节点图标工具条 + 截取当前帧（子节点在下方、连线、Artifact Registry）、翻面提示词、圈画标注、偏好卡、多 Agent 在场
  - [2026-12-01 把 Prompt Cache 从 0% 拉到 100%，让 100 个 Agent 在同一张画布上零活锁并发：Iris 纯后端高并发引擎复盘](blog/2026-12-01-prompt-cache-and-100-agent-canvas-concurrency.md)：记录 L0–L3 单调前缀 Prompt Cache、100-Agent 微批合并与不相交自动 Rebase、10-bit/RAW 兼容引擎、Agent 资产血缘收件箱与脚本化 BYOK 适配器（`eval/perf-benchmark.mjs` 实测证据）
  - [2026-12-01 聊天页改成 Hark 式：去掉大卡片，左栏状态卡 + 窄消息列 + 胶囊输入框](blog/2026-12-01-chat-page-hark-layout.md)：同一个面板换版式而不是另做一个聊天页，左栏只放真实状态，顺带修掉气泡里漏出的 `<iris_turn_context>`
  - [2026-12-01 Logo 回到首页：为什么项目首页只有一张卡、一条带、一行字](blog/2026-12-01-project-home.md)：`#/home` 与 `#/app` 同一 App 实例、首页不挂画布、预填不发送 / 改过才交给已有 Agent 会话、点阵 canvas 的省电约束
  - [2026-12-01 顶栏改成「聊天 · 画布 · 连接」：为什么聊天页不是第二个聊天，而是同一个面板换了位置](blog/2026-12-01-chat-canvas-connections-one-panel.md)：同一个 `IrisAgentPanel` 实例在抽屉 / 整页间切换、旧视图值迁移、Cut 与故事版去掉入口
  - [2026-11-30 为什么 Iris 拒绝“网页版 + 桌面版双产品”：Web-First、One Workspace 与本机专业宿主双向桥接的工程取舍](blog/2026-11-30-web-first-one-workspace-and-live-host-bridge.md)：记录 Web-First + Iris Connect 认证双向宿主桥、One Workspace（`iris.workspace/1` + Hybrid Asset ID + 乐观锁冲突合并）、真实 Chrome 实测抓出的 CORS 鉴权头断裂与布局裁切修复
  - [2026-11-30 为什么我们删掉了自己 59% 的 Agent Harness 代码：打造「薄内核 + 厚创作上下文」的 Personal Creative Agent](blog/2026-11-30-building-a-thin-creative-agent-harness.md)：记录 Less-is-More 架构收口、Harness 减法、公平盲测（H12–H14）与 Web-First + Resolve/AE 单一数据源取舍
- [评测体系总说明 eval.md](../eval/eval.md)：五层评测对象、规则 / LLM-as-a-Judge / 实验三层方法、Rubric、归因、上线治理；规则层跑法见 [eval/README](../eval/README.md)；H1–H15 真实创作、宿主桥与治理基准评测见 `eval/creative-benchmark.mjs`
- [2026-12-01 极简后端高并发压测、500 画像评估与商业级 Agent 数据集报告](quality/2026-12-01-minimal-backend-concurrency-and-500-persona-eval.md)：记录 10×+ 无损内存优化、100 并发引擎、500 画像真实后端压测与 759 条无 PII 商业级数据集（含 TapNow 136 条 + Hark Pro 152 条实采）
- [2026-11-30 Hark 实测审计、H1–H7 四方基准与 RSI 决策记录](quality/2026-11-30-hark-creative-benchmark.md)：Hark Pro 四层能力实测、H1–H7（Hark vs 当前 Iris vs Codex CLI vs 优化后 Iris）真实产物对比、失败归因与自主研发 Decision Log（D1–D7）
- [2026-11-30 TapNow 实测审计、假设转化与 Iris P0 落地报告](quality/2026-11-30-tapnow-agent-audit.md)：TapNow `v2.33.2` 零积分实测、6 级上下文治理（H8）、圈选零漂移闭环（H9）、真实零 Key 首体验（H10）与 Decision Log（D8–D11）
- [真实 API 验收步骤](quality/real-api-acceptance.md)：导入 → 计划卡 → 提交 → 查询 → 保存 → 播放 → 导出 → 刷新重读
- 仍含未分诊问题的现场记录（问题进 todo 后归档）：
  - [2026-11-16 Agent 可靠性](quality/2026-11-16-agent-reliability.md)：流式、重试、插话、中止、按节点 rebase；“未完成 / 后续”一节
  - [2026-11-16 内置 Agent 模拟用户实测](quality/2026-11-16-builtin-agent-sim.md)：只经内置 Agent 面板操作的四个场景与问题分级
  - [2026-11-16 会议室现场评测](quality/2026-11-16-meeting-room-field-test.md)：托管站从配 Key 到出图的现场记录与问题清单

法律：[隐私政策](PRIVACY_POLICY.md) / [中文](PRIVACY_POLICY.zh-CN.md)、[服务条款](TERMS_OF_SERVICE.md) / [中文](TERMS_OF_SERVICE.zh-CN.md)、[安全策略](../SECURITY.md)。

## 4. 归档（只读）

[归档索引 archive/README.md](archive/README.md) 逐份列出每个归档文档是什么、为什么归档、被什么取代。按批次：

- [2026-11-30 定位纠偏与过时草案归档](archive/2026-11-30-positioning-reset/)：归档与 Canvas-first 定位冲突的录屏伴生体草案与改名前静态原型。
- [2026-11-24 文档整理](archive/2026-11-24-docs-refresh/)：已修复的 11-15 / 11-16 质量记录、更名前的插件开发日志。
- [2026-11-24 AgentOS 定位对齐](archive/2026-11-24-agentos-alignment/)：旧 11-iris（Personal Agent tab）、旧 01 交互全文、16 视频流水线能力矩阵。
- [2026-11-17 Iris 定位](archive/2026-11-17-iris/)：README 草稿、远景三条产品线。
- [2026-11-16 评测文档蒸馏](archive/2026-11-16-eval-distill/)：11-11、11-12 两份 Agent / 工具链迭代记录。
- [2026-11-13 设计语言与文档树清理](archive/2026-11-13-design-refresh/)：30 / 31 / 32 号设计、LibTV 对标、计划卡设计稿、0.3.0 内测清单等。
- [2026-10-19](archive/2026-10-19/)：Beta 评估。
- [2026-10-07 重构归档](archive/2026-10-07/)：旧主设计、ADR、开发契约、品牌迁移、维护资料、RC 证据。

历史文档、旧报告与 Git 历史只解释“当时为什么”，不能推翻上面的 current truth。
