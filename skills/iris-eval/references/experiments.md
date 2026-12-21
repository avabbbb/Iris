# Step 7: experiments — trial records, ablations, the quality gate, attention and cost

Read this before answering any "is this change / switch / model better or cheaper?" question.

## Contents
- Two-speed loop
- Trial records: compare only comparable trials
- Experiment config and the three commands
- Quality gate (non-inferiority)
- Attention minutes
- Cost per accepted task
- What to report

## Two-speed loop

Full-suite runs are expensive, so iterate in two speeds (rule adapted from MiniMax Code §6.1):

1. **Inner loop, fast and cheap.** Pick a small, human-reviewed diagnostic slice: tasks whose traces the user
   already labeled and that expose a general flaw (prompt, tool contract, context, runtime), not a quirk of one
   task. Iterate there — offline replays (`npm run eval:prefix-cache`, `npm run eval:experiment -- plan`), mock
   runs, a handful of real trials with the user's OK — until the change converges. Use `--tasks-file` to run
   only the slice.
2. **Outer loop, once per converged change.** Run the full regression suite for every arm, pass the result
   through the quality gate, and only then run the holdout once for acceptance (totals only).

Why: tuning on the full suite turns it into a training set, and tuning on the holdout destroys it. A slice that
was looked at is dev by definition; that is fine, as long as the claim comes from the full suite and the
holdout.

## Trial records

Every trial carries a record (`eval/lib/trial-record.mjs`, schema `iris.trial-record/1`): task id + version,
commit, model, prompt version / hash, tool loading, switches, environment snapshot id, budget, tool calls and
errors, cost (measured or not), latency, canvas end state, artifacts. Two numbers are compared only when their
records match on everything except the switch under test.

## Experiment config and commands

An experiment config (`eval/experiments/phase1-pilot.json`) fixes, before anything runs: the tasks
(`tasks.select`, never the holdout), the model, budget, sampling seed, k (for Pass^k), the arms (switches from
`eval/lib/ablation.mjs`; a switch without a real product toggle is refused, never faked), the comparisons, the
quality gate (`gate.baseline`, `gate.epsilon`, bootstrap resamples and seed) and the attention rates
(`attention`).

- `npm run eval:experiment -- plan eval/experiments/phase1-pilot.json` — trials and a token estimate per arm;
  nothing is sent. Writes `experiment-plan.json` for the 实验 tab.
- `npm run eval:experiment -- run eval/experiments/phase1-pilot.json --mock` — offline replay of committed mock
  replies, only to exercise the pipeline. `--real` prints the per-arm paid commands and runs them only with
  `--yes`, the eval-chat opt-ins and the user's OK.
- `npm run eval:experiment -- report eval/experiments/phase1-pilot.json` — per arm: Pass@1, Pass^k,
  programmatic pass, 「未完成评测」, false success, ask and intervention rate, cost per accepted task,
  attention minutes, latency; the quality gate per arm; arm-vs-arm diffs with flipped-task examples. Writes
  `experiment-report.json` for the 实验 tab.

Every run writes `gate.lock.json` next to its rows (ε as it was when the trials ran).

## Quality gate

Rule adapted from MiniMax Code §2.4 (implementation `eval/lib/quality-gate.mjs`). A saving only counts when
quality did not get worse by more than ε, and ε is chosen before the data exists — otherwise the margin gets
picked to fit the result.

- Quality Q of an arm = accepted (verified pass) trials / **assigned** trials (tasks × k). Trials that never
  ran, were blocked, ran over budget or are 「未完成评测」 count as not accepted. That is the guard against
  "abandoning hard tasks": skipping them cannot raise Q or lower cost per accepted task.
- ΔQ = Q(candidate) − Q(baseline) with a 95% paired task bootstrap (tasks resampled with replacement, the same
  draw for both arms; seeded, so the interval is reproducible).
- Resource per assigned trial: measured cost, else measured tokens, else the plan's estimate (labelled as an
  estimate). Arms are compared only on the same resource source.
- Verdicts:

| ΔQ interval [ℓ, u] | Resource vs baseline | Verdict |
|---|---|---|
| ℓ > 0 (superior) | not higher | 有效优化 (valid) |
| ℓ > 0 | higher | 质量换成本 (quality–cost trade-off, report separately) |
| −ε < ℓ ≤ 0 (non-inferior) | lower | 有效优化 (valid) |
| −ε < ℓ ≤ 0 | not lower | 不算优化 |
| u ≤ −ε (inferior) | lower | 成本换质量 (cost–quality trade-off, not an optimization) |
| ℓ ≤ −ε < u (crosses margin) | lower | 没有结论 (inconclusive: add runs) |
| inferior or crosses | not lower | 不算优化 |

  No ε in the config → the config is refused. ε changed after the run (differs from `gate.lock.json`) → no
  verdict. Resources not comparable → no verdict, interval still reported.

## Attention minutes

Rule adapted from MiniMax Code §4.2 (implementation `eval/lib/attention.mjs`). An agent that saves tokens by
making the user read and type more has only moved the cost to a person, so convert the text crossing the
boundary into minutes:

- read = tokens the user is shown (reply bubbles + text on cards) / 300 per minute;
- write = follow-up tokens the user sends after the first prompt / 30 per minute;
- switch = 5 s per return to the session.

Rates live in the config's `attention` block. Tokens are estimated (CJK 1 token per char, other text 4 chars per
token), not o200k_base, so the minutes compare arms of one experiment, not other reports. Per arm: attention
minutes, accepted tasks per attention-hour, ask rate. The current chat harness is single-turn with no simulated
user, so "write" is 0 and questions show up only in the ask rate — say so when you report it.

## Cost per accepted task

Cost of every trial that ran (failed, pending and blocked ones included) ÷ accepted trials, and only when every
trial's usage was measured (otherwise 没量). The same rule gives tokens per accepted task. Mock runs have no
cost.

## What to report

Per arm: source (mock / real), Q with accepted / assigned, ΔQ and its interval, ε and whether it was locked,
resource per assigned trial and its source, the verdict, attention minutes, accepted per attention-hour, ask
rate, cost per accepted task. Never collapse these into one score. Mock rows and estimated resources only show
that the gate works; say so in the first sentence about them.
