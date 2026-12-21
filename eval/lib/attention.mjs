// Attention minutes (2026-12-21). Adapted from "MiniMax Code" (arXiv 2612.13801, §4.2 eq. 14): instead of timing
// people, convert the text that crosses the human–Iris boundary into minutes at fixed, configurable rates:
//
//   read   = visible tokens / readTokensPerMin        (what Iris shows: reply bubbles + text on its cards)
//   write  = follow-up tokens / writeTokensPerMin     (messages the user sends AFTER the task's initial prompt)
//   switch = session returns × switchSeconds / 60     (each time the user comes back to read a reply)
//   A = Σ (read + write + switch)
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

export const ATTENTION_DEFAULTS = { readTokensPerMin: 300, writeTokensPerMin: 30, switchSeconds: 5, tokenizer: 'approx-cjk1-latin4' };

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
  return { read, write, switch: sw, total: read + write + sw };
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
  let read = 0; let write = 0; let sw = 0; let missing = 0;
  for (const row of rows) {
    if (row.visibleTokens === undefined) missing += 1;
    const minutes = trialMinutes(row, p);
    read += minutes.read; write += minutes.write; sw += minutes.switch;
  }
  const total = read + write + sw;
  const executed = rows.filter(row => !row.blocked);
  const accepted = executed.filter(row => row.status === 'pass').length;
  return {
    minutes: round(total), readMinutes: round(read), writeMinutes: round(write), switchMinutes: round(sw),
    minutesPerTrial: rows.length ? round(total / rows.length, 3) : null,
    acceptedPerAttentionHour: total > 0 ? round(accepted / (total / 60)) : null,
    askRate: executed.length ? round(executed.filter(row => row.asked).length / executed.length, 3) : null,
    missingFacts: missing,
    params: { readTokensPerMin: p.readTokensPerMin, writeTokensPerMin: p.writeTokensPerMin, switchSeconds: p.switchSeconds, tokenizer: p.tokenizer },
  };
}
