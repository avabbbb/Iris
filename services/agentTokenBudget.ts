/**
 * Agent token 预算口径（2026-12-09）。
 *
 * DeepSeek / OpenAI 兼容线路的 prompt 有 90%+ 是前缀缓存命中，按 total_tokens 计预算会把成本高估约 10 倍：
 * 350k 的「总量」上限只够 ~11 次调用，任务还没落到画布就被停了。这里把预算改成按「计费 token」算：
 *   billable = 未命中缓存的 prompt token + completion token
 * 缓存命中单列（cached），可选按单价折成费用。另留一道总量硬上限（默认 billable 上限的 5 倍）兜底，
 * 防止缓存口径异常（线路不报 cached 字段、或缓存全部失效）时无限跑下去。
 *
 * 纯函数 + 小类，没有 I/O：基准脚本、录屏脚本、内核都可以直接用。
 */

export interface TokenUsageSample {
  /** prompt 总量（含缓存命中）。 */
  prompt: number;
  /** 其中缓存命中的部分。 */
  cached: number;
  completion: number;
}

/** 每百万 token 单价（同一币种）；缓存命中通常是输入价的 1/10 左右。 */
export interface TokenPriceRates {
  input: number;
  cachedInput: number;
  output: number;
  currency: 'USD' | 'CNY';
}

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * 把各家 usage 统一成 { prompt, cached, completion }：
 * - OpenAI：prompt_tokens / completion_tokens / prompt_tokens_details.cached_tokens
 * - DeepSeek：prompt_cache_hit_tokens / prompt_cache_miss_tokens
 * - pi-ai / 内核快照：input（已扣掉缓存）/ output / cacheRead
 */
export function normalizeTokenUsage(raw: unknown): TokenUsageSample | null {
  if (!raw || typeof raw !== 'object') return null;
  const usage = raw as Record<string, any>;
  if ('prompt_tokens' in usage || 'completion_tokens' in usage || 'prompt_cache_hit_tokens' in usage) {
    const hit = num(usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens);
    const miss = usage.prompt_cache_miss_tokens !== undefined ? num(usage.prompt_cache_miss_tokens) : null;
    const prompt = num(usage.prompt_tokens) || (miss !== null ? miss + hit : 0);
    return { prompt, cached: Math.min(hit, prompt), completion: num(usage.completion_tokens) };
  }
  if ('input' in usage || 'output' in usage || 'cacheRead' in usage) {
    const cached = num(usage.cacheRead);
    return { prompt: num(usage.input) + cached, cached, completion: num(usage.output) };
  }
  return null;
}

export interface TokenBudgetTotals {
  calls: number;
  prompt: number;
  cached: number;
  uncachedPrompt: number;
  completion: number;
  /** 计费口径：未命中缓存的 prompt + completion。 */
  billable: number;
  /** 旧口径（只做安全上限与对照）：prompt + completion。 */
  total: number;
  cacheHitRate: number | null;
  /** 给了单价时的费用估算。 */
  cost?: { amount: number; currency: 'USD' | 'CNY' };
}

export type TokenBudgetVerdict =
  | { ok: true; remainingBillable: number; remainingTotal: number }
  | { ok: false; reason: 'billable' | 'total' | 'cost'; message: string };

export interface TokenBudgetOptions {
  /** 计费 token 上限（未缓存 prompt + completion）。 */
  billableLimit: number;
  /** 总量硬上限 = billableLimit × 倍数；缺省 5。 */
  hardTotalMultiplier?: number;
  /** 直接给总量硬上限（优先于倍数）。 */
  hardTotalLimit?: number;
  rates?: TokenPriceRates;
  /** 费用上限（与 rates 同币种）；给了才检查。 */
  costLimit?: number;
}

export function tokenCost(sample: Pick<TokenBudgetTotals, 'uncachedPrompt' | 'cached' | 'completion'>, rates: TokenPriceRates): number {
  return (sample.uncachedPrompt * rates.input + sample.cached * rates.cachedInput + sample.completion * rates.output) / 1_000_000;
}

export class AgentTokenBudget {
  private readonly billableLimit: number;
  private readonly hardTotalLimit: number;
  private readonly rates?: TokenPriceRates;
  private readonly costLimit?: number;
  private totalsState = { calls: 0, prompt: 0, cached: 0, completion: 0 };

  constructor(options: TokenBudgetOptions) {
    const limit = Number(options.billableLimit);
    if (!Number.isFinite(limit) || limit <= 0) throw new Error('billableLimit 必须是正数');
    this.billableLimit = limit;
    const multiplier = Number.isFinite(options.hardTotalMultiplier) && (options.hardTotalMultiplier as number) > 0 ? options.hardTotalMultiplier as number : 5;
    this.hardTotalLimit = Number.isFinite(options.hardTotalLimit) && (options.hardTotalLimit as number) > 0 ? options.hardTotalLimit as number : limit * multiplier;
    this.rates = options.rates;
    this.costLimit = options.costLimit;
  }

  /** 记一次调用的 usage（任意一家的格式）；认不出的格式返回 false，不计数。 */
  record(raw: unknown): boolean {
    const sample = normalizeTokenUsage(raw);
    if (!sample) return false;
    this.totalsState.calls += 1;
    this.totalsState.prompt += sample.prompt;
    this.totalsState.cached += sample.cached;
    this.totalsState.completion += sample.completion;
    return true;
  }

  totals(): TokenBudgetTotals {
    const { calls, prompt, cached, completion } = this.totalsState;
    const uncachedPrompt = Math.max(0, prompt - cached);
    const base = {
      calls, prompt, cached, uncachedPrompt, completion,
      billable: uncachedPrompt + completion,
      total: prompt + completion,
      cacheHitRate: prompt > 0 ? cached / prompt : null,
    };
    return this.rates ? { ...base, cost: { amount: tokenCost(base, this.rates), currency: this.rates.currency } } : base;
  }

  limits() {
    return { billable: this.billableLimit, hardTotal: this.hardTotalLimit, ...(this.costLimit !== undefined ? { cost: this.costLimit } : {}) };
  }

  /** 下一次调用前检查：计费口径超限、总量硬上限超限、或费用超限都停。 */
  check(): TokenBudgetVerdict {
    const t = this.totals();
    if (t.total >= this.hardTotalLimit) {
      return { ok: false, reason: 'total', message: `总量 ${t.total} token 触到安全上限 ${this.hardTotalLimit}（计费 ${t.billable}，缓存 ${t.cached}）` };
    }
    if (t.billable >= this.billableLimit) {
      return { ok: false, reason: 'billable', message: `计费 token ${t.billable}（未缓存 prompt ${t.uncachedPrompt} + 输出 ${t.completion}）达到预算 ${this.billableLimit}；缓存命中 ${t.cached} 另计` };
    }
    if (this.costLimit !== undefined && t.cost && t.cost.amount >= this.costLimit) {
      return { ok: false, reason: 'cost', message: `费用 ${t.cost.amount.toFixed(4)} ${t.cost.currency} 达到上限 ${this.costLimit}` };
    }
    return { ok: true, remainingBillable: this.billableLimit - t.billable, remainingTotal: this.hardTotalLimit - t.total };
  }
}
