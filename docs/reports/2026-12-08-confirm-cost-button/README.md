# 花钱前确认：价格写在主按钮上（2026-12-08）

![前后对比](cmp.jpg)

Agent 要花钱生成之前会弹确认卡，但主按钮只写「本次允许」，要花多少得看说明行或点开「详情」。参考 TapNow 对话底部的「生成 ⓢ12」——按之前就看得到价格——这次生成类确认卡的主按钮直接写**「生成 · 约 ¥0.12」**；有任一项估不出（没有计价规则 / 币种不一致）就写**「生成 · 费用未知」**，不猜。

## 改了什么

- `components/agent/agentConfirmCopy.ts`：新增 `confirmPrimaryCostLabel`。只对生成请求（`kind = generation` 或带生成计划 `gates`）生效；金额用 `services/agentSpendMandate.ts` 的 `spendDemand` 合计 `gates.estimatedCost`——和「详情」里生成计划、授权额度用的是同一份估算，来自用户自己配置的计价规则。
- `components/agent/AgentConfirmCard.tsx`：主按钮标签 = 价格标签（没有就仍是「本次允许」），点下去仍是「仅这一次」批准，按下后照旧原地变成「处理中…」。
- 示例：`#/cards` 新增「花钱前确认」一节（示例计价：3 个图片任务 × ¥0.04；另一张没有计价规则）。

## 取舍

- TapNow 用的是平台点数（ⓢ）。Iris 不卖点数，费用是用户自己 AI 服务的钱，所以按钮写真实币种（¥ / $）和「约」，不换算成一个不存在的点数。

## 验证

- `npx tsc --noEmit -p .` 0 错误；`tests/agentApprovalCards.test.tsx` 新增 1 条（已知 / 未知 / 英文 / 非生成）；`harkToolCards / agentConfirmAndNodeTool / runApproval / generationPlanDetails / agentRunPlan` 通过。
- 截图：`#/cards`，1440×900；左 = 基线 d87a8c4，右 = 本次。

## 局限

- 只改了对话里的确认卡。画布会话卡上的「批准」按钮（`AgentSessionApproval.cost` 已有费用字段）和生成计划卡 `AgentRunPlanCard` 的按钮还没写价格。
