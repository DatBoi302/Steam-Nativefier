# Stylizer v2 integration plan (2026-11-05)

Source: `D:\Code Projects\Steam Plugins\Artworks VHS Stylizer\Delivery\VHS-Cover-Generator\` (read `HANDOFF.md`, `docs/WIRING-CHECKLIST.md`, `docs/PLUGIN-UX.md`). The sidecar is delivered as the folder `vhs/` (~195 MB, 94 MB zipped; 33 families, 4 ONNX models, `assets/`). v1 jobs keep working on v2 (covers just look different), so the swap can be done before any new UI.

## What the plugin has today (do not redo)
`backend/vhs.lua` installs a pinned zip (size + SHA-256, `RELEASE.url` still empty), `vhs_render_start / _poll`, work folder `vhs_work/`; frontend `stylizer.ts`, `studio*.tsx`; covers reach the screen through `steamloopback.host/customimages/gpe_prev_*`; per-game look in `gpe-stylized-v1`.

## Order of work
1. **Swap the engine.** Build the new zip with `Docs/tools/vhs-package/pack.ps1` from `vhs/`, re-pin size + SHA in `vhs.lua`, check `vhs_sidecar.exe --version` = 2.0.0. The zip must include `assets/` and `Models/` (new in v2: without `assets/` marks silently fall back). Test on the throwaway shortcut, including Reset.
2. **Options from the exe.** Call `--options --result file.json` once and cache it: `presets` (wear / busy / groups / families) and the 27-control `schema`. The UI must not hard-code families.
3. **Presets as pools.** `plugin-ready/presets.ts` (`poolFor`) and `steamMeta.ts` go into `frontend/` (parity-tested by the engine author; run `bun run plugin-ready/parity_test.ts` after copying).
4. **Preview cards.** `preview-cards/` (52 images + `manifest.json`, `*.thumb.jpg` for lists) ship with the plugin or the add-on zip; they are what the selectors show.
5. **UI changes** (below), after the owner picks a mock-up.
6. Per-game memory gains `version` (sidecar `--version`) next to `style`; old v1 looks are kept but flagged "made with v1".

## UI changes asked for (WorkAreas.png) and the proposal
| Ask | Proposal |
|---|---|
| Header shows seed + type twice | Left header: game name only. Right header: nothing about counts. Seed and type appear only as a caption over the SELECTED cover (and in its tooltip). Seed removed from the toolbar. |
| Re-roll / Surprise / Covers count move down | A "Generate" bar at the bottom of the right column: `Re-roll all`, `Surprise me`, count 6/9/12, then `Apply`. All generation controls in one place. |
| Presets column needs room, preview cards on hover | Three selectors at the top of the column: **Wear** (Pristine / Average / Poor / All), **Style** (6 groups, then 33 families), **Busy** (Clean / Balanced / Loaded / All). Each option is a thumbnail card from `preview-cards/`; hovering a card enlarges it (7 sample covers). Below: "My presets" with Save preset next to the selectors, not under the list. |
| Widen the window into the dead space | The studio takes the width the library list uses (list collapses while the studio is open); settings column 354 px -> ~440 px. |

Mock-up options to choose from (I will render them as HTML in `Docs/mockups/` before building anything, as agreed):
- **A. Stacked selectors**: three rows of thumbnail chips above the cover grid; right column keeps Tune / Pieces / presets.
- **B. Selectors in the right column**: right column becomes Look (the three selectors) / Tune / Pieces; the grid keeps the whole centre.
- **C. Gallery-first**: selectors collapse to three dropdown buttons that open a card picker over the grid (smallest footprint, one more click).

Recommendation: **B** (matches the arrows in WorkAreas.png: controls right, generation bar at the bottom).

## Open questions for the owner
1. Ship the 52 preview cards inside the add-on zip (adds a few MB) or generate them at first run? (Recommend: inside the zip.)
2. Mix v1 and v2 covers? Engine author advises re-rendering; propose an opt-in "Re-make this cover with v2" button on games with a stored v1 look.
3. Batch mode ("a random cover for every game without custom art"): build it now or after the studio UI?

## Decision (2026-11-06)
Owner picked layout B with fan-stack selectors (prototype: Docs/mockups/stylizer-v2-b2.html, built by Docs/tools/vhs-mockup/build_b2.py). Wear/Busy = fan stacks that fly their 4 cards into the middle (All centred below); Style = 7 group stacks, click flies out the group's families + 'Any of these'; Re-roll / Surprise me / count move to the right footer next to Apply / Reset / Save PNG. Open: how to show all 33 families (carousel?), spine-colour bug check (Docs/mockups/hd2-spine-check.jpg).

## Mock-up vs plugin: gaps found when checking Tune / Pieces against the code and exe 2.0.1 (2026-11-06)
Checked against `frontend/studioSettings.tsx`, `frontend/stylizer.ts` and `vhs_sidecar --options`. The mock-up uses the plugin's own names, values, ranges and rules; where the plugin is wrong or lacks something, the mock-up shows the intended behaviour:
1. **Busy-ness** is a 0..1 range in the schema, but `loadOptions` turns every non-wear range into a `count` (chips of `0..1`), so the plugin would show two chips, "0" and "1". Needs a real slider writing `style.busy` (one number). Sticker count (0-3) is correctly chips.
2. **Use the game logo as the title** (`logo_title`) lists its family as `graphic`, which is not a family id, so `applicable` is never true and the row is always dimmed. Mock-up treats it as the Graphic 80s group. Fix in the engine's schema (list the real families) or in the plugin.
3. `applicable` tests `cfg.fams` (the Cover types list). With the v2 Style selector this only stays right if choosing a style writes its families into `cfg.fams` (= `pool.families`).
4. Schema labels carry their hint in brackets ("Spine colour (dark / matches artwork / frosted)") and the plugin prints them verbatim. Mock-up splits them into label + hint line.
5. No friendly names exist for `cutout` (None / Face / Spine) and `spine_match` (Match / Contrast); they fall back to the capitalised value.
6. `art_fx` (none / gradmap / posterize / riso, ~14 % of picture-family covers) is a real Style field but is not in the schema, so there is no control for it. Engine author's call.
7. Open question for the engine author: how `pool.band` (the Wear card) interacts with `pool.profiles` / `pool.wear` (Tune > Wear). Which wins?
8. PLUGIN-UX suggests keeping the 8 one-click `--presets` ("Quick looks") beside the three selectors; the Look mock-up currently has no place for them.
9. Accent colours are the plugin's six (`ACCENTS`); the plugin shows a "Random" chip as the first option of every row, the mock-up shows a per-row steered / random pill (same action: back to random).

## Engine answers received (sidecar 2.0.2, Docs/Answers-from-Engine-Agent.md) and what the mock-up now does (2026-11-07)
- Tune is built from the exe's own 2.0.2 schema (labels, hints, value names, measured family lists, the new controls `art_fx`, `frame`, `frame_style` ..., an Advanced group). 17 options show the engine's preview cards as picture chips; hovering one shows it large beside the column.
- **Decision (2026-11-07, user): override.** Tune's Wear style / amount are pins (`style.profile` / `style.wear`) and win over the Wear card; the card shows "overridden by Tune". Rule for the whole Tune tab: Look cards and Quick looks build the soft `pool`; anything pinned in Tune goes to `style` and wins. The plugin must stop sending `pool.profiles` / `pool.wear` from Tune (`presetFromCfg` change). Likewise a pinned Busy-ness / Sticker count overwrites the card's `busy` / `labels_max`.
- Busy card + pinned Busy-ness / Sticker count: the pinned control overwrites the card's keys (engine rule); the Busy card shows "pinned in Tune". Sticker count (0-5) caps base stickers only, extras follow Busy-ness: the hint says so.
- Still to fix in the plugin: Busy-ness needs a slider (`loadOptions` turns it into 0/1 chips); labels_max now 0-5.
- Quick looks are back (Look > Presets > Quick looks), merging into the same settings.
- Pieces: store-data chips show how many chosen cover types print each field (DATA-PER-FAMILY); score is printed by none (sticker only). "The last cover used" strip shows the new `used` block (logo / hero / emblem; icon, studio mark, tagline are not reported).

## Build status (2026-11-07)
Built and live-verified: see `Docs/Handoff.md` (entry 2026-11-07). Steps 1-5 of the order of work are done (engine 2.0.3, options from the exe, presets as pools via `buildJob`, card pictures from the add-on folder, the new window). Step 6 (per-game `version`, 'made with v1' flag, 'Re-make with v2') and open question 3 (batch mode) are still open.
