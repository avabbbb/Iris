// 总管计划卡的数据形状与人话（无依赖，确认卡与规划器共用；2026-12-08，差距报告 A1 · P3）。

/** 计划卡上的一步（AgentConfirmCard 读 request.args.plan.steps）。 */
export interface SubagentPlanStep {
  id: string;
  role: string;
  intent: string;
  dependsOn: string[];
  maxTier: 'read' | 'write';
}

export interface SubagentPlanArgs {
  goal: string;
  steps: SubagentPlanStep[];
  /** 依赖分层：同一层可以同时做。 */
  layers: string[][];
  concurrency: number;
}

const circled = (index: number) => '①②③④⑤⑥⑦⑧⑨⑩'[index] || `${index + 1}.`;

/** 计划卡的人话：「① 分镜 · 拆 3 个镜头」「② 文案 · 写旁白（等 ①）」。 */
export function describePlanStep(step: SubagentPlanStep, steps: readonly SubagentPlanStep[]) {
  const index = steps.findIndex(item => item.id === step.id);
  const waits = step.dependsOn.map(id => steps.findIndex(item => item.id === id)).filter(i => i >= 0).map(circled);
  return `${circled(index)} ${step.role} · ${step.intent}${waits.length ? `（等 ${waits.join(' ')}）` : ''}`;
}

