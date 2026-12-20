/**
 * External Personal Agent Bridge (`agent/external-agent-bridge.js`).
 *
 * Implements Tier 3 ("Bring Your Own Agent") of Iris's architecture:
 *   - Probes real locally installed External Agents (OpenAI Codex CLI `codex exec` / `codex app-server`,
 *     Anthropic Claude Code CLI `claude`) — NEVER fabricates installation status.
 *   - Delegates complex creative/engineering tasks to the user's existing Personal Agent inside an
 *     explicitly authorized directory, supplying Canvas Lineage Memory (per-run `.iris/runs/<runId>/context.json`),
 *     streaming structured JSONL progress events, and automatically harvesting produced artifacts
 *     back into Iris `Agent Assets` (`/agent-inbox`).
 *
 * Security Invariants:
 *   - Local-access P0 (2026-12-20): requires a `grantId` (folder picked by the user in the system dialog,
 *     modes write+exec) and a one-time approval token signed by this Runtime when the user clicked "allow",
 *     bound to tool `local.delegate` + args hash + grantId. `approved: true` / raw `authorizedDir` are rejected.
 *   - Both CLIs are scoped to the granted folder: codex `--sandbox workspace-write -C <grant>`; claude runs
 *     with cwd = grant, `--permission-mode acceptEdits` (auto-accepts edits only inside its working dir) and
 *     `--disallowedTools Bash WebFetch WebSearch` (no shell / network escape hatch in unattended print mode).
 *   - Strips Iris Bridge auth tokens (`IRIS_AGENT_TOKEN`, `FLOVART_AGENT_TOKEN`) from child env so
 *     external agents cannot escalate beyond authorized workspace paths, while preserving user's own
 *     legitimate Codex/Claude CLI login config (`HOME` / `USERPROFILE`).
 */

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { LocalExecError, asLocalExecError, harvestArtifactsFromDir, rejectRawAuthorizedDir } from './local-exec-runner.js';
import {
  codexHomeDir,
  codexUsageBaseline,
  finishUsage,
  readCodexRateLimits,
  resolveCodexRunUsage,
  usageFromClaudeEvents,
} from './codex-usage.js';

const DEFAULT_DELEGATION_TIMEOUT_MS = 120_000;
export const CLAUDE_DISALLOWED_TOOLS = Object.freeze(['Bash', 'WebFetch', 'WebSearch']);
const MAX_DELEGATION_TIMEOUT_MS = 300_000;
const MAX_EVENTS = 200;
const MAX_MULTIMODAL_EVENT_ARTIFACTS = 12;
const MAX_INLINE_MEDIA_BYTES = 20 * 1024 * 1024;
const DATA_URL_MEDIA_RE = /^data:(image|audio|video)\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;
const SAFE_MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.mov', '.webm', '.wav', '.mp3', '.m4a']);
const MIME_SUBTYPE_TO_EXT = {
  png: '.png',
  jpeg: '.jpg',
  jpg: '.jpg',
  webp: '.webp',
  gif: '.gif',
  mp4: '.mp4',
  webm: '.webm',
  mpeg: '.mp3',
  mp3: '.mp3',
  wav: '.wav',
  'x-wav': '.wav',
};

/**
 * Inspect structured JSONL events emitted by an external BYOA (Codex / Claude Code / custom agent)
 * and materialize any multimodal GenAI outputs (inline base64 image/audio/video data URLs or
 * workspace-local generated media file paths) into `outputDir` so Iris automatically ingests them.
 */
export function materializeMultimodalEventArtifacts(events, resolvedRoot, outputDir, options = {}) {
  let written = 0;
  // 事件里点名的本地文件只收「本次运行开始后才写出的」，且不碰 `.iris/`（别的运行目录 / 任务文件）：
  // 同一授权目录里并发的运行，不会因为 Agent 打印了一个读过的路径就把别人的或旧的文件收进来（2026-12-14）。
  const sinceMs = Number.isFinite(options.sinceMs) ? options.sinceMs : null;
  const irisDir = path.join(resolvedRoot, '.iris');
  const insideIris = candidate => {
    const rel = path.relative(irisDir, candidate);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  const seenHashes = new Set();
  const visit = (value, depth = 0) => {
    if (written >= MAX_MULTIMODAL_EVENT_ARTIFACTS || depth > 5 || value == null) return;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      const dataMatch = DATA_URL_MEDIA_RE.exec(trimmed);
      if (dataMatch) {
        const mediaKind = dataMatch[1].toLowerCase();
        const subtype = dataMatch[2].toLowerCase();
        const ext = MIME_SUBTYPE_TO_EXT[subtype];
        if (!ext) return;
        const b64 = dataMatch[3].replace(/\s+/g, '');
        if (b64.length * 0.75 > MAX_INLINE_MEDIA_BYTES) return;
        try {
          const buf = Buffer.from(b64, 'base64');
          if (buf.length === 0 || buf.length > MAX_INLINE_MEDIA_BYTES) return;
          const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
          if (seenHashes.has(hash)) return;
          seenHashes.add(hash);
          const outName = `byoa_${mediaKind}_${hash}${ext}`;
          const outPath = path.join(outputDir, outName);
          if (!fs.existsSync(outPath)) fs.writeFileSync(outPath, buf);
          written += 1;
        } catch {
          // ignore malformed inline base64
        }
        return;
      }
      // Check workspace-contained relative or absolute file paths emitted by external agent tools.
      // 先按整串当路径试（路径里可能有空格），再把句子 / 命令输出拆成词逐个试：
      // Codex 常说「已生成分镜图：frame.png」或 `ls` 输出多行文件名，整串不是路径（真机 codex 0.177.4 端到端实测，2026-12-14）。
      const tryPath = token => {
        if (written >= MAX_MULTIMODAL_EVENT_ARTIFACTS) return;
        const ext = path.extname(token).toLowerCase();
        if (!SAFE_MEDIA_EXTS.has(ext) || token.includes('://') || token.length >= 300) return;
        try {
          const candidate = path.isAbsolute(token) ? path.resolve(token) : path.resolve(resolvedRoot, token);
          const relRoot = path.relative(resolvedRoot, candidate);
          const relOut = path.relative(outputDir, candidate);
          if (!relRoot.startsWith('..') && !path.isAbsolute(relRoot) && (relOut.startsWith('..') || path.isAbsolute(relOut)) && !insideIris(candidate)) {
            if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
              const stat = fs.statSync(candidate);
              if (stat.size > 0 && stat.size <= MAX_INLINE_MEDIA_BYTES && (sinceMs === null || stat.mtimeMs >= sinceMs)) {
                const hash = crypto.createHash('sha256').update(fs.readFileSync(candidate)).digest('hex').slice(0, 10);
                if (!seenHashes.has(hash)) {
                  seenHashes.add(hash);
                  const base = path.basename(candidate, ext).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
                  const dest = path.join(outputDir, `${base}_${hash}${ext}`);
                  if (!fs.existsSync(dest)) fs.copyFileSync(candidate, dest);
                  written += 1;
                }
              }
            }
          }
        } catch {
          // ignore inaccessible paths
        }
      };
      tryPath(trimmed);
      if (/[\s,，。、:：;；"'`()（）<>|]/.test(trimmed) && trimmed.length < 20000) {
        for (const token of trimmed.split(/[\s,，。、;；"'`()（）<>|]+|：/)) {
          const clean = token.replace(/^[:\[{]+/, '').replace(/[:\]}!！?？.]+$/, '');
          if (clean && clean !== trimmed) tryPath(clean);
        }
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (written >= MAX_MULTIMODAL_EVENT_ARTIFACTS) break;
        visit(item, depth + 1);
      }
      return;
    }
    if (typeof value === 'object') {
      for (const item of Object.values(value)) {
        if (written >= MAX_MULTIMODAL_EVENT_ARTIFACTS) break;
        visit(item, depth + 1);
      }
    }
  };
  for (const ev of Array.isArray(events) ? events : []) {
    visit(ev, 0);
  }
  return written;
}

/**
 * Parse a Windows `.cmd` shim (generated by npm / pnpm / yarn for global CLIs like
 * `codex.cmd` or `claude.cmd`) and extract either a direct `.exe` target or a Node.js
 * script target so we can execute it with `shell: false` (zero `cmd.exe` command injection).
 */
export function resolveWindowsCmdShim(cmdFilePath, options = {}) {
  const readFile = options.readFileSync || fs.readFileSync;
  const exists = options.existsSync || fs.existsSync;
  const execPath = options.execPath || process.execPath;
  const dir = path.win32.dirname(cmdFilePath);
  let text = '';
  try {
    text = String(readFile(cmdFilePath, 'utf8') || '');
  } catch {
    return null;
  }

  // Pattern 1: Direct native `.exe` shim (e.g. `"%dp0%\node_modules\@anthropic-ai\claude-code\bin\claude.exe" %*`)
  const exeMatch = text.match(/"(?:%dp0%|%~dp0)[\\/]([^"\r\n]+\.exe)"/i);
  if (exeMatch) {
    const candidate = path.win32.resolve(dir, exeMatch[1]);
    if (exists(candidate)) {
      return { command: candidate, prefixArgs: [], resolvedPath: cmdFilePath, kind: 'exe-via-cmd' };
    }
  }

  // Pattern 2: Node.js CLI shim (e.g. `"%_prog%" "%dp0%\node_modules\@openai\codex\bin\codex.js" %*`)
  const jsMatch = text.match(/"(?:%dp0%|%~dp0)[\\/]([^"\r\n]+\.(?:js|mjs|cjs))"/i);
  if (jsMatch) {
    const candidate = path.win32.resolve(dir, jsMatch[1]);
    if (exists(candidate)) {
      return { command: execPath, prefixArgs: [candidate], resolvedPath: cmdFilePath, kind: 'node-via-cmd' };
    }
  }

  return null;
}

/**
 * Resolve an external CLI binary cleanly across Windows / macOS / Linux while keeping `shell: false`.
 * On Windows, checks `where.exe` plus standard user CLI directories, prefers direct `.exe`,
 * and unwraps npm `.cmd` shims to direct `.exe` or `node <entry.js>`.
 */
export function resolveExternalCliCommand(binary, options = {}) {
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32') {
    return { command: binary, prefixArgs: [], resolvedPath: null, kind: 'direct' };
  }

  const env = options.env || process.env;
  const exists = options.existsSync || fs.existsSync;
  const runSync = options.spawnSync || spawnSync;
  const candidates = [];

  try {
    const whereRes = runSync('where.exe', [binary], {
      encoding: 'utf8',
      timeout: 2000,
      windowsHide: true,
      shell: false,
    });
    if (whereRes && whereRes.status === 0) {
      for (const rawLine of String(whereRes.stdout || '').split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (trimmed) candidates.push(trimmed);
      }
    }
  } catch {
    // fallback to known Windows install locations
  }

  const knownDirs = [
    env.APPDATA ? path.win32.join(env.APPDATA, 'npm') : '',
    env.USERPROFILE ? path.win32.join(env.USERPROFILE, '.local', 'bin') : '',
    env.USERPROFILE ? path.win32.join(env.USERPROFILE, '.claude', 'local') : '',
    env.USERPROFILE ? path.win32.join(env.USERPROFILE, '.npm-global') : '',
    env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'Programs', binary) : '',
    env.NVM_SYMLINK || '',
  ].filter(Boolean);

  for (const dir of knownDirs) {
    candidates.push(path.win32.join(dir, `${binary}.exe`));
    candidates.push(path.win32.join(dir, `${binary}.cmd`));
  }

  const unique = [...new Set(candidates)];

  // Pass 1: Prefer direct native `.exe`
  for (const item of unique) {
    if (item.toLowerCase().endsWith('.exe') && exists(item)) {
      return { command: item, prefixArgs: [], resolvedPath: item, kind: 'exe' };
    }
  }

  // Pass 2: Unwrap `.cmd` shim cleanly into direct `.exe` or `node <entry.js>` (still `shell: false`)
  for (const item of unique) {
    if (item.toLowerCase().endsWith('.cmd') && exists(item)) {
      const unwrapped = resolveWindowsCmdShim(item, options);
      if (unwrapped) return unwrapped;
    }
  }

  return { command: binary, prefixArgs: [], resolvedPath: null, kind: 'direct' };
}

function probeExternalCli(binary, args, options = {}) {
  try {
    const resolved = resolveExternalCliCommand(binary, options);
    const res = (options.spawnSync || spawnSync)(resolved.command, [...resolved.prefixArgs, ...args], {
      encoding: 'utf8',
      timeout: 4500,
      windowsHide: true,
      shell: false,
    });
    if (res.status === 0) {
      const line = String(res.stdout || res.stderr || '').split(/\r?\n/).map(s => s.trim()).find(Boolean) || '';
      return { installed: true, binary, version: line.slice(0, 120) };
    }
  } catch {
    // not installed
  }
  return { installed: false };
}

/** Probe real installed External Personal Agents and supported official protocols. */
export function probeExternalAgents() {
  const codexBase = probeExternalCli('codex', ['--version']);
  let codexProtocols = [];
  if (codexBase.installed) {
    codexProtocols.push('codex-exec-jsonl');
    const appServerCheck = probeExternalCli('codex', ['app-server', '--help']);
    if (appServerCheck.installed) codexProtocols.push('codex-app-server');
  }

  const claudeBase = probeExternalCli('claude', ['--version']);
  const claudeProtocols = claudeBase.installed ? ['claude-print-stream-json'] : [];

  return {
    codex: {
      ...codexBase,
      protocols: codexProtocols,
      recommendedProtocol: codexProtocols.includes('codex-app-server') ? 'codex-app-server' : 'codex-exec-jsonl',
    },
    claude: {
      ...claudeBase,
      protocols: claudeProtocols,
      recommendedProtocol: claudeProtocols[0] || null,
    },
  };
}

function externalAgentEnv(baseEnv = process.env) {
  const env = { ...baseEnv };
  // Never leak Iris Bridge internal tokens to child external agent processes
  delete env.IRIS_AGENT_TOKEN;
  delete env.FLOVART_AGENT_TOKEN;
  return env;
}

function parseJsonlEvents(rawText) {
  const events = [];
  for (const line of String(rawText || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === 'object') events.push(obj);
    } catch {
      events.push({ type: 'log', text: trimmed.slice(0, 500) });
    }
    if (events.length >= MAX_EVENTS) break;
  }
  return events;
}

const RUN_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** 运行 id：时间 + 随机；只含 [A-Za-z0-9_-]，可安全拼进路径。 */
export function createDelegationRunId(runIdImpl) {
  const candidate = typeof runIdImpl === 'function' ? String(runIdImpl()) : '';
  if (candidate && RUN_ID_RE.test(candidate)) return candidate;
  return `run-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

/** 建 `.iris/runs/<runId>/{context.json,outputs/}`；`.iris/.gitignore` 写 `*`，免得运行产物进了用户的 git。 */
export function prepareDelegationRunDir(resolvedRoot, runId) {
  if (!RUN_ID_RE.test(runId)) throw new LocalExecError('BAD_RUN_ID', `非法运行 id：${runId}`, 400);
  const irisDir = path.join(resolvedRoot, '.iris');
  const runDir = path.join(irisDir, 'runs', runId);
  fs.mkdirSync(path.dirname(runDir), { recursive: true });
  try {
    fs.mkdirSync(runDir); // 不带 recursive：目录已存在时抛 EEXIST，两次运行不会落进同一个目录
  } catch (err) {
    if (err?.code === 'EEXIST') throw new LocalExecError('RUN_ID_CONFLICT', `运行目录已存在：${runId}`, 409);
    throw err;
  }
  const outputDir = path.join(runDir, 'outputs');
  fs.mkdirSync(outputDir);
  const gitignore = path.join(irisDir, '.gitignore');
  if (!fs.existsSync(gitignore)) {
    try { fs.writeFileSync(gitignore, '*\n', 'utf8'); } catch { /* 只是防误提交，失败不影响运行 */ }
  }
  const rel = full => path.relative(resolvedRoot, full).split(path.sep).join('/');
  const contextPath = path.join(runDir, 'context.json');
  return { runDir, outputDir, contextPath, outputRel: rel(outputDir), contextRel: rel(contextPath) };
}

/**
 * Delegate a scoped task to an installed External Personal Agent (`codex` | `claude`)
 * inside a server-side folder grant (`grantId`) and automatically collect produced artifacts for `Agent Assets`.
 */
export async function delegateToExternalAgent(input, options = {}) {
  const { grants, approvals } = options;
  if (!grants || !approvals) {
    throw new LocalExecError('LOCAL_ACCESS_NOT_CONFIGURED', '外部 Agent 委派未接入文件夹授权与批准凭证，拒绝执行。', 503);
  }
  const guarded = fn => {
    try { return fn(); } catch (error) { throw asLocalExecError(error); }
  };
  rejectRawAuthorizedDir(input);
  const agent = String(input?.agent || '').trim().toLowerCase();
  if (agent !== 'codex' && agent !== 'claude') {
    throw new LocalExecError('EXTERNAL_AGENT_UNSUPPORTED', `不支持的外部 Agent：${agent}（仅支持 codex / claude）。`, 400);
  }
  const prompt = String(input.prompt || '').trim();
  if (!prompt) {
    throw new LocalExecError('EMPTY_DELEGATION_PROMPT', '委派给外部 Agent 的任务说明不能为空。', 400);
  }
  // 接着做本机已有的 Codex 会话（2026-12-14，BYOA 路线 C 第 ② 步）：`codex exec resume <threadId>`，仍要文件夹授权与一次性批准。
  const resumeThreadId = String(input.resumeThreadId || '').trim();
  if (resumeThreadId) {
    if (agent !== 'codex') {
      throw new LocalExecError('RESUME_UNSUPPORTED', '只有 codex 支持接着做已有会话（resumeThreadId）。', 400);
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(resumeThreadId)) {
      throw new LocalExecError('CODEX_THREAD_ID_INVALID', 'resumeThreadId 格式不对。', 400);
    }
  }
  const grant = guarded(() => grants.require(input.grantId, 'write', 'exec'));
  const resolvedRoot = grant.path;
  const approval = guarded(() => approvals.consume({
    token: input.approvalToken,
    tool: 'local.delegate',
    args: input,
    grantId: grant.id,
  }));
  const probed = options.probedAgents || probeExternalAgents();
  const agentInfo = probed[agent];
  if (!agentInfo?.installed && !options.spawnImpl) {
    throw new LocalExecError(
      'CAPABILITY_UNAVAILABLE',
      `本机未安装外部 Agent：${agent}（已诚实探测，不伪造执行）。`,
      503,
    );
  }

  // 每次委派一个独立运行目录（2026-12-14）：同一授权目录里同时跑两个外部 Agent 时，
  // 以前共用 `.iris-task-context.json` 和 `iris-outputs/`，会互相覆盖任务文件、收走对方的产物。
  // 现在：项目事实照旧共享（整个授权目录），任务输入和产物按运行隔离在 `.iris/runs/<runId>/`。
  // 本地访问 P0：`.iris` 若是指向授权目录外的符号链接，resolveInside 会拒绝。
  guarded(() => grants.resolveInside(grant, '.iris/runs', '.iris/runs'));
  const runId = createDelegationRunId(options.runIdImpl);
  const run = prepareDelegationRunDir(resolvedRoot, runId);
  const outputDir = guarded(() => grants.resolveInside(grant, run.outputRel, 'outputs'));

  // Write Canvas Lineage & Shared Iris Chat Context sidecar so the External Agent shares exact workspace + dialogue context
  const contextPath = guarded(() => grants.resolveInside(grant, run.contextRel, 'context.json'));
  const sharedConversation = Array.isArray(input.conversationContext)
    ? input.conversationContext
        .filter(item => item && typeof item === 'object' && typeof item.text === 'string')
        .slice(-12)
        .map(item => ({
          role: item.role === 'assistant' ? 'assistant' : 'user',
          text: String(item.text).slice(0, 1200),
        }))
    : [];
  fs.writeFileSync(
    contextPath,
    JSON.stringify({
      schemaVersion: 'iris.delegation-context/1',
      projectId: String(input.projectId || 'default'),
      goal: prompt,
      runId,
      outputDirectory: run.outputRel,
      lineage: input.lineageSnapshot || null,
      sharedConversation,
      createdAt: new Date().toISOString(),
    }, null, 2),
    'utf8',
  );

  // Snapshot outputDir before run
  const beforeSnapshot = new Map();
  for (const name of fs.readdirSync(outputDir)) {
    const full = path.join(outputDir, name);
    try {
      const st = fs.statSync(full);
      if (st.isFile()) beforeSnapshot.set(full, `${st.size}:${Math.floor(st.mtimeMs)}`);
    } catch { /* ignore */ }
  }

  const augmentedPrompt = [
    prompt,
    '',
    `[Iris Workspace Context] Read \`${run.contextRel}\` for project lineage. Write all deliverable images/videos/JSON/Markdown (.md)/CSV outputs into \`./${run.outputRel}/\` so Iris automatically ingests them into Agent Assets. Other runs may be working in this directory at the same time: do not modify files under \`.iris/runs/\` that belong to another run.`,
    '[Iris Scope] Work only inside the current working directory (the folder the user granted). Do not read or write files outside it.',
  ].join('\n');

  const binary = agentInfo?.binary || agent;
  const resolvedLaunch = options.spawnImpl
    ? { command: binary, prefixArgs: [] }
    : resolveExternalCliCommand(binary);
  const protocol = agent === 'codex' ? 'codex-exec-jsonl' : 'claude-print-stream-json';
  // codex: workspace-write lets it write inside the authorized dir (-C) and nowhere else (codex-cli 0.175 `exec --sandbox`).
  // claude: --print + stream-json is rejected without --verbose (2.1.337); acceptEdits auto-accepts edits only inside
  // its working directory (cwd = grant); anything else needs a permission prompt, which print mode denies.
  // Bash / WebFetch / WebSearch are disallowed so it cannot shell or fetch its way out of the grant (local-access P0).
  // resume：父命令的参数放在子命令前（--sandbox / -C 不是 exec 的全局参数），会话 id 与任务在 resume 后面。
  const argv = agent === 'codex'
    ? (resumeThreadId
        ? ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', resolvedRoot, 'resume', resumeThreadId, augmentedPrompt]
        : ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', resolvedRoot, augmentedPrompt])
    : ['-p', augmentedPrompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--disallowedTools', ...CLAUDE_DISALLOWED_TOOLS];

  const timeoutMs = Math.max(5000, Math.min(MAX_DELEGATION_TIMEOUT_MS, Number(input.timeoutMs) || DEFAULT_DELEGATION_TIMEOUT_MS));

  // 用量（2026-12-14）：接着做的会话先记下会话累计基线；额度百分比只在本机有 codex app-server 时限时读，读不到就不带。
  const codexHome = options.codexHome || codexHomeDir(process.env);
  const usageBaseline = agent === 'codex' && resumeThreadId ? codexUsageBaseline(resumeThreadId, codexHome) : null;
  // options.readRateLimits：agent/index.js 注入 codex-threads 的 app-server 调用；测试注入 rateLimitsImpl。
  const canReadRateLimits = agent === 'codex' && (typeof options.rateLimitsImpl === 'function'
    || (typeof options.appServerCall === 'function' && (options.spawnImpl || agentInfo?.protocols?.includes('codex-app-server'))));
  const readRateLimits = () => (typeof options.rateLimitsImpl === 'function'
    ? Promise.resolve().then(() => options.rateLimitsImpl()).catch(() => null)
    : readCodexRateLimits({ callImpl: options.appServerCall, callOptions: { probedAgents: probed } }));
  const rateLimitsBefore = canReadRateLimits ? readRateLimits() : Promise.resolve(null);
  const runUsage = async (events, threadId) => {
    let usage;
    try {
      if (agent === 'codex') {
        usage = resolveCodexRunUsage({ events, threadId, resumed: Boolean(resumeThreadId), baseline: usageBaseline, codexHome });
      } else {
        const claude = usageFromClaudeEvents(events);
        usage = finishUsage(claude.usage, claude.usage ? 'jsonl' : 'unknown', { model: claude.model });
      }
    } catch {
      usage = finishUsage(null, 'unknown');
    }
    let rateLimits = null;
    if (canReadRateLimits) {
      const [before, after] = await Promise.all([rateLimitsBefore, readRateLimits()]);
      if (before || after) rateLimits = { before: before || null, after: after || null };
    }
    return { usage, ...(rateLimits ? { rateLimits } : {}) };
  };
  const t0 = performance.now();
  const runStartedAtMs = Date.now() - 2000; // 留 2 秒余量，兼容 mtime 精度粗的文件系统

  const runResult = await new Promise((resolve, reject) => {
    const child = (options.spawnImpl || spawn)(resolvedLaunch.command, [...resolvedLaunch.prefixArgs, ...argv], {
      cwd: resolvedRoot,
      env: { ...externalAgentEnv(process.env), IRIS_RUN_ID: runId, IRIS_TASK_CONTEXT: run.contextRel, IRIS_OUTPUT_DIR: run.outputRel },
      // Codex waits for EOF on piped stdin even when argv already contains the prompt.
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });
    options.processTracker?.add(child, { kind: 'local.delegate', agent, grantId: grant.id });
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, timeoutMs);

    child.stdout?.on('data', chunk => {
      if (stdout.length < 512 * 1024) stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', chunk => {
      if (stderr.length < 128 * 1024) stderr += chunk.toString('utf8');
    });
    child.on('error', err => {
      clearTimeout(timer);
      reject(new LocalExecError('EXTERNAL_AGENT_SPAWN_FAILED', `启动外部 Agent ${agent} 失败：${err.message}`, 500));
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ exitCode: typeof code === 'number' ? code : -1, stdout, stderr, timedOut });
    });
  });

  const elapsedMs = Math.round(performance.now() - t0);
  // 会话不在本机（删了 / 别的 CODEX_HOME）：codex 在调模型前就退出，没花钱，给个能看懂的错（真机 0.177.4：`no rollout found for thread id`）。
  if (resumeThreadId && runResult.exitCode !== 0 && /no rollout found/i.test(runResult.stderr || '')) {
    throw new LocalExecError('CODEX_THREAD_NOT_FOUND', `本机找不到 Codex 会话 ${resumeThreadId}（可能已删除），没有调用模型。`, 404, { elapsedMs, runId, mayHaveSpent: false, retryable: false });
  }
  const events = parseJsonlEvents(runResult.stdout);
  // codex exec --json：`{"type":"thread.started","thread_id"}` 给出会话 id（下次可 resume），
  // 最后一句在 `{"type":"item.completed","item":{"type":"agent_message","text"}}` 里。
  const threadId = agent === 'codex'
    ? (events.find(ev => ev?.type === 'thread.started' && typeof ev.thread_id === 'string')?.thread_id || resumeThreadId || null)
    : null;
  // 每次运行都带上实际用量（成功也带）；超时被杀没有 turn.completed，就去会话记录里读。
  const spent = await runUsage(events, threadId);
  if (runResult.timedOut) {
    // Agent 一直跑到被杀，期间可能已调用付费模型：不自动重试（同 services/providerTaskErrors.ts「可能已扣费就不自动重提」）。
    throw new LocalExecError(
      'EXTERNAL_AGENT_TIMEOUT',
      `外部 Agent ${agent} 超过 ${timeoutMs}ms 时限，已被终止。外部 Agent 可能已消耗额度，Iris 不会自动重试；需要的话请确认后再手动发起。`,
      504,
      { elapsedMs, runId, mayHaveSpent: true, retryable: false, agent, ...(threadId ? { threadId } : {}), ...spent },
    );
  }

  // Materialize any multimodal GenAI image/audio/video outputs emitted inside BYOA JSONL events
  // (and fresh files they name inside the authorized directory, outside `.iris/`) into this run's outputs dir.
  materializeMultimodalEventArtifacts(events, resolvedRoot, outputDir, { sinceMs: runStartedAtMs });
  const artifacts = harvestArtifactsFromDir(resolvedRoot, outputDir, beforeSnapshot, {
    origin: agent === 'codex' ? 'codex' : 'external-cli',
    projectId: String(input.projectId || 'default'),
    label: prompt.slice(0, 200),
    agentId: agent,
  });

  const lastAgentMessage = [...events].reverse().find(ev => ev?.type === 'item.completed' && ev.item?.type === 'agent_message' && typeof ev.item.text === 'string');
  const lastMessageEvent = [...events].reverse().find(ev => typeof ev.message === 'string' || typeof ev.text === 'string' || typeof ev.result === 'string');
  const summary = lastAgentMessage
    ? String(lastAgentMessage.item.text).slice(0, 800)
    : lastMessageEvent
    ? String(lastMessageEvent.message || lastMessageEvent.result || lastMessageEvent.text).slice(0, 800)
    : (runResult.exitCode === 0 ? `${agent} 任务已完成，回收 ${artifacts.length} 件产物。` : `${agent} 退出码 ${runResult.exitCode}`);

  return {
    ok: runResult.exitCode === 0,
    agent,
    runId,
    ...(threadId ? { threadId } : {}),
    ...(resumeThreadId ? { resumed: true } : {}),
    protocol,
    exitCode: runResult.exitCode,
    elapsedMs,
    summary,
    events,
    artifacts,
    grantId: grant.id,
    approval,
    ...spent,
    // 非零退出也说明 Agent 已经跑过，可能已消耗额度：调用方不得自动重试。
    ...(runResult.exitCode !== 0 ? { mayHaveSpent: true, retryable: false } : {}),
    ...(runResult.exitCode !== 0 && runResult.stderr ? { stderr: runResult.stderr.slice(-800) } : {}),
  };
}
