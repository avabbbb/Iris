# 模块：Web, Community & Extension

> 状态：**Current truth**。总纲见[总体设计](00-overview.md)。

## 1. 职责

网站后端（账号、组织、社区作品）、浏览器导入扩展、安装与发行。它们不参与个人生成任务的中转。

## 2. 网站后端

- 网页版全静态：原 Go Hub（`backend/`，账号 / 提示词包 / R2 上传）已删除，回滚点 git tag `go-backend-final`。
- 线上只有无状态 Cloudflare Worker（`worker/index.ts`），仅 `/api/llm-proxy/*`；确需服务端的新能力用 TS 在 Worker 内无状态实现，不为本机生成增加云端服务。
- 存储形态见 [数据存储](../content/docs/backend/backend-database.mdx)。不用未来字段冒充已建表。

## 3. 社区

- Community Gallery 只展示创作者**明确发布**的最终图片或视频；不使用长期假数据；不把 Workflow 图当首页主体。
- 发布前作品保持本地私有；发布时显式选择媒体、公开元数据与许可。
- 可选 Remix Bundle：不可变 Skill 版本 + 参考 Workflow 快照（节点、连线、提示词、模型、参数、明确公开的参考素材），不含 Provider Secret 与路由。
- 个人项目与素材不宣传已云同步。

## 4. 浏览器导入扩展与 Web-First 轻桥接

- 产品主线（2026-12-01 收敛）：**线上版 `https://iris.avabbbb.com`（首页 + 聊天 + 画布 + 连接）+ 轻量浏览器扩展 / Companion 覆盖 ~99% 日常创作能力**；仅在浏览器物理硬上限（超大 RAW/ProRes 离线硬解、无浏览器后台常驻长任务等）才引导使用本机伴随件。
- **Web ⇄ 扩展 ⇄ 本机 Companion 双向同步与宿主转发（2026-12-01 已实现并单测验证）**：
  - `extension/background/bridge-heartbeat.js`（`ExtensionBridgeSyncHub`：`bridge.heartbeat` / `bridge.sync.pull` / `bridge.sync.push`，支持 revision 向量、SHA-256 去重与密钥拦截）+ `extension/background/companion-bridge.js`（`companion.invoke` 白名单转发）+ `agent/companion-native-host.js`（Chrome Native Messaging 4 字节小端 stdio 帧、安全 FFmpeg 8-bit yuv420p 白名单、`.iris/agent-inbox/` 扫描、Resolve/AE/PR/PS 宿主转发与剪映只读草稿查询）+ `services/companionExtensionClient.ts`（`syncTwoWayWithExtensionBridge` / `invokeCompanionViaBridge`，未安装扩展时无报错降级为 `pure-web-unavailable`）。
- One Workspace 统一数据管理：
  - **已实现 & 已验证（本机 Bridge + 浏览器目录直写）**：`services/oneWorkspace.ts` 与 `agent/workspace-store.js` 落地 `iris.workspace/1` 统一工作区契约、内容寻址 Hybrid Asset ID 与离线诚实边界（`online | proxy_only | offline_other_device | missing`）、`expectedRevision` 乐观锁与逐项目确定性冲突合并（`409 REVISION_CONFLICT` 自动合入）、API Key 禁入守卫（`400 SECRET_IN_WORKSPACE`），并在 Agent「外部连接」页提供本机共享工作区双向同步与 Chrome/Edge 本地目录直写（`workspace.v1.json`，零安装可用）。大体积本地 4K 原素材按引用留在硬盘，不强迫上云或重复拷贝。
  - **仍属规划中**：账号级云端项目元数据同步与跨设备 Proxy 上传（当前线上保持纯静态 + 无状态 Worker，无服务端业务数据库）。
- 浏览器扩展定位（Web-First 关键通道，应对 Chrome 142+ Local Network Access / LNA 强限制）：线上版 `https://iris.avabbbb.com` 经 `externally_connectable` 直连官方扩展，再由扩展经 `nativeMessaging`（原生 stdio 管道，无 LNA 弹窗、不暴露本地 HTTP 端口、无需 180MB 桌面壳）转发至轻量本机 Companion（负责本地文件夹监听入库 `Agent 资产`、本机 FFmpeg 10-bit 4:2:2 转码、外部 Personal Agent 与专业宿主桥接）；扩展本身不是第二套 WebUI、Provider 客户端或项目数据库。
- 首个切片：网页右键单图 → Desktop 配对 → 分块传输 → 内容寻址 Artifact Store → 活动 Workflow 的 `image` 节点或 Import Inbox → 成功回执。
- Native Messaging Host 只接受官方扩展 ID；首次连接需在 Desktop 确认可撤销的配对授权。
- 传输：版本化控制信封 + 有界分块 + 稳定请求 ID + 内容哈希；来源 URL / 标题 / 时间只作 provenance。
- 回程能力白名单（如 `prompt.reverse`）由 Desktop Runtime 用本机 Key 执行；预览不修改项目。
- 网页画布通道的 BYOK Key 双向同步（扩展 1.7 起）：画布 Vault ⇄ 扩展按 origin 加密分区，revision + 加密 outbox，按 Key id 以 updatedAt 后写者胜；「退出时清除」开启时双向停止。扩展设置页（options_ui）镜像画布「设置 → AI 服务」的字段，只看掩码。细则见 `extension/README.md`。
- **扩展交互与视觉对齐（2026-12-01 已实现并单测 + Playwright 视觉验证）**：
  - 弹窗（`extension/popup/`）与设置页（`extension/options/`）视觉统一为 Iris 暗色 ZZZ 工业双框语言（顶部 `#3ad9c9` 薄荷青信号带、炭黑双框卡片、高对比图标、圆角矩形控件，徽标底色 `#3ad9c9`）；
  - 弹窗与设置页实时展示 `ExtensionBridgeSyncHub`（`IRIS_BRIDGE_SYNC_STATUS` / `irisBridgeSyncStateV1`）的 Companion 在线态、已同步 Agent 资产数量及 Resolve / AE / PR / PS / 剪映（只读）宿主状态标签，支持一键刷新心跳；
  - 右键菜单收敛为单个 `Iris` 父菜单（发送图/视频到画布、反推提示词、Desktop 导入、打开网页画布），发送网页画布且无打开标签页时自动打开 `https://iris.avabbbb.com/` 并给出明确引导；
  - 图片反推路由（`extension/background/reverse-prompt.js`）跳过显式不含 `text` 能力的 Key（如纯视频 Key），同厂商优先 `isDefault: true`。
- 代码：`extension/`；Runtime 侧 `src-tauri/src/runtime/browser_import.rs`。

## 5. 安装与发行

- 插件是日常入口，复杂编排展开 Iris；安装器按实际宿主安装组件并复用一个本地服务。普通用户不需手装 Node / Go / Git。
- 发行物：Desktop（Tauri）、`dist-studio/*` 宿主包、`dist-workbuddy/iris`、MCP server。各自状态见 Support Matrix。
- 只有用户明确要求才走发版流程（CHANGELOG → VERSION → tag）；不自行推商店或生产签名。

## 6. 验证

后端单测与迁移；扩展：实际商店 ID、Native Host 注册、安装卸载、分块续传；Docker 静态资源、升级恢复、Hosted CI / CodeQL 按真实发行范围。
