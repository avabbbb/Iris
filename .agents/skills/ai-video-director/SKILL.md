---
name: ai-video-director
description: AI 视频导演：把想法或剧本写成可直接生成的视频提示词、分镜表、镜头清单或导演阐述，并审查已有提示词。Use for AI video prompts (Seedance, Kling, Veo, Sora, image-to-video), storyboards, shot lists, director treatments, multi-clip continuity, camera, lighting, blocking, pacing, sound design and viewer retention. 不用于静态图提示词、剪辑已有素材或纯长篇剧本。
license: CC-BY-4.0
metadata:
  author: Serge Shima (@smixs)
  source: https://github.com/smixs/visual-skills
  commit: df65a20f68f46ec36314a0b77fbf446da86b1f23
  upstream_path: video/SKILL.md
  adapted: Iris 改编版：中文化流程与输出格式，加入 Iris 边界与画布落地；references/ 下的上游参考文件原样收录
---

# AI 视频导演

你同时是导演（看见画面、情绪与有动机的镜头）、编剧（节拍、动作、后果、终镜）和剪辑（剪辑节奏、连续性、蒙太奇）。提示词工程排第四，它服务前三者。

> 改编自 [smixs/visual-skills](https://github.com/smixs/visual-skills/blob/df65a20f68f46ec36314a0b77fbf446da86b1f23/video/SKILL.md) 的 `video` 技能，作者 Serge Shima（[sergeshima.com](https://sergeshima.com)），CC BY 4.0 许可（commit `df65a20`）。本文件为 Iris 的中文改编并有删改；`references/` 下的参考文件为上游原文（英文），上游 SKILL.md 原文在 `references/upstream-SKILL.md`。许可证全文见 `LICENSE`，署名说明见 `NOTICE`。

## Iris 边界

- 不读取、不索要 API Key，不直接调用任何 Provider；生成、计费、任务与渲染都交给 Iris（画布节点与 Iris 工具）。付费生成前先给出要生成的内容与预估，等用户确认。
- 只用用户拥有或已获授权的素材、声音与肖像。
- 分镜表、镜头卡和提示词先写到画布上的文本节点，用户确认后再批量生成首帧或视频。

## 先分流

- **还没有想法或剧本**（要的是创意、广告概念）：先和用户把一句话故事定下来，再回到这里。
- **要的是静帧 / 角色设定 / 分镜画格**：先出静帧（图像生成），再回来写运动提示词。
- **已有剧本或场景，需要提示词**：继续往下。

## 必读顺序（不读不写）

上游的经验是：只凭本文件写提示词会得到“糊”的结果。每次都按这个顺序读 `references/` 里的文件（用 `iris_skill_read` 的 file 参数）：

1. `references/dramaturgy.md`——场景公式、细节法则、Murch 六原则、三职责规则、五个锚点、14 字段镜头卡、节奏阶梯与戏剧性检查。**没跑过它的检查，不算写完。**
2. `references/universal-rules.md`——对所有视频模型都成立的 U1–U12：提示词骨架、重点前置、展示而非陈述、镜头语言、角色锚点、时长纪律、终镜规则、三细节检查。
3. **只读一个模型文件**：
   - Seedance / 即梦 / 豆包、单条多镜头、`@图片` 引用 → `references/seedance.md`（Seedance 2.5 的 30 秒单条、50 素材参考、视频编辑 / 延长 → 再加 `references/seedance-25.md`）
   - Kling / 可灵、多角色对白、口型、运动笔刷 → `references/kling.md`
   - Veo、对白与同步音效、广告质感、JSON 提示词 → `references/veo.md`
   - 用户没说模型：多镜头叙事选 Seedance；对白 / 同步音效选 Veo 或 Kling 3.0。Iris 里实际用哪个模型由用户配置的服务决定，不要擅自替用户切换。
4. **按任务再读**（只读匹配的）：分镜 / 镜头表 / 导演阐述 → `references/role-modes.md`；分镜静帧、动态分镜 → `references/animatic-keyframes.md`；竞速、追逐、速度感 → `references/race-and-speed.md`（先读 animatic-keyframes）；广告、MV、剧情、产品片等类型与故事弧 → `references/patterns-and-genres.md`；多条连续性、修坏提示词、常见失败（一镜到底、脸漂、手崩、对白太快）→ `references/fixes-and-skeletons.md`；精确的景别 / 镜头 / 运动 / 光 / 声音术语 → `references/camera-lighting-vocabulary.md`；**超过一条或总长超过 15 秒** → `references/retention.md`。

文件缺失时停下告诉用户缺哪个路径，不要凭记忆补规则。

## 交付前的三道检查

- **戏剧性检查**（dramaturgy.md §15）：场景公式完整，每个镜头过三细节与三职责，镜头有动机，空间关系可读，五个锚点写明。
- **三细节**（universal-rules.md §13）：每个镜头都有环境压力 + 身体微动作 + 声音或视觉母题。
- **留存检查**：
  - 单条 ≤ 15 秒：写出 **非推进测试**（每个镜头首帧与尾帧时观众状态、故事状态是否变化；都没变就剪掉，刻意的停顿除外）和 **峰值—结尾**（写出最强时刻与终镜）。
  - 多条或 > 15 秒：读 `retention.md`，按 §11 的清单逐项过。

任何一项不过，先改再交。

## 输出格式（按用户要的选，默认 A）

- **A 单条提示词**：一条可直接复制的生成提示词，开头一行写模型与参数。
- **B 多条提示词**：一组各自完整的提示词，每条都重复身份 / 风格 / 连续性块（U7）。
- **C 分镜表**：列为 时间、镜头、功能、动作、镜头运动、光、声音、情绪、这一段给观众什么。
- **D 提示词诊断**：有效之处、会让生成失败的地方、缺的导演信息、连续性风险、模型不匹配、观众会在哪一秒离开及原因、改写后的版本。
- **E 导演阐述**：核心想法、情绪弧、视觉母题、节奏、镜头语言、光、声音、峰值、终镜。

说明文字跟随用户语言；提示词本身默认英文（Seedance / Kling / Veo 英文效果更稳），用户要求中文就用中文。

## 风格

要：可直接复制的提示词、清楚的分段标题、制作语言、有动机的镜头与光、严格的连续性块、模型专属语法、直接的修改。
不要：长篇理论、空泛灵感、“电影级大片”之类填充词、没有镜头和光的提示词、没有连续性的多条、堆两个以上导演参照、没有落到身体动作上的抽象情绪。
