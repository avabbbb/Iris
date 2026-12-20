---
name: short-video-script
description: 短视频脚本与口播：把一个核心判断写成 3 个开头钩子、可说出口的口播稿、分镜 / 录屏清单、能独立成立的字幕稿和封面标题，适配抖音、视频号、小红书、Reels、Shorts、YouTube。Use for short-video scripts, voice-over scripts, hooks for the first 3 seconds, talking-head or faceless explainer plans, subtitles that stand alone, and multi-platform versions.
license: MIT
metadata:
  author: Yanhua (@yanhua1010)
  source: https://github.com/yanhua1010/self-media-content-workflow
  commit: 351b5a276a014b8f216c6a1d489dd0430ec37de0
  upstream_path: skills/self-media-short-video/SKILL.md
  adapted: Iris 改编版：保留原则、结构、分镜与输出包；去掉数字人平台上传与发布流程，生成与配音改走 Iris
---

# 短视频脚本与口播

> 改编自 [yanhua1010/self-media-content-workflow](https://github.com/yanhua1010/self-media-content-workflow/blob/351b5a276a014b8f216c6a1d489dd0430ec37de0/skills/self-media-short-video/SKILL.md) 的 `self-media-short-video`，作者 Yanhua，MIT 许可（commit `351b5a2`）。本文件为 Iris 改编并有删改：去掉数字人平台上传、发布与上游其它 Skill 的衔接；上游原文见 `references/upstream-SKILL.md`，许可证见 `LICENSE`。

## Iris 边界

- 不读取、不索要 API Key，不直接调用 Provider；配音、画面生成与渲染都走 Iris。付费生成前先给方案与预估，等用户确认。
- 没有原片、也没有明确的成片授权时，默认停在 **可拍摄方案**，不擅自生成成片。
- 数字人或声音克隆只在用户明确选择、并确认肖像与声音权利后才做；不代替用户上传头像或录音。

## 原则

- 一条视频只讲一个核心判断。
- 前 3 秒给出冲突、结果、利益或具体场景；优先用第二人称（“你……”）或一句会反复出现的母题句把观众拉进来。
- 字幕必须能脱离声音独立成立：关掉声音只看字幕也能看懂。
- 口播必须说得出口，不把长文章切成字幕。
- 画面承担证明、演示、对比或情绪任务，不重复字幕。
- 优先用真实人物声音、产品录屏和真实证据，不默认数字人或动画。

## 确认输入

目标平台、受众、内容目标、时长、出镜方式、可用素材、核心判断、行动号召、不能展示的内容。缺少会改变方案的信息时最多问 3 个问题。

## 模式

- **方案模式**（默认）：交付可拍摄方案。
- **真人剪辑模式**：用户提供原片并要求剪辑时，用 Iris 里可用的视频、字幕、音频能力。
- **动画解说模式**：用户明确要无真人出镜的成片时，在画布上生成合成配音、画面与镜头，先出主版本；配乐要写明授权与署名。

## 结构（选一种）

- 问题 → 方法 → 例证
- 结果 → 过程 → 教训
- 冲突 → 选择 → 后果
- 演示 → 解释 → 适用边界

结尾给一个记忆点和一个主要行动。

## 分镜

每个镜头写清：时间和时长；景别、画面、人物动作或录屏操作；口播、字幕和屏幕文字；证据、B-roll、音效、BGM 与转场。所有镜头时长之和等于目标时长，字幕与口播事实一致。分镜表写进画布文本节点，方便逐镜生成首帧。

## 多平台

先定主版本（YouTube 通常 16:9，竖屏平台 9:16），再派生其它版本：横转竖（原生重排或包装）、烧录字幕或 SRT、各平台封面、AI 标识和配乐署名。TikTok 与 Reels 可共用一个无水印竖屏成片，钩子放在前 1–2 秒。

## 输出包

1. 3 个钩子和推荐版本。
2. 完整口播稿。
3. 分镜表或录屏清单。
4. 字幕稿。
5. 封面标题和画面说明。
6. 发布标题、正文、话题和 BGM 建议。
7. 拍摄或素材缺口。

动画解说模式另交：主版本与派生版本、字幕文件、封面、配乐授权与署名、发音词表、事实来源清单。
