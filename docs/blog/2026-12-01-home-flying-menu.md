# 2026-12-01 首页飞出菜单：圆角矩形触发器与一小撮像素

> 状态：**已实现**（`components/home/FlyingMenu.tsx`、`components/home/ProjectHome.tsx` 的项目行菜单、`styles/projectHome.css`）；**已验证**＝`tests/homeFlyingMenu.test.tsx` + 截图（暗 / 亮 1440 打开中、打开、收回中；暗 390）。

## 为什么

首页侧栏每个项目行有一个「更多」菜单（打开 / 重命名 / 删除）。它原来是一个通用弹层，`flv-pop` 一下出现，没有方向感：看不出它属于哪个按钮。参考 Inspora 的 flying-dropdown-menu，让菜单从触发器「飞」出来，再用一小撮像素标出开合的那一瞬。

## 做法

- **触发器是圆角矩形，不是胶囊。** 参考里是胶囊触发器；Iris 的规则是「圆角矩形，绝不胶囊，圆形只给头像和圆点」。触发器用 `--isl-r-sm`，展开时加 `--isl-border-strong` 描边和 `--isl-surface-2` 底，让「这个菜单是谁的」一眼可见。
- **飞出。** 列表以右上角为原点，从触发器方向位移 + 缩放 + `clip-path` 展开（240ms `--spring-snappy`），菜单项逐项 25ms 错开落位。
- **像素。** 开、合各迸一次：12 颗 4px 方形像素（强调色，每第三颗用 `--isl-ink-soft`）从触发器中心向四周飞散 320ms 后消失。偏移是确定性的（按序号算角度与距离），每次一样，测试可复现，也不会某次碰巧全往一个方向飞。
- **收回。** 关闭进入 160ms 的 `closing` 状态：菜单向触发器收回、不接收指针、菜单项移出 Tab 顺序（`tabIndex=-1`、`aria-hidden`），然后卸载。
- 顺带修了菜单项图标与文字被 `.isl-opt` 的 `space-between` 推到两端的问题。

## 取舍

- 像素少而短：这是一个每天点很多次的小菜单，动效只在开合那一瞬，不循环。
- 减弱动效：不画像素、不飞，打开直接出现、关闭立即卸载（不留收回时间）。
- 这次只用在首页项目行菜单上；`FlyingMenu` 只管开合状态与像素，菜单内容、键盘和点外关闭仍由使用方负责，以后其他菜单可以直接复用。

## 证据

- 守卫：打开时像素数与逐项错开、Esc 进入 `closing` 并在 160ms 后卸载、减弱动效无像素且立即关闭、像素四个方向都有、触发器圆角矩形且没有胶囊、CSS 减弱动效回退。
- 截图：`notes/shots/home3-step7-menu-dark-1440{-opening,,-closing}.png`、`home3-step7-menu-light-1440{-opening,,-closing}.png`、`home3-step7-menu-dark-390{-opening,,-closing}.png`。
