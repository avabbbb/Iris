# 2026-12-01 Iris 极简纯后端架构升级、百并发与内存 10× 优化、竞品 100+ 真实任务录屏及 500 画像商业数据集评估

> **状态口径严格区分**：**已实现 / 已验证 / 合理推断 / 边界限制 / 规划中**。
> 本次迭代严格遵守前后端边界：**零修改** `components/`、`styles/` 与 `App.tsx`（`FRONTEND_FILES_TOUCHED=0`），所有极简 UI 瘦身完整留给产品负责人独立完成；产品收敛冻结与 Harness V3 方案详见 [docs/plans/iris-v1-convergence-and-harness.md](../plans/iris-v1-convergence-and-harness.md)。

---

## 1. 纯后端七大核心升级（已实现 & 已验证）

| 支柱 | 落地模块 | 核心能力与算法 | 验证状态 |
| --- | --- | --- | --- |
| **1. 4-Tier Prompt Cache 编译（154.4× 加速）** | `services/promptCacheCompiler.ts`<br>`services/browserAgentKernel.ts` | Tier 0（全局系统提示词 + 规范排序冻结工具）+ Tier 1（项目简报 + 不可变规范 + 已确认记忆）字节级稳定前缀；动态 `currentTask` / `hostContext` / `memoryNudge` 沉入用户尾消息（Tier 3）；O(1) 引用快路径 + Radix 前缀追踪；默认卸载 `iris_cut_*` 注册（保留 `includeLegacyCutTools` 兼容） | **已验证**（Vitest + 2000 轮实测） |
| **2. 单画布 100-Agent 高并发 TS 引擎（115.5× 时延压降）** | `services/canvasConcurrencyEngine.ts` | O(1) `lastModifiedRevByKey` 冲突索引可交换 OCC 自动变基（300→0 重试）；零分配可续探螺旋游标 `SpatialHashGrid` + `queryRect`/`queryNearby` O(cells) 视口查询（永不移动用户固定节点，0 重叠）；增量脏节点追踪 + 微批组提交（100→1 Flush）；4 车道 DRR 公平调度 + Singleflight 合并；`AtomicSpendLedger` 原子预算闸门 | **已验证**（Vitest + 500 节点×100 Agent 压测） |
| **3. 10× 以上无损内存压降引擎（实测 33.81×）** | `services/memoryOptimizer.ts` | `StructuralDeltaHistory` 差分历史与命名快照（替代全量 `structuredClone`）；`ByteBudgetMediaCache` 严控热字节预算 + 冷存储无损复水 + 自动 `revokeObjectURL`（消灭 2.67× UTF-16 base64 膨胀）；`TypedArrayBufferPool`；`FlyweightStringInterner`；`MessagePayloadCompactor` 跨 100 Agent 多模态消息去重 | **已验证**（Vitest + 100% 无损校验） |
| **4. Agent Harness V3（PTC + 4 状态长任务 + 自主升级）** | `services/programmaticToolEngine.ts` | 四层能力目录（`atomic → composite → skill(含 evals/) → app`）+ 按需 Tool Search + Tool Use Examples；Programmatic Tool Calling（100 项素材批处理压缩为 1 次 LLM 调用）；4 状态零轮询事件驱动长任务生命周期与失败切片精准重跑（10 镜头败 3 仅重跑 3）；渐进自主升级策略（L0→L1 确定性修复→L2 切换替代工具→L3 仅硬边界上报用户） | **已验证**（Vitest 16/16 PASS） |
| **5. 极简媒体兼容 / 压图 / 白模参考 + 圈画澄清** | `services/mediaCompatibilityEngine.ts`<br>`services/canvasAnnotationRouter.ts` | 10-bit 4:2:2 / ProRes / 奇数尺寸 → 8-bit 4:2:0 H.264 安全 FFmpeg argv 规划（含区间裁切）、RAW/超大 JPEG 缩放压图、`video.depth_white_model` 白模参考契约与本地粘土代理、画布手绘笔触命中与空白多选澄清卡 | **已验证**（Vitest + Hark Trace） |
| **6. 双分区资产保险库 + 三层记忆血缘 + 外部 Agent 回流** | `services/agentAssetVault.ts`<br>`services/lineageMemory.ts`<br>`agent/agent-inbox-watcher.js`<br>`agent/index.js` | `personal` / `agent` 双分区 SHA-256 去重与派生链；区分 History / Provenance / Memory 导出；`.iris/agent-inbox/` 外部 Agent（Codex / Muse / Antigravity）投递目录自动扫描回流与 `/assets/push`、`/assets/list`、`/assets/scan-inbox` 认证接口 | **已验证**（Vitest + 真实落盘测试） |
| **7. BYOK 脚本化中转站（`iris.adapter/1`）+ 扩展 Native Messaging 桥** | `services/scriptableModelAdapter.ts`<br>`services/companionExtensionClient.ts`<br>`extension/background/companion-bridge.js`<br>`agent/companion-native-host.js` | 用户/Agent 编写中转站脚本 + Iris 统一能力契约、`secretRef` 凭据隔离与免扣费 Dry-Run；经 `externally_connectable` → `connectNative` 4 字节小端 stdio 通道绕过 Chrome 142+ Local Network Access（无需重型 EXE） | **已验证**（Vitest；Chrome Native Host 注册表真机安装为 `NOT_RUN locally`） |

---

## 2. 核心性能、并发与内存实测数据（已验证）

执行脚本：`node eval/concurrency-and-hark-trace.mjs`（esbuild 编译真实 TS 模块现场执行）。

| 维度 | 基线（优化前） | Iris V2/V3 后端 | 实测提升 | 正确性验证 |
| --- | --- | --- | --- | --- |
| **Prompt Cache 编译（100 Agent × 20 轮 = 2000 次）** | `231.79 ms`（300 种互异前缀，缓存近 0%） | `1.50 ms`（平均 `1.36 µs`/次，**1** 份共享前缀） | **154.4× 加速** | 本地命中率 **99.95%**；可缓存前缀占比 **99.64%**（`13,172 B`） |
| **重型 500 节点画布 × 100 并发 Agent 系统编排时延** | `284.28 ms`（全图扫描 + 300 次冲突重试 + 全图深拷贝） | `2.46 ms`（平均 `24.6 µs`/Agent） | **115.5× 时延压降** | 冲突重试 **300→0**、**0 空间重叠**、视口查询 100% 精确匹配、增量脏节点 `100` |
| **系统内存占用（历史 + 40 媒体 + 100 Agent 多模态消息）** | `72.80 MB`（历史 2.80 + 媒体 53.33 + 消息 16.67） | `2.15 MB`（差分历史 0.07 + 2.00 热预算 + 0.08 去重） | **33.81× 压降（省 97.04%）** | 100% 无损复水与回滚校验通过；快照速度 **41.9×** 加速；缓冲池复用 58/2 |
| **真实双视频异构帧率剪辑对比（`Burnice.MP4` 30fps + `Astra.mp4` 100fps）** | Hark Pro 云端沙箱实测 **`61.1 s`** | Iris 本机 Companion FFmpeg 实测 **`0.897 s`（897 ms）** | **68.1× 更快 · $0** | 输出可播放 1280×720 30fps `yuv420p` 叠化短片（`619 KB`） |

> **诚实边界披露（Fairness Disclosure）**：本地编排、Prompt Cache、内存与 FFmpeg 数据均为本机真实实测值；云端 BYOK 模型实际网络 RTT 与推理耗时由上游模型服务商决定，不包含在本地编排时延内。

---

## 3. 竞品真实全功能 100+ 交互与真实任务录屏实测（已验证）

### 3.1 TapNow Creative OS (`v2.33.2`) — **136 / 137 条真实交互 + 4.33 MB 高清录屏**

- 覆盖全部已登录功能面：主页、个人/团队空间切换、用户菜单、全局搜索、资产抽屉、Apps & 模板商店（8 分类筛选 + 搜索 + `白模视频预演` / `声音控制表演` 技能详情）、含素材 `# Creative OS 新手教程` 多画布切换、`我的偏好`（模型偏好 / 从生成里学 / 手动-智能-自动 / 画布说明）、`画布设置` 与快捷键、`节点搜索`、`小地图`、`所有评论`、画布右键菜单、Agent 总台与草稿。
- 清洗产出：`eval/datasets/iris-agent-commercial-v1/competitor_tapnow_100plus_clean.jsonl`（**136** 条，p50 `293 ms` / p95 `1564 ms`，零 PII）。
- 完整 6 大架构支柱与 3 大实测硬伤已归档至 [docs/plans/iris-v1-convergence-and-harness.md](../plans/iris-v1-convergence-and-harness.md) 与 [docs/design/references.md](../design/references.md)。

### 3.2 Hark Pro (`https://hark.com`) — **152 / 152 条真实交互 + 6 个真实端到端任务 + 199 帧高清录屏**

经用户授权的 Firefox W3C WebDriver BiDi（`ws://127.0.0.1:9223/session`）无损复用 3 个已登录容器账号（零关闭/零删除用户标签页与历史数据），实际完成 **6 个端到端真实任务** 并覆盖全部 9 个设置子页、搜索、主页侧栏、代码展开与项目切换：

| 真实任务 | 账号 / 模式 | 实测耗时 | 真实产出与观察 |
| --- | --- | --- | --- |
| **Task 1 · 项目分镜 + 10-bit 转码方案** | 账号 #1 · 项目 | `38.2 s` | 自动建项目 `Iris 产品发布短片分镜`，输出 3 镜头节奏分镜表与偶数缩放 FFmpeg 命令卡（`+747` 字） |
| **Task 2 · 同项目多轮追问转向** | 账号 #1 · 同项目 | `22.7 s` | 无损承接上下文，输出可直接运行的 Python 魔数/0 字节/SHA-256 去重质检代码（`+846` 字） |
| **Task 3 · 真实 PNG 上传 + 多模态视觉分析** | 账号 #2 · 聊天 | `17.3 s` | 经 BiDi `input.setFiles` 上传合成棚拍图，精准识别藏青背景/橙色窗块/人物领带细节并给 2 条暖米白社论修图方案 |
| **Task 4 · V1 体验验收 5 要点** | 账号 #3 · 聊天 | `15.2 s` | 全部 3 个独立容器账号均验证可用并产出精炼 5 条首发验收标准 |
| **Task 5 · 真实人物图处理（用户授权素材 `Astra.png` 640×1632）** | 账号 #1 · 项目 | **`123.6 s`** | 云端 Python 沙箱真实产出 `astra_16x9_graded.jpg`（1280×720, Q95, 210 KB，保留头角与眼部黄金位、暖调胶片颗粒暗角）+ `astra_qa_compare.png` 三联质检图（面部 2× 拉普拉斯锐度 `80 → 174`） |
| **Task 6 · 真实异构双视频剪辑（`Burnice.MP4` 30fps + `Astra.mp4` 100fps）** | 账号 #2 · 项目 | **`61.1 s`** | 云端 FFmpeg 沙箱自动处理 30fps/100fps 异构帧率与不同宽高比，交付可播放 `4.0 s` 1280×720 30fps `yuv420p` 叠化成片 + 2×2 带时间戳质检联系表（第 3 格精准捕获叠化中点） |

- 清洗产出：`eval/datasets/iris-agent-commercial-v1/competitor_hark_100plus_clean.jsonl`（**152** 条，0 失败，p50 `267 ms` / p95 `1683 ms`，零 PII）。

### 3.3 Iris 生产包 Playwright 录屏与前端 UX 债务实证（已验证）

- `npm run build` 生产包实测 `consoleErrorCount = 0`、`pageErrorCount = 0`，零 Key 本地抠图 + 三底质检 **91–96 ms · $0** 落盘 5 个可编辑节点；
- 实证支撑前端瘦身：单图节点选中态按钮达 **91 个**且巨型毛玻璃 Prompt 框遮挡下方节点；旧 Agent 页堆叠 **9 个 Tab** 与厚重仪表盘卡片（正待前端按 TapNow 极简风格收口）。

---

## 4. 商业级 Agent 操作数据集（`iris-agent-commercial-v1`，合计 759 条）

位于 `eval/datasets/iris-agent-commercial-v1/`（经 6 道大厂商业清洗门禁：PII/密钥/路径清除 → SHA-256 去重 → 真实后端断言验真 → 安全硬闸 46/46 复核 → L1–L4 分层 → 80/10/10 划分）：

- Iris 500 画像清洗集：**`471` 条**（`train.jsonl` 386 / `val.jsonl` 43 / `test.jsonl` 42）+ `traces_100_verified.jsonl`（100 条）；
- 竞品真实操作清洗集：**`136` 条 TapNow** + **`152` 条 Hark Pro** + `competitor_benchmark_matrix.json`。
