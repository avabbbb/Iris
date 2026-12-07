# 画布三处小修：上传图片的金边空框、「代码动画」入口、顶部三标签（2026-12-08）

用户截图反馈三件事，都按用户的话改：

1. **上传图片后有消不掉的框。** 那两个空的「图片 3」不是节点，是奶蛙在落点画的金边浮层框（`reactToUserDroppedImageNode` / 视频同理 / 把奶蛙拖到节点上也画一个）。框按落点坐标画，图一挪就留在原地，也没有关闭的地方。改：拖入图片 / 视频、拖奶蛙到节点时不再画框、不再把奶蛙钉在图角；只留底部「奶家人在等你」里的问题卡。新手示例的分组框不动。
2. **「代码动画」节点用不上。** 从双击画布的「添加」面板去掉（节点类型保留：Agent 仍能建，旧画布照常打开）。
3. **顶部「聊天 · 画布 · 连接」在别的页面没调好。** 所有视图统一成聊天页那种：深炭底槽 + 近白选中块、14px 字、32px 高（颜色走 `--top-tab-*` 变量，与聊天页 `--chat-tab-*` 同值）。

![前后对比](cmp.jpg)

## 改动

- `components/workflow/naiFamilyOnboardingChoreographer.ts`：去掉三处 `upsertSketchFrame`（own-asset / own-video / dispatch）和两处钉图角的 `upsertActor`。
- `components/workflow/WorkflowCreateMenu.tsx`：去掉 `plugin:code-project` 一行。
- `styles/studio.css`：顶部三标签统一形状。
- 守卫：`tapnowCanvasParity`（拖入图片后无 `own-*` 框、问题卡仍在）、`tapnowCanvasReplica`（添加面板无代码动画）、`topViewSwitch`（选中块颜色变量）。

## 验证

- `tsc --noEmit` 通过；相关 7 个 vitest 文件 62 项全绿。
- 截图：1440×900，新手示例画布，拖入一张图再拖走（Playwright）。
