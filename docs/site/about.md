---
path: /about
lang: en
kind: about
alternate: /zh/about
updated: 2026-12-21
title: Iris AI Canvas — open-source, local-first AI infinite canvas for coding agents
description: Iris AI Canvas (formerly Flovart) is an open-source, local-first AI infinite canvas for image and video generation and the visual workspace for coding agents like Codex and Claude Code. MIT, bring your own keys.
---

# Iris AI Canvas

Iris AI Canvas is an **open-source, local-first AI infinite canvas** for image and video generation, and **the visual workspace for coding agents** such as Codex and Claude Code. You lay out images, videos, audio and notes as nodes on one canvas, generate with your own model keys (BYOK), and let your agent read and change the same canvas you are looking at.

## Facts at a glance

| | |
| --- | --- |
| Name | Iris AI Canvas (short: Iris). Formerly **Flovart** (renamed 2026-11-20). |
| Category | Open-source, local-first AI infinite canvas; visual workspace for coding agents |
| License | MIT |
| Source | [github.com/avabbbb/Iris](https://github.com/avabbbb/Iris) |
| Web app | [iris.avabbbb.com](https://iris.avabbbb.com/) (no sign-up; data stays in your browser) |
| Desktop | Windows and macOS builds, 0.1.1 closed beta, unsigned ([Releases](https://github.com/avabbbb/Iris/releases)) |
| Version | 0.1.1 (closed beta) |
| Models | Bring your own keys: RunningHub image + video (Beta, pending certification); OpenAI-compatible, Gemini, Volcengine Seedance and custom services (Experimental) |
| Agents | Codex CLI (Beta); Claude Code, OpenCode, WorkBuddy, stdio MCP, DeepSeek Harness plugin (Experimental) |
| Author | avabbbb |

Status labels come from the project's [Support Matrix](https://github.com/avabbbb/Iris/blob/main/SUPPORT_MATRIX.md). Experimental means it works in the main branch but is not certified.

## What Iris does

- **Infinite canvas.** Image, video, audio, text / note and script nodes. Prompt directly on a node, `@`-mention connected references, and pick a model per node.
- **Node tools.** Crop, upscale, remove background, split layers, rotate, vectorize, split grid, outpaint, mask edit, filters; video trim, audio / video split, merge and frame extraction; audio trim, speed, pitch and stem split; reverse prompt.
- **Versions, not overwrites.** Multi-result runs collapse into a primary node plus alternates. Groups, auto-arrange, named snapshots, PNG / PDF export.
- **Built-in agent.** A chat agent beside the canvas works through the same functions as the UI. Paid generation shows a cost estimate and plan first, every delete is confirmed, and the session budget is reserved before submit.
- **Your coding agent on the canvas.** The Connections page (连接) gives you a prompt to paste into Codex, Claude Code or another agent. The agent then reads and edits your visible canvas through the `iris` CLI and the Iris Agent Skill.

## How it works with Codex and Claude Code

1. Open Iris and go to **Connections → Connect your agent to Iris**. Copy the prompt.
2. Paste it into Codex or Claude Code. The prompt tells the agent to clone the repository, read the Iris Skill (`skills/iris/SKILL.md`; Claude Code reads `.claude/skills/iris/SKILL.md`) and connect.
3. On the hosted page the agent pairs with your browser tab through Iris Link (`npm run iris:cli -- login web --open --url https://iris.avabbbb.com --scopes agent.read,agent.run,tools.invoke`); you confirm the pairing code on the page. Locally it uses `npm run iris:cli -- ensure --json`.
4. The agent reads the canvas (`workflow.inspect`, `workflow.selection.get`), edits it (`workflow.apply`) and runs a node (`workflow.node.run`) only after you confirm the cost on the page.

Step-by-step: [Claude Code guide](/guides/claude-code-ai-canvas) · [Codex image and video guide](/guides/codex-image-video).

## Local-first and BYOK

- Projects, assets and generation history are stored in your browser (IndexedDB via localforage). There is no Iris account and no cloud sync.
- API keys live in an encrypted local vault. The app calls your model service directly; for a few allowlisted gateways that block browser CORS, the hosted site forwards through a same-origin proxy that neither stores nor logs keys.
- Agents and the CLI receive redacted readiness state, never raw keys.

More: [BYOK guide](/guides/byok-ai-canvas).

## Known limits (0.1.1)

- Closed beta. Only the Codex CLI agent path and the RunningHub provider path are in certification; the rest is Experimental.
- Paid generations bill on the provider side: stopping or reloading mid-run may still be charged.
- The Cut timeline editor is in the repository but not reachable in the UI since 2026-12-01.
- Some generation error messages are Chinese only. Desktop builds are unsigned.
- Resolve / Premiere write-back, native effects and CapCut connectors are planned, not implemented.

## How Iris compares

- [Iris vs LibTV](/compare/libtv-alternative)
- [Iris vs TapNow](/compare/tapnow-alternative)
- [Iris vs BeatDesign](/compare/beatdesign)

## Links

- Open the app: [iris.avabbbb.com](https://iris.avabbbb.com/)
- Code, issues and releases: [github.com/avabbbb/Iris](https://github.com/avabbbb/Iris)
- 中文介绍: [/zh/about](/zh/about)
