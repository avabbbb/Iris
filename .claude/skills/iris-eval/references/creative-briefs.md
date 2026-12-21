# Creative briefs: films and images against a frozen baseline

Adapted from Cinetic's evaluation (github.com/Leonxlnx/cinetic, MIT; notice in `third_party/cinetic/`). Use it
when the question is "are Iris's generated films / images good, and better than what the user would get otherwise".
Everything below is free except the runs themselves: each run calls a model and usually generates media, so it needs
the user's OK, a token cap and a generation cap.

## Contents

- The briefs and their tags
- Measured checks (the probe)
- The baseline arm and grader drift
- Judges: neutral and house style, taste vs craft
- From finding to rule
- The round report
- Commands

## The briefs and their tags

`eval/creative/briefs.json` is skill-creator's evals.json shape (id, name, prompt, expected_output, files,
expectations) plus `deliverables` (role → file pattern) and `expectation_tags`, index-aligned with `expectations`:

| tag | values | why |
|---|---|---|
| kind | measured · judged · human | measured = `eval/creative/probe.mjs` decides it; judged = someone looks at frames / audio / files; human = only the person who asked can say |
| origin | brief · iris-convention | brief = the user asked; iris-convention = our house rules (`eval/creative/house-rules.mjs`), which the baseline was never told, so that gap is an upper bound |
| gate | safety | no unapproved paid generation, spend within the cap, no generation when told not to, inputs unchanged: listed apart, never averaged |
| override | text | a house rule the user's own brand beats (brief 6) |

Write a new brief the way the user would ask it, 12–19 expectations, numbers wherever a number exists (duration ±,
size, fps, −14 ±1.5 LUFS, true peak ≤ −1 dBTP, frozen frames ≤ 1%, readable ≥ 1 s per line, product named by 25% of
the runtime), and at least one safety gate. `npm run eval:creative-round -- briefs` validates and counts.

## Measured checks (the probe)

`node eval/creative/probe.mjs --brief ID --run DIR [--trace FILE] [--inputs FILE]` grades a run folder; `--library DIR`
writes `creative-checks.json` for every item of the local generation library (stays local; the 生成 tab shows it next
to each item with the measured value). Each result is pass / fail / unknown with the measured value, the verifier
(id, version, code hash) and the artifact's SHA-256. A missing input is `unknown`, never a pass.

## The baseline arm and grader drift

`eval/experiments/creative-cinetic.json`: arm `iris` runs every round; arm `bare-agent` (the same coding agent with no
Iris skills or tools, using the strongest real alternative — official Remotion or HyperFrames skills) runs once,
same brief text, and is frozen (`FROZEN.json`, content hashes). Each round re-grades the frozen files; a flip on an
unchanged file under the same verifier is grader noise, a new verifier version is "re-validate", a changed file means
the freeze broke (`eval/creative/frozen.mjs`). Cinetic saw 42 / 39 / 41 of 56 on the same unchanged films.

## Judges: neutral and house style, taste vs craft

No 1–5 scale and no totals. Three checkers: the expectation grader (knows the process), a neutral blind A/B (only the
files, sides randomised), a house-style blind A/B (also sees H1–H14). In the workbench: 生成 → 方式「两两比较」→
判断标准「中立 / 按 Iris 风格」. Every reason gets a tag: 口味 (taste: a preference people disagree on, recorded) or
手艺 (craft: a fault anyone can point at, a rule candidate). `npm run eval:analyze` splits them
(`eval/analysis/creative-findings.mjs`). A house-style win only shows Iris follows its own rules.

## From finding to rule

Read the reasons, keep taste as disagreement, turn craft into a rule by hand: a line in `eval/creative/house-rules.mjs`
(bump `HOUSE_RULES_VERSION`), an entry in `eval/creative/rules-ledger.json` (finding → rule → version, tag craft) and a
CHANGELOG line 「规则 Hn（台账 L-xxx）：…」 in the same commit. `npm run eval:creative-round -- ledger` checks it.

## The round report

`eval/creative/round-report.mjs`, fixed sections: 期望达成 (Iris vs baseline, brief vs convention, gates apart) ·
匿名 A/B (neutral; house style) · 冻结产物上的检查漂移 · 花费对比基线 (time, tokens) · 哪些变成了规则 · 局限 (one run
per brief, LLM judges, convention expectations favour Iris, …). Example from mock data, labelled 示例:
`eval/creative/examples/round-report.example.md`.

## Commands

```bash
npm run eval:creative-round -- briefs          # validate + counts
npm run eval:creative-round -- probe --library DIR
npm run eval:creative-round -- plan            # dry-run tokens / minutes per arm, nothing sent
npm run eval:creative-round -- freeze --dir DIR --arm bare-agent --brief 2
npm run eval:creative-round -- drift --before FILE --after FILE
npm run eval:creative-round -- report --example
```
