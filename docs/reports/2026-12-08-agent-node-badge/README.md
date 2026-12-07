# 节点标题旁的 Agent 标记：谁在生成、谁在等你（2026-12-08）

![前后对比](cmp.jpg)

之前画布上正在生成的节点只有一个通用的「生成中」，看不出是 Agent 在做还是你自己点的、是哪个 Agent；会话卡在等你批准某个节点时，那个节点上什么都没有。参考 TapNow 把「生成中」直接挂在节点标题旁的做法，这次节点标题旁会写明是哪个 Agent：**「奶蛙 · 生成中」**、**「奶蛙 3 号 · 等你确认」**，左边一道身份色，和输入框上方任务条的头像环同色。

## 改了什么

- `components/agent/agentRuns.ts`：新增 `agentNodeBadgeFor` / `agentNodeBadgeText`。只看真实信号——生成中 = 节点 `status = loading` 且有 AgentRun 的目标节点是它（或它最近一次改动来自 Agent 的 presence）；等你确认 = 目标是它的 AgentRun 正在等批准。
- `components/workflow/WorkflowNode.tsx`：`useAgentNodeBadge` 读 `useCanvasAgentStore`（mainRun + 会话卡 live），选择器返回字符串键，只有这个节点的标记变了才重渲染；标记放进标题行（不再是浮在标题上面的气泡），Agent 生成时不再叠那只通用的「生成中」小气泡。用户自己点的生成不变。
- `styles/workflow.css`：`.workflow-node__agent-pill`，圆角矩形，只用 token。
- 示例：`#/cards` 新增「画布节点」一节（示例状态只在那一页写进仓库，离开就清掉）。

## 验证

- `npx tsc --noEmit -p .` 0 错误；新增 `tests/agentNodeBadge.test.tsx`（4 条）；`nodeOverlayChips / tapnowCanvasReplica / tapnowCanvasParity / workflowNodeOverlays / workflowEditor / naiwaCanvasApproval / naiwaPresencePeek / sampleLogoTutorial / agentSessionCanvas` 共 144 条通过；guard 与 docs:check 通过。
- 截图：`#/cards`，1440×900；左 = 基线 4f4d06b 的 WorkflowNode 渲染同一组示例，右 = 本次。

## 局限

- 主面板一轮的目标节点只来自进行中工具参数里的 `nodeId / nodeIds`；`iris_generate` 新建节点时参数里没有 id，这时靠节点的 presence（最近一次改动来自 Agent）认出来，名字写「Agent」。
- 会话卡运行中（不是等批准）还没有目标节点字段，所以会话卡在生成时节点上写的是「Agent · 生成中」，不是「奶蛙 N 号」。
