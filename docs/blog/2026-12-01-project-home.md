# 2026-12-01 Logo 回到首页：为什么项目首页只有一张卡、一条带、一行字

> 状态：**已实现**（`components/home/`、`App.tsx`、`RouterHost.tsx`）；**已验证**＝单测 `tests/projectHome.test.tsx` + 真实浏览器截图（亮 / 暗 × 1440 / 390，含画布 ↔ 首页往返）。规划中的部分在文末单列。

## 问题

在这之前，打开 Iris 直接掉进上次的画布；没有项目时是一个模板墙（起始页）。顶栏的 logo 写着「回到画布」，实际上什么也不改变。用户要的是一个**项目管理优先**的首页：像 TapNow 那样克制、工具感，但用 Iris 自己的暖纸与薄荷，不要案例画廊。

## 我们做了什么

- **路由**：`/` → `#/home`。`#/home` 与 `#/app` 是同一个布局路由下的两个子路由，element 都是同一个 `<App />`，所以来回切换**不重挂载**：右侧 Agent 抽屉里的 `IrisAgentPanel` 在首页只是收起，正在跑的一轮不会被打断。深链（`#/app?project=…`、宿主交接、CLI bootstrap）照旧落在 `#/app`。
- **首页不挂画布**。我们考虑过把画布藏在首页后面以求「秒进」，否决了：画布在 `window` 上注册了 Delete / 方向键等全局快捷键，首页的 ←/→ 会同时推动一张看不见的画布。只隐藏外壳、不挂画布，是更安全的取舍；代价是进入项目时画布要重新挂载（实测本机 <1s）。
- **一个数据源**：选择带、侧栏列表、预览卡全部读 Workflow store；首页只在 `localStorage` 记一个「上次选中」键。没有第二份项目表。
- **示例**：起始页与首页共用 `createSampleCanvasProject`（`buildSampleCanvasSeed` + `createProject` + 首次适配视图），每次打开都是一份新的、节点标题带「示例」的副本。
- **`+` 上传**：走画布同一条 `ingestWorkflowMedia`（同一存储、封面、转码），再 `createProject` 建画布；不另起管线。
- **一句话交给 Agent**：首页输入框会预填建议（项目最近的提示词 / 示例镜头的提示词），但**没改过就不发送**——预填只是建议，避免用户只想「接着做」时意外触发一轮 Agent。改过之后，回车 = 打开项目 + 把这句话交给该项目已有的会话：`IrisAgentPanel` 的 `pendingPrompt` 多了 `autoSend`，等这个项目的连接就绪后走**正常的** `send()`，审批、付费授权、预算闸门一个都不绕。缺文本模型 Key 时只把话留在输入框，并显示现有的「添加 API Key」提示（截图 `landing-roundtrip-3-prompt-handoff-light.png`）。
- **点阵地面**：一张 `<canvas>`，按透明度分桶批量绘制（每帧约 4000 个点、10 次 fill），rAF 节流到 ~15fps，标签页隐藏时停，`prefers-reduced-motion` 时只画一帧。颜色只读 `--isl-ink` / `--isl-mint`，主题切换时重新取色。

## 为什么不那样做

- **不做 TapNow 的模板推荐区**：用户明确说「less is more」。示例只有一个，并明确标「示例」。
- **不新增路由级页面组件**：首页在 App 里渲染，是为了复用同一个 Settings / StudioHub / ConfirmHost，而不是在首页再挂一套。
- **不在首页显示顶栏**：聊天 · 画布 · 连接是「项目里」的概念，首页没有当前项目。

## 证据

- `tests/projectHome.test.tsx`（8 例）：选择带顺序、上次选中恢复与回落、封面不取失败节点、←/→、预填不发送 / 改过才发送、`+` 触发上传、示例副本带标签、logo → `/home`、`/` → `/home`、首页无顶栏。在 `origin/main` 上该文件因模块不存在而失败，本提交后通过。
- 截图：`notes/shots/landing-{light,dark}-{1440,390}.png`、`landing-light-1440-sample.png`、`landing-dark-1440-blank.png`、`landing-light-1440-video.png`、`landing-roundtrip-{1-canvas,2-home,3-prompt-handoff}-light.png`。

## 规划中

- 项目内侧栏（logo 返回首页、新对话 / 搜索 / 素材库、画布与会话列表）——下一个提交。
- 选择带目前最多放 12 个最近项目，完整列表在侧栏；「全部项目」网格页未做。
