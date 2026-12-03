# BYOA 优先、Header 鉴权 SSE 热推与画布输入减脂：让已接入外部 Agent 的创作者告别「API Key 墙」

> 日期：2026-12-03
>
> 状态：**已实现 & 已验证（Vitest 12 套件 90/90 + `tsc 0 errors` + `guard:architecture` 0 违规 + `docs:check` + Chromium 真机 Production Bootstrap Bridge 端到端走查）**
>
> 交互式可视化验收页：[preview.html](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/preview.html)（含交互对比滑块与 16.48s 1440×900 实操录屏 [walkthrough.webm](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/walkthrough.webm)）

---

## 1. 为什么做这次改动（Executive Context）

Iris 的核心产品形态是 **Web-First + 可选本机 Bridge（BYOA，Bring Your Own Agent）**：创作者既可以纯网页填入自带模型 Key（BYOK）直接开工，也可以把自己已经在用的外部 Coding / Creative Agent（Codex CLI、Claude Code、MCP 客户端或本机 Iris Bridge）接入同一张无限画布协同工作。

但在实际使用中，BYOA 路径此前存在一个刺眼的心智割裂：

- 用户明明已经在本机跑起了 Iris Bridge、签发了 Bootstrap Token、接好了外部 Agent，回到画布和聊天页后，**四个核心位置仍在反复追着他要内置 API Key**：
  1. 顶栏状态标示红色/灰色 **「AI 服务未配置」**；
  2. 聊天页左上角状态卡高亮主按钮 **「添加 API Key」**；
  3. 画布右侧 Agent Drawer 与聊天主面板弹出整块 **`agent-setup-card` 配置墙**，甚至残留过时的 **「还没有可用的文本模型」** 报错；
  4. 选中画布节点弹出的 `PromptBar` 左下角显示 **「未配置」**，上方还叠着 6 组很少被点击的二级风格小 tag（风格 / 光影 / 构图 / 运镜 / 特效 / 主体），把本该聚焦画面与提示词的空间切得零碎。
- 与此同时，外部 Agent 往本机收件箱回传素材或产出物时，聊天侧栏必须等用户手动点刷新才能看到最新资产，缺乏真正的 **零点击实时热推**。

本轮（Round 12 + Round 13）的目标非常明确：**把 BYOA 提升为与 BYOK 平级的一等公民路径**，在不削弱纯网页回退体验、不绕过任何安全审批闸门的前提下，做到：连上本机 Bridge 即自动卸下全站 API Key 墙、实时热推资产、收干净冗余输入控件，并把 Hark 风格双图对比与音频试听补齐进对话消息流。

---

## 2. 基线问题与真机排障抓出的 4 个硬核 Bug（Baseline & Failure Modes）

在写单测之外，我们直接用真实 Playwright Chromium 对着 **生产模式 Bootstrap Bridge（`POST /bootstrap/issue` 签发会话令牌 + `IRIS_WORKSPACE_ONLY=1`）** 跑了全链路走查，当场抓出 4 个只在真实运行态才会暴露的 Bug：

| # | 真实故障现象 | 根因分析 | 修复方式 |
| --- | --- | --- | --- |
| **1** | 在 `IRIS_WORKSPACE_ONLY=1` 的轻量 Bridge 模式下，打开 Agent Drawer 依然弹出「还没有可用的文本模型」错误墙 | `IrisAgentPanel` 挂载时先调用 `/agent/iris/session`；工作区专用模式该路由返回 `404`，旧代码直接落入 `.catch()` 并中断后续能力探测，同时报错文案过滤器漏掉了中文化字符串 | 在 `IrisAgentPanel.tsx` 的 `session` 探测分支内捕获 `404` 后回落调用 `probeLocalExecutionCapabilities(connection)`，探测成功即切入 **BYOA Bridge Ready Mode**；并扩充 `isAgentTextConfigurationError` 过滤规则 |
| **2** | 浏览器 `EventSource` 订阅 Bridge 事件时触发 `401 / CORS` 报错，并把 `useAgentConnectionStore` 状态反写回 `'error'` | 原生 `EventSource` 无法携带 `Authorization` / `X-Iris-Token` 请求头；若把 Token 拼进 URL 查询参数会泄漏到浏览器历史与代理日志；且 Bridge 探活成功后未同步回写连接 store | 废弃原生 `EventSource`，在 `services/localExecBridgeClient.ts` 用 **`fetch` + `ReadableStream` 手写 Header 鉴权 SSE 消费器**（`subscribeByoaLiveEvents`），并在探活与收到 `hello` 帧时同步 `useAgentConnectionStore.setStatus('ready')` |
| **3** | 画布缩小（Zoom Out）或靠近顶部选中节点时，`PromptBar` 上移并撞进 `48px` 高的 `StudioTopMenu` 顶栏 | `InfiniteWorkflow.tsx` 计算 `promptTop` 时只做节点下方/上方翻转，没有针对顶栏高度做安全下界钳位 | 新增 `PROMPT_TOP_SAFE_Y = 62`，对 `promptTop` 做安全钳位，实测顶栏净空达 `+565px`（`0` 碰撞） |
| **4** | 展开节点 `PromptBar` 编辑提示词时，底部奶蛙新手引导气泡仍浮在画布下方并遮挡输入操作区 | `NaiFamilyHudOverlay` 未感知 `PromptBar` 展开状态 | 传入 `promptBarOpen` 信号，节点 `PromptBar` 打开期间自动让位隐藏底部引导气泡，关闭后恢复 |

此外，在真实消息流挂载 `AgentReferenceChip` 处理部分缺少 `metadata` 的外部引用节点时，抓出 `meta.naturalWidth` 空指针解引用并做了防御性判空（`meta?.naturalWidth`）。

---

## 3. 架构取舍（Trade-offs & Less is More）

### 3.1 为什么自己用 `fetch` + `ReadableStream` 写 SSE，而不是用浏览器原生 `EventSource`？

- **方案 1（拒绝）**：`new EventSource('/events?token=...')` —— 代码少 30 行，但会把本机 Bridge 凭证永久写进 URL、DevTools Network 日志和潜在反向代理日志，违反 Iris §5 凭据最小暴露原则。
- **方案 2（采用）**：在 `services/localExecBridgeClient.ts` 封装 `subscribeByoaLiveEvents()`，用标准 `fetch` 附带认证 Header（`Authorization: Bearer <token>` + `X-Iris-Token`），逐块解析 `event:` / `data:` 帧，支持 `AbortController` 优雅退订与指数退避重连。核心代码不到 90 行、零第三方依赖、完全杜绝 URL 凭证泄漏。

### 3.2 免填 API Key ≠ 跳过安全审批闸门

BYOA 消除了**配置摩擦**，但绝不放宽 **AGENTS.md §5 安全边界**。在 `IrisAgentPanel.tsx` 中，当用户没有配置内置文本 Key 而通过 BYOA 通道把对话轮次委派给外部 Agent（`delegateExternalAgentViaBridge`）时，依然强制走统一的 `askConfirmation` 审批流，由用户确认本次委派范围后再执行，绝不静默调用本机进程。

### 3.3 诚实对待纯网页离线态：双通道降级而非假装在线

当本机 Bridge 未启动（纯静态网页 `https://iris.avabbbb.com` 访问场景）时，界面绝不伪装成已就绪：
- 聊天左栏与 `agent-setup-card` 同时清晰呈现两条平等入口：**「添加 API Key」**（纯网页直接调用自带模型）与 **「连接本机 BYOA（免填 Key）」**（一键跳连接中心接入本机 Bridge / Codex / Claude Code），把选择权干净地还给创作者。

### 3.4 输入控件减脂与 ZZZ 硬件质感边界

- 直接删除 `PromptBar.tsx` 顶部的 6 组预设小 tag 栏与 `IrisAgentPanel.tsx` 的次级 `.agent-connector-actions` 标签条——**Less is More**，输入区只保留真正高频的引用、模式与执行动作；
- 在 `styles/zzz.css`、`styles/agentWorking.css`、`styles/agentChatPage.css` 为聊天状态卡头与 BYOA 状态条引入克制的 40° 碳纤斜纹与高对比等宽状态标签，严格守住 `themeZzzDark`（唯一品牌主色薄荷青 `#3ad9c9`，禁止酸青柠）与 `themeZzzDetails`（圆角矩形，禁止满屏胶囊）两条既有自动化守卫。

---

## 4. 核心实现原理与数据流（Architecture & Key Code）

```mermaid
flowchart LR
  Ext["外部 Agent / 本机工具\n(Codex / Claude / MCP / Bridge)"]
  Bridge["本机 Bridge (agent/index.js)\nPOST /bootstrap/issue + Header SSE"]
  Client["localExecBridgeClient.ts\nsubscribeByoaLiveEvents()\nprobeLocalExecutionCapabilities()"]
  Store["useAgentConnectionStore\nstatus = 'ready'"]
  Top["StudioTopMenu\nBYOA 就绪"]
  Prompt["PromptBar\nBYOA 芯片 + 去 6 组废 tag"]
  Side["AgentChatPageSidebar\nBYOA 引擎卡 + 0 点击 SSE 资产热推"]
  Panel["IrisAgentPanel\n隐藏 API Key 墙 + §5 审批委派"]

  Ext -->|"ingested 脱敏事件 (无 OS 路径)"| Bridge
  Bridge -->|"fetch + ReadableStream\n(Authorization / X-Iris-Token Header)"| Client
  Client --> Store
  Store --> Top
  Store --> Prompt
  Client -->|"实时资产/轮次事件"| Side
  Client -->|"404 回落探测 + 能力状态"| Panel
```

核心改动聚焦在三条干净路径（总计 18 个文件，净增 `+1073 / -163` 行，零新增第三方依赖）：

1. **Header 鉴权 SSE 与连接态同步**（`services/localExecBridgeClient.ts` + `agent/index.js`）：
   - `agent/index.js` 在 `inboxDiskStore.onIngest` 广播 SSE 事件时输出脱敏后的资产元数据，剥离本机操作系统绝对路径；
   - `localExecBridgeClient.ts` 通过 `subscribeByoaLiveEvents()` 建立带认证头的流式连接，同时在 `fetchByoaAssetBlob()` 统一返回 `{ blob, bytes, mimeType }`，消除调用方对裸 `Blob` 与结构化对象的歧义。
2. **全站四处 BYOA-First 状态协同**（`StudioTopMenu.tsx`、`AgentChatPageSidebar.tsx`、`IrisAgentPanel.tsx`、`PromptBar.tsx`）：
   - 只要本机 Bridge 处于 `ready`（即使未配置任何内置 LLM API Key），四处 UI 同步切换为薄荷青 BYOA 协同语义：顶栏显示 `BYOA 就绪`、聊天左栏切换为 `BYOA 引擎 · 外部 Agent 已接管`、Agent 抽屉隐藏 `agent-setup-card` 并展示紧凑的 `BYOA · LIVE` 状态条、画布 `PromptBar` 左下角显示 `BYOA`。
3. **多模态结果并排比对与音频内联试听**（`components/agent/AgentMediaTiles.tsx` + `WorkflowAgentMessages.tsx`）：
   - 当用户消息或 Agent 回复附带 ≥ 2 张图片/视频引用时，自动切入 Hark 风格 2-up 对比网格（`data-compare="true"`，带 `01 / 02` 等宽角标）；
   - 音频 / 配音节点直接渲染内联 `<audio controls>` 硬件试听卡（`data-testid="agent-media-audio-card"`），无需离开对话流即可盲听验片。

---

## 5. 修改前后真实实拍与演示录屏（Visual Proof）

### 5.1 纯网页无 Key 降级（Before / Offline）↔ BYOA 接管（After / Live）

| 纯网页离线双通道回退（不欺骗、给双入口） | 连上本机 BYOA 后（免填 Key + 40° 碳纤斜纹头 + SSE 在线） |
| --- | --- |
| ![纯网页双通道回退](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/00-pure-web-fallback.png) | ![聊天页 BYOA 接管](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/03-chat-byoa-carbon-headers.png) |

### 5.2 画布顶栏、PromptBar 减脂与 Agent Drawer 卸载 API Key 墙

| 画布顶栏 `BYOA 就绪` + PromptBar 精简为 `BYOA`（0 废 tag） | 打开右侧 Drawer：`BYOA · LIVE` 条生效、0 API Key 报错墙 |
| --- | --- |
| ![画布顶栏与精简 PromptBar](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/01-canvas-byoa-topbar-promptbar.png) | ![右侧 Drawer 无 API Key 墙](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/02-canvas-drawer-byoa-live.png) |

### 5.3 零点击 SSE 资产热推与画布缩放防撞钳位

| 外部 Agent 入库触发 0 点击 SSE 热推（资产 `0 → 1`） | 画布缩放下 `PromptBar` 安全钳位（顶栏净空 `+565px`、引导气泡自动让位） |
| --- | --- |
| ![SSE 热推资产实时刷新](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/04-chat-sse-hotpush-compare.png) | ![PromptBar 缩放防撞钳位](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/05-canvas-promptbar-zoom-clamp.png) |

> 完整 16.48 秒 1440×900 真实 Chromium 实操录屏（~1.0 MB，从第 0 帧即暗色无白屏闪跳）：[walkthrough.webm](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/walkthrough.webm)，交互滑块版见 [preview.html](assets/2026-12-03-byoa-first-sse-and-zzz-minimalism/preview.html)。

---

## 6. 验证矩阵与真实指标（Verified Evidence）

所有数据均取自本机实际运行日志与 `verify_round13.json`，零编造：

| 验证维度 | 执行命令 / 环境 | 真实结果 |
| --- | --- | --- |
| **TypeScript 静态检查** | `npx tsc --noEmit` | **0 errors** |
| **架构与分层门禁** | `npm run guard:architecture` | **PASS**（667 modules，0 cycles，0 forbidden layer violations，`services->components/*.ts = 187/187`，0 浅色回归） |
| **文档契约检查** | `npm run docs:check` | **PASS** |
| **单元与回归测试** | `vitest run`（12 套核心测试含新增回归） | **90 / 90 passed**（最终热修后 6 套核心复跑 **52 / 52 passed**：`irisAgentPanel` 9/9、`tapnowCanvasParity` 11/11、`localExecAndCoordinatorE2E` 5/5、`themeZzzDetails` 11/11、`themeZzzDark` 10/10、`chatPageHarkLayout` 6/6） |
| **真机 Chromium 走查** | Playwright 1440×900 + Production Bootstrap Bridge (`127.0.0.1:9285`) | `pageErrors: []`；`topbarText: "BYOA 就绪"`；`promptByoaChipText: "BYOA"`；`removedTagsStillPresent: []`；`setupCardVisible: false`；`hasNoTextModelError: false`；`aiCardByoaMode: "true"`；`byoaAssetsHotPushed: 1`；`clearancePx: 565` |
| **构建与发布前安全审计** | `npm run version:check` + `npm run release:secret-audit` + `npm run release:red-team` + `npm run build` | **全绿通过**（Push 前当场验证） |
| **未在本地覆盖（NOT_RUN locally）** | 云端生产站点 `iris.avabbbb.com` 独立部署验证、macOS/Linux 真机 Bridge 走查、真实付费云模型 API 生图扣费联调 | 诚实标明未跑；云端部署随 Cloudflare 构建触发 |

---

## 7. 当前已知局限与下一轮方向（Lessons Learned & Next）

坦诚记录本次实测中发现、留待下一轮（Round 14）集中攻克的 3 项局限：

1. **Windows 环境下 `codex` / `claude` CLI 探测偏严格**：在 `verify_round13.json` 的真实探针输出中，本机 Windows 环境的 `codex.installed` 与 `claude.installed` 返回 `false`（npm 全局安装在 Windows 下常以 `.cmd` / `.exe` 形式存在，需要补强 `where.exe` 与常见后缀探测）。
2. **输入框底栏「扩展未连」状态文案与 BYOA 存在视觉歧义**：虽然顶栏与聊天区已明确亮起 `BYOA 就绪`，但输入框底栏的浏览器扩展小徽标只显示「未」，容易让用户误以为 BYOA 没连上，需要改为明确的「扩展未连」语义。
3. **ZZZ 硬件材质力道仍偏保守**：本轮仅加入了 1px 淡白边与 3.5% 淡斜纹，横向对比 `zenless.tools` 与绝区零 H.D.D. CRT 终端的 `2px` 双倒角硬件框（`--zt-bevel`）、`5.5%` 碳纤棋盘顶栏（`--zt-chess`）、`-45deg` 斜纹按钮与 `#0a0b0f` 深凹槽输入框，整体仍偏“温柔暗色网页”。下一轮将在 100% 守住 Iris 薄荷青 `#3ad9c9` 与圆角矩形（0 胶囊）边界的前提下，完成真正的硬件材质跃升。
