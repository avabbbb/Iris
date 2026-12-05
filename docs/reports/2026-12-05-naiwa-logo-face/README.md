# 奶蛙换脸：照用户的 logo 重画，取代像素精灵（2026-12-05）

用户：像素版奶蛙太怪、太丑，不如照我的 logo 多做几个动作。

## 做法

- 新组件 `components/brand/NaiwaFace.tsx`：照 `public/favicon.png`（托腮奶蛙）和示例里用户的三张表情（呆脸 / 托腮 / 大笑）矢量重画——暖黄圆脸 + 深色描边、两只鼓出的鼠尾草绿眼圈 + 黑眼珠、一字嘴。不用位图。
- 每个 Agent 状态 = 一个表情 + 一个小动作（`styles/naiwa.css`，只动 transform）：

| 状态 | 表情 | 动作 |
| --- | --- | --- |
| 空闲 | 呆脸 | 4.2s 眨一次眼 |
| 想 | 托腮（logo 那只手） | 眼珠往右上看、头歪 6°、手指轻点 |
| 干活 / 飞 / 放置 | 呆脸 | 眼珠左右扫、轻轻点头 |
| 听 | 小 O 嘴 | 一下一下凑近 |
| 等你 / 等确认 | 撇嘴 | 歪头 |
| 做完 | 大笑（眯眼 + 张嘴） | 弹两下 |
| 出错 | 小眼珠 + 波浪嘴 | 抖两下 |
| 排队 | 半闭眼 | 慢慢呼吸 |

- 减弱动效：全部停在静态表情。并行的家人只换眼圈颜色（身份色），领队头上一顶小王冠。
- `NaiwaAgent` 与 `NaiwaSprite`（画布上的奶蛙）都改用 `NaiwaFace`，对外接口不变；像素文件（`NaiwaPixel`、`naiwaPixelArt`）暂留不删，没有业务代码再用。

![八个表情](faces.png)
![聊天页前后](cmp-face-chat.jpg)
![画布新手示例](canvas.jpg)

## 验证

- `tsc --noEmit` 通过；奶蛙相关 16 个 vitest 文件全绿。改写了锁着像素精灵的守卫（`agentWorkingOrb`、`naiwaAgentSystem`、`tapnowCanvasParity`），改为守新脸：每个状态一个表情、无位图、减弱动效停住。
