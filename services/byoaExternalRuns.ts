// 外部 Agent（Codex / Claude Code）在这次会话里由 Iris 派出去的运行（2026-12-14，BYOA 路线 C 第 ③ 步）。
// 只在内存里：给 LOGO 菜单「奶家人」名单显示「外部」成员用，不落盘、不是第二套会话库（AGENTS.md §1.2）。
import {
  delegateExternalAgentViaBridge,
  fetchLocalAccessStatus,
  issueLocalApprovalToken,
  type ByoaSharedTurn,
  type LocalFolderGrant,
} from './localExecBridgeClient';
import type { PartitionedAssetRecord } from './agentAssetLineage';
import type { ByoaRateLimits, ByoaRunUsage } from './byoaUsage';

export type ByoaExternalAgent = 'codex' | 'claude';
export type ByoaExternalRunState = 'working' | 'done' | 'error';

export interface ByoaExternalRun {
  id: string;
  agent: ByoaExternalAgent;
  state: ByoaExternalRunState;
  prompt: string;
  projectId?: string;
  /** Codex 会话 id（接着做的那条或新开的）。 */
  threadId?: string;
  summary?: string;
  startedAt: number;
  /**
   * 运行失败 / 超时，但外部 Agent 已经跑过，可能已消耗用户额度（Bridge 回的 mayHaveSpent）。
   * 界面标「可能已消耗额度」；Iris 不自动重试，重来要用户再确认。只在内存里，随运行记录一起（不落盘）。
   */
  mayHaveSpent?: boolean;
  /** 本次实际用量（Bridge 回的；source 'unknown' = 读不到）。同样只在内存；跨刷新的记录在 Token 用量账本里。 */
  usage?: ByoaRunUsage;
  /** Codex 额度百分比（运行前 / 后）。 */
  rateLimits?: ByoaRateLimits;
  finishedAt?: number;
}

const MAX_RUNS = 6;
let runs: ByoaExternalRun[] = [];
const listeners = new Set<() => void>();
const emit = () => { for (const fn of listeners) fn(); };

export const byoaExternalRunsStore = {
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  getSnapshot(): ByoaExternalRun[] { return runs; },
  start(run: Omit<ByoaExternalRun, 'state' | 'startedAt'> & { startedAt?: number }): void {
    const next: ByoaExternalRun = { ...run, state: 'working', startedAt: run.startedAt ?? Date.now() };
    // 新的在前；超过上限丢最早一条已结束的，正在做的不丢。
    const all = [next, ...runs.filter(item => item.id !== run.id)];
    while (all.length > MAX_RUNS) {
      const dropAt = all.map(item => item.state !== 'working').lastIndexOf(true);
      if (dropAt < 0) break;
      all.splice(dropAt, 1);
    }
    runs = all;
    emit();
  },
  finish(id: string, patch: { ok: boolean; summary?: string; threadId?: string; mayHaveSpent?: boolean; usage?: ByoaRunUsage; rateLimits?: ByoaRateLimits }): void {
    let changed = false;
    runs = runs.map(item => {
      if (item.id !== id) return item;
      changed = true;
      return {
        ...item,
        state: patch.ok ? 'done' : 'error',
        finishedAt: Date.now(),
        ...(patch.summary ? { summary: patch.summary } : {}),
        ...(patch.threadId ? { threadId: patch.threadId } : {}),
        ...(!patch.ok && patch.mayHaveSpent ? { mayHaveSpent: true } : {}),
        ...(patch.usage ? { usage: patch.usage } : {}),
        ...(patch.rateLimits ? { rateLimits: patch.rateLimits } : {}),
      };
    });
    if (changed) emit();
  },
  /** 测试用。 */
  reset(): void { runs = []; emit(); },
};

/** 这条 Codex 会话最近一次由 Iris 派出、已结束的运行是否「失败但可能已消耗额度」（列表新的在前）。 */
export function byoaThreadMayHaveSpent(list: readonly ByoaExternalRun[], threadId: string): boolean {
  const latest = list.find(run => run.threadId === threadId && run.state !== 'working');
  return Boolean(latest && latest.state === 'error' && latest.mayHaveSpent);
}

/** 这条会话最近一次已结束的运行（列表新的在前）。 */
export function byoaThreadLastRun(list: readonly ByoaExternalRun[], threadId: string): ByoaExternalRun | undefined {
  return list.find(run => run.threadId === threadId && run.state !== 'working');
}

/** 最近一次带额度读数的已结束运行（底部额度小签用）。 */
export function byoaLatestRateLimitRun(list: readonly ByoaExternalRun[]): ByoaExternalRun | undefined {
  return list.find(run => run.state !== 'working' && (run.rateLimits?.after?.primary || run.rateLimits?.before?.primary));
}

let seq = 0;

/** 规范化目录路径用于比较（统一分隔符、去尾斜杠；Windows 盘符不分大小写）。 */
function normDir(dir: string): string {
  const unified = dir.replace(/\\/g, '/').replace(/\/+$/, '');
  return /^[A-Za-z]:\//.test(unified) ? unified.toLowerCase() : unified;
}

/** 会话目录对应的有效文件夹授权：路径完全一致，且含写入 + 执行（本地访问 P0：Runtime 只认 grantId，不认网页给的路径）。 */
export function findGrantForDir(grants: readonly LocalFolderGrant[], cwd: string): LocalFolderGrant | undefined {
  const want = normDir(cwd);
  return grants.find(grant => normDir(grant.path) === want && grant.modes.includes('write') && grant.modes.includes('exec'));
}

export interface ResumeCodexDeps {
  fetchStatus: typeof fetchLocalAccessStatus;
  issueApproval: typeof issueLocalApprovalToken;
}

const defaultResumeDeps: ResumeCodexDeps = { fetchStatus: fetchLocalAccessStatus, issueApproval: issueLocalApprovalToken };

/**
 * 让 Codex 接着做本机一条已有会话（用户在侧栏点了「确认派给 Codex」）。
 * 本地访问 P0：会话目录必须已有文件夹授权（写入 + 执行），再由 Runtime 签一次性批准凭证
 * （桌面版先弹系统原生确认框；批准绑定 agent + 任务 + 会话 id + grantId），Bridge 只认 grantId + 凭证。
 * 产物照常进 Agent 资产。
 */
export async function resumeCodexThreadFromIris(
  input: { threadId: string; cwd: string; prompt: string; projectId?: string },
  delegate: typeof delegateExternalAgentViaBridge = delegateExternalAgentViaBridge,
  deps: ResumeCodexDeps = defaultResumeDeps,
): Promise<{ ok: boolean; summary?: string; artifacts: PartitionedAssetRecord[]; sharedTurn?: ByoaSharedTurn; mayHaveSpent?: boolean; usage?: ByoaRunUsage; rateLimits?: ByoaRateLimits; error?: { code?: string; message?: string } }> {
  seq += 1;
  const id = `byoa-run-${Date.now().toString(36)}-${seq}`;
  byoaExternalRunsStore.start({ id, agent: 'codex', prompt: input.prompt, projectId: input.projectId, threadId: input.threadId });
  const stop = (error: { code?: string; message?: string }) => {
    byoaExternalRunsStore.finish(id, { ok: false, summary: error.message, threadId: input.threadId });
    return { ok: false, artifacts: [] as PartitionedAssetRecord[], error };
  };
  const status = await deps.fetchStatus();
  if (status.ok === false) return stop({ code: status.error.code || 'LOCAL_ACCESS_UNAVAILABLE', message: status.error.message || '本机 Runtime 不支持本地访问。' });
  const grant = findGrantForDir(status.grants || [], input.cwd);
  if (!grant) {
    return stop({ code: 'LOCAL_GRANT_REQUIRED', message: `接着做这条会话前，请先在桌面版授权文件夹「${input.cwd}」（写入 + 执行）。没有调用模型。` });
  }
  const args = { agent: 'codex', prompt: input.prompt, resumeThreadId: input.threadId };
  const issued = await deps.issueApproval({ tool: 'local.delegate', args, grantId: grant.id });
  if (issued.ok === false) return stop({ code: issued.error.code || 'APPROVAL_ISSUE_FAILED', message: issued.error.message || '没有拿到批准，没有调用模型。' });
  const res = await delegate({
    agent: 'codex',
    prompt: input.prompt,
    grantId: grant.id,
    approvalToken: issued.token,
    projectId: input.projectId,
    resumeThreadId: input.threadId,
  });
  byoaExternalRunsStore.finish(id, {
    ok: res.ok,
    summary: res.ok ? res.summary : res.error?.message,
    threadId: res.threadId,
    mayHaveSpent: res.mayHaveSpent === true,
    usage: res.usage,
    rateLimits: res.rateLimits,
  });
  // 失败就原样交回给用户；不论是否可能已花费，这里都不自动重试。
  return res;
}
