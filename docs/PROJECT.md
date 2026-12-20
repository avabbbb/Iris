# Iris 项目进度（唯一追踪表）

给用户看「Agent 现在在做什么、等我拍板什么、做完了什么、还有什么坏的」。规则见 [AGENTS.md](../AGENTS.md) 与 [project-rules §11](dev/project-rules.md#11-阶段-sop-与项目管理2026-12-04-用户)：每个 Agent 在**同一个 commit** 里更新本文件；不做「进行中」以外、[decisions.md](decisions.md) 没批准的新方向。对外进度页是 `docs/content/docs/progress/`，本文件是内部追踪表。时间为 HKT。

## 进行中

| 事情 | 谁提的 | 状态 | 链接 |
| --- | --- | --- | --- |
| 2026-12-18 | 评测工作台进「连接 → 评测」（人工二元复核 + Langfuse 可选）；连接页渐进披露重做；协作 Agent 改为一段接入提示词；创作软件一软件一行 | 分支 `feat/eval-review`，未合并 main，等用户合并 | [eval-review.md](dev/eval-review.md) |
| 2026-12-08 | 撤回 LibTV 画布外框（左竖条、缩放胶囊），恢复底部浮动工具条与原缩放 / 小地图 | 本提交 | [CHANGELOG](../CHANGELOG.md) |
| 2026-12-08 | LibTV 节点第 3 步：选中节点连线薄荷发光（C12）、去交接虚线、奶蛙移到卡片右上外侧（S3） | 本提交 | [CHANGELOG](../CHANGELOG.md)、`tests/libtvNodeWires.test.ts` |
| 2026-12-08 | 悬停反馈照 TapNow：Agent 面板头按钮可见悬停底 + 焦点环，画布奶蛙悬停上浮 + 名牌 | 本 commit（`feat(hover): TapNow-style hover…`） | notes libtv-p1/03-hover（私有） |
| 2026-12-08 | 画布外框照 LibTV（C01–C03）：左侧 40px 工具竖条替换底部浮动工具条、左下缩放胶囊、图层栏默认收起 | 本 commit（`feat(canvas): LibTV frame…`） | notes libtv-p1/02-frame（私有） |
| 2026-12-08 | 融合共享层 token：圆角 10/12/20 + 胶囊 token、薄荷线/光、动效 120/200/320 | 本 commit（`feat(tokens): blend-map shared layer…`） | notes libtv-p1（私有） |
| 2026-12-05 | 视频节点提示词条最窄 560px：「16:9 · 5s」与镜头 / 草稿图标都放得下 | 本 commit（`fix(canvas): video-node prompt bar floor 560px…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 2026-12-05 | 画布 Agent 面板步骤收据「完成了 N 个操作 · Ns」（面板变体 Context，主聊天页不变） | 本 commit（`feat(canvas): step receipts in the canvas Agent panel read…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 2026-12-05 | 视频节点比例按钮放短标签「16:9 · 7s」、不再被截断 | 本 commit（`fix(canvas): video-node ratio chip fits…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 2026-12-05 | 画布 Agent 面板用户气泡去边（只改面板层，主聊天页不变） | 本 commit（`fix(canvas): user bubble in the canvas Agent panel has no edge…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 2026-12-05 | 画布 Agent 面板：TapNow 问答卡（加粗方案 + 灰说明、无卡头、小主按钮）、灰色步骤行、纯文字助手；mock LLM `ask` 计划 | 本 commit（`feat(canvas): TapNow question card…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 画布照 TapNow 逐帧复刻：P1 画布手感 → P2 Agent↔画布 → P3 多 Agent → P4 画布 Agent 面板（首页由另一个 agent 负责） | 用户 2026-12-05 00:16 | 已推：手感、单浮层、零虚线、奶蛙迷你卡、面板 TapNow 层；未完成见报告 | [报告](reports/2026-12-05-tapnow-canvas/README.md) |

## 待用户决定

| 事情 | 选项 | 推荐 | 链接 |
| --- | --- | --- | --- |
| 聊天 composer 聚焦：保留 `--craft-focus` 细薄荷环，还是完全中性（更像 Hark） | 保留 / 中性 | 报告推荐：先保留（键盘焦点更清楚），看真机再定 | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 手机宽（390）的新手示例取景 | 报告方案 C：重新算每一步取景 / 先不做 | 报告推荐：等桌面版定稿后再做 | [报告 §5](reports/2026-12-04-logo-tutorial/README.md) |
| 仓库里误提交的临时产物 `tmp/*.png`、`tmp/smoke.mp4`（约 0.9 MB）要不要 `git rm` | 删除（历史里仍在）/ 保留 | 推荐删除 | [assets/INDEX.md](assets/INDEX.md) |
| 大型宣传片 `pic/readme/vision/*.mp4`（约 55 MB）是否改放 GitHub Release Assets | 迁到 Release 并改 README 链接（历史里仍在）/ 保持 | 推荐迁移，下一次发版时做 | [assets/INDEX.md](assets/INDEX.md) |

## 已完成

| 日期 | 事情 | commit | 报告 / 文档 |
| --- | --- | --- | --- |
| 2026-12-18 | 三处 UI：上下文用量先弹确认卡（含「不再提醒」，会话菜单去掉「压缩上下文」）；Agent 区原生 title 换成贴着控件的共享提示（macOS 式延迟 / 热切换）；空画布照 LibTV 结构（玻璃卡 + 一句话交给 Agent） | 本提交 | [CHANGELOG](../CHANGELOG.md)、[DESIGN Tooltip](design/DESIGN.md)、[01-interaction 空画布](design/01-interaction.md) |
| 2026-12-10 | 外部 Agent 委派修到 main：关标准输入（移植 release 6c79faae）、codex `--sandbox workspace-write`、claude `--verbose --permission-mode acceptEdits`；子 Agent 便签正文（移植 ccd83198）；F4 打字后立刻刷新不丢字（移植 fix/sv-f3-f4）。真实 CLI 写文件未真机验证 | 本提交 | [报告](reports/2026-12-10-byoa-bridge-f4/README.md) |
| 2026-12-09 | 修复外部 Codex 委派因标准输入未关闭而超时（release 分支 6c79faae；2026-12-10 移植到 main）。 | 6c79faae | `tests/localExecAndCoordinatorE2E.test.ts` |
| 2026-12-09 | 报告模板区标题横幅动效：侧条口号无缝滚动 + 进入视口一次性展开，减弱动效时不动 | 本 commit（`docs: 报告模板横幅动效…`） | [REPORT_STYLE.md](reports/REPORT_STYLE.md) |
| 2026-12-09 | 报告 HTML 规范 + 模板：以后报告的 HTML 版按 体验图景 / 定位 / #编号 / 核心表现 的骨架做，只深色、单文件 | 本 commit（`docs: 报告 HTML 规范…`） | [REPORT_STYLE.md](reports/REPORT_STYLE.md)、[模板](reports/_template/report.html) |
| 2026-12-08 | 设置弹窗与二级面板（连接、资产 / Skill Hub、确认框、添加素材）去掉偏蓝底，统一成中性灰 token `--craft-neutral-*`（卡 #1c1c1c、边 #252525）；弹窗内一层底、灰字 AA | 本提交 | [CHANGELOG](../CHANGELOG.md)、`tests/settingsNeutralSurface.test.ts` |
| 2026-12-07 | 聊天空会话照 Hark：副标题一行 / 平衡断行、起手式胶囊 2 × 2（AA）、奶蛙去模糊带、整块抬到 ≈44%、聊天视图去状态栏、「素材与连接」收成图标、左栏贴边、顶栏不重复同名画布 | 本 commit（`feat(chat): empty state like Hark…`） | 项目笔记 `chat-empty/board.png`（私有）、`tests/chatEmptyHark.test.tsx` |
| 2026-12-07 | 画布 Agent 面板侧栏 / 悬浮双模式（学 Notion AI），可拖动、记住位置，窄屏回退侧栏 | 本 commit（`feat(canvas-agent): docked / floating…`） | notes bg-panel 对比板（私有） |
| 2026-12-07 | 画布底照 TapNow：`--canvas-bg #0e0e0e` + 中性灰网格点 `--canvas-dot`，小地图节点 40%（≥3:1） | 本 commit（`feat(canvas): TapNow dark-grey ground…`） | 项目笔记 `bg-panel/board-bg.png` |
| 2026-12-07 | 修 CI / Pages：裸 999px 改走 `--isl-r-capsule`（参考胶囊白名单）与 `--isl-r-round`，外观不变 | 本 commit（`fix(theme): reference pills go through --isl-r-capsule…`） | `tests/themeAppleGlass.test.ts` |
| 2026-12-06 | 复刻审计 C08：画布 Agent 问答卡去卡头、1–N 数字键（可键盘选）、灰色胶囊「提交」、提问时隐藏「向你提问」活卡（4 → 8；Agent 工具运行照 TapNow） | 本 commit（`feat(canvas-agent): TapNow question card…`） | 项目笔记 `replica-audit/c08-agent-panel.png` |
| 2026-12-06 | 复刻审计 C07：奶蛙会话迷你卡标题 #a9b4d6、正文与标题同号 13px、卡底中性炭（7 → 9；Agent 工具运行照 TapNow） | 本 commit（`fix(canvas-agent): session peek card type matches TapNow…`） | 项目笔记 `replica-audit/c07-session-card.png` |
| 2026-12-06 | 复刻审计 H07：聊天「回到最新」= Hark 裸 ∨ + 40px 圆形淡玻璃底，浮在 composer 上方、遮罩让它不压消息字（3 → 8） | 本 commit（`feat(chat): jump-to-latest is Hark's bare ∨…`） | 项目笔记 `replica-audit/h07-jump-latest.png` |
| 2026-12-06 | 胶囊解禁 + 参考分工（Agent 工具运行 TapNow · 画布与节点 LibTV · 返回素材与媒体 Hark · 多 Agent 小人交互 TapNow、造型奶蛙）写进 DESIGN §10 / §17、craft.css | 本 commit（`docs(design): pills allowed where the reference uses them…`） | [DESIGN §17](design/DESIGN.md)、[决定日志](decisions.md) |
| 2026-12-05 | 去掉奶蛙的连线（用户「不用那个线吧」）：拖奶蛙不画 tether（拖拽、跟随、停、弹回不变），多 Agent 派活不画身份色牵线，家人只是飞；删掉对应代码与 CSS，守卫改成断言无线 | 本 commit（`fix(canvas): drop the 奶蛙 tether lines…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 2026-12-05 | Hark 复刻 v2 主聊天报告 + 博客 + 录屏（7 条之前 / 之后对照、状态板、三种宽度补拍、迭代轮数、未完成清单；只改文档） | 本 commit（`docs(chat): Hark replica v2 report…`） | [报告](reports/2026-12-05-hark-replica-v2/README.md) · [博客](blog/2026-12-05-hark-chat-replica.md) |
| 2026-12-05 | TapNow 画布 v2 报告 + 博客 + 两段录屏（9 张对照板、迭代轮数、未完成清单；只改文档） | 本 commit（`docs(canvas): TapNow canvas v2 report…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) · [博客](blog/2026-12-05-tapnow-canvas-v2.md) |
| 2026-12-05 | Hark 复刻 v2 第 4 轮：用户气泡中性炭色（取色 30% → 37% 过 AA）、composer 静止只剩 + / 麦克风、链接卡 0.9 | 本 commit（`feat(chat): Hark replica v2 iteration 4…`） | [报告](reports/2026-12-05-hark-replica-v2/README.md) |
| 2026-12-05 | 聊天链接卡叠放（Hark t=42s）：±4° 斜叠、悬停 / 聚焦摆正置顶、最多 3 张 | 本 commit（`feat(chat): link cards stack…`） | [报告](reports/2026-12-05-hark-replica-v2/README.md) |
| 2026-12-05 | Hark 复刻 v2 第 3 轮：切换条居中在聊天列上方、会话头 / 已思考静止不出现、回到最新、字重 500 | 本 commit（`feat(chat): Hark replica v2 iteration 3…`） | [报告](reports/2026-12-05-hark-replica-v2/README.md) |
| 2026-12-05 | 提示词条模型按钮不再截成「选择…」；📖 提示词库按钮挪进提示词条工具行，不再碰备选叠卡 | 本 commit（`fix(canvas): model button never squeezed…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 2026-12-05 | Hark 复刻 v2 第 2 轮：去暗色压角、composer 透明底、用户气泡去薄荷边 | 本 commit（`fix(chat): Hark replica v2 iteration 2…`） | [报告](reports/2026-12-05-hark-replica-v2/README.md) |
| 2026-12-05 | 奶蛙可拖 + tether（90ms 跟随 / 600ms 停 / 320ms 弹回）、迷你卡头像 + ◉ 停止 + ⤢ 两行布局、多 Agent 派活动画（领队 → 家人生出 → 牵线飞到节点并行 → 飞回离场） | 本 commit（`feat(canvas): drag a 奶蛙 on a tether…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 2026-12-05 | 主聊天 Hark 复刻 v2：壁纸 + 深炭玻璃气泡 + 几何 / 节奏 + 日期分隔 + 顶部轨道 + composer 玻璃条 | 本 commit（`feat(chat): Hark replica v2…`） | [报告](reports/2026-12-05-hark-replica-v2/README.md) |
| 2026-12-05 | 画布手感 v2：选中帧即见工具条（半出起步 80ms）、悬停只描边、⊕ 把手离边 22px 中性灰、编组框同帧 + 工具条不压框线 | 本 commit（`feat(canvas): TapNow v2 feel…`） | [报告](reports/2026-12-05-tapnow-canvas-v2/README.md) |
| 2026-12-05 | Hark 玻璃与动效报告（对照板 + 动效视频 + 材质 / 动效表 + 滚动实测 + 缺口） | 本 commit（`docs(chat): Hark glass + motion report…`） | [报告](reports/2026-12-04-hark-glass-motion/README.md) |
| 2026-12-04 | 图片节点图上只剩「N张 / 收起」（删「首图」角标 → 薄荷描边、⇆ 替换、类型标、「提示词」小标）；节点提示词框去掉参考图行的原生竖滚动条（▲●▼），镜头 / 草稿从浮条挪进选项行 | 本 commit（`fix(canvas): one overlay on the art…`） | [报告](reports/2026-12-04-node-overlays-promptbar/README.md) |
| 2026-12-04 | 聊天学全 Hark 的玻璃与动效 + 薄荷回到用户气泡 / 发送 / 聚焦 / 活卡（共用 `styles/chatGlassMotion.css`，动效 token 一处、减弱动效只剩透明度、玻璃不透明退路） | 本 commit（`feat(chat): Hark glass + motion…`） | [报告](reports/2026-12-04-hark-glass-motion/README.md) |
| 2026-12-04 | Hark-quiet 聊天阶段报告（对照板 + 1440 前后截图 + 自查 + 未解决） | 本 commit（`docs(chat): Hark-quiet chat report…`） | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 2026-12-04 | 线程 C8 + C6 + C9：8 / 24px 节奏、composer 聚焦用 `--craft-focus`、会话刻度只在悬停 / 聚焦时出现；文件夹树去虚线 | 本 commit（`feat(chat): 8 / 24px thread rhythm…`） | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 2026-12-04 | 工具卡 T2 + T6 + T7 + T8：单色细勾、活卡无空行 / 停止 3s 后出现、展开 = 结果卡 +「查看步骤」、收据对齐正文 | 本 commit（`feat(chat): plain ticks, a tighter live card…`） | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 2026-12-04 | 工具收据写一句结果、去掉「执行完成」徽章、<1s 不显示用时与「已思考」（T4 + T1 + C5 + T3） | 本 commit（`feat(chat): tool receipts say the result…`） | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 2026-12-04 | 画布 Agent 框 Hark-quiet（C3 + C4）：与主聊天共用 `styles/agentChatQuiet.css`，去掉薄荷气泡 / 竖线 / 名字标签 / 底栏 | 本 commit（`feat(chat): one Hark-quiet layer…`） | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 2026-12-04 | 聊天工具卡 T5：前几轮完成的工具不再在新一轮变回活卡（主聊天 + 画布框） | 本 commit（`fix(chat): only the active tool group is live…`） | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 2026-12-04 | SOUL.md + SOD 版 AGENTS.md（项目细则原样移到 `docs/dev/project-rules.md`，章节号不变）；Dreaming 入口 `docs/MEMORY.md`、素材索引 `docs/assets/INDEX.md` | 本 commit（`docs: SOUL.md + SOD AGENTS.md…`，见 git log） | [AGENTS.md](../AGENTS.md)、[MEMORY.md](MEMORY.md)、[assets/INDEX.md](assets/INDEX.md) |
| 2026-12-04 | 操作录屏归档进 `docs/media/` + 阶段 SOP / 项目管理（本表与 decisions.md） | `e06d0fdc` | [docs/media/README.md](media/README.md)、[project-rules §11](dev/project-rules.md) |
| 2026-12-04 | logo 改回用户自己的奶蛙原画（撤回 `87ace5f0` 的像素 logo；58 个文件哈希守卫） | `9fb65396` | [报告](reports/2026-12-04-logo-tutorial/README.md)、[博客](blog/2026-12-04-naiwa-logo-tutorial.md) |
| 2026-12-04 | 新手示例改成「用奶蛙做一个 LOGO」 | `ffd2164f` | 同上 |
| 2026-12-04 | 新手示例跟进：70–100% 取景避开停靠面板、向导不替你选中节点、首页封面整张显示 | `ed8f2be6` | 同上 |
| 2026-12-04 | 「示例 · 等奶蛙出图」在 70% 取景下看得清 | `7444ba41` | 同上 |
| 2026-12-04 | 阶段报告 + 工程博客：logo 撤回与新手示例 LOGO | `b7a6ab57` | 同上 |
| 2026-12-04 | 新手示例 LOGO 细节 1–7（离停靠面板 24px、不弹 API Key / 还原缩放、16px 标题、「第 N 步」、完成后焦点、首页只一个示例） | `a63e272f` | [tutorial-spec.md](design/tutorial-spec.md) |
| 2026-12-04 | 新手示例第 5 步改用自带「图片调色」（加反相）原地换深色底，不再多一张生成节点；图片 / 视频节点工具条改成 LibTV 式（常用动作带字 + 「更多」，不比节点宽）；录屏重录（反相部分已被下一行撤回） | `83db2f9d` | [报告](reports/2026-12-04-edit-toolbar/README.md)、[tutorial-spec.md](design/tutorial-spec.md)、[录屏](media/2026-12-04-tutorial-naiwa-logo.mp4) |
| 2026-12-04 | 新手示例 LOGO 去掉「换深色底 / 反相」步骤：回到 5 步，三张 logo、封面、图层缩略图、首页示例卡都用用户给的三张奶蛙原画（黑线白底）原样显示；旧版留下的 `metadata.filters` / 「深色背景版」节点 / 深色封面在加载时清掉（`migrateSampleLogoNodes`）；删 `mark-*-dark.webp`；「图片调色」里的反相滑杆保留（默认 0）；录屏重录 | 本 commit（`fix(tutorial): 新手示例 LOGO 去掉反相…`，见 git log） | [tutorial-spec.md](design/tutorial-spec.md)、[decisions.md](decisions.md)、[录屏](media/2026-12-04-tutorial-naiwa-logo.mp4) |
| 2026-12-04 | 首页项目预览改成画布小地图（TapNow 式：真实节点位置、缩略图、连线、点阵；卡内封面雾，整页背景 = 小地图模糊副本；「最近」小格同样是小地图，空项目安静空态；点卡片打开） | `88be5e35`、`ce6ad205` + 本 commit | [报告](reports/2026-12-04-home-minimap/README.md)、[录屏](media/2026-12-04-home-minimap.mp4) |

## 已知问题

| 问题 | 来源 | 状态 |
| --- | --- | --- |
| 浏览器标签页里的 favicon 没有真实截图（无头浏览器不画标签栏） | [报告 §4](reports/2026-12-04-logo-tutorial/README.md) | 未验证 |
| 原图缩到 16px 时托腮的手和脸挤在一起（只用 Lanczos 模拟过） | 同上 | 未验证 |
| 新手示例只验了 1440×900，390 宽没截图 | 同上 | 2026-12-04 已补 390 宽截图（素材编辑那一步）；取景仍未专门为手机调 |
| 首页小地图里视频节点不播放（TapNow 会播）；侧栏行小封面仍是最新输出 | [报告 §5](reports/2026-12-04-home-minimap/README.md) | 待用户看过再定 |
| 「图片调色」的结果不烧进文件：「导出」与下载仍是原图（用户 2026-12-04 14:47 选 D：先不做导出带调色 / 透明底预设） | [报告 §5](reports/2026-12-04-edit-toolbar/README.md) | 按用户决定暂不做 |
| 节点窄于 120px 时工具条仍给 120px，会比节点宽；「再生成」直接调用模型、没有花费确认（用户 14:47 选 D：花费确认先不做） | 同上 | 按用户决定暂不做 |
| 顶栏「项目 › 画布」两个标签都显示「示例 · 用奶蛙做一…」，看不出区别 | 报告 §4 细节候选第 8 条（`a63e272f` 只做了 1–7） | 未做 |
| 选中节点的提示词条在四周都被挡住时退回压得最少的位置，画布不会自动平移 | CHANGELOG 2026-12-03「选中节点的提示词条不再压住上面的节点」（都压时取压得最少的） | 未做 |
