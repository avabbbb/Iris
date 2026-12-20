# evals-skills (Apache-2.0) — attribution

`skills/iris-eval/` (and its copies in `.agents/skills/iris-eval/`, `.claude/skills/iris-eval/`) is adapted from
**evals-skills** by Hamel Husain & Shreya Shankar (https://github.com/ai-evals-course/evals-skills, Apache License 2.0,
read at commit 80d5f7b0), plus the article "Creating an LLM Judge That Drives Business Results"
(https://hamel.dev/blog/posts/llm-judge/). The license text is in `LICENSE` next to this file and must be kept.
The upstream repository has no NOTICE file.

| Iris file | Upstream source | What was taken |
|---|---|---|
| `skills/iris-eval/SKILL.md` | the evals-skills workflow (error analysis → evaluators → judge validation) | step order, binary pass/fail rule, code-before-judge, TPR/TNR validation, corrected pass rate |
| `skills/iris-eval/references/audit.md` | `eval-audit` skill | audit checklist and finding format |

Modifications: rewritten for Iris (a working agent with skills, canvas tools and paid generation): Iris task families,
the 连接 → 评测 workbench, `npm run eval:*` commands, Chinese verdict labels, spend and public-repo rules.
