/**
 * 本地访问控制器（`agent/local-access.js`，本地访问 P0，2026-12-20）。
 *
 * 把四件事接到一起：
 *   1. 文件夹授权（folder-grants.js）：只有本机启动器能签发（Tauri 系统对话框 / 本机 CLI）；
 *   2. 一次性批准凭证（approval-tokens.js）：用户在确认卡点「允许」时签发，绑定 工具 + 参数哈希 + grantId；
 *   3. 本地动作：受控执行、外部 Agent 委派、授权文件夹内 列目录 / 读 / 写；
 *   4. 审计（local-audit-log.js）+ 急停：杀掉所有子进程，撤销全部授权、凭证与工作区租约。
 *
 * HTTP 层（agent/index.js）只负责鉴权，并告诉这里调用方走的是哪条通道：
 *   - launcher：无 Origin 头 + 持久 token（Tauri Rust 侧 / 本机 CLI），浏览器无法伪造；
 *   - browser：带 Origin 的网页请求（已通过 origin/token 校验）。
 *
 * 加固（2026-12-20）：写入 / 执行 / 委派的批准凭证，以及含 write/exec 的文件夹授权，只能由**持有启动器密钥**
 * 的一方申请——即拉起本 Agent 的 Tauri Rust 进程（密钥经 stdin 交给 Agent，见 launcher-secret.js），
 * 并且 Rust 已经弹过系统原生确认框（`nativeConfirmed: true`；联网另需 `networkConfirmed: true`）。
 * 网页 / WebView / 只拿到持久 token 的本机进程都不能再自签。开发时用 IRIS_LOCAL_ACCESS_DEV=1 启动 Agent，
 * 本机 CLI 与 loopback 开发页才可以签（回执与审计都标 devOnly）。只读操作不需要原生确认。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FolderGrantError, FolderGrantStore, publicGrant } from './folder-grants.js';
import { ApprovalTokenError, ApprovalTokenStore, canonicalLocalActionArgs, localActionArgsHash, stableStringify } from './approval-tokens.js';
import { LocalAuditLog } from './local-audit-log.js';
import { LocalExecError, LocalProcessTracker, asLocalExecError, runControlledLocalExec } from './local-exec-runner.js';
import { delegateToExternalAgent } from './external-agent-bridge.js';
import { normalizeSandboxMode, probeSandboxAvailability } from './local-exec-sandbox.js';

const MAX_LIST_ENTRIES = 500;
const DEFAULT_READ_BYTES = 256 * 1024;
const MAX_READ_BYTES = 2 * 1024 * 1024;
const MAX_WRITE_BYTES = 8 * 1024 * 1024;
const DEFAULT_RUNTIME_AUDIT = 20;
const MAX_RUNTIME_AUDIT = 200;
const ELEVATED_GRANT_MODES = new Set(['write', 'exec']);

/** 启动器密钥比对（常数时间）。 */
export function launcherSecretMatches(expected, presented) {
  const a = Buffer.from(String(expected || ''), 'utf8');
  const b = Buffer.from(String(presented || ''), 'utf8');
  if (a.length < 16 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** 每个需要批准的本地动作要求的授权模式。 */
export const LOCAL_ACTION_GRANT_MODES = Object.freeze({
  'local.exec': ['exec'],
  'local.delegate': ['write', 'exec'],
  'local.fs.write': ['write'],
});

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

function errorView(error) {
  const known = asLocalExecError(error);
  if (known instanceof LocalExecError) return { status: known.status, body: known.toJSON() };
  return { status: 500, body: { code: 'INTERNAL_ERROR', message: '本地操作失败。' } };
}

function auditResult(error) {
  const known = asLocalExecError(error);
  return { ok: false, code: known?.code || 'INTERNAL_ERROR' };
}

/**
 * 本地动作（读写授权文件夹、执行、委派、读审计）只接受本机来源：启动器通道、本机开发页（loopback http）
 * 或桌面版 WebView（tauri://localhost / http(s)://tauri.localhost）。线上网页即使带着有效 token 也拒绝。
 */
export function isLocalCaller(actor = {}) {
  return actor.channel === 'launcher' || actor.loopbackOrigin === true || actor.appOrigin === true;
}

function assertLocalCaller(actor) {
  if (!isLocalCaller(actor)) {
    throw new LocalExecError('LOCAL_ACCESS_ORIGIN_FORBIDDEN', '本地访问只对 Iris 桌面版和本机开发页开放，线上网页不能读写本地文件或执行命令。', 403);
  }
}

export function actorLabel({ channel, origin, clientId, launcherProof } = {}) {
  if (channel === 'launcher') return launcherProof ? 'launcher:native' : 'launcher';
  return `browser:${String(origin || 'unknown').slice(0, 120)}${clientId ? `#${String(clientId).slice(0, 60)}` : ''}`;
}

export class LocalAccessController {
  constructor({
    agentDir = null,
    now = () => Date.now(),
    grants = new FolderGrantStore({ storePath: agentDir ? path.join(agentDir, 'local-access', 'grants.json') : null, now }),
    approvals = new ApprovalTokenStore({ now }),
    audit = new LocalAuditLog({ dir: agentDir ? path.join(agentDir, 'audit') : null, now: () => new Date(now()) }),
    processTracker = new LocalProcessTracker(),
    onStopAll = null,
    runExecImpl = runControlledLocalExec,
    delegateImpl = delegateToExternalAgent,
    // 启动器密钥：字符串或返回字符串的函数（stdin 异步读到后才有值）。没有密钥 = 只有开发模式能签写/执行。
    launcherSecret = null,
    devMode = false,
    sandboxInfo = () => ({ mode: normalizeSandboxMode(process.env.IRIS_LOCAL_EXEC_SANDBOX), ...probeSandboxAvailability() }),
  } = {}) {
    this.now = now;
    this.grants = grants;
    this.approvals = approvals;
    this.audit = audit;
    this.processTracker = processTracker;
    this.onStopAll = onStopAll;
    this.runExecImpl = runExecImpl;
    this.delegateImpl = delegateImpl;
    this.launcherSecret = launcherSecret;
    this.devMode = devMode === true;
    this.sandboxInfo = sandboxInfo;
    this.stoppedAt = null;
  }

  currentLauncherSecret() {
    const value = typeof this.launcherSecret === 'function' ? this.launcherSecret() : this.launcherSecret;
    return typeof value === 'string' && value.length >= 16 ? value : null;
  }

  /** 这次请求是否来自持有启动器密钥的 Rust 进程（启动器通道 + 正确密钥）。 */
  hasLauncherProof(actor = {}) {
    if (actor.channel !== 'launcher') return false;
    const secret = this.currentLauncherSecret();
    return Boolean(secret) && launcherSecretMatches(secret, actor.launcherSecret);
  }

  /** 开发模式下的签发通道：本机 CLI（启动器通道，无密钥）或 loopback 开发页。 */
  devIssuer(actor = {}) {
    return this.devMode && (actor.channel === 'launcher' || actor.loopbackOrigin === true);
  }

  nativeConfirmStatus() {
    return { launcherSecretConfigured: Boolean(this.currentLauncherSecret()), devMode: this.devMode };
  }

  status() {
    return {
      enabled: true,
      schemaVersion: 'iris.local-access/1',
      grants: this.grants.list().map(publicGrant),
      activeProcesses: this.processTracker.size,
      outstandingApprovals: this.approvals.size,
      stoppedAt: this.stoppedAt ? new Date(this.stoppedAt).toISOString() : null,
      nativeConfirm: this.nativeConfirmStatus(),
    };
  }

  /**
   * 给将来的「本地访问」面板用的运行时快照：有效授权、运行中的子进程、最近 N 条审计、沙箱与原生确认状态。
   * 含本机路径与审计，只对本机调用方开放（与 /local-access/audit 相同）。
   */
  runtimeStatus({ auditLimit } = {}) {
    const n = Math.max(1, Math.min(MAX_RUNTIME_AUDIT, Number(auditLimit) || DEFAULT_RUNTIME_AUDIT));
    const now = this.now();
    let sandbox;
    try {
      const info = this.sandboxInfo() || {};
      sandbox = {
        mode: info.mode || 'auto',
        platform: info.platform || process.platform,
        macosSandboxExec: Boolean(info.sandboxExec),
        linuxBwrap: Boolean(info.bwrap),
        windowsJobObject: Boolean(info.powershell),
      };
    } catch {
      sandbox = { mode: 'unknown', platform: process.platform };
    }
    let auditChain = null;
    const file = this.audit.fileFor?.(new Date(now));
    if (file && fs.existsSync(file)) {
      try { auditChain = { ...LocalAuditLog.verifyFile(file), file: path.basename(file) }; } catch { auditChain = { ok: false, file: path.basename(file) }; }
    }
    return {
      schemaVersion: 'iris.local-access.runtime/1',
      serverTime: new Date(now).toISOString(),
      nativeConfirm: this.nativeConfirmStatus(),
      sandbox,
      grants: this.grants.list().map(publicGrant),
      processes: this.processTracker.list().map(item => ({
        pid: item.pid,
        kind: item.kind || null,
        runtime: item.runtime || null,
        agent: item.agent || null,
        grantId: item.grantId || null,
        sandbox: item.sandbox || null,
        network: item.network === true,
        startedAt: new Date(item.startedAt).toISOString(),
        runningMs: Math.max(0, Date.now() - item.startedAt),
      })),
      outstandingApprovals: this.approvals.size,
      stoppedAt: this.stoppedAt ? new Date(this.stoppedAt).toISOString() : null,
      audit: this.audit.tail(n),
      auditChain,
    };
  }

  // ── 授权 ──
  issueGrant(body = {}, actor = {}) {
    if (actor.channel !== 'launcher') {
      const error = new FolderGrantError('GRANT_ISSUE_FORBIDDEN', '文件夹授权只能由本机启动器在用户选择文件夹后签发（Tauri 系统对话框或本机 CLI）。', 403);
      this.audit.append({ actor: actorLabel(actor), action: 'grant.issue', result: auditResult(error) });
      throw error;
    }
    const wantsElevated = (Array.isArray(body.modes) ? body.modes : []).some(mode => ELEVATED_GRANT_MODES.has(String(mode).trim().toLowerCase()));
    if (wantsElevated && !this.hasLauncherProof(actor) && !this.devIssuer(actor)) {
      const error = new FolderGrantError('GRANT_ELEVATED_FORBIDDEN', '含写入 / 执行的文件夹授权只能由 Iris 桌面版签发（系统对话框）；本机 CLI 只在 Agent 以 IRIS_LOCAL_ACCESS_DEV=1 启动时可用（仅开发）。', 403);
      this.audit.append({ actor: actorLabel(actor), action: 'grant.issue', result: auditResult(error) });
      throw error;
    }
    const devOnly = wantsElevated && !this.hasLauncherProof(actor);
    try {
      const grant = this.grants.issue({ path: body.path, modes: body.modes, ttlMs: body.ttlMs, issuedBy: devOnly ? `${body.issuedBy || 'launcher'}:dev` : (body.issuedBy || 'launcher') });
      this.audit.append({ actor: actorLabel(actor), action: 'grant.issue', grantId: grant.id, argsHash: sha256(stableStringify({ path: grant.path, modes: grant.modes })), result: { ok: true, modes: grant.modes, expiresAt: new Date(grant.expiresAt).toISOString() } });
      return publicGrant(grant);
    } catch (error) {
      this.audit.append({ actor: actorLabel(actor), action: 'grant.issue', result: auditResult(error) });
      throw error;
    }
  }

  revokeGrant(grantId, actor = {}) {
    const revoked = this.grants.revoke(grantId);
    this.audit.append({ actor: actorLabel(actor), action: 'grant.revoke', grantId: String(grantId || ''), result: { ok: true, revoked } });
    return revoked;
  }

  // ── 批准凭证 ──
  issueApproval(body = {}, actor = {}) {
    const tool = String(body.tool || '');
    const grantId = String(body.grantId || '');
    try {
      const modes = LOCAL_ACTION_GRANT_MODES[tool];
      if (!modes) throw new ApprovalTokenError('APPROVAL_TOOL_UNKNOWN', `不能为未知本地动作签发批准：${tool}`, 400);
      // 写入 / 执行 / 委派：只有持有启动器密钥、且已弹过系统原生确认框的 Rust 进程能申请；开发模式例外。
      const proof = this.hasLauncherProof(actor);
      const native = proof && body.nativeConfirmed === true;
      const dev = !native && this.devIssuer(actor);
      if (!native && !dev) {
        if (proof) throw new ApprovalTokenError('APPROVAL_NATIVE_CONFIRM_REQUIRED', '签发写入 / 执行批准前，必须先在系统原生确认框里得到用户确认。', 403);
        throw new ApprovalTokenError('APPROVAL_ISSUE_FORBIDDEN', '写入 / 执行 / 委派的批准只能由 Iris 桌面版在系统原生确认框确认后签发；网页、WebView 和只持有 token 的本机进程都不能自签（开发时以 IRIS_LOCAL_ACCESS_DEV=1 启动 Agent）。', 403);
      }
      const network = tool === 'local.exec' && canonicalLocalActionArgs(tool, body.args || {}).allowNetwork === true;
      if (network && !(native && body.networkConfirmed === true) && !dev) {
        throw new ApprovalTokenError('APPROVAL_NETWORK_CONFIRM_REQUIRED', '这条命令要求联网：联网需要在系统原生确认框里单独确认。', 403);
      }
      // 授权必须现在就有效且模式足够：不给注定失败的操作签凭证。
      this.grants.require(grantId, ...modes);
      const issued = this.approvals.issue({ tool, args: body.args || {}, grantId, network, nativeConfirmed: native, devOnly: dev });
      this.audit.append({ actor: actorLabel({ ...actor, launcherProof: proof }), action: 'approval.issue', tool, grantId, argsHash: issued.argsHash, tokenId: issued.tokenId, result: { ok: true, expiresAt: issued.expiresAt, nativeConfirmed: native, network, ...(dev ? { devOnly: true } : {}) } });
      return issued;
    } catch (error) {
      this.audit.append({ actor: actorLabel(actor), action: 'approval.issue', tool, grantId, result: auditResult(error) });
      throw error;
    }
  }

  // ── 本地动作 ──
  async runExec(body = {}, actor = {}, extra = {}) {
    const argsHash = safeArgsHash('local.exec', body);
    try {
      assertLocalCaller(actor);
      const result = await this.runExecImpl(body, { ...extra, grants: this.grants, approvals: this.approvals, processTracker: this.processTracker });
      this.audit.append({ actor: actorLabel(actor), action: 'exec.run', tool: 'local.exec', grantId: result.grantId, argsHash, tokenId: result.approval?.tokenId, result: { ok: result.ok, exitCode: result.exitCode, network: result.network === true, ...(result.sandbox ? { sandbox: result.sandbox } : {}), artifacts: (result.artifacts || []).map(a => a.sha256).filter(Boolean).slice(0, 32), stdoutHash: sha256(String(result.stdout || '')) } });
      return result;
    } catch (error) {
      this.audit.append({ actor: actorLabel(actor), action: 'exec.run', tool: 'local.exec', grantId: String(body.grantId || ''), argsHash, result: auditResult(error) });
      throw asLocalExecError(error);
    }
  }

  async delegate(body = {}, actor = {}, extra = {}) {
    const argsHash = safeArgsHash('local.delegate', body);
    try {
      assertLocalCaller(actor);
      const result = await this.delegateImpl(body, { ...extra, grants: this.grants, approvals: this.approvals, processTracker: this.processTracker });
      this.audit.append({ actor: actorLabel(actor), action: 'delegate.run', tool: 'local.delegate', grantId: result.grantId, argsHash, tokenId: result.approval?.tokenId, result: { ok: result.ok, agent: result.agent, exitCode: result.exitCode, artifacts: (result.artifacts || []).map(a => a.sha256).filter(Boolean).slice(0, 32) } });
      return result;
    } catch (error) {
      this.audit.append({ actor: actorLabel(actor), action: 'delegate.run', tool: 'local.delegate', grantId: String(body.grantId || ''), argsHash, result: auditResult(error) });
      throw asLocalExecError(error);
    }
  }

  fsList(body = {}, actor = {}) {
    return this.audited(actor, 'fs.list', body, () => {
      const grant = this.grants.require(body.grantId, 'read');
      const target = this.grants.resolveInside(grant, body.path || '.', 'path');
      const stat = fs.statSync(target, { throwIfNoEntry: false });
      if (!stat) throw new LocalExecError('PATH_NOT_FOUND', `路径不存在：${body.path || '.'}`, 404);
      if (!stat.isDirectory()) throw new LocalExecError('NOT_A_DIRECTORY', `不是文件夹：${body.path || '.'}`, 400);
      const entries = [];
      let truncated = false;
      for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
        if (entries.length >= MAX_LIST_ENTRIES) { truncated = true; break; }
        const type = entry.isSymbolicLink() ? 'symlink' : entry.isDirectory() ? 'dir' : entry.isFile() ? 'file' : 'other';
        let size;
        if (type === 'file') {
          try { size = fs.lstatSync(path.join(target, entry.name)).size; } catch { size = undefined; }
        }
        entries.push({ name: entry.name, type, ...(size !== undefined ? { size } : {}) });
      }
      entries.sort((a, b) => (a.type === 'dir' ? 0 : 1) - (b.type === 'dir' ? 0 : 1) || a.name.localeCompare(b.name));
      return { ok: true, grantId: grant.id, path: relativeTo(grant.path, target), entries, truncated };
    });
  }

  fsRead(body = {}, actor = {}) {
    return this.audited(actor, 'fs.read', body, () => {
      const grant = this.grants.require(body.grantId, 'read');
      const target = this.grants.resolveInside(grant, body.path, 'path');
      const stat = fs.statSync(target, { throwIfNoEntry: false });
      if (!stat) throw new LocalExecError('PATH_NOT_FOUND', `文件不存在：${body.path}`, 404);
      if (!stat.isFile()) throw new LocalExecError('NOT_A_FILE', `不是普通文件：${body.path}`, 400);
      const limit = Math.max(1, Math.min(MAX_READ_BYTES, Number(body.maxBytes) || DEFAULT_READ_BYTES));
      const fd = fs.openSync(target, 'r');
      let buffer;
      try {
        buffer = Buffer.alloc(Math.min(limit, stat.size));
        fs.readSync(fd, buffer, 0, buffer.length, 0);
      } finally {
        fs.closeSync(fd);
      }
      const binary = buffer.subarray(0, 8192).includes(0);
      const encoding = binary || body.encoding === 'base64' ? 'base64' : 'utf8';
      return {
        ok: true,
        grantId: grant.id,
        path: relativeTo(grant.path, target),
        encoding,
        content: buffer.toString(encoding),
        bytes: stat.size,
        truncated: stat.size > buffer.length,
        sha256: sha256(buffer),
      };
    }, result => ({ ok: true, bytes: result.bytes, sha256: result.sha256 }));
  }

  fsWrite(body = {}, actor = {}) {
    const argsHash = safeArgsHash('local.fs.write', body);
    let tokenId;
    let grantId = String(body.grantId || '');
    try {
      assertLocalCaller(actor);
      const grant = this.grants.require(body.grantId, 'write');
      grantId = grant.id;
      const target = this.grants.resolveInside(grant, body.path, 'path');
      if (target === grant.path) throw new LocalExecError('NOT_A_FILE', '必须写入授权文件夹里的某个文件。', 400);
      const encoding = body.encoding === 'base64' ? 'base64' : 'utf8';
      const data = Buffer.from(String(body.content ?? ''), encoding);
      if (data.length > MAX_WRITE_BYTES) throw new LocalExecError('WRITE_TOO_LARGE', `单次写入上限 ${MAX_WRITE_BYTES} 字节。`, 413);
      const existing = fs.lstatSync(target, { throwIfNoEntry: false });
      if (existing && !existing.isFile()) throw new LocalExecError('NOT_A_FILE', `目标不是普通文件：${body.path}`, 400);
      if (existing && body.overwrite !== true) throw new LocalExecError('FILE_EXISTS', `文件已存在：${body.path}（覆盖需 overwrite=true，并由用户批准）。`, 409);
      const approval = this.approvals.consume({ token: body.approvalToken, tool: 'local.fs.write', args: body, grantId: grant.id });
      tokenId = approval.tokenId;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      // 父目录在 mkdir 之后再确认一次没有经链接逃逸。
      this.grants.resolveInside(grant, relativeTo(grant.path, target), 'path');
      const tmp = path.join(path.dirname(target), `.iris-write-${crypto.randomBytes(6).toString('hex')}.tmp`);
      fs.writeFileSync(tmp, data, { flag: 'wx' });
      fs.renameSync(tmp, target);
      const result = { ok: true, grantId: grant.id, path: relativeTo(grant.path, target), bytes: data.length, sha256: sha256(data), overwritten: Boolean(existing) };
      this.audit.append({ actor: actorLabel(actor), action: 'fs.write', tool: 'local.fs.write', grantId, argsHash, tokenId, result: { ok: true, bytes: result.bytes, sha256: result.sha256, overwritten: result.overwritten } });
      return result;
    } catch (error) {
      this.audit.append({ actor: actorLabel(actor), action: 'fs.write', tool: 'local.fs.write', grantId, argsHash, ...(tokenId ? { tokenId } : {}), result: auditResult(error) });
      throw asLocalExecError(error);
    }
  }

  audited(actor, action, body, fn, summarize = result => ({ ok: true, ...(Array.isArray(result.entries) ? { entries: result.entries.length } : {}) })) {
    const argsHash = sha256(stableStringify({ path: String(body.path ?? '.') }));
    try {
      assertLocalCaller(actor);
      const result = fn();
      this.audit.append({ actor: actorLabel(actor), action, grantId: result.grantId, argsHash, result: summarize(result) });
      return result;
    } catch (error) {
      this.audit.append({ actor: actorLabel(actor), action, grantId: String(body.grantId || ''), argsHash, result: auditResult(error) });
      throw asLocalExecError(error);
    }
  }

  // ── 急停 ──
  stopAll(actor = {}, reason = '') {
    const killed = this.processTracker.killAll();
    const grantsRevoked = this.grants.revokeAll();
    const approvalsRevoked = this.approvals.revokeAll();
    let leasesRevoked = 0;
    try {
      leasesRevoked = Number(this.onStopAll?.()) || 0;
    } catch { /* 租约撤销失败不影响急停其余部分 */ }
    this.stoppedAt = this.now();
    const summary = { ok: true, killedProcesses: killed, grantsRevoked, approvalsRevoked, leasesRevoked, stoppedAt: new Date(this.stoppedAt).toISOString() };
    this.audit.append({ actor: actorLabel(actor), action: 'stop_all', result: { ...summary, reason: String(reason || '').slice(0, 200) } });
    return summary;
  }

  /**
   * 处理 /local-access/* 路由。返回 true 表示已响应。
   * ctx: { readBody, json, channel: 'launcher'|'browser', origin, loopbackOrigin, clientId }
   */
  async handleHttp(request, response, url, ctx) {
    if (!url.pathname.startsWith('/local-access/')) return false;
    const { readBody, json } = ctx;
    const actor = { channel: ctx.channel, origin: ctx.origin, loopbackOrigin: ctx.loopbackOrigin, appOrigin: ctx.appOrigin, clientId: ctx.clientId, launcherSecret: ctx.launcherSecret };
    const route = `${request.method} ${url.pathname}`;
    try {
      switch (route) {
        case 'GET /local-access/status':
          json(response, 200, { ok: true, ...this.status() });
          return true;
        case 'GET /local-access/runtime':
          assertLocalCaller(actor);
          json(response, 200, { ok: true, ...this.runtimeStatus({ auditLimit: url.searchParams.get('audit') }) });
          return true;
        case 'GET /local-access/audit':
          assertLocalCaller(actor);
          json(response, 200, { ok: true, entries: this.audit.tail(url.searchParams.get('limit')) });
          return true;
        case 'POST /local-access/grants/issue':
          json(response, 200, { ok: true, grant: this.issueGrant(await readBody(request), actor) });
          return true;
        case 'POST /local-access/grants/revoke': {
          const body = await readBody(request);
          json(response, 200, { ok: true, revoked: this.revokeGrant(body.grantId, actor) });
          return true;
        }
        case 'POST /local-access/approvals/issue':
          json(response, 200, { ok: true, ...this.issueApproval(await readBody(request), actor) });
          return true;
        case 'POST /local-access/fs/list':
          json(response, 200, this.fsList(await readBody(request), actor));
          return true;
        case 'POST /local-access/fs/read':
          json(response, 200, this.fsRead(await readBody(request), actor));
          return true;
        case 'POST /local-access/fs/write':
          json(response, 200, this.fsWrite(await readBody(request), actor));
          return true;
        case 'POST /local-access/stop-all': {
          const body = await readBody(request).catch(() => ({}));
          json(response, 200, this.stopAll(actor, body?.reason));
          return true;
        }
        default:
          json(response, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'unknown local-access route' } });
          return true;
      }
    } catch (error) {
      const view = errorView(error);
      json(response, view.status, { ok: false, error: view.body });
      return true;
    }
  }
}

function safeArgsHash(tool, body) {
  try { return localActionArgsHash(tool, body); } catch { return undefined; }
}

function relativeTo(root, target) {
  const rel = path.relative(root, target).replace(/\\/g, '/');
  return rel || '.';
}

export { FolderGrantError, ApprovalTokenError };
