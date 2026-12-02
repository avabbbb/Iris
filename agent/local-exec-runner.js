/**
 * Controlled Local Execution Engine (`agent/local-exec-runner.js`).
 *
 * Implements Tier 2 of Iris's Hark-class 3-tier execution architecture:
 *   Tier 1: Browser deterministic Fast Path (`services/tsSandboxEngine.ts`, `localImageProcessing.ts`)
 *   Tier 2: Controlled Local Bridge Execution (THIS MODULE: FFmpeg / FFprobe / Node / Python)
 *   Tier 3: External Personal Agent Delegation (`agent/external-agent-bridge.js`: Codex / Claude Code)
 *
 * Security Invariants (AGENTS.md §5):
 *   1. Approval-gated: `approved !== true` is ALWAYS rejected (`EXEC_APPROVAL_REQUIRED`, HTTP 403).
 *   2. Directory-scoped: execution `cwd`, relative script paths, and output directories are strictly
 *      confined within the user-authorized project folder (`assertInsideDir`, zero `..` escapes).
 *   3. Credential-isolated: child process environment is scrubbed of ALL `*KEY*`, `*TOKEN*`, `*SECRET*`,
 *      `*PASSWORD*`, `IRIS_AGENT_*`, and `FLOVART_AGENT_*` variables before spawn.
 *   4. Zero shell injection: ALWAYS spawns with `shell: false` and explicit `argv` vectors.
 *   5. Resource-budgeted: hard wall-clock timeout (default 30s, max 120s), hard stdout/stderr byte cap
 *      (256 KiB), and automatic SHA-256 artifact harvesting for `/agent-inbox` (`Agent Assets`).
 */

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ALLOWED_LOCAL_RUNTIMES = new Set(['ffmpeg', 'ffprobe', 'node', 'python']);
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 120_000;
const MAX_CAPTURE_BYTES = 256 * 1024;
const MAX_HARVEST_FILES = 32;
const SECRET_ENV_PATTERN = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|COOKIE|PRIVATE|IRIS_AGENT|FLOVART_AGENT)/i;

const EXT_KIND_MAP = new Map([
  ['.png', { kind: 'image', mimeType: 'image/png' }],
  ['.jpg', { kind: 'image', mimeType: 'image/jpeg' }],
  ['.jpeg', { kind: 'image', mimeType: 'image/jpeg' }],
  ['.webp', { kind: 'image', mimeType: 'image/webp' }],
  ['.gif', { kind: 'image', mimeType: 'image/gif' }],
  ['.mp4', { kind: 'video', mimeType: 'video/mp4' }],
  ['.mov', { kind: 'video', mimeType: 'video/quicktime' }],
  ['.webm', { kind: 'video', mimeType: 'video/webm' }],
  ['.mkv', { kind: 'video', mimeType: 'video/x-matroska' }],
  ['.wav', { kind: 'audio', mimeType: 'audio/wav' }],
  ['.mp3', { kind: 'audio', mimeType: 'audio/mpeg' }],
  ['.m4a', { kind: 'audio', mimeType: 'audio/mp4' }],
  ['.json', { kind: 'document', mimeType: 'application/json' }],
  ['.srt', { kind: 'document', mimeType: 'text/plain' }],
  ['.vtt', { kind: 'document', mimeType: 'text/vtt' }],
  ['.md', { kind: 'document', mimeType: 'text/markdown' }],
  ['.csv', { kind: 'document', mimeType: 'text/csv' }],
]);

export class LocalExecError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.name = 'LocalExecError';
    this.code = code;
    this.status = status;
    this.details = details;
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export function sanitizeChildEnv(baseEnv = process.env) {
  const clean = {};
  for (const [k, v] of Object.entries(baseEnv || {})) {
    if (typeof v !== 'string') continue;
    if (SECRET_ENV_PATTERN.test(k)) continue;
    clean[k] = v;
  }
  return clean;
}

export function assertInsideDir(rootDir, targetPath, label = 'path') {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new LocalExecError(
      'PATH_OUTSIDE_AUTHORIZED_DIR',
      `${label} 超出授权目录边界（禁止路径越界）：${targetPath}`,
      403,
    );
  }
  return resolvedTarget;
}

function probeBinary(candidates, versionArg) {
  for (const bin of candidates) {
    try {
      const res = spawnSync(bin, [versionArg], {
        encoding: 'utf8',
        timeout: 4000,
        windowsHide: true,
        shell: false,
      });
      if (res.status === 0) {
        const line = String(res.stdout || res.stderr || '').split(/\r?\n/).map(s => s.trim()).find(Boolean) || '';
        // Guard against Windows Store python stub printing redirect message with non-version output
        if (/Microsoft Store/i.test(line)) continue;
        return { installed: true, binary: bin, version: line.slice(0, 120) };
      }
    } catch {
      // try next candidate
    }
  }
  return { installed: false };
}

/** Real workstation runtime probe — NEVER fabricates availability. */
export function probeLocalExecRuntimes() {
  return {
    ffmpeg: probeBinary(['ffmpeg'], '-version'),
    ffprobe: probeBinary(['ffprobe'], '-version'),
    node: { installed: true, binary: process.execPath, version: process.version },
    python: probeBinary(['python3', 'python'], '--version'),
  };
}

function resolveRuntimeBinary(runtime, probed = probeLocalExecRuntimes()) {
  if (!ALLOWED_LOCAL_RUNTIMES.has(runtime)) {
    throw new LocalExecError('RUNTIME_NOT_ALLOWED', `不支持的本地执行运行时：${runtime}`, 400);
  }
  const info = probed[runtime];
  if (!info || !info.installed || !info.binary) {
    throw new LocalExecError(
      'CAPABILITY_UNAVAILABLE',
      `本机未安装或不可用运行时：${runtime}（已诚实探测，不伪造执行）。`,
      503,
    );
  }
  return info.binary;
}

function validateArgsForContainment(runtime, args, authorizedDir) {
  if (!Array.isArray(args)) {
    throw new LocalExecError('INVALID_ARGS', 'args 必须是字符串数组。', 400);
  }
  const normalized = args.map(a => String(a));
  // Guard against direct absolute paths outside authorizedDir & unsafe FFmpeg network/device protocols
  for (let i = 0; i < normalized.length; i++) {
    const token = normalized[i];
    if (token.includes('\0')) {
      throw new LocalExecError('INVALID_ARGS', '参数包含非法空字符。', 400);
    }
    if (runtime === 'ffmpeg' || runtime === 'ffprobe') {
      if (/^(tcp|udp|rtp|rtsp|rtmp|http|https|concat|pipe|subfile|crypto):/i.test(token)) {
        throw new LocalExecError('UNSAFE_MEDIA_PROTOCOL', `受控本地 FFmpeg 禁止外部网络/管道协议参数：${token}`, 403);
      }
    }
    // Check path-like tokens (containing path separators or file extensions) for escaping authorizedDir
    if (path.isAbsolute(token)) {
      assertInsideDir(authorizedDir, token, `arg[${i}]`);
    } else if (/(^|[\\/])\.\.([\\/]|$)/.test(token)) {
      assertInsideDir(authorizedDir, token, `arg[${i}]`);
    }
  }
  return normalized;
}

function snapshotFiles(dir) {
  const map = new Map();
  if (!fs.existsSync(dir)) return map;
  const walk = (current, depth) => {
    if (depth > 3) return;
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (ent.name === '.git' || ent.name === 'node_modules') continue;
      const full = path.join(current, ent.name);
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        try {
          const stat = fs.statSync(full);
          map.set(full, `${stat.size}:${Math.floor(stat.mtimeMs)}`);
        } catch { /* ignore transient file */ }
      }
    }
  };
  walk(dir, 0);
  return map;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

export function harvestArtifactsFromDir(rootDir, scanDir, beforeSnapshot, meta = {}) {
  const after = snapshotFiles(scanDir);
  const harvested = [];
  for (const [fullPath, sig] of after.entries()) {
    if (beforeSnapshot.get(fullPath) === sig) continue;
    if (path.basename(fullPath).startsWith('.iris-')) continue;
    const ext = path.extname(fullPath).toLowerCase();
    const mapped = EXT_KIND_MAP.get(ext);
    if (!mapped) continue;
    let stat;
    try { stat = fs.statSync(fullPath); } catch { continue; }
    if (stat.size <= 0) continue;
    const sha256 = sha256File(fullPath);
    const relativePath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    harvested.push({
      assetId: `asset_${sha256.slice(0, 16)}`,
      partition: 'agent',
      origin: meta.origin || 'local-tool',
      projectId: meta.projectId || 'default',
      kind: mapped.kind,
      filename: path.basename(fullPath),
      mimeType: mapped.mimeType,
      bytes: stat.size,
      sha256,
      relativePath,
      lineage: {
        prompt: meta.label || undefined,
        agentId: meta.agentId || undefined,
      },
      createdAt: new Date().toISOString(),
      // Internal server-only absolute path for authenticated /agent-inbox/:assetId/content streaming;
      // ALWAYS stripped by ingestIntoAgentInbox before any response reaches browser clients.
      _localFilePath: fullPath,
    });
    if (harvested.length >= MAX_HARVEST_FILES) break;
  }
  return harvested;
}

/**
 * Execute a bounded, approval-gated local runtime command inside `authorizedDir`
 * and automatically harvest newly generated artifacts for Iris `Agent Assets`.
 */
export async function runControlledLocalExec(input, options = {}) {
  if (input?.approved !== true) {
    throw new LocalExecError(
      'EXEC_APPROVAL_REQUIRED',
      '本地受控执行必须经过显式用户批准（approved: true），拒绝无人值守执行。',
      403,
    );
  }
  const runtime = String(input.runtime || '').trim().toLowerCase();
  const authorizedDir = String(input.authorizedDir || '').trim();
  if (!authorizedDir || !fs.existsSync(authorizedDir) || !fs.statSync(authorizedDir).isDirectory()) {
    throw new LocalExecError('AUTHORIZED_DIR_INVALID', '必须提供存在且已授权的本机项目目录（authorizedDir）。', 400);
  }
  const resolvedRoot = path.resolve(authorizedDir);
  if (Array.isArray(options.allowedRoots) && options.allowedRoots.length > 0) {
    const insideAllowed = options.allowedRoots.some(root => {
      const rel = path.relative(path.resolve(root), resolvedRoot);
      return !rel.startsWith('..') && !path.isAbsolute(rel);
    });
    if (!insideAllowed) {
      throw new LocalExecError('AUTHORIZED_DIR_NOT_GRANTED', '目标目录不在已授权工作区白名单内。', 403);
    }
  }

  const outputDir = input.outputSubdir
    ? assertInsideDir(resolvedRoot, String(input.outputSubdir), 'outputSubdir')
    : resolvedRoot;
  fs.mkdirSync(outputDir, { recursive: true });

  const binary = resolveRuntimeBinary(runtime, options.probedRuntimes);
  const args = validateArgsForContainment(runtime, input.args || [], resolvedRoot);
  const timeoutMs = Math.max(1000, Math.min(MAX_TIMEOUT_MS, Number(input.timeoutMs) || DEFAULT_TIMEOUT_MS));
  const before = snapshotFiles(outputDir);
  const t0 = performance.now();

  const result = await new Promise((resolve, reject) => {
    const child = (options.spawnImpl || spawn)(binary, args, {
      cwd: resolvedRoot,
      env: sanitizeChildEnv(process.env),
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
      if (stdout.length < MAX_CAPTURE_BYTES) {
        stdout += chunk.toString('utf8').slice(0, MAX_CAPTURE_BYTES - stdout.length);
      }
    });
    child.stderr?.on('data', chunk => {
      if (stderr.length < MAX_CAPTURE_BYTES) {
        stderr += chunk.toString('utf8').slice(0, MAX_CAPTURE_BYTES - stderr.length);
      }
    });
    child.on('error', err => {
      clearTimeout(timer);
      reject(new LocalExecError('EXEC_SPAWN_FAILED', `启动 ${runtime} 失败：${err.message}`, 500));
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({
        exitCode: typeof code === 'number' ? code : -1,
        stdout,
        stderr,
        timedOut,
      });
    });
  });

  const elapsedMs = Math.round(performance.now() - t0);
  if (result.timedOut) {
    throw new LocalExecError('EXEC_TIMEOUT', `本地 ${runtime} 任务超过 ${timeoutMs}ms 资源时限，已自动中止。`, 504, {
      elapsedMs,
      stderr: result.stderr.slice(-800),
    });
  }

  const artifacts = harvestArtifactsFromDir(resolvedRoot, outputDir, before, {
    origin: 'local-tool',
    projectId: String(input.projectId || 'default'),
    label: input.label || `${runtime} local exec`,
    agentId: `local-${runtime}`,
  });

  return {
    ok: result.exitCode === 0,
    runtime,
    exitCode: result.exitCode,
    elapsedMs,
    stdout: result.stdout,
    stderr: result.stderr,
    artifacts,
  };
}
