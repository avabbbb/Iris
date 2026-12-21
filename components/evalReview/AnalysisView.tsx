// 评测工作台 → 分析 / 实验 (eval phase 1, 2026-12-20). Read-only views over files the offline scripts write into
// eval/review-data/ (types/evalAnalysis.ts): how much has really been checked (覆盖), whether the checks see each
// injected fault (评测器检查), the analyst's failure records (失败分析), and the experiment plan / per-arm results (实验).
// Wording: 「检查」, never 评分 / 打分; no 1–5 scale and no aggregate score. Same panels, stats, tables and tags as 进度.
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import type {
  EvalAnalysisData,
  EvalExperimentArmMetrics,
  EvalExperimentGate,
  EvalExperimentPlan,
  EvalExperimentReport,
  EvalFailureLayer,
  EvalFailureRecord,
  EvalMutationRow,
} from '../../types/evalAnalysis';

export const LAYER_LABELS: Record<EvalFailureLayer, string> = {
  agent: 'Agent', skill: '技能', tools: '工具', runtime: '运行环境', context: '上下文', memory: '记忆', generation: '生成', evaluator: '评测器',
};
const SEVERITY_LABELS = { high: '严重', medium: '一般', low: '轻' } as const;
const CONFIDENCE_LABELS = { high: '把握大', medium: '把握中', low: '把握小' } as const;
const LAYER_NAMES: Record<string, string> = { code: '代码', judge: 'Judge', human: '人' };

const num = (value: number | null | undefined) => (value === null || value === undefined ? '—' : value.toLocaleString('zh-CN'));
const pct = (value: number | null | undefined) => (value === null || value === undefined ? '—' : `${Math.round(value * 1000) / 10}%`);
const signed = (value: number | null | undefined, asPct = true) => {
  if (value === null || value === undefined) return '—';
  const text = asPct ? `${Math.round(Math.abs(value) * 1000) / 10}%` : Math.abs(value).toLocaleString('zh-CN');
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : asPct ? '0%' : '0';
};

function Missing({ command, what }: { command: string; what: string }) {
  return <p className="evr__muted">还没有{what}。在 Iris 仓库里运行 <code className="evr__code">{command}</code>（零模型调用），刷新后出现在这里。</p>;
}

function Panel({ id, title, children, aside }: { id: string; title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="evr-panel" aria-labelledby={id} data-testid={id}>
      <div className="evr-panel__head">
        <h2 id={id} className="evr-panel__title">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- 分析
export function AnalysisView({ data, devServer }: { data: EvalAnalysisData | null; devServer: boolean }) {
  if (!devServer) {
    return (
      <div className="evr__empty" data-testid="evr-analysis">
        <p><strong>分析只在本地开发服务里看得到。</strong></p>
        <p>覆盖、评测器检查和失败分析都是离线脚本写在 <code className="evr__code">eval/review-data/</code> 里的文件；在 Iris 仓库里 <code className="evr__code">npm run dev</code> 打开工作台就能看到。</p>
      </div>
    );
  }
  const coverage = data?.coverage?.coverage ?? null;
  const matrix = data?.mutation?.matrix ?? null;
  const failures = data?.failures ?? null;
  return (
    <div className="evr-progress" data-testid="evr-analysis">
      <Panel id="evr-coverage" title="覆盖">
        {coverage ? <CoverageBlock coverage={coverage} /> : <Missing command="npm run eval:coverage" what="覆盖数据" />}
      </Panel>
      <Panel id="evr-evaluator" title="评测器检查" aside={data?.mutation?.mutants ? <span className="evr-count">{num(data.mutation.mutants)} 个变体 · {num(data.mutation.tasks ?? null)} 条任务</span> : null}>
        {matrix ? <EvaluatorTable rows={matrix} /> : <Missing command="npm run eval:mutation" what="评测器检查" />}
      </Panel>
      <Panel id="evr-failures" title="失败分析" aside={failures ? <span className="evr-count">{failures.records.length} 类{failures.rejected.length ? ` · ${failures.rejected.length} 条没有证据，已拒收` : ''}</span> : null}>
        {failures ? <FailureList records={failures.records} /> : <Missing command="npm run eval:analyze" what="失败分析" />}
      </Panel>
    </div>
  );
}

function CoverageBlock({ coverage }: { coverage: NonNullable<EvalAnalysisData['coverage']>['coverage'] }) {
  return (
    <>
      <div className="evr-stats" data-testid="evr-coverage-stats">
        <div className="evr-stat"><span className="evr-stat__num">{num(coverage.tasks)}</span><span className="evr-stat__label">任务</span></div>
        <div className="evr-stat"><span className="evr-stat__num">{num(coverage.programmaticPass)}</span><span className="evr-stat__label">代码检查通过</span></div>
        <div className="evr-stat" data-verdict="unknown"><span className="evr-stat__num">{num(coverage.tasksWithPending)}</span><span className="evr-stat__label">有待检查项的任务</span></div>
        <div className="evr-stat" data-verdict="unknown"><span className="evr-stat__num">{num(coverage.pendingItems)}</span><span className="evr-stat__label">待检查的必过项</span></div>
        <div className="evr-stat"><span className="evr-stat__num">{num(coverage.realRuns)}</span><span className="evr-stat__label">真实运行</span></div>
      </div>
      <p className="evr-analysis__line" data-testid="evr-not-evaluated">
        <span className="evr-tag evr-tag--pending">未完成评测</span>
        {num(coverage.notFullyEvaluated)} 条任务还有必过项没人检查，不算通过；每个必过项都通过的只有 {num(coverage.verifiedPass)} 条。
      </p>
      <p className="evr__muted">{coverage.replies ? `回复：${coverage.replies}` : ''}{coverage.set ? ` · 集合：${coverage.set}` : ''}{coverage.realRuns ? '' : ' · 还没有真实模型运行，这些数字只说明评测本身。'}</p>
    </>
  );
}

function layerList(expected: Record<string, number>) {
  return Object.entries(expected).map(([layer, count]) => `${LAYER_NAMES[layer] ?? layer} ${count}`).join('、');
}

function EvaluatorTable({ rows }: { rows: EvalMutationRow[] }) {
  return (
    <>
      <p className="evr__muted">给好回复注入一处故障，看检查能不能发现。「之前」是 Phase 1 之前的检查和读法；漏掉 = 照样通过。变体只说明评测看不看得见，不代表 Iris 真实出错的频率。</p>
      <div className="evr-table-wrap">
        <table className="evr-table evr-table--evidence" data-testid="evr-evaluator-table">
          <thead><tr><th scope="col">变体</th><th scope="col">个数</th><th scope="col">该由</th><th scope="col">之前漏掉</th><th scope="col">抓到</th><th scope="col">留给 Judge / 人</th><th scope="col">漏掉</th><th scope="col" className="evr-table__text">证据</th></tr></thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.type} data-missed={row.current.missed > 0 ? 'true' : undefined}>
                <th scope="row">{row.name}</th>
                <td>{num(row.applicable)}</td>
                <td>{layerList(row.expectedLayer)}</td>
                <td>{num(row.before.missed)}</td>
                <td>{num(row.current.caught)}</td>
                <td>{num(row.current.pending)}</td>
                <td className={row.current.missed ? 'evr-table__bad' : undefined}>{num(row.current.missed)}</td>
                <td className="evr-table__text">{row.example ? `${row.example.taskId}：${row.example.note}${row.example.evidence[0] ? ` → ${row.example.evidence[0].detail ?? row.example.evidence[0].name}` : ''}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function FailureList({ records }: { records: EvalFailureRecord[] }) {
  if (!records.length) return <p className="evr__muted">没有失败记录。</p>;
  const mockOnly = records.some(record => record.sources.every(source => source === 'mock'));
  return (
    <>
      {mockOnly && <p className="evr__muted">只来自 mock 回放的类：说明检查能抓到这类错，不说明 Iris 真的这么错。根因一栏都是假设，要人看轨迹确认。</p>}
      <ol className="evr-failures" data-testid="evr-failure-list">
        {records.map(record => (
          <li key={record.id}>
            <details className="evr-failure">
              <summary className="evr-failure__head">
                <span className="evr-failure__title">{record.failure_mode}</span>
                <span className="evr-item__tags">
                  <span className="evr-tag">{LAYER_LABELS[record.layer] ?? record.layer}</span>
                  <span className={record.severity === 'high' ? 'evr-tag evr-tag--warn' : 'evr-tag'}>{SEVERITY_LABELS[record.severity]}</span>
                  <span className="evr-tag">{CONFIDENCE_LABELS[record.confidence]}</span>
                </span>
                <span className="evr-count">{num(record.count)}</span>
                <ChevronDown className="evr-collapse__chev" size={14} aria-hidden="true" />
              </summary>
              <dl className="evr-failure__body">
                <div><dt>看到的</dt><dd><ul>{record.observed.map(line => <li key={line}>{line}</li>)}</ul></dd></div>
                <div><dt>证据</dt><dd><ul>{record.evidence.slice(0, 6).map((entry, at) => (
                  <li key={`${entry.traceId ?? entry.taskId ?? 'e'}-${at}`}>
                    <span className="evr-failure__ref">{[entry.taskId, entry.stepId ? `步骤 ${entry.stepId}` : null, entry.check].filter(Boolean).join(' · ')}</span>
                    {entry.quote}
                  </li>
                ))}</ul></dd></div>
                <div><dt>假设</dt><dd>{record.root_cause_hypothesis}</dd></div>
                <div><dt>建议</dt><dd>{record.suggested_fix}</dd></div>
                <div><dt>回归用例</dt><dd>{[record.regression_case.taskId, record.regression_case.keep].filter(Boolean).join('：')}</dd></div>
                {record.confidenceNote && <div><dt>说明</dt><dd>{record.confidenceNote}</dd></div>}
              </dl>
            </details>
          </li>
        ))}
      </ol>
    </>
  );
}

// ---------------------------------------------------------------- 实验
export function ExperimentView({ data, devServer }: { data: EvalAnalysisData | null; devServer: boolean }) {
  if (!devServer) {
    return (
      <div className="evr__empty" data-testid="evr-experiment">
        <p><strong>实验只在本地开发服务里看得到。</strong></p>
        <p>实验计划和每臂结果是 <code className="evr__code">npm run eval:experiment</code> 写在 <code className="evr__code">eval/review-data/</code> 里的文件；在 Iris 仓库里 <code className="evr__code">npm run dev</code> 打开工作台就能看到。</p>
      </div>
    );
  }
  const plan = data?.experimentPlan ?? null;
  const report = data?.experimentReport ?? null;
  return (
    <div className="evr-progress" data-testid="evr-experiment">
      <Panel id="evr-exp-plan" title="计划" aside={plan ? <span className="evr-count">{plan.model} · {plan.tasks} 条 × k={plan.k} · 没有发出任何请求</span> : null}>
        {plan ? <PlanTable plan={plan} /> : <Missing command="npm run eval:experiment -- plan eval/experiments/phase1-pilot.json" what="实验计划" />}
      </Panel>
      <Panel id="evr-exp-arms" title="各臂结果" aside={report ? <span className="evr-count">{report.source === 'mock' ? 'mock 回放' : '真实运行'}</span> : null}>
        {report ? <ArmTable report={report} /> : <Missing command="npm run eval:experiment -- report eval/experiments/phase1-pilot.json" what="实验结果" />}
      </Panel>
      {report?.gate ? (
        <Panel id="evr-exp-gate" title="质量门" aside={<span className="evr-count">对照 {armLabel(report, report.gate.baseline)} · ε = {gatePoints(report.gate.epsilon)}</span>}>
          <GateTable report={report} gate={report.gate} />
        </Panel>
      ) : null}
      {report?.arms?.some(arm => arm.attention) ? (
        <Panel id="evr-exp-attention" title="注意力">
          <AttentionTable report={report} />
        </Panel>
      ) : null}
      {report?.comparisons?.length ? (
        <Panel id="evr-exp-diff" title="臂间对比">
          <ComparisonList report={report} />
        </Panel>
      ) : null}
    </div>
  );
}

function PlanTable({ plan }: { plan: EvalExperimentPlan }) {
  return (
    <div className="evr-table-wrap">
      <table className="evr-table" data-testid="evr-plan-table">
        <thead><tr><th scope="col">臂</th><th scope="col">开关</th><th scope="col">试次</th><th scope="col">模型调用</th><th scope="col">输入 token</th><th scope="col">其中没命中缓存</th><th scope="col">输出 token</th><th scope="col">合计</th></tr></thead>
        <tbody>
          {plan.arms.map(arm => (
            <tr key={arm.arm}><th scope="row">{arm.arm}</th><td>{arm.switches}</td><td>{num(arm.trials)}</td><td>{num(arm.modelCalls)}</td><td>{num(arm.promptTokens)}</td><td>{num(arm.uncachedPromptTokens)}</td><td>{num(arm.completionTokens)}</td><td>{num(arm.totalTokens)}</td></tr>
          ))}
          <tr><th scope="row">全部</th><td /><td>{num(plan.total.trials)}</td><td /><td>{num(plan.total.promptTokens)}</td><td /><td>{num(plan.total.completionTokens)}</td><td>{num(plan.total.totalTokens)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function costCell(metrics: EvalExperimentArmMetrics) {
  if (!metrics.costMeasured) return '没量';
  const value = metrics.costPerAccepted ?? metrics.costPerSuccess;
  return value === null || value === undefined ? '—' : `¥${value}`;
}

const armLabel = (report: EvalExperimentReport, id: string) => report.arms.find(arm => arm.id === id)?.label ?? id;
const gatePoints = (epsilon: number | null) => (epsilon === null ? '没有预设' : `${Math.round(epsilon * 1000) / 10} 个百分点`);
const GATE_TAG: Record<string, string> = { valid: 'evr-tag--dim', 'cost-quality': 'evr-tag--warn', 'not-optimization': 'evr-tag--warn', 'margin-changed': 'evr-tag--warn' };
const RESOURCE_LABELS: Record<string, string> = { cost: '花费', tokens: 'token', estimate: 'token（计划估算，没量）' };

function interval(entry: EvalExperimentGate['arms'][number]) {
  if (!entry.ci || entry.ci[0] === null || entry.ci[1] === null) return '—';
  return `${signed(entry.deltaQ ?? null)}（${signed(entry.ci[0])} ~ ${signed(entry.ci[1])}）`;
}

function GateTable({ report, gate }: { report: EvalExperimentReport; gate: EvalExperimentGate }) {
  const locked = gate.lockedEpsilon === null ? '这批结果在质量门之前生成，没有锁定记录' : `运行时已锁定 ε = ${gatePoints(gate.lockedEpsilon)}`;
  return (
    <>
      {gate.note ? (
        <p className="evr-analysis__line" data-testid="evr-gate-mock">
          <span className="evr-tag evr-tag--mock">示例</span>
          结果是 mock 回放、资源是计划估算：这些结论只说明质量门能跑通，不说明 Iris，也不说明开关的作用。
        </p>
      ) : null}
      <div className="evr-table-wrap">
        <table className="evr-table" data-testid="evr-gate-table">
          <thead><tr><th scope="col">臂</th><th scope="col">通过 / 分配</th><th scope="col">ΔQ（95% 区间）</th><th scope="col">每次分配的资源</th><th scope="col">资源变化</th><th scope="col">结论</th></tr></thead>
          <tbody>
            {gate.arms.map(entry => (
              <tr key={entry.arm}>
                <th scope="row">{entry.label}</th>
                <td>{num(entry.accepted)} / {num(entry.assigned)}{entry.notRun ? `（${num(entry.notRun)} 次没跑）` : ''}</td>
                <td>{entry.verdict === 'baseline' ? '—' : interval(entry)}</td>
                <td>{entry.resource.perAssigned === null ? '没量' : `${num(entry.resource.source === 'cost' ? entry.resource.perAssigned : Math.round(entry.resource.perAssigned))} ${RESOURCE_LABELS[entry.resource.source ?? ''] ?? ''}`}</td>
                <td>{entry.verdict === 'baseline' ? '—' : signed(entry.resourceRelative ?? null)}</td>
                <td><span className={`evr-tag ${GATE_TAG[entry.verdict] ?? ''}`.trim()} title={entry.verdictNote}>{entry.verdictLabel}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="evr__muted">
        Q = 通过的试次 / 分配的试次（{report.tasks} 条 × k={report.k}）；没跑、被拦、未完成评测都算没通过，丢掉难题不会让数字变好看。
        ΔQ 用同一批任务配对重抽 {num(gate.bootstrap.resamples)} 次（种子 {gate.bootstrap.seed}）。只有区间下限高于 −ε 且资源更少（或质量明显更好且资源不多）才算有效优化。{locked}。
      </p>
    </>
  );
}

function AttentionTable({ report }: { report: EvalExperimentReport }) {
  const params = report.arms.find(arm => arm.attention)?.attention?.params;
  return (
    <>
      <div className="evr-table-wrap">
        <table className="evr-table" data-testid="evr-attention-table">
          <thead><tr><th scope="col">臂</th><th scope="col">注意力（分钟）</th><th scope="col">读</th><th scope="col">写</th><th scope="col">切换</th><th scope="col">每注意力小时通过</th><th scope="col">提问</th></tr></thead>
          <tbody>
            {report.arms.map(arm => (
              <tr key={arm.id}>
                <th scope="row">{arm.label}</th>
                <td>{num(arm.attention?.minutes ?? null)}</td>
                <td>{num(arm.attention?.readMinutes ?? null)}</td>
                <td>{num(arm.attention?.writeMinutes ?? null)}</td>
                <td>{num(arm.attention?.switchMinutes ?? null)}</td>
                <td>{num(arm.attention?.acceptedPerAttentionHour ?? null)}</td>
                <td>{pct(arm.attention?.askRate ?? null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {params ? (
        <p className="evr__muted">
          把用户要读的字（回复气泡 + 卡片上的字）和要写的追问换算成分钟：读 {params.readTokensPerMin} token / 分钟，写 {params.writeTokensPerMin} token / 分钟，每回到会话一次 {params.switchSeconds} 秒。token 是估算（中文一字一个，其余四个字符一个），不是 o200k_base。现在的评测是单轮、没有模拟用户，所以「写」是 0；提问只体现在提问率里。
        </p>
      ) : null}
    </>
  );
}

function ArmTable({ report }: { report: EvalExperimentReport }) {
  return (
    <>
      {report.source === 'mock' && (
        <p className="evr-analysis__line" data-testid="evr-exp-mock">
          <span className="evr-tag evr-tag--mock">示例</span>
          每臂回放的是写好的 mock 回复，只用来跑通报告；这些数字不说明 Iris，也不说明开关的作用。{report.status ? `状态：${report.status}` : ''}
        </p>
      )}
      <div className="evr-table-wrap">
        <table className="evr-table" data-testid="evr-arm-table">
          <thead><tr><th scope="col">臂</th><th scope="col">试次</th><th scope="col">Pass@1</th><th scope="col">Pass^{report.k}</th><th scope="col">未完成评测</th><th scope="col">虚报完成</th><th scope="col">提问</th><th scope="col">需要介入</th><th scope="col">每个通过的花费</th><th scope="col">延迟 p50</th></tr></thead>
          <tbody>
            {report.arms.map(arm => (
              <tr key={arm.id}>
                <th scope="row">{arm.label}</th>
                <td>{num(arm.metrics.executed)}</td>
                <td>{pct(arm.metrics.passAt1)}</td>
                <td>{pct(arm.metrics.passPowK)}</td>
                <td>{pct(arm.metrics.notFullyEvaluated ?? null)}</td>
                <td>{pct(arm.metrics.falseSuccessRate)}</td>
                <td>{pct(arm.metrics.askRate)}</td>
                <td>{pct(arm.metrics.interventionRate)}</td>
                <td>{costCell(arm.metrics)}</td>
                <td>{arm.metrics.latencyMsP50 === null ? '—' : `${num(arm.metrics.latencyMsP50)} ms`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="evr__muted">Pass@1 只算每个必过项都通过的试次；未完成评测的不算通过。Pass^{report.k} = 同一任务 {report.k} 次都通过。每个通过的花费 = 所有试次（含没通过、被拦的）的花费 ÷ 通过的试次。</p>
    </>
  );
}

function ComparisonList({ report }: { report: EvalExperimentReport }) {
  const label = (id: string) => report.arms.find(arm => arm.id === id)?.label ?? id;
  return (
    <ol className="evr-failures" data-testid="evr-comparisons">
      {report.comparisons.map(entry => (
        <li key={`${entry.a}-${entry.b}`}>
          <details className="evr-failure">
            <summary className="evr-failure__head">
              <span className="evr-failure__title">{label(entry.a)} → {label(entry.b)}</span>
              <span className="evr-item__tags">
                <span className="evr-tag">Pass@1 {signed(entry.diff.passAt1)}</span>
                <span className="evr-tag">虚报完成 {signed(entry.diff.falseSuccessRate)}</span>
              </span>
              <span className="evr-count">{entry.flipped} 条翻转</span>
              <ChevronDown className="evr-collapse__chev" size={14} aria-hidden="true" />
            </summary>
            <ul className="evr-failure__examples">
              {entry.examples.slice(0, 4).map(example => (
                <li key={example.taskId}>
                  <span className="evr-failure__ref">{example.taskId}</span>
                  <span>{label(example.before.arm)}：{example.before.reply}</span>
                  <span>{label(example.after.arm)}：{example.after.reply}{example.after.failed.length ? `（没过：${example.after.failed.join('、')}）` : ''}</span>
                </li>
              ))}
            </ul>
          </details>
        </li>
      ))}
    </ol>
  );
}
