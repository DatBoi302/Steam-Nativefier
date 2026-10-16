# Emulators module

Files: `backend/emulators.lua` (detect, INI editor, plan, apply, backups, tidy, restore, doctor, PE header reads, release check, DLL install), RPCs `emu_*` at the end of `rpc_functions.lua`; frontend `emulators.ts` (data layer), `emulatorMeta.ts` (labels/types of keys), `emulatorCatalog.ts` (generated list of every known key), `emulatorPanel.tsx` (game page widget), `emulatorEditor.tsx` (all-settings editor, shared with the pop-out `emulatorOverlay.tsx`), `emulatorsTab.tsx` (Settings → Emulators), `emulatorMount.tsx`, `achievementInject.tsx` (Add achievements).

## What it does
- Finds the emulator files of every non-Steam game (gbe_fork / Goldberg, CODEX / RUNE, ALI213, SKIDROW, OnlineFix, CreamAPI) by a breadth-first scan (depth 5, deeper below Steam-looking folders; `fs.list` raises on some folders: names are probed).
- One profile (name, SteamID, language, overlay, offline, achievement popups, save folder name) with a line-by-line preview, per-file backups, Undo; optional auto-apply when a page opens (default off); "Fix all" for the library.
- Editor: every setting the files hold plus the catalog ones they do not. A ticked box = the line is in the file; ticking writes it, unticking removes the line (`kind: 'unset'`). Chips quick-fill smart values. A missing file (gbe `configs.overlay.ini`) is created and recorded so Undo removes it.
- Doctor: `issues` per install (settings folder without a DLL beside it, appid mismatch, DLL bitness vs exe, loose `force_*.txt` vs ini, unparsable file, no achievements.json).
- Add achievements: writes `steam_settings/achievements.json` (+ pictures) from Steam's public list; recorded as created, Undo removes it.
- Updates: the newest gbe_fork release (GitHub API) vs each DLL's PE link time; download (SHA-256 checked against GitHub's digest, unpacked with 7-Zip or the pinned `7zr.exe`) into `<plugin>/gbe_fork/<tag>/`; "Update DLL" replaces a game's `steam_api(64).dll` with the build of the same bitness (backup `.gpe-bak`, size verified, restore on failure).

## Safety rules (keep)
- Only files with a known emulator name (`ALLOWED`) and the two `steam_api(64).dll` names (`dll_name`) are ever read or written.
- First write makes `<file>.gpe-bak` (never overwritten, so it is always the original); files the module creates are listed in `emulator_backups.json` (`created`) and removed by Undo; no backup is made of a file that did not exist.
- INI edits keep comments, order, spacing, line endings and BOM; a second plan of an applied profile has 0 changes.
- Tests run on COPIES (scratchpad), never on a real game folder.

## Format facts
See the skill's `references/gotchas.md` ("Data sources", emulator formats). Catalog regeneration: `Docs/tools/emulator-catalog/README.md`.
