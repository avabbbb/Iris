/**
 * 总管规划（2026-12-08，差距报告 A1 · P3）：把 `services/agentCoordinator.ts` 接进主流程。
 *
 * 主 Agent 调 `iris_delegate_subagent`，只给 role + intent（+ dependsOn）时走这里：
 *   1. 计划：`planDynamicConcurrency` 算依赖分层与并发（有循环依赖直接退回，不派发）；
 *   2. 计划卡：用主面板同一个 `confirm` 弹一张「按计划派 N 个子 Agent」的确认卡，列出每一步「谁做 · 做什么 · 等谁」，
 *      用户点「开始」才派发，点「拒绝」什么都不做（回执告诉主 Agent 用户没开始）；
 *   3. 派发：`defaultAgentCoordinator.runGoal` 按 DAG 一层层跑，每个子任务的执行策略 = 子 Agent 真 worker（subagentWorker.ts），
 *      上游的结论作为输入交给下游；写画布经 `CoalescedCanvasProjectCoordinator` 合并落盘；
 *   4. 收集：每个子任务一行结论回到主对话（父 Agent 上下文不变胖）。
 * 子 Agent 仍不能生成、不能删除；写画布按用户审批模式逐次确认。
 */
import { nanoid } from 'nanoid';
import { defaultAgentCoordinator, planDynamicConcurrency, type CoordinatorSubTaskSpec } from './agentCoordinator';
import { AgentLoopGuard } from './agentHarnessEngine';
import type { ApprovalContext } from './agentToolPolicy';
import type { AgentConfirmRequest } from './agentSpendMandate';
import { readConfirmVerdict, type AgentConfirmVerdict } from './runApproval';
import { CoalescedCanvasProjectCoordinator, type SubagentParentAttribution, type SubagentTaskSpec } from './subagentDelegation';
import { createModelSubagentWorker, type SubagentModelClient, type SubagentProgress } from './subagentWorker';
import { registerSubRunStop, useCanvasAgentStore } from '../stores/useCanvasAgentStore';
import type { SubagentPlanArgs, SubagentPlanStep } from './subagentPlanSteps';

export { describePlanStep, type SubagentPlanArgs, type SubagentPlanStep } from './subagentPlanSteps';

type WorkflowProject = ReturnType<CoalescedCanvasProjectCoordinator['getLatestProject']>;

/** 子 Agent 的进度写进共享的 AgentRun 状态（任务条 / 节点标记读同一份）；结束后留一会儿再清掉。 */
export function subRunProgressReporter(projectId: string, linger = 8000, parentSessionId?: string) {
  return (update: SubagentProgress) => {
    const store = useCanvasAgentStore.getState();
    store.setSubRun(update.subagentId, {
      projectId,
      ...(parentSessionId ? { parentSessionId } : {}),
      role: update.role,
      intent: update.intent,
      phase: update.phase,
      ...(update.tool ? { tool: update.tool } : {}),
      ...(update.targetNodeIds?.length ? { targetNodeIds: update.targetNodeIds } : {}),
      ...(update.say ? { say: update.say } : {}),
      ...(update.summary ? { summary: update.summary } : {}),
    });
    if (update.phase === 'done' || update.phase === 'error' || update.phase === 'stopped') {
      setTimeout(() => {
        const current = useCanvasAgentStore.getState().subRuns[update.subagentId];
        if (current && (current.phase === 'done' || current.phase === 'error' || current.phase === 'stopped')) useCanvasAgentStore.getState().setSubRun(update.subagentId, null);
      }, linger);
    }
  };
}

export async function runPlannedDelegation(input: {
  projectId: string;
  goal?: string;
  /** 批级共享背景：没写 context 的子任务都带上它（学 oh-my-pi task 的 context）。 */
  context?: string;
  tasks: ReadonlyArray<SubagentTaskSpec & { dependsOn?: readonly string[] }>;
  signal?: AbortSignal;
  confirm: (summary: string, request?: AgentConfirmRequest) => Promise<AgentConfirmVerdict>;
  getApproval?: () => ApprovalContext;
  model: SubagentModelClient | null;
  getProject: () => WorkflowProject;
  commitProject: (next: WorkflowProject) => void;
  budgetCapUsd?: number;
  quotaCap?: number;
  /** 派发这批子 Agent 的父会话：子 Agent 的写入各自署名（ChangeSet.agent），任务卡记下 parentSessionId。 */
  getParentAttribution?: () => SubagentParentAttribution | undefined;
}) {
  const batch = nanoid(6);
  const steps: SubagentPlanStep[] = input.tasks.map((task, index) => ({
    id: task.id || `step-${index + 1}`,
    role: String(task.role || `子 Agent ${index + 1}`).trim(),
    intent: String(task.intent || '').trim(),
    dependsOn: [...(task.dependsOn || [])].map(String),
    maxTier: task.maxTier === 'write' ? 'write' : 'read',
  }));
  const ids = new Set(steps.map(step => step.id));
  if (ids.size !== steps.length) return { ok: false, isError: true, message: '子任务 id 有重复，计划没法排依赖。' };
  const unknown = steps.flatMap(step => step.dependsOn.filter(dep => !ids.has(dep)));
  if (unknown.length) return { ok: false, isError: true, message: `dependsOn 里有不存在的子任务：${[...new Set(unknown)].join(', ')}` };
  const plan = planDynamicConcurrency(steps.map(step => ({ taskId: step.id, dependsOn: step.dependsOn })), { quotaCap: input.quotaCap ?? 3 });
  if (!plan.valid) return { ok: false, isError: true, message: plan.error || '计划有循环依赖，没有派发。' };

  const sharedContext = String(input.context || '').trim();
  const goal = String(input.goal || '').trim() || steps.map(step => step.intent).join('；').slice(0, 40);
  const planArgs: SubagentPlanArgs = { goal, steps, layers: plan.dagLayers, concurrency: plan.recommendedConcurrency };
  const verdict = readConfirmVerdict(await input.confirm(`按计划派 ${steps.length} 个子 Agent：${goal}`, {
    kind: 'other',
    command: 'iris_delegate_subagent',
    tool: 'iris_delegate_subagent',
    args: { plan: planArgs },
    reason: `${plan.dagLayers.length} 步 · 最多同时 ${plan.recommendedConcurrency} 个 · 子 Agent 不会生成、不会删除${sharedContext ? ` · 共享背景：${sharedContext.slice(0, 60)}${sharedContext.length > 60 ? '…' : ''}` : ''}`,
  }));
  if (!verdict.approved) {
    return { ok: false, cancelled: true, message: verdict.message || '用户没有开始这个计划，没有派发任何子 Agent。', plan: planArgs };
  }

  const parent = input.getParentAttribution?.();
  const projectCoordinator = new CoalescedCanvasProjectCoordinator({
    getProject: input.getProject,
    commitProject: input.commitProject,
    ...(input.getParentAttribution ? { parentAttribution: input.getParentAttribution } : {}),
  });
  const subagentIds = new Map(steps.map(step => [step.id, input.tasks.find(task => task.id === step.id) ? step.id : `${step.id}-${batch}`]));
  const worker = createModelSubagentWorker({
    model: input.model,
    getProject: () => projectCoordinator.getLatestProject(),
    ...(input.getApproval ? { getApproval: input.getApproval } : {}),
    approve: async request => readConfirmVerdict(await input.confirm(request.summary, {
      kind: request.hardGate === 'delete' ? 'destructive' : 'other',
      command: `subagent.${request.tool}`,
      args: request.args,
      tier: request.tier,
      reason: `子 Agent「${request.role}」想${request.summary.split('：').slice(1).join('：') || request.tool}`,
    })).approved,
    onProgress: subRunProgressReporter(input.projectId, undefined, parent?.sessionId),
    registerStop: registerSubRunStop,
  });
  const summaries = new Map<string, string>();
  /** 被卡片上的「停止」单独停掉的子任务（结果写 cancelled，不算出错）。 */
  const stopped = new Set<string>();
  const partial = new Set<string>();
  const coordinatorTasks: CoordinatorSubTaskSpec[] = steps.map(step => {
    const source = input.tasks.find(task => (task.id || '') === step.id) || input.tasks[steps.indexOf(step)];
    return {
      taskId: step.id,
      title: step.intent,
      role: step.role,
      dependsOn: step.dependsOn,
      contextNodeIds: [...(source?.targetNodeIds || [])],
      strategies: [{
        name: 'model-subagent',
        tier: 'model-adapter',
        execute: async ctx => {
          const upstream = step.dependsOn.map(dep => summaries.get(dep)).filter(Boolean);
          const task: SubagentTaskSpec = {
            ...(source || {}),
            id: subagentIds.get(step.id)!,
            role: step.role,
            intent: upstream.length ? `${step.intent}\n上游已经做完：\n${upstream.map(line => `- ${line}`).join('\n')}` : step.intent,
            maxTier: step.maxTier,
            ...(source?.context || sharedContext ? { context: source?.context || sharedContext } : {}),
          };
          try {
            const outcome = await worker({
              subagentId: task.id!,
              task,
              signal: input.signal && !input.signal.aborted ? anySignal(input.signal, ctx.signal) : ctx.signal,
              loopGuard: new AgentLoopGuard(),
              commitOps: (ops, expectedRevision) => projectCoordinator.submitOperations({
                agentId: task.id!,
                mutationId: `${task.id}_${nanoid(6)}`,
                expectedRevision: expectedRevision ?? projectCoordinator.currentRevision(),
                ops,
                role: step.role,
              }),
            });
            if (outcome.incomplete) partial.add(step.id);
            summaries.set(step.id, `${step.role}：${outcome.incomplete ? '（未完成）' : ''}${outcome.summary}`);
            return { ok: true, output: outcome.summary, producedAssetIds: [...(outcome.affectedNodeIds || [])] };
          } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') stopped.add(step.id);
            return { ok: false, recoverable: false, error: error instanceof Error ? error.message : String(error) };
          }
        },
      }],
    };
  });
  const run = await defaultAgentCoordinator.runGoal({ projectId: input.projectId, title: goal, tasks: coordinatorTasks, budgetCapUsd: input.budgetCapUsd, quotaCap: plan.recommendedConcurrency });
  const results = steps.map(step => {
    const record = run.tasks.find(item => item.taskId === step.id);
    const status = record?.status === 'completed' ? (partial.has(step.id) ? 'partial' : 'done') : record?.status === 'cancelled' || stopped.has(step.id) ? 'cancelled' : 'error';
    const summary = status === 'done' || status === 'partial' ? String(run.outputs[step.id] ?? '已完成') : record?.error || '没有完成';
    return { id: step.id, subagentId: subagentIds.get(step.id)!, role: step.role, intent: step.intent, status, summary, affectedNodeIds: record?.producedAssetIds || [] };
  });
  return {
    ok: run.ok && results.every(item => item.status === 'done' || item.status === 'partial'),
    goalId: run.goal.goalId,
    plan: { layers: plan.dagLayers, concurrency: plan.recommendedConcurrency, rationale: plan.rationale },
    collapsedReceipts: results.map(item => `[${item.status.toUpperCase()}] ${item.role} · ${item.summary.replace(/\s+/g, ' ').slice(0, 140)}`),
    results,
  };
}

function anySignal(a: AbortSignal, b: AbortSignal): AbortSignal {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (a.aborted || b.aborted) controller.abort();
  a.addEventListener('abort', abort, { once: true });
  b.addEventListener('abort', abort, { once: true });
  return controller.signal;
}
