// Leverage of a reusable capability (2026-12-21). Adapted from "MiniMax Code" (arXiv 2612.13801, §2.2 eq. 8 and §5.3):
// a skill, workflow or tool package c costs B (build) + M (upkeep) once and saves Δ on every later use at
// non-inferior quality. Within ONE resource ledger (tokens, or attention minutes; never added across units):
//
//   Λ   = Σ Δ_i / (B + M)          leverage (> 1 means it has paid for itself)
//   c̄(n) = c0 − Δ̄ + (B + M) / n    amortised cost per task after n uses
//   n*  = (B + M) / Δ̄              break-even number of uses
//
// Δ̄ comes from a paired experiment: resource per accepted task without the capability minus with it. It only
// counts when the quality gate says the "with" arm is not worse (verdict 有效优化); otherwise there is no saving
// to amortise and the result says why.

const round = (value, digits = 2) => (value === null || value === undefined || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits);

/**
 * @param {object} input
 * @param {number|null} input.build      B, in the ledger's unit
 * @param {number} [input.upkeep]        M so far, same unit (default 0)
 * @param {number|null} input.withoutPerTask   c0: resource per accepted task without the capability
 * @param {number|null} input.withPerTask      resource per accepted task with it
 * @param {number} [input.uses]          n: uses so far (for Λ and c̄(n))
 * @param {string} [input.unit]
 */
export function leverage({ build, upkeep = 0, withoutPerTask, withPerTask, uses = 0, unit = 'tokens' }) {
  const missing = [];
  if (!Number.isFinite(build) || build < 0) missing.push('build');
  if (!Number.isFinite(withoutPerTask)) missing.push('withoutPerTask');
  if (!Number.isFinite(withPerTask)) missing.push('withPerTask');
  if (missing.length) return { unit, ok: false, reason: `没量：缺 ${missing.join(', ')}` };
  const saving = withoutPerTask - withPerTask;
  const cost = build + (Number.isFinite(upkeep) ? upkeep : 0);
  if (saving <= 0) return { unit, ok: false, saving: round(saving), reason: '没有节省：用了它每个任务并不更省，回本次数无意义' };
  return {
    unit,
    ok: true,
    saving: round(saving),
    buildPlusUpkeep: round(cost),
    breakEvenUses: round(cost / saving, 1),
    leverage: uses > 0 ? round((saving * uses) / cost, 3) : null,
    amortisedPerTask: uses > 0 ? round(withoutPerTask - saving + cost / uses) : null,
    uses,
  };
}

/**
 * Leverage from an experiment report: config.leverage = { capability, withArm, withoutArm, unit: 'tokens'|'minutes',
 * build, upkeep?, uses? }. Needs the gate verdict of withArm vs baseline when withoutArm is the baseline, or both
 * arms measured. Returns null when the config has no leverage block.
 */
export function experimentLeverage({ config, arms, gate }) {
  const spec = config?.leverage;
  if (!spec) return null;
  const byId = Object.fromEntries(arms.map(arm => [arm.id, arm]));
  const pick = arm => {
    if (!arm) return null;
    if (spec.unit === 'minutes') {
      const accepted = arm.metrics?.assigned ? Math.round((arm.metrics.acceptedPerAssigned ?? 0) * arm.metrics.assigned) : 0;
      return accepted && arm.attention?.minutes !== null ? arm.attention.minutes / accepted : null;
    }
    return arm.metrics?.tokensPerAccepted ?? null;
  };
  const withArm = byId[spec.withArm];
  const withoutArm = byId[spec.withoutArm];
  const base = { capability: spec.capability ?? spec.withArm, withArm: spec.withArm, withoutArm: spec.withoutArm };
  if (!withArm || !withoutArm) return { ...base, ok: false, reason: `未知的 arm: ${!withArm ? spec.withArm : spec.withoutArm}` };
  // The saving only counts at non-inferior quality. With the "without" arm as gate baseline, read the with-arm's verdict.
  if (gate?.baseline === spec.withoutArm) {
    const verdict = gate.arms?.find(entry => entry.arm === spec.withArm)?.verdict ?? null;
    if (verdict && !String(verdict).startsWith('有效优化')) return { ...base, ok: false, verdict, reason: `质量门结论是「${verdict}」，没有可以摊销的节省` };
  }
  // With the capability as the baseline, the gate judges REMOVING it: if removing it is a valid optimization, the
  // capability costs more than it saves at the same quality.
  if (gate?.baseline === spec.withArm) {
    const verdict = gate.arms?.find(entry => entry.arm === spec.withoutArm)?.verdict ?? null;
    if (verdict && String(verdict).startsWith('有效优化')) return { ...base, ok: false, verdict, reason: `去掉它反而是「${verdict}」：它没有省下东西` };
  }
  if (withArm.source !== 'real' || withoutArm.source !== 'real') return { ...base, ok: false, reason: 'mock 或缺数据：回本次数只在真实运行后计算' };
  return { ...base, ...leverage({ build: spec.build ?? null, upkeep: spec.upkeep ?? 0, withoutPerTask: pick(withoutArm), withPerTask: pick(withArm), uses: spec.uses ?? 0, unit: spec.unit ?? 'tokens' }) };
}
