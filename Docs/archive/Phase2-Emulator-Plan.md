# Phase 2 — Achievement Emulator module: plan (draft for review)

Nothing here is built yet. Read-only scan of your library on 2026-10-13: 373 of 589 non-Steam shortcuts have a folder on disk, **142 of them carry an emulator / achievement signature**.

## 1. What your library actually contains

| Family | Games | Settings live in |
|---|---|---|
| **gbe_fork / Goldberg** | 118 | `steam_settings/` next to the dll: `configs.user.ini`, `configs.main.ini`, `configs.app.ini`, `configs.overlay.ini` (60 games) + loose files (older Goldberg: `force_account_name.txt`, `force_language.txt`, `force_steamid.txt`, `offline.txt`, `disable_overlay.txt`, …) |
| **CODEX / RUNE** | 19 | one file, `steam_emu.ini` (`[Settings]` + `[DLC]` + `[Interfaces]`) |
| **ALI213 / 3DM style** | 5 | one file, `SteamConfig.ini` |
| **SKIDROW / others** | 15 | `steam_api.ini`, `cream_api.ini`, `RLD.ini`, `valve.ini`, `.cdx` files |
| **OnlineFix** | 2 | `OnlineFix.ini` |
| **EMPRESS** | 1 | `cream_api.ini` style |

Where `steam_settings` sits relative to the game root: next to the dll in **46 `x86_64`**, 45 in the root, 5 `x86`, a few in `Win64` / `Plugins` / `_GSE`. So the search has to follow the dll, not the root.
Names already in use across your games: `MRGoldberg` ×34, `DatBoi302` ×13 (gbe + RUNE), `Goldberg` ×6, `RUNE` ×9, `Player` ×5, `codex`, `VALVE`, `IGGGAMES`, `SKIDROW`, `Made_in_China`, `REXAGAMES`. Steam IDs: 52 of 60 use the stock `76561197960287930`. Language is `english` everywhere except one OnlineFix (`russian`).

## 2. Every setting, per emulator

### 2a. gbe_fork (the main one) — what the files in your games contain

**`configs.user.ini`** (who you are)
| Key | Meaning |
|---|---|
| `[user::general] account_name` | in-game name |
| `account_steamid` | SteamID64 shown to the game |
| `language` | game language |
| `ip_country` | country code the game sees |
| `[user::saves] saves_folder_name` | folder under `%AppData%` for saves/achievements (`GSE Saves`) |
| `local_save_path` | keep saves next to the game instead |

**`configs.main.ini`**
| Section | Keys |
|---|---|
| `[main::general]` | `new_app_ticket`, `gc_token`, `block_unknown_clients`, `steam_deck`, `enable_account_avatar`, `enable_voice_chat`, `immediate_gameserver_stats`, `matchmaking_server_list_actual_type`, `matchmaking_server_details_via_source_query`, `crash_printer_location` (older files also carry `account_name`, `account_steamid`, `language` here) |
| `[main::connectivity]` | `disable_networking`, `offline`, `listen_port`, `disable_lan_only`, `disable_source_query`, `share_leaderboards_over_network`, `disable_lobby_creation`, `download_steamhttp_requests`, `disable_sharing_stats_with_gameserver` |
| `[main::misc]` | `achievements_bypass`, `steam_game_stats_reports_dir`, `enable_steam_preowned_ids`, `free_weekend`, `disable_steamoverlaygameid_env_var`, `force_steamhttp_success` |
| `[main::stats]` | `allow_unknown_stats`, `disable_leaderboards_create_unknown`, `stat_achievement_progress_functionality`, `save_only_higher_stat_achievement_progress`, `paginated_achievements_icons`, `lazy_load_achievements_icons`, `record_playtime` |

**`configs.app.ini`** (the game): `[app::general] build_id, branch_name, is_beta_branch, steam_id_remote_storage` · `[app::dlcs] unlock_all` + one `<appid> = <name>` per DLC · `[app::paths] <appid> = <folder>` (DLC roots) · `[app::cloud_save::general|win|linux]` (extra save folders).

**`configs.overlay.ini`**
| Section | Keys |
|---|---|
| `[overlay::general]` | `enable_experimental_overlay`, `hook_delay_sec`, `renderer_detector_timeout_sec`, `disable_achievement_notification`, `disable_achievement_progress`, `disable_friend_notification`, `disable_warning_any`, `disable_warning_bad_appid`, `disable_warning_local_save`, `upload_achievements_icons_to_gpu`, `fps_averaging_window`, `overlay_always_show_fps / frametime / playtime / user_info` |
| `[overlay::appearance]` | `Font_Override`, `Font_Size`, `Font_Glyph_Extra_Spacing_x/y`, `Icon_Size`, colours (`Background_RGBA`, `Element_RGBA`, `ElementHovered_RGBA`, `ElementActive_RGBA`, `Notification_RGBA`, `Stats_Background_RGBA`, `Stats_Text_RGBA`), `Notification_Rounding / Animation / Margin_x / Margin_y`, durations (`…_Duration_Achievement / Progress / Chat / Invitation`), positions (`PosAchievement / PosInvitation / PosChatMsg`), `Achievement_Unlock_Datetime_Format`, `Stats_Pos_x / y` |

**Loose files in `steam_settings/`**: `steam_appid.txt` (game root too), `steam_interfaces.txt`, `achievements.json`, `stats.json` / `stats.txt`, `DLC.txt`, `depots.txt`, `branches.json`, `supported_languages.txt`, `build_id.txt`, `achievement_images/`, `images/`, `fonts/`, `sounds/`, `controller/`, `mods/`, `load_dlls/`, `account_avatar.jpg`, and the older one-value override files (`force_account_name.txt`, `force_language.txt`, `force_steamid.txt`, `force_listen_port.txt`, `offline.txt`, `disable_networking.txt`, `disable_overlay.txt`).

### 2b. The other families (all keys seen in your games)

| File | Keys |
|---|---|
| **`steam_emu.ini`** (CODEX / RUNE) | `[Settings] UserName, Language, Offline, Overlays, LobbyEnabled, BlockConnection, LegacyCallbacks, SelfProtect, AppId` · `[DLC]` list + `DLCUnlockall` · `[Interfaces]` (version strings) · `[CloudSaveFolders]` · `[Crack]` (do not touch) |
| **`SteamConfig.ini`** (ALI213 / 3DM) | `[Settings] PlayerName, Language, AppID, API, SaveType, UnLockListedDLCOnly` · `[DLC]` |
| **`steam_api.ini`** (SKIDROW) | `[GameSettings] UserName, AccountId, Language, Offline, AppId, AppName, AppBuildId, AutoDLC, ControllerType, EnableController, GameRootDir, UserDataFolder` |
| **`OnlineFix.ini`** | `[Main] Language, FakeAppId, RealAppId, BuildId, UnlockAllDLC, PurchaseUnixTime, InstallDir` · `[Interfaces]` (per-interface on/off) · `[Misc]` · `[Hashes]`, `[Depots]` (do not touch). **No username field.** |
| **`cream_api.ini`** | DLC list only. **No username / language.** |

## 3. The equaliser: one profile, many layouts

| Profile setting | gbe_fork | steam_emu.ini | SteamConfig.ini | steam_api.ini | OnlineFix.ini |
|---|---|---|---|---|---|
| **Username** | `user.ini account_name` (+ `force_account_name.txt` if present, + old `main.ini`) | `[Settings] UserName` | `[Settings] PlayerName` | `[GameSettings] UserName` | — |
| **SteamID** | `user.ini account_steamid` (+ `force_steamid.txt`) | — | — | `AccountId` | — |
| **Language** | `user.ini language` (+ `force_language.txt`) | `[Settings] Language` | `[Settings] Language` | `[GameSettings] Language` | `[Main] Language` |
| **Overlay** | `overlay.ini enable_experimental_overlay` (+ `disable_overlay.txt`) | `[Settings] Overlays` | — | — | — |
| **Offline** | `main.ini offline` (+ `offline.txt`) | `Offline` | — | `Offline` | — |
| **Achievement popups** | `overlay.ini disable_achievement_notification`, position, duration | — | — | — | — |

Cells with `—` are simply skipped and shown as "not supported by this emulator" in the UI (no guessing).

## 4. How I would build it

**Adapter per family.** Each adapter declares: how to detect it (signature files), where its files are (follow the `steam_api(64).dll`), and for each profile setting a `read` / `write` against the file. One INI editor that edits **line by line** (keeps comments, ordering, line endings, BOM/UTF-16) instead of rewriting files.

**Safety, always:** first write makes `<file>.gpe-bak` once; every change is a diff preview (dry-run) before writing; one-click Undo per game; never write while Steam says the game is running; all my tests run on copies in a temp folder, never your game folders.

**UI**
- *Global:* Settings → **Emulators**: profile (username, SteamID, language, overlay, popups) + mode **Off / Ask / Auto** (auto-apply when a game is linked or opened) + "Use my Steam name / avatar" shortcuts.
- *Per game:* Page Settings → **Emulator** section: detected emulator, current values vs profile (mismatches highlighted), Apply / Undo / "ignore this game", plus the full settings list as an editable "Advanced" drawer.
- *Library:* **Emulator Overview** table of all games (emulator, name, language, overlay, mismatch flag) with filters and **Fix all** (with a combined diff preview). Your library: 142 games on day one.

**One-click installer (gbe_fork only)**
1. Pick the game (its Steam match gives the AppID) → find `steam_api(64).dll` and its bitness.
2. Download the upstream release on request into the plugin cache (never shipped, LGPL-3.0; source link shown); extract it.
3. Confirm dialog showing exactly what changes → back up the original dll as `.gpe-orig` → place the matching emulator dll → write `steam_appid.txt` and a `steam_settings/` generated from your profile: the four ini files, `achievements.json` + `achievement_images/` (from the public Steam schema we already read, so no account or API key is needed), `DLC.txt` (names from the store), `steam_interfaces.txt` (read from the original dll).
4. Verify (files present, dll hash), **Uninstall** restores the original dll and removes only what we added. Update check against the upstream release.
Scope, as agreed in the roadmap: swaps the Steam API dll for DRM-free / owned copies; no DRM-removal tooling, and DLC-unlock style settings are listed but never automated.

**Extra ideas (all optional)**
- **No double toasts:** when our Steam-style achievement toast is on, set `disable_achievement_notification = 1` for that game so only one pops up (closes the loop with the Notify feature).
- **Doctor:** flags a `steam_appid.txt` that differs from the matched AppID, `steam_settings` not beside the dll, missing interfaces file, wrong-bitness dll, broken ini.
- **Popup look:** position / duration presets that match the plugin accent; icons uploaded for the overlay.
- **Avatar:** write your real Steam avatar to `account_avatar.jpg`.
- **Save-folder unifier:** point all games at one `saves_folder_name` so the achievement reader always finds them.

## 5. Order of work

0. **Spike (30 min, decides the rest):** from the Lua backend verify (a) `http.download` of a GitHub release asset, (b) extraction of a `.7z` (Windows 10's own `tar.exe` reads 7z; else a one-off 7zr.exe download), (c) running a process, (d) atomic write + backup of a file.
1. Read-only: adapters + detection + **Emulator Overview** (zero risk, shows the real picture).
2. Equaliser: profile, diff preview, backups, undo, per-game + auto modes.
3. Installer (gbe_fork) with uninstall.
4. Polish, Doctor, the extras above.

## 6. Questions for you
1. **Profile defaults:** your name `DatBoi302`? SteamID — stock `…287930` (what 52 games use) or your real one (friends list / avatar work, but it is your real ID in the game)?
2. **Auto mode default:** Ask (safe) or Auto when a game is linked?
3. **Language policy:** one language for everything, or "match Steam's language"?
4. Should the equaliser also touch the older loose files (`force_*.txt`) when they exist, or only the `.ini` files? (I would update both so they never disagree.)
5. Installer build: stable release or the experimental build (has the overlay, bigger)?
