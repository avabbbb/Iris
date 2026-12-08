# 示例教程写进对话（2026-12-08）

![前后对比](cmp.jpg)

新手示例「用奶蛙做一个 LOGO」是脚本回放（不调模型、不花钱），以前只改画布：画布上已经出了 3 个方案，右侧对话还是一片空白，新用户第一次就看不到「对话 ↔ 画布」是连着的。这一轮让教程的每一步也出现在对话里，用的是真实对话同一套消息结构（用户气泡、折叠的步骤时间轴、回复）。

## 改了什么

- `components/agent/sampleTutorialTranscript.ts`（新）：纯函数 `sampleTutorialMessages(step, approved, language, prompt)`，按教程当前这一步合成消息：发送前（第 1 步上传、第 2 步还没按发送）为空；发送后是你说的那句话；看完照片后是两条已完成的步骤「看照片 / 找轮廓」和一句「出 3 个 logo 方案之前先问你」；确认后加「你确认了」；出图后加「出 3 个方案」和一句回复（挑一张 / 设为封面或导出 / 做好了）。只放**做完**的步骤——脚本不在「运行中」，没做完的工具行会被画成「已中断」，所以进行中的那一步写成一句「在看照片、找轮廓…」/「在出 3 个方案…」。每句回复都以「示例 · 」开头。
- `components/workflow/naiFamilySampleLogoTrack.ts`：新增只读的 `sampleLogoTutorialApproved()`（是否已经点过「确认」）。教程本身的行为没有改。
- `components/agent/IrisAgentPanel.tsx`：订阅教程的 guide（每走一步换一次），在这张示例画布、你还没发过消息时，把合成的示例消息交给同一个 `WorkflowAgentMessages` 显示，并收起空状态。只是显示：不写进会话、不进复制 / 导出、不影响输入框（输入框仍提示「示例教程全程免费，跟着向导走就好」）。你一旦自己发消息，就显示真实对话。

没有动画布左栏和缩放。

## 验证

- `npx tsc --noEmit -p .`：0 错误。
- `vitest`：新增 `tests/sampleTutorialTranscript.test.ts`（3 例：发送前为空、按步骤只放做完的工具行且回复都标「示例」、英文界面说英文）；`sampleLogoTutorial`、`workflowSampleStart`、`irisAgentPanel`、`irisAgentPanelState` 全过。
- `guard:portability` / `guard:module-case` / `guard:architecture` / `docs:check` 全过。
- 截图（Playwright 1440×900，深色，真实入口：首页 → 示例「用奶蛙做一个 LOGO」→ 下一步 → 发送 → 确认）：Before 第 4 步右侧对话为空；After 对话里有「把奶蛙做成极简黑白 logo」、折叠的「完成了 4 个操作」和示例回复。

## 局限 / 已知问题

- 第 3 步「等你确认」时，画布上的确认气泡（既有的在场层）会盖住对话栏左上角一小块，这一轮之前就这样（Before 同样位置），没有在这一轮改。
- 对话里没有镜像画布的「先不 / 改一下 / 确认」按钮：确认仍在画布气泡上点（或按 Tab）。差距报告里「两边同一个 request id、点一边两边一起消失」的做法留作下一步。
