# 模块：Generation & Local Runtime

> 状态：**Current truth**。总纲见[总体设计](00-overview.md)。

## 1. 职责

一条生成路径：任务、Provider 路由与适配、费用确认、持久素材、本地控制服务。所有入口（宿主面板、Canvas、Iris、CLI、MCP、Assistant）调用同一个任务函数。

## 2. 当前实现

| 部分 | 位置 | 状态 |
| --- | --- | --- |
| Web 生成入口与生命周期 | `services/aiGateway.ts`（`executeUnifiedIgnition` 内按 route 分派 submit / poll / cancel / reconcile，含 `iris.adapter/1` 实盘执行） | 已实现 |
| 4 层开放模型能力与适配注册表 | `services/openModelRegistry.ts`（`iris.open-model/1`、`iris.open-model-bundle/1`，含 OpenAPI 3.x / Replicate Schema 导入、按渠道覆写、版本回滚、无密钥导出、Coding Agent 适配说明） | 已实现 |
| 正式 Provider 能力与序列化 | `services/providerGenerationAdapter.ts`；共享类型 `services/providerAdapter.ts`；模式词表 12 项（含 `image-inpaint` / `image-layer-split` / `video-edit` / `camera-control` / `motion-transfer`） | 已实现 |
| 用户线路（受限 JSON mapping） | `UserScriptProviderAdapter`、`registerUserScriptProvider()`、`compileIrisAdapterToUserScript()` | 已实现，Experimental |
| 统一 Agent 资产自动回流 | `services/workflowGeneration.ts` → `sharedAssetPartitionStore`（`services/agentAssetLineage.ts`）自动落盘与持久化 | 已实现 |
| 本地 Runtime | `src-tauri/src/runtime/`（tasks、store、registry、runninghub、control_server、worker） | 已实现，部分 Experimental |
| 固定 fixture 生成 | `runtime.test.fixture-image` → `task.get` → `artifact.locate` | 已实现，本地测试通过 |
| 输入整理 | `components/workflow/inputResolver.ts` | 已实现 |

当前 Browser 直连与 Rust Runtime 是两条既有边界，不宣称已统一。

## 3. Provider 协议适配与用户声明（2026-11-27 决定：不内置模型映射）

- **4 层解耦开放模型能力与适配架构（2026-12-01 已实现，`services/openModelRegistry.ts`）**：面向「新模型零等待（New model. No waiting.）」，复用现有 `UserApiKey` / `keyVault` / `routeMappings` / `SettingsPanel` / `PromptBar`（不建第二套配置或密钥库），拆成四层：
  1. **Provider 层**：现有 `UserApiKey` + 本地加密 `keyVault`，明文 Key 严禁写入模型或适配器清单（`SECRET_IN_MANIFEST` 硬拒绝）；
  2. **Model + Channel 绑定层**：按 `(provider, keyId, routeId)` 支持 `channelOverrides[]`，把模型名与中转站渠道能力彻底解耦（例如同一 `flovart:seedream-5.5`，中转站 A 仅开文生图且 0 参考图，中转站 B 开全 4 模式 + 10 图参考，官方线路走完整定义，互不冲突）；
  3. **Capability Schema 层**：`iris.open-model/1` 声明 12 种可扩展模式、typed inputs（`text/image/video/audio/mask`）、Schema 驱动动态参数 `parameters[]`（`enum/number/boolean/string` + `showWhen`）、craftNotes 与版本快照（支持克隆、回滚、恢复默认、无 Key JSON 导出与 OpenAPI 3.x / Replicate 自动推导导入）；同时修复内置 `flovart:seedream-5.5` / `seedream-5-flash` / `seedream-4.5` 能力并取消 `custom` / `openai_compatible` 视频模式硬编码裁剪；
  4. **Execution Adapter 层**：将 `iris.adapter/1` 与 `UserScriptProviderDefinition` 统一接入 `aiGateway.ts` + `workflowGeneration.ts` 实盘执行（同步 + 异步轮询、运行时从 `UserApiKey` 注入密钥、费用硬闸、生成结果自动回流至 `Agent Assets`），并通过 `SettingsPanel` 可折叠「开放模型与能力适配」编辑器与 `PromptBar` 动态参数控件即时联动。
- **协议适配器 vs 用户声明**：代码只保留各协议的请求适配器（OpenAI 兼容、Gemini、火山方舟、Veo、xAI、RunningHub 线路序列化、用户脚本）；每个模型的能力、节点类型、模式、参考上限与价格由用户（或替用户操作的 Agent）经 `iris.service/1` / `iris.open-model/1` 清单显式声明（不含 Key，严禁写秘密字段）。
- **无隐式映射与未知价格必审**：不再新增内置模型表、按模型名猜能力或旧式「模型映射」中心（现有 `routeMapping.ts` / 静态表仅作老用户迁移过渡期遗留）。价格未声明 = 价格未知 → 一律走审批，金额型预算不得放行。Attempt 开始后锁定 Route。
- 用户线路只能访问脱敏 `input`，endpoint 必须 HTTPS 公网，路径限定在同一 endpoint 下，凭据仅在最终请求时注入，不执行任意 JS。
- 当前认证中：RunningHub 协议适配器 + 用户声明的 `routeId`（Beta，待认证）；OpenAI-compatible、Seedance 等为 Experimental。历史线路参考见 [archive 中的 Route Catalog](../archive/2026-10-07/dev/runninghub-route-catalog.md)。

## 4. 任务

最少字段：ID、幂等键与请求摘要、固定输入快照、目标引用、状态、Provider 任务 ID、结果引用、可解释错误。

~~~text
queued → running → completed | failed | canceled
running → unknown_submit（查询原任务，不重提）
~~~

- 请求摘要包含输入文件指纹、时间范围、提示词、参考、模型与参数；UI 布局、混合强度、关键帧不改变摘要。
- 保存实际发给 Provider 的非秘密规范化输入，不只存 hash。
- UI 关闭不取消任务；重启先恢复原任务。首版单机顺序队列，不引入 Redis / 消息总线。
- 费用确认由执行代码校验；调用方传 `confirmed` 不等于已批准。
- 生成计划卡（已实现，`components/GenerationPlanCard.tsx` + `services/uiConfirm.ts` + `services/generationGate.ts`）：付费提交前显示服务 / 线路、模型、规格、任务数、预估额度与“不退款”提示；人、内置 Agent（`AgentConfirmCard`）共用同一计划数据。原设计稿见 [archive](../archive/2026-11-13-design-refresh/2026-11-07-plan-card-design.md)。

## 5. 素材版本

| 字段 | 说明 |
| --- | --- |
| 基本 | ID、来源任务、文件与校验和、尺寸、帧率 / 帧数、色彩与 Alpha（含预乘方式）、配方摘要 |
| `kind` | `overlay`（叠加层，不含源像素）或 `version`（整段新版本） |
| overlay 额外 | 源片段身份、源入点 / 出点、对齐偏移、建议混合模式、Draw 遮罩引用 |

- 先写暂存文件，校验后原子提交到持久目录（内容寻址）；文件齐全才标记完成。
- 引用只保存稳定 ID 与相对路径；不保存临时 URL、Blob URL、base64。
- 被工程引用的素材不自动清理；移动目录后提供重定位并校验内容。
- 统一用整数帧与有理帧率；首版只验证固定帧率 SDR，变速 / 倒放 / HDR / 超长片段未测前明确不支持。

## 6. 本地文件夹与浏览器导入

- 本地文件夹：引用语义（见 Canvas 模块）；使用云端模型时界面需说明原文件会发给供应商。
- 浏览器扩展导入：复制字节到内容寻址 Artifact Store（见 [15](15-web-community-extension.md)）。两者共用下游任务与素材能力。

## 6.1 用量统计（流式与媒体）

> 2026-11-13 由原 `32-stream-usage.zh-CN.md` 蒸馏（原文见 [archive/2026-11-13-design-refresh](../archive/2026-11-13-design-refresh/32-stream-usage.zh-CN.md)）。

| 层 | 实现 | 状态 |
| --- | --- | --- |
| 协议解析 | `services/streamUsage.ts` `createStreamUsageAccumulator('gemini' \| 'anthropic' \| 'openai')`：Gemini 取最后一次 `usageMetadata`；Anthropic 输入取 `message_start`、输出取最后一次 `message_delta`；OpenAI 取末尾 usage chunk | 已实现 |
| 传输 | `services/sse.ts` `readSseEvents`：兼容 `\n\n` / `\r\n\r\n`、跨 read 拼接、`data:` 无空格、`[DONE]` | 已实现；内置 Assistant（`browserAgentKernel.ts`）已迁入 |
| 记账 | `commitStreamUsage`：完成 / 取消 / 出错各结算一次，带 `outcome`；全程无 usage 只调用 `recordUsageMissing` 计次数，**不按字符数估算** | 已实现 |
| 策略 | `services/streamUsageOptIn.ts`：Key 级 `passive`（默认，不改请求）/ `request`（加 `stream_options.include_usage`）；400 且报错指向该字段时去掉字段重试一次，并在本会话回退 passive | 已实现 |
| 媒体费用 | `services/mediaUsage.ts` 只读汇总 `utils/usageMonitor.ts` 的预估 / 实际费用 | 已实现 |
| 展示 | 设置「用量」页：来源筛选、“N 次流式调用未返回 usage” | 已实现 |
| 托管 Agent | 用量在服务端；客户端只预留 `usage` 事件解析 | 缺口 |

## 7. 不做

第二份调度器（Rust 与 Node 各一套）；为单步效果强制 ProductionSpec / StageRun；云端生成中转；手写编解码器。

## 8. 已知缺口

- CLI → 宿主的同机二进制交接：当前 Workspace Adapter 为 JSON / SSE，请求体整体缓冲 36 MiB，不能运输大视频。
- 无 UI 独立启动 Runtime 与所有前端 Provider 等价，未完成。
- 稳定面尚未暴露 `task.inspect` / `task.resume` 与费用确认参数。

## 9. 验证

Provider resilience 与 wire 测试（Fake Provider 只证明协议）；真实 Provider 分别验证扣费、429、取消、unknown-submit；Runtime：`cargo test --manifest-path src-tauri/Cargo.toml`。
