# Emulator reference: merged gap list (2026-11-12)

Merged from the four studies in this folder. Details and file:line references are in each note.
Studies were cut short by the usage cap; items marked (?) are unverified. The SmartGoldberg "we lack this" claims came from grep, so check them before building.

Sources: `gbe-fork-authoritative.md` (upstream source, most reliable), `smartgoldberg-config.md`, `smartgoldberg-features.md`, `generators-and-others.md`.

## A. Catalogue fixes (cheap, safe, no new UI: edit emulatorCatalog.ts / emulatorMeta.ts)

**STATUS 2026-11-12: the gbe part (add + fix/remove + defaults) is DONE and live; `clan_tag` and `purchase_date` were NOT added (not in the upstream parser). The dynamic lists are data rows, by design. Still open: ALI213, CreamAPI, CODEX/RUNE, SKIDROW, OnlineFix.**

**gbe: add**
- `user::general`: `ticket`, `alt_steamid`, `alt_steamid_count`, `clan_tag` (?)
- `main::general`: `steam_hardware_type` (replaces `steam_deck`), `steam_hardware_default_config`, `is_under_proton`
- `main::stats`: `pause_total_when_unfocused`, `pause_session_when_unfocused`
- `main::misc`: `use_32bit_inventory_item_ids`
- `app::general`: `purchase_date`
- `overlay::general`: `enable_screenshot`, `show_button_*` (7), `show_checkbox_*` (3)
- `[overlay::hotkeys]` (whole section): `key_combo`, `screenshot_combo`
- `overlay::appearance`: 14 more (`Font_Override_Achievement_*`, `Font_Size_*`, `Show_*`, `Unlocked_Expanded`, `Locked_Expanded`, ...)
- Dynamic sections: `[app::dlcs]` ID list, `[app::paths]`, `[app::controller]` (`steam_input`, `type`), `[app::cloud_save::win/linux]`

**gbe: fix or remove**
- `app::general/build_id` is deprecated (the build id now comes from `branches.json`).
- `disable_leaderboards_create_unknown` is in the wrong section: upstream reads it only from `main::stats`.
- `lazy_load_achievements_icons` appears nowhere in upstream: remove.
- Recheck defaults: `unlock_all` (emulator default is 1), `enable_account_avatar`.

**ALI213** (file is `SteamConfig.ini`): AppID, API, UnLockListedDLCOnly, `[DLC]`, `[Option]` FullBlockNetwork / FileRedirectCheck / DECRYPT_STEAM_STUB; SaveType and Language value lists.
**CreamAPI**: appid, unlockall, orgapi, orgapi64, lowviolence, purchasetimestamp, `[dlc]`. Our `steam_wrapper` keys are in no reference (?).
**CODEX/RUNE**: AppId, AccountId, 39 `[Interfaces]` keys, `[DLC]`, `[AchievementIcons]`. Keep the `[Crack]` hash line; never invent one.
**SKIDROW / OnlineFix**: the references contain no keys. Needs another source.

## B. Behaviour to respect in the writer and editor
- All gbe ini files are read once at startup: say "restart the game" after changes.
- Precedence: `<local_save_path>/settings` ini beats `steam_settings` ini beats the global one. `saves_folder_name` is honoured only from the local ini.
- `installed_app_ids.txt`, `auto_accept_invite.txt`, `auto_send_invite.txt` mean something different when the file is absent versus present and empty: never create empty ones.
- Legacy `force_*.txt` and `offline.txt` in our Lua `ALLOWED` list are not read by this upstream version.
- Write without dropping unknown keys. Never overwrite an existing original backup, or any file the user may have edited.

## C. Files we do not handle yet (new features, not catalogue)
`installed_app_ids.txt`, `supported_languages.txt`, `depots.txt`, `branches.json`, `leaderboards.txt`, `subscribed_groups*.txt`, `custom_broadcasts.txt`, `auto_accept_invite.txt`, `items.json`, `default_items.json`, `[app::dlcs]` lists.

## D. Feature ideas, ranked
| Value | Idea | Notes |
|---|---|---|
| High | DLC discovery (steamcmd `listofdlc` + Store `appdetails`) and write the DLC list | no key needed |
| High | Detect family, 32/64-bit (PE Machine field) and original DLL; regex-scan the original DLL for interfaces | we already generate steam_interfaces |
| High | Check `steam_api` DLLs against a SHA256 catalogue of Valve builds (clean vs already replaced) | safety |
| High | Restore manifest: record exactly what we wrote, so Undo is exact | |
| Med | Save-location modes (Default / Portable / Steam userdata / Custom); per-game `local_save_path` | our profile is global-only |
| Med | Global vs per-game scope split for `configs.main.ini` | |
| Med | Verify the GitHub release SHA256 after download; offer the experimental build (overlay needs it) | |
| Med | Generate depots / installed app IDs / languages / branches from the local appmanifest | |
| Med | Achievements fallback from Nemirtingas data files when there is no Steam key | |
| Low | Placeholder achievement when a game has no public schema | |
| Low | "Remove game" dialog with an opt-in "also remove settings" | |
| Low | API-key tooltip: say what works without a key | |

## E. Do NOT copy (risk)
- SAC_Alt: embedded 1fichier key; sends hardware ID and public IP; uploads to a third party; runs an unverified downloaded bootstrap zip.
- GSE_Generator: spoofs a Safari header to get past SteamDB bot protection.
- SteamEmuUtility: the GreenLuma path injects into Steam.
- Generators generally need a Steam login or a user Web API key, or scrape SteamDB.

## F. Unverified
Whether gbe_fork still reads the old `DLC.txt`; CreamAPI wrapper keys; CODEX LegacyCallbacks; the version that added the newer gbe keys (CHANGELOG ends 2024-07-07).
