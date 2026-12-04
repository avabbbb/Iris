# 2026-12-04 · Hark-quiet 聊天与工具卡（对照 Hark 录屏）

> 来源：Hark 录屏 vs Iris 的逐项对比（聊天 + 工具卡，编号 T* / C*）。用户批准先做 T5、C3+C4、T4+T1+C5+T3，随后（用户不在场，「按推荐继续，不用问」）做 T2、T6、T7、C6、C8、C9、T8 和 `workflow.css` 的虚线。只有暗色、薄荷 `#3ad9c9`、圆角矩形、AA、键盘、减弱动效。截图：1440×900，mock LLM（`scripts/e2e-cli-link-mock-llm.mjs`，无付费调用）。

## 改了什么

| # | 问题 | 之前 | 之后 | commit |
| --- | --- | --- | --- | --- |
| T5 | 跨轮工具卡状态（bug） | 新一轮运行时，前几轮早已完成的工具组重新变回活卡（头像 + 已完成 + 11ms）：`WorkflowAgentMessages` 把全局 `running` 传给每一个工具段 | 只有「最后一轮、排在最后（或还有未结束调用）」的工具段拿到 `running`（`activeToolSegmentIndex`）；其余都是收起的收据。守卫 `tests/harkToolCards.test.tsx` | 见 git log |
