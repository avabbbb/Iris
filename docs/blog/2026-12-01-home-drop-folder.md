# 2026-12-01 首页拖放目标：一个会张开的文件夹

> 状态：**已实现**（`components/home/HomeDropFolder.tsx`、`components/home/ProjectHome.tsx`、`styles/projectHome.css`）；**已验证**＝`tests/homeDropFolder.test.tsx` + 截图（暗 / 亮 1440 静止、拖入、项目上拖入；暗 390 拖入）。

## 为什么

首页 `+` 卡原来是一个上传图标加两行字，拖文件经过时整张卡变成淡强调色——能用，但不说「松手之后会怎样」。参考 Inspora 的 file-upload-card，我们把拖放目标画成一只文件夹：平时素材收在夹里，文件一靠近，素材抽出、前片后仰，卡片描一圈强调色边缘高光，文案改成「松手新建项目」。聊天里的拖放卡（同一参考）已经用了这套形状，首页与它保持一致的语言，但组件各自独立（首页要静止姿态，聊天只在拖入时出现）。

## 做法

- **两种姿态，一个 `data-active`。** 插画是一段内联 SVG：后片（带标签页）、两张素材纸、前片和一道前片口沿。静止时素材下沉收在夹里；`data-active="true"` 时素材上移并错开旋转，前片用 `scaleY + skewX` 模拟后仰，过渡用 `--spring-snappy`。
- **不做真 3D。** SVG 子元素上的 `rotateX` 在浏览器里会被拍平，透视也不可靠；用缩放 + 斜切模拟，在两种主题和窄屏都稳定。
- **项目 / 示例上也能拖。** 选中的不是 `+` 时，拖入在卡上盖一层同款文件夹提示（`--isl-card` 95% 实底，不加玻璃），因为松手仍是新建项目，不是加进当前项目。
- **拖离不再闪。** 以前 `dragleave` 一触发就收起，鼠标移到卡里的子元素上也会触发；现在只在 `relatedTarget` 不在卡内时收起。
- 松手仍走首页现有的 `importFiles`，没有新的上传流程。

## 取舍

- 拖入时素材纸有一段 1.6s 的轻微浮动；减弱动效时没有过渡、不浮动，只切换静态姿态。
- 颜色全部来自 `--isl-mint` 与 `--isl-card` / `--isl-surface-2` 的 `color-mix`：暗色是酸橙压炭黑，亮色是薄荷压白。

## 证据

- 守卫：静止 → 拖入的状态切换与边缘高光、移到子元素不收起、离开卡片才收起、项目上拖入的覆盖层、CSS 的减弱动效回退与「只用 token、无胶囊」。
- 截图：`notes/shots/home3-step6-drop-dark-1440-{rest,active,project}.png`、`home3-step6-drop-light-1440-{rest,active,project}.png`、`home3-step6-drop-dark-390.png`。
