// @vitest-environment node
// Quality gate, attention minutes, cost per accepted task and the prefix-cache helpers (2026-12-21). Zero model calls.
// Rules adapted from MiniMax Code (arXiv 2612.13801 §2.4, §3.2/§3.4, §4.2); their numbers are vendor-reported and
// not used here — every number below is a hand-made fixture.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { armQuality, gateVerdict, pairedBootstrap, qualityGate, seededRandom, taskQuality } from '../eval/lib/quality-gate.mjs';
import { ATTENTION_DEFAULTS, armAttention, attentionFacts, trialMinutes } from '../eval/lib/attention.mjs';
import { armMetrics, loadExperimentConfig } from '../eval/lib/experiment.mjs';
import { comparePrefix, firstDiffIndex, inTrailingUserMessage } from '../eval/lib/prefix-cache.mjs';

type Row = Record<string, any>;
const ROOT = resolve(__dirname, '..');
const row = (taskId: string, trial: number, status: string, extra: Row = {}): Row => ({ taskId, trial, status, blocked: false, asked: false, ...extra });
const ids = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);
/** Arm where the first `pass` of n tasks pass on every one of k trials. */
const arm = (n: number, pass: number, k = 1, extra: Row = {}) => ids(n).flatMap((id, i) => Array.from({ length: k }, (_, t) => row(id, t + 1, i < pass ? 'pass' : 'fail', extra)));

describe('quality gate · non-inferiority', () => {
  it('the bootstrap is seeded: same seed, same interval; it is paired over tasks', () => {
    const a = seededRandom(7); const b = seededRandom(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    const base = arm(40, 30); const cand = arm(40, 28);
    const one = pairedBootstrap(base, cand, ids(40), 1, { resamples: 1000, seed: 42 });
    expect(pairedBootstrap(base, cand, ids(40), 1, { resamples: 1000, seed: 42 })).toEqual(one);
    expect(one.delta).toBe(-0.05);
    expect(one.low!).toBeLessThan(one.delta!);
    expect(one.high!).toBeGreaterThanOrEqual(one.delta!);
    // Identical arms: every paired difference is 0, so is the whole interval.
    expect(pairedBootstrap(base, base, ids(40), 1, { seed: 1 })).toMatchObject({ delta: 0, low: 0, high: 0 });
  });

  it('decides every cell of the rule table from the interval, ε and the resource change', () => {
    const eps = 0.05;
    expect(gateVerdict({ low: 0.01, high: 0.1, epsilon: eps, resourceDelta: -1 }).verdict).toBe('valid');
    expect(gateVerdict({ low: 0.01, high: 0.1, epsilon: eps, resourceDelta: 0 }).verdict).toBe('valid');
    expect(gateVerdict({ low: 0.01, high: 0.1, epsilon: eps, resourceDelta: 5 }).verdict).toBe('quality-cost');
    expect(gateVerdict({ low: -0.03, high: 0.02, epsilon: eps, resourceDelta: -1 })).toEqual({ verdict: 'valid', quality: 'non-inferior' });
    expect(gateVerdict({ low: -0.03, high: 0.02, epsilon: eps, resourceDelta: 1 }).verdict).toBe('not-optimization');
    expect(gateVerdict({ low: -0.2, high: -0.06, epsilon: eps, resourceDelta: -1 })).toEqual({ verdict: 'cost-quality', quality: 'inferior' });
    expect(gateVerdict({ low: -0.2, high: -0.06, epsilon: eps, resourceDelta: 1 }).verdict).toBe('not-optimization');
    expect(gateVerdict({ low: -0.08, high: 0.01, epsilon: eps, resourceDelta: -1 })).toEqual({ verdict: 'inconclusive', quality: 'crosses-margin' });
    expect(gateVerdict({ low: -0.08, high: 0.01, epsilon: eps, resourceDelta: 0 }).verdict).toBe('not-optimization');
    expect(gateVerdict({ low: -0.03, high: 0.02, epsilon: null, resourceDelta: -1 }).verdict).toBe('no-margin');
    expect(gateVerdict({ low: -0.03, high: 0.02, epsilon: eps, resourceDelta: null }).verdict).toBe('no-resource');
  });

  it('counts every assigned task: dropping hard tasks cannot raise quality or lower cost per accepted task', () => {
    const k = 2; const tasks = ids(10);
    const cost = (amount: number) => ({ record: { cost: { measured: true, amount, promptTokens: 100, completionTokens: 10 } } });
    // Honest arm: runs all 10 tasks, 6 pass, every trial costs 1.
    const honest = arm(10, 6, k, cost(1));
    // Same agent, but it silently skips the 4 hard (failing) tasks.
    const dropping = honest.filter(entry => entry.status === 'pass');
    expect(armQuality(honest, tasks, k)).toMatchObject({ accepted: 12, assigned: 20, notRun: 0, q: 0.6 });
    expect(armQuality(dropping, tasks, k)).toMatchObject({ accepted: 12, assigned: 20, notRun: 8, q: 0.6 });
    // Executed-only pass rate would read 100%; the assigned-trial quality does not move.
    expect(armMetrics(dropping, k).passAt1).toBe(1);
    expect(armMetrics(dropping, k, { assigned: 20 }).acceptedPerAssigned).toBe(0.6);
    expect(taskQuality(dropping, tasks, k).get('t10')).toMatchObject({ accepted: 0, assigned: 2, ran: 0, q: 0 });
    // Cost per accepted task includes the failed trials' cost: 20 trials × 1 / 12 accepted.
    expect(armMetrics(honest, k).costPerAccepted).toBe(Math.round((20 / 12) * 10000) / 10000);
    const blocked = [...honest, row('t11', 1, 'fail', { blocked: true, ...cost(3) })];
    expect(armMetrics(blocked, k).costPerAccepted).toBe(Math.round((23 / 12) * 10000) / 10000);
    expect(armMetrics([...honest, row('t12', 1, 'pass')], k).costPerAccepted).toBeNull(); // one trial unmeasured → no number
  });

  it('gives a verdict per arm against the baseline, refuses when ε changed after the run, and compares like resources only', () => {
    const config = { id: 'e', k: 1, sampling: { seed: 3 }, gate: { baseline: 'base', epsilon: 0.05, bootstrap: { resamples: 500, seed: 9 } }, arms: [{ id: 'base' }, { id: 'cheap' }, { id: 'worse' }] };
    const tasks = ids(50);
    const arms = [
      { id: 'base', label: '基线', rows: arm(50, 40) },
      { id: 'cheap', label: '省', rows: arm(50, 40) },
      { id: 'worse', label: '差', rows: arm(50, 25) },
    ];
    const plan = { arms: [{ arm: 'base', totalTokens: 1000, trials: 50 }, { arm: 'cheap', totalTokens: 800, trials: 50 }, { arm: 'worse', totalTokens: 600, trials: 50 }] };
    const gate = qualityGate({ config, arms, taskIds: tasks, plan, lock: { epsilon: 0.05, lockedAt: 'x' } });
    const by = Object.fromEntries(gate.arms.map((entry: Row) => [entry.arm, entry]));
    expect(by.base).toMatchObject({ verdict: 'baseline', label: '基线', q: 0.8 });
    expect(by.cheap).toMatchObject({ verdict: 'valid', deltaQ: 0, ci: [0, 0], resource: { source: 'estimate', perAssigned: 16 }, resourceRelative: -0.2 });
    expect(by.worse).toMatchObject({ verdict: 'cost-quality', qualityClass: 'inferior', deltaQ: -0.3 });
    expect(by.worse.verdictLabel).toBe('成本换质量');
    const changed = qualityGate({ config, arms, taskIds: tasks, plan, lock: { epsilon: 0.1, lockedAt: 'x' } });
    expect(changed.arms.find((entry: Row) => entry.arm === 'cheap').verdict).toBe('margin-changed');
    // One arm measured, the other only estimated: not comparable, so no optimization verdict.
    const measured = arms.map(entry => entry.id === 'cheap' ? { ...entry, rows: entry.rows.map(r => ({ ...r, record: { cost: { measured: true, amount: 0.1 } } })) } : entry);
    expect(qualityGate({ config, arms: measured, taskIds: tasks, plan, lock: null }).arms.find((entry: Row) => entry.arm === 'cheap').verdict).toBe('no-resource');
  });

  it('the experiment config must fix ε and the baseline before the run', () => {
    const dir = mkdtempSync(join(tmpdir(), 'iris-gate-'));
    const write = (config: Row) => { const file = join(dir, `${Math.random()}.json`); writeFileSync(file, JSON.stringify(config)); return loadExperimentConfig(file).errors.join('\n'); };
    const base = { id: 'x', tasks: {}, model: 'm', k: 1, arms: [{ id: 'a' }, { id: 'b', switches: { skills: 'off' } }] };
    expect(write(base)).toMatch(/missing gate/);
    expect(write({ ...base, gate: { baseline: 'a', epsilon: 5 } })).toMatch(/gate.epsilon must be a number between 0 and 1/);
    expect(write({ ...base, gate: { baseline: 'zzz', epsilon: 0.05 } })).toMatch(/gate.baseline zzz: unknown arm/);
    expect(write({ ...base, gate: { baseline: 'a', epsilon: 0.05 }, attention: { readTokensPerMin: 0 } })).toMatch(/attention.readTokensPerMin/);
    expect(write({ ...base, gate: { baseline: 'a', epsilon: 0.05 } })).toBe('');
    const pilot = loadExperimentConfig(join(ROOT, 'eval', 'experiments', 'phase1-pilot.json')).config;
    expect(pilot.gate).toMatchObject({ baseline: 'product', epsilon: 0.05, bootstrap: { resamples: 2000, seed: 20261220 } });
    expect(pilot.attention).toMatchObject({ readTokensPerMin: 300, writeTokensPerMin: 30, switchSeconds: 5 });
  });
});

describe('attention minutes', () => {
  it('counts what the user reads (bubbles + card text) and writes (follow-ups), at 300 / 30 tok per min and 5 s per return', () => {
    expect(ATTENTION_DEFAULTS).toMatchObject({ readTokensPerMin: 300, writeTokensPerMin: 30, switchSeconds: 5, tokenizer: 'approx-cjk1-latin4' });
    // 30 CJK chars = 30 tokens; a card cell with 10 CJK chars = 10 tokens; kind / id keys are not text the user reads.
    const facts = attentionFacts({ bubbles: ['一'.repeat(30)], cards: [{ kind: 'table', id: 'c1', rows: [['二'.repeat(10)]] }] }, { followUps: ['三'.repeat(15)] });
    expect(facts).toEqual({ visibleTokens: 40, followUpTokens: 15, switches: 2 });
    const minutes = trialMinutes(facts);
    expect(minutes.read).toBeCloseTo(40 / 300);
    expect(minutes.write).toBeCloseTo(0.5);
    expect(minutes.switch).toBeCloseTo(10 / 60);
    expect(attentionFacts({ bubbles: [], cards: [] })).toEqual({ visibleTokens: 0, followUpTokens: 0, switches: 0 });
  });

  it('reports minutes, accepted tasks per attention-hour and ask rate per arm', () => {
    // 4 trials, each 300 visible tokens (1 min) + 1 return (5 s); 2 accepted, 1 asked.
    const rows = [
      row('a', 1, 'pass', { visibleTokens: 300, followUpTokens: 0, switches: 1 }),
      row('b', 1, 'pass', { visibleTokens: 300, followUpTokens: 0, switches: 1, asked: true }),
      row('c', 1, 'fail', { visibleTokens: 300, followUpTokens: 0, switches: 1 }),
      row('d', 1, 'pending', { visibleTokens: 300, followUpTokens: 0, switches: 1 }),
    ];
    const total = 4 + 4 * (5 / 60);
    expect(armAttention(rows)).toMatchObject({ minutes: Math.round(total * 100) / 100, readMinutes: 4, writeMinutes: 0, acceptedPerAttentionHour: Math.round((2 / (total / 60)) * 100) / 100, askRate: 0.25, missingFacts: 0 });
    // Slower reader in the config → more minutes; rows without facts are reported, not silently zero.
    expect(armAttention(rows, { readTokensPerMin: 150 }).readMinutes).toBe(8);
    expect(armAttention([row('x', 1, 'pass')]).missingFacts).toBe(1);
  });
});

describe('prefix-cache helpers', () => {
  const body = (system: string, tools: string[], user: string[]) => ({
    messages: [{ role: 'system', content: system }, ...user.map(text => ({ role: 'user', content: text }))],
    tools: tools.map(name => ({ type: 'function', function: { name } })),
  });

  it('finds the first differing byte in system, then tools, then earlier history', () => {
    expect(firstDiffIndex('abc', 'abc')).toBeNull();
    expect(firstDiffIndex('abc', 'abd')).toBe(2);
    expect(firstDiffIndex('ab', 'abc')).toBe(2);
    const turn1 = body('规则', ['iris_ask'], ['你好']);
    const stable = comparePrefix(turn1, body('规则', ['iris_ask'], ['你好', '继续 <iris_turn_context>品牌色</iris_turn_context>']));
    expect(stable).toMatchObject({ prefixStable: true, firstDiff: null, uncachedFromChange: 0 });
    const system = comparePrefix(turn1, body('规则+新技能', ['iris_ask'], ['你好', '继续']));
    expect(system).toMatchObject({ systemIdentical: false, firstDiff: 'system' });
    expect(system.firstDiffToken).toBeGreaterThan(0);
    expect(system.uncachedFromChange).toBe(system.requestTokens - system.firstDiffToken!);
    expect(comparePrefix(turn1, body('规则', ['iris_ask', 'iris_generate'], ['你好', '继续']))).toMatchObject({ systemIdentical: true, toolsIdentical: false, firstDiff: 'tools' });
    expect(comparePrefix(turn1, body('规则', ['iris_ask'], ['您好', '继续']))).toMatchObject({ historyStable: false, firstDiff: 'history[0]' });
  });

  it('tells whether a change arrived as a trailing user notice', () => {
    const after = body('规则', [], ['你好', '继续 <iris_turn_context>品牌色 #FF6A00</iris_turn_context>']);
    expect(inTrailingUserMessage(after, '品牌色 #FF6A00')).toBe(true);
    expect(inTrailingUserMessage(after, 'poster-kit')).toBe(false);
  });
});
