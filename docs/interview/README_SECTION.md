<!--
  拟加入 README.md 的小节草稿。本次不改 README 本体。
  建议位置：「What works today」之后、「Roadmap」之前。README 主体是英文，下面给中文版；如需英文版可照此翻译，口径不变。
  链接路径以仓库根目录为基准。
-->

## 0.2.0 Interview Edition（候选版）

> 分支 `release/0.2.0-interview`。这一版只收录验证过的东西，每一项都标了口径。

**一句话**：你本机的 Coding Agent 干完活，产物能自动回到 Iris 的画布；画布里的多个子 Agent 能按依赖顺序接力。

| 能力 | 口径 | 证据 |
| --- | --- | --- |
| 外部 Codex CLI 读画布上下文、交回文件，产物自动进 Agent Assets，一键入画布 | 已验证 · 真实调用（32.760 s，SHA 一致） | [实测报告](docs/reports/2026-12-09-interview-byoa-evidence/README.md) · [35.8 s 无剪切录屏](docs/media/2026-12-09-interview-byoa-codex.mp4) |
| 未批准的外部委派被拒绝 | 已验证 · 403 | 同上 |
| 委派不再卡满 120 秒（关闭子进程 stdin） | 已验证 · 修后 27.021 s 成功 | `6c79faa` |
| 规划器把任务排成依赖图：两个子 Agent 并行开工，第三个等上游结论接力 | 已验证 · 单次真实 trace | [技术备忘](docs/interview/TECH_MEMO.md) |
| 子 Agent 便签正文写入画布 | 回放（首次实跑原始回包；152 / 115 / 543 字符） | `ccd8319` |
| 视频拆镜：硬切检测、关键帧 + 分镜联系表自动上画布 | 工具层（直接调用，不经过对话模型） | [5 s 录屏](docs/media/2026-12-09-interview-media-tool.mp4) |

**还没有的**：在 Chat 里一句话触发调度或拆镜（缺已授权文本模型 key）；自定义模型配置验证；Iris 与直接 Coding Agent 的 10 项 × 3 次对照（[计划](docs/interview/EVAL.md)）。分支 push 不触发 CI。

**关于速度**：多 Agent 调度那次 Iris 用了约 66.8 s，直接调用 Codex 43.5 s，但两边产出不同、各只跑一次。这不是加速，也不该拿来比快慢。

[60 秒证据剪辑](docs/media/2026-12-09-interview-evidence-60s.mp4) · [支持矩阵（0.2.0）](docs/interview/SUPPORT_MATRIX_0.2.0.md) · [评测记录](docs/interview/EVAL.md) · [图文报告](docs/interview/report.html)
