# 输入框提示改成教用法 · 计划卡「改一下」（2026-12-08）

![前后对比](cmp.jpg)

Agent 输入框的提示原来是「随心输入」，新用户不知道 `/` 能叫出技能、`@` 能引用画布。生成计划卡跑完以后只剩一个「已完成」徽标：想换个说法重来，得自己把上一句话重新敲一遍。这一轮两件小事一起做（差距报告 B6 输入框、A1「改一下」）。

## 改了什么

- `utils/translations.ts`：`composerPlaceholder` 改成「说你想做什么，/ 用技能，@ 引用画布」，英文「Say what you want to do, / for skills, @ to reference the canvas」。`/` 打开的菜单里本来就有 Skill 列表，`@` 本来就是引用画布节点 / 素材，提示说的都是真实入口。新增 `planAmend` / `planAmendHint` 两条文案。
- `components/agent/AgentRunPlanCard.tsx`：新增可选 `onAmend`。卡片已经做过选择、且不在运行中（做完 / 出错 / 选了「手动运行」/ 选了「调整后再创建」）时，页脚右侧多一个次要按钮「改一下」；待确认时（三个选择键）和运行中都不出现，没传 `onAmend` 也不出现。
- `components/agent/agentConversationNavModel.ts`：新增 `editableTurnText`，取用户这一轮的原话（去掉引用块、「引用：@…」行、附件块，不截断）。
- `components/agent/IrisAgentPanel.tsx`：每轮末尾挂的计划卡传 `onAmend`：把这一轮的原话放回输入框并聚焦。只改输入框，不调模型、不发请求、不花钱；Agent 正在跑时不给这个按钮。
- `components/agent/ChatCardsGallery.tsx`：`#/cards` 新增「计划卡「改一下」」示例（跑完的 3 节点计划）。

## 关于 amendGoal / resumeGoal（如实说明）

差距报告原建议把 `services/agentCoordinator.ts` 的 `amendGoal` / `resumeGoal` 接到「改一下」「继续」上。核对后：

- 生成计划卡不是 coordinator 目标（它是一次付费生成的确认），所以「改一下」走的是「原话回到输入框」，没有调用 `amendGoal`。`amendGoal` 需要替换后的子任务规格，界面上目前没有能真实给出这些规格的地方，所以这一轮**不加**调用它的按钮。
- 「继续」（`resumeGoal`）这一轮**没有加**：任务条上的「等你」行要的是回答或批准，不是「继续」；子 Agent 出错的行 8 秒后就从任务条消失，而且 `resumeGoal` 重跑的结果不会回到主对话（那次工具调用已经结束）。在这两件事解决之前放一个「继续」按钮就是假按钮。待用户拍板的方向见下。

## 计划卡逐步勾选（不做）

计划里的步骤彼此有依赖（下游用上游的结论），单独取消某一步会让后面的步骤拿不到输入。所以不做逐步勾选，改计划统一走「改一下」：原话回到输入框，改完重新发，Agent 重新出计划。

## 验证

- `npx tsc --noEmit -p .`：0 错误。
- `vitest`：新增 `tests/agentPlanAmend.test.tsx`（4 例：停下的卡出现并回调、跑完的卡出现、待确认 / 运行中 / 没传回调时不出现、原话去掉引用与附件）；`agentP1Gaps`、`agentConversationNav`、`agentComposerAttachments`、`irisAgentPanel`、`irisAgentPanelState`、`tapnowCanvasReplica`、`agentChatNavUi` 全过（提示文字随之更新）。
- `guard:portability` / `guard:module-case` / `guard:architecture` / `docs:check` 全过。
- 截图（Playwright 1440×900，深色）：上图为示例画布右侧 Agent 输入框前后；下图为 `#/cards` 计划卡「改一下」示例前后。390 宽时 Agent 抽屉收起，提示不在首屏。

## 下一步可选

1. 「继续」：让出错的子 Agent 行留在任务条上（直到用户关掉），带上 `goalId`，点「继续」调 `resumeGoal`，并把重跑结论作为一条新消息写回主对话。
2. 或者不做按钮：出错时让主 Agent 在回复里问「要不要重试失败的那一步」，用户回答后由主 Agent 重新派发。
