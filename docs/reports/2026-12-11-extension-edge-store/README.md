# 「安装插件」改为打开 Edge 商店（2026-12-11）

分支 `fix/extension-edge-store-url`。

## 一句话

点左下卡片「用 Iris 浏览器插件直连模型网关」里的「安装插件」，现在打开已上架的 Edge 商店页，不再打开 GitHub 上的说明文档。商店装好的插件，点「重新检测」也能认出来。

## 用户看到的变化

| | 以前 | 现在 |
|---|---|---|
| Edge 里点「安装插件」 | 构建没配地址时打开 GitHub 的 extension/README.md | 打开 Edge 商店 Iris 页，点「获取」即可安装 |
| Chrome 里点「安装插件」 | 打开 GitHub 的 extension/README.md（要自己从源码构建再旁加载） | 打开同一个 Edge 商店页；页面顶部提示「要安装加载项，你需要新版 Microsoft Edge」 |
| 从商店装好后点「重新检测」 | 只有构建时设了 `VITE_IRIS_EXTENSION_IDS` 才认得商店 ID | 商店 ID 内置在代码里，默认就认 |

截图（1440×900，走正常界面：首页示例 → 画布 → 设置 → 导入配置（一个 OpenCode 网关）→ 关闭设置 → 左下卡片 → 安装插件）：

- 以前，Chrome UA：新标签页是 GitHub 说明文档 `img/before-chrome-newtab.png`
- 现在，Chrome UA：卡片 `img/chrome-card.png`，新标签页 `img/chrome-newtab.png`
- 现在，Edge UA：卡片 `img/edge-card.png`，新标签页 `img/edge-newtab.png`

两次打开的地址都是 `https://microsoftedge.microsoft.com/addons/detail/iris/ooamcofegnmpkjjnhcakpgecjihopjib`。

注意：截图用的是 Playwright 自带的 Chromium，只是把 UA 改成了 Edge。商店还会看浏览器的其他特征，所以 Edge UA 那张也显示「与你的浏览器不兼容」，和 Chrome 那张一样。在真正的 Edge 里，这一页的「获取」按钮是可以点的。这一点本轮没有在真 Edge 上验证。

## 商店信息（2026-12-11 核对）

- 名称 Iris，开发者 avabbbb，版本 1.9.0，2026-12-09 更新，商店产品 ID 0RDCKCNK5PVT。
- 扩展 ID `ooamcofegnmpkjjnhcakpgecjihopjib`。
- 带 slug 的地址 `https://microsoftedge.microsoft.com/addons/detail/iris/ooamcofegnmpkjjnhcakpgecjihopjib` 返回 200，标题「Iris - Microsoft Edge Add-ons」。代码里用的是这个。

## 原因

`services/extensionInstallPrompt.ts` 的 `EXTENSION_STORE_URLS` 只读构建时的环境变量。变量为空时，`extensionInstallUrl()` 回退到 GitHub 的 extension/README.md。

补充一个排查时发现的情况：main 上 c634e2b3（12-10）已经在 `.env.production` 里加了 Edge 地址，线上包（commit 49452e8b）里也确实有。但那次提交故意让「非 Edge 浏览器」回退到 GitHub。所以在 Chrome 里点，线上仍然打开 GitHub。本次改动同时解决了这两点：地址写进代码默认值，Chrome 也去商店页。

## 改了什么

1. `services/extensionInstallPrompt.ts`
   - 第 19–30 行：新增 `IRIS_EDGE_STORE_URL`。`EXTENSION_STORE_URLS.edge` 的默认值改为它。`VITE_IRIS_EXTENSION_EDGE_URL` / `VITE_IRIS_EXTENSION_CHROME_URL`（以及旧名 `VITE_FLOVART_*`）有值时，仍然优先用变量。
   - 第 39–55 行：`extensionInstallUrl()` 的顺序。Edge：先 Edge 商店，再 Chrome 商店。其他浏览器：先 Chrome 商店，再 Edge 商店。两个都不是 https 地址时，才回退到 GitHub。
2. `services/extensionBridge.ts`
   - 第 81–89 行：新增 `IRIS_STORE_EXTENSION_IDS = ['ooamcofegnmpkjjnhcakpgecjihopjib']`。ID 逐个写死，不用通配符。
   - 第 315–318 行：新增 `defaultExtensionIds()`，返回「环境变量 ∪ 商店 ID ∪ 旁加载 ID」，去重，只保留 32 位 a–p 的 ID。
   - 第 327 行：`getExtensionBridge()` 改用它。网页端所有认扩展 ID 的地方（检测、配对、`extensionDirectFetch` 直连、Key 同步）都经过这个单例，只有这一处来源。
3. `.env.production`：删掉 `VITE_IRIS_EXTENSION_EDGE_URL` 那一行。它用的是不带 slug 的旧地址，会盖掉代码默认值。`VITE_IRIS_EXTENSION_IDS` 保留（与默认值相同，不影响结果）。
4. `extension/register-native-host.ps1` 第 3–5 行：`-ExtensionId` 不再必填。不传时默认放行商店 ID 和旁加载 ID 两个真实 ID。
5. `extension/README.md` 第 16、45–46、53 行：写明商店 ID 和商店地址已内置；说明 Native Host 脚本的默认值；上架 Chrome 后要加 ID 的位置。
6. `tests/extensionInstallPrompt.test.ts` 第 4–19 行（import），第 106–183 行（用例）。新增：
   - 默认 URL：不设变量时 `EXTENSION_STORE_URLS.edge` 等于带 slug 的商店地址，chrome 为空。
   - Edge UA 默认打开 Edge 商店。
   - Chrome UA 在没有 Chrome 商店地址时也打开 Edge 商店，不是 GitHub。
   - 两个都配置时各去各的商店；环境变量可覆盖默认值。
   - 两个都不可用（空地址、`javascript:`、`http:`）时才回退 GitHub。
   - 默认 ID：不设变量也包含商店 ID 和旁加载 ID，没有通配符；环境变量追加、去重、丢掉 `*`。
   - 模拟「从商店装好后点重新检测」：桥先连商店 ID，识别成功（状态 none，版本 1.9.0），卡片的动作从「安装」变为「配对」。
7. `CHANGELOG.md`：Unreleased 下加一条。

## Native Host / 安装器

- 仓库里没有占位 ID。NSIS 安装器（`src-tauri/tauri.conf.json`）目前不注册 Native Host，也就没有 `allowed_origins` 要改。
- 唯一写 `allowed_origins` 的地方是开发用的 `extension/register-native-host.ps1`，已按上面第 4 条改了默认值。
- `src-tauri` 里 Rust 测试用的 `abcdefgh…`、`mmmm…` 是测试数据，不是占位，没有改。

## Chrome 的方案和理由

Chrome 不能从 Edge 商店直接安装扩展。可选的有两个：

- 打开 Edge 商店页（采用）。页面会明确提示「要安装加载项，你需要新版 Microsoft Edge」，并给出下载 Edge 的链接，「获取」按钮显示「与你的浏览器不兼容」（见 `img/chrome-newtab.png`）。用户一眼就知道该换 Edge。
- 回退 GitHub 说明（没采用）。那份 README 的安装步骤要先 `npm run ext:build` 从源码构建，再到扩展管理页「加载解压缩的扩展」。发布页也没有打包好的插件可下载。对普通用户来说，这条路走不通，而且看不出下一步该做什么。

以后上架 Chrome 网上应用店时，设置 `VITE_IRIS_EXTENSION_CHROME_URL`，或者把地址写进 `EXTENSION_STORE_URLS.chrome` 的默认值，同时把那边的 ID 加进 `IRIS_STORE_EXTENSION_IDS`。之后 Chrome 会自动去 Chrome 商店。

## 验证

- `npx tsc --noEmit`：通过（单独运行）。
- `npx vitest run`：跑了 23 个相关文件，172 个用例全部通过（tests/*xtension*、buildEnvCheck、backendArchitectureV2、llmCorsProxy）。
- `npm run docs:check`：通过。
- Playwright 截图：dev 服务器端口 37670，见上。

## 没验证到的

- 没有在真正的 Edge 里点「获取」完成安装，也没有用真插件走一遍「重新检测」。这两步只用单测里的模拟 runtime 验证过。
- `register-native-host.ps1` 的默认参数没有在 Windows / PowerShell 上实际运行过（沙箱里没有 pwsh）。
- 线上要重新部署（Deploy Worker 是手动触发）后才会生效。
