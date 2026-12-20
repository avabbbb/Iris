/**
 * 本地操作审计日志（`agent/local-audit-log.js`）。
 *
 * append-only JSONL：每个本地动作（授权签发 / 撤销、批准签发、exec、委派、读写列目录、急停）一行。
 * 每行带 `prev`（上一行的 SHA-256），形成哈希链：中间被改或删会在 verify() 里断链。
 * 记录参数哈希而不是参数原文，不写文件内容、不写密钥。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

export class LocalAuditLog {
  constructor({ dir = null, now = () => new Date() } = {}) {
    this.dir = dir;
    this.now = now;
    this.memory = [];
    this.lastHash = null;
    this.seq = 0;
    this.restoreTail();
  }

  fileFor(date) {
    return this.dir ? path.join(this.dir, `local-actions-${date.toISOString().slice(0, 10)}.jsonl`) : null;
  }

  restoreTail() {
    const file = this.fileFor(this.now());
    if (!file) return;
    try {
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      const last = lines[lines.length - 1];
      if (last) {
        this.lastHash = sha256(last);
        this.seq = Number(JSON.parse(last).seq) || lines.length;
      }
    } catch { /* 当天第一条 */ }
  }

  /**
   * 追加一条。字段：actor（谁）、action（做什么）、tool、grantId、argsHash、tokenId、result。
   */
  append(entry = {}) {
    const at = this.now();
    this.seq += 1;
    const record = {
      ts: at.toISOString(),
      seq: this.seq,
      actor: entry.actor || 'unknown',
      action: String(entry.action || 'unknown'),
      ...(entry.tool ? { tool: entry.tool } : {}),
      ...(entry.grantId ? { grantId: entry.grantId } : {}),
      ...(entry.argsHash ? { argsHash: entry.argsHash } : {}),
      ...(entry.tokenId ? { tokenId: entry.tokenId } : {}),
      result: entry.result || { ok: true },
      prev: this.lastHash,
    };
    const line = JSON.stringify(record);
    this.lastHash = sha256(line);
    this.memory.push(record);
    if (this.memory.length > 500) this.memory.splice(0, this.memory.length - 500);
    const file = this.fileFor(at);
    if (file) {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        // 'a' 打开：只追加，不重写历史。
        fs.appendFileSync(file, `${line}\n`, { encoding: 'utf8', mode: 0o600, flag: 'a' });
      } catch {
        // 写盘失败不吞掉动作结果，但在内存里保留。
      }
    }
    return record;
  }

  tail(limit = 100) {
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    return this.memory.slice(-n);
  }

  /** 校验某一天日志文件的哈希链；返回 { ok, lines, brokenAt? }。 */
  static verifyFile(file) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    let prev = null;
    for (let i = 0; i < lines.length; i += 1) {
      let record;
      try { record = JSON.parse(lines[i]); } catch { return { ok: false, lines: lines.length, brokenAt: i }; }
      if (i > 0 && record.prev !== prev) return { ok: false, lines: lines.length, brokenAt: i };
      prev = sha256(lines[i]);
    }
    return { ok: true, lines: lines.length };
  }
}
