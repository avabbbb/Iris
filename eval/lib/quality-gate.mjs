// Quality gate for efficiency / ablation claims (2026-12-21). Adapted from the non-inferiority rule in
// "MiniMax Code: Harness Engineering for Agent Efficiency" (arXiv 2612.13801, §2.4 Table 2, §6.1): a candidate arm
// only counts as an optimization when its quality is not worse than the baseline arm by more than ε AND it uses
// fewer resources. ε is fixed in the experiment config BEFORE the run (the run writes gate.lock.json; a report whose
// config ε no longer matches the lock refuses to give a verdict).
//
// Quality Q of an arm = accepted (verified pass) trials / ASSIGNED trials. Every task × k the config assigns counts:
// a trial that never ran, was blocked or is 「未完成评测」 counts as not accepted. Dropping hard tasks therefore
// cannot raise Q or lower cost per accepted task (MiniMax §2.4, eq. 12).
//
// ΔQ = Q(candidate) − Q(baseline) with a 95% paired task bootstrap (tasks resampled with replacement, the same
// draw for both arms, seeded and deterministic). Verdict from the CI [ℓ, u] and the resource change:
//   superior       ℓ > 0            + resource not higher → valid optimization
//                                   + resource higher     → quality–cost trade-off (report separately)
//   non-inferior   −ε < ℓ ≤ 0       + resource lower      → valid optimization
//                                   + resource not lower  → not an optimization
//   inferior       u ≤ −ε           + resource lower      → cost–quality trade-off (not an optimization)
//                                   + resource not lower  → not an optimization
//   crosses margin ℓ ≤ −ε < u       + resource lower      → inconclusive (add runs)
//                                   + resource not lower  → not an optimization
// Without a pre-registered ε the gate reports the interval and no verdict.

/** mulberry32: small deterministic PRNG so the bootstrap gives the same interval on every machine. */
export function seededRandom(seed) {
  let state = (Number(seed) >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value, digits = 4) => (value === null || value === undefined || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits);

/** A trial row counts as accepted only when the verified verdict is pass (pending / unknown / blocked are not). */
export const isAccepted = row => Boolean(row) && !row.blocked && row.status === 'pass';

/**
 * Per-task quality over the ASSIGNED trials: taskIds × k. Missing trials (never ran, abandoned, over budget) count as 0.
 * Returns Map taskId → { accepted, assigned, q }.
 */
export function taskQuality(rows, taskIds, k) {
  const out = new Map(taskIds.map(id => [id, { accepted: 0, assigned: k, ran: 0 }]));
  for (const row of rows) {
    const entry = out.get(row.taskId);
    if (!entry || row.trial > k) continue; // a trial outside the assignment is not part of this experiment
    entry.ran += 1;
    if (isAccepted(row)) entry.accepted += 1;
  }
  for (const entry of out.values()) entry.q = entry.accepted / entry.assigned;
  return out;
}

/** Arm-level quality: accepted / assigned (every assigned trial in the denominator). */
export function armQuality(rows, taskIds, k) {
  const per = taskQuality(rows, taskIds, k);
  let accepted = 0; let ran = 0;
  for (const entry of per.values()) { accepted += entry.accepted; ran += Math.min(entry.ran, k); }
  const assigned = taskIds.length * k;
  return { accepted, assigned, ran, notRun: assigned - ran, q: assigned ? accepted / assigned : null };
}

/**
 * 95% (default) paired task bootstrap of ΔQ = Q(cand) − Q(base) over the shared task list.
 * Deterministic for a given seed. Returns { delta, low, high, resamples, seed, tasks }.
 */
export function pairedBootstrap(baseRows, candRows, taskIds, k, { resamples = 2000, seed = 1, alpha = 0.05 } = {}) {
  const base = taskQuality(baseRows, taskIds, k);
  const cand = taskQuality(candRows, taskIds, k);
  const diffs = taskIds.map(id => cand.get(id).q - base.get(id).q);
  const n = diffs.length;
  if (!n) return { delta: null, low: null, high: null, resamples: 0, seed, tasks: 0 };
  const mean = diffs.reduce((sum, value) => sum + value, 0) / n;
  const random = seededRandom(seed);
  const stats = new Float64Array(resamples);
  for (let r = 0; r < resamples; r += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) sum += diffs[Math.floor(random() * n)];
    stats[r] = sum / n;
  }
  stats.sort();
  const at = p => stats[Math.min(resamples - 1, Math.max(0, Math.round(p * (resamples - 1))))];
  return { delta: round(mean), low: round(at(alpha / 2)), high: round(at(1 - alpha / 2)), resamples, seed, tasks: n };
}

export const GATE_VERDICTS = {
  valid: { label: '有效优化', note: '质量不差于基线（在 ε 内或更好），资源更少' },
  'quality-cost': { label: '质量换成本', note: '质量更好但更贵：单独报告，不算优化' },
  'cost-quality': { label: '成本换质量', note: '更省但质量掉出 ε：单独报告，不算优化' },
  inconclusive: { label: '没有结论', note: '区间跨过 −ε：加跑次数，或按取舍报告' },
  'not-optimization': { label: '不算优化', note: '资源没省，或质量退步' },
  'no-margin': { label: '没有预设 ε', note: '只报区间，不下优化结论' },
  'margin-changed': { label: 'ε 在运行后改过', note: '配置里的 ε 与运行时锁定的不一致，拒绝下结论' },
  'no-resource': { label: '资源没量', note: '质量区间照报；没有可比的资源数，不下优化结论' },
  baseline: { label: '基线', note: '其它臂都和它比' },
};

/**
 * Verdict from the ΔQ interval, ε and the resource change (candidate minus baseline; negative = cheaper).
 * resourceDelta null → 'no-resource'. epsilon null → 'no-margin'.
 */
export function gateVerdict({ low, high, epsilon, resourceDelta }) {
  if (low === null || high === null) return { verdict: 'no-resource', quality: null };
  if (epsilon === null || epsilon === undefined || !Number.isFinite(Number(epsilon))) return { verdict: 'no-margin', quality: low > 0 ? 'superior' : 'unknown' };
  const eps = Number(epsilon);
  const quality = low > 0 ? 'superior' : low > -eps ? 'non-inferior' : high <= -eps ? 'inferior' : 'crosses-margin';
  if (resourceDelta === null || resourceDelta === undefined || !Number.isFinite(resourceDelta)) return { verdict: 'no-resource', quality };
  const lower = resourceDelta < 0;
  const higher = resourceDelta > 0;
  if (quality === 'superior') return { verdict: higher ? 'quality-cost' : 'valid', quality };
  if (quality === 'non-inferior') return { verdict: lower ? 'valid' : 'not-optimization', quality };
  if (quality === 'inferior') return { verdict: lower ? 'cost-quality' : 'not-optimization', quality };
  return { verdict: lower ? 'inconclusive' : 'not-optimization', quality };
}

/**
 * Resource per ASSIGNED trial for one arm, from the best source available, in this order:
 *   measured cost (all trials measured) → measured tokens → the plan's token estimate (labelled 'estimate').
 * Returns { source: 'cost' | 'tokens' | 'estimate' | null, perAssigned, unit }.
 */
export function armResource(rows, assigned, planArm) {
  const measured = rows.filter(row => row.record?.cost?.measured);
  const allMeasured = rows.length > 0 && measured.length === rows.length;
  if (allMeasured && measured.every(row => Number.isFinite(row.record.cost.amount))) {
    const amount = measured.reduce((sum, row) => sum + row.record.cost.amount, 0);
    return { source: 'cost', perAssigned: assigned ? amount / assigned : null, unit: 'cost' };
  }
  if (allMeasured) {
    const tokens = measured.reduce((sum, row) => sum + (row.record.cost.promptTokens ?? 0) + (row.record.cost.completionTokens ?? 0), 0);
    return { source: 'tokens', perAssigned: assigned ? tokens / assigned : null, unit: 'tokens' };
  }
  if (planArm && Number.isFinite(planArm.totalTokens) && planArm.trials) return { source: 'estimate', perAssigned: planArm.totalTokens / planArm.trials, unit: 'tokens (estimate)' };
  return { source: null, perAssigned: null, unit: null };
}

/**
 * The gate for every arm against config.gate.baseline. `lock` is gate.lock.json written when the rows were produced
 * (null when there is none). Returns { baseline, epsilon, metric, lockedEpsilon, arms: [{ arm, ... verdict }] }.
 */
export function qualityGate({ config, arms, taskIds, plan = null, lock = null }) {
  const gate = config.gate ?? {};
  const baselineId = gate.baseline ?? config.arms?.[0]?.id;
  const epsilon = gate.epsilon ?? null;
  const resamples = gate.bootstrap?.resamples ?? 2000;
  const seed = gate.bootstrap?.seed ?? config.sampling?.seed ?? 1;
  const k = config.k;
  const changed = lock && epsilon !== null && Number(lock.epsilon) !== Number(epsilon);
  const base = arms.find(arm => arm.id === baselineId);
  const planById = Object.fromEntries((plan?.arms ?? []).map(entry => [entry.arm, entry]));
  const assigned = taskIds.length * k;
  const baseResource = base ? armResource(base.rows, assigned, planById[base.id]) : { source: null, perAssigned: null };
  const out = arms.map(arm => {
    const quality = armQuality(arm.rows, taskIds, k);
    const resource = armResource(arm.rows, assigned, planById[arm.id]);
    const entry = { arm: arm.id, label: arm.label ?? arm.id, q: round(quality.q), accepted: quality.accepted, assigned: quality.assigned, notRun: quality.notRun, resource: { source: resource.source, perAssigned: round(resource.perAssigned, 2), unit: resource.unit } };
    if (!base || arm.id === baselineId) return { ...entry, verdict: 'baseline', verdictLabel: GATE_VERDICTS.baseline.label, verdictNote: GATE_VERDICTS.baseline.note };
    const ci = pairedBootstrap(base.rows, arm.rows, taskIds, k, { resamples, seed });
    // Compare like with like: both sides must come from the same resource source.
    const comparable = resource.source && resource.source === baseResource.source && baseResource.perAssigned;
    const resourceDelta = comparable ? resource.perAssigned - baseResource.perAssigned : null;
    const relative = comparable ? resourceDelta / baseResource.perAssigned : null;
    const { verdict, quality: qualityClass } = changed ? { verdict: 'margin-changed', quality: null } : gateVerdict({ low: ci.low, high: ci.high, epsilon, resourceDelta });
    return { ...entry, deltaQ: ci.delta, ci: [ci.low, ci.high], qualityClass, resourceDelta: round(resourceDelta, 2), resourceRelative: round(relative), verdict, verdictLabel: GATE_VERDICTS[verdict].label, verdictNote: GATE_VERDICTS[verdict].note };
  });
  return {
    baseline: baselineId, epsilon, metric: gate.metric ?? 'verified pass rate over assigned trials',
    lockedEpsilon: lock?.epsilon ?? null, lockedAt: lock?.lockedAt ?? null,
    bootstrap: { resamples, seed, confidence: 0.95, paired: 'tasks' },
    resourceNote: 'resource per assigned trial: measured cost, else measured tokens, else the plan estimate (tokens, not measured)',
    arms: out,
  };
}

/** What a run writes next to its rows so a later report can prove ε was fixed before the run. */
export function gateLock(config, now = new Date()) {
  return { experiment: config.id, epsilon: config.gate?.epsilon ?? null, baseline: config.gate?.baseline ?? null, metric: config.gate?.metric ?? null, lockedAt: now.toISOString() };
}
