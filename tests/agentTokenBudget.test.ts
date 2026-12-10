// Token 预算口径（2026-12-09）：按「未缓存 prompt + completion」计费，缓存命中单列，总量 5× 硬上限兜底。
import { describe, expect, it } from 'vitest';
import { AgentTokenBudget, normalizeTokenUsage } from '../services/agentTokenBudget';

// take7 实测的一次调用：prompt 30,304（缓存 28,736 ≈ 94.8%），completion 440。
const TAKE7_CALL = { prompt_tokens: 30_304, completion_tokens: 440, total_tokens: 30_744, prompt_cache_hit_tokens: 28_736, prompt_cache_miss_tokens: 1_568 };

describe('normalizeTokenUsage', () => {
  it('reads DeepSeek, OpenAI and pi/kernel usage shapes', () => {
    expect(normalizeTokenUsage(TAKE7_CALL)).toEqual({ prompt: 30_304, cached: 28_736, completion: 440 });
    expect(normalizeTokenUsage({ prompt_tokens: 100, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 64 } })).toEqual({ prompt: 100, cached: 64, completion: 5 });
    expect(normalizeTokenUsage({ prompt_cache_hit_tokens: 10, prompt_cache_miss_tokens: 6, completion_tokens: 1 })).toEqual({ prompt: 16, cached: 10, completion: 1 });
    // 内核快照：input 已扣掉缓存
    expect(normalizeTokenUsage({ input: 1_568, output: 440, cacheRead: 28_736 })).toEqual({ prompt: 30_304, cached: 28_736, completion: 440 });
    expect(normalizeTokenUsage({ nope: 1 })).toBeNull();
    expect(normalizeTokenUsage(null)).toBeNull();
  });
});

describe('AgentTokenBudget', () => {
  it('counts billable = uncached prompt + completion and reports cached separately', () => {
    const budget = new AgentTokenBudget({ billableLimit: 60_000 });
    for (let i = 0; i < 6; i += 1) budget.record(TAKE7_CALL);
    const totals = budget.totals();
    expect(totals).toMatchObject({ calls: 6, prompt: 181_824, cached: 172_416, uncachedPrompt: 9_408, completion: 2_640, billable: 12_048, total: 184_464 });
    expect(totals.cacheHitRate).toBeCloseTo(0.948, 3);
    // 旧口径 110k 总量会在这里停掉；新口径还剩大部分预算
    expect(budget.check()).toMatchObject({ ok: true, remainingBillable: 47_952 });
  });

  it('stops on billable limit', () => {
    const budget = new AgentTokenBudget({ billableLimit: 5_000, hardTotalMultiplier: 100 });
    budget.record(TAKE7_CALL); budget.record(TAKE7_CALL);
    expect(budget.check()).toMatchObject({ ok: true });
    budget.record(TAKE7_CALL);
    const verdict = budget.check();
    expect(verdict).toMatchObject({ ok: false, reason: 'billable' });
  });

  it('keeps a hard total ceiling (default 5× billable) when cache accounting goes wrong', () => {
    const budget = new AgentTokenBudget({ billableLimit: 10_000 });
    expect(budget.limits()).toEqual({ billable: 10_000, hardTotal: 50_000 });
    // 线路声称全部缓存命中：计费几乎为 0，但总量到 5× 就停
    for (let i = 0; i < 2; i += 1) budget.record({ prompt_tokens: 30_000, completion_tokens: 0, prompt_cache_hit_tokens: 30_000 });
    expect(budget.check()).toMatchObject({ ok: false, reason: 'total' });
  });

  it('optionally prices calls and stops on a cost cap', () => {
    const budget = new AgentTokenBudget({ billableLimit: 1e9, rates: { input: 1, cachedInput: 0.1, output: 2, currency: 'CNY' }, costLimit: 0.01 });
    budget.record(TAKE7_CALL);
    const cost = budget.totals().cost!;
    expect(cost.currency).toBe('CNY');
    expect(cost.amount).toBeCloseTo((1_568 * 1 + 28_736 * 0.1 + 440 * 2) / 1e6, 9);
    expect(budget.check()).toMatchObject({ ok: true });
    for (let i = 0; i < 2; i += 1) budget.record(TAKE7_CALL);
    expect(budget.check()).toMatchObject({ ok: false, reason: 'cost' });
  });

  it('rejects a non-positive limit', () => {
    expect(() => new AgentTokenBudget({ billableLimit: 0 })).toThrow();
  });
});
