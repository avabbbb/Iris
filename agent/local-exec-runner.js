/**
 * Controlled Local Execution Engine (`agent/local-exec-runner.js`).
 *
 * Implements Tier 2 of Iris's Hark-class 3-tier execution architecture:
 *   Tier 1: Browser deterministic Fast Path (`services/tsSandboxEngine.ts`, `localImageProcessing.ts`)
 *   Tier 2: Controlled Local Bridge Execution (THIS MODULE: FFmpeg / FFprobe / Node / Python)
 *   Tier 3: External Personal Agent Delegation (`agent/external-agent-bridge.js`: Codex / Claude Code)
 *
 * Security Invariants (AGENTS.md §5):
 *   1. Approval-gated (local-access P0, 2026-12-20): every run needs a one-time approval token signed by
 *      this Runtime when the user clicked "allow" (`agent/approval-tokens.js`), bound to tool + args hash
 *      + grantId, 60s TTL, single use. A self-reported `approved: true` in the body has NO effect.
 *   2. Grant-scoped: the body carries only a `grantId` issued by the local launcher after the user picked
 *      the folder in the system dialog (`agent/folder-grants.js`). A raw `authorizedDir` is rejected.
 *      `cwd`, relative script paths and output directories are resolved server-side (realpath, no `..`,
 *      no symlink escape).
 *   3. Credential-isolated: child process environment is scrubbed of ALL `*KEY*`, `*TOKEN*`, `*SECRET*`,
 *      `*PASSWORD*`, `IRIS_AGENT_*`, and `FLOVART_AGENT_*` variables before spawn.
 *   4. Zero shell injection: ALWAYS spawns with `shell: false` and explicit `argv` vectors.
 *   5. Resource-budgeted: hard wall-clock timeout (default 30s, max 120s), hard stdout/stderr byte cap
 *      (256 KiB), and automatic SHA-256 artifact harvesting for `/agent-inbox` (`Agent Assets`).
 *   6. OS-sandboxed (hardening, 2026-12-20, `agent/local-exec-sandbox.js`): macOS sandbox-exec / Linux bwrap
 *      (fs limited to grant + per-run tmp) / Windows Job Object; whitelist env; network OFF unless the call
 *      sets `allowNetwork: true`, which is part of the approval hash AND needs its own native confirmation
 *      (token issued with `network: true`). Children run in their own process group (POSIX) so timeout and
 *      the kill switch also take down grandchildren.
 */

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FolderGrantError } from './folder-grants.js';
import { ApprovalTokenError } from './approval-tokens.js';
import { buildSandboxPlan, normalizeSandboxMode, probeSandboxAvailability, sandboxAuditSummary } from './local-exec-sandbox.js';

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

/** Grant / approval errors surface with the same code + HTTP status as LocalExecError. */
export function asLocalExecError(error) {
  if (error instanceof LocalExecError) return error;
  if (error instanceof FolderGrantError || error instanceof ApprovalTokenError) {
    return new LocalExecError(error.code, error.message, error.status, error.details);
  }
  return error;
}

function guarded(fn) {
  try {
    return fn();
  } catch (error) {
    throw asLocalExecError(error);
  }
}

/** Tracks spawned local child processes so the kill switch can terminate all of them. */
export class LocalProcessTracker {
  constructor() {
    this.children = new Map();
    this.nextId = 1;
  }

  add(child, meta = {}) {
    const id = this.nextId++;
    this.children.set(id, { child, meta, startedAt: Date.now() });
    const remove = () => { this.children.delete(id); };
    child.once?.('close', remove);
    child.once?.('error', remove);
    return remove;
  }

  list() {
    return [...this.children.values()].map(({ child, meta, startedAt }) => ({ pid: child.pid ?? null, ...meta, startedAt }));
  }

  killAll(signal = 'SIGKILL') {
    let killed = 0;
    for (const [id, { child, meta }] of this.children) {
      if (killChildTree(child, meta, signal)) killed += 1;
      this.children.delete(id);
    }
    return killed;
  }

  get size() {
    return this.children.size;
  }
}

/**
 * Kill a child and, when it leads its own process group (POSIX `detached: true`), the whole group, so
 * grandchildren spawned by node/python die too. Windows children sit in a Job Object (kill-on-close),
 * so killing the wrapper is enough.
 */
export function killChildTree(child, meta = {}, signal = 'SIGKILL') {
  let killed = false;
  if (meta?.processGroup && process.platform !== 'win32' && Number.isInteger(child?.pid) && child.pid > 0) {
    try { process.kill(-child.pid, signal); killed = true; } catch { /* group already gone */ }
  }
  try {
    if (child?.kill?.(signal) !== false) killed = true;
  } catch { /* already gone */ }
  return killed;
}

/** Refuse raw paths in the request body: only a server-side grantId names a folder. */
export function rejectRawAuthorizedDir(input) {
  if (input && (input.authorizedDir !== undefined || input.cwd !== undefined)) {
    throw new LocalExecError('RAW_PATH_NOT_ALLOWED', '不再接受请求体里的目录路径（authorizedDir / cwd）；请传系统对话框授权后得到的 grantId。', 400);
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

const NETWORK_MEDIA_PROTOCOL = /^(tcp|udp|rtp|rtsp|rtmp|http|https):/i;
const ALWAYS_BLOCKED_MEDIA_PROTOCOL = /^(concat|pipe|subfile|crypto|file):/i;

function validateArgsForContainment(runtime, args, grant, grants, allowNetwork = false) {
  if (!Array.isArray(args)) {
    throw new LocalExecError('INVALID_ARGS', 'args 必须是字符串数组。', 400);
  }
  const normalized = args.map(a => String(a));
  // Guard against paths outside the grant (absolute, `..`, or symlinks pointing out) & unsafe FFmpeg network/device protocols
  for (let i = 0; i < normalized.length; i++) {
    const token = normalized[i];
    if (token.includes('\0')) {
      throw new LocalExecError('INVALID_ARGS', '参数包含非法空字符。', 400);
    }
    if (runtime === 'ffmpeg' || runtime === 'ffprobe') {
      if (ALWAYS_BLOCKED_MEDIA_PROTOCOL.test(token) || (!allowNetwork && NETWORK_MEDIA_PROTOCOL.test(token))) {
        throw new LocalExecError('UNSAFE_MEDIA_PROTOCOL', `受控本地 FFmpeg 禁止外部网络/管道协议参数：${token}`, 403);
      }
    }
    if (path.isAbsolute(token) || /(^|[\\/])\.\.([\\/]|$)/.test(token)) {
      guarded(() => grants.resolveInside(grant, token, `arg[${i}]`));
      continue;
    }
    // Relative token naming an existing entry: make sure it is not a symlink that escapes the grant.
    if (token && !token.startsWith('-') && token.length < 1024) {
      let exists = false;
      try { fs.lstatSync(path.join(grant.path, token)); exists = true; } catch { exists = false; }
      if (exists) guarded(() => grants.resolveInside(grant, token, `arg[${i}]`));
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
 * Execute a bounded, approval-gated local runtime command inside a server-side folder grant
 * and automatically harvest newly generated artifacts for Iris `Agent Assets`.
 *
 * options.grants (FolderGrantStore) and options.approvals (ApprovalTokenStore) are required: without
 * them the runner fails closed. options.processTracker lets the kill switch terminate the child.
 */
export async function runControlledLocalExec(input, options = {}) {
  const { grants, approvals } = options;
  if (!grants || !approvals) {
    throw new LocalExecError('LOCAL_ACCESS_NOT_CONFIGURED', '本地执行未接入文件夹授权与批准凭证，拒绝执行。', 503);
  }
  rejectRawAuthorizedDir(input);
  const grant = guarded(() => grants.require(input?.grantId, 'exec'));
  const runtime = String(input.runtime || '').trim().toLowerCase();
  const resolvedRoot = grant.path;

  const outputDir = input.outputSubdir
    ? guarded(() => grants.resolveInside(grant, String(input.outputSubdir), 'outputSubdir'))
    : resolvedRoot;

  const allowNetwork = input.allowNetwork === true;
  const binary = resolveRuntimeBinary(runtime, options.probedRuntimes);
  const args = validateArgsForContainment(runtime, input.args || [], grant, grants, allowNetwork);
  const sandboxOptions = options.sandbox || {};
  const platform = sandboxOptions.platform || process.platform;
  const mode = normalizeSandboxMode(sandboxOptions.mode ?? process.env.IRIS_LOCAL_EXEC_SANDBOX);
  const available = sandboxOptions.available || (mode === 'off' ? {} : probeSandboxAvailability({ platform }));
  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(sandboxOptions.tmpRoot || os.tmpdir(), 'iris-exec-')));
  const cleanupTmp = () => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* best effort */ } };
  let plan;
  let approval;
  try {
    plan = buildSandboxPlan({ platform, binary, args, grantDir: resolvedRoot, tmpDir, allowNetwork, baseEnv: sanitizeChildEnv(process.env), available, mode });
    if (plan.refused) {
      throw new LocalExecError('SANDBOX_UNAVAILABLE', `IRIS_LOCAL_EXEC_SANDBOX=required，但本机无法建立 OS 级沙箱：${plan.notes.join('；')}`, 503, { sandbox: sandboxAuditSummary(plan) });
    }
    // Consume the one-time approval last, right before spawning: it is bound to this exact tool + args + grant.
    approval = guarded(() => approvals.consume({
      token: input.approvalToken,
      tool: 'local.exec',
      args: input,
      grantId: grant.id,
    }));
    if (allowNetwork && approval.network !== true) {
      throw new LocalExecError('NETWORK_APPROVAL_REQUIRED', '这次执行要求联网，但批准凭证没有单独的联网确认，已拒绝。', 403);
    }
  } catch (error) {
    cleanupTmp();
    throw error;
  }
  fs.mkdirSync(outputDir, { recursive: true });
  const timeoutMs = Math.max(1000, Math.min(MAX_TIMEOUT_MS, Number(input.timeoutMs) || DEFAULT_TIMEOUT_MS));
  const before = snapshotFiles(outputDir);
  const t0 = performance.now();
  const trackerMeta = { kind: 'local.exec', runtime, grantId: grant.id, sandbox: plan.kind, network: allowNetwork, processGroup: plan.processGroup };

  const result = await new Promise((resolve, reject) => {
    const child = (options.spawnImpl || spawn)(plan.command, plan.args, {
      cwd: resolvedRoot,
      env: plan.env,
      shell: false,
      windowsHide: true,
      detached: plan.processGroup,
    });
    options.processTracker?.add(child, trackerMeta);

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      killChildTree(child, trackerMeta, 'SIGKILL');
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
      // Leftover grandchildren in the group (daemonised by the script) are killed when the leader exits.
      if (trackerMeta.processGroup) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* group gone */ } }
      resolve({
        exitCode: typeof code === 'number' ? code : -1,
        stdout,
        stderr,
        timedOut,
      });
    });
  }).finally(cleanupTmp);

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
    grantId: grant.id,
    approval,
    sandbox: sandboxAuditSummary(plan),
    network: allowNetwork,
  };
}
