# AGENTS.md — SOD Development Principles

遵循 [SOUL.md](SOUL.md) 中的人机协作原则。本文件是给在本仓库工作的 Coding Agent（Codex、Claude Code、Copilot 等）的**导航入口与标准流程**：§1–§6 是 SOD（开发、验收、Dreaming、素材管理、发布），保证项目始终处于用户掌控之中；Iris 特有的产品事实、架构、命令、安全闸门与约定在 [docs/dev/project-rules.md](docs/dev/project-rules.md)。

- 优先级：系统 / 开发者指令 > 用户当前明确要求 > SOUL.md 与本文件 > [project-rules.md](docs/dev/project-rules.md) > 其他项目文档。用户新确认的决定覆盖旧稿；归档文档与 Git 历史不能反过来决定当前需求。
- 代码注释和旧文档里的「AGENTS.md §N」（如 §1.2、§5、§6）指 [project-rules.md](docs/dev/project-rules.md) 的同号章节（2026-12-04 原样移过去，章节号不变）。
- 回答用中文，区分 **已实现 / 已验证 / 设计目标 / 推断**。

优先复用现有工具、文档和仓库结构，不要为了执行流程而创建新的复杂系统。重要开发阶段执行完整闭环，小型修复可简化流程。

## 0. 先读什么

| 任务 | 读 |
| --- | --- |
| 任何任务 | 本文件；项目认知入口 [docs/MEMORY.md](docs/MEMORY.md)；文档地图 [docs/index.md](docs/index.md) |
| 现在在做什么 / 等用户拍板什么 / 谁批准过什么 | [docs/PROJECT.md](docs/PROJECT.md)（唯一追踪表）、[docs/decisions.md](docs/decisions.md) |
| 产品定位、视图、架构地图、遗留 `flovart_*` 标识、命令、安全闸门、工程 / UI 约定、文档放哪、阶段 SOP | [docs/dev/project-rules.md](docs/dev/project-rules.md) §1–§11 |
| 产品与状态归属、路线图 | [docs/design/00-overview.md](docs/design/00-overview.md)；Canvas / Agent 职责 [11-iris.md](docs/design/11-iris.md) |
| 交互 / 视觉、动效、组件 | [01-interaction.md](docs/design/01-interaction.md) / [DESIGN.md](docs/design/DESIGN.md)；模块 `docs/design/10`–`15`、`20` |
| 能不能对外说“支持” | **只看** [SUPPORT_MATRIX.md](SUPPORT_MATRIX.md) |
| 评测方法 | [eval/eval.md](eval/eval.md)；评测 Iris 本身的步骤（看轨迹 → 失败类型 → 检查 / 判官验证）用 `skills/iris-eval/SKILL.md` |
| 可复用的截图 / 视频 / 报告 | [docs/assets/INDEX.md](docs/assets/INDEX.md) |
| 外部 Agent 怎么操作 Iris | `skills/iris/SKILL.md`（canonical Skill） |

小改动只读相关文件。变化中的 SDK、宿主 API、模型能力和许可证必须核对官方资料与实际证据。

### 硬规则速查（细则见 project-rules）

- **验证**：`npx tsc --noEmit` 必须 0 错误（基线 0；没有 ESLint，tsc 就是 lint）；跑相关 `vitest`；`npm run guard:portability`、`guard:module-case`、`guard:architecture`、`docs:check` 全过。纯文档改动跑 `docs:check`。缺依赖 / 宿主时写 `NOT_RUN locally` 并说明原因（§4）。
- **安全闸门不得绕过**：`spend`（付费）与 `delete` 硬闸、读写分级、Agent 自填批准无效、凭据只在本机加密存储（§5）。
- **设计**：只有暗色；唯一强调色薄荷 `#3ad9c9`（hover `#1fb8a9`），**不用已撤回的青柠 `#c6f432`**；只用 DESIGN.md token，不写裸 hex；圆角矩形不是胶囊；对比度 AA、键盘可用、遵守减弱动效；示例内容标「示例」；logo 只用用户自己的奶蛙原画；Agent 形象只用 `NaiwaAgent`（§7）。
- **Context Card**：只有用户 Commit 才创建独立的 `plugin:context-card` 节点（不复用备注 `text`）；Agent / CLI 等非 UI 来源改写返回 `CONTEXT_CARD_READ_ONLY`（[01-interaction.md](docs/design/01-interaction.md)）。
- **不内置模型映射**：模型由用户 / Agent 声明（`iris.service/1`），价格未知一律走审批（§6）。
- **不要构建**第二套 Store / 聊天库 / Canvas、第四个顶栏；不移动用户摆放的节点；不把本地 Runtime 放上关键路径（§1.2、§1.4）。遗留 `flovart_*` 等标识不顺手改名（§2）。
- **隐私**：不提交私人数据、访问凭证、未授权的企业内部资料或第三方站点录屏；文档不写真实姓名与联系方式。
- **掌控**：只做 PROJECT.md「进行中」或 decisions.md 已批准的方向；发版、打 tag、商店上架、生产部署只在用户明确要求时做。提交用 Conventional Commits，`CHANGELOG.md` 的 `Unreleased` 加一行，PROJECT.md 同一个 commit 更新（§6、§11）。

## 1. 开发与讨论

开始重要任务前，理解当前项目状态、用户真实需求、已有代码、历史设计与评测结果。

对于影响产品体验或技术架构的重要问题，主动搜索最新的一手可信资料，比较成熟方案，说明为什么采用当前设计，以及为什么不采用其他设计。

重大方向与用户讨论后再执行，已授权的常规开发与测试自主推进。

Iris 落地：方向 / UX / 架构 / 成本类决定先给 2–4 个真正不同的方案 + 可视化对比 + 推荐，用户选定后在 [decisions.md](docs/decisions.md) 记一条再动手；低风险细节直接做，事后写进报告（project-rules §10、§11）。

## 2. UI / UX 设计与验收

必须考虑弹性布局，适配产品实际支持的不同设备、屏幕尺寸、窗口大小、缩放比例以及不同长度的内容。

追求视觉对齐，而不是单纯的代码对齐。即使组件的宽高、边距和 CSS 数值一致，也不意味着视觉上真正对齐。需要考虑字体基线、图标视觉重心、留白、光学平衡、空间节奏和整体视觉层级。

实际启动产品，通过真实操作、截图和交互测试检查设计效果，不要仅凭阅读代码、构建成功或测试通过就认为 UI 已经完成。以最终渲染效果为验收标准。

参考 Apple Human Interface Guidelines：https://developer.apple.com/design/human-interface-guidelines/layout

Iris 落地：真实入口同一视口的 Before / After（1440×900 + 390 宽）；弹性布局用 `@container` 逐级降级；视觉规则以 [DESIGN.md](docs/design/DESIGN.md)（§17 Craft、§17.8 光学对齐、§17.9 弹性布局）为准；设计参考登记在 [references.md](docs/design/references.md)（project-rules §7）。

## 3. 米哈游式阶段性改动报告

当完成重要功能、准备改变开发方向、结束重要开发阶段或需要用户验收时，输出一份可交互的 HTML 改动对比报告。

主动联网阅读并参考以下米哈游报告的视觉语言、信息组织、叙事节奏和写作思路：https://mp.weixin.qq.com/s/fmDKTCJNHFEabMnNdlW8zA 。如果无法访问原文，应明确说明，不要假装已经阅读。

报告应优先展示用户能够感知的实际变化，再逐步解释背后的实现原理，尽可能包含：

- 真实的 Before/After 截图。
- 完整的产品操作视频。
- 生动的交互动画与数据可视化。
- 本轮改动解决的问题。
- 实际测试结果、局限与未解决的问题。
- 下一步的可选方案及不同选择的后果。

纯后端或 Agent 架构优化，可以通过真实 Trace、Eval、架构图和数据动画展示，不强制制作没有意义的 UI 演示。小型修复不需要每次生成完整报告。

Iris 落地：报告放 `docs/reports/<日期>-<主题>/`（例：[2026-12-04-edit-toolbar](docs/reports/2026-12-04-edit-toolbar/README.md)），push 前用浏览器打开给用户看；HTML 验收页的既有版式范例见 project-rules §5。

报告的 HTML 版按 [docs/reports/REPORT_STYLE.md](docs/reports/REPORT_STYLE.md) 做（模板 [docs/reports/_template/report.html](docs/reports/_template/report.html)，2026-12-09 用户定）。

## 4. Dreaming：文档与素材整理

在完成重要开发阶段、准备结束会话或重大功能 Push 前，执行一次轻量 Dreaming。

基于当前代码、Git Diff、用户反馈和真实测试结果：

- 更新过时的 Agent、Design、Eval、Architecture 等文档。
- 合并重复内容，修正错误认知，归档被替代的设计。
- 保留重要决策、可复用经验与未解决的问题。
- 必要时更新简洁的 [docs/MEMORY.md](docs/MEMORY.md)，作为后续 Agent 的项目认知入口。

同时整理本阶段生成的截图、视频、HTML 报告、测试结果等开发素材。筛选具有长期价值的素材，保留能够展示产品核心能力、重要改动和用户体验的真实证据。对重复截图、临时录屏、可重新生成且没有保留价值的产物进行适当清理、压缩或归档。多个报告应引用同一份素材，而不是重复复制。

重要原始视频、用户明确要求保留的素材以及仍被引用的测试证据不得擅自删除。高质量原始素材应保存在经过授权的持久存储中，以便未来制作宣传片时使用。

复用现有素材目录，维护一个简单的 [docs/assets/INDEX.md](docs/assets/INDEX.md)，记录素材对应的功能、版本、路径、用途和来源。小型精选素材可以随代码提交；大型原始视频优先使用经过授权的 GitHub Release Assets 或其他持久存储，必要时使用 Git LFS；临时产物通过 `.gitignore` 排除。避免将大量二进制文件直接提交到 Git 历史中——**已提交的视频即使删除仍在历史里，筛选要在 Push 之前完成**。

Dreaming 不需要创建独立的后台服务、数据库、知识图谱或复杂调度系统。

Iris 落地（复用现有目录）：录屏 `docs/media/`（mp4 ≤ 约 8 MB、GIF ≤ 3 MB，在其 [README](docs/media/README.md) 加一行）；阶段报告截图 `docs/reports/<日期>-<主题>/img/`；博客素材 `docs/blog/assets/<日期>-<主题>/`（单图尽量 ≤ 300 KB）；README 截图 `pic/readme/`；被取代的文档 `git mv` 到 `docs/archive/<日期>-<主题>/` 并在 [archive/README.md](docs/archive/README.md) 登记、修好入链（project-rules §8）。

## 5. 重大功能 Push 与技术说明

每次用户要求将积累的重大功能 Push 到远程仓库时，应先完成真实验证与 Dreaming 整理。

复用本阶段生成的 HTML 报告、截图、视频、数据、测试结果和研究资料。参考前述米哈游报告的用户体验叙事，以及 Anthropic、OpenAI 官方技术博客的工程深度，撰写一份高质量的阶段性技术说明：解释为什么做这次改动、原来的问题、技术方案的取舍、实际实现、真实效果、评测数据和当前局限。尽可能使用真实产品视频、图片、交互动画和数据可视化，而不是堆砌抽象文字。

将最终技术说明、精选素材或其持久存储索引纳入本次交付，使后续 README、个人网站、技术博客和产品宣传片可以直接复用。

Push 前检查素材引用、敏感信息、测试结果、提交范围与仓库体积。不得将私人数据、访问凭证或未授权的企业内部资料发布到远程仓库。

商业化、市场定位和最终产品决策由用户负责。Agent 的职责是提供充分、可信、可验证且人类友好的上下文。

Iris 落地：`git fetch` + `git rebase origin/main` 后推 `main`，轮询 CI / Security / IrisBench / Pages 直到全绿，红了就修；只动自己的文件，不覆盖别人（包括用户）的改动。技术说明写 `docs/blog/<日期>-<主题>.md` 并登记到 [blog/README.md](docs/blog/README.md) 与 [docs/index.md](docs/index.md)，只写验证过的事实、推断标「推断」；常规迭代不凑数写博客。发布前检查见 project-rules §4（`release:secret-audit` 等）。

## 6. 最终原则

保证项目始终处于用户的掌控中。

让每一轮开发不仅交付代码，也留下可以理解的决策、可以验证的结果、可以复用的经验，以及能够展示产品价值的精选素材。

不要为了流程本身增加无谓的复杂度。

Less is More。
