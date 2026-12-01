# Iris V1 产品收敛冻结与 Agent Harness V3 架构方案（2026-12-01）

> **状态**：**产品方向冻结（已拍板）+ 纯后端核心原语已落地（零前端 UI 修改）**。严格区分 **已实现 / 已验证 / 合理推断 / 规划中**，不把单次观察过早标注为全系统既成事实。

---

## 1. 产品收敛冻结令（`IRIS MASTER GOAL — Product Convergence & Release`）

- **产品哲学**：**Less is More**。面向超级个体、AI Power Users 与独立创作者的极简、专业、开放 **Agent-native Creative Workspace**（`Your agents. One creative workspace.`）。核心壁垒不是拼算力价格或堆砌功能数量，而是把用户已有的 Personal Agent、模型与本地创作环境连接在同一个空间里，消灭重复劳动与上下文切换。
- **信息架构收敛（规划中 · 前端瘦身目标）**：
  - **首页**：参考 TapNow 极简工业工具美，仅保留新建项目、项目列表、搜索、Skill Hub 与设置（**禁止**案例广场、模板瀑布流、热门模型商城、充值横幅）。
  - **项目内顶栏**：收敛为 **`Chat（Hark 式通用创作执行）｜Canvas（TapNow 式极简空间画布与多 Agent 协作）｜Connections（模型/外部 Agent/本地 Bridge，视使用频次决定是否收进设置）`**。
  - **硬约束**：`Chat` 与 `Canvas` 必须共享同一 Agent Runtime、项目上下文、任务状态、统一资产库（Agent Assets）、记忆与权限闸门；**严禁建设两套割裂的 Agent 产品**。
- **首发（V1）与上线后（Post-launch）范围边界**：
  - **V1 首发闭环**：极简项目首页、Chat、Canvas、真实事件驱动的 Agent Presence、共享 Agent Assets、媒体压缩/转码/兼容转换、Creative Skill Hub、BYOK + 可扩展 Model Adapter（`iris.adapter/1`）、至少一种真实可用的外部 Agent 连接（优先验证 Codex App Server / CLI / MCP）、统一项目上下文与资产回传、轻量本地 Bridge。
  - **Post-launch（不阻塞首发）**：DaVinci Resolve 深度接入、After Effects 工程控制、Obsidian 知识库连接、Blender / ZZZ Studio 式 3D K 帧白模工作流、更多 Personal Agent 连接器、Computer Use、社区 Skill & Adapter Hub。
  - **Cut 处置**：从主导航隐藏复杂独立剪辑页，但**保留底层已开发的媒体/时间线/渲染实现继续开放给 Agent**（删除界面复杂度 ≠ 删除 Agent 底层能力）。

---

## 2. 竞品技术判断校准：严格区分「已验证」与「合理推断」

在吸收 TapNow（`v2.33.2`）与 Hark Pro 实测洞察时，严守以下证据分级，避免后续 RSI 建立在未经证伪的假设上：

| 技术观察 / 判断 | 证据分级与审慎口径 |
| --- | --- |
| 原子 Tools + 按需工具检索（Tool Search） | **高度认可**，与 OpenAI / Anthropic 官方 Advanced Tool Use 推荐一致 |
| Skill 封装垂直领域 SOP、Apps 封装复杂工程能力 | **已验证**（TapNow 官方文档与实测应用商店支持） |
| 服务端 Run 独立于浏览器 & 媒体生成与推理解耦 | **有较强实测证据支持** |
| 子 Agent 上下文隔离（不同 `conversation_id`） | **部分支持 / 隔离深度待验证**：独立会话 ID 不自动等价于零共享上下文 |
| 模型停止 Tool Call 即结束任务 | **仅代表观察到的结束路径**，不能外推为全系统唯一终止机制 |
| TapNow 完全没有熔断机制 | **证据不足（未证实）**：单次 15 分钟未熔断只能说明本次未触发阈值 |
| Hark 强制执行独立质量验收 | **有自检行为，但无法确认是否由 Harness 硬性强制** |
| 75%–85% 上下文水位触发压缩 | **尚未验证（假设）** |

---

## 3. TapNow Creative OS 六大 Agent 架构支柱、3 大实测硬伤与 Iris 差异化

### 3.1 值得 Iris 吸收的 6 大架构支柱

1. **「画布即文件系统 / 共享内存」的节点图（Canvas as Shared State）**：Brief、分镜、图、视频、音频、序列与连线均为 Agent 持久化工作区；Agent 先建占位卡、连线再回填内容（挂 `@原图` 芯片），工具日志折叠为单行人类可读回执（如 `修改画布 1 次，看了 1 张图 · 1s`）。
2. **「总台（Coordinator）+ 具名子 Agent 线程池」**：顶部「总台」按任务耦合度智能决策——强耦合文字任务派单子 Agent 一次写齐防矛盾，独立资产任务才多 Agent 并行；画布上具名彩色精灵飞到目标卡片边缘并显示 6–10 字微状态气泡与虚线指向。
3. **「生成模型 + 沙箱 + 视觉看图 + 工艺法则」混合 Harness**：看图自检定位坐标 + 按需 ToolSearch 与模型工艺能力卡 + 系统提示词内嵌工艺原则（如蒙版外零移动强制回贴原图）。
4. **「双层规范 + 记忆所有权隔离 + 扣费三档闸门」控制面**：`我的做法`（人写只读，Agent 不可改）vs `Agent 记下的`（带标记可删改），单项目 `项目说明` 优先于全局；`手动 / 智能 / 自动` 扣费闸门，实测切到 `手动` 硬阻断付费调用停在画布待确认态。
5. **空间交互原语与无障碍低门槛输入**：底部极简胶囊（附件 / 按住空格说话 / 圈画给 Agent / 添加节点）、按需显示连线、悬停剪刀断线、双面翻转卡、圈画编号与空白澄清（且后端同时传 `nodeId + 原始媒体引用 + 选区坐标 + Mask + 文字`，不只传截屏）。
6. **Skill 生态与 Apps / 连接器商店**：垂直影视/电商 Skill（白模转电影、3D 场景导演、视频复刻、画布复盘）与模板商店。

### 3.2 实测暴露的 3 大硬伤 = Iris 的核心差异化护城河

1. **极重云端推理延迟**：实测写 3 张文字卡 + 1 张待确认卡耗时 >2 分钟（思考 74s + 更新画布 41s），云端 Python 沙箱修领带调参超 10 分钟；同等确定性局部修复/抠图/分诊在 Iris 纯本地引擎仅 **41–48 ms · $0**。
2. **封闭模型与积分体系**：绑定平台内置模型与 Tapies 积分，无 BYOK、无本地免费媒体引擎、无本地 Coding Agent（Codex / Claude Code）双向接入。
3. **默认智能模式下花钱不透明**：未切手动时会私自并行起多张付费候选图并倾倒长段 Markdown 说明卡。

---

## 4. Agent Harness V3 纯后端四大核心升级（已实现 & 已验证）

为补齐上述系统性能力（超越单一 UI 减法），本次在纯后端新增 [programmaticToolEngine.ts](../../services/programmaticToolEngine.ts)，配合既有 [promptCacheCompiler.ts](../../services/promptCacheCompiler.ts)、[canvasConcurrencyEngine.ts](../../services/canvasConcurrencyEngine.ts)、[memoryOptimizer.ts](../../services/memoryOptimizer.ts) 与 [lineageMemory.ts](../../services/lineageMemory.ts)，形成完整工程底座：

1. **四层能力与 Skill 目录（`atomic → composite → skill → app`）+ Tool Search + Tool Use Examples**：
   - 在原子工具与 Skill SOP 之间新增 **`Composite Tools（复合工具）`**（如批量视频抽帧+兼容体检、抠图+合成+三底质检），避免模型反复调用十几个原子工具；
   - Skill 目录规范扩展为 `SKILL.md + references/ + scripts/ + assets/ + evals/`（其中 `evals/` 为 Iris 额外建议的回归评测与评分标准目录）；
   - `FourLayerToolCatalog.search()` 按需检索 Top-K 工具并附带结构化 `ToolUseExample[]` 提升调用准确率。
2. **Programmatic Tool Calling（PTC · 程序化批处理执行器）**：
   - `executeProgrammaticBatch()` 在 **1 次工具调用**内以有界并发（如 16 路）循环处理 100 段视频/素材，自动检查、过滤与聚合，仅向 LLM 返回紧凑汇总指标与失败切片，将 100 轮大模型往返压缩至 **1 轮**（节省 99 轮上下文重传）。
3. **四状态解耦长时任务生命周期（零轮询事件唤醒 + 局部恢复）**：
   - `DecoupledTaskLifecycleManager` 显式拆分 `reasoning_dispatch` / `awaiting_events` / `event_wakeup_review` / `settled`；
   - Agent 派发 10 个视频任务后立刻结束本轮推理（`pollingCallsCount === 0`），由首个完成或失败事件反向唤醒；若 3 个失败，通过 `buildSelectiveRecoveryPlan()` + `retryFailedOnly()` 仅重跑失败的 3 个，保留已成功的 7 个产物。
4. **自主渐进升级策略（替代「失败两次就交还用户」）**：
   - `evaluateAutonomousEscalation()` 实现 **L0 主执行 → L1 确定性参数/格式自修复（如 10-bit/奇数尺寸/坏 JSON 自动修补，$0）→ L2 自主切换未尝试替代工具 → L3 仅在硬边界（`spend_gate` / `delete_gate` / `external_auth_gate` / `ambiguous_intent` / 全部策略耗尽）向用户上报裁决**。
5. **三层记忆分离与统一能力契约**：
   - 明确区分 **`History`（操作历史与回滚）**、**`Provenance`（模型/Prompt/输入/产物血缘，`lineageMemory.ts`）** 与 **`Memory`（经确认沉淀的个人/项目规范与偏好，`agentProjectMemory.ts`）**；
   - 开放 `iris.adapter/1`（`scriptableModelAdapter.ts`）让用户或 Agent 编写自定义中转站脚本，同时由 Iris 统一强制能力声明、输入输出契约、费用硬闸与 `secretRef` 凭据隔离。
