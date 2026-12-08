# 提问卡答完折成一行（2026-12-08）

![前后对比](cmp.jpg)

Agent 用提问卡（`iris_ask`）问你问题，你答完卡片就消失了——你的回答只藏在「完成了 N 个操作」那条折叠收据里，回头看对话时不知道自己当时选了什么。参考 TapNow 答完只留一行「这个文件夹 · 用它包动效素材」，这一轮让答完的提问卡在收据下面留**一行引用**：「示例 · 成片用哪个比例？ → **9:16 竖屏** · 还有 1 题」，点一下展开全部问答。

## 改了什么

- `components/agent/agentAskAnsweredModel.ts`：`askAnswerPairs(tool)` 把一次已完成的 `iris_ask` 配成「问题 → 回答」：问题来自工具参数 `questions`，回答来自工具结果 `data`（结构化 details 或 JSON 文本都认）；多选用「 / 」连接，跳过的题写「跳过」（灰色）。不是 iris_ask、还没答完、没有回答的，不出这一行。
- `components/agent/AgentAskAnswered.tsx` + `styles/agentAskAnswered.css`：左边一条细竖线的引用样式，一行放不下省略；按钮可键盘操作（`aria-expanded`），展开是 `dl` 问答列表；减弱动效时箭头不转。只用 token，只做深色。
- `components/workflow/WorkflowAgentMessages.tsx`：挂在工具段后面，**答完立刻出现**，不等这一段的其它工具跑完（「✓ 已放到画布」仍等跑完）。

## 验证

- 新增 `tests/agentAskAnswered.test.tsx`（2 条：配对 / 多选 / 跳过 / 纯文本结果 / 未完成不出；界面一行 + 展开）；`agentCanvasResult / agentChatNavUi / harkToolCards / agentApprovalCards` 一起 34 条通过；`npx tsc --noEmit -p .` 0 错误；guard / docs:check 通过。
- 截图：`#/cards` 新增「提问卡答完」示例（示例数据），1440×900；左 = 基线 9b73d29，右 = 本次（上：折叠，下：展开）。

## 局限

- 旧的 HTML 表单提问（兼容路径）没有 `questions` 参数，只能显示字段名作为问题。
