# 输入框上方的任务条：一份 AgentRun，一行一个 Agent

几个 Agent 同时在画布上干活时，之前只能在画布上一张张找会话卡才知道谁在做什么、谁在等你。参考 TapNow 的做法（输入框上方叠着几条任务），这次在 Agent 面板的输入框正上方加了一条**任务条**：一行一个正在活动的 Agent，原画奶蛙头像带身份色细环、名字（主 Agent「奶蛙」，会话卡「奶蛙 N 号」）、任务、状态字；顶上一行汇总「2 在做 · 1 等你」，点一下折叠成一行（不靠 hover）。点会话卡那一行，画布定位到那张卡。

![前后对比](../reports/2026-12-08-agent-run-strip/cmp.jpg)

报告：[docs/reports/2026-12-08-agent-run-strip](../reports/2026-12-08-agent-run-strip/README.md)
