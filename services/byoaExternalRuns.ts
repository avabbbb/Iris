// 外部 Agent（Codex / Claude Code）在这次会话里由 Iris 派出去的运行（2026-12-14，BYOA 路线 C 第 ③ 步）。
// 只在内存里：给 LOGO 菜单「奶家人」名单显示「外部」成员用，不落盘、不是第二套会话库（AGENTS.md §1.2）。
import {
  delegateExternalAgentViaBridge,
  type ByoaSharedTurn,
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

/**
 * 让 Codex 接着做本机一条已有会话（用户在侧栏点了「确认派给 Codex」= 显式批准）。
 * 在会话自己的工作目录里跑（Bridge 端校验目录存在），产物照常进 Agent 资产。
 */
export async function resumeCodexThreadFromIris(
  input: { threadId: string; cwd: string; prompt: string; projectId?: string },
  delegate: typeof delegateExternalAgentViaBridge = delegateExternalAgentViaBridge,
): Promise<{ ok: boolean; summary?: string; artifacts: PartitionedAssetRecord[]; sharedTurn?: ByoaSharedTurn; mayHaveSpent?: boolean; usage?: ByoaRunUsage; rateLimits?: ByoaRateLimits; error?: { code?: string; message?: string } }> {
  seq += 1;
  const id = `byoa-run-${Date.now().toString(36)}-${seq}`;
  byoaExternalRunsStore.start({ id, agent: 'codex', prompt: input.prompt, projectId: input.projectId, threadId: input.threadId });
  const res = await delegate({
    agent: 'codex',
    prompt: input.prompt,
    authorizedDir: input.cwd,
    projectId: input.projectId,
    approved: true,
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
