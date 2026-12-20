---
name: subtitle-translation
description: 字幕翻译与断句：把 SRT 或逐字稿翻成简体中文、英文或双语字幕，按标点重新断句（每条在真实句读处结束），控制每行字数与阅读速度，校验时间码。纯文本，不烧录、不配音。Use for translating subtitles, SRT translation, bilingual subtitles, re-segmenting cues that end mid-sentence, or preparing subtitles before a TTS dub. 触发词：翻译字幕、中文字幕、双语字幕、字幕断句。
license: MIT
metadata:
  author: Jianshuo Wang 王建硕 (@jianshuo)
  source: https://github.com/jianshuo/claude-skills
  commit: bcc009747d2d2ef01b642d03b7d0f0c4f69a032d
  upstream_path: wjs-translating-subtitles/SKILL.md
  adapted: Iris 改编版：中文化并精简；去掉与上游其它 wjs-* Skill 的衔接，结果写回画布
---

# 字幕翻译与断句

源语言 SRT 进，目标语言（或双语）SRT 出。**只处理文本**：烧录和配音交给 Iris 的渲染与配音能力。

> 改编自 [jianshuo/claude-skills](https://github.com/jianshuo/claude-skills/blob/bcc009747d2d2ef01b642d03b7d0f0c4f69a032d/wjs-translating-subtitles/SKILL.md) 的 `wjs-translating-subtitles`，作者王建硕（Jianshuo Wang），MIT 许可（commit `bcc0097`）。本文件为 Iris 中文改编并有删改；上游原文（含西语→中 / 英示例）见 `references/upstream-SKILL.md`，许可证见 `LICENSE`。

## Iris 边界

- 不读取、不索要 API Key，不直接调用 Provider；需要转写时用 Iris 的转写能力。
- 不编造听不清的内容。结果写进画布上的文本节点，文件名按下文规则。

## 选目标语言（只问一次）

- “翻成中文 / 中文字幕” → `zh-CN`；“English subs” → `en`；“双语” → 源语言与目标语言各一份，可再加一份合并的双语 SRT。
- 中文与英文是验证过的目标；其它语言按同样规则做。

## 通用原则

- 意思优先于字面；保持说话人的语气（随意对随意，正式对正式）。
- 用字幕式的简洁语言：中文约每秒 3 字词、英文约每秒 3–4 词，超出就来不及读。
- 人名、品牌、文化指涉、术语不过度翻译；数字、日期、地名准确。
- 没有对应说法时翻意思，不做逐字直译，不要机翻腔。

## 译成简体中文

- 随意口语用自然普通话，正式内容用书面普通话；只用简体字（除非用户要繁体）。
- 每行约 **15 个汉字** 以内，每条最多 2 行（极长时才 3 行）。
- 用中文标点：，。；：、——，不混入英文逗号句号。
- **删掉多余的指示词**「这」「那」「这个」「那个」「那份」「那种」：源语言的 that / eso 常被机翻成「那份……」。例：「运用那份能量」→「运用能量」，「正是在这合一里」→「正是在合一中」。只有真正表示指代或对比时才保留。

## 译成英文

- 自然口语，不要翻译腔（“It is precisely through…” → “It’s by…”）。
- 每行约 40–42 个字符（7–9 个词），每条最多 2 行，单行硬上限 50 字符。
- 用 ASCII 标点 `, . ; : —`，避免弯引号，保证 SRT 通用。

## 按标点重新断句（必做）

转写按停顿断句，不按语法，常常一条在句子中间结束。逐条配音会在原说话人没停的地方插入停顿，读字幕也别扭。

- 中文每条必须以 `，。；：——、` 结束；英文以 `, . ; : —` 结束，不在 “kind of” “in order to” 这类短语中间断。
- 每条都在真实标点处结束，绝不以名词、动词、连词、冠词收尾流到下一条。
- 可以把一条源字幕 **拆** 成 2–4 条，时间按字符位置在原时长内插值；也可以把跨条的同一分句 **合并**，起点取前一条、终点取后一条。
- 每条 3–8 秒为宜；短于约 1.5 秒会显得碎，长于约 10 秒通常漏了断句点。2–3 分钟的讲话通常从 12–18 条原始字幕变成 25–40 条，不必保持原条数。

## SRT 规则

```
1
00:00:01,200 --> 00:00:04,800
中文字幕内容
```

- 序号从 1 连续编号；时间码 `HH:MM:SS,mmm`，毫秒用 **逗号**（转写工具常写成句点，一律改正）。
- 时间不重叠；除必要外保持原时间。
- 每条 1–2 行；过长且时间允许就拆。字幕文件里不写任何说明。

双语：源语言在第一行、目标语言在第二行，保持时间，两行都要短到读得完。

## 输出与命名

默认输出 **仅目标语言 SRT**，需要时附一句不确定说明。其它可选：双语 SRT、无时间码译文、源 / 译对照表。命名：`input.zh-CN.srt`、`input.en.srt`、`input.es-zh.srt`（双语）。

`[inaudible]` / `[unclear]` 保留在译文里，不补内容；若导致句子不通，在回复里说明，不写进 SRT。

## 交付前检查

- 序号连续；时间码合法、不重叠、毫秒用逗号。
- 译文自然，语气保留；行长在上限内；专有名词准确。
- 没有一条在分句中间结束；没有编造内容。
