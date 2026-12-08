# 画布完成提醒：没在看的 Agent 做完了，轻轻叫你一声（2026-12-08）

![前后对比](cmp.jpg)

你把一张会话卡交给 Agent，转头去摆别的节点——它做完了、或者卡在「等你确认」，画布上什么都不说，只有卡片自己悄悄变了。参考 TapNow 某个 Agent 改完后右上角弹「已修改 … 知道了」，这一轮让画布右上角（设置按钮下方）出一条小卡：**「奶蛙 4 号 做完了 · 卡片标题」+ 最后一句**，两个常显按钮：「去看看」把视口移到那张卡（或它最新的产物 / 要你确认的节点），「知道了」收走。

## 改了什么

- `components/workflow/canvasAgentNoticeModel.ts`：`canvasAgentNoticeFor` 只看 `useCanvasAgentStore.live` 的**前后两次真实状态**，只在变化的那一下提醒：上一次在跑 → 这一次做完（有 completedKey 且没看过）/ 出错；或出现一个新的确认 / 提问（按确认 id，同一个只提醒一次）。用户自己按了停止的、刷新后已经是做完的旧一轮、对话页正开着这个会话的，都不弹。名字与任务条同一套编号（`naiwaCanvasMembers`），不会两个同号。
- `components/workflow/CanvasAgentNotices.tsx` + `styles/canvasAgentNotice.css`：挂在 `WorkflowWorkspace` 里，与 `CanvasAgentPresenceBridge` 并排；最多 3 条，新的在上；「做完了」12 秒后自己收走，「等你确认 / 在问你问题」不自动收（事情还没办完），但确认在别处处理掉后自己消失。头像是原画奶蛙（`NaiwaFace`），左边一条身份色。只用 token，只做深色，按钮常显不靠悬停；减弱动效时不做入场动画。
- 「去看看」走工作区已有的 `setLocalFocusRequest`（与图层面板定位同一个入口），不另造定位逻辑。
- `#/cards` 新增「画布完成提醒」示例（示例数据，用真正的 `canvasAgentNoticeFor` 推出）。

## 刻意不做

- **不做实时画面缩略图**：Hark 活卡的实时预览需要画面来源，Iris 的会话卡没有，宁可不放也不放假图。
- 不接全局 Toast（`Toast.tsx` 在页面顶部居中，会和画布顶部工具条抢位置）；提醒只属于这张画布，切画布就清空。

## 验证

- 新增 `tests/canvasAgentNotice.test.tsx`（6 条：做完 → 定位到最新产物；刷新 / 看过 / 停止 / 在看 / 不在画布不弹；后台运行的卡对话页开着也提醒；确认 / 提问 / 出错；确认处理掉后提醒消失；去看看 = 定位 + 收走，知道了 = 收走；别的画布不弹；CSS 无裸 hex、无浅色规则）。
- `npx tsc --noEmit -p .` 0 错误；`guard:module-case` / `guard:architecture` / `guard:portability` / `docs:check` 通过。
- 截图：真实画布（示例「用奶蛙做一个 LOGO」），通过 dev 模块把画布上那张卡的状态从「在跑」改成「做完」（示例状态），1440×900；左 = 基线 3676441，右 = 本次。点「去看看」后视口移到该节点（150%，已选中）已实测。

## 局限

- 「在不在看」的判断：对话页开着、且这一轮在面板里跑 = 在看；面板此时显示的是哪个会话没有单独的状态，所以对话页开着时只对后台运行的卡提醒。
