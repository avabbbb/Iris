# 打穿最后一公里：渐进式 ToolSearch / SkillSearch、零 Eval 高速 TS 沙箱、100 并发子 Agent 派发与扩展-宿主双向同步复盘

> 日期：2026-12-01  
> 作者：Iris 产品与系统架构组  
> 状态声明：本文严格区分 **已实现并实测验证**、**NOT_RUN locally（受限条件）** 与 **规划中**。所有性能数据均来自本仓库可复现脚本的当次实测输出，无外推或估算夸大。

---

## 一、为什么要在已有引擎上再打穿“最后一公里”？

在上一轮演进中，Iris 已经完成了前端的极简瘦身（`#/home` 项目首页 + 顶栏 `聊天 · 画布 · 连接` + 图标节点工具条，且聊天与画布共用同一个 `IrisAgentPanel` 实例）以及后端的核心底座（L0–L3 单调前缀 Prompt Cache、`CanvasMutationCoordinator`、`MultiAgentScheduler`、`DualAssetPartitionStore`、`iris.adapter/1`）。

但拿真实生产场景与竞品实测（TapNow `v2.33.2`、Hark Pro）逐项核对代码时，我们拒绝把“写完但没接线的孤立模块”冒充成已可用能力，暴露出了 5 个真实存在的“最后一公里”断点：

1. **工具与模型工艺是一次性平铺塞进提示词，缺少渐进式 `ToolSearch` / `SkillSearch`**：模型不知道哪类工艺该先用 `$0` 本地零漂移修补、哪类该路由到首尾帧或白模控制，也无法在不击穿 Prompt Cache 前缀的前提下按需发现扩展工具与 Skill；
2. **缺少可比肩本机效率的安全沙箱与程序化批处理（PTC）**：竞品靠云端通用 Python Shell 解决批量截帧、媒体质检与长尾数据处理，但 Iris 是纯静态网页优先的开源产品，**绝不能给内置浏览器 Agent 开任意 Shell 或 `eval()`**——同时传统“100 个文件跑 100 轮 LLM 往返”的时延和 Token 成本又完全不可接受；
3. **总台无法自动拆分并发子 Agent，且画布并发执行器被硬编码锁死在 2**：虽然底层已经写好 100 并发引擎，但 `CanvasSessionRunners` 默认仍是 `CANVAS_RUNNER_MAX_CONCURRENT = 2`，也没有 `iris_delegate_subagent` 把总台任务并发派发并接入 `applyWorkflowMutation` 单一权威；
4. **Web ⇄ 浏览器扩展 ⇄ 本机 Companion ⇄ 专业创作宿主（Resolve / AE / PR / PS / 剪映只读草稿）尚未形成完整双向数据同步闭环**；
5. **聊天页左栏的「Agent 资产」仍是空态占位，`iris.adapter/1` 只有干跑校验而无实盘执行路径**。

本文复盘我们如何在**零新增重复所有者（Single Source of Truth）**、**零破坏前端极简视觉与安全硬闸**的前提下，把这 5 处断点全部接通到最新 `main`（`65390b80` 之后）。

---

## 二、核心架构决策：为什么这么做，为什么刻意不那么做

### 决策 1：用「零 Eval TypedArray 缓冲池 TS 沙箱 + 受控 Companion FFmpeg 白名单」替代任意 Python Shell

- **为什么不照抄 Hark 的通用云端 Python 容器？**
  1. **部署现实（AGENTS.md §1.4）**：Iris 网页版是纯静态站 + 无状态 Cloudflare Worker，没有云端业务容器集群，用户零成本开箱即用；
  2. **安全硬红线（AGENTS.md §5）**：内置浏览器 Agent 绝不能拿到 `eval()`、`new Function()`、`allow-same-origin` 或任意 Shell；
  3. **真实竞品实测证据**：我们在同等本地素材（`Burnice.MP4` 30fps + `Astra.mp4` 100fps）对比中实测，Hark 云端执行视频合并与导出耗时 **61.1 s**，而本地确定性 FFmpeg 白名单仅耗时 **897 ms（68.1× 更快 · $0）**。
- **我们怎么做的（已实现 & 已验证）**：
  - `services/tsSandboxEngine.ts` + `services/memoryOptimizer.ts`（`TypedArrayBufferPool`）：热路径像素/亮度/黑场/蒙版零漂移验收全部在池化的 `Uint8ClampedArray` / `Int32Array` 上零分配运行，严禁任何动态代码执行（传入 `evalCode` / `jsCode` / `shellCommand` 直接返回 `SANDBOX_ARBITRARY_CODE_BLOCKED`）；
  - `executeProgrammaticBatch`（PTC）：把 100 段视频的 10-bit 4:2:2 / 奇数尺寸兼容审计压缩为 **1 轮工具调用**，只向模型返回聚合统计与失败切片；
  - `evaluatePreDeliveryQaGate`：落地 Hark 式交付前自动 Self-QA 门禁，检出黑场、蒙版外像素漂移、0 字节损坏或 10-bit 4:2:2 异常时返回 `force_rework_1_round` 与精确修复指令。

### 决策 2：渐进式 `ToolSearch` / `SkillSearch` 与模型工艺能力卡，严守 L0/L1 前缀缓存零击穿

- **为什么不能在每次搜索后改写系统提示词？**  
  一旦往系统提示词里拼接“本次搜到的工具”，就会立刻击穿 Anthropic / OpenAI / DeepSeek 的 Prompt Cache 前缀，把之前辛辛苦苦做到 100% 的前缀稳定性打回 0%。
- **我们怎么做的（已实现 & 已验证）**：
  - `services/progressiveRegistry.ts` 建立 4 层能力目录（`atomic` / `composite` / `skill` / `app`）+ `ToolUseExample[]` + 7 张中文模型工艺能力卡（原地零漂移、首尾帧、多参考全能一致性、白模深度控制、棚拍三底抠图、10-bit 4:2:2 兼容、专业宿主与剪映只读桥接）；
  - 注册阶段预构建中英双语（Latin 词 + CJK 2-gram）倒排索引；
  - 接线 `iris_tool_search` 与 `iris_skill_search`（均为只读 `tier: 'read'`），所有检索结果通过普通 toolResult 回流模型上下文，**绝不修改 L0/L1 系统提示词前缀**。

### 决策 3：总台并发派发（`iris_delegate_subagent`）与 100-Agent 接线，绝不建第二套会话库

- **为什么拒绝为多子 Agent 新建独立的会话表或放宽审批模式？**  
  新建多 Agent 聊天数据库会导致状态分裂；而让子 Agent 跳过审批则会把付费生成与节点删除的闸门撕开缺口。
- **我们怎么做的（已实现 & 已验证）**：
  - `services/subagentDelegation.ts` 提供 `CoordinatorSubagentDispatcher` 与 `CoalescedCanvasProjectCoordinator`：
    - 复用 `MultiAgentScheduler`（4 优先级车道 + 原子共享预算池）与 `CanvasMutationCoordinator`（不相交写集自动 Rebase + 微批合并），直接落盘到单一权威 `applyWorkflowMutation`；
    - 子 Agent 全程以 `headless: true` 过 `resolveToolApproval` 策略门，任何未授权付费或删除操作**fail-closed 硬拒绝**（`SUBAGENT_POLICY_BLOCKED`）；
    - 每个子 Agent 向总台仅回传 **1 行折叠回执**（`[DONE] role (ms) · summary`），避免 10–100 个子任务把总台上下文撑爆。
  - `components/agent/canvasSessionRunners.ts`：向后兼容默认 `CANVAS_RUNNER_MAX_CONCURRENT = 2`（保证既有单测零回归），同时新增 `CANVAS_RUNNER_HIGH_CONCURRENCY_MAX = 100`、优先级车道排序及可选 `scheduler?: MultiAgentScheduler` 注入，让画布多会话卡安全扩展到 100 并发与共享原子预算控制。

### 决策 4：Web ⇄ 扩展 ⇄ Companion 双向同步与剪映“严格只读”边界

- **为什么剪映只做明文草稿只读，且绝不触碰 Resolve 私有工程库？**
  1. Resolve 明确只走官方 Media Pool `ImportMedia`（`AGENTS.md §5`），绝不解析 `.drp`/`.drx`/`Project.db`；
  2. 剪映本地草稿若被外部写入极易损坏用户工程，且新版加密草稿**绝不破解或逆向**；因此 `agent/jianying-draft-reader.js` 严格只读解析明文 `draft_content.json` / `draft_meta_info.json`，所有本机绝对路径在离开本机前强制脱敏为 `[local:<basename>]`，`CreativeHostBridge` 对 `jianying` 的任何写入动作直接返回 `403 READ_ONLY_HOST`；
  3. `extension/background/bridge-heartbeat.js` + `extension/background/companion-bridge.js` + `agent/companion-native-host.js` + `services/companionExtensionClient.ts` 打通 Web ⇄ 扩展 ⇄ Companion 双向心跳、SHA-256 资产同步、`.iris/agent-inbox/` 监听扫描与安全 FFmpeg 8-bit 4:2:0 转码；未安装扩展时无报错诚实降级为 `pure-web-unavailable`，纯网页版 100% 独立可用。

### 决策 5：活数据点亮「Agent 资产」与 `iris.adapter/1` 实盘执行

- `services/agentAssetLineage.ts` 为 `DualAssetPartitionStore` 增加 `useSyncExternalStore` 订阅接口、IndexedDB（`localforage`）持久化与本机 `/agent-inbox` 同步，导出全局单例 `sharedAssetPartitionStore`；
- `components/agent/AgentChatPageSidebar.tsx` 在**零改动任何 CSS**、**空态文案 100% 不变**的前提下订阅 `sharedAssetPartitionStore`，一旦 Chat、画布 Agent 或外部 Codex/Muse 产生素材，左侧「Agent 资产」卡立即实时显示真实汇聚计数与来源；
- `services/scriptableModelAdapter.ts` 补齐 `executeScriptableModelAdapter` 与 `ScriptableModelAdapterRegistry`：支持同步提取与有界异步轮询（`spec.poll`），强制 `spendApproved === true` 硬闸、`https:`/loopback 校验与运行时 `secretRef` 密钥解析，绝不在配置或日志中落地明文密钥。

---

## 三、实测验证证据（2026-12-01 本机运行记录）

### 已实现并本机实测验证

| 指标 / 验证项 | 复现命令 | 实测结果 |
| --- | --- | --- |
| **Prompt Cache 稳定性与本地编译加速** | `node eval/perf-benchmark.mjs` | 前缀稳定率 **`0% → 100%`**；2,000 次热编译 `137.29 ms → 1.73 ms`（**`79.2×`**，`0.87 µs/turn`） |
| **100-Agent 并发提交与写放大削减** | `node eval/perf-benchmark.mjs` | 100/100 全部提交；写盘次数 `100 → 1`（**`100×` 写放大削减**）；总提交耗时 `1544.25 ms → 14.97 ms`（**`103.2×`**）；原子预算 100 并发竞争 0 超支 |
| **无损内存占用压缩（结构共享 + 缓冲池 + 载荷外溢）** | `node eval/concurrency-and-hark-trace.mjs` | **`27.45 MB → 0.28 MB`（`98.24×` 压缩 / `98.98%` 节省）**；历史快照压缩 `38.13×`，100% 无损回放验证通过 |
| **零 Eval TypedArray TS 沙箱吞吐** | `node eval/concurrency-and-hark-trace.mjs` | 720p（921,600 px）亮度/黑场扫描 **`8.053 ms`（`114.44 MPix/s`）**；拦截任意 `evalCode` / Shell |
| **渐进式 ToolSearch / SkillSearch** | `node eval/concurrency-and-hark-trace.mjs` | 1,000 次中英双语检索 **`26.92 ms`**（`26.9 µs/query`） |
| **PTC 批量编排（100 项 → 1 轮）** | `node eval/concurrency-and-hark-trace.mjs` | 100 段素材兼容审计 **`4.339 ms`**，仅消耗 **1 轮**工具调用（省去 **99 轮** LLM 往返） |
| **总台 100 子 Agent 并发派发** | `node eval/concurrency-and-hark-trace.mjs` | 100/100 子 Agent **`2.27 ms`** 完成并汇总 100 条单行回执 |
| **500 画像真实后端执行 + 6 道商业数据集清洗** | `node eval/persona-dataset-pipeline.mjs` | 500 画像执行 0 报错 → 清洗得 **471** 条高质量无 PII Trace（含 **46/46** 红队安全硬闸 100% 拦下），叠加上游实采 TapNow（136 条）与 Hark Pro（152 条）形成 **759 条** 商业评测集（`eval/datasets/iris-agent-commercial-v1/`） |
| **单元测试套件** | `npx vitest run tests/backendArchitectureV2.test.ts tests/highConcurrencyAndBackendEngines.test.ts tests/canvasSessionRunners.test.ts tests/topViewSwitch.test.tsx tests/chatPageHarkLayout.test.ts tests/agentToolPolicy.test.ts tests/oneWorkspaceAndHostBridge.test.ts` | **7/7 文件 · 66/66 用例全部通过** |

### NOT_RUN locally 与边界声明

- **真实商业后期软件宿主认证（Resolve Studio 21.1 / Adobe AE / PR / PS / 剪映桌面版）**：当前开发机未安装上述商业宿主软件，宿主插件实机端到端认证为 **`NOT_RUN locally`**；当前验证覆盖协议层、路径脱敏、只读硬闸、Native Messaging 4 字节帧与模拟桥接闭环。
- **远端 LLM 供应商服务端 TTFT**：`PromptCacheEngine` 保证本地字节级前缀 100% 稳定并附带 `cache_control` / `prompt_cache_key`，但云端模型网络首字延迟由模型供应商控制，本文不宣称本地算法可直接改写远端推理网络延迟。
- **规划中（未在本轮修改）**：画布自由画笔圈选的前端交互绘制、悬停剪刀剪断连线、设置页用户规范（`我的做法` / `Agent 记下的`）的独立 UI 卡片，仍按前端节奏后续渐进落地。
