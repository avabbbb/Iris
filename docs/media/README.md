# Iris 操作录屏归档（docs/media）

这里只放 **Iris 自己界面** 的录屏，给 README 和宣传片取素材用。不放 TapNow、MagicOS、zenless.tools 等第三方站点的参考录屏（那些留在项目笔记里，不进仓库）。

规则（[AGENTS.md](../../AGENTS.md) §4 Dreaming、[project-rules §11](../dev/project-rules.md) 第 5 条；跨目录总索引见 [assets/INDEX.md](../assets/INDEX.md)）：每个 UI / 功能阶段的交互录屏放进这里，并在下表加一行。H.264 mp4、≤1080p、`+faststart`、单个 ≤ 约 8 MB；README 用的 GIF ≤ 3 MB。文件名 `<录制日期>-<主题>.mp4`。

| 文件 | 内容 | 时长 | 分辨率 | 大小 | 录制时的 commit | 建议用途 |
| --- | --- | --- | --- | --- | --- | --- |
| [2026-12-09-interview-evidence-60s.mp4](2026-12-09-interview-evidence-60s.mp4) | 外部 Codex 浏览器实跑、媒体工具实拍、DAG 的真实模型调用记录。已标明文字卡片、真实录屏与验证范围。 | 60.0 s | 1440×900 | 1.69 MB | `6c79faae` 至 `ccd83198` 的实测证据 | Interview Edition · 60 秒开场 |
| [2026-12-09-interview-media-tool.mp4](2026-12-09-interview-media-tool.mp4) | 真实 Chromium 中直接调用拆镜工具，检测硬切、产出关键帧与分镜联系表，再在页面修改标题。此录屏不经过对话模型。 | 5.0 s | 1440×900 | 0.43 MB | `ea0783eb` | Interview Edition · Demo B 工具端验收 |
| [2026-12-09-interview-byoa-codex.mp4](2026-12-09-interview-byoa-codex.mp4) | 真实 Codex CLI 读取测试画布上下文，回传测试图，Iris 的 Agent Assets 在进入聊天时读回产物，再将图片收入画布。等待期间没有剪切。 | 35.8 s | 1440×900 | 0.99 MB | `6c79faae` | Interview Edition · Demo C |
| [2026-12-05-chat-hark-replica-v2.mp4](2026-12-05-chat-hark-replica-v2.mp4) | 主聊天 Hark 复刻 v2（只有 Iris，示例数据，mock LLM）：悬停「聊天 / 画布 / 连接」切换条 → 往上翻出现「回到最新」→ 翻回底部 → 聚焦 composer（Skill / 模型出现）→ 发一条要链接的消息 → 回复下方叠出两张 ±4° 链接卡；从 1920 宽录屏裁出聊天列 | 28.3 s | 730×1080 | 0.59 MB | `e774b61e`（录于 2026-12-05 02:12 HKT，该 commit 02:09） | 阶段报告 / 宣传片聊天段 |
| [2026-12-05-canvas-v2-drag-tether.mp4](2026-12-05-canvas-v2-drag-tether.mp4) | 拖动奶蛙离开节点 → 身后点线 tether → 松手停 600ms → 320ms 弹回原位（示例数据，在场由脚本注入，不调用模型） | 11.0 s | 608×400 | 41 KB | `3feb70d3` | 阶段报告 / 宣传片 Agent ↔ 画布段 |
| [2026-12-05-canvas-v2-multi-agent.mp4](2026-12-05-canvas-v2-multi-agent.mp4) | 多 Agent 派活：戴王冠的领队想一下 → 家人从脚边生出 → 交接 → 牵着身份色细线飞到各自节点并行 → 飞回离场（示例数据，不调用模型；TapNow 无参考，自行设计） | 8.5 s | 578×400 | 50 KB | `3feb70d3` | 阶段报告 / 宣传片多 Agent 段 |
| [2026-12-05-canvas-select-before-after.mp4](2026-12-05-canvas-select-before-after.mp4) | 选中节点 → 工具条，左 Iris 之前（薄荷光圈 + 330ms 弹簧）右之后（40ms 细框 + 120ms 工具条），0.5 倍速 | 4.8 s | 1280×520 | 58 KB | `abf5c5cd`（之前 `632099f3` 画布代码同 `68818ffb`） | 阶段报告 / 宣传片画布手感段 |
| [2026-12-05-canvas-naiwa-peek.mp4](2026-12-05-canvas-naiwa-peek.mp4) | 悬停奶蛙 → 会话迷你卡出现 / 收起（示例数据，在场由脚本注入，不调用模型） | 4.2 s | 700×440 | 31 KB | `abf5c5cd` | 阶段报告 / Agent ↔ 画布 |
| [2026-12-04-home-minimap.mp4](2026-12-04-home-minimap.mp4) | 首页项目预览 = 画布小地图：←/→ 依次看示例（照片 → logo 叠卡）、三镜头产品短片（脚本 → 三镜头 → 成片）、一句话出图、空项目、48 节点大画布；卡内封面雾与整页小地图模糊背景随选择淡化；悬停大卡出现「打开画布 →」、键盘聚焦 | 18.1 s | 1440×900 | 1.21 MB | `ce6ad205` | 宣传片（首页段落）、报告 |
| [2026-12-04-tutorial-naiwa-logo.mp4](2026-12-04-tutorial-naiwa-logo.mp4) | 新手示例「用奶蛙做一个 LOGO」全程（2026-12-04 第三次重录，去掉反相）：首页「示例」卡（三张原画）→ 第 1 步奶蛙照片 → 问 Agent「把奶蛙做成极简黑白 logo」→ 等你确认（示例 · 不调用模型、不花钱）→ 三张 logo 斜叠三选一 → 第 5 步设为项目封面（用户给的原画，黑线白底，不反相）→ 回到首页看到原画封面 | 34.2 s | 1440×900 | 0.78 MB | 本 commit（去掉反相，基于 `83db2f9d`） | README、宣传片（新手上手段落） |
| [tutorial-naiwa-logo.gif](tutorial-naiwa-logo.gif) | 同上，1.5 倍速、640 宽、10 fps 循环 GIF | 22.8 s | 640×400 | 1.19 MB | 同上 | README 内嵌（已用于 README.md「Feature tour」开头） |
| [2026-12-03-canvas-interactions.mp4](2026-12-03-canvas-interactions.mp4) | TapNow 式画布交互复刻阶段的 Iris 录屏（示例 · 咖啡广告 30s）：首页入场 → 画布、图层栏与对话面板 → 选中节点后的节点工具条与提示词条 → 奶家人「等你确认」卡（逐段内容以录屏为准） | 99.3 s | 1280×800 | 1.48 MB | `76c824e6`（按录制时间推断：录于 2026-12-03 22:16 HKT，该 commit 22:12） | 宣传片（画布交互段落）；README 可截 5–10 s |
| [2026-12-03-naiwa-q-sprites.mp4](2026-12-03-naiwa-q-sprites.mp4) | 奶家人大头 Q 版像素精灵：画布在场层多只奶家人同时工作，再逐个展示 stopped / idle / thinking / working / approval 等状态的环与脸 | 32.8 s | 1280×720 | 1.22 MB | `cc1243a7`（按录制时间推断：录于 16:25 HKT，该 commit 16:26） | 宣传片（Agent 形象段落） |
| [2026-12-02-naiwa-states-transitions.mp4](2026-12-02-naiwa-states-transitions.mp4) | 奶蛙动画系统 `#/naiwa` 预览页：11 种状态轮播 + 画布在场层（节点上的奶蛙、排队、shimmer） | 31.6 s | 1440×900 | 0.89 MB | `e8fe1b07` 前后（按录制时间推断：录于 2026-12-02 11:21 HKT） | 宣传片、博客；与 `docs/blog/assets/2026-12-02-naiwa-anim-system/transitions.mp4` 是同一文件（同一 blob，不增加仓库体积） |

合计约 5.6 MB（2026-12-04 第三次重录后；旧版教程录屏仍在 Git 历史里。新增到 Git 的约 5.2 MB，状态轮播那段与博客资产重复、Git 只存一份）。

宣传片成片另见 `pic/readme/vision/Iris_Promo_90s.mp4`、`pic/readme/vision/Iris_Foresight_100s.mp4`（动画片，部分内容是规划中，不是已上线功能）。

说明：「录制时的 commit」标「推断」的，是按录屏文件时间对上最近的 commit，没有在录屏里逐帧核对版本号。
