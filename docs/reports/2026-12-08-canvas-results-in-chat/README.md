# 画布上出了什么，对话里就说一句（2026-12-08）

![前后对比](cmp.jpg)

以前 Agent 在画布上出了图、挪了节点，对话里只留一行「对画布做了 1 项修改」，想知道改了哪几张，得自己去画布上找。现在那行收据下面直接跟一句「✓ 已放到画布 · 2 个节点，改了 1 个」，再跟一排节点缩略图，点一下画布就跳过去。照 Hark 的「✓ Built your …」一行 + 预览卡，没有外框。

## 改了什么
- 新 `components/agent/agentCanvasResult.ts`（纯函数）：从一段连续工具调用里找「成功且改了画布」的节点——只读工具结果里的 `details.nodeId` / `nodeIds` / `createdNodeIds` / `affectedNodeIds` / `repairedNodeId`；`iris_generate` 不带 `nodeId` 参数算「新放到画布」，其余算「改动」；跳过只读工具（inspect / media_view / find …）、失败 / 拒绝的调用和已经不在画布上的节点。不编造。
- 新 `components/agent/AgentCanvasResultCard.tsx` + `styles/agentCanvasResult.css`：薄荷 ✓ + 一句话 + `AgentMediaTiles`（同一套节点卡，点了走已有的 `onOpenReference` 定位）。
- `components/workflow/WorkflowAgentMessages.tsx`：已结束的工具段后面挂这张卡；本轮还在跑的活卡后面不挂（避免跑到一半就宣布结果）。画布 Agent 面板和聊天页都用这个组件，所以两处都有。
- `#/cards` 样张页加「画布结果」一节（示例数据，标「示例」），截图就来自这里。

## 没做
- 示例教程（NaiFamily 示例轨）仍只改画布、不写会话：它不是真实工具调用，要另接一条消息通路，留到下一步。
- 灯箱「在画布上定位 / 再来一版」（B4 第 2 条，P4）。

## 验证
- Playwright 1440×900 `#/cards` 同一份示例数据，Before（旧代码）/ After 截图，见上图。
- 新测试 `tests/agentCanvasResult.test.tsx`：只认真实结果、跳过只读 / 失败 / 已删节点、标题文案、活卡时不出卡；连同引用 `WorkflowAgentMessages` 的 17 个测试文件 128 项通过。
- `tsc --noEmit` 0 错误。
