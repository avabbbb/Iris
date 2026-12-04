# 把 logo 还给奶蛙，再用奶蛙教新手：一次撤回、一个哈希守卫、一条不花钱的脚本教程

> 2026-12-04 · 状态：**已实现、已验证**（Vitest 守卫 `tests/naiwaAgentSystem.test.tsx`、`tests/sampleLogoTutorial.test.tsx`、`tests/homeHeroBackdrop.test.tsx`；真实 Vite dev + Playwright 在 1440×900、devicePixelRatio 2 下对 `76c824e6` 与 `7444ba41` 同脚本截图）。涉及提交：`9fb65396`（logo 撤回）、`ffd2164f`（新手示例）、`ed8f2be6`（取景 / 封面）、`7444ba41`（等待文案字号）。390 宽（手机）**未验证**。
>
> 可视化阶段报告：[docs/reports/2026-12-04-logo-tutorial](../reports/2026-12-04-logo-tutorial/README.md)

这次做了两件事，前一件是后一件的前提。

1. 用户看了 `87ace5f0` 的像素 logo 之后说：不如原来的奶蛙。我们把 logo 撤回到用户自己画的托腮奶蛙，并且让它以后**只能**是这张图。
2. 新手示例从「三镜头产品短片」换成「用奶蛙做一个 LOGO」：拿用户自己的奶蛙照片，一步一步走到「三个 logo 选一个，设为项目封面」。

## 问题

### 像素 logo 为什么不行

`87ace5f0` 把 favicon、浏览器扩展图标、Tauri 桌面 / iOS / Android 图标全部换成从奶蛙像素精灵网格直接放大出来的图（commit 说明：「nearest-neighbour whole-number scale from the idle frame」）。技术上它很干净：16 / 32 / 48 像素下每一格都是整像素，不会糊。

但 logo 不是渲染问题，是身份问题。用户的原话是像素 logo「不如原来的奶蛙」。原图是用户自己画的托腮奶蛙，像素版是我们从动画精灵派生出来的另一个形象。把品牌形象换成派生物，再清晰也是换了一只蛙。

| 之前 · 像素 logo（`76c824e6`） | 之后 · 用户的奶蛙（`7444ba41`） |
| --- | --- |
| ![像素 logo](../reports/2026-12-04-logo-tutorial/img/before-logo.jpg) | ![原图 logo](../reports/2026-12-04-logo-tutorial/img/after-logo.jpg) |

像素版也有它真实的优点，下面「取舍」一节会回来讲：原图缩到 16px 时，托腮的手和脸会挤在一起。

### 旧的新手示例为什么不行

旧示例是一张「三镜头产品短片」画布：一个脚本节点、三个空的视频镜头节点。用同一个脚本在 `76c824e6` 上打开它，看到的是：

- 视图适配全部节点，缩到 **32%**，节点里的字读不出来；
- 没有引导卡、没有进度，按 Tab 画面不变；
- 回到首页，项目卡只有一个灰色占位「短片」——示例做完也没有成果。

| 之前 · 打开示例（32%，无引导） | 之后 · 打开示例（70%，第 1 步） |
| --- | --- |
| ![旧示例](../reports/2026-12-04-logo-tutorial/img/before-tut-00.jpg) | ![新示例](../reports/2026-12-04-logo-tutorial/img/after-tut-00.jpg) |

## logo：一个来源，一把哈希锁

### 撤回要「按字节」

`9fb65396` 没有重新导出图标，而是把 `public/favicon.png`、`public/favicon.ico`、`extension/icons/*`、`src-tauri/icons/*` 恢复成 `87ace5f0^` 里的文件，逐字节一致。原因很简单：重新导出就会有新的缩放、新的压缩参数，「回到原来」就变成了「又一个近似版」。

只有两张图是新生成的，而且都来自恢复后的 `favicon.png`（256×256）：

- `public/apple-touch-icon.png`：Lanczos 缩到 180，垫暗色底；
- `public/logo-64.png`：Lanczos 缩到 64，给 24–32px 的界面位置用。

### 所有 logo 位置走一个函数

撤回前，各个组件各自写 `<img src={BASE_URL + 'favicon.png'}>`。`9fb65396` 把 6 个位置（`StudioTopMenu`、`CanvasLogoMenu`、`ProjectSidebar`、`AgentDrawerSections`、`ProjectHome` 的侧栏头和展开按钮）全部改成 `utils/brandLogo.ts`：

```ts
export const BRAND_LOGO_SRCSET = `${base}logo-64.png 64w, ${base}favicon.png 256w`;
export function brandLogoImg(cssPx: number) {
  return { src: BRAND_LOGO_SRC, srcSet: BRAND_LOGO_SRCSET, sizes: `${cssPx}px`, alt: '', decoding: 'async' as const, draggable: false };
}
```

`sizes` 按位置的 CSS 宽度给，浏览器在 1x / 2x 屏取 64 的平滑缩小图，3x 屏取 256 原图；不加 `image-rendering: pixelated`。

| 位置 | 之前 | 之后 |
| --- | --- | --- |
| 顶栏 | ![](../reports/2026-12-04-logo-tutorial/img/before-topbar.jpg) | ![](../reports/2026-12-04-logo-tutorial/img/after-topbar.jpg) |
| 聊天页侧栏头 / 对话头像 | ![](../reports/2026-12-04-logo-tutorial/img/before-chat-head.jpg) | ![](../reports/2026-12-04-logo-tutorial/img/after-chat-head.jpg) |

### 守卫：哈希而不是「看起来像」

`87ace5f0` 的守卫是解码 `favicon.png`、逐格对照像素网格——它保护的是「logo 等于像素网格」。撤回后这个守卫反过来了：现在要保护的是「logo 等于用户的原图」，而原图没有可以逐格对照的规则，只有它自己。

所以守卫改成内容哈希。`tests/fixtures/brandLogoHashes.json` 记了 56 个原图文件和 2 个派生文件的 SHA-256；`tests/naiwaAgentSystem.test.tsx` 里三条断言：

1. 56 个原图逐个比哈希（并要求清单里至少有 `favicon.png`、`favicon.ico`、扩展 128 图标、`icon.png`、`icon.icns`，数量 ≥ 56）；
2. 两个派生文件比哈希，`index.html` 只链 `favicon.png` 和 `apple-touch-icon.png`；
3. 6 个界面位置都写成 `<img {...brandLogoImg(n)} />`、不再直接引用 `favicon.png`；logo 菜单 / 抽屉 / 首页不出现 `NaiwaPixel` / `NaiwaAgent`；四个样式文件里的 logo 规则不出现 `image-rendering`。

这样做的代价是：以后**有意**更换 logo 时，必须同时更新清单——这正是我们想要的摩擦。

## 新手示例：一条脚本轨，复用已有的机器

### 用户的照片进去，用户的 logo 出来

示例画布只放一张用户自己的黄色奶蛙照片（`public/assets/samples/naiwa-logo/photo.webp`）。三个结果也是用户自己的 logo 稿（`mark-neutral / laughing / thinking.webp`，各配一张白线深底的 `-dark` 版本）。7 个 webp 文件合计约 108 KB。

教程五步：上传照片 → 问 Agent →（奶蛙在想 / 在画）→ 等你确认 → 三选一 → 设为封面 / 导出。

| 第 2 步 · 问 Agent | 第 3 步 · 等你确认 |
| --- | --- |
| ![](../reports/2026-12-04-logo-tutorial/img/after-tut-01.jpg) | ![](../reports/2026-12-04-logo-tutorial/img/after-tut-02.jpg) |
| **第 4 步 · 三选一** | **第 5 步 · 封面 / 导出** |
| ![](../reports/2026-12-04-logo-tutorial/img/after-tut-03.jpg) | ![](../reports/2026-12-04-logo-tutorial/img/after-tut-04.jpg) |

### 不花钱：脚本回放，不是「便宜的模型调用」

`components/workflow/naiFamilySampleLogoTrack.ts` 是一条纯脚本轨。节拍是常量 `SAMPLE_LOGO_TIMING = { think: 1600, work: 1800, finish: 900 }`（毫秒）；结果节点的图片来自上面的静态资源；「等你确认」卡上写「示例结果 · 不调用模型、不花钱」。`tests/sampleLogoTutorial.test.tsx` 有一条断言专门检查这条轨里没有模型调用、Agent 运行或网络请求。

为什么不让真实 Agent 跑一遍？新手第一次打开 Iris 时多半还没配 AI 服务；即使配了，第一次体验就花用户的钱、还可能因为模型输出不稳定而失败，都不合适。脚本回放让每个人看到的都是同一个、可验证的结果。

### 复用，而不是再造一套

这条轨没有自己的 UI。它驱动的全是 Iris 已有的东西：

- 引导卡和顶部进度胶囊：`useNaiFamilyChoreographyStore`（奶家人新手教程已有的两条轨用同一个）；
- 奶蛙在场和「等你确认」卡：`useNaiwaPresenceStore`；
- 三个结果：一个首图节点 + `metadata.alternates`，由 `WorkflowAlternatesStack` 画成斜叠卡；
- 封面：节点 `metadata.projectCover`，首页 `latestProjectMedia` 优先取它。

首页「新手示例」卡和空画布上的「打开示例」都调用同一个 `buildSampleCanvasSeed`（`components/workflow/templates.ts`），旧的第二份三镜头示例从 `InfiniteWorkflow` 里删掉了。所以示例内容只有一份。

## 真机截图抓出的问题

`ffd2164f` 合进去以后，我们在真实浏览器里一步一步截图，又发现了四个问题，都在 `ed8f2be6` / `7444ba41` 修掉。

### 1. `focusBounds` 不知道两边有停靠面板

画布的「聚焦到一块区域」原来用整块画布的宽度算居中和缩放。但 Iris 的图层栏（左）和聊天抽屉（右）是**停靠**在画布上面的，盖住的部分并不可见。结果是：内容居中在「整块画布」的中心，实际偏到了面板后面。

修法（`InfiniteWorkflow.tsx`）：先量出两侧停靠面板盖住了多少，

```ts
const insetLeft = covered('.workflow-sidebar[data-docked]', 'left');
const insetRight = covered(".compact-right-panel[data-open='true'][data-docked='true']", 'right');
const availableWidth = Math.max(360, rect.width - insetLeft - insetRight);
// ...
const targetX = insetLeft + availableWidth / 2 - centerX * targetK;
```

每侧最多算画布宽度的一半；没有停靠面板时，行为和以前一样。

### 2. 缩放要有上下限：70%–100%

只按区域适配时，单张照片会被放得很大，几张节点又会缩得很小。`focusBounds` 加了可选参数 `zoom?: { min, max }`，示例轨统一传 `SAMPLE_ZOOM = { min: 0.7, max: 1 }`：节点不会小到看不清，也不会放大到糊。超出范围时以区域中心为准。其他调用方不传这个参数，行为不变。

每一步的取景框也重算了：给右侧的结果留位置，下方留出引导卡的高度，所以引导卡不压照片。

### 3. 引导不替你选中节点

原来出结果后，轨会 `selectNodes([logo.id])`。选中节点会弹出提示词条，正好压住引导卡，而且像是在暗示「你可以去生成了」。现在新节点出来时 `selectNodes([])`；选定方案后通过新的宿主回调 `collapseAlternates` 把斜叠卡收起，深色版放在它右边。

### 4. 首页封面被裁成方块的一部分

把 logo 设为封面后，首页大图只显示了 logo 的一角。原因在 CSS：封面放在 grid 里，方图（768×768）的固有高度把行撑高，卡片再把多出来的部分裁掉。

修法是让封面「装进去」而不是「铺满」：`latestProjectMedia` 对 `projectCover` 的图片返回 `fit: 'contain'`，`<img data-fit="contain">` 用绝对定位铺满容器、`object-fit: contain`，高度由容器决定，不由图决定，四周留 6%–8% 内边距。封面也改用深色版（白线）——Iris 只有暗色，首页上一大块白底会很刺眼。

| 之前 · 做完回首页（`76c824e6`） | 之后 · 做完回首页（`7444ba41`） |
| --- | --- |
| ![](../reports/2026-12-04-logo-tutorial/img/before-home-after-tut.jpg) | ![](../reports/2026-12-04-logo-tutorial/img/after-home-after-tut.jpg) |

### 5. 70% 时「等奶蛙出图」读不清

这是修完前四个、重新截图时才发现的：等待中的结果节点写「示例 · 等奶蛙出图」，原来是 11px，乘上 70% 只剩不到 8px。`7444ba41` 给它单独一个 `.is-pending` 样式，15px、浅墨色，并在测试里断言字号 ≥ 14px。

## 取舍

- **清晰度 vs. 身份。** 像素 logo 在 16px 下更清楚。我们把源文件用 Lanczos 缩到 16px 看过（模拟，不是浏览器标签页截图）：原图的手和脸会挤在一起。我们选了身份。可能的折中是为 16px 单独画一张简化版原图——但那需要用户自己来画，我们不替他派生。
- **哈希守卫 vs. 迭代速度。** 任何图标改动都要更新清单。对一个用户已经明确否决过一次改动的品牌资产，这个摩擦是对的。
- **脚本回放 vs. 真实体验。** 示例展示的是「Iris 会这样工作」，不是「模型此刻的真实输出」。每个节点和结果都标「示例」，确认卡写明不调用模型。
- **固定 70%–100% vs. 自由取景。** 限定缩放让每一步都可读，代价是示例全程停在 70%，「还原缩放」按钮会一直显示（见下面的限制）。

## 结果

同一个 Playwright 脚本、同一个 1440×900 窗口、同样的点击和按键：

| | 之前（`76c824e6`） | 之后（`7444ba41`） |
| --- | --- | --- |
| logo | 像素精灵 | 用户的托腮奶蛙，6 个位置同一来源 |
| 打开示例的缩放 | 32% | 70% |
| 引导 / 进度 | 无 | 5 步引导卡 + 进度胶囊 |
| 按 Tab | 画面不变 | 每次前进一步 |
| 模型调用 / 费用 | —（旧示例运行镜头需要配 AI 服务） | 0 / 0（脚本回放） |
| 做完回首页 | 灰色占位「短片」 | logo 封面整张显示 |
| 守卫 | 像素网格逐格比对 | 58 个文件 SHA-256 + 6 个位置的源码断言 |

CI：`7444ba41` 上 CI / Security / IrisBench / Pages 四个工作流全部通过。

## 还没做的 / 已知限制

- **浏览器标签页没有真实截图。** 无头浏览器不画标签栏；之前那张「标签页」图是拼出来的。16px 下的真实观感未验证。
- **教程规格文档缺失。** `notes/iris-tutorial-spec.md` 不在仓库里，教程规则目前分散在提交说明、DESIGN §16.5 和测试里。
- **只验证了 1440×900 暗色。** 390 宽未截图。
- **截图里能看到的细节**（未修，候选）：第 5 步深色版离右侧聊天面板只有约 3px；示例全程右侧聊天写着「添加 API Key」，和「不花钱、不需要 Key」相矛盾；「还原缩放」按钮全程显示；节点标题 11px 在 70% 下约 7.7px（按缩放推算）；第 1 步卡片标题格式和其他步不统一；做完后按 Tab 焦点会跳到顶栏；首页做完后出现两个同名「示例 · 用奶蛙做一个 LOGO」卡；顶栏「项目 › 画布」两个标签都被截断成同一串字。
