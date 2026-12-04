# 素材索引（Dreaming）

仓库里已有的截图、录屏、GIF、HTML 验收页在哪、对应什么功能和版本、能拿来做什么。**只做索引，不搬文件**：素材留在原目录（复用现有目录，见 [AGENTS.md §4](../../AGENTS.md)），新素材进原目录后在这里加一行。做 README、博客、宣传片时先查这里。

- **来源**：真实 = Iris 真实界面截取 / 录制；示例 = 真实界面 + 示例数据（未调用模型）；概念 = 动画或原型，部分内容是规划中，不能当已上线功能宣传；临时 = 测试过程产物。
- **版本**：录制时的 commit 或首次入库的 commit（`git log -1 -- <路径>`）；产品版本号 `VERSION` 目前是 0.1.1。
- 大小为 2026-12-04 入库大小。大型原始视频应放 GitHub Release Assets 等持久存储，这里只留索引（迁移需用户授权）。

## 录屏与 GIF

逐条时长、分辨率、commit 见 [docs/media/README.md](../media/README.md)，这里不重复。

| 路径 | 功能 | 版本 | 用途 | 来源 |
| --- | --- | --- | --- | --- |
| [media/2026-12-04-tutorial-naiwa-logo.mp4](../media/2026-12-04-tutorial-naiwa-logo.mp4)（0.8 MB） | 新手示例「用奶蛙做一个 LOGO」全程 | `83db2f9d` | README、宣传片新手段 | 示例 |
| [media/tutorial-naiwa-logo.gif](../media/tutorial-naiwa-logo.gif)（1.5 MB） | 同上，GIF | `83db2f9d` | README 内嵌（已用） | 示例 |
| [media/2026-12-03-canvas-interactions.mp4](../media/2026-12-03-canvas-interactions.mp4)（1.4 MB） | TapNow 式画布交互 | `76c824e6`（推断） | 宣传片画布段 | 示例 |
| [media/2026-12-03-naiwa-q-sprites.mp4](../media/2026-12-03-naiwa-q-sprites.mp4)（1.2 MB） | 奶家人 Q 版像素精灵与状态 | `cc1243a7`（推断） | 宣传片 Agent 形象段 | 真实 |
| [media/2026-12-02-naiwa-states-transitions.mp4](../media/2026-12-02-naiwa-states-transitions.mp4)（0.9 MB） | 奶蛙 11 种状态 + 画布在场层 | `e8fe1b07` 前后（推断） | 宣传片、博客；与博客资产 `transitions.mp4` 同一 blob | 真实 |
| [blog/assets/2026-12-01-zzz-frontend-and-extension-upgrade/walkthrough.webm](../blog/assets/2026-12-01-zzz-frontend-and-extension-upgrade/walkthrough.webm)（1.0 MB） | ZZZ 前端与扩展升级实操 | `0ea36044` | 历史对照（青柠与 ZZZ 细节已于 12-01 / 12-03 撤回） | 真实 |
| `pic/readme/vision/Iris_Foresight_100s.mp4`（37 MB）+ poster | 愿景动画片 | `76eb2c1a` | README 顶部（已用） | 概念 |
| `pic/readme/vision/Iris_Promo_90s.mp4`（18 MB）+ poster | 宣传动画片 | `a6e1fef5` | 宣传片素材 | 概念 |

## 阶段报告与博客截图

| 目录 | 功能 | 版本 | 内容 | 来源 |
| --- | --- | --- | --- | --- |
| [reports/2026-12-05-tapnow-canvas/img/](../reports/2026-12-05-tapnow-canvas/README.md) | 画布照 TapNow 逐帧复刻（手感 / 奶蛙迷你卡 / 零虚线 / 单浮层） | `abf5c5cd`（Before `68818ffb`） | 4 张 webp 对照板（仅 Iris 之前 / 之后；TapNow 三栏版留在项目笔记）+ `docs/media/2026-12-05-canvas-*.mp4` 两段 |
| [reports/2026-12-04-edit-toolbar/img/](../reports/2026-12-04-edit-toolbar/README.md) | 素材编辑 + LibTV 式节点工具条 | `83db2f9d` | 6 张 webp：第 5 步 Before / After（含 390 宽）、首页封面、工具条对照板 | 示例 |
| [reports/2026-12-04-logo-tutorial/img/](../reports/2026-12-04-logo-tutorial/README.md) | logo 撤回 + 新手示例 LOGO | `b7a6ab57`（Before `76c824e6` / After `7444ba41`） | 21 张：favicon、顶栏、聊天头像、首页、教程每一步 Before / After | 示例 |
| [blog/assets/2026-12-02-naiwa-anim-system/](../blog/assets/2026-12-02-naiwa-anim-system/preview.html) | 奶蛙动画系统 Phase 0 | `e8fe1b07` | 5 张截图 + `preview.html` + `transitions.mp4` | 真实 |
| [blog/assets/2026-12-02-multi-canvas-tabs/](../blog/assets/2026-12-02-multi-canvas-tabs/preview.html) | 一个项目多张画布的顶栏标签 | `a94d63e3` | 5 张 Before / After + `preview.html` | 真实 |
| [blog/assets/2026-12-01-zzz-frontend-and-extension-upgrade/](../blog/assets/2026-12-01-zzz-frontend-and-extension-upgrade/preview.html) | ZZZ 前端与扩展升级 | `0ea36044` | 10 张 Before / After + `preview.html`（米哈游长卷版式范例）+ 录屏 | 真实；视觉已撤回，仅作历史对照与版式范例 |

## README 截图（`pic/`）

| 路径 | 功能 | 版本 | 用途 | 来源 |
| --- | --- | --- | --- | --- |
| `pic/readme/screenshots/` 12 张（canvas-drag-zoom、new-node、composer、models、prompt-library、video、layers、dark、agent-context、agent-hub、agent-skill、byok） | 画布、节点、模型、Agent 抽屉、BYOK | `aa6ad745` / `cbcfd340`（2026-11-19） | README Feature tour（已用） | 示例；摄于更名与 12-01 改版前（界面显示 Flovart、旧顶栏），待重拍 |
| `pic/readme/screenshots/hero.png`、`hero-zh.png` | 首屏 | `aa6ad745` | README 已不引用 | 示例；候选归档 |
| `pic/readme/social-preview.png` | GitHub 社交预览图 | `1a1abdd7` | 仓库设置里的 social preview（未在仓库内引用，未验证是否仍在用） | 概念 |
| `pic/iris-app-home.png`、`iris-initial-state.png`、`iris-workflow-empty.png`、`WorkFlow.png`、`LOGO_optimized.png` | 旧首页 / 空画布 / 工作流 / 旧 logo | 2026-06 至 11-19 | 仓库内无引用 | 真实（旧界面）；候选归档 |

## 其他

| 路径 | 是什么 | 状态 |
| --- | --- | --- |
| `examples/emoji-logo-series/inputs/*.png`（3 张，约 3 MB） | 示例 Skill 的输入图 | 示例数据，随示例保留 |
| `docs/archive/assets/workflow-canvas-state.jpeg`、`docs/archive/2026-11-30-positioning-reset/prototypes/*.html` | 归档文档引用的旧截图与旧原型 | 只读历史 |
| `tmp/*.png`、`tmp/smoke.mp4`（9 个，约 0.9 MB，`77b8484d` 2026-11-05） | 冒烟测试截图 / 录屏，被误提交 | 临时；是否 `git rm` 待用户决定（Git 历史里仍在） |
