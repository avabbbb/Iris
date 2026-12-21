---
path: /guides/claude-code-ai-canvas
lang: en
kind: guide
updated: 2026-12-21
title: Use Claude Code with an AI canvas — Iris AI Canvas guide
description: Connect Claude Code to Iris AI Canvas, the open-source AI infinite canvas, so it can read your canvas, add image and video nodes and run generations you approve. Real steps and commands, status Experimental.
---

# Use Claude Code with an AI canvas

Iris AI Canvas gives Claude Code a visual workspace: Claude Code reads and edits the same infinite canvas you are looking at, through the `iris` CLI and the Iris Agent Skill. You see each change live, and anything that costs money waits for your confirmation on the page.

> Status: **Experimental** in Iris 0.1.1. The shared Skill / CLI surface works in the main branch; a real Claude Code login and a public-install run are not certified yet ([Support Matrix](https://github.com/avabbbb/Iris/blob/main/SUPPORT_MATRIX.md)). The certified agent path today is Codex CLI (Beta).

## What you need

- Node.js 22.19 or newer, Git, and Claude Code.
- Iris open in a browser: the hosted app at [iris.avabbbb.com](https://iris.avabbbb.com/) or a local run from source.
- For generation: an AI service added in Iris Settings (your own key). Editing the canvas needs no key.

## Steps

1. **Copy the prompt from Iris.** In Iris, open **Connections** (连接) and find **Connect your agent to Iris**. Click copy. The prompt already contains your current project and canvas id, the commands and the rules.
2. **Paste it into Claude Code.** Claude Code clones the repository and installs it:

```bash
git clone https://github.com/avabbbb/Iris.git && cd Iris && npm install
```

   It then reads the Iris Skill at `.claude/skills/iris/SKILL.md` (the same Skill as `skills/iris/SKILL.md`).

3. **Connect to your canvas.** On the hosted page, the browser cannot reach a local http service, so the agent pairs with your tab through Iris Link:

```bash
npm run iris:cli -- login web --open --url https://iris.avabbbb.com --scopes agent.read,agent.run,tools.invoke
npm run iris:cli -- link status --json
```

   A pairing code appears in the terminal and on the Iris page; check that they match and click **Allow**. Model keys stay in your browser. For a local run from source, the agent uses `npm run iris:cli -- ensure --json` and `npm run iris:cli -- status --json` instead.

4. **Read before writing.** The agent runs `workflow.inspect` and `workflow.selection.get` and checks the project title, node titles and node count against what you describe. If they differ it is on the wrong canvas and stops.
5. **Edit the canvas.** Changes go through one `workflow.apply` call with the expected revision and a unique mutation id, so the agent never overwrites edits you made meanwhile.
6. **Generate only after you confirm.** The agent estimates cost with `workflow.cost.estimate`, tells you the run count, model and estimate, and runs `workflow.node.run` only after you confirm on the page. An approval the agent fills in itself does not count.

## Optional: stdio MCP

Iris also ships a local stdio MCP server (`node tools/iris/mcp-server.js`, run from the repository) that exposes the same five stable operations. Add it to Claude Code as a local stdio server following Claude Code's own MCP documentation. Status: Experimental. The CLI + Skill path above is the default.

## What Claude Code can and cannot do here

- Can: inspect the canvas and selection, add and connect image / video / audio / text nodes, write prompts, run a node you approved, import local media and export results.
- Cannot: read, print or move your API keys; approve its own spend; delete without your confirmation; write browser storage or a provider's private API directly.

## Troubleshooting

- *"Not ready" from ensure or link status:* the agent reports the public state and stops; open Iris in the browser and retry the pairing.
- *Wrong canvas:* open the right canvas in Iris and copy the prompt again (it carries the canvas id).
- *Missing AI service:* add one in Iris Settings; the agent is not allowed to handle keys. See the [BYOK guide](/guides/byok-ai-canvas).

## 中文要点

在 Iris 的「连接 → 让你的 Agent 接入 Iris」复制提示词，发给 Claude Code。它会克隆仓库、读 `.claude/skills/iris/SKILL.md`，在线版用 `login web` 经 Iris Link 配对（页面上核对配对码），本地用 `ensure`。先 `workflow.inspect` 再 `workflow.apply`，付费的 `workflow.node.run` 必须等你在页面上确认。Claude Code 路径目前是 Experimental。

## Related

- [What Iris AI Canvas is](/about)
- [Generate images and video from Codex](/guides/codex-image-video)
- [Iris vs BeatDesign](/compare/beatdesign) (another open-source canvas that works with agents)
