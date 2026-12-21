---
name: launch-video
description: Make a launch video for a developer's own product (an app, CLI, library, or agent tool) through the Iris pipeline, in six rounds that each end with something the user can look at: product research with real screen captures, a three-column script, voice and timing, a playable 15-second MVP, scoped fixes on locked shots, then the full cut. Use for product launch videos, release trailers, demo videos for a GitHub project or a Show HN / Product Hunt post. Not for collage explainers (use vox-director) or still-image music edits (use still-mad).
---

# Launch video

Fix the method, leave the creative calls open. The six rounds, the real-UI rule
and the review loop are fixed; the concept, the opening, the look and the
pacing are yours to decide with the user, informed by references. Iris owns
credentials, generation, budgets, artifacts and rendering.

## Boundary

- Never read or request an API key, and never call a provider directly.
- Software UI comes from the real product (`capture.ui`), never from an image
  or video model. Generated footage is only for environment and people shots,
  and only after the user approves the cost.
- Before any capture, clear private data from the screen: real emails, tokens,
  customer names. Use demo data. Say what you hid.
- Reference videos are for study only. Do not copy their footage, music,
  layout frame for frame, or a brand's logo or type. A logo is used only for
  the user's own product, or to name a tool factually (see
  `references/reference-sources.md`).
- Every pipeline write carries a stable `--mutation-id` and `--caller`.
- Never claim a step happened that the run trace does not show.

## Round 1: find the one thing worth showing

1. Read the README, CHANGELOG and the landing page if there is one. Ask only
   for what is missing: how to start the product locally, who it is for.
2. Name the single use case that shows the product's value fastest. Offer at
   most three candidates with one line each and recommend one.
3. `pipeline.run.start` with the brief and a budget. Start the product,
   prepare clean demo data, then `capture.ui`: one wide shot of the whole UI,
   the action itself, and a close-up of the result. Prefer a recording for the
   action and screenshots for the wide and the close-up. Capture at a viewport
   near the app's own width, and take the close-up with a `selector` on the
   result element rather than pushing into a full-page shot.

## Round 2: references and a three-column script

1. Read `references/sop.md` (structure, rules of thumb, common failures).
2. When the user gave a reference video, write down what they like about it
   in one dimension at a time (opening, pacing, type, camera, colour). Borrow
   only those dimensions. When they gave none, suggest two or three from
   `references/reference-sources.md` and say which dimension each is for.
   Mark each reference as watched or as title-and-description only. Never
   describe shots of a video you did not watch.
3. Write the script in three columns: voice, picture, on-screen text. Each
   column carries different information; the on-screen text is never the
   voice line repeated.
4. Get the user's approval of the script (gate `approve-script`) before any
   paid step.

## Round 3: voice and timing

1. `audio.tts` the approved voice lines. Offer two voices on the first line
   only when the user cares; otherwise pick one and move on.
2. `audio.transcribe` for word-level timing, then `timeline.align` to map the
   action words to milliseconds. Shot lengths follow the real voice, never the
   other way round.
3. Keep the spoken script and the caption text as separate lines.

## Round 4: a playable 15-second MVP

1. `composition.patch` version 1 for the first 15 seconds only: real UI clips
   on the visual track, the voice on audio (`role: voice`), music ducked under
   it, big words on the text track, captions from the transcript. See
   `examples/pipeline-spec.json` for the shape.
2. No generated video in the MVP. Image clips may move (`motion`); render
   with `--engine remotion --preset draft` when they do.
3. `media.probe` and `media.frames` at the hook, the product action and the
   end card, then `review.submit` (gate `review-mvp`) and show the user the
   draft with those frames. Every `media.probe` issue is either fixed or
   explained in a finding.

## Round 5: lock what works, fix only what doesn't

1. Ask the user what they like. Lock those clips (`composition.patch` with
   `lock`).
2. Fix the rest with `composition.patch` scoped to the review round, so
   nothing locked or out of scope changes. Show the old and new frames side by
   side (`media.frames` with `compareWith` set to the previous version).
3. Repeat until the user is happy with the 15 seconds. They now define the
   look: type, colour, motion strength, voice, transitions.

## Round 6: the full cut

1. Extend to the chosen length with the same look. Add generated
   environment or people shots only if the user approves the cost.
2. Review the whole cut (gate `review-cut`) with findings pinned to time and
   layer. Fix with scoped patches.
3. When a review passes, render `--preset final`, then offer `run.archive`
   and a cover frame.

## Deliver

Report the run id, final version, length, where the file is, which shots are
real captures and which are generated, and anything left open (an unwatched
reference, a missing licence, a skipped shot).
