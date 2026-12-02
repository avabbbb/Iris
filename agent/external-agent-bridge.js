/**
 * External Personal Agent Bridge (`agent/external-agent-bridge.js`).
 *
 * Implements Tier 3 ("Bring Your Own Agent") of Iris's architecture:
 *   - Probes real locally installed External Agents (OpenAI Codex CLI `codex exec` / `codex app-server`,
 *     Anthropic Claude Code CLI `claude`) — NEVER fabricates installation status.
 *   - Delegates complex creative/engineering tasks to the user's existing Personal Agent inside an
 *     explicitly authorized directory, supplying Canvas Lineage Memory (`.iris-task-context.json`),
 *     streaming structured JSONL progress events, and automatically harvesting produced artifacts
 *     back into Iris `Agent Assets` (`/agent-inbox`).
 *
 * Security Invariants:
 *   - Requires `approved === true` (`DELEGATION_APPROVAL_REQUIRED`, HTTP 403).
 *   - Strips Iris Bridge auth tokens (`IRIS_AGENT_TOKEN`, `FLOVART_AGENT_TOKEN`) from child env so
 *     external agents cannot escalate beyond authorized workspace paths, while preserving user's own
 *     legitimate Codex/Claude CLI login config (`HOME` / `USERPROFILE`).
 */

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { LocalExecError, harvestArtifactsFromDir } from './local-exec-runner.js';

const DEFAULT_DELEGATION_TIMEOUT_MS = 120_000;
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
export function materializeMultimodalEventArtifacts(events, resolvedRoot, outputDir) {
  let written = 0;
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
      // Check workspace-contained relative or absolute file paths emitted by external agent tools
      const ext = path.extname(trimmed).toLowerCase();
      if (SAFE_MEDIA_EXTS.has(ext) && !trimmed.includes('://') && trimmed.length < 300) {
        try {
          const candidate = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(resolvedRoot, trimmed);
          const relRoot = path.relative(resolvedRoot, candidate);
          const relOut = path.relative(outputDir, candidate);
          if (!relRoot.startsWith('..') && !path.isAbsolute(relRoot) && (relOut.startsWith('..') || path.isAbsolute(relOut))) {
            if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
              const stat = fs.statSync(candidate);
              if (stat.size > 0 && stat.size <= MAX_INLINE_MEDIA_BYTES) {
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

function probeExternalCli(binary, args) {
  try {
    const res = spawnSync(binary, args, {
      encoding: 'utf8',
      timeout: 4000,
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

/**
 * Delegate a scoped task to an installed External Personal Agent (`codex` | `claude`)
 * inside `authorizedDir` and automatically collect produced artifacts for `Agent Assets`.
 */
export async function delegateToExternalAgent(input, options = {}) {
  if (input?.approved !== true) {
    throw new LocalExecError(
      'DELEGATION_APPROVAL_REQUIRED',
      '委派外部 Personal Agent 执行必须经过显式用户批准（approved: true）。',
      403,
    );
  }
  const agent = String(input.agent || '').trim().toLowerCase();
  if (agent !== 'codex' && agent !== 'claude') {
    throw new LocalExecError('EXTERNAL_AGENT_UNSUPPORTED', `不支持的外部 Agent：${agent}（仅支持 codex / claude）。`, 400);
  }
  const prompt = String(input.prompt || '').trim();
  if (!prompt) {
    throw new LocalExecError('EMPTY_DELEGATION_PROMPT', '委派给外部 Agent 的任务说明不能为空。', 400);
  }
  const authorizedDir = String(input.authorizedDir || '').trim();
  if (!authorizedDir || !fs.existsSync(authorizedDir) || !fs.statSync(authorizedDir).isDirectory()) {
    throw new LocalExecError('AUTHORIZED_DIR_INVALID', '必须提供存在且已授权的项目目录（authorizedDir）。', 400);
  }
  const resolvedRoot = path.resolve(authorizedDir);
  const probed = options.probedAgents || probeExternalAgents();
  const agentInfo = probed[agent];
  if (!agentInfo?.installed && !options.spawnImpl) {
    throw new LocalExecError(
      'CAPABILITY_UNAVAILABLE',
      `本机未安装外部 Agent：${agent}（已诚实探测，不伪造执行）。`,
      503,
    );
  }

  const outputDir = path.join(resolvedRoot, 'iris-outputs');
  fs.mkdirSync(outputDir, { recursive: true });

  // Write Canvas Lineage & Shared Iris Chat Context sidecar so the External Agent shares exact workspace + dialogue context
  const contextPath = path.join(resolvedRoot, '.iris-task-context.json');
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
      outputDirectory: 'iris-outputs',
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
    '[Iris Workspace Context] Read `.iris-task-context.json` for project lineage. Write all deliverable images/videos/JSON outputs into `./iris-outputs/` so Iris automatically ingests them into Agent Assets.',
  ].join('\n');

  const binary = agentInfo?.binary || agent;
  const protocol = agent === 'codex' ? 'codex-exec-jsonl' : 'claude-print-stream-json';
  const argv = agent === 'codex'
    ? ['exec', '--json', '--skip-git-repo-check', '-C', resolvedRoot, augmentedPrompt]
    : ['-p', augmentedPrompt, '--output-format', 'stream-json'];

  const timeoutMs = Math.max(5000, Math.min(MAX_DELEGATION_TIMEOUT_MS, Number(input.timeoutMs) || DEFAULT_DELEGATION_TIMEOUT_MS));
  const t0 = performance.now();

  const runResult = await new Promise((resolve, reject) => {
    const child = (options.spawnImpl || spawn)(binary, argv, {
      cwd: resolvedRoot,
      env: externalAgentEnv(process.env),
      shell: false,
      windowsHide: true,
    });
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
  if (runResult.timedOut) {
    throw new LocalExecError('EXTERNAL_AGENT_TIMEOUT', `外部 Agent ${agent} 超过 ${timeoutMs}ms 时限。`, 504, { elapsedMs });
  }

  const events = parseJsonlEvents(runResult.stdout);
  // Materialize any multimodal GenAI image/audio/video outputs emitted inside BYOA JSONL events
  // or saved elsewhere inside the authorized project directory into `./iris-outputs/`.
  materializeMultimodalEventArtifacts(events, resolvedRoot, outputDir);
  const artifacts = harvestArtifactsFromDir(resolvedRoot, outputDir, beforeSnapshot, {
    origin: agent === 'codex' ? 'codex' : 'external-cli',
    projectId: String(input.projectId || 'default'),
    label: prompt.slice(0, 200),
    agentId: agent,
  });

  const lastMessageEvent = [...events].reverse().find(ev => typeof ev.message === 'string' || typeof ev.text === 'string' || typeof ev.result === 'string');
  const summary = lastMessageEvent
    ? String(lastMessageEvent.message || lastMessageEvent.result || lastMessageEvent.text).slice(0, 800)
    : (runResult.exitCode === 0 ? `${agent} 任务已完成，回收 ${artifacts.length} 件产物。` : `${agent} 退出码 ${runResult.exitCode}`);

  return {
    ok: runResult.exitCode === 0,
    agent,
    protocol,
    exitCode: runResult.exitCode,
    elapsedMs,
    summary,
    events,
    artifacts,
    ...(runResult.exitCode !== 0 && runResult.stderr ? { stderr: runResult.stderr.slice(-800) } : {}),
  };
}
