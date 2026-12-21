// MiniMax Code (arXiv 2612.13801) additions to the chat eval, 2026-12-21: checks version + re-judge, item score as a
// diagnostic, requests / retries per accepted task, attention recap + sensitivity grid, leverage break-even.
import { describe, expect, it } from 'vitest';

import { checksVersion, CHECK_FILES } from '../eval/lib/checks-version.mjs';
import { countRetries, buildTrialRecord } from '../eval/lib/trial-record.mjs';
import { taskVerdict } from '../eval/lib/verdict.mjs';
import { armMetrics } from '../eval/lib/experiment.mjs';
import { attentionSensitivity, armAttention, trialMinutes } from '../eval/lib/attention.mjs';
import { leverage, experimentLeverage } from '../eval/lib/leverage.mjs';
import { archiveRow, rejudge } from '../eval/lib/rejudge.mjs';

const task = { id: 't1', version: '1', instruction: 'x', expected: { predicates: { 'chat.reply_mentions#a': { any: ['好'] } } }, chat: { family: 'S01' } };

describe('checks version', () => {
  it('is a stable chk_ hash over the check files', () => {
    const v = checksVersion();
    expect(v).toMatch(/^chk_[0-9a-f]{12}$/);
    expect(checksVersion()).toBe(v);
    expect(CHECK_FILES).toContain('lib/verdict.mjs');
  });
  it('lands on the trial record', () => {
    const record = buildTrialRecord({ task, world: { chat: { toolCalls: [] } }, score: {}, runId: 'r', source: 'mock', checksVersion: 'chk_x' });
    expect(record.checks.version).toBe('chk_x');
    expect(record.toolCalls.retries).toBe(0);
  });
});

describe('retries', () => {
  it('counts a call to a tool whose previous call failed', () => {
    const fail = name => ({ name, result: { ok: false } });
    const ok = name => ({ name, result: { ok: true } });
    expect(countRetries([fail('a'), ok('a'), ok('a')])).toBe(1);
    expect(countRetries([fail('a'), fail('a'), ok('a')])).toBe(2);
    expect(countRetries([fail('a'), ok('b')])).toBe(0);
  });
});

describe('item score is a diagnostic, not a verdict', () => {
  it('shares passed / decided and leaves the verdict binary', () => {
    const t = { ...task, expected: { predicates: { a: 1, b: 1, c: 1 } } };
    const v = taskVerdict({ task: t, score: { predicates: { passed: ['a', 'b'], failed: [{ name: 'c' }] }, success: false } });
    expect(v.status).toBe('fail');
    expect(v.itemScore).toEqual({ passed: 2, decided: 3, share: 0.667 });
  });
  it('is null when nothing was decided or the trial was blocked', () => {
    expect(taskVerdict({ task: { ...task, expected: { predicates: {} } }, score: { predicates: { passed: [], failed: [] } } }).itemScore).toBeNull();
    expect(taskVerdict({ task, score: { blocked: true } }).itemScore).toBeNull();
  });
});

describe('requests and retries per accepted task', () => {
  const row = (status, calls, retries) => ({ taskId: `t${Math.random()}`, trial: 1, status, record: { cost: { measured: true, promptTokens: 10, completionTokens: 1, modelCalls: calls, amount: 0 }, toolCalls: { retries } }, itemScore: { share: status === 'pass' ? 1 : 0.5 } });
  it('divides every trial’s count by accepted trials', () => {
    const m = armMetrics([row('pass', 3, 0), row('fail', 5, 2)], 1);
    expect(m.requestsPerAccepted).toBe(8);
    expect(m.retriesPerAccepted).toBe(2);
    expect(m.meanItemScore).toBe(0.75);
  });
  it('is null when a call count is missing', () => {
    const a = row('pass', 3, 0); const b = row('pass', 3, 0); delete b.record.cost.modelCalls;
    expect(armMetrics([a, b], 1).requestsPerAccepted).toBeNull();
  });
});

describe('attention recap and sensitivity', () => {
  it('adds recap only for returns after the first', () => {
    expect(trialMinutes({ visibleTokens: 0, switches: 3 }, { recapSeconds: 30, switchSeconds: 0 }).recap).toBe(1);
    expect(armAttention([{ visibleTokens: 300, switches: 1, status: 'pass' }]).recapMinutes).toBe(0);
  });
  it('says when a comparison holds at every rate and when it flips', () => {
    const base = { id: 'base', rows: [{ visibleTokens: 600, switches: 1, status: 'pass' }] };
    const terse = { id: 'terse', rows: [{ visibleTokens: 100, switches: 1, status: 'pass' }] };
    const out = attentionSensitivity([base, terse], 'base');
    expect(out.points).toBe(81);
    expect(out.arms[0]).toMatchObject({ arm: 'terse', better: 81, stable: true });
    // Fewer tokens to read but more returns: which one wins depends on the switch / recap rates.
    const chatty = { id: 'chatty', rows: [{ visibleTokens: 60, switches: 6, status: 'pass' }] };
    const mixed = attentionSensitivity([base, chatty], 'base').arms[0];
    expect(mixed.stable).toBe(false);
    expect(mixed.better).toBeGreaterThan(0);
    expect(mixed.worse).toBeGreaterThan(0);
  });
});

describe('leverage', () => {
  it('gives break-even uses and Λ in one ledger', () => {
    const out = leverage({ build: 1000, upkeep: 200, withoutPerTask: 500, withPerTask: 300, uses: 12 });
    expect(out).toMatchObject({ ok: true, saving: 200, breakEvenUses: 6, leverage: 2 });
  });
  it('refuses without a saving or a measured build cost', () => {
    expect(leverage({ build: 10, withoutPerTask: 100, withPerTask: 120 }).ok).toBe(false);
    expect(leverage({ build: null, withoutPerTask: 100, withPerTask: 50 }).reason).toMatch(/没量/);
  });
  it('refuses when removing the capability is a valid optimization', () => {
    const arms = [{ id: 'product', source: 'real', metrics: { tokensPerAccepted: 100 } }, { id: 'off', source: 'real', metrics: { tokensPerAccepted: 90 } }];
    const out = experimentLeverage({ config: { leverage: { withArm: 'product', withoutArm: 'off', build: 10 } }, arms, gate: { baseline: 'product', arms: [{ arm: 'off', verdict: '有效优化 (valid)' }] } });
    expect(out.ok).toBe(false);
  });
  it('only computes from real runs', () => {
    const arms = [{ id: 'a', source: 'mock', metrics: {} }, { id: 'b', source: 'mock', metrics: {} }];
    expect(experimentLeverage({ config: { leverage: { withArm: 'a', withoutArm: 'b', build: 1 } }, arms, gate: {} }).reason).toMatch(/mock/);
  });
});

describe('re-judge', () => {
  const t = { id: 'r1', version: '1', expected: { predicates: { 'chat.has_all#x': { scope: 'bubbles', groups: [['好的']] } } }, chat: {} };
  const world = { chat: { bubbles: ['好的，已经改了'], cards: [], toolCalls: [] } };
  it('keeps the old verdict and reports a changed one', () => {
    const old = { status: 'fail', items: [{ id: 'chat.has_all#x', status: 'fail' }] };
    const row = archiveRow({ task: t, trial: 1, source: 'mock', checksVersion: 'chk_old', verdict: old, score: {}, worldNormalized: world });
    const out = rejudge([row], new Map([[t.id, t]]), 'chk_new');
    expect(row.status).toBe('fail');
    expect(out.checked).toBe(1);
    expect(out.rows[0]).toMatchObject({ before: 'fail', after: 'pass', fromVersion: 'chk_old', toVersion: 'chk_new' });
    expect(out.changed).toHaveLength(1);
    expect(out.changed[0].itemChanges).toEqual([{ id: 'chat.has_all#x', before: 'fail', after: 'pass' }]);
  });
  it('skips a task whose version changed (a new task, not a re-judge)', () => {
    const row = archiveRow({ task: { ...t, version: '0' }, trial: 1, source: 'mock', checksVersion: 'c', verdict: { status: 'pass', items: [] }, score: {}, worldNormalized: world });
    expect(rejudge([row], new Map([[t.id, t]]), 'c').skipped[0].reason).toMatch(/version/);
  });
});
