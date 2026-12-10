# 外部 Agent 委派 + F4 刷新丢字：修到 main（2026-12-10）

> 一句话：Iris 叫 Codex / Claude 干活时，以前要么 **一直干等**（标准输入没关），要么 **没权限写文件**，要么 **Claude 一启动就报错**；这次把这三处都修了。另外修了「便签里打完字马上刷新，最后几个字丢了」（F4）。
> 只改代码和测试，没有部署、没有发版、没有跑任何付费生成。

## 先用大白话说清楚

把 Iris 想成一个「老板」，Codex / Claude 是它请来的「外包」。老板把任务写在纸条上（命令行参数）交给外包。

1. **门没关（stdin）**：老板交完纸条，还一直站在门口不走。Codex 很有礼貌：「你是不是还有话要说？」于是一直等，等到超时。**修法：交完纸条就把门关上**（启动时把标准输入设成 `ignore`）。
2. **Codex 没有钥匙（`--sandbox`）**：外包到了工位，却没有往「授权文件夹」里写东西的权限。**修法：给它一把只开这个文件夹的钥匙** `--sandbox workspace-write`（只能写 `-C` 指定的目录，外面写不了）。
3. **Claude 少填一栏（`--verbose`）**：Claude 2.1.337 规定「要实时流式汇报（stream-json）就必须同时开 `--verbose`」，不开就直接报错退出。**修法：补上 `--verbose`**；再加 `--permission-mode acceptEdits`，让它写文件时不用有人在旁边点「同意」。
4. **F4 刷新丢字**：Iris 打字后要等 0.4 秒才存盘。0.4 秒内刷新页面，浏览器会把还没写完的存盘动作直接掐掉。**修法：页面要关的那一刻，先用「马上就能写完」的方式（localStorage）记一份草稿，下次打开先读草稿，再补存回正式仓库（IndexedDB）**。

## 改了什么（文件:行，均为本次提交后 main 上的行号）

| # | 改动 | 位置 |
| --- | --- | --- |
| 1 | codex 参数加 `--sandbox workspace-write` | `agent/external-agent-bridge.js:388-391` |
| 2 | claude 参数加 `--verbose --permission-mode acceptEdits` | `agent/external-agent-bridge.js:389,392` |
| 3 | 启动时 `stdio: ['ignore','pipe','pipe']`（移植 release `6c79faae`） | `agent/external-agent-bridge.js:401-402` |
| 3b | 子 Agent `write_note` 正文写进 `metadata.content`，画布兜底读旧 `metadata.text`（移植 release `ccd83198`，任务里与 6c79faae 一起点名） | `services/subagentWorker.ts:148`、`components/workflow/textNodeContent.ts`、`components/workflow/WorkflowNode.tsx:5,736` |
| 4 | F4 卸载日志（移植 `fix/sv-f3-f4` @`91217ebd`，在最新 main 上无冲突） | `components/workflow/store.ts:66-119`（日志读写）、`:151-152`、`:166-172`、`:210-214`（pagehide）、`:255-261`（启动时优先读日志） |
| 顺手 | 给外部 Agent 的说明里，`./iris-outputs/` 的产物类型补上 Markdown (.md) / CSV（一行改完；收件箱本来就收 .md/.csv，见 `agent/local-exec-runner.js:48-49`） | `agent/external-agent-bridge.js:380` |

没动的（按约定）：`.txt` 白名单、HTTP 200 报错、摘要、孙进程清理、UI 入口。

## 单测

- 新增 `tests/externalAgentBridgeArgv.test.ts`：codex 参数逐个比对（含 `--sandbox workspace-write`、`-C <目录>`），claude 参数比对（含 `--verbose`、`--permission-mode acceptEdits`），两者都断言 `stdio = ['ignore','pipe','pipe']`；假子进程会读标准输入直到结束，门没关就会超时失败。
- 更新 `tests/localExecAndCoordinatorE2E.test.ts:219-226`：断言 codex 前 7 个参数和 stdio。
- `tests/subagentWorker.test.ts`（随 ccd83198）、`tests/workflowStore.test.ts:338-402`（随 F4）。

## 证据

### 1. 真实 CLI 二进制核对参数名（没登录、没 key，不会产生费用）

- `codex-cli 0.175.0 exec --help`：`-s, --sandbox <SANDBOX_MODE>  [possible values: read-only, workspace-write, danger-full-access]`。传 `--sandbox bogus` 会被拒（exit 2）。见 `evidence/codex-argv-check.txt`。
- `claude 2.1.337`：旧参数 `-p hi --output-format stream-json` 输出 **`Error: When using --print, --output-format=stream-json requires --verbose`**；新参数能正常吐出 `system/init` 事件（没登录，所以模型回的是空的合成消息）。见 `evidence/claude-argv-check.txt`。

### 2. stdin：真实 codex 0.175.0 二进制，走仓库里真实的 `delegateToExternalAgent`

| | 结果 | 用时 |
| --- | --- | --- |
| 修复前 main `c634e2b3` | `EXTERNAL_AGENT_TIMEOUT`，一直卡在 “Reading additional input from stdin...” | 30.1 秒（到时限） |
| 修复后 | 不再等，直接去连 OpenAI，拿到 `401 Unauthorized`（没登录，预期如此） | 13.9 秒 |

`evidence/real-codex-stdin-before.json`、`evidence/real-codex-stdin-after.json`，脚本 `evidence/real-codex-stdin.mjs`。

### 3. stdin：STUB 复跑（**stub**：被调用的 `codex` 是假程序，模仿 0.17x 读 stdin 到结束才开工）

| | 结果 |
| --- | --- |
| 修复前 main `c634e2b3` | **stub** · `EXTERNAL_AGENT_TIMEOUT`，8.2 秒（时限 8 秒） |
| 修复后 | **stub** · `ok=true exit=0`，回收 1 件产物，0.2 秒 |

`evidence/stub-stdin-before.json`、`evidence/stub-stdin-after.json`。

### 4. F4：正常 UI 操作复跑（Playwright 只做点击 / 双击 / 打字 / 刷新，读画布上看得见的文字，不注入脚本）

![F4 修复前后](F4-before-after.png)

| 打字后等多久再刷新 | 修复前 main `c634e2b3` | 修复后 |
| --- | --- | --- |
| 0 ms | **丢了** | 在 |
| 100 ms | **丢了** | 在 |
| 300 ms | 在 | 在 |
| 450 ms | 在 | 在 |
| 1200 ms | 在 | 在 |

原始记录：`f4/result-before.txt`、`f4/result-after.txt`；整屏截图 `f4/before-reload-0ms.png`、`f4/after-reload-0ms.png`；脚本 `f4/f4-quick.mjs`。
修复后刷新回来是 150% 缩放：双击编辑时画布放大到 150%，修复后连这个最新视口也保住了；修复前读回的是更早一次存盘（100%）。

### 5. 本地检查

- `tsc --noEmit`：通过。
- vitest：`externalAgentBridgeArgv` + `localExecAndCoordinatorE2E` + `subagentWorker` + `workflowStore` + 全部 `tests/workflow*` 一起跑：82 个文件 / 691 个用例通过；`localExecAndCoordinatorE2E` 在这次并行跑里卡在用例开始前（本地 Bridge 10 秒内没起来，沙箱负载高），单独重跑 6/6 通过，没改代码。

## 还没验证的

- **真实 CLI 写文件尚未真机验证**：没有登录 Codex / Claude 账号，也不跑付费生成，所以「codex 在 `workspace-write` 下真的把文件写进 `iris-outputs/`」「claude 在 `acceptEdits` 下真的写文件」都还没在真机上看到。上面只证明了：参数名对、CLI 接受、stdin 不再卡住。
- codex 0.175.0 启动时会提示「这个线程配置成要人批准，`codex exec` 非交互会直接拒绝批准请求」。`workspace-write` 下写授权目录本身不需要批准，所以预期不受影响；但如果用户自己的 `config.toml` 把审批收得更紧，可能仍会被拒——需要真机确认。
- Windows 上 `.cmd` 包装的启动路径没有重新跑真机（参数是追加在后面的，单测 6 仍通过）。
