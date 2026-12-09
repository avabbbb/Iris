# Iris 0.2.0 Interview Edition · 支持矩阵（候选版）

> 这份表只管 0.2.0 面试版这一轮的证据，不替代仓库根目录的 `SUPPORT_MATRIX.md`（那份是 Closed Beta 发布口径）。
> HEAD `6617510`。状态只有五种：

| 状态 | 意思（大白话） |
| --- | --- |
| **已验证** | 真程序 / 真模型被调用，在真实浏览器或真实 CLI 里看到结果 |
| **工具层** | 直接调工具跑通，跳过了对话模型（不是「Agent 自己决定去调」） |
| **回放** | 用一次真实运行的原始回包重放，模型没再被调用 |
| **阻塞** | 想验证，但前置条件缺失（通常是没有已授权的模型 key） |
| **未验证** | 代码在，本轮没有证据 |

## 功能 × 状态 × 证据

| 功能 | 状态 | 证据 | 边界 |
| --- | --- | --- | --- |
| 外部 Codex CLI 委派（BYOA） | **已验证** | `docs/reports/2026-12-09-interview-byoa-evidence/trace.json`：32 760 ms，事件流完整 | 只衡量这次外部 CLI 执行；Codex 用的是用户本机登录 |
| 委派审批门禁（未批准 → 403） | **已验证** | 同上 README「审批门禁」行；代码 `DELEGATION_APPROVAL_REQUIRED` | — |
| 委派不再卡死（stdin 修复） | **已验证** | `6c79faa`：修前 120 s → 504，修后 27.021 s 成功；`tests/localExecAndCoordinatorE2E.test.ts` 断言 `stdio` | 27.021 s 与 32.760 s 是两次不同运行 |
| 产物自动进 Agent Assets（不点同步） | **已验证** | trace.json `visible: true`；截图 `img/agent-assets.png`；录屏 `docs/media/2026-12-09-interview-byoa-codex.mp4`（35.8 s 无剪切） | 测的是交接链路；SHA 相同是因为任务要求原样复制 |
| Agent Assets「入画布」出节点 | **已验证** | trace.json `visible: true`；截图 `img/canvas.png` | — |
| planner 2+1 DAG 分层与并行起跑 | **已验证（单次）** | 统筹方适配 eval：55 ms / 83 ms 起跑，30.606 s 依赖任务起跑并收到两份上游结论，≈66.835 s 完成 | n=1；原始 trace 未入库；不是在浏览器 Chat 里用自由文本触发 |
| 直接 Codex 对照（同需求） | **已验证（单次）** | 43.487 s，只输出文本 JSON | 产出与 Iris 不同，不可直接比快慢；不得写成「Iris 加速」 |
| 子 Agent `write_note` 便签正文 | **回放** | `ccd8319` 上回放首次实跑原始回包：152 / 115 / 543 字符；`tests/subagentWorker.test.ts` 先红后绿 | 修复后没有新的真实实跑成功 |
| 子 Agent 新一轮真实实跑（Codex 线路） | **阻塞（失败）** | 两路 `workspace routing discovery failed` | 原因未查清 |
| Chat 自由文本 → planner 调度（浏览器 UI） | **阻塞** | — | 缺已授权的 Iris 文本模型 key / 供应商额度 |
| 视频拆镜 `iris_video_shot_breakdown` | **工具层** | 录屏 `docs/media/2026-12-09-interview-media-tool.mp4`（5.0 s）：硬切 2 s / 4 s，3 帧 + 1 联系表进 Agent Assets 并出画布，改名读回，≈1.299 s | 不经过对话模型 |
| Chat 一句话触发拆镜 | **阻塞** | — | 同上，缺模型 key |
| CreativeBench 媒体工具链路 | **工具层** | `npm run eval:creative` 14/14 | 确定性，`llmReasoningMs: null` |
| 画布快捷键焦点 / 双语响应式冒烟 | **已验证（浏览器冒烟）** | `20336e7`；`scripts/chrome-browser-smoke.mjs` 中英 × 1440/768/280 零浏览器错误 | 统筹方实测，本次未重跑 |
| 类型检查 | **已验证（确定性）** | `tsc` 0 错误（`659a063` 232 s；`ccd8319` 228 s） | — |
| IrisBench 规则层（validate / oracle / core / agent） | **已验证（确定性）** | 全部退出码 0，安全硬门 PASS；core pass@1 68.7%，agent 执行部分 83.3% | 16 个任务规范哈希过期；codex runner 未开（blocked），不是真实 Codex 评测 |
| test:critical | **已验证（确定性）** | 10/10，246 s | 跑在 `659a063`，修复提交之后未重跑 |
| e2e:pipeline（Agent 视频流水线） | **已验证（确定性，需字体）** | 缺中文字体时失败；设 `IRIS_FONT_FILE` 后 35 项检查通过 | Fake TTS + fixture |
| 自定义模型配置（用户声明模型） | **未验证** | — | 本轮无证据 |
| OpenAI 兼容真实供应商 | **未验证** | 根 `SUPPORT_MATRIX.md` 仍为 Experimental / unverified | — |
| 10 项代表任务 × 3 次对照 | **未验证（待跑）** | 计划与空白表见 `EVAL.md` §4 | — |
| CI | **未验证** | 分支 push 不触发 CI | 需开 PR 或合入 main 才有 |
