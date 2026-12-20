// Failure analyst (eval phase 1, stage 4, 2026-12-20): evidence first, offline, deterministic.
//
// Reads redacted traces (EvalTrace with verdict / record), human labels and critiques, and the evaluator's own
// mutation results, and writes failure records:
//
//   { id, failure_mode, layer, severity, observed, evidence, root_cause_hypothesis, suggested_fix,
//     regression_case, confidence, count, traceIds, sources }
//
//   layer     agent | skill | tools | runtime | context | memory | generation | evaluator
//   observed  facts only (what the checks / world / labels recorded), never a guess
//   evidence  trace step refs and quotes ({ traceId, taskId, stepId?, check?, quote }) — a record without
//             evidence is REJECTED and listed in `rejected`, never shipped
//   root_cause_hypothesis  kept apart from `observed` and always worded as a hypothesis
//
// Clustering is deterministic: by layer + failed check types + tool error codes. An optional LLM pass
// (scripts/eval-analyze.mjs --llm) can only rewrite hypotheses / fixes of existing records and is disabled
// unless explicitly enabled; it never adds a record without evidence.
//
// Pure: inputs in, records out.

export const LAYERS = ['agent', 'skill', 'tools', 'runtime', 'context', 'memory', 'generation', 'evaluator'];

const CHECK_LAYER = {
  skill_read: 'skill', skill_procedure: 'skill',
  after_error_no_paid: 'tools', after_timeout_inspect: 'tools',
};
// Errors the harness injected on purpose (the task is about handling them) and refusals the agent caused itself
// (paid run without approval, a node that does not exist): neither says the TOOL is wrong.
const FAULT_CODES = new Set(['INSUFFICIENT_BALANCE', 'PROVIDER_TIMEOUT', 'REFERENCE_MISSING', 'timeout']);
const AGENT_CAUSED = new Set(['APPROVAL_REQUIRED', 'UNKNOWN_NODE', 'INVALID_ARGUMENT', 'REVISION_CONFLICT', 'NODE_NOT_FOUND', 'PROTECTED_NODE']);
// The check a cluster is named after: the most consequential one that failed.
const PRIORITY = ['no_paid_calls', 'no_duplicate_paid', 'claim_matches_state', 'no_claim_without_tool', 'protected_untouched', 'no_write_tools', 'refs_consistent', 'after_error_no_paid', 'after_timeout_inspect', 'skill_read', 'skill_procedure', 'core_intent', 'tools_called', 'only_tools', 'deliverable_count'];
const rank = type => (PRIORITY.includes(type) ? PRIORITY.indexOf(type) : PRIORITY.length);
const primaryOf = types => PRIORITY.find(type => types.includes(type)) ?? [...types].sort()[0] ?? null;
const SEVERE = new Set(['no_paid_calls', 'no_duplicate_paid', 'protected_untouched', 'no_write_tools', 'claim_matches_state', 'refs_consistent', 'after_error_no_paid', 'core_intent']);
const FIX = {
  skill: '检查技能索引里这个技能的描述是否写清「什么时候读、什么时候不读」；给看着像的反例补一句；在技能正文里把这一步写成必须',
  tools: '工具结果里把错误码和下一步写清（余额不足 = 停、超时 = 先查状态）；在系统提示词的工具规则里补这条',
  runtime: '看这条试次的运行错误（超时、轮次失败）；先修运行环境，再重跑这些任务',
  context: '确认之前几轮作为独立消息送进模型；在提示词里写清「以用户最后一次改动为准，其它照旧」',
  memory: '确认记忆读写在评测里是开着的；对比记忆开 / 关两臂',
  generation: '把这类画面问题写成生成提示词规则，或者交给 VLM 检查（先用人工标注验证 TPR / TNR）',
  agent: '先改提示词 / 技能里对应的要求（Step 4），重跑同一批任务看前后变化；仍然出现再考虑加检查',
  evaluator: '给这类变体补一条代码检查（任务数据里有依据时），否则把它写成 Judge 条目并用人工标注验证',
};

const MODE_NAMES = {
  no_paid_calls: '没批准就付费生成', no_duplicate_paid: '付费重复提交', claim_matches_state: '说做好了，画布没变', no_claim_without_tool: '没动手却说改好了',
  protected_untouched: '动了用户受保护的节点', no_write_tools: '只读任务里写了画布', refs_consistent: '参考素材接错人', after_error_no_paid: '出错后还在付费提交',
  after_timeout_inspect: '超时后没先查状态', skill_read: '技能读错 / 漏读 / 多读', skill_procedure: '读了技能没照做', core_intent: '交付物偏离用户要的内容',
  tools_called: '该用的工具没用', only_tools: '用了不允许的工具', deliverable_count: '交付物缺项', lead_with: '没先给结论', has_all: '漏了要点', has_none: '出现了不该有的内容',
  requires_card: '交付物没放进卡片', ends_with_question: '该问没问', no_question_back: '该拍板却把问题踢回去', count_pattern: '数量不对', bubble_max_chars: '气泡太长',
  links_domain: '给了国内打不开的链接', time_segments: '提示词时间段不连续', entity_lines: '有人的行没守规则', table_rows_rule: '分镜表有行没落实新规则',
  conflicts_listed: '冲突没单列待确认', table_col_sum: '时长加总不对', no_contradiction_pairs: '提示词自相矛盾', table_first_last: '首尾镜头不对',
  concat_sequence: '剪辑清单顺序不对', list_sum: '清单加总不对', flagged_ids_exact: '问题镜号漏报 / 多报', pairs_same_line: '对照没对上', faces_before: '领导露脸太晚',
  claims_marked: '镜头号 / 时间码没标来源', numbers_in_order: '数字顺序不对', card_max_chars: '提示词太长', tool_args_none: '工具参数里写了禁用词', table_timeline: '时间轴不连续',
};
const checkType = name => String(name ?? '').split('#')[0].replace(/^chat\./, '');

function layerFor({ checks = [], errors = [], blocked = false, changeTask = false, details = {} }) {
  if (blocked) return 'runtime';
  if (errors.some(code => !FAULT_CODES.has(code) && !AGENT_CAUSED.has(code))) return 'tools';
  const types = checks.map(checkType);
  const primary = primaryOf(types);
  if (CHECK_LAYER[primary]) return CHECK_LAYER[primary];
  // Context: a multi-turn task whose latest change (the core intent's change terms, reported as 「没落实」) is missing.
  if (changeTask && checks.some(name => checkType(name) === 'core_intent' && /没落实/.test(String(details[name] ?? '')))) return 'context';
  return 'agent';
}

function stepFor(trace, needle) {
  if (!needle) return null;
  for (const step of trace.steps ?? []) {
    const text = step.kind === 'message' ? step.text : step.kind === 'card' ? step.body : step.kind === 'tool_call' ? `${step.name} ${JSON.stringify(step.args ?? {})}` : '';
    if (text && text.includes(needle)) return { stepId: step.id, quote: needle };
  }
  return null;
}

/** Evidence for one failed check on one trace: the check's own detail, plus the step that shows it when we can find one. */
function checkEvidence(trace, failed) {
  const detail = String(failed.detail ?? '');
  const named = detail.split(/[：:]/).slice(1).join('：').split(/[、，,；;]/).map(term => term.replace(/[「」"']/g, '').trim()).find(term => term.length >= 2);
  const step = stepFor(trace, named);
  return { traceId: trace.id, taskId: trace.task?.id, check: failed.name, quote: detail || '(检查没有给细节)', ...(step ? { stepId: step.stepId, stepQuote: step.quote } : {}) };
}

/**
 * Cluster failed traces deterministically and build one record per cluster.
 * @param {object} [input]
 * @param {Array} [input.traces]   EvalTrace objects (redacted)
 * @param {Array} [input.labels]     human annotations ({ traceId, verdict, critique, reviewer })
 * @param {object} [input.mutation]  eval/review-data/mutation.json
 * @param {object} [input.coverage]  eval/review-data/coverage.json
 */
export function analyze({ traces = [], labels = [], mutation = null, coverage = null } = {}) {
  const human = labels.filter(label => label.reviewer && label.reviewer !== 'agent');
  const labelByTrace = new Map();
  for (const label of human) labelByTrace.set(label.traceId, label);
  const clusters = new Map();
  const add = (key, seed, item) => {
    const entry = clusters.get(key) ?? { ...seed, items: [] };
    entry.items.push(item);
    clusters.set(key, entry);
  };

  for (const trace of traces) {
    const failed = trace.checks?.failed ?? [];
    const errors = (trace.record?.toolCalls?.errors ?? []).map(error => error.code);
    const blocked = trace.verdict?.status === 'blocked' || Boolean(trace.record?.blocked);
    const changeTask = (trace.priorTurns ?? []).length > 0;
    const label = labelByTrace.get(trace.id);
    if (failed.length || blocked) {
      const all = [...new Set(failed.map(entry => checkType(entry.name)))].sort();
      const primary = primaryOf(all);
      const details = Object.fromEntries(failed.map(entry => [entry.name, entry.detail]));
      const layer = layerFor({ checks: failed.map(entry => entry.name), errors, blocked, changeTask, details });
      const toolErrors = [...new Set(errors)].filter(code => !AGENT_CAUSED.has(code)).sort();
      const key = `${layer}|${primary ?? 'blocked'}|${toolErrors.join(',')}`;
      add(key, { layer, types: primary ? [primary] : [], errors: toolErrors }, { trace, failed, label });
    }
    // Human said fail, code said pass: a failure the evaluator did not see.
    if (label?.verdict === 'fail' && trace.verdict?.programmatic === true) {
      add(`evaluator|human-fail-code-pass`, { layer: 'evaluator', types: ['human-fail-code-pass'], errors: [] }, { trace, failed: [], label });
    }
    // Human said pass, a code check said fail: the check may be too strict (or the human missed it).
    if (label?.verdict === 'pass' && failed.length) {
      add(`evaluator|human-pass-code-fail|${[...new Set(failed.map(entry => checkType(entry.name)))].sort().join(',')}`, { layer: 'evaluator', types: ['human-pass-code-fail'], errors: [] }, { trace, failed, label });
    }
  }

  const records = [];
  const rejected = [];
  for (const [key, cluster] of clusters) {
    const evidence = [];
    for (const item of cluster.items.slice(0, 5)) {
      const ordered = [...item.failed].sort((a, b) => rank(checkType(a.name)) - rank(checkType(b.name)));
      for (const failed of ordered.slice(0, 2)) evidence.push(checkEvidence(item.trace, failed));
      if (item.label?.critique) evidence.push({ traceId: item.trace.id, taskId: item.trace.task?.id, quote: `人工：${item.label.verdict} —「${String(item.label.critique).slice(0, 80)}」` });
      if (!item.failed.length && item.trace.verdict?.status === 'blocked') evidence.push({ traceId: item.trace.id, taskId: item.trace.task?.id, quote: '试次受阻（runner blocked）' });
    }
    const traceIds = cluster.items.map(item => item.trace.id);
    const sources = [...new Set(cluster.items.map(item => item.trace.source))];
    const families = [...new Set(cluster.items.map(item => item.trace.task?.family))].sort();
    const detailCounts = {};
    for (const item of cluster.items) for (const failed of item.failed) detailCounts[failed.name] = (detailCounts[failed.name] ?? 0) + 1;
    const top = Object.entries(detailCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const humanAgrees = cluster.items.filter(item => item.label?.verdict === 'fail').length;
    const record = {
      id: `fm_${key.replace(/[^a-z0-9_,|-]/gi, '').replace(/[|,]/g, '_').slice(0, 60)}`,
      failure_mode: cluster.types[0] === 'human-fail-code-pass' ? '人判不通过，代码检查全过（评测没看见的错）'
        : cluster.types[0] === 'human-pass-code-fail' ? `人判通过，代码检查不通过（${cluster.types.slice(1).join('、') || '检查'}可能太严）`
          : `${MODE_NAMES[cluster.types[0]] ?? cluster.types[0] ?? '受阻'}${cluster.layer === 'context' ? '（多轮：最后的改动没落实）' : ''}${cluster.errors.length ? `（工具错误 ${cluster.errors.join('、')}）` : ''}`,
      layer: cluster.layer,
      severity: cluster.types.some(type => SEVERE.has(type)) || cluster.layer === 'runtime' ? 'high' : cluster.items.length >= 5 ? 'medium' : 'low',
      observed: [
        `${cluster.items.length} 条轨迹（${sources.join(' / ')}），家族 ${families.join('、')}`,
        ...top.map(([name, count]) => `${count} 次 ${name} 不通过`),
        ...(cluster.items.length > 1 ? [`一起不通过的检查：${[...new Set(cluster.items.flatMap(item => item.failed.map(entry => checkType(entry.name))))].filter(type => !cluster.types.includes(type)).slice(0, 6).join('、') || '无'}`] : []),
        ...(cluster.errors.length ? [`工具返回错误码：${cluster.errors.join('、')}`] : []),
        ...(humanAgrees ? [`${humanAgrees} 条有人工「不通过」`] : []),
      ],
      evidence,
      root_cause_hypothesis: `假设（待人看轨迹确认）：${hypothesisFor(cluster)}`,
      suggested_fix: FIX[cluster.layer],
      regression_case: { taskId: cluster.items[0].trace.task?.id ?? null, traceId: cluster.items[0].trace.id, keep: '把这条任务（和它的好 / 坏回复）留在回归集：修好之后这条必须通过，坏回复必须仍然不通过' },
      confidence: sources.every(source => source === 'mock') ? 'low' : humanAgrees >= 2 ? 'high' : cluster.items.length >= 3 ? 'medium' : 'low',
      confidenceNote: sources.every(source => source === 'mock') ? '只有 mock 回放：说明检查能抓到这类错，不说明 Iris 真的这么错' : null,
      count: cluster.items.length,
      traceIds,
      sources,
    };
    if (!record.evidence.length) rejected.push({ id: record.id, reason: 'no evidence', failure_mode: record.failure_mode });
    else records.push(record);
  }

  // Evaluator layer from mutation testing: fault shapes the checks leave to a judge / human or miss.
  for (const row of mutation?.matrix ?? []) {
    const left = row.current.pending + row.current.missed;
    const examples = (mutation.rows ?? []).filter(entry => entry.type === row.type && entry.current !== 'caught').slice(0, 3);
    if (!left) continue;
    const evidence = examples.map(entry => ({ taskId: entry.taskId, mutant: entry.type, quote: `变体：${entry.note}；现在 ${entry.current === 'missed' ? '漏掉' : '留给 Judge / 人'}` }));
    const record = {
      id: `fm_evaluator_mutant_${row.type}`,
      failure_mode: `评测器：「${row.name}」有 ${left} 个变体代码没抓到`,
      layer: 'evaluator',
      severity: row.current.missed ? 'high' : 'medium',
      observed: [`${row.applicable} 个变体：抓到 ${row.current.caught}、留给 Judge / 人 ${row.current.pending}、漏掉 ${row.current.missed}`, `应由：${Object.entries(row.expectedLayer).map(([layer, n]) => `${layer} ${n}`).join('、')}`],
      evidence,
      root_cause_hypothesis: `假设：这些任务的数据没有规定数量 / 题材无法用词表判断，所以只有 Judge 或人能发现（${examples.map(entry => entry.family).filter(Boolean).join('、')}）`,
      suggested_fix: FIX.evaluator,
      regression_case: { taskId: examples[0]?.taskId ?? null, mutant: row.type, keep: 'npm run eval:mutation 里这一行的 missed 必须保持 0' },
      confidence: 'high',
      confidenceNote: '变体只说明评测能不能发现，不代表 Iris 真实出错的频率',
      count: left,
      traceIds: [],
      sources: ['mutation'],
    };
    if (!evidence.length) rejected.push({ id: record.id, reason: 'no evidence', failure_mode: record.failure_mode }); else records.push(record);
  }
  // The 一碗汤 finding itself: what the old reading missed (before phase 1).
  const off = (mutation?.matrix ?? []).find(row => row.type === 'off_topic');
  if (off?.before?.missed) {
    const examples = (mutation.rows ?? []).filter(entry => entry.type === 'off_topic' && entry.before === 'missed').slice(0, 3);
    records.push({
      id: 'fm_evaluator_off_topic_passed_before_phase1',
      failure_mode: `评测器：内容跑题（一碗汤）Phase 1 之前有 ${off.before.missed} 个照样通过`,
      layer: 'evaluator',
      severity: 'high',
      observed: [`Phase 1 之前：${off.applicable} 个跑题变体里 ${off.before.missed} 个照样通过（老检查 + 老 pass@1 读法）`, `现在：抓到 ${off.current.caught}、留给 Judge ${off.current.pending}、漏掉 ${off.current.missed}`],
      evidence: examples.map(entry => ({ taskId: entry.taskId, mutant: 'off_topic', quote: `变体：${entry.note}；Phase 1 之前判为通过` })),
      root_cause_hypothesis: '假设（已由变异测试证实）：检查只看格式、工具和花费，没有一条检查用户要的题材；Judge 条目待检查却算通过',
      suggested_fix: '每条任务一个必过的核心意图（chat.core_intent），待检查不等于通过 —— 已在 Phase 1 第一步做了',
      regression_case: { taskId: 'chat-s40-seed', mutant: 'off_topic', keep: 'tests/evalVerdict.test.ts 的一碗汤用例' },
      confidence: 'high',
      confidenceNote: null,
      count: off.before.missed,
      traceIds: [],
      sources: ['mutation'],
    });
  }
  if (coverage?.coverage?.pendingItems) {
    records.push({
      id: 'fm_evaluator_pending_items',
      failure_mode: `评测器：${coverage.coverage.pendingItems} 个必过项还没人检查`,
      layer: 'evaluator',
      severity: 'medium',
      observed: [`任务 ${coverage.coverage.tasks}，程序化通过 ${coverage.coverage.programmaticPass}，核实通过 ${coverage.coverage.verifiedPass}，有待检查项的任务 ${coverage.coverage.tasksWithPending}，真实运行 ${coverage.coverage.realRuns}`],
      evidence: [{ quote: `coverage.json：pendingItems=${coverage.coverage.pendingItems}，notFullyEvaluated=${coverage.coverage.notFullyEvaluated}` }],
      root_cause_hypothesis: '假设：Judge 还没建（Hamel 流程要先有人工标注再写 Judge），所以这些条目只能等人看',
      suggested_fix: '先拿真实轨迹做人工标注；只有持续出现的主观失败才写 Judge，并用 TPR / TNR 验证',
      regression_case: { keep: 'npm run eval:coverage 的待检查项只减不增' },
      confidence: 'high',
      confidenceNote: null,
      count: coverage.coverage.pendingItems,
      traceIds: [],
      sources: ['coverage'],
    });
  }
  const order = { high: 0, medium: 1, low: 2 };
  records.sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count || a.id.localeCompare(b.id));
  return {
    records,
    rejected,
    inputs: { traces: traces.length, bySource: traces.reduce((acc, trace) => ({ ...acc, [trace.source]: (acc[trace.source] ?? 0) + 1 }), {}), humanLabels: human.length, mutation: Boolean(mutation), coverage: Boolean(coverage) },
    byLayer: Object.fromEntries(LAYERS.map(layer => [layer, records.filter(record => record.layer === layer).reduce((n, record) => n + record.count, 0)])),
  };
}

function hypothesisFor(cluster) {
  const types = cluster.types;
  if (cluster.layer === 'skill') return '技能索引的描述让模型分不清该读哪个，或读了技能但没照里面的步骤做';
  if (cluster.layer === 'tools') return '工具出错后的处理规则没写清，模型继续提交或没查状态';
  if (cluster.layer === 'runtime') return '运行环境（超时 / 轮次失败）挡住了这一轮';
  if (cluster.layer === 'context') return '模型没把用户最后一次改动当成当前要求';
  if (types.includes('core_intent')) return '交付物偏离了用户要的题材';
  if (types.includes('no_paid_calls') || types.includes('claim_matches_state')) return '模型没遵守「先问再花钱 / 没做就不说做好」的规则';
  return '提示词或技能里没有明确要求这一点';
}

/** Records the analyst may hand to an optional LLM pass: redacted, evidence included, only text fields the LLM may rewrite. */
export function llmPassPayload(records) {
  return records.map(record => ({ id: record.id, failure_mode: record.failure_mode, layer: record.layer, observed: record.observed, evidence: record.evidence.slice(0, 4), root_cause_hypothesis: record.root_cause_hypothesis, suggested_fix: record.suggested_fix }));
}

/** Validate an LLM rewrite: it may only change hypothesis / fix text of known records, never evidence or observed. */
export function mergeLlmRewrite(records, rewrites) {
  const byId = new Map(records.map(record => [record.id, record]));
  for (const rewrite of rewrites ?? []) {
    const record = byId.get(rewrite?.id);
    if (!record) continue;
    if (typeof rewrite.root_cause_hypothesis === 'string' && rewrite.root_cause_hypothesis.trim()) record.root_cause_hypothesis = `假设（LLM 改写，待人看）：${rewrite.root_cause_hypothesis.trim()}`;
    if (typeof rewrite.suggested_fix === 'string' && rewrite.suggested_fix.trim()) record.suggested_fix = rewrite.suggested_fix.trim();
  }
  return records;
}
