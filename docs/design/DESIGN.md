# DESIGN.md · Iris

> 状态：**Current truth**（2026-11-24 按代码重写）。本文是 Iris **唯一**的视觉与动效设计文档：颜色、字体、间距、圆角、层级与玻璃、组件、奶蛙、Canvas / Cut / Agent 布局、动效与弹性布局。交互与行为（状态、流程、出口、谁能做什么）见 [01 交互设计](01-interaction.md)，本文给数值，01 引用数值。
> 来源：数值全部取自当前代码——`styles/index.css`（主题 token）、`styles/motion.css` + `components/studio/motionTokens.ts`（动效）、`styles/glass.css` / `skillHub.css` / `studioHub.css` / `ambientGlass.css`（玻璃与磨砂）、`styles/workflow.css` / `adaptive.css` / `fluid.css`（画布与布局）、`styles/cut.css` / `irisStoryboard.css`（Cut）、`styles/naiwaThinking.css` / `naiwa.css` / `naiwaPresence.css` + `components/brand/`（奶蛙）。标 **待收敛** 的是代码里仍存在、但不再新增的写法；改 token 时同步改本文。
> 主题（2026-12-01 用户决定）：**Iris 只有暗色**——像 TapNow 一样纯黑 / 暗色，**没有浅色主题、不跟随系统、没有主题开关**。设计语言是 **Craft**（2026-12-03，§17：同心圆角、三层材质、4pt 节奏、有目的的动效；取代 ZZZ 细节词汇）。此前的浅色 Apple glass 主题已删除（玻璃规则保留，按暗色执行，§9.2）。
> 方向：2026-11-24 起产品转为 **Canvas-first**（人与 Agent 共同创作的无限画布）。§0–§16 描述**当前代码**；Agent 进入画布的对象、交互与 Workbench 见文末「Canvas-first Agent（规划中）」，均为设计目标。
> 历史：2026-11-13 版本里的“多 Agent 光标 / 子 Agent 色”“Iris 对话首页 display 字号”属于已归档的 Personal Agent 方案（[archive/2026-11-24-agentos-alignment](../archive/2026-11-24-agentos-alignment/)），代码里没有实现，已从本文移除；需要时见 Git 历史。

## 0. 视觉重心（2026-11-24）

Iris 的界面首先服务于**看懂素材、审查 Agent 的改动、比较版本、决定是否应用**。用户在哪里创作，Agent 就在哪里工作：Canvas 是默认工作区（空间），Agent 视图是同一会话的执行视图，Cut 是时间视图。**当前代码**里 Agent 对话在 Canvas 右侧 Drawer、Agent 页是连接 / Runtime 状态页；画布内 Agent 节点、Turn Card、Workbench 是规划中的方向（见文末「Canvas-first Agent（规划中）」）。不要按旧设计里的独立 Iris Personal Agent tab 实现 UI。

- **Spatial Context**：Context Card 只来自用户明确 Commit 的结论；对话轮次可以作为 Turn Card **投影**到画布（只存布局、用户控制折叠，规划中），但不倾倒原始消息气泡。来源绑定默认隐藏，选中 / 悬停才高亮；Workflow 执行连线保持原意。
- **卡片即内容**（规划中，见文末 D）：画布卡片默认不显示徽标、模型名、时间戳、版本、来源列表、按钮行，选中 / 悬停才出现。
- **审片与提案**（目标）：用户看得见原版/候选、变更范围、Diff、费用和批准/拒绝；失败有定位、查询或恢复动作。工具日志按需展开，不抢素材画面的空间。
- **按任务出现的 UI**（目标）：镜头并排、帧段定位、字幕波形、审核卡只在需要时出现，结束后收拢为产物与回执；不加第四个导航入口。
- **视觉约束**：沿用本文 `--isl-*`；只有暗色（近黑底、炭黑层、薄荷青强调、§17 Craft）；现有 `motion` 与弹性布局。素材优先、高信息密度、避免装饰性图、重复标题和泛化营销文案。
- **状态透明**：明确区分 Done / Failed / Pending / Unknown，以及已实现/设计目标，不用动画制造假的进行中或成功。

§1–§16 定义视觉 token、数字、响应式规则与布局；标 **目标** 的条目尚未实现。产品状态和入口职责见 [00](00-overview.md)、[11](11-iris.md)。

## 1. Mood

**只有暗色（2026-12-01 起）**：近黑页面 `#0a0a0b`（无纹理）→ 面 `#141518` → 抬起 `#1c1e22`，卡片是平的炭黑 `#1a1c20`（2026-12-03 起不用渐变卡），1px 白色发丝线（9–16%），字 `#f2f3f5` / `#a8adb8`。唯一的强调色是 Iris **薄荷青** `#3ad9c9`（hover / 按下 `#1fb8a9`；2026-12-01 曾试用 zenless.tools 青柠 `#c6f432`，用户决定撤回）：主操作 = 薄荷青底 + **黑字**，绝不在黑底上用小号强调色正文。组件细节按 §17 Craft 语言（同心圆角、三层材质、安静的填充状态、有目的的动效）；2026-12-01 的 ZZZ 细节词汇（切角、斜切、sticker 硬阴影、半调）已于 2026-12-03 撤回。**形状仍是圆角矩形、不是胶囊**（zenless.tools 到处是胶囊，这一点不学）。

Iris 是给**剪辑师、创作者和他们的 Agent** 用的本地创作台——安静、紧凑、可信：近黑底上只有一抹薄荷青标记“可以按 / 正在进行 / 已选中”；浮在内容之上的面板与卡片是半透明炭黑玻璃（模糊、白色发丝描边、内高光、深色分层阴影），内容层保持实底；控件默认是**圆角矩形**（§10）；参考原作用胶囊 / 圆的地方照用胶囊（2026-12-06，§17）；动作短促、有弹性但不炫技。作品和画布永远比界面更显眼。Agent 的存在感来自一只托腮思考的**奶蛙**，而不是霓虹、流光或拟人化的大头像。

例外有两处，都是有意为之、范围受限：Canvas 右侧 Agent 对话面板的**环境光磨砂**（§9.4），以及 Cut / 故事版的**蓝紫玻璃色板**（§16.3）。

## 2. Key tokens

| 角色 | 值 | Token |
| --- | --- | --- |
| Accent | 薄荷青 `#3ad9c9`，深 `#1fb8a9`（2026-12-01 用户决定撤回青柠）；强调底上的字 `--isl-on-accent`（黑 `#0a0a0b`） | `--isl-mint`、`--isl-mint-deep`、`--isl-on-accent` |
| Canvas | `#0a0a0b`，24px 点阵 / 线格 | `--canvas-bg`、`.workflow-bg--dots/--lines` |
| App | `#0a0a0b` + 4% 半调点，无环境光（`--app-ambient: none`） | `--app-bg`、`--app-ambient` |
| Palette | 面 `#141518` / 抬起 `#1c1e22`、正文 `#f2f3f5`、次要灰 `#a8adb8`、发丝线 `rgba(255,255,255,.09)`、阳光 `#f7d04a`、珊瑚 `#f07a72` | `--isl-*` |
| Font | `"Inter", "Noto Sans SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`（未打包字体文件，按系统回退） | `--isl-font` |
| Density | 正文 12px，控件 11px，行高 28–32px | — |
| Radius | 6 / 8 / 10 / 12 / 12 / 16 / 20px，默认圆角矩形；参考原作是胶囊 / 圆的地方用 999px（2026-12-06，§17） | `--isl-r-xs` / `-sm` / `-control` / `-input` / `--isl-r` / `-lg` / `-sheet` |
| Motion | 三档弹簧 snappy / smooth / expressive（§14），CSS 与 JS 同值 | `--spring-*` + `*-duration`、`SPRING`（`motionTokens.ts`） |
| Glass | 暗色玻璃：半透明炭黑 + `blur(20px) saturate(140%)`，`.flv-glass` | `--isl-glass-*` → `--glass-*`（§9.2） |
| Frost / Scrim | 浮层磨砂与模态遮罩 | `--flv-frost-*`、`--flv-scrim`（§9.3） |
| Craft | 圆角 6/10/14/20/28 同心、4pt 节奏、三层材质、120/200/320/520ms 动效（§17） | `--craft-*`（`styles/craft.css`） |
| Mascot | 奶蛙（Naiwa）动画系统：奶家人大头 Q 版像素精灵（6 个角色）、12 种状态、20 / 32 / 48 / 64px 四档整数倍、身份 = 角色 + 环色、画布在场 | `NaiwaAgent`、`NaiwaPresenceLayer`（§16.5） |

主题：**只有暗色**。token 直接写在普通 `:root` 块里（`styles/index.css` 等），没有 `[data-theme='light']` 块、没有 `prefers-color-scheme` 规则；`index.html` 首帧即 `data-theme="dark"` + `<meta name="color-scheme" content="dark">`，组件层少量规则仍以 `:root[data-theme='dark']` 为前缀（恒成立，只为保留原有优先级）。`ThemeMode = 'dark'`（`types/index.ts`），store 里没有 setter；持久化 v6 把任何版本存过的 `light` / `system` 收成 `dark`（幂等，`normalizeThemeMode`，`stores/useWorkspaceStore.ts`）。顶栏、首页侧栏、设置里都**没有主题开关**。不用 Tailwind `dark:` 变体（它跟随系统）。DSH 内嵌时宿主发来的 `scheme` 只记在 `data-color-scheme`，不会把 Iris 切成浅色；`:root[data-dsh-embed]` 把变量映射到宿主的 `--dsw-*`（`styles/dshEmbed.css`）。守卫 `tests/themeDarkOnly.test.tsx`。

## 3. Typography

现状分布（2026-11-24 扫描 `components/` + `styles/`）：`text-xs` 206 处、`text-[11px]` 108 处；CSS 里 `font-size:11px` 171、`10px` 137、`12px` 120、`13px` 47 处——这是 10–12px 的紧凑工具界面。

| 名称 | 字号 / 行高 | 字重 | 用法 |
| --- | --- | --- | --- |
| title | 15 / 22px | 600 | 面板标题、空态标题、视图标题 |
| body-strong | 13 / 20px | 600 | 卡片标题、抽屉 / 侧栏分区标题、run 名 |
| body | 12 / 18px | 400 | 正文、对话、trace 行、表格 |
| label | 11 / 16px | 500–600 | 控件、chip、节点元数据 |
| caption | 10 / 14px | 500 | 时间戳、计数、徽标；不放需要阅读的句子 |
| button | 11 / 16px | 800（仅 `.isl-go`）/ 600 | 主按钮字重 800、字距 0.02em；其他按钮 600 |
| numeric | 同所在角色 | 同 | `font-variant-numeric: tabular-nums`：进度、计时、费用、版本号、时间码 |
| code | `ui-monospace` 10.5px | 400 | 命令、JSON；底 `--isl-surface-sunk`，圆角 4px |

规则：标题 600、正文 400；`font-extrabold` 只留给 `.isl-go`（**待收敛** 14 处）；中英混排不加字距（眉标例外，§17）；正文不用斜体——斜体 + 微斜只给数字、计数、徽标与主按钮标签（暗色，§17）。画布上的文本层（用户 / Agent 写的标题字）是内容字体，不受 UI 字体约束。

## 4. Color roles

| 角色 | 值 | Token |
| --- | --- | --- |
| App 底 | `#0a0a0b`（+ 4% 半调点 `--isl-halftone-opacity`，§17） | `--app-bg` |
| 画布底 | `#0a0a0b` | `--canvas-bg` |
| 面板 / 输入底 | `#141518` | `--isl-surface` |
| 次级填充 / hover / 抬起 | `#1c1e22` | `--isl-surface-2`、`--isl-raised` |
| 凹陷槽 | `#0f1012` | `--isl-surface-sunk` |
| 卡片 / 节点 / 弹层 | `#1a1c20`；炭黑渐变 `#1a1c20 → #141518`（`--isl-card-grad`） | `--isl-card`、`--isl-card-grad` |
| 正文 | `#f2f3f5` | `--isl-ink` |
| 次要文字 / 图标 | `#a8adb8` | `--isl-ink-soft` |
| 占位 / 禁用 | `#737884` | `--isl-ink-ghost` |
| 发丝线 | `rgba(255,255,255,.09)` | `--isl-border` |
| 强边框 | `rgba(255,255,255,.16)` | `--isl-border-strong` |
| 连线 / 连线（选中）/ 连线（错误） | `#3a3e46` / `#1a9e91` / `#b8463f` | `--isl-edge`、`--isl-edge-mint`、`--isl-edge-coral` |
| 强调 · 主操作 · 进度 · 成功 | 薄荷青 `#3ad9c9`（撤回青柠 `#c6f432`） | `--isl-mint` |
| 强调深 · 链接 · hover / 按下 | `#1fb8a9` | `--isl-mint-deep` |
| 选中底 | `rgba(58,217,201,.14)` | `--isl-mint-bg` |
| 强调底上的字（主按钮标签） | **黑** `#0a0a0b`（15.4:1） | `--isl-on-accent` |
| 警示 · 待确认 · 费用 | `#f7d04a` | `--isl-sun` |
| 失败 · 破坏性 | `#f07a72` | `--isl-coral` |
| 失败文字 | `#e8615a` | `--isl-coral-deep` |

**遗留，不再新增**：`index.css` 里冷灰 zinc 系的 `--iris-panel-*` / `--iris-text-*` 与 `--flv-*`（rose / coral / violet / glow）。注意：Cut / 故事版的 `--iris-bg-*`、`--iris-glass*` 等是**现行**色板（§16.3），名字相近但不是这批遗留变量。**待收敛漂移**：`#6c64b0`（9 处）、`#e5484d`、`#e05252`（失败红）、`#00ff88`（生成态强调）、`rgba(28, 29, 34, …)` 抽屉暗色、未定义的 `--isl-line`（各 2 处）。

## 5. Overview

| 维度 | 规格 |
| --- | --- |
| Mood | 只有暗色 ZZZ（近黑 + 炭黑层 + 薄荷青、§17 细节）；玻璃浮层 + 实底内容、圆角矩形、紧凑密度（§1） |
| Layout | 顶栏三个 surface **聊天｜画布｜连接**（Chat · Canvas · Connections）+ 下方主工作区；布局细节见 §16 |
| Content width | 页面型内容 `--content-max: 1280px`；表单 `--form-max: 680px`；侧栏 `--sidebar-width: clamp(220px, 24vw, 320px)`；宿主面板 280–480px |
| Grid | 画布 24px 点阵（`.workflow-bg--dots`，墨 16%）或线格（`--lines`，13%），可开关；吸附网格同 24px；页面用 `--space-*` 而非列栅格 |
| Icons | `lucide-react`（^1.20）线性图标；常用 12–18px（`size={13}` 137 处、`12` 127、`14` 82、`15` 81、`18` 66） |
| Imagery | 用户素材与生成结果是唯一的“图”；界面不放装饰插画（起始页线稿与奶蛙除外） |

## 6. Buttons

| 类型 | 类 | 规格 |
| --- | --- | --- |
| Primary | `.isl-go` | 底 `--isl-mint`、字 `--isl-on-accent`（亮白 / **暗黑** `#0a0a0b`）、圆角 10px（`--isl-r-control`）、高 28–32px、字重 800；暗色标签斜体（§17）；hover `--isl-mint-deep` + 抬 2px（暗色），按下 1px + 强调闪；禁用底 `--isl-surface-2` 字 `--isl-ink-ghost`；一个视图只有一个 |
| Sticker CTA | `.isl-sticker`（首页主按钮在暗色自动套用） | 强调底（暗色薄荷青）、2px 黑描边、硬偏移阴影（暗色偏移为 `#f2f3f5` 亮印）、黑字斜体 800；**每屏只给最主要的一个动作**（§17） |
| Chip / Toggle | `.isl-chip`、`--active` | 1px `--isl-border-strong`、底 `--isl-surface`、圆角 8px（`--isl-r-sm`）、字重 600；hover 边框与字转 mint；激活底 `--isl-mint-bg` + mint 边框 + `--isl-mint-deep` 字；计数 tabular 放右侧 |
| Ghost / Secondary | — | 1px `--isl-border`、底 `--isl-surface`、hover `--isl-surface-2` |
| Icon button | `.agent-new-chat-btn.is-icon` 等 | 28px 方形、圆角 8px（`--isl-r-sm`）、图标 14–15px、hover 底 `--isl-surface-2`；必须有 `aria-label` 与 tooltip |
| Tooltip | `data-tip` + `components/ui/tooltipLayer.ts`、`styles/tooltip.css`（2026-12-18） | 不用原生 `title`（会被光标挡住）。照 macOS：贴着控件出现，底部输入栏里默认在上方、其余在下方，放不下翻转并挤回视口；首次 500ms，800ms 内移到下一个控件立即出现；按下 / 滚动 / Esc 收起；出现时挂 `aria-describedby`；暗色玻璃 token，减弱动效无淡入。Agent 区（`components/agent`）已全部换成 `data-tip`，守卫 `tests/tooltipLayer.test.ts` |
| Destructive | — | 文字 / 边框 `--isl-coral-deep`；主按钮形态只在确认对话框内出现 |
| Send / Stop | `.agent-composer__send` | 同一位置切换；生成中变停止方块 |
| Segments（Cut / 故事版） | `.iris-segments` + `__pill` | 圆角矩形分段（外框 10px、选中块 8px），选中块为白色圆角矩形（`--iris-pill`）滑动 |

按下不缩放、不位移；状态切换只换颜色（120–140ms）。

## 7. Iconography

- 库：`lucide-react`；不混用其他图标库；不用 emoji 充当状态。
- 尺寸：行内 12–14px、按钮 14–16px、空态 20–26px；描边 2（只在 12px 以下可用 2.4–2.5）。
- 颜色：默认 `--isl-ink-soft`；激活 `--isl-mint-deep`；状态图标按 [01](01-interaction.md) 的映射（`Clock` 排队、`LoaderCircle` 等待、`CheckCircle2` 成功、`XCircle` 失败、`ShieldQuestion` / `BadgeDollarSign` 待确认、`Lock` 锁定、`Archive` 废片）。
- Cut 子页标签用 `Clapperboard`（剪辑）与 `LayoutGrid`（故事版 · 逆向），12px。

## 8. Spacing

| Token | 值 | 用法 |
| --- | --- | --- |
| `--space-xs` | 4px | 图标与文字、chip 内 |
| `--space-sm` | 8px | 控件间、卡片内边距 |
| `--space-md` | 12px | 分组间 |
| `--space-lg` | 20px | 区块间 |
| `--shell-gap` | `clamp(12px, 2vw, 32px)` | 壳层外边距 |
| `--panel-gap` | `clamp(10px, 1.6vw, 24px)` | 面板间 |
| `--control-height-sm` / `-md` | 32 / 40px | 控件高度；紧凑行 28px |
| 控件内边距 | `px-2 py-1`（8 / 4px） | 紧凑密度 |

## 9. Elevation, glass & depth

### 9.1 三层

| 层 | 底 | 阴影 | 例子 |
| --- | --- | --- | --- |
| 0 画布 | `--canvas-bg` + 网格 | 无 | 画布 |
| 1 内容 | `--isl-card` 实底 + 1px `--isl-border` | **无** | 节点、素材卡、面板正文、表格 |
| 2 浮动 chrome | 玻璃（§9.2）或 `--isl-card` | `--isl-shadow-*` / `--glass-shadow` | 画布工具条、节点工具条、run 状态岛、左右停靠面板外壳、popover、菜单、工具弹窗、tooltip |

| Token | 值 |
| --- | --- |
| `--isl-shadow-sm` | `0 1px 2px rgba(0,0,0,.4)` |
| `--isl-shadow` | `0 2px 8px rgba(0,0,0,.45)` |
| `--isl-shadow-lg` | `0 8px 24px rgba(0,0,0,.55)` |

`--shadow-panel`、`--shadow-floating-*` 属旧层，不再新增。

### 9.2 玻璃 · 暗色（浮动 chrome 与浮起的面板 / 卡片，`styles/glass.css`）

材质集中在 `styles/index.css` 的 `--isl-glass-*`（`color-mix(in srgb, #141518 72%, transparent)` / 厚 88%、`blur(20px) saturate(140%)`、描边 `rgba(255,255,255,.09)`、内高光 `inset 0 1px 0 rgba(255,255,255,.06)`），`--glass-*` 用炭黑卡片色 66% / 84% 派生。不支持 `backdrop-filter`、`prefers-reduced-transparency: reduce` 或 `prefers-contrast: more` 时，`--isl-glass-*` 在 token 层统一回退为 `--isl-card` 实底、去掉模糊，所有用 token 的玻璃面自动跟随。2026-12-01 Iris 改为只有暗色，此前的 Apple glass 浅色材质已删除；下面的使用规则不变。

依据：Apple Materials（玻璃是浮在内容之上的控件 / 导航层，节制使用）与 Figma UI3（浮动面板遮挡画布，正式版只保留浮动工具条）。

| Token | 值 |
| --- | --- |
| `--glass-bg` | `color-mix(in srgb, var(--isl-card) 66%, transparent)` |
| `--glass-bg-thick`（popover，`.flv-glass--thick`） | `… 84% …` |
| `--glass-filter` | `blur(20px) saturate(140%)` |
| `--glass-stroke` | `rgba(255,255,255,.09)` |
| `--glass-highlight` | `inset 0 1px 0 rgba(255,255,255,.07)` |
| `--glass-shadow` | 0.5px 外描边 + 近投影 + 远投影（深黑） |
| `--glass-radius` / `-lg` | 16px（`--isl-r-lg`）/ 18px |

- **允许**：画布浮动工具条 / 快捷开关 / 小地图框、节点工具条与节点内媒体菜单、run 状态岛头部、左右停靠面板的**外壳**（两侧同一套）、popover / 菜单 / tooltip、工具弹窗外壳、媒体上的叠加控件（clear：`rgba(0,0,0,.35)` + `blur(12px)`）。
- **禁止**：节点主体、素材卡、trace、表格、代码 / JSON、模态正文、宿主面板。
- **回退**：`@supports not (backdrop-filter: blur(1px))`、`prefers-reduced-transparency: reduce`、`prefers-contrast: more` → `--isl-card` 实底（token 层统一回退，见上）。
- **对比度**：玻璃上只放 `--isl-ink` / `--isl-ink-soft`；不足 4.5:1 时提高不透明度，不加文字阴影。
- **性能**：同屏 ≤ 3 层玻璃、不嵌套；画布拖拽 / 缩放时不改 blur 半径。

### 9.3 磨砂浮层与遮罩

浮层与放大窗口用半透明磨砂（参照 bleep-app，见 [references.md](references.md)），窗外用深色遮罩，不用发白的蒙层。

| Token | 值 | 定义处 |
| --- | --- | --- |
| `--flv-frost-fill` | `… 64% …` | `styles/skillHub.css` |
| `--flv-frost-fill-strong`（菜单） | `… 76% …` | 同上 |
| `--flv-frost-blur` | `blur(28px) saturate(175%)` | 同上 |
| `--flv-frost-edge` / `-highlight` / `-shadow` | 白色发丝 + 内高光 + 双层深投影 | 同上 |
| `--flv-frost-fallback` | 不支持 backdrop-filter 时的近实底 | 同上 |
| `--flv-scrim` | `color-mix(in srgb, #000 56%, transparent)` | `styles/studioHub.css` |
| `--flv-scrim-blur` | `blur(2px)` | 同上 |

- 背后文字必须糊到读不出：浮层的祖先不能成为 backdrop root。面板外壳的玻璃画在 `::before` 上，外壳自身不写 `backdrop-filter`（`styles/adaptive.css`）。
- 放大窗口（`components/studio/StudioHub.tsx`）：一个外壳，侧栏 Skills / 历史 / 素材库，窄宽度收成 56px 图标栏。

### 9.4 Agent 对话面板的环境光磨砂（例外，`styles/ambientGlass.css`）

只作用于 Canvas 右侧的 Agent 对话面板：面板壳半透明（`--amb-shell` `rgba(36,36,42,.5)`）+ 面板内三团极淡的环境光（顶部薄荷 `--amb-p1`、右中淡紫 `--amb-p2`、底部珊瑚 `--amb-p3`）+ `blur(32px) saturate(115%)`；面板里的输入框、提示卡、生成计划卡是磨砂卡（`--amb-card` `rgba(255,255,255,.07)` + `blur(20px) saturate(180%)`）。消息正文本身不上玻璃。减弱透明度 / 高对比 / 不支持 backdrop-filter 时整体回退实底。应用其余部分不使用这套 `--amb-*` 变量。

### 9.5 斜叠卡片（多结果叠放）

少量多结果（首图节点的备选，及分镜 / 批量命令的自动分组）叠成一摞：后面两张左右斜出，悬停时散开（`components/ui/ImageFan.tsx`、`components/workflow/WorkflowAlternatesStack.tsx`、`batchStackMotion.ts`）。

- 叠放姿态：静止时侧卡旋转 ±5.5°（按深度递减）、下沉 3%；悬停时 ±9°、上浮 2%、散开 1.6 倍。弹簧 `stiffness 420 / damping 26 / mass 0.7`（**待收敛**到 `SPRING`）。
- 展开为 2 列网格（格距 12，世界坐标）：每格从叠放位（错开 5 / 3px、0.96 缩放、非首格透明）逐格错开 40ms 弹出；收起从最后一格开始逐格错开 25ms 飞回。
- 叠放卡是节点附属内容（§9.1 第 1 层）：实底 + 发丝线，不上玻璃。

## 10. Radius

2026-12-01 用户决定：**圆角矩形要偏矩形，不能像胶囊一样**。按钮、chip、输入框、composer、顶栏切换、菜单、标签一律用下面的 token；只有真正的圆（头像、状态点、仅图标的圆按钮、开关轨道、细进度条）用 `--isl-r-round`。`tests/themeAppleGlass.test.ts` 守住这一条。

> **2026-12-06 更新**（用户：「可以做胶囊」）：上面这条只管 Iris 自己的默认形状。复刻参考原作时，原作是胶囊 / 圆的地方照用 `999px`（Hark 聊天、TapNow Agent 工具运行、LibTV 画布与节点，分工见 §17）；参考没有胶囊的地方仍按下表。

| Token | 值 | 用法 |
| --- | --- | --- |
| `--isl-r-xs` | 6px | 极小徽标、计数、≤20px 高的行内 chip |
| `--isl-r-sm` | 8px | 小控件、chip、标签、菜单项、版本按钮 |
| `--isl-r-control` | 10px | 按钮、分段切换（`--isl-r-pill` 是它的旧名，已不再是胶囊） |
| `--isl-r-input` | 12px | 输入框与 composer（聊天、首页、画布 Prompt Bar） |
| `--isl-r` | 12px | 卡片、节点、面板分区 |
| `--isl-r-lg` | 16px | 面板、popover、对话框、左右停靠面板外壳 |
| `--isl-r-sheet` | 20px | 大型 sheet / 模态 |
| `--glass-radius` / `-lg` | 16 / 18px | 玻璃外壳 |
| `--iris-r-panel` / `-card` / `-thumb` | 跟随 `--glass-radius-lg` / `--glass-radius` / `--isl-r-lg` | 仅 Cut / 故事版（§16.3） |
| `--isl-r-round` | 999px | **只给真正的圆**：状态点、头像、仅图标的圆按钮、开关轨道、细进度条 |
| Tailwind `rounded-full` | — | 带水平内边距（`px-*`）的元素在 `styles/index.css` 里统一改成 `--isl-r-sm`；固定宽高的圆保持圆 |
| 边框 | 1px | 强调用背景而非加粗；选中 = 1px mint + 外 2px `--isl-mint-bg` |

**待收敛**：组件里 `rounded-2xl` / `rounded-3xl` 23 处、`border-2` / `border-[1.5px]` 30 处；`styles/agent.css` 多种圆角混用。

## 11. Components

### 11.1 内容单元

| 单元 | 规格 |
| --- | --- |
| 节点卡 | `--isl-card`、1px 边框、8px 圆角、无阴影；媒体区 6px 圆角；标题 11px 600；右下角尺寸 / 大小角标 |
| 多结果（首图 + 备选） | 总数 ≤ 4 时斜叠卡片、展开为格子；> 4 时节点下方网格（`wfalt` 容器）；画廊在 `MediaPreviewModal` |
| 素材卡 | 同节点卡；缩略 62px 高；名称 11px 600；元数据 10px |
| trace 行 | 高 28px、1px 底线；状态图标 14px · 标题 11px · caller 徽标 9px pill · 耗时 10px tabular |
| run 状态岛 | 收起 34px 高圆角矩形（`--isl-r-sm`）、展开 10px 圆角；头部玻璃、列表实底 |
| 版本条 | 6px 圆角按钮，选中 mint 底；晚到版本右上 7px mint 点；废片删除线 + ghost |

### 11.2 Agent 卡片

确认卡、生成计划卡、提问卡共用一个外壳（`components/agent/AgentCardShell.tsx`、`styles/agentCardShell.css`，版式参照 Inspora「AI Agent Approval Cards」，登记见 [references.md](references.md)）：一句人话说明动作与对象，费用明细收进「详情」，「允许」为唯一主按钮，授权范围用一个下拉。计划卡：标题 + 状态「待生成 → 生成中 n/N → 已完成」、可展开资产列表、三个选择；步骤列表见 `styles/planSteps.css`。

### 11.3 派生控件

| 控件 | 规格 |
| --- | --- |
| 分段 / 标签 | 槽 `--isl-surface-sunk` 8px 圆角 2px 内边距；选中块 `--isl-card` + `--isl-shadow-sm`，snappy 滑动 |
| 输入 / composer | 底 `--isl-surface`、1px 边框、6–8px 圆角；聚焦 mint 边框；附件拖入时虚线 mint 边 + `--isl-mint-bg` |
| 进度 | 线性 2px（节点底）/ 6px 分段（trace）/ 环形 64px（长任务）；色 mint，轨 `--isl-surface-2` |
| 骨架 | `--isl-surface-2` 实块、同最终尺寸、8px 圆角 |
| 对比滑杆 | 2px 白分界 + 22px 圆形把手（`--isl-shadow`）；两侧 clear 角标标版本 |

## 12. Underlying logic

| 项 | 规则（代码依据） |
| --- | --- |
| CSS 变量 | 新组件只用 `--isl-*`；`--app-bg` / `--panel-*` / `--text-*` 是壳层别名 |
| 断点 | 容器优先：`@container app-shell (width <= 1023px)`、`@container workflow-space (width <= 1023 / 760 / 420px)` 等（`styles/adaptive.css`、`fluid.css`）；媒体查询只做兜底；断点只表达“放不放得下”，不按设备分支 |
| Hover / 状态 | hover 只换背景或边框（120–140ms `--ease-standard`）；pressed 深一级；focus-visible 2px mint 外偏移 2px；disabled 50% 不透明 |
| 列表浮层键盘 | 每个列表浮层（模型 / Provider / 画布切换 / Skill / @ / 历史 / 素材 / 节点类型 / 设置下拉）：打开即可输入筛选、↑/↓ 移动高亮、Enter 选中、Esc 先清空再关闭、悬停同步高亮；`listbox` / `option` + `aria-activedescendant`；输入法组字中不响应。统一用 `hooks/useListboxKeyboard.ts`，不另写键盘逻辑 |
| Pointer / 画布 | 画布自有 pan / zoom（`InfiniteWorkflow`）；`data-workflow-overlay` 的浮层阻止冒泡防误拖；手柄命中区 ≥ 24px；拖拽中卡片 `--isl-shadow-lg`、不旋转 |
| 减弱动效 | `@media (prefers-reduced-motion: reduce)`（styles 里 39 段）：`--motion-*` / `--spring-*-duration` → 0.01ms；JS 动画用 `MotionConfig reducedMotion="user"` / `useReducedMotion()` |
| 减弱透明度 | `prefers-reduced-transparency` / `prefers-contrast: more` → 玻璃与磨砂回实底（§9） |

## 13. Do & Don't

| Do | Don't |
| --- | --- |
| 用 `--isl-*` token；只写暗色值（没有浅色主题） | 在组件里写 hex、`rounded-2xl`、`border-2`、`font-extrabold` |
| 薄荷只给主操作、选中、进度、成功 | 用薄荷做装饰描边或大面积底色 |
| 节点与面板**正文**实底；面板**外壳**按 §9.2 用玻璃 | 给节点加抬起；左右面板各用一套外壳 |
| 玻璃只给浮动 chrome，且可退化 | 对话正文、trace、表格放在玻璃上 |
| 状态 = 图标 + 文字 + 颜色 | 只靠颜色区分失败 / 运行 |
| hover 换背景；暗色交互件用 §17 的机械动效（抬 2px、边框变亮、强调下划线滑入） | hover `scale`、弹跳过冲 |
| 用三档弹簧，可打断 | 自定义 cubic-bezier 过冲、对宽高做弹簧 |
| 结果由模糊到清晰揭示一次（`flv-gen-reveal`） | 霓虹流光（`#00ff88`）、无限呼吸、彩纸粒子 |
| 奶蛙只表示“Agent 在想 / 在做” | 把奶蛙当装饰贴满界面、改造型或给它加身体 |
| 按容器宽度逐级降级（§15） | 只在一个窗口宽度下设计；靠 `flex-wrap` 把工具行折成两行 |
| 空态、菜单、弹层的类名都有样式定义 | 写了 `className` 却没有 CSS |
| 跟随主题的 `color-mix` / token | `rgba(22,22,24,.86)` 这类硬编码深色；`var(--未定义, #1f1f23)` 兜底 |

## 14. Motion

### 14.1 Level

**Medium-low**：只在因果处动（出现、落定、进度、交接），高频交互不动；参考 Apple Motion（有目的、可选、可打断）。

### 14.2 Durations（`styles/motion.css`）

| Token | 值 | 用法 |
| --- | --- | --- |
| `--motion-fast` | 140ms | 颜色、背景、边框 |
| `--motion-base` | 220ms | 主题切换、淡入 |
| `--motion-medium` | 320ms | 视图进入；Agent 工作胶囊换阶段的离场 |
| `--motion-slow` | 420ms | 少用 |
| 退出 | 120–160ms | 菜单关闭、toast 消失 |
| 结果揭示 | 680ms | `flv-gen-reveal`（模糊 → 清晰，`--ease-soft-out`） |
| 不确定循环 | 1.2–1.6s | 旋转 / 扫光，仅在等待时 |

### 14.3 Easings & springs

曲线（均无过冲）：`--ease-standard cubic-bezier(0.4,0,0.2,1)`、`--ease-soft-out (0.22,1,0.36,1)`、`--ease-spring-soft (0.2,0.8,0.2,1)`、`--ease-emphasis (0.16,1,0.3,1)`。

弹簧（**已实现**：CSS `--spring-*` 在 `styles/motion.css`，JS 镜像 `SPRING` 在 `components/studio/motionTokens.ts`；不支持 `linear()` 的内核回退 `--ease-emphasis`）。按 Apple《Animate with springs》的 duration + bounce 定义；`motion` 组件写 `{ type: 'spring', visualDuration, bounce }`。

| 档位 | visualDuration / bounce | 过冲 | CSS 时长 | 用于 |
| --- | --- | --- | --- | --- |
| snappy | 0.22s / 0 | 0 | 330ms | tooltip、菜单、chip、toggle、分段指示块 |
| smooth | 0.35s / 0 | 0 | 520ms | 侧栏开合、分区切换、视角平移（尺寸不过冲，只动 transform / opacity） |
| expressive | 0.42s / 0.2 | 1.5% | 565ms | 状态岛展开、元素落定、拖入画布落定、候选扇出 |

**待收敛**：组件里仍有十余种 `stiffness / damping` 写法（`420/34`、`420/32`、`420/30`、`380/32`、`520/40`、`400/25`、`400/22`、`320/28`、`700/22`、`620/44` 等），以及 `visualDuration` 0.24 / 0.26 / 0.3 / 0.32 的变体；新代码一律用 `SPRING.*`。

### 14.4 Hover

只换颜色 / 背景 / 边框，`--motion-fast`。暗色的主按钮、首页缩略框与 `.isl-mech` 是机械动效：hover 抬 2–3px + 边框变亮 + 强调下划线滑入，按下下沉 1px + 180ms 强调闪，`--isl-mech-ease` 无过冲；减弱动效时全部静止（§17）。**待收敛**：`.motion-surface:hover`（`translateY(-1px) scale(var(--scale-hover))`）、`.workspace-pill:hover`、`.storyboard-shot-card:hover translateY(-2px)`。

### 14.5 Scroll

产品界面没有滚动驱动动画（无 parallax、无 scroll-trigger 揭示）；列表新增项 snappy 淡入；Agent 对话在用户上翻后不再自动跟随到底部，离底超过 1/3 屏时出现“回到最新消息”按钮。滚动叙事只用于官网 / 宣传片。

### 14.6 Canvas

- 视角平移 / 缩放到目标：smooth；用户拖拽画布 1:1 跟手，松手不加惯性。
- 节点落定：expressive，只发生一次。自动整理：所有节点同时 smooth 过渡，可撤销。
- 画布切换有冲击波揭示（`styles/canvasSwitch.css`，原点为点击点或切换器中心）。
- 减弱动效：位移改为 120ms 透明度，循环全部停止。

### 14.7 动效库

保留 `motion`（^12.40，`motion/react`）。GSAP 只是候选、不加依赖：其“No Charge”授权禁止用于与 Webflow 可视化动画构建竞争的工具，Iris 是创作工具，引入前需法务评估；现有需求（弹簧、布局动画、手势）motion 已覆盖。

## 15. Elastic layout（弹性布局）

**判断**：Iris 的每块面板都会被用户拖宽拖窄、被窗口挤压、被嵌进宿主。UI 不是为某个宽度画的静态稿，而是一条**随自身宽度降级的曲线**。任何宽度下都不允许重叠、折行、文字被截成半个字（如 `Lo…`）或控件溢出面板。

### 15.1 降级梯（从宽到窄，依次执行）

1. 完整：图标 + 文字标签
2. 收窄：次要文字截断（`min-width:0` + `text-overflow: ellipsis`），当前项保留文字
3. 图标化：所有控件变 28px 图标按钮，文字改由 `title` / `aria-label` 承担
4. 收纳：次要控件隐藏，但必须有别的路径（菜单、快捷键）
5. 收起：整块面板收成一个图标（右上角开关）

### 15.2 规则

| 项 | 规则 |
| --- | --- |
| 断点依据 | 用 `@container`，按**组件自身宽度**判断，不用 `@media` 按窗口判断。每个可变宽的面板都声明 `container-type: inline-size` 和名字 |
| 断点数量 | 每个组件最多 2 个断点，值写在 `styles/fluid.css`，旁边注释写明“到这里变成什么” |
| 工具行 | `flex-wrap: nowrap`；文字 span 必须 `min-width:0` 才能截断 |
| 居中浮条 | `position:absolute; left:50%; translateX(-50%)` 的 shrink-to-fit 只能拿到容器一半宽度，会提前折行 → 加 `width: max-content` |
| 可拖面板 | 有 `minWidth`；拖过最小宽度 72px 时进入半透明预览，松手收成图标（同 macOS 侧栏），而不是把内容挤爆 |
| 隐藏 ≠ 删除 | 被收纳的功能必须保留入口：撤销 / 重做 → `Ctrl Z`；修订号 / Timeline → 工具条「历史操作」菜单里的「Timeline」，以及 Hub 侧栏 |
| `cqw` 基准 | 新加 `container-type` 会改变子元素里 `100cqw` 的参照对象，加之前先 grep 子树里的 `cqw` |

### 15.3 当前实现（样张）

| 组件 | 容器 | 断点 → 结果 |
| --- | --- | --- |
| 左侧图层标签 | `wfsb` | ≤260px：非当前标签变图标、隐藏计数；≤200px：全部图标 |
| Agent 输入区工具行 | `agentcomposer` | ≤420px：模型名截到 9ch；≤340px：全部 28px 图标 |
| 画布底部工具条 | `workflow-canvas` | ≤700px：收起撤销 / 重做 / 修订号；≤480px：收起缩放 |
| 右侧面板 | `StudioRightDrawer` | 最小 280px；比最小宽度再窄 72px 时吸附收起 |
| 节点下方的多结果网格（总数 >4） | `wfalt` | ≤420px：批量操作只留图标；≤220px：标题只留计数 |
| 斜叠卡片展开后的格子（总数 ≤4） | `wfaltcell` | ≤240px：下载 / 设为首图 只留图标 |

### 15.4 验收（每个 UI PR 都要做）

- 在**真实入口**截三档：宽（默认）、中（面板拖到一半）、最小（拖到 `minWidth`），并截一张收起态；亮色、暗色各一组。
- 逐张检查：没有重叠、没有折行、没有半截字、没有贴边裁切、没有硬编码颜色在暗色下发黑或发白。
- 截图放进 PR 描述；只给单一宽度截图的 PR 不算验收。


## 16. Layout · Canvas / Cut / Agent

### 16.1 外壳与顶栏

- **项目首页**（`#/home`，`components/home/ProjectHome.tsx`、`styles/projectHome.css`，2026-12-01）：无深链打开 Iris 的落点；顶栏左侧 logo（「返回首页」）从项目里回到这里，并恢复上次选中项（`iris.home.selection.v1`）。首页**不显示**顶栏。布局（TapNow 式、Iris 皮肤）：左侧 264px 侧栏（§9.2 玻璃外壳、可收起；≤1023px 变覆盖式抽屉，默认收起）——新建 / 搜索（筛选项目）/ 资产（`StudioHub` 素材库）/ Skill（`StudioHub` Skills），项目列表（Workflow store，重命名 / 删除走现有 action），底部设置 + 亮暗切换；中间一张 16:10 预览卡（项目最新的图片 / 视频输出，或安静的占位；`+` 时变成拖放上传区），卡片中点向下一条 1px `--isl-border-strong` 连接线指向选择带；选择带 = 最近项目（旧 → 新；每个项目是一张**磨砂文件夹卡**——后片带标签页、夹着封面「纸」、§9.2 玻璃前片写项目名与斜体画布数；选中或悬停时项目的画布（最多 4 张）以圆角缩略图从文件夹口扇形抽出、前片微微后仰，`--spring-snappy`≈330ms、逐张错开 30ms，右上角小 × 收起扇面；减弱动效时无过渡，减弱透明度时前片实底；参考 Inspora interactive-folder-cards）· `+` 空白画布 · 示例（`buildSampleCanvasSeed`，标「示例」；2026-12-04 起是新手示例「用奶蛙做一个 LOGO」，预览是上传的照片 + 三张 logo（用户给的原画，黑线白底，原样；不反相、不做深色版），预填「把奶蛙做成极简黑白 logo」），点击或 ←/→ 切换，卡片交叉淡化 420ms、选择带平移（`--ease-soft-out`），减弱动效时都不动；其下「N 分钟前改过 · 名称」、标题「开始 <名称>」（22px / 600）、一行 composer（左「从空白画布开始 →」、预填提示词、`.isl-go` 主按钮：接着做 → / 打开示例 → / 上传图片或视频）。背景（2026-12-01 起，取代点阵地面 `HomeDotFloor`；参考 Inspora wafer-page）：选中项目最新图片 / 视频输出的**全幅模糊副本**（`blur(56px) saturate(1.15)`、放大 1.2、70% 不透明），上面一层 `--app-bg` 纵向渐隐（上 30% → 中 55% → 底 92% 实底）保证选择带与输入框可读；随 ←/→ 与卡片同步 420ms 交叉淡化；项目没有输出、`+`、示例时只剩 `--app-bg`（暗色近黑 / 亮色冷中性）；减弱动效直接切换，减弱透明度 / 高对比时不显示模糊层。预览卡信息小卡（2026-12-01，参考 Inspora japan-trip-ui）：选中项目时卡片底部叠一排 4 张 `--isl-r` 圆角小卡（画布 / 素材 / Agent 会话 / 最近修改；数值 `.isl-num` 斜体），`--isl-card` 92% 实底、无玻璃，行高固定 46px（窄屏 40px），会话数异步读到前显示「—」，逐张 60ms 错开淡入上移，减弱动效直接出现；`+` 与示例不显示。拖放目标（2026-12-01，参考 Inspora file-upload-card）：`+` 卡是一只立体文件夹插画（`HomeDropFolder`：后片 + 标签页、两张素材纸、前片，强调色与 `--isl-card` 混色），拖着文件经过时素材抽出上浮、前片后仰（`--spring-snappy`），卡片外圈 28% 强调色光晕 + 1px 内描边；选中项目 / 示例时拖入，卡上盖一层 `--isl-card` 95% 的同款提示（「松手新建项目」）。减弱动效无过渡、不浮动。侧栏项目行的「更多」菜单是飞出式（2026-12-01，参考 Inspora flying-dropdown-menu，`components/home/FlyingMenu.tsx`）：触发器是 `--isl-r-sm` 圆角矩形（展开时 `--isl-border-strong` 描边 + `--isl-surface-2` 底），**不是胶囊**；打开时列表从右上飞出（`clip-path` 展开 + 位移缩放，240ms `--spring-snappy`），菜单项逐项 25ms 错开，触发器周围迸出 12 颗 4px 方形像素（强调色 / `--isl-ink-soft`，320ms）；关闭时收回 160ms 并再迸一次；减弱动效无像素、无飞行、直接开合。
- 顶栏 `StudioTopMenu`（`components/studio/StudioTopMenu.tsx`，只在项目里 `#/app` 显示）：左侧奶蛙 logo（用户原画，`brandLogoImg(28)`，28px、8px 圆角；点击「返回首页」）+ 项目名；居中 `role="tablist"` 的三个视图切换 **聊天 / 画布 / 连接**（英文 Chat / Canvas / Connections；内部视图 id `chat` / `spatial` / `connections`，2026-12-01 取代 画布 / Cut / Agent）；标签未选中为 `--isl-ink-soft`，选中是 `--isl-card` 实底小圆角矩形 + `--isl-shadow-sm`（`styles/studio.css`）。logo 右侧是「**项目 › 画布**」（2026-12-02，`styles/projectCanvasBar.css`）：项目名（12px / 600，双击重命名项目）、`›`、本项目每张画布一个**可见标签**（`role="tablist"`，←/→/Home/End 移焦点；`--isl-r-sm` 圆角矩形、高 24px、最宽 132px 单行省略；未选中 `--isl-ink-soft`，选中 `--isl-card` 实底 + 发丝描边 + 底部 2px `--isl-mint` 条 + `--isl-shadow-sm`；标签多时横向滚动、当前标签滚进可见区；双击当前标签重命名画布）、`+` 新建画布、`⌄` 画布菜单（新建 / 搜索 / 只列本项目的画布 / 重命名当前画布 / 删除当前画布——只剩一张画布时禁用，删除整个项目回首页）。列表只含当前项目的画布，不再是所有项目的扁平「工作流」列表；从首页重新打开项目回到上次打开的画布（`iris.project.lastCanvas.v1`，`projectCanvases.resolveProjectEntryCanvas`）。≤420px 只留标签。减弱动效时标签无过渡。右侧账号、AI 服务状态、语言、主题 / 显示、设置。三个视图下顶栏都浮在页面之上：同一条「`--app-bg` 52% → 0% 渐变 + `blur(6px) saturate(130%)`」规则（`styles/chrome.css`；画布靠 `:has(.workflow-workspace)`，聊天 / 连接靠 App 给壳子加的 `.app-shell--floating-topbar`），连接页与聊天卡按 `--topbar-h` 让出顶部；减弱透明度时去掉模糊。
- **聊天**视图（2026-12-01 改为 Hark 式，参照 Hark 聊天页）：右侧抽屉整页显示（`StudioRightDrawer` 的 `page` 模式 → `.iris-chat-page`，样式 `styles/agentChatPage.css`）——同一个 `IrisAgentPanel` 实例（`variant="page"`），没有拖宽手柄与收起按钮。
  - 底：纯 `--app-bg`，没有大卡片外壳、渐变光晕或 §9.4 环境光磨砂；同屏 0 层玻璃（弹出菜单沿用各自样式），顶部按 `--topbar-h` 让出浮动顶栏。
  - 左栏 300px（`AgentChatPageSidebar`）：一列 16px 圆角小卡片（`--isl-card` + 发丝线 + `--isl-shadow-sm`），间距 12px——AI 服务（无文本模型时给「添加 API Key」）、当前项目（「打开画布」）、Agent 资产（暂无数据源，空态）、连接（扩展 / 本机 Bridge，「打开连接」）。只显示真实状态。视口窄于 900px 时隐藏。
  - 中栏最宽 680px：Agent 消息是 16px 圆角卡（`--isl-card`、发丝线、`--isl-shadow-sm`），用户消息右对齐气泡（`--isl-surface-2`，18/18/6/18 圆角）；角色小字不显示，消息操作悬停 / 聚焦时浮出。
  - 输入框：底部居中一条圆角矩形（12px，`--isl-r-input`，「给 Iris 发消息」；2026-12-01 起不再是胶囊），+、Skill / 模型小 chip、审批、语音、发送都在框内，不另起工具条；≤560px 时 Skill / 模型只留图标。
  - 左栏可见（≥900px）时对话里的设置提示卡隐藏（左栏 AI 服务卡已给出「添加 API Key」）。减弱动效时关掉过渡。头像只用奶蛙（§16.4）。
- **项目侧栏**（`components/project/ProjectSidebar.tsx`、`styles/projectSidebar.css`，2026-12-01）：聊天视图左侧的停靠面板（§9.2 玻璃外壳、`--isl-r-lg` 圆角；连接视图与首页不显示；**画布视图不常驻**——见下条 logo 菜单，只以浮层 `data-overlay` 打开）。头部 logo（返回首页）+ 项目名 + 收起（宽屏收成 48px 图标栏并记在 `iris.projectSidebar.collapsed.v1`；≤1023px 默认收起、展开时覆盖内容 + 遮罩）；新对话 / 搜索（筛选画布名与会话标题）/ 素材库；「画布」分区列出项目的**全部画布**（`+` 新建、双击或悬停铅笔重命名、悬停垃圾桶删除——仅当项目有不止一张画布，删除走确认），每张画布下嵌套它自己的 Agent 会话：每行奶蛙头像（`NaiwaAgent` avatar 档 + `listMark`，按会话 id 稳定取家人与身份色，§16.5）、单行省略的标题（`minmax(0, 1fr)` 列 + ellipsis，时间列不收缩）、相对时间或「进行中」，Agent 在用户没看时回复了 → 「新」小徽标（`--isl-r-xs`、强调色底；黑字 `--isl-on-accent` 压薄荷底 ≥ 4.5:1；斜体微斜）。当前会话整行压暗（`color-mix` 墨色 9%）+ 加粗 + 左侧 2px 强调色竖条，当前画布行同样压暗；进行中在标题后加 6px 强调色呼吸点（减弱动效时静止）。行带 `data-state`（running / unread / active / idle）。参考 Inspora sidebar-active-state（references.md）。会话目录由 `IrisAgentPanel` 投影到 `stores/useAgentSessionDirectoryStore.ts`（只读投影，不存消息、不落盘；未读状态只在内存）。底部是账号。
- **画布 logo 菜单**（`components/studio/CanvasLogoMenu.tsx`、`styles/canvasLogoMenu.css`，2026-12-01）：画布视图不再有 48px 侧栏图标栏，图层 / 资产 / 本地面板从左边缘开始。顶栏左上角 logo + 「Iris」字标是菜单触发器：`--isl-r-sm` 圆角矩形，hover 是同形状的 `--isl-surface-2` 底 + `--isl-border` 描边，展开时 `--isl-border-strong` 描边，**不是胶囊**；焦点环 2px `--isl-mint`。菜单 248px、`.isl-pop` + `--isl-r` 圆角，复用 `FlyingMenu`（从左上飞出 240ms `--spring-snappy`、逐项 25ms 错开、开合各迸 12 颗像素，收回 160ms）；每项 = 图标（`--isl-ink-soft`）+ 标签（12px，单行省略）+ 快捷键位（有才显示，`--isl-ink-ghost`）；画布分区眉标 10px 大写，当前画布强调色 + 700；分隔线 1px `--isl-border`。≤639px 隐藏字标只留 logo，菜单宽 `min(248px, 100vw − 16px)`。减弱动效：无像素、无飞行、直接开合。只用 token。
- **聊天输入框增强**（chat2，2026-12-01，参考 Inspora，见 references.md；样式 `styles/chatComposerPlus.css`，抽屉与整页共用）：只用 token，圆角矩形（`--isl-r-*`），不画胶囊；只有头像和圆点是圆的；减弱动效时全部静止。
  - 语音：录音时输入框顶部一条薄荷丝带波形（三条错相正弦、两端 mask 淡出，装饰性——Web Speech API 不给音量，不冒充电平表）+ 一行实时转写（`aria-live="polite"`，空时「正在聆听…」）；录音中麦克风是薄荷浅底圆角方块；浏览器没有 SpeechRecognition 时麦克风不显示。
  - 上下文条（输入框底部，整页里在发丝线下方）：左边 22px 高的克制 chip（发丝线、`--isl-r-xs`、`--isl-ink-soft` 字）——项目 / 画布名 + 节点数（有引用 / 附件时换成「N 项上下文」）、连接（圆点 + 扩展状态，只读）；右边审批三段开关 手动 / 智能 / 自动（`--isl-r-sm` 外框、`--isl-r-xs` 段，选中段 `--isl-card` + `--isl-shadow-sm`）；非手动时整体琥珀（`--isl-sun` 混色），≤560px 隐藏 chip 的计数。
  - 步骤清单（`AgentToolSteps`，`data-checklist`）：一轮里 ≥2 次连续工具调用时，行距收紧、已完成行 `--isl-ink-soft`、原始数据只在悬停 / 聚焦时展开；运行中头部写「第 k / N 步」并在右侧给一个 `--isl-r-xs` 小「停止」按钮；当前步图标外 1px 薄荷圈 1.8s 淡出脉冲（减弱动效时静止、半透明）。
  - 拖放卡（`AgentDropCard`）：媒体文件拖到对话区任意位置时，对话区内缩 8px 盖一层 `--isl-surface` 72% 底 + 1.5px 薄荷内描边与内发光（`--isl-r-lg`），中间一张 `--isl-r` 卡：108px 分层文件夹 SVG（后片 / 素材 / 前片均由 `--isl-mint` 与表面色混出）、标题与一行说明。只在拖拽中出现，松手即消失。
- 主工作区按容器（`app-shell`、`workflow-space`）排版，不用 viewport inset 补丁。

### 16.2 Canvas

- 主体是无限画布（点阵 / 线格可切换）；左侧图层 / 素材 / 本地文件夹侧栏（`WorkflowSidebar`），底部居中浮动工具条（修订号、新建、聚焦、调整、历史、撤销 / 重做、缩放、Agent 开关），左下角小地图与快捷开关。浮动件用玻璃。
- 右侧停靠抽屉 `StudioRightDrawer`：宽度 280–640px 可拖（`App.tsx`），比最小宽度再窄 72px 吸附收起；内容是内置 Agent 对话（§9.4 环境光磨砂）。规划中它降为画布上某个对话的详情视图（可关闭），与 Turn Card 双向定位（文末 A）。

### 16.3 Cut（2026-12-01 起无入口）

- 顶栏已去掉 Cut，App 不再挂载 `CutPage`，故事版也没有其他入口；以下描述只对应仓库里保留、未挂载的文件。
- 页面（`components/cut/CutPage.tsx`、`styles/cut.css`）：只渲染「故事版 · 逆向」（`IrisStoryboardPage`），没有子页切换条。剪辑器子页已于 2026-12-01 按用户要求移除（`CutEditor` / `CutTimeline` 等文件保留但不挂载，是否删除另行决定）。规划中故事版数据迁成画布上的结构化 Storyboard 节点，能力保留为 Skill / 工具（文末 A）。
- 剪辑器栅格：上排 **素材箱 | 预览 | 属性**（列宽 `minmax(220px, 280px) | minmax(0, 1fr) | minmax(220px, 270px)`），下排通栏 **时间线**（行高 `minmax(190px, 36%)`），间距 12px，内边距 `10px 16px 16px`。
- 色板（2026-12-01 起）：故事版回到 Iris 自己的 token 外观（只有暗色）+ 薄荷，`styles/irisStoryboard.css` 只把 token 映射成 `--iris-*` 变量、不写原始色值——底色 `--app-bg` 实底（无渐变、无光晕），两块面板外壳用 §9.2 玻璃（`--glass-bg` / `--glass-filter` / `--glass-stroke` / `--glass-shadow`，圆角 `--glass-radius-lg`），面板内格子与正文是低对比实底填充，胶囊用 `--isl-card`；同屏玻璃 ≤ 3 层（左右面板 + 浮层），不嵌套，回退同 §9.2。此前的蓝紫渐变色板已按用户要求移除；`tests/irisStoryboardPalette.test.ts` 防止蓝 / 靛蓝原始色值与自定义渐变回来。
- 下面剪辑器栅格与 `cut-unsupported`（WebCodecs 缺失提示）只描述未挂载的剪辑器文件，Cut 页当前不显示它们。

### 16.4 连接页与奶蛙

- 连接视图（原 Agent 视图）是连接与状态页（`AgentConnectionsPage`，`components/agent/AgentWorkspace.tsx`、`styles/agentLink.css`）：连接指引 / 连接状态 / 运行日志，事实用两列网格，日志行 `max-content | 4.5ch | 1fr`。没有聊天区（聊天在「聊天」视图，§16.1）。
- **奶蛙（Naiwa）** 是 Agent 的形象（2026-12-03 二改）：**一整团暖黄的蛋形 / 圆顶小生物**——头和身体是同一团，没有脖子、没有头顶眼泡 / 耳朵 / 角；顶窄底宽，底部两侧微微外撇；两只**呆呆的绿眼睛**（3×3 实心绿 + 1 格瞳孔，睁大时外上角一格白高光）分得很开、长在圆顶两侧；细细一条嘴，和奶油色肚皮之间隔一行暖黄；灰褐小脚。**没有描边**，平涂 + 左上高光 / 右下阴影；表情是一本正经的呆（参考图只取风格）。并发 Agent 是奶家人里的其他成员，共用同一副身体（§16.5）。
  - 静态 logo 是**用户自己画的「托腮奶蛙」**，不是像素精灵（§16.5「logo」）；像素奶蛙只是 Agent 的动态形象，不用于 logo。
  - 脸：`components/brand/naiwaPixelArt.ts`（手画网格、调色板、表情、每个状态的逐帧精灵条）（像素渲染件 `NaiwaPixel.tsx` 与预览页 `#/naiwa` 已于 2026-12-08 移除：产品里只用原画奶蛙）。原创：参考图只取风格，没有描摹或复制任何既有形象（奶龙 / 奶蛙表情包等），见项目 notes `naiwa-q/ip-note.md`。旧的 `NaiwaThinking.tsx`（OfferU 托腮底图）不再被 `NaiwaAgent` 使用，文件暂留。**业务代码不直接用这些**，一律经 §16.5 的 `NaiwaAgent`（或团队图 `NaiwaTeam`，同一套像素）。
  - 工作胶囊（`.agent-orb-pill`，`--isl-r-sm` 圆角矩形）：`NaiwaAgent`（composer 档）+ 静态阶段标签，状态全部来自真实事件（`agentWorkingPhase` 的 `naiwa` 字段）；字不扫光、不打字机；换阶段时旧胶囊模糊 + 右滑 + 淡出（`--motion-medium`），新胶囊淡入。

### 16.5 奶蛙动画系统（2026-12-02 Phase 0；2026-12-03 去环重画）

一套状态 / 动效 / 尺寸 / 身份，真实 Agent 与新手教程的脚本回放共用。代码：`components/brand/naiwaAgentModel.ts`（纯数据与映射）、`naiwaPixelArt.ts`（角色与身份色映射，像素精灵条数据仅存档）、`NaiwaAgent.tsx`（唯一渲染件 + `useNaiwaState` 管一次性动作的回落）、`NaiwaTeam.tsx`（多 Agent 团队图）、`NaiwaPresenceLayer.tsx` + `stores/useNaiwaPresenceStore.ts`（画布在场）、`styles/naiwa.css` / `naiwaPresence.css` / `naiwaTeam.css`。预览页 `#/naiwa` 已移除（2026-12-08）；卡片与任务条示例看 `#/cards`。

- **光着的小生物，没有环**（2026-12-03，用户：TapNow 的像素小生物身边没有圈）：`NaiwaAgent` 只渲染像素精灵本身——没有外环、没有底色圆、没有徽标圆点、没有投影（守卫测试）。**身份 = 哪个家人 + 身上一小块身份色**（精灵里的 `i` 格读 `--naiwa-tint`：奶蛙右上斜坡的两格小叶子、其他家人的发夹）；**状态 = 精灵自己的逐帧动作与姿势 + 旁边一个小像素字形**（… 想、? 等你回答、! 等你确认、✓ / 终点旗 完成、× 眼 + 汗滴 出错、zZ 排队、) 在听、速度线 飞）+ 读屏文字。阳光 / 珊瑚只给「!」/ 失败，不做身份色。
- **奶家人**：手画网格——完整档 16×16、头像档 10×10 简化版（LOD）；调色板：五官深色 `#3b2a14`（只给瞳孔 / 嘴 / 闭眼线 / × 眼，身体没有描边）、暖黄 `#f6d84a`、高光 `#fff1a8`、阴影 `#dcae2e`、奶油肚皮 `#fbefc6`、灰褐手脚 `#6b6250`、绿眼 `#74b843`、白、腮红、舌头、汗滴、阳光、薄荷、灰（字形 / 思考云）+ 身份色 `i`。六个成员**共用奶蛙的身体**，只差一个小特征：**奶蛙**（主 Agent，光圆顶）、**奶蛋**（下半身锯齿蛋壳）、**奶兔**（短兔耳）、**奶猫**（三角耳）、**奶鼠**（两侧大圆耳）、**奶豆**（头顶豆芽）。`NaiwaAgent` 不给 `character` 时按 tint 取家人（mint 奶蛙 · sky 奶蛋 · violet 奶兔 · peach 奶猫 · leaf 奶鼠 · rose 奶豆），`naiwaTintFor(sessionId)` 稳定取色。身份色 `--naiwa-tint-*`：mint（`--isl-mint`）/ sky `#5b9cf0` / violet `#9a7cf0` / peach `#f0a35b` / leaf `#7fd65b` / rose `#e07ab8`。只做整数倍缩放（每格 1–4px）、`shape-rendering: crispEdges`。表情 = 每个状态一条横向精灵条（`<defs>` 里每帧画一次，`<use>` 排开），CSS `steps()` 一格一格平移。
- **尺寸四档（整数倍）**：avatar 20 = 10 格 × 2（侧栏会话、步骤行、会话卡头像）· composer 32 = 16 × 2（对话胶囊、聊天活卡头像）· body 32 = 16 × 2（画布身体：身子本身约 12 格 × 2 ≈ 24px，TapNow 式的小而锐；原 48）· guide 64 = 16 × 4（教程气泡、团队图领队）。小于 20 不提供。
- **列表记号 `listMark`**（唯一的例外，照 TapNow 侧栏；只给「一行一个 Agent」的列表头像——侧栏会话行、团队图 compact 行；画布、对话、卡片里的精灵永远光着）：等你（asking / approval）= 身份色虚线环 + 右上身份色「?」小圆标；出错 = 珊瑚虚线环 + 「!」；在做（working / thinking / listening / moving / placing）= 270° 身份色实线弧；做完 / 空闲 / 停止 / 排队 = 精灵灰下去（去饱和 62%），没有环。函数 `naiwaListMark(state)`。
- **状态**（脸 · 字形 · 节奏）：
  - `idle` 呆呆正视、轻点头（整格上下）+ 4.8s 眨眼一次 · — · 循环；`queued` 闭眼下沉一格、zZ 一大一小交替（2 × 800ms）· 静止；`listening` 睁大眼（白高光）、嘴「o」、点头，右侧声波 ) · 循环；`thinking` 托腮、往左上看 → 眨眼 → 往右上看、嘴歪，右上灰色像素思考云里的点一个一个加；身子以脚为轴往云的方向歪 12° 再站直（3.6s）· 循环；`working` 眼皮压下来专注、拿一支身份色笔头的像素画笔在棋盘格小图上涂、忙碌小跳（8 × 200ms）· 循环。
  - `moving` 蹲 → 拉长冲出 + 速度线、瞳孔看飞去的方向 → 回正（6 × 104ms = 520ms）；身体按 `--naiwa-flight` 弹簧平移 520ms 并留一条淡出的白色点线轨迹；到达前播落地（压扁 → 拉长 → 站好）。`placing` 压扁 → 弹起 → 眨眼（5 × 105ms）· 一次（回到进入前）。
  - `asking` 一大一小的眼、歪嘴、挠头 + 白色「?」· 静止；`approval` 压低的斜眉 + 抱臂 + 阳光「!」· 静止（静止本身就是「卡住等你」的信号）。
  - `done` 瞪眼一下 → 笑眯眼张嘴大笑跳起、腮红、两边像素星星、举起黑白格终点旗（头像档是薄荷 ✓）→ 落地压扁 → 停在笑脸（6 × 96ms）· 一次，1.6s 后 `useNaiwaState` 回 idle；`error` × 眼、波浪嘴、一滴汗 · 静止；`stopped` 闭眼下沉、去饱和 · 静止。
  - 小尺寸（LOD）：20px 用 10 格简化版——眼睛 2×1（绿 + 瞳孔），闭眼 / 笑眼一横，出错 > <，嘴 1–2 格；字形用更小的头像档版本。
  - 状态切换用缓动：120 / 200 / 320ms（craft token）；弹簧只给飞行。渲染件自己不计时，一次性动作由 `useNaiwaState` 回落。
- **映射**：对话胶囊 `agentWorkingPhase().naiwa`（问 → asking、批 → approval、停 → stopped、其余按阶段 thinking / working）；聊天活卡头像同一映射（本轮在等审批时 → approval）；画布会话卡 `naiwaStateFromSessionStatus`；侧栏会话行 `naiwaStateForSessionRow`（运行 working、未读 done、等审批 approval），带 `listMark`。
- **团队图 `NaiwaTeam`**（照 TapNow Super Agent 的多 Agent 组织图）：戴金色像素小王冠的奶蛙是领队（`leader`），实线弯弧连到一条「任务条」（领队把什么拆给了大家 + 「2 在做 · 1 等你」），再分给下面一排家人（名字用身份色、下面一行职责）；某个家人还要把结果交给下一位时用**点线**连到第二排。两种用法：`full` = 多 Agent 的空状态（空会话时画布上有活动中的 Agent 会话卡，`AgentEmptyState` 的标志换成团队图）；`compact` = 侧栏「总台」下的一行（领队 + 短横线 + 家人小头像，头像带 `listMark`，末尾一句摘要）。成员来自 `naiwaTeamModel.ts`：画布上活动中的 Agent 会话卡（`useCanvasAgentStore.live`：running → working、待批 → approval、queued、error；做完 / 停止的不进团队），按卡片 id 稳定取家人（跳过 mint，不出现第二只奶蛙）；领队 = 对话面板里的主 Agent。只画排布和连线，不计时、不编造状态。
- **画布在场**（TapNow 式，`NaiwaPresenceLayer` 挂在 `.workflow-world` 里随平移缩放）：32px 像素身体**站在目标节点的右上角上**——小脚踩在节点上沿、身子一半伸出右边；瞳孔看着它正在处理的节点中心（飞行时看飞去的方向）；从节点后升起 320ms，不是淡入；身体按 1/缩放反缩放并夹在 0.6–2.5 倍。**防重叠**：同一节点上的第 k 个 Agent 沿上沿往左排成一小串（每个让出 0.8 个身位、再高 4px），只有第一个显示 caption 与思考气泡。领队戴王冠；`handoff(from, to)` 时从领队身上拉一条白色点线到接手的家人，点沿线流动 1.6s 后淡出。头顶一句思考气泡（thinking / working，`thought` 给数组则每 3s 换一句）；旁边一行 caption（`--isl-card` 实底、发丝线、`--isl-r-sm`，working / thinking 时字上慢扫光）；进度只在 working / placing：**有内容**的节点画目标外 5px 的蛇形描边（两条身份色短线从奶蛙所在的右上角出发、在左下角会合；有进度时为确定描边），**空白**节点改画内部低对比微光骨架；`bracket` 时框四角身份色 L 角标。读屏：每个 Agent 一条 `role=status` 的「名字：caption」。数据只来自 `useNaiwaPresenceStore`（`upsert / moveTo / patch / handoff / remove / clear`），不模拟光标、不编造进度。
- **「<名字> 等你确认」**（2026-12-03，照 TapNow）：画布会话卡的确认（`useCanvasAgentStore.live[card].approval`）经 `components/workflow/CanvasAgentPresenceBridge.tsx`（挂在 `WorkflowWorkspace`）投影成在场 Agent——家人按卡片 id 取（与团队图同一份 `naiwaCanvasMember`），站在确认落到的节点上（`approval.targetNodeId` = 命令参数里第一个还在画布上的 nodeId / nodeIds / targetNodeId，`approvalTargetNodeId()`），否则站在本轮最新产物上，否则站在会话卡上。等待的节点外 3px 一圈 1.5px 阳光细框（`naiwa-presence__waiting`，静止不呼吸）；奶家人右边、从节点上沿往下挂一张 floating 材质的小卡（画在屏幕层：portal 到 body、`position: fixed`、z 120，跟着世界层里的锚点走、固定大小，不被节点工具条 / 提示词条盖住；`approvalCardAnchor`）：头像 +「<名字> 等你确认」（提问时「在问你」）+ ×（收起成 caption 上的「· 打开」，Esc 同），一句要确认什么、一行费用 / 原因，三个按钮 **先不 / 改一下 / 确认**（主按钮薄荷；预算门挡住时中性「去看看」）。按钮只调 `useNaiwaPresenceStore.registerApproval` 登记的处理函数（`runNaiwaApproval`），画布桥登记的是 `decideCanvasAgentApproval`（与 Drawer 确认卡、会话卡同一入口，不绕过预算门），「改一下」在 Drawer 里打开这个会话；没有登记时按钮禁用。同一节点只有第一个等待的 Agent 挂卡，排队一步 `NAIWA_SLOT_STEP` = 1.25 个身位（道具伸出框外不再戳进前一只）。`live` 按卡片 id 存并带 `projectId`：团队图、协调条、HUD、在场层都只看当前画布（`canvasLiveFor` / `canvasLiveBelongsTo`）。做完的停 2.4s 笑脸后离场，出错停 6s。守卫 `tests/naiwaCanvasApproval.test.tsx`。
- **新手示例「用奶蛙做一个 LOGO」**（2026-12-04，`components/workflow/naiFamilySampleLogoTrack.ts`）：奶家人新手教程的一条轨，与零费示例轨同一套机器——向导卡与顶部进度胶囊（`useNaiFamilyChoreographyStore`，进度：上传照片 · 问 Agent · 确认 · 三选一 · 封面 / 导出）、奶蛙在场与「等你确认」卡（`useNaiwaPresenceStore`，教程登记自己的确认处理函数）、三个结果 = 一个首图节点 + `metadata.alternates`（`WorkflowAlternatesStack` 斜叠卡）。画布上只有「示例 · 上传的奶蛙照片」（用户自己的照片，`public/assets/samples/naiwa-logo/`）。步骤：① 上传照片（已在画布上）→ ② 问 Agent：向导卡里引号显示「把奶蛙做成极简黑白 logo」，发送 / Tab → 奶蛙站上照片 thinking（思考气泡：找轮廓 / 去掉颜色 / 留下眼睛），1.6s 后空白结果节点「示例 · 奶蛙 logo」出现并连线，奶蛙飞过去 working（空白节点微光骨架）→ ③ 1.8s 后停下「等你确认」：出 3 个 logo 方案？「示例 · 结果是预先做好的，不调用模型、不花钱」；先不 / 改一下只说明不前进，确认（或 Tab）→ ④ 三张（呆脸 / 托腮 / 大笑，用户自己的 logo）进斜叠卡，悬停散开、「3 张」展开、「设为首图」即选定（或「就用这张」）→ 旁边加「示例 · 深色背景版」（同一张 logo 的白线透明底副本，给深色画布用）→ ⑤「设为项目封面」（`metadata.projectCover`，首页预览优先用它）/「导出」（`saveMediaUrl` 原图）→ 做好了（导入我的照片 / 关闭）。全程脚本回放、不调用模型；节点、结果、确认卡都写「示例」。重新打开已走完的示例画布直接停在对应步骤；关掉向导收走奶蛙与进度。空画布的「打开示例」与首页示例是同一份 `buildSampleCanvasSeed`。守卫 `tests/sampleLogoTutorial.test.tsx`。**完整规格（故事、步骤、取景规则、不花钱、示例标签、减弱动效、键盘）见 [tutorial-spec.md](./tutorial-spec.md)。**
- **logo**（2026-12-04 改回）：logo 是**用户自己的奶蛙原画**（托腮、绿眼圈的暖黄奶蛙），**不用像素画做 logo**——12-03 的像素 logo（87ace5f0）已撤回。`public/favicon.png`（256）、`favicon.ico`、`extension/icons/*`、`src-tauri/icons/*` 与 87ace5f0 之前的原图逐字节一致；`apple-touch-icon.png`（180，`#0a0a0b` 深底）与 `logo-64.png` 是 favicon.png 的平滑（Lanczos）缩小。产品里每个 logo 位（顶栏、画布 logo 菜单、项目侧栏头、抽屉头、首页侧栏与「展开侧栏」）都用 `utils/brandLogo.ts` 的 `brandLogoImg(px)`：`srcset` 64w / 256w + 按位置宽度给 `sizes`，浏览器挑够用的那张，不用 `image-rendering: pixelated`，原图线条保持平滑清晰。守卫 `tests/naiwaAgentSystem.test.tsx` 按 `tests/fixtures/brandLogoHashes.json` 比对哈希，并检查 logo 位不用 `NaiwaPixel` / `NaiwaAgent`。
- **减弱动效**：所有循环停止，精灵停在每个状态最好认的一帧（`NaiwaStrip.rest`：done 笑脸、thinking 往上看、working 专注）；思考不歪头；身体不升起、不平移；caption 不扫光、无轨迹；交接点线静止；蛇形描边改为静态整圈，微光改为静态浅底。

## 17. Craft 语言（只有暗色，2026-12-03；取代 ZZZ 细节词汇）

2026-12-03 用户判定 ZZZ 尝试失败：它学到的是表面特征（切角、斜切、机械纹理、霓虹描边、3px 硬偏移阴影、等大卡片、同一条机械缓动），不是设计能力。新语言：**Less, but more crafted**——Spatial（空间错落）、Organic（连续曲线）、Quiet（功能强、界面静）、Alive（真实的交互生命力）。参考分工：TapNow = 结构与克制、空间画布、浮动工具；Hark = 聊天版式、composer、渐进披露、折叠回执；zenless.tools = 构图、尺度对比、节奏（不学游戏按钮）；Apple HIG = 同心圆角、材质分层、字体、动效。研究笔记在项目 notes `visual-craft/research.md`。Token 在 `styles/craft.css`（`appMain.tsx` 最后引入），守卫 `tests/visualCraft.test.ts`。

**参考分工（2026-12-06 用户改方向，取代上段「TapNow = 空间画布」）**：照原作 1:1 复刻时，先看这一块归谁——

| 部分 | 照谁 | 说明 |
| --- | --- | --- |
| Agent 工具运行（画布 Agent 面板的问答卡、步骤行、会话迷你卡） | **TapNow** | 结构、字号、颜色照 TapNow 录屏帧 |
| 画布与节点（工具条、选中 / 把手、节点卡、提示词条、编组框） | **LibTV** | 不再照 TapNow；TapNow 画布项（审计 C01 / C02 等）停做 |
| Agent 返回的素材与媒体（链接卡、图片 / 视频结果） | **Hark** | 同主聊天 |
| 主聊天页（气泡、composer、回到最新、分隔） | **Hark** | 不变 |
| 多 Agent 小人的样式与交互（跟手、停、飞、派活） | **TapNow** | 但造型永远是用户的奶蛙原画（§16.4 / §16.5），**不描 TapNow 的小人** |

胶囊：参考原作在哪里用胶囊 / 圆，复刻就用 `border-radius: 999px`；参考没用的地方仍是圆角矩形阶梯。

| 维度 | 规则 | Token |
| --- | --- | --- |
| 几何 | 圆角阶梯 6 / 10 / 14 / 20 / 28px；**同心**：内层圆角 = 外层圆角 − 内边距（composer 20 − 8 → 主按钮 12；预览卡 20 − 10 → 内框 10）；默认圆角矩形；**胶囊（`999px`）只在参考原作用胶囊 / 圆的地方用**（2026-12-06 用户「可以做胶囊」，取代此前「不是胶囊」；见下方参考分工），其余照旧不自创胶囊；圆给头像 / 状态点 / 参考里的圆形按钮 | `--craft-r-xs/sm/md/lg/xl` |
| 节奏 | 4pt：4 / 8 / 12 / 16 / 24 / 32 / 48 / 72 | `--craft-s-1…8` |
| 字体 | meta 11 · small 12 · body 13 · read 15 · title 17 · display 28 · hero 40；**每屏一个 display**；display 字距 −0.02em；不用斜体、不用 800 粗体做标签 | `--craft-t-*` |
| 材质 | 三层：**content**（实底 `#111215`，作品所在）→ **tools**（贴着内容的工具：composer、工具条，84% 半透明 + blur 18 + 内高光）→ **floating**（菜单、popover、节点工具条、对话框，92% + 长软阴影）；减弱透明度 / 高对比时落回实底 | `--craft-content` / `--craft-tools-*` / `--craft-float-*` |
| 状态 | hover / 选中 / 按下 = 白色 5% / 8% / 11% 填充，不加边框、不发光；焦点 = 2px 底色间隙 + 2px 薄荷环 | `--craft-hover/selected/pressed/focus` |
| 动效 | 120ms（hover / press）· 200ms（菜单、工具条出现：淡入 + 上移 4px）· 320ms（composer 伸缩、面板、选中移动）· 520ms（镜头、选择带、Agent 飞行）；UI 用 ease-out `cubic-bezier(.22,1,.36,1)`，往返用 ease-in-out；**弹簧只给空间运动**（`--spring-smooth` / `--spring-expressive`）；`prefers-reduced-motion` 全部归零 | `--craft-d-1…4`、`--craft-ease-*`、`--craft-spring*` |
| 图标 | 16px（行内 14px），描边 1.75 | `--craft-icon*` |

规则：
- **构图先于装饰**：每屏一个焦点（首页 = 选中项目的作品预览卡；聊天 = 对话流；画布 = 作品），用尺度对比（选中缩略 1.14×、display 28 对 meta 11）和留白分主次，不用一排等大卡片。
- **少一层容器**：信息靠字号、颜色深浅与间距分组，不靠卡片和分隔线（首页预览卡的项目概况 = 卡底渐变上的一行数字，不是四张小卡）。
- 侧栏是**平的 chrome 平面**（无卡片、无边框），深度留给工作台。
- 强调色只做填充、选中、进度与细线；强调底上的字一律黑（`--isl-on-accent`）；文字对比度 ≥ AA。
- 禁止回到：`clip-path` 切角、`skewX` 斜切 UI、硬偏移阴影、半调纹理、斜体粗标签、统一机械缓动（守卫）。
- 奶蛙仍是唯一的吉祥物；画布上的 Agent 在场由真实执行事件驱动（§16.5）。
- **首页项目预览 = 画布小地图**（2026-12-04 用户：「学习一下 TapNow，小地图但是展示了节点连线更具体和细节」；取代下面一条里的「大封面」）：大卡与「最近」148×92 小格都画项目**最近改过的那张画布**的小地图（`components/home/CanvasMiniPreview.tsx` + 纯计算 `miniPreviewPlan.ts`）——节点按真实位置等比缩进（contain，留白 10% / 12%，不裁切，单节点最多放大 1.25×）；圆角节点框 + hairline 描边，图片 / 视频节点填真缩略图（视频用封面帧，不自动播放），文字节点画薄荷竖线 + 至多 3 行摘录（卡宽 < 520px 时不画字），候选（alternates）在节点后叠出纸边，没成片的视频节点右上角一个小播放三角；连线和画布同一条公式（右缘中点 → 左缘中点的 S 形贝塞尔，浅灰 1.5px，两端端口圆点）；点阵底（20 单位间距、白 11%）。示例格画做完的示例（照片 → logo，另两张原画是叠卡），原画原样、**不加任何滤镜**；空画布 = 实线 hairline 空框 +「空画布 / 打开后从一句话或一张图开始」。静态 SVG（不挂真画布），按图 memo，缩略图进视野才读，LOD：大卡最多 160 个节点 / 60 张缩略图，小格 40 / 12。**模糊只用在副本上**（TapNow 同款，节点、连线、点阵永远清晰）：卡内「封面雾」= 封面放大 1.4×、`blur(36px) brightness(.55)`、42% 不透明（示例取照片，不糊 logo 原画）；整页背景 = 小地图（只有带图的节点块）的全幅模糊副本（`blur(56px) brightness(.75)`、60%），不再是一张放大的封面；减弱透明度 / 高对比时都不显示。点卡片 = 打开（整卡一个按钮，回车 / 空格可用，读屏念「打开画布：<名称>」），悬停或键盘聚焦时卡片底边出现「打开画布 →」；焦点环画在卡内（卡片裁切外圈）。
- **首页 content-first**（2026-12-03）：焦点 = 选中作品的 16:9 大封面（列宽与屏高联动，标题 / 输入框 / 「最近」与它共用一根左缘）；事实是标题旁的一行字，不叠在作品上；「最近」148×92 封面 + 完整标题（≈1:5 尺度对比）；拖放整页可接、只在拖动时出现实线薄荷内边提示；全站不用虚线边框（拖动中的提示除外）。

### 17.8 Optical alignment（光学对齐，不是代码对齐）

用 `optical.py`（项目 notes 的 craft-tools）实测按钮截图的**墨迹重心**与几何中心的偏差，> 0.5px 就修：
- **按视觉质量居中**：不对称字形（纸飞机发送、播放 ▶、箭头 →、外链 ↗）按墨迹重心反向平移，不按 viewBox 居中。纸飞机重心偏右上 (+0.7, −1.2)px → `translate(-0.75px, 1px)`；▶ 向右 1/12 字宽；→ / ↗ 各 0.5px。
- **偶数边长**：图标按钮 28 / 32 / 36px，16px 图标落整像素；不出现 29 / 33 / 37 这样的奇数盒子（半像素糊边）。按钮一律 `display: inline-grid; place-items: center; padding: 0`。
- **图标 + 文字行**：文字与 16px 图标共享光学中线——不省略的标签用 `text-box: trim-both cap alphabetic`（裁到大写高 / 字母基线）；会省略的标签（`overflow: hidden`）不裁字框（否则剪掉下伸部），改用 `line-height: 16px` 与盒子居中。
- **不均匀内边距补偿**：左侧是轻元素（6px 状态点、细图标）时左内边距比右少 2px（状态指示 10 / 12）；左图标右箭头的 chip 两侧各留同样的**视觉**空白而不是同样的 padding。
- **圆与方的过冲**：同一行里圆形（头像、状态点）比方形大 ~6–8% 才显得一样大（12px 方块 ↔ 13px 圆）；三角形 / 菱形的尖角越过对齐线 1px。
- **大写高对齐**：行内标题和旁边的图标按 cap-height 对齐，不按行盒对齐；中文用字面框中线。

### 17.9 Responsive（弹性布局）

- 检查宽度：**375 / 768 / 1024 / 1280 / 1440 / 1920**（`shot.py` 已加 375×812、768×1024、1024×768）。
- 布局用 flex / grid 与 `minmax()`，尺寸用 `clamp()`（如空会话标题 `clamp(22px, 1.2vw + 14px, 28px)`），不在各断点写死像素。
- 组件按**自身容器**变形：聊天列 `container: chatcol / inline-size`，≤ 520px 时 composer 变两行（输入在上、工具在下，发送靠右）；不按视口宽度猜组件宽度。
- 视口断点只管页面级位置：聊天页「素材与连接」状态 ≥ 1360px 在中栏左侧与 composer 同一行；< 1360px 贴在 composer 上沿、与中栏左缘对齐（`max(24px, (100% − 680px) / 2)`），消息列底部让出一行；< 600px composer 两行时随之上移。
- 弹出层宽度 `min(300px, 100vw − 24px)`，任何宽度都不出屏；触控（`hover: none`）下悬停才出现的操作常显。

### 17.10 聊天工具卡（Hark 式，2026-12-03）

`styles/harkToolCards.css`；预览页 `#/cards`（`components/agent/ChatCardsGallery.tsx`，示例数据）。
- 线程是安静的文字气泡；不是正文的东西（工具过程、表格、代码、照片、审批、提问）都是自己的卡，不混进段落。
- **一轮工具调用 = 一张活卡**：32px 奶蛙头像 + 一句状态（当前步名称）+ 当前在做什么（当前步摘要）+ 用时；多步时「第 k / N 步 ›」按需展开；停止接现有 abort。结束后收成**一行收据**（单步写工具名），可展开看每一步与原始数据。
- **同一时刻一个状态**：活卡是本轮最后一个元素时不再显示「思考中」胶囊；否则只有奶蛙 + 三个打字点（文字标签给读屏）。
- **审批卡**：中性 floating 描边（不用紫色 / `--state-think`），薄荷只给主按钮；「拒绝」「本会话总是允许」是文字按钮；主按钮标签原地变化（允许 → 处理中…）。
- **提问卡**是最后一个元素、短；选项是安静的行（填充态，无描边），选中键帽薄荷。
- 表格 / 代码是 content-raised 卡（标题行 + 内容），附件在正文之后，多张照片叠放（`ImageFan`）。

### 17.11 次级页面：well + 安静行（Hark 式，2026-12-03）

`styles/connections.css` + `components/agent/ConnectionRow.tsx`；连接页、Agent 资产、Skill Hub、设置 / 模型映射共用。
- 一组信息 = **一个 well**（content-raised 实底、20px 外圆角、4px 内边、1px 内描边），不是一张功能一张卡；组名是 11px 幽灵色小标签，不另起卡头。
- well 里是**安静行**：状态点（8px；薄荷 = 在用、琥珀 = 需要注意、空心环 = 未配置、灰 = 关）· 名字（13 / 600）· 一行状态（12，省略）· **一个动作**（32px 填充态圆角矩形，16 − 8 = 8 同心）；更多说明、步骤、原始值收在行内「详情 ›」里按需展开（`aria-expanded` + `hidden`，内容仍在 DOM 里可搜索），展开处与名字左缘对齐（14 + 8 + 12 = 34）。
- 行没有描边；悬停 / 展开 = 白 5% 填充。点永远配文字状态，不单靠颜色。
- 页面标题、组标签、状态点、脚注共用一根左缘（well 4 + 行 14 = 18px）。
- 行宽按 **well 自身容器**变形：≤ 440px 时动作落到状态下一行、与名字左对齐。
- 落地：连接页（两组 well）、设置 AI 服务列表与浏览器插件、模型映射（整行即展开钮）、安全页开关行、Skill Hub（Skill = 行，来源 / 收藏 / 「…」悬停才出现）、素材库空态、聊天「素材与连接」浮层（无描边、按间距分组）。

## Canvas-first Agent（规划中）

> **状态：设计目标（2026-11-24 用户确认的新方向），绝大部分未实现。** 本节定义 Agent 进入画布后的对象、交互与视觉；实现时只复用上文 token，不新增色相。下表区分已有基础与目标，对外口径仍以 [SUPPORT_MATRIX.md](../../SUPPORT_MATRIX.md) 为准。代码落点与“不要构建”清单见 [AGENTS.md §1、§3.1](../../AGENTS.md)。

**定位**：Iris — An infinite canvas for human and agent creation. / 人与 Agent 共同创作的无限画布。用户在哪里创作，Agent 就在哪里工作。Canvas 是默认工作区；Agent 是画布里与图片 / 视频 / 文档平级的节点；Right Drawer 是画布上某个对话的详情视图（可关闭），不是唯一入口；Agent 视图 = Agent Workbench，是**同一个** session / Run 的放大执行视图；Cut 是时间视图。三者（空间 / 执行 / 时间）共享一套 session、素材引用、run 记录与工程产物，不是严格流水线：Cut 也能发起 Agent 任务，结果回到同一份状态。

| 能力 | 已实现的基础（代码里已有） | 规划中 |
| --- | --- | --- |
| 对话 | Right Drawer 里的内置 Agent 对话（§9.4、§16.2）；轮次时间轴与「回到最新消息」（`agentConversationNavModel.ts`） | 画布内 Agent Session 节点、Turn Card 投影、Drawer ↔ 卡片双向定位 |
| 上下文 | @ 引用浮层与 chip（`AgentReferenceChip` / `AgentReferencePreview`）；画布编组「添加到 Agent」（`pushAgentGroup`） | 选中即开聊、连线即上下文、剪线移除、Context Card |
| 审批 / 预算 | 确认卡、计划卡、提问卡（§11.2）；spend / delete 硬闸 | 并行 Agent 共用的预算 / 审批条 |
| 形象 | 奶蛙动画系统（§16.5）：光着的像素奶家人（无环）、列表记号、团队图、画布在场身体 | 并行 Agent 接入在场层（会话写入事件驱动） |
| 执行视图 | Agent 页 = 连接与状态（§16.4） | Agent Workbench |
| 时间视图 | Cut 剪辑器、浏览器内导出（§16.3） | 作品上的区间评论 → 精准返工 |

### A. 画布上的四种对象

| 对象 | 默认外观（静止） | 选中 / 悬停时出现 | 数据 |
| --- | --- | --- | --- |
| **Agent Session** | 一张对话卡：最新结论或输入框 | 模型 + Skill 胶囊、绑定素材的连线高亮、展开 / 打开工作台 | 绑定内置 Runtime 的 session id；素材 refs；模型；Skill |
| **Turn Card** | 某一轮的结论片段（标题 + 1–3 行） | 「在对话中定位」、分叉、钉成 Context Card | 只存 `sessionId + turnId` + 布局（位置、折叠）；**没有第二份消息库**。点卡 → Drawer 滚到该轮并高亮；Drawer 里点轮次 → 画布平移到该卡（smooth） |
| **Context Card** | 短标题 + 已确认的结论 | 来源 chips（缩略 + 名称 + `@rev`）、「继续讨论」 | 用户 Commit 才生成；可被其他对话 @ 引用（数据形状见 D） |
| **Artifact / Project** | 内容本身（图、视频帧、文档首屏、代码工程预览） | 版本条、来源线、操作行 | artifact id + version；`CodeProjectNode`：workspace ref、entrypoint、renderer（`html` / `remotion` / `external`）、revision、preview / rendered artifact ids |

Storyboard 不再是独立子视图：分镜作为结构化 Storyboard 节点落在画布上（属于 Artifact），分镜 / 逆向能力保留为 Skill / 工具。

### B. 六个核心交互

| # | 交互 | 行为 | 前瞻分镜（概念稿，仓库外维护，未提交图片） |
| --- | --- | --- | --- |
| 01 | **随处召唤 Agent** | 双击空白处或快捷键 → 原地出现行内输入框（composer 同款，§11.3）；Agent 自行选择搜索 / 分析 / 写代码 / 生成；付费动作仍出计划卡 | 空白画布上一只小奶蛙 + 一行输入框，光标闪烁 |
| 02 | **选中素材 → 开始讨论** | 框选 / 多选节点 → 「用这些开始讨论」；复用 @ 引用与批量选择 chip。素材到 Session 的连线 = 上下文；剪断连线即移除。上下文只含连线 / 选中的对象，不读整张画布 | 三张素材卡被框选，三条细线汇入一张新对话卡，卡顶一排 chips |
| 03 | **产物在对话旁生长** | 新产物自动布局在对话卡附近，带出处线（provenance）；**只给新对象找位置，绝不移动用户摆过的节点**；落定用 expressive 弹簧一次（§14.6） | 对话卡右侧依次长出两张图、一段视频，细线指回产生它们的那一轮 |
| 04 | **从任意一轮分叉** | Turn Card 或 Drawer 里任一轮「从这里分叉」→ 新分支，可换模型 / Skill / 做法。Runtime 支持原生 session fork 时用原生分叉；不支持时新建 session 并以选中的历史作种子——两者在分支头部明确标注（「原生分叉」/「以历史为种子的新会话」），不假装等价 | 一张 Turn Card 下方分出 A / B 两条泳道，B 的头部换了模型胶囊 |
| 05 | **重任务从 Canvas 无缝展开到 Workbench** | 卡片上「打开工作台」→ 切到 Agent 视图，打开**同一** session / Run，不重发消息、不重选 Skill；返回画布时卡片停在原位、状态同步 | 一张代码工程卡放大成全屏工作台，左对话右预览 |
| 06 | **直接在作品上评论** | 在产物上做区间评论（见 F），按产物来源路由返工 | 视频卡时间条上框出 00:06–00:09，旁边一条批注气泡 |

05 的分工：

| 留在画布（in-canvas） | 进入 Workbench |
| --- | --- |
| 简短问答、单张图 / 单段视频生成、看结论、分叉、Commit 上下文 | 完整对话、计划、实时工程预览、逐帧检查、终端 / 工具日志、源码 diff、参数、渲染、长任务、预算、审批 |

### C. Agent 节点三态

| 状态 | 外观 | 进入 / 退出 |
| --- | --- | --- |
| **收起：结论卡** | 节点卡（§11.1）：最新结论 2–4 行；运行中左上 20px 奶蛙 | 默认；点外部收回 |
| **原地展开：对话** | 固定尺寸的嵌入对话（提案：宽 360、高 480 世界坐标单位，随缩放等比；不随消息增长）；底部 composer | 双击或「展开」；Esc 收起 |
| **聚焦：Workbench** | 切到 Agent 视图（见 E） | 「打开工作台」；返回键回到画布原位 |

**滚轮规则**：嵌入对话**未选中**时滚轮缩放 / 平移画布；**选中后**滚轮只滚动消息列表，到顶 / 到底不把滚动传给画布。消息正文实底（§9.1 第 1 层），不上玻璃。

### D. 安静卡片规则与上下文绑定（参照 Eden：卡片就是内容）

- 默认**不显示**：徽标、模型名、时间戳、版本号、来源列表、按钮行。这些只在选中 / 悬停时出现（snappy 淡入，§14.3），离开后收起。
- 例外：真实状态必须一直可见——运行中（奶蛙）、失败（`XCircle` + 文字）、待批准（阳光 `ShieldQuestion`），用图标 + 文字，不只靠颜色。
- 连线：上下文线用 `--isl-edge`，选中时 `--isl-edge-mint`；出处线比上下文线更淡（`--isl-border`），悬停产物时才加深。Workflow 执行连线保持原意，不与上下文线混用。
- Context Card 数据形状（沿用原「拓展 UI §6」）：

  ```ts
  interface CanvasContextCard {
    id: string;
    projectId: string;
    sessionRef?: string;
    turnId?: string;
    runId?: string;
    sources: Array<{ kind: 'node' | 'artifact' | 'document' | 'shot'; id: string; revision?: number }>;
    summary?: string;
    outputRefs: string[];
  }
  ```

- **绑定范围可见**：选中 Session / Context Card 时，来源外包一圈上下文范围（薄荷 38% 细边 + 4.5% 底，标签「只含连线绑定的 N 个素材 · 模型不读整张画布」）；范围外节点 hover 显示 `EyeOff 未绑定`。不提供“和整张画布聊天”。
- **实时引用 vs 冻结快照**：实时 = 薄荷实线 + `Radio 实时`、跟随最新 revision；冻结 = ink-ghost 双线 + `Snowflake` + `快照 @r12`，由某次 Run 开跑时锁定；源已更新时出阳光 tag「源已到 r14」+「用最新版重跑」（仍走计划卡审批）。快照不用虚线（虚线留给 `.isl-soon` 与占位）。

### E. 并行 Agent 与 Workbench 布局

**并行 Agent**：一个 session 可把工作拆给多个并发 Agent。每个子 Agent 以 §16.5 的在场身体站在它负责的节点上沿，用家人 + 身份色（`--naiwa-tint-*`）区分，没有环；**奶蛙本身不改色、不改造型**（§16.4）。画布底部（或 Session 卡下沿）一条共享的预算 / 审批条：已用（薄荷）、待批准预估（阳光斜纹）、待批准数量、全部暂停。（2026-11-13 归档的“多 Agent 光标 / 子 Agent 色”从未实现，本条是新的规划。）

**Workbench**（Agent 视图，规划中）：

- 默认**两栏**：左对话（同一 session 的完整对话、计划卡、审批卡；宽 `minmax(320px, 38%)`），右实时工程预览（代码工程 iframe 预览 / 渲染结果 / 视频帧，带时间条与帧步进）。
- **渐进披露**：Skill、历史、文件、终端 / 工具日志、源码 diff、参数、渲染队列都收在右栏顶部的分段标签或底部抽屉里，默认收起；只在相关时自动打开（如出现 diff 时提示「查看改动」），不同时铺开。
- 顶部：session 标题、模型 + Skill 胶囊（只读，沿用画布上的选择）、预算 / 审批条、「回到画布」。原连接 / 状态页内容收进 Workbench 的二级入口，不另占顶栏。
- 弹性布局（§15）：≤ 900px 预览叠到对话上方可切换；≤ 560px 只显示对话 + 「预览」按钮。

### F. 区间评论 UI

- 在产物上选区间：视频 / 动画卡的时间条上拖出一段（薄荷 18% 底 + 两端 2px 把手），图片上框选区域，文档上选中文本。
- 批注气泡（`--isl-card` 实底 + 发丝线）：首行是只读引用 chip `产品宣传片 v2 · 00:06–00:09`，下方输入框；发送时附带 artifact id、version、时间范围（或区域）、project ref。
- 发送前在气泡底部写明返工路径（一行 caption + 图标）：代码生成的产物 →「将修改代码」；GenAI 产物 →「将局部重生成 / 后期处理」（付费仍出计划卡）；已在 Cut 中 →「将用 Cut 编辑工具修改」。
- 返工结果作为新版本出现在原产物版本条上（§11.1），旧版本保留，不覆盖用户已选版本。

### G. 代码动画预览（规划中）

HTML / JS 代码动画在沙箱 iframe 中运行（`srcdoc` / Blob URL，`sandbox="allow-scripts"`，不含 `allow-same-origin`），以 `window.seekToFrame(f)` 协议逐帧定位，供时间条拖动、帧检查与浏览器内导出（WebCodecs / mediabunny / ffmpeg.wasm）。预览框是节点内容（第 1 层，实底），播放控件是媒体叠加控件（§9.2 clear）。

### H. 参考（只作参考，不代表 Iris 已具备或对方具备以下以外的能力；登记见 [references.md](references.md)）

- **Eden**：画布上的对话、产物出现在对话卡旁、从某条回复分叉（[Fork a chat](https://eden.so/help/chat/fork-a-chat/)）。不据此声称 Eden 有逐轮侧栏同步。
- **Slashspace chat node**：节点级模型 / Skill / agent 模式、折叠、分叉、工具审批、在侧栏打开（[文档](https://www.slashspace.ai/docs/nodes/chat-node)）。
- **FLORA FAUNA**：Agent 读取选中的画布对象、创建并连接节点、运行生成（[文档](https://docs.flora.ai/editor/fauna)）。
- **microsoft/Huabu**：开源空间化 Agent 工作区；Question Node、Agent 身份、画布上下文、工具操作（[GitHub](https://github.com/microsoft/Huabu)）。
- **守拙 Shouzhuo-Video-Projects**（CC BY 4.0，署名 @守拙Shouzhuo）：HTML / JS 视频工程、相对事件时间线、`npm run render -- --to 1` 一秒测试渲染（[GitHub](https://github.com/Shouzhuo03/Shouzhuo-Video-Projects)）。

### I. 分期

P0 结构化 Turn Context + 稳定 session refs → P1 画布内 Agent Session、行内输入、从选中素材开始 → P2 每轮投影、Drawer 双向定位、产物就近布局 → P3 分叉、Context Card commit 与上下文连线 → P4 Workbench ↔ 画布会话无缝切换 → P5 Code Project（守拙式 HTML / JS 动画、Hypit 工程预览）→ P6 作品区间评审、精准返工、Cut 与 Resolve 交付。**P0–P2 是第一次有意义的 UX 测试。**

## 拓展 UI（规划中）

> **规划中，均未实现。** 本节是拓展 UI 的概念规范（2026-11-24），与上节「Canvas-first Agent」对齐：原第 6 项「空间化上下文」已并入上节的 Context Card / 分叉，Scene IR 卡、Branch Review 等作为 Artifact 出现在画布上；用于后续实现时对齐视觉与交互；不是现行设计，不能当成已上线功能对外宣称。完整版设计说明与概念稿在仓库外维护，本节是精简版。所有概念复用上文 token，**不新增色相**：内容卡实底无阴影、浮动件玻璃、画布无阴影；审批一律用确认卡（左 3px `--isl-sun`）；"原样保留"用 `Lock` + ink-soft；"新分支 / 新时间线"用 `GitBranch` + 薄荷；分支色 A 蓝 `#3f7fd9` / B 紫 `#7a5cc7` / C 阳光暗 `#b88a00`。

### 「即将推出」标签（`.isl-soon`，提案）

虚线 1.5px `rgba(244,242,236,.38)`、`--isl-r-sm` 圆角、`--isl-ink-soft` 字、前置阳光色 `Sparkles`。只用于预告 / 实验态；不用薄荷或阳光实底，避免和"可按 / 待确认"混淆。产品里对应"实验性"标签。

### 1. 审片台 · Branch Review

- 顶部"原片"源卡（`Film` · 文件名 · 时长 · `Lock 原片不动`）向下分出 2–4 条分支卡；每张：字母方块 + 版本名 + `v1` chip → 16:9 预览 → 指标 chip → 镜头条（每镜一格）→ 时间尺 → "选这版"。
- 多张卡共用一个同步播放头。点某条分支的镜头条 → 薄荷定位针 `MapPin 00:14`，该镜头薄荷描边，其余镜头 `Lock` + 压暗到 55%；只重生成这一个镜头，完成后版本 chip `v1 → v2`，toast"只改了 1 个镜头 · 其余不动"。
- 降级：< 900px 上下叠放；< 560px 只显示当前分支 + "对比"按钮。

### 2. Scene IR 卡（工程压缩卡）

> 与上节的 **Context Card**（用户 Commit 的决定）不是同一对象：Scene IR 卡是一种 Artifact（工程的结构化摘要），可以被 @ 引用、也可以被 Commit 进 Context Card。

- 内容卡：`FileText Scene IR` chip；元数据"工程 · 时长 · fps · 镜头数"；四段——结构（分段色块，宽 = 时长占比）、节奏（每镜一根薄荷柱）、色彩（5 色块）、字幕（轨数 · 条数 · 版式）。
- 底部 `Cpu`"整个工程压成 N tokens，再交给模型"——让人看见模型到底读到了什么。可 @ 进对话，点段展开明细。

### 3. Resolve 桥接

> Resolve 属于可选的本地伴随件（Tauri / 本机 daemon），不在网页版关键路径上；未连接时画布与 Cut 功能不受影响。

- 宿主面板（Workflow Integration，跟随 Resolve 中性灰、弱品牌）：`已连接` + `Eye 只读`；只读扫描清单 Media Pool / Timeline / Fusion 节点树 / 调色节点骨架，逐行 `LoaderCircle → CheckCircle2`；"只调用官方 API 读取 · 不改动原工程"。
- 扫描结果连到画布上的 Scene IR 卡。写入前是审批闸门（确认卡）："写入前，先问你" → `GitBranch` 新建 `Timeline_v2_Agent` / `Lock` 原时间线不改动 / `Layers` 插入段；唯一主按钮"批准写入"；"删掉新时间线即可撤销"。
- 写入后是时间线对照卡（原时间线锁定、新时间线插入段薄荷）。未检测到 Studio / 无项目 / 守护进程未连接各给一个恢复动作，不暴露端口与 token。

### 4. Skill 蒸馏

- 左：过往工程卡汇入中间的蒸馏卡（`FlaskConical`，"来自 N 个工程"）：节奏指纹（镜长柱 + 卡点率）、结构指纹（段落色块）、视觉指纹（色板 + 字幕样张）。
- 右：浮出的新 Skill 卡（玻璃）：名称胶囊 `@我的产品宣传片`（与 composer 的 @ 引用同形态）→ `节奏 ✓ 结构 ✓ 视觉 ✓` → "保存为 Skill"。@ 它发一句话 → 画布出现套用了该 Skill 的新节点。

### 5. 长任务与费用审批队列

- run 状态岛（玻璃 pill）：进度环 + "N 个任务 · 后台运行" + 阳光 chip "N 个待批准"。
- 队列卡：右上今日预算条（薄荷 = 已用，阳光斜纹 = 待批准预估）；每行进度环（排队 `Clock` / 待批准阳光 `CircleDollarSign` / 完成 ✓）+ 模型 · 规格 · 预估费用 · 预计时长 + 动作（取消 / 跳过 · 批准 / 超预算 `Pause 先放着`）。
- 超过阈值或超预算的任务自动进待批准；底部按真实运行位置写：网页版 = 「任务跑在浏览器里 · 关闭页面会中断，提交状态未知的任务先查询再决定」；连接了可选的本地 Iris 守护进程时才写「任务跑在本地守护进程里 · 关掉窗口也会继续」+ `History 可重启恢复`。并行 Agent 共用的预算 / 审批条与本队列是同一份数据（上节 E）。

### 6. 空间化上下文 · Context Card / 对话分叉（已并入上节）

本项已并入「Canvas-first Agent（规划中）」：Context Card 与绑定范围、实时引用 / 冻结快照、数据形状见上节 D；从任意一轮分叉见上节 B-04；钉到画布 = 把确认过的回复 Commit 成 Context Card，回复里的分镜行可掉出成画布上的 Storyboard / 镜头节点（上节 A）。原稿中“始终只有一个主 Agent”“Agent 页只做连接与运行状态”的限定已被新方向取代：一个 session 仍只有一个主 Agent 负责对话，但可以拆出并行子 Agent（上节 E），Agent 视图规划为 Workbench。原分期并入上节 I。
