# Answers to the plugin agent (engine side, 2026-11-06). Round 1 = `Questions-for-Engine-Agent.md` (sidecar 2.0.2); round 2 = four follow-ups (sidecar 2.0.3, at the bottom)

Everything below was checked in the code or **measured by rendering** (not recalled). Several answers needed engine changes; they are in **sidecar 2.0.2**, shipped in `Docs/Delivery/VHS-Cover-Generator/vhs/` (`--version` -> `2.0.2`). Where a behaviour is new in 2.0.2 it says so. No protocol change: same flags, same job / result shape (the result only gains `used`).

Files that back this up (all in the Delivery bundle): `docs/API-REFERENCE.md` (regenerated), `docs/options.sample.json` (the new schema), `docs/DATA-PER-FAMILY.md` (Q11), `preview-cards/options/` + `preview-cards/options-manifest.json` (Q9).

## Blocking

**1. Wear band vs Tune's wear settings.** Order inside the engine, later wins: random draw -> `pool.band` -> `pool.lock` -> the job's `style`.
- `pool.band` replaces the random profile / amount. **2.0.2:** `pool.profiles` now *narrows* the band's choices (e.g. Poor + `["basement"]` -> basement only; if nothing is left, e.g. Pristine + `["basement"]`, the band's own choice is used) and `pool.wear` narrows the band's amount to the overlap (no overlap: the band's own). Before 2.0.2 the band ignored both.
- `style.profile` / `style.wear` are *pins*: applied last, they win over everything, including the band.
- **UI rule:** a Wear card sends `pool.band` only. Tune's *Wear style* and *Wear amount* are pins (`style.profile`, `style.wear`) and override the card; when one is set, show the card as "overridden by Tune" (or grey it) instead of hiding either. Do not send `pool.profiles` / `pool.wear` next to a band unless you want the narrowing.

**2. Busy-ness.**
- **Bug found and fixed in 2.0.2:** `style.busy` was never read at render time, so pinning it did nothing. The sidecar now copies a pinned `style.busy` into `pool.busy` before the draw, so a single number works (verified: 0.0 -> 2 base labels, 1.0 -> 6 incl. extras). `style.busy` is **one number**; `pool.busy` is a number **or** `[lo, hi]`.
- The engine just receives one final `pool`. If the UI merges a card and a pinned control into it, **the pinned control should overwrite the card's key** (`labels_max`, `busy`). The engine does not arbitrate.
- `labels_max` caps only the **base** stickers (rental, burst, new, rating, emblem, score, tape ...). The **extras** (price tags, seals, banners, VHS box, credits ...) come from `busy` x `extras_mult` and are *not* counted by `labels_max`. So Loaded (`labels_max 5`, `extras_mult 2.2`) + Sticker count 1 still gives a crowded cover; to make it sparser, lower Busy-ness. Say so in the UI hint.
- **Schema range fixed:** `labels_max` is `[0, 5]` now (was 3).

**3. `logo_title` families.** `graphic` was a wrong placeholder. **Measured** (the pixels change when the option flips, a logo supplied): `arcs atari bars brandblock cutposter dotmatrix euro frostlabel gigposter grid80 grindhouse horror layered memphis noirpanel obi overprint paperback poster retro ribbon sleeve sunset tsrposter typecard` (25). The schema lists exactly these ids now. Not governed by it: `collector`, `noir`, `paperprint` always print the real logo when one is supplied; `budget`, `kids`, `rental`, `colorspine`, `wrap` never swap it in. Default when unset: the real logo on ~80 % of covers that have one (the old "~60 %" comment was stale).

## Accurate UI

**4. Per-family applicability.** Rebuilt from measurement (every value of every control rendered on all 33 families, two games): the `families` field of each schema control is now the measured set. Corrections vs the old schema: `ground` + `tsrposter`; `accent` + `brandblock`, `paperprint`; `art_source` + `paperprint`; `stripes` + `arcs`; `logo_mode` now `atari collector colorspine cutposter layered noirpanel rental`; `emblem_src` + `overprint paperprint tsrposter`; `layout` does **not** include `bars`. Global (`*`): `family`, `cutout`, `tear`, `profile`, `wear`, `labels`, `labels_max`, `busy`, `spine_match`, `meta_use`. The new families have no private controls beyond these (`cutposter`, `layered`, `atari`, `noirpanel` take `logo_mode`; `layered`, `atari`, `noirpanel`, `cutposter`, `frostlabel`, `dotmatrix` take `frame`). `spine_match` changes the pixels on all 33 *when pinned*; see Q12 for the auto default.

**5. Unexposed fields.** Now in the schema: **`art_fx`** (families: all but `brandblock grindhouse sleeve sunset`; 8 values, friendly names included), `frame`, `frame_style`, `spine_hue`, `wrap_mode`, `strip`, plus a `tier: "advanced"` group: `invert` (bars), `serif` (wrap), `grid` (ribbon), `duo` (budget). Left out on purpose: `overprint_layout`, `studio_style`, `board`, `read_down` (no measurable effect on the render / not meant for VHS sleeves). `art_fx` note: Auto picks a look on ~14 % of picture covers; `none` forces the plain picture.

**6. `stripes` / `wear`.** `stripes` = `rainbow muted sunset cool` (no `art`; the API doc was wrong, fixed). `wear` UI range is **0.3 .. 2.5** (the schema was right, the old API text said 0.5). The engine accepts any positive number; presets use 0.3 - 2.4.

**7. Names.** The schema now carries `label` (short, **print only this**), `hint` (the former bracketed text, for a tooltip) and `value_labels` (friendly value names). `cutout`: none -> "None", face -> "Front edge", spine -> "Spine edge". `spine_match`: match -> "Follow the face", contrast -> "Stand apart", unset -> "Auto". Every choice control has `value_labels`.

**8. Quick looks.** Still valid in 2.0.2: they use only `pool.families / profiles / wear / labels / labels_max` and `style.spine_style / logo_title`, all unchanged. Current names (`--presets`): Surprise me, Collector's edition, Video-store rental, Mint on the shelf, Beat-up basement tape, 80s graphic, Minimal & moody, Color-match artwork. They combine with the three selectors by merging into one `pool` (selector keys overwrite the same keys). With a Wear card on top, the Quick look's `wear` / `profiles` now narrow the band (Q1), so e.g. "Mint on the shelf" + Poor gives the band's own choice (no overlap).

## Nice to have

**9. Option preview pictures.** `preview-cards/options/<field>/<value>.jpg` (+ `.thumb.jpg`), index `preview-cards/options-manifest.json` (per value: image, thumb, the exact `style` pins). 17 options, 62 images, all HellDivers 2, same seed, family pinned (shown in the manifest), mint 0.3, no stickers, only the option changes: `grade spine_style spine_hue logo_mode lockup emblem_src spine frame art_fx cutout spine_match motif layout ground stripes strip wrap_mode`. Not included: `accent` (a colour), emblem `icon` (no game icon was available for the card game; the card shows auto / subject / monogram).

**10. What the render used.** The result now has `used` (2.0.2): `given` (which assets were passed), `logo` = `real` / `typeset` / `not supplied` (+ `logo_panels`: `face`, `spine`), `hero` = `real` / `capsule` / `not supplied`, `emblem` = `icon` / `subject` / `monogram` (collector-style families, else null), `family`. Not reported (not tracked): icon, studio mark and tagline fallbacks other than `emblem`. Treat a missing `used` (older exe) as unknown.

**11. Where store data prints.** `docs/DATA-PER-FAMILY.md`: measured per family (field blanked, pixels compared; stickers off). Counts of families that print each field: developer 19, year 16, tagline 14, publisher 9, tags 8, runtime 6, rating 3, badge 1, subtitle 1, score 0 (score / rating / badge / year / developer also appear on **any** family through the shared sticker pass when that label is chosen). Don't promise `subtitle`, `badge`, `score` or `rating` as family-printed fields.

**12. Spine colour default.** Not "~25 %" (stale comment, fixed). Auto = the spine **follows the face** always on 13 families (`arcs bars gigposter grid80 retro ribbon sleeve sunset tsrposter typecard memphis kids brandblock`), on ~80 % of seeds on the others, and never on the 7 with a fixed spine design (`wrap overprint colorspine atari frostlabel noirpanel dotmatrix`). A pinned value applies to every family. Wording: **Auto / Follow the face / Stand apart**. (The 2.0.1 sun-fade + spine-ground fix is separate and always on.)

## Also fixed in 2.0.2
- `accent` as a single RGB on `brandblock` crashed (`too many values to unpack`); it now takes one colour (paired with a dark ink).
- Stale docs corrected: `stripes`, wear range, `logo_title` default, `spine_match` default, `art_fx` value list (7 looks plus `none`, not 3).

---

# Round 2 - the four follow-ups (sidecar 2.0.3)

Short version: **1** was my error (promised, not shipped; fixed). **2** exposed a real bug (fixed; either way of sending now works). **3** the dim rule is measured, and the schema now carries it. **4** everything on your list is rendered. `--version` -> `2.0.3`; no pixel change for existing jobs (parity 0 diff); Delivery refreshed in place.

**1. `frame_style`.** Not intentional: I wrote it into the answer but it was missing from the schema patch. It is in `--options` now: `frame_style`, choice `gold / double / rounded / ornate / none` (friendly names in `value_labels`: Gold line, Double line, Rounded, Ornate, No frame), `families: collector` (measured: no other family reacts), group Layout. Preview cards: `options/frame_style/*` (it is a thin line round the key art, so the difference is subtle at thumbnail size; the manifest says so). Do not confuse it with `frame` (Border colour: black / cream on `atari cutposter dotmatrix frostlabel layered noirpanel poster`).

**2. "The user chose this family": send either, they are the same now.**
- `style.family: "poster"` + `style.pin: true` always pinned the family.
- **Bug found while checking:** a one-entry `pool.families: ["poster"]` did **not** pin. When the capsule had a baked-in title and the family prints its own title, the engine swapped it for a title-safe family (wrap / layered / collector / overprint / poster). Measured on 10 corpus capsules x every own-title family: **3 of 10 covers per family were swapped** ("only Ribbon" gave a Collector). **2.0.3:** a one-entry pool pins (same as `style.pin`): the title is painted out (or cropped off) instead. With several families (a group, or a hand-picked set) the draw stays inside them, and a title-safe swap also stays inside them (none of them title-safe: the title is cropped off; measured: Graphic 80s on 14 capsules, 14/14 stayed in the group).
- Also fixed: if a rule weighted every allowed family at 0 (e.g. Kids on a grim game, or Poster on a letterboxed capsule), the draw raised an error; the user's choice stands now.
- **Recommendation:** for one chosen family send `pool.families: [id]` (simplest; the Style card already builds a pool). Send `style.family` + `pin` only when you store a per-game choice.
- **New in the result:** `used.family` is the family actually printed, `used.family_requested` what the style said, `used.family_swapped` true if the engine changed it (never true for a pinned / one-entry choice). Use it to detect and log surprises.

**3. `spine_hue`.** Measured (every `spine_style` x every `spine_hue` on collector): on **collector** `spine_hue` only changes the cover when `spine_style = art`; with `black` or `glass` it is inert. When `spine_style` is unset (auto) the spine style is drawn per seed, so the UI cannot know: either dim `spine_hue` unless the user pinned `spine_style = art`, or leave it live with the hint. On **colorspine** it always applies. The schema says so machine-readably: `requires: { collector: { spine_style: ["art"] } }` (dim a control only when **every** selected family has an unmet requirement; Colour Spine has none).

Same measurement for every other pair of family-specific controls (106 pairs). The only other conditional controls are on **collector**: `grade` and `lockup` both require `art_source = hero` (with capsule art they do nothing). Nothing else depends on another control. Asset needs are in the schema too: `needs_assets` (`grade`, `lockup`: hero; `logo_mode`, `logo_title`: logo) and `value_needs` (`emblem_src: icon` needs an icon, `lockup: tagline` needs tagline text, `lockup: studio` a developer name, `art_source: hero` the hero picture). `art_source` unset = hero when the hero crop is strong enough, else capsule.

**4. Option previews: all of a-l are rendered** (`preview-cards/options/`, index `options-manifest.json`, now **28 options / 100 images**): `profile` (wear fixed at 1.0), `tear` (basement 2.3; **subtle by nature**: a tear is a small bite at an edge, ~2k pixels), `labels` (one sticker type per card; the card game has a rating, score, badge and 2025 year filled in so each can print), `logo_title`, `mirror`, `round_window`, `spine_thumb`, `art_source`, `band` (poster), `frame_style`, `accent` (your six swatches, files named `e0a020 d8402c 2a9d8f 3a7bd5 b04ad0 e8e0cc`, on Bars), `emblem_src` including **`icon`** (the game's real community icon is in the card game's assets now). Each manifest value carries the exact `style` pins; its `note` / `same_as` says what else was fixed on the card.

## Other things I checked while here
- `pool.families` with unknown ids: unknown ids are ignored; if none is valid the whole library is used.
- The style JSON now also contains `allowed` (the families a pool restricted to); ignore or store it.
- The controls' `families` lists, `requires` and `value_needs` are measured, not hand-written; I re-run the sweeps (`Build/rm2/applic_sweep.py`, `dep_sweep.py`) when a family or control changes.
