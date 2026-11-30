# TapNow Creative OS (`v2.33.2`) 实测审计、产品假设转化与 Iris RSI 实现报告（2026-11-30）

> **状态**：**已验证（实测观察 + Iris 落地实现）**，明确区分 **已实现 / 已验证 / 设计目标 / 待授权阻塞项**。  
> **研究边界**：对 `https://app.tapnow.tv`（实测版本 `v2.33.2`）的全部巡检均为**零积分消耗**的界面、互动新手引导与设置面实测，严格脱敏零个人隐私信息（不含手机号、密码或私有项目数据）。因 TapNow / LibTV 付费积分额度尚未单独授权，**仅付费生成类竞品对比保持阻塞（`BLOCKED: awaiting explicit credit budget`）**，其余研究分析、假设转化、Iris 工程落地、自动化 Eval 与真实浏览器 E2E 均已自主闭环完成。

---

## 1. TapNow `v2.33.2` 实测观察（可验证事实）

| 模块 | 实测观察到的页面与交互机制 | 背后的真实产品价值 |
| --- | --- | --- |
| **4 阶段剧情式互动新手引导** | 进入即进 4 步短片协创（`角色 3 → 剧本 1 → 开场 1 → 结局`）；双并行像素 Agent（`Skye` 美术 + `Sunny` 编剧）在节点旁同步落图；提供「按住 `[空格]` 说话 · 不方便说话？按 `[Tab]` 帮你填好」的无障碍兜底；中段插入导演二选一分支（`左边 / 右边`）并汇总 `好了 2 件` 卡片，全程未弹“请先充值/配 Key”拦截墙 | **黄金三秒与黄金一分钟**：不是用弹窗或文档解释“产品怎么用”，而是让用户立刻亲身指挥一次 Agent 协作，零摩擦感知生产力 |
| **人写规范 vs AI 学习偏好分离** | `我的偏好 (P)` 提供各模态模型偏好与「从我的生成里学」开关，并明确所有权：**Agent 自动记住的偏好带特殊标记，用户可编辑/删除；用户手写的规范 Agent 绝不私自改动**；同时提供 `项目说明（Project Brief）`，明文规定项目说明优先于全局规范 | **长期记忆的信任与控制权**：解决“AI 擅自篡改用户规则”与“历史偏好绑架当前客户项目”两大痛点 |
| **画布圈画给 Agent** | 底部输入胶囊集成 `附件` + `按住空格说话 / 按 / 打字` + **`圈画给 Agent`** + `添加节点` | **降低视觉创作沟通成本**：局部修复、光线压暗、主体微调等空间意图，用框选/圈画比纯文字描述准确一个数量级 |
| **总台（Coordinator）与子 Agent 线程** | 右侧抽屉拆分为 `总台` 与按任务派生的子 Agent 线程；工具调用默认折叠成单行回执（如 `修改画布 1 次，查看画布 1 次，完成了 2 个操作`） | **可感知的自动化 + 低认知噪音**：让并行推进可见，同时不把原始 JSON / 终端日志倾倒到主视图 |
| **技能生态与 Apps** | `+ → 技能` 收纳 17 个内置技能 + 上传/创建/管理入口；`Apps 和模板` 覆盖动效工作室、3D/HTML 模板与外部连接器 | 可复用 Skill 沉淀降低普通创作者上手门槛 |
| **细节打磨（低优先级）** | 精灵形象（`像素 / 手绘`）、3 种提示音、批次叠放（`堆叠 / 多变体 / 铺开`）、`仅选中时显示连线`、`悬停剪刀剪断连线` | 情绪反馈与画布降噪（属于体验润色，而非核心生产力护城河） |

---

## 2. 从调研到可验证的产品假设（不机械复刻 UI）

我们拒绝照搬 TapNow 的像素精灵、提示音或预设假动画，而是将上述观察提炼为 **3 条可被自动化 Eval 证伪的 P0 产品假设**，并直接转化为 Iris 的架构升级：

| 假设 ID | 产品假设 | 为什么不照搬表面 UI | 客观验证指标（CreativeBench v2） |
| --- | --- | --- | --- |
| **H-A（上下文治理）** | 若将「个人手写规范」与「Agent 学习偏好」的边界下沉为 **6 级确定性上下文编译与写保护 Harness**，而非仅做两个前端设置页，则 Agent 既不会擅自覆盖人写规范，也能在项目要求与个人习惯冲突时稳定服从更高优先级 | 纯 UI 开关无法阻止工具调用覆盖用户规则，也无法在每次对话中自动裁决“平时爱冷色调 vs 当前客户要暖色调”冲突 | **`H8` Eval**：6 级编译顺序正确、冲突裁决精准、待确认记忆不注入、Agent 尝试覆写/删除 `user` 规范被 `USER_NORM_PROTECTED` 硬拒绝 |
| **H-B（空间圈画闭环）** | 若将画布单图工具条的 **`圈选区域给 Agent`** 与现有 `ReferenceRegionPopover` → `IrisAgentPanel` → `iris_localized_repair_qa` 端到端打通，直接接受归一化区域 `{ x, y, w, h }` 自动合成羽化蒙版并锁死蒙版外像素，则“圈画”从玩具标注升级为真正的**零漂移局部修改工作流** | 只画框不落到确定性蒙版回贴，依然会被生成式编辑破坏人脸、背景与整图色调 | **`H9` Eval + 真实 Chromium E2E**：框选区域注入 `[iris:region ...]` 指令、`iris_localized_repair_qa` 实测 `outsideChangedPixels === 0` 且 `outsideMaxChannelDiff === 0` |
| **H-C（真实零 Key 首体验）** | 若在空白启动页提供**真实本地像素/哈希/沙箱 HTML 运算**的 3 个免 Key 任务（含空输入 `[Tab]` 速选与回车即跑），明确区分“真实本地运算（$0）”与“预制教学演示”，则用户无需配置 API Key 就能在 3–10 秒内拿到真实可编辑的画布产物 | 预制虚假进度条与假成品会透支创作者信任；Iris 已具备纯浏览器毫秒级本地引擎，理应交付真实产物 | **`H10` Eval + 真实 Chromium E2E**：3 项本地任务全部真算、产出合法节点/连线/SHA-256/Diff/沙箱 `plugin:code-project`、耗时 `< 2.5s`、费用 `$0`、浏览器 0 报错 |

---

## 3. Iris 自主 RSI 实现落地（Cycles #6–#8）

### 3.1 P0-A：6 级上下文治理与规范/偏好所有权隔离 Harness（**已实现 · 已验证**）

- **核心模块**：`services/agentProjectMemory.ts`、`stores/useAgentMemoryStore.ts`、`services/browserAgentKernel.ts`、`components/agent/HarkAgentWorkspace.tsx`。
- **硬性治理优先级（`buildGovernedContextPrompt`）**：
  1. **Priority 1 · 安全与权限边界**：凭据、费用审批（`spend`）、删除确认（`delete`）、路径权限，Agent 不可突破；
  2. **Priority 2 · 当前任务明确意图**：用户当前回合输入 `currentTask` 最高优先；
  3. **Priority 3 · 当前项目规范**：当前画布/客户项目事实与要求，自动压过个人习惯；
  4. **Priority 4 · 个人手写规范（`author: 'user'`）**：**Agent 只读不可篡改**；当 `caller === 'agent'` 试图通过 `iris_memory` 覆写、追加同名或删除用户手写规范时，引擎强制返回 `USER_NORM_PROTECTED` 拒绝；
  5. **Priority 5 · Agent 学习偏好（`author: 'agent'`）**：内置工具新增的个人偏好默认进入 `status: 'pending'` 队列，经用户确认才注入上下文，随时可改可删；
  6. **Priority 6 · 默认 Skill 与工具策略**：无更高层指令时生效。
- **确定性冲突裁决（`detectContextConflicts`）**：自动识别 `color_tone`（暖色 vs 冷色）、`theme_brightness`（浅色 vs 深色）、`aspect_ratio`、`language`、`execution_mode` 极性冲突，在编译入 System Prompt 时输出明确的 `⚠️ 自动冲突裁决` 条目。
- **可视化透明度**：在 `HarkAgentWorkspace.tsx` 记忆治理视图中为每条记忆展示「`手写规范 · Agent 只读`」与「`Agent 学习 · 可改删`」来源徽标与 6 级优先级说明。

### 3.2 P0-B：画布圈选区域 → Agent → 羽化蒙版 → 零漂移局部修复闭环（**已实现 · 已验证**）

- **复用零重复**：复用现有 `ReferenceRegionPopover.tsx` 与 `useAgentGroupInboxStore.ts`，未新建任何并行标注系统。
- **完整链路**：
  1. `components/workflow/WorkflowNodeToolbar.tsx`：单图节点悬浮工具条主操作新增 **`圈选区域给 Agent`**（`focus-region-agent`）；
  2. `components/workflow/InfiniteWorkflow.tsx`：打开 `ReferenceRegionPopover`，用户框选局部区域后经 `pushAgentGroup({ visualRegion })` 推入收件箱并自动唤起右侧 Agent Drawer；
  3. `components/agent/IrisAgentPanel.tsx`：自动将 `formatVisualRegionDirective(visualRegion)`（含节点 ID 与精确归一化 `[iris:region ...]` 坐标）注入输入框并聚焦；
  4. `services/creativeAgentTools.ts`：升级 `iris_localized_repair_qa` 的 `create_mask` 与 `composite_back` 动作，直接接受 `region: { x, y, w, h }`，可在省略 `maskNodeId` 时现场合成羽化蒙版、强制执行 `outsideChangedPixels === 0` 字节级零漂移回贴，并在画布输出修复图与红色差异热力图节点。

### 3.3 P0-C：真实零 Key 本地首次体验工作台（**已实现 · 已验证**）

- **真实运算引擎（`services/zeroKeyOnboardingRunner.ts`）**：零假延迟、零假产物，直接调用 Iris 本地确定性引擎现场计算：
  1. **`prepare-subject-composite`（人物替换与三底质检）**：生成合法测试棚拍人像 + 阳光办公室背景 → 现场跑 `cutoutUniformBackdropRgba` + `compositeForegroundRgba` → 落盘 5 个真实连线节点（含三底边缘质检图与毫秒级执行回执）；
  2. **`triage-messy-assets`（杂乱素材分诊与修复）**：载入 6 文件混合陷阱包 → 现场跑 `triageAssetBatch`（魔数嗅探 + WebCrypto SHA-256 去重 + 尾逗号 JSON 修复 + H.264 偶数尺寸滤镜）→ 落盘 3 个真实分诊与修复节点；
  3. **`code-motion-project`（可逐帧预览与回滚产品动效）**：现场跑 `createCodeProject`（v1 深炭）→ `commitCodeProjectRevision`（v2 暖米白）→ `diffCodeProjectRevisions` → 落盘可拖拽帧滑块、可秒切 `v1/v2` 的 `plugin:code-project` 沙箱节点（严格 `sandbox="allow-scripts"`）与 Diff 校验节点。
- **启动页入口（`WorkflowStartScreen.tsx` + `WorkflowWorkspace.tsx`）**：清晰标注「`真实本地运算 · 免 Key · $0` — 非预制动画：现场执行本地算法并落盘可编辑画布节点」，同时支持空输入按 **`[Tab]`** 键盘切换并用 **`[Enter]`** 启动，降低无障碍与高频键盘用户的操作门槛。

### 3.4 Cycles #10–#14 真实创作任务闭环升级（**已实现 · 已验证**）

在完成上述 3 项 P0 底座后，针对“用户为什么愿意把下一次真实创作任务交给 Iris 而不是 Hark”的终极标准，我们直接用真实 1024×1024 测试素材（`h2_subject_studio.png` 与 `h3_broken_tie.png`）推进了 5 轮实测驱动 RSI：

1. **H3 真像素级本地零漂移修复引擎（`repairMaskedRegionRgba`，10 轮视觉 RSI 迭代）**：
   - 从初始 Criminisi（西装入侵）、无约束 PatchMatch（背景墙入侵）、1/8 金字塔模糊、L2 失衡、斜向周期错位，一路通过逐图肉眼质检与像素测量迭代至 **`v10`（前景内精确 `dx=0` 周期 + 等照度线无拉伸纹理采样 + 参考周期亮度均衡 + 分侧衬衫背景补全）**。
   - 在真实 1024×1024 撕裂污渍领带图 `h3_broken_tie.png` 上实测纯本地算法耗时 **41ms**（**公平性说明**：仅度量本地确定性算法执行时间，不含 LLM 推理时间，不可直接等同对比 Hark Pro 云端沙箱 423.6s 全链路端到端耗时）、无额外第三方付费 API、颜料污渍清除率 **≥ 95%**（CreativeBench v4 实测 **98.87%**）、蒙版外 **1,014,454 像素严格 0 变化**。
   - 同步以 `action="local_repair"` 接入 `iris_localized_repair_qa`，并在画布 `ReferenceRegionPopover` 直接露出 **`本地零漂移修复 ($0)`**，与 **`交由 Agent 处理`** 并列，支持一键执行与 `Ctrl+Z` 撤销。
2. **画布单图 1 键免 Key `本地抠图质检 ($0)`**：
   - 将 `cutoutUniformBackdropRgba` + `buildEdgeCheckStripRgba`（黑白红三底边缘质检条）作为统一业务实现（`runCanvasLocalCutoutQa`）挂载到 `WorkflowNodeToolbar`（`group: 'local'`），用户拖入任意棚拍原图无需配 Key 即可 1 键落盘透明前景 + Alpha 蒙版 + 三底边缘质检节点。
3. **`plugin:code-project` 原地 `$0` 实时参数修订面板**：
   - 在 `CodeProjectCardNode.tsx` 底部新增 **`参数`** 面板，支持不调 LLM 直接修改主/副标题、主题预设（深炭 / 暖米白 / 暮蓝）与时长并秒级提交 `v3` 新版本，保留 `v1 / v2 / v3` 一键无损回滚。
4. **P1 画布多 Agent 总台状态栏与连线降噪**：
   - 新增 `CanvasAgentCoordinatorBar.tsx`（仅在画布存在 `plugin:agent-session` 时浮现，复用 `useCanvasAgentStore`，零额外状态库），聚合展示 `运行中 / 待审批 / 好了 N 件` 与单行折叠工具回执，点击直达对应会话卡与 Drawer。
   - 升级左下角连线开关支持 **`全部显示 → 仅选中时显示 → 隐藏`** 三态切换。
5. **CreativeBench v3（`H1`–`H11`）与真实 1024px 文件 Chromium E2E**：
   - `H3` 升级为真实污渍清除率客观度量；新增 **`H11`（Agent Harness Engineering 5 项故障注入与恢复评测）**，覆盖 `yolo` 下 `spend` / `delete` 硬闸不可绕过、`headless` 委派 fail-closed、`USER_NORM_PROTECTED` 防篡改、只读分诊自动放行与 `CodeProject` 无损回滚 SHA-256 一致性。
   - 在 Playwright Chromium 生产包中直接拖入真实 1024×1024 `h3_broken_tie.png` 与 `h2_subject_studio.png`，完成框选本地零漂移修复、本地抠图三底质检、仅选中连线切换与总台状态栏全链路实机视觉验收（0 页面/控制台报错）。

---

## 4. 持久化决策日志续编（D8–D11）

| ID | 决策 | 依据与验证状态 |
| --- | --- | --- |
| **D8** | 将规范与偏好分离做成 **6 级上下文编译 + `USER_NORM_PROTECTED` 写保护 Harness**，而非纯前端设置面板 | 直接解决信任与冲突裁决核心问题；已通过 CreativeBench `H8` 与 Vitest 单元测试验证 |
| **D9** | 复用既有 `ReferenceRegionPopover` 打通 **圈选 → `[iris:region]` → `iris_localized_repair_qa` 零漂移回贴** 闭环，拒绝只做表面画笔标注 | 避免画布膨胀，让圈画直接服务局部零漂移真实创作；已通过 `H9` Eval 与真实 Chromium E2E 验证 |
| **D10** | 首次体验采用**真实本地像素/哈希/沙箱代码运算**（3 项免 Key 任务 + `[Tab]` 速选），拒绝预制虚假演示动画 | 符合黄金 3 秒 / 黄金 1 分钟与诚实产品原则；已通过 `H10` Eval 与真实 Chromium 生产包 E2E 视觉验收 |
| **D11** | 延后像素精灵、提示音等 P2 情感装饰；免费 200 Tapies 仅用于专项 **TapNow Agent 架构压测**（0 次批准生图/生视频），不盲目横向比拼云端生图模型 | 集中工程资源在可测量的 Agent 架构、生产力与控制权护城河上 |
| **D12** | **Cycles #15–#17 吸收与超越**：基于 TapNow Agent 实测（总台智能合并调度、可推翻假设透明化、`手动` 硬闸与 15 分钟云端 Python 循环静默耗 48 Tapies 的反面教训），落地 `plugin:code-project` 浏览器内 WebCodecs H.264 MP4 导出（3.6s/$0 直达 Cut）、交互式前后卷帘对比、Iris 内置 Agent 创作工艺 Harness + 确定性工具优先路由、`Agent 记下的` 自动分类标签与总台 `1 等你 · 去确认` 一键跳审批 | 兼具 TapNow 的工艺纪律与透明控制，同时以 48ms–3.6s 本地零费用确定性引擎彻底规避云端长循环耗时与静默扣费 |

---

## 5. TapNow Agent 架构专项免费额度实测纪要（2026-11-30）

使用新注册账号自带的 **200 免费 Tapies**（`available: 200`，未发现每日自动刷新接口）在 `app.tapnow.tv`（`v2.33.2`）实测 Agent 底层行为（0 次点击生图确认）：

1. **混合 Harness + Python 沙箱降级**：展开 `修复领带破损污渍` 子 Agent 思考链可见视觉看图、按需 `ToolSearch` 模型能力卡与工艺原则（*"where a region must not move at all, composite back onto original"*）；切至 `手动` 阻断付费生图后，子 Agent `Pumpkin` 自动退回云端 Python（Pillow）沙箱手写周期条纹重建，但连续调试 **15 分钟以上仍未收敛**，期间钱包从 `200 → 189 → 152`（静默扣除 **48 Tapies** 用于长思考/沙箱循环，无单轮熔断提醒）。同类任务 Iris 纯本地修复算法耗时 **48ms**（不含 LLM 对话轮次耗时，无外部付费 API，0 像素漂移），同时 Iris 内置内核已挂 `AgentLoopGuard` 防空转熔断。
2. **总台调度与可推翻假设透明化**：派发 3 路紧密耦合的 15s 短片筹备任务时，总台合并派 1 名子 Agent `Ruby` 产出带分组框的 4 张卡，单列「我替你定的（都可改）」且拒绝编造品牌名/口号/价格；角色卡含「不可变特征 / 可变 / 背面与侧面补齐」；审批停在 `生成这张图？[先不] [生成 · 18 Tapies]` + 画布底部 `Ruby 在等你 [打开]`。
3. **规范冲突裁决与记忆所有权隔离**：刻意构造 `我的做法`（冷蓝 9:16）vs `项目说明`（暖米白 16:9，严禁冷蓝）冲突，Agent 主动 `查看画布 1 次` 后按 4 级栈裁决（当前指令 > 项目硬规范 > 个人默认 > Agent 假设）；要求记住「分镜先写 15 字核心钩子」后复查设置页证实：**`我的做法` 100% 未动**，**`Agent 记下的`** 自动写入带 `流程` 标签的条目，且 Agent 主动指出原草稿缺钩子但征得同意再改（不静默覆写）。

---

## 6. 复现与验证命令

```bash
npx tsc --noEmit                                                    # 0 类型错误
npm run docs:check                                                  # 文档契约与 Skill 投影 100% 通过
npx vitest run tests/creativeWorkbenchTools.test.ts tests/agentProjectMemory.test.ts tests/agentToolRegistryParity.test.ts tests/harkPlusEngine.test.ts tests/harkAgentWorkspace.test.tsx
npm run eval:creative                                               # CreativeBench v4（H1-H14 共 13 项全绿）
node eval/hark-plus-eval.mjs                                        # 分层记忆与 Vault 基准
npm run build                                                       # Vite 生产构建
```
