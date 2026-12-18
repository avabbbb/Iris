# 评测工作台（连接 → 评测）

> 状态：**已实现**（分支 `feat/eval-review`，2026-12-18）；还没用真实 Iris 轨迹验证过——仓库里能生成的只有 mock 回放。

## 为什么

照 Hamel Husain 的 critique shadowing / 错误发现流程：先由人逐条看完整轨迹，只给一个二元结论（通过 / 不通过，看不出来就「无法判断」）加一段自由文字理由；失败类型之后由脚本从理由里归纳，再决定哪类用代码检查、哪类需要单独的 Judge。所以工作台里**没有 1–5 分、没有维度打分表、没有下拉分类**；自动检查叫「检查」，不叫评分。

## 入口

顶栏「连接」→「评测」组 →「评测工作台 · 打开」。没有新增顶栏，也不在设置里：连接页本来就是「接上外部东西」的地方，Langfuse 作为其中一条可选连接（状态 + 配置）放在同一组。

数据来源：

| 场景 | 读写哪里 |
| --- | --- |
| `npm run dev`（本地开发服务） | 开发服务 API `/__iris_eval/*`（`server/viteEvalReviewPlugin.ts`，只在 serve 模式挂载）→ 本地 store `eval/review-data/`（已 gitignore），或开了 Langfuse 时同时同步过去 |
| 线上页面 / 桌面壳 | 没有开发服务：导入一个 `traces.jsonl`，批注存在这个浏览器（localStorage），用「导出」下载 `annotations.jsonl` |

## 三个视图

- **队列**：当前批次（默认最新一批），按维度 / 任务族 / 未复核筛选；每行一个结论色点（薄荷 = 通过、珊瑚 = 不通过、阳光 = 无法判断、空心 = 未复核）、「示例」「代表」「N 项检查未过」标签。「再抽一批」= 约 65% 各类代表 + 35% 随机，排除已进批次的轨迹。
- **轨迹**：顶部事实条（技能：预期 vs 实际加载；任务要求：代码能判断的做到几条、没做到哪条；工具调用；花费）；下面按顺序是之前几轮、这一轮用户消息、Iris 每条消息和卡片、工具调用（名字醒目，参数和长结果可折叠）、花费事件、生成的图片 / 视频（内联显示，mock 显示占位）、画布前后差异。选中任意文字 →「批注这段」→ 右侧批注栏写理由；脚本建议的批注用阳光色单独标出，可「采纳 / 忽略」。底部：通过 / 不通过 / 无法判断 + 理由，快捷键 `P` `F` `U`，`J` / `→` 下一条，`K` / `←` 上一条（在文本框里打字时不触发）。
- **进度**：已复核数与三种结论数、失败类型（有 `patterns.json` 时）、按任务族和按维度的覆盖。

## 数据

- 轨迹：`EvalTrace`（`types/evalTrace.ts`、`eval/schema/eval-trace.schema.json`，生成在 `eval/review/trace.mjs`）。`source: "mock" | "real"`，mock 在界面上始终标「示例 · 不是 Iris 的真实输出」。
- 批注：`eval/schema/eval-annotation.schema.json`；导出给归纳脚本的扁平格式是 `annotations.jsonl`：`trace_id, verdict, critique, span_quotes, reviewer, timestamp`（不含 `agent` 建议）。
- 失败类型：归纳脚本写 `eval/review-data/patterns.json`（`[{ id, name, description?, traceIds }]` 或 `{ failureModes: [...] }`），进度视图读它。脚本本身还没写（下一步，离线、不调模型）。

### 工作型 Agent 维度

技能路由、找全找准、语义理解、审美、指令遵循：只是**标签**，用来筛选，由任务已有的标签和检查推出来（`taskDimensions`，任务可用 `chat.dimensions` 覆盖）。能用代码判断的只给事实：

- 技能路由：任务声明的 `chat.expectedSkills` 对比实际加载（`iris_skill_read` / `iris_tools_load` 的参数）；一次运行的集合级 precision / recall 用 `npm run eval:review -- summary` 看。**现在 270 条任务都没声明预期技能**，所以这两个数是空的，要先由你给各任务族定预期技能。
- 指令遵循：任务里能被 `chat.*` 检查判断的要求逐条列出做到 / 没做到；Judge 条目列为「要人看」。
- 工具调用：失败、评测环境未执行、只读任务里写了画布、未经批准的付费运行。
- 审美、语义理解：只靠人看，暂时没有 LLM Judge。

## 命令（都不花钱）

```bash
npm run eval:review:seed                 # 270 条 mock 轨迹（good / bad1 / bad2 按任务 id 固定混合）+ 代码给的建议批注 + 第一批 20 条
npm run eval:review -- batch --size 20   # 再抽一批
npm run eval:review -- export            # annotations.jsonl
npm run eval:review -- summary           # 数量、结论、技能路由 precision / recall
node scripts/eval-chat.mjs --mode mock --traces       # 任意 chat 评测顺带写轨迹
npm run eval:review -- push-langfuse     # 把本地轨迹推到 Langfuse（需要 LANGFUSE_* 环境变量）
```

真实模型的轨迹同样由 `scripts/eval-chat.mjs --mode real --yes --traces` 写出（要花钱，开关见 eval/README.md 的 Chat suite 一节）。真实模式现在把之前几轮作为独立的 user / assistant 消息写进会话（`BrowserAgentKernel.seedTranscript`），不再拼进第一条用户消息。

## Langfuse（可选）

见 [langfuse-self-host.md](langfuse-self-host.md)。不接也能完整使用。

## 评测流程 Skill

`skills/iris-eval/SKILL.md`（副本在 `.agents/skills/iris-eval/`、`.claude/skills/iris-eval/`，由 `docs:check` 保证一致）：给 Agent 用的评测步骤——先看轨迹、人给通过 / 不通过 + 理由、归纳失败类型、先改提示词再写检查、Judge 用 TPR / TNR 验证。改编自 evals-skills（Apache-2.0，署名见 `third_party/evals-skills/`）。审计已有评测用 `skills/iris-eval/references/audit.md`。`tests/irisEvalSkill.test.ts` 保证里面提到的 `npm run` 脚本和文件路径都存在。
