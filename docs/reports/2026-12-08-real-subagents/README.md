# 真正会思考的子 Agent：iris_delegate_subagent 接上 worker（2026-12-08）

差距报告里最关键的一句：**子 Agent 不会自己思考**。`iris_delegate_subagent` 调用派发器时没有传 worker，只给 role + intent 的子任务只能回一句「（目标节点：全局只读检查）」；想改画布就只能事先写好 operations，而且无人值守时「需要询问」一律被改成「拒绝」。这一轮给它接上真 worker：每个子 Agent 自己调模型、自己用工具、做完用一句话汇报，回执回到主对话。

## 改了什么

- **新增 `services/subagentWorker.ts`（`createModelSubagentWorker`）**：一个子任务 = 最多 6 步「问模型 → 执行一个工具 → 把结果写进下一步的提示词」。
  - 协议：每步只回一个 JSON——`{"say","tool","args"}` 或 `{"done":true,"summary"}`。不依赖各家原生 tool calling，任何 OpenAI 兼容的文本线路都能跑；回了不合规的文本就提醒一次再问。
  - 受限工具：`read_canvas` / `read_node`（读），`write_note` / `update_prompt`（写，经 `CoalescedCanvasProjectCoordinator` 落盘，和其它子 Agent 不相交的写自动合并）。**没有生成、没有删除**——花钱和删除仍只走主面板。`maxTier: 'read'` 的子任务只拿到两个只读工具。
  - 循环防护复用 `AgentLoopGuard`（重复调用 / 连续报错 / 步数）。
- **模型**：`services/agentLlmClient.ts` 新增 `routeTextModelClient(route)`，用主面板当前线路发一次非流式 chat/completions；`BrowserAgentRuntime.connect` 把 `deps.route` 传给工具（`subagentRoute`）。**没有线路（没配 Key）**：子 Agent 不运行，回执是 `[BLOCKED] … 没有可用的对话模型（在「设置 → 模型服务」里配一个 Agent 文本模型的 Key 后再试）`，不抛异常。
- **先问再做**（差距报告 A4 的子 Agent 部分）：子 Agent 的写操作按用户的审批模式过 `resolveToolApproval`；需要询问时调主面板同一个 `confirm`，弹的就是对话里的确认卡（「修改画布 · 子 Agent「分镜」想写备注 …」）。用户拒绝，子 Agent 会在下一步看到「用户拒绝了」，自己换做法或直接汇报。派发器对事先写好的 operations 也一样：有确认入口就弹卡，没有才保持原来的 fail closed。删除是 exec 级，超过子 Agent 的 write 上限，有确认入口也直接拒绝。
- **进度进共享状态**：`useCanvasAgentStore.subRuns`（新）记录每个子 Agent 的阶段 / 当前工具 / 目标节点；`agentRunsFrom` 把它们合成任务条的行（`kind: 'sub'`，和会话卡共用「奶蛙 N 号」编号），节点标记同样读到「奶蛙 N 号 · 生成中 / 等你确认」。做完的不占任务条（结论已在主对话的工具收据里），出错的留 8 秒。
- **回到主对话**：父 Agent 仍只收每个子 Agent 一行回执（`[DONE] 审片 (…ms) · 第 1 镜是清晨厨房，提示词够用`），上下文不变胖。

## 取舍

- 为什么不像差距报告第 1 条说的那样给每个子 Agent 起一个完整的 `BrowserAgentRuntime`：完整运行时会话会落盘、带全部 60+ 工具和付费生成能力，子 Agent 的权限边界就只能靠审批兜底；现在的受限 worker 把「能做什么」直接限死在 4 个工具，过程不落盘，主对话一行回执。需要子 Agent 生成图片时，由总管（主面板）走现有的生成计划卡——花钱永远是用户按的。（推断：后续如果要「子 Agent 也能出图」，再按会话卡那套接完整运行时，并把它的确认挂到总管队列。）
- JSON 协议 vs 原生 tool calling：牺牲一点模型发挥空间，换来所有 BYOK 线路都能跑、单测可以完全用假模型。

## 验证（纯逻辑，无界面变化，用测试输出代替截图）

`tests/subagentWorker.test.ts`（假模型客户端驱动）：

```
 ✓ tests/subagentWorker.test.ts > sub-agent worker > thinks, reads the canvas, writes a note and reports one line back (write mode: no prompt) 11ms
 ✓ tests/subagentWorker.test.ts > sub-agent worker > asks first instead of auto-rejecting: always-ask mode surfaces a confirm, a no is passed back to the model 3ms
 ✓ tests/subagentWorker.test.ts > sub-agent worker > read-only sub-agents only get the read tools; no approve = fail closed 2ms
 ✓ tests/subagentWorker.test.ts > sub-agent worker > without a model it reports a clear blocked receipt instead of crashing 1ms
 ✓ tests/subagentWorker.test.ts > sub-agent worker > pre-written operations that need a yes go to the confirm card when one is wired; deletes stay blocked by the tier cap 5ms
 ✓ tests/subagentWorker.test.ts > iris_delegate_subagent wiring > runs the real worker, reports progress into the shared AgentRun state and returns the result to the main chat 57ms
 ✓ tests/subagentWorker.test.ts > iris_delegate_subagent wiring > with no model configured the tool answers with a clear message (no crash) 4ms
      Tests  7 passed (7)
```

- 相关 22 个测试文件 191 条通过（含 `backendArchitectureV2` 的 100 并发 / 删除拦截、`creativeWorkbenchTools`、`browserAgentRuntime`、`agentToolRegistryParity`、`agentPromptToolNames`、任务条 / 节点标记）；`npx tsc --noEmit -p .` 0 错误；guard:portability / module-case / architecture、docs:check 通过。
- 本机没有配 AI Key，**没有用真实模型跑过**；真实线路下的效果待用户配好 Key 后验证。

## 局限

- 子 Agent 的过程（每一步说了什么）只在内存里，不像会话卡那样能点开看线程；任务条上子 Agent 的行不能点。
- 没有「总管先出计划」这一步：派几个、各做什么仍由主 Agent 在一次工具调用里决定（P3 规划器另做）。
