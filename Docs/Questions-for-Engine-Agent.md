# Questions for the Stylizer engine agent (from the plugin side, 2026-11-06)

Context: we are building the v2 Stylizer window in the plugin (Look / Tune / Pieces tabs). Checking the mock-ups against `vhs_sidecar --options` (2.0.1) and `docs/API-REFERENCE.md` left the questions below. Short answers are fine; where the answer is "change the engine", say whether you will.

## Blocking (the UI cannot be finished without these)

1. **Wear band vs Tune's wear settings.** The Wear card sends `pool.band` (pristine / average / poor). Tune can also send `pool.profiles` and `pool.wear [lo, hi]`, and `style.profile` / `style.wear`.
   - When `band` and `profiles` / `wear` are all present, which one wins? Are they intersected, or does `band` ignore the others?
   - What should the UI do so the two never fight (e.g. disable Tune's Wear style / amount while a band is picked)?
2. **Busy-ness, pool vs style.** The Busy card sends `pool.busy [lo, hi]` + `labels_max` + `extras_mult`. Tune's "Busy-ness" control would pin `style.busy` (one number 0..1). Tune also has "Sticker count" (`pool.labels_max`, 0..3) and "Stickers / marks" (`pool.labels`).
   - If the user picks the Loaded card AND pins Sticker count = 1, which wins (the Loaded card sets `labels_max: 5`, the schema caps the control at 3)?
   - Is `style.busy` a single number only (not a range)?
   - Should the schema's `labels_max` range really stop at 3 when Loaded uses 5?
3. **`logo_title` family list.** `schema` lists `"families": "graphic"` for "Use the game logo as the title". `graphic` is not a family id, so the plugin (which tests the list against the chosen family ids) can never apply it. Which family ids does this option really affect? (The API reference says "graphic families": is that the Graphic 80s group, or a different set?) Please make the schema list real ids, or tell us the mapping.

## Needed for accurate UI (answers can be a list)

4. **Per-family control applicability.** For every schema control with a `families` list: is that list complete and current for all 33 families? (e.g. does `spine_match` really apply to all? does `grade` / `lockup` / `logo_mode` apply to anything besides `collector`? do the 10 new families have controls of their own that the schema does not list?)
5. **Fields that exist but have no control.** `art_fx` (none / gradmap / posterize / riso), `frame` (black / cream), `frame_style`, `spine_hue`, `studio_style`, `strip`, `overprint_layout`, `wrap_mode`, `serif`, `grid`, `invert`, `board`: are any of these worth a control for users? If yes, please add them to `schema` (with `families`). `art_fx` is the one we would most like (it changes the whole look of ~14 % of picture covers).
6. **`stripes` and `wear` values.** API reference says stripes can be `rainbow / muted / art / sunset / cool` but `--options` offers four (no `art`). And it says wear runs 0.5..2.5 while the schema says 0.3..2.5. Which is correct for the UI?
7. **Value names for new options.** For `cutout` (none / face / spine) and `spine_match` (match / contrast), what short user-facing names do you suggest? (e.g. "Face edge" / "Spine"; "Follow the face" / "Stand apart".) And are the bracketed hints in schema labels meant for display, or should the plugin print only the part before the bracket?
8. **Quick looks.** Are the 8 built-in `--presets` ("Collector's edition", "Mint on the shelf", ...) still current in 2.0.1 and compatible with the new `pool` keys (`band`, `busy`, `extras_mult`)? We want to keep them as one-click "Quick looks" next to the three selectors.

## Nice to have

9. **Option preview pictures.** The Tune tab shows small visuals for Artwork grade, Spine colour, Background, Stripe colours (we fake them with CSS today). Could you render a small card set like the preview cards (same game and seed, only that option changes) for: `grade`, `spine_style`, `spine`, `cutout`, `logo_mode`, `lockup`, `motif`, `layout`, `ground`, `stripes`, `emblem_src`? A `manifest.json` entry per image is enough.
10. **What the render actually used.** Can the result JSON tell us which pieces were found and which fell back (logo: real / typeset; hero: real / capsule; icon: real / monogram; studio mark: file / typeset; tagline: real / none)? The Pieces tab wants to say "no logo found, typeset used" after a render rather than guessing beforehand.
11. **Where each store-data field prints.** `meta_use` fields: title, subtitle, developer, publisher, year, tags, rating, score, badge, tagline, runtime. Is there a short table of which families print which field? We draw a "where each piece lands" diagram and do not want to promise a field that most families never print.
12. **Spine colour fix.** Thanks for the sun-burn / spine fix. Is the `spine_match` default still "by seed (~25 % match)"? If so, say so in the API doc so we can word the control correctly ("Follow the face / Stand apart / Auto").
