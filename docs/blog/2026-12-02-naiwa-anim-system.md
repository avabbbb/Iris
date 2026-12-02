# 先搭奶蛙动画系统，再做新手教程

> 2026-12-02 · 状态：**已实现、已验证**（Vitest 守卫 `tests/naiwaAgentSystem.test.tsx`；真实 Vite + Playwright 走查预览页 `#/naiwa`）。画布在场层已挂进画布，但真实会话**还没有**把写入目标报给它（规划中，见文末）。

用户：「你不先搭建好怎么做新手教程。」新手教程里奶蛙要说话、要思考、要在画布上搭节点、要等用户选择、要庆祝完成——如果每一步都现画一个奶蛙，教程做完，Iris 里就会有第四、第五种奶蛙。所以先把已有的三处收成一套。

## 之前：一只奶蛙，三种画法，一个动作

![之前：只有一个托腮循环](assets/2026-12-02-naiwa-anim-system/before-single-loop.png)

| 位置 | 之前怎么表达状态 |
| --- | --- |
| 对话胶囊 `AgentWorkingOrb` | 永远同一个 3.6s 托腮循环；9 种工作阶段只写在 `data-state` 上，奶蛙不变 |
| 画布会话卡头像 | 运行时循环、其他时候冻住；批准 / 出错各自一圈 `box-shadow`、未读一个伪元素圆点 |
| 侧栏会话头像 | 运行时循环、否则静态 logo；外环颜色从 `--isl-sun` / `--isl-coral` 里按 id 取——身份色和“等你批准 / 出错了”撞色 |

## 之后：一张状态表、一个渲染件、一个在场层

![11 种状态 × 4 档尺寸](assets/2026-12-02-naiwa-anim-system/after-states.png)

- `naiwaAgentModel.ts`：12 种状态（idle / queued / listening / thinking / working / moving / placing / asking / approval / done / error / stopped），每种写清环怎么动、脸怎么动、什么徽标、循环 / 一次 / 静止、时长与曲线；四档尺寸 20 / 32 / 44 / 72；六个身份色；以及从真实状态到奶蛙状态的映射。
- `NaiwaAgent`：唯一渲染件。脸仍是原来的 SVG 叠层（造型与 thinking 关键帧不改），别的状态只换瞳孔 / 眼皮 / 嘴的姿态。`useNaiwaState` 负责一次性动作的回落（done 1.6s 后回 idle，placing 回进入前），渲染件自己不计时。
- `NaiwaPresenceLayer` + `useNaiwaPresenceStore`：Agent 的身体站在它正在处理的节点上沿；挂在画布世界层里，随平移缩放。

<video src="assets/2026-12-02-naiwa-anim-system/transitions.mp4" controls muted loop playsinline></video>

### 为什么身份是环的颜色，而不是给奶蛙换色

MagicOS 的设计者在访谈里讲过：角色要像一个“宇宙”里的成员，“一根腌黄瓜永远是一个颜色”。奶蛙是 Iris 唯一的吉祥物（DESIGN §17），换成紫奶蛙、蓝奶蛙会让它变成皮肤。所以并行 Agent 只换外环颜色；阳光与珊瑚不进身份色，留给“等你批准”和“出错了”。

### 为什么“等你”是静止

参照 MagicOS sigil ring：工作时 dash 绕环跑，**被挡住时 dash 停在原处**——静止本身就是信号。asking / approval 的环沿用同一个旋转动画、只是 `animation-play-state: paused`，所以它停在被打断的那一刻，而不是跳回起点。

### 为什么失败不把环变红

环是身份；失败时环断成 4 段虚线、仍是自己的颜色。红色（珊瑚）只出现在 `!` 徽标和文字上——状态永远是「图标 + 文字 + 颜色」，不只靠颜色（01 §9）。

![画布在场：完成 / 在分组上工作 / 出错](assets/2026-12-02-naiwa-anim-system/after-canvas-presence.png)

### 画布在场（TapNow + MagicOS）

身体从节点后面升起（不是淡入），空闲时轻浮，排队时睡着；飞到新节点 640ms 缓入缓出、身后一条淡出的虚线；头顶一句思考，每 3s 换一句。working 时，**有内容**的节点外一圈蛇形描边——两条身份色短线从奶蛙所在的右上角出发，分别沿两边跑到左下角会合（有确定进度时改为进度描边）；**空白**节点不画边框，改画内部低对比微光（MagicOS：边框只给有内容的帧，空白帧要让人看出“正在被做”）；目标是一组节点时框四角加身份色角标；旁边一行 caption，处理中时字上慢扫光。所有循环在减弱动效下停住，蛇形描边变成静态整圈。

![减弱动效](assets/2026-12-02-naiwa-anim-system/after-reduced-motion.png)

## 迁移

三个旧调用方都改用 `NaiwaAgent`：对话胶囊读 `agentWorkingPhase` 新增的 `naiwa` 字段（问 → asking、批 → approval、停 → stopped），画布会话卡读 `naiwaStateFromSessionStatus`，侧栏读 `naiwaStateForSessionRow`。会话卡与侧栏里各自的外环 / 圆点 CSS 删掉；`agentSessionRingToken` 删掉（身份色改由 `naiwaTintFor`）。守卫确认 `components/` 里除 `brand/` 外不再直接用 `NaiwaThinking`。

## 还没做（规划中）

- 真实会话驱动在场层：会话写入画布节点时把目标报给 `useNaiwaPresenceStore`（现在只有预览页与即将到来的新手教程驱动它）。
- 新手教程（Phase 1）用这套系统做脚本回放：奶蛙气泡用 guide 档，画布上的搭建用在场层。
