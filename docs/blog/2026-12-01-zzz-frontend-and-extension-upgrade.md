# 审美纠偏与浏览器扩展重构：把「开发测试壳」做成真正的 ZZZ 漫画工业风创作台

> 日期：2026-12-01  
> 状态：**已实现 & 已验证（单测 171/171 + Web/扩展构建 + Playwright 前后视觉核查）**

## 1. 这次为什么必须动大手术

对着线上版本 `c545a392` 的真实 Playwright 截图与 5 个设计参考站（`zenless.tools`、`zzz-studio.app`、`zzz.mihoyo.com`、`styles.refero.design`、`inspora.design`）并排复盘，问题一针见血——不是「暗色 ZZZ 方向错了」，而是**实现成了半吊子开发测试壳**：

1. **画布起始页（`WorkflowStartScreen` + `WorkflowWorkspace`）**：
   - 未选项目时左侧同时挂着 `ProjectSidebar` 与空白的 `WorkflowSidebar`（「打开一个 Workflow 后可查看图层」），双空黑栏白白吃掉 1440px 视口左侧近 38% 宽度；
   - 三张本地免 Key 卡片直接把工程内部验收术语（`WebCrypto SHA-256 去重`、`校验 allow-scripts 沙箱契约`、`落盘可 Scrub 画布节点`）和 4 行项目符号堆进绿框，下面再倾倒 10 张灰色模板框，视觉像 QA 调试台而不是创作工具。
2. **首页与设置弹窗（`ProjectHome` + `SettingsPanel`）**：
   - 首页立体文件夹用 `color-mix(#c6f432 42%, #1a1c20)` 混出了浑浊泥绿（`#6e8326`）；
   - 设置弹窗固定 `720px` 高度导致空列表时下方 65% 为纯黑空洞，标题残留裸 Emoji（`🔑` / `🔒` / `✅`），部分按钮仍用 `rounded-full` 胶囊，且顶栏导出按钮出现两行折行。
3. **浏览器扩展（`extension/`）**：
   - 视觉停留在旧版暖纸/褐黑 + 彩虹环境光 + `#3ad9c9` 薄荷胶囊，与主站 ZZZ 暗色彻底割裂，暗色下圆底图标对比度偏低；
   - 后台早已写好 `ExtensionBridgeSyncHub`（Companion 心跳、Agent 资产同步计数、Resolve/AE/PR/PS/剪映只读宿主列表），但弹窗和设置页完全没有把这些状态展示出来；
   - 右键菜单在顶层平铺 6 个条目；网页画布未打开时直接报错而不帮用户打开；反推提示词选 Key 未过滤纯视频 Key 且未优先 `isDefault`。

## 2. 正统 ZZZ 漫画工业风 × Refero/Inspora 克制排版落地

我们从 `zenless.tools` 与 `zzz-studio.app` 提取出真正经得起推敲的结构语言，而不是到处贴亮绿边框：

- **去冗余双侧栏**：`WorkflowWorkspace.tsx` 仅在存在 `activeProject` 时挂载 `WorkflowSidebar`，起始页立刻恢复居中与呼吸感。
- **ZZZ Studio 双色斜体标题 + `zenless.tools` 硬件双框展示卡**：`WorkflowStartScreen` 重构为斜切眉标（`IRIS CANVAS · ZERO-KEY READY`）+ 白绿双色粗斜体主标题（`想做点什么？`）+ 暗色双框输入框（聚焦时才点亮 `#c6f432`）+ 3 张带暗斜纹头图、鬼影编号（`01/02/03`）与酸绿角标（`$0 · <1s` / `$0 · <50ms` / `$0 · LIVE`）的本地实跑卡，首屏仅展示 4 张精选模板并附「全部模板 (10)」展开开关；所有 `data-testid`、`[Tab]` 快捷键与真实本地引擎零改动保留。
- **首页炭黑金属文件夹 + 精修设置页**：暗色文件夹改为 `#1e2129` 炭黑金属壳配锐利 `#c6f432` 折口线；设置弹窗改为自适应高度（`min-height: 440px` / `max-height: 760px`），清除全部裸 Emoji 并改用 Lucide 线性图标，统一圆角矩形按钮并加上 `whitespace-nowrap` 杜绝折行。
- **浏览器扩展全面同步升级**：
  - 弹窗与设置页统一为 ZZZ 暗色双框硬件风（顶部 `#c6f432` 酸绿信号带 `IRIS BRIDGE ✦ MEDIA & AGENTS`、高对比双框图标、贴纸主按钮、徽标 `#c6f432`）；
  - 接入 `IRIS_BRIDGE_SYNC_STATUS` + `irisBridgeSyncStateV1`，弹窗与设置页实时展示 Companion 在线态、已同步资产数与创作宿主标签；
  - 右键菜单收拢进单一 `Iris` 父菜单、无打开网页画布时自动新开 `https://iris.avabbbb.com/`、反推选 Key 自动跳过显式不含 `text` 能力的 Key 并优先 `isDefault`。

## 3. 验证记录

- **已验证（单测 + 构建 + 视觉核查）**：
  - `npx vitest run tests/themeZzzDark.test.ts tests/themeZzzDetails.test.ts tests/themeAppleGlass.test.ts tests/creativeWorkbenchTools.test.ts tests/projectHome.test.tsx tests/settingsPanelProviderUi.test.tsx tests/extension`：23 个测试文件 / 171 项测试全绿；
  - `npm run build` + `npm run ext:build` 全绿；
  - Playwright 真实 Chromium 截取首页、画布起始页、设置弹窗、扩展弹窗、扩展设置页 5 张渲染图并逐像素复检（实际抓出并当场修复了设置页顶栏按钮折行问题）。
- **未在本地覆盖（NOT_RUN locally）**：Chrome 商店真机打包安装及真实 Native Messaging 宿主端到端联调（仅单测与 mock 渲染覆盖）；Cloudflare `iris.avabbbb.com` 生产发布（遵循发版闸门，等待用户确认）。
