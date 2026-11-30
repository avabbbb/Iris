# 快速开始

五种部署方式，选择适合你的：

> 不想安装？官方在线版在 [iris.avabbbb.com](https://iris.avabbbb.com)。它由名为 `iris` 的 Cloudflare Worker 提供（Workers + 静态资源，入口 `worker/index.ts`）：除静态页面外只运行一个同源 LLM 代理 `/api/llm-proxy/*`，给少数不支持浏览器 CORS 的白名单网关转发请求，不保存、不记录 Key 与提示词。项目数据仍保存在你的浏览器本地。

## 方式一：本地运行

```bash
git clone https://github.com/avabbbb/Iris.git
cd Iris
npm install
npm run iris:cli -- start --source --web --open
```

启动器会同时准备 WebUI 和本机 Browser Agent，并通过一次性启动握手打开主 Workflow 路由 `#/app`。不要直接把 `37522` 粘贴到地址栏来期待 Agent binding；直接地址只代表普通 WebUI 页面。首次进入会看到空白的新建 Canvas，没有配置 AI 服务也可以直接编辑；需要生成时，再在设置中添加 AI 服务。

源码启动时 `37522` 只是首选端口：如果被占用，Iris 会自动选择可用的本机端口并把实际地址写入启动结果。需要隔离测试时可运行 `npm run iris:cli -- start --source --web --web-port=0 --agent-port=0 --no-open --json`。

自动化浏览器验收不要使用 `--open`，因为它会调用 Windows 默认浏览器；运行 `npm run test:browser:chrome`，脚本会使用 Playwright 的 Chrome for Testing、隔离 profile、随机端口和一次性 bootstrap URL，结束后自动清理测试进程。

> Closed Beta 请配置 RunningHub（图像 + 视频）：这是唯一进入认证的 Provider 路径，当前状态为 Beta（待认证）。Gemini、OpenAI-compatible BYOK 等其他 Provider 均为 Experimental。详见[支持矩阵](../../SUPPORT_MATRIX.md)。

## 方式二：用 Agent / CLI / MCP 操作 Workflow

当前可沿用 Codex、Claude Code、OpenCode 的 Skill/CLI，以及 WorkBuddy 的 CLI Connector。另有实验性本地 stdio MCP，共用现有操作入口；每个助手的实际安装、登录和调用状态见[支持矩阵](../../SUPPORT_MATRIX.md)。TeleAgent 接入准备包不等于真实客户端已认证。

```bash
npm run iris:cli -- status --json
npm run iris:cli -- start --open --json  # 仅在 status 未就绪时执行
npm run iris:cli -- workflow.inspect --json
```

日常操作使用 status、workflow.inspect、workflow.selection.get、workflow.apply、workflow.node.run；ensure 准备连接，command.list/schema 仅作 discovery 和诊断。写入前核对目标与版本，写入后回读；确定性命令不需要额外内部 AI 重新解释。

从源码启动 MCP：

```bash
node tools/iris/mcp-server.js
```

在支持本地 stdio 的客户端配置上述进程入口，工作目录指向本仓库；具体配置按该客户端文档和实际版本核验。MCP 的五个工具仍操作已绑定的可见 Browser Workflow，不提供无 UI 原生效果能力。详见[Agent Integration](../design/12-agent.md)。

现有 DSH 适配继续使用自己的服务入口，但不要求所有用户安装 DSH、导演台或完整 Dock。Agent/CLI/MCP 不读取、输出或保存原始 Provider key；工具可调用不等于已批准付费生成。

插件与内部 Agent 双入口的新产品方向见[主设计](../design/00-overview.md)。不要把当前面板或 MCP 安装成功当作原生效果已可用。

## 方式三：自带模型与第三方服务接入（BYOK / `iris.service/1`）

Iris 不内置写死的模型映射表，支持通过 **OpenAI-compatible**、Gemini、火山方舟、Veo、xAI、RunningHub 等协议适配器接入你自己的模型服务或企业内网网关。你可以在设置中选择 **自定义 Provider**，按以下方式接入：

1. **服务地址** — 填入你的端点地址（如 `https://api.example.com/v1/chat/completions`，Iris 会自动裁剪到 `/v1`）
2. **API Key** — 填入你的访问凭据（仅存本机加密库，不上传给第三方或写入项目文件）
3. **模型与能力声明** — 服务暴露 `/models` 时可自动发现，也可按 `iris.service/1` 声明该模型的显示名、节点类型（文本 / 图片 / 视频）、参数与参考上限；未声明价格的模型按「价格未知」处理，执行前一律走费用确认。

> **适配说明**：第三方兼容规则仍在持续迭代中。欢迎你一起完善适配规则与样例，帮助更多模型服务稳定接入。

### 支持的图片响应格式

- 标准 `b64_json`（OpenAI 原生格式）
- `data:image/...;base64,...` 完整 Data URL
- HTTPS 远程图片 URL
- Chat Completions 返回的 Markdown 图片链接（`![](https://...)`）

## 方式四：Docker 本地联调

```bash
git clone https://github.com/avabbbb/Iris.git
cd Iris
docker compose up --build -d
```

访问 http://localhost:1635。

当前 Compose 只运行 Web（Vite）本地开发，与官方在线版的 Cloudflare Worker 部署无关；静态资源生产路径、安全配置和正式部署尚未完成验收，不能据此宣称生产部署已就绪。

## 方式五：浏览器扩展

> 🔜 **正在准备上架 Chrome / Edge 商店，Coming Soon。**
>
> 当前可通过开发者模式加载：

```bash
npm run ext:build
```

1. 打开 `chrome://extensions/` 或 `edge://extensions/`
2. 开启「开发人员模式」
3. 点击「加载已解压的扩展程序」→ 选择 `dist-extension/` 目录

正式商店安装、权限和 Desktop 配对指南尚未发布；当前只按上述开发者模式步骤测试。
