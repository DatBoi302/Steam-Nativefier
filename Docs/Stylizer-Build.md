# Stylizer ("Art Studio") build notes

Approved design: `Docs/mockups/art-studio.html` (rebuild: `Docs/tools/vhs-mockup/render_samples.py` + `build_studio.py`; the template `studio.html` is the reference for markup, CSS and behaviour). User decisions are in `Docs/ToDo.md` ("Art Studio v3 decisions"). The add-on's own docs: `Docs/VHS-Handoff.md` (pointer to `D:\Code Projects\Steam Plugins\Artworks VHS Stylizer\Delivery\VHS-Cover-Generator\`).

## Wording
Never "engine" / "matrix" in the UI. Say Stylizer, add-on, package.

## Pieces
- Backend `backend/vhs.lua` + RPCs `vhs_*` in `rpc_functions.lua`: status, install (hidden PowerShell worker, state file `vhs_dl/state.json`), options (`--options` schema), asset download, render (batches via `--batch`, polled), cover b64, save (PNG / zip), stash / unstash of the original picture, clean. Work folder `<plugin>/vhs_work/`, exports `vhs_exports/`, kept originals `vhs_orig/`. `RELEASE` in vhs.lua (url / size / sha) is empty until the package is published: Download is hidden until then, "I have the zip" works.
- Frontend: `stylizer*.ts` (client, meta, orchestration), `studio*.tsx` (window: browse + style panes that trade places, 960 ms morph), `studioCss.ts`, entry points in `sgdbBrowser.tsx` (open/close API), `artworkPanel.tsx` (rows + native rule), `pageButtons.ts` (menus), `settings.tsx` (card).

## Rules
- Game Artwork rows on native Steam games: all five rows; Custom only when a file exists in the grid folder; otherwise "Steam's own"; only Restore removes anything.
- Multi-select: toggle / Ctrl-click / circle on a tile; Apply, Select Default, Open on SteamGridDB fade for more than one; Stylize and Save take all; Save of several = one zip.
- Selecting a tile flies a copy of it onto the card stack in the preview pane; the stack fans out under the mouse.

## Progress (2026-10-24, build session)
DONE + verified live: backend (`vhs.lua`, RPCs, installer worker via `proc.spawn_hidden`, options / asset / render / cover verified inside Steam; the add-on is installed in the user's plugin folder from the delivered zip). Written, not yet compiled: `stylizerMeta.ts`, `stylizer.ts` (client + Session + applyCover / resetCover / saveFiles), `presetArt.ts` (generated: `Docs/tools/vhs-mockup/gen_preset_art.py`), `studioCss.ts`, `studioParts.tsx` (Ico, Chip, Seg, Stack with hover reveal, flyTo).
TODO in order: `studioState.tsx` (hook + context), `studioBrowse.tsx`, `studioPreview.tsx`, `studioWork.tsx`, `studioSettings.tsx`, `studio.tsx`; make `sgdbBrowser.tsx` host it (keep `openSgdbBrowser` / `closeSgdbBrowser` / `SgdbOpen`, add `mode`, follow-the-library event `gpe-studio-follow`); dom.ts: append STUDIO_CSS + bump STYLE_VERSION; vhs.lua `save` must keep the file's own extension for non-PNG pictures; entry points (artworkPanel native rule + Stylize rows, pageButtons menus, settings card); packaging script for the release zip (`Docs/tools/vhs-package/`); then build, tsc, CDP-verify, docs, commit.
Lessons: Millennium RPC args via `callServerMethod` arrive as a1, a2... (alphabetical); `proc.spawn_detached` made PowerShell exit at once, `spawn_hidden` works; cdp.py needs an async IIFE for await.
