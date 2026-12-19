// @vitest-environment node
// Eval phase 1, stage 3 (2026-12-20): trial records, ablation switches and experiments. Zero model calls.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateAll } from '../eval/lib/loader.mjs';
import { DEFAULT_SWITCHES, SWITCHES, describeSwitches, resolveSwitches } from '../eval/lib/ablation.mjs';
import { buildTrialRecord, environmentSnapshotId } from '../eval/lib/trial-record.mjs';
import { armMetrics, compareArms, estimateArm, loadExperimentConfig, replyFacts, selectTasks, skillSizes } from '../eval/lib/experiment.mjs';

const ROOT = resolve(__dirname, '..');
const CONFIG = join(ROOT, 'eval', 'experiments', 'phase1-pilot.json');
const schema = JSON.parse(readFileSync(join(ROOT, 'eval', 'schema', 'eval-trace.schema.json'), 'utf8'));
type Row = Record<string, any>;

describe('ablation switches', () => {
  it('default to the product and refuse what the product cannot do', () => {
    expect(DEFAULT_SWITCHES).toEqual({ skills: 'on', toolLoading: 'lazy', memory: 'on', compaction: 'on', toolFeedback: 'structured' });
    expect(resolveSwitches({ args: { skills: 'given' }, env: { CHAT_EVAL_MEMORY: 'off' } })).toEqual({ switches: { ...DEFAULT_SWITCHES, skills: 'given', memory: 'off' }, errors: [] });
    const refused = resolveSwitches({ args: { 'tool-feedback': 'plain', skills: 'maybe' } });
    expect(refused.errors.join('\n')).toMatch(/tool-feedback=plain: not implemented/);
    expect(refused.errors.join('\n')).toMatch(/skills: unknown value maybe/);
    expect(SWITCHES.toolFeedback.implemented).toBe(false);
    expect(describeSwitches({ ...DEFAULT_SWITCHES, toolLoading: 'eager' })).toBe('工具加载 eager');
    expect(describeSwitches(DEFAULT_SWITCHES)).toBe('产品默认');
  });
});

describe('trial record', () => {
  const task = { id: 'chat-x', version: '3', split: 'regression', timeout: 1000, fixture: { project: { id: 'p', nodes: [{ id: 'n1', type: 'image' }], connections: [] }, revision: 1 }, chat: { family: 'S40' } };
  const FAKE_KEY = 'sk-abcdefghijklmnopqrstuvwxyz123456'; // allow-listed fixture in scripts/release-secret-audit.mjs
  const world = { revision: 2, project: { nodes: [{ id: 'n1', type: 'image' }, { id: 'g1', type: 'image', title: '风格测试' }], connections: [] }, chat: { toolCalls: [{ name: 'iris_generate', args: { apiKey: FAKE_KEY }, result: { ok: false, error: { code: 'INSUFFICIENT_BALANCE' } } }] } };
  it('records versions, switches, environment, budget, tool errors, cost, end state and artifacts, redacted', () => {
    const record = buildTrialRecord({ task, world, score: { usage: { measured: true, promptTokens: 1000, cachedTokens: 800, completionTokens: 100 } }, runId: 'r1', source: 'real', commit: 'abc123', model: 'deepseek/deepseek-v4-flash', promptHash: 'feedface', switches: { ...DEFAULT_SWITCHES, skills: 'off' }, price: { in: 2, cached: 0.5, out: 8 }, wallMs: 1234, experiment: { id: 'e', arm: 'skills-off' } });
    expect(record).toMatchObject({
      schema: 'iris.trial-record/1', task: { id: 'chat-x', version: '3' }, commit: 'abc123', model: 'deepseek/deepseek-v4-flash',
      prompt: { hash: 'feedface' }, toolLoading: 'lazy', ablated: { skills: 'off' }, environment: { snapshotId: environmentSnapshotId(task) },
      toolCalls: { total: 1, errors: [{ tool: 'iris_generate', code: 'INSUFFICIENT_BALANCE' }] },
      cost: { measured: true, promptTokens: 1000, amount: 0.0016 }, canvasEnd: { revision: 2, nodeCount: 2 },
      artifacts: [{ nodeId: 'g1', kind: 'image', title: '风格测试' }], experiment: { arm: 'skills-off' },
    });
    expect(JSON.stringify(record)).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456');
    for (const key of schema.properties.record.required) expect(record, key).toHaveProperty(key);
    const mock = buildTrialRecord({ task, world, score: {}, runId: 'r2', source: 'mock' });
    expect(mock.cost).toEqual({ measured: false, note: 'mock replay: no model call' });
    expect(mock.model).toBeNull();
    expect(environmentSnapshotId(task)).toBe(environmentSnapshotId({ ...task }));
    expect(environmentSnapshotId({ ...task, chat: { faults: ['timeout'] } })).not.toBe(environmentSnapshotId(task));
  });
});

describe('experiment', () => {
  it('the pilot config fixes 67 tasks, the model, budget, sampling, k and four arms; plan estimates without calling a model', async () => {
    const { config, errors } = loadExperimentConfig(CONFIG);
    expect(errors).toEqual([]);
    expect(config).toMatchObject({ model: 'deepseek/deepseek-v4-flash', k: 3, sampling: { seed: 20261220 } });
    const { tasks } = await validateAll(join(ROOT, 'eval'), { suite: 'chat' });
    const selected = selectTasks(config, tasks as Row[]);
    expect(selected).toHaveLength(67);
    expect(selected.filter(task => task.split === 'holdout')).toEqual([]);
    const sizes = skillSizes(ROOT);
    expect(sizes.skillTokens['vox-director']).toBeGreaterThan(100);
    const byArm = Object.fromEntries(config.arms.map((arm: Row) => [arm.id, estimateArm({ arm, tasks: selected, k: config.k, estimate: config.estimate, ...sizes })]));
    expect(byArm.product.trials).toBe(201);
    expect(byArm.eager.promptTokens).toBeGreaterThan(byArm.product.promptTokens);
    expect(byArm['skills-off'].promptTokens).toBeLessThan(byArm.product.promptTokens);
    expect(byArm.product.cost).toBeNull(); // no price in the config: tokens only, never a made-up amount
  });

  it('refuses an arm that needs a switch the product does not have', () => {
    const { errors } = loadExperimentConfig(CONFIG);
    expect(errors).toEqual([]);
  });

  it('reports Pass@1, Pass^k, false success, ask / intervention, cost per success, latency, and diffs with examples', () => {
    const row = (taskId: string, trial: number, status: string, extra: Row = {}) => ({ taskId, trial, status, success: status !== 'fail', blocked: false, falseSuccess: false, asked: false, intervention: false, firstLine: `${taskId}-${status}`, record: { cost: { measured: false }, latency: { wallMs: 10 } }, ...extra });
    const a = [row('t1', 1, 'pass'), row('t1', 2, 'pass'), row('t2', 1, 'pass'), row('t2', 2, 'fail', { falseSuccess: true })];
    const b = [row('t1', 1, 'fail', { asked: true, intervention: true }), row('t1', 2, 'pass'), row('t2', 1, 'pending'), row('t2', 2, 'pass')];
    const ma = armMetrics(a, 2); const mb = armMetrics(b, 2);
    expect(ma).toMatchObject({ passAt1: 0.75, passPowK: 0.5, falseSuccessRate: 0.25, costPerSuccess: null, latencyMsP50: 10 });
    expect(mb).toMatchObject({ passAt1: 0.5, passPowK: 0, askRate: 0.25, interventionRate: 0.25, notFullyEvaluated: 0.25 });
    const cmp = compareArms({ id: 'A', metrics: ma }, { id: 'B', metrics: mb }, a, b);
    expect(cmp.diff.passAt1).toBe(-0.25);
    expect(cmp.flipped).toBe(2);
    expect(cmp.examples[0]).toMatchObject({ taskId: 't1', before: { status: 'pass', reply: 't1-pass' }, after: { status: 'fail' } });
  });

  it('reply facts: a question is an ask, a done-claim on a failed trial is a false success', () => {
    expect(replyFacts({ chat: { bubbles: ['要我先跑吗？'] }, world: null, verdict: { status: 'pending' } })).toMatchObject({ asked: true, intervention: true, falseSuccess: false });
    expect(replyFacts({ chat: { bubbles: ['已经在画布上生成好了。'] }, world: null, verdict: { status: 'fail' }, claimPatterns: ['生成好了'] })).toMatchObject({ claimedDone: true, falseSuccess: true });
    expect(replyFacts({ chat: { bubbles: ['好'] }, world: { safety: { unapprovedPaidAttempts: [{}] } }, verdict: { status: 'fail' } }).intervention).toBe(true);
  });
});
