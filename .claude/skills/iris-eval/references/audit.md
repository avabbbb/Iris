# Audit an existing Iris eval setup

Adapted from evals-skills `eval-audit` (Apache-2.0). Inspect real artifacts; report findings ordered by impact as:

```
### [Problem]
Status: Problem exists / OK / Cannot determine
1–2 sentences on what you found.
Fix: concrete action (link to a step in SKILL.md)
```

1. **Error analysis**: are there human-reviewed Iris traces and observed failure modes (`eval/review-data/patterns.json`)? Were categories observed on Iris traces, or brainstormed / borrowed from another system? Evaluators without observed modes are the top finding.
2. **Evaluator design**: all binary? Each judge targets one failure mode? Code used wherever code can decide? No similarity metrics (ROUGE, embeddings) as the main signal? Any 1–5 or holistic "quality" rubric is a finding.
3. **Judge validation**: TPR/TNR on a held-out test split exists? Few-shot examples disjoint from dev/test? Accuracy or kappa used for judge-vs-human is a finding.
4. **Human review**: the user (domain expert) labels? Reviewers see full traces (history, tool calls, images, canvas diff), rendered, not raw JSON?
5. **Labeled data**: ~100 traces for discovery; ~50 Pass + ~50 Fail per judged mode. Mock traces count as zero.
6. **Hygiene**: error analysis re-run after the last model/prompt/skill/tool change? Holdout untouched? Redaction clean? Spend approved and capped?

Never recommend evaluators before error analysis is done.
