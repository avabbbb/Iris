# 为什么 Iris 拒绝“网页版 + 桌面版双产品”：Web-First、One Workspace 与本机专业宿主双向桥接的工程取舍

> 日期：2026-11-30 · 作者：Iris 产品与工程团队  
> 口径声明：本文严格区分 **已实现**（代码在主干）、**已验证**（有 Vitest 真实进程 E2E / 真实 Chrome 浏览器实测证据）、**NOT_RUN locally**（受本机硬件环境限制未跑实机）与 **规划中**（设计目标）。当前开发工作站未安装 DaVinci Resolve 与 After Effects，因此真实商业宿主软件内的端到端认证仍标为 `NOT_RUN locally`，绝不以模拟心跳冒充真实宿主验收。

---

## 一、我们面对的经典分叉：做一套网页版，再另做一套桌面 EXE？

几乎所有面向视频与视觉创作者的 AI 工具，发展到第二阶段都会撞上一堵墙：

- **纯网页端**零门槛、跨设备、更新快，但一碰到 DaVinci Resolve / After Effects 工程读取、4K 本地大文件、本机 FFmpeg 或原生效果插件，就会被浏览器沙箱拦在门外；
- **纯桌面端（EXE / DMG）**权限充足，但每次让新用户“先下载 180MB 安装包、再配置环境”会瞬间损失掉绝大多数创作者，而且一旦同时维护“网页版 + 桌面版”两套 IndexedDB 和两套功能面，用户立刻陷入“我刚在网页上排好的画布，打开桌面版怎么看不到？怎么又得手动导出再导入？”的同步地狱。

2026-11-30，我们在重新审视 Iris 的产品定位后，做了一个非常明确的架构定调：**Iris 不是“一个网页版 + 一个本地版”，而是「一个 Iris 产品，一个统一工作区（One Workspace），多个执行环境」。**

- **默认主入口（覆盖 ~99% 场景）：Iris Web（`https://iris.avabbbb.com`）**
  - 空间画布（Canvas）+ 浏览器内原生剪辑台（`Cut`，基于 Mediabunny / WebCodecs）+ 内置薄 `pi-agent-core` Agent，开箱即用，零安装门槛。
- **按需连接层（连接专业软件，无需完整桌面客户端）：Iris Connect**
  - 当创作者需要把网页版里的画布/Agent 与本机的 **DaVinci Resolve / After Effects / Premiere / Photoshop** 实时打通时，不需要把整套创作界面搬去 EXE，只需要一个极轻量的本机认证连接桥（复用现有的 `agent/index.js` loopback 服务 + 宿主面板插件，长期叠加扩展 `nativeMessaging` 规避 Chrome Local Network Access 限制）。
- **最后 1% 的重度增强：Iris Desktop（Tauri，可选）**
  - 只在真正撞到浏览器物理上限时出场（例如超大 RAW/ProRes 硬件解码、无浏览器标签页常驻的长时渲染队列）。

下面拆解这一轮落地（Wave #22）中最核心的三个工程决策：**为什么这么做、为什么刻意不那么做，以及真实 Chrome 实测当场抓出的两个线上隐患。**

---

## 二、决策一：网页版如何安全地与本机 DaVinci Resolve / AE 双向互通？

### 1. 我们做了什么（已实现 & 已验证于真实子进程 + Chrome）

我们没有为宿主连接另起一套后台服务或平行认证体系，而是直接把 **`CreativeHostBridge`（`agent/creative-host-bridge.js`）** 挂进现有的本机认证服务 `agent/index.js`（复用了既有的 `setCors` + `Access-Control-Allow-Private-Network: true` + 一次性 `/bootstrap/issue` → `/bootstrap/exchange` 短期 Session Token 链路）：

1. **宿主侧心跳上报与自动脱敏（`POST /studio-hosts/heartbeat`）**
   - Resolve / AE 插件上报当前项目 ID（`documentId`）、名称、时间线/合成元数据、播放头（`playhead`）与能力集合，附带 TTL 心跳超时（默认 45s 自动转 `stale`，绝不在宿主崩溃后继续假装在线）。
   - **硬安全边界**：在进入内存状态前强制执行 OS 绝对路径脱敏（`redactPaths`），屏蔽类似 `C:\Users\...\Media\...` 或 `/Users/...` 的本机文件系统绝对路径，绝不把宿主机敏感目录结构暴露给浏览器端或 LLM 上下文。
2. **网页端受控双向动作派发（`POST /studio-hosts/actions` + 宿主长轮询 `poll` / `complete`）**
   - 动作清单严格锁死在 4 个有界枚举（`ALLOWED_HOST_ACTIONS`：`refresh_context`、`export_current_frame`、`import_media_pool_candidate`、`apply_native_effect`）。任何企图注入 `run_shell`、`exec_python` 或任意脚本的请求在服务端直接返回 `403 ACTION_NOT_ALLOWED`。
   - **防写错工程锁（`expectedDocumentId`）**：每一次向宿主下发动作都必须携带调用方认知的 `expectedDocumentId`。如果创作者在等待期间把 Resolve 切到了另一个工程，Bridge 直接返回 `409 HOST_PROJECT_MISMATCH` 拒止执行，避免把 A 项目的素材写进 B 项目。
   - **幂等去重（`idempotencyKey`）**：网络重试不会造成 Media Pool 重复导入。
3. **Resolve `Open in Iris` 直接放行官方线上站**
   - 更新 `integrations/studio/resolve/canvas-url.js`，在原有 loopback `http://127.0.0.1` 之外显式放行 `https://iris.avabbbb.com`（及更名过渡期 `flovart.avabbbb.com`），同时继续严格拦截任意非受信外部域名（如 `https://example.com`）。
4. **工具层与可见 UI 严格诚实**
   - 内置 Agent 工具 `iris_studio_host_context` 的 `inspect` 会把画布上已有的宿主节点与 Bridge 实时心跳合并呈现；新增 `dispatch_host_action` 动作按策略严格分级——`refresh_context` 为 `read` 只读无打扰，其余写入/导入动作全部归入 `write` 需确认，**从不绕过 `agentToolPolicy.ts` 硬闸**。
   - Agent「外部连接」页新增 `LiveCreativeHostsPanel`，Canvas 底部 `WorkflowHostStrip` 在有在线宿主时轻量浮现实时徽章（如 `Resolve · 品牌宣传片 V3 · 实时在线`）；**无本机 Bridge 时完全零网络报错、诚实显示「纯网页模式」，且 Canvas 底部零额外视觉噪音。**

### 2. 为什么我们刻意不那么做？

- **为什么不在 Bridge 里开放“通用 ExtendScript / Python 执行接口”？**
  虽然给 Agent 开放任意脚本执行看上去“最灵活”，但这意味着浏览器里的任意提示词注入或误判都能直接在本机 Resolve/AE 里删轨、覆盖工程甚至执行宿主机文件操作。我们坚持 **Capability-Bounded Allowlist + Frozen `expectedDocumentId` + P0 只进 Media Pool**，宁可先少做两个花哨动作，也绝不牺牲非破坏性红线。
- **为什么不自建一套“第二套 DaVinci Resolve MCP Server”？**
  Blackmagic 在 Resolve Studio 21.1 已原生推进 MCP 支持。Iris 的 Bridge 定位是 **网页版与官方宿主插件（Workflow Integration / CEP）之间的薄连接面**，不是去重写一个私有协议的 Resolve 逆向解析器（遵守 `AGENTS.md §5`：绝不直接读写 `.drp` / `Project.db`）。

---

## 三、决策二：One Workspace——为什么选「乐观锁 + Hybrid Asset ID」，而不是重型 CRDT 或强制全量上云？

创作者最痛恨的一件事，就是“网页版存一份 IndexedDB，桌面版存一份 IndexedDB，文件一多就开始互相覆盖，或者强迫把 40GB 的 4K 原始 ProRes 全部传到云端”。

我们落地了 **`iris.workspace/1` 统一工作区契约**（前端 `services/oneWorkspace.ts` + 本机原子盘存 `agent/workspace-store.js`）：

1. **媒体与元数据彻底分层（Hybrid Asset ID）**
   - 每一份素材由内容哈希（SHA-256 截断或稳定 locator 指纹）生成跨端唯一 `assetId`，明确区分 `project_metadata`、`cloud_media`、`local_original`、`proxy_thumbnail`、`host_reference` 与 `ephemeral_cache`。
   - **诚实可用性矩阵（`resolveAssetAvailability`）**：面对多设备或离线场景，系统显式返回四种状态之一——`online`（原素材可读可全分辨率导出）、`proxy_only`（原件在另一台离线设备，当前仅靠 Proxy 预览与 Agent 审片，明确禁止伪装全分辨率导出）、`offline_other_device`、`missing`。**绝不把找不到原片的素材静默糊弄过去。**
2. **简单、可审计的并发控制：乐观锁 + 逐项目确定性合并**
   - 写盘（`POST /workspace/document`）采用 `tmp + renameSync` 原子替换与 `expectedRevision` 校验；发生并发冲突时返回 `409 REVISION_CONFLICT` 及服务端最新快照，客户端自动执行一轮逐项目合并（`mergeWorkspaceRevisions`）：**双方新建的项目一个不丢，同一项目按更高 `draftVersion`（相同则按 `updatedAt`）决出胜者并显式上报冲突列表**。
   - **API Key 禁入守卫（`400 SECRET_IN_WORKSPACE`）**：写盘前强制扫描，只要载荷中意外混入 `sk-...`、`AIza...` 等明文密钥模式，立刻整包拒写，防止工作区文件分享或同步时发生凭据泄漏。
3. **零安装也能写硬盘：原生支持 Chrome / Edge File System Access API**
   - 即使不启动本机 Bridge，用户在 Chrome/Edge 上也能直接点击「写入本地目录 (`workspace.v1.json`)」，把统一工作区写入自己的项目文件夹；连接本机 Bridge 后，则直接与 `~/.iris/workspace/workspace.v1.json` 双向同步。

### 为什么刻意不做 CRDT（如 Yjs / Automerge）？

Iris 当前的核心用户是**个人创作者与超级个体（单人多入口：Web / 桌面 / Resolve 面板 / 外部 CLI）**，而不是 20 个人同时在毫秒级互相拖拽同一个节点的协同白板。为了单人多入口同步引入重型 CRDT 状态向量与墓碑垃圾回收，会大幅拉高序列化复杂度、调试成本和坏数据恢复难度；相反，**乐观锁 + 原子 JSON + 逐项目确定性合并** 只有 ~110 行后端代码，人类直接打开 `workspace.v1.json` 就能看懂、能用 Git 备份、出错了也能一秒恢复。等到未来真的出现多人实时同屏编辑需求时，再演进协议不迟。

---

## 四、真实 Chrome 端到端实测：单测永远抓不到的两个真实 Bug

在写完所有单元测试和 Node 独立子进程 E2E（全部通过）之后，我们照例用真实生产包（`dist/`）+ 真实拉起的 `agent/index.js` 子进程 + 真实无头 Chrome 跑了一遍完整用户路径（纯网页离线 → 一次性 Bootstrap 换取 Session Token → Resolve/AE 心跳上报 → 点击「拉取最新上下文」等待播放头从 `01:02:14:08` 实时跳到 `01:03:00:00` → 点击「同步到本机共享工作区」落盘 → 切回画布检查底部实时 Host Strip），**当场抓出了两个单测完全覆盖不到的真实线上 Bug**：

1. **更名遗留的 CORS 鉴权头断裂（实打实的生产级阻断 Bug）**
   - `services/managedIrisAgent.ts` 在 Flovart → Iris 更名时把请求头改成了 `X-Iris-Agent-Token`，而 `agent/index.js` 的 `Access-Control-Allow-Headers` 与 `requestToken()` 仍只认 `x-flovart-agent-token`！
   - 单元测试里都在同源或无 CORS 预检环境下跑，完全没报错；一进真实 Chrome 跨端口预检，立刻爆出 `Request header field x-iris-agent-token is not allowed by Access-Control-Allow-Headers`。
   - **修复**：在 `agent/index.js` 中同时兼容 `x-flovart-agent-token` 与 `x-iris-agent-token`（及对应 bootstrap header），旧客户端零破坏、新浏览器预检全绿。
2. **绝对定位底部条的 50% 宽度暗裁切**
   - `styles/workflow.css` 中 `.workflow-host-strip` 使用了 `position: absolute; left: 50%; transform: translateX(-50%);` 但未声明 `width: max-content`。在同时渲染 Resolve 实时徽章 + AE 实时徽章 + 画布片段时，CSS 按 `100% - left(50%)` 把容器宽度锁死在了画布一半，导致最右侧 `Resolve Interview_Shot01` 被生生截断。
   - **修复**：审阅截图时肉眼捕获，补上 `width: max-content; max-width: min(85%, 880px); z-index: 48` 后复测，三枚徽章完整居中对齐、零裁切。

这两次捕获再次印证了我们的工程铁律：**没有任何模拟单测可以替代真实浏览器 + 真实后端子进程 + 肉眼审阅截图。**

---

## 五、本轮实证边界（严格区分已验证与未验证）

| 维度 | 当前状态 | 实测证据 |
| --- | --- | --- |
| 本机认证双向 Host Bridge（鉴权 / 脱敏 / 白名单 / 工程锁 / 幂等 / 断连诚实降级） | **已实现 & 已验证** | `tests/oneWorkspaceAndHostBridge.test.ts`（真实 Node 子进程 E2E）+ `eval/creative-benchmark.mjs` `H15` |
| One Workspace（`iris.workspace/1`、Hybrid Asset ID、冲突合并、密钥守卫、目录直写） | **已实现 & 已验证** | 磁盘原子落盘 + 409 自动合并 + Chrome 实测写盘 `rev 1` 核验 |
| Resolve `canvas-url.js` 放行 `https://iris.avabbbb.com` + 拦截非受信来源 | **已实现 & 已验证** | `tests/studioResolveCanvasUrl.test.js`（4/4 PASS）+ `npm run studio:build`（4 宿主包构建通过） |
| Agent「外部连接」实时宿主状态卡 + Canvas 底部 Live Host Strip | **已实现 & 已验证** | 真实 Chrome + 真实 `agent/index.js` + Bootstrap Session Token 全程 **0 console error / 0 HTTP error** |
| DaVinci Resolve Studio 21.1 / After Effects 商业软件真机实测 | **NOT_RUN locally** | 当前开发机未安装 Resolve / AE；`installStudioBrowserLink()` 生产注入、Resolve 导入拷贝语义与真机 UI 验收仍待有宿主机环境完成 |
| 账号级云端项目元数据同步与跨设备 Proxy 上传 | **规划中** | 当前 Iris Web 保持纯静态 + 无状态 Worker，不提前引入服务端业务数据库 |

---

## 六、接下来做什么

下一步我们不会急着堆云端数据库，而是继续围绕“**Web-first + 真实创作护城河**”推进三件最小闭环的事：

1. 在装有真实 **DaVinci Resolve Studio 21.1** 的机器上跑通第一条真实硬件闭环（`Open in Iris (Web)` → Bridge 实时心跳 → 确定性局部修复/调色建议 → `Add to Media Pool` 非破坏性回传），消灭 `NOT_RUN locally`；
2. 把 `integrations/studio/resolve/` 与 `after-effects/` 面板内的心跳上报与动作轮询真正挂进插件入口（替代当前仅在测试与 Bridge 契约层验证的形态）；
3. 持续坚持“加一点、减一点”的工程纪律——凡是没有经过真实创作者场景和真机 E2E 验证的抽象层，一律不进主干。
