# 真正会思考的子 Agent：iris_delegate_subagent 接上 worker

差距报告里最关键的一句：**子 Agent 不会自己思考**。`iris_delegate_subagent` 调用派发器时没有传 worker，只给 role + intent 的子任务只能回一句「（目标节点：全局只读检查）」；想改画布就只能事先写好 operations，而且无人值守时「需要询问」一律被改成「拒绝」。这一轮给它接上真 worker：每个子 Agent 自己调模型、自己用工具、做完用一句话汇报，回执回到主对话。

报告：[docs/reports/2026-12-08-real-subagents](../reports/2026-12-08-real-subagents/README.md)
