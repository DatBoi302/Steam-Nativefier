# gbe_fork (Detanup01) - authoritative settings list

Source: `Docs/emulator_ref/GBE_Fork_Detanup01` (post_build/steam_settings.EXAMPLE/*, dll/settings_parser.cpp, settings_parser_ufs.cpp, dll/dll/settings.h, README.release.md, CHANGELOG.md).
Method: every key below was cross-checked between the example ini and the parser (`ini.Get*Value`, `name.compare("...")` loop for overlay appearance). Nothing was run.

Version note: CHANGELOG.md stops at 2024/7/7. Keys added later (hotkeys, screenshot, show_button_*, steam_hardware_*, pause_*_when_unfocused, use_32bit_inventory_item_ids, ticket/alt_steamid*, Font_Override_Achievement_*, Show_*, ...) are in the tree and examples but have NO changelog entry, so their version is not recoverable here. Versions below are only given where CHANGELOG states them.

"Default" = the parser/settings.h default (what the emu does when the key is absent). Our catalogue `def` is a "most-used value in 150 installs", which often differs; both are shown in section 2.

## 0. How the ini files are loaded (parser, settings_parser.cpp ~2015-2100)

- Four files, same names in three places: `steam_settings/configs.{app,main,overlay,user}.ini` (next to the dll), the local-save folder `<local_save_path>/settings/`, the global `%appdata%/GSE Saves/settings/` (Linux `$XDG_DATA_HOME/GSE Saves/settings`).
- Merge order, key by key: (1) `steam_settings` wins first; (2) the local-save folder `settings/` is merged with OVERWRITE=true (it replaces keys from steam_settings); (3) the global folder only fills keys still missing. Result: steam_settings > global for normal keys, but a `<local_save_path>/settings/*.ini` overrides both.
- `saves_folder_name` is read from the local steam_settings ini first (and then the local-save one) BEFORE the global load, so setting it only in the global ini does not work (CHANGELOG 2024/4).
- Parser: CSimpleIniA, `SetUnicode`, `SetSpaces(false)` (writes `key=value`, no spaces). Keys parsed once at start (`loaded` flag): every change needs a game restart. `overlay::appearance` entries with an EMPTY value are skipped (default stays).
- Bool values: 1/0 (CSimpleIni accepts true/false/yes/no/on/off too).
- Old format (`force_*.txt`, `disable_*.txt`, `offline.txt`, `account_name.txt`, `language.txt`, `user_steam_id.txt`, `listen_port.txt`, `local_save.txt`, `DLC.txt`, `overlay_appearance.txt`, `disable_overlay.txt` ...) is NOT read by this version. Only `tools/migrate_gse` references them (converts old -> ini). `steam_interfaces.txt` old-format is still read. (CHANGELOG: "[breaking] move most settings inside .ini files".)
- Env vars read by the emu: `SteamAppId`, `SteamGameId`, `SteamOverlayGameId` (appid; values 0/1 ignored; priority env SteamOverlayGameId > SteamGameId > SteamAppId > steam_settings/steam_appid.txt > cwd steam_appid.txt > exe-dir steam_appid.txt), `GseSavePath` (forces local save path, overrides ini), `GseAppPath` (overrides detected program path; was `SteamAppPath` before 2024/4 breaking change), `GseExeDir` (overrides exe dir), `SteamPath` / `InstallPath` (EmuSteamInstall for cloud-save dirs), `HOME`, `XDG_DATA_HOME` (Linux), `SteamAppUser`/`SteamUser`/`SteamClientLaunch`/`SteamEnv` (steamclient/ColdClientLoader path, not the settings parser). No command-line flags are parsed by the dll.

## 1. Per-file tables

### 1.1 configs.user.ini

| Section | Key | Type | Default | Meaning |
|---|---|---|---|---|
| user::general | account_name | string | `gse orca` (DEFAULT_NAME; the parser writes it to the GLOBAL ini when missing) | Player name |
| user::general | account_steamid | uint64 | random, generated once and saved in global settings | SteamID64; invalid is ignored and regenerated |
| user::general | ticket | base64 string | empty | Auth ticket (commented in the example); string_strip applied |
| user::general | alt_steamid | uint64 | 0 | Alternate SteamID used for encrypted savegames |
| user::general | alt_steamid_count | uint | 0 | After N calls the SteamID is swapped to alt_steamid. "IT WILL REPLACE AFTER THOSE CALLS" |
| user::general | language | string | `english` | Must exist in `supported_languages.txt` if that file exists, else it is replaced by the file's first language. Written to global ini when missing |
| user::general | ip_country | string (alpha-2) | `US` | Country reported on IP query |
| user::saves | local_save_path | path | empty | Absolute or relative to the dll/.so; stripped; when set, the global settings folder is ignored entirely (portable). Env `GseSavePath` overrides |
| user::saves | saves_folder_name | string | `GSE Saves` | Base folder name; only honoured from LOCAL ini, and only useful without local_save_path |

### 1.2 configs.main.ini

| Section | Key | Type | Default | Meaning |
|---|---|---|---|---|
| main::general | new_app_ticket | bool | 1 | Modern auth ticket (disable for very old games) |
| main::general | gc_token | bool | 1 | Embed Game Coordinator token in the new ticket |
| main::general | block_unknown_clients | bool | 0 | Gameserver only accepts legit Steam/known emu clients |
| main::general | steam_deck | bool | 0 | DEPRECATED: use steam_hardware_type |
| main::general | steam_hardware_type | int 0-3 | 0 | 0 none, 1 steam deck, 2 steam machine, 3 steam frame |
| main::general | steam_hardware_default_config | int 0-7 | 0 | 0 none; 1 low, 2 medium, 3 high, 4 max (user presets); 5 deck, 6 machine, 7 frame. Auto-derived from hardware_type when left 0 |
| main::general | is_under_proton | bool | 0 | Pretend to run on Proton |
| main::general | enable_account_avatar | bool | 0 | Avatar functionality (CHANGELOG 2024/4: replaced `disable_account_avatar`, now off by default) |
| main::general | enable_voice_chat | bool | 0 | Experimental voice chat; "USE AT YOUR OWN RISK" (perf drop, crashes) |
| main::general | immediate_gameserver_stats | bool | 0 | Sync stats/achievements to gameserver immediately; not recommended |
| main::general | matchmaking_server_list_actual_type | bool | 0 | 1 = honour requested server list type; 0 = always LAN; not recommended |
| main::general | matchmaking_server_details_via_source_query | bool | 0 | Real source query for server details; "currently breaks some games" |
| main::general | crash_printer_location | path | empty | Crash log file; made absolute via `to_absolute(line, program path)` (relative to dll/GseAppPath); debug-build oriented |
| main::stats | disable_leaderboards_create_unknown | bool | 0 | FindLeaderboard() no longer always succeeds; not recommended |
| main::stats | allow_unknown_stats | bool | 0 | 1 = allow stats not defined in stats.json (added 2024/7/7) |
| main::stats | stat_achievement_progress_functionality | bool | 1 | Report/save achievement progress when a tied stat changes |
| main::stats | save_only_higher_stat_achievement_progress | bool | 1 | Only persist progress when higher (added 2024/7/7) |
| main::stats | paginated_achievements_icons | int | 10 | Icons loaded per page (memory); size from overlay Icon_Size. Higher = more memory |
| main::stats | record_playtime | bool | 0 | Writes `playtime.txt` in the game's save folder, updated each minute |
| main::stats | pause_total_when_unfocused | bool | 0 | Total playtime pauses when window unfocused |
| main::stats | pause_session_when_unfocused | bool | 0 | Session playtime pauses when unfocused |
| main::connectivity | disable_lan_only | bool | 0 | 1 = do not hook OS networking, allow external requests. ONLY experimental Windows builds |
| main::connectivity | disable_networking | bool | 0 | Disable steam networking interfaces (lobbies, hosted servers break) |
| main::connectivity | listen_port | uint16 | 47584 (0/absent = default) | UDP/TCP port; all peers must match |
| main::connectivity | offline | bool | 0 | Pretend Steam offline mode (affects BLoggedOn) |
| main::connectivity | disable_sharing_stats_with_gameserver | bool | 0 | Also disables ISteamGameServerStats |
| main::connectivity | disable_source_query | bool | 0 | Do not send server details to browser (gameservers only) |
| main::connectivity | share_leaderboards_over_network | bool | 0 | Share leaderboard scores on the LAN; imperfect sync |
| main::connectivity | disable_lobby_creation | bool | 0 | Block lobby creation |
| main::connectivity | download_steamhttp_requests | bool | 0 | Download external HTTP requests into `steam_settings/http/`; needs disable_lan_only=1 and disable_networking=0; not for native web APIs |
| main::misc | achievements_bypass | bool | 0 | SetAchievement() always true (workaround) |
| main::misc | force_steamhttp_success | bool | 0 | SendHTTPRequest() always succeeds |
| main::misc | disable_steamoverlaygameid_env_var | bool | 0 | Do not write env SteamOverlayGameId (fixes Steam Input for non-steam shortcuts) |
| main::misc | enable_steam_preowned_ids | bool | 0 | Add many app IDs to owned DLC + installed list (Source games). Replaces deprecated `disable_steam_preowned_ids` (2024/4) |
| main::misc | steam_game_stats_reports_dir | path | empty | ISteamGameStats dumps here; made absolute; folders created by the emu |
| main::misc | free_weekend | bool | 0 | Extra free-weekend behaviour |
| main::misc | use_32bit_inventory_item_ids | bool | 0 | Old TF2 workaround: 32-bit item IDs |

### 1.3 configs.app.ini

| Section | Key | Type | Default | Meaning |
|---|---|---|---|---|
| app::general | is_beta_branch | bool | 0 | Report a beta branch |
| app::general | branch_name | string | `public` | Must exist in `branches.json`, else falls back to public. If `branches.json` missing, `public` is synthesised with build_id 10 |
| app::general | build_id | - | - | REMOVED/IGNORED (see 3.) |
| app::dlcs | unlock_all | bool | 1 (parser `true`; the example file sets 0) | 1 = report every DLC unlocked |
| app::dlcs | `<DLC appid>` | `ID=name` | none | One line per DLC; non-numeric keys throw and are skipped; default name "unknown DLC" |
| app::controller | steam_input | bool | 0 | Enable SteamInput; also auto-on when `steam_settings/controller/*.txt` exist |
| app::controller | type | enum | `XBOX360` | XBOX360, XBOXONE, PS3, PS4, PS5, SWITCH (uppercased) |
| app::paths | `<appid>` | `ID=path` | none | Path returned by GetAppInstallDir; relative to the dll; an EMPTY value is deliberate (some games want empty) |
| app::cloud_save::general | create_default_dir | bool | 0 | Create `[Steam Install]/userdata/{Steam3AccountID}/{AppID}/` at start |
| app::cloud_save::general | create_specific_dirs | bool | 0 | Create the dirs listed below at start |
| app::cloud_save::win | `dir1..N` | path template | none | Variables `{::WinMyDocuments::}`, `{::WinAppDataLocal::}`, `{::WinAppDataLocalLow::}`, `{::WinAppDataRoaming::}`, `{::WinSavedGames::}`, `{::EmuSteamInstall::}`, `{::Steam3AccountID::}`, `{::64BitSteamID::}`, `{::gameinstall::}` |
| app::cloud_save::linux | `dir1..N` | path template | none | `{::LinuxHome::}`, `{::LinuxXdgDataHome::}`, `{::SteamCloudDocuments::}`, plus the shared ones |

### 1.4 configs.overlay.ini

overlay::general (26 keys):

| Key | Type | Default | Meaning |
|---|---|---|---|
| enable_experimental_overlay | bool | 0 | Turn the experimental overlay on (may crash) |
| hook_delay_sec | int | 0 | Wait before renderer detection |
| renderer_detector_timeout_sec | int | 15 | Detection timeout |
| disable_achievement_notification | bool | 0 | |
| disable_friend_notification | bool | 0 | Invites and messages |
| disable_achievement_progress | bool | 1 | |
| disable_warning_any | bool | 0 | |
| disable_warning_bad_appid | bool | 0 | |
| disable_warning_local_save | bool | 0 | |
| upload_achievements_icons_to_gpu | bool | 1 | Turn off if icon upload keeps failing |
| fps_averaging_window | uint | 10 | Frames averaged for frametime |
| overlay_always_show_user_info / _fps / _frametime / _playtime | bool | 0 | 4 keys |
| enable_screenshot | bool | 1 | F12 screenshot feature |
| show_button_user_info, show_button_achievements, show_button_test_achievement, show_button_copy_id, show_button_screenshots, show_button_history, show_button_settings | bool | 1 | 7 keys, hide buttons |
| show_checkbox_fps, show_checkbox_frametime, show_checkbox_playtime | bool | 1 | 3 keys |

overlay::hotkeys (2): `key_combo` (default `shift + tab`; `+` separated: shift ctrl alt tab fn1..fn12 or key names; empty = default), `screenshot_combo` (default `f12`).

overlay::appearance (61 keys, all optional; empty value ignored). Defaults from settings.h:
- Fonts: `Font_Override` (path; relative -> `steam_settings/fonts`), `Font_Override_Achievement_Title`, `Font_Override_Achievement_Description` (path, empty), `Font_Size` 16.0, `Font_Size_FPS` / `Font_Size_Achievement_Title` / `Font_Size_Achievement_Description` 0.0 (<=0 = use Font_Size), `Font_Achievement_Title_Bold` 0, `Icon_Size` 64.0, `Font_Glyph_Extra_Spacing_x` 1.0, `Font_Glyph_Extra_Spacing_y` 0.0.
- Notification: `Notification_R/G/B/A` 0.12/0.14/0.21/1.0, `Notification_Rounding` 10.0, `Notification_Margin_x/y` 5.0, `Notification_Animation` 0.35 s (0 disables), `Notification_Duration_Progress` 6.0, `_Achievement` 7.0, `_Invitation` 8.0, `_Chat` 4.0, `_Screenshot` 1.0 (seconds), `Achievement_Notification_Delay` 0 (seconds between toasts), `Achievement_Unlock_Datetime_Format` and `Screenshot_Datetime_Format` (strftime, default `%Y/%m/%d - %H:%M:%S`, max 79 chars, longer falls back).
- Panels: `Show_Notification_History` 0, `Show_Achievement_List` 0, `Unlocked_Expanded` 1, `Locked_Expanded` 0, `Show_Playtime_In_User_Info` 0 (needs record_playtime=1).
- Colours (0.0-1.0 float, -1.0 = "unset" for ElementActive): `Background_R/G/B/A` 0.12/0.11/0.11/0.55, `Element_*` 0.30/0.32/0.40/1.0, `ElementHovered_*` 0.278/0.393/0.602/1.0, `ElementActive_*` -1/-1/-1/-1, `Stats_Background_*` 0/0/0/0.6, `Stats_Text_*` 0.8/0.7/0.0/1.0.
- Positions: `PosAchievement` `bot_right`, `PosInvitation` `top_right`, `PosChatMsg` `top_center` (values top_left, top_center, top_right, bot_left, bot_center, bot_right; unknown falls back to the default). `Stats_Pos_x/y` 0.0 (fraction 0..1 of the screen).

### 1.5 Other files in `steam_settings/` (parser reads these; examples in post_build/steam_settings.EXAMPLE)

| File | Format | Default/absence | Notes |
|---|---|---|---|
| steam_appid.txt | one uint (first 9 chars read) | see env priority in 0 | Look order: env, steam_settings, cwd, exe dir |
| supported_languages.txt | one API language code per line (lowercased) | absent = no restriction | Filters `language` in ini |
| depots.txt | depot IDs, one per line | none | |
| installed_app_ids.txt | app IDs, one per line | ABSENT = any app "installed" (assume_any_app_installed=true); present = only listed (empty file locks to none) | 4294967295 is always disallowed |
| purchased_keys.txt | `appid=KEY` per line, `#` comments | none | RequestAppProofOfPurchaseKey |
| subscribed_groups.txt | group SteamID64 per line | none | |
| subscribed_groups_clans.txt | `clanID<TAB>name<TAB>tag` | none | Also read from global folder |
| custom_broadcasts.txt | IP/domain per line (`ip[:port]`) | none | Read from BOTH global folder and steam_settings (merged) |
| auto_accept_invite.txt | friend SteamID64 per line | absent = no auto accept; present but EMPTY = accept ANY invite | |
| auto_send_invite.txt | friend SteamID64 per line | same semantics as above | Not in post_build examples; present in parser |
| leaderboards.txt | `NAME=sortMethod=displayType` (sort 0-2, display 0-3) | none; unknown leaderboards auto-created unless main::stats disable_leaderboards_create_unknown | |
| stats.json | list of `{name,type(int/float/avgrate),default,global}` | | Needed by allow_unknown_stats logic |
| achievements.json | list of `{name,displayName,description,hidden("0"/"1"),icon,icongray,[progress,max_val,min_val,operation,operand1,value]}` | | Icons are paths relative to steam_settings (`images/...`) |
| items.json / default_items.json | object keyed by item definition id / by slot (`{definition,quantity}`) | | Inventory |
| gc.json | `{gc_profile, gc_version}` | | Game coordinator (e.g. tf2) |
| branches.json | list of `{name,description,protected,build_id,time_updated}` | missing = synthetic `public` build 10; global folder copy used as a fallback | build_id now comes from here |
| mods.json | object keyed by workshop id: title, path, description, steam_id_owner, time_created/updated/added, tags, primary_filename/filesize, preview_filename/filesize, total_files_sizes, min/max_game_branch, metadata, workshop_item_url, upvotes, downvotes, score, num_children, preview_url | absent/invalid = mods folders auto-detected | mods under `mods/<id>/`, previews under `mod_images/<id>/` |
| controller/<ACTION_SET>.txt | `ACTION=BUTTON[,BUTTON]=source_mode` | | glyph PNGs in `controller/glyphs/` |
| steam_interfaces.txt | interface version names, one per line | | Old format read from steam_settings and program path |
| http/<host>/<path> | raw response bodies | | Used by SteamHTTP |
| fonts/, sounds/ | `overlay_achievement_notification.wav`, `overlay_friend_notification.wav` | | Sounds also from global `settings/sounds` |
| account_avatar.{png,jpg} / account_avatar_default.{png,jpg} | image | | Also in global settings (README also says jpeg; code lists png/jpg) |
| load_dlls/ | extra DLLs loaded with LoadLibraryW | | Experimental builds only |

Runtime data in the saves folder (not configuration): `playtime.txt`, `favorites.txt`, `serverbrowser*.txt`, stats/achievement saves. Crash trigger file: `EMU_MISSING_INTERFACE.txt` is written beside the library.

## 2. GAP LIST - present upstream, ABSENT from `emulatorCatalog.ts` (gbe, ini only)

Format: file / section / key / upstream default (our catalogue shows only 4 ini files; none of the 1.5 files).

configs.user.ini
- user::general / ticket / empty
- user::general / alt_steamid / 0
- user::general / alt_steamid_count / 0

configs.main.ini
- main::general / steam_hardware_type / 0
- main::general / steam_hardware_default_config / 0
- main::general / is_under_proton / 0
- main::stats / pause_total_when_unfocused / 0
- main::stats / pause_session_when_unfocused / 0
- main::misc / use_32bit_inventory_item_ids / 0

configs.app.ini (whole sections missing)
- app::controller / steam_input / 0
- app::controller / type / XBOX360
- app::dlcs / `<appid>` / (dynamic list, ID=name)
- app::paths / `<appid>` / (dynamic list)
- app::cloud_save::win / dir1..N, app::cloud_save::linux / dir1..N (dynamic)

configs.overlay.ini (27 keys)
- overlay::general / enable_screenshot / 1
- overlay::general / show_button_user_info, show_button_achievements, show_button_test_achievement, show_button_copy_id, show_button_screenshots, show_button_history, show_button_settings / 1
- overlay::general / show_checkbox_fps, show_checkbox_frametime, show_checkbox_playtime / 1
- overlay::hotkeys (section absent) / key_combo / `shift + tab`; screenshot_combo / `f12`
- overlay::appearance / Font_Override_Achievement_Title, Font_Override_Achievement_Description / empty
- overlay::appearance / Font_Size_FPS, Font_Size_Achievement_Title, Font_Size_Achievement_Description / 0.0
- overlay::appearance / Font_Achievement_Title_Bold / 0
- overlay::appearance / Notification_Duration_Screenshot / 1.0
- overlay::appearance / Achievement_Notification_Delay / 0
- overlay::appearance / Screenshot_Datetime_Format / `%Y/%m/%d - %H:%M:%S`
- overlay::appearance / Show_Notification_History 0, Show_Achievement_List 0, Unlocked_Expanded 1, Locked_Expanded 0, Show_Playtime_In_User_Info 0

Files (not in catalogue, all read by this version): steam_appid.txt (we handle it elsewhere), supported_languages.txt, depots.txt, installed_app_ids.txt, purchased_keys.txt, subscribed_groups.txt, subscribed_groups_clans.txt, custom_broadcasts.txt, auto_accept_invite.txt, auto_send_invite.txt, leaderboards.txt, achievements.json, stats.json (our Lua already touches stats.json), items.json, default_items.json, gc.json, branches.json, mods.json, controller/*.txt, steam_interfaces.txt, http/, fonts/, sounds/, mods/, mod_images/, account_avatar_default.

Total: 38 fixed keys + 4 dynamic sections + ~20 files.

## 3. Keys in ours that upstream no longer reads / has moved

| Ours | Status upstream |
|---|---|
| configs.app.ini `app::general / build_id` | DEPRECATED (CHANGELOG 2024/7/7): not read by the parser anymore. Build id now = `build_id` of the selected `branch_name` in `branches.json` (default 10). Editing it does nothing |
| configs.main.ini `main::general / disable_leaderboards_create_unknown` | Wrong section: parser reads it only from `main::stats`. The duplicate in main::general is ignored |
| configs.main.ini `main::stats / lazy_load_achievements_icons` | Not present anywhere in this source tree (parser, settings.h, examples, changelog). Superseded by `paginated_achievements_icons`. Ignored |
| `main::general / steam_deck` | Still read but DEPRECATED, use `steam_hardware_type` |
| `main::general / enable_account_avatar` def "1" | upstream default is 0 (our value is just the library majority). The older `disable_account_avatar` was removed 2024/4 |
| `app::dlcs / unlock_all` def "0" | upstream default is 1 when the key is absent |
| Overlay defaults in ours that differ from upstream | `disable_warning_local_save` ours 1 vs 0; `upload_achievements_icons_to_gpu` ours 0 vs 1; `PosAchievement` ours top_right vs bot_right; `PosInvitation` ours bot_right vs top_right; `Font_Size` ours 16.0 (same); `hook_delay_sec` same. Treat `def` as "typical", not "emu default" |
| Lua `ALLOWED` list: `force_account_name.txt`, `force_language.txt`, `force_steamid.txt`, `force_listen_port.txt`, `offline.txt`, `disable_networking.txt`, `disable_overlay.txt`, `account_name.txt`, `language.txt`, `user_steam_id.txt` | Legacy Goldberg format; this gbe_fork version does not read them (only migrate_gse mentions them). Fine for older packs, but for gbe_fork they have no effect (and the health check "force_account_name.txt and configs.user.ini name different players" is moot for gbe) |
| `main::connectivity / disable_lan_only` | Valid, but only effective in experimental builds on Windows |

## 4. Special handling for a profile/editor

- Restart required: everything (ini parsed once at emu init). Overlay keys, too.
- Paths (type "path"): `local_save_path` (absolute or relative to the DLL folder, trimmed; empty = off), `crash_printer_location`, `steam_game_stats_reports_dir` (relative to program path = dll folder or GseAppPath), `Font_Override*` (relative = `steam_settings/fonts/`), `app::paths` values (relative to dll; empty value is intentional), `app::cloud_save` templates (`{::Var::}` placeholders, never validate as plain paths).
- Never write `local_save_path` from a profile blindly: it makes the emu ignore the whole global settings folder (including global configs.*.ini, avatar, sounds). A `<local_save_path>/settings/configs.*.ini` also OVERRIDES steam_settings.
- Profile precedence: because steam_settings wins over global (and the local-save settings folder wins over both), a profile that edits only the global ini will be silently overridden by any key present in the game's steam_settings ini. Writing a key into steam_settings is the only reliable per-game edit. "Always replace" locks should target the steam_settings copy.
- `saves_folder_name` only works from the local ini (not the global one).
- `account_name` / `language`: the emu itself writes them into the global `configs.user.ini` if missing - a profile must not assume the global file is untouched.
- `language`: must be a value from supported_languages.txt when that file exists, else it is replaced silently by the first entry. Validate against the 'API language code' list.
- `account_steamid`: invalid values are discarded and regenerated, so validate 17-digit SteamID64 (76561197960265728 base).
- `unlock_all` + DLC list: both live in the same section; DLC entries are numeric keys, so the editor must treat unknown keys in `app::dlcs` / `app::paths` as data rows, never as settings (and must not lowercase/rewrite them).
- Colours: float 0..1 (ElementActive_* use -1 = unset; don't clamp to 0). Durations are seconds as float (stored ms internally). Datetime format max 79 chars. `key_combo` is `a + b` text.
- Risky / expert flags: enable_voice_chat (explicitly "use at your own risk"), block_unknown_clients, achievements_bypass, immediate_gameserver_stats, matchmaking_server_list_actual_type, matchmaking_server_details_via_source_query, disable_lan_only (experimental, exposes real network), download_steamhttp_requests (needs disable_lan_only=1), listen_port (must match other players, 0 = default), new_app_ticket/gc_token (only turn off for very old games), enable_experimental_overlay (may crash), steam_hardware_default_config, alt_steamid(+count) (swaps identity after N calls: can corrupt/lose saves), ticket.
- Dependencies: `Show_Playtime_In_User_Info` needs `record_playtime=1`; `download_steamhttp_requests` needs `disable_lan_only=1` and `disable_networking=0`; `steam_hardware_default_config` auto-derives from `steam_hardware_type` only while left at 0; `steam_input` is auto-enabled by controller/*.txt; `Font_Size_*` 0 = inherit Font_Size.
- Presence semantics for files: `installed_app_ids.txt` (missing vs empty vs listed), `auto_accept_invite.txt` / `auto_send_invite.txt` (empty file = accept/send to ANY), `branches.json` (missing = synthetic public/10). The editor should not create empty versions of these casually; creating an empty `installed_app_ids.txt` locks every app to "not installed"; creating an empty `auto_accept_invite.txt` enables accept-all.
- Case: appearance keys are compared case-sensitively in the `name.compare` chain (write them exactly as `Notification_R`, `PosChatMsg`...); the ini library itself (CSimpleIniA default) is case-insensitive for lookups, but do not rely on it for the appearance chain.
- Writing: use `key=value` without spaces (parser itself uses SetSpaces(false)); UTF-8/BOM tolerated for txt files (consume_bom), ini loaded as binary Unicode.
- Do not touch the example-only commented keys unless intended: `ticket`, `alt_steamid`, `alt_steamid_count` are commented out in the example for a reason.
