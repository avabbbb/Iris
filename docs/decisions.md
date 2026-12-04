# 决定日志

方向 / UX / 架构 / 成本类决定都记在这里，**用户批准的条目在先，动手在后**（[AGENTS.md](../AGENTS.md) §1、[project-rules §11](dev/project-rules.md#11-阶段-sop-与项目管理2026-12-04-用户)）。低风险细节不用记。新的在上面。大的架构决定另写 ADR（`docs/adr/`），这里留一行指过去。

| 日期 | 决定 | 考虑过的方案 | 谁决定 | 链接 |
| --- | --- | --- | --- | --- |
| 2026-12-04 | 工具收据标题 = 一句结果（单步结果句 / 多步「最后结果 · N 步」/ 失败写步骤名 / 无结果退回工具名）；完成态不写字（读屏可读）；状态徽章只给失败 / 拒绝；<1s 不显示用时与「已思考」 | 多步收据用「最有意义」的一步（需要给工具打分，先不做）/ 最后一个有结果句的步骤（采用）；完成态保留「已完成」字样（与结果句重复，否决） | 用户批准方向；多步取哪一步 Agent 定 | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 2026-12-04 | 主聊天与画布 Agent 框的线程样式只有一份共用层 `styles/agentChatQuiet.css`（C3 + C4） | 在 `workflow.css` 里给画布框再写一套（平行系统，否决）/ 把 `.iris-chat-page` 规则复制一份（否决）/ 提到按 `.workflow-agent__messages`、`.agent-conversation` 选择的共用层，页面文件只留尺寸（采用）。角色标签改 sr-only 而不是 `display: none`；错误标签保留可见 | 用户批准方向；共用层的边界与错误标签 Agent 定 | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 2026-12-04 | 聊天工具卡只有「当前这一轮最后的工具段」是活卡（T5），不是每个工具段都看全局 running | 只在 `AgentToolSteps` 里改 `foldable = !live`（会让本轮已完成、还没接上正文的段闪成收据）/ 只给 `lastToolsIndex` 传 running（新一轮还没调工具时会唤醒上一轮的段）/ 按「最后一轮 + 最后一段或仍有未结束调用」选活卡段（采用） | 用户批准修 T5；选哪个判定 Agent 定 | [报告](reports/2026-12-04-hark-quiet-chat/README.md) |
| 2026-12-04 | 首页项目预览改成**画布小地图**（节点 + 缩略图 + 连线 + 点阵），「最近」小格同样；模糊只用在副本上：卡内封面雾 + 整页背景 = 小地图模糊副本，节点永远清晰 | 一张封面（旧，用户否决：放大裁切的 logo、「短片 / 出图」字块）/ 小地图（用户指定方向，参考 TapNow）；模糊位置按 TapNow 实测：卡内封面副本（采用）/ 小地图景深（TapNow 没有，不做） | 用户（16:09 方向、16:10 加虚化）；细节（LOD 上限、雾强度、空态、点击打开）Agent 定 | [报告](reports/2026-12-04-home-minimap/README.md) |
| 2026-12-04 | 新手示例 LOGO **不反相**：不要「换深色底」这一步，也不加别的编辑步骤或生成节点；logo、封面、缩略图、首页示例卡都用用户给的三张奶蛙原画（黑线白底）原样显示；旧数据里的反相 / 深色版在加载时清掉。「图片调色」里的反相滑杆保留（默认 0，不进教程） | 反相深色底（`83db2f9d`，用户 15:36 否决：「好恐怖」）/ 预制深色版节点（`a63e272f` 之前，已否决）/ 原画原样（采用） | 用户（15:36） | 本 commit、[tutorial-spec.md](design/tutorial-spec.md) |
| 2026-12-04 | 素材编辑后续先不动（报告 §6 选 D）：不做导出带调色 / 烘焙、不做 logo 透明底预设、「再生成」暂不加花费确认 | A 烘焙 / 导出带调色、B 透明底预设、C 再生成花费确认、D 先不动 | 用户（14:47） | [报告 §6](reports/2026-12-04-edit-toolbar/README.md) |
| 2026-12-04 | SOUL.md（协作理念）+ AGENTS.md 改为 SOD 流程（开发、UI 验收、米哈游式报告、Dreaming 管文档与素材、Push 技术说明）；不建新系统，复用现有目录，素材筛选在 Push 之前 | 继续往 AGENTS.md 加全局指令 / SOUL + SOD 两层 + Doc Gardening | 用户 | [SOUL.md](../SOUL.md)、[AGENTS.md](../AGENTS.md) |
| 2026-12-04 | 阶段 SOP + 项目管理：唯一追踪表 `docs/PROJECT.md`、本决定日志、录屏归档 `docs/media/`；Agent 不开未登记的新方向 | — | 用户 | [project-rules §11](dev/project-rules.md) |
| 2026-12-04 | 新手示例改用「素材编辑」而不是新生成节点（**教程部分已被上面「不反相」取代**）；节点工具条 LibTV 式（保留） | 素材编辑：已有「图片调色」加反相滑杆（采用，最小改动）/ 新建一套素材编辑器（不做）/ 继续用预制深色版节点（用户否决）。工具条：C1 只露图标（旧）/ LibTV 式常用动作带字 + 「更多」+ 通用图标（采用：图片 调色·抠图·高清·再生成，视频 截取当前帧·剪辑·再生成，只放有后端的动作）；窄节点：先挪进「更多」、再只留图标，不比节点宽 | 用户（方向）；具体动作取舍与窄节点规则 Agent 定 | [报告](reports/2026-12-04-edit-toolbar/README.md)、本 commit |
| 2026-12-04 | 新手示例 LOGO 先做细节微调 1–7，并把教程规格写进 `docs/design/tutorial-spec.md` | 报告 §5：A 细节微调 / B 规格文档 / C 手机宽取景 / D 先不动；推荐 A + B | 用户批准（CHANGELOG 记「用户批准」） | [报告](reports/2026-12-04-logo-tutorial/README.md)、`a63e272f` |
| 2026-12-04 | 新手示例从「三镜头产品短片」换成「用奶蛙做一个 LOGO」，用用户自己的照片与 logo 稿，脚本回放不调用模型 | 三镜头产品短片（旧）/ 奶蛙 LOGO | 用户 | `ffd2164f`、[博客](blog/2026-12-04-naiwa-logo-tutorial.md) |
| 2026-12-04 | logo 只用用户自己的奶蛙原画，像素画不用于 logo | 像素 logo（`87ace5f0`）/ 原画 | 用户（09:29：像素 logo 不如原来的奶蛙） | `9fb65396`、DESIGN §16.4 / §16.5 |
| 2026-12-02 | 代码库架构降熵、分层边界与自动化门禁 | 见 ADR | 见 ADR | [ADR](adr/anti-entropy-architecture-governance.md) |
| 2026-12-01 | 强调色用 Iris 薄荷 `#3ad9c9`，撤回试用的青柠 `#c6f432` | 薄荷 / 青柠 | 用户 | [DESIGN.md](design/DESIGN.md) |
| 2026-11-27 | 不内置模型映射：每个模型由用户或替用户的 Agent 声明能力与价格 | 内置 RunningHub 预设（旧规则）/ 用户声明 | 用户 | [project-rules §6](dev/project-rules.md) |
| 2026-11-20 | Cut 视频编辑器引擎：Mediabunny + OpenCut classic UX | 见 ADR | 见 ADR | [ADR](adr/cut-editor.md) |
