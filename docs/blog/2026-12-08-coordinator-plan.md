# 总管先规划：计划卡 → 派发子 Agent → 收结论

差距报告说规划器 `services/agentCoordinator.ts`（拆任务、算依赖、决定同时跑几个）写好了却是「孤儿代码」，没有任何地方调用它；子 Agent 也是一调就跑，用户事先看不到要派几个、各做什么。这一轮把它接进主流程：**总管先出计划 → 计划卡 → 你点「开始」→ 按依赖派发子 Agent → 结论回到对话**。

![前后对比](../reports/2026-12-08-coordinator-plan/cmp.jpg)

报告：[docs/reports/2026-12-08-coordinator-plan](../reports/2026-12-08-coordinator-plan/README.md)
