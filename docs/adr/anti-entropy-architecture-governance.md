# ADR · 代码库架构降熵、分层边界与自动化门禁

- **状态**：Accepted（2026-12-02）
- **基线提交**：`origin/main` @ `f2beb0c9`（隔离分支 `refactor/anti-entropy-governance`）
- **目标**：在不破坏任何现有功能、数据持久化兼容与对外契约（`AGENTS.md §2`、`§5`）的前提下，将 Iris 演进为 **零循环依赖、权属单一、深模块接口清晰、适合多 Agent 并行演进** 的工程系统，并将所有确立的架构规范转化为基于 TypeScript AST 的机器可执行门禁（`npm run guard:architecture` + `tests/architectureGuardrails.test.ts`）。

## 1. 目标架构分层与依赖方向

```text
types/                 纯跨层类型契约（0 依赖，严禁 import 任何外部目录）
  ↑
utils/                 纯无业务状态工具（仅允许依赖 types/、第三方库、浏览器/Tauri 原语；严禁 import services/ stores/ hooks/ components/）
  ↑
services/              领域逻辑、Provider 适配、Agent 内核、BYOA Link 协议与审批闸门（严禁 import hooks/ 与 components/**/*.tsx）
  ↑
stores/                Zustand 全局 UI/内存投影与协调状态（可调用 services/，严禁 import hooks/ 与 components/）
  ↑
hooks/                 React 钩子（严禁反向依赖 components/）
  ↑
components/            React UI 表面与交互壳（App / Home / Canvas / Chat / Connections / Settings）
```

> **遗留债务棘轮（Ratchet）**：历史上 `components/workflow/` 混放了大量纯 TypeScript 领域模块（`types.ts`、`store.ts`、`media.ts`、`draftAuthority.ts` 等），导致 `services/` 对 `components/**/*.ts` 存在 187 处纯 TS 引用（构成为 `components/workflow/` 182 处 + `components/agent/` 4 处 + `components/reverse/` 1 处；相对 `origin/main` 基线 179 处净增 +8 来自本分支拆环抽离出的纯 TS 叶子模块 `cardWriteGuards.ts`、`projectPatchCommit.ts`、`agentAskForm.ts` 等）。本 ADR 已将 `services -> components/**/*.tsx`（React UI 组件）压至 **0**，并对 `services -> components/**/*.ts` 设下严格零松弛棘轮上限（`<= 187`），只允许随领域目录迁移单调下降，严禁新增。

## 2. 状态所有权地图（22 个 Zustand Store + 持久化权威）

| 权威域 | 唯一权威模块 | 持久化位置 | 角色定位 |
| --- | --- | --- | --- |
| 画布项目与节点图 | `components/workflow/store.ts` | IndexedDB (`localforage`) | 唯一画布文档权威；所有写操作带 `expectedRevision + mutationId` |
| 内置 Agent 会话 | `services/browserAgentKernel.ts` | IndexedDB (`iris.agent.sessions.<projectId>`) | 唯一对话权威；`stores/useAgentSessionDirectoryStore.ts` 仅为其只读投影 |
| 媒体二进制资产 | `components/workflow/storage.ts` + `utils/imageDB.ts` / `mediaDB.ts` | IndexedDB | 持久媒体存储；聊天消息与临时 URL 不是持久产物 |
| 凭据与 API Key | `utils/keyVault.ts` | 本机加密存储 / Tauri Keyring | 唯一密钥权威；CLI / Agent / 中继永远只拿脱敏状态 |
| 工具审批与费用硬闸 | `services/agentToolPolicy.ts` + `services/agentSpendMandate.ts` | `localStorage` (`iris.agent.*`) | `spend` / `delete` 硬闸不可绕过；`yolo` 模式亦不跳过 |
| 后台任务台账 | `services/agentTaskStore.ts`（网页）/ `agent/task-store.js`（本机） | IndexedDB / `~/.iris/agent-tasks.json` | 幂等去重 + `unknown_submit` 保护 |
| 读命令唯一清单 | `tools/iris/link/protocol.js` (`WORKFLOW_READ_COMMAND_LIST`) | 代码常量 | `workflowDispatcher`、`web-workspace`、`agentToolPolicy` 三处共同派生 |
| UI 布局与协调 Store | `stores/useWorkspaceStore.ts`、`useCanvasAgentStore.ts`、`useClipboardStore.ts`、`useAgentGroupInboxStore.ts`、`useAgentConnectionStore.ts` 等 | 内存 / `localStorage` | 仅存界面协调与内存投影，不复制业务文档权威 |

## 3. 已完成治理批次与前后量化对比

| 指标 | 基线（`f2beb0c9`） | 治理后（TS AST 实测） | 变化 |
| --- | --- | --- | --- |
| 循环依赖组（Tarjan SCC） | **10 组（62 文件，含 36 文件巨环）** | **0 组（0 文件）** | **-100%** |
| `utils -> upper-layer` 跨层违规 | 4 | **0** | **-100%** |
| `stores -> hooks/components` 跨层违规 | 3 | **0** | **-100%** |
| `services -> hooks / components/**/*.tsx` | 2 | **0** | **-100%** |
| `types -> non-types` / `hooks -> components` | 0 / 0 | **0 / 0** | 保持 0 |
| `services -> components/**/*.ts` 遗留耦合 | 179 | **187（棘轮锁定 `<= 187`）** | +8（拆环抽纯 TS 叶子） |
| 读命令注册表副本数 | 3 份手写漂移副本 | **1 份权威 (`WORKFLOW_READ_COMMAND_LIST`)** | 归一 |
| 零引用死模块删除 | 4 文件（259 LOC） | 已删除 | `-259 LOC` |
| 基线单测失败数 | 4 套件失败 | **0 失败** | 全绿 |

### Deletion Test 裁决记录

- **已删除（`delete-first`）**：`utils/uiScale.ts`（103 LOC）、`utils/socialPresets.ts`（78 LOC）、`hooks/useCompactViewport.ts`（6 LOC）、`types/collaboration.ts`（72 LOC），合计 **259 LOC**（均经全仓检索 0 调用方、0 测试、0 文档引用）。
- **已合并迁移**：`utils/modelRefs.ts` 迁回其真实所属层 `services/modelRefs.ts`（删除旧路径，全部 7 处调用方同步迁移）；`saveBlob` 下沉至 `utils/blobSave.ts` 供 `utils/` 与 `services/desktopNetwork.ts` 复用；`UserScriptReferenceKind` 与 `ProviderReferenceKind` 统一复用 `services/aiGatewayTypes.ts` 的 `MultimodalSlotKind`。
- **经 Deletion Test 保留的真实接缝**：`agent/skill-package.js` 与 `agent/skill-registry.js`（发包 `prepack` 路径重写接缝）、`services/link/publicStatus.js`（带 `.d.ts` 的 TypeScript 边界）、`components/agent/agentHeaderSlot.ts`（React Context 叶子）、`services/reverse/transcript.ts`（有显式兼容单测）。

### 实测发现并顺手修复的 BYOA Web Link 缺陷（真实 Firefox `iris.avabbbb.com` 联调）

1. **Tool Policy 读命令漂移**：`workflow.media.view`、`agent.task.get`、`workflow.history`（`list_snapshots`）因命令名与工具名失配跌落至 `exec/prompt`，现已从 `WORKFLOW_READ_COMMAND_LIST` 统一派生并对齐（`tests/agentToolPolicy.test.ts`、`tests/architectureGuardrails.test.ts`）。
2. **中继 `HELLO` 活跃项目不同步**：`services/link/webLinkHost.ts` 仅在 WebSocket 初次 `open` 时发一次 `HELLO`，切项目后 `status --target web` 仍报 `projectId: null`；现订阅 `useWorkflowStore` 变化自动同步 `HELLO`。
3. **只读 `agent.sessions` 误报 `AGENT_PANEL_CLOSED`**：改为面板关闭时直读 `listBrowserAgentSessions(projectId)` 返回持久化会话元数据与 `agentReady: false`（`tests/agentLinkCommands.test.ts`）。
4. **`web-workspace.js` `followExecRun` 覆盖外部 `onEvent` 回调**（`tests/linkWebWorkspace.test.ts`）与 **`cli-link.js` `--no-open` 仍打印「正在打开」**（`tests/linkCli.test.ts`）：已修复并补充回归单测。

## 4. 机器可执行防回归门禁

- 命令：`npm run guard:architecture`（[scripts/check-architecture.mjs](../../scripts/check-architecture.mjs)，基于 `typescript` `ts.createSourceFile` AST 扫描，零正则误报/漏检）
- 测试：[tests/architectureGuardrails.test.ts](../../tests/architectureGuardrails.test.ts)（随 `npm test` 自动执行）
- 覆盖规则：0 循环依赖、0 禁止跨层引用（含 `-> hooks/`）、0 暗色退化（剥离 CSS 注释）、`services -> components/*.ts` 棘轮不增长、读命令 SSoT 与 Tool Policy 硬闸一致性。

## 5. 待用户确认事项（未在本分支擅自执行破坏性变更）

以下高影响项涉及产品决策、对外兼容契约或大范围文件搬迁，已登记待确认，本分支严守安全边界未改动：

1. **不可达社区上传链**：`components/community/WorkflowUploadModal.tsx`（204 LOC）+ `components/community/communityStore.ts`（80 LOC）+ `components/landing/communityTypes.ts`（268 LOC），合计 **552 LOC**（无路由入口）——确认是否整链退场。
2. **遗留 `flovart_*` 协议与持久化标识**：依 `AGENTS.md §2` 需独立带数据迁移的 PR，不可在普通重构中改名。
3. **纯工作流领域目录抽离（187 处 `services -> components/**/*.ts`）**：是否将 `components/workflow/` 中的纯 TS 领域模块（`types.ts`、`store.ts`、`draftAuthority.ts`、`ops.ts` 等）整体迁移至独立 `domain/workflow/` 层。
4. **超大文件拆分路线**：`services/aiGateway.ts`（4,515 LOC）、`components/workflow/InfiniteWorkflow.tsx`（4,264 LOC）、`components/agent/IrisAgentPanel.tsx`（2,681 LOC）、`services/browserAgentKernel.ts`（2,562 LOC）——建议按子域逐步拆分，每次独立 PR 验证。
5. **仓库根 `tmp/` 中已追踪的 12 个冒烟截图/脚本/视频文件**：确认是否清理移出 Git 追踪。
