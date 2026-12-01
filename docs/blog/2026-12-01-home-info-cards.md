# 2026-12-01 首页信息小卡：四个数字，叠在卡里，不挪布局

> 状态：**已实现**（`components/home/ProjectHome.tsx` 的 `HomeFacts`、`components/home/homeModel.ts` 的 `homeProjectAssetCount`、`styles/projectHome.css`、`styles/projectSidebar.css`）；**已验证**＝`tests/homeInfoCards.test.tsx` + 截图（暗 / 亮 1440、暗 390）。

## 为什么

首页的预览卡只告诉你「项目长什么样」，不告诉你「项目里有什么」。一个项目现在可以有多张画布、多段 Agent 对话，回到首页时最想知道的是：有几张画布、攒了多少素材、和 Agent 聊过几次、上次是什么时候动的。参考 Inspora 的 japan-trip-ui，用一排圆角信息小卡回答这四个问题。

## 做法

- **叠在卡内，不放卡下。** 首页布局是用户定的：卡片、连接线、选择带、标题、输入框的位置不动。小卡绝对定位在预览卡底部，行高固定 46px（窄屏 40px），所以切换项目、数值异步到达时都不会有任何东西跳动。
- **会话数是异步的。** 对项目的每张画布调用内核只读的 `listBrowserAgentSessions` 求和（与项目侧栏同一条读取路径）；读到之前显示「—」，同一个格子里换字，不换尺寸。
- **素材数** 只数有媒体（本地存储 / 链接 / 生成产物）的图片、视频、音频节点，失败的节点不算。
- **入场**：随选择重新挂载，逐张 60ms 错开淡入上移；减弱动效时直接出现。
- **材质**：`--isl-card` 92% 实底 + `--isl-shadow-sm`，不加 `backdrop-filter`——首页同屏已有侧栏与文件夹前片两层玻璃，不再加第三、第四层。
- `+` 与示例不显示小卡（它们没有这些数据，也不编造）。

## 顺带修：「新」徽标的浅色对比度

侧栏未读徽标用 `--isl-on-accent` 压 `--isl-mint`。暗色里那是黑字压酸橙（≈15:1）；浅色里 `--isl-on-accent` 是白色，压 `#19c8b9` 只有 ≈2.2:1，不过 AA。改为浅色用 `--isl-ink` 字（≈8:1），暗色保持 `--isl-on-accent`。守卫测试直接从 `styles/index.css` 读 token 计算 WCAG 对比度，两套主题都要 ≥ 4.5:1，并确认旧写法确实不过。没有改全局 `--isl-on-accent`：它在浅色里还挂在很多按钮上，那是另一件事。

## 证据

- 守卫：四个数值（含两张画布的会话求和与「—」占位）、CSS 预留高度 / 错开 / 减弱动效 / 无玻璃 / 无胶囊、徽标两套主题对比度。
- 截图：`notes/shots/home3-step5-facts-dark-1440.png`、`home3-step5-facts-light-1440.png`、`home3-step5-facts-dark-390.png`（截图里的项目是截图专用浏览器配置里的样例数据，标题带「示例 ·」）。
