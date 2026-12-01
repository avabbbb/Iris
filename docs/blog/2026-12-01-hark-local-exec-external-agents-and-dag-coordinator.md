# 拒绝在 `main` 上造第二套轮子：Hark 式受控本地执行、外部 Personal Agent 委派与真正的 DAG Coordinator 收敛复盘

> 发布日期：2026-12-01  
> 视角：产品负责人 & 系统架构师复盘（Anthropic / OpenAI 工程博客风格）  
> 核心原则：**严禁为同一职责维护两套并行系统；把底层能力收敛成端到端闭环，而不是堆叠 80% 完成度的孤立模块。**

---

## 一、为什么这次合入前我们主动舍弃了 60% 的重复代码？

在准备将本次后端集成波次推回 `origin/main` 时，我们拉取了最新主干（`f529a5c4`），发现平行推进的主干已经先一步落地并完成了前端接线：

- `services/openModelRegistry.ts` 已落成四层开放模型能力与适配架构（涵盖 Seedream 5.5 修复、MAGI-2 OpenAPI 导入，且已直接接入 `SettingsPanel.tsx` 与 `PromptBar.tsx`）；
- `services/agentAssetLineage.ts` 的 `sharedAssetPartitionStore` 已直接驱动 `AgentChatPageSidebar.tsx` 的实时「Agent 资产」列表；
- `services/progressiveRegistry.ts`、`services/tsSandboxEngine.ts`、`agent/jianying-draft-reader.js` 与 `extension/background/bridge-heartbeat.js` 已进入主干并通过单测。

**产品负责人此刻最容易犯的错，就是因为自己也写了一套能跑通测试的 `userModelCatalog.ts` 和 `useAgentAssetsStore.ts`，舍不得删，于是硬合进主干造成「双模型注册表 + 双资产 Store」。**

我们严格执行 `AGENTS.md §1.2`（不建第二套 Store / 注册表 / 同步通道），主动丢弃全部重叠实现，仅保留并手术式嫁接了 `origin/main` 上**真正缺失的四块核心拼图**，并且全部直连主干已有权威数据源（`sharedAssetPartitionStore`、`MultiAgentScheduler`、`useCanvasAgentStore`、`applyWorkflowDraftChangeSet`）。

---

## 二、为什么「100 并发上限」不等于「真正的多 Agent Coordinator」？

主干已有的 `services/subagentDelegation.ts` 解决了「把一批相互独立的画布写入并发派发给 2–100 个子 Agent 并微批落盘」的问题。但真实的创作长任务不是平铺批处理，它需要 **Coordinator（总控编排）**：

1. **依赖图（DAG）与动态限流，而不是盲目拉满 100 并发**：
   - `100` 只应作为底层 `MultiAgentScheduler` 的压力测试上限；真实生产里盲目起 100 个 Agent 只会瞬间打穿模型配额与费用预算。
   - 新增 [agentCoordinator.ts](../../services/agentCoordinator.ts) 的 `planDynamicConcurrency()` 先做拓扑分层与环检测（循环依赖直接阻断），再按**独立并行宽度 × 模型配额 × 含付费任务风险上限**动态算出真实生产并发（含付费任务默认动态收敛到 `1–3`，免费本地算子默认上限 `4`）。
2. **停止调用工具 ≠ 任务完成（交付物 Self-QA 与自动切策略恢复）**：
   - 每个子任务执行结束后强制进入 `verifying` 阶段运行真实的交付物验收 `verify()`；一旦验收不通过（例如输出黑帧）或遇到可恢复报错，Coordinator **不会失败两次就把菜单抛给用户**，而是沿有序 `strategies[]` 自动切换恢复策略并记录 `recovery.switched` 事件。
3. **真实事件驱动的空间在场状态 + 中途改需求（Mid-flight Amendment）**：
   - 新增 [useAgentExecutionStore.ts](../../stores/useAgentExecutionStore.ts) 补齐 `Goal → ExecutionTask → MediaJob → ArtifactState` 全生命周期模型，实时发布 `SpatialAgentPresence`（`reading` / `running_tool` / `verifying` / `waiting_approval` / `done` / `failed`）并同步镜像至现有 `useCanvasAgentStore.live`，让画布 Agent 动画由真实状态驱动而非装饰动画。
   - 支持用户中途 `amendGoal()`：取消尚未执行的过期任务、保留已验收资产、无缝追加增量任务。

---

## 三、Hark 式三层执行：如何补齐开放执行而不破坏 Web-First 安全边界？

单纯的浏览器内 TS 沙箱（Tier 1 Fast Path）能以毫秒级、$0 处理图像裁剪、黑场审计与白模渲染，但物理上无法替代需要原生二进制或脚本环境的开放式长尾任务。同时，Iris 坚持 **Web-First + 严禁给内置浏览器 Agent 开任意 Shell** 的底线。

我们因此补齐了 **Tier 2 受控本地执行** 与 **Tier 3 外部 Personal Agent 委派**（均挂载在认证本机 Bridge `agent/index.js` 上，纯网页离线时诚实返回 `BRIDGE_OFFLINE`，绝不伪造）：

| 层级 | 模块与端点 | 安全硬闸 | 产物回流 |
| --- | --- | --- | --- |
| **Tier 2 受控本地执行** | [local-exec-runner.js](../../agent/local-exec-runner.js) + `GET /exec/capabilities` / `POST /exec/run` + [localExecBridgeClient.ts](../../services/localExecBridgeClient.ts) | ① 强制 `approved: true`（未批准返回 `403 EXEC_APPROVAL_REQUIRED`）；<br>② 目录沙箱 `assertInsideDir` 阻断 `..` 路径逃逸与 FFmpeg 网络/管道协议；<br>③ 强制 `shell: false` 并从子进程环境彻底清洗全部 `*KEY* / *TOKEN* / *SECRET* / IRIS_AGENT_*`；<br>④ 30s–120s 硬超时与 256 KiB 输出上限 | 执行完成后自动扫描输出目录，计算真实 SHA-256，自动入库 `agentAssetInbox` 与主干 `sharedAssetPartitionStore`（直接点亮聊天页「Agent 资产」） |
| **Tier 3 外部 Personal Agent（BYOA）** | [external-agent-bridge.js](../../agent/external-agent-bridge.js) + `GET /external-agents/status` / `POST /external-agents/delegate` | ① 强制 `approved: true`（`403 DELEGATION_APPROVAL_REQUIRED`）；<br>② 剔除 Iris Bridge 内部 Token，仅保留用户本机合法 CLI 登录态；<br>③ 写入 `.iris-task-context.json` 移交项目血缘上下文 | 真实探测本机安装的 `codex-cli`（支持 `codex-app-server` 与 `codex-exec-jsonl`）与 `claude` CLI；执行后自动回收 `iris-outputs/` 产物入库 `Agent Assets` |

此外，在 [creativeAgentTools.ts](../../services/creativeAgentTools.ts) 中：
- `commitNodesViaAuthority()` 落盘任意确定性创作节点时自动向 `sharedAssetPartitionStore` 注册，消除「画布产了图、聊天页资产栏看不见」的断层；
- `iris_canvas_lineage` 补齐 `sync_bridge_assets`（`read`）与 `promote_agent_asset_to_canvas`（`write`），打通 **Chat / 本地 FFmpeg / 外部 Codex → `sharedAssetPartitionStore` → 一键推上画布（零重传）** 的完整闭环；
- 新增零依赖共享宿主心跳与动作轮询连接器 [bridge-heartbeat.js](../../integrations/studio/shared/bridge-heartbeat.js)，供 Resolve 与 Adobe AE 面板接入 `CreativeHostBridge`。

---

## 四、真实证据、踩坑与诚实边界

### 1. 本次实测通过的证据（`tests/localExecAndCoordinatorE2E.test.ts` 等 8 个测试套件）
- **本机真实工具链探测与实跑**：在当前 Windows 开发机实测探测到真实 **`ffmpeg 9.0.2`**、**`node`** 与 **`codex-cli 0.172.0`**（支持 `codex app-server` + `codex exec`）；`python`（Windows Store 占位符）与 `claude` 均诚实报告 `installed: false`，绝不误报；
- **真实子进程安全与回流验证**：启动真实 `agent/index.js` 子进程，验证未批准执行返回 `403 EXEC_APPROVAL_REQUIRED`、`../escape.js` 返回 `403 PATH_OUTSIDE_AUTHORIZED_DIR`、子进程 `process.env` 中敏感密钥变量数为 `0`、真实 `ffmpeg` 生成的 `shot_001.png` 自动计算 SHA-256 进入 `sharedAssetPartitionStore` 并经 `promote_agent_asset_to_canvas` 成功写入画布节点；
- **Coordinator 闭环验证**：验证环检测、付费任务动态并发收敛至 `3`、首版黑帧触发 QA 驳回并自动触发 `recovery.switched` 切换策略二验收通过、中途 `amendGoal` 取消过期任务并完成增量竖屏裁切，以及 `SpatialAgentPresence` 同步映射至 `useCanvasAgentStore.live`；
- **Resolve / AE 面板连接器验证**：`createStudioBridgeConnector()` 与真实 `agent/index.js` 完成双宿主心跳及 `import_media_pool_candidate` 往返确认；
- **全量回归与门禁**：`npx tsc --noEmit` 0 错误；`npm run build`、`npm run ext:build`、`npm run studio:build`、`npm run docs:check`、`npm run version:check`、`npm run release:red-team`、`npm run release:secret-audit`（0 findings）全部通过。

### 2. 仍诚实标注为 `NOT_RUN locally` 的边界
- **DaVinci Resolve Studio 21.1 / Adobe After Effects / 剪映商业软件真机实测**：当前开发机未安装上述商业软件，宿主侧仅完成协议、连接器、构建包与真实本机 Bridge 往返验证，商业宿主真机认证严格标注为 `NOT_RUN locally`；
- **外部 `codex exec` 实盘大模型推理耗费**：本次自动化单测对 `codex` 版本与 `app-server` 能力做了真实二进制探测，而任务委派单测采用本地可控子进程脚本验证 `.iris-task-context.json` 写入、JSONL 事件流解析与 `iris-outputs/` 自动回收，未在 CI 单测中消耗真实云端额度。
