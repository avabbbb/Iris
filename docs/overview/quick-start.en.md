# Getting Started

Five deployment options — pick the one that fits you:

> Prefer not to install? The official WebUI is at [iris.avabbbb.com](https://iris.avabbbb.com). It is served by a Cloudflare Worker named `iris` (Workers + static assets, entry `worker/index.ts`). Besides the static app it runs only a same-origin LLM proxy at `/api/llm-proxy/*`, which forwards requests for a short allowlist of gateways that reject browser CORS and never stores or logs keys or prompts. Project data still lives in your browser.

## Option 1: Run Locally

```bash
git clone https://github.com/avabbbb/Iris.git
cd Iris
npm install
npm run iris:cli -- start --source --web --open
```

The launcher prepares the WebUI and local Browser Agent together, then opens the main Workflow route `#/app` with a one-time bootstrap handoff. Do not paste `37522` into the address bar and expect Agent binding; the direct URL is only the ordinary WebUI. On first run you land on an empty new Canvas that you can edit without any AI service; add an AI service in Settings when you are ready to generate.

In source mode, `37522` is only the preferred port. If it is occupied, Iris automatically selects an available loopback port and reports the actual URL. For an isolated test run, use `npm run iris:cli -- start --source --web --web-port=0 --agent-port=0 --no-open --json`.

Do not use `--open` for automated browser acceptance because it delegates to the Windows default browser. Run `npm run test:browser:chrome` instead; it uses Playwright's Chrome for Testing executable, an isolated profile, dynamic ports, and a one-time bootstrap URL, then cleans up the test processes.

> For the Closed Beta, configure RunningHub (image + video): it is the only provider path in certification, currently Beta (pending certification). Other providers, including Gemini and OpenAI-compatible BYOK, are Experimental. See the [Support Matrix](../../SUPPORT_MATRIX.md).

## Option 2: Use an Agent / CLI / MCP with Workflow

Use the current Skill/CLI integrations for Codex, Claude Code and OpenCode, or the WorkBuddy CLI Connector. An experimental local stdio MCP server shares the existing operations. Check the [Support Matrix](../../SUPPORT_MATRIX.md) for each client's actual certification status; the TeleAgent preparation package is not a verified client integration.

```bash
npm run iris:cli -- status --json
npm run iris:cli -- start --open --json  # only when status is not ready
npm run iris:cli -- workflow.inspect --json
```

Normal work uses status, workflow.inspect, workflow.selection.get, workflow.apply and workflow.node.run. Use ensure for connection setup and command.list/schema for discovery or diagnostics. Check the target and revision before writes, then inspect the result. Deterministic commands do not require a second internal AI.

Start the MCP server from the source checkout:

```bash
node tools/iris/mcp-server.js
```

Configure that process in a client supporting local stdio, with this repository as its working directory; verify the client's own configuration format and version. The five MCP tools still operate on the bound, visible Browser Workflow. They are not headless native-effect tools. See the [Agent Integration](../design/12-agent.md).

Existing DSH integrations keep their service entry point; other users do not need DSH or a director/Dock setup. Agents and transports must not read, print or store raw Provider keys. Tool access is not approval for paid generation.

The [main design](../design/00-overview.md) defines future native effects and internal Agent entry points. A working panel or MCP handshake does not certify those capabilities.

## Option 3: Bring Your Own Models & Third-Party Services (BYOK / `iris.service/1`)

Iris does not ship hardcoded model maps; it provides protocol adapters (OpenAI-compatible, Gemini, Ark, Veo, xAI, RunningHub, user scripts) for connecting your own model endpoints or enterprise intranet gateways. Select **Custom Provider** in Settings:

1. **Service address** — Enter your endpoint address (for example, `https://api.example.com/v1`; Iris normalizes compatible paths automatically).
2. **API Key** — Enter the credential for this AI service (stored encrypted locally; never leaked into projects or prompts).
3. **Model & capability declaration** — Iris discovers models automatically when the service exposes `/models`, or you can declare display name, node type (text / image / video), parameters, reference limits, and optional pricing (`iris.service/1`). Models without declared pricing are treated as unknown-cost and always require approval before spend.

> **Note on adaptation**: Third-party compatibility rules are still iterating. You are welcome to help improve the adaptation rules and samples so more model services can integrate reliably.

### Supported Image Response Formats

- Standard `b64_json` (OpenAI native format)
- Full Data URL `data:image/...;base64,...`
- HTTPS remote image URL
- Markdown image links returned by Chat Completions (`![](https://...)`)

## Option 4: Docker Local Integration

```bash
git clone https://github.com/avabbbb/Iris.git
cd Iris
docker compose up --build -d
```

Visit http://localhost:1635.

The current Compose stack only runs the Web (Vite) dev server and is unrelated to the official WebUI's Cloudflare Worker deployment. Static production assets, security settings, and deployment have not completed release acceptance and must not be presented as production-ready.

## Option 5: Browser Extension

> 🔜 **Preparing for the Chrome / Edge store — Coming Soon.**
>
> For now, load it via developer mode:

```bash
npm run ext:build
```

1. Open `chrome://extensions/` or `edge://extensions/`
2. Enable "Developer mode"
3. Click "Load unpacked" → select the `dist-extension/` directory

The store-installation, permission, and Desktop-pairing guide has not been published yet; use the developer-mode steps above for current testing.
