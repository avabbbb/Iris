---
path: /compare/beatdesign
lang: en
kind: compare
updated: 2026-12-21
title: Iris AI Canvas vs BeatDesign — two open-source, local-first AI canvases
description: Iris AI Canvas vs BeatDesign: both are open-source, local-first AI canvases that coding agents can drive. License, agent path, providers, editor and maturity compared from public sources, checked 2026-12-21.
---

# Iris AI Canvas vs BeatDesign

Iris AI Canvas and [BeatDesign](https://github.com/BeatAPI/BeatDesign) are close cousins: both are **open-source, local-first AI canvases for image and video**, and both let a coding agent work in the same project you see in the browser. The differences are in the agent path, the model providers, the editor and the license.

BeatDesign facts come from its [GitHub README](https://github.com/BeatAPI/BeatDesign), checked on **2026-12-21** (latest release shown: v0.2.5, October 2026). Iris facts come from the [Iris repository](https://github.com/avabbbb/Iris) (version 0.1.1).

## Side by side

| | Iris AI Canvas | BeatDesign |
| --- | --- | --- |
| Tagline | Open-source, local-first AI infinite canvas; the visual workspace for coding agents | "Local-first AI canvas and timeline. Any MCP agent. Open-source alternative to Higgsfield." |
| License | MIT | Apache-2.0 |
| How you run it | Hosted web app (no sign-up) at [iris.avabbbb.com](https://iris.avabbbb.com/), from source (`npm`), or desktop beta (Windows / macOS) | From source: Node.js 22+, pnpm 10+, then `pnpm dev` on `127.0.0.1:3020`; desktop packaging is outside the current release |
| Agent path | `iris` CLI + Agent Skill is the default (Codex CLI Beta; Claude Code, OpenCode, WorkBuddy Experimental); stdio MCP with five tools is Experimental | MCP first: 30 tools in v0.2.5, 38 in current source; stdio and Streamable HTTP; lists Claude Code, Codex, Cursor and many other hosts as supported |
| Models | BYOK adapters: RunningHub (Beta), OpenAI-compatible, Gemini, Seedance, xAI, custom (Experimental) | BeatAPI is the built-in provider (your BeatAPI key); provider adapters are an extension point |
| Editor | Rich node tools on the canvas; the Cut timeline editor is in the repo but not reachable in the UI since 2026-12-01 | Canvas plus a browser-native timeline editor with MP4 export (WebCodecs + Mediabunny) |
| Built-in agent | Yes: a chat agent beside the canvas with spend and delete approval gates | Not described in the README (agents connect over MCP) |
| Languages | Chinese and English UI | English, Chinese, Japanese |
| Popularity | See GitHub | 403 stars and 61 forks on 2026-12-21 |

## Choose BeatDesign if

- you want a working canvas-to-timeline editor and MP4 export today;
- your agent is MCP-first (Cursor, Windsurf, Copilot and others) and you want a broad tested host list;
- BeatAPI as your model provider suits you.

## Choose Iris if

- you want to open a hosted page and start without installing anything;
- you want to bring keys for several providers (RunningHub, OpenAI-compatible, Gemini, Seedance, custom endpoints);
- you want a built-in agent with spend approval plus a CLI + Skill path for Codex and Claude Code;
- you prefer the MIT license.

## Honest gaps

- Both projects are young; Iris is a 0.1.1 closed beta with most integrations Experimental.
- No output-quality or speed benchmark between the two has been run (data pending).

## 中文要点

两者都是开源、本地优先、能让 Coding Agent 操作的 AI 画布。BeatDesign：Apache-2.0，MCP 优先（v0.2.5 有 30 个工具），自带时间线剪辑和 MP4 导出，模型走 BeatAPI。Iris：MIT，有免安装的在线版和桌面内测版，CLI + 技能包是默认 Agent 路径，多家模型自带密钥，内置带花费审批的 Agent；Cut 剪辑器目前界面不可达。BeatDesign 信息来自其 GitHub README，核对日期 2026-12-21。

## Sources (checked 2026-12-21)

- BeatDesign README: [github.com/BeatAPI/BeatDesign](https://github.com/BeatAPI/BeatDesign)
- Iris: [README](https://github.com/avabbbb/Iris#readme) · [Support Matrix](https://github.com/avabbbb/Iris/blob/main/SUPPORT_MATRIX.md)

Something out of date? [Open an issue](https://github.com/avabbbb/Iris/issues).
