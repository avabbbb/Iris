# 输入框上方的任务条：一份 AgentRun，一行一个 Agent（2026-12-08）

![前后对比](cmp.jpg)

几个 Agent 同时在画布上干活时，之前只能在画布上一张张找会话卡才知道谁在做什么、谁在等你。参考 TapNow 的做法（输入框上方叠着几条任务），这次在 Agent 面板的输入框正上方加了一条**任务条**：一行一个正在活动的 Agent，原画奶蛙头像带身份色细环、名字（主 Agent「奶蛙」，会话卡「奶蛙 N 号」）、任务、状态字；顶上一行汇总「2 在做 · 1 等你」，点一下折叠成一行（不靠 hover）。点会话卡那一行，画布定位到那张卡。

## 改了什么

- **一份状态**：`stores/useCanvasAgentStore.ts` 新增 `mainRun`（主面板这一轮：阶段、当前工具、问题、真实工具参数里的目标节点），`IrisAgentPanel.tsx` 写它；`components/agent/agentRuns.ts` 把 `mainRun` 和会话卡 `live` 合成一份 `AgentRun[]`（id / parentId / 名字 / 身份色 / phase / 工具 / 任务 / 目标节点）。纯函数，只从真实运行状态推出。
- **任务条**：`components/agent/AgentRunStrip.tsx` + `styles/agentRunStrip.css`。整条只有一层磨砂底，行不套框；暗色 token，没有浅色规则。
- **何时出现**：画布上有会话卡在活动时才出现（只有主面板一轮时，进度已经在对话里，不重复）。
- **名字**：`naiwaTeamModel.ts` 的会话卡成员改成同一只原画奶蛙 +「奶蛙 N 号」（N = 身份色序号 + 1），不再换成别的家人角色。
- 示例：`#/cards` 新增「任务条」一节（全是标「示例」的状态）。

## 验证

- `npx tsc --noEmit -p .` 0 错误；`tests/agentRunStrip.test.tsx`（新增 5 条）+ `tests/naiwaAgentSystem.test.tsx` 通过；guard:portability / module-case / architecture 通过。
- 截图：`#/cards`，1440×900，左 = 基线 5edcd18（没有任务条），右 = 本次。

## 局限

- 身份色只有 5 种（mint 留给主 Agent），按卡片 id 哈希取色：两张卡碰到同一种颜色时会都叫「奶蛙 N 号」（与侧栏 / 在场用的同一个取色，保持一致没有做去重）。
- 主面板一轮的「目标节点」只取当前进行中工具参数里的 nodeId / nodeIds。
