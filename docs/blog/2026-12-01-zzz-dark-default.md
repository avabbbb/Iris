# 暗色成为默认：在用户自己的布局上，只换组件的「材质」

> 2026-12-01 · 产品与工程复盘 · 状态：**已实现**（token、共享样式、默认主题、守卫测试）；**已验证**（tsc、相关 vitest、guard、docs:check、1440 / 390 截图自查）；**规划中**：组件逐个改用 `.isl-switch` / `.isl-kv` / `.isl-crumbs` 等可选类。

## 用户说了什么

同一天上午浅色刚换成 Apple glass，下午用户把方向定了：**暗色为主**，在 Iris 原有的黑 + 绿上做；组件细节「zzz tools 为主」（zenless.tools），ZZZ Studio 为辅；**布局保持不变**——那是用户自己的布局。浅色 Apple glass 留作备选，奶蛙继续当吉祥物，圆角矩形、不要胶囊的规则继续有效。

这几条约束一起决定了做法：这是一次**材质替换**，不是改版。

## 为什么只动 token 和共享样式

另外两个 Agent 同时在改首页 / 侧栏和聊天。如果「暗色 ZZZ」靠在组件里加 className、调整结构来实现，三方会在同一批文件上冲突，而且用户明确说了不要重排。所以：

1. **默认主题**：`DEFAULT_THEME_MODE = 'dark'`；`index.html` 首帧就是 `data-theme="dark"`，避免白闪。用户存过的选择优先。
2. **调色**：只改 `:root[data-theme='dark']` 的两组变量。页面 `#0a0a0b` → 面 `#141518` → 抬起 `#1c1e22`，卡片 `#1a1c20` 加一条炭黑渐变 token，白色发丝线 9–16%，字 `#f2f3f5` / `#a8adb8`。强调色 `--isl-mint` 从薄荷换成 zenless.tools 的酸性青柠 `#c6f432`，深一档 `#a6d11e` 给 hover / 按下。名字仍叫 `--isl-mint`：上百处引用跟着变，零改名。
3. **细节词汇**：新文件 `styles/zzz.css`，先定义两套主题通用的可选类（`.isl-num`、`.isl-eyebrow`、`.isl-mono`、`.isl-cut`、`.isl-slant`、`.isl-sticker`、`.isl-ring`、`.isl-crumbs`、`.isl-switch`、`.isl-kv`、`.isl-mech`），再用一段暗色块把它们映射到**已有的**共享类名上（首页预览卡切角、首页缩略框斜框、首页主按钮 sticker、分区标题眉标、时间与修订号等宽、侧栏账号头像细白环、聊天左栏连接卡左标签右值、顶栏视图标签的强调下划线）。没有改一行组件结构。

## 三个不那么显然的取舍

**青柠上的字必须是黑的。** 原来的主按钮是 `color: #fff`。白字放在 `#c6f432` 上对比度只有约 1.3:1，等于看不见。我们加了一个 token `--isl-on-accent`（亮白 / 暗黑 `#0a0a0b`），把 index / workflow / generation / composer 里所有「强调底 + 写死白字」的规则改成它。黑字在青柠上 15.4:1，在 `#a6d11e` 上 11.1:1。守卫会扫这几份共享样式，再出现「强调底 + `#fff`」就失败。反过来，用户的另一条规则「不在黑底上用小号青柠正文」，我们只在 DESIGN.md 里写明、靠评审守住：青柠在黑底上对比度其实很高（14:1），这是品味问题，不是对比度问题。

**旧存档里的 `system` 怎么算。** zustand persist 每次写入都会带上当时的默认值 `'system'`，所以几乎每个老用户的存档里都有 `themeMode: 'system'`，分不清是用户选的还是默认写进去的。如果原样保留，「暗色默认」对老用户就不生效。我们选择把持久化版本升到 5，v4 及以前存档里的 `system` 收成 `dark`，明确选过的 `light` / `dark` 原样保留；v5 之后再选的 `system` 会被尊重。代价是：极少数曾经主动选过「跟随系统」、系统又是浅色的用户，会被切到暗色一次，再选一次就会记住。

**ZZZ 的胶囊不学。** zenless.tools 的按钮、下拉、开关全是胶囊，这是它最显眼的形状，但用户上午刚定了「圆角矩形，不要胶囊」。ZZZ 感改由别的东西承担：一个切角、9° 的斜框、斜体微斜的数字和 sticker 主按钮。开关做成圆角矩形轨道 + 圆角方块滑钮。`zzz.css` 里除 `.isl-ring` 之外不允许出现 999 / 50% 圆角，原有的胶囊守卫也照常扫这个文件。

## 动效：机械，而不是弹

ZZZ 的界面像一台设备：hover 抬 2px、边框变亮、强调下划线从左滑入；按下下沉 1px，闪一下强调色就结束。缓动是无过冲的 `cubic-bezier(0.2, 0, 0, 1)`，不用弹簧。`prefers-reduced-motion` 下抬起 / 下沉 / 闪 / 下划线全部关闭；`prefers-reduced-transparency` 与高对比下半调纹理归零。

## 证据

- 守卫：`tests/themeZzzDark.test.ts`（默认暗色、存档优先、v4→v5 迁移、首帧暗色、调色 token、逐层 AA 对比度、主按钮黑字、共享样式里没有「强调底 + 白字」），`tests/themeZzzDetails.test.ts`（斜度 −6°…−8°、斜框 8°…10°、各可选类、开关是圆角矩形、无胶囊、sticker 只给首页主动作、半调 3–5%、机械缓动无过冲、减弱动效 / 透明度、正文不斜）。两者在改动前全部失败。
- 根目录 `npx tsc --noEmit` 0 错误；相关 vitest、`guard:portability`、`guard:module-case`、`docs:check` 通过。main 上 `agentConfirmAndNodeTool`、`agentMemoryNudge`、`browserAgentHarness`、`modelManifestFixture` 的失败早于本次改动，未触碰。
- 截图（项目 notes，1440 与 390）：首页、聊天、画布、连接页。截图里查出并修掉两处：连接页分区头部是直角，盖住了面板圆角，在顶角露出黑缺口（头部改为跟随面板圆角）；聊天左栏连接卡的左右两列之间断线（改为整行发丝线、值右对齐）。

## 还没做的

可选类目前只映射到了少数共享类名上。设置、连接页里的开关和键值行要真正换成 `.isl-switch` / `.isl-kv`，需要动组件，留给拥有这些组件的改动去做，避免和并行工作冲突。
