// Creative findings from anonymous A/B reasons (评测工作台 → 生成 → 两两比较), browser-safe and pure.
//
// Each A/B reason is tagged by the person (or judge) who wrote it:
//   craft  a fault anyone could point at in the frames, audio or files (a cut off the beat, text that leaves
//          before it can be read, a hand with six fingers) → a RULE CANDIDATE for the house rules
//   taste  a preference reasonable people disagree on (warmer palette, serif type) → RECORDED DISAGREEMENT,
//          never a rule; the house-style comparison exists to make it visible, not to settle it
// An untagged reason is listed so someone tags it; it is neither. Idea from Cinetic's evaluation, which separates
// taste from craft before turning findings into versioned rules (github.com/Leonxlnx/cinetic, MIT).
//
// A candidate becomes a rule only by a human edit: a line in eval/creative/house-rules.mjs, an entry in
// eval/creative/rules-ledger.json (finding → rule → version) and a CHANGELOG line, in one commit.

const MODES = ['neutral', 'house'];

function sideOf(row, items) {
  const byId = new Map(items.map(item => [item.id, item]));
  if (row.choice === 'a') return byId.get(row.a)?.id ?? row.a;
  if (row.choice === 'b') return byId.get(row.b)?.id ?? row.b;
  return null;
}

/**
 * @param {{ comparisons: Array<object>, items?: Array<object> }} input  GenComparison rows (newest per pair, reviewer, mode)
 * @returns {{ ruleCandidates, disagreements, untagged, byMode, inputs }}
 */
export function creativeFindings({ comparisons = [], items = [] } = {}) {
  const ruleCandidates = [];
  const disagreements = [];
  const untagged = [];
  const byMode = Object.fromEntries(MODES.map(mode => [mode, { comparisons: 0, craft: 0, taste: 0, untagged: 0, noReason: 0 }]));
  for (const row of comparisons) {
    const mode = MODES.includes(row.mode) ? row.mode : 'neutral';
    byMode[mode].comparisons += 1;
    const reason = String(row.reason ?? '').trim();
    if (!reason) { byMode[mode].noReason += 1; continue; }
    const evidence = { pairId: row.pairId, group: row.group, mode, choice: row.choice, preferred: sideOf(row, items), reviewer: row.reviewer, timestamp: row.timestamp, quote: reason.slice(0, 400) };
    if (row.reasonTag === 'craft') { byMode[mode].craft += 1; ruleCandidates.push({ status: 'candidate', next: '人看过后写进 house-rules.mjs + rules-ledger.json + CHANGELOG（同一个提交）', evidence }); } else if (row.reasonTag === 'taste') { byMode[mode].taste += 1; disagreements.push({ status: 'recorded', evidence }); } else { byMode[mode].untagged += 1; untagged.push({ status: 'needs-tag', evidence }); }
  }
  return { ruleCandidates, disagreements, untagged, byMode, inputs: { comparisons: comparisons.length } };
}
