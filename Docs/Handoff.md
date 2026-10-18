# Handoff

Read this, then `README.md` (features + module map), then `Docs/ToDo_Review.md` (the user's review list with the status of every item) and load the `millennium-plugin-dev` skill (workflow, CDP toolkit, recipes 1-23, gotchas). History is in `git log`; older rounds are in `Docs/archive/`.

## Where things stand (2026-10-18)
- Plugin `dev.hudock.gamepageenhancer`, source in `plugins/game-page-enhancer/` (`frontend/` TypeScript/React, `backend/` Lua). Everything below is built, committed and live-deployed in the user's Steam.
- Built from `Docs/ToDo_Review.md` (all slices): emulator widget redesign (icon toolbar, tab strip + search, dense rows, primary install first), Play Bar host + Settings card, Size on disk / Players / Version / Achievements stats, Play time tracking + import, API Keys card + SteamGridDB browser, logo editor + default logo size, game version ladder, store asset paths for new games, parallel (hidden curl) achievement pictures.
- The user tested: SteamGridDB browser ("works VERY VERY well"), Play Bar card, emulator widget. They disabled Size on Disk / Player Count Badge / Non-Steam Playtimes (our versions replace them; the compat code stays behind `compat.ts` `COMPAT_OTHER_PLUGINS = false`). `steam-easygrid` may be disabled next.
- Phase 4 (final clean-up, skill update, commit, backup to the F: drive, optional `.7z` for friends, first-run tour, official plugin name last) stays closed until the user opens it.

## Open / unverified
- A real game launch through Steam's lifetime events (play time): RunGame of a throwaway shortcut did not start over CDP; only a simulated launch / quit ran. The play bar with a game running (blink, re-render) is still unproven.
- Never run on real data: SGDB name search / pagination with real results, the logo editor's modifier-key drag (logic only), Size on disk on a huge folder, the per-page Play Time / Version editors by hand.
- Not built: the logo import from steam-logo-pos (it stores px offsets only), GOG / itch / Epic version sources, news "Like" button, Steam-login emulator config dump, community-content fold animation, per-page `exe date < Steam build date` note, EMU-F1 (avatar feedback thumbnail), EMU-F1 (needs mock-ups first), the Adjust Logo / SteamGridDB entries on the capsule right-click menus.
- Found, not fixed (low impact): `json.lua` leaves `\uXXXX` literal and drops `null` array items; emulator RPCs write any allow-listed file NAME in any absolute folder (callers are our own widget; values / keys with line breaks are refused); `Store:save` is not atomic; no failure cooldown on some blocking HTTP (nexus, schema fetch, news app_info); `pageWatcher`'s 1.6 s safety net can re-run page handlers; `saveLocation` adds listeners again after a hot reload.

## Working agreements
- The user tests in their real Steam and uses their PC while you work: drive everything through CDP (`cdp.py`, `cdp_input.py`), never the OS mouse. Steam runs with Millennium `-dev`. Mock-ups (visualize widget) BEFORE building any new UI; they choose, then you build.
- Never touch real games' files. Emulator writes are tested on COPIES; artwork/icon/play-time tests on a throwaway shortcut that is removed again (grid files, icon cache, backend record); their non-Steam games all have custom artwork. Anything that edits their data is opt-in, backed up and undoable.
- Concise replies: result first, split "verified live" from "needs your eyes", say plainly what is unproven. Take "no loss wins" without asking. They like animation and polish; shorter tooltips, info dots for long help. If you disagree or get blocked, say it in the chat, not in notes.
- Commit at checkpoints with the `Co-Authored-By` line the harness specifies; stage files by name. Plugin sources are CRLF / LF mixed: keep each file's endings. `Docs/ToDo.md`, `Docs/ToDo_Review.md`, `Docs/Images/*`, `Docs/snippets/` are the user's: not yours to commit unless asked.
- Python edit scripts: write them with the Write tool (a bash heredoc halves backslashes), open files with `newline=''` and `encoding='utf-8'`.

## Handy
- Build / check: `cd plugins/game-page-enhancer && bun run build` (compiles and live-deploys; the UI reloads ~20 s later, `g_PopupManager` is undefined meanwhile), `node_modules/.bin/tsc --noEmit -p .`, `python ~/.claude/skills/millennium-plugin-dev/scripts/lua_check.py backend`. After a build navigate to another game and back before judging.
- Debug globals over CDP (SharedJSContext): `__gpeEmu`, `__gpeArt` (`resolveStoreUrls`, `candidateUrls`), `__gpePlaybar` (`getPlaybarLayout`, `applyPlaybarLayout`, `state`), `__gpePlaytime` (`sums`, `simulate`, `setMinutes`, `importOtherPlaytimes`), `__gpeSgdb` (`setMock`, `open`, `close`), `__gpeSound`, `__gpeAchWatch`, `__gpeRename`, `__gpeFind(pred)`.
- Deployed data: `<Steam>/millennium/plugins/dev.hudock.gamepageenhancer/` (overrides.json, presets.json, playtime.json, sizes.json, `achievement_data/`, `gbe_fork/`, `art_cache/`, `emulator_backups.json`). localStorage keys all start `gpe-` (e.g. `gpe-pb-*` play bar, `gpe-logo-pos-v1`, `gpe-key-sgdb`, `gpe-ver-*`, `gpe-pt-*`). Millennium's enable list: `<Steam>/millennium/config/config.json` -> `plugins.enabledPlugins` (backup `config.json.gpe-bak`).
- Emulators: `Docs/Emulators.md`. Platform facts: the skill (`references/gotchas.md`, `recipes.md`, `native-ui.md`, `live-verify.md`) and `Docs/Millennium-Notes.md`.
