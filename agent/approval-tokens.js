/**
 * 服务端签发的一次性批准凭证（`agent/approval-tokens.js`）。
 *
 * 用户在 AgentConfirmCard 点「允许」时，由本机 Runtime 签发：
 *   token = base64url(payload) + "." + HMAC-SHA256(payload, 进程内随机密钥)
 *   payload = { jti, tool, argsHash, grantId, exp }
 * - 绑定 工具 + 参数哈希（服务端按规范化参数自己算）+ grantId；
 * - 60 秒有效、只能用一次；进程重启 / 急停后全部作废；
 * - 请求体里的 `approved: true` 不再有任何效力。
 */

import crypto from 'node:crypto';

export const APPROVAL_TOKEN_TTL_MS = 60_000;
export const LOCAL_ACTION_TOOLS = Object.freeze(['local.exec', 'local.delegate', 'local.fs.write']);
const MAX_OUTSTANDING = 256;

export class ApprovalTokenError extends Error {
  constructor(code, message, status = 403) {
    super(message);
    this.name = 'ApprovalTokenError';
    this.code = code;
    this.status = status;
  }

  toJSON() {
    return { code: this.code, message: this.message };
  }
}

/** 键排序的稳定 JSON（参数哈希与键顺序无关）。 */
export function stableStringify(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(item => stableStringify(item)).join(',')}]`;
  const keys = Object.keys(value).filter(key => value[key] !== undefined).sort();
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

/**
 * 每个本地动作参与批准绑定的参数（与执行时实际使用的字段一致）。
 * 不参与绑定的字段（projectId、label、上下文）不影响执行边界。
 */
export function canonicalLocalActionArgs(tool, args = {}) {
  const a = args && typeof args === 'object' ? args : {};
  switch (tool) {
    case 'local.exec':
      return {
        runtime: String(a.runtime || '').trim().toLowerCase(),
        args: Array.isArray(a.args) ? a.args.map(item => String(item)) : [],
        outputSubdir: a.outputSubdir ? String(a.outputSubdir) : null,
        timeoutMs: Number(a.timeoutMs) || null,
        // 联网是批准的一部分：同一条命令「联网」与「不联网」是两次不同的批准。
        allowNetwork: a.allowNetwork === true,
      };
    case 'local.delegate':
      return {
        agent: String(a.agent || '').trim().toLowerCase(),
        prompt: String(a.prompt || '').trim(),
        timeoutMs: Number(a.timeoutMs) || null,
        // 接着做已有 Codex 会话：批准绑定到这条会话（没有时不出现，旧凭证哈希不变）。
        ...(String(a.resumeThreadId || '').trim() ? { resumeThreadId: String(a.resumeThreadId).trim() } : {}),
      };
    case 'local.fs.write':
      return {
        path: String(a.path || ''),
        encoding: a.encoding === 'base64' ? 'base64' : 'utf8',
        overwrite: a.overwrite === true,
        contentHash: sha256(String(a.content ?? '')),
      };
    default:
      throw new ApprovalTokenError('APPROVAL_TOOL_UNKNOWN', `不能为未知本地动作签发批准：${tool}`, 400);
  }
}

export function localActionArgsHash(tool, args) {
  return sha256(stableStringify(canonicalLocalActionArgs(tool, args)));
}

const b64url = buffer => Buffer.from(buffer).toString('base64url');

export class ApprovalTokenStore {
  constructor({ now = () => Date.now(), ttlMs = APPROVAL_TOKEN_TTL_MS, secret = crypto.randomBytes(32) } = {}) {
    this.now = now;
    this.ttlMs = ttlMs;
    this.secret = secret;
    this.outstanding = new Map(); // jti -> { exp, tool, argsHash, grantId }
  }

  sign(payloadText) {
    return crypto.createHmac('sha256', this.secret).update(payloadText).digest('base64url');
  }

  prune() {
    const now = this.now();
    for (const [jti, entry] of this.outstanding) {
      if (entry.exp <= now) this.outstanding.delete(jti);
    }
  }

  /**
   * network: 签发方（本机启动器在原生确认框里单独确认过联网）声明本次批准包含联网。
   * nativeConfirmed / devOnly 只用于审计与回执，不影响校验。
   * @param {{ tool?: string, args?: Record<string, unknown>, grantId?: string, network?: boolean, nativeConfirmed?: boolean, devOnly?: boolean }} [options]
   */
  issue({ tool, args, grantId, network = false, nativeConfirmed = false, devOnly = false } = {}) {
    if (!LOCAL_ACTION_TOOLS.includes(tool)) throw new ApprovalTokenError('APPROVAL_TOOL_UNKNOWN', `不能为未知本地动作签发批准：${tool}`, 400);
    const grant = String(grantId || '').trim();
    if (!grant) throw new ApprovalTokenError('APPROVAL_GRANT_REQUIRED', '批准必须绑定一个文件夹授权（grantId）。', 400);
    this.prune();
    if (this.outstanding.size >= MAX_OUTSTANDING) throw new ApprovalTokenError('APPROVAL_RATE_LIMITED', '未使用的批准过多，请稍后再试。', 429);
    const argsHash = localActionArgsHash(tool, args);
    const jti = crypto.randomBytes(16).toString('hex');
    const exp = this.now() + this.ttlMs;
    const net = network === true;
    const payloadText = b64url(JSON.stringify({ jti, tool, argsHash, grantId: grant, exp, ...(net ? { net: true } : {}) }));
    this.outstanding.set(jti, { exp, tool, argsHash, grantId: grant, network: net });
    return {
      token: `${payloadText}.${this.sign(payloadText)}`,
      tokenId: jti,
      argsHash,
      expiresAt: new Date(exp).toISOString(),
      network: net,
      nativeConfirmed: nativeConfirmed === true,
      ...(devOnly ? { devOnly: true } : {}),
    };
  }

  /**
   * 校验并作废一次性凭证。任何不匹配都拒绝；凭证一经出示（无论成败）即作废，防止重放探测。
   */
  consume({ token, tool, args, grantId } = {}) {
    const raw = typeof token === 'string' ? token.trim() : '';
    if (!raw) throw new ApprovalTokenError('APPROVAL_TOKEN_REQUIRED', '本地操作需要用户在确认卡上点「允许」后签发的批准凭证；请求体自填的 approved 无效。');
    const [payloadText, signature, extra] = raw.split('.');
    if (!payloadText || !signature || extra !== undefined) throw new ApprovalTokenError('APPROVAL_TOKEN_INVALID', '批准凭证格式无效。');
    const expected = this.sign(payloadText);
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new ApprovalTokenError('APPROVAL_TOKEN_INVALID', '批准凭证签名无效（不是本机 Runtime 签发的）。');
    let payload;
    try {
      payload = JSON.parse(Buffer.from(payloadText, 'base64url').toString('utf8'));
    } catch {
      throw new ApprovalTokenError('APPROVAL_TOKEN_INVALID', '批准凭证内容无效。');
    }
    const entry = this.outstanding.get(payload?.jti);
    if (!entry) throw new ApprovalTokenError('APPROVAL_TOKEN_USED', '批准凭证已使用、已被撤销或已失效。');
    this.outstanding.delete(payload.jti);
    if (entry.exp <= this.now()) throw new ApprovalTokenError('APPROVAL_TOKEN_EXPIRED', '批准凭证已过期（60 秒），请重新确认。');
    if (entry.tool !== tool) throw new ApprovalTokenError('APPROVAL_TOKEN_MISMATCH', '批准凭证与本次操作的工具不一致。');
    if (entry.grantId !== String(grantId || '')) throw new ApprovalTokenError('APPROVAL_TOKEN_MISMATCH', '批准凭证与本次操作的文件夹授权不一致。');
    if (entry.argsHash !== localActionArgsHash(tool, args)) throw new ApprovalTokenError('APPROVAL_TOKEN_MISMATCH', '本次操作的参数与用户批准时不一致，已拒绝。');
    return { tokenId: payload.jti, argsHash: entry.argsHash, network: entry.network === true };
  }

  revokeAll() {
    const count = this.outstanding.size;
    this.outstanding.clear();
    return count;
  }

  get size() {
    this.prune();
    return this.outstanding.size;
  }
}
