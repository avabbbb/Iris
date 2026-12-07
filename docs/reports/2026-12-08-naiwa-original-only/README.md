# Agent 形象只用原画奶蛙：去掉像素 / 黏土皮肤（2026-12-08）

![前后对比](cmp.jpg)

Iris 的 Agent 形象只该是用户自己画的那只奶蛙（`public/favicon.png`）。但「我的偏好」里还摆着两张皮肤卡：「3D 黏土原图」是另一套黏土小人，「像素奶家人」的名字也还停在像素画时代。现在皮肤选择整个拿掉，只剩原画；几个 Agent 同时干活时，不再换成别的「家人」角色，而是同一只奶蛙，身上一圈细细的身份色环，旁边写名字。

## 改了什么
- `stores/useNaiwaSpriteStore.ts`：`NaiwaSpriteSkin` 只剩 `'face'`，默认 `face`；旧存值 `pixel` / `clay` / `hand` 读出来都迁到 `face`。
- `components/brand/NaiwaSprite.tsx`：不再渲染 3D 黏土 WebP，所有状态都是原画拆层的 `NaiwaFace`（`resolveClayPose` / `clayAssetUrl` 只为兼容保留，产品不再调用）。
- `components/workflow/CanvasPreferencesPopover.tsx`：删掉「3D 黏土原图 / 像素奶家人」两张卡，换成一行预览「奶蛙 1 号 · 奶蛙 2 号」（薄荷环 / 天蓝环）+ 一句说明；标题改为「Agent 奶蛙形象」。
- `components/brand/NaiwaPresenceLayer.tsx` + 新 `styles/naiwaTeam.css`：画布上两个以上 Agent 同时在场（`data-team`）时，每只奶蛙挂 1.5px 身份色细环，名字标签常驻（以前只在悬停时出现）；单个 Agent 保持光着、没有环。

## 没做
- `NaiwaPixel.tsx` / `naiwaPixelArt.ts` 仍在仓库里，只被 `#/naiwa` 样张页和单元测试使用；删除文件要连带改样张页与 20+ 条测试，本轮不动（推送脚本也不支持删文件）。
- 画布多 Agent 在场的真实截图：本机没配 AI Key，起不来真实并发运行；`data-team` 行为由单元测试覆盖。

## 验证
- Playwright 1440×900，真实入口（首页 → 示例 → 画布 →「我的偏好」）前后截图，见上图。
- `tsc --noEmit` 0 错误；`tapnowCanvasParity` / `naiwaAgentSystem` / `naiwaCanvasApproval` / `themeAppleGlass` / `hoverFeedbackTapnow` 5 个文件 65 项通过；`guard:architecture` / `guard:portability` / `guard:module-case` 通过。
