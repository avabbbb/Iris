# 节点颜色标签：彩色顶边 → 标题旁 6px 原色圆点（2026-12-10）

> 一句话：节点的 6 种颜色标签 **颜色都不变**，只是不再画在卡片顶上的那条弯弧彩边，而是变成标题图标前的一个 6px 小圆点；悬停、选中时这个点都还在。
> 分支 `fix/node-tag-dot`，基于 main `49452e8b`。只改界面和测试，没有部署、没有发版。

## 先用大白话说清楚

- **颜色标签是什么**：右键节点 →「颜色标签」可以给节点打 6 种颜色（珊瑚红 / 琥珀黄 / 薄荷绿 / 天青蓝 / 暮光紫 / 石板灰）。有些是 Iris 自己打的、有含义：比如模板「三镜头电影感商业广告」里的镜头是琥珀黄，「延长」出来的节点是紫色，「重拍」出来的是琥珀黄。**这些都保留，没动。**
- **原来的问题**：颜色是用 `box-shadow: inset 0 3px 0 色` 画在卡片顶上的。卡片是圆角，所以这条边是一道弯弧，很难看；更糟的是，节点自己的「悬停描边」「选中描边」也是 `box-shadow`，一悬停或一选中，后写的规则把整个 `box-shadow` 换掉，**颜色就没了**——正好是你最想看清它的时候。顺带，打了标签的节点平时连正常的投影都被这条规则顶掉了。
- **现在**：卡片本身和没打标签的节点一模一样（正常发丝线 + 投影，悬停 / 选中走原来的样式），颜色放到标题行最前面的一个小圆点里。圆点是独立元素，跟 `box-shadow` 无关，所以悬停、选中都不会被盖掉。左边图层栏也用同一个点，同大小、同一份色板。

## 改了什么（文件:行，均为本分支上的行号）

| # | 改动 | 位置 |
| --- | --- | --- |
| 1 | 删掉 6 条 `.workflow-node[data-color-tag=…] { box-shadow: inset 0 3px 0 … }`，留一段注释说明改成了圆点 | `styles/tapnowFeatures.css:353-355` |
| 2 | `.workflow-node__color-dot` 改为 6×6px、`border: 0`、`vertical-align: middle`（原来 8px） | `styles/tapnowFeatures.css:389-398` |
| 3 | 新组件 `WorkflowColorTagDot`：读色板取原色，`role="img"` + `aria-label`（如「颜色标签：琥珀黄」/ `Color tag: Amber`），未知或空标签不渲染 | `components/workflow/WorkflowColorTagDot.tsx:1-22`（新文件） |
| 4 | 色板加 `workflowTagSwatch(id)` 查找函数（色板本身 `WORKFLOW_TAG_SWATCHES` 没改） | `components/workflow/nodeColorTags.ts:13-17` |
| 5 | 节点标题：编辑标题（选中时的输入框）和显示标题两处，都在标题图标前加圆点 | `components/workflow/WorkflowNode.tsx:33`（import）、`:572`（编辑标题）、`:603`（显示标题） |
| 6 | 图层栏：去掉写死的 6 个色值，改用同一个组件（即读 `WORKFLOW_TAG_SWATCHES`） | `components/workflow/WorkflowSidebar.tsx:14`（import）、`:400` |
| 7 | 新测试 | `tests/nodeColorTagDot.test.tsx:1-90`（新文件） |

没动的（按约定）：`InfiniteWorkflow.tsx:1213`（延长 → 紫）、`:1256`（重拍 → 琥珀）、`templates.ts` 里的自动标签；右键菜单和节点工具条的色板按钮；节点上的 `data-color-tag` 属性（`WorkflowNode.tsx:468`，仍保留给别处查询）。

## 测试

`tests/nodeColorTagDot.test.tsx`（10 个用例）：

- 6 种标签逐个：标题里出现 `aria-label="颜色标签：<中文名>"` 的点，背景色等于色板原色，并且它是标题行第一个元素、紧挨着标题图标。
- 选中且可改标题（输入框形态）时点仍在，英文界面 `aria-label` 为 `Color tag: Amber`。
- 没有标签 / 未知标签字符串时不出现点。
- 扫 `styles/*.css`：任何 `[data-color-tag…]` 规则里都不再有 `inset`；`.workflow-node__color-dot` 为 6px、无边框。
- 图层栏渲染出同一个点（同 class、同色、同 aria-label）。

本地结果：`tests/nodeColorTagDot.test.tsx` + `tests/tapnowFeatures.test.ts`（含第 118 行的自定义模板用例）+ `workflowCanvasUx` / `tapnowCanvasParity` / `workflowNodeOverlays` 共 5 个文件 70 个用例全过；`npx tsc --noEmit` 0 错误。CI 结果见分支上的 `ci.yml` run。

## 证据（真实 UI 操作，Playwright 1440×900）

操作：首页 → 打开示例 → 右键画布「插入工作流模板…」→「三镜头电影感商业广告」（三个镜头自带琥珀标签）→ 收起左侧图层栏 → 适应视图并放大 → 右键「镜头 01」→「颜色标签」→「暮光紫」。before 用 main `49452e8b`，after 用本分支，两边步骤完全相同。

| 图 | 内容 |
| --- | --- |
| `cmp-idle.jpg` | 未选中：before 顶上是紫 / 琥珀弯弧；after 卡片干净，标题前有紫 / 琥珀点 |
| `cmp-hover-amber.jpg` / `cmp-hover-violet.jpg` | 悬停：before 被悬停的那张颜色消失（只剩白描边）；after 点还在 |
| `cmp-selected-amber.jpg` / `cmp-selected-violet.jpg` | 选中：before 颜色消失；after 点在输入框形态的标题前仍在 |
| `cmp-layers.jpg` | 图层栏：before 8px 点、色值写死；after 6px 点，和节点上同色同大小 |
| `cmp-all-states.jpg` | 上面 5 个画布状态竖排总览 |
| `cmp-fullscreen.jpg` | 整屏对比 |

浏览器里读到的计算样式（同一套步骤）：

- before：未选中标签节点 `box-shadow: rgb(245,185,28) 0 3px 0 0 inset`；悬停变成 `rgba(236,238,242,.5) 0 0 0 1px …`、选中变成 `rgba(236,238,242,.78) 0 0 0 1.5px …`——标签色不见了。
- after：三个状态里标签节点的 `box-shadow` 都不含标签色；标题里的点 `background-color` 分别是 `rgb(245,185,28)` / `rgb(139,92,246)`，`visibility: visible`、`opacity: 1`。图层栏点 6×6px。

## 注意 / 没做的

- 画布上的点会随画布缩放：截图时画布约 85%，所以点在屏幕上约 5px；100% 时正好 6px。图层栏不缩放，固定 6px。
- 顶栏「工作流」胶囊一直不消失的问题这次不修；after 图里它 **还在**（before 也在）。
- 只在深色主题、Chromium 下截图；没在 Windows / Safari、浅色或高对比度下看过。
- 没有专门截「重拍 → 琥珀」「延长 → 紫」这两条自动打标签的路径（需要真实生成），只靠同一个组件 + 单测覆盖。
