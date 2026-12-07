# 图片 / 视频节点小工具条照 LibTV（2026-12-08）

![前后对比](cmp.jpg)

## 改了什么
- 图片节点工具条：每个常用按钮都是「图标 + 文字」：加到 Agent · 高清 · 扩图 · 重绘 · 抠图 · 打光 · 灰度 · 更多，后面是 标签 / 裁剪 / 下载 等图标。
- 新增「打光」（接现成 relight 工具）和「灰度」（切换节点 `filters.grayscale` 0/100，开着时按钮高亮）。
- 视频节点工具条：加到 Agent · 剪辑 · 解析（反推提示词）· 截取当前帧 · 再生成，带文字。
- 工具条宽度不再被节点宽度卡住，按画布可用宽度排布。
- 提示词条放大：图片/视频统一最小宽 560px、最大 680px，输入区最小高 88px，字号 14px。输入框仍是圆角矩形。

## 没做
- 多角度、视频高清：Iris 没有对应功能，不放假按钮，等确认。

## 验证
- `tsc --noEmit` 0 错误。
- vitest：canvasNodeToolbarIcons / workflowNodeOverlays / tapnowCanvasMotion / workflowEditor / videoToolbarMenus 等 11 个文件 144 项通过。
