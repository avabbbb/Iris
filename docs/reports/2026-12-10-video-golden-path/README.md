# 视频黄金链路：抽关键帧回执 + 回读 + 幂等（2026-12-10）

分支 `fix/video-golden-path`，基于 `release/0.2.0-interview` @ `e588ac5`（候选分支本身未改，main 未改，未部署、未发版）。

> **口径**：本分支只做**确定性验证**（tsc + vitest）。**真实模型验收由 Codex 另行完成**（Codex CLI 作测试文本模型，经本地兼容适配器接入，真实浏览器内从 Chat 选截帧工具执行，6 秒视频 2s/4s 硬切 → 3 关键帧 + 1 联系表，结果卡列 4 项可点入画布，刷新后 4 个节点 ID 一致无重复）。本分支没有跑任何模型，也没有用 mock 冒充模型实跑。**原生生产 BYOK 未测；Token A/B 未做。**

## 根因

`services/creativeAgentTools.ts` 的 `iris_video_shot_breakdown` 只返回 `contactSheetNodeId` / `keyframeNodeIds` / `manifest`；
`components/agent/agentCanvasResult.ts` 只读 `createdNodeIds` / `nodeId` / `nodeIds` / `affectedNodeIds` / `repairedNodeId` 这类通用字段。
结果：4 个真实产物落到画布，但对话里的「✓ 已放到画布」回执卡不出现。

审计中另发现一处同链路缺口：刷新 / 重开会话后，工具卡由会话快照重建（`IrisAgentPanel.tsx:200 displayMessages`，内核 `browserAgentKernel.ts:1556` 只给 `text`），没有 `detail`，`canvasResultFromTools` 读不到 details，回执在刷新后消失（`AgentToolSteps.tsx:35` 注释也写明「快照恢复的卡片只有结果文字」）。

## 审计表（行号为本分支）

| 环节 | 位置 | 状态 |
|---|---|---|
| Chat 触发抽帧工具 | `services/creativeAgentTools.ts:277` 工具定义；`AgentChatPageSidebar.tsx:219`、`IrisAgentPanel.tsx:2561`、`HarkAgentWorkspace.tsx:579` 为预置提示词，均经文本模型规划后调用 | 已有；**无模型 key 时没有确定性规划器能把自由文本路由到此工具**（`zeroKeyOnboardingRunner.ts` 只有抠图/分诊/代码动效三项） |
| 真实截帧 | 浏览器 `<video>` seek + canvas：`services/videoFrameExtractor.ts`，切点 `services/videoSceneSplit.ts:133`，清单 `services/videoShotBreakdown.ts:106` | 已有 |
| 落盘 + 资产登记 | `createPersistedImageNode`（`ingestWorkflowMedia`）→ `commitNodesViaAuthority`（draft authority + `sharedAssetPartitionStore.ingest`） | 已有 |
| 回执卡 | `AgentCanvasResultCard.tsx` ← `agentCanvasResult.ts:canvasResultFromTools`，挂在 `WorkflowAgentMessages.tsx:206` | **缺：工具不返回 `createdNodeIds`** → 已修 |
| 回执刷新后回读 | `IrisAgentPanel.tsx:200` 快照 → 无 `detail` | **缺** → 已修（从 JSON 结果文字回读） |
| 点回执定位 | `AgentMediaTiles` onOpen → `IrisAgentPanel.tsx:2360` → `WorkflowWorkspace.tsx:552` focusRequest → `InfiniteWorkflow.tsx:1825-1832`（`selectNodes` + `focusNode`） | 已有，未改 |
| 灯箱「在画布上定位」 | `MediaPreviewModal.tsx:143` + `InfiniteWorkflow.tsx:4773` | 已有，未改 |
| 保存媒体 | `InfiniteWorkflow.tsx:4264 onSaveMedia={onSaveWorkflowMedia}` | 已有，与本链路无关，未改 |
| 节点工具条「截帧」 | `WorkflowNodeToolbar.tsx:299`（手动单帧，非 Agent 链路） | 已有，未改 |
| AgentRun 状态 | `agentRuns.ts` / `AgentRunStrip.tsx`：只读运行状态，不承担回执 | 已有，未改 |
| 重开不重复 | 内核对未完成的工具调用补 orphan 结果而不重放（`browserAgentKernel.ts:464`），重开本身不会重跑；但同一 toolCallId 被再次执行时会重复落节点 | **补了按 toolCallId 的幂等** |

## 改了什么（3 个源文件 + 1 个测试）

1. `services/creativeAgentTools.ts`
   - 返回值**新增** `createdNodeIds: string[]`：联系表在前，关键帧按镜头顺序；`contactSheetNodeId` / `keyframeNodeIds` / `manifest` 原样保留。
   - 幂等：每个产物节点写 `metadata.agentResultKey`（`<toolCallId>:<shot_NN>@<代表帧秒,3位>`、`<toolCallId>:contact-sheet`）；同一 toolCallId 重放时直接返回已有节点（`reused: true`，manifest 从联系表节点读回），不再抽帧、不新建。
2. `components/agent/agentCanvasResult.ts`：`detailsOf()` —— 先读实时 `detail.details`，没有时把以 `{` 开头的结果文字当 JSON 回读。只读工具、失败调用、非 JSON 文字照旧不出回执。
3. `components/workflow/types.ts`：`WorkflowNodeMetadata.agentResultKey?: string`。
4. `tests/videoShotBreakdownReceipt.test.tsx`（新）：工具输出 → `agentCanvasResult` 解析出 4 个节点与「已放到画布 · 4 个节点」；现成 `WorkflowAgentMessages` 渲染出 4 张节点卡；快照只有文字时能回读；同一 toolCallId 重放节点数不变、不同 toolCallId 照常新建。

没有新组件、没有新依赖，未动首页 / 底部工具栏 / 缩放 / 小地图。

## 测试

- `tsc --noEmit -p .`：通过（exit 0）。
- vitest 相关 5 个文件 29/29 通过：`videoShotBreakdownReceipt`(3) `agentCanvasResult`(2) `creativeWorkbenchTools`(15) `mediaPreviewModal`(4) `agentRunStrip`(5)。
- 反向验证：把 3 个源文件退回 e588ac5 后，新测试 3/3 失败（缺 `createdNodeIds`、回读为空、重放后 9 个节点）。
- 单测里浏览器媒体能力（解码、seek 抽帧、canvas、拼图）是确定性桩，只验证回执与幂等的接线，不代表真实抽帧。

## 模型实跑 vs 确定性

| 项 | 本分支 | 说明 |
|---|---|---|
| 真实模型 + 真实浏览器从 Chat 跑通 | 否 | 由 Codex 另行完成（见顶部口径），基于其本地补丁 f377bc72，非本分支 |
| 确定性单测 / 类型检查 | 是 | 上节 |
| 本分支 Playwright 端到端（trace / 录屏） | **未做** | 范围按用户要求收窄后停止；已生成的真实编码样片 `vgp-3shots-vp9.mp4`（ffmpeg lavfi 生成，VP9/MP4，640×360，30fps，8.97s，3 镜）未用于 e2e |
| 原生生产 BYOK | 未测 | 无授权 key |
| Token A/B | 未做 | |

## 与 Codex 本地补丁 f377bc72 的差异

GitHub API 查 `f377bc72`：`No commit found`（不在远端任何分支），**无法直接 diff**，以下按「只加 createdNodeIds」的描述对照：

- `services/creativeAgentTools.ts`：两边都加 `createdNodeIds`。本分支额外：`agentResultKey` 稳定 key + 同 toolCallId 重放复用（`reused: true`）。f377bc72 的 `createdNodeIds` 是字符串还是 `{id,title}`、顺序如何，未知。
- `components/agent/agentCanvasResult.ts`：f377bc72 未改（按描述）；本分支加了快照文字回读。Codex 刷新后 ID 一致的结论说明其环境下刷新后节点不重复；刷新后回执卡是否仍显示，Codex 描述未提及。
- `components/workflow/types.ts`：本分支加 `agentResultKey` 字段；f377bc72 无。
- 测试：f377bc72 报「相关测试 17/17」（具体文件未知）；本分支新增 1 个测试文件 3 例，相关共 29/29。
