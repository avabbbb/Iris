# 评测工作台（连接 → 评测）

> 状态：**已实现**（分支 `feat/eval-review`，2026-12-18）；还没用真实 Iris 轨迹验证过——仓库里能生成的只有 mock 回放。

## 为什么

照 Hamel Husain 的 critique shadowing / 错误发现流程：先由人逐条看完整轨迹，只给一个二元结论（通过 / 不通过，看不出来就「无法判断」）加一段自由文字理由；失败类型之后由脚本从理由里归纳，再决定哪类用代码检查、哪类需要单独的 Judge。所以工作台里**没有 1–5 分、没有维度打分表、没有下拉分类**；自动检查叫「检查」，不叫评分。

## 入口

顶栏「连接」→「评测」组 →「评测工作台 · 打开」。工作台有六个视图：队列 / 轨迹 / 进度（对话轨迹），分析 / 实验（评测本身和消融实验，2026-12-20），生成（已经生成的图片 / 视频，见下文「生成」一节）。没有新增顶栏，也不在设置里：连接页本来就是「接上外部东西」的地方，Langfuse 作为其中一条可选连接（状态 + 配置）放在同一组。

数据来源：

| 场景 | 读写哪里 |
| --- | --- |
| `npm run dev`（本地开发服务） | 开发服务 API `/__iris_eval/*`（`server/viteEvalReviewPlugin.ts`，只在 serve 模式挂载）→ 本地 store `eval/review-data/`（已 gitignore），或开了 Langfuse 时同时同步过去 |
| 线上页面 / 桌面壳 | 没有开发服务：导入一个 `traces.jsonl`，批注存在这个浏览器（localStorage），用「导出」下载 `annotations.jsonl` |

## 轨迹复核的三个视图

- **队列**：当前批次（默认最新一批），按维度 / 任务族 / 未复核筛选；每行一个结论色点（薄荷 = 通过、珊瑚 = 不通过、阳光 = 无法判断、空心 = 未复核）、「示例」「代表」「N 项检查未过」标签。「再抽一批」= 约 65% 各类代表 + 35% 随机，排除已进批次的轨迹。
- **轨迹**：顶部事实条（技能、工具族各一行：「预期 X / 实际 Y / 多读 / 漏读」；任务要求：代码能判断的做到几条、没做到哪条；工具调用；花费）；下面按顺序是之前几轮、这一轮用户消息、Iris 每条消息和卡片、工具调用（名字醒目，参数和长结果可折叠）、花费事件、生成的图片 / 视频（内联显示，mock 显示占位）、画布前后差异。选中任意文字 →「批注这段」→ 右侧批注栏写理由；脚本建议的批注用阳光色单独标出，可「采纳 / 忽略」。底部：通过 / 不通过 / 无法判断 + 理由，快捷键 `P` `F` `U`，`J` / `→` 下一条，`K` / `←` 上一条（在文本框里打字时不触发）。
- **进度**：已复核数与三种结论数、失败类型（有 `patterns.json` 时）、按任务族和按维度的覆盖。
- 队列里还有必过项没人检查的轨迹带「未完成评测」小签；轨迹顶部同样写一行「未完成评测：还有 N 个必过项要 Judge 或人检查」。

## 分析 / 实验（2026-12-20）

两个只读视图，读离线脚本写在 `eval/review-data/` 里的文件（开发服务 `GET /__iris_eval/analysis`；哪个文件还没有，视图就写出生成它的命令；没有开发服务时说明只能在本地看）。措辞一律是「检查」，没有 1–5 分，也没有总分。

- **分析**：① 覆盖——任务、代码检查通过、有待检查项的任务、待检查的必过项、真实运行，加一行「未完成评测」；② 评测器检查——每种变体的个数、该由哪一层发现、之前漏掉、现在抓到 / 留给 Judge 或人 / 漏掉，和一条例子作证据（`npm run eval:mutation`）；③ 失败分析——`npm run eval:analyze` 的记录：失败模式、层（Agent / 技能 / 工具 / 运行环境 / 上下文 / 记忆 / 生成 / 评测器）、严重程度、把握、条数，展开看「看到的」（只写事实）、证据（任务 · 步骤 · 检查 + 原话）、假设、建议、回归用例。没有证据的记录被拒收，只显示条数。
- **实验**：计划（每臂试次、模型调用、输入 / 未命中缓存 / 输出 token，`npm run eval:experiment -- plan` 同时写 `experiment-plan.json`，不发任何请求）；各臂结果（Pass@1、Pass^k、未完成评测、虚报完成、提问、需要介入、每个通过的花费、延迟；mock 时标「示例」并写明不说明 Iris）；**质量门**（2026-12-21，见下）；**注意力**（2026-12-21，见下）；臂间对比（指标差和翻转的任务例子）。

### 质量门、注意力分钟、每个通过的花费（2026-12-21）

规则改编自 MiniMax Code 报告（arXiv 2612.13801 §2.4、§4.2、§6.1；报告里的数字是厂商自报，这里一个都没用）。

- **质量门**（`eval/lib/quality-gate.mjs`）：每个「更省 / 更好」的说法都和基线臂比，ε 在运行前写进实验配置（`gate.epsilon`，默认 0.05 = 5 个百分点的通过率）。质量 Q = 通过的试次 / **分配**的试次（任务 × k）：没跑、被拦、超预算、未完成评测都算没通过，所以丢掉难题不会让一臂显得更省。ΔQ 用同一批任务配对重抽（95%，2000 次，固定种子，可复现）。结论：有效优化 / 质量换成本 / 成本换质量（不算优化）/ 没有结论（加跑次数）/ 不算优化。资源依次取量到的花费、量到的 token、计划估算（标明是估算），只有两臂来源相同才比。每次运行在行数据旁写 `gate.lock.json`；配置里的 ε 和锁定的不一致就不下结论。
- **注意力分钟**（`eval/lib/attention.mjs`）：把用户要读的字（回复气泡 + 卡片上的字）和要写的追问（第一句之后）换成分钟：读 300 token / 分钟、写 30 token / 分钟、每回到会话一次 5 秒（配置 `attention`）。token 是估算（中文一字一个，其余四个字符一个），不是 o200k_base。每臂报注意力分钟、每注意力小时通过数、提问率。现在的评测是单轮、没有模拟用户，「写」是 0。
- **每个通过的花费** = 所有跑过的试次（含没通过、被拦的）的花费 ÷ 通过的试次；有一个试次没量到就写「没量」。
- 现在全是 mock 回放 + 计划估算：质量门只证明能跑通，不说明 Iris。

### 前缀缓存检查（2026-12-21）

`npm run eval:prefix-cache`（`scripts/eval-prefix-cache.mjs`）用真实内核、真实工具 schema 和技能目录对着本地假模型服务跑两轮，中间只改一项会话状态，逐字节比较 system + 工具 + 历史，报告第一个不同的 token（估算）。不调模型，不改产品。必须稳定（坏了退出 1）：无变化、写了记忆、本轮带了画布节点。发现（只报告）：会话中装了技能 → 系统提示词在约第 2,344 个 token 处变化（技能目录），没有尾部通知；绑定我的技能 → 约第 2,946 个 token 处变化（绑定的技能接在系统提示词末尾）；`iris_tools_load` 展开 → 一轮里工具列表变一次（约第 2,956 个 token），之后稳定。细节见 `skills/iris-eval/references/token-efficiency.md`。

## 生成（检查已经生成的图片 / 视频）

「生成」视图：逐个看**已经生成好**的图片和视频，对照当时的任务给「通过 / 不通过 / 无法判断」+ 一句理由。这里不生成、不花钱；它是生成质量评测的第一步——先有人的标注，之后的 VLM 自动检查（按失败类型算 TPR / TNR）、修复循环 vs 多抽几张（best-of-N，同样花费下比修好率、改坏率、停得对不对、每个合格产物的成本）、多镜头一致性，都拿这些标注做对照。

**生成库**是一个本地文件夹，只放在自己电脑上，**不进仓库**：

| 文件 | 内容 |
| --- | --- |
| `manifest.jsonl` | 每行一个产物（`GenItem`，`types/evalGen.ts`，schema `eval/schema/gen-item.schema.json`）：`id`、`kind`（image / video）、`media`（库内相对路径）、`brief`（当时的任务，没记录就是 null）、`prompt`、`references`、`model` / `provider`、`source`、`group`（同一个任务 / 同一镜的不同版本共用）、`attempt` / `parentId`（重出的第几版、改的是哪一版）、尺寸 / 时长 / 花费，`history`（原项目里后来怎么样了——只留给分析，**标注时不显示**，免得带偏） |
| `media/`、`refs/` | 产物和参考图，按 manifest 里的相对路径 |
| `labels.jsonl` | 工作台写入的标注（`iris.gen-annotation/1`：`itemId, group, verdict, critique, reviewer, timestamp`），追加写，同一产物同一人以最新为准 |
| `annotations.export.jsonl` | `npm run eval:review -- gen-export` 写出的扁平导出：`item_id, group, kind, source, model, attempt, verdict, critique, reviewer, timestamp` |

怎么打开：

- **两两比较（匿名）**：同组有两个以上版本时，工具栏「方式」可切到两两比较。一次看同一任务的两个产物，屏幕上只写「A」「B」（左右按审核人随机且固定，模型、版本、文件名在保存前都不显示，保存后才在 A / B 后面露出来），回答「A 更好 / B 更好 / 差不多 / 都不能用」+ 可选理由，快捷键 `A` `B` `S` `N`。存为 `iris.gen-comparison/1`（`pairId`、`group`、`a`、`b`、`choice`、`reason`），开发服务写在生成库的 `comparisons.jsonl`（`/__iris_eval/gen/comparisons`），没有开发服务时存 localStorage。每组最多 6 对。
- 本地开发：生成库放在 `eval/review-data/gen-library/`（已 gitignore），或 `IRIS_GEN_LIBRARY=<文件夹> npm run dev`；连接 → 评测 → 评测工作台 → 「生成」。开发服务 API 在 `/__iris_eval/gen/*`（`server/genLibraryMiddleware.ts`，只在 serve 模式挂载，只给库内的媒体文件，支持视频拖动进度）。
- 没有开发服务（线上页面 / 桌面壳）：「生成」里点「导入生成库文件夹」，选整个文件夹；文件只在这个浏览器里读，标注存 localStorage，「导出」下载 `gen-annotations.export.jsonl`。

怎么标：

- 列表：缩略图、任务（没记录任务的写明「只看画面本身」）、模型 · 来源 · id，「同组 N 个」标出有多个版本的任务；按来源 / 类型筛选，「只看未检查」。
- 单个产物：左边大图或可播放的视频，右边是任务、提示词（标明来源和可信度）、参考图、同组其他版本（点一下切过去比较）；底部和轨迹复核同一条结论栏。快捷键 `P` `F` `U`，`J` / `→` 下一个，`K` / `←` 上一个，`Esc` 回列表；没保存的草稿按产物分开保存。
- 理由写对照任务看到的具体问题（「手指 6 根」「和参考图不是同一个人」「画面里出字了」「第 3 秒脸变了」），之后从理由里归纳失败类型。不打分，没有维度表。

命令（都不花钱）：

```bash
npm run eval:review -- gen-demo     # 写一个 mock 生成库到 eval/review-data/gen-library-demo（代码画的占位图，没有真实媒体）
npm run eval:review -- gen-check    # 数量（按类型 / 来源）、有多个版本的组、缺文件；--library DIR 指定别的库
npm run eval:review -- gen-export   # annotations.export.jsonl 写进生成库
```

### 检查清单和两种比较方式（2026-12-21，改编自 Cinetic）

- **检查清单**：`npm run eval:creative-round -- probe --library <生成库>`（或 `node eval/creative/probe.mjs --library <生成库>`）用 ffprobe / ffmpeg 量每个产物，写 `creative-checks.json` 到生成库里（只在本地，不进仓库）。打开单个产物时右栏多一块「检查 · 脚本测量 N / M 通过」：每条一个状态点 + 条目 + 「实测 …」（没过的再写「要求 …」），标「惯例」的是 Iris 自己的规则；列表里有没过的产物标「N 项检查没过」。只测文件本身（能不能解码、和 manifest 是否一致、画幅、短边、帧率、BT.709、冻结帧、黑场、循环接缝、有声音时的响度和真峰值），画面好不好仍要人看。开发服务 `GET /__iris_eval/gen/checks`；导入文件夹时一起读 `creative-checks.json`。
- **两两比较的判断标准**：「中立」只看任务；「按 Iris 风格」在任务下面列出 Iris 风格规则 H1–H14（`eval/creative/house-rules.mjs`，用户给的品牌和参考优先）。两种方式各记各的（同一对在两种方式下各有一条）。理由写了以后可以标「口味」（见仁见智的偏好，只记录分歧）或「手艺」（谁都能指出来的毛病，会成为规则候选）；存为 `mode` / `reasonTag`。`npm run eval:analyze` 把手艺理由列为规则候选、口味理由列为分歧。
- 规则怎么来：只有手艺发现能变成规则——`eval/creative/house-rules.mjs` 加一条并升版本，`eval/creative/rules-ledger.json` 记 发现 → 规则 → 版本，CHANGELOG 写一行，同一个提交。完整流程见 eval/README.md 的「创作 brief 评测」。

仓库里只有 mock：`eval/review/fixtures/gen-library/manifest.jsonl`（`source: "mock"`，不带任何媒体），测试里的图是现写的 1×1 PNG。

## 数据

- 轨迹：`EvalTrace`（`types/evalTrace.ts`、`eval/schema/eval-trace.schema.json`，生成在 `eval/review/trace.mjs`）。2026-12-20 起带 `verdict`（任务状态）和 `record`（试次记录：版本、开关、预算、花费、画布终态，见 eval/README.md）。`source: "mock" | "real"`，mock 在界面上始终标「示例 · 不是 Iris 的真实输出」。
- 批注：`eval/schema/eval-annotation.schema.json`；导出给归纳脚本的扁平格式是 `annotations.jsonl`：`trace_id, verdict, critique, span_quotes, reviewer, timestamp`（不含 `agent` 建议）。
- 失败类型：从人写的理由归纳出的失败类型写 `eval/review-data/patterns.json`（`[{ id, name, description?, traceIds }]` 或 `{ failureModes: [...] }`），进度视图读它。`npm run eval:analyze` 从不通过的检查、人工标注和变异测试做确定性的初步聚类，写 `failures.json`（分析视图读它）；可选的 LLM 改写默认关闭。

### 任务状态：通过 / 不通过 / 未完成评测（2026-12-20）

每条轨迹带 `verdict`（`eval/lib/verdict.mjs`）：每个必过项（代码检查、核心意图、Judge 条目）一个状态——通过 / 不通过 / 无法判断 / 受阻 / 待检查。任务只有所有必过项都通过才算「通过」；有一项不通过就是「不通过」；否则还有待检查或无法判断的项就是「未完成评测」。老的「代码检查全过」另记为 `programmatic`，不再当作通过。每条任务都有一个必过的**核心意图**（`chat.coreIntent`，用户到底要什么）：代码能判断的是检查 `chat.core_intent#core-intent`，判断不了的是待检查的 Judge 项。见 eval/README.md 的「核心意图与未完成评测」。

### 工作型 Agent 维度

技能路由、找全找准、语义理解、审美、指令遵循：只是**标签**，用来筛选，由任务已有的标签和检查推出来（`taskDimensions`，任务可用 `chat.dimensions` 覆盖）。能用代码判断的只给事实：

- 技能路由（2026-12-18 起可测）分两件事，各算各的：
  - **技能**：`chat.expectedSkills` 对比本轮 `iris_skill_read` 读了哪些技能（`community.xxx` 算 `xxx`）。
  - **工具族**：`chat.expectedToolGroups` 对比本轮加载的工具族——和产品同一个定义（`agentToolLoading.loadedFamiliesFromMessages`）：`iris_tools_load({"families":[…]})` 点名的族，加上调用过的非核心工具所在的族；只算点名的另记在 `requested`。族表在 `eval/review/tool-families.mjs`，单测保证和 `services/agentToolLoading.ts` 一致。
  - `[]` 也是声明：「一个都不该读」，读了就算多读（误报）。没声明的任务不计。`chat.optionalSkills` / `chat.optionalToolGroups` 读不读都不算错（只给拿不准的题，比如 S12、S22 可能会读 `creative-media-prep`，`chat.routingNote` 写了原因）。
  - 每条轨迹的事实：预期 / 实际 / 多读 / 漏读。一次运行：tp = 预期且读了，fp = 多读，fn = 漏读，precision = tp / (tp + fp)、recall = tp / (tp + fn)（分母为 0 时是 null），F1 = 2tp / (2tp + fp + fn)——tp = 0 但有预期或多读时是 0（2026-12-20 修：以前是 null），三者都为 0 时才是 null；「预期为空、也没多读」记为正确（`bothEmpty`），不进分母，只报条数。`npm run eval:review -- summary` 打印两组数字，并按来源（mock / real）分开——mock 只证明管道通了，不代表 Iris。
  - 真实运行里技能读取和工具加载是内核自带工具，不经评测的工具桥：runner 从内核本轮的原始消息里取（`scripts/bench/chat-eval-entry.ts` 订阅 `message_end`），合进 `chat.toolCalls`（`mergeKernelToolCalls`，结果标 `kernel: true`）。以前取的是 `snapshot()`（面板视图，不带工具参数），真实轨迹的工具步骤和已读技能因此一直是空的。
  - 真实运行默认和产品一样用 **lazy** 工具加载（首轮只给核心工具，其余经 `iris_tools_load` 展开）；`--tool-loading eager` 显式退回一次全给，轨迹记 `toolLoading`。
  - `iris-eval` 是给写代码的 Agent 用的开发技能，已从 Iris Chat 的技能索引里排除（`SKILL_INDEX_EXCLUDED_IDS`，仍可按 id 读）。
- 指令遵循：任务里能被 `chat.*` 检查判断的要求逐条列出做到 / 没做到；Judge 条目列为「要人看」。
- 工具调用：失败、评测环境未执行、只读任务里写了画布、未经批准的付费运行。
- 审美、语义理解：只靠人看，暂时没有 LLM Judge。

## 命令（都不花钱）

```bash
npm run eval:review:seed                 # 310 条 mock 轨迹（good / bad1 / bad2 按任务 id 固定混合）+ 代码给的建议批注 + 第一批 20 条
npm run eval:review -- batch --size 20   # 再抽一批
npm run eval:review -- export            # annotations.jsonl
npm run eval:review -- summary           # 数量、结论、任务状态、技能 / 工具族路由 precision / recall / F1（按 mock / real 分开）
npm run eval:coverage                    # 覆盖度：任务、程序化通过、核实通过、有待检查项的任务、待检查项、真实运行（写 eval/review-data/coverage.json）
npm run eval:core-intent -- --check      # 每条任务的核心意图和家族规则一致
npm run eval:mutation                    # 变异测试：好回复的单点故障变体，评测有没有发现（写 eval/review-data/mutation.json）
npm run eval:experiment -- plan eval/experiments/phase1-pilot.json        # 消融实验计划 + 每臂 token 估算，不发请求（写 eval/review-data/experiment-plan.json）
npm run eval:experiment -- run eval/experiments/phase1-pilot.json --mock  # 用 mock 回复离线跑通（数字不代表 Iris）
npm run eval:experiment -- report eval/experiments/phase1-pilot.json      # 每臂指标 + 质量门 + 注意力分钟 + 臂间差异（写 eval/review-data/experiment-report.json）
npm run eval:analyze                     # 失败分析：确定性聚类，每条记录带证据（写 eval/review-data/failures.json）
npm run eval:creative-round -- briefs    # 创作 brief：校验 + 每个 brief 的期望数（测量 / 判断 / 人；brief / 惯例；门槛）
npm run eval:creative-round -- plan      # 创作回合估算：Iris 每轮、基线只做一次（冻结），每臂 token / 分钟，不发请求
npm run eval:creative-round -- report --example   # 回合报告示例（假数据，标「示例」）
npm run eval:prefix-cache                # 前缀缓存检查：会话状态变化时 system + 工具是否逐字节不变（写 .tmp/bench/prefix-cache.json）
node scripts/eval-chat.mjs --mode mock --traces       # 任意 chat 评测顺带写轨迹
npm run eval:review -- push-langfuse     # 把本地轨迹推到 Langfuse（需要 LANGFUSE_* 环境变量）
```

真实模型的轨迹同样由 `scripts/eval-chat.mjs --mode real --yes --traces` 写出（要花钱，开关见 eval/README.md 的 Chat suite 一节）。真实模式现在把之前几轮作为独立的 user / assistant 消息写进会话（`BrowserAgentKernel.seedTranscript`），不再拼进第一条用户消息。

## 留出集只做验收（2026-12-20）

拿来看失败、分析原因、调提示词 / 技能 / 检查的任务，就算 dev，不再是留出集。留出集只在要下结论时跑一次，看总数、不看单条；变异测试、失败分析和实验都只用回归集。留出集不在仓库里；新增留出家族前先查它和回归集有没有共用的句子、模板和素材（2026-12-20 的检查发现一个留出家族和回归集共用一条服装规则原句，已改为 dev）。

## Langfuse（可选）

见 [langfuse-self-host.md](langfuse-self-host.md)。不接也能完整使用。

## 评测流程 Skill

`skills/iris-eval/`（副本在 `.agents/skills/iris-eval/`、`.claude/skills/iris-eval/`，由 `docs:check` 和 `tests/irisEvalSkill.test.ts` 保证逐字一致）：给 Agent 用的评测步骤——先看轨迹、人给通过 / 不通过 + 理由、归纳失败类型、先改提示词再写检查、Judge 用 TPR / TNR 验证、实验过质量门。2026-12-21 按 Anthropic skill-creator 的写法重排：`SKILL.md` 只留规则、路由表、主循环、输入输出和例子；细节按需读 `references/`（`tasks-and-traces.md`、`error-analysis.md`、`checks-and-judges.md`、`experiments.md`、`token-efficiency.md`、`audit.md`）；`evals/evals.json`（任务示例 + 期望）和 `evals/trigger-queries.json`（该触发 / 不该触发的问法）留给以后做描述优化——那一步要调模型，需要你点头并给上限，还没跑。改编自 evals-skills（Apache-2.0，署名见 `third_party/evals-skills/`）。`tests/irisEvalSkill.test.ts` 保证提到的 `npm run` 脚本、子命令、参数和文件路径都存在。
