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

---

*User John here! I’ll write my testing notes below here, that way you have everything in one Doc!*

# Styler v2 “what’s broke” Notes

***Note: Unsure when or why this happened, but many of the settings were reset for the plugin. I am also noticing a lot of issues with the plugins settings menu in general. We will address this at a later date. I have since corrected my personal settings for the plugin***

*Also ignore the poor organization below, I tried (and failed) to keep things neat...*

### Usage

-   Do NOT auto-generate covers by simply opening the Artwork in the styler.
-   I cannot figure out how to replicate this, or what I even did or pressed, but I went into Tune > selected 22 of 33 cover styles > Generated - Then got confused why a cover was in the batch that I had not selected > looked over to see the covers I had selected had seemingly been inverted

### UI & Layout

-   The seed type can be place elsewhere and made to look a bit better
-   Tool-Tips and other similar cards are not correctly styled with the rest of the UI. Their Color seems to NOT be that of the rest of the UI (this is a reoccurring issue we’ve been over before)
    ![image-20261108015627742](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261108015627742.png)
    ![image-20261108015642930](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261108015642930.png)
-   Remove this UI item in the first image, or place it into the UI in a better way + Consider improve layouts for second and third image:
    ![image-20261108015845236](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261108015845236.png)
    ![image-20261108015934343](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261108015934343.png)
    ![image-20261108015940560](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261108015940560.png)
-   Hovering over and info dot - some many of movement causes the info tooltip to become stuck open. I now have TWO open at the same time, with ZERO items being hovered. Not sure what the cause of this is.

-   Fitment looks bad here, there’s alot of dead space, and things are not uniform or centered correctly
    ![image-20261108021325530](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261108021325530.png) 
-   In general, all of the fly-out fan cards can make better use of their UI space
    -   Wear & Busy can both just have their cards/area/size increased.
    -   Styles - Mostly can have their size increase, but also can have their layout formatted a bit better by REMOVING the `ALL`/`ANY` option as a magnetic card, in favor of it just being a button at the center bottom (depending on where it rests in the UI based on the other hover cards)
        ![image-20261108021637520](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261108021637520.png)
        ![image-20261108021649679](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261108021649679.png)
    -   All Styles gets the Any button below, and the cards can in general be given more room and size. The current card in the middle can be larger, with the further cards getting smaller as they get further away
        ![image-20261108021808224](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261108021808224.png)

### Magnetic Hover Card

-   When entering this mode, the cards are zoomed in ever so slightly, this cuts off the detail on the edges of the card. I would like for you to fix this so that detail is seen and not lost.
-   Make sure being able to activate the Hover card (essentially zooming into a card to see more detail), is available on as many screens as possible.
    -   Styler
    -   SGDB
    -   Saved/Bookmarks <-- For sure lacking this feature - although I do like the apply button
    -   *The settings/family preview cards obviously do not need this feature*

### Bookmarks/Saved

-   The Button in general needs polish. I do not like its current design (the UI button, NOT the on card button). Additionally, adding bookmarks causes the buttons size to grow, thus shifting the UI. That’s a NO GO. You can iterate and improve the bookmark saving system some.
-   Bookmarked Artworks show `Cover` on them. I am not sure why, or what this even means. However, if it HAS to stay, make it only appear on hover.
-   You cannot select bookmarks, and obviously cannot select multiple bookmarks. This would be useful for whatever the user plans to do with the selected item.

### Generator

-   What’s the deal with the Cache?
-   **I am SHOCKED you didn’t notice this during testing. Covers are either not generating in full (half generated, the rest is black), or the cards are not generating at all. For example, 12 covers only generates 9 cards, never the full 12. The most I have been able to generate is 10 cards with 12 selected as the gen amount.** Possibly waiting some time makes one show up as black, still not fully generating.
    -   Well I finally got 11.5 to gen after fine tuning settings. Something is obviously off though.

## Broad Scope

-   Settings Preview Cards, such as for Tune, will need a more thorough re-generation. Some cards work great at displaying the difference, while others literally look to be using the exact same card (thus showing no difference in the option)
-   Assure this build is scalable for future versions. After using this, I am almost certain I will need to deliver to you updated versions of the Styler. - The more I work with, there are some EXTREMELY confusing decisions and choices made by the prior agent... ugh...
