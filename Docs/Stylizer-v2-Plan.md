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
