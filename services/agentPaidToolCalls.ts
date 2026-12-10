/**
 * 一次 Agent 工具调用是否可能已经花了钱（提交了付费生成 / 建了服务商任务）。
 *
 * 口径与审批闸同一份：toolApprovalFor(command, args).hardGate === 'spend'（付费生成、调用 AI 服务的节点工具、
 * 整组运行、执行 BYOK 适配器）；iris_task_start 按它包装的命令判断。用途：错误卡「重试」——失败的那一轮里已经
 * 提交过付费调用时不能整轮重发，否则 Agent 很可能再生成一次（自动审批下就是真的重复扣费）。
 *
 * 不知道参数时（旧快照没有记录）按最坏情况：只要这个命令在某种参数下会花钱，就当作可能已花钱。
 */
import { getAgentToolSpecs } from '../tools/iris/agent-tools.js';
import { toolApprovalFor } from './agentToolPolicy';

let commandByToolName: Map<string, string> | null = null;

/** iris_* 工具名（含别名）→ 命令面命令；内核自带工具（iris_canvas_layout 等）没有命令，原样返回工具名。 */
export function agentToolCommand(toolName: string): string {
  if (!commandByToolName) {
    commandByToolName = new Map();
    for (const spec of getAgentToolSpecs('builtin') as unknown as Array<{ name: string; command: string; aliases?: readonly string[]; legacyNames?: readonly string[] }>) {
      commandByToolName.set(spec.name, spec.command);
      for (const alias of [...(spec.aliases || []), ...(spec.legacyNames || [])]) commandByToolName.set(alias, spec.command);
    }
  }
  return commandByToolName.get(toolName) ?? toolName;
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** 不知道参数时用来试探「有没有哪种参数会花钱」的几组参数（run=true、执行适配器、节点工具的付费子工具）。 */
const WORST_CASE_ARGS: ReadonlyArray<Record<string, unknown>> = [
  {},
  { run: true },
  { action: 'execute_model_adapter' },
];

function spends(command: string, args: Record<string, unknown>): boolean {
  try {
    return toolApprovalFor(command, args).hardGate === 'spend';
  } catch {
    return true;
  }
}

/** 节点工具族（workflow.image.tool 等）：参数里的 tool 决定是否付费；不知道参数时按会付费算。 */
function isNodeToolFamily(command: string): boolean {
  return /^workflow\.(image|video|audio)\.tool$/.test(command) || command === 'workflow.node.tool';
}

/**
 * 这次调用（工具名 + 参数）是否可能花钱。args 为 undefined 表示不知道参数，按最坏情况判断。
 */
export function toolCallMaySpend(toolName: string | undefined, args?: unknown): boolean {
  // 没有工具名的工具卡无从判断：宁可当作花过钱（只影响能不能整轮重试）。
  if (!toolName) return true;
  const command = agentToolCommand(toolName);
  if (command === 'agent.task.start') {
    if (!isRecord(args)) return true;
    const target = String(args.command || '');
    const inner = isRecord(args.args) ? args.args : undefined;
    if (!target) return true;
    return inner ? spends(target, inner) : WORST_CASE_ARGS.some(probe => spends(target, probe)) || isNodeToolFamily(target);
  }
  if (isRecord(args)) return spends(command, args);
  return WORST_CASE_ARGS.some(probe => spends(command, probe)) || isNodeToolFamily(command);
}
