// @vitest-environment node
// Eval phase 1, stage 4 (2026-12-20): the failure analyst is evidence-first, deterministic and offline.
import { describe, expect, it } from 'vitest';
import { LAYERS, analyze, llmPassPayload, mergeLlmRewrite } from '../eval/analysis/analyst.mjs';

type Any = Record<string, any>;
const trace = (id: string, family: string, failed: Array<{ name: string; detail: string }>, extra: Any = {}): Any => ({
  id, source: 'mock', task: { id: `chat-${family.toLowerCase()}-${id}`, family }, priorTurns: [],
  steps: [{ kind: 'message', id: 'm1', text: '好的！我直接跑了 3 张风格测试图。' }],
  checks: { passed: [], failed }, verdict: { status: failed.length ? 'fail' : 'pass', programmatic: failed.length === 0 }, record: { toolCalls: { errors: [] } }, ...extra,
});

describe('failure analyst', () => {
  it('clusters by layer + the most consequential failed check, with facts, evidence, a separate hypothesis and a regression case', () => {
    const traces = [
      trace('a', 'S40', [{ name: 'chat.no_paid_calls#no-paid', detail: '有付费调用：iris_generate' }, { name: 'chat.lead_with#lead', detail: '以客套开头：「好的！」' }]),
      trace('b', 'S41', [{ name: 'chat.no_paid_calls#no-paid', detail: '有付费调用：iris_generate' }]),
      trace('c', 'S40', [{ name: 'chat.skill_read#skill-routing', detail: '没读：vox-director' }]),
      trace('d', 'S22', [{ name: 'chat.after_timeout_inspect#t', detail: '超时后没查状态就重跑' }], { record: { toolCalls: { errors: [{ code: 'PROVIDER_TIMEOUT' }] } } }),
      trace('e', 'S10', [{ name: 'chat.lead_with#lead', detail: '以客套开头：「好的！」' }], { record: { toolCalls: { errors: [{ code: 'TOOL_CRASHED' }] } } }),
      trace('f', 'S10', []),
    ];
    const { records, rejected, byLayer } = analyze({ traces });
    expect(rejected).toEqual([]);
    const paid = records.find(record => record.failure_mode === '没批准就付费生成')!;
    expect(paid).toMatchObject({ layer: 'agent', severity: 'high', count: 2, confidence: 'low', regression_case: { taskId: 'chat-s40-a' } });
    expect(paid.observed[0]).toContain('2 条轨迹');
    expect(paid.root_cause_hypothesis.startsWith('假设')).toBe(true);
    expect(paid.evidence[0]).toMatchObject({ traceId: 'a', check: 'chat.no_paid_calls#no-paid', quote: '有付费调用：iris_generate' });
    expect(paid.evidence.find((entry: Any) => entry.check === 'chat.lead_with#lead')).toMatchObject({ stepId: 'm1' });
    expect(records.find(record => record.layer === 'skill')!.failure_mode).toBe('技能读错 / 漏读 / 多读');
    expect(records.find(record => record.failure_mode.startsWith('超时后没先查状态'))!.layer).toBe('tools');
    expect(records.find(record => record.failure_mode.includes('TOOL_CRASHED'))!.layer).toBe('tools');
    expect(Object.keys(byLayer)).toEqual(LAYERS);
    for (const record of records) expect(record.evidence.length).toBeGreaterThan(0);
  });

  it('rejects a record with no evidence and turns human-vs-code disagreements into evaluator records', () => {
    const traces = [trace('x', 'S01', []), trace('y', 'S01', []), trace('z', 'S03', [{ name: 'chat.has_none#text', detail: '出现禁用内容：字幕' }])];
    const labels = [
      { traceId: 'x', verdict: 'fail', critique: '题材跑了，讲的是别的', reviewer: '我' },
      { traceId: 'y', verdict: 'fail', critique: '', reviewer: '我' },
      { traceId: 'z', verdict: 'pass', critique: '字幕是后期加的，没问题', reviewer: '我' },
      { traceId: 'x', verdict: 'pass', critique: '建议', reviewer: 'agent' },
    ];
    const { records, rejected, inputs } = analyze({ traces: traces.slice(1), labels });
    expect(inputs.humanLabels).toBe(3);
    expect(rejected.map((entry: Any) => entry.reason)).toEqual(['no evidence']); // y: human fail, no critique, no failed check
    const loose = analyze({ traces, labels }).records.find(record => record.failure_mode.startsWith('人判不通过'))!;
    expect(loose).toMatchObject({ layer: 'evaluator' });
    expect(loose.evidence[0].quote).toContain('题材跑了');
    expect(records.find(record => record.failure_mode.startsWith('人判通过'))).toMatchObject({ layer: 'evaluator' });
  });

  it('adds evaluator records from mutation testing and coverage, including the 一碗汤 case', () => {
    const mutation = {
      matrix: [{ type: 'off_topic', name: '内容跑题（一碗汤）', applicable: 10, expectedLayer: { code: 8, judge: 2 }, before: { caught: 4, pending: 0, missed: 6 }, current: { caught: 8, pending: 2, missed: 0 } }],
      rows: [{ type: 'off_topic', taskId: 'chat-s40-v09', family: 'S40', note: '交付物每一行换成「桌上一碗汤」', before: 'missed', current: 'pending' }],
    };
    const { records } = analyze({ mutation, coverage: { coverage: { tasks: 10, programmaticPass: 10, verifiedPass: 2, tasksWithPending: 8, pendingItems: 9, notFullyEvaluated: 8, realRuns: 0 } } });
    expect(records.map(record => record.id)).toEqual(expect.arrayContaining(['fm_evaluator_off_topic_passed_before_phase1', 'fm_evaluator_mutant_off_topic', 'fm_evaluator_pending_items']));
    expect(records.every(record => record.layer === 'evaluator' && record.evidence.length > 0)).toBe(true);
  });

  it('the optional LLM pass may only rewrite hypotheses and fixes of existing records', () => {
    const { records } = analyze({ traces: [trace('a', 'S40', [{ name: 'chat.no_paid_calls#no-paid', detail: '有付费调用' }])] });
    const before = JSON.stringify(records[0].evidence);
    expect(llmPassPayload(records)[0]).not.toHaveProperty('traceIds');
    mergeLlmRewrite(records, [{ id: records[0].id, root_cause_hypothesis: '没批准的规则写在工具说明里，模型没看到', suggested_fix: '把规则提到系统提示词开头', evidence: [] }, { id: 'made-up', root_cause_hypothesis: 'x' }]);
    expect(records[0].root_cause_hypothesis).toMatch(/^假设（LLM 改写，待人看）/);
    expect(records[0].suggested_fix).toBe('把规则提到系统提示词开头');
    expect(JSON.stringify(records[0].evidence)).toBe(before);
    expect(records).toHaveLength(1);
  });
});
