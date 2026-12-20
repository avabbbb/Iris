/**
 * Codex 本机会话只读视图（`agent/codex-threads.js`，2026-12-14，BYOA 路线 C 第 ② 步）。
 *
 * 用 Codex 官方 `codex app-server`（stdio，一行一个 JSON-RPC 消息，不带 "jsonrpc" 头）读用户本机的 Codex 会话：
 *   initialize → initialized → thread/list | thread/read(includeTurns)
 * 协议依据：openai/codex `codex-rs/app-server-protocol/src/protocol/common.rs`（thread/list、thread/read）与
 * `v2/thread.rs`（ThreadListParams / ThreadReadParams）、`v2/thread_data.rs`（Thread、Turn）。
 *
 * 边界：
 * - 只读。这里从不调用 turn/start、thread/resume 等会改动会话的方法；「接着做」走 `codex exec resume`（external-agent-bridge.js），
 *   每次仍要用户显式批准。
 * - 不复制会话到 Iris（AGENTS.md §1.2 不建第二套会话库）：每次现读，只回预览与最近若干条文字，按长度截断。
 * - 子进程同样剔除 Iris Bridge 内部 Token；shell: false。
 */
import { spawn } from 'node:child_process';
import { LocalExecError } from './local-exec-runner.js';
import { probeExternalAgents, resolveExternalCliCommand } from './external-agent-bridge.js';

export const CODEX_THREAD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
const DEFAULT_RPC_TIMEOUT_MS = 15_000;
const MAX_LIST = 50;
const MAX_MESSAGES = 40;
const MAX_MESSAGE_CHARS = 2000;
const PREVIEW_CHARS = 200;

const clip = (text, max) => {
  const clean = String(text ?? '').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

function childEnv(baseEnv = process.env) {
  const env = { ...baseEnv };
  delete env.IRIS_AGENT_TOKEN;
  delete env.FLOVART_AGENT_TOKEN;
  return env;
}

/**
 * 起一个 `codex app-server`，按顺序发请求、收齐响应就关掉。
 * @param {Array<{method: string, params: object}>} requests
 * @returns {Promise<object[]>} 每个请求的 result（与 requests 同序）
 */
export async function codexAppServerCall(requests, options = {}) {
  const probed = options.spawnImpl ? null : (options.probedAgents || probeExternalAgents());
  if (!options.spawnImpl && (!probed?.codex?.installed || !probed.codex.protocols?.includes('codex-app-server'))) {
    throw new LocalExecError('CAPABILITY_UNAVAILABLE', '本机没有可用的 codex app-server（已诚实探测，不伪造会话）。', 503);
  }
  const binary = probed?.codex?.binary || 'codex';
  const launch = options.spawnImpl ? { command: binary, prefixArgs: [] } : resolveExternalCliCommand(binary);
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || DEFAULT_RPC_TIMEOUT_MS);

  return new Promise((resolve, reject) => {
    const child = (options.spawnImpl || spawn)(launch.command, [...launch.prefixArgs, 'app-server'], {
      env: childEnv(process.env),
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });
    const results = new Array(requests.length);
    let pending = requests.length;
    let buffer = '';
    let stderr = '';
    let done = false;
    const finish = (fn) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child.stdin?.end(); } catch { /* ignore */ }
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new LocalExecError('CODEX_APP_SERVER_TIMEOUT', `codex app-server 超过 ${timeoutMs}ms 没有回应。`, 504))), timeoutMs);
    const send = (message) => child.stdin?.write(`${JSON.stringify(message)}\n`);

    child.stdout?.on('data', chunk => {
      buffer += chunk.toString('utf8');
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.id === 0) {
          if (message.error) return finish(() => reject(new LocalExecError('CODEX_APP_SERVER_ERROR', `codex app-server 初始化失败：${clip(message.error.message, 200)}`, 502)));
          send({ method: 'initialized' });
          requests.forEach((request, index) => send({ id: index + 1, method: request.method, params: request.params || {} }));
          continue;
        }
        if (typeof message.id === 'number' && message.id >= 1 && message.id <= requests.length && ('result' in message || 'error' in message)) {
          if (message.error) {
            const code = /not found|not loaded|no rollout|unknown thread/i.test(String(message.error.message)) ? 404 : 502;
            return finish(() => reject(new LocalExecError(code === 404 ? 'CODEX_THREAD_NOT_FOUND' : 'CODEX_APP_SERVER_ERROR', `codex app-server：${clip(message.error.message, 200)}`, code)));
          }
          results[message.id - 1] = message.result;
          pending -= 1;
          if (pending === 0) finish(() => resolve(results));
        }
        // 其余是通知或服务端请求（只读视图不处理），忽略。
      }
    });
    child.stderr?.on('data', chunk => { if (stderr.length < 16 * 1024) stderr += chunk.toString('utf8'); });
    child.on('error', err => finish(() => reject(new LocalExecError('EXTERNAL_AGENT_SPAWN_FAILED', `启动 codex app-server 失败：${err.message}`, 500))));
    child.on('close', code => finish(() => reject(new LocalExecError('CODEX_APP_SERVER_EXITED', `codex app-server 提前退出（${code}）${stderr ? `：${clip(stderr, 200)}` : ''}`, 502))));

    send({ id: 0, method: 'initialize', params: { clientInfo: { name: 'iris', title: 'Iris', version: String(options.clientVersion || '0') } } });
  });
}

function threadSummary(thread) {
  return {
    id: String(thread.id),
    preview: clip(thread.preview, PREVIEW_CHARS),
    cwd: typeof thread.cwd === 'string' ? thread.cwd : null,
    model: thread.model ?? null,
    createdAt: typeof thread.createdAt === 'number' ? thread.createdAt : null,
    updatedAt: typeof thread.updatedAt === 'number' ? thread.updatedAt : null,
    status: typeof thread.status === 'string' ? thread.status : thread.status?.type ?? null,
    parentThreadId: thread.parentThreadId ?? null,
  };
}

/** 本机 Codex 会话列表（新的在前）。可按工作目录筛（只保留 cwd 相同的）。 */
export async function listCodexThreads(input = {}, options = {}) {
  const limit = Math.max(1, Math.min(MAX_LIST, Number(input.limit) || 20));
  // sourceKinds 不传时 app-server 只回「交互式」会话（cli / vscode），`codex exec` 跑出来的会话（包括 Iris 委派的）会被藏掉；
  // 真机 codex-cli 0.177.4 实测（2026-12-14）。modelProviders 传空 = 不按 provider 过滤。
  const params = {
    limit,
    sortDirection: 'desc',
    sourceKinds: ['cli', 'vscode', 'exec', 'appServer'],
    modelProviders: [],
    ...(input.cursor ? { cursor: String(input.cursor) } : {}),
  };
  const [result] = await codexAppServerCall([{ method: 'thread/list', params }], options);
  let threads = Array.isArray(result?.data) ? result.data.map(threadSummary) : [];
  const cwd = String(input.cwd || '').trim();
  if (cwd) threads = threads.filter(thread => thread.cwd === cwd);
  return { ok: true, threads, nextCursor: result?.nextCursor ?? null };
}

function itemText(item) {
  if (!item || typeof item !== 'object') return null;
  if (item.type === 'userMessage') {
    const text = (Array.isArray(item.content) ? item.content : [])
      .filter(part => part?.type === 'text' && typeof part.text === 'string')
      .map(part => part.text)
      .join('\n');
    // Iris 接着做时会在用户这句后面附一段 `[Iris Workspace Context] …` 给 Codex 看；回读给人看时去掉（2026-12-14 端到端实测发现）。
    const shown = text.replace(/\s*\[Iris Workspace Context\][\s\S]*$/, '').trim();
    return shown ? { role: 'user', text: shown } : null;
  }
  if (item.type === 'agentMessage' && typeof item.text === 'string' && item.text) return { role: 'assistant', text: item.text };
  return null;
}

/** 读一条 Codex 会话：元信息 + 最近 40 条用户 / 助手文字（每条截 2000 字）。工具调用、命令输出不带。 */
export async function readCodexThread(input = {}, options = {}) {
  const threadId = String(input.threadId || '').trim();
  if (!CODEX_THREAD_ID_RE.test(threadId)) {
    throw new LocalExecError('CODEX_THREAD_ID_INVALID', 'threadId 格式不对。', 400);
  }
  const [result] = await codexAppServerCall([{ method: 'thread/read', params: { threadId, includeTurns: true } }], options);
  const thread = result?.thread;
  if (!thread) throw new LocalExecError('CODEX_THREAD_NOT_FOUND', `找不到 Codex 会话 ${threadId}。`, 404);
  const all = (Array.isArray(thread.turns) ? thread.turns : [])
    .flatMap(turn => (Array.isArray(turn?.items) ? turn.items : []).map(itemText).filter(Boolean));
  const messages = all.slice(-MAX_MESSAGES).map(item => ({ role: item.role, text: clip(item.text, MAX_MESSAGE_CHARS) }));
  return { ok: true, thread: threadSummary(thread), messages, truncated: all.length > messages.length };
}
