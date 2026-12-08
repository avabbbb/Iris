# Iris Browser Extension — Privacy Policy / 隐私政策

Last updated: 2026-12-08

The Iris browser extension ("the extension") is an open-source companion to Iris (https://github.com/avabbbb/Iris). This policy explains what the extension does with your data.

## What the extension handles

- **Media you choose.** Only images or videos you explicitly right-click and send are read. They are transferred to your own Iris canvas (iris.avabbbb.com or a local Iris at 127.0.0.1/localhost:37522) or to Iris Desktop on your computer through Native Messaging. The extension never scans whole pages or reads page content you did not select.
- **API keys you sync or enter.** After you approve pairing in the extension popup, AI provider keys from your Iris canvas can sync to the extension. They are encrypted on your device with a non-exportable AES-GCM key and stored in chrome.storage.local, partitioned by canvas origin. Unpairing, rejecting pairing, or enabling "clear on exit" in the canvas deletes them. Keys are shown masked (last 4 characters) and are never logged.
- **Prompt reverse-engineering.** When you choose "Reverse image prompt", the selected image is sent directly from your browser to the AI provider whose key you configured (e.g. Google, OpenAI, Anthropic, OpenRouter, or an OpenAI-compatible endpoint you set). Results are kept only in chrome.storage.session and are cleared when the browser closes.
- **Gateway direct fetch.** When your canvas is paired, requests your canvas makes to opencode.ai or runninghub.cn / runninghub.ai are sent directly from the extension to those services, limited to an allowlist of hosts and paths.
- **Local settings.** Pairing entries, recent import history (last 5), and small UI preferences are stored locally in your browser.

## What the extension does not do

- No analytics, tracking, or advertising.
- No data is sent to the developer or any server operated by the developer, other than your own Iris canvas you choose to pair with.
- No data is sold or shared with third parties. Data goes only to services you configure and use (your Iris canvas, Iris Desktop, and AI providers whose keys you supplied), under those providers' own privacy policies.

## Permissions

- activeTab, contextMenus, scripting: to send the media you right-click.
- storage: to keep encrypted keys, pairings, and settings locally.
- nativeMessaging: to talk to Iris Desktop on your computer.
- Host access to opencode.ai and runninghub: for the gateway direct-fetch feature. Optional access to other sites is requested only when you need it.

## Contact

Open an issue at https://github.com/avabbbb/Iris/issues.

---

## 中文摘要

Iris 浏览器扩展只处理你右键明确选择的图片和视频，传给你自己的 Iris 画布或本机 Iris Desktop，不扫描整页。配对后同步的 AI Key 用不可导出的 AES-GCM 密钥在本机加密保存，撤销配对即清空。反推提示词时，图片从你的浏览器直接发往你配置 Key 的模型服务商，结果仅存于会话存储，关浏览器即清空。扩展不含任何统计、追踪或广告，不向开发者服务器发送数据，不出售或分享你的数据。问题请在 https://github.com/avabbbb/Iris/issues 反馈。
