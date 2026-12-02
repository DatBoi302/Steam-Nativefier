# Notes (gotchas and durable rules)

## Debug hooks (project rule)
- Every module that has state, timing or a UI surface exposes a `__gpe<Name>` global for agents: open/close functions, the current state, and a log of recent events when timing matters (pattern: `__gpeSoundLog`, `__gpeSettings.open(area)`, `__gpeSetup.open()`, `__gpeSgdb.open()`, `__gpePageSettings`, `__gpeEmu`, `__gpeFold.list()/set('emulator', false)`). About 30 already exist: `rg "__gpe\w+ =" frontend` lists them.
- A new module adds its own hook in the same commit. Keep the debug code permanent and cheap (a ring buffer of at most 50 entries, no console spam), rather than an added log line that gets deleted afterwards.
- Measure with a hook over CDP before changing timing or animation code (one harness run beats several build/guess rounds).

## Gotchas
- The Emulator widget on a game page only shows while the page settings (hamburger) are open, unless set to always show: `__gpePageSettings.open(true)` before measuring or screenshotting it. Snapshot folders under `localStorage['gpe-emu-snap-root']` are named by appid, a quick way to find emulated test games (e.g. 2160501775 Stellar Wanderer DX, Goldberg).
- Settings area id for emulators is `emu`. `settingsWindowCss.ts` / `studioV2Css.ts` are generated (`Docs/tools/settings-window/css_to_plugin.py` + `extra.css`).
- Fold animations: Steam's Community Content re-lays out ~0.5 s after its width changes; `smoothReflow` in widgetCollapse.ts eases it. Sections over 9 000 px still jump (deliberate).

- Lever: `emushot.sh <appid> <out.png>` (`Docs/tools/cdp/emushot.sh`): home → game page → page settings open → Emulator widget centred → cropped screenshot.

- Theme sweeps: `Docs/tools/cdp/themecheck.sh <theme folder> <out dir>` (switch, rebuild, counts + screenshots, aborts on an empty window). Never `location.reload()` the `SP Desktop_uid0` popup: it stays about:blank until a plugin build (`bun run build`) recreates it. Always end on Minimal-Dark-for-Steam.

- Steam renamed the native About button's icon class `SVGIcon_Information` → `InfoIcon` (seen 2026-11-26); selectors match both. When a native-page layout breaks, first diff the class names of `.AppButtonsContainer` children.
- themecheck.sh restarts the UI twice per theme (SharedJSContext reload for the theme CSS, then a build to recreate the library window); a single-step switch is an open improvement.

- Achievement hover card: `Docs/tools/cdp/achtip_dump.js` dumps the shown card (native or ours) + the hovered element's border chain; hover first with `cdp_input.py move X Y`. Theme CSS from millennium.host is cross-origin (rules unreadable): beat it with specificity (`.x.x.x`) + !important.
- Releases: the agent's GITHUB_TOKEN cannot create release assets. Give the owner a PowerShell `gh release create/upload` script to run in their own shell.

## Working cheaply (owner rule)
- Research and plan before writing; one correct pass beats several guesses. Use the `principle-*` skills, especially build-the-lever: when a step repeats, turn it into a saved tool.
- Saved levers: `Docs/tools/cdp/fold_*_measure.js` (fold timing over CDP: `CDP_TIMEOUT=60 python cdp.py < file`), the `millennium-plugin-dev` skill scripts, `__gpe*` hooks.
- Close the studio (`__gpeSgdb.close()`) before calling `__gpeSgdb.open` again: the old instance's close deletes every `gpe_prev_*` preview link, so the new one shows cached covers whose files are gone (Enlarge = broken image).
