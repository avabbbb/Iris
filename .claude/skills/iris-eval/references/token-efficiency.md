# Token efficiency: prompt prefix cache and lazy tool loading

Read this when the question is token cost per turn, prompt caching, or how tools and skills enter the prompt.
Nothing here changes product behaviour; it measures it.

## Contents
- Why the prefix matters
- The prefix-cache check (`npm run eval:prefix-cache`)
- Current findings (offline replay)
- Lazy tool loading and the cross-lingual retrieval risk

## Why the prefix matters

A provider's prompt cache matches only up to the first differing byte of the request (system prompt, tool
declarations, then messages). Everything after that byte is billed again as uncached input, on every request
of the turn. So when only session state changes between turns (a memory written, a canvas node attached, a skill
installed, a skill bound, tools expanded), the system prompt and tool catalog should stay byte-identical, and
the change should arrive as a trailing notice in the new user message (rule adapted from MiniMax Code §3.2 and
§3.4).

## The check

`npm run eval:prefix-cache` replays the real kernel with the real tool schemas and skill catalog against a local
fake model server (`scripts/eval-prefix-cache.mjs`, entry `scripts/bench/prefix-cache-entry.ts`, helpers
`eval/lib/prefix-cache.mjs`). No model call. Each scenario runs two turns in its own project and changes one
piece of session state in between; the runner compares the last request of turn 1 with the first request of
turn 2 (and the requests inside turn 1) and reports the first differing token (estimated tokens), how many
tokens after it are re-billed, and whether the change also appears in the trailing user message. Add
`--dump-dir DIR` to keep every request body.

- **Must hold** (the run exits 1 if broken): no change, memory written, turn context changed.
- **Findings** (reported, not enforced): skill installed, user skill bound, tools expanded.

`tests/evalPrefixCache.test.ts` runs the same replay in CI (about 3 s) and fails if a must-hold scenario breaks.

Keep scenarios in separate projects: sessions and a bound skill persist per project, so a shared project shows
false differences.

## Current findings (2026-12-21, lazy loading, estimated tokens)

| Scenario | Prefix | First difference | Re-billed on that request |
|---|---|---|---|
| no change | stable | — | 0 |
| memory written | stable; memory rides in the user message | — | 0 |
| turn context changed | stable | — | 0 |
| local skill installed mid-session | system prompt changes (skill catalog); no trailing notice | token ≈2,344 | ≈8.6k |
| user skill bound for a turn | system prompt changes (bound skill appended after the static prompt) | token ≈2,946 | ≈8.0k |
| tools expanded (`iris_tools_load`) | tool list grows once inside the turn, stable afterwards | token ≈2,956 | once per session |

These are replay measurements on approximate tokens, not provider bills. Possible fixes (not done; product
decisions): freeze the skill catalog per compaction window and announce installs as a trailing notice; move a
bound skill's text into the user message; accept the one-time expansion or start with the eager list when a task
clearly needs on-demand tools. Re-run the check after any change to prompt assembly.

## Lazy tool loading and the cross-lingual retrieval risk

Iris loads tools lazily: core tools first, the rest by family through `iris_tools_load`, with a Chinese family
index in the system prompt. The model picks families; there is no lexical tool search today. MiniMax Code
reports (vendor numbers, not verified) that Chinese queries against English tool schemas reached only 0.111
Recall@5 with BM25, which is why they keep a short catalog in every request. The same risk applies to Iris if a
search over tool names / descriptions is ever added, or when English-only tools (MCP servers, plugins) join.

Check ideas, in order of cost:
1. Free, exists: `chat.expectedToolGroups` recall in `npm run eval:review -- summary` already measures family
   routing on Chinese requests; watch 漏读 for tool groups.
2. Free, to build when a search exists: for each S40–S43 task, run the retriever with the Chinese instruction
   over the tool catalog and report Recall@5 against the expected families, split by tool-description language.
3. Paid: a lazy vs eager experiment arm already exists; compare 漏读 and Q through the quality gate.
