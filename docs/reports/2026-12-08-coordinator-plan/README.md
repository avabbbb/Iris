# 总管先规划：计划卡 → 派发子 Agent → 收结论（2026-12-08）

![前后对比](cmp.jpg)

差距报告说规划器 `services/agentCoordinator.ts`（拆任务、算依赖、决定同时跑几个）写好了却是「孤儿代码」，没有任何地方调用它；子 Agent 也是一调就跑，用户事先看不到要派几个、各做什么。这一轮把它接进主流程：**总管先出计划 → 计划卡 → 你点「开始」→ 按依赖派发子 Agent → 结论回到对话**。

## 改了什么

- **入口不变**：仍是主 Agent 调 `iris_delegate_subagent`。新增两个可选参数：每个子任务的 `dependsOn`（要等哪些先做完）和整体 `goal`。只给 role + intent 的子任务（没有事先写好的 operations）走新流程（`services/subagentPlanner.ts` 的 `runPlannedDelegation`）：
  1. **计划**：`planDynamicConcurrency` 排依赖分层、算并发（默认最多 3 个同时）；有循环依赖、依赖了不存在的子任务、id 重复，直接退回给主 Agent，不弹卡、不派发。
  2. **计划卡**：用主面板同一个确认入口弹卡，标题「按计划派 N 个子 Agent：目标」，一行说明「N 步 · 最多同时 M 个 · 子 Agent 不会生成、不会删除」，下面逐行列出每一步「① 分镜 · 拆镜头」「③ 审片 · …（等 ① ②）」，主按钮写**「开始」**。点「拒绝」什么都不派。
  3. **派发**：`defaultAgentCoordinator.runGoal` 按 DAG 一层层跑，每个子任务的执行策略就是上一轮的子 Agent 真 worker；**上游的结论自动写进下游的任务说明**（「上游已经做完：- 分镜：…」）；上游失败，下游标成「上游依赖失败」不空等。进度照旧进任务条。
  4. **收集**：每步一行 `[DONE] 角色 · 结论` 回到主对话。
- **审批不重复**：派发这一下按只读算（`agentToolPolicy`），计划卡就是闸门；子 Agent 真正写画布时再按你的审批模式逐次确认。事先写好 operations 的派发仍按写 / 删除闸门。
- **确认卡**（`AgentConfirmCard` + `agentConfirmCopy.confirmPlanSteps`）：计划请求列出步骤、主按钮「开始」；数据形状放在无依赖的 `services/subagentPlanSteps.ts`，确认卡和规划器共用。

## 取舍

- 没有做「可勾选」：差距报告写的是可勾选的计划卡。勾掉一步会改变依赖（下游拿不到上游结论），该怎么处理（一起去掉？照跑？）是产品决定，这一轮只做「整份开始 / 拒绝」，拒绝后主 Agent 可以按你的话改计划再提。
- 没有接「改一下 / 继续」（`amendGoal` / `resumeGoal`）：运行中改需求要有放按钮的位置和交互（任务条？计划卡原地？），等你定；`runGoal` 用的是 `defaultAgentCoordinator`，goalId 已回到主 Agent，后续接按钮不用改执行层。
- 没有把 `CanvasAgentCoordinatorBar` 挂到画布上：差距报告只把它列为「现成零件」，没有建议挂载；它的槽位里还用了「短腿奶蛋」角色，和「只用原画奶蛙」冲突；输入框上方的任务条（P1）已经覆盖「几个在干活、谁等你」。

## 验证

计划卡截图：`#/cards` 新增「总管先规划」示例（全是示例数据），1440×900；左 = 基线 e423aa7（同一请求、旧卡片），右 = 本次。

`tests/subagentPlanner.test.tsx`（假模型客户端）：

```
 ✓ tests/subagentPlanner.test.tsx > coordinator plan → dispatch → collect > shows a plan card first, dispatches by dependency only after 开始, hands upstream results down and collects one line each 24ms
 ✓ tests/subagentPlanner.test.tsx > coordinator plan → dispatch → collect > a no on the plan card dispatches nothing 4ms
 ✓ tests/subagentPlanner.test.tsx > coordinator plan → dispatch → collect > cycles and unknown dependencies are refused before any card 5ms
 ✓ tests/subagentPlanner.test.tsx > coordinator plan → dispatch → collect > without a model the plan still asks, then each step fails with the clear message (no crash) 8ms
 ✓ tests/subagentPlanner.test.tsx > coordinator plan → dispatch → collect > dispatching intent-only helpers is read-tier (the plan card is the gate); pre-written operations keep their gates 1ms
 ✓ tests/subagentPlanner.test.tsx > coordinator plan → dispatch → collect > the confirm card lists the steps and the primary says 开始 155ms
      Tests  6 passed (6)
```

- `npx tsc --noEmit -p .` 0 错误；相关 13 个测试文件 112 条通过（含 subagentWorker、backendArchitectureV2、creativeWorkbenchTools、agentApprovalCards、agentToolRegistryParity、localExecAndCoordinatorE2E）；guard:portability / module-case / architecture、docs:check 通过。
- 本机没有配 AI Key，没有用真实模型跑过整条流水线。
