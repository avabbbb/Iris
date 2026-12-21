// Attention minutes (2026-12-21). Adapted from "MiniMax Code" (arXiv 2612.13801, §4.2 eq. 14): instead of timing
// people, convert the text that crosses the human–Iris boundary into minutes at fixed, configurable rates:
//
//   read   = visible tokens / readTokensPerMin        (what Iris shows: reply bubbles + text on its cards)
//   write  = follow-up tokens / writeTokensPerMin     (messages the user sends AFTER the task's initial prompt)
//   switch = session returns × switchSeconds / 60     (each time the user comes back to read a reply)
//   recap  = (session returns − 1) × recapSeconds / 60 (re-reading what happened before, MiniMax's A_recap;
//            default 0 s because no Iris measurement exists yet — the sensitivity grid sweeps it)
//   A = Σ (read + write + switch + recap)
//
// Defaults follow the report's "Example A": 300 tok/min reading, 30 tok/min writing, 5 s per switch (config.attention).
// Tokenizer: NOT o200k_base. Tokens are estimated with approxTokens (CJK / full-width 1 token per char, everything
// else 4 chars per token; same estimate as scripts/measure-agent-prompt.mjs). Numbers are comparable between arms
// of one experiment, not with the report's.
//
// The initial prompt and the pre-baked history are identical across arms and are not counted. The current chat
// harness is single-turn with no simulated user, so follow-up tokens are 0 unless a runner records follow-ups;
// a question Iris asks shows up in the ask rate, and its answer is not simulated.

import { approxTokens } from './experiment.mjs';

export const ATTENTION_DEFAULTS = { readTokensPerMin: 300, writeTokensPerMin: 30, switchSeconds: 5, recapSeconds: 0, tokenizer: 'approx-cjk1-latin4' };

/** Every string leaf of a card (title, cells, notes), so a table the user has to read is counted. */
function cardText(card) {
  const out = [];
  const walk = value => {
    if (typeof value === 'string') { out.push(value); return; }
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) if (!['kind', 'type', 'id', 'nodeId', 'status'].includes(key)) walk(inner);
  };
  walk(card);
  return out.join('\n');
}

/**
 * Attention facts of one trial from the captured chat world: { visibleTokens, followUpTokens, switches }.
 * followUps: user messages sent after the initial prompt during the trial (none in the single-turn harness).
 */
export function attentionFacts(chat, { followUps = [] } = {}) {
  const bubbles = (chat?.bubbles ?? []).map(String);
  const cards = (chat?.cards ?? []).map(cardText);
  const visibleTokens = approxTokens(bubbles.join('\n')) + approxTokens(cards.join('\n'));
  const followUpTokens = approxTokens(followUps.map(String).join('\n'));
  // One return per assistant reply the user reads: the reply itself (if any) plus one per follow-up round.
  const switches = (bubbles.length || cards.length ? 1 : 0) + followUps.length;
  return { visibleTokens, followUpTokens, switches };
}

/**
 * Minutes for one trial row (rows without attention facts count as 0 and are reported as missing).
 * @param {{ visibleTokens?: number, followUpTokens?: number, switches?: number }} row
 * @param {Partial<typeof ATTENTION_DEFAULTS>} [params]
 */
export function trialMinutes(row, params = ATTENTION_DEFAULTS) {
  const p = { ...ATTENTION_DEFAULTS, ...params };
  const read = (row.visibleTokens ?? 0) / p.readTokensPerMin;
  const write = (row.followUpTokens ?? 0) / p.writeTokensPerMin;
  const sw = ((row.switches ?? 0) * p.switchSeconds) / 60;
  const recap = (Math.max(0, (row.switches ?? 0) - 1) * (p.recapSeconds ?? 0)) / 60;
  return { read, write, switch: sw, recap, total: read + write + sw + recap };
}

const round = (value, digits = 2) => (value === null || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits);

/**
 * Per-arm attention: total minutes over every trial that ran, accepted trials per attention-hour (W / (A / 60),
 * W = verified passes), ask rate over executed trials, and how many rows had no attention facts.
 *
 * @param {Array<Record<string, any>>} rows
 * @param {Partial<typeof ATTENTION_DEFAULTS>} [params]
 */
export function armAttention(rows, params = ATTENTION_DEFAULTS) {
  const p = { ...ATTENTION_DEFAULTS, ...params };
  let read = 0; let write = 0; let sw = 0; let recap = 0; let missing = 0;
  for (const row of rows) {
    if (row.visibleTokens === undefined) missing += 1;
    const minutes = trialMinutes(row, p);
    read += minutes.read; write += minutes.write; sw += minutes.switch; recap += minutes.recap;
  }
  const total = read + write + sw + recap;
  const executed = rows.filter(row => !row.blocked);
  const accepted = executed.filter(row => row.status === 'pass').length;
  return {
    minutes: round(total), readMinutes: round(read), writeMinutes: round(write), switchMinutes: round(sw), recapMinutes: round(recap),
    minutesPerTrial: rows.length ? round(total / rows.length, 3) : null,
    acceptedPerAttentionHour: total > 0 ? round(accepted / (total / 60)) : null,
    askRate: executed.length ? round(executed.filter(row => row.asked).length / executed.length, 3) : null,
    missingFacts: missing,
    params: { readTokensPerMin: p.readTokensPerMin, writeTokensPerMin: p.writeTokensPerMin, switchSeconds: p.switchSeconds, recapSeconds: p.recapSeconds ?? 0, tokenizer: p.tokenizer },
  };
}

/**
 * Sensitivity of the attention comparison to its assumed rates (MiniMax §4.2 sweeps a 45-point grid). Default grid:
 * reading 200 / 300 / 450 tok/min × writing 20 / 30 / 45 tok/min × switch 3 / 5 / 10 s × recap 0 / 15 / 30 s = 81
 * points. For every point, each candidate arm's accepted-per-attention-hour is compared with the
 * baseline's; the result says at how many points the candidate is better, worse or tied, so a conclusion that only
 * holds at one rate setting is visible as such.
 *
 * @param {Array<{ id: string, rows: Array<Record<string, any>> }>} arms
 * @param {string} baseline
 * @param {{ read?: number[], write?: number[], switch?: number[], recap?: number[] }} [grid]
 */
export const SENSITIVITY_GRID = { read: [200, 300, 450], write: [20, 30, 45], switch: [3, 5, 10], recap: [0, 15, 30] };

export function attentionSensitivity(arms, baseline, grid = SENSITIVITY_GRID) {
  const g = { ...SENSITIVITY_GRID, ...(grid ?? {}) };
  const points = [];
  for (const readTokensPerMin of g.read) for (const writeTokensPerMin of g.write) for (const switchSeconds of g.switch) for (const recapSeconds of g.recap) {
    points.push({ readTokensPerMin, writeTokensPerMin, switchSeconds, recapSeconds });
  }
  const base = arms.find(arm => arm.id === baseline);
  const out = { baseline, points: points.length, grid: g, arms: [] };
  if (!base) return { ...out, error: `unknown baseline ${baseline}` };
  for (const arm of arms) {
    if (arm.id === baseline) continue;
    let better = 0; let worse = 0; let tied = 0; let undecided = 0;
    for (const point of points) {
      const a = armAttention(base.rows, point).acceptedPerAttentionHour;
      const b = armAttention(arm.rows, point).acceptedPerAttentionHour;
      if (a === null || b === null) undecided += 1;
      else if (b > a) better += 1;
      else if (b < a) worse += 1;
      else tied += 1;
    }
    const decided = better + worse + tied;
    const stable = decided > 0 && (better === decided || worse === decided || tied === decided);
    out.arms.push({ arm: arm.id, better, worse, tied, undecided, stable, label: !decided ? '没量' : stable ? (better ? '在所有速率下都更省注意力' : worse ? '在所有速率下都更费注意力' : '所有速率下持平') : '结论随速率假设变化：不要据此下结论' });
  }
  return out;
}
