# 2026-12-01 项目侧栏：会话目录是投影，不是第二个聊天库

> 状态：**已实现**（`components/project/ProjectSidebar.tsx`、`stores/useAgentSessionDirectoryStore.ts`、`styles/projectSidebar.css`）；**已验证**＝单测 `tests/projectSidebar.test.tsx` + 真实浏览器截图（亮 / 暗 1440，含未读点）。

## 问题

进入项目后，用户找不到「这张画布上跟 Agent 聊过什么」。会话切换藏在右侧抽屉的菜单里，而 TapNow 式的左栏把「画布 → 其下的对话」放在一眼能看到的位置。

## 我们做了什么

- 左侧一条停靠面板：logo 返回首页、新对话 / 搜索 / 素材库、「画布」分区下嵌套会话、底部账号。
- **会话目录是投影**：`IrisAgentPanel` 本来就调用 `kernel.listSessions()` 拿到会话列表；它把列表、当前会话、是否在跑投影到一个很小的 Zustand store，侧栏只读这份投影。「新对话 / 打开会话」通过面板注册的两个回调回到面板现有的处理函数。会话权威仍然是 `iris.agent.sessions.<projectId>`。
- **未读只在内存**：第一次看到的会话记为已读，之后它的 `updatedAt` 变新而用户没在看，就是未读。刷新后全部算已读——我们宁可漏标一次，也不为一个小圆点新增一份持久化状态。
- **奶蛙头像**：并行会话用同一只奶蛙，按会话 id 稳定地取一个 `--isl-*` 色做外环；奶蛙本身不改色、不改造型。

## 为什么不那样做

- **不在侧栏里另读 localforage**：那等于第二个读取路径，迟早和面板的列表不一致（标题清洗、排序、删除）。
- **不给未读落盘**：要落盘就得定义「看过」的语义跨设备、跨标签页同步，这超出一个圆点的价值。

## 证据与修复

- 截图里发现：长标题把右侧时间挤出了行（grid 列默认 `min-content`）。改成 `minmax(0, 1fr)` + 标题省略、时间列 `flex: 0 0 auto`。守卫测试钉住这三条 CSS。
- 第二轮起，内核拼在用户消息前的 `<iris_turn_context>` 会被取成会话标题；`deriveTitle` 现在先去掉它，目录里再清一遍旧标题里被截断的块。
- 截图：`notes/shots/home2-step0-sidebar-{light,dark}-1440.png`、`home2-step0-unread-light-1440.png`。

## 规划中

- 一个项目多张画布（下一个提交），侧栏「画布」分区列出全部画布。
