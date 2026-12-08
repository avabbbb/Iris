# P1 收尾：画布批准键带价格、会话卡节点标记、奶蛙编号不重复（2026-12-08）

![前后对比](cmp.jpg)

上一轮把价格写到了对话里的确认卡上，但另外两处「花钱的按钮」还看不到价格：画布会话卡的「批准并生成」，和生成计划卡的「创建并自动生成」。这一轮把三处统一成同一份估算；顺手补了两处任务条的小缺口：会话卡在生成的节点只写「生成中」，看不出是哪个奶蛙；两张卡哈希到同一个身份色时，任务条上会出现两个「奶蛙 2 号」。

## 改了什么

- **价格**（`components/agent/agentConfirmCopy.ts`）：新增 `confirmCostText`（「约 ¥0.12」/「费用未知」），`confirmPrimaryCostLabel` 改为基于它。
  - 画布会话卡：`cardApprovalFrom` 给审批行写 `primaryLabel`（新字段 `AgentSessionApproval.primaryLabel`），批准键显示「生成 · 约 ¥0.12」；被预算门挡住的批次不给批准键，也不写价格。
  - 生成计划卡 `AgentRunPlanCard`：主按钮显示「生成 · 约 ¥0.12」，读屏名称是完整的「创建并自动生成 · 约 ¥0.12」（包含可见文字，WCAG 2.5.3）；不写全称是因为三个按钮放不下一行（截图里试过，会折行）。
- **会话卡的目标节点**：`CanvasAgentLive.targetNodeIds`（新字段）只来自正在进行的那个工具的真实参数 `nodeId / nodeIds`（`pendingToolTargets`，与主面板 `mainRun.targetNodeIds` 同一规则），后台运行（`runnerLive`）与面板绑定卡片两条路都写。节点标题旁于是写「奶蛙 4 号 · 生成中」而不是只有「生成中」。
- **编号不重复**（`components/brand/naiwaTeamModel.ts` 的 `naiwaCanvasMembers`）：身份色仍按卡片 id 哈希（头像、在场、色环不变）；编号在同一画布的全部会话卡里按 id 排序分配，先拿自己颜色对应的号，被占了就拿最小空号（从 2 起，1 号给领队）。任务条、团队图、节点标记都走它，叫法一致。

## 验证

- `npx tsc --noEmit -p .` 0 错误；新增 `tests/agentP1Gaps.test.tsx`（5 条）；`agentSessionTrace / naiwaAgentSystem / naiwaCanvasApproval / agentApprovalCards / agentNodeBadge / agentChatNavUi / agentRunStrip / canvasSessionRunners / canvasRunnerPanel / agentSessionCanvas` 共 11 个文件 101 条通过；guard:portability / module-case / architecture 通过。
- 截图：`#/cards` 新增「P1 收尾」一节（全是示例状态），1440×900；左 = 基线 e8a4720（同一示例页，旧组件），右 = 本次。

## 局限

- 编号只在「这张画布上现有的会话卡」里稳定：删掉一张卡后，排在它后面、和它撞色的卡可能换号。
- 节点标记里的编号按卡片所在画布计算；已从画布删除、但本页里还留着运行记录的卡片仍占号（推断：极少见）。
