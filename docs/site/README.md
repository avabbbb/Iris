# docs/site: public product pages for iris.avabbbb.com

Plain Markdown with front matter, rendered to static HTML at build time by
`scripts/site/build-site.mjs` (Vite plugin `iris-static-site`). Each file becomes
`dist/<path>.html`, served at `<path>` before the SPA fallback. The same build writes
`robots.txt`, `sitemap.xml`, `llms.txt` and `llms-full.txt`.

Front matter keys: `path`, `title`, `description`, `lang` (`en` / `zh-CN`), `kind`
(`about` / `guide` / `compare`), `updated` (YYYY-MM-DD), optional `alternate` (path of the
other-language version).

Rules for content (checked by `tests/siteSeoGuard.test.ts` where it can be):

- Iris capabilities only from this repository (README, SUPPORT_MATRIX, docs, code). Say the version
  and the status label (Beta / Experimental / Planned); never call an Experimental path stable.
- Competitor facts only from their own public pages, each with a source link and the date it was checked.
  No benchmarks we did not run; write "data pending" instead.
- Commands must be real `iris` CLI commands (`npm run docs:check` checks public docs; keep these in step).
- The author is the handle avabbbb only.
