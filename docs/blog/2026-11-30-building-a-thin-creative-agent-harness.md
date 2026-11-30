# 为什么我们删掉了自己 59% 的 Agent Harness 代码：打造「薄内核 + 厚创作上下文」的 Personal Creative Agent

> **日期**：2026-11-30 · **作者**：Iris 产品与工程团队 · **主题**：Agent 架构取舍、Harness 减法、Web-First 与专业宿主协同

在过去一周的真实竞品实测与密集迭代中，我们做了一个看似反直觉的决定：在把一套全新的 Agent Harness 合并进 `main` 之前，**亲手删掉了其中 59% 的代码**（[services/agentHarnessEngine.ts](../../services/agentHarnessEngine.ts) 从 940 行精简至 382 行），同时把研发精力转向了一个听起来“不够性感”、却会在未来三年持续复利的方向——**打通画布、浏览器剪辑台 `Cut` 与 DaVinci Resolve / After Effects 的真实创作上下文**。

这篇文章不打算做功能更新日志，而是像 Anthropic 和 OpenAI 的工程复盘一样，诚实地讲清楚：**我们为什么这么做、为什么明确不做另一些看似“先进”的事，以及我们如何判断哪些代码会随着模型变强而贬值、哪些资产会随着模型变强而升值。**

---

## 一、一次差点走偏的弯路：我们为什么差一点造出第二个通用 Agent OS

在实测了 **Hark Pro** 与 **TapNow Creative OS (`v2.33.2`)** 的真实工作流后，我们直观看到了两类截然不同的能力边界：

- **Hark Pro** 擅长开放式端到端执行（云端独立计算机 + 工具链 + 交付前自检），但缺乏专业视觉空间控制；
- **TapNow Creative OS** 在画布空间协作、规范与记忆隔离上很有启发，但我们在真机压测中也亲眼抓到了一个致命工程事故：其云端沙箱子 Agent 在 15 分钟内无法收敛，**在 0 次生图审批的情况下静默消耗了 48 积分（200 → 152）**，既没有进度熔断，也没有自动止损。

受这些观察刺激，我们的第一反应和绝大多数工程师一样——**写一套“大而全”的 Agent Harness**：

- 10 状态长时任务状态机（`PLANNING / RUNNING / VERIFYING / RETRYING / ...`）加独立持久化表；
- 基于正则规则的三层能力路由器（把用户指令强行分类到 `fast_path / skill_path / open_ended`）；
- 一套内置的多 Agent 拓扑调度规划器；
- 甚至一度考虑同时适配三套开源重型 Runtime（QwenPaw + Codex App Server + 全家桶外部执行器）和跨平台 OS 级沙箱。

在代码写完、单测全绿、准备提交的那一刻，我们停下来问了自己一个**产品负责人必须回答的问题**：

> **我们在做的，究竟是一个面向超级个体的 Personal Creative Agent，还是下一代云计算多租户通用 Agent 基础设施？**

Anthropic 在 *Scaling Managed Agents* 和 *Harness Design for Long-Running Application Development* 里已经给出了极具穿透力的实验结论：

1. **Session / Harness / Sandbox 分离**解决的是云厂商运营成千上万个多租户容器时的扩缩容与凭据隔离问题，而不是提高个人创作软件审美或剪辑智商的银弹；
2. 随着前沿模型（如 Opus 4.6 级别）持续变强，工程师早期为“哄着弱模型干活”写死在代码里的复杂流程树、强制 Sprint 拆分和硬编码路由，不仅不会加分，反而会迅速沦为 **dead weight（死重）**，甚至反过来**锁死更强模型的自主判断能力**（Anthropic 称之为 *Harness Shrinkage*）。

用最朴素的一句话区分研发投入的长期价值：

| 随着模型变强而 **贬值** 的代码（尽量做减法） | 随着模型变强而 **升值** 的资产（重仓做加法） |
| --- | --- |
| 硬编码意图路由正则与固定流程树 | **真实创作上下文**（画布空间拓扑、选区坐标、Resolve 时间线、AE 合成与色域） |
| 为弱模型兜底的 10 状态微操状态机 | **可编辑、非破坏性媒体产物**（保留原图、可回滚代码动效、Media Pool 候选） |
| 为了“展示多 Agent”而强拆的上下文传话链 | **高信噪比确定性工具**（零漂移局部修图、三底抠图质检、Rec.709 曝光分析） |
| 在浏览器产品里重复造云端 OS 沙箱 | **用户掌控的规范与可复用的创作 Skills**（含明确权限与安全边界） |

想透这件事之后，决策变得无比干脆：**删掉自己刚写完的 558 行重脚手架，回到 `Less is more`。**

---

## 二、我们留下了什么（薄守卫），以及为什么只留这三样

Iris 的内置 Agent 本身就建立在极简可扩展的 `@earendil-works/pi-agent-core` 之上，同时又已经具备外部 Coding Agent（Claude Code / Codex / OpenCode / DSH）的 CLI 与 MCP 接入能力。**我们不需要在 Iris 内部再写一个 Codex。**

在极薄的 Pi 内核上，我们最终只保留了 **3 个不干涉模型正常推理、只在硬边界兜底的薄守卫**：

### 1. 允许自主换招的防空转熔断（`AgentLoopGuard`）
挂在 [browserAgentKernel.ts](../../services/browserAgentKernel.ts) 的 `beforeToolCall` / `afterToolCall` 上，专门防范 TapNow 实测中那种“15 分钟静默烧额度”的失控循环：
- 同一工具 + 相同参数重复 3 次 → 熔断；
- 长期零产物、零状态推进 → 熔断；
- **关键细节：连续报错时只拦截继续死磕同一个失败工具，明确放行模型自主切换到替代工具**。好 Agent 遇到工具失败应该先自己换路，而不是动不动停下来问用户“下一步怎么办”。

### 2. Skill 导入与编辑期安全扫描（`scanSkillSafety`）
参考 QwenPaw Skill Scanner 的准入思路，在 Skill Hub 安装（[skillHubClient.ts](../../services/skillHubClient.ts)）、本地 Skill 保存（[useUserSkillsStore.ts](../../stores/useUserSkillsStore.ts)）和编辑器界面（[skillHubParts.tsx](../../components/agent/skillHubParts.tsx)）中实时拦下提示词注入、`budgetConfirmed: true` 绕过付费闸门、`allow-same-origin` 沙箱逃逸与危险 Shell。它只守安全红线，不约束正常创作方法论；同时支持识别显式禁止语句（例如规范里写 `NEVER include allow-same-origin` 不会误报）。

### 3. 客观交付验收与防作弊检查（`evaluateDeliverableDoD`）
“模型不再调用工具”绝不等于任务达成；同样，“蒙版外 0 像素漂移”如果靠“什么都不改、原图直接交差”也能拿满分。因此我们在验收器与 `CreativeBench v4` 中加入了 `ANTI_CHEATER_NO_EDIT` 硬校验，并引入 **3 组此前从未用于调参的未见纹理盲测（`H12`）**：
- 水平橡木纹烧痕修复：蒙版内 RGB MAE `55.96 → 1.93`（100% 去污，蒙版外严格 `0px` 漂移）；
- 2D 蓝米棋盘格紫红墨渍：MAE `36.98 → 7.09`；
- 暮色平滑渐变黑划痕：MAE `13.85 → 0.01`。

同时，我们在 [eval/creative-benchmark.mjs](../../eval/creative-benchmark.mjs) 中写死了**公平性披露字段（`fairnessDisclosure`）**：严格区分单工具离线本地耗时（`algoOrHarnessMs`）与包含 LLM 推理的端到端耗时，**绝不拿毫秒级本地函数耗时去碰瓷 Hark Pro 或 TapNow 的全链路云端推理耗时**。

---

## 三、核心产品取舍：为什么是「线上版为主 + 轻桥接」，而不是强推重型本地 EXE

这也是今天最关键的一次产品架构收口。很多跨端创作工具最后会陷入一个泥潭：**做了一个网页版，又包了一个桌面 EXE，结果两边数据各自存在不同的 IndexedDB / 数据库里，用户一半项目在网页、一半在客户端，研发团队一半精力全花在修“数据同步冲突”上。**

我们的选择很明确：**99% 的用户体验留在 `https://iris.avabbbb.com` 线上版完成，本机只放极轻的伴随桥接，极少数浏览器物理上限才引导本地版。**

### 1. 内置轻剪辑台 `Cut` 与 DaVinci Resolve / AE 不是二选一
- **90% 轻创作闭环 = 线上 `Canvas` + 内置 `Cut`**：Iris 已经内置了基于 WebCodecs / Mediabunny 的浏览器剪辑台 [CutEditor.tsx](../../components/cut/CutEditor.tsx)（实测 3.95s 浏览器直出 1080p H.264 MP4）。生图、局部零漂移精修、抠图三底质检、沙箱动效直出 MP4、粗剪加字幕导出，用户打开网址零下载就能全部走完。
- **10% 专业后期上限 = 线上版 + 官方 API 宿主桥接**：真正的专业剪辑与合成（多轨调色、4K ProRes、AE 合成图层）不应该在浏览器里重造一个达芬奇，而应该**让 Agent 读懂用户在 DaVinci Resolve 和 After Effects 里正在剪什么**。

这次合并里，我们把这条上下文链路往前推了一大步（已实现 & 已验证）：
- **自动宿主上下文感知（零空闲膨胀）**：[hostLink.ts](../../components/workflow/hostLink.ts) 的 `formatStudioHostContextSummary()` 仅在画布真正挂载了 Resolve / AE / Premiere / Photoshop 节点时才向 Pi Agent 注入 3–4 行宿主摘要，普通画布 0 Token 负担；
- **多镜头曝光与色温客观诊断**：新增 `iris_studio_host_context` 工具（[creativeAgentTools.ts](../../services/creativeAgentTools.ts)），内建纯 Rec.709 像素分析器 `analyzeShotsExposureRgba()`，直接算出每个镜头相对时间线中位基准的 **EV 偏差、IRE、高光裁切、暗部死黑与冷暖色偏**——让“帮我查时间线里哪些人物镜头曝光不一致”从玄学盲猜变成精确像素测量；
- **严守官方 API 边界**：在 Resolve 面板新增只读 `flovart:timeline-context`（[integrations/studio/resolve/main.js](../../integrations/studio/resolve/main.js)），在 AE 脚本新增只读 `getCompContext()`（[integrations/studio/after-effects/host.jsx](../../integrations/studio/after-effects/host.jsx)），**绝不逆向读取私有 `.drp` / `.drx` / `Project.db`**，所有回传默认进入安全可审的 `Media Pool` 候选队列；
- **真机实测抓出冷启动断点**：在空浏览器里用 Resolve 的 `Open in Iris` 交接链接实测时，抓出 [WorkflowWorkspace.tsx](../../components/workflow/WorkflowWorkspace.tsx) 在无工程冷启动时早退停在欢迎页的真 Bug 并当场修复，现在首次打开即可自动建工程、挂载 Resolve 节点并亮起底部 Host Strip。

### 2. 如何消灭「线上版 ↔ 本地版」的数据同步烦恼（规划中，基于现有地基）
解决同步最好的办法，是**不要制造两份副本**：
- **访客 / 零安装层（已实现）**：数据直接落浏览器 IndexedDB / OPFS，打开即用；
- **单一数据源层（演进方向）**：基于仓库已有的 [localFolderSource.ts](../../services/localFolderSource.ts)（File System Access API）与可选的轻量本机 Bridge（[agent/index.js](../../agent/index.js) + 已声明 `nativeMessaging` 的浏览器扩展 [extension/manifest.json](../../extension/manifest.json)），让线上版、本地版、Resolve / AE 面板和外接 Codex / Claude Code **共同直读直写用户硬盘上的同一个项目文件夹**（轻量的 `project.iris.json` + 按 SHA-256 索引的原素材目录，大视频绝不复制塞进浏览器数据库）。这样无论你在哪个端打开，看到的永远是同一份真相，不再有“同步”这件事。

---

## 四、我们明确「不做」什么

在 AI 产品狂飙的时期，**克制往往比堆砌更难**。这轮架构收口里，我们把以下边界写成硬约束：

1. **不做多框架重型 Runtime 大杂烩**：不把 Pi 内核换成三套外部框架适配器；外部 Coding Agent 走现有 CLI / MCP 协同，各司其职。
2. **不在浏览器产品里自研跨平台 OS 沙箱**：沙箱是安全机制，不是智商增强器；浏览器内置工具坚持无 Shell、无任意文件读写、代码动效严格 `sandbox="allow-scripts"`（禁用 `allow-same-origin`），任意代码执行交给用户授权的外部 Coding Agent 与受控环境。
3. **绝不削弱权限与预算硬闸**：即使在 `yolo` 模式下，`spend`（付费生成）与 `delete`（删除）硬闸依然不可跳过，无人值守委派回合坚持 fail-closed。
4. **绝不把“当前模型的短板”永久固化进产品架构**：每一轮 RSI 既做加法也做**消融减法（Ablation）**——只要新模型上线后拿掉某个脚手架效果持平或更好，就果断删除。

---

## 五、结语：把大脑留给模型，把最好的工作室交给 Iris

模型厂商会以按季度计的速度不断把“大脑”做强。作为 Personal Creative Agent，Iris 真正的壁垒从来不是比谁写的状态机更复杂、子 Agent 数量更多，而是：

- **能不能一眼看懂创作者画布、剪辑台和达芬奇/AE 里的真实上下文？**
- **能不能在不毁原素材、不乱花钱、不空转烧额度的前提下，直接交付专业级可编辑产物？**
- **能不能让一个超级个体打开网页就能干完 99% 的活，需要重炮时又能无缝把本地专业软件和 Coding Agent 接进来？**

让模型负责变聪明，让 Iris 负责给这个大脑提供世界上最好用的创作空间与专业上下文。接下来，我们会继续沿着这条最薄、也最扎实的主线推进——并坚持每次合并到 `main` 都诚实记录我们的取舍、删掉的代码和真实跑出来的评测证据。
