// Creative round: dry-run plan (what would run, tokens and minutes per arm) and the rules ledger check.
// Nothing here sends a request or generates media.

import { HOUSE_RULES, HOUSE_RULES_VERSION, REASON_TAGS } from './house-rules.mjs';

export const LEDGER_SCHEMA = 'iris.creative-rules-ledger/1';

const semver = v => String(v ?? '').split('.').map(Number);
const cmp = (a, b) => { const x = semver(a); const y = semver(b); for (let i = 0; i < 3; i += 1) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };

/** Counts and splits of a briefs file (also the validation the tests use). */
export function briefStats(briefs) {
  return briefs.evals.map(entry => {
    const tags = entry.expectation_tags ?? [];
    const by = (field, value) => tags.filter(tag => tag[field] === value).length;
    return {
      id: entry.id, name: entry.name, expectations: entry.expectations.length,
      measured: by('kind', 'measured'), judged: by('kind', 'judged'), human: by('kind', 'human'),
      brief: by('origin', 'brief'), convention: by('origin', 'iris-convention'), gates: tags.filter(tag => tag.gate).length,
    };
  });
}

/** Why a briefs file is malformed (empty list = fine). */
export function briefErrors(briefs, { knownChecks = null } = {}) {
  const errors = [];
  const ids = new Set();
  for (const entry of briefs?.evals ?? []) {
    const at = `brief ${entry?.id}`;
    if (!Number.isInteger(entry.id) || ids.has(entry.id)) errors.push(`${at}: id must be a unique integer`);
    ids.add(entry.id);
    for (const field of ['name', 'prompt', 'expected_output']) if (typeof entry[field] !== 'string' || !entry[field]) errors.push(`${at}: ${field} required`);
    if (!Array.isArray(entry.files)) errors.push(`${at}: files must be an array`);
    if (!Array.isArray(entry.expectations) || entry.expectations.length < 12 || entry.expectations.length > 19) errors.push(`${at}: 12–19 expectations`);
    if (!Array.isArray(entry.expectation_tags) || entry.expectation_tags.length !== entry.expectations?.length) { errors.push(`${at}: expectation_tags must align with expectations`); continue; }
    const roles = new Set((entry.deliverables ?? []).map(d => d.role));
    entry.expectation_tags.forEach((tag, index) => {
      const where = `${at} #${index + 1}`;
      if (!['measured', 'judged', 'human'].includes(tag.kind)) errors.push(`${where}: kind`);
      if (!['brief', 'iris-convention'].includes(tag.origin)) errors.push(`${where}: origin`);
      if (tag.gate && tag.gate !== 'safety') errors.push(`${where}: gate must be safety`);
      if (tag.kind === 'measured') {
        if (!tag.measure?.check) errors.push(`${where}: measured needs measure.check`);
        else if (knownChecks && !knownChecks.has(tag.measure.check)) errors.push(`${where}: probe has no check ${tag.measure.check}`);
        if (tag.measure?.on && !['trace', 'inputs'].includes(tag.measure.on) && !roles.has(tag.measure.on)) errors.push(`${where}: measure.on ${tag.measure.on} is not a deliverable role`);
      } else if (tag.measure) errors.push(`${where}: only measured expectations carry a measure`);
      if (/评分|打分|[1-5] ?分/.test(entry.expectations[index])) errors.push(`${where}: no scores`);
    });
    if (!entry.expectation_tags.some(tag => tag.gate === 'safety')) errors.push(`${at}: needs at least one safety gate`);
  }
  return errors;
}

/** Dry-run plan of one creative round: runs per arm, tokens and minutes, and what is still unpriced. */
export function planCreativeRound(config, briefs, { round = 1 } = {}) {
  const n = briefs.evals.length;
  const runs = config.runsPerBrief ?? 1;
  const arms = config.arms.map(arm => {
    const per = config.estimate?.perRun?.[arm.id] ?? { tokens: null, minutes: null };
    const produce = arm.produce === 'once' ? (round === 1 ? n * runs : 0) : n * runs;
    return {
      id: arm.id, label: arm.label, frozen: Boolean(arm.frozen),
      runsThisRound: produce, reused: arm.produce === 'once' && round > 1 ? n * runs : 0,
      tokens: per.tokens === null ? null : produce * per.tokens,
      minutes: per.minutes === null ? null : produce * per.minutes,
      perRun: per,
    };
  });
  const outputs = n * runs * config.arms.length;
  const comparisons = n * runs * (config.judging?.checkers ?? []).filter(c => c.id.startsWith('ab-')).length;
  const judgeTokens = outputs * (config.estimate?.judging?.expectationTokensPerOutput ?? 0) + comparisons * (config.estimate?.judging?.abTokensPerComparison ?? 0);
  const iris = arms.find(arm => arm.id === 'iris');
  const base = config.arms.find(arm => arm.produce === 'once');
  const basePer = base ? config.estimate?.perRun?.[base.id] : null;
  return {
    config: config.id, round, briefs: n, runsPerBrief: runs, arms,
    judging: { outputsGraded: outputs, comparisons, tokens: judgeTokens, note: 'assumed tokens per output / comparison, not measured' },
    totalTokens: arms.reduce((sum, arm) => sum + (arm.tokens ?? 0), 0) + judgeTokens,
    ratioVsBaseline: iris && basePer?.tokens ? Math.round((iris.perRun.tokens / basePer.tokens) * 10) / 10 : null,
    price: config.estimate?.price ?? null,
    money: config.estimate?.price ? 'priced' : 'not priced: no model price and no generation price in the config; the user sets both and a cap before any run',
    source: config.estimate?.source ?? null,
    sent: 0,
  };
}

/** Why a rules ledger is inconsistent with the house rules (empty list = fine). */
export function ledgerErrors(ledger, rules = HOUSE_RULES, version = HOUSE_RULES_VERSION) {
  const errors = [];
  if (ledger?.schema !== LEDGER_SCHEMA) errors.push(`schema must be ${LEDGER_SCHEMA}`);
  if (ledger?.houseRulesVersion !== version) errors.push(`houseRulesVersion ${ledger?.houseRulesVersion} ≠ house-rules.mjs ${version}`);
  const ruleIds = new Set(rules.map(rule => rule.id));
  const covered = new Set();
  const ids = new Set();
  for (const entry of ledger?.entries ?? []) {
    const at = `ledger ${entry?.id}`;
    if (!entry.id || ids.has(entry.id)) errors.push(`${at}: unique id required`);
    ids.add(entry.id);
    if (!entry.finding?.text || !entry.finding?.source) errors.push(`${at}: finding.text and finding.source required`);
    if (entry.finding?.tag !== 'craft') errors.push(`${at}: only a craft finding becomes a rule (taste is recorded as disagreement)`);
    if (!REASON_TAGS.includes(entry.finding?.tag)) errors.push(`${at}: finding.tag must be taste | craft`);
    if (!ruleIds.has(entry.rule) && entry.status !== 'retired') errors.push(`${at}: rule ${entry.rule} not in house-rules.mjs`);
    if (!entry.version || cmp(entry.version, version) > 0) errors.push(`${at}: version ${entry.version} is after ${version}`);
    if (!entry.changelog) errors.push(`${at}: changelog line required`);
    covered.add(entry.rule);
  }
  for (const id of ruleIds) if (!covered.has(id)) errors.push(`house rule ${id} has no ledger entry (where did it come from?)`);
  return errors;
}
