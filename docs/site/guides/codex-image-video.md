---
path: /guides/codex-image-video
lang: en
kind: guide
updated: 2026-12-21
title: Generate images and video from Codex on a visual canvas — Iris AI Canvas guide
description: How OpenAI Codex CLI builds and runs image and video generation on Iris AI Canvas, an open-source AI infinite canvas, using your own model keys. Real commands, cost confirmation, status Beta.
---

# Generate images and video from Codex on a canvas

Codex is good at plans and files; Iris AI Canvas gives it a place to put pictures and clips. With Iris, Codex lays out a storyboard or product shots as nodes on an infinite canvas, writes the prompts, and runs image and video models with **your own keys**, while you watch and approve each paid run.

> Status: **Codex CLI + Browser Workflow is Beta** in Iris 0.1.1, the main agent path of this release. Five consecutive real `codex exec` trials drove a real browser canvas through the CLI (evidence in the repository). The real provider wire is still in progress ([Support Matrix](https://github.com/avabbbb/Iris/blob/main/SUPPORT_MATRIX.md)).

## What you need

- Node.js 22.19+, Git and Codex CLI.
- Iris open: [iris.avabbbb.com](https://iris.avabbbb.com/) or a local run (`npm run iris:cli -- start --source --web --open`).
- An image / video service in Iris Settings. RunningHub image + video is the path in certification (Beta, pending certification); OpenAI-compatible, Gemini and Volcengine Seedance are Experimental.

## Connect Codex

1. In Iris open **Connections → Connect your agent to Iris** and copy the prompt.
2. Paste it into Codex. It clones `https://github.com/avabbbb/Iris`, runs `npm install` and reads `skills/iris/SKILL.md` (also projected to `.agents/skills/iris/`).
3. Hosted page: Codex pairs with your tab through Iris Link (`npm run iris:cli -- login web --open --url https://iris.avabbbb.com --scopes agent.read,agent.run,tools.invoke`); you confirm the code on the page. Local run: `npm run iris:cli -- ensure --json`.

## From brief to image and video

1. **Inspect.** `npm run iris:cli -- workflow.inspect --project-id <canvas-id> --summary --json` shows what is on the canvas; `workflow.selection.get` shows what you selected.
2. **Lay out nodes.** Codex batches related edits into one `workflow.apply` (for example: a script node, three image nodes for key frames, one video node connected to the first frame).
3. **Quote.** `npm run iris:cli -- workflow.cost.estimate --project-id <canvas-id> --node-ids '["<node id>"]' --json`. Codex tells you how many runs, which model and the estimate. Models without declared pricing count as unknown cost and always need approval.
4. **Run after you confirm.** `npm run iris:cli -- workflow.node.run --project-id <canvas-id> --node-id <node id> --idempotency-key <key> --json`. The idempotency key means a retry never double-charges; an unknown submit is queried, not resubmitted.
5. **Review on the canvas.** Several results collapse into a primary node plus alternates. Pick the one you want; a late result never overwrites your choice.
6. **Local media.** `workflow.media.import --file <path>` brings a local file in; `workflow.export --node-ids '[...]' --output <path>` writes results to disk. No S3 or R2 needed.

## Reuse a good run

When a task that Iris handed to the local Codex works, you can click **Save as Skill** under "Local Codex sessions" in the Iris chat sidebar. It keeps your ask, the steps and the output types for next time.

## Limits

- Paid generations bill on the provider side; stopping or reloading mid-run may still be charged. Check the provider console before rerunning.
- Iris does not resell models or credits. What you can generate depends on the service you connect.
- No benchmark of generation speed or quality is published for this path yet (data pending).

## 中文要点

Codex 通过 Iris CLI 在画布上排节点、写提示词，用你自己的密钥跑图片和视频模型。流程：连接页复制提示词 → Codex 读技能包并连接 → `workflow.inspect` → `workflow.apply` 排节点 → `workflow.cost.estimate` 报价 → 你在页面确认后 `workflow.node.run`。Codex 路径为 Beta，RunningHub 图片 + 视频为 Beta（认证中）。

## Related

- [Claude Code guide](/guides/claude-code-ai-canvas)
- [Bring your own keys](/guides/byok-ai-canvas)
- [What Iris AI Canvas is](/about)
