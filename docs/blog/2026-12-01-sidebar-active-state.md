# 2026-12-01 侧栏选中态：压暗、竖条、「新」

> 状态：**已实现**（`components/project/ProjectSidebar.tsx`、`styles/projectSidebar.css`）；**已验证**＝`tests/projectSidebarActiveState.test.tsx` + 截图（暗 / 亮 1440、暗 390）。

## 为什么改

上一版的当前会话是浅薄荷底，未读是一个 7px 圆点。截图里两者都太轻：当前会话和悬停几乎分不出来，圆点在头像外环旁边容易被当成装饰。参考 Inspora 的 sidebar-active-state，我们只做三件事：

- **当前**：整行压暗（`color-mix(in srgb, var(--isl-ink) 9%, transparent)`，亮暗主题都从墨色派生）+ 加粗 + 左侧 2px 强调色竖条。
- **未读**：一个「新」小徽标——文字比圆点更不可能被误读；斜体微斜跟上新的主题方向（`--isl-skew` 有定义时用它）。
- **进行中**：标题后 6px 呼吸点，减弱动效时静止。

## 为什么不那样做

- **不按状态给整行上色**：每个会话头像已经有自己的颜色外环，再给行上色会让侧栏变成色块墙。
- **不写颜色值**：强调色、徽标字色都走 token（`--isl-mint`、`--isl-on-accent`），主题切到新的强调色时这里自动跟上。

## 证据

- 守卫测试：当前 / 进行中 / 未读 / 空闲四种 `data-state`，徽标文字「新」，压暗规则与减弱动效规则在 CSS 里。
- 截图：`notes/shots/home2-step2-active-{running,unread}-dark-1440.png`、`home2-step2-active-unread-light-1440.png`、`home2-step2-active-dark-390.png`。
