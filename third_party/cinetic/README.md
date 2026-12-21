# Cinetic (MIT) — attribution

The creative brief evaluation in `eval/creative/` is adapted from the evaluation design of **Cinetic** by Leonxlnx
(https://github.com/Leonxlnx/cinetic, MIT License, © 2026 Leonxlnx). The license text is in `LICENSE` next to this file
and must be kept.

Read at: `docs/evaluation.md` and `evals/evals.json` on main @ `3f7836b6b7b49f09c4b9768d8930b1ca8004164b`;
`skills/cinetic/scripts/probe.py`, `check-sync.py` and `forensics.py` at tag v1.5.1 @ `a6a6a02202af73e450952b2e04d43c443c6124d2`
(the scripts were removed from main in Cinetic v3). The Studio review pages (`skills/cinetic-studio/assets/*.html`) were read
for the pairwise review layout; no code from them was copied.

| Iris file | Upstream source | What was taken |
|---|---|---|
| `eval/creative/briefs.json` | `evals/evals.json`, `docs/evaluation.md` | the brief format (real-person prompt, expected output, pass/fail expectations with numeric thresholds), a brief with a supplied brand to test overrides, a calm update brief; the briefs themselves are new and about Iris |
| `eval/creative/probe.mjs` | `probe.py`, `check-sync.py`, `forensics.py` | definitions: BT.709 tags, ebur128 loudness and true peak, the 50 ms audio tail under −40 dBFS, stutter = a repeated frame between two moving steps, loop seam ≤ 1.5× the median moving step and < 3.0; rewritten in Node, thresholds come from each expectation |
| `eval/creative/frozen.mjs`, `eval/experiments/creative-cinetic.json` | `docs/evaluation.md` (Setup, Limitations) | baseline = the same agent without the skill but with the strongest real alternative, made once, frozen and re-graded each round so its drift measures grader noise |
| `eval/creative/house-rules.mjs`, `eval/creative/rules-ledger.json`, `eval/analysis/creative-findings.mjs` | `docs/evaluation.md` (What the neutral judge preferred), `CHANGELOG.md` | neutral and house-style comparators; separating taste from craft; only craft findings become versioned rules, each traced finding → rule → version |
| `eval/creative/round-report.mjs` | `docs/evaluation.md` (Results, Cost, Limitations) | the report shape and the standing limitations (one run per brief, LLM judges, expectations written with the skill favour it) |

Modifications: Iris keeps binary expectations and pairwise choices only — no 1–5 rubric and no totals (Cinetic's comparators
score eight dimensions; Iris does not). Expectations are tagged by how they are checked (measured / judged / human) and by
where they come from (the user's brief vs Iris conventions), and safety gates are reported apart and never averaged.
