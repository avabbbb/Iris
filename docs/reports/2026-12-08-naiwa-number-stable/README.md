# 奶蛙 N 号按会话固定（2026-12-08）

![前后对比](cmp.jpg)

两张会话卡哈希到同一个身份色时，号码是按「当前这组卡」现算的：删掉其中一张，剩下的卡会整体往前挪一号（「奶蛙 3 号」突然变成「奶蛙 2 号」）。而且任务条只算画布上还在的卡、节点标记把还没清掉的记录也算进去，两处叫法可能不一样。这一轮把号码按会话固定下来。

## 改了什么

- `components/brand/naiwaTeamModel.ts`：`naiwaCanvasMembers` 新增可选参数 `assigned`（卡片 id → 号码）。给了就先让已经发过号的卡保留原号，再给新卡分配（先拿身份色对应的号，被占了拿最小空号，1 号留给领队），并把新号写回记录。不给时仍是原来的纯函数。新增 `naiwaNumbersFor(projectId)`：每张画布一份本会话的发号记录，只在内存里，刷新页面后重新按 id 分配；`resetNaiwaNumbers()` 给测试用。
- `components/agent/agentRuns.ts`：`agentRunsFrom` 有 `projectId` 时用这张画布的发号记录。任务条（IrisAgentPanel）和节点标记（WorkflowNode）都走这里。
- `components/workflow/CanvasAgentNotices.tsx`：画布完成提醒用同一份记录，提醒里的名字和任务条一致。
- `components/agent/ChatCardsGallery.tsx`：`#/cards` 新增「奶蛙 N 号按会话固定」示例：三张同色卡，按「示例 · 删掉 card-11 这张卡」看号码是否变化。

被删的卡空出来的号，会留给之后的新卡用；不会出现两张还在的卡同号（撞号时后到的那张拿空号）。

## 验证

- `npx tsc --noEmit -p .`：0 错误。
- `vitest`：新增 `tests/naiwaNumberStable.test.ts`（3 例：不带记录时号码会跳、带记录时删卡后号码不变且新卡不撞号、记录按画布分开且任务条用它）；`agentP1Gaps`、`agentRunStrip`、`agentNodeBadge`、`canvasAgentNotice`、`subagentWorker`、`tapnowCanvasParity` 全过。
- `guard:portability` / `guard:module-case` / `guard:architecture` / `docs:check` 全过。
- 截图（Playwright 1440×900，深色，`#/cards` 同一示例，上行删前、下行删后）：Before 删掉 card-11 后 card-2 从 3 号变 2 号、card-8 从 4 号变 3 号；After 两张卡仍是 3 号、4 号。

## 局限

- 记录只在这次打开页面期间有效；刷新后按卡片 id 重新分配（同一组卡结果和以前一样，但如果中间删过卡，号码可能和刷新前不同）。要跨刷新也固定，需要把号码写进会话卡节点的 metadata，这一轮没做。
