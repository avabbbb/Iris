# Third-party notices — bundled Skills

Bundled Skills under `.agents/skills/` that were adapted from other people's
open-source work. Each package keeps the upstream license text (and NOTICE where
one exists) in its own folder, a verbatim copy of the upstream `SKILL.md` in
`references/upstream-SKILL.md`, and the author, source commit and a
"what changed" note in both `SKILL.md` front matter (`license`, `metadata`) and
`flovart.skill.yaml` (`provenance`). The Skill library shows the author, source
link and license on every card and detail page.

Covers and galleries:
- `vox-director`: the upstream project's own showcase thumbnails (MIT, same copyright holder).
- `make-the-film`: frames taken from the upstream README preview animation
  `.github/media/preview.webp` @ `04f6df4` (Apache-2.0, © James Dimachkie), resized and cropped
  (cover + `assets/gallery-*.webp`).
- `motion-art-direction`: frames taken from the upstream repository's `showcase.gif` @ `1af5229`
  (MIT, © 2026 iart.ai), resized and cropped (cover + `assets/gallery-*.webp`).
- Every other cover is an illustrative "output frame" made for Iris (generated photos/illustrations
  plus Iris-drawn timelines, lyric sheet and subtitle text); none of them comes from the upstream projects.

| Iris package | Upstream | Author | License | Commit | Kept in package |
| --- | --- | --- | --- | --- | --- |
| `vox-director` | [Alisa0808/vox-director](https://github.com/Alisa0808/vox-director) | Alisa Qian | MIT | `6a85a7c341610442a6a5b1885e6e0217ab82a11f` | `LICENSE`, `assets/showcase/*` |
| `ai-video-director` | [smixs/visual-skills](https://github.com/smixs/visual-skills) `video/` | Serge Shima | CC BY 4.0 | `df65a20f68f46ec36314a0b77fbf446da86b1f23` | `LICENSE`, `NOTICE`, `references/*.md` (unmodified) |
| `seedance-prompt` | [dexhunter/seedance2-skill](https://github.com/dexhunter/seedance2-skill) `zh/` | Dex | MIT | `516284d5bab58361bfdfed3cc96cee3e837d4c44` | `LICENSE` |
| `beat-sync-editing` | [iart-ai/motion-design-skills](https://github.com/iart-ai/motion-design-skills) `skills/beat-sync-editing/` | iart.ai | MIT | `1af52293e16d104cf95e2f56f8b13b73a1e5d476` | `LICENSE` |
| `motion-art-direction` | [iart-ai/motion-design-skills](https://github.com/iart-ai/motion-design-skills) `skills/motion-art-direction/` | iart.ai | MIT | `1af52293e16d104cf95e2f56f8b13b73a1e5d476` | `LICENSE`, `assets/*` (showcase frames) |
| `short-video-script` | [yanhua1010/self-media-content-workflow](https://github.com/yanhua1010/self-media-content-workflow) `skills/self-media-short-video/` | Yanhua | MIT | `351b5a276a014b8f216c6a1d489dd0430ec37de0` | `LICENSE` |
| `subtitle-translation` | [jianshuo/claude-skills](https://github.com/jianshuo/claude-skills) `wjs-translating-subtitles/` | Jianshuo Wang (王建硕) | MIT | `bcc009747d2d2ef01b642d03b7d0f0c4f69a032d` | `LICENSE` |
| `lyric-writer` | [bitwize-music-studio/claude-ai-music-skills](https://github.com/bitwize-music-studio/claude-ai-music-skills) `skills/lyric-writer/` | bitwize-music-studio | CC0 1.0 | `7510d0e57da1f0dc86ec45beb4e5e3a69013538c` | `LICENSE` |
| `make-the-film` | [JamesDimachkie/make-the-film](https://github.com/JamesDimachkie/make-the-film) `skills/make-the-film/` | James Dimachkie | Apache-2.0 | `04f6df4952349a4f6a3abfb4e542f7e1d3817f78` | `LICENSE` (modified files carry a change note), `assets/*` (preview frames) |

`still-mad`, `creative-media-prep` and `launch-video` are original Iris Skills.

CC BY 4.0 (ai-video-director): © 2026 Serge Shima — https://sergeshima.com —
source https://github.com/smixs/visual-skills — license
https://creativecommons.org/licenses/by/4.0/ — the Iris `SKILL.md` is a
modified (translated and shortened) version; the reference files are unmodified.
