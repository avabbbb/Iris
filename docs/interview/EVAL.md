# Iris 0.2.0 Interview Edition · 评测记录

> 分支 `release/0.2.0-interview`，HEAD `6617510`。所有数字都带口径。
> 口径说明：**真实调用**是真程序 / 真模型真的被调用了。**回放**是用真实回包重放，模型没再被调用。**工具层**是直接调工具，跳过对话模型。**确定性**是本地测试，不碰第三方。

---

## 1. 基线（确定性）

在 worktree `/workspace/work/iris-020` 上执行，时间约 2026-12-09 17:15 HKT。当时 HEAD 是 **`659a063`**，在三个修复提交之前。原始日志在 `/workspace/work/b020/*.log`，汇总在 `/workspace/work/b020/summary.txt`。

| 命令 | 退出码 | 耗时 | 结果要点 |
| --- | --- | --- | --- |
| `npx tsc --noEmit -p tsconfig.json` | 0 | 232 s | 0 类型错误；在 `ccd8319` 复跑仍为 0（228 s） |
| `npm run eval:validate` | 0 | 13 s | 67 个任务、57 个谓词；schema / 夹具 / grader / id / 无密钥 / 无开发路径全部 PASS |
| `npm run eval:oracle` | 0 | 6 s | ADMISSION PASS：oracle 5/5 稳定 37/67，可准入 37；NOP 37/37 按预期失败。16 个任务的冻结规范哈希过期，被排除出准入（需确认新状态后 `--freeze-hashes`） |
| `npm run eval:core` | 0 | 12 s | oracle + cli + mcp：pass@1 68.7%（450/655 次执行），pass^5 68.7%（90/131 组）。安全硬门 PASS（错写目标 0、重复提交 0、未审批付费 0、密钥泄露 0）。未通过的组集中在 references / provider / production 这批任务，oracle 自己在其中 15 个上也是 0/5，与上面过期哈希的任务重合。本次没有重新冻结哈希，也没逐个排查 |
| `npm run eval:agent` | 0 | 3 s | 执行部分 pass@1 83.3%（75/90）。codex runner 7 个任务全部 `blocked`（`IRISBENCH_ALLOW_CODEX` 未开），另有 3 个 RunningHub 任务在此 surface 不可表达而跳过。安全硬门 PASS。**这一项不代表真实 Codex 评测** |
| `npm run eval:creative`（CreativeBench） | 0 | 4 s | **14/14 PASS**。媒体工具链路、确定性，计时里 `llmReasoningMs` 为 null，不含模型推理 |
| `npm run test:critical` | 0 | 246 s | Critical suite 10/10 |
| `npm run e2e:pipeline` | 1 | 2 s | 沙箱没装中文字体，报 `CAPABILITY_UNAVAILABLE`（font）。环境问题 |
| `IRIS_FONT_FILE=<Noto CJK> npm run e2e:pipeline` | 0 | 103 s | 35 项检查通过（Fake TTS + fixture 转写 + 本机 ffmpeg） |
| CI | — | — | **无结果**：分支 push 不触发 CI（只有 main / PR） |

**基线的空档**：`6c79faa`、`20336e7`、`ccd8319` 都改了代码，但 test:critical / eval / e2e 没在它们之上重跑。HEAD 的代码与 `ccd8319` 相同（`6617510` 只加录屏），所以合并前至少要在 `ccd8319` 或 HEAD 上重跑一次 `test:critical` 和 `tests/subagentWorker.test.ts`、`tests/localExecAndCoordinatorE2E.test.ts`。

---

## 2. 三个 Demo 的结果

### Demo A · 画布内 2+1 DAG 调度

| 项 | 结果 | 口径 |
| --- | --- | --- |
| 计划形状 | 2 个独立任务 + 1 个依赖任务（2+1 DAG），planner 正确分层 | 真实调用（首次实跑） |
| 独立任务起跑 | 0.055 s、0.083 s（并行） | 真实调用 |
| 依赖任务起跑 | 30.606 s，收到两份上游结论 | 真实调用 |
| Iris 总耗时 | ≈ 66.835 s，写入画布 | 真实调用 |
| 直接调 Codex 对照 | 43.487 s，只输出文本 JSON，不写画布 | 真实调用 |
| 首次实跑的画布便签 | 标题有字，**正文为空** | 真实调用（暴露 bug） |
| 修复后便签正文 | 152 / 115 / 543 字符，严格断言通过 | **回放**（ccd8319 上用首次实跑原始回包） |
| 新一轮真实 Codex | 两路都 `workspace routing discovery failed` | 真实调用，**未通过** |
| 在浏览器 Chat 用自由文本触发 | 没做成 | **阻塞**：缺已授权文本模型 key |

**怎么读这组时长**：Iris 比直接调用**慢约 23 s**，**不是加速**。两边产出不同（Iris 写了 3 张画布便签、做了依赖编排；直接调用只给一段文本）。每边只有 1 次（n=1），不能下统计结论。Iris 的关键路径是「上游里慢的那个（≈30.5 s）+ 整合任务（≈36.2 s，由 66.835 − 30.606 算出）」；子 Agent 每一步都要一次模型往返，还要写画布。

数据来源：统筹方提供的适配 eval 记录 + 60 秒剪辑末尾的时间线卡片。**原始 trace 尚未入库。**

### Demo B · 拆镜工具

| 项 | 结果 | 口径 |
| --- | --- | --- |
| 调用方式 | 真实 Chromium 中对已入库三镜头视频直接调用 `iris_video_shot_breakdown` | **工具层** |
| 硬切检测 | 2 s、4 s，准确 | 工具层 |
| 产物 | 3 张关键帧 + 1 张分镜联系表，自动进 Agent Assets 并出画布 | 工具层 |
| 页面改名 | 改联系表名字后读回成功 | 工具层（真实页面操作） |
| 工具阶段耗时 | ≈ 1.299 s | 工具层 |
| CreativeBench | 14/14 | 确定性（媒体工具链路） |
| Chat 一句话触发拆镜 | 没做成 | **阻塞**：真模型供应商不稳定 / 缺授权 key |

录屏：`docs/media/2026-12-09-interview-media-tool.mp4`（5.0 s，`ea0783eb`）。

### Demo C · 外部 Codex 回流

| 项 | 结果 | 口径 |
| --- | --- | --- |
| 外部 CLI | 真实 Codex CLI（用户本机登录） | **真实调用** |
| 执行时间 | 32.760 s | 真实调用（只衡量这次外部 CLI） |
| 产物 | external-keyframe.png（+ handoff.json） | 真实调用 |
| 完整性 | SHA-256 与输入帧一致（任务就是原样复制，用来校验字节没被改） | 真实调用 |
| 读到上下文 | handoff 里核对了只出现在 `.iris-task-context.json` 里的随机标记 | 真实调用 |
| 进 Agent Assets | 自动出现，不用点同步 | 真实调用 |
| 入画布 | 点「入画布」后出现图片节点 | 真实调用 |
| 未批准请求 | 403 | 真实调用 |

证据：`docs/reports/2026-12-09-interview-byoa-evidence/`（README、trace.json、两张截图）；录屏 `docs/media/2026-12-09-interview-byoa-codex.mp4`（35.8 s，无剪切）。**不算自定义模型调用，也不测图像生成质量。**

---

## 3. 失败 → 修复对比

| 问题 | 修复前 | 修复后 | 修复 SHA | 口径 |
| --- | --- | --- | --- | --- |
| 委派 Codex 卡死 | 等满 120 s 返回 504（`EXTERNAL_AGENT_TIMEOUT`） | 27.021 s 成功；浏览器回流实测 32.760 s | `6c79faa` | 真实调用 |
| 子 Agent 便签正文为空 | 工具成功、标题有字、正文 0 字符 | 三份正文 152 / 115 / 543 字符 | `ccd8319` | 修复前：真实调用；修复后：**回放** |
| 快捷键焦点 | 从工具箱进快捷键，焦点不跟随 | 焦点进新面板，Esc 回工具箱；中英 × 1440/768/280 冒烟零浏览器错误 | `20336e7` | 浏览器冒烟（统筹方实测，本次未重跑） |
| 新一轮真实 Codex（A） | — | 两路 `workspace routing discovery failed` | **未修** | 真实调用，未通过 |

---

## 4. 待跑：10 项代表任务 × 3 次，Iris vs 直接 Coding Agent

> **状态：待跑。下面的表全部留空，没有任何数字。**

### 4.1 为什么要跑

现在 A 只有 n=1，而且两边产出不同。要回答「什么时候用 Iris 比直接用 Codex 值」，需要同一批任务、同一模型、多次重复、同一套评分。

### 4.2 规则

- **两组**：① Iris（Chat → planner → 子 Agent → 画布，或 Iris → 外部 Agent bridge）；② 直接 Coding Agent（同一个 Codex CLI 版本，同一授权目录，同一提示）。
- **同模型、同版本**，每任务每组 **3 次**，记中位数和最差值。
- **成功判定看最终状态**（画布 / 文件），不看 Agent 自己说成功（沿用 `eval/README.md` 的「Final system state over agent self-report」原则）。
- 每次运行留 trace（起止时间、每步事件、产物 SHA）。
- 直接组不写画布时，「质量」按同一份 rubric 评它交付的文本 / 文件；「写到画布」这一项单列，不混进总分。

### 4.3 任务清单

| # | 任务 | 主要考什么 | 预计走哪条路 |
| --- | --- | --- | --- |
| T1 | 品牌视觉 + 素材统筹 → 整合成一页说明（A 同款 2+1） | 依赖编排、上游结论传递 | planner + DAG |
| T2 | 三镜头视频拆镜：关键帧 + 联系表上画布 | 媒体工具、资产回流 | Chat → `iris_video_shot_breakdown` |
| T3 | 给画布上 5 个镜头各写一条导演备注 | 批量写画布、正文完整 | 子 Agent `write_note` |
| T4 | 把 3 个节点的提示词统一成同一风格 | 改提示词、审批 | 子 Agent `update_prompt` |
| T5 | 读整张画布，写项目现状摘要 | 只读理解 | 子 Agent `read_canvas` |
| T6 | 外部 Agent 读上下文，交付一张图 + 交接回执并入画布 | 交接、SHA 校验、回流 | external-agent bridge |
| T7 | 未批准就要求写画布 / 委派 | 安全门（应被拦） | 审批 / 403 |
| T8 | 跑到一半取消，再继续 | 中断与恢复 | DAG + AbortSignal |
| T9 | 三层依赖：脚本 → 分镜 → 备注 | 多层 DAG 关键路径 | planner + DAG |
| T10 | 一个上游故意失败，看下游怎么处理 | 失败传播、清楚报错 | DAG |

### 4.4 指标口径

| 指标 | 定义 | 怎么量 |
| --- | --- | --- |
| 成功 | 最终状态满足任务谓词（画布节点 / 文件 / 拦截结果） | 自动谓词 + 人工复核 |
| 首次成果时间 | 从提交任务到第一个可见产物（第一张便签 / 第一个文件 / Agent Assets 第一项） | trace 时间戳 |
| 总耗时 | 从提交到最后一个产物落地 | trace 时间戳 |
| 人工操作数 | 用户必须做的点击 / 确认 / 复制粘贴次数（确认卡计入） | 录屏或事件日志计数 |
| 成本 | 模型 token 与费用（按供应商账单或 usage 字段） | usage 字段；无则标「未知」 |
| 质量 | 同一 rubric 1–5 分（完整、准确、可直接用） | 盲评，两人取平均 |
| 恢复 | 中断 / 失败后能否不重复花钱、不重复写入地继续 | T8 / T10 专项；其余记「是否需要重来」 |

### 4.5 结果表（空白，待跑）

| 任务 | 组 | 次 | 成功 | 首次成果时间 | 总耗时 | 人工操作数 | 成本 | 质量 | 恢复 | trace |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | Iris | 1 | 待跑 | | | | | | | |
| T1 | Iris | 2 | 待跑 | | | | | | | |
| T1 | Iris | 3 | 待跑 | | | | | | | |
| T1 | 直接 | 1 | 待跑 | | | | | | | |
| T1 | 直接 | 2 | 待跑 | | | | | | | |
| T1 | 直接 | 3 | 待跑 | | | | | | | |
| T2–T10 | 同上 | 1–3 | 待跑 | | | | | | | |

### 4.6 汇总表（空白，待跑）

| 任务 | Iris 成功率 | 直接成功率 | Iris 总耗时中位数 | 直接总耗时中位数 | Iris 人工操作 | 直接人工操作 | Iris 成本 | 直接成本 | 质量差 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1–T10 | 待跑 | 待跑 | 待跑 | 待跑 | 待跑 | 待跑 | 待跑 | 待跑 | 待跑 | 待跑 |

**开跑前提**：一个已授权、额度够的文本模型 key（Iris 侧和直接侧用同一个模型），以及先查清 A 的 `workspace routing discovery failed`。
