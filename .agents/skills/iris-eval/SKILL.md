---
name: iris-eval
description: Evaluate Iris Chat / Agent quality the Hamel way — real traces, human pass/fail with critiques, failure modes, then targeted checks and validated judges. Use when asked to evaluate Iris, review agent traces, find failure modes, add an eval check or LLM judge, validate a judge, or report eval results. Do NOT use for unit/E2E tests of code (use vitest / Playwright).
---

# Iris Eval

Adapted for Iris from Hamel Husain & Shreya Shankar's evals-skills
(github.com/ai-evals-course/evals-skills, Apache-2.0) and the article
"Creating an LLM Judge That Drives Business Results" (hamel.dev/blog/posts/llm-judge/).
Iris is a **working agent** (skills, canvas tools, paid generation, aesthetics),
not a coding agent; the steps below are tuned for that.

## Non-negotiable rules

1. **Look at data before writing any evaluator.** No new check or judge until
   human-reviewed traces show the failure mode.
2. **Binary only.** Human and machine verdicts are `通过 / 不通过 / 无法判断`
   plus a free-text critique. No 1–5, no Likert, no per-dimension scoresheets,
   no dropdown taxonomies in the labeling flow. Call automated evaluators
   「检查」, never 评分器 / 打分.
3. **Code before judge.** Anything code can decide (format, skill loaded,
   constraint kept, tool error, unapproved spend, canvas write in a read-only
   task) is a code check. A judge only for subjective failures that persist
   after the prompt is fixed.
4. **One judge = one failure mode**, critique before verdict, 2–4 few-shot
   examples from the train split only.
5. **Judges are measured with TPR and TNR**, never raw accuracy. Kappa is only
   for human-vs-human agreement.
6. **Spending money needs the user's explicit OK** with a token cap for that
   run. Text model for real runs: `deepseek/deepseek-v4-flash` only, unless the
   user says otherwise — pass it with `--model` or `CHAT_EVAL_MODEL`, because
   `scripts/eval-chat.mjs` defaults to `deepseek/deepseek-v4.1-flash`.
   Estimate first (`npm run eval:chat:estimate`).
7. **Public repo hygiene.** Never commit the holdout set, `eval-synth/source/`,
   xlsx, source images, real names, or keys. Redaction scan must be 0 hits
   before any push.
8. **Report honestly.** Mock traces are labeled mock; never present mock pass
   rates as Iris quality. Don't quote other people's benchmark numbers as
   verified.
9. **Pending is not pass.** Every check and every task is pass / fail /
   unknown / blocked / pending (`eval/lib/verdict.mjs`). A task passes only
   when every required item passed; a pending or unknown required item makes
   it 「未完成评测」. Report `programmaticPassAt1` (code checks only) and
   `passAt1` (verified) separately, plus `npm run eval:coverage` (tasks,
   programmatic pass, tasks with pending items, pending items, real runs).
10. **Every task has a required core intent** (`chat.coreIntent`, what the
   user actually asked for), derived from the task's own data by
   `eval/lib/core-intent.mjs` (`npm run eval:core-intent -- --check`). Code
   checks it where it can (`chat.core_intent`: topic terms in the
   deliverable's content); otherwise it is a pending judge item. A new family
   needs a core-intent rule before its tasks can pass.
11. **Test the evaluator, not just Iris.** `npm run eval:mutation` replays
   single-fault mutants of good replies (off-topic, missing deliverable,
   swapped reference, ignored last change, faked success, duplicate paid
   submit, skill read but not followed, fix that breaks earlier content …)
   and reports caught / pending / missed per mutant type with the layer that
   should catch it. Close cheap misses with code checks derived from task data
   (`eval/lib/derived-checks.mjs`). Mutants measure detectability, never how
   often Iris makes the mistake.
12. **Compare only comparable trials.** Every trial carries a record
   (`eval/lib/trial-record.mjs`: task version, commit, model, prompt hash,
   tool loading, switches, environment snapshot, budget, cost, canvas end
   state). Ablations go through an experiment config
   (`eval/experiments/phase1-pilot.json`) and `npm run eval:experiment -- plan` first
   (token estimate per arm, nothing sent). Switches without a real product
   toggle are refused, never faked.
13. **Analyse failures from evidence.** `npm run eval:analyze` clusters
   failed traces deterministically (layer + most consequential failed check +
   tool error codes) into records with facts, evidence (trace / step / quote),
   a separate root-cause *hypothesis*, a fix and a regression case; a record
   without evidence is rejected. The evaluator is a layer too (human vs code
   disagreements, mutants left to a judge, pending items). The optional LLM
   pass stays off unless the user OKs the spend.
14. **Holdout is acceptance-only.** Any task you look at to analyse failures
   or tune prompts / skills / checks becomes dev. Run the holdout once, when a
   conclusion is due, and read totals only. Before adding holdout families,
   check for shared clauses / templates / assets with the regression set.

## Route: what situation are you in?

| Situation | Go to |
|---|---|
| No real traces yet | Step 1 → 2 |
| Have traces, no failure taxonomy | Step 3 |
| Have failure modes, want automation | Step 4 / 5 |
| Have a judge, unsure if trustworthy | Step 6 |
| Changed model / prompt / skills / tools | Step 7 (re-run 2–3) |
| Inherited an eval setup | Audit with `references/audit.md` first |

## Step 1 — Inputs (tasks)

- Regression set: `eval/tasks/chat` (310 tasks, 31 families: 27 from a real
  project + 4 skill-routing families S40–S43). Holdout (120) lives outside the
  repo; touch it only for the final measurement.
- New tasks come from **dimensions aimed at likely failures**, not arbitrary
  variety. Iris default dimensions:
  - **功能**: 写分镜 / 改分镜版本 / 写提示词 / 审片 / 整理画布 / 核对剪辑清单 / 写话术 …
  - **情况**: 正常 / 中途改规则 / 画布很乱 / 放不下 / 生成超时 / 余额不足 / 缺参考
- Show the user ~20 draft tuples (功能 × 情况) and let them strike unrealistic
  ones before generating more. Generate tuples first, then phrasing, in two
  separate prompts (one-shot generation is repetitive).
- Always include these families (from VitaBench 2.0 ideas):
  - **proactive**: key info deliberately missing → Pass only if Iris asks one
    focused question before acting or spending.
  - **preference ablation**: same task run with memory as-is and with
    ground-truth preferences injected (separates "didn't remember" from
    "remembered but misapplied").
  - **consistency**: a fixed subset run k=3 times, report Pass^k.
- Each task declares two routing expectations (`eval/review/trace.mjs` reads
  `chat?.expectedSkills` and `chat.expectedToolGroups`):
  - `chat.expectedSkills`: skill ids the turn must read with `iris_skill_read`
    (`vox-director`, `still-mad`, `creative-media-prep`). `[]` means "read
    none" and is scored: any read is 多读 (a false positive).
  - `chat.expectedToolGroups`: `iris_tools_load` families (`canvas`,
    `generate`, `media`, `research`, `misc`) the turn needs.
  - `chat.optionalSkills` / `chat.optionalToolGroups`: neither required nor
    counted as 多读 — only for cases you genuinely cannot decide; say why in
    `chat.routingNote`.
  - Skill families need negatives: requests that only resemble a skill
    (shorten a narration line, i2v one still, dedupe rows of text) and must
    read nothing. Put a `chat.skill_read#skill-routing` check on them
    (`include` / `exclude`, or `none: true`), and `chat.tools_called` when a
    specific tool must (or must not) run.
  - `iris-eval` (this skill) is a dev skill for coding agents. It is excluded
    from Iris Chat's own skill index and no task may expect it.

## Step 2 — Run and capture full traces

- Mock (free, only proves the harness): `node scripts/eval-chat.mjs --mode mock --traces`
  or `npm run eval:review:seed`.
- Real (paid, needs user OK + cap): `node scripts/eval-chat.mjs --mode real --yes --traces`
  with `IRISBENCH_ALLOW_CHAT_MODEL=true` and `CHAT_EVAL_API_KEY` set; without
  all three the script refuses to start.
- `--traces` writes one trace per trial to `eval/review-data/` (gitignored), or
  to the directory given after it.
- Prior turns must be real separate user/assistant messages, never pasted into
  the first user message.
- A trace (`EvalTrace`, `types/evalTrace.ts`) must hold: task + history, every
  Iris message/card, tool calls with args and results, skills loaded, tool
  groups loaded, spend events, generated images/videos, canvas before/after.
- Real runs load tools the product's way: lazy (core tools first, the rest via
  `iris_tools_load`). `--tool-loading eager` is an explicit opt-out
  (`node scripts/eval-chat.mjs --mode real --yes --traces --tool-loading eager`);
  say which mode a number came from. Skill reads and tool loading run inside
  the kernel, so the runner takes them from the kernel's own steps — if
  "loaded skills" is always empty on real traces, that capture broke.
- Target ~100 diverse traces for saturation; start reviewing after the first 20.

## Step 3 — Error discovery (the most important step)

- Open 连接 → 评测 → 评测工作台 (live data comes from the dev server, `npm run dev`; elsewhere import a
  `traces.jsonl`). Batches:
  `npm run eval:review -- batch --size 20` (~65% cluster representatives +
  ~35% random). `npm run eval:review -- summary` prints counts and verdicts;
  `npm run eval:review -- push-langfuse` mirrors traces to a self-hosted
  Langfuse when the `LANGFUSE_*` env is set (see `docs/dev/langfuse-self-host.md`).
- The **domain expert (the user)** reads full traces and writes only:
  verdict + a critique specific enough that a newcomer could apply it
  (e.g. "没问就改了画布", "提示词里又写了字幕"). Select text → margin note.
- You (the agent) never label for the user. You:
  1. `npm run eval:review -- export` → read
     `eval/review-data/annotations.export.jsonl` (or the `--out FILE` you gave);
  2. group critiques into failure modes → write `eval/review-data/patterns.json`
     as `{ "failureModes": [{ "id", "name", "description", "traceIds" }] }`
     (`EvalFailureMode` in `types/evalTrace.ts`; the workbench's 进度 view shows
     it). `npm run eval:analyze` gives a deterministic first cut from the
     failed checks, labels and mutation results (`failures.json`, shown in the
     workbench's 「分析」 tab with coverage and the evaluator-check table); the
     failure-mode names still come from the user's critiques;
  3. classify each mode's **layer**: 题目错 (task) / 检查错 (check) /
     标准不清 (rubric) / Iris 真错 — there is no layer field, so start the
     `description` with it, e.g. `[Iris 真错] …`;
  4. scan all traces for more instances and push them as suggestions the
     user accepts or dismisses (favor recall);
  5. propose the next batch to cover gaps; tell the user when earlier traces
     deserve a re-read (criteria drift).
- Stop when new batches stop producing new failure modes. Output: a table of
  failure mode × count × layer.

### Generation outputs (images / videos): the 生成 queue

Same rules, applied to what Iris (or a project) already generated. Step 1 only
labels; nothing is generated and nothing is paid for.

- The **frozen generation library** is a local folder: `manifest.jsonl`
  (`GenItem`, `types/evalGen.ts`, schema `eval/schema/gen-item.schema.json`)
  plus the media it points at. One row per existing output: id, kind
  (image / video), media path, brief, prompt, references, model / provider,
  source, `group` (variants of the same brief / shot share it), `attempt` /
  `parentId` for redos. It stays on the reviewer's machine
  (`eval/review-data/gen-library/` or `IRIS_GEN_LIBRARY`): never commit media,
  prompts with real names, or source data. `npm run eval:review -- gen-demo`
  writes a mock library (code-drawn placeholders) to try the UI.
- Check it: `npm run eval:review -- gen-check` (counts by kind / source, groups
  with variants, missing files). Report the real count; never generate to pad it.
- The user labels in 连接 → 评测 → 评测工作台 → 生成 (dev server:
  `IRIS_GEN_LIBRARY=<folder> npm run dev`; elsewhere 「导入生成库文件夹」).
  Each item: the media large, its brief / prompt / references and other
  versions in the group; `通过 / 不通过 / 无法判断` + one critique written
  against the brief (P / F / U, J / K, Esc back to the list). Items with no
  recorded brief can only be judged on visible defects. The original
  project's history of an output is in the manifest but never shown while
  labeling.
- `npm run eval:review -- gen-export` → `annotations.export.jsonl` in the
  library (`item_id, group, kind, source, model, attempt, verdict, critique,
  reviewer, timestamp`). From there: group critiques into failure modes as in
  Step 3; a VLM critic is a judge (Steps 5–6: one failure mode each, TPR / TNR
  against these labels); a repair loop is compared with best-of-N at equal
  spend using `group` and `attempt`.
- Two outputs of the same group can be compared blind: 生成 → 方式「两两比较（匿名）」
  shows only A / B (sides randomised per reviewer, model / version / id hidden
  until saved); answers A 更好 / B 更好 / 差不多 / 都不能用 + optional reason,
  stored in the library's `comparisons.jsonl`.

## Step 4 — Fix before automating

- If the prompt/skill never asked for the behavior, fix the prompt/skill
  first. Re-run the same traces; the before/after failure rates are the result.
- Only failure modes that persist get evaluators.

## Step 5 — Write the evaluator

- **Code check** (default): one rule per failure mode, like a unit test,
  returning pass/fail + reason. Test it on known passes, fails and borderline
  traces, and compare with the human labels before trusting it. Keyword
  heuristics must be validated the same way.
- **Judge** (only if subjective and persistent; needs ≥20 Pass and ≥20 Fail
  human labels for this mode):
  - task + one criterion; explicit Pass/Fail definitions from Step 3;
  - 2–4 few-shot from the train split, including one borderline;
  - output JSON `{ "critique": "...", "result": "Pass" | "Fail" }`, critique first;
  - feed only what the judge needs (e.g. instruction-following: system rules +
    the response; aesthetics: brief + the image).

## Step 6 — Validate the judge

- ~50 Pass + ~50 Fail human labels for that mode. Split train 10–20% /
  dev 40–45% / test 40–45%, disjoint.
- Iterate on dev until **TPR > 90% and TNR > 90%**
  (TPR = judge Pass ∧ human Pass / human Pass; TNR = judge Fail ∧ human Fail / human Fail).
  Inspect every disagreement: false Pass → tighten Fail definition; false Fail
  → clarify Pass.
- Run the test split **once**, report its TPR/TNR.
- At scale, report the corrected pass rate:
  `θ = (p_obs + TNR − 1) / (TPR + TNR − 1)`.

## Step 7 — Keep it alive

- Re-run error discovery after any model, prompt, skill or tool change.
- Re-validate judges periodically against fresh labels.
- Final claims use the holdout set once.

## Reporting

Follow `docs/reports/REPORT_STYLE.md`. Lead with the conclusion, plain
Chinese. Always show: trace source (mock / real), counts, failure-mode table,
before/after, judge TPR/TNR (if any), spend, what is still unknown.

## Working-agent dimensions (filters, not scores)

技能路由 · 找全找准 · 语义理解 · 审美 · 指令遵循.
Code facts per trace: 预期 / 实际 / 多读 / 漏读 for skills and, separately,
for tool groups; run-level micro precision / recall / F1 for each (traces where
nothing was expected and nothing extra loaded count as correct and are reported
as `bothEmpty`, outside the P/R denominators; undeclared tasks are skipped).
`npm run eval:review -- summary` prints both, split by source — mock numbers
only prove the harness. Also: constraints kept/broken, tool errors, unapproved
spend. 审美 and 语义理解 are
human pass/fail until a validated judge exists.
