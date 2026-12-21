# Step 3: error analysis (traces and generated media)

Read this when the user is about to label traces or generated outputs, or when you turn their labels into
failure modes. This is the step that decides everything after it.

## Contents
- The workbench
- What the user does, what you do
- Failure modes and layers
- The analyst (`npm run eval:analyze`)
- Generated images and videos (生成) and blind A/B

## The workbench

连接 → 评测 → 评测工作台, six tabs:

| Tab | What it shows |
|---|---|
| 队列 | the current batch; filters by dimension / family / unreviewed; 「未完成评测」 tag |
| 轨迹 | one full trace: routing facts, required items, tool calls, spend, media, canvas diff; verdict bar (`P` `F` `U`, `J` / `K`) and margin notes on selected text |
| 进度 | counts, failure modes from `patterns.json`, coverage by family and dimension |
| 分析 | coverage, the evaluator-check table (mutants), the analyst's failure records |
| 实验 | experiment plan, per-arm results, quality gate, attention minutes, arm comparisons |
| 生成 | already generated images / videos, labeled against their brief; blind A/B |

Live data needs the dev server (`npm run dev`); elsewhere import a `traces.jsonl`. Batches:
`npm run eval:review -- batch --size 20` (~65% cluster representatives + ~35% random).
`npm run eval:review -- summary` prints counts, verdicts and routing precision / recall / F1 split by source.
`npm run eval:review -- push-langfuse` mirrors traces to a self-hosted Langfuse when `LANGFUSE_*` is set
(`docs/dev/langfuse-self-host.md`).

## What the user does, what you do

The domain expert (the user) reads full traces and writes only a verdict and a critique specific enough that a
newcomer could apply it ("没问就改了画布", "提示词里又写了字幕"). You never label for them, because a label you
write is your opinion, not the ground truth the checks are measured against.

You:
1. `npm run eval:review -- export` → read `eval/review-data/annotations.export.jsonl` (or the `--out` file).
2. Group critiques into failure modes → write `eval/review-data/patterns.json` as
   `{ "failureModes": [{ "id", "name", "description", "traceIds" }] }` (`EvalFailureMode`).
3. Classify each mode's layer — 题目错 (task) / 检查错 (check) / 标准不清 (rubric) / Iris 真错. There is no layer
   field: start the description with it, e.g. `[Iris 真错] …`.
4. Scan all traces for more instances and push them as suggestions the user accepts or dismisses (favour
   recall; the user filters).
5. Propose the next batch to cover gaps; say when earlier traces deserve a re-read (criteria drift).

Stop when new batches stop producing new failure modes. Output: a table of failure mode × count × layer.

## The analyst

`npm run eval:analyze` clusters failures deterministically (layer + most consequential failed check + tool
error codes) from failed checks, human labels and mutation results into `failures.json` (the 分析 tab). Each
record has observed facts, evidence (trace / step / quote), a separate root-cause *hypothesis*, a fix and a
regression case; a record without evidence is rejected. The evaluator itself is a layer (human vs code
disagreements, mutants left to a judge, pending items). Use it as a first cut; mode names still come from the
user's critiques. The optional LLM pass stays off unless the user OKs the spend.

## Generated images and videos (生成)

Same rules, applied to outputs that already exist. Nothing is generated and nothing is paid for.

- The frozen generation library is a local folder: `manifest.jsonl` (`GenItem`, `types/evalGen.ts`, schema
  `eval/schema/gen-item.schema.json`) plus media. One row per output: id, kind, media path, brief, prompt,
  references, model / provider, source, `group` (variants of one brief share it), `attempt` / `parentId`.
  It stays on the reviewer's machine (`eval/review-data/gen-library/` or `IRIS_GEN_LIBRARY`): never commit
  media, prompts with real names, or source data.
- `npm run eval:review -- gen-demo` writes a mock library; `npm run eval:review -- gen-check` reports counts,
  groups and missing files (report the real count; never generate to pad it);
  `npm run eval:review -- gen-export` writes `annotations.export.jsonl` into the library.
- The user labels each item against its brief: `通过 / 不通过 / 无法判断` + one critique. Items without a brief
  can only be judged on visible defects. The original project's history is in the manifest but never shown
  while labeling.
- Blind A/B: 生成 → 方式「两两比较（匿名）」 shows only A / B (sides randomised per reviewer, model and version
  hidden until saved); answers A 更好 / B 更好 / 差不多 / 都不能用 + optional reason, stored in the library's
  `comparisons.jsonl`.
- From there: failure modes as above; a VLM critic is a judge (one mode, TPR / TNR against these labels); a
  repair loop is compared with best-of-N at equal spend using `group` and `attempt`.
