# Emulators module

Files: `backend/emulators.lua` (detect, INI editor, plan, apply, backups, tidy, restore, doctor, PE header reads, release check, DLL install), RPCs `emu_*` at the end of `rpc_functions.lua`; frontend `emulators.ts` (data layer), `emulatorMeta.ts` (labels/types of keys), `emulatorCatalog.ts` (generated list of every known key), `emulatorPanel.tsx` (game page widget), `emulatorEditor.tsx` (all-settings editor, shared with the pop-out `emulatorOverlay.tsx`), `emulatorsTab.tsx` (Settings → Emulators), `emulatorMount.tsx`, `achievementInject.tsx` (Add achievements).

## What it does
- Finds the emulator files of every non-Steam game (gbe_fork / Goldberg, CODEX / RUNE, ALI213, SKIDROW, OnlineFix, CreamAPI) by a breadth-first scan (depth 5, deeper below Steam-looking folders; `fs.list` raises on some folders: names are probed).
- One profile (name, SteamID, language, overlay, offline, achievement popups, save folder name) with a line-by-line preview, per-file backups, Undo; optional auto-apply when a page opens (default off); "Fix all" for the library.
- Editor: every setting the files hold plus the catalog ones they do not. A ticked box = the line is in the file; ticking writes it, unticking removes the line (`kind: 'unset'`). Chips quick-fill smart values. A missing file (gbe `configs.overlay.ini`) is created and recorded so Undo removes it.
- Doctor: `issues` per install (settings folder without a DLL beside it, appid mismatch, DLL bitness vs exe, loose `force_*.txt` vs ini, unparsable file, no achievements.json).
- Add achievements: writes `steam_settings/achievements.json` (+ pictures) from Steam's public list; recorded as created, Undo removes it.
- Updates: the newest gbe_fork release (GitHub API) vs each DLL's PE link time; download (SHA-256 checked against GitHub's digest, unpacked with 7-Zip or the pinned `7zr.exe`) into `<plugin>/gbe_fork/<tag>/`; "Update DLL" replaces a game's `steam_api(64).dll` with the build of the same bitness (backup `.gpe-bak`, size verified, restore on failure).

## Which install is live (2026-10-19)
A folder can hold several installs (a gbe `steam_settings` AND a leftover `steam_emu.ini`). The DLL decides which one is read: `dll_kind` (`emulators.lua`) fingerprints it: **gbe** (the strings `steam_settings` / `gbe_fork` inside), **steam** (a Valve-signed DLL under 700 KB = Valve's original), **other** (anything else: CODEX / RUNE / ALI213 DLLs hold no readable config name). Measured on 254 DLLs of one library: 123 gbe, 92 original, 22 big Valve-looking crack DLLs, 17 unmarked. `classify` then sets, per install sharing a DLL, `live` and, only when ANOTHER install of that DLL is live, `shadowed` (the reason). The widget folds shadowed installs into a slim "not used" row; single-file emulator leftovers get **Clean up** (backup, then removed; Undo restores). A shadowed gbe `steam_settings` is NEVER offered for removal (it may hold an achievements.json, as in Skopje '83 where RUNE is the live emulator). With no live partner a mismatch is only a doctor issue ("the DLL beside it is Steam's original, so this emulator is probably not active", "steam_settings is here but the DLL is not gbe_fork's").
Doctor issues can carry a one-click `fix` (`{ label, changes }`, applied through the normal backup path): template placeholders (`local_save_path=./path/relative/to/dll`, `crash_printer_location`, `steam_game_stats_reports_dir`, anything with `path/relative/to/dll` or `folder_where_steam_api_is`) are removed so the emulator falls back to its default (a live `local_save_path` sent every unlock to a made-up folder next to the DLL). Nothing is ever fixed automatically; an optional auto-fix is only to come after this framework has proven itself.

## Safety rules (keep)
- Only files with a known emulator name (`ALLOWED`) and the two `steam_api(64).dll` names (`dll_name`) are ever read or written.
- First write makes `<file>.gpe-bak` (never overwritten, so it is always the original); files the module creates are listed in `emulator_backups.json` (`created`) and removed by Undo; no backup is made of a file that did not exist.
- INI edits keep comments, order, spacing, line endings and BOM; a second plan of an applied profile has 0 changes.
- Tests run on COPIES (scratchpad), never on a real game folder.

## Format facts
See the skill's `references/gotchas.md` ("Data sources", emulator formats). Catalog regeneration: `Docs/tools/emulator-catalog/README.md`.
