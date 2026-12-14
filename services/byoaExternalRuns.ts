// 外部 Agent（Codex / Claude Code）在这次会话里由 Iris 派出去的运行（2026-12-14，BYOA 路线 C 第 ③ 步）。
// 只在内存里：给 LOGO 菜单「奶家人」名单显示「外部」成员用，不落盘、不是第二套会话库（AGENTS.md §1.2）。
import {
  delegateExternalAgentViaBridge,
  type ByoaSharedTurn,
} from './localExecBridgeClient';
import type { PartitionedAssetRecord } from './agentAssetLineage';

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
  finish(id: string, patch: { ok: boolean; summary?: string; threadId?: string }): void {
    let changed = false;
    runs = runs.map(item => {
      if (item.id !== id) return item;
      changed = true;
      return { ...item, state: patch.ok ? 'done' : 'error', ...(patch.summary ? { summary: patch.summary } : {}), ...(patch.threadId ? { threadId: patch.threadId } : {}) };
    });
    if (changed) emit();
  },
  /** 测试用。 */
  reset(): void { runs = []; emit(); },
};

let seq = 0;

/**
 * 让 Codex 接着做本机一条已有会话（用户在侧栏点了「确认派给 Codex」= 显式批准）。
 * 在会话自己的工作目录里跑（Bridge 端校验目录存在），产物照常进 Agent 资产。
 */
export async function resumeCodexThreadFromIris(
  input: { threadId: string; cwd: string; prompt: string; projectId?: string },
  delegate: typeof delegateExternalAgentViaBridge = delegateExternalAgentViaBridge,
): Promise<{ ok: boolean; summary?: string; artifacts: PartitionedAssetRecord[]; sharedTurn?: ByoaSharedTurn; error?: { code?: string; message?: string } }> {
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
  });
  return res;
}
