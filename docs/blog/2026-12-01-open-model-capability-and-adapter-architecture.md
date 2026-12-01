# 新模型零等待：Iris 四层开放模型能力与适配架构，以及一次诚实的 Prompt Cache 验证复盘

> 日期：2026-12-01  
> 状态：**已实现 / 已在本地自动化测试与构建验证**（真实云端 LLM Prompt Cache 命中率与真实付费媒体 API 扣费路径为 **NOT_RUN locally**，下文逐项列出边界）  
> 核心代码：`services/openModelRegistry.ts`、`services/productModelCatalog.ts`、`services/aiGateway.ts`、`services/workflowGeneration.ts`、`services/progressiveRegistry.ts`、`components/SettingsPanel.tsx`、`components/PromptBar.tsx`、`services/browserAgentKernel.ts`、`scripts/verify-live-prompt-cache.mjs`

---

## 一、为什么做这件事：两记来自真实使用场景的当头棒喝

在上一轮把 ToolSearch、零 Eval TS 沙箱、100 并发子 Agent 派发和 Extension/Companion 同步全部打通之后，用户向我们抛出了两个极其尖锐、直接击中产品命门的问题：

1. **工程诚实度问题：「你这 Prompt Cache 怎么测试的？？都没有 API」**  
   说得一针见血。上一轮 `eval/perf-benchmark.mjs` 虽然跑出了 `0% → 100%` 的前缀复用率和 `97.6×` 的本地拼接提速，但那**只证明了本机发出去的请求前缀字节完全一致、本机 JS 拼接更快**——在没有真实 LLM API Key 的环境下，我们**并没有**实测任何云端 Provider（DeepSeek / OpenAI / Anthropic / OpenRouter）服务端返回的 `cached_tokens` / `prompt_cache_hit_tokens` / `cache_read_input_tokens` 或真实网络 TTFT。把「离线前缀稳定性」讲得像「已跑通云端缓存命中」，本身就是不合格的工程叙事。
2. **开放生态生死线：「Seedream 5.5 只能文生图？MAGI-2 发了还要等你们发版？」**  
   检查仓库旧代码后，问题比想象中更扎心：
   - `services/productModelCatalog.ts` 之前把 `flovart:seedream-5-flash` 硬编码死锁在 `modes: ['text-to-image'], maxImageReferences: 0`，压根没有收录 `Seedream 5.5` 的多图参考、局部编辑（`image-inpaint`）与图层拆分（`image-layer-split`）；
   - 同一个文件里，所有 `custom` / `openai_compatible` 视频线路被硬编码裁剪为仅剩 `['text-to-video', 'image-to-video']`，导致用户就算自己配好了支持首尾帧、全能参考、视频编辑、运镜控制、源音频的新模型（如 **MAGI-2**），画布与 Agent 也会把它的高阶模式直接砍掉；
   - 更本质的是现实世界里「**模型名 ≠ 渠道能力**」：同样叫 `Seedream 5.5`，中转站 A 可能只开放了文生图，中转站 B 开放了文生图 + 10 图参考 + 图层拆分，火山官方又有一套独立参数。任何写死在前端代码里的静态模型表，注定永远落后于模型发布节奏，也注定和中转站现实冲突。

产品结论非常明确：**Iris 不能做一个靠开发者手工发版追模型的封闭客户端，必须做到「New model. No waiting.」——用户和 Coding Agent 在不改一行 Iris 源码的前提下，就能覆写任意内置模型能力、按中转站渠道解耦能力，并把昨天刚发布的新模型实时接入画布、Agent 与统一资产回流闭环。**

---

## 二、先还 Prompt Cache 的诚实账：查出真实接线 Bug 并补齐真 API 探针

顺着「没 API 怎么测 Prompt Cache」这个问题回去逐行核对 `services/browserAgentKernel.ts` 时，我们意外抓出了一个**在离线单测里漏掉的真实接线 Bug**：

- `PromptCacheEngine` 已经算出了稳定的 `compiled.promptCacheKey`，`buildBrowserAgentRequestBody` 也已经支持接收 `options.promptCacheKey` 并在 OpenAI 兼容线路上写入 `prompt_cache_key`；
- 但 `BrowserAgentKernel` 构造 `createBrowserAgentStream` 时**漏传了 `promptCacheKey`**！

本次已直接修复这条链路（`services/browserAgentKernel.ts`）：
1. `BrowserAgentKernel` 保存每次编译出的 `lastPromptCacheKey`，并在发请求时透传给 `buildBrowserAgentRequestBody`；
2. 补齐单测断言：OpenAI 兼容线路的请求体真实携带 `prompt_cache_key`，Anthropic / OpenRouter-Claude 线路的系统消息块真实携带 `cache_control: { type: 'ephemeral' }`；
3. 新增真 API 探针脚本 [`scripts/verify-live-prompt-cache.mjs`](../../scripts/verify-live-prompt-cache.mjs)：
   - 复用 Iris 真实的 `PromptCacheEngine` 与 `extractTokenUsage`（`services/tokenUsage.ts`，兼容 OpenAI `prompt_tokens_details.cached_tokens`、DeepSeek `prompt_cache_hit_tokens`、Anthropic `cache_read_input_tokens`、Gemini `cachedContentTokenCount`）；
   - 只要在环境变量中提供 `DEEPSEEK_API_KEY`、`OPENAI_API_KEY` 或 `OPENROUTER_API_KEY`，一条命令即可连续发送 2 轮真实对话，打印服务端返回的 `cachedInputTokens`、缓存命中率与真实网络 TTFT 对比；
   - **当本机没有任何 API Key 时，脚本绝不造假，明确输出 `{ "status": "NOT_RUN", ... }`。**

---

## 三、四层解耦架构：如何让新模型和不同中转站零冲突共存

我们刻意**拒绝**了两种看似省事、实则埋雷的方案：
- **不新建第二套配置中心或密钥库**：所有 API Key 与基础 URL 继续复用现有的 `UserApiKey` + 本地加密 `keyVault`（`utils/keyVault.ts`），绝不在新模块里再存一份明文密钥；
- **不支持任意 JavaScript `eval()` / `new Function()` 适配器**：用户和外部 Agent 编写的适配器一律是纯声明式 JSON 映射（`iris.adapter/1` 或 `UserScriptProviderDefinition`），由固定解释器安全求值。

最终落地在 [`services/openModelRegistry.ts`](../../services/openModelRegistry.ts) 的是**四层解耦架构**：

```text
Layer 1 · Provider          现有 UserApiKey + 加密 keyVault（唯一密钥权威，清单严禁含 Key）
Layer 2 · Model + Channel   (provider, keyId, routeId) 渠道级覆写（同模型在不同中转站能力完全独立）
Layer 3 · Capability Schema iris.open-model/1（12 模式、typed inputs、动态 parameters[] + showWhen、OpenAPI 导入、版本回滚）
Layer 4 · Execution Adapter iris.adapter/1 + UserScriptProviderDefinition 统一接入 aiGateway 实盘执行 + Agent Assets 回流
```

### 1. 为什么 Layer 2（渠道级解耦）是关键

如果只做「按模型 ID 覆写」，当用户同时配置了「中转站 A（便宜，仅开文生图）」和「中转站 B（支持 10 图参考 + 图层拆分）」两个 Key，指向同一个 `flovart:seedream-5.5` 时，要么互相覆盖，要么 UI 允许用户在中转站 A 上传参考图导致 400 报错。

因此在 `OpenModelManifest.channelOverrides[]` 中，我们按精确度优先级 `(keyId + routeId) > (provider + routeId) > (keyId) > (provider)` 解析当前线路的真实能力：
- 同一个 `flovart:seedream-5.5`：切到中转站 A 时 `getRoutedImageModes` 只暴露 `['text-to-image']` 且 `maxImageReferences === 0`；切到中转站 B 时立即解锁全部 4 种模式和 10 张参考图；官方火山渠道无需覆写自动走内置完整 Schema。

### 2. Schema 驱动的动态 UI（严守 Less-is-More）

如果把 12 种模式（含 `image-inpaint`、`image-layer-split`、`video-edit`、`camera-control`、`motion-transfer`）和所有模型特有参数全部硬铺到 `PromptBar`，普通用户的操作栏会瞬间爆炸。

我们的取舍是**按需显现**：
- **生成方式浮层（`components/PromptBar.tsx`）**：始终保持简洁的核心模式列表；扩展模式（如局部编辑、图层拆分、视频编辑、运镜控制、动作迁移）**仅当当前选中的模型声明支持该模式时才出现**；
- **动态参数区（`prompt-dynamic-params`）**：`PromptBar` 通过 `useSyncExternalStore` 订阅 `openModelRegistry`，仅当当前模型/模式在 `operations[].parameters` 中声明了扩展参数（如 MAGI-2 的 `enable_camera_control`、`camera_preset`、`motion_strength`）时才渲染对应控件，并原生支持 `showWhen` 条件显隐；
- **模型适配编辑器（`components/SettingsPanel.tsx`）**：作为「模型映射」页内的单张可折叠卡片（`open-model-studio-card`）接入，默认收起不打扰；展开后可直接可视编辑模式与参考上限、按渠道覆写、一键克隆为新模型、回滚历史版本、恢复内置默认、粘贴 `iris.open-model/1` 或 Replicate / OpenAPI 3.x Schema 自动导入、无 Key 导出 JSON 分享，以及一键复制发给 Codex / Claude Code 的适配说明提示词。

### 3. 四大入口零延迟同步 + 统一 Agent Assets 闭环

一旦用户或 Agent 通过 `openModelRegistry.upsert(...)`（或工具 `iris_media_compatibility` 的 `register_open_model` / `import_openapi_model`）登记新模型：
1. **产品目录与画布设置**：`productModelCatalog.ts` 以 `${runningHubVersion}:${openModelRegistry.getVersion()}` 作为缓存键即时刷新；
2. **Agent 模型目录**：`agentModelCatalog.ts` 与 `iris_workflow_inspect` 立刻拿到新模型 ID 与已配状态；
3. **渐进式 ToolSearch**：`services/progressiveRegistry.ts` 在 `searchTools()` 时动态检索 `openModelRegistry.list()`，Agent 搜「MAGI-2 视频编辑」立刻命中，且**零字节污染 L0/L1 稳定系统提示词前缀**；
4. **实盘执行与统一资产回流**：`aiGateway.ts` 的 `executeUnifiedIgnition` 直接命中 `openModelRegistry.resolveAdapterForKey(...)` 并通过 `executeScriptableModelAdapter` 跑真实提交 + 异步轮询（密钥仅在发请求瞬间由 `UserApiKey.key` 注入）；`workflowGeneration.ts` 在生成完成后自动将新图/新视频写入 `sharedAssetPartitionStore` 并持久化，与 Chat、Canvas、外部 Agent `.iris/agent-inbox/` 形成完整双向闭环。

---

## 四、测试自己抓出来的 3 个真实 Bug

写完代码立刻写端到端测试（[`tests/openModelAndUnifiedLoop.test.ts`](../../tests/openModelAndUnifiedLoop.test.ts)），在跑绿之前直接抓出了 3 个靠肉眼很容易放过的真 Bug：

1. **`providerGenerationAdapter.ts` 的隐式 `else` 兜底陷阱**：旧代码 `capabilityForMode` 在判断完原有 6 种模式后，最后一句直接 `return 'first-last-frame'`。新增 `image-inpaint`、`image-layer-split`、`video-edit` 等 5 种模式后，如果不把这里和 `inputResolver.ts`、`referenceConstraints.ts`、`tools/iris/contracts/service-manifest.js` 同步补齐，任何新模式都会被悄悄当成「首尾帧」并强制要求 2 张图片！
2. **`productModelCatalog.ts` 里的 `Math.max(1, maxImg)` 吞掉了显式 `0`**：当中转站 A 在 `channelOverrides` 里明确声明「仅文生图、`maxImageReferences: 0`」时，旧逻辑 `Math.max(1, maxImg)` 硬把 `0` 抬成了 `1`。修复为优先尊重渠道覆写的显式 `0` 与模式白名单。
3. **`browserAgentKernel.ts` 漏传 `promptCacheKey`**：如第二节所述，离线基准测试因只调引擎类没走内核流函数而漏测，端到端复查时立刻补齐。
4. **全量 CI（3,461 条单测）暴露的 4 份老单测未同步（事后复盘与修复）**：推送后 GitHub Actions 在 3,461 条全量单测中定位出 4 份遗留单测（9 条用例）仍绑定旧行为——`tests/agentConfirmAndNodeTool.test.ts` 未显式传 `includeCutTools: true`、`tests/agentMemoryNudge.test.ts` 与 `tests/browserAgentHarness.test.ts` 仍在 `systemPrompt` 而非每轮 `<iris_turn_context>` 尾包里断言易变提示、`tests/modelManifestFixture.test.ts` 与 `tests/fixtures/builtinModelDeclarations.v1.json` 尚未同步 `flovart:seedream-5.5` / `seedream-5-pro`（10 图）/ `seedream-4.5`（图生图）。本次已同步修复 4 份测试与冻结快照，并在 `browserAgentHarness.test.ts` 顺手加了跨轮 `systemPrompt` 字节级不变断言。

---

## 五、诚实的状态与验证边界清单

| 维度 | 状态 | 证据 / 说明 |
| --- | --- | --- |
| Seedream 5.5 / 5-Flash / 4.5 能力修复与同模型多渠道能力解耦 | **已实现并已验证** | `tests/openModelAndUnifiedLoop.test.ts` 验证 Relay A（仅 t2i、0 参考）与 Relay B（全 4 模式、10 参考）在同一 `flovart:seedream-5.5` 上完全独立 |
| 全新未内置视频模型（MAGI-2）经 OpenAPI 3.x 零代码导入，直通目录 / Agent / ToolSearch / PromptBar 动态参数 | **已实现并已验证** | `tests/openModelAndUnifiedLoop.test.ts` + `tests/productModelCatalog.test.ts` + `tests/modelManifestMigration.test.ts` 全绿 |
| `iris.adapter/1` 经 `aiGateway.executeUnifiedIgnition` 实盘提交 + 异步轮询 + 运行时密钥注入 | **已实现（本地 mock HTTP 验证）** | `tests/openModelAndUnifiedLoop.test.ts` 验证 submit → poll → video blob 全链路且导出清单 0 密钥泄露 |
| 统一 Agent Assets 跨 Chat / Canvas / External `/agent-inbox` 持久化重读闭环 | **已实现并已验证** | `tests/openModelAndUnifiedLoop.test.ts` + `tests/backendArchitectureV2.test.ts` 全绿 |
| `PromptCacheEngine` `promptCacheKey` 与 Anthropic `cache_control` 真实请求体接线 | **已实现并已验证** | `tests/openModelAndUnifiedLoop.test.ts` 断言请求体字段；`node scripts/verify-live-prompt-cache.mjs` 无 Key 时返回 `NOT_RUN` |
| 真实云端 LLM Prompt Cache 服务端 `cachedInputTokens` 与 TTFT | **NOT_RUN locally** | 本机无真实 LLM API Key；已交付 `scripts/verify-live-prompt-cache.mjs` 供持 Key 一键实测 |
| 真实第三方中转站对 Seedream 5.5 / MAGI-2 的线上付费调用与账单核对 | **NOT_RUN locally** | 本机无线上付费中转站 Key；适配执行链已通过 mock HTTP 完整验证 |
| 外部商用宿主（Resolve / AE / 剪映）真机端到端 | **NOT_RUN locally** | 当前环境未安装目标宿主真机实例 |
