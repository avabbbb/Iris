# Steps 4–6: fix first, then checks, then judges

Read this when a failure mode is confirmed and you are deciding how to catch it automatically.

## Contents
- Fix before automating
- Code checks (and derived checks)
- Testing the evaluator: mutation and coverage
- Working-agent facts (routing, constraints, spend)
- Judges and their validation

## Fix before automating

If the prompt or skill never asked for the behaviour, fix that first and re-run the same traces. The
before/after failure rate is the result. Only failure modes that persist get evaluators — an evaluator for a
mode the prompt never addressed only measures the omission.

## Code checks

Default to code. One rule per failure mode, like a unit test, returning pass / fail + reason, living in
`eval/graders/` (chat predicates) or derived from task data in `eval/lib/derived-checks.mjs` (claim vs state,
duplicate paid submit, skill read but not followed, deliverable count). Test each on known passes, fails and a
borderline trace, and compare with the human labels before trusting it. Keyword heuristics get validated the
same way.

The core-intent check (`chat.core_intent`) looks for the task's topic terms in the deliverable; where code
cannot decide, it is a pending judge item — so the task is 「未完成评测」, never a pass.

## Testing the evaluator

- `npm run eval:mutation` replays single-fault mutants of good replies (off-topic, missing deliverable, swapped
  reference, ignored last change, faked success, duplicate paid submit, skill read but not followed, fix that
  breaks earlier content, extra skill read …) and reports caught / pending / missed per mutant type with the
  layer that should catch it. Close cheap misses with derived checks. Mutants measure detectability, never how
  often Iris makes the mistake.
- `npm run eval:coverage` prints tasks, programmatic pass, verified pass, tasks with pending items, pending
  items and real runs. Quote it whenever you quote a pass rate.

## Working-agent facts (filters, not scores)

Dimensions: 技能路由 · 找全找准 · 语义理解 · 审美 · 指令遵循 — labels for filtering, never scores.
Code facts per trace: 预期 / 实际 / 多读 / 漏读 for skills and, separately, for tool groups. Run level: micro
precision / recall / F1 for each; traces where nothing was expected and nothing extra loaded count as correct
(`bothEmpty`), outside the P/R denominators; undeclared tasks are skipped. Also: constraints kept / broken,
tool errors, unapproved spend, canvas writes in read-only tasks. 审美 and 语义理解 stay human pass / fail until a
validated judge exists. Mock numbers only prove the harness.

## Judges

Only for a subjective failure that persists after the prompt fix, with at least 20 Pass and 20 Fail human
labels for that mode to start.

- One criterion per judge, explicit Pass / Fail definitions taken from the critiques.
- 2–4 few-shot examples from the train split only, including one borderline.
- Output `{ "critique": "...", "result": "Pass" | "Fail" }`, critique first.
- Feed only what it needs (instruction following: system rules + the response; aesthetics: brief + image).

Validation:
- ~50 Pass + ~50 Fail labels for the mode, split train 10–20% / dev 40–45% / test 40–45%, disjoint.
- Iterate on dev until TPR > 90% and TNR > 90%, where TPR = judge Pass ∧ human Pass / human Pass and
  TNR = judge Fail ∧ human Fail / human Fail. Inspect every disagreement: a false Pass tightens the Fail
  definition, a false Fail clarifies Pass.
- Run the test split once and report its TPR / TNR. Never raw accuracy; kappa only for human vs human.
- At scale report the corrected pass rate θ = (p_obs + TNR − 1) / (TPR + TNR − 1).
- Re-validate periodically against fresh labels.
