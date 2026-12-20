/**
 * Coordinator Sub-Agent Delegation & Live Coalesced Canvas Commit Wiring (`services/subagentDelegation.ts`).
 *
 * Bridges:
 *   1. `MultiAgentScheduler` (4-lane priority fairness + atomic shared spend budget cap, up to 100 agents)
 *   2. `CanvasMutationCoordinator` (disjoint write-set auto-rebase + micro-batch group commits)
 *   3. `AgentLoopGuard` (per-subagent circuit breaker against runaway retries)
 *   4. `resolveToolApproval` (fail-closed headless safety gate — sub-agents NEVER bypass spend/delete!)
 *   5. `applyWorkflowMutation` (`components/workflow/draftAuthority.ts` single source of truth)
 *
 * Hard Architectural Invariant (AGENTS.md §1.2):
 *   - Does NOT create a second chat database or parallel session store.
 *   - Every sub-agent returns a compact 1-line collapsed receipt so dispatching 2..100 workers
 *     keeps the Coordinator's context window lean and cache-stable.
 */

import { applyWorkflowMutation } from '../components/workflow/draftAuthority';
import type { WorkflowDocumentOperation, WorkflowDraftAgentAttribution, WorkflowProject } from '../components/workflow/types';
import { AgentLoopGuard } from './agentHarnessEngine';
import { resolveToolApproval, toolApprovalFor, type ApprovalMode, type ToolTier } from './agentToolPolicy';
import {
  CanvasMutationCoordinator,
  MultiAgentScheduler,
  type AgentPriorityLane,
  type ConcurrentCommitResult,
} from './canvasConcurrencyEngine';

/** 派发子 Agent 的父会话署名（ChangeSet.agent 的形状）；给 services 里的调用方用，免得各自再 import 组件层的类型。 */
export type SubagentParentAttribution = WorkflowDraftAgentAttribution;

export interface SubagentTaskSpec {
  readonly id?: string;
  readonly role: string;
  readonly intent: string;
  readonly targetNodeIds?: readonly string[];
  readonly maxTier?: 'read' | 'write';
  readonly priority?: AgentPriorityLane;
  readonly estimatedCostUsd?: number;
  readonly operations?: readonly WorkflowDocumentOperation[];
  /** 这批子任务共享的背景（目标 / 约束 / 风格 / 不要做的事）；进每个子 Agent 的提示词，截到 1500 字。不 fork 父对话。 */
  readonly context?: string;
  readonly metadata?: Record<string, unknown>;
}

export interface SubagentCollapsedReceipt {
  readonly subagentId: string;
  readonly role: string;
  /** 这件事（总管给的意图）：父对话里的子 Agent 卡片写一行。旧回执没有。 */
  readonly intent?: string;
  /** partial = 步数用完还没做完，交了一句收尾结论（2026-12-14，不再冒充 done）。 */
  readonly status: 'done' | 'partial' | 'blocked' | 'error' | 'aborted';
  readonly oneLineReceipt: string;
  readonly affectedNodeIds: readonly string[];
  readonly commitRevision?: number;
  readonly rebased?: boolean;
  readonly elapsedMs: number;
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export interface SubagentDelegationBatchReport {
  readonly batchId: string;
  readonly totalTasks: number;
  readonly succeededCount: number;
  /** 没做完、但交了收尾结论的子 Agent 数（不算失败，也不算成功）。 */
  readonly partialCount: number;
  readonly blockedCount: number;
  readonly failedCount: number;
  readonly totalElapsedMs: number;
  readonly collapsedReceipts: readonly string[];
  readonly results: readonly SubagentCollapsedReceipt[];
  readonly budgetSnapshot: ReturnType<MultiAgentScheduler['getBudgetSnapshot']>;
  readonly coordinatorStats?: ReturnType<CanvasMutationCoordinator['getStats']>;
}

/**
 * Extracts node ids touched (updated/deleted/moved/connected) vs newly created by a batch of
 * `WorkflowDocumentOperation` items so `CanvasMutationCoordinator` can perform exact O(1)
 * disjoint write-set auto-rebase!
 */
export function extractOperationWriteSets(ops: readonly WorkflowDocumentOperation[]): {
  touchNodeIds: string[];
  createNodeIds: string[];
  containsDelete: boolean;
} {
  const touch = new Set<string>();
  const create = new Set<string>();
  let containsDelete = false;

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i] as unknown as Record<string, unknown>;
    const type = String(op.type || '');
    if (type === 'delete_nodes' || type === 'delete_connections') {
      containsDelete = true;
    }
    if (type === 'add_node' || type === 'create_connected_node') {
      const node = op.node as { id?: string } | undefined;
      if (node?.id) create.add(String(node.id));
      if (typeof op.fromNodeId === 'string') touch.add(op.fromNodeId);
    } else if (type === 'update_node') {
      if (typeof op.id === 'string') touch.add(op.id);
      if (typeof op.nodeId === 'string') touch.add(op.nodeId);
    } else if (type === 'delete_nodes' || type === 'move_nodes' || type === 'reorder_nodes' || type === 'group_nodes' || type === 'ungroup_nodes') {
      const ids = Array.isArray(op.ids)
        ? op.ids
        : Array.isArray(op.nodeIds)
          ? op.nodeIds
          : Array.isArray(op.moves)
            ? (op.moves as Array<{ id?: string; nodeId?: string }>).map(m => m.id || m.nodeId)
            // move_nodes 的真实形状是 positions: [{ id, position }]（components/workflow/types.ts）；
            // 2026-12-09 之前这里漏了它，子 Agent 的移动写集为空，同节点并发移动不会被判冲突。
            : Array.isArray(op.positions)
              ? (op.positions as Array<{ id?: string; nodeId?: string }>).map(m => m.id || m.nodeId)
              : [];
      for (const id of ids) {
        if (typeof id === 'string' && id) touch.add(id);
      }
    } else if (type === 'connect_nodes') {
      if (typeof op.fromNodeId === 'string') touch.add(op.fromNodeId);
      if (typeof op.toNodeId === 'string') touch.add(op.toNodeId);
    } else if (type === 'set_batch_primary') {
      if (typeof op.nodeId === 'string') touch.add(op.nodeId);
    }
  }

  return {
    touchNodeIds: [...touch],
    createNodeIds: [...create],
    containsDelete,
  };
}

/**
 * Live adapter wiring `CanvasMutationCoordinator` (disjoint auto-rebase + micro-batch coalescing)
 * directly onto Iris's single workflow authority (`applyWorkflowMutation`).
 *
 * Guarantees:
 *   - 100 concurrent agents writing disjoint nodes commit in 1 coalesced flush with ZERO livelock.
 *   - Two agents writing the SAME node still fail loudly with `REVISION_CONFLICT`.
 *   - User-pinned nodes are never silently overwritten.
 */
export class CoalescedCanvasProjectCoordinator {
  private project: WorkflowProject;
  private readonly onProjectCommitted?: (next: WorkflowProject) => void;
  private readonly parentAttribution?: () => WorkflowDraftAgentAttribution | undefined;
  /** 子 Agent 的角色（submitOperations 时记下）：落盘时给它自己的 ChangeSet 署名。 */
  private readonly roles = new Map<string, string>();
  readonly coordinator: CanvasMutationCoordinator<WorkflowDocumentOperation>;

  constructor(options: {
    getProject: () => WorkflowProject;
    commitProject?: (next: WorkflowProject) => void;
    coalesceWindowMs?: number;
    /**
     * 派发这批子 Agent 的父会话（2026-12-20，Raycast taste P1-3）。给了它，一次合并落盘里每个子 Agent 的操作
     * 各写一条 ChangeSet（agent = { sessionId: 父会话, parentSessionId, role, subagentId }），Timeline 每行能写「· 分镜 Agent」；
     * 仍是一次提交（全部在副本上应用成功才 commit，任何一组失败整批不落盘，与原来合并成一次写入的原子性一致）。
     * 不给（旧调用方 / 没有会话）时保持原来的单次合并写入。
     */
    parentAttribution?: () => WorkflowDraftAgentAttribution | undefined;
  }) {
    this.project = options.getProject();
    this.onProjectCommitted = options.commitProject;
    this.parentAttribution = options.parentAttribution;
    this.coordinator = new CanvasMutationCoordinator<WorkflowDocumentOperation>({
      initialRevision: this.project.draftVersion || 1,
      coalesceWindowMs: options.coalesceWindowMs ?? 0,
      onCommitBatch: ({ nextRevision, accepted }) => {
        // Refresh from authority in case an external UI write happened
        let current = options.getProject();
        const parent = this.parentAttribution?.();
        if (parent?.sessionId) {
          // 按子 Agent 分组（保持提交顺序）：写集已由协调器判过不相交，逐组应用与合并应用结果相同。
          const groups = new Map<string, WorkflowDocumentOperation[]>();
          for (let i = 0; i < accepted.length; i++) {
            const ops = groups.get(accepted[i].agentId) || [];
            ops.push(...accepted[i].ops);
            groups.set(accepted[i].agentId, ops);
          }
          let index = 0;
          for (const [agentId, ops] of groups) {
            if (ops.length === 0) continue;
            const role = this.roles.get(agentId);
            const applied = applyWorkflowMutation(current, {
              projectId: current.id,
              expectedRevision: current.draftVersion || 1,
              mutationId: `coalesced_${nextRevision}_${accepted.length}_${index}_${agentId}`,
              source: 'agent',
              intent: role ? `子 Agent「${role}」` : '子 Agent',
              ops,
              agent: {
                sessionId: parent.sessionId,
                parentSessionId: parent.sessionId,
                subagentId: agentId,
                ...(role ? { role } : {}),
                ...(parent.name ? { name: parent.name } : {}),
              },
            });
            if (applied.ok === false) {
              throw new Error(`${applied.error.code}: ${applied.error.message}`);
            }
            current = applied.project;
            index += 1;
          }
          if (index === 0) return;
          this.project = current;
          this.onProjectCommitted?.(current);
          return;
        }
        const combinedOps: WorkflowDocumentOperation[] = [];
        for (let i = 0; i < accepted.length; i++) {
          combinedOps.push(...accepted[i].ops);
        }
        if (combinedOps.length === 0) return;

        const applied = applyWorkflowMutation(current, {
          projectId: current.id,
          expectedRevision: current.draftVersion || 1,
          mutationId: `coalesced_${nextRevision}_${accepted.length}`,
          source: 'agent',
          ops: combinedOps,
        });
        if (applied.ok === false) {
          throw new Error(`${applied.error.code}: ${applied.error.message}`);
        }
        current = applied.project;
        this.project = current;
        this.onProjectCommitted?.(current);
      },
    });
  }

  async submitOperations(input: {
    agentId: string;
    mutationId: string;
    expectedRevision: number;
    ops: readonly WorkflowDocumentOperation[];
    priority?: AgentPriorityLane;
    /** 子 Agent 的角色（如「分镜」）：有父会话时写进它自己的 ChangeSet 署名。 */
    role?: string;
  }): Promise<ConcurrentCommitResult> {
    if (input.role?.trim()) this.roles.set(input.agentId, input.role.trim());
    const { touchNodeIds, createNodeIds } = extractOperationWriteSets(input.ops);
    return this.coordinator.submit({
      agentId: input.agentId,
      mutationId: input.mutationId,
      expectedRevision: input.expectedRevision,
      touchNodeIds,
      createNodeIds,
      ops: input.ops,
      priority: input.priority ?? 'canvas_agent',
    });
  }

  getLatestProject(): WorkflowProject {
    return this.project;
  }

  /**
   * 协调器自己的版本号（每次合并落盘 +1）。按子 Agent 分组落盘后，画布的 draftVersion 一次会涨好几个，
   * 和这个号不再一一对应；提交时的 expectedRevision 要用这个号，同节点冲突检测才不漏。
   */
  currentRevision(): number {
    return this.coordinator.currentRevision;
  }

  getStats() {
    return this.coordinator.getStats();
  }
}

export interface CoordinatorSubagentExecutorContext {
  readonly subagentId: string;
  readonly task: SubagentTaskSpec;
  readonly signal: AbortSignal;
  readonly loopGuard: AgentLoopGuard;
  readonly commitOps?: (ops: readonly WorkflowDocumentOperation[], expectedRevision?: number) => Promise<ConcurrentCommitResult>;
}

/** 事先写好的操作要用户确认：返回用户是否批准（主面板确认卡）。 */
export type SubagentOperationsApproveFn = (input: {
  subagentId: string;
  task: SubagentTaskSpec;
  reason: string;
  tier: ToolTier;
  hardGate?: 'spend' | 'delete';
}) => Promise<boolean>;

export type SubagentWorkerFn = (
  ctx: CoordinatorSubagentExecutorContext,
) => Promise<{
  summary: string;
  affectedNodeIds?: readonly string[];
  commitRevision?: number;
  rebased?: boolean;
  /** 步数用完还没结论：dispatcher 记成 partial。 */
  incomplete?: boolean;
}>;

/**
 * Dispatches 1..100 parallel sub-agents under a single Coordinator session using:
 *   - `MultiAgentScheduler` (fair lanes + atomic budget reservation)
 *   - Fail-closed headless policy check (`resolveToolApproval` — blocks unapproved `spend`/`delete`)
 *   - Per-subagent `AgentLoopGuard` circuit breaker
 *   - Optional `CoalescedCanvasProjectCoordinator` for zero-livelock disjoint commits
 *   - Compact 1-line collapsed receipts for the parent Coordinator
 */
export class CoordinatorSubagentDispatcher {
  readonly scheduler: MultiAgentScheduler;
  private readonly approvalMode: ApprovalMode;

  constructor(options: {
    maxConcurrent?: number;
    maxPerAgent?: number;
    budgetCapUsd?: number;
    approvalMode?: ApprovalMode;
  } = {}) {
    this.scheduler = new MultiAgentScheduler({
      maxConcurrent: Math.max(1, Math.min(100, options.maxConcurrent ?? 100)),
      maxPerAgent: Math.max(1, options.maxPerAgent ?? 4),
      budgetCapUsd: options.budgetCapUsd ?? Number.POSITIVE_INFINITY,
    });
    this.approvalMode = options.approvalMode ?? 'write';
  }

  async dispatchBatch(options: {
    batchId?: string;
    tasks: readonly SubagentTaskSpec[];
    /** 批级共享背景（学 oh-my-pi task 的 context）：没写 context 的子任务都带上它。 */
    context?: string;
    signal?: AbortSignal;
    projectCoordinator?: CoalescedCanvasProjectCoordinator;
    worker?: SubagentWorkerFn;
    /**
     * 事先写好的画布操作需要用户确认时（审批模式 / 删除硬闸）交给这里——主面板的确认卡（2026-12-08，差距报告 A4 · P2）。
     * 不给就保持原来的 fail closed：无人值守，询问即拒绝。
     */
    approve?: SubagentOperationsApproveFn;
  }): Promise<SubagentDelegationBatchReport> {
    const t0 = performance.now();
    const batchId = options.batchId || `subbatch_${Date.now().toString(36)}`;
    const baseRevision = options.projectCoordinator?.currentRevision() ?? 1;

    const shared = String(options.context ?? '').trim();
    const tasks = shared ? options.tasks.map(task => (task.context ? task : { ...task, context: shared })) : options.tasks;
    const results = await Promise.all(
      tasks.map((task, idx) => this.runOne(batchId, idx, task, baseRevision, options)),
    );

    let succeededCount = 0;
    let partialCount = 0;
    let blockedCount = 0;
    let failedCount = 0;
    for (let i = 0; i < results.length; i++) {
      if (results[i].status === 'done') succeededCount++;
      else if (results[i].status === 'partial') partialCount++;
      else if (results[i].status === 'blocked') blockedCount++;
      else failedCount++;
    }

    return {
      batchId,
      totalTasks: options.tasks.length,
      succeededCount,
      partialCount,
      blockedCount,
      failedCount,
      totalElapsedMs: Number((performance.now() - t0).toFixed(2)),
      collapsedReceipts: results.map(r => r.oneLineReceipt),
      results,
      budgetSnapshot: this.scheduler.getBudgetSnapshot(),
      coordinatorStats: options.projectCoordinator?.getStats(),
    };
  }

  private async runOne(
    batchId: string,
    index: number,
    task: SubagentTaskSpec,
    baseRevision: number,
    options: {
      signal?: AbortSignal;
      projectCoordinator?: CoalescedCanvasProjectCoordinator;
      worker?: SubagentWorkerFn;
      approve?: SubagentOperationsApproveFn;
    },
  ): Promise<SubagentCollapsedReceipt> {
    const subagentId = task.id || `${batchId}_w${index + 1}`;
    const tStart = performance.now();
    const maxTier: ToolTier = task.maxTier === 'read' ? 'read' : 'write';

    // Fail-closed policy gate BEFORE admitting into scheduler:
    // Sub-agents run headless; any delete or paid spend operation MUST be denied and surfaced to the user!
    if (task.operations && task.operations.length > 0) {
      const approvalDecision = toolApprovalFor('workflow.apply', { operations: task.operations });
      const resolved = resolveToolApproval({
        mode: this.approvalMode,
        tool: 'workflow.apply',
        decision: approvalDecision,
        // 有确认入口时不再无人值守：「需要询问」变成主面板的一张确认卡，而不是直接拒绝。
        headless: !options.approve,
        maxTier,
      });
      let denial = resolved.action === 'deny' ? resolved.reason : '';
      if (resolved.action === 'prompt' && options.approve) {
        const approved = await options.approve({
          subagentId,
          task,
          reason: resolved.reason || '',
          tier: resolved.tier,
          ...(resolved.hardGate ? { hardGate: resolved.hardGate } : {}),
        }).catch(() => false);
        if (!approved) denial = '用户没有批准这一步';
      }
      if (denial) {
        const elapsedMs = Number((performance.now() - tStart).toFixed(2));
        return {
          subagentId,
          role: task.role,
          intent: task.intent,
          status: 'blocked',
          oneLineReceipt: `[BLOCKED] ${task.role} (${elapsedMs}ms) · ${denial}`,
          affectedNodeIds: [],
          elapsedMs,
          errorCode: 'SUBAGENT_POLICY_BLOCKED',
          errorMessage: denial,
        };
      }
    }

    const loopGuard = new AgentLoopGuard();

    try {
      const outcome = await this.scheduler.schedule({
        agentId: subagentId,
        priority: task.priority ?? 'canvas_agent',
        estimatedCostUsd: task.estimatedCostUsd ?? 0,
        signal: options.signal,
        run: async signal => {
          const commitOps = options.projectCoordinator
            ? (ops: readonly WorkflowDocumentOperation[], expectedRev = baseRevision) =>
                options.projectCoordinator!.submitOperations({
                  agentId: subagentId,
                  mutationId: `${subagentId}_mut_${Date.now().toString(36)}_${index}`,
                  expectedRevision: expectedRev,
                  ops,
                  priority: task.priority ?? 'canvas_agent',
                  role: task.role,
                })
            : undefined;

          // 有事先写好的操作就直接提交（确定性）；只有意图的子任务交给 worker 自己想（subagentWorker.ts）。
          if (options.worker && !(task.operations && task.operations.length > 0)) {
            return options.worker({ subagentId, task, signal, loopGuard, commitOps });
          }

          // Default deterministic execution: if operations are supplied + coordinator bound, commit via OCC rebase
          if (task.operations && task.operations.length > 0 && commitOps) {
            const receipt = await commitOps(task.operations, baseRevision);
            if (receipt.ok === false) {
              throw Object.assign(new Error(receipt.message), { code: receipt.code });
            }
            const writeSets = extractOperationWriteSets(task.operations);
            const wasRebased = receipt.rebasedFromRevision !== undefined;
            return {
              summary: `${task.intent}（已提交 rev ${receipt.committedRevision}${wasRebased ? ' · 自动 Rebase' : ''}）`,
              affectedNodeIds: [...writeSets.createNodeIds, ...writeSets.touchNodeIds],
              commitRevision: receipt.committedRevision,
              rebased: wasRebased,
            };
          }

          // Pure read/analysis planning sub-agent receipt
          return {
            summary: `${task.intent}（目标节点：${task.targetNodeIds?.length ? task.targetNodeIds.join(', ') : '全局只读检查'}）`,
            affectedNodeIds: task.targetNodeIds ? [...task.targetNodeIds] : [],
          };
        },
      });

      const elapsedMs = Number((performance.now() - tStart).toFixed(2));
      const cleanSummary = String(outcome.summary || '已完成').replace(/\s+/g, ' ').slice(0, 140);
      const status = outcome.incomplete ? 'partial' : 'done';
      return {
        subagentId,
        role: task.role,
        intent: task.intent,
        status,
        oneLineReceipt: `[${status.toUpperCase()}] ${task.role} (${elapsedMs}ms) · ${cleanSummary}`,
        affectedNodeIds: outcome.affectedNodeIds ?? [],
        commitRevision: outcome.commitRevision,
        rebased: outcome.rebased,
        elapsedMs,
      };
    } catch (error) {
      const elapsedMs = Number((performance.now() - tStart).toFixed(2));
      const isAbort = options.signal?.aborted || (error instanceof Error && error.name === 'AbortError');
      const message = error instanceof Error ? error.message : String(error);
      const code = (error as { code?: string })?.code || (message.startsWith('BUDGET_EXCEEDED') ? 'BUDGET_EXCEEDED' : isAbort ? 'ABORTED' : 'SUBAGENT_ERROR');
      const status = isAbort ? 'aborted' : code === 'BUDGET_EXCEEDED' || code === 'SUBAGENT_NO_MODEL' ? 'blocked' : 'error';
      return {
        subagentId,
        role: task.role,
        intent: task.intent,
        status,
        oneLineReceipt: `[${status.toUpperCase()}] ${task.role} (${elapsedMs}ms) · ${message.slice(0, 140)}`,
        affectedNodeIds: [],
        elapsedMs,
        errorCode: code,
        errorMessage: message,
      };
    }
  }
}
