# Stylizer v2: hardening and polish pass (start here after the build)

State: the window is built and live-verified (see `Docs/Handoff.md`, entry 2026-11-07). The owner will list what to fix; this file is the known-open list so nothing is rediscovered. Design source of truth: `Docs/mockups/stylizer-v2-b2.html` (its CSS is converted by `Docs/tools/vhs-mockup/css_to_plugin.py`, never hand-edit `studioV2Css.ts`).

## How to test (live)
- Steam must run with `-dev`: start `SteamDev.lnk` (repo root); CDP is on 127.0.0.1:8080. Never kill their Steam otherwise.
- `Docs/tools/stylizer-live/live.py`: `open` (throwaway shortcut + studio on Stylize, ~30 s to the first covers), `click SELECTOR`, `key NAME` (trusted key), `ev "js"`, `shot NAME`, `close` (removes the shortcut). Selectors are in its header. `d.ev` runs in SharedJSContext: use `doc` / `w` for the library window; its `document` is another realm.
- `cdp.py` wants an async IIFE. Python output with non-ASCII: `grep -a`. Write files with the Write tool (bash heredocs with apostrophes break). Rebuild = `bun run build` in `plugins/game-page-enhancer` (leaks about 400 MB of Steam renderer per build: check `steamwebhelper`, restart Steam near 3 GB).
- Job rules can be checked without the UI: `__gpeStylizer.buildJob(cfg, opts, true)` (also `defaultCfg`, `cfgFromPreset`, `styleOfFams`, `loadOptions`) in SharedJSContext.

## Verified live (real input)
Fly-outs (Wear, Busy, group), coverflow (open, End / Home / PageDown / Enter, outside click, Esc), Tune pins and sliders, the override label, Quick looks, Surprise me, Generate pulse (computed animation names `gv2-genglow` / `gv2-genring`), Apply and Reset on a throwaway shortcut, 12 of 12 covers, single-family pin, Browse mode unchanged.
Bug found late and fixed: everything in `studioFly.ts` listened on the PLUGIN realm's `document` / `window` / `requestAnimationFrame` (SharedJSContext), so real keys, outside clicks and resize never reached it (a synthetic test in the same realm hid this). It now uses the host's own window (`useRealm`). Any new global listener must do the same.

## Known open (not yet asked for, check each)
1. Never watched on screen by a human: the Generate pulse, the landed pulse, coverflow feel. Screenshots only proved the states.
2. Narrow windows: the settings column shrinks from 470 px to 400 px (`studio.tsx` `nw`); only the 1721 px wide window was tested. Check 1280 and 1440 (centre fly-out sizes, Tune chips wrapping, footer).
3. `scrollIntoView` on a Tune control shifted the whole studio about 20 px up once (test only). Check that wheel / focus inside the panels cannot scroll the host (`overflow: clip` on `.panel` / the host?).
4. Pieces: the SteamGridDB variants are text tiles; Studio mark tiles are generic text; "no studio file" warning missing (needs `vhs_studios`).
5. A cutposter cover once rendered as a dark empty frame in the first runs (before the batch-load fix); did not come back. Watch for it.
6. Per-game memory: add `version` to the stored look, flag looks made with v1, offer "Re-make with v2" (plan step 6). Opening an old look goes through `normCfg`, which is untested with a real v1 look.
7. Quick looks that name 3 families read "Custom (3)" on the Style line; maybe show the group or the family names. Quick looks put wear / sticker values into Tune (labels say "from the preset").
8. The outdated-engine banner (Opts.outdated) and a missing card set (`vhs/cards`) were never triggered live.
9. `presetArt.ts` (233 KB of v1 sample covers) is now only used by the install card's fan; consider replacing with the new cards and deleting it.
10. Accessibility: tab order through the fan stacks, focus ring, screen reader names on fly-out cards; reduced-motion CSS exists, the JS paths (`reducedMotion()`) were not exercised.
11. `RELEASE.url` is still empty (the owner wires it with the repo upload); the pinned zip is `Docs/tools/vhs-package/out/vhs-stylizer-2.0.3.zip` (size / sha in `vhs.lua`; `out/` is not committed, rebuild with `pack.ps1`).
12. Batch mode ("a random cover for every game without custom art") is still open.
13. The engine's `used.family` / `family_swapped` are not shown or logged yet.

## Rules to keep
- Look cards and Quick looks make the soft `pool`; anything steered in Tune wins (`buildJob` in `stylizer.ts`): Tune wear style / amount drop the Wear card's `band`, a pinned Busy-ness / Sticker count overwrite the Busy card. Owner decision 2026-11-07.
- Never touch their real games' art: tests use the throwaway shortcut (`live.py close` removes it).
