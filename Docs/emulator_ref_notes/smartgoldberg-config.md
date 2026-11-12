# SmartGoldbergEmu (delabarra) - config/data notes

Paths relative to `Docs/emulator_ref/SmartGoldbergEmu_delabarra/`. SmartGoldberg is a LAUNCHER: per-game config lives in its own `games/{appId}/steam_settings`, DLLs are swapped at launch and restored at exit. We edit installs in place, so launch/deploy parts are context only. Study was cut short by a usage limit; items marked (unverified) were not cross-checked.

## 1. GAP LIST (not covered by our catalog/profile)

### 1a. Keys missing from `emulatorCatalog.ts` (gbe)
- configs.user.ini `[user::general]`: `ticket` (base64), `alt_steamid`, `alt_steamid_count` (default 5, written only when alt_steamid is set), `clan_tag`. (EmulatorConfigService.cs:2139-2154)
- configs.main.ini `[main::general]`: `steam_hardware_type` (0 none, 1 deck, 2 machine, 3 frame; replaces legacy `steam_deck`), `steam_hardware_default_config`, `is_under_proton`.
- `[main::stats]`: `pause_total_when_unfocused`, `pause_session_when_unfocused`.
- `[main::misc]`: `use_32bit_inventory_item_ids` (old TF2 workaround).
- configs.overlay.ini `[overlay::general]`: `enable_screenshot`, `show_button_user_info|achievements|test_achievement|copy_id|screenshots|history|settings`, `show_checkbox_fps|frametime|playtime`.
- `[overlay::hotkeys]` (whole section): `key_combo` (default "shift + tab"), `screenshot_combo` (default "f12"). (GoldbergCfgService.cs:178-179)
- `[overlay::appearance]`: `Notification_Duration_Screenshot`, `Achievement_Notification_Delay`, `Screenshot_Datetime_Format`, `Show_Notification_History`, `Show_Achievement_List`, `Unlocked_Expanded`, `Locked_Expanded`, `Show_Playtime_In_User_Info`, `Font_Override_Achievement_Title`, `Font_Override_Achievement_Description`, `Font_Size_FPS`, `Font_Size_Achievement_Title`, `Font_Size_Achievement_Description`, `Font_Achievement_Title_Bold`.
- configs.app.ini sections: `[app::dlcs]` entries `ID=name`, `[app::paths]` entries `APPID=path` (Steam_Apps::GetAppInstallDir), `[app::controller]` `steam_input`, `type` (read only; round-tripped as an unmanaged section).

### 1b. Catalog values that look wrong (check against the bundled gbe EXAMPLE)
- `app::dlcs unlock_all` default: SmartGoldberg doc says emulator default = 1; our catalog says 0. (EmulatorConfigService.cs:2046)
- `main::general enable_account_avatar`: doc says default 0; catalog says 1.
- `disable_leaderboards_create_unknown` is listed under `main::general` AND `main::stats`; real section is `main::stats` only.
- `lazy_load_achievements_icons`, `crash_printer_location`: SmartGoldberg never writes them; it deletes `crash_printer_location` and `steam_deck` on save (GoldbergCfgService.cs:311,314).
- Overlay defaults differ in SmartGoldberg's model (GameSettingsSnapshot.cs:33-145): Font_Size 20 (we 16), PosAchievement bot_right (we top_right), PosInvitation top_right (we bot_right), disable_warning_local_save 0 (we 1), upload_achievements_icons_to_gpu 1 (we 0). It force-writes only `enable_experimental_overlay` and `disable_achievement_progress` because those app defaults differ from the emulator's 0 and 1 (GoldbergCfgService.cs:150). Our values may be older or newer; verify.

### 1c. Files not handled (all in `steam_settings/`)
| File | Format | Notes |
|---|---|---|
| `installed_app_ids.txt` | one id per line | main app first, then DLC, package and appmanifest-related ids; merged, never replaced (EmulatorConfigService.cs:635-719) |
| `supported_languages.txt` | one API code per line | `language` must be listed here or the emu ignores it (doc string, :2150) |
| `depots.txt` | one depot id per line | source order: appmanifest InstalledDepots, then PICS, then package; never overwritten (:880-905) |
| `branches.json` | array of `{name, description, protected, build_id, time_updated, is_selected}` | `branch_name` must exist here; written only if absent (:721-745) |
| `leaderboards.txt` | one name per line | from PICS or `steamcommunity.com/stats/{id}/leaderboards/?xml=1` (:1214-1258) |
| `custom_broadcasts.txt` | one address per line, trimmed | GoldbergFilesService.cs:278 |
| `subscribed_groups.txt`, `subscribed_groups_clans.txt` | one id per line | :312-410 |
| `auto_accept_invite.txt` | empty file means accept anyone; missing file means off | :411-460 |
| `items.json`, `default_items.json`, `items_note.txt` | `default_items`: slot -> `{definition, quantity}` | see pitfalls |
| `stats.json` | array `{name, type: int/float/avgrate, default, global}` as strings | StatsGenerator.cs:63-90 |
| `mods/`, `http/`, `load_dlls/`, `sounds/` | folders | `load_dlls` is top-level .dll only, not recursive; 32/64 chosen by name containing x32/x86/x64 (GoldbergInstallLayout.cs:199-213) |
| global `%AppData%\GSE Saves\settings\` | `configs.*.ini`, `account_avatar.jpg`, `fonts\Roboto-Medium.ttf`, `sounds\overlay_achievement_notification.wav` and `overlay_friend_notification.wav`, `controller\glyphs` | global layer under per-game (PathConstants.cs:80-99) |

### 1d. Behaviours
1. **Global vs per-game scope.** Global ini in `%AppData%\GSE Saves\settings\configs.{user,main,overlay}.ini`; per-game ini in `steam_settings` overrides it. Merge rule: `game != default ? game : global` (EmulatorConfigService.cs:126-140). main.ini is split three ways (MainSettingsScopes.cs:9-33): network keys per-game only; stats/achievement keys per-game; session keys global only (`new_app_ticket`, `gc_token`, `steam_hardware_*`, `is_under_proton`, `enable_account_avatar`, `enable_voice_chat`, `force_steamhttp_success`, `disable_steamoverlaygameid_env_var`, `enable_steam_preowned_ids`, `free_weekend`, `use_32bit_inventory_item_ids`). Stripped from per-game files at :1883-1922.
2. **Write only non-default values.** Absent key = emulator default. Exception: if the key already exists in the file, it is rewritten even at default (GoldbergCfgService.cs:826-848).
3. **Save location (the biggest area we lack).**
   - `[user::saves]` `local_save_path` and `saves_folder_name` are GLOBAL only. In a per-game file gbe warns "local_save_path detected" and ignores the global settings folder, so they are stripped (UserIniSaveLocationHelper.cs).
   - Four modes: Default (`%AppData%\GSE Saves\{appid}`); Portable (`./`, expanded to `./<saves_folder_name>` because gbe appends the appId); Steam userdata (`<Steam>\userdata\<Steam3AccountID>`, with `saves_folder_name` removed); Custom absolute path.
   - Steam3AccountID = SteamID64 - 76561197960265728. Valid SteamID64 range is 76561197960265728..76561202255233023 (SteamIdHelper.cs:9-31). Random ID generator: :25.
   - Custom paths are validated: must be absolute, not `%appdata%`, not portable (GoldbergSavePathHelper.cs:107-129).
   - Resolved saves path: :161-200.
4. **Per-game `configs.user.ini` is deleted** when name, steamid, language and country are all empty/default and there is no ticket, alt id or clan tag (:2112-2130). Per-game `configs.overlay.ini` equal to the defaults is deleted so it cannot mask global overlay settings (:1429-1465).
5. **Defaults for new identity.** `DefaultAccountName` "SmartGoldberg", `DefaultSteamId` 76561197960287930, language "english", ip_country "US", saves folder "GSE Saves" (ApplicationConstants.cs:206-221). The emulator's own default name is "gse orca".
6. **steam_appid.txt** is written to BOTH `steam_settings/` and beside the game exe (:550, :557). The `SteamAppId` env var is also set at launch (GameLaunchService.cs:1942).
7. **Per-game ticket and alt_steamid** are backed up in HKCU `Software\SmartGoldbergEmu\...` (RegistryService.cs:65-103) and shown when absent from the ini. User "profiles" are only a SteamID->name map in the registry (`SteamIdProfiles`).
8. **Beta branch from launch options** is written to `configs.app.ini` before launch and restored on exit (GameLaunchService.cs:371-388).
9. **ColdClient loader ini** (`{loaderstem}.ini`, which upstream prefers over `ColdClientLoader.ini`): `[SteamClient] Exe, ExeRunDir, ExeCommandLine, AppId, SteamClientDll, SteamClient64Dll`; `[Injection] ForceInjectSteamClient=1, ForceInjectGameOverlayRenderer, DllsToInjectFolder, IgnoreInjectionError=1, IgnoreLoaderArchDifference=0`; `[Persistence] Mode=0`; `[Debug] ResumeByDebugger=0` (ColdClientLoaderIniWriter.cs:12-58). SteamStub exes need the `steamclient_extra_x86/x64.dll` inject folder.
10. **Release sourcing.** Forks `Detanup01/gbe_fork` and `alex47exe/gse_fork`, repack `delabarra/GoldbergEmu-Forks-Repacked`. Assets `emu-win-release.7z` / `-vs26.7z` / `-vs22.7z`. A GitHub asset SHA-256 digest is REQUIRED or the download is refused (EmulatorUpdateService.cs:46-53, 188-233; GoldbergForkConstants.cs:9-33). In standard steam_api mode it deploys the EXPERIMENTAL build (`experimental/x32|x86` and `x64` steam_api + steamclient). We pull `/regular/`; the overlay keys need the experimental build.

## 2. Files/keys reference (what it writes)
| File | Keys / default | Notes |
|---|---|---|
| configs.user.ini `[user::general]` | account_name, account_steamid, ticket, alt_steamid, alt_steamid_count=5, language=english, ip_country=US, clan_tag | steamid invalid means emu generates one |
| configs.user.ini `[user::saves]` | local_save_path, saves_folder_name | global only |
| configs.main.ini `[main::general]` | new_app_ticket=1, gc_token=1, block_unknown_clients=0, steam_hardware_type=0, steam_hardware_default_config=0, is_under_proton=0, enable_account_avatar=0, enable_voice_chat=0, immediate_gameserver_stats=0, matchmaking_server_list_actual_type=0, matchmaking_server_details_via_source_query=0 | |
| `[main::stats]` | disable_leaderboards_create_unknown=0, allow_unknown_stats=0, stat_achievement_progress_functionality=1, save_only_higher_stat_achievement_progress=1, paginated_achievements_icons=10, record_playtime=0, pause_total_when_unfocused=0, pause_session_when_unfocused=0 | |
| `[main::connectivity]` | disable_lan_only, disable_networking, listen_port=47584, offline, disable_sharing_stats_with_gameserver, disable_source_query, share_leaderboards_over_network, disable_lobby_creation, download_steamhttp_requests (all 0 except port) | |
| `[main::misc]` | achievements_bypass, force_steamhttp_success, disable_steamoverlaygameid_env_var, enable_steam_preowned_ids, steam_game_stats_reports_dir="", free_weekend, use_32bit_inventory_item_ids | |
| configs.app.ini | `[app::general]` is_beta_branch=0, branch_name=public; `[app::dlcs]` unlock_all, `ID=name`; `[app::paths]` `ID=path` | managed sections: general, dlcs, paths; all others preserved verbatim (:2331-2380) |
| configs.overlay.ini | see 1a; colours are R/G/B/A floats 0..1 (`ElementActive_*` -1 = derive); `Pos*` in top_left/top_center/top_right/bot_left/bot_center/bot_right; `Stats_Pos_x/y` percent | |
| achievements.json | `{name, displayName, description, hidden(0/1), icon, icongray, icon_gray, unlock_percentage?}` | icons are steam_settings-relative `achievement_images/NAME.jpg` and `NAME_gray.jpg` (AchievementService.cs:122, 1205-1217); our plugin uses `images/` |
| Dummy achievements | `No_Key_To_Progress`, `They_Wont_Let_You_Shine` | when there is no key or schema (AchievementConstants.cs:9-16) |
| Runtime progress | `%AppData%\GSE Saves\{appId}\achievements.json` | flat `{NAME:{...}}` or wrapped `{achievements:{...}}` depending on build (AchievementService.cs:435-470) |
| steam_interfaces.txt | one version string per line | see pitfalls |
| games.ini (launcher only) | AppName, AppId, StartFolder, Path, Parameters, WorkingDirectory, CustomIcon, GameGuid, GoldbergLaunchMode | launch modes: 0 SteamClient, 1 StandardSteamApi, 2 SteamDllBesideExe, 3 NoEmulation, 4 ColdClient |

## 3. Ideas worth adopting
- Add the missing keys in 1a and fix defaults in 1b. Optionally add "Save location mode" (Default / Portable / Steam userdata / Custom) with the global-only rule and the `./<folder>` expansion.
- When changing `language`, also check or append it in `supported_languages.txt`.
- Offer "create if absent, never overwrite" for `installed_app_ids.txt`, `depots.txt`, `branches.json`, `leaderboards.txt`. An empty editor value should delete the file (their pattern).
- Preserve unknown sections on rewrite (it does this for app.ini). Keep comments (it re-copies the EXAMPLE comments).
- Regular vs Experimental release choice; require the SHA-256 digest when downloading.
- Hash allowlist of known Valve steam_api SHA-256 values (SteamApiHashes.cs:13) to tell original from emulator DLLs. `TryRestoreSteamApiFromCleanBackups` (SteamApiValidator.cs:221).
- Backup rule matches ours: an existing `.sge` backup is the original and is never overwritten (GameLaunchService.cs:872-884, 1206-1233). A real `steam_settings` folder is renamed aside, never deleted (:1104-1135).
- Language table with API codes: schinese, tchinese, koreana, latam, brazilian (SteamLanguageDisplayHelper.cs:14-44).

## 4. Pitfalls it works around
- steam_interfaces.txt must come from the ORIGINAL Valve steam_api matching the exe bitness (PE detect, then the other bitness as fallback), never the emulator's DLL or a union of DLLs. It reuses an existing `steam_interfaces.txt` or `.EXAMPLE.txt` beside the game first. Regexes mirror gbe's generate_interfaces (SteamInterfacesService.cs:20-59, 79-100, 320-350). Latin-1 decoding of the binary (:61).
- items.json: ids must be numeric (gbe `std::stoi` is uncaught) and attributes must be strings (ItemGenerator.cs:267-290). stats.json: `default` and `global` must be strings (StatsGenerator.cs:131).
- Obsolete `old_p2p_packet_sharing_mode` was written by old builds; neither fork reads it, so it is stripped (LegacyImportService.cs:1030). Legacy `steam_deck` is migrated to `steam_hardware_type=1`.
- Do not put the `steamclient_extra_*.dll` files in `load_dlls` (big FPS drop).
- Unreadable process start time (elevated game): cleanup assumes the same process. Launch-cleanup manifests are shape-validated so poisoned JSON cannot delete arbitrary paths (LaunchSessionCleanupTrustHelper.cs:8).
- Defender flags fork DLLs: it requests one elevated exclusion batch (WindowsDefenderExclusionHelper.cs).
- IniFileService is case-insensitive on keys and `;`/`#` count as comments. Bools are `1`/`0`; floats use the invariant culture (IniParseHelper.cs).
