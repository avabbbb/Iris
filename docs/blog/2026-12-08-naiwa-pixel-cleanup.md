# 清理：移除像素奶蛙渲染件与 #/naiwa 预览页

2026-12-08 起产品里的奶蛙只用用户自己的原画（`NaiwaAgent` / `NaiwaFace`）。像素精灵的渲染件 `NaiwaPixel.tsx` 已经没有任何产品代码在用，只剩 `#/naiwa` 预览页（`NaiwaGallery.tsx`）和测试还在引用它。这一轮把它们移除，避免以后有人照着预览页又把像素奶蛙接回产品。

![前后对比](../reports/2026-12-08-naiwa-pixel-cleanup/cmp.jpg)

报告：[docs/reports/2026-12-08-naiwa-pixel-cleanup](../reports/2026-12-08-naiwa-pixel-cleanup/README.md)
