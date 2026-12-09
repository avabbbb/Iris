# Iris 0.2.0 Interview Edition · 技术备忘（候选版）

> 分支 `release/0.2.0-interview`，HEAD `6617510`，起点 `659a063`。
> 写于 2026-12-09（HKT）。本文只写验证过的事实。每个数字都标了口径：是**真实调用**、**回放**、**工具层**，还是**阻塞 / 未做**。
> 一句话：Iris 能把外部 Coding Agent 的产物自动收回画布（真实验证过）。画布里的多 Agent 依赖调度跑通过一次真实 trace。它不是「更快的 Codex」。

---

## 1. 先用大白话讲清楚 Iris 在做什么

- **画布**：一张无限大的白板。图片、视频、文字都是板上的「节点」。
- **主 Agent**：你在 Chat 里说话的那个助手。
- **子 Agent**：主 Agent 拆出来的「小工」。每个小工只能读画布、写备注、改提示词，**不能花钱生成，也不能删东西**。
- **DAG（有向无环图）**：一张「谁先做、谁等谁」的依赖表。没有依赖的任务同时开工，有依赖的等上游做完再开工。
- **外部 Agent（BYOA，Bring Your Own Agent）**：你电脑上已经装好、登录好的 Codex CLI / Claude Code。Iris 不替代它，而是给它项目上下文，再把它的产物收回来。
- **Agent Assets**：Chat 侧栏里专门放「Agent 产物」的抽屉。产物进抽屉后，点「入画布」就变成画布节点。

---

## 2. 架构

```mermaid
flowchart LR
  subgraph IN["画布内：多 Agent 调度（Demo A）"]
    U["用户 · Chat"] --> K["主 Agent<br/>services/browserAgentKernel.ts<br/>工具 iris_delegate_subagent"]
    K --> P["planner<br/>services/subagentPlanner.ts<br/>runPlannedDelegation()"]
    P -->|"planDynamicConcurrency()<br/>依赖分层 + 并发数"| D["DAG 执行<br/>services/agentCoordinator.ts<br/>defaultAgentCoordinator.runGoal()"]
    P -.->|"计划确认卡（confirm）"| U
    D --> W["subagent worker<br/>services/subagentWorker.ts<br/>createModelSubagentWorker()<br/>工具：read_canvas / read_node / write_note / update_prompt"]
    W -->|"commitOps"| C["canvas coordinator<br/>services/subagentDelegation.ts<br/>CoalescedCanvasProjectCoordinator"]
    C --> CV[("画布 Workflow 项目")]
    W -->|"一行结论 → 下游 intent"| D
  end

  subgraph OUT["画布外：外部 Agent 回流（Demo C）"]
    B["本机 Bridge<br/>agent/index.js<br/>POST /external-agents/delegate"] --> X["agent/external-agent-bridge.js<br/>delegateToExternalAgent()<br/>approved≠true → 403"]
    X -->|"写 .iris-task-context.json<br/>spawn codex exec（stdin=ignore）"| CX["Codex CLI（用户本机登录）"]
    CX -->|"写 ./iris-outputs/<br/>（本次：handoff.json + external-keyframe.png）"| H["handoff：产物收割<br/>SHA-256 去重"]
    H --> IB["agent-inbox<br/>agent/agent-inbox-watcher.js<br/>AgentAssetInboxStore · GET /agent-inbox"]
    IB -->|"syncByoaInboxAssets()<br/>services/localExecBridgeClient.ts"| AA["Agent Assets<br/>services/agentAssetLineage.ts<br/>sharedAssetPartitionStore"]
    AA -->|"「入画布」"| CV
  end
```

### 2.1 画布内这条线（Demo A 走的路）

| 一步 | 文件 · 函数 | 它做什么（大白话） |
| --- | --- | --- |
| 派活 | `services/browserAgentKernel.ts`，工具 `iris_delegate_subagent` | 主 Agent 只说「谁做什么、等谁」（role + intent + dependsOn）。 |
| 规划 | `services/subagentPlanner.ts` · `runPlannedDelegation()` | 先查 id 重复、依赖缺失、循环依赖，有问题就不派。再调 `planDynamicConcurrency()`（`services/agentCoordinator.ts`）算出分层和并发数（默认上限 3）。 |
| 确认 | 同一个 `confirm` 弹「按计划派 N 个子 Agent」卡 | 用户点「开始」才派。拒绝就什么都不做。 |
| 执行 | `defaultAgentCoordinator.runGoal()` | 按 DAG 一层层跑。上游结论拼进下游的 intent（「上游已经做完：…」）。 |
| 小工 | `services/subagentWorker.ts` · `createModelSubagentWorker()` | 每个子 Agent 跑「想 → 调工具 → 看结果」小循环。每步用 JSON 协议问模型（`{"tool","args","say"}` 或 `{"done":true,"summary"}`），所以任何 OpenAI 兼容文本线路都能接。没有模型 key 时返回 `SUBAGENT_NO_MODEL_MESSAGE`，不崩。 |
| 落盘 | `services/subagentDelegation.ts` · `CoalescedCanvasProjectCoordinator` | 多个小工的画布写入合并提交，写集不相交时自动 rebase。主对话只收每个子任务一行回执，上下文不变胖。 |

### 2.2 画布外这条线（Demo C 走的路）

| 一步 | 文件 · 函数 | 它做什么 |
| --- | --- | --- |
| 门禁 | `agent/external-agent-bridge.js` · `delegateToExternalAgent()` | `approved !== true` 直接 `DELEGATION_APPROVAL_REQUIRED`，HTTP 403。子进程环境里去掉 Iris 自己的 token。 |
| 交接 | 同上 | 在授权目录写 `.iris-task-context.json`（项目 ID、谱系），提示外部 Agent 把交付物写进 `./iris-outputs/`。 |
| 启动 | 同上，`spawn(..., { stdio: ['ignore','pipe','pipe'] })` | 启动用户本机的 `codex exec`，收 JSONL 事件。默认时限 `DEFAULT_DELEGATION_TIMEOUT_MS = 120_000`，超时返回 504 `EXTERNAL_AGENT_TIMEOUT`。 |
| 收割 | `materializeMultimodalEventArtifacts()` + 目录前后快照 | 只收新增文件，算 SHA-256。 |
| 收件箱 | `agent/agent-inbox-watcher.js` · `AgentAssetInboxStore`；`agent/index.js` 的 `/agent-inbox` 路由 | 持久化 Agent 产物，按项目归档。 |
| 进抽屉 | `services/localExecBridgeClient.ts` · `syncByoaInboxAssets()` → `services/agentAssetLineage.ts` · `sharedAssetPartitionStore` | 前端从 Bridge 拉产物，进 Agent Assets（「agent」分区，与用户个人素材分开）。 |
| 入画布 | Agent Assets 的「入画布」按钮 | 变成画布图片节点，标来源 `codex`。 |

### 2.3 媒体工具（Demo B 走的路）

`services/creativeAgentTools.ts` · `createCreativeWorkbenchTools()` 里的 `iris_video_shot_breakdown`：读视频节点 → 本地检测硬切 → 每个镜头抽一张代表帧 → 拼一张带时间码的分镜联系表。本地计算，不调用付费模型。

---

## 3. 真实 trace 摘要

### 3.1 Demo C · 外部 Codex 回流（已验证真实调用）

来源：`docs/reports/2026-12-09-interview-byoa-evidence/trace.json`、同目录 `README.md`；录屏 `docs/media/2026-12-09-interview-byoa-codex.mp4`（35.8 s，等待期间无剪切）。

| 字段 | 值 |
| --- | --- |
| 运行 commit | `6c79faae` |
| 画布项目 ID | `kPcdjPv4bf4FmQlhZmum4` |
| 外部 CLI 用时 | **32 760 ms** |
| 产物 | `asset_18b6d13785dfe982`（external-keyframe.png），另有 handoff.json |
| SHA-256 | `18b6d13785dfe9820c0321b2b69b2d2cc9723d775424cb5f97403d4a9731a8e8`，与输入帧一致 |
| Codex 事件流 | thread.started → turn.started → 3 组 item.started/completed → turn.completed |
| Agent Assets 自动出现 | `visible: true`（没点「同步」） |
| 入画布后节点出现 | `visible: true` |
| 未批准请求 | 403 |

**要说清楚的边界**：这次给 Codex 的任务是「读 `.iris-task-context.json` 里的 projectId 和随机 evidenceMarker，写进 handoff.json；把 source-keyframe.png **原样复制**成 external-keyframe.png」（任务原文见录屏末尾画面）。所以 SHA 相同是**设计好的校验**：证明收回来的就是那份字节，没被改坏。**它测的是「接入 + 交接 + 回流」链路，不是 Codex 的图像生成能力。** 也不算「自定义模型调用」。32.760 s 只是这一次外部 CLI 的执行时间。

### 3.2 Demo A · 画布内 2+1 DAG（一次真实 trace + 一次回放）

来源：统筹方提供的适配 eval 记录（数字由统筹方给出，见 `/workspace/work/b020/STATUS.md` 口径段）；60 秒剪辑最后约 10 秒是按这份 trace 做的时间线卡片。**原始 trace 文件尚未入库**（见第 6 节缺口）。

```
t = 0.055 s   子任务 1「品牌视觉」开跑   ┐ 同一层，并行
t = 0.083 s   子任务 2「素材统筹」开跑   ┘
t = 30.606 s  子任务 3「整合」开跑，收到两份上游结论
t ≈ 66.835 s  全部完成，写入画布
```

- 子任务名取自 60 秒剪辑里的时间线卡片。
- **对照**：同一需求直接调用 Codex，43.487 s 返回，**只输出一段文本 JSON，不写画布**。
- **不能叫「Iris 加速」**：Iris 这次比直接调用**慢约 23 s**；两边产出不同（一边是 3 张画布便签 + 依赖编排，一边是一段文本）；每边只跑了 1 次。原因分析见 `INTERVIEW_QA.md` Q3。
- **首次实跑的画布问题**：工具调用成功、便签标题有字，但正文为空（根因见第 5 节 ccd8319）。
- **修复后怎么验证的**：在 `ccd8319` 上，用首次实跑的**原始模型回包回放**，三份便签正文分别 **152 / 115 / 543 字符**，严格断言通过。**这是回放，不是新一次真实实跑。**
- **新一轮真实 Codex 实跑**：两路都报 `workspace routing discovery failed`，未通过。如实记录，原因未查清。

### 3.3 Demo B · 拆镜工具（工具层）

来源：录屏 `docs/media/2026-12-09-interview-media-tool.mp4`（5.0 s，录于 `ea0783eb`）；统筹方口径。

- 在真实 Chromium 里，对已入库的三镜头测试视频**直接调用** `iris_video_shot_breakdown`。
- 硬切检测在 2 s / 4 s，准确。
- 3 张关键帧 + 1 张分镜联系表，自动进 Agent Assets 并出现在画布；在页面里改联系表名字后能读回。
- 工具阶段约 1.299 s。
- **不经过对话模型**。「在 Chat 里一句话让 Agent 去拆镜」这条路被阻塞（缺已授权文本模型 key）。

---

## 4. 口径表

| 口径 | 含义 | 本版属于这一类的 |
| --- | --- | --- |
| **已验证 · 真实调用** | 真实外部程序 / 真实模型被调用，结果在真实浏览器里看到 | C：真实 Codex CLI 回流（32.760 s，SHA 一致，Agent Assets 自动出现，入画布出节点）；C：未批准 403；6c79faa 修后 27.021 s 成功；A：首次实跑的 DAG 时间线（55 ms / 83 ms / 30.606 s / ≈66.835 s）和直接 Codex 对照 43.487 s |
| **回放** | 用真实回包重放，模型没有再被调用 | A：ccd8319 上三份便签正文 152 / 115 / 543 字符 |
| **工具层** | 直接调工具，跳过对话模型 | B：拆镜（2 s / 4 s 硬切，3 帧 + 1 联系表，≈1.299 s）；CreativeBench 14/14（`npm run eval:creative`，计时字段 `llmReasoningMs: null`） |
| **确定性基线** | 本地测试 / 评测，没有真实第三方 | tsc、eval validate/oracle/core/agent、test:critical、e2e:pipeline（见 `EVAL.md`） |
| **阻塞** | 想做但前置条件缺失 | A 的浏览器 Chat 自由文本调度；B 的 Chat 触发——都缺已授权的 Iris 文本模型 key / 供应商额度；A 新一轮真实 Codex（routing discovery failed） |
| **未验证** | 代码存在，没有本版证据 | 自定义模型配置（BYOK 新模型声明）；OpenAI 兼容真实供应商 |
| **未做** | 计划了，还没跑 | 10 项代表任务 × 3 次的 Iris vs 直接 Coding Agent 对照；35 分钟演示录屏 |

**不属于本版证据的素材**：`docs/media/` 里 12-02 至 12-05 的录屏多数是示例数据 / mock LLM / 脚本注入在场（表里已注明）；`pic/readme/vision/` 的宣传片是动画片，部分内容是规划。这些不能拿来证明 0.2.0 的能力。

---

## 5. 修复：根因与证据

| SHA | 现象 | 根因 | 改法 | 证据 |
| --- | --- | --- | --- | --- |
| `6c79faa` fix(byoa) | 浏览器委派 Codex，等满 120 s 返回 504 | `spawn` 默认把子进程 stdin 设成管道且不关闭。`codex exec` 即使已在 argv 里收到任务，仍会等 stdin 的 EOF，于是一直等到 `DEFAULT_DELEGATION_TIMEOUT_MS = 120_000` 触发 `EXTERNAL_AGENT_TIMEOUT`（504） | `agent/external-agent-bridge.js` 加 `stdio: ['ignore','pipe','pipe']`：关掉 stdin，保留 stdout/stderr 收事件 | 修后 **27.021 s** 成功（统筹方实测）；浏览器回流 32.760 s（trace.json）。测试 `tests/localExecAndCoordinatorE2E.test.ts`：假子进程改成「等 stdin 结束才干活」，并断言 `opts.stdio` 等于 `['ignore','pipe','pipe']`——旧代码下这个假进程会挂住，新代码立即拿到 EOF |
| `20336e7` fix(canvas) | 从「工具箱」菜单点「快捷键」，键盘焦点没跟到新面板 | `ResponsivePopover` 的初始聚焦写在 `useEffect(..., [position.ready])` 里。工具箱菜单和快捷键卡是 `WorkflowToolbar.tsx` 同一个三元表达式位置上的同类组件，React 复用了同一个实例；`position.ready` 一直是 true，聚焦逻辑不再执行（读 `components/ResponsivePopover.tsx` 确认） | 给快捷键卡加 `key="shortcuts"`，切换时重新挂载，聚焦重新执行；Esc 回到工具箱 | `scripts/chrome-browser-smoke.mjs` 改为中英双语、1440 / 768 / 280 三种宽度，覆盖空白画布入口、生成历史、快捷键；统筹方报告零浏览器错误（本次未重跑） |
| `ccd8319` fix(agent) | 子 Agent `write_note` 返回成功，画布便签有标题、正文为空 | 字段名不一致：`services/subagentWorker.ts` 把正文写进 `metadata.text`，画布 `TextNodeBody` 读的是 `metadata.content` | worker 改写 `metadata: { content: text, origin: 'agent' }`；新增 `components/workflow/textNodeContent.ts` · `textNodeContent()`：优先读 `content`，旧节点兜底读 `text`，不迁移旧数据；`WorkflowNode.tsx` 改用它 | 先红后绿：`tests/subagentWorker.test.ts` 回归断言 `metadata.content` 有字且 `textNodeContent()` 读得回，另加 3 个兜底用例；首次实跑原始回包回放得 152 / 115 / 543 字符；`tsc@ccd8319` 0 错误（228 s） |
| `ea0783e` docs | — | — | 收录 C 的录屏、两张截图、`trace.json` | `docs/reports/2026-12-09-interview-byoa-evidence/` |
| `6617510` docs | — | — | 收录 60 秒证据剪辑、B 工具层录屏 | `docs/media/README.md` 新增两行 |

---

## 6. 已知缺口（写给面试官看也不怕）

1. **没有已授权的 Iris 文本模型 key**。所以「在 Chat 里用一句自由文本让 Iris 调度」没法在浏览器里演示（A 的 UI 路径、B 的 Chat 触发都卡在这）。
2. **A 新一轮真实 Codex 两路都 `workspace routing discovery failed`**，原因未查清。
3. **A 的原始 trace / 回放夹具没有入库**，现在只有统筹方给的数字和 60 秒剪辑里的时间线卡片。
4. **自定义模型配置未验证**（Iris 自 2026-11-27 起不内置模型映射，要用户声明模型）。
5. **分支 push 不触发 CI**（只有 main / PR 触发），本分支没有 CI 结果。
6. **基线没在 HEAD 重跑**：整套基线跑在 `659a063`；之后只在 `ccd8319` 复跑了 tsc。`6c79faa` / `20336e7` / `ccd8319` 改了代码，`test:critical`、eval、e2e 没在它们之上重跑。
7. **10 项代表任务 × 3 次对照未做**（计划见 `EVAL.md`）。
8. **60 秒剪辑的 C 段**：按 1 s / 0.5 s / 0.2 s 抽帧检查，约 6–40 s 只看到 Codex 运行期间的等待画面，没看到 Agent Assets 出现和入画布那一刻（完整回流在 35.8 s 录屏的约 33–35.8 s）。剪辑内也没看到 C 段的文字标注。建议重剪或改旁白（见 `DEMO_SCRIPT.md`）。
