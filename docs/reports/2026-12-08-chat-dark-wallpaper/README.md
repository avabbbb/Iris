# 聊天页只做深色：壁纸不再渐变成浅灰（2026-12-08）

![前后对比](cmp.jpg)

聊天页的壁纸以前照 Hark 录屏取色，从顶部的藏青一路渐变到底部的浅灰紫（#9d989d）。Iris 只有暗色，下半屏这么亮就不对了，还逼着日期小字、起手式胶囊都要先垫一层深底才看得清。现在顶部保留同一个藏青，往下继续压暗到近黑藏青，整页都是深色。

## 改了什么
- `styles/chatGlassMotion.css`：`--chat-wallpaper` 改为 `#1b2b55 0% → #0e1324 100%` 六段深色渐变；纯色兜底 `--chat-wallpaper-fallback` 改为 `#161f3c`。
- 为浅底补对比度的那几层（胶囊下的深炭底等）暂时保留：在深底上它们不影响观感，删掉要连带改多处测试，留给后续清理。

## 验证
- Playwright 1440×900，真实入口（首页 → 示例 → 顶部「聊天」）前后截图，见上图。
- `tests/chatHarkReplicaV2.test.ts` 新守卫：壁纸里不许出现 `#9d989d`，每个色标的相对亮度都 < 0.05；`chatHarkReplicaV2Iter4` 的 AA 计算改用新壁纸最亮的一段（顶部）。
- `tsc --noEmit` 0 错误；chat / hark / theme / guardrail 相关 24 个 vitest 文件 164 项通过。
