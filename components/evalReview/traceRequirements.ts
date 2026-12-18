// 轨迹顶部「任务要求」与「没做到的要求」只从这一处算：facts.constraints 叠上同一次评分的 trace.checks。
// 以前事实条只数一部分检查（漏了 chat.links_domain 等），会出现「4 条都做到」而检查其实没过。
import type { EvalTrace, EvalTraceFacts } from '../../types/evalTrace';

export type RequirementRow = EvalTraceFacts['constraints'][number];

export function requirementRows(trace: Pick<EvalTrace, 'facts' | 'checks'>): RequirementRow[] {
  const rows = new Map<string, RequirementRow>();
  for (const entry of trace.facts?.constraints ?? []) rows.set(entry.id, { ...entry });
  const checks = trace.checks ?? { passed: [], failed: [] };
  for (const name of checks.passed ?? []) {
    const row = rows.get(name);
    if (row) row.kept = true;
    else rows.set(name, { id: name, label: name.split('#')[0], kept: true });
  }
  for (const failure of checks.failed ?? []) {
    const row = rows.get(failure.name) ?? { id: failure.name, label: failure.name.split('#')[0], kept: false };
    row.kept = false;
    if (failure.detail && !row.detail) row.detail = failure.detail;
    rows.set(failure.name, row);
  }
  return [...rows.values()];
}

export function requirementSummary(rows: RequirementRow[]) {
  const broken = rows.filter(row => row.kept === false);
  const kept = rows.filter(row => row.kept === true).length;
  return { kept, broken, decidable: kept + broken.length, human: rows.filter(row => row.kept === null).length };
}
