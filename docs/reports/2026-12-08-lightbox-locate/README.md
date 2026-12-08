# 灯箱「在画布上定位」（2026-12-08）

![前后对比](cmp.jpg)

全屏看大图（`MediaPreviewModal`）时只有一个关闭键：看完想回到这张图在画布上的位置，得自己关掉再去找。参考 Hark 灯箱把操作放在大图上沿，这一轮在关闭键左边加一个常显的「在画布上定位」：点了关掉灯箱，把视口移到这张图所在的节点并选中它（画廊模式下定位到这组结果所属的节点）。

## 改了什么

- `components/workflow/MediaPreviewModal.tsx`：新增可选 `onLocate`；传了才显示按钮（`LocateFixed` 图标 + 文字），不传行为不变。
- `components/workflow/InfiniteWorkflow.tsx`：节点还在画布上时才传 `onLocate`，走画布已有的 `selectNodes` + `focusNode`（与图层面板、键盘定位同一条路），不另造定位逻辑。
- `styles/workflow.css`：按钮和「对比原图」同一种半透明样式，放在关闭键左边；文字色用 `--isl-ink` token，只做深色。

## 验证

- `tests/mediaPreviewModal.test.tsx` 新增 1 条（不传 onLocate 不出按钮；点按钮调用一次），原 3 条照过；`npx tsc --noEmit -p .` 0 错误；guard / docs:check 通过。
- 截图：真实画布（示例「用奶蛙做一个 LOGO」）选中图片 → 工具条「全屏查看」，1440×900；左 = 基线 1a91cd1，右上 = 本次灯箱，右下 = 点「在画布上定位」后（视口 150%、节点已选中）。

## 没做

- 报告里同一条还有「再来一版」：它会重新生成、可能花钱，要接生成计划卡和价格确认，这一轮不加，避免出现没接好确认的按钮。
