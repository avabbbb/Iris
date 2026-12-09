# Iris 0.2.0 Interview Edition · 演示稿

> 两份：60 秒亮点旁白（配 `docs/media/2026-12-09-interview-evidence-60s.mp4`），以及 35 分钟技术演示分段稿。
> 铁律：嘴上说的每个数字都要能指到证据。回放说回放，工具层说工具层。不说「Iris 比 Codex 快」。

---

## A. 60 秒亮点旁白

剪辑的实际结构（按 1 s / 2 s 抽帧核对，时间点为约数）：

| 时间 | 画面 | 剪辑内标注 |
| --- | --- | --- |
| 0–6 s | 标题卡「你的模型和 Agent 在同一张画布工作 · 项目交接、素材处理、依赖调度」 | 「IRIS 0.2.0 · 面试版实测」 |
| 6–40 s | 真实浏览器里的空画布，Codex 在后台运行（等待中） | 抽帧里没看到文字标注 |
| 40–44 s | 标题卡「三张关键帧 一张分镜联系表」 | 「本段直接调用媒体工具，模型发起的 Chat 路径另验」 |
| 44–50 s | 拆镜工具：视频节点 → 3 帧 + 联系表上画布 | — |
| 50–60 s | 时间线卡「两个任务先并行 整合任务接力」：0.055 s / 0.083 s / 30.606 s | 「真实模型适配评测 · 一次执行记录」「同一份真实回包回放后，三条画布备注正文全部读回」 |

> ⚠️ 剪辑问题：6–40 s 这段只保留了等待画面。Agent Assets 出现、入画布那一刻（完整录屏里约 33–35.8 s）**不在剪辑里**。下面的旁白按现状写，不说「你们看它进来了」。**建议重剪**：把 C 的最后 3 秒接上，或在 6 s 处加一张「真实 Codex · 无剪切」的标注卡。

### 旁白（约 150 字，语速正常读完约 55 秒）

| 时间 | 旁白 |
| --- | --- |
| 0–6 s | 这是 Iris 0.2.0 面试版。一句话：让你自己的模型和 Agent，在同一张画布上交接工作。 |
| 6–20 s | 现在后台跑的是我本机真实的 Codex CLI。Iris 把项目上下文交给它，它读完把文件写回来。等待的这段没有剪。 |
| 20–40 s | 这一次 Codex 用了 32.8 秒。回来的图和输入帧 SHA 一致，自动进了 Agent 资产，点一下就上画布。没批准的委派会被拒绝，返回 403。 |
| 40–50 s | 这一段是工具层：直接调拆镜工具，找到 2 秒和 4 秒的硬切，三张关键帧加一张联系表自动上画布。不经过聊天模型。 |
| 50–60 s | 最后是依赖调度的真实记录：两个子 Agent 几十毫秒内同时开工，第三个等它俩交结论再接力。便签正文是修复后用真实回包回放验证的。 |

不要说：「Iris 更快」「Agent 一句话自动拆镜」「Codex 生成了这张图」。

---

## B. 35 分钟技术演示分段稿

> **35 分钟版：未录制。** 下面是现场稿。每段给出：时长、展示内容、证据、出问题时的备用方案。
> 开场前准备：打开本仓库 `release/0.2.0-interview`；本机 Bridge 在线；Codex CLI 已登录；三个录屏和两张截图在本地可直接播放；`docs/interview/report.html` 开在浏览器里。

| # | 时长 | 累计 | 展示内容 | 证据 | 备用方案 |
| --- | --- | --- | --- | --- | --- |
| 1 | 3 min | 0–3 | **开场与口径**：Iris 是什么（画布 + Agent OS）；先亮口径表：已验证 / 回放 / 工具层 / 阻塞 / 未做 | `TECH_MEMO.md` §4；`report.html` 首屏 | 无需备用 |
| 2 | 5 min | 3–8 | **架构**：画布内线（Chat → planner → DAG → subagent worker → canvas coordinator）与画布外线（bridge → handoff → agent-inbox → Agent Assets → Canvas）。打开 `services/subagentPlanner.ts` 头注释，讲「先确认再派、子 Agent 不能花钱不能删」 | `TECH_MEMO.md` §2 mermaid 图；源码 | 只看图讲 |
| 3 | 6 min | 8–14 | **Demo C 现场跑**：新建画布 → 委派 Codex 读上下文、交回文件 → 切 Chat 看 Agent Assets 自动出现 → 入画布。顺带演示不批准时的 403 | trace.json（32 760 ms、SHA）；README 表 | Codex 登录 / 网络出问题：播放 `docs/media/2026-12-09-interview-byoa-codex.mp4`（35.8 s 无剪切），再打开 trace.json 和两张截图逐项对 |
| 4 | 5 min | 14–19 | **C 的修复故事**：修前 120 s 后 504；根因是子进程 stdin 没关，Codex 等 EOF；一行 `stdio: ['ignore','pipe','pipe']`；修后 27.021 s。讲测试为什么能抓住它：假子进程「等 stdin 结束才干活」 | `git show 6c79faa`；`tests/localExecAndCoordinatorE2E.test.ts` | 现场跑 `npx vitest run tests/localExecAndCoordinatorE2E.test.ts`（**演示前先跑一遍确认能过**）；跑不动就只看 diff |
| 5 | 6 min | 19–25 | **Demo B 工具层**：对三镜头测试视频调 `iris_video_shot_breakdown`，看 2 s / 4 s 硬切、3 帧 + 联系表进 Agent Assets 并出画布、改名读回。明确说「这是直接调工具，Chat 触发被模型 key 阻塞」 | 录屏 `docs/media/2026-12-09-interview-media-tool.mp4`；CreativeBench 14/14 | 现场浏览器异常：播放 5 秒录屏；再跑 `npm run eval:creative`（4 s） |
| 6 | 6 min | 25–31 | **Demo A 依赖调度**：讲 2+1 DAG 时间线（55 ms / 83 ms / 30.606 s / ≈66.835 s）；讲「便签正文为空」bug 与 `ccd8319` 修复（`metadata.text` vs `metadata.content`，读回兜底）；讲为什么比直接 Codex（43.487 s）慢，且不能比 | 60 秒剪辑末段时间线卡；`git show ccd8319`；`tests/subagentWorker.test.ts` | 现场跑 `npx vitest run tests/subagentWorker.test.ts`（**演示前先确认**）；没有模型 key，所以**不现场跑真实 A**，明说 |
| 7 | 3 min | 31–34 | **基线与缺口**：tsc 0、eval 各项、critical 10/10、e2e 需字体；分支无 CI；基线跑在修复之前；routing discovery failed；10×3 对照待跑 | `EVAL.md` §1、§4 | 打开 `/workspace/work/b020/summary.txt` 等价表 |
| 8 | 1 min | 34–35 | **下一步**：拿到授权模型 key 后先跑 A 的浏览器 Chat 路径，再跑 10×3 对照；开 PR 拿 CI | `report.html` 结尾「下一步」 | — |

### 现场节奏提示

- 第 3 段最容易出事（真实网络 + 真实登录）。超过 60 秒没返回，直接切录屏，不要等满 120 秒。
- 被问到「这张图是 Codex 生成的吗」：不是，任务就是原样复制，用来验证交接链路和字节完整性。
- 被问到「能不能现场在 Chat 里说一句话让它调度」：现在不能，缺已授权的文本模型 key。这是阻塞项，不是功能已有。
