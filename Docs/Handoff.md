# Handoff

Read this, then `README.md` (features + module map), then load the `millennium-plugin-dev` skill (workflow, CDP toolkit, tested recipes, gotchas). History is in `git log`; older rounds are in `Docs/archive/Handoff-history.md`.

## Where things stand
- Plugin `dev.hudock.gamepageenhancer`, source in `plugins/game-page-enhancer/` (`frontend/` TypeScript/React, `backend/` Lua). Everything described in the README is built, committed and live-deployed in the user's Steam.
- `Docs/ToDo.md` is the user's own plan and feedback file (they edit it; answer every question in it in your reply). `Docs/Images/` holds their screenshots, `Docs/snippets/` their animation references (`neon.js` is parked), `Docs/tools/emulator-catalog/` regenerates `frontend/emulatorCatalog.ts`.
- Phase 4 (final clean-up, skill update, commit, backup to the F: drive, optional `.7z` for friends, first-run tour / feature showcase, official plugin name last) stays closed until the user opens it.

## Open / unverified
- Not verified on a real run: the play-bar blink while a game runs (fix = synchronous re-add), the Steam-game achievement sound (`notifySound.ts`, nav sound 5), the first-unlock toast after the polling/timestamp fix, the Version stat for an installed Steam game (none installed on the dev PC), `autoUpdateOfficial` artwork refresh, Size on Disk folder feeding on a cold start.
- Emulator DLL install: tested on a COPY (replace, double replace, restore byte-identical); the one-click download + 7-Zip unpack path is verified, the full button flow on a real game folder is not.
- Not built: news "Like" button (needs the comment-thread store, see skill gotchas), Steam-login based emulator config dump (stats/leaderboards; needs credentials, deliberately not handled), community-content fold animation (bodies over ~4000 px jump on purpose).
- Found, not fixed (low impact or untestable without a Lua interpreter): `json.lua` leaves `\uXXXX` literal and drops `null` array items (PCGamingWiki titles with accents); emulator RPCs accept any absolute directory and unvalidated `sec/key/new`; `Store:save` is not atomic; no failure cooldown on blocking HTTP (nexus, schema fetch, news app_info); `pageWatcher`'s 1.6 s safety net can re-run page handlers; `saveLocation` adds listeners again after a hot reload.

## Working agreements
- The user tests in their real Steam and uses their PC while you work: drive everything through CDP (`cdp.py`, `cdp_input.py`), never the OS mouse. Steam runs with Millennium `-dev`.
- Never touch real games' files. Emulator writes are tested on COPIES; artwork/icon tests on a throwaway shortcut; their non-Steam games all have custom artwork. Anything that edits their data is opt-in, backed up and undoable.
- Concise replies: result first, split "verified live" from "needs your eyes", say plainly what is unproven. Take "no loss wins" without asking. They like animation and polish; shorter tooltips, info dots for long help.
- If you disagree or get blocked, say it to the user in the chat. Do not leave notes for the next agent.
- Commit at checkpoints with the `Co-Authored-By` line the harness specifies. Plugin sources are CRLF (a few LF): keep each file's endings. The user's own files (`Docs/ToDo.md`, `Docs/Images/*`, `Docs/snippets/`, the DLL patch files) are not yours to commit unless asked.

## Handy
- Build / check: `cd plugins/game-page-enhancer && bun run build` (compiles and live-deploys), `node_modules/.bin/tsc --noEmit -p .`, `python ~/.claude/skills/millennium-plugin-dev/scripts/lua_check.py backend`. After a build, navigate to another game and back before judging.
- Debug globals over CDP (SharedJSContext): `__gpeEmu` (scan / plan / apply / readFile / addAchievements / downloadRelease / replaceDll ...), `__gpeArt`, `__gpeSound` + `__gpeSoundLog`, `__gpeAchWatch(shortcutAppid)`, `__gpeAchTest()`, `__gpeRename`, `__gpeScan`, `__gpeStoreMeta`, `__gpeFind(pred)`, `__gpeCommunityError`.
- Deployed data: `<Steam>/millennium/plugins/dev.hudock.gamepageenhancer/` (overrides.json, presets.json, `achievement_data/` schema + saved progress, `gbe_fork/<tag>/` downloaded DLLs, `tools/7zr.exe`, `emulator_backups.json`, `custom_sounds/`). localStorage keys all start `gpe-`; Reset Preferences keeps icons, renames, per-game memory and the emulator profile.
- Other plugins that interact with ours: Non-Steam Playtimes (`data-nsp`), Size on Disk, Steam Librarian (start-up scan stalls Steam ~1 min after every UI reload: not our bug), SteamGrid / Collections+ buttons (tucked into the Manage menu). `dev.hudock.notesenhancer` is retired and must stay disabled.
- Emulators: see `Docs/Emulators.md`. Platform facts: the skill (`references/gotchas.md`, `recipes.md`, `native-ui.md`, `live-verify.md`) and `Docs/Millennium-Notes.md`.
