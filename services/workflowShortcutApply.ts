import {
  resolveShortcutRequest,
  SlashShortcutError,
  type ShortcutRequestInput,
  type SlashShortcutPlacement,
} from '../components/workflow/slashShortcuts';
import type { WorkflowNode } from '../components/workflow/types';
import type { UserApiKey } from '../types';
import { planWorkflowGenerate, WorkflowGenerateError, type GeneratePlan } from './workflowGenerateCommand';

export interface ShortcutApplyInput extends ShortcutRequestInput {
  mutationId: string;
  keys: UserApiKey[];
  place: (node: WorkflowNode, upstreamIds: string[]) => { x: number; y: number };
  createId?: () => string;
}

export interface ShortcutApplyPlan {
  scene: string;
  placement: SlashShortcutPlacement;
  nodeId: string;
  created: boolean;
  sourceIds: string[];
  grid?: { rows: number; cols: number };
  plan: GeneratePlan;
}

/**
 * 纯函数：快捷工具 → 一个 ChangeSet 的文档操作（新建/复用一个生成节点、连参考、写 Prompt Bar、count=1）。
 * 模型选择、@chip 文档、能力校验全部复用 planWorkflowGenerate，与 workflow.generate 同一条路。
 */
export function buildShortcutApplyOps(input: ShortcutApplyInput): ShortcutApplyPlan {
  const request = resolveShortcutRequest(input);
  let plan: GeneratePlan;
  try {
    plan = planWorkflowGenerate({
      nodes: input.nodes,
      connections: input.connections,
      args: request.generateArgs,
      mutationId: input.mutationId,
      keys: input.keys,
      place: input.place,
      createId: input.createId,
    });
  } catch (cause) {
    if (cause instanceof WorkflowGenerateError) throw new SlashShortcutError(cause.code, cause.message, cause.details);
    throw cause;
  }
  return {
    scene: input.shortcut.scene,
    placement: request.placement,
    nodeId: plan.nodeId,
    created: plan.created,
    sourceIds: request.sourceIds,
    ...(input.shortcut.grid ? { grid: input.shortcut.grid } : {}),
    plan,
  };
}
