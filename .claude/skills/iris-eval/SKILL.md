---
name: iris-eval
description: Evaluate the quality of Iris Chat / the Iris Agent the Hamel Husain way — read real traces, get the user's pass/fail labels and critiques, turn them into failure modes, fix the prompt first, then add code checks and, only for persistent subjective failures, a judge validated by TPR/TNR. Use this skill whenever the task is about how well Iris itself behaves - reviewing agent traces or the 评测工作台, labeling or finding failure modes, adding or fixing an eval check, mutation tests, coverage or 「未完成评测」, a judge, an ablation or A/B experiment (skills on/off, eager vs lazy tools, cost, attention, prefix cache), checking generated images/videos, or writing an eval report - even when the user only says 评测, eval, benchmark, trace, pass rate or "is this change better". Do NOT use it for unit/E2E tests of the code (vitest / Playwright), for Iris product features unrelated to evaluation, or for evaluating some other agent.
---

# Iris Eval

Iris is a working agent (skills, canvas tools, paid generation, aesthetics), not a coding agent, so its quality
is decided by what a person would accept, not by a test passing. This skill is the loop for measuring that
honestly inside the Iris repo. Adapted from Hamel Husain & Shreya Shankar's evals-skills
(github.com/ai-evals-course/evals-skills, Apache-2.0; notice in `third_party/evals-skills/`), the article
"Creating an LLM Judge That Drives Business Results" (hamel.dev/blog/posts/llm-judge/), VitaBench 2.0 ideas
(proactive, preference, consistency families) and the efficiency rules of the MiniMax Code report
(arXiv 2612.13801: quality gate, attention minutes, prefix cache, two-speed loop; its numbers are
vendor-reported and are never quoted as verified).

## The rules, and why

1. **Look at data before writing any evaluator.** A check written from imagination measures the wrong thing;
   failure modes come from the user's critiques of real traces.
2. **Binary verdicts only:** `通过 / 不通过 / 无法判断` plus a free-text critique. No 1–5, no Likert, no
   per-dimension scoresheet, no aggregate score. A scale hides disagreement and nobody can act on "3.4".
   Call automated evaluators 「检查」, never 评分器 / 打分. The one exception is `itemScore` (passed / decided
   required items, after MiniMax's partial q next to binary z): a diagnostic of how far a failed trial got,
   never a verdict, a pass rate or a gate input.
3. **Fix the prompt before automating.** If the prompt or skill never asked for the behaviour, a check only
   measures that omission. Re-run the same traces after the fix; the before/after rate is the result.
4. **Code before judge.** Anything code can decide (format, skill read, constraint kept, tool error,
   unapproved spend, canvas write in a read-only task) is a code check. A judge is for a subjective failure
   that persists after the prompt fix: one judge per failure mode, critique before verdict, 2–4 few-shot from
   the train split, measured with TPR and TNR on dev, then once on test. Kappa is only for human vs human.
5. **Pending is not pass.** Items and tasks are `pass / fail / unknown / blocked / pending`
   (`eval/lib/verdict.mjs`). A task passes only when every required item passed; a pending or unknown
   required item makes it 「未完成评测」. Report `passAt1` (verified) and `programmaticPassAt1` (code only)
   separately. Every task has a required core intent (`chat.coreIntent`) so an off-topic reply cannot pass.
6. **Test the evaluator, not just Iris.** Mutants show what the checks can and cannot see; they never say
   how often Iris makes the mistake.
7. **Compare only comparable trials, behind a quality gate.** Every trial carries a trial record; every
   efficiency or ablation claim is judged against the baseline arm with ε fixed in the experiment config
   before the run (95% paired task bootstrap). Count every assigned task, so dropping hard tasks cannot make
   an arm look efficient.
8. **Holdout is acceptance-only.** Anything you look at to analyse or tune becomes dev. Run the holdout once,
   when a conclusion is due, and read totals only.
9. **Money and the public repo.** Real model or generation runs need the user's explicit OK with a cap for that
   run; estimate first. Text model for real runs: `deepseek/deepseek-v4-flash` unless the user says otherwise —
   pass `--model`, because `scripts/eval-chat.mjs` defaults to another model. Never commit the holdout set,
   `eval-synth/source/`, xlsx, source images, real names or keys; the redaction scan must report 0 hits.
10. **Report honestly.** Label mock as mock; never present mock pass rates, estimated tokens or another
    vendor's numbers as Iris quality.
11. **Creative output: measure what a script can, compare the rest blind against a frozen baseline.** Briefs in
    `eval/creative/briefs.json` tag every expectation measured / judged / human and brief / iris-convention;
    convention items favour Iris, so their gap is an upper bound. Safety gates are never averaged. A/B reasons
    are tagged taste or craft; only craft becomes a rule (ledger + CHANGELOG). Flips on the frozen baseline are
    grader noise, so a gap smaller than that noise is no result.

## Where are you? Pick the step

| Situation | Do | Read |
|---|---|---|
| Inherited or unfamiliar eval setup | Audit it first | `references/audit.md` |
| Need tasks, or no real traces yet | Steps 1–2 | `references/tasks-and-traces.md` |
| Have traces, no failure taxonomy | Step 3 | `references/error-analysis.md` |
| Have failure modes, want automation | Steps 4–6 | `references/checks-and-judges.md` |
| "Is this change / switch better or cheaper?" | Step 7 | `references/experiments.md` |
| Token cost, prompt cache, lazy tool loading | Step 7 | `references/token-efficiency.md` |
| Generated films / images against creative briefs, baseline, blind A/B | Steps 3–7 for media | `references/creative-briefs.md` |
| Changed model / prompt / skills / tools | Step 8, then Steps 2–3 again | — |

## The loop

1. **Tasks.** Regression set `eval/tasks/chat` (310 tasks, 31 families). New tasks come from dimensions aimed
   at likely failures (功能 × 情况), drafted as tuples the user strikes before phrasing. Every task declares
   its core intent and its routing expectations (`chat.expectedSkills`, `chat.expectedToolGroups`).
2. **Traces.** `node scripts/eval-chat.mjs --mode mock --traces` proves the harness for free. Real traces need
   the OK + cap: `node scripts/eval-chat.mjs --mode real --yes --traces --model deepseek/deepseek-v4-flash`
   with `IRISBENCH_ALLOW_CHAT_MODEL=true` and `CHAT_EVAL_API_KEY`. Start reviewing after ~20, aim for ~100.
3. **Error analysis (the step that matters most).** The user labels in 连接 → 评测 → 评测工作台
   (tabs 队列 / 轨迹 / 进度 / 分析 / 实验 / 生成). You never label for them. Export, group critiques into
   failure modes with a layer, write `eval/review-data/patterns.json`, scan for more instances, propose the
   next batch (`npm run eval:review -- batch --size 20`). `npm run eval:analyze` gives a deterministic,
   evidence-only first cut; the mode names still come from the critiques. Stop when batches stop producing
   new modes.
4. **Fix the prompt / skill**, re-run the same traces, compare.
5. **Code checks** for what persists, derived from task data where possible; prove them with
   `npm run eval:mutation` and `npm run eval:coverage`.
6. **Judge** only for a persistent subjective mode, with ≥20 Pass and ≥20 Fail labels to start, ~50/~50 to
   validate (TPR > 90% and TNR > 90% on dev, test once, report θ = (p_obs + TNR − 1) / (TPR + TNR − 1)).
7. **Experiments, two speeds.** Iterate on a small human-reviewed diagnostic slice (cheap, many rounds); only
   a converged change goes to the full regression suite, through the quality gate, and then once to the
   holdout. `npm run eval:experiment -- plan|run|report <config>`; `npm run eval:prefix-cache` for the prompt
   prefix. The report also gives requests and retries per accepted task, the attention sensitivity grid and,
   when the config has a `leverage` block, a capability's break-even uses.
8. **Keep it alive.** Re-run error discovery after any model, prompt, skill or tool change; re-validate judges
   against fresh labels; final claims use the holdout once. After changing a check, run `npm run eval:rejudge`
   on archived trials (written by `--archive` or a mock experiment run) and read the verdicts that changed
   before trusting a new pass rate: a rise can be a looser check, not a better Iris.

## Inputs and outputs

| You read | You write |
|---|---|
| `eval/tasks/chat/*.json`, `eval/experiments/*.json` | traces and labels in `eval/review-data/` (gitignored) |
| `eval/creative/briefs.json`, the local generation library | `creative-checks.json` in the library (local only), a round report |
| traces: `EvalTrace` in `types/evalTrace.ts` | `eval/review-data/patterns.json` (failure modes) |
| the user's labels: `npm run eval:review -- export` | checks in `eval/graders/`, `eval/lib/derived-checks.mjs` |
| analysis files the workbench reads (coverage, mutation, failures, experiment plan / report) | a report in plain Chinese per `docs/reports/REPORT_STYLE.md` |

## Examples

**Example 1 — critique to check.**
Input: six traces labelled 不通过 with critiques like "没问就改了画布" and "只读任务却挪了节点".
Output: one failure mode `[Iris 真错] 只读任务写画布` in `patterns.json` with the six trace ids; the prompt
gets a sentence first; the mode persists, so a code check (`workflow.mutation_count_equals` already covers
it) plus a mutant row proves it is caught; report the before/after rate on the same traces.

**Example 2 — "eager is faster, switch to it?"**
Output: plan first (tokens per arm, nothing sent), then the gate, not a feeling: on the current mock data the
eager arm is non-inferior on quality but its estimated tokens are +119% → 不算优化. Say it is mock + estimate.

## Reporting

Lead with the conclusion in plain Chinese (`docs/reports/REPORT_STYLE.md`). Always show: trace source
(mock / real), counts, the failure-mode table (mode × count × layer), before/after, judge TPR/TNR if any,
the gate verdict per arm with ε and the interval, attention minutes and cost per accepted task when an
experiment ran, spend, and what is still unknown.

## Later (not done, costs money)

The trigger queries in `evals/trigger-queries.json` and the task prompts in `evals/evals.json` are ready for
skill-creator's description optimisation and with/without-skill runs. Both call a model, so run them only
with the user's OK and a cap.
