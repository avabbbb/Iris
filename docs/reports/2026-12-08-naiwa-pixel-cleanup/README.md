# 清理：移除像素奶蛙渲染件与 #/naiwa 预览页（2026-12-08）

![前后对比](cmp.jpg)

2026-12-08 起产品里的奶蛙只用用户自己的原画（`NaiwaAgent` / `NaiwaFace`）。像素精灵的渲染件 `NaiwaPixel.tsx` 已经没有任何产品代码在用，只剩 `#/naiwa` 预览页（`NaiwaGallery.tsx`）和测试还在引用它。这一轮把它们移除，避免以后有人照着预览页又把像素奶蛙接回产品。

## 改了什么

- 删除 `components/brand/NaiwaGallery.tsx`、`components/brand/NaiwaPixel.tsx`、`styles/naiwaGallery.css`。
- `RouterHost.tsx`：去掉 `#/naiwa` 路由和懒加载；打开 `#/naiwa` 现在走通配路由回到首页。`#/cards` 示例页保留。
- `styles/naiwa.css`：去掉只给 `NaiwaPixel` 用的 `.naiq` 精灵条规则（含减弱动效里的停帧规则）。
- `tests/naiwaAgentSystem.test.tsx`：去掉对 `NaiwaPixel` 的渲染断言；改为断言 `naiwa.css` 里没有 `.naiq`、路由里没有 `#/naiwa`、`NaiwaPixel.tsx` 不存在。
- `docs/design/DESIGN.md`：token 表、§16 奶蛙、§16.5 代码清单同步（不再列 `NaiwaPixel` 与预览页）。

## 刻意保留

- `components/brand/naiwaPixelArt.ts`：`NaiwaAgent`、`naiwaAgentModel`、`NaiwaPresenceLayer` 还在用它的角色表、身份色映射和 `naiwaLookFrom`，不能删。里面的像素精灵条数据现在只有测试在读，要瘦身得另做一轮（先把这几处依赖挪到 `naiwaAgentModel`）。
- `components/brand/NaiwaThinking.tsx`：没有任何文件引用它，但它不是像素件，也不属于这次「#/naiwa 预览页」的范围；留作下一轮确认后再删。

## 验证

- `npx tsc --noEmit -p .`：0 错误；`grep` 确认已无对 `NaiwaPixel` / `NaiwaGallery` / `naiwaGallery.css` 的引用。
- `vitest`：`naiwaAgentSystem`、`homeEntrance`、`naiwaCanvasApproval`、`tapnowCanvasParity` 全过。
- `guard:portability` / `guard:module-case` / `guard:architecture` / `docs:check` 全过。
- 截图（Playwright 1440×900）：Before 打开 `#/naiwa` 是像素奶家人预览页；After 同一地址回到项目首页。
