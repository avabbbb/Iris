# Input modes (A-roll, C-roll, host)

Adapted from the "A-roll mode", "C-roll mode" and "Host mode" sections of
[Alisa0808/vox-director](https://github.com/Alisa0808/vox-director) by Alisa Qian
(MIT, commit `6a85a7c`). Modified for Iris: every upstream script, model ID and
Atlas Cloud call is removed; Iris Runtime owns transcription, generation,
routing, budgets and rendering. Only the directing method is kept.

The default VOX workflow is **B-roll**: a topic becomes generated collage
posters that are then animated. Pick another mode only when the user's input
calls for it, and say which mode you chose before drafting beats.

| The user gives you | Mode | What the collage does |
| --- | --- | --- |
| A topic, brief, article or research artifact | B-roll (default) | Every beat is a generated collage poster |
| A recorded talking-head video of a presenter | A-roll | Restyles the presenter's own footage as a paper cut-out |
| One still photo of a person or a product, plus a topic | C-roll | Anchors that photo as a photographic sticker inside generated posters |
| One still image of a presenter who should speak on screen | Host | Mixes presenter beats with normal B-roll beats |

## A-roll: talking-head → collage

Keep the real performance (face, lip movement, eye-line, gestures) intact; only
the silhouette edge and the world around the presenter become paper collage.

1. **Segment by the source audio.** Request a transcript of the source through
   Iris and cut beats at sentence ends or natural pauses, each at most ~9.5 s.
   This beat map is the same approval gate as the B-roll beat map: show it, run
   the style bake-off on one segment, and optionally add one sticker or stamp
   idea per beat before anything is generated.
2. **Restyle per beat.** Ask for a video-to-video restyle that treats the
   presenter as a *photographic* paper cut-out. Never ask the model to redraw,
   halftone or texture the face itself; that is reliably refused or distorted.
3. **Keep the original audio.** Assemble each restyled beat with that beat's
   original audio, never audio produced by the video model, so lip-sync holds
   whichever model handled the beat.

## C-roll: one photo → collage

The subject is cut out as a photographic sticker — never redrawn — and each
beat's poster is generated around it with an image-edit request.

1. **Beat map** as in B-roll, plus: whether the subject is a `portrait` or a
   `product`; for a portrait, a locked wardrobe description (otherwise the
   paper-doll body drifts between beats); for a product, a short subject
   description. Posters carry no headline; text belongs to captions. If the
   narration already exists as audio, let its timestamps define the beats.
2. **Anchored keyframes.** One anchored poster per shot. Portraits: a
   photographic face on an illustrated paper-doll body. Products: a
   pixel-faithful sticker with label typography intact. Rules learned the hard
   way upstream: poses and expressions go to the body only (asking for a wink
   redraws the face); scope halftone to the background or it bleeds onto skin;
   lock clothing explicitly.
3. **Freeze the anchor in motion.** Every image-to-video request for a C-roll
   shot repeats an anchor guard ("keep the face / label exactly as in the
   source frame; do not re-letter or re-time it"). Without it the motion stage
   can re-letter a label or alter a face.

## Host mode: a presenter speaks on camera

Use when the user wants a digital presenter on screen for some beats, from ONE
finished character image (a recorded video is A-roll instead).

1. Mark the presenter beats; every other beat stays normal B-roll. Each
   presenter beat's narration must be at most ~9.5 s.
2. Generate narration first, then the presenter plate and a world-only plate.
   Look at both plates (flat background behind the presenter, face intact,
   empty region clear) before any video spend.
3. Generate the presenter and the world separately, keep the presenter clip's
   own audio, and composite them. Show the user the quoted cost first — a
   presenter beat costs roughly twice a B-roll beat per second.
4. Never stretch a presenter clip to fit; re-roll the world plate if it drifts.

## Gates that apply to every mode

- Beat map approval and the paid style bake-off come before any keyframe.
- Keyframe review and the OCR gate come before any motion.
- Use only footage, photos and voices the user owns or is licensed to use; for
  a cloned voice or a real person's likeness, confirm the user has that right.
