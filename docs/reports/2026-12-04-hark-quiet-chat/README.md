# 2026-12-04 · Hark-quiet 聊天与工具卡（对照 Hark 录屏）

> 来源：Hark 录屏 vs Iris 的逐项对比（聊天 + 工具卡，编号 T* / C*）。用户批准先做 T5、C3+C4、T4+T1+C5+T3，随后（用户不在场，「按推荐继续，不用问」）做 T2、T6、T7、C6、C8、C9、T8 和 `workflow.css` 的虚线。只有暗色、薄荷 `#3ad9c9`、圆角矩形、AA、键盘、减弱动效。截图：1440×900，mock LLM（`scripts/e2e-cli-link-mock-llm.mjs`，无付费调用）。

## 改了什么

| # | 问题 | 之前 | 之后 | commit |
| --- | --- | --- | --- | --- |
| T5 | 跨轮工具卡状态（bug） | 新一轮运行时，前几轮早已完成的工具组重新变回活卡（头像 + 已完成 + 11ms）：`WorkflowAgentMessages` 把全局 `running` 传给每一个工具段 | 只有「最后一轮、排在最后（或还有未结束调用）」的工具段拿到 `running`（`activeToolSegmentIndex`）；其余都是收起的收据。守卫 `tests/harkToolCards.test.tsx` | 见 git log |
| C3 + C4 | 画布 Agent 框没跟上主聊天 | 用户气泡薄荷底 + 薄荷描边；「你 / Agent」标签；助手 2px 薄荷左线；底部项目 / 连接芯片 + 手动 / 智能 / 自动 | 共用层 `styles/agentChatQuiet.css`：中性气泡、无左线、标签只给读屏、底栏收起（审批走框内手形按钮）；主聊天同一份规则，`agentChatPage.css` 只留尺寸。守卫 `tests/chatQuietShared.test.ts` | 见 git log |
| T4 + T1 + C5 + T3 | 收据只写数量 / 状态；徽章重复；毫秒噪音 | 「3 个步骤 · ● 已完成 · 460ms」；单步展开多一个 10px 的「执行完成」；每步等宽毫秒；每条回复上方「已思考 0s」 | 收据是一句结果（「读取了画布：5 个节点、0 条连线」/「…· 3 步」），完成只给读屏；徽章只给失败 / 拒绝（6px 圆角、12px、AA）；<1s 不显示用时，≥1s 正文字体秒；「已思考」<1s 且无正文不渲染、有正文不写 0s | 见 git log |
