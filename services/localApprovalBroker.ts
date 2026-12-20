/**
 * 本地动作的批准中转（本地访问 P0，2026-12-20）。
 *
 * 用户在 AgentConfirmCard 上点「允许」时，卡片调用 issueForConfirm(request)：
 * 立即向本机 Runtime 申请一次性批准凭证（绑定 工具 + 参数 + grantId，60 秒，单次），把这次申请挂在这里。
 * 工具执行时 take() 取走对应凭证随请求发给 Runtime。没有经过确认卡的调用拿不到凭证，Runtime 会拒绝。
 * 模型的参数里永远没有批准字段。
 */
import type { AgentConfirmRequest } from './agentSpendMandate';
import { issueLocalApprovalToken, type LocalApprovalTool } from './localExecBridgeClient';

/** 需要批准凭证的本地工具 → Runtime 动作名。 */
export const LOCAL_APPROVAL_TOOL_BY_NAME: Readonly<Record<string, LocalApprovalTool>> = Object.freeze({
  iris_local_write: 'local.fs.write',
  iris_local_exec: 'local.exec',
  iris_local_delegate: 'local.delegate',
});

type Issued = { ok: true; token: string } | { ok: false; code: string; message: string };
type Issuer = (request: { tool: LocalApprovalTool; args: Record<string, unknown>; grantId: string }) => Promise<
  { ok: true; token: string } | { ok: false; error: { code?: string; message?: string } }
>;

function stable(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).filter(key => record[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${stable(record[key])}`).join(',')}}`;
}

export function localApprovalKey(toolName: string, args: Readonly<Record<string, unknown>> | undefined): string {
  return `${toolName}\u0000${stable(args ?? {})}`;
}

/** 这张确认卡是不是本地动作的确认（需要在「允许」时申请凭证）。 */
export function localApprovalTarget(request: AgentConfirmRequest | undefined): { toolName: string; tool: LocalApprovalTool; args: Record<string, unknown>; grantId: string } | null {
  const toolName = String(request?.tool || request?.command || '');
  const tool = LOCAL_APPROVAL_TOOL_BY_NAME[toolName];
  if (!tool) return null;
  const args = { ...((request?.args ?? {}) as Record<string, unknown>) };
  const grantId = typeof args.grantId === 'string' ? args.grantId : '';
  return { toolName, tool, args, grantId };
}

const TTL_MS = 60_000;

export class LocalApprovalBroker {
  private pending = new Map<string, { promise: Promise<Issued>; at: number }>();

  constructor(private readonly issuer: Issuer = request => issueLocalApprovalToken(request), private readonly now: () => number = () => Date.now()) {}

  /** 用户点「允许」：开始申请凭证。非本地动作的确认直接忽略。 */
  issueForConfirm(request: AgentConfirmRequest | undefined): Promise<Issued> | null {
    const target = localApprovalTarget(request);
    if (!target) return null;
    this.prune();
    const promise: Promise<Issued> = target.grantId
      ? this.issuer({ tool: target.tool, args: target.args, grantId: target.grantId }).then(
        result => (result.ok === false
          ? { ok: false as const, code: result.error.code || 'APPROVAL_ISSUE_FAILED', message: result.error.message || '批准凭证签发失败。' }
          : { ok: true as const, token: result.token }),
        error => ({ ok: false as const, code: 'APPROVAL_ISSUE_FAILED', message: error instanceof Error ? error.message : String(error) }),
      )
      : Promise.resolve({ ok: false as const, code: 'GRANT_REQUIRED', message: '本地操作缺少 grantId。' });
    this.pending.set(localApprovalKey(target.toolName, target.args), { promise, at: this.now() });
    return promise;
  }

  /** 工具执行时取走凭证（只能取一次）。没有经过确认卡就没有凭证。 */
  async take(toolName: string, args: Readonly<Record<string, unknown>>): Promise<string> {
    const key = localApprovalKey(toolName, args);
    const entry = this.pending.get(key);
    this.pending.delete(key);
    if (!entry || this.now() - entry.at > TTL_MS) {
      throw new Error('这次本地操作没有经过确认卡批准（缺少 Runtime 签发的批准凭证），已拒绝。');
    }
    const issued = await entry.promise;
    if (issued.ok === false) throw new Error(`${issued.message}（${issued.code}）`);
    return issued.token;
  }

  clear(): void {
    this.pending.clear();
  }

  private prune(): void {
    const now = this.now();
    for (const [key, entry] of this.pending) {
      if (now - entry.at > TTL_MS) this.pending.delete(key);
    }
  }
}

export const localApprovalBroker = new LocalApprovalBroker();
