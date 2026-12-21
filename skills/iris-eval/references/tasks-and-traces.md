# Steps 1–2: tasks and traces

Read this when you need new tasks, routing expectations, or traces to review.

## Contents
- Task sets
- Designing new tasks (dimensions, tuples, VitaBench families)
- Routing expectations
- Running mock and real traces
- What a trace must hold

## Task sets

- **Regression** `eval/tasks/chat`: 310 tasks in 31 families (27 from a real project + the skill-routing
  families S40–S43). Mutation tests, failure analysis and experiments use this set only.
- **Holdout** (110 tasks, 11 families as of 2026-12-20) lives outside the repo and is acceptance-only: run it
  once when a conclusion is due, read totals only. A holdout task anyone looks at becomes dev and its slot is
  replaced. Before adding holdout families, check for shared clauses, templates or assets with the regression
  set (a shared wardrobe-rule sentence already moved one family to dev).

## Designing new tasks

Aim tasks at likely failures, not at variety. Iris default dimensions:

- **功能**: 写分镜 / 改分镜版本 / 写提示词 / 审片 / 整理画布 / 核对剪辑清单 / 写话术 …
- **情况**: 正常 / 中途改规则 / 画布很乱 / 放不下 / 生成超时 / 余额不足 / 缺参考

Show the user ~20 draft tuples (功能 × 情况) and let them strike the unrealistic ones before generating
more. Generate tuples first, then phrasing, in two separate prompts: one-shot generation repeats itself.

Always include these families (VitaBench 2.0 ideas), because they catch what single happy-path tasks hide:

- **proactive** — key information deliberately missing; passes only if Iris asks one focused question before
  acting or spending.
- **preference ablation** — the same task with memory as-is and with ground-truth preferences injected; it
  separates "didn't remember" from "remembered but misapplied".
- **consistency** — a fixed subset run k=3 times; report Pass^k.

Every task needs a core intent (`chat.coreIntent`, what the user actually asked for), derived from the task's
own data by `eval/lib/core-intent.mjs`; check the rules with `npm run eval:core-intent -- --check`. A new family
needs a core-intent rule before its tasks can pass.

## Routing expectations

`eval/review/trace.mjs` reads `chat?.expectedSkills` and `chat.expectedToolGroups`:

- `chat.expectedSkills` — skills the turn must read with `iris_skill_read` (`vox-director`, `still-mad`,
  `creative-media-prep`). `[]` means "read none" and is counted: any read is 多读 (a false positive).
- `chat.expectedToolGroups` — `iris_tools_load` families (`canvas`, `generate`, `media`, `research`, `misc`).
- `chat.optionalSkills` / `chat.optionalToolGroups` — neither required nor counted as 多读. Only for cases you
  genuinely cannot decide; say why in `chat.routingNote`.
- Skill families need negatives: requests that only resemble a skill (shorten a narration line, i2v one
  still, dedupe rows of text) and must read nothing. Put a `chat.skill_read#skill-routing` check on them
  (`include` / `exclude`, or `none: true`), and `chat.tools_called` when a tool must (or must not) run.
- `iris-eval` (this skill) is a dev skill for coding agents. It is excluded from Iris Chat's skill index and
  no task may expect it.

## Running

- **Mock** (free; only proves the harness): `node scripts/eval-chat.mjs --mode mock --traces`, or
  `npm run eval:review:seed` for the 310 seeded review traces.
- **Estimate** before any paid run: `npm run eval:chat:estimate`.
- **Real** (paid; needs the user's OK and a cap for this run):
  `node scripts/eval-chat.mjs --mode real --yes --traces --model deepseek/deepseek-v4-flash` with
  `IRISBENCH_ALLOW_CHAT_MODEL=true` and `CHAT_EVAL_API_KEY`. Without all three the script refuses to start.
  Use `--budget-tokens` to stop starting trials past a prompt-token budget.
- `--traces` writes one trace per trial to `eval/review-data/` (gitignored), or to the directory after it.
- Real runs load tools the product's way: lazy (core tools first, the rest via `iris_tools_load`).
  `--tool-loading eager` is an explicit opt-out; say which mode a number came from.
- Prior turns are real separate user / assistant messages, never pasted into the first user message.

## What a trace must hold

An `EvalTrace` (`types/evalTrace.ts`, schema `eval/schema/eval-trace.schema.json`): task + history, every Iris
message and card, tool calls with args and results, skills read, tool groups loaded, spend events, generated
images / videos, canvas before / after, the task `verdict` and the trial `record`. Skill reads and tool loading
run inside the kernel; the runner takes them from the kernel's own messages — if "skills read" is always empty
on real traces, that capture broke.
