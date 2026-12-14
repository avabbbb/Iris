# 模块：Agent

> 状态：**Current truth**。总纲见[总体设计](00-overview.md)，交互规则见[交互设计](01-interaction.md) §6.2、§6.5。

## 1. 三个不同的东西

| 概念 | 是什么 | 不是什么 |
| --- | --- | --- |
| **外部 Agent 接入** | Codex、Claude Code、OpenCode、WorkBuddy 等通过 Skill + CLI（或 MCP 投影）调用 Iris | 第二套业务实现 |
| **Agent surface** | 顶栏 Agent 连接与状态中心：runtime、模型 / Provider 路由、外部 Agent（Codex、Claude Code、DSH）的发现、准备、健康、每个 Agent 的状态与切换；向 Canvas / Cut 的 Agent 工作流供应模型与连接 | 对话、run 编辑、Tasks / Artifacts 工作区 |
| **画布会话卡 + Canvas Assistant Drawer（内置 Agent）** | 画布上的会话卡是入口与摘要（双击空白「问 Agent」、选中素材「与 Agent 讨论」），Drawer 是同一会话的详情视图：完整对话、工具日志、审批与创作上下文；Agent 页是放大视图（[11](11-iris.md)） | 独立的 Personal Agent 顶栏、第二份 Workflow、第二套会话库、把每次工具调用画成节点 |
| **Cut（当前视频剪辑器）** | 复用 `cutStore` 的编辑时间线与 `iris_cut_*` 工具、支持 UI/Agent 撤销 | 未来独立 Agent、Resolve 工程的复制品 |

三者不复制彼此的 UI、会话、Host picker 或状态。

## 2. 稳定操作面

- 日常：`status`、`workflow.inspect`、`workflow.selection.get`、`workflow.apply`、`workflow.node.run`。
- 委派：`agent.turn` —— 外部 Agent 让内置 Assistant 跑一轮，默认只读、只回摘要（文本 + 工具清单 + draftVersion），同一 mutationId 幂等、一次只跑一轮。
- 连接准备与诊断：`ensure`、`doctor`。
- 生成与素材（宿主路径）：任务提交、`task.get`、`artifact.locate` 等，只有实现、schema、验证齐备后才写进 Skill。
- 命令注册表 `tools/iris/registry.js` 是唯一来源；文档里出现的命令必须在注册表中（`npm run docs:check` 校验）。

命名：产品与 CLI 统一使用 Iris / `iris`（2026-11-20 由 Flovart 更名）。历史宣传片中的 `iris layer.*` 是 2026-10 前旧代号的概念示意，不是可执行命令；以当前 CLI contract 为准。

## 3. Transport

| Transport | 角色 |
| --- | --- |
| CLI + Skill | 默认外部路径（`skills/iris/` 为 canonical，`.agents/`、`.claude/` 为投影快照，不得手改漂移） |
| stdio MCP | 同一 operation contract 的可选投影（`tools/iris/mcp-server.js`） |
| 内置 Assistant | 同一业务能力的 UI 入口 |
| 宿主 native MCP（Resolve 21.1） | 宿主操作由 Blackmagic 官方 MCP 完成，Iris 不复制 |

Transport 只做参数解码、权限上下文与结果编码；不做 MCP → CLI 子进程转发。

内置 Assistant 的内核由 `BrowserAgentRuntime` 按项目持有（`services/browserAgentRuntime.ts`）；面板只是生命周期所有者与订阅者，不再直接构造内核。后续若让外部 Agent 通过命令面委派一轮内置对话，入口必须是这个运行时，而不是 React state。

内置 Assistant（浏览器内核）的 harness：
- **技能按需读取**：系统提示词只带技能索引（`.agents/skills/*` 的 name + description，排除给外部 CLI 用的 `iris`、`open-iris`，它们仍可按 id 读取）；任务命中技能时模型调用内核自带的只读工具 `iris_skill_read` 读 SKILL.md 或 `references/`、`commands/` 下的文件（分页、拒绝越界、会话内去重）。Production Skill 面板里的手动绑定表示「强制使用」：首轮完整读取一次 SKILL.md，不截断。本机 Agent 服务对应接口 `GET /api/skills/:id/file?path=`。
- **上下文压缩与用量可见**：用 pi-agent-core 内置压缩（`services/agentCompaction.ts` 在压缩指令中明确要求保留目标/DoD、授权边界、项目硬规范、已验证失败路径与持久产物 ID）；发送前估算超过阈值（窗口减 max(15%, 16384) 预留）先压缩，请求因上下文溢出失败时压缩后重试一次（拒答、限流不重试）；面板实时显示上下文占用指示条并支持一键手动压缩。压缩只影响发给模型的上下文，面板历史、技能已读列表、项目记忆保留。
- **薄安全与防空转守卫（Less is More，2026-11-30）**：不引入重型状态机或硬编码路由束缚强模型，只在硬边界保留极薄守卫（`services/agentHarnessEngine.ts`）：① `AgentLoopGuard` 在 `beforeToolCall`/`afterToolCall` 拦截 3 次完全重复调用、同工具连续相同报错与零进展空转（且允许模型自主切换替代工具恢复）；② `scanSkillSafety` / `scanSkillPackageSafety` 在 Skill Hub 安装、保存与编辑器中实时拦截提示词注入、`budgetConfirmed: true` 绕过审批、`allow-same-origin` 沙箱逃逸与破坏性 Shell；③ `consolidateMemoryDreaming` 离线去重并清理与用户规范冲突的 Agent 记忆，同时 100% 保护 `author: 'user'` 规范。
- **前缀稳定 Prompt Cache 与 100 并发 Agent 画布引擎（2026-12-01 新增，`services/promptCacheEngine.ts` + `services/canvasConcurrencyEngine.ts`）**：
  - **4 层单调前缀缓存**：`L0`（全局不可变核心提示词 + 静态工具文档 + 静态技能目录）+ `L1`（项目稳定规范/记忆，按 `versionKey` 共享缓存）+ `L2`（按工具名排序、深度规范化并经 `WeakMap` O(1) 复用的不可变工具表）+ `L3`（易变单轮尾包 `<iris_turn_context>`：宿主动态、已读技能、记忆提醒严禁写进系统提示词前缀，彻底消除跨轮击穿）；Anthropic / OpenRouter-Claude 自动附 `cache_control: { type: 'ephemeral' }`，OpenAI 兼容线路由 `browserAgentKernel.ts` 透传 `prompt_cache_key`。**验证边界说明**：`eval/perf-benchmark.mjs` 只验证了**本地离线前缀字节稳定性（0% → 100%）与本地提示词拼接耗时（29.27µs → 0.30µs/turn）**；真实云端服务端 `cachedInputTokens` 与网络 TTFT 需持真实 API Key 运行 `node scripts/verify-live-prompt-cache.mjs`（本机无 API Key 时诚实报告 `NOT_RUN`）。
  - **100-Agent 高并发画布调度与提交引擎**：① `CanvasSpatialIndex` 2D 整数位打包空间哈希网格支持 O(1) 圈选命中检测（空白画布自动触发结构化多选澄清）与无重叠并发占位（绝不移动用户手动摆放节点）；② `CanvasMutationCoordinator` 采用不相交写集自动 Rebase（`touchNodeIds ∩ writtenSinceExpected === ∅`）+ 微批合并提交（100 并发写盘合并为 1 次原子版本递进，写放大降低 **100×**、总提交耗时从 `1542ms → 14.77ms` 提速 **104.4×**），同节点并发写与锁定节点仍严格拒绝；③ `MultiAgentScheduler` 优先级公平调度 + 原子共享费用预算闸门（100 并发竞争预算 0 超支）。
  - **后端媒体兼容、Agent 资产血缘与脚本化 BYOK 适配**（`services/mediaCompatibility.ts`、`services/agentAssetLineage.ts`、`services/scriptableModelAdapter.ts`、`agent/index.js` `/agent-inbox/*`）：提供 `iris_media_compatibility`（10-bit/4:2:2 视频转 8-bit 4:2:0 H.264 计划、超大 RAW/JPEG 压缩与白模参考渲染、干跑校验/登记/列出 `iris.adapter/1` 且硬拒绝明文密钥，实盘运行 `executeScriptableModelAdapter` 强制 `spendApproved` 硬闸与运行时 `secretRef` 注入）与 `iris_canvas_lineage`（导出节点历史提示词/版本血缘供 Codex/Muse/Antigravity 互通、双分区 `sharedAssetPartitionStore` 持久化与 `AgentChatPageSidebar` 实时「Agent 资产」汇聚、圈选空白画布结构化澄清）；`browserAgentKernel.ts` 默认不再注册 11 个 `iris_cut_*` 剪辑工具（仅 `includeCutTools: true` 显式开启）。
- **渐进式发现、零 Eval 高速 TS 沙箱、总台子 Agent 派发与 10× 内存优化（2026-12-01 补齐接线）**：
  - **渐进式 `ToolSearch` / `SkillSearch` + 开放模型动态发现 + 模型工艺能力卡**（`services/progressiveRegistry.ts`、`services/openModelRegistry.ts`、`iris_tool_search`、`iris_skill_search`，`tier: 'read'`）：按 4 层能力体系（`atomic` / `composite` / `skill` / `app`）+ `ToolUseExample[]` + 模型工艺能力卡（原地保真、首尾帧、全能参考、白模深度控制、三底抠图、10-bit 兼容、专业宿主桥接）做中英双语倒排检索；用户在设置中导入或通过 `iris_media_compatibility`（`register_open_model` / `import_openapi_model` / `list_open_models` / `export_open_models` / `rollback_open_model`）登记的全新开放模型（如 MAGI-2）即时进入 `iris_tool_search` 检索面，绝不膨胀 L0/L1 系统提示词前缀（1,000 次检索实测 `26.92 ms`）。
  - **高速零 Eval TS 沙箱 + 程序化工具编排（PTC）+ 交付前 Self-QA 门禁**（`services/tsSandboxEngine.ts`、`iris_ts_sandbox`，`tier: 'read'`）：基于 `TypedArrayBufferPool`（`services/memoryOptimizer.ts`）零拷贝执行像素/亮度/黑场/零漂移验收（720p 实测 `114.44 MPix/s` / `8.05 ms`），严格禁止 `eval` / `new Function` / Shell 逃逸；`executeProgrammaticBatch` 将 100 项媒体兼容审计压缩至 **1 轮调用（`4.34 ms`，省去 99 轮 LLM 往返）**；`evaluatePreDeliveryQaGate` 在交付前拦截黑场、蒙版外漂移、奇数尺寸与 10-bit 异常并返回强制返工 1 轮指令；内置 4 态无轮询长任务生命周期（`DecoupledTaskLifecycleManager`）与 L0→L1→L2→L3 自主升级决策（`evaluateAutonomousEscalation`）。
  - **总台多子 Agent 并发派发与 100-Agent 运行时接线**（`services/subagentDelegation.ts`、`iris_delegate_subagent`、`components/agent/canvasSessionRunners.ts`）：`CoordinatorSubagentDispatcher` + `CoalescedCanvasProjectCoordinator` 直接接入单一权威 `applyWorkflowMutation`，支持 2–100 子 Agent 并发派发、不相交自动 Rebase 与微批合并落盘（100 并发派发实测 `2.27 ms`），返回每条 1 行的折叠回执且在无人值守模式下严格拦截删除/未授权付费（不建第二套会话库）；`CanvasSessionRunners` 保留默认 2 并发兼容的同时，支持接入 `MultiAgentScheduler` 最高扩展至 `CANVAS_RUNNER_HIGH_CONCURRENCY_MAX = 100` 与原子共享预算闸门。
  - **Hark 式受控本地执行、外部 Personal Agent 委派与 DAG 多 Agent Coordinator（2026-12-01 嫁接收敛）**：
    - **Tier 2 受控本地执行**（`agent/local-exec-runner.js` + `agent/index.js` `/exec/capabilities` & `/exec/run` + `services/localExecBridgeClient.ts`）：在认证本机 Bridge 上提供目录受限、强制用户批准（`approved: true`）、`shell: false`、清洗子进程全部 `*KEY*/*TOKEN*/*SECRET*` 环境变量且带硬超时的 `ffmpeg` / `ffprobe` / `node` / `python` 执行，产物自动计算 SHA-256 回收入 `agentAssetInbox` 与主干 `sharedAssetPartitionStore`（直接驱动 `AgentChatPageSidebar`）；已在开发机真实 `ffmpeg 9.0.2` 与 `node` 实测通过。
    - **Tier 3 外部 Personal Agent 桥接**（`agent/external-agent-bridge.js` + `/external-agents/status` & `/delegate`）：真实探测本机 `codex`（支持 `codex-app-server` / `codex-exec-jsonl`）与 `claude` CLI 可用性（Windows 下经 `resolveWindowsCmdShim` / `resolveExternalCliCommand` 将 npm `.cmd` 包装脚本直接解包为 `node <entry.js>` 或原生 `.exe`，全程保持 `shell: false` 零命令注入且不泄露 OS 绝对路径），强制批准；每次委派建独立运行目录 `.iris/runs/<runId>/`（`context.json` 移交项目血缘、`outputs/` 回收产物入库，环境变量 `IRIS_RUN_ID` / `IRIS_TASK_CONTEXT` / `IRIS_OUTPUT_DIR` 指向它们），同一目录并发的多个外部 Agent 互不覆盖任务、不串收产物；本机 Codex 会话经 `agent/codex-threads.js`（`codex app-server` 的 `thread/list` / `thread/read`，只读、现读不落盘）进 `GET /external-agents/codex/threads[/:id]`，`/delegate` 带 `resumeThreadId` 时走 `codex exec … resume <id>` 接着做（仍须 approved）；`agent/index.js` 对 `onIngest` SSE 广播做路径脱敏，`services/localExecBridgeClient.ts` 提供基于 `fetch + ReadableStream` 的 Header 鉴权 SSE 订阅（`subscribeByoaLiveEvents`，Token 严禁进 URL）与带负载校验的 `probeLocalExecutionCapabilities`。
    - **真正 DAG Coordinator 与全生命周期状态契约**（`services/agentCoordinator.ts` + `stores/useAgentExecutionStore.ts`）：在 `MultiAgentScheduler` 之上提供 DAG 拓扑分层与环检测、动态并发计算（生产动态限流 `1–4`，`100` 仅作压测上限）、上下文隔离、交付物 Self-QA 与失败自动切换恢复策略（`recovery.switched`）、中途改需求（`amendGoal`）与恢复（`resumeGoal`），以及同步镜像至 `useCanvasAgentStore.live` 的真实 `SpatialAgentPresence` 事件流。
    - **统一 Agent 资产闭环补齐**：`commitNodesViaAuthority` 自动将画布工具产出写入主干 `sharedAssetPartitionStore`，`iris_canvas_lineage` 新增 `sync_bridge_assets`（`read`）与 `promote_agent_asset_to_canvas`（`write`），免重传直接将 Chat / Local Exec / Codex 资产推上画布。
  - **无损 10×+ 内存优化原语**（`services/memoryOptimizer.ts`）：`StructuralDeltaHistory` + `ByteBudgetMediaCache` + `TypedArrayBufferPool` + `FlyweightStringInterner` + `MessagePayloadCompactor`，在 `eval/concurrency-and-hark-trace.mjs` 基准下实现 **98.24× 内存下降（27.45 MB → 0.28 MB，100% 无损恢复）**。
- **项目记忆与 6 级上下文治理**：内核自带工具 `iris_memory`（add / list / search / delete），按 Iris 项目与跨项目个人维度隔离、存本机 localforage、写入前脱敏密钥 / Token / 密码；`services/agentProjectMemory.ts` 强制区分**人写规范（`author: 'user'`，Agent 只读、越权修改/删除返回 `USER_NORM_PROTECTED`）**与**Agent 学习偏好（`author: 'agent'`，新增个人偏好默认 `pending` 待用户确认）**，并在每轮 `browserAgentKernel.ts` 中按 **1 安全边界 > 2 当前任务 > 3 当前项目规范 > 4 个人手写规范 > 5 Agent 学习偏好 > 6 默认策略** 确定性编译且自动输出冲突裁决。
- **本地确定性创作、宿主上下文与零 Key 首体验**（2026-11-30 新增，`services/creativeAgentTools.ts` + `services/videoShotBreakdown.ts` + `services/localImageProcessing.ts` + `services/assetTriage.ts` + `services/codeProject.ts` + `services/zeroKeyOnboardingRunner.ts`，均经 `gateTool` 与 `agentToolPolicy` 审批）：
  - `iris_studio_host_context`（`inspect` / `analyze_exposure` 为 `read`，`queue_send_to_host` 为 `write`）：读取画布挂载的 DaVinci Resolve / After Effects / Premiere / Photoshop 宿主片段、待回传队列与 `Cut` 时间线摘要；提供纯 Rec.709 像素级多镜头曝光（EV/IRE）与冷暖色偏一致性诊断；支持将达标下游产物安全登记为回传宿主 `Media Pool` 候选；同时 `browserAgentKernel.ts` 在画布存在宿主片段时自动注入精简宿主摘要（普通项目 0 膨胀）；
  - `iris_video_shot_breakdown`（`write`）：视频切镜、非黑稳定代表帧挑选、联系表与节点回写；
  - `iris_local_cutout_composite`（`write`）：纯本地 Alpha 抠图、背景景深合成、方向光调色与三底色边缘质检条（同步以「本地抠图质检 ($0)」复用为画布单图 1 键工具）；
  - `iris_localized_repair_qa`（`write`）：支持直连画布工具条「圈选区域给 Agent」传入的归一化 `region: { x, y, w, h }`，新增 `action="local_repair"` 直接执行本地确定性零漂移纹理修复（`repairMaskedRegionRgba`，蒙版外 `outsideChangedPixels === 0`）+ 红色差异热力图，并在画布框选弹层提供 1 键「本地零漂移修复 ($0)」入口；
  - `iris_asset_triage`（`read`）：基于魔数嗅探、MP4 截断检测、WebCrypto SHA-256 精确去重、JSON 尾逗号修复与偶数尺寸补齐建议的非破坏性素材体检；
  - `iris_code_project`（`diff` 为 `read`，`create/revise/rollback` 为 `write`）：在画布创建/迭代/回滚沙箱 HTML 动画工程节点（`plugin:code-project`，强制 `sandbox="allow-scripts"`，禁用 `allow-same-origin`）；
  - `iris_workflow_history`（`list_snapshots` 为 `read`，`create_snapshot/restore_snapshot/undo/redo` 为 `write`）：把 `draftAuthority` 与 `snapshots` 的无损版本历史暴露给 Agent；
  - 启动页零 Key 真实本地工作台（`WorkflowStartScreen.tsx` + `zeroKeyOnboardingRunner.ts`）：免配置 API Key 即可现场执行本地像素抠图合成、杂乱素材分诊与 v1→v2 代码动效工程，落盘真实可编辑节点（非预制动画）。
- 这些工具属于内置浏览器内核（原任务清单工具已于 2026-11-20 移除，`flovart_todo` 仅为弃用的无操作别名），不绕过 `spend` / `delete` 硬闸，也不给内置 Agent 开 shell 或任意文件写权限。

## 4. 权威与安全

- 修改绑定明确 project / revision；重试使用稳定幂等 ID；未知提交先查询。
- Agent 工具权限 ≠ Provider 费用授权；已确认范围内不重复询问，范围变化重新确认。
- 工具调用先过策略层（`services/agentToolPolicy.ts`）：每个工具按参数声明 `tier`（`read` / `write` / `exec`），结合审批模式 `always-ask` / `write`（默认）/ `yolo`、按工具用户策略和会话授权算出 `allow` / `prompt` / `deny`；`spend`（未被生效付费授权覆盖）与 `delete` 两个硬闸即使在 `yolo` 下也始终强制询问。无人值守委派回合（`headless: true`）采用 fail-closed 并可施加 `maxTier` 硬上限。策略层不重复弹命令面已经发起的确认。
- Skill、日志、连接状态、项目数据不携带 Provider 原始 Key。
- 外部 Agent 不直接写 React store、localStorage schema 或 Runtime 私有数据库。
- 一个 Agent 连接失败不阻塞其他 transport。
- Workspace Lease 有 TTL、续期、过期与接管（见交互设计 §4.3）。

## 5. 宿主中的 Agent（Resolve 首发）

Skill 教 Agent 组合 **Resolve native MCP（宿主状态）+ Iris CLI（生成与素材）**。面板只显示 Agent 活动条与待确认项；对话留在 Agent 自己的界面。

## 6. 状态语义（面向用户）

已准备 / 需安装 / 需登录 / 离线 / 异常，每个配一个动作。内部 Writer、Projection、URL、Token、协议版本只在高级诊断。

## 6.1 多步制作 / Spatial Context（目标与进展）

Canvas、Cut、Drawer 和外部 Agent 通过真实命令操作共享的素材和工程，并引用相同 Runtime Run/Artifact。工具已分阶段实现，真实支持等级以 `SUPPORT_MATRIX.md` 为准；视频流水线早期方案已移至 [历史归档](../archive/2026-11-24-agentos-alignment/16-agent-video-pipeline.md)。

Spatial Context v1 补结构化 Turn Context（真实消息 ID/素材版本）、独立的 Context Card，以及嵌在画布里的 Agent 会话卡（Session 投影：只存 sessionId / entryId 与摘录，默认只把绑定素材交给模型，不交整张画布）；后续 Creative Proposal 在 Canvas/Cut 的现有操作边界构造可审核的目标、Diff 和执行回执。外部 Agent 在画布上只留引用、摘要、回执和产物关系。内置 Agent 不额外获得 Shell、任意文件读写或宿主全局写权限；具体参阅 [11](11-iris.md)。

## 7. 不采用

只有聊天的整页；Production Crew / Director / Operator 强制分层；Host 专属 Workflow store；连接中心与 drawer 同时维护 Host picker；跨 Agent 登录态 / 记忆无损迁移。

## 8. 验证

每个 Agent 单独验证：安装 / 发现、登录态、inspect、mutation、node.run、断线恢复、错项目保护、费用与取消。支持等级只看 Support Matrix。
