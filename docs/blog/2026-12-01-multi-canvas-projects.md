# 2026-12-01 一个项目多张画布：不建项目表，只给画布一个 groupId

> 状态：**已实现**（`components/workflow/projectCanvases.ts`、`store.ts`、`migrations.ts`、项目侧栏、首页分组）；**已验证**＝`tests/projectCanvases.test.tsx`（迁移无数据丢失与幂等、新建 / 切换 / 改名 / 删除、首页分组、侧栏嵌套）+ 浏览器截图（亮 / 暗 1440、390）。

## 问题

上一版侧栏写着「Iris 一个项目一张画布」。用户更正：一个项目里应该有好几张画布（分镜一张、竖版一张、物料一张），每张画布有自己的 Agent 对话。

## 选项

1. **项目表 + 画布嵌套**：新建 `projects[]`，把节点搬进 `project.canvases[]`。所有写画布的路径（revision、幂等键、Agent 工具、CLI / MCP 的 `projectId`、会话 key `iris.agent.sessions.<projectId>`、媒体清理）都要改，而且要一次真正改写用户数据的迁移。
2. **画布仍是 `WorkflowProject`，加一个 `groupId`**（采用）：同一项目的画布共用 `groupId`，`canvasOrder` 排序。项目名 = 第一张画布的 `title`。

选 2 的理由：今天所有以 `projectId` 为键的东西——revision 与幂等、Agent 会话、产物登记、外部 Agent 的工作区租约——本来就是「按画布」的语义，加一层分组不需要碰它们中的任何一个。AGENTS.md 也明确不许造第二套 Workflow / Session Store。

## 迁移为什么不会丢数据

`groupId` 缺省时等于画布自己的 id。`migrateWorkflowProject` 只补两个字段（`groupId = id`、`canvasOrder = 0`），其余字段经 `...value` 原样带过，所以每个旧项目自动成为「只有一张画布的项目」，那张画布就是它原来的画布。持久化版本号不变，不触发整库重写；迁移幂等（测试里迁两次逐字段相等，未知字段也保留）。

## 一个容易漏的边角：删除第一张画布

项目名挂在第一张画布上。删掉它时，`deleteProjects` 调用 `promoteProjectHeads`：下一张画布接过项目名（`title`），自己原来的名字挪进 `canvasTitle`，节点、会话一律不动。因此第一张画布的显示名用 `canvasTitle ?? title`，其他画布直接用 `title`。

## 侧栏怎么列出「别的画布」的会话

当前画布的会话来自面板的实时投影（上一篇）。别的画布没有挂着面板，侧栏调用内核新导出的 `listBrowserAgentSessions(canvasId)`——它与内核 `listSessions()` 走同一个 `BrowserSessionRepo.list()`，只读元数据，不是第二个读取实现。点别的画布上的会话：先切画布，等面板为新画布投影出会话目录，再打开那一条。

## 首页

首页一个项目一格（`homeProjects` 是只读显示投影）：封面取全部画布里最新的输出；删除项目会删掉它的全部画布，确认文案写明画布数。

## 没做的

- 画布拖动排序（顺序字段已在，UI 未做）。
- 旧的 `WorkflowProjectList` 组件没有挂载入口，保持按画布列出。CLI / MCP 的 `workflow.project.*` 仍按画布操作。
- 截图：`notes/shots/home2-step1-canvases-{light,dark}-1440.png`、`home2-step1-canvases-light-390.png`。
