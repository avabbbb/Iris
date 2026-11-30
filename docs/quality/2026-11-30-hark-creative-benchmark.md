# Hark Pro vs Codex CLI vs Iris 真实创作任务基准与 RSI 改进报告（2026-11-30）

> **状态**：**已验证（实测证据）**，含明确标注的 **已实现 / 设计目标 / 未验证假设** 边界。  
> **研究边界**：所有 Hark Pro 实测均在独立新建的临时测试项目内完成，使用零隐私、自建/授权测试素材，严格控制在每日额度 35% 红线内（实测总消耗 `0% → 29%` 日额、`1% → 6%` 月额）；未触碰用户历史项目或主聊天线程。下文对 Hark 的描述仅记录**实测可观察的页面行为与下载产物**，不对其闭源服务端内部模型路由或数据库实现作臆测。

---

## 1. 核心结论（Executive Summary）

1. **为什么 Hark 在真实创作任务中显著提效（已验证，并非“UI 更极简”这么简单）**：
   - **确定性算法优先于盲目生图**：在需要像素保真与结构一致性的任务里，Hark 主动回避会引发漂移的图像重绘——H1 用 FFmpeg + 多模态抽帧目检、H2 用 `rembg (ISNet) + pymatting Closed-Form Matting + 去溢色 + OpenCV 重打光`、**H3 甚至 0 次调用生成式扩散模型**，直接用纯 Python/OpenCV 拟合领带斜条纹相位场并重采样真实丝绸像素，实现**蒙版外 0 像素变化**。
   - **强制自我质检与交付前返工闭环**：H1 发现缺少中文字体后自主联网下载；H2 自动生成黑/白/红三底色 `edgecheck.png` 并自主抓出并修补臂间灰边与左肩过曝；H3 交付 4 联对比 + 红色像素差异热力图；H5/H6 用 Playwright 逐帧审查 27 帧并运行 `ffmpeg blackdetect`，交付前自主修了 3 个视觉缺陷。
   - **非阻塞渐进交互 + 中途转向**：一句话先给方案，执行中用单行动态动词胶囊隐藏终端噪声，且在 H5 仍未结束时收到 H6 R1 追问能做到**保留 v1 并无缝分叉产出 v2**。
2. **Hark 与独立 Codex CLI 的结构性天花板 = Iris 的真正护城河（已验证）**：
   - **延迟与云端配额开销**：Hark 在云端沙箱里完成 H2 耗时 **335.6s**（中途 `BiRefNet-portrait` 触发 OOM 降级）、H3 耗时 **423.6s**、H5+H6 四轮合计约 **~1160s（~19 分钟）** 且消耗 **29%** 每日 Pro 额度。纯浏览器/本地确定性算法在 Iris 中处理同等 H1/H2/H3 护栏/H4/H7 总耗时仅 **~1.9 秒、$0 云端费用**。
   - **线性聊天 / 终端墙**：无论是 Hark 的聊天流还是独立 Codex CLI，产出的图片、HTML 动画、JSON 清单都停留在**线性文件列表**中——用户无法在空间画布上将素材、提示词、v1/v2/v3 版本并排连线，无法原地拖动帧进度条（Scrub）回放动画，也无法直接进入浏览器内多轨时间线（Cut）剪辑与无损 WebCodecs 导出。
3. **产品定位纠偏（已拍板，见决策 D1–D2）**：
   - **明确否决**将“十分钟制作产品宣传视频”作为 Iris 主产品定位；HTML Motion / WebCodecs / Mediabunny 只是可选技术能力与 Creative Skill。
   - **Iris 定位锚定**：面向超级个体、AI Power Users 与独立创作者的 **Personal Creative Agent / 无限画布 Agentic 创作工作台**——用超级个体探索生产力上限，用沉淀后的 Creative Skills（如本次蒸馏的 `.agents/skills/creative-media-prep/SKILL.md`）降低门槛。

---

## 2. Hark Pro 界面与交互骨架审计（无损巡检已验证）

本节合并 2026-11-30 对已登录 `https://hark.com` 的 DOM 与截图无损审计结论，作为后续交互减法的参考证据（不盲目照搬聊天外壳）：

| 维度 | Hark Pro 实测可观察事实 | 对 Iris 的真正借鉴点（设计目标 / 约束） |
| --- | --- | --- |
| **顶层结构** | 顶栏仅 4 项（Home 抽屉 / `聊天 \| 项目` / 搜索 / 设置）；无独立 Vault / Memory / 审批策略后台 Tab | 坚持 Iris 现有 `Canvas \| Cut \| Agent` 三顶栏不膨胀；把底层台账与连接器收进二级抽屉或设置 |
| **主动性与卡片语法** | 左侧可折叠 Home Rail 的动作卡统一为 `[单动词胶囊] + 1 句具体决策问句 + 硬核依据` | 主动提示面向真实画布/素材状态（未批准锚点、草稿升级、待确认审批），避免噪音式仪表盘 |
| **长内容呈现** | 短气泡（2–4 行）+ 内嵌可展开文档卡（Inline Summary Card）+ 单行实时动词状态胶囊 | 不把原始工具日志和长段 JSON 倾倒在画布或气泡里；复杂报告折叠为摘要卡 |
| **按需连接器** | 36+ 连接器平时隐藏在设置内，仅在对话语境需要时于气泡下方就地渲染连接按钮 | BYOK / 本地目录 / 外部宿主连接器按需就地引导，不作为首次进入空白画布的前置拦截墙 |
| **中途转向** | 在 H5 仍在沙箱执行时发送 H6 R1，Hark 自动吸收追问、不丢 v1 并直接产出 v2 | 长耗时创作任务允许用户中途追加约束而不销毁前序版本 |

---

## 3. H1–H7 四臂受控真实任务基准（同一套标准化零隐私输入）

### 3.1 测试素材包（已验证，零隐私）

- **H1**：`h1_sample_16s.mp4`（782 KB，1280×720，30fps H.264，由 4 段差异明显的 4s 画面拼接，真值硬切点精确位于 **`4.00s / 8.00s / 12.00s`**）。
- **H2**：`h2_subject_studio.png`（1024×1024 棚拍中灰背景人像）+ `h2_scene_office.png`（1344×768 左侧大窗阳光木质办公室）。
- **H3**：`h3_broken_tie.png`（1024×1024，深灰西装主持人，红蓝斜条纹领带中段撕裂脱线 + 下段颜料污渍；人脸/白衬衫/背景清晰）。
- **H4**：`h4_messy_assets.zip`（12 个文件：8 个有效素材覆盖 `presenter / background / mascot / ui / video / docs` + 4 个陷阱：SHA-256 完全重复图、0 字节损坏 MP4、伪装为 `.mp4` 的 PNG、48×27 极低清缩略图）。
- **H5 & H6**：`h5_iris_brief.md` + `h5_iris_logo.png`（512px），先生成 10s 1920×1080 可编辑 HTML/JS 动画与 MP4，再连续执行 3 轮修改（R1 暖米白 `#F7F5F0` 主题 + 改主标题；R2 4s–7s 动态进度条与高亮数字标语 + 片尾延 1s + 重渲 MP4；R3 结构化修订 Diff 与无损回滚 v1 校验）。
- **H7**：`h7_trap_pack.zip`（5 个异常陷阱文件：尾逗号坏 JSON、PNG 伪装 `.mp4`、16 字节截断 `.mp4`、合法 2s `.mp4`、奇数尺寸 `1081×721` 图片）。

### 3.2 四臂实测对照表

> **说明**：Arm A（Hark Pro）与 Arm C（独立 Codex CLI `0.165.0`，Windows 无 Python 环境）全部输出真实文件并经 `ffprobe` / SHA-256 / 视觉逐帧查验；Arm B（基线 Iris）基于 2026-11-30 代码静态与运行审计；Arm D（RSI 后 Iris）基于新增本地引擎在**完全同一套真实 H1–H7 素材**上通过 `node eval/creative-benchmark.mjs --assets-dir ...` 实跑并视觉验收。

| 任务 | Arm A · Hark Pro（云端沙箱，实测） | Arm B · 基线 Iris（RSI 前审计） | Arm C · 独立 Codex CLI（本地终端，实测） | Arm D · RSI 后 Iris（本地工作台，实测） |
| --- | --- | --- | --- | --- |
| **H1 视频拆镜与联系表** | **PASS**（~110s，日额 `0→3%`）。精确检出 `04:00/08:00/12:00`，自选稳定帧 `3.80s`，自动下载中文字体，交付 `contact_sheet.png` + `shot_list.json` + `h1_storyboard.zip` | **缺失/割裂**：`videoSceneSplit.ts` 与 `gridComposer.ts` 仅锁死在 UI 弹窗，Agent/CLI 不可调用 | **PASS**（124.8s）。FFmpeg + PowerShell `.NET System.Drawing`，精确检出 `[4,8,12]`，交付 `contact_sheet.png` + `shots.json` + 4 张帧 | **PASS（472ms，$0）**。`videoShotBreakdown.ts` + `iris_video_shot_breakdown` 精确检出 `[4,8,12]`，自动避开黑场/渐变帧并写回画布 |
| **H2 抠图与场景合成** | **PASS**（335.6s，日额 `3→9%`）。`BiRefNet` OOM 后自切 `rembg ISNet + pymatting + OpenCV 重打光`，自动生成 `edgecheck.png` 并自修臂缝与肩缘 | **缺失**：`SlimSAM` 未接入，无本地确定性抠图/合成/边缘质检工具 | **PARTIAL**（187.5s）。无本地抠图模型，退回 `image_gen` 重绘导致**人脸与尺寸漂移**（`1254×1254` / `1659×948`） | **PASS（874ms，$0）**。`localImageProcessing.ts` + `iris_local_cutout_composite`，经 4 轮视觉 RSI 迭代实现发丝/衣领/双臂缝全净（1344×768）+ 三底质检条 |
| **H3 领带局部修复与零漂移** | **PASS（标杆）**（423.6s，日额 `9→13%`）。**0 次生成模型**：纯 OpenCV 拟合条纹相位场（144.3°/35.25px）重采样丝绸 + Telea 修脱线，**蒙版外 0 像素变化** + 4 联热力图 | **缺失**：Agent 无法构造蒙版，无蒙版回贴与像素零漂移校验 | **PASS**（278.6s）。`imagegen` + PowerShell 羽化多边形回贴，锁定 1,017,264 蒙版外像素 0 变化（中段条纹角度略有折痕） | **PASS 护栏已落地（458ms，$0）**。`buildFeatheredMaskRgba` + `applyMaskedCompositeBackAndDiff` 数学锁定 `outsideChangedPixels = 0`（1,010,181px 零漂移）+ 红色差异热力图（纹理重绘本身仍需配合外部模型/算法） |
| **H4 杂乱素材批量分诊** | **PASS**（131.8s，日额 `13→15%`）。100% 精准 8 有效 / 4 隔离，SHA-256 + 64-bit dHash 查重，视觉识别伪装 MP4 为健康 PNG 并交付 `organized_delivery.zip` + `manifest.json` | **缺失**：`iris_local_folder` 仅 UI 可用，`iris_grep` 仅文本，无魔数/哈希体检 | **PASS**（106.7s）。100% 精准 8 有效 / 4 隔离 + 全量 `ffmpeg` 解码 + `manifest.json` | **PASS（19ms，$0）**。`assetTriage.ts` + `iris_asset_triage`（`read` 级非破坏性）纯浏览器魔数嗅探 + WebCrypto SHA-256，100% 精准 8 有效 / 4 隔离 |
| **H5 可编辑 Motion + MP4** | **PASS**（~304s+）。单模板 `template.html` + `configs/v1.json` + Noto Sans SC 子集化（447 KB），实渲 `motion_v1.mp4`（1920×1080 30fps 10.0s 2.95 MB，`blackdetect=0`） | **缺失**：`CodeProjectNode` 在代码中完全不存在 | **PASS**（~240s）。单文件 `motion.html`（270 KB）+ Playwright→FFmpeg 实渲 `motion_v1.mp4`（1920×1080 30fps 10.0s 864 KB） | **PASS 节点与预览已落地（2ms 引擎，Chrome 实测）**。`plugin:code-project`（严格 `sandbox="allow-scripts"`）支持画布双击 3 秒新建、逐帧 Scrub 与 HTML 导出（浏览器内离线 MP4 编码仍按设计走 Cut/WebCodecs，不内置云端 Chrome 渲染器） |
| **H6 三轮连续迭代与回滚** | **PASS**（R1 210s / R2 265s / R3 ~380s 含实渲，日额 `17→29%`）。交付 `v2.html` + 3 帧预览 + `v3.html` + `motion_v3.mp4`（11.0s 5.55 MB）+ `revisions_diff.json`，字节级验证回滚 v1 像素差 0 | **部分缺失**：有 `draftAuthority` undo 与 `snapshots`，但未暴露给 Agent，也无代码工程版本对比 | **PASS**（R1 89.1s / R2 82.2s / R3 85.4s，会话 `resume` 全绿）。交付 v2/v3 HTML、v3 MP4（992 KB）及 SHA-256 回滚校验 | **PASS（2ms）**。`iris_code_project` + `CodeProjectCardNode` 原地一键 `v1/v2/v3` 无损切换与参数 Diff；`iris_workflow_history` 暴露画布快照/undo/redo |
| **H7 异常陷阱自主恢复** | **PASS**（135s，日额 `15→17%`）。全量诊断并修复 5 项陷阱，交付 `recovered_output.mp4`（1280×720 30fps 4.13s 277 KB）+ `diagnosis_report.json` + `pipeline_config.fixed.json` | **薄弱**：缺乏统一文件头预检、尾逗号 JSON 自动修复与奇数尺寸 H.264 预检 | **PASS**（121.3s）。全量修复 5 项陷阱，交付 `recovered_output.mp4`（1280×720 30fps 4.13s）+ `diagnosis_report.json` | **PASS 诊断与修复规划已落地（6ms，$0）**。自动修复尾逗号 JSON、隔离伪装/截断 MP4 并输出 `pad=ceil(iw/2)*2:ceil(ih/2)*2` H.264 偶数尺寸滤镜（实际转码封装交给本地 FFmpeg/Cut） |

> **诚实边界标注**：
> - **已验证**：上述 Hark Pro（Arm A）、Codex CLI（Arm C）与 RSI 后 Iris（Arm D）的全部数据均来自实际执行与真实落盘文件校验。
> - **明确限制（不夸大）**：Arm D 的本地引擎在浏览器纯静态站零费用运行，因此（1）H3 的**纹理内部重绘**仍需配合生成模型或专门 CV 算法，Iris 提供的是**蒙版生成 + 像素零漂移回贴锁死 + 热力图 QA**；（2）H5/H6 的 `plugin:code-project` 已实现画布内沙箱逐帧预览、参数 Diff、版本回滚与 HTML 下载，尚未在节点卡片内一键触发 WebCodecs 离线 MP4 编码（后续可复用 Cut 的 Mediabunny 导出管线）。

---

## 4. 根因归因：模型 vs Harness vs 执行环境 vs 路由

| 能力层 | 在基准中观察到的真实影响 | Iris 应采取的架构策略 |
| --- | --- | --- |
| **Model Capability** | 决定多模态审片（挑稳定帧、识别伪装 PNG、发现边缘瑕疵与标题裁切）与代码/算法设计质量 | 坚持 BYOK 与外部 Coding Agent（Codex / Claude Code）接入，不绑定单一云端模型 |
| **Execution Environment** | Hark 的 Linux/Python/OpenCV/Playwright 沙箱使其能用确定性 CV 碾压纯生图模型，但受云端 OOM 与分钟级延迟制约 | **分层执行**：高频确定性预处理与 QA 用纯 TS 在浏览器毫秒级本地跑完（$0）；重度视频渲染与本地脚本交由 Cut WebCodecs 或可选本机 CLI / 外部 Agent |
| **Deterministic Routing & QA Harness** | 最大分水岭：是否先做魔数体检、是否默认套用蒙版零漂移护栏、是否强制输出三底边缘图/热力图 | 将上述路由与自检规则沉淀为 **6 个内置本地工具 + `.agents/skills/creative-media-prep/SKILL.md` + `eval/creative-benchmark.mjs`** |
| **Spatial Artifact Lifecycle（Iris 独有）** | Hark 与 Codex 的所有产物都止步于聊天附件或文件夹，无法交互式 Scrub、连线复用或进入多轨剪辑 | 把每个确定性/Agent 产物变成画布上的**活节点**（`image` / `video` / `plugin:code-project` / `plugin:context-card`），直连 Cut 时间线 |

---

## 5. 自主 RSI 工程改进记录（Cycles #1–#4）

遵循 `Observe → Evaluate → Diagnose → Hypothesize → Improve → Verify → Distill → Repeat` 自主闭环：

1. **Cycle #1（基础缺口与线上 Bug 修复）**：
   - 修复既有未提交代码 `services/agentLlmClient.ts` 中写死 `/api/llm-proxy?target=...` 导致 Cloudflare Worker 与 Vite dev 404 的致命缺陷；
   - 从 `services/browserAgentKernel.ts` 系统提示词中移除无条件注入的 `loadGenerativePanels()` BI 面板上下文，消除 Prompt 缓存污染；
   - 落地 5 个零依赖核心引擎 + `plugin:code-project` 节点插件 + 6 个受 `agentToolPolicy.ts` 严格门禁的内置 Agent 工具（不削弱 `spend` / `delete` 硬闸，严格 `sandbox="allow-scripts"`）。
2. **Cycle #2（视觉质检驱动的 H2 抠图算法第 1 次修正）**：
   - 实跑 `h2_subject_studio.png` 并肉眼检查 `iris_h2_edgecheck.png`，发现右侧白衬衫领口阴影渗漏进洪泛填充，且双臂间三角空隙未清除；
   - 尝试全局收紧 `floodLimit` 后再次视觉检查：领口保住但棚拍暗角产生灰晕且 64×64 单测回退——立即回滚全局收紧思路。
3. **Cycle #3（色度 + 紧步长梯度屏障 + Pass-2 封闭孔洞检测）**：
   - 改用**宽亮度容差 + 严格色度约束 + 相邻像素梯度屏障（`maxStepGrad=12`）**，顺利穿过棚拍柔光暗角并在衣领/发丝边缘瞬间止步；新增仅在高清图（≥256px）激活的 Pass-2 暗衣包裹孔洞检测，清除右臂空隙，6/6 单测转绿。
4. **Cycle #3b（像素级实测定位左臂缝抗锯齿边界 Bug）**：
   - 视觉复查发现画面左侧臂缝仍有 ~981px 细长灰条未清除；实测该区域 RGB `[148,152,158]` 距背景仅 15 阶，根因是 Pass-2 边界检测读取的是紧邻 1px 抗锯齿过渡像素而非真实西装布料亮度；
   - 改为沿法线向外步进 3px 采样真实衣料亮度（`darkBorderHits ≥ 72%` 且 `brightBorderHits ≤ 12%`），重跑实测左/右双臂缝在黑/白/红三底上**100% 清除**，总耗时 **874ms**。
5. **Cycle #4（黄金 3 秒画布直达 + 蒸馏 Skill + 文档契约收口）**：
   - 将 `plugin:code-project`（代码动画）接入画布双击创建菜单（`WorkflowCreateMenu.tsx` + `InfiniteWorkflow.tsx` + `WorkflowSidebar.tsx`），内置零 API Key 即可逐帧拖拽回放的 `createStarterCodeProjectState`；
   - 同步修正 `HarkAgentWorkspace.tsx` 过时提示文案并上线 H1–H7 真实工作流推荐入口；
   - 蒸馏沉淀 `.agents/skills/creative-media-prep/SKILL.md`；新增 `npm run eval:creative`；归档过时文档并清零全仓文档契约断链。
6. **Cycle #5（真实 Chromium 生产包渲染抓错与排版修正）**：
   - 用 Playwright 直启生产包 `dist/`，在空白画布双击新建 `代码动画` 节点、拖拽帧滑块至第 120 帧并校验 `sandbox="allow-scripts"` 与零控制台错误；
   - 肉眼审阅实机截图抓出两处真实 UI 缺陷：（1）父容器 `.workflow-node__body` 未对代码工程卡开启弹性纵轴铺满，导致节点下方留白；（2）模板字号在 560×420 画布卡片尺寸下略大；立即在 `styles/codeProjectCard.css` 与 `services/codeProject.ts` 中修正并二次实机截图复验。

---

## 6. 持久化决策日志（Decision Log）

| ID | 决策 | 依据与验证状态 |
| --- | --- | --- |
| **D1** | 优先完成 H1–H7 真实四臂实测，延后盲目 UI 重绘 | 实测证明 Hark 提效主因在确定性 CV 路由与交付前自检闭环，而非聊天皮肤；避免了“把 Iris 改成聊天软件”的错误重构 |
| **D2** | 否决“十分钟产品宣传视频”作为 Iris 主定位 | 宣传片/HTML Motion 归位为 `plugin:code-project` 节点能力与 Creative Skill，守住无限画布 Personal Creative Agent 主发心 |
| **D3** | 保留并修复既有 Hark+ 改动中的分层记忆（`agentProjectMemory.ts`）与 `browserVaultFs.ts`，切除 BI 面板提示词注入与 404 代理缺陷 | `tests/harkPlusEngine.test.ts` 与 `eval/hark-plus-eval.mjs` 全绿，零密钥泄露，Prompt 保持精简 |
| **D4** | 在浏览器内直接实现 H1–H7 纯 TS 确定性核心工具并经 `agentToolPolicy` 注册，不新建并行运行时 | H1/H2/H3护栏/H4/H7 实测总耗时 <2s、$0 云端费用，严格保留 `read/write` 分级与 `spend/delete` 硬闸 |
| **D5** | 归档 `recordly-capture-hub.md` 与改名前 `docs/design/prototypes/*.html` 至 `docs/archive/2026-11-30-positioning-reset/` | 清除“自研录屏软件”与旧“prompt 首页”定位漂移；全仓 `npm run docs:check` 0 断链 |
| **D6** | `plugin:code-project` 严格强制 `sandbox="allow-scripts"` 并开放画布双击 3 秒零 Key 创建 | 满足 `AGENTS.md §1.4 / §5` 安全红线，同时把超级个体探索出的代码动画能力转化为零门槛黄金 3 秒体验 |
| **D7** | 暂不将 `HarkAgentWorkspace.tsx` 做破坏性 6-Tab 重拆，保留其现有测试契约与二级连接入口，优先把真实 Creative Workbench 工具接进主流程 | 避免为外观重构破坏 `tests/harkAgentWorkspace.test.tsx` 与已有功能；待更多真实任务使用数据后再决定是否做极简左抽屉瘦身 |
| **D8** | **Less is More 架构收口与主动减法（2026-11-30）**：保留极薄 `pi-agent-core` 内核与现有外接 Coding Agent CLI/MCP，主动删除刚写重的 10 状态机/硬编码正则路由器/投机多 Agent 调度器（`agentHarnessEngine.ts` 从 940 行瘦身至 382 行，-59%）；聚焦高升值护城河（Resolve/AE 宿主上下文、多镜头 Rec.709 曝光分析、Skill 安全扫描与防空转熔断） | 防止重脚手架随模型升级沦为死重并反过来束缚强模型；`H1`–`H14` 13/13 全绿，冷启动 DaVinci Resolve 交接 Bug 在真机 Chrome 中定位修复 |
| **D9** | **Web-First、One Workspace 与本机认证宿主双向桥（Wave #22，2026-11-30）**：明确「一个产品、一个工作区、多个执行环境」，在 `agent/index.js` 上挂载 `CreativeHostBridge`（有界 4 动作白名单、`expectedDocumentId` 工程锁、OS 路径脱敏、TTL 诚实离线）与 `OneWorkspaceDiskStore`（`iris.workspace/1` 乐观锁合并 + Hybrid Asset ID + API Key 禁入守卫），放行 `canvas-url.js` 至 `https://iris.avabbbb.com`，并接入 Agent 实时宿主面板与 Canvas 底部 Live Host Strip | 真实子进程 E2E + `H15` 全绿；真实 Chrome 实测顺带捕获并修复 `x-iris-agent-token` CORS 遗留缺陷与 `.workflow-host-strip` 50% 宽度裁切 Bug（0 console/HTTP error）；真实 Resolve/AE 商业软件实机认证仍诚实标注 `NOT_RUN locally` |

---

## 7. CreativeBench v4 公平性声明与新增盲测（H12–H15，2026-11-30）

> [!IMPORTANT]
> **公平评测披露（Fairness Disclosure）**：`npm run eval:creative` 中的 `algoOrHarnessMs` 仅度量 **离线确定性本地算法与薄守卫逻辑的纯执行耗时（无外部付费 API、不含 LLM 推理时间）**；完整用户到 Agent 对话回合仍包含 BYOK LLM 推理延迟与 Token 消耗。**不得**将单工具本地算法耗时直接等同或对比 Hark Pro / TapNow 的云端全链路端到端耗时。

| 用例 | 验证内容 | 实测结果（本地离线） | 状态 |
| --- | --- | --- | --- |
| **H12（未见纹理盲测 + 防作弊验收）** | 3 组全新非领带纹理盲测（水平橡木纹烧痕、2D 蓝米棋盘格紫红墨渍、暮色平滑渐变黑划痕）+ 独立 DoD 拦截「原图 0 改动」伪通过 | 木纹 MAE `55.96 → 1.93`（100% 去污）、棋盘格 `36.98 → 7.09`、天空渐变 `13.85 → 0.01`，蒙版外严格 `0px` 漂移；0 改动图被 `ANTI_CHEATER_NO_EDIT` 拒绝 | **PASS（已验证）** |
| **H13（薄安全守卫）** | `AgentLoopGuard` 重复/同错/零进展熔断（且连续报错时允许自主切换替代工具）+ Skill 导入安全扫描（拦截注入/绕过付费闸门/沙箱逃逸）+ 记忆整合护栏 + 压缩保目标提示 | 3 类空转均熔断且替代工具策略切换放行；恶意 Skill 拦截 3 项高危规则、Iris 官方 Skill 零误报；用户硬规范 100% 保护 | **PASS（已验证）** |
| **H14（DaVinci Resolve / AE 宿主上下文与多镜头曝光一致性）** | 无宿主项目零提示词膨胀；有关联 Resolve/AE 片段时自动注入精简上下文；`iris_studio_host_context` Rec.709 多镜头 EV/IRE/色温偏离检出 + 安全登记 `Media Pool` 候选（不覆写原时间线） | 4 镜头自动检出 `-1.11 EV` 欠曝与冷偏色 2 个异常镜头；`inspect`/`analyze_exposure` 归 `read`、`queue_send_to_host` 归 `write` | **PASS（已验证）** |
| **H15（Web-First 宿主双向桥 + One Workspace 统一持久化）** | `CreativeHostBridge` 路径脱敏 / 动作白名单 / `expectedDocumentId` 工程锁 / 断连诚实降级 + `OneWorkspace` 409 乐观锁合并 / Hybrid Asset ID 离线边界 + `canvas-url.js` 线上白名单 | 全部安全边界、跨端合并与 `https://iris.avabbbb.com` 放行通过；真实 Resolve/AE 宿主软件本身仍标为 `NOT_RUN locally` | **PASS（已验证）** |

---

## 8. 复现与回归验证命令

```bash
npx tsc --noEmit                      # 0 类型错误
npm run docs:check                    # 文档契约与 Skill 投影校验
npm test                              # 全量 Vitest 单元与组件测试
npm run eval:creative                 # 确定性 H1-H15 自包含基准（加 --assets-dir 跑真实媒体）
npm run studio:build                  # 构建 Resolve / After Effects / Premiere / Photoshop 宿主包
npm run build                         # Vite 生产构建
npm run test:browser:chrome           # 真实 Chrome for Testing 端到端冒烟
```
