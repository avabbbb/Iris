// 测试用（合并 origin/main，2026-12-20）：上游测试按旧接口给 { authorizedDir, approved }；
// 本地访问 P0 后 Bridge 只认文件夹授权（grantId）+ Runtime 签发的一次性批准凭证。
// 这里把旧形状换成新形状：为 authorizedDir 签一个 读/写/执行 授权；approved: true 时再签一张绑定参数的批准凭证。
import { delegateToExternalAgent } from '../../agent/external-agent-bridge.js';
import { FolderGrantStore } from '../../agent/folder-grants.js';
import { ApprovalTokenStore } from '../../agent/approval-tokens.js';

export async function grantedDelegate(input: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const { authorizedDir, approved, ...rest } = input;
  const grants = new FolderGrantStore();
  const approvals = new ApprovalTokenStore();
  const grant = grants.issue({ path: String(authorizedDir), modes: ['read', 'write', 'exec'] });
  const body: Record<string, unknown> = { ...rest, grantId: grant.id };
  if (approved === true) body.approvalToken = approvals.issue({ tool: 'local.delegate', args: body, grantId: grant.id }).token;
  return delegateToExternalAgent(body, { ...options, grants, approvals });
}
