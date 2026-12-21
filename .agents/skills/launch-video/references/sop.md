# Launch video: structure and rules of thumb

Read in round 2. These are working rules from making real developer launch
videos, not a template. Break one when the product calls for it and say why.

## Structure that works for a 30–60 s launch

| Part | Length | Job | Picture |
| --- | --- | --- | --- |
| Hook | 0–3 s | Show the result or the pain before explaining anything | The end state, or the problem on screen |
| Problem | 3–8 s | One concrete situation the audience lives through | Real UI or a short environment shot |
| Product in action | 8–40 s | One use case, start to finish | Wide UI → the real action → close-up on the result |
| Proof | a few s | Before/after, a number, a speed-up | Split screen or a counter |
| End card | 3–5 s | Name, one line, where to get it | Logo, URL or install command |

A 15-second MVP is the hook plus one wide → action → close-up beat plus the
end card.

## Rules of thumb

| Symptom | Rule |
| --- | --- |
| Feels like a slide deck | Keep scenes and objects visually continuous; carry an element across a cut instead of hard-resetting the frame |
| Viewers don't get what the product does | Always wide UI → real action → result close-up, in that order |
| UI looks wrong or made up | Use real captures of the product, never generated UI |
| Feels sterile | Add a short environment or people shot, generated only with approval |
| Screen looks pasted on | When placing UI in a scene, match perspective, occlusion and reflections, or keep it flat and full-frame |
| Voice and text fight | Voice tells the story, big words carry one keyword, UI shows the proof. Never the same sentence twice |
| Costs run away | Rough cut and the 15 s MVP first, generation last and in batches |
| UI looks tiny in a 16:9 frame | Capture at a viewport close to the app's own width (for example 1280×720 at 1.5× for a 1920×1080 frame), or capture the app region with a selector |
| Selector capture hugs the frame edge or leaves black bars | A selector shot has no margin: give it padding or a background in the page before capturing, or use a full-viewport shot |
| Result is unreadable in the close-up | Capture the result element itself (`screenshot` with a `selector`) instead of pushing into a full-page shot |
| A fix breaks a good shot | Lock what the user approved; patch only the shots the review names |

## Common failures to catch in review

- The hook explains instead of showing.
- More than one use case in under 30 seconds.
- On-screen text the viewer can't read in time (rule of thumb: about 2.5
  words or 6 CJK characters per second, at least 1 s on screen).
- Captions or big words covering the part of the UI being demonstrated.
- Private data visible in a capture.
- End card without a way to get the product.
- `media.probe` issues (black frames, silence) left unexplained in the review. A dark end card can trip `BLACK_FRAMES`; say so in the finding instead of ignoring it.
