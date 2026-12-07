# 模块：Canvas / Workflow

> 状态：**Current truth**。总纲见[总体设计](00-overview.md)，交互规则见[交互设计](01-interaction.md)。

## 1. 职责

Canvas 是空间化的 Workflow 创作面：节点、素材、连线、生成与结果编辑。人和 Agent 操作的是**同一份可见 Workflow**；复杂制作（多镜头、依赖、版本比较）都在这里完成。宿主面板的 “Open in Iris” 落到这里。

不承担：冒充宿主 Timeline / Media Pool；第二套 Workflow；Agent 全页聊天。

## 2. 当前实现（已实现）

| 部分 | 位置 |
| --- | --- |
| 画布与节点 UI | `components/workflow/`（`InfiniteWorkflow`、`WorkflowNode`、`WorkflowToolbar`、`WorkflowNodePromptBar`…） |
| 状态与存储 | `components/workflow/store.ts`、`storage.ts`、`migrations.ts`（localforage） |
| 结构化修改 | `operations.ts`、`operationRegistry.ts`、`agentOps.ts` |
| 输入直连结果 | 无 operation 中间节点：生成记录（能力 / 配方 / takes / 选中）挂在结果节点 `metadata.operation`；`workflowOperationExecution.ts` 直接建结果节点；旧数据 v6 迁移与还原见 `directOutputMigration.ts` |
| 输入整理 | `inputResolver.ts`、`references.ts` |
| 节点插件 | `nodePluginSdk.tsx`（受信任的进程内代码，故障隔离 ≠ 安全沙箱） |
| 本地文件夹素材 | `LocalFolderBrowser.tsx`、`services/localFolderSource.ts` |

节点类型：图片、视频、音频、文本、配置；支持引用、连线、局部媒体工具（ffmpeg.wasm 在浏览器内运行）和可见结果。

已实现：内置 `subgraph` 节点（子画布，`components/workflow/types.ts`、`services/reverse/canvas.ts`）。由 Iris 的逆向拆解工具一键生成，metadata 记 `reverseProjectId` / `collapsed`，子节点用可选 `parentId` 归属；同一节点类型也承载用户分组框（`kind: 'group'`，Ctrl+G）。文档保持扁平 nodes + connections，修改仍走 `workflow.apply`。双击逆向子画布回到 Iris。`batchId` 分组语义（同批候选）不复用。详见 [11-iris](11-iris.md)。

## 3. 数据与权威

- **Browser Workflow 是稳定 Agent 操作的可见权威**（当前）。迁移权威必须先改 contract，再改实现和文档。
- 每次结构化修改携带 `projectId`、`expectedRevision`、`mutationId`：同 ID 同载荷重试返回原结果；同 ID 不同载荷拒绝；版本冲突要求重读。
- 没有可用 Browser workspace 时返回 `WORKSPACE_UNAVAILABLE`，不回退到随机或最近项目。
- 素材进入节点的两种语义：
  - **导入副本**（粘贴、拖入、外部来源）：`ingestWorkflowMedia` 写入浏览器媒体存储。
  - **引用**（用户授权的本地文件夹）：`local-folder:<folderId>/<相对路径>`，不复制字节；失效时提示重新定位，不按文件名猜。
- **视频编码兼容（已知坑，很多网站都有）**：浏览器 `<video>` 只稳定支持 H.264（及 VP9/AV1）。H.265/HEVC 即使系统和 Chrome 支持，也只限 4:2:0 的 Main/Main10；剪映等导出的 HEVC Rext 4:2:2（`yuv422p`）、ProRes 解不了。症状：元数据正常（有宽高、时长）但首帧解不出来 → 黑屏、无封面；或只解出音轨（`videoWidth === 0`）。排查用 `ffprobe -show_entries stream=codec_name,profile,pix_fmt`。
  - 处理：`ingestWorkflowMedia` 先用 `isBrowserDecodableVideo` 探测，以首帧 `loadeddata` 为准（不能只看 `loadedmetadata`）；不可解码就经 `transcodeVideoToH264`（ffmpeg.wasm，libx264 + yuv420p + AAC）转 H.264 MP4 再入库。上传、拖入、节点「替换」都走这条路径。
  - 局限：修复前已入库的节点不会自动转码，需「替换」重新导入；本地文件夹**引用**不复制字节，也不转码。
  - ffmpeg.wasm 默认单线程 core：core-mt 在 COOP/COEP（crossOriginIsolated）下会把渲染进程搞崩（`Crashpad_NotConnectedToHandler`，try/catch 接不住），见 `services/ffmpegClient.ts`。
  - 内存（2026-12-07）：视频工具的输入经 WORKERFS 只读挂载给 ffmpeg（`provideFFmpegInputs`，`services/videoTools.ts`），不再 `writeFile` 拷进 wasm 堆；core 不带 WORKERFS 时回退 `writeFile`。wasm 堆只增不减，累计经堆超过 256MB 后在队列空闲时回收实例；core 的 blob URL 按单 / 多线程缓存，回收后重新初始化不再下载、也不再泄漏一份 31MB blob。守卫 `tests/videoToolsMemory.test.ts`。
  - 节点内剪辑条（`WorkflowVideoTrimBar`）：胶片缩略图轨道（`videoFilmstrip.ts`，8 帧小 JPEG、按 URL 缓存）、选区外压暗、入出点把手；「播放选区 / 设为入点 / 设为出点」按钮与 I / O / 空格快捷键等价；剪法「精确」（重编码到准确帧，默认）/「快速」（`-ss` 在 `-i` 前 + stream copy，起点落在前一个关键帧），选择记在 `localStorage` `iris.trim.mode`，Agent 用 `video-trim` 的 `mode` 参数；剪辑中原地变成进度条（按 ffmpeg `time` 对预期时长换算）+「停止」（`cancelActiveFFmpegTask`，终止实例，任务以 AbortError 结束，提示「已停止剪辑」）。
- 结果有版本；晚到结果作为新版本，不覆盖用户已选版本。
- **多结果 = 首图节点 + 备选**（已实现，2026-11-16）：生成 `count > 1`、流水线同一 run 的多个版本，都收在一个节点上——节点本身是首图，其余在 `metadata.alternates`（`WorkflowMediaAlternate`：稳定 `id`、`type: image | video`、`batchId` / `batchIndex`、尺寸、媒体与来源字段），`metadata.mediaVariantId` 是节点当前那份媒体的稳定 ID。备选不是节点、不参与连线；`set_batch_primary` 指向备选 ID 时交换媒体（`batchAlternates.ts` `promoteAlternate`），旧的 `primaryImageId` 指针只在未折叠的旧数据与分镜分组里出现。持久化 v4 在加载 / 导入时把旧的叠放批次折叠成备选（`foldResultBatches`）。展示：总数 ≤4 为首图节点内的斜叠卡片（`WorkflowAlternatesStack`，与分镜分组共用 `batchStackMotion.ts` 的展开几何与弹簧），更多为节点下方网格（`WorkflowAlternatesDock`）；两者都是节点的子元素，备选从不成为画布节点或分组。交互见 [01](01-interaction.md) §13.3。
- **操作 Timeline**（已实现，2026-11-17）：工具条 `rev N` 是按钮，打开 Hub 的 Timeline（每个画布一页）。数据源是现有的 `draftChangeSets`（每次文档写入的唯一记录，带 actor、before / after 与 rev，保留最近 100 条），摘要由 `components/workflow/timeline.ts` 从 before / after 推出（你 / Agent / 外部 Agent + 动作 + 节点名）；生成结果走 `store.updateProject`、不推进 rev，另记在 `timelineEvents.ts`（独立 localforage 实例 `workflow_timeline_v1`，每画布最近 500 条，不动持久化 v4）。「恢复到此版本」在副本上按撤销逻辑推算目标帧，先把当前画布存成快照（让媒体保持可达），再作为一次新的可撤销 ui 修改提交，不改写历史；只对窗口内、未撤销、非最新的 ChangeSet 开放。生成历史新记录带 `origin`（user / agent / external-agent），历史子项「Agent」按它筛选。

## 4. 交互要点（补充交互设计）

- PromptBar、ElementToolbar、原始媒体比例行为保持现状。
- 运行：单节点或下游；只重跑受影响节点（设计目标：可见的 stale 状态与选择性重跑，需依赖 / 版本证据后才对外宣称）。
- 运行中改参：本次运行继续，修改下次生效。
- 选项（模型、参数、工具）全部来自 Route Capability Schema 与工具目录（`nodeToolCatalog.ts`），不在组件里写死。
- 布局按交互设计 §8：Canvas 自己拥有 pan / zoom，不被 UI inset 计算污染。

## 5. 对 Agent 暴露的操作

稳定操作：`workflow.inspect`、`workflow.selection.get`、`workflow.apply`、`workflow.node.run`（加 `status`）。其他 helper 仅在 Skill 明确需要时教给 Agent，并走同一 mutation 边界。详见 [12-agent](12-agent.md)。

## 5.1 制作机制（已实现）

> 2026-11-13 由原 `30-competitive-replication.zh-CN.md`（LibTV / RHTV / Higgsfield 机制对照）蒸馏；对照矩阵与方案取舍原文见 [archive/2026-11-13-design-refresh](../archive/2026-11-13-design-refresh/30-competitive-replication.zh-CN.md)。竞品一侧的描述仍待对照官方资料复核。

| 机制 | 实现 | 测试 |
| --- | --- | --- |
| 结构化分镜 | 节点可选 `shot` 元数据（镜号、时长、场景、机位、台词、`anchorNodeIds`），`workflow.apply` 校验；`services/shotPlanning.ts` 排序与校验 | `tests/shotPlanning.test.ts` |
| 角色 / 风格锁定 | 锚点节点“已批准”标记：下游镜头生成自动注入已批准锚点（受模型参考图上限约束），未批准则阻断；批准 / 取消走 `update_node`，可撤销（`services/anchorLock.ts`、`services/anchorApproval.ts`） | `tests/anchorLock.test.ts`、`tests/anchorApproval.test.ts` |
| 参数继承 | 新建 / 下游节点沿用模型与风格，不继承 count、seedanceRefs、operationParameters（`services/generationInheritance.ts`） | — |
| 自动派生 | 视频截帧、音视频分离自动上画布，默认关闭，排除 operation 输出防递归（`services/autoMediaDerive.ts`） | 3 文件 / 15 测试（2026-10-30 记录） |
| 成片拼接与时间线 | `video.merge@1` 按 `shot.index` 排序后 `mergeVideos`；浏览器内精细多轨剪辑、字幕与导出已由 **Cut** 视图（`components/cut/`、`services/cut/`）承接，专业后期可导入 DaVinci Resolve | `tests/workflowVideoOperations.test.ts`、`tests/cut*.test.*` |
| Skill 输入槽与费用授权 | `services/skillInputs.ts`（≤ 12 槽）；`agentSpendMandate.ts` + `generationGate.ts`（批量一次确认、超限重新确认） | — |
| 确定性创作与质检工具（2026-11-30 新增，已实现） | 视频分镜拆解与联系表（`videoShotBreakdown.ts`）、本地棚拍背景洪泛抠图/去溢色/窗光合成与三底质检（`localImageProcessing.ts`）、程序化蒙版与蒙版外像素 0 漂移回贴+红色变化热力图、批量杂乱素材魔数/SHA-256 体检与 JSON/H.264 异常修复规划（`assetTriage.ts`）、沙箱 HTML/JS 代码动画节点 `plugin:code-project`（`codeProject.ts` + `CodeProjectCardNode.tsx`，严格 `sandbox="allow-scripts"`）及画布快照/undo/redo 工具（`creativeAgentTools.ts`） | `tests/creativeWorkbenchTools.test.ts`、`eval/creative-benchmark.mjs` |

不采用：独立 Storyboard store、云端角色模型训练、第二套平行 Workflow 或聊天数据库、让 Agent 绕过付费/删除硬闸。

## 6. 已知缺口

- `workflow.project.use` 应为跨进程激活握手（Agent 请求 → Browser 激活 → 快照回推 → 新目标确立后才返回）；当前实现未完成，记录于 pending-test。
- `workflow.node.run` 只返回不透明 artifact identity；Browser artifact registry 有容量与时效限制，宿主需要的持久文件交接未打通。
- Settings 等界面仍有中文硬编码，违反交互设计 §3，待 i18n 收敛。
- 大图性能：缩略图按需生成、离屏播放器暂停，按实际问题优化。

## 7. 验证

Workflow 编辑 / 引用一致性 / 键盘操作单测；`npm run test:browser:responsive`（Chrome for Testing）覆盖多尺寸；修改类变更需跑 mutation 幂等与版本冲突测试。
