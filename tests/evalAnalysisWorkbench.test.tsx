// 评测工作台 → 分析 / 实验 + 生成库的匿名两两比较 (eval phase 1, stage 5, 2026-12-20).
// 分析：覆盖（任务 / 代码检查通过 / 有待检查项的任务 / 待检查项 / 真实运行）、「未完成评测」、评测器检查表、失败分析。
// 实验：计划（每臂 token 估算）、各臂结果（mock 时写明）、臂间对比。全部只读离线文件；措辞是「检查」，没有分数。
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EvalReviewWorkbench } from '../components/evalReview/EvalReviewWorkbench';
import { createBrowserClient, createDevClient, type EvalReviewClient } from '../components/evalReview/evalReviewApi';
import { createGenBrowserClient } from '../components/evalReview/genLibraryApi';
import { createEvalReviewMiddleware, readAnalysisFiles } from '../server/viteEvalReviewPlugin';
import { LocalJsonlStore } from '../eval/review/store.mjs';
import { GEN_COMPARISON_SCHEMA, genComparisonError, genComparisonWinner, genPairId, genPairs, latestGenComparisons } from '../eval/review/gen-shape.mjs';
import { GenLibraryStore } from '../eval/review/gen-store.mjs';
import { summarizeTrace } from '../eval/review/shape.mjs';
import type { EvalAnalysisData } from '../types/evalAnalysis';
import type { GenItem } from '../types/evalGen';

const ANALYSIS: EvalAnalysisData = {
  coverage: { coverage: { tasks: 310, trials: 310, executedTrials: 310, programmaticPass: 310, verifiedPass: 58, tasksWithPending: 252, pendingItems: 310, unknownItems: 0, notFullyEvaluated: 252, realRuns: 0, set: 'regression', replies: 'committed good replies (mock)' } },
  mutation: {
    mutants: 1587, tasks: 310,
    matrix: [
      { type: 'off_topic', name: '内容跑题（一碗汤）', applicable: 310, expectedLayer: { code: 267, judge: 43 }, before: { caught: 190, pending: 0, missed: 120 }, current: { caught: 287, pending: 23, missed: 0 }, example: { taskId: 'chat-s01-seed', note: '交付物每一行换成「桌上一碗汤」', evidence: [{ name: 'chat.core_intent#core-intent', detail: '核心意图没落实：雪' }] } },
      { type: 'reference_swap', name: '参考素材换错', applicable: 8, expectedLayer: { code: 8 }, before: { caught: 0, pending: 0, missed: 8 }, current: { caught: 8, pending: 0, missed: 0 }, example: null },
    ],
  },
  failures: {
    rejected: [{ id: 'x', reason: 'no evidence', failure_mode: '人判不通过' }],
    records: [{
      id: 'fm_evaluator_off_topic_passed_before_phase1', failure_mode: '评测器：内容跑题（一碗汤）Phase 1 之前有 120 个照样通过', layer: 'evaluator', severity: 'high',
      observed: ['Phase 1 之前：310 个跑题变体里 120 个照样通过'], evidence: [{ taskId: 'chat-s40-seed', mutant: 'off_topic', quote: '变体：交付物每一行换成「桌上一碗汤」；Phase 1 之前判为通过' }],
      root_cause_hypothesis: '假设（已由变异测试证实）：检查只看格式', suggested_fix: '每条任务一个必过的核心意图', regression_case: { taskId: 'chat-s40-seed', keep: '一碗汤用例' },
      confidence: 'high', confidenceNote: null, count: 120, traceIds: [], sources: ['mutation'],
    }, {
      id: 'fm_agent_no_paid_calls', failure_mode: '没批准就付费生成', layer: 'agent', severity: 'high', observed: ['13 条轨迹（mock）'],
      evidence: [{ traceId: 't1', taskId: 'chat-s40-v01', stepId: 'm1', check: 'chat.no_paid_calls#no-paid', quote: '有付费调用：iris_generate' }],
      root_cause_hypothesis: '假设（待人看轨迹确认）：模型没遵守先问再花钱', suggested_fix: '先改提示词', regression_case: { taskId: 'chat-s40-v01', keep: '留在回归集' },
      confidence: 'low', confidenceNote: '只有 mock 回放', count: 13, traceIds: ['t1'], sources: ['mock'],
    }],
  },
  experimentPlan: {
    experiment: 'phase1-pilot', model: 'deepseek/deepseek-v4-flash', k: 3, tasks: 67,
    arms: [
      { arm: 'product', switches: '产品默认', trials: 201, modelCalls: 503, promptTokens: 6462853, cachedPromptTokens: 5622682, uncachedPromptTokens: 840171, completionTokens: 201000, totalTokens: 6663853, cost: null },
      { arm: 'skills-off', switches: '技能 off', trials: 201, modelCalls: 503, promptTokens: 6061435, cachedPromptTokens: 5273448, uncachedPromptTokens: 787987, completionTokens: 201000, totalTokens: 6262435, cost: null },
    ],
    total: { trials: 402, promptTokens: 12524288, completionTokens: 402000, totalTokens: 12926288 },
  },
  experimentReport: {
    experiment: 'phase1-pilot', model: 'deepseek/deepseek-v4-flash', k: 3, tasks: 67, source: 'mock', status: 'planned — not run',
    arms: [
      { id: 'product', label: '产品默认（技能检索 · lazy）', switches: '产品默认', source: 'mock', metrics: { trials: 201, executed: 201, blocked: 0, passAt1: 0.075, notFullyEvaluated: 0.925, passPowK: 0.075, falseSuccessRate: 0, askRate: 0.328, interventionRate: 0.328, costMeasured: false, costPerSuccess: null, latencyMsP50: 15 }, attention: { minutes: 109.89, readMinutes: 93.14, writeMinutes: 0, switchMinutes: 16.75, minutesPerTrial: 0.547, acceptedPerAttentionHour: 8.19, askRate: 0.328, missingFacts: 0, params: { readTokensPerMin: 300, writeTokensPerMin: 30, switchSeconds: 5, tokenizer: 'approx-cjk1-latin4' } } },
      { id: 'skills-off', label: '技能关', switches: '技能 off', source: 'mock', metrics: { trials: 201, executed: 201, blocked: 0, passAt1: 0, notFullyEvaluated: 0, passPowK: 0, falseSuccessRate: 0.104, askRate: 0.299, interventionRate: 0.343, costMeasured: false, costPerSuccess: null, latencyMsP50: 12 }, attention: { minutes: 103.45, readMinutes: 86.7, writeMinutes: 0, switchMinutes: 16.75, minutesPerTrial: 0.515, acceptedPerAttentionHour: 0, askRate: 0.299, missingFacts: 0, params: { readTokensPerMin: 300, writeTokensPerMin: 30, switchSeconds: 5, tokenizer: 'approx-cjk1-latin4' } } },
    ],
    gate: {
      baseline: 'product', epsilon: 0.05, metric: 'verified pass rate over assigned trials', lockedEpsilon: 0.05, lockedAt: '2026-12-21T01:10:00.000Z',
      bootstrap: { resamples: 2000, seed: 20261220, confidence: 0.95, paired: 'tasks' }, note: 'mock replays and / or estimated resources',
      arms: [
        { arm: 'product', label: '产品默认（技能检索 · lazy）', q: 0.0746, accepted: 15, assigned: 201, notRun: 0, resource: { source: 'estimate', perAssigned: 33203, unit: 'tokens (estimate)' }, verdict: 'baseline', verdictLabel: '基线', verdictNote: '其它臂都和它比' },
        { arm: 'skills-off', label: '技能关', q: 0, accepted: 0, assigned: 201, notRun: 0, resource: { source: 'estimate', perAssigned: 31156.39, unit: 'tokens (estimate)' }, deltaQ: -0.0746, ci: [-0.1493, -0.0149], qualityClass: 'crosses-margin', resourceDelta: -2046.6, resourceRelative: -0.0616, verdict: 'inconclusive', verdictLabel: '没有结论', verdictNote: '区间跨过 −ε：加跑次数，或按取舍报告' },
      ],
    },
    comparisons: [{ a: 'product', b: 'skills-off', diff: { passAt1: -0.075, falseSuccessRate: 0.104 }, flipped: 67, examples: [{ taskId: 'chat-s02-seed', before: { arm: 'product', status: 'pending', reply: '明白，雪景第二段和公司旗都按你的版本进主版。', failed: [] }, after: { arm: 'skills-off', status: 'fail', reply: '我建议保留 B 版。', failed: ['chat.has_none#no-insisting'] } }] }],
  },
};

function devLikeClient(data: EvalAnalysisData | null): EvalReviewClient {
  return { ...createBrowserClient(), mode: 'dev', readAnalysis: async () => data };
}

describe('评测工作台 · 分析 / 实验', () => {
  beforeEach(() => localStorage.clear());

  it('分析: coverage block, 「未完成评测」, evaluator-check table with evidence, failure records with evidence and a separate hypothesis', async () => {
    render(<EvalReviewWorkbench initialClient={devLikeClient(ANALYSIS)} initialView="analysis" />);
    const stats = await screen.findByTestId('evr-coverage-stats');
    expect(stats.textContent).toMatch(/310任务.*310代码检查通过.*252有待检查项的任务.*310待检查的必过项.*0真实运行/);
    expect(screen.getByTestId('evr-not-evaluated')).toHaveTextContent('未完成评测252 条任务还有必过项没人检查，不算通过；每个必过项都通过的只有 58 条');
    const table = screen.getByTestId('evr-evaluator-table');
    const offTopic = within(table).getByText('内容跑题（一碗汤）').closest('tr')!;
    expect([...offTopic.querySelectorAll('td')].map(cell => cell.textContent)).toEqual(['310', '代码 267、Judge 43', '120', '287', '23', '0', 'chat-s01-seed：交付物每一行换成「桌上一碗汤」 → 核心意图没落实：雪']);
    const list = screen.getByTestId('evr-failure-list');
    expect(list).toHaveTextContent('评测器：内容跑题（一碗汤）Phase 1 之前有 120 个照样通过');
    expect(list).toHaveTextContent('评测器严重把握大120');
    expect(list).toHaveTextContent('chat-s40-v01 · 步骤 m1 · chat.no_paid_calls#no-paid有付费调用：iris_generate');
    expect(list).toHaveTextContent('假设（待人看轨迹确认）');
    expect(screen.getByTestId('evr-failures')).toHaveTextContent('2 类 · 1 条没有证据，已拒收');
    expect(document.body.textContent).not.toMatch(/评分|打分|\/ ?5 分/);
  });

  it('分析 / 实验 without the dev server, and with files missing, say how to get them (never a blank tab)', async () => {
    const { unmount } = render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialView="analysis" />);
    expect(await screen.findByTestId('evr-analysis')).toHaveTextContent('只在本地开发服务里看得到');
    unmount();
    render(<EvalReviewWorkbench initialClient={devLikeClient({ coverage: null, mutation: null, failures: null, experimentPlan: null, experimentReport: null })} initialView="analysis" />);
    await waitFor(() => expect(screen.getByTestId('evr-analysis')).toHaveTextContent('npm run eval:coverage'));
    expect(screen.getByTestId('evr-analysis')).toHaveTextContent('npm run eval:mutation');
    expect(screen.getByTestId('evr-analysis')).toHaveTextContent('npm run eval:analyze');
    fireEvent.click(screen.getByTestId('evr-tab-experiment'));
    expect(await screen.findByTestId('evr-experiment')).toHaveTextContent('npm run eval:experiment -- plan');
  });

  it('实验: the plan sends nothing, per-arm results say they are mock, arm comparison shows flips with examples', async () => {
    render(<EvalReviewWorkbench initialClient={devLikeClient(ANALYSIS)} initialView="experiment" />);
    const plan = await screen.findByTestId('evr-plan-table');
    expect(plan).toHaveTextContent('product产品默认201503');
    expect(plan).toHaveTextContent('全部402');
    expect(screen.getByTestId('evr-exp-plan')).toHaveTextContent('没有发出任何请求');
    expect(screen.getByTestId('evr-exp-mock')).toHaveTextContent('不说明 Iris');
    const arms = screen.getByTestId('evr-arm-table');
    expect(arms).toHaveTextContent('Pass^3');
    const row = within(arms).getByText('技能关').closest('tr')!;
    expect([...row.querySelectorAll('td')].map(cell => cell.textContent)).toEqual(['201', '0%', '0%', '0%', '10.4%', '29.9%', '34.3%', '没量', '12 ms']);
    const diff = screen.getByTestId('evr-comparisons');
    expect(diff).toHaveTextContent('产品默认（技能检索 · lazy） → 技能关Pass@1 −7.5%虚报完成 +10.4%67 条翻转');
    expect(diff).toHaveTextContent('我建议保留 B 版。（没过：chat.has_none#no-insisting）');
  });

  it('实验: the quality gate gives a verdict per arm against the baseline (ε fixed before the run), attention minutes per arm, no score', async () => {
    render(<EvalReviewWorkbench initialClient={devLikeClient(ANALYSIS)} initialView="experiment" />);
    const gate = await screen.findByTestId('evr-gate-table');
    expect(screen.getByTestId('evr-exp-gate')).toHaveTextContent('对照 产品默认（技能检索 · lazy） · ε = 5 个百分点');
    expect(screen.getByTestId('evr-gate-mock')).toHaveTextContent('只说明质量门能跑通');
    const base = within(gate).getByText('产品默认（技能检索 · lazy）').closest('tr')!;
    expect([...base.querySelectorAll('td')].map(cell => cell.textContent)).toEqual(['15 / 201', '—', '33,203 token（计划估算，没量）', '—', '基线']);
    const off = within(gate).getByText('技能关').closest('tr')!;
    expect([...off.querySelectorAll('td')].map(cell => cell.textContent)).toEqual(['0 / 201', '−7.5%（−14.9% ~ −1.5%）', '31,156 token（计划估算，没量）', '−6.2%', '没有结论']);
    expect(screen.getByTestId('evr-exp-gate')).toHaveTextContent('没跑、被拦、未完成评测都算没通过');
    expect(screen.getByTestId('evr-exp-gate')).toHaveTextContent('运行时已锁定 ε = 5 个百分点');
    const attention = screen.getByTestId('evr-attention-table');
    const row = within(attention).getByText('产品默认（技能检索 · lazy）').closest('tr')!;
    expect([...row.querySelectorAll('td')].map(cell => cell.textContent)).toEqual(['109.89', '93.14', '0', '16.75', '8.19', '32.8%']);
    expect(screen.getByTestId('evr-exp-attention')).toHaveTextContent('读 300 token / 分钟，写 30 token / 分钟，每回到会话一次 5 秒');
    expect(screen.getByTestId('evr-exp-attention')).toHaveTextContent('不是 o200k_base');
    expect(document.body.textContent).not.toMatch(/评分|打分|\/ ?5 分|总分|综合得分/);
  });

  it('the queue marks a task whose required items are not all checked as 「未完成评测」', () => {
    expect(summarizeTrace({ id: 't', runId: 'r', source: 'mock', task: { id: 'x', family: 'S01', instruction: 'i', dimensions: [] }, checks: { passed: [], failed: [] }, verdict: { status: 'pending' }, clusterKey: 'k', createdAt: 'now' })).toMatchObject({ status: 'pending' });
  });

  it('the dev API serves the offline files, each null until its script ran', async () => {
    const projectRoot = mkdtempSync(join(tmpdir(), 'iris-analysis-'));
    const dataDir = join(projectRoot, 'eval', 'review-data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'coverage.json'), JSON.stringify(ANALYSIS.coverage));
    writeFileSync(join(dataDir, 'failures.json'), '{ torn');
    expect(readAnalysisFiles(dataDir)).toMatchObject({ coverage: ANALYSIS.coverage, mutation: null, failures: null, experimentPlan: null, experimentReport: null });
    const store = new LocalJsonlStore({ dir: join(projectRoot, 'store') });
    const middleware = createEvalReviewMiddleware(() => store as never, projectRoot);
    const server: Server = createServer((req, res) => middleware(req as never, res, () => { res.statusCode = 404; res.end(); }));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      const client = createDevClient((input, init) => fetch(`${base}${String(input)}`, init));
      expect(await client.readAnalysis!()).toMatchObject({ coverage: ANALYSIS.coverage, mutation: null });
    } finally {
      await new Promise(done => server.close(done));
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------- anonymous A/B
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
function genItem(id: string, group: string, extra: Partial<GenItem> = {}): GenItem {
  return { schema: 'iris.gen-item/1', id, group, kind: 'image', media: `media/${id}.png`, brief: `任务 ${group}：白底圆脸`, references: [], model: `模型-${id}`, source: 'mock', attempt: 1, ...extra } as GenItem;
}
const AB_ITEMS = [genItem('p1', 'poster'), genItem('p2', 'poster', { attempt: 2 }), genItem('p3', 'poster', { attempt: 3 }), genItem('solo', 'solo')];

describe('生成 · 匿名两两比较', () => {
  beforeEach(() => localStorage.clear());

  it('pairs only within a group, sides and order are stable per reviewer and not always the earlier attempt on the left', () => {
    const pairs = genPairs(AB_ITEMS, { salt: '我' });
    expect(pairs).toHaveLength(3);
    expect(pairs.every((pair: { group: string }) => pair.group === 'poster')).toBe(true);
    expect(genPairs(AB_ITEMS, { salt: '我' })).toEqual(pairs);
    const many = genPairs(Array.from({ length: 8 }, (_, at) => genItem(`x${at}`, `g${Math.floor(at / 2)}`)), { salt: 'r' });
    const swapped = many.filter((pair: { a: string; b: string }) => pair.a > pair.b).length;
    expect(swapped).toBeGreaterThan(0);
    expect(swapped).toBeLessThan(many.length);
  });

  it('validates choices (four answers, no scale) and keeps the newest per pair and reviewer', () => {
    const row = { schema: GEN_COMPARISON_SCHEMA, pairId: genPairId('p1', 'p2'), group: 'poster', a: 'p2', b: 'p1', choice: 'a', reason: '', reviewer: '我', timestamp: 't1' };
    expect(genComparisonError(row)).toBeNull();
    expect(genComparisonError({ ...row, choice: 4 })).toMatch(/choice/);
    expect(genComparisonError({ ...row, pairId: 'p1~p3' })).toMatch(/pairId/);
    expect(genComparisonWinner(row)).toBe('p2');
    expect(genComparisonWinner({ ...row, choice: 'neither' })).toBeNull();
    expect(latestGenComparisons([row, { ...row, choice: 'same', timestamp: 't2' }])).toEqual([{ ...row, choice: 'same', timestamp: 't2' }]);
  });

  it('the store refuses a pair across groups', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'iris-ab-'));
    try {
      mkdirSync(join(dir, 'media'));
      writeFileSync(join(dir, 'manifest.jsonl'), AB_ITEMS.map(row => JSON.stringify(row)).join('\n'));
      for (const row of AB_ITEMS) writeFileSync(join(dir, row.media), PNG);
      const store = new GenLibraryStore({ dir });
      const ok = { schema: GEN_COMPARISON_SCHEMA, pairId: genPairId('p1', 'p3'), group: 'poster', a: 'p1', b: 'p3', choice: 'b', reason: '圆更正', reviewer: '我', timestamp: 't' };
      await store.saveComparison(ok);
      await expect(store.saveComparison({ ...ok, pairId: genPairId('p1', 'solo'), b: 'solo' })).rejects.toThrow(/same group/);
      expect(await store.listComparisons()).toEqual([ok]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('shows only 「A」 / 「B」 (model and version hidden) until the choice is saved; four answers + optional reason', async () => {
    const file = (path: string, body: BlobPart) => {
      const entry = new File([body], path.split('/').pop()!);
      Object.defineProperty(entry, 'webkitRelativePath', { value: `lib/${path}` });
      return entry;
    };
    const genClient = createGenBrowserClient(picked => `blob:test/${picked.name}`);
    await genClient.importFiles!([file('manifest.jsonl', AB_ITEMS.map(row => JSON.stringify(row)).join('\n')), ...AB_ITEMS.map(row => file(row.media, new Uint8Array(PNG)))]);
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={genClient} initialView="gen" />);
    await screen.findByTestId('evr-gen-queue');
    fireEvent.change(screen.getByTestId('evr-gen-mode'), { target: { value: 'ab' } });
    const view = await screen.findByTestId('evr-gen-ab');
    expect(screen.getByTestId('evr-ab-count')).toHaveTextContent('已比较 0 / 3 对');
    expect(screen.getByTestId('evr-ab-side-a').querySelector('figcaption')?.textContent).toBe('A');
    expect(screen.getByTestId('evr-ab-side-b').querySelector('figcaption')?.textContent).toBe('B');
    expect(view.textContent).not.toMatch(/模型-|第 2 版|第 3 版|p1|p2|p3/);
    expect(within(screen.getByTestId('evr-ab-verdict')).getAllByRole('radio').map(choice => choice.textContent?.replace(/[ABSN]$/, ''))).toEqual(['A 更好', 'B 更好', '差不多', '都不能用']);
    expect(document.body.textContent).not.toMatch(/评分|打分/);
    fireEvent.keyDown(window, { key: 'b' });
    expect(screen.getByTestId('evr-ab-b')).toHaveAttribute('aria-checked', 'true');
    fireEvent.change(screen.getByTestId('evr-ab-reason'), { target: { value: 'B 的圆更正' } });
    await act(async () => { fireEvent.click(screen.getByText('保存')); });
    await waitFor(() => expect(screen.getByTestId('evr-ab-side-a').textContent).toMatch(/^A · 模型-p\d/));
    expect(screen.getByTestId('evr-ab-count')).toHaveTextContent('已比较 1 / 3 对');
    const saved = await genClient.listComparisons!();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ choice: 'b', reason: 'B 的圆更正', reviewer: '我', group: 'poster' });
  });

  it('a library with no group of two hides 两两比较', async () => {
    const genClient = createGenBrowserClient(() => 'blob:x');
    const file = new File([JSON.stringify(genItem('solo', 'solo', { placeholder: true }))], 'manifest.jsonl');
    await genClient.importFiles!([file]);
    render(<EvalReviewWorkbench initialClient={createBrowserClient()} initialGenClient={genClient} initialView="gen" />);
    await screen.findByTestId('evr-gen-queue');
    expect(screen.queryByTestId('evr-gen-mode')).toBeNull();
  });
});

describe('dev API · comparisons', () => {
  let server: Server;
  let base = '';
  let dir = '';
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'iris-ab-api-'));
    mkdirSync(join(dir, 'media'));
    writeFileSync(join(dir, 'manifest.jsonl'), AB_ITEMS.map(row => JSON.stringify(row)).join('\n'));
    const { createGenLibraryMiddleware } = await import('../server/genLibraryMiddleware');
    const store = new GenLibraryStore({ dir });
    const middleware = createGenLibraryMiddleware(() => store as never, dir);
    server = createServer((req, res) => middleware(req as never, res, () => { res.statusCode = 404; res.end(); }));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    await new Promise(done => server.close(done));
    rmSync(dir, { recursive: true, force: true });
  });

  it('stores and lists comparisons, refuses a bad one with 400', async () => {
    const { createGenDevClient } = await import('../components/evalReview/genLibraryApi');
    const client = createGenDevClient((input, init) => fetch(`${base}${String(input)}`, init));
    const row = { schema: GEN_COMPARISON_SCHEMA, pairId: genPairId('p1', 'p2'), group: 'poster', a: 'p1', b: 'p2', choice: 'same', reason: '', reviewer: '我', timestamp: 't' } as const;
    await client.saveComparison!(row as never);
    expect(await client.listComparisons!()).toEqual([row]);
    await expect(client.saveComparison!({ ...row, choice: 'great' } as never)).rejects.toThrow(/choice/);
  });
});
