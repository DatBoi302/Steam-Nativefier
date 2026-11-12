# SmartGoldbergEmu (delabarra fork) - features, workflow, UX study

Source folder (read only, untrusted data): `Docs/emulator_ref/SmartGoldbergEmu_delabarra`. All file refs below are relative to it.
App: C# WinForms, .NET Framework 4.8, x64 Windows. A **launcher/library manager** for gbe_fork / gse_fork. Nothing was built or run.

## 0. The one architectural difference that matters

| | SmartGoldbergEmu | Our plugin (per `backend/emulators.lua`, `frontend/emulators.ts`) |
|---|---|---|
| Model | Launcher. The game folder stays **clean**. At every launch it deploys DLLs, swaps registry values, starts the game, then restores everything when the game exits. | Permanent in-place install: replace `steam_api(64).dll`, write `steam_settings`, keep `.gpe-bak` backups, Undo. |
| Where config lives | `games/{appId}/steam_settings/` inside the launcher folder (`Constants/PathConstants.cs`); only `steam_appid.txt` is written beside the exe (`Services/EmulatorConfigService.cs:557`). | Inside the game folder. |
| Consequence | Needs a crash-safe restore system (see 2.11). Nothing to "undo" for the user. | Needs backup + Undo (we have it). |

Not a thing to copy wholesale (we cannot own the launch). But the **safety ideas** (sidecar originals, hash-verified "clean" DLLs, never overwrite an existing original) transfer directly.

---

## 1. Feature inventory

### 1.1 Screens / views
| Screen | File | What it does |
|---|---|---|
| Main window (library) | `Forms/MainForm.cs`, `MainForm.Designer.cs`, `Services/GameDisplayService.cs` | 5 view modes: Store Banner, Library Cover, Logos, Icons, Details (column order/width persisted, `MainForm.DetailsColumns.partial.cs`). Sort by Name or App ID asc/desc/none. Multi-select. Light/Dark/System theme (`Services/ThemeService.cs`). A status strip (`Services/TaskReportService.cs`) shows progress and terminal messages. |
| Game row context menu | `MainForm.Designer.cs` (miCtxRow*) | Run, **Run without emulator**, Steam Links (Store / Community / Workshop), SteamDB (App page / Depots / Config via `miCtxRowSteamDb`), Dependencies, Launch options, Game Data (Update game data and artwork, Update achievements data and icons, Update items data), Game Folders and Files (open game folder, steam_settings, art folder, create steam_appid.txt, open items.json, open Valve Data File, open extra DLLs folder), Copy GUID, Create shortcut, Remove, Properties. |
| Add / Edit game dialog | `Forms/GameSettingsForm.cs` (4.7k lines) | Tabs: Game and launch, Game Info, DLC and content, Account overrides, Tickets and alt IDs, Achievements and stats, Multiplayer and network, Inventory, Mods, Advanced, Overlay and integration. Same form for add and edit. |
| Add-game search | `Forms/GameSearchForm.cs`, `Services/SteamGameSearchService.cs` | Name search, App ID entry; results ranked, non-games filtered. |
| Launch options picker | `Forms/LaunchOptionsForm.cs`, `Services/LaunchOptionService.cs` | Lists the game's own Steam launch configs (from PICS), plus user-saved ones; "Show extra" checkbox; Enter is ignored for the first moments so a stray key never launches. |
| Global Settings | `Forms/SettingsForm.cs` (+`EmulatorTab.partial.cs`) | User Account (API key, Steam ID, name, avatar, country, language), Save Management, Overlay (appearance, fonts, notifications, sounds, achievements, metrics, glyphs), Emulator (workarounds, stats, Steam Deck, voice chat, auth). |
| Fork picker | `Forms/ForkSelectForm.cs` | Choose Detanup01/gbe_fork or alex47exe/gse_fork. |
| Changelog | `Forms/ChangelogForm.cs`, `Helpers/MarkdownToRichTextHelper.cs` | Release notes of the emulator and the launcher, rendered from Markdown, shown before an update is installed. |
| Progress / task dialog | `Forms/ProgressForm.cs`, `Forms/AppTaskDialogForm.cs` | Banded progress (download / extract / install), a themed task dialog with a verification checkbox. |

### 1.2 Library and game detection (smart parts)
- **App ID from the game folder**: recursive search for `steam_appid.txt` below the exe directory (`Services/GameSetupService.cs:74`). Otherwise name/ID search dialog.
- **Install-dir awareness**: `Helpers/GameFolderPathHelper.cs:321` splits a chosen exe path at the Steam `installdir` segment, preferring `steamapps\common\<installdir>`; the stored `Path` is relative to `StartFolder` (same shape as Steam's manifest). Strict "within base" check so `...\Game` does not match `...\Game_DLC\x.exe` (line 393).
- **Duplicate detection** by executable path first, then AppId + path (`Services/GameDataService.cs:428`, `Helpers/DuplicateGameDialogHelper.cs`): dialog says which of the two matched.
- **Steam library discovery**: reads `libraryfolders.vdf` and `appmanifest_<id>.acf` to find the local install (`EmulatorConfigService.cs:930-1114`, `Constants/SteamAppManifestAcfKeys.cs`); only trusts the registry Steam path if `steam.exe` is still there (`Helpers/SteamInstallationPathHelper.cs:234`).
- **Default launch mode on add**: no `steam_api*.dll` anywhere in the tree -> pick `Steam.dll beside exe` (old GoldSrc-style games) (`GameSetupService.cs:283`).
- **Library file safety**: `games.ini` written to a temp file then renamed (atomic); a read failure aborts every read-modify-write so a partial list is never saved over it (`GameDataService.cs:47, 202`). Each game has a GUID; GUIDs and "AppId + path" are checked for uniqueness. `games/{appId}` is shared by entries with the same App ID.
- **Remove dialog**: lists up to N games, checkbox "Remove emulator settings" (default off) so the library entry can go while the per-game config stays (`Helpers/RemoveGamesDialogHelper.cs`).
- **Pending draft rows**: an add shows in the list as an in-memory draft with a spinner tile while metadata/art download, and is committed to `games.ini` only on Save (`Services/PendingAddGameListService.cs`).
- **Legacy import** of the 2.x XML `SmartGoldbergEmu.cfg` (even with INI appended after `</SavedConf>`), folder-name migrations, one-off cleanups (`Services/LegacyImportService.cs`).

### 1.3 Launch modes (five)
`Models/GoldbergLaunchMode.cs`; deploy code in `Services/GameLaunchService.cs:244-360`.
1. **SteamClient** (default): points the Steam registry `ActiveProcess` DLL values at the Goldberg `steamclient(64).dll`; game folder untouched. `Helpers/SteamActiveProcessRegistryHelper.cs` writes both WOW64 registry views.
2. **StandardSteamApi**: copies the Goldberg `steam_api(64).dll` over **every same-bitness copy** in the game tree (launcher and nested binaries), regenerates `steam_interfaces.txt`, plus experimental steamclient + ActiveProcess.
3. **SteamDllBesideExe**: `Steam.dll` beside the exe (Source/GoldSrc era), no registry.
4. **ColdClient**: ColdClientLoader (downloaded from the repack repo, see 1.9) writes an ini with both 32 and 64-bit client DLL paths; game exe untouched (memory-patches SteamStub); `load_dlls` and `extra_dlls` injection.
5. **NoEmulation**: "Run without emulator".
Also: `Source mod` registry session override (`Helpers/SteamSourceModRegistryHelper.cs`); a custom beta branch is applied for the session and restored on exit (`GameLaunchService.cs:383`).

### 1.4 Per-game "steam_settings" generation (all `_IfAbsent` style)
Files it writes (`Constants/PathConstants.cs:125-157`): `steam_appid.txt`, `configs.main.ini`, `configs.app.ini` ([app::dlcs], [app::paths]), `configs.user.ini`, `configs.overlay.ini` (only when needed, see 3), `achievements.json`, `stats.json`, `items.json`, `default_items.json`, `items_note.txt`, `depots.txt`, `branches.json`, `leaderboards.txt`, `installed_app_ids.txt`, `supported_languages.txt`, `steam_interfaces.txt`, `custom_broadcasts.txt`, `subscribed_groups.txt`, `subscribed_groups_clans.txt`, `auto_accept_invite.txt`, `mods/`, `http/`, `load_dlls/`, `sounds/`, images.
- Rule: **never overwrite a file the user may have edited**: `WriteBranchesJsonIfAbsent`, `WriteDepotsIfAbsent`, `WriteLeaderboardsIfAbsent` (`EmulatorConfigService.cs:721, 880, 1214`).
- `depots.txt` and the `installed_app_ids.txt` family are filled from the **local appmanifest ACF** (`InstalledDepots`, `MountedAppIDs`, `RelatedAppIDs`, `MountedApps`) merged with PICS package data (`EmulatorConfigService.cs:635-720, 1068-1100`).
- `branches.json` from PICS branch list incl. `build_id`, `time_updated`, `protected`, `is_selected` (the selected branch is read back from `configs.app.ini`).

### 1.5 DLC discovery
Flow: PICS/steamcmd app info -> `extended.listofdlc` (comma list) -> `AppDataKit/DlcResolver.cs`: for each ID, parallel (default 16 at once) **Store `appdetails` first, then `api.steamcmd.net`, then SteamKit PICS** as last resort (`Services/AppDataKitBridgeService.cs:584`). Entries sorted by ID; unresolved IDs reported (status Ok / Partial / Error). `DlcService.cs` builds/parses the `id=Name` text box. Rules: persist only DLC with a real name (never a placeholder like "DLC 123"); merge, never drop existing entries (`EmulatorConfigService.cs:1294-1310, 2025`). UI: "Find DLCs" button, "Unlock All DLC" switch (disables the list box), and the DLC list is editable text.

### 1.6 Achievements, stats, items, leaderboards (web APIs)
| Data | Primary source | Fallback (no key / failure) | Notes |
|---|---|---|---|
| Achievement schema | `ISteamUserStats/GetSchemaForGame/v2?l=<lang>&key&appid` (`AppDataKit/SteamWebApiClient.cs`) | **Nemirtingas games-infos-datas** `steam/{appId}/achievements_db.json`: host `emulator.servegame.com/games-infos-data/steam/...`, then `raw.githubusercontent.com/Nemirtingas/games-infos-datas/main/steam/...` (`Helpers/GamesInfosDatasHelper.cs`, `Constants/ApplicationConstants.cs`) | If nothing usable: **dummy/placeholder achievements** so the overlay and unlock plumbing still work (`AchievementService.cs:870`). |
| Global unlock % | `ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2` (keyless, best effort, null on failure) | - | Shown in preview. |
| Stats | same `GetSchemaForGame` | `stats_db.json` from games-infos | Converted to `stats.json`; values written as strings because gbe_fork reads them with `value(key, std::string)` which throws on JSON numbers (`Generators/StatsGenerator.cs:131`). |
| Items | `IGameInventory/GetItemDefArchive/v0001` and `IInventoryService/GetItemDefMeta/v1` | `inventory_db.json` from games-infos | `items.json` + `default_items.json` + `items_note.txt` (`Generators/ItemGenerator.cs`); non-numeric IDs dropped (gbe_fork does `stoi` unguarded), attribute values forced to strings (line 267, 276). |
| Leaderboards | PICS stats extraction | `steamcommunity.com/stats/{id}/leaderboards/?xml=1` in background (`Services/SteamWebApiService.cs`, `EmulatorConfigService.cs:1228`) | |
| Icons | `cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/...` and `community_assets` | `SteamStaticCdnPreferenceService` probes mirrors (cloudflare / fastly / akamai) in the background and remembers the best; HEAD-probes candidates (`GameAssetParser.cs`) | One placeholder JPEG used for both locked/unlocked when the real icon fails; failed placeholders are retried later (`AchievementService.cs:1173, 1356`). |
| Workshop mod titles | `IPublishedFileService/GetDetails/v1` (needs key) | none | Mods tab lists `steam_settings/mods/<workshopId>/files`. |
| App search | `store.steampowered.com/search/results/?term=&category1=998&os=win&l=` + `sgel-app-index.vercel.app/api/games?search=` (own index), types resolved via steamcmd / store / PICS | - | Keep only titles where **every query word appears** (drops Valve's "related" padding); only drop an entry when Steam says non-game (`SteamGameSearchService.cs:208, 740, 747`). |
| App info / metadata | `api.steamcmd.net/v1/info/<id>` first | **Own anonymous Steam CM client** (SteamKit-style, `SteamKit/*`, CM list via `ISteamDirectory/GetCMListForConnect`, VT01 TCP) for PICS | "SteamKit recovery only when steamcmd is unusable" (`AppDataKitBridgeService.cs:14`). |
| Emulator releases | `api.github.com/repos/Detanup01/gbe_fork`, `alex47exe/gse_fork`, and a **repack repo** `delabarra/GoldbergEmu-Forks-Repacked` | - | Channel Auto = repack first, then upstream; prefers `.7z`; Detanup tags `YYYY_MM_DD[_N]` compared with rebuild suffix (`Helpers/GoldbergVersionHelper.cs`, `GoldbergForkConstants.cs`). |
Per-language: achievements are generated in the language chosen **at save time**; the catalog's default-language section is reused only when the language matches (`GoldbergArtifactService.cs:90, 280`). Steam language codes come from one helper (`SteamConfiguredLanguageHelper.cs`), shown as "Native Name - (English Name)" (`SteamLanguageDisplayHelper.cs`); `supported_languages.txt` written from store metadata.

### 1.7 Achievement tooling in the UI
- Preview list with filter, icons (locked/unlocked), hidden achievements masked until the row is selected; unlocked secrets keep the title and mask only the description (`AchievementService.cs:641`).
- **Unlock state read from the runtime save** `%AppData%\GSE Saves\{appId}\achievements.json`; tolerant of flat vs `{"achievements":{...}}` shapes and inconsistent field names across fork versions (`AchievementService.cs:435-470, 664`). Dummy keys `ACHIEVEMENT_001` / `ACHIEVEMENT_1` matched by index (line 509).
- Menu items "Update achievements data and icons", "Update items data", "Update game data and artwork" never touch Path/Parameters/WorkingDirectory/CustomIcon or the user's DLC list (`GoldbergArtifactService.cs:147`).
- Stats tab: raw JSON editor with validation ("Custom stats contain invalid JSON"), per-game stat options (record playtime, allow unknown stats, save only higher progress, pause playtime when unfocused).

### 1.8 Cover / art
- `Services/GameImageService.cs` (2k lines): store banner, library cover (capsule 600x900), logo, hero, client icon `.ico`, download from CDN candidate list with per-mirror failure reasons; preferred language first, then English, then others; files named `{hash}_{file}` for non-preferred languages so a later language change picks the right one on disk.
- `Generators/TileGenerator.cs` + `Resources/FallbackTileArt.csv`: **generated fallback tile/logo** when Steam has no art; `missing_assets.txt` note written.
- Waiting art (Steam's own clientui spinner downloaded from Steam CDN, APNG decoded, `Helpers/ApngAnimationDecoder.cs`) while art downloads.
- Custom icon per game from `.exe`, `.bat` or `.ico`.

### 1.9 Emulator update / install
`Services/EmulatorUpdateService.cs` (2.2k lines), `ColdClientInstallService.cs`, `LauncherUpdateService.cs`, `SmartGoldbergEmu.LauncherUpdate/`.
- Startup check, menu Check for Updates, **Reinstall**, **View changelog**, **open emulator folder**, fork select.
- Download from GitHub; **asset digest `sha256:` from the release API is verified after download**, host must be a GitHub release CDN, HTTPS only (`Helpers/ReleaseAssetIntegrityHelper.cs`, `PathValidationHelper.cs:112-144`).
- **Defender handling**: warns first ("why a UAC prompt appears"), then one elevated PowerShell adds a temporary exclusion for the downloaded archive; the permanent exclusion covers only the two loader EXEs, not whole folders (`Helpers/WindowsDefenderExclusionHelper.cs`, `ColdClientInstallService.cs:146-194`). Single-quote escaping / metachar rejection in the PowerShell text (`EmulatorUpdateService.cs:994`).
- Pure C# **7z / zip / LZMA / BCJ2 extractor** (`ExtractKit/*`), byte-based progress, no external 7z.
- Layout migration: old folder names are renamed (not copied/merged), existing targets left alone (`Constants/GoldbergInstallLayout.cs:226-293`).
- Overlay assets: notification WAVs and `Steam.dll` taken from the **local Steam client first, then Steam's CDN client packages** (never from the fork zip), `Services/AssetDownloadService.cs`; avatar/font/glyphs from the gbe_fork `steam_settings.EXAMPLE`.
- Launcher self-update with a separate updater exe, manifest trust check (`Helpers/LauncherUpdateManifestTrustHelper.cs`), signed releases (`.github/scripts/sign-release.ps1`).

### 1.10 steam_api / DRM tools
- **Known-good hash catalog** of every Valve `steam_api(64).dll` build, mapped to a label "Steamworks vX.XX" (`Constants/SteamApiHashes.cs`; `Validation/SteamApiValidator.cs:20-110`).
- `DetectAndValidateSteamApi`: recursive scan (skips unreadable dirs), marks each candidate Clean (hash match) or **Dirty** (already replaced/cracked); picks a primary per bitness, preferring normal game folders over side trees like `compat\` (`SteamApiValidator.cs:298-430`).
- **Restore**: dirty DLL moved to a `.sge` sidecar, clean backup copied over; clean backups discovered from renamed copies (`steam_api_o.dll`, `.bak`, etc.) by hash or Steam-client signature (`:221, 981-1060`, `Helpers/...`).
- Game Settings shows per-bitness status (x32 / x64 labels), an "(api hint)" and a Patch / Restore action.
- **steam_interfaces.txt generator** in C#: same regex set as gbe_fork's generate_interfaces, run over **one** original DLL beside the exe (never a union of all DLLs), falls back to the `.sge` sidecar when the live file is already swapped, retries the other bitness once (`Services/SteamInterfacesService.cs`; `IsAcceptableSteamApiForInterfaceGeneration`).
- **SteamStub unpack in-process** (`StubKit/*`, `Services/StubKitService.cs`): detects variants v1.0/2.0/2.1, "headers-only" classification for huge files, session unpack with `_o.exe` backup, restore at cleanup. Under ColdClient it is mem-patched instead, exe untouched.

### 1.11 Launch session safety (the standout subsystem)
`Services/LaunchSessionCleanupService.cs`, `Helpers/LaunchSessionCleanupTrustHelper.cs`, `Models/PersistedLaunchSession.cs`
- Every launch writes a **manifest** (`launch_sessions/{appId}.json`) listing each file it will touch *before* touching it ("register before copying so a partial deploy is still restored").
- A **detached watcher process** (same exe, `TryRunWatcherFromCommandLine`) outlives the launcher, waits for the game process (checks PID **and process start time** to defeat PID reuse), then restores; unreadable start time -> treated as same process.
- On app start and before the next launch: reconcile orphaned sessions; a pending/locked-file restore is kept as a retry manifest and re-run later.
- Originals are moved to `.sge` sidecars; **an existing `.sge` is treated as the true original and never overwritten** (a stale second launch would otherwise back up Goldberg itself, `GameLaunchService.cs:871, 1217`). Real folders (not junctions) found where a junction is wanted are renamed aside, never deleted (`:1108`); junction removal is non-recursive (`DirectoryJunctionHelper.cs`).
- **Trust helper** validates manifest paths so a poisoned JSON cannot delete or overwrite arbitrary files (only `games/{appId}`, `.../load_dlls`, sibling `_o.exe`).
- Registry values restored at app start, on exit, and after delays; timers cancelled on shutdown.
- Single instance (named mutex); a second instance hands URIs through an atomically-renamed temp file (`.partial` -> final).
- URI protocol `sge://run/<appid>` launches a game from a Steam non-Steam shortcut or a `.url` file (`Services/UriProtocolService.cs`, `ShortcutService.cs` writes UTF-8 `.url`).

### 1.12 Account / profile / network / overlay settings
- **Profiles**: saved (Steam64 + name) pairs; random Steam ID generator in the valid individual range; custom avatar; country; language; "Changing a game's App ID can make it store saves as a new user" tooltip (`SettingsForm.cs:300`).
- **Per-game overrides** on top of global: language, account name, Steam ID, IP country, clan tag, session ticket (Base64) and alternate Steam IDs (slots); empty means use global; the file is deleted when every field is default (`EmulatorConfigService.cs:2117-2156`).
- **Save location**: types AppData GSE Saves / Steam userdata / local beside DLL; global only (a per-game `local_save_path` makes gbe_fork warn and ignore the global folder, so it is stripped from per-game INIs at save and at launch, `EmulatorConfigService.cs:1408, 1467`); "Disable Local Save Warning"; Steam userdata account folder created on demand with a precise error ("registry SteamPath must point to a folder that still contains steam.exe").
- **Network**: Report Steam as Offline, Disable Networking, Disable LAN Only, listen port, Disable Source Query, Disable Lobby Creation, Block Unknown Clients, Share Leaderboards Over Network, matchmaking options, **friends' IPs list for VPN/Internet play** (Radmin, ZeroTier, Tailscale, Hamachi) -> `custom_broadcasts.txt`; `auto_accept_invite.txt` (missing = none, empty = accept anyone, `GoldbergFilesService.cs:410-429`); `subscribed_groups(.clans).txt`.
- **Overlay**: enable experimental overlay, hook delay, renderer detector timeout, fonts, margins, rounding, colours with per-colour reset, notification position/duration/sound, achievement notification delay, progress, date/time format, metrics (FPS, frametime, playtime, user info), overlay buttons, screenshots, glyphs; sounds copied into per-game `steam_settings/sounds` before launch because gbe_fork reads local first (`Helpers/OverlayNotificationSoundsStaging.cs`). App defaults differ from Goldberg's (overlay on, achievement progress shown); omitted keys would flip them so they are always written (`GoldbergCfgService.cs:150`).
- **Workarounds**: 32-bit inventory item IDs, simulate free weekend, preowned IDs, disable SteamOverlayGameId env var, force Steam HTTP success, achievements bypass, Steam Deck / Proton pretend, voice chat, account avatar, Game Coordinator token, modern auth ticket.
- **Controller**: only a glyph-images folder shortcut (`btnOpenControllerFolder`); no controller config editor.
- **Mods**: Mods tab = `steam_settings/mods`, "Copy folder to mods", "Copy files to mods", open folder, mod ID / name list (names via GetDetails when a key exists).
- **load_dlls**: per-game durable drop folder + global `extra_dlls` staged into it each launch; arch filter by file name x64/x32/any (`Helpers/LoadDllsArchFilter.cs`, `SteamClientExtraDllsStaging.cs`).

### 1.13 Logging / errors / privacy
- `Services/LogService.cs`: file log, time-only prefix, date shown once a day; `SGE_LOG_LEVEL=debug`. **`Helpers/LogRedactionHelper.cs` redacts paths, Steam IDs and API keys before anything is written.**
- User-facing status goes to the status strip, diagnostics to the log (two channels).
- Global exception handlers installed first; non-UI-thread exceptions are logged before the process dies (`Program.cs:145-170`). Startup cancel/failure still opens the app.
- API key: stored via `SteamApiKeyService` (format check 32 chars, then network check; status badge in the main window `lblApiKeyStatus`); legacy `steam_apikey.txt` imported once.
- Large-object-heap compaction after big PE/7z buffers (`Helpers/LargeObjectHeapHelper.cs`), irrelevant to us.

### 1.14 Things it does NOT have (so no gap against it)
Backup/restore UI for settings (it avoids needing one), crack-config editing (CODEX/ALI213/SKIDROW/OnlineFix ini keys), emulator profile "Always replace", multi-emulator support. Controller binding editor absent. No export/import of library beyond the legacy 2.x import.

---

## 2. FEATURE GAP LIST (what SmartGoldberg has that we lack), ranked value / effort

"Ours" judged from `backend/emulators.lua` (put_achievements, put_stats, put_image, steam_interfaces, backups/Undo, release download, Steamless), `frontend/emulators.ts`, `Docs/Settings-Overhaul.md`. Verify before building; I did not read every line of ours.

| # | Gap | Value | Effort | Notes / source |
|---|---|---|---|---|
| 1 | **No-key fallback for achievements/stats/items** from Nemirtingas games-infos-datas (live host then GitHub raw) | High | Low | `GamesInfosDatasHelper.cs`. Ours needs a Steam key for stats (`steamapi.lua`). Pure GET + JSON mapping. Removes the main "key required" wall. |
| 2 | **DLC discovery and write** (`[app::dlcs]` in configs.app.ini, "Unlock all DLC") | High | Med | `DlcResolver.cs`. Our profile explicitly "never touches DLC lists" (`emulators.lua:13`). Source: steamcmd `listofdlc` + Store appdetails names. The owner decided "no feature gating (DLC etc.)", so this is on-brand. |
| 3 | **Hash-verified clean/dirty `steam_api` detection** with Steamworks version label + clean-backup discovery | High | Med | `SteamApiHashes.cs`, `SteamApiValidator.cs`. Gives "is this DLL original, already replaced, or somebody else's crack" before we replace anything. Ours has `sha256_of` and `original_dll`; the catalog is the missing piece (catalog is data in the C# file, trivially reusable). |
| 4 | **Dummy/placeholder achievement** when no schema exists | Med | Low | `AchievementService.cs:870`. Makes overlay/unlock plumbing work for games with no public schema. |
| 5 | **Never overwrite an existing original (.sge rule)** and sidecar naming | High | Low | Adopt the rule: if the backup already exists, it is the original; the live file is a stale copy. We have "first time only" `.gpe-bak` (good); check the swapped-twice case with a different emulator version. |
| 6 | **Generated side files**: `depots.txt`, `branches.json`, `installed_app_ids.txt`, `supported_languages.txt`, `leaderboards.txt`, `default_items.json`/`items.json` | Med | Med | Local appmanifest parsing (`libraryfolders.vdf` + ACF) for depots/mounted apps; PICS/steamcmd for branches/languages; community XML for leaderboards. Ours has none (grep: 0 hits for items/installed_app_ids/supported_languages). |
| 7 | **Global unlock % per achievement** (`GetGlobalAchievementPercentagesForApp`, keyless) | Low | Low | Nice for our achievement UI. |
| 8 | **Items / inventory generation** (`GetItemDefArchive` or inventory_db) and items editor | Med | Med | `ItemGenerator.cs` has hard-won gbe_fork quirks (numeric keys, string-only attributes). Reuse the rules. |
| 9 | **Local Steam library lookup** (libraryfolders.vdf, appmanifest) to find install dir, depots, DLC mounts, current beta branch | Med | Med | `EmulatorConfigService.cs:930-1100`. We have `vdf.lua`. |
| 10 | **steam_interfaces: "one DLL beside exe, never a union"** and `.sge` fallback and arch retry | Low | Low | Compare against ours (`interfaces_text`, `emulators.lua:804`). |
| 11 | **Network tab items**: custom_broadcasts (friend IPs for VPN), auto_accept_invite (null / empty / list semantics), subscribed groups, listen port, source-query/lobby toggles | Med | Low | Most are INI keys we may already list; the **text files** (custom_broadcasts, subscribed_groups, auto_accept_invite) are not in our code (grep 0). |
| 12 | **load_dlls / mods folder management** (copy folder/files into `steam_settings/mods`, `load_dlls` with x64/x32 filter) | Low | Low | Only if players ask. |
| 13 | **Workshop mod title lookup** (key needed) | Low | Low | |
| 14 | **Art fallback generator** (tile from CSV) and mirror probing for icons | Low | Med | We already do art; mirror probing is an easy resilience win for achievement icons (`SteamStaticCdnPreferenceService`). |
| 15 | **Update channel: repack repo vs upstream**, release-asset sha256 digest verification, version compare with `YYYY_MM_DD_N` rebuild suffix | Med | Low | We download gbe_fork releases already; add digest check (GitHub API `digest` field) and the rebuild-suffix compare. |
| 16 | **Defender-aware download** (explain before UAC prompt; temporary exclusion only for the archive) | Low | Med | Risky for a plugin (needs elevation); a warning text + "Windows may quarantine this" would be the cheap version. |
| 17 | **Launch-session manifest/watcher/restore** | n/a | Very high | Only relevant if we ever launch games ourselves. We install in place; skip. |
| 18 | **URI `sge://run/<appid>` and `.url` shortcuts** | Low | Low | We live inside Steam; Steam's own library launches. |
| 19 | **SteamStub in-process unpacker** | Low | Very high | We use Steamless; skip. Note their "keep exe, mem-patch via ColdClient" is a neat fallback concept. |
| 20 | **ColdClient mode** | Low | High | Only if we add a second launch path. |
| 21 | Own anonymous Steam CM client (PICS) | Low | Very high | steamcmd.net mirror suffices; we already use `api.steamcmd.net`. |

### Top, in order to build
1. #1 no-key fallback (fast, unblocks everyone) 2. #2 DLC list 3. #3 hash catalog (clean/dirty + Steamworks version) 4. #6 depots/installed_app_ids/supported_languages/branches 5. #4 dummy achievement 6. #11 network text files 7. #15 digest check.

---

## 3. UX ideas worth adopting

1. **"Never overwrite what the user edited" as a visible rule**: every generator is `_IfAbsent`; a refresh menu explicitly lists what it will not touch ("never touches Path/Parameters/..., or the user's DLC list"). Put the same one-liner under our refresh buttons.
2. **Two message channels**: transient status strip with a terminal-message timer vs a diagnostic log. Progress never loses to a late terminal message (`TaskReportService.cs:80, 172`). We have toasts; consider a single status line in the profile window.
3. **Draft row while saving**: a library row with a spinner tile appears immediately; commit only on Save; art arrives asynchronously ("mosaic refresh as soon as current view art lands").
4. **Add flow = one collect pass, then one preview, then one save** (full catalog gathered once: metadata, DLC, assets, achievements, stats, items; add-mode preview in memory, no disk writes until Save, `GameAddCollector.cs`). Our "games that differ" preview/apply matches this spirit; extend to add-achievement/DLC flows.
5. **Empty means "use global"; delete the per-game file when every field is default** (`EmulatorConfigService.cs:2117-2156`). Same as our "dash = leave as is" idea; the cleanup half (remove empty override files) is the new bit.
6. **Fail-soft precision in messages**: "Steam installation folder was not found. Registry SteamPath/InstallPath must point to a folder that still contains steam.exe" instead of "failed". Duplicate dialog says whether the exe or the AppId+path matched.
7. **Remove dialog with an opt-in checkbox** "Remove emulator settings" (default off) listing the games (capped, "and N more").
8. **Launch picker safety**: focus on the list, ignore Enter queued before load; "Show extra" checkbox hides config/beta entries; user entries tagged `[user]` and never filtered.
9. **Hover tooltips that say what a key is for and what happens without it**: API key tooltip lists exactly what it is used for and what still works without it (`SettingsForm.cs:307-316`). Directly applicable to our API key rows.
10. **Per-bitness status labels** (x32 / x64) with a one-click Patch / Restore, plus a "Steamworks v1.NN" label for the original DLL (hash-based) so the user sees which SDK the game ships.
11. **Search quality**: require every query word in the title; confirmed non-games never shown; unknown types kept.
12. **Language display "Native name - (English name)"** and a dice button to randomise Steam ID (valid individual range), plus per-colour "reset" buttons.
13. **Details columns persisted** (order and widths) for table views; ours is web, so persist sort and column choice per list.
14. **Changelog before update** with Markdown rendered, "reinstall" button for the same version, "open emulator folder".
15. **Test/verification emphasis**: 170 files under `Tests/` (launch cleanup, manifest trust, achievements, CDN preference). Their cleanup and path-trust code is the most tested; worth mirroring in our backup/undo code.

---

## 4. Risks and pitfalls (theirs; what to avoid or watch)

- **Elevation and Defender exclusions**: auto-adding exclusion paths through elevated PowerShell is invasive; they limit it to the archive and two EXEs. For a Steam plugin this would be a trust problem; do not copy without explicit opt-in.
- **Registry writes** (`ActiveProcess`, `SourceModInstallPath`) leave Steam pointing at the emulator if a crash occurs; their mitigation is the watcher + startup reconcile. In-place install has no such risk; do not adopt registry mode.
- **PID reuse / race**: they check process start time. If we ever monitor processes (e.g. to detect a running game before writing), compare start time too (`proc.lua`).
- **Swap-twice hazard** (stale emulator copy treated as original): handled by "an existing sidecar is the true original". Check our `ensure_backup` handles a changed emulator version without overwriting the first backup.
- **Poisoned config JSON**: manifests are shape-validated and constrained to `games/{appId}`. Any of our features that read a path from a backup manifest or settings file should run through the same kind of `under()` check (we have `under`, `sane_rel`; keep applying).
- **Third-party data dependency**: the no-key data lives on a hobby host (`emulator.servegame.com`) with a GitHub fallback; the app search index is a vercel app (`sgel-app-index.vercel.app`). Both can vanish; keep the key path and degrade clearly. Do not send more than the AppID (privacy rule).
- **gbe_fork parsing quirks** they documented that bite generators: stats default/global must be strings; `items.json` keys must be numeric; item attributes must be strings; `local_save_path` in a per-game ini is ignored with a warning; per-game `configs.overlay.ini` masks global settings, so do not create default copies (`EmulatorConfigService.cs:473, 1427`); `[user::saves]` with bare `./` gives `games/{appId}/{appId}` (`UserIniSaveLocationHelper.cs:107`); app defaults (overlay on, progress shown) differ from Goldberg's, so omitted keys flip behaviour (`GoldbergCfgService.cs:150`).
- **Fork-version drift**: progress file field names differ between versions; icon fields `icon_gray` vs `icongray`; flat vs wrapped JSON (`AchievementService.cs:468, 664`). Parse tolerantly.
- **Name-only DLC**: never write placeholder names (`DLC 123`) into configs.app.ini; keep unresolved IDs separate.
- **Language mismatch**: achievements fetched in one language and reused for another; they re-fetch when the save language differs.
- **PICS client is a large attack/maintenance surface** (own Steam CM implementation); not worth it for us.
- **Heavy code in forms**: GameSettingsForm.cs 4.7k lines, MainForm 3.7k; hard to change safely. Keep our schema-driven profile pages.
- **Licence/untrusted**: everything in the reference folder is third-party code; read for ideas only, do not copy code (see `LICENSE`, `SteamKit/LICENSE`, `AppDataKit/LICENSE`).
