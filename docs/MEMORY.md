# MEMORY — Iris 项目认知入口

给下一个 Agent 的短入口：现在的样子、为什么这样、还没解决什么。只记有来源的结论；没核对过代码的标「未验证」。细节去链接里看，不在这里复制。最近一次 Dreaming：2026-12-04（`main` @ `83db2f9d` 之后），由 SOD 文档整理写入。

进度与拍板以 [PROJECT.md](PROJECT.md)、[decisions.md](decisions.md) 为准；本文件与它们冲突时改本文件。

## 当前架构（已核对代码，2026-12-04）

- **静态网页优先**：https://iris.avabbbb.com 是 Cloudflare 上的纯静态站 + 无状态 Worker（`worker/index.ts` 的 `/api/llm-proxy/*`）；BYOK；业务数据在 IndexedDB。没有服务端数据库，旧 Go 后端 2026-11-17 已删（[project-rules §1.4、§3](dev/project-rules.md)）。
- **顶栏 聊天｜画布｜连接**（2026-12-01，`components/studio/StudioTopMenu.tsx` 的 `chat` / `spatial` / `connections`）。聊天 = 右侧 Drawer 里同一个 `IrisAgentPanel` 整页显示，与画布共享会话。Cut 与故事版代码保留、**没有入口**。
- **入口**：无深链先到项目首页 `#/home`；一个项目多张画布（同 `groupId`），顶栏「项目 › 画布」标签切换。
- **画布引擎**是 DOM + CSS transform（`InfiniteWorkflow.tsx`），不是 Konva。
- **内置 Agent** 内核 `services/browserAgentKernel.ts`（pi-agent-core）；审批 `services/agentToolPolicy.ts`（read / write / exec + `spend` / `delete` 硬闸）。
- **视觉**：只有暗色（`DEFAULT_THEME_MODE = 'dark'`），强调色薄荷 `#3ad9c9`，组件细节是 DESIGN §17 Craft 语言（2026-12-03 取代 ZZZ 细节）。
- **Agent 形象**：奶蛙动画系统，业务只用 `components/brand/NaiwaAgent.tsx`。

## 关键决定（谁定的见 decisions.md）

- 2026-12-04 阶段 SOP + 项目管理（PROJECT.md / decisions.md / `docs/media/`）；同日 SOUL.md + SOD 版 AGENTS.md，项目细则移到 [dev/project-rules.md](dev/project-rules.md)。
- 2026-12-04 logo 只用用户自己的奶蛙原画；新手示例是「用奶蛙做一个 LOGO」，第 5 步用自带「图片调色」反相，不新建节点。
- 2026-12-01 Canvas-first 方向下的三视图顶栏；只有暗色；撤回青柠 `#c6f432`。
- 2026-11-27 不内置模型映射，模型由用户 / Agent 声明，价格未知一律审批。
- 2026-11-24 Canvas-first：画布内 Agent Session / Turn Card / Context Card / Code Project 大部分仍是**设计目标**（[project-rules §1.1–§1.5](dev/project-rules.md)）。

## 可复用的经验

- UI 完成的标准是真实渲染截图，不是测试通过：多次「测试绿、真机有问题」的修复都来自重拍截图（见 CHANGELOG 2026-12-03 / 12-04 各条）。
- CI 红常见原因：慢机器上的异步断言超时、jsdom 拆除后的晚到 setState、依赖审计新漏洞——先看是哪一类再修（CHANGELOG「修复 main CI」「守卫去抖」「CI 回绿」）。
- 录屏同一 blob 在多处引用不增加仓库体积（`docs/media/` 与博客资产里的奶蛙状态轮播是同一文件）。

## 未解决的问题

- 待用户决定：手机宽 390 的新手示例取景；调色是否烘焙进新图 / 导出、反相时白底是否当透明（[PROJECT.md](PROJECT.md)「待用户决定」）。
- 已知问题列表在 [PROJECT.md](PROJECT.md)「已知问题」（反相白底变黑块、窄节点工具条超宽、「再生成」无花费确认、顶栏两个画布标签同名等）。
- `tmp/` 下 2026-11-05 的冒烟截图与录屏被提交进了仓库（约 0.9 MB），是临时产物；是否删除待用户决定（[assets/INDEX.md](assets/INDEX.md)）。
- `pic/readme/screenshots/` 摄于 2026-11-19（更名与暗色 / 顶栏改版前），README 已注明；是否重拍未定。**未验证**每张与当前界面的差异。
- 大型宣传片 `pic/readme/vision/*.mp4`（约 18 MB + 37 MB）在 Git 里；按 SOD 应放 Release Assets，迁移需要用户授权（会改 README 链接，历史里仍在）。
