/**
 * True Multi-Agent Coordinator (`services/agentCoordinator.ts`).
 *
 * Distinct from raw concurrency scaling:
 *   - Analyzes task dependency DAGs & computes dynamic parallelism based on task coupling,
 *     model quota, budget & quality risk (100 concurrency is ONLY the stress-test ceiling on
 *     `MultiAgentScheduler`; real workflows dynamically run 1–4 independent tasks at a time).
 *   - Autonomously delegates isolated sub-tasks to scoped sub-agents (passing ONLY relevant
 *     `contextNodeIds` + upstream `producedAssetIds`, never dumping the full canvas).
 *   - Shares ONE atomic spend budget across all sub-agents via `MultiAgentScheduler`.
 *   - Drives real-time Canvas Spatial Presence (`useAgentExecutionStore.setPresence`) from
 *     actual execution state transitions (`reading` -> `running_tool` -> `verifying` -> `done`).
 *   - Enforces Real Deliverable Self-QA & Autonomous Strategy-Switch Recovery: stopping tool
 *     calls != done; on recoverable failure or QA rejection, switches strategies automatically
 *     before escalating to the user.
 *   - Supports mid-flight Goal Amendment (`amendGoal`) and interruption Resume (`resumeGoal`).
 */

import { nanoid } from 'nanoid';
import { MultiAgentScheduler } from './canvasConcurrencyEngine';
import {
  useAgentExecutionStore,
  type DeliverableQaReport,
  type ExecutionTaskRecord,
  type ExecutionTier,
  type GoalRecord,
  type SpatialAgentPresence,
} from '../stores/useAgentExecutionStore';

export interface SubTaskRunContext {
  goalId: string;
  projectId: string;
  taskId: string;
  agentId: string;
  strategy: string;
  attempt: number;
  /** Strictly scoped context: ONLY target canvas nodes + upstream asset IDs (never full canvas dump). */
  contextNodeIds: readonly string[];
  upstreamAssetIds: readonly string[];
  upstreamOutputs: Readonly<Record<string, unknown>>;
  signal: AbortSignal;
  reportPresence: (state: SpatialAgentPresence['state'], summary: string, targetNodeIds?: string[]) => void;
}

export interface SubTaskExecutionOutput {
  ok: boolean;
  output?: unknown;
  producedAssetIds?: string[];
  mediaJobId?: string;
  actualCostUsd?: number;
  recoverable?: boolean;
  error?: string;
}

export interface SubTaskStrategy {
  name: string;
  tier: ExecutionTier;
  execute: (ctx: SubTaskRunContext) => Promise<SubTaskExecutionOutput>;
}

export interface CoordinatorSubTaskSpec {
  taskId: string;
  title: string;
  role?: string;
  agentColor?: string;
  dependsOn?: string[];
  contextNodeIds?: string[];
  cardNodeId?: string;
  estimatedCostUsd?: number;
  /** Primary strategy + ordered autonomous fallback strategies tried on recoverable failure or QA rejection. */
  strategies: SubTaskStrategy[];
  /** Real deliverable QA gate executed after task reports ok (model stop != goal done!). */
  verify?: (result: SubTaskExecutionOutput, ctx: SubTaskRunContext) => Promise<DeliverableQaReport> | DeliverableQaReport;
}

export interface DynamicConcurrencyPlan {
  valid: boolean;
  error?: string;
  dagLayers: string[][];
  maxIndependentWidth: number;
  recommendedConcurrency: number;
  rationale: string;
}

export interface CoordinatorGoalSpec {
  goalId?: string;
  projectId: string;
  conversationId?: string;
  title: string;
  budgetCapUsd?: number;
  /** Model quota / cost / risk caps governing real dynamic concurrency (default 4, stress-test ceiling 100). */
  quotaCap?: number;
  riskCap?: number;
  tasks: CoordinatorSubTaskSpec[];
}

const AGENT_PALETTE = ['#2563EB', '#D97706', '#059669', '#7C3AED', '#DC2626', '#0891B2'];

/**
 * Analyze task dependency DAG (detecting cycles & computing topological layers) and dynamically
 * calculate safe production concurrency instead of hardcoding fixed or excessive concurrency.
 */
export function planDynamicConcurrency(
  tasks: readonly Pick<CoordinatorSubTaskSpec, 'taskId' | 'dependsOn' | 'estimatedCostUsd'>[],
  constraints: { quotaCap?: number; riskCap?: number; budgetCapUsd?: number } = {},
): DynamicConcurrencyPlan {
  if (tasks.length === 0) {
    return {
      valid: true,
      dagLayers: [],
      maxIndependentWidth: 0,
      recommendedConcurrency: 1,
      rationale: '空任务列表，默认并发 1。',
    };
  }

  const byId = new Map<string, Pick<CoordinatorSubTaskSpec, 'taskId' | 'dependsOn' | 'estimatedCostUsd'>>();
  for (const t of tasks) byId.set(t.taskId, t);

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const t of tasks) {
    const deps = (t.dependsOn || []).filter(d => byId.has(d));
    inDegree.set(t.taskId, deps.length);
    for (const d of deps) {
      const list = dependents.get(d) || [];
      list.push(t.taskId);
      dependents.set(d, list);
    }
  }

  const layers: string[][] = [];
  let remaining = tasks.length;
  let frontier = tasks.filter(t => (inDegree.get(t.taskId) || 0) === 0).map(t => t.taskId);

  while (frontier.length > 0) {
    layers.push(frontier);
    remaining -= frontier.length;
    const nextFrontier: string[] = [];
    for (const id of frontier) {
      for (const child of dependents.get(id) || []) {
        const deg = (inDegree.get(child) || 1) - 1;
        inDegree.set(child, deg);
        if (deg === 0) nextFrontier.push(child);
      }
    }
    frontier = nextFrontier;
  }

  if (remaining > 0) {
    return {
      valid: false,
      error: 'DAG_CYCLE_DETECTED: 子任务存在循环依赖，无法调度。',
      dagLayers: [],
      maxIndependentWidth: 0,
      recommendedConcurrency: 1,
      rationale: '循环依赖已阻断。',
    };
  }

  const maxIndependentWidth = Math.max(1, ...layers.map(l => l.length));
  const quotaCap = Math.max(1, Math.min(100, constraints.quotaCap ?? 4));
  const riskCap = Math.max(1, Math.min(16, constraints.riskCap ?? 4));
  const hasPaidWork = tasks.some(t => (t.estimatedCostUsd ?? 0) > 0);
  const costAdjustedCap = hasPaidWork ? Math.min(riskCap, 3) : riskCap;
  const recommendedConcurrency = Math.max(1, Math.min(maxIndependentWidth, quotaCap, costAdjustedCap));

  const rationale = [
    `DAG 分 ${layers.length} 层（最大独立并行宽度 ${maxIndependentWidth}）`,
    `模型配额上限 ${quotaCap}`,
    hasPaidWork ? `含付费生成任务，风险限流 ${costAdjustedCap}` : `免费/本地算子为主，风险上限 ${costAdjustedCap}`,
    `最终动态并发=${recommendedConcurrency}`,
  ].join('；');

  return {
    valid: true,
    dagLayers: layers,
    maxIndependentWidth,
    recommendedConcurrency,
    rationale,
  };
}

interface ActiveGoalState {
  spec: CoordinatorGoalSpec;
  taskSpecs: Map<string, CoordinatorSubTaskSpec>;
  outputs: Map<string, unknown>;
  producedAssetsByTask: Map<string, string[]>;
  controller: AbortController;
  scheduler: MultiAgentScheduler;
  cancelledTaskIds: Set<string>;
}

export class IrisAgentCoordinator {
  private readonly activeGoals = new Map<string, ActiveGoalState>();

  /** Run a multi-step DAG goal with dynamic parallelism, shared spend budget, Spatial Presence, Self-QA & auto-recovery. */
  async runGoal(spec: CoordinatorGoalSpec): Promise<{
    ok: boolean;
    goal: GoalRecord;
    tasks: ExecutionTaskRecord[];
    outputs: Record<string, unknown>;
    producedAssetIds: string[];
  }> {
    const plan = planDynamicConcurrency(spec.tasks, {
      quotaCap: spec.quotaCap,
      riskCap: spec.riskCap,
      budgetCapUsd: spec.budgetCapUsd,
    });
    if (!plan.valid) {
      throw new Error(plan.error || 'DAG 规划失败');
    }

    const goalId = spec.goalId || `goal_${nanoid(8)}`;
    const now = new Date().toISOString();
    const store = useAgentExecutionStore.getState();

    const scheduler = new MultiAgentScheduler({
      maxConcurrent: plan.recommendedConcurrency,
      budgetCapUsd: spec.budgetCapUsd ?? 10,
    });

    const taskSpecs = new Map<string, CoordinatorSubTaskSpec>();
    for (let i = 0; i < spec.tasks.length; i++) {
      const ts = spec.tasks[i];
      taskSpecs.set(ts.taskId, ts);
      const agentId = `agent_${goalId.slice(-4)}_${ts.taskId}`;
      const primary = ts.strategies[0];
      store.upsertTask({
        taskId: ts.taskId,
        goalId,
        title: ts.title,
        tier: primary?.tier || 'fast-path',
        dependsOn: [...(ts.dependsOn || [])],
        contextNodeIds: [...(ts.contextNodeIds || [])],
        assignedAgentId: agentId,
        status: 'pending',
        attempts: 0,
        maxAttempts: Math.max(1, ts.strategies.length),
        activeStrategy: primary?.name || 'default',
        strategyHistory: [],
        producedAssetIds: [],
        estimatedCostUsd: ts.estimatedCostUsd ?? 0,
        actualCostUsd: 0,
        updatedAt: now,
      });
    }

    const initialGoal: GoalRecord = {
      goalId,
      projectId: spec.projectId,
      conversationId: spec.conversationId,
      title: spec.title,
      status: 'running',
      taskIds: spec.tasks.map(t => t.taskId),
      producedAssetIds: [],
      budgetCapUsd: spec.budgetCapUsd ?? 10,
      spentUsd: 0,
      effectiveConcurrency: plan.recommendedConcurrency,
      concurrencyRationale: plan.rationale,
      revision: 1,
      amendments: [],
      createdAt: now,
      updatedAt: now,
    };
    store.upsertGoal(initialGoal);

    const state: ActiveGoalState = {
      spec: { ...spec, goalId },
      taskSpecs,
      outputs: new Map(),
      producedAssetsByTask: new Map(),
      controller: new AbortController(),
      scheduler,
      cancelledTaskIds: new Set(),
    };
    this.activeGoals.set(goalId, state);

    return this.executePendingDag(goalId);
  }

  /**
   * Mid-flight Goal Amendment (Amendment §5 & §7):
   * User changes requirements mid-run -> cancels obsolete pending tasks, keeps already verified
   * artifacts intact, and schedules replacement/additional tasks seamlessly!
   */
  amendGoal(
    goalId: string,
    amendment: {
      note: string;
      cancelTaskIds?: string[];
      addTasks?: CoordinatorSubTaskSpec[];
    },
  ): { ok: boolean; revision?: number; error?: string } {
    const active = this.activeGoals.get(goalId);
    const store = useAgentExecutionStore.getState();
    const goal = store.goals[goalId];
    if (!active || !goal) return { ok: false, error: `找不到目标任务：${goalId}` };

    for (const cid of amendment.cancelTaskIds || []) {
      const existing = store.tasks[cid];
      if (existing && existing.status === 'pending') {
        active.cancelledTaskIds.add(cid);
        store.upsertTask({ ...existing, status: 'cancelled', error: `已因中途改需求取消：${amendment.note}` });
      }
    }

    const addedIds: string[] = [];
    const now = new Date().toISOString();
    for (const ts of amendment.addTasks || []) {
      active.taskSpecs.set(ts.taskId, ts);
      addedIds.push(ts.taskId);
      const primary = ts.strategies[0];
      store.upsertTask({
        taskId: ts.taskId,
        goalId,
        title: ts.title,
        tier: primary?.tier || 'fast-path',
        dependsOn: [...(ts.dependsOn || [])],
        contextNodeIds: [...(ts.contextNodeIds || [])],
        assignedAgentId: `agent_${goalId.slice(-4)}_${ts.taskId}`,
        status: 'pending',
        attempts: 0,
        maxAttempts: Math.max(1, ts.strategies.length),
        activeStrategy: primary?.name || 'default',
        strategyHistory: [],
        producedAssetIds: [],
        estimatedCostUsd: ts.estimatedCostUsd ?? 0,
        actualCostUsd: 0,
        updatedAt: now,
      });
    }

    store.recordGoalAmendment(goalId, amendment.note);
    if (addedIds.length > 0) {
      const latestGoal = useAgentExecutionStore.getState().goals[goalId];
      store.upsertGoal({
        ...latestGoal,
        taskIds: [...new Set([...latestGoal.taskIds, ...addedIds])],
      });
    }
    return { ok: true, revision: useAgentExecutionStore.getState().goals[goalId]?.revision };
  }

  /** Resume an interrupted or partially failed goal without re-running already-verified tasks. */
  async resumeGoal(goalId: string): Promise<{
    ok: boolean;
    goal: GoalRecord;
    tasks: ExecutionTaskRecord[];
    outputs: Record<string, unknown>;
    producedAssetIds: string[];
  }> {
    const active = this.activeGoals.get(goalId);
    if (!active) throw new Error(`找不到可恢复的目标：${goalId}`);
    const store = useAgentExecutionStore.getState();
    for (const tid of store.goals[goalId]?.taskIds || []) {
      const rec = store.tasks[tid];
      if (rec && rec.status === 'failed') {
        store.upsertTask({ ...rec, status: 'pending', error: undefined });
      }
    }
    if (active.controller.signal.aborted) {
      active.controller = new AbortController();
    }
    const g = store.goals[goalId];
    if (g) store.upsertGoal({ ...g, status: 'running' });
    return this.executePendingDag(goalId);
  }

  private async executePendingDag(goalId: string): Promise<{
    ok: boolean;
    goal: GoalRecord;
    tasks: ExecutionTaskRecord[];
    outputs: Record<string, unknown>;
    producedAssetIds: string[];
  }> {
    const active = this.activeGoals.get(goalId)!;
    const store = useAgentExecutionStore.getState();
    const inFlight = new Map<string, Promise<void>>();
    let colorIdx = 0;

    const runSingleTask = async (taskId: string) => {
      const taskSpec = active.taskSpecs.get(taskId);
      const currentTask = useAgentExecutionStore.getState().tasks[taskId];
      if (!taskSpec || !currentTask || active.cancelledTaskIds.has(taskId)) return;

      const color = taskSpec.agentColor || AGENT_PALETTE[colorIdx++ % AGENT_PALETTE.length];
      const role = taskSpec.role || taskSpec.title;
      const agentId = currentTask.assignedAgentId;

      const emitPresence = (
        pState: SpatialAgentPresence['state'],
        summary: string,
        targetNodeIds?: string[],
      ) => {
        useAgentExecutionStore.getState().setPresence({
          agentId,
          name: role,
          role,
          color,
          goalId,
          taskId,
          cardNodeId: taskSpec.cardNodeId,
          state: pState,
          targetNodeIds: targetNodeIds ?? taskSpec.contextNodeIds ?? [],
          summary,
          updatedAt: new Date().toISOString(),
        });
      };

      // Check shared spend budget against MultiAgentScheduler before running paid work
      const estCost = Math.max(0, taskSpec.estimatedCostUsd ?? 0);
      if (estCost > 0) {
        const snap = active.scheduler.getBudgetSnapshot();
        if (estCost > snap.remainingUsd + 1e-9) {
          emitPresence('failed', `超出共享预算上限（剩余 $${snap.remainingUsd.toFixed(2)}）`);
          useAgentExecutionStore.getState().upsertTask({
            ...useAgentExecutionStore.getState().tasks[taskId],
            status: 'failed',
            error: `BUDGET_EXCEEDED: 需要 $${estCost.toFixed(2)}，剩余 $${snap.remainingUsd.toFixed(2)}。`,
          });
          return;
        }
      }

      // Collect ONLY scoped upstream assets & outputs from explicit `dependsOn` edges (Context Isolation!)
      const upstreamAssetIds: string[] = [];
      const upstreamOutputs: Record<string, unknown> = {};
      for (const depId of taskSpec.dependsOn || []) {
        for (const aid of active.producedAssetsByTask.get(depId) || []) upstreamAssetIds.push(aid);
        if (active.outputs.has(depId)) upstreamOutputs[depId] = active.outputs.get(depId);
      }

      const strategies = taskSpec.strategies;
      const history = [...currentTask.strategyHistory];
      let finalSuccess = false;
      let lastError = '';

      for (let sIdx = 0; sIdx < strategies.length; sIdx++) {
        const strategy = strategies[sIdx];
        if (active.controller.signal.aborted || active.cancelledTaskIds.has(taskId)) {
          useAgentExecutionStore.getState().upsertTask({
            ...useAgentExecutionStore.getState().tasks[taskId],
            status: 'cancelled',
          });
          emitPresence('idle', '任务已中止');
          return;
        }

        if (sIdx > 0) {
          const prevStrategy = strategies[sIdx - 1];
          useAgentExecutionStore.getState().recordRecoverySwitch(
            goalId,
            taskId,
            prevStrategy.name,
            strategy.name,
            lastError || '上一策略未通过验收',
          );
        }

        useAgentExecutionStore.getState().upsertTask({
          ...useAgentExecutionStore.getState().tasks[taskId],
          status: 'running',
          tier: strategy.tier,
          activeStrategy: strategy.name,
          attempts: sIdx + 1,
          strategyHistory: [...history],
        });
        emitPresence('reading', `准备执行：${taskSpec.title}（策略 ${strategy.name}）`);

        const runCtx: SubTaskRunContext = {
          goalId,
          projectId: active.spec.projectId,
          taskId,
          agentId,
          strategy: strategy.name,
          attempt: sIdx + 1,
          contextNodeIds: taskSpec.contextNodeIds || [],
          upstreamAssetIds,
          upstreamOutputs,
          signal: active.controller.signal,
          reportPresence: emitPresence,
        };

        let result: SubTaskExecutionOutput;
        try {
          emitPresence('running_tool', `执行中：${taskSpec.title}（${strategy.name}）`);
          result = await strategy.execute(runCtx);
        } catch (err) {
          result = {
            ok: false,
            recoverable: true,
            error: err instanceof Error ? err.message : String(err),
          };
        }

        if (!result.ok) {
          lastError = result.error || `策略 ${strategy.name} 执行失败`;
          history.push({ strategy: strategy.name, outcome: 'failed', reason: lastError, at: new Date().toISOString() });
          if (result.recoverable === false) break;
          continue;
        }

        // Real Deliverable Self-QA Gate: stopping execution != task completion!
        useAgentExecutionStore.getState().upsertTask({
          ...useAgentExecutionStore.getState().tasks[taskId],
          status: 'verifying',
          mediaJobId: result.mediaJobId,
          strategyHistory: [...history],
        });
        emitPresence('verifying', `质检验收中：${taskSpec.title}`);

        const qaReport: DeliverableQaReport = taskSpec.verify
          ? await taskSpec.verify(result, runCtx)
          : {
              passed: result.output !== undefined || (result.producedAssetIds?.length ?? 0) > 0,
              checkedAt: new Date().toISOString(),
              checks: [{
                name: 'deliverable_present',
                passed: result.output !== undefined || (result.producedAssetIds?.length ?? 0) > 0,
                detail: result.producedAssetIds?.length ? `已产出 ${result.producedAssetIds.length} 件资产` : '已产出结构化结果',
              }],
              summary: '默认交付物存在性验收通过。',
            };

        useAgentExecutionStore.getState().recordQa(goalId, taskId, qaReport);

        if (!qaReport.passed) {
          lastError = `质检未通过：${qaReport.summary}`;
          history.push({ strategy: strategy.name, outcome: 'qa_rejected', reason: lastError, at: new Date().toISOString() });
          continue;
        }

        // Verified success!
        history.push({ strategy: strategy.name, outcome: 'ok', at: new Date().toISOString() });
        active.outputs.set(taskId, result.output);
        const produced = [...(result.producedAssetIds || [])];
        active.producedAssetsByTask.set(taskId, produced);

        const actualCost = result.actualCostUsd ?? estCost;
        useAgentExecutionStore.getState().upsertTask({
          ...useAgentExecutionStore.getState().tasks[taskId],
          status: 'completed',
          activeStrategy: strategy.name,
          strategyHistory: [...history],
          qaReport,
          mediaJobId: result.mediaJobId,
          producedAssetIds: produced,
          actualCostUsd: actualCost,
          error: undefined,
        });
        emitPresence('done', `已完成并验收：${taskSpec.title}`);
        finalSuccess = true;
        break;
      }

      if (!finalSuccess) {
        useAgentExecutionStore.getState().upsertTask({
          ...useAgentExecutionStore.getState().tasks[taskId],
          status: 'failed',
          strategyHistory: [...history],
          error: lastError || '所有恢复策略均已耗尽。',
        });
        emitPresence('failed', `失败：${lastError || taskSpec.title}`);
      }
    };

    // Event-driven DAG dispatch loop (re-evaluates after every task settlement, honoring mid-flight amendments!)
    while (true) {
      const liveGoal = useAgentExecutionStore.getState().goals[goalId];
      const allIds = liveGoal ? liveGoal.taskIds : [];
      const liveTasks = useAgentExecutionStore.getState().tasks;

      // Mark tasks whose upstream dependency failed/cancelled as failed (no infinite wait!)
      for (const tid of allIds) {
        const t = liveTasks[tid];
        if (!t || t.status !== 'pending') continue;
        const failedDep = t.dependsOn.find(dep => {
          const d = liveTasks[dep];
          return d && (d.status === 'failed' || d.status === 'cancelled');
        });
        if (failedDep) {
          store.upsertTask({ ...t, status: 'failed', error: `上游依赖 ${failedDep} 失败或已取消。` });
        }
      }

      const refreshed = useAgentExecutionStore.getState().tasks;
      const readyIds = allIds.filter(tid => {
        if (inFlight.has(tid) || active.cancelledTaskIds.has(tid)) return false;
        const t = refreshed[tid];
        if (!t || t.status !== 'pending') return false;
        return t.dependsOn.every(dep => refreshed[dep]?.status === 'completed');
      });

      for (const tid of readyIds) {
        const taskSpec = active.taskSpecs.get(tid);
        const estCost = Math.max(0, taskSpec?.estimatedCostUsd ?? 0);
        const promise: Promise<void> = active.scheduler.schedule<void>({
          agentId: refreshed[tid].assignedAgentId,
          priority: 'canvas_agent',
          estimatedCostUsd: estCost,
          signal: active.controller.signal,
          run: () => runSingleTask(tid),
        }).catch(err => {
          const rec = useAgentExecutionStore.getState().tasks[tid];
          if (rec && rec.status !== 'completed' && rec.status !== 'failed' && rec.status !== 'cancelled') {
            useAgentExecutionStore.getState().upsertTask({
              ...rec,
              status: 'failed',
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }).finally(() => {
          inFlight.delete(tid);
        });
        inFlight.set(tid, promise);
      }

      if (inFlight.size === 0) break;
      await Promise.race(inFlight.values());
    }

    const finalState = useAgentExecutionStore.getState();
    const goalNow = finalState.goals[goalId];
    const finalTasks = (goalNow?.taskIds || []).map(id => finalState.tasks[id]).filter(Boolean);
    const allAssets = [...new Set(finalTasks.flatMap(t => t.producedAssetIds))];
    const totalSpent = Number(finalTasks.reduce((sum, t) => sum + (t.actualCostUsd || 0), 0).toFixed(4));
    const anyFailed = finalTasks.some(t => t.status === 'failed');
    const finalGoal: GoalRecord = {
      ...goalNow,
      status: anyFailed ? 'failed' : 'completed',
      producedAssetIds: allAssets,
      spentUsd: totalSpent,
    };
    finalState.upsertGoal(finalGoal);

    const outputsObj: Record<string, unknown> = {};
    for (const [k, v] of active.outputs.entries()) outputsObj[k] = v;

    return {
      ok: !anyFailed,
      goal: useAgentExecutionStore.getState().goals[goalId],
      tasks: finalTasks,
      outputs: outputsObj,
      producedAssetIds: allAssets,
    };
  }
}

export const defaultAgentCoordinator = new IrisAgentCoordinator();
