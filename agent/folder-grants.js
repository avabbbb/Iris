/**
 * 文件夹授权注册表（`agent/folder-grants.js`）。
 *
 * 本地访问 P0：Agent 只能碰用户在系统对话框里亲手选过的文件夹。
 * - 授权只能由本机启动器（Tauri 系统对话框 / 本机 CLI）签发，浏览器请求体里的裸路径一律不认；
 * - 授权记录 { id, path(realpath), modes[read|write|exec], expiresAt }，持久化到 Agent 目录；
 * - 所有路径都在这里解析：拒绝 `..`、绝对路径越界、符号链接逃逸、空字符；
 * - 授权目录本身被换成符号链接或移走时，授权失效（GRANT_PATH_CHANGED）。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const GRANT_MODES = Object.freeze(['read', 'write', 'exec']);
export const DEFAULT_GRANT_TTL_MS = 8 * 60 * 60 * 1000;
export const MAX_GRANT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_GRANT_TTL_MS = 60 * 1000;
const MAX_GRANTS = 64;

export class FolderGrantError extends Error {
  constructor(code, message, status = 403, details = undefined) {
    super(message);
    this.name = 'FolderGrantError';
    this.code = code;
    this.status = status;
    this.details = details;
  }

  toJSON() {
    return { code: this.code, message: this.message, ...(this.details ? { details: this.details } : {}) };
  }
}

const isInside = (root, target) => {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

function normalizeModes(modes) {
  const list = Array.isArray(modes) ? modes : typeof modes === 'string' ? modes.split(/[,\s]+/) : ['read'];
  const out = [];
  for (const raw of list) {
    const mode = String(raw || '').trim().toLowerCase();
    if (!mode) continue;
    if (!GRANT_MODES.includes(mode)) throw new FolderGrantError('GRANT_MODE_INVALID', `未知授权模式：${mode}（只支持 read / write / exec）。`, 400);
    if (!out.includes(mode)) out.push(mode);
  }
  if (!out.length) out.push('read');
  // 写 / 执行都隐含读；执行（node / python 本身能写文件）诚实地隐含写。
  if (!out.includes('read')) out.unshift('read');
  if (out.includes('exec') && !out.includes('write')) out.push('write');
  return GRANT_MODES.filter(mode => out.includes(mode));
}

/** 公开视图：给浏览器看的授权（不含内部字段）。 */
export function publicGrant(grant) {
  if (!grant) return null;
  return {
    id: grant.id,
    path: grant.path,
    name: path.basename(grant.path) || grant.path,
    modes: [...grant.modes],
    createdAt: new Date(grant.createdAt).toISOString(),
    expiresAt: new Date(grant.expiresAt).toISOString(),
    issuedBy: grant.issuedBy,
  };
}

export class FolderGrantStore {
  constructor({ storePath = null, now = () => Date.now() } = {}) {
    this.storePath = storePath;
    this.now = now;
    this.grants = new Map();
    this.load();
  }

  load() {
    if (!this.storePath) return;
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(this.storePath, 'utf8'));
    } catch {
      return;
    }
    const items = Array.isArray(parsed?.grants) ? parsed.grants : [];
    for (const item of items) {
      if (!item || typeof item.id !== 'string' || typeof item.path !== 'string') continue;
      if (!Number.isFinite(item.expiresAt) || item.expiresAt <= this.now()) continue;
      try {
        this.grants.set(item.id, {
          id: item.id,
          path: item.path,
          modes: normalizeModes(item.modes),
          createdAt: Number(item.createdAt) || this.now(),
          expiresAt: Number(item.expiresAt),
          issuedBy: String(item.issuedBy || 'launcher'),
        });
      } catch { /* 跳过损坏记录 */ }
    }
  }

  persist() {
    if (!this.storePath) return;
    try {
      fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
      const tmp = `${this.storePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ schemaVersion: 'iris.folder-grants/1', grants: [...this.grants.values()] }, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.storePath);
    } catch {
      // 写盘失败：授权只在本进程内有效，不阻断。
    }
  }

  expire() {
    const now = this.now();
    let changed = false;
    for (const [id, grant] of this.grants) {
      if (grant.expiresAt <= now) {
        this.grants.delete(id);
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  /**
   * 签发授权。调用方必须是本机启动器（由 HTTP 层判定）；这里只校验目录本身。
   * @param {{ path?: string, modes?: string[] | string, ttlMs?: number, issuedBy?: string }} [options]
   */
  issue({ path: rawPath, modes, ttlMs, issuedBy = 'launcher' } = {}) {
    const input = String(rawPath || '').trim();
    if (!input || input.includes('\0')) throw new FolderGrantError('GRANT_PATH_INVALID', '必须提供系统对话框选中的文件夹路径。', 400);
    if (!path.isAbsolute(input)) throw new FolderGrantError('GRANT_PATH_INVALID', '授权路径必须是绝对路径。', 400);
    let real;
    try {
      real = fs.realpathSync(input);
    } catch {
      throw new FolderGrantError('GRANT_PATH_INVALID', '授权的文件夹不存在或不可访问。', 400);
    }
    if (!fs.statSync(real).isDirectory()) throw new FolderGrantError('GRANT_PATH_INVALID', '授权目标必须是文件夹。', 400);
    if (path.parse(real).root === real) throw new FolderGrantError('GRANT_PATH_TOO_BROAD', '不能授权整个磁盘根目录。', 400);
    const ttl = Math.max(MIN_GRANT_TTL_MS, Math.min(MAX_GRANT_TTL_MS, Number(ttlMs) || DEFAULT_GRANT_TTL_MS));
    this.expire();
    if (this.grants.size >= MAX_GRANTS) {
      // 淘汰最早过期的一条，避免无界增长。
      const oldest = [...this.grants.values()].sort((a, b) => a.expiresAt - b.expiresAt)[0];
      if (oldest) this.grants.delete(oldest.id);
    }
    const now = this.now();
    const grant = {
      id: `grant_${crypto.randomBytes(12).toString('hex')}`,
      path: real,
      modes: normalizeModes(modes),
      createdAt: now,
      expiresAt: now + ttl,
      issuedBy: String(issuedBy).slice(0, 40),
    };
    this.grants.set(grant.id, grant);
    this.persist();
    return grant;
  }

  get(id) {
    const grant = this.grants.get(String(id || ''));
    if (!grant) return null;
    if (grant.expiresAt <= this.now()) {
      this.grants.delete(grant.id);
      this.persist();
      return null;
    }
    return grant;
  }

  list() {
    this.expire();
    return [...this.grants.values()];
  }

  /**
   * 取出一个有效授权并检查模式。授权目录被替换成符号链接 / 被移走时直接失效。
   */
  require(id, ...modes) {
    const grantId = String(id || '').trim();
    if (!grantId) throw new FolderGrantError('GRANT_REQUIRED', '本地操作必须带 grantId（先让用户在系统对话框里授权文件夹）。', 403);
    const known = this.grants.get(grantId);
    if (known && known.expiresAt <= this.now()) {
      this.grants.delete(grantId);
      this.persist();
      throw new FolderGrantError('GRANT_EXPIRED', '文件夹授权已过期，请重新授权。', 403);
    }
    const grant = this.get(grantId);
    if (!grant) throw new FolderGrantError('GRANT_NOT_FOUND', '文件夹授权不存在或已被撤销。', 403);
    for (const mode of modes) {
      if (!grant.modes.includes(mode)) {
        throw new FolderGrantError('GRANT_MODE_DENIED', `该文件夹授权不包含「${mode}」权限。`, 403, { grantId, modes: grant.modes });
      }
    }
    let real;
    try {
      real = fs.realpathSync(grant.path);
    } catch {
      real = null;
    }
    if (real !== grant.path) {
      this.revoke(grant.id);
      throw new FolderGrantError('GRANT_PATH_CHANGED', '授权的文件夹已被移动、删除或替换成链接，授权已作废。', 403);
    }
    return grant;
  }

  /**
   * 把相对授权根目录的路径解析成真实路径，拒绝任何越界（`..`、绝对路径、符号链接逃逸）。
   * 目标不存在时（写入新文件）逐级检查最近的已存在祖先。
   */
  resolveInside(grant, relPath = '.', label = 'path') {
    const raw = String(relPath ?? '.');
    if (raw.includes('\0')) throw new FolderGrantError('PATH_INVALID', `${label} 含非法空字符。`, 400);
    const root = grant.path;
    const lexical = path.resolve(root, raw || '.');
    if (!isInside(root, lexical)) {
      throw new FolderGrantError('PATH_OUTSIDE_AUTHORIZED_DIR', `${label} 超出授权目录边界（禁止路径越界）：${raw}`, 403);
    }
    // 找到最近的已存在祖先，取其 realpath，防止中间某一级是指向外部的符号链接。
    let probe = lexical;
    const tail = [];
    for (;;) {
      try {
        fs.lstatSync(probe);
        break;
      } catch {
        const parent = path.dirname(probe);
        if (parent === probe) break;
        tail.unshift(path.basename(probe));
        probe = parent;
      }
    }
    let realProbe;
    try {
      realProbe = fs.realpathSync(probe);
    } catch {
      // 悬空符号链接：realpath 失败，按越界处理。
      throw new FolderGrantError('PATH_OUTSIDE_AUTHORIZED_DIR', `${label} 指向无法解析的链接：${raw}`, 403);
    }
    if (!isInside(root, realProbe)) {
      throw new FolderGrantError('PATH_OUTSIDE_AUTHORIZED_DIR', `${label} 经符号链接逃逸出授权目录：${raw}`, 403);
    }
    return tail.length ? path.join(realProbe, ...tail) : realProbe;
  }

  revoke(id) {
    const removed = this.grants.delete(String(id || ''));
    if (removed) this.persist();
    return removed;
  }

  revokeAll() {
    const count = this.grants.size;
    this.grants.clear();
    this.persist();
    return count;
  }
}
