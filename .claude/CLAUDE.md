@AGENTS.md

## Claude Code

Use [docs/index.md](../docs/index.md) as the document map and the canonical Iris Skill under `.claude/skills/iris` for operation details. Do not infer current architecture from archived reports, old ADRs, one-off plans, or historical evidence.

When operating Iris from outside the app, prefer:

- `ensure` for preparation;
- `status`;
- `workflow.inspect`;
- `workflow.selection.get`;
- `workflow.apply`;
- `workflow.node.run`.

The visible Browser Workflow remains the current authority for these stable operations. Since 2026-12-01 the top-level surfaces are Chat | Canvas | Connections (聊天 | 画布 | 连接): Chat is the same built-in Assistant drawer conversation shown full-page, Connections is connection/control only, and Cut has no entry (its code is kept, not mounted). Iris is the product name (renamed from Flovart on 2026-11-20). Collaboration principles are in [SOUL.md](../SOUL.md); Iris-specific rules in [docs/dev/project-rules.md](../docs/dev/project-rules.md).

Do not bypass Iris by writing React/Zustand state, browser storage, Runtime databases or Provider private APIs directly. Use the same idempotency/revision rules documented by the canonical Skill.
