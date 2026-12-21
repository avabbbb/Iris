---
path: /guides/byok-ai-canvas
lang: en
kind: guide
updated: 2026-12-21
title: Bring your own keys (BYOK) AI canvas — Iris AI Canvas guide
description: Use your own API keys for image and video models on Iris AI Canvas, an open-source, local-first AI infinite canvas. Which providers work, where keys are stored, custom endpoints and cost approval.
---

# A BYOK AI canvas: use your own model keys

Iris AI Canvas has **no Iris account and no Iris credits**. You connect the model services you already pay for, with your own API keys, and Iris calls them from your browser (or the desktop app). The canvas itself is free to edit without any key.

## Supported services (Iris 0.1.1)

| Service | What it is used for | Status |
| --- | --- | --- |
| RunningHub | Image and video generation | Beta, pending certification (the provider path in certification) |
| OpenAI-compatible endpoints | Whatever the endpoint serves (text, image) | Experimental |
| Gemini, Veo and xAI adapters | Per adapter | Experimental |
| Volcengine Ark (Seedance) | Video (and image where the service offers it) | Experimental |
| Custom service (`iris.service/1`) or user script adapter | What you declare | Experimental |

Source: the repository's [Support Matrix](https://github.com/avabbbb/Iris/blob/main/SUPPORT_MATRIX.md) and [Getting Started](https://github.com/avabbbb/Iris/blob/main/docs/overview/quick-start.en.md). Iris ships protocol adapters, not a hardcoded model list.

## Add a service

1. Open **Settings** in Iris and add an AI service, or choose **Custom Provider**.
2. **Service address**: for example `https://api.example.com/v1`. Iris normalizes compatible paths.
3. **API key**: stored encrypted on your device; never written into projects or prompts.
4. **Models**: discovered automatically when the service exposes `/models`, or declared by you: display name, node type (text / image / video), parameters, reference limits and optional pricing.

Image results can come back as `b64_json`, a data URL, an HTTPS image URL, or a Markdown image link in a chat completion.

## Where your key goes

- Your key lives in the local encrypted vault (localforage) in your browser, or in the desktop app.
- Requests go straight from the page to your service. A short allowlist of gateways that reject browser CORS goes through the hosted site's same-origin proxy (`/api/llm-proxy/*`), which forwards only and neither stores nor logs keys or prompts.
- Agents and the CLI see masked readiness only (`provider.status` lists configured services with masked keys). An agent is never allowed to read, write or move a key.
- Treat your browser profile as part of the secret boundary.

## Cost and approval

- Paid generation shows a cost estimate and a generation plan card before it runs.
- Models without declared pricing are treated as unknown cost and always require approval.
- The session budget is reserved before submit, and an unknown submit is queried instead of resubmitted, so a retry does not charge twice.
- Billing happens at your provider: stopping or reloading mid-generation may still be charged.

## Why BYOK on a canvas

- You keep your provider account, price and data terms; Iris adds no markup because it sells nothing.
- You can mix services per node: one model for key frames, another for video.
- The project stays on your device, so switching providers does not mean exporting from a hosted workspace.

## 中文要点

Iris 不卖积分、没有账号：在设置里加你自己的模型服务和 Key（RunningHub 图片 + 视频为 Beta 认证中；OpenAI 兼容、Gemini、火山 Seedance 等为 Experimental），Key 加密存在本机，页面直连服务商。付费生成先报价、未声明价格的模型一律要批准；中途停止仍可能被服务商扣费。

## Related

- [What Iris AI Canvas is](/about)
- [Codex image and video guide](/guides/codex-image-video)
- [Claude Code guide](/guides/claude-code-ai-canvas)
