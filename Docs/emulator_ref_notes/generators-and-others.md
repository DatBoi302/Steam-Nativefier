# Generators, auto-crackers and other-emulator references: study notes

Scope: read-only study of `Docs/emulator_ref/` (GBE_Fork_Tools_Detanup01, GSE_Fork_Tools_alex47exe, GSE_Generator_brunolee-GIT, Goldberg_Emulator_HowTo.md, Alternative_GBE_Fork.txt, SAC_Alt_harryeffinpotter, SAC_Fork_wefalltomorrow, SAC_Original_BigBoiCJ, SteamEmuUtility_turusudiro, Link-*.txt). Text/source files were read as data; nothing was run or built; no binary was opened. No API key is reproduced here (embedded keys are only noted as present).

Our catalogue today (`frontend/emulatorCatalog.ts`, `emulatorMeta.ts`): families `gbe | codex | ali213 | skidrow | onlinefix | cream`. gbe has 4 ini files (user/main/overlay/app, 107 keys). All other families carry 3 to 9 keys each. Comparison of alex47's `_DEFAULT/1/steam_settings/configs.*.ini` against the catalogue: the only gbe key it lacks is `purchase_date` (see GAP LIST).

---

## 1. Per-source notes

### 1.1 Goldberg_Emulator_HowTo.md (rentry guide, gbe_fork focus) and Alternative_GBE_Fork.txt
- Alternative_GBE_Fork.txt and Link-*.txt are just URLs: alex47exe/gse_fork, harryeffinpotter/Steam-Autocracker-GUI, wefalltomorrow/SteamAutoCracker, BigBoiCJ/SteamAutoCracker.
- Interface file: needed when the original `steam_api(64).dll` is older than May 2016 or the game crashes at start. Generate `steam_interfaces.txt` from the ORIGINAL dll (drop it on `generate_interfaces_file.exe`) and put it in `steam_settings/`. Known bug: if the file contains `STEAMUNIFIEDMESSAGES_INTERFACE_VERSION001`, delete the `SteamClient020` line.
- `steam_appid.txt` next to the dll (or in `steam_settings`) makes it work for sure.
- ColdClientLoader alternative: `steamclient_loader_32/64.exe` + `ColdClientLoader.ini` + `extra_dlls/` (+ `load_order.txt` listing DLL names) to inject; `steam.dll` (old lib) case uses the `steam_old_lib` folder.
- SteamStub DRM: "Application load error 5:0000065434" or crash on start. Fixes in order: `steamclient64.dll` experimental / `extra_dlls` StubDRM64 route, else Steamless. Steamless usage: find the REAL exe (not the launcher), "Unpack File", delete original, rename `X.exe.unpacked.exe` to `X.exe`.
- DX12 slow start: set `hook_delay_sec` high (example 70) for heavy games.
- Achievement/stat generation needs a Steam account (the generator tool). `unlock_all` default in `configs.app.ini` is `1` per the emu comments (the generator writes `0`).
- Controller files are auto-generated only if the controller config is anonymously downloadable.

### 1.2 GBE_Fork_Tools_Detanup01 (`generate_emu_config_old`, Python 3, `steam` (ValvePython) library)
Only the generator is present (no emu). Details in section 2.

### 1.3 GSE_Fork_Tools_alex47exe (same generator, "overhauled")
- Same core as Detanup plus: more output structure (`steam_settings/` + `steam_misc/{app_info,app_images,app_scx,extra_crk,extra_acw,tools}`), CODEX and RUNE `steam_emu.ini` writers (`cdx_gen.py`, `rne_gen.py`), SteamCardExchange scrape (`scx_gen.py`, trading cards/badges/backgrounds), PCGamingWiki appid redirect (`https://www.pcgamingwiki.com/api/appid.php?appid=N`), `top_own.py` (builds `top_owners_ids.txt` from a saved steamladder.com HTML page), appid finder (`search_engines_scraper`: google/bing/yahoo/ddg/qwant/startpage/metager/dogpile scrapers + AutoIt GUI).
- Helper tools shipped as AutoIt scripts + compiled stubs: `generate_interfaces` (see 3.4), `debug_switch` (swaps release/debug `steam_api*.dll` + `steamclient*.dll` from 7z archives; marker file `steam_settings/emu_version.txt` containing `release`/`debug`), `lobby_connect`, `acw_helper` (see 2.9).
- `generate_emu_config.py` here is only a 4 KB wrapper (masks `%username%` in logged paths, `_DEFAULT`/`_OUTPUT` folders, `-reldir` modes `out`/`raw`).
- `_DEFAULT/1/steam_settings/configs.{user,main,overlay,app}.ini` = the full commented gbe defaults. Warning header in every file says an incomplete file causes problems "as proven on cs.rin.ru": always ship the COMPLETE file. Our "not set" rows + writing keys on demand is compatible, but whole-file writes should keep the comments and unknown keys.

### 1.4 GSE_Generator_brunolee-GIT (`GSE_Generator.bat` 43 KB, HTA dialogs, curl, 7z)
- Keyless, scraping approach, no Steam login. Details in section 2.6. Output tree: `steam_settings/{images/, sounds/overlay_achievement_notification.wav, header image, achievements.json, configs.app.ini, configs.overlay.ini, configs.user.ini, steam_appid.txt, steam_interfaces.txt, supported_languages.txt}` + `steam_api[64].dll` + `steam_api[64]_o.dll`.
- `Database/<appid>.ini` local DLC database (`appid = name` lines, `;` comment lines only). `Tools/GSE_force.ini` pre-fills user config: `force_account_name`, `force_steamid`, `force_savefoldername`, `force_localsavefoldername`; if empty it reads the existing `%appdata%\Goldberg SteamEmu Saves\settings`.
- Also builds a GreenLuma AppList (see pitfalls).

### 1.5 SAC_Original_BigBoiCJ (v2.x, Python/Tk)
- Template system: `sac_emu/<crack>/files/**` copied beside each steam_api dll. Three crack templates: `game_ali213` (ALI213 v8.33.9.23), `game_goldberg` (old Goldberg experimental commit 475342f0: `steam_settings/DLC.txt` = `SAC_NoSpaceDLC`, `steam_settings/steam_appid.txt` = `SAC_AppID`), `dlc_creamapi` (CreamAPI v5.1.0.0 non-log; `config_override.ini` `[FileNames] steamapi = steam_api_o.dll, steamapi64 = steam_api64_o.dll`).
- Steamless_CLI v3.1.0.5 with plugins Variant10.x86, Variant20.x86, Variant21.x86, Variant30.x64/x86, Variant31.x64/x86.
- Exact templates for ALI213 and CreamAPI are in the GAP LIST.

### 1.6 SAC_Fork_wefalltomorrow (v2.4.1-wft, maintained fork of the above; best code quality of the SAC trio)
- Same templates (md5-identical `SteamConfig.ini` and `cream_api.ini`). Adds: installed-game browser (`libraryfolders.vdf` + `appmanifest_*.acf`), pefile-based API version (no pywin32), restore manifest, crack-only ZIP, GBE_FORK and Steamless-KR updaters with size + SHA-256 checks, store lookup client (`sac_lib/steam_store.py`), CLI (`list-installed`, `validate`, `metadata`, `restore [--yes]`, `update-gbe`, `update-steamless`), CI smoke tests. Details in section 3.
- `game_goldberg` template is still the OLD Goldberg layout (DLC.txt) while it claims GBE_FORK support: mismatch with gbe_fork's `configs.app.ini`; do not copy that template.

### 1.7 SAC_Alt_harryeffinpotter (SACGUI 2.x, C# WinForms): treat as hostile. See section 5.
Useful ideas only: "restore clean first, then crack" rule, "skip replacement when the dll is already the emulator so the clean .bak is not overwritten", crack-indicator file list (3.5), `custom_broadcasts.txt` LAN content, fuzzy game-name search (6 tiers: CamelCase split, strip symbols, strip words like GOTY/Deluxe/Remastered, partial words, longest word first, refresh + retry).

### 1.8 SteamEmuUtility_turusudiro (Playnite plugin, C#)
- gbe_fork only (Detanup01 or otavepto). Its idea: do not touch game files. It uses ColdClientLoader (`steamclient_loader_x64.exe`, `steamclient.dll`, `steamclient64.dll`, `extra_dlls/steamclient_extra_x86.dll|x64.dll`) and keeps one `steam_settings` per game under its own `GamesInfo/<appid>/` then symlinks it into the emulator folder before launch. Steam Cloud save emulation via `ufs` data. Own file `configs.emu.ini` `[Main]`: `Architecture`, `RunAsAdmin`, `UnlockOnlySelectedDLC`, `CloudSaveAvailable`.
- Data sources: SteamKit2 anonymous PICS (depots, branches, supported languages, launch exe, controller details, ufs), `PublishedFile.GetDetails` unified message, `api.steamcmd.net/v1/info/<appid>` (third-party mirror), store `appdetails`, and a USER-SUPPLIED Steam Web API key for `ISteamUserStats/GetSchemaForGame/v2` and `IStoreService/GetAppList/v1` (key stored in plugin settings). No embedded key.
- ColdClientLoader.ini keys it writes: `[SteamClient]` `Exe`, `ExeRunDir`, `ExeCommandLine`, `AppId`, `SteamClientDll`, `SteamClient64Dll`; `[Injection]` `DllsToInjectFolder` (`extra_dlls` = SteamStub patch on; empty = off), `IgnoreLoaderArchDifference`.
- Also GreenLuma + mod manager (see pitfalls and adopt list).

---

## 2. How the generators build `steam_settings`

### 2.1 Data source matrix
| Output (gbe) | Detanup / alex47 generator | brunolee (keyless) | SteamEmuUtility |
|---|---|---|---|
| Login need | Steam account (user/pass or `-anon`, very limited); refresh token optional (`refresh_tokens.json`) | none | none (anonymous CM) + optional user Web API key |
| App info | CM `get_product_info` (PICS) | store `appdetails?filters=basic` | PICS (SteamKit2) / steamcmd.net |
| achievements.json | CM `ClientGetUserStats` schema bin parse | scrape `steamcommunity.com/stats/<appid>/achievements/` (+ steamdb stats page) | `GetSchemaForGame/v2` (needs key) |
| stats.json | same schema bin | no | no |
| DLC list | PICS `extended.listofdlc` + `depots.*.dlcappid`; names via 2nd PICS call | store `appdetails` `.data.dlc` ids; names from local DB, store, steamdb HTML, `GetAppList/v2` | store `appdetails` + IStoreService (key) |
| supported_languages.txt | PICS `common.supported_languages` where supported=true | store `supported_languages` string mapped to API names | PICS |
| depots.txt / branches.json | PICS | no | PICS |
| controller/*.txt | PICS `config.steamcontrollerconfigdetails` then `PublishedFile.GetDetails#1` then VDF parse | no | same via unified message |
| items.json / default_items.json | `Inventory.GetItemDefMeta#1` + `IGameInventory/GetItemDefArchive/v0001?appid&digest` | no | no |
| icons | steamstatic CDN | steamstatic CDN | steamstatic CDN |

### 2.2 achievements.json / stats.json (Detanup `achievements_gen.py`)
- Request: CM message `ClientGetUserStats` with `schema_local_version=-1`, `crc_stats=0`, `steam_id_for_user=<owner>`; loop over ~250 public "top owner" SteamID64s (built-in list + `top_owners_ids.txt` + logged-in account first) until the reply schema is non-empty (5 s timeout each). If none: "app id has no achievements".
- Schema bytes saved as `backup/<appid>/UserGameStatsSchema_<appid>.bin`, parsed as binary VDF. Stat types: `1/INT`, `2/FLOAT`, `3/AVGRATE`, `4/BITS or ACHIEVEMENTS` (achievements).
- Achievement entry keys: `name` (API name), `displayName` (string or per-language dict), `description` (same), `hidden` (int 0/1), `icon`, `icon_gray` (and legacy `icongray`), optional `progress` `{min_val, max_val, value:{operation, operand1}}` (min/max stringified). `icon` fields are prefixed `img/` in the output; missing icons use `img/steam_default_icon_unlocked.jpg` / `..._locked.jpg`.
- Stat entry keys: `name`, `type` (`int|float|avgrate`), `default`, `global` (both stringified; int parse falls back to `min`).
- Icon download: https `shared{.fastly|.cloudflare|.akamai|}.steamstatic.com/community_assets/images/apps/<appid>/<name>` then `cdn{...}.steamstatic.com/steamcommunity/public/images/apps/<appid>/<name>`; 50 threads; tries each host in turn.
- brunolee writes the older format: `"icon": "images/<hash>.jpg"`, `"icongray": "images/..."`; fields `description, displayName, hidden, icon, icongray, name`. Directory name for icons is arbitrary (`img/`, `images/`, `achievements_images/`) because the json holds the relative path.
- `-aw` writes Achievement Watcher schemas: `Achievement Watcher/steam_cache/schema/<lang>/<appid>.db` JSON `{appid, name, binary(exe), achievement:{total, list[...]}, img:{header, background(page_bg_generated_v6b.jpg), portrait(library_600x900.jpg), hero(library_hero.jpg), icon}, apiVersion:1}`; icons as full CDN URLs; name picked from the localized dict, nearest-language fallback.

### 2.3 DLC, depots, branches, languages, app id
- `steam_appid.txt` = plain app id. `supported_languages.txt` = lowercase API language names, one per line (used by the emu to validate `language`).
- `configs.app.ini`: `[app::dlcs]` `unlock_all=0` then `<id>=<name>` lines (unknown name fallback "Unknown Steam app <id>").
- `depots.txt` = numeric depot ids one per line. `branches.json` = list of `{name, description, protected(bool from pwdrequired), build_id, time_updated}` (`build_id`/`time_updated` default to 0 / now).
- `launch_config.json` (info only) + preferred exe pick: skip entries containing `launch`, `start`, `play`, `try`, `demo`, `_vr`.
- Cloud save dirs: from `ufs.savefiles` (+ `ufs.rootoverrides`: `root`, `useinstead`, `os`, `oscompare`, `addpath`, `pathtransforms{find,replace}`) the generator writes `[app::cloud_save::win]` / `[app::cloud_save::linux]` `dir1=`, `dir2=`... with variables wrapped as `{::Name::}` (`{64BitSteamID}` becomes `{::64BitSteamID::}`, `{Steam3AccountID}` likewise). Identifier list is documented in the default `configs.app.ini` (WinMyDocuments, WinAppDataLocal, WinAppDataLocalLow, WinAppDataRoaming, WinSavedGames, GameInstall, EmuSteamInstall, ...).
- Extra switches: `-cve` ("convenient"): `main::general` `new_app_ticket=1`, `gc_token=1`, `enable_account_avatar=1`; `main::connectivity` `disable_lan_only=1`, `share_leaderboards_over_network=1`, `download_steamhttp_requests=1`; `overlay::general` `enable_experimental_overlay=1`, `disable_warning_any=1`. `-de` ("disable"): `main::connectivity` `disable_networking=1`, `disable_source_query=1`, `disable_sharing_stats_with_gameserver=1`. These are one-click presets we could offer.

### 2.4 Items / inventory / controller
- items.json: dict `itemdefid -> {all fields stringified; booleans become "true"/"false"}`; default_items.json: `itemdefid -> {"quantity": 1}`. The archive json is NUL-padded (strip `\x00`).
- Controller: only types `controller_xbox360`, `controller_xboxone`, `controller_steamcontroller_gordon` on the default/public branch are converted by `parse_controller_vdf.py` into `steam_settings/controller/*.txt`. SteamEmuUtility falls back to a built-in default "MenuControls" digital keymap when none exists.

### 2.5 CODEX / RUNE generators: see GAP LIST (templates are exact).

### 2.6 brunolee keyless pipeline
1. appid by name: google search scrape for "<name> steamdb" (spoofed Safari UA, see pitfalls) or `ISteamApps/GetAppList/v2/` local match.
2. DLC: `store.steampowered.com/api/appdetails/?filters=basic&appids=<id>` -> `.data.dlc`; names looked up in order: local `Database/<appid>.ini`, store appdetails per DLC, `steamdb.info/app/<dlc>/` HTML, `GetAppList` (4 places per README).
3. Languages: store `supported_languages` string, strip `<strong>*</strong>` markup, map names to API ids.
4. Achievements: `steamcommunity.com/stats/<appid>/achievements/` with header `Accept-Language: <chosen>` (localized names/descriptions/icons, no hidden-description), plus steamdb stats page for hidden flag and API names; parsed by regexes in PowerShell, then icons from the steamcommunity CDN.
5. Interfaces: PowerShell regex over the original dll text (see 3.4).
6. Emulator: `api.github.com/repos/Detanup01/gbe_fork/releases/latest` then `releases/latest/download/<asset>`; fallback = `backup.7z` on the generator author's own GitHub release (unverified binary).

### 2.7 Steam Web API key requirements
Only SteamEmuUtility needs one (user-supplied): `GetSchemaForGame/v2` (achievements) and `IStoreService/GetAppList/v1` (full app list, 50000 per page via `last_appid`). The CM-based generators need an account instead. Everything else above is public/keyless: store `appdetails`, `storesearch`, `dlc/<id>/random/ajaxgetfilteredrecommendations/`, `GetAppList/v2`, `ISteamRemoteStorage/GetPublishedFileDetails/v1` (POST), `IGameInventory/GetItemDefArchive/v0001`, steamstatic CDN.

### 2.8 Rate limits seen
SAC: warn at 125 DLCs; per-DLC `appdetails` calls; retry 15 s x up to 30 (original) or `min(2*n,15)` s x 5 (wft); Alt waits 100 ms between DLC calls. Store `appdetails` can return an object without the requested key (wft fixes the `KeyError`; retries without `filters=basic`).

### 2.9 Achievement Watcher helper (alex47 `acw_helper`)
Extracts `extra_acw.zip` to `%APPDATA%\Achievement Watcher` and appends `{ "path": "<abs save dir>", "notify": true }` entries to `%APPDATA%\Achievement Watcher\cfg\userdir.db` (JSON array; de-duplicates by path) for both `saves_folder_name` (default `GSE Saves`) and `local_save_path` (strips leading `./`). SteamEmuUtility's "reset achievements" deletes `%APPDATA%\GSE Saves\<appid>\achievements.json` and Achievement Watcher `steam_cache\data\<appid>.db`.

---

## 3. Auto-crack / unpack flow details

### 3.1 SAC original (reference flow)
1. Resolve appid (typed id, or fuzzy name against `ISteamApps/GetAppList/v2/`), verify it is a game (type), fetch DLCs.
2. `os.walk` the game folder. Steamless (if enabled and the crack template wants it; CreamAPI mode does not): for EVERY `.exe` - move it to SAC's folder, run `Steamless.CLI.exe <options> "<exe>"` (Popen with `shell=True`, new console), success only if `<exe>.unpacked.exe` appears. On success: original -> `<exe>.bak`, unpacked -> original name. On failure: put the exe back ("probably not under DRM").
3. Detect `steam_api.dll` / `steam_api64.dll`; if a backup (`steam_api.dll.bak`) already exists the folder is treated as previously cracked: delete the (emulator) dll and move the backup back, then continue from clean.
4. API version = file version of the original dll (`win32api`, wft uses `pefile`); failure = "already cracked, abort". Written to ALI213 `API=`.
5. Copy template tree to each dll folder keeping relative dirs; if the target exists, rename it to `<name>.bak` (steam_api: configured names; empty name = delete without backup; if the backup name already exists, delete the target). Text files (`.txt .ini .cfg`) get placeholders replaced: `SAC_AppID`, `SAC_APIVersion`, `SAC_DLC` (`id = name` per line), `SAC_NoSpaceDLC` (`id=name`).
6. "Only create config" option writes configs but leaves the dll alone.
- Config keys in `config.ini` worth knowing: `[FileNames] SteamAPI=steam_api.dll.bak, SteamAPI64=steam_api64.dll.bak, GameEXE=.bak, BakSuffix=.bak`, `[Preferences] Steamless=1, CrackOption`.

### 3.2 wefalltomorrow improvements (adopt as patterns)
- Restore manifest `.steamautocracker_restore.json`: `{version:1, created_utc, entries:[{original, backup|null}]}` (relative paths, written atomically via `.tmp` + `os.replace`). Restore: reject any entry whose realpath escapes the game root (`commonpath`), move the modified file aside as `<file>.sac-replaced[.N]` instead of deleting, files created by the tool (`backup:null`) are moved aside too, legacy discovery of `steam_api.dll.bak`/`steam_api64.dll.bak`/`<exe>.bak`. Existing manifest blocks a second modify pass until restored.
- Steamless run: list-args, `shell=False`, timeout 180 s, captures exit code + stdout + stderr, deletes a stale `.unpacked.exe` first, reports `unpacked` boolean. Run summary "Steamless: X/Y produced an unpacked EXE"; if 0/N: state "Steamless failed - DRM removal incomplete", suggests restore first.
- Tool updaters: GitHub `releases/latest`, pick asset by name, verify size and `digest: sha256:<hex>` provided by the API, extract only after inspecting all member paths (zip-slip guard), then locate `regular/x86/steam_api.dll` and `regular/x64/steam_api64.dll` inside the gbe_fork 7z; cache beside the app, keep bundled fallback.
- Store client: `storesearch` fuzzy match (normalize, SequenceMatcher, substring bonus 0.80, accept >= 0.45), `appdetails` with variant params, DLC union of `.data.dlc` and the filtered-recommendations page.
- Crack-only ZIP: builds `<name> - <appid>.zip` with the template laid out at each dll's relative path; never touches the game folder.

### 3.3 Alt flow differences (ideas)
x64 dll handled before x86; "found existing .bak, restoring clean file first" before every replacement; "already the emulator, skipping replacement to preserve clean .bak"; same for exes (`file -> file.bak`, `.unpacked.exe -> file`); gbe mode wipes and recreates `steam_settings`; writes `steam_appid.txt`; optional `custom_broadcasts.txt` with `255.255.255.255` and `127.0.0.1` for LAN discovery; runs `generate_interfaces_x64/x32` against the `.bak` (original) and moves `steam_interfaces.txt` into `steam_settings`; `achievements_parser.exe --appid N` stdout saved as `steam_settings\achievements.ini` (format unknown, gbe uses `achievements.json`: likely a bug); `DLC.txt` legacy `id=name` with fallback name `DLC_<id>`.

### 3.4 Interface detection
- Tool: gbe `generate_interfaces` scans the ORIGINAL dll for version strings and writes `steam_interfaces.txt` (one string per line).
- brunolee's regex (PowerShell `Select-String`) over the dll text: `SteamClient\d{3}`, `SteamGameServerStats\d{3}`, `SteamGameServer\d{3}`, `SteamMatchMakingServers\d{3}`, `SteamMatchMaking\d{3}`, `SteamUser\d{3}`, `SteamFriends\d{3}`, `SteamUtils\d{3}`, `STEAMUSERSTATS_INTERFACE_VERSION\d{3}`, `STEAMAPPS_INTERFACE_VERSION\d{3}`, `SteamNetworking\d{3}`, `STEAMREMOTESTORAGE_INTERFACE_VERSION\d{3}`, `STEAMSCREENSHOTS_INTERFACE_VERSION\d{3}`, `STEAMHTTP_INTERFACE_VERSION\d{3}`, `STEAMUNIFIEDMESSAGES_INTERFACE_VERSION\d{3}`, `STEAMCONTROLLER_INTERFACE_VERSION\d{3}`, `SteamController\d{3}`, `STEAMUGC_INTERFACE_VERSION\d{3}`, `STEAMAPPLIST_INTERFACE_VERSION\d{3}`, `STEAMMUSIC_INTERFACE_V...` (line truncated in source scan; same pattern idea for MUSICREMOTE, INVENTORY, VIDEO, PARENTALSETTINGS, REMOTEPLAY, etc.). Sanity check: exactly one `SteamUser0..` hit means "this is an original dll"; otherwise the tool says "MUST BE A ORIGINAL API FILE" (an emulator dll contains many version strings).
- steam_interfaces.txt to CODEX/RUNE `[Interfaces]` conversion (alex47 `generate_interfaces.au3`): map each line by prefix to the key: `SteamAppDisableUpdate`, `STEAMAPPLIST_`->SteamAppList, `STEAMAPPS_`->SteamApps, `STEAMAPPTICKET_`->SteamAppTicket, `SteamClient`, `SteamController`, `SteamFriends`, `SteamGameCoordinator`, `SteamGameServerStats`, `SteamGameServer`, `SteamGameStats`, `STEAMHTMLSURFACE_`->SteamHTMLSurface, `STEAMHTTP_`->SteamHTTP, `SteamInput`, `STEAMINVENTORY_`->SteamInventory, `SteamMasterServerUpdater`, `SteamMatchGameSearch`, `SteamMatchMakingServers`, `SteamMatchMaking`, `STEAMMUSIC_`, `STEAMMUSICREMOTE_`, `SteamNetworkingMessages`, `SteamNetworkingSocketsSerialized`, `SteamNetworkingSockets`, `SteamNetworkingUtils`, `SteamNetworking`, `STEAMPARENTALSETTINGS_`, `SteamParties`, `STEAMREMOTEPLAY_`, `STEAMREMOTESTORAGE_`, `STEAMSCREENSHOTS_`, `STEAMTIMELINE_`, `STEAMTV_`, `STEAMUGC_`, `STEAMUNIFIEDMESSAGES_`, `STEAMUSERSTATS_`->SteamUserStats, `SteamUser`, `SteamUtils`, `STEAMVIDEO_`. Order matters: match the LONGER names first (GameServerStats before GameServer, MatchMakingServers before MatchMaking, NetworkingSocketsSerialized before NetworkingSockets before NetworkingUtils before Networking, SteamUser vs SteamUserStats).

### 3.5 Architecture and original-dll detection
- Arch: PE header read: `e_lfanew` at 0x3C; Machine at `peOffset+4`: `0x014C` = x86, `0x8664` = x64 (SteamEmuUtility `GetArchitectureType`). wft uses `pefile`. brunolee has a "ChangeNameBits" step that renames the emu dll when the original's bitness differs from its filename.
- Original-dll backup names the tools probe for (alex47 `generate_interfaces.au3`, in priority order): `steam_api.dll.bak`, `.dll.org`, `steam_api.bak`, `steam_api.org`, `steam_api_orig.dll`, `steam_api_legit.dll` (same set for `steam_api64`), plus `valve_api.dll(.bak)`. Other names used: `steam_api_o.dll` / `steam_api64_o.dll` (CreamAPI `orgapi`, brunolee, SAC CreamAPI mode), `steam_api.dll.bak` (SAC family).
- "Is this folder already modified?" indicator filenames (Alt `CleanFilesVerifier`/`AutoCleanupSystem`): `ali213.ini`, `valve.ini`, `hlm.ini`, `steam_api.ini`, `SmartSteamEmu.ini`, `SmartSteamEmu.dll`, `SmartSteamEmu64.dll`, `SmartSteamEmu.log`, `ColdClientLoader.ini`, `steam_interfaces.txt`, `steam_appid.txt` (ambiguous), `local_save.txt`, `achievements.json`, `controller.vdf`, `items.json`, `stats.txt`, any `*.bak`, any `steamclient*.dll`. Our catalogue should treat `valve.ini`, `hlm.ini`, `SmartSteamEmu.ini` as more families to detect (no key info available for them in the refs).
- Rough size heuristics (shipped sample files): ALI213 `steam_api` 0.92 MB, `steam_api64` 3.5 MB; old Goldberg 2.5 / 3.2 MB; gbe_fork (2025) 5.9 / 7.3 MB; CreamAPI 5.1.0.0 0.65 / 0.69 MB; originals are typically a few hundred KB. Use only as a hint.

### 3.6 Anti-patterns the sources warn about or exhibit
- Re-cracking an already modified folder (all tools use backup/manifest presence as the sentinel; wft's manifest is the safest).
- Running Steamless on every exe in the tree (launchers, uninstallers). The HowTo says find the real exe; a failure just means "not under DRM" but a successful unpack on the wrong exe is harmless-but-noisy.
- Shell string concatenation to run tools (original SAC `shell=True`) and moving user exes out of the game folder temporarily (data loss on crash).
- Treating `Steamless failed` as success (fixed in wft 2.4.1).
- Shipping an old-layout template for a newer emu (SAC `DLC.txt` vs `configs.app.ini`).
- Overwriting the clean `.bak` with an emulator dll on a second run.
- CreamAPI for a legitimately owned game: only unlocks DLC, will not work for most online games; ALI213 template blocks all network (`FullBlockNetwork=1`).

---

## 4. GAP LIST: exact keys/files for the non-gbe emulators

Catalogue gaps are marked NEW. "Source" = where the exact text was read.

### 4.1 CODEX / RUNE `steam_emu.ini` (family `codex`)
Source: alex47 `cdx_gen.py` / `rne_gen.py`, Detanup `cdx_gen.py` (older, pins interface versions).
Placed next to the game's `steam_api(64).dll`; icons referenced as `steam_settings\img\...`.

```
[Settings]
AppId=<id>                      ; NEW
AccountId=<steam32 account id>  ; NEW  (SteamID64 converted to 32-bit account id)
UserName=<name>                 ; catalogue has it (our default RUNE; generators use player name)
Language=<english|...>          ; have
LobbyEnabled=1                  ; have
Overlays=1                      ; have
Offline=0                       ; have
SelfProtect=0                   ; CODEX only; have
BlockConnection=0               ; RUNE only; have
[Interfaces]                    ; NEW: 39 keys, empty value = emulator decides, filled = pin version
SteamAppDisableUpdate= SteamAppList= SteamApps= SteamAppTicket= SteamClient= SteamController=
SteamFriends= SteamGameCoordinator= SteamGameServerStats= SteamGameServer= SteamGameStats=
SteamHTMLSurface= SteamHTTP= SteamInput= SteamInventory= SteamMasterServerUpdater=
SteamMatchGameSearch= SteamMatchMakingServers= SteamMatchMaking= SteamMusic= SteamMusicRemote=
SteamNetworkingMessages= SteamNetworkingSocketsSerialized= SteamNetworkingSockets=
SteamNetworkingUtils= SteamNetworking= SteamParentalSettings= SteamParties= SteamRemotePlay=
SteamRemoteStorage= SteamScreenshots= SteamTimeline= SteamTV= SteamUGC= SteamUnifiedMessages=
SteamUserStats= SteamUser= SteamUtils= SteamVideo=
[DLC]                           ; NEW
DLCUnlockall=0
<dlcid>=<name>                  ; one per line
[AchievementIcons]              ; NEW, CODEX template only (RUNE writer has no such section)
<apiname> Achieved=steam_settings\img\<icon>
<apiname> Unachieved=steam_settings\img\<icon_gray>
[Crack]                         ; opaque "16hex=16hex" pair per group/release; preserve, never invent or copy
```
Older Detanup template (version-pinned, useful as a "known good" pin table): `SteamAppList=STEAMAPPLIST_INTERFACE_VERSION001`, `SteamApps=STEAMAPPS_INTERFACE_VERSION008`, `SteamClient=SteamClient017`, `SteamController=SteamController008`, `SteamFriends=SteamFriends017`, `SteamGameServer=SteamGameServer013`, `SteamGameServerStats=SteamGameServerStats001`, `SteamHTMLSurface=STEAMHTMLSURFACE_INTERFACE_VERSION_005`, `SteamHTTP=STEAMHTTP_INTERFACE_VERSION003`, `SteamInput=SteamInput002`, `SteamInventory=STEAMINVENTORY_INTERFACE_V003`, `SteamMatchGameSearch=SteamMatchGameSearch001`, `SteamMatchMaking=SteamMatchMaking009`, `SteamMatchMakingServers=SteamMatchMakingServers002`, `SteamMusic=STEAMMUSIC_INTERFACE_VERSION001`, `SteamMusicRemote=STEAMMUSICREMOTE_INTERFACE_VERSION001`, `SteamNetworking=SteamNetworking006`, `SteamNetworkingSockets=SteamNetworkingSockets008`, `SteamNetworkingUtils=SteamNetworkingUtils003`, `SteamParentalSettings=STEAMPARENTALSETTINGS_INTERFACE_VERSION001`, `SteamParties=SteamParties002`, `SteamRemotePlay=STEAMREMOTEPLAY_INTERFACE_VERSION001`, `SteamRemoteStorage=STEAMREMOTESTORAGE_INTERFACE_VERSION014`, `SteamScreenshots=STEAMSCREENSHOTS_INTERFACE_VERSION003`, `SteamTV=STEAMTV_INTERFACE_V001`, `SteamUGC=STEAMUGC_INTERFACE_VERSION015`, `SteamUser=SteamUser021`, `SteamUserStats=STEAMUSERSTATS_INTERFACE_VERSION012`, `SteamUtils=SteamUtils010`, `SteamVideo=STEAMVIDEO_INTERFACE_V002`; Settings there: `UserName=Player2`. The alex47 generators print "make sure it has the correct interface versions", i.e. pinning must match the game's dll; prefer empty or detected values (see 3.4).
Not in the refs: `LegacyCallbacks` (in our catalogue; unverified here).

### 4.2 ALI213 `SteamConfig.ini` (family `ali213`)
Source: SAC `sac_emu/game_ali213/files/SteamConfig.ini` (md5-identical in original and wft) and Alt `_bin/ALI213/SteamConfig.ini` (blank template; edited with `inifile.exe`). File name is `SteamConfig.ini` (we use lowercase `steamconfig.ini`; fine on Windows). Placed next to the dll; `steam_api(64).dll` v8.33.9.23 replaces the original.

```
[Settings]
AppID = <id>                         ; NEW
API = <original dll file version>    ; NEW  (a.b.c.d)
PlayerName = VALVE                   ; have
Language = english                   ; have; values: english german french italian koreana spanish schinese
                                     ;   tchinese russian thai japanese portuguese polish danish dutch finnish
                                     ;   norwegian swedish hungarian czech romanian turkish
SaveType = 0                         ; have; enum: 0 VALVE(game dir)  1 VALVE(my documents)  4 RELOADED
                                     ;   5 SKIDROW  6 FLT  7 CODEX(3.0.4+/my documents)  8 CODEX(1.0.0.0+/APPDATA)
;AchievementsCount=0                 ; NEW (commented by default)
;GameEXE=game.exe                    ; NEW
;SteamUserID  = 12345678             ; NEW
;SteamUserIDH = 12345678             ; NEW
;IsLoggedOn=0                        ; NEW
;Online=0                            ; NEW
UnLockListedDLCOnly=1                ; NEW (SAC sets 1; blank template has it commented)
[DLC]                                ; NEW
<appid> = <DLC name>                 ; format "APPID=NAME"
[Option]                             ; NEW
FullBlockNetwork=1                   ; SAC sets 1: blocks the game's internet traffic
FileRedirectCheck=1                  ; redirect file handle to ".valve"
DECRYPT_STEAM_STUB=0                 ; 1 = steam_api decrypts the stub early, 2 = SteamClient dll does, 0 = off
```
Comments are `;`. Section/key spacing `Key = Value` is accepted. The SaveType list shows ALI213 can mimic other groups' save locations (reuse when converting between families).

### 4.3 CreamAPI `cream_api.ini` (family `cream`)
Source: SAC `sac_emu/dlc_creamapi/files/cream_api.ini` (CreamAPI 5.1.0.0 non-log build) + `config_override.ini`. Mode: legit-owned game, DLC unlock only; original dll must be renamed to the `orgapi` names.

```
[steam]
appid = <id>                       ; NEW
;language = german                 ; NEW (commented; default english)
unlockall = false                  ; NEW  (ignored/unreliable when [dlc] is non-empty)
orgapi = steam_api_o.dll           ; NEW  name of the renamed original (default steam_api_o.dll)
orgapi64 = steam_api64_o.dll       ; NEW
extraprotection = false            ; have
forceoffline = false               ; have
;lowviolence = true                ; NEW (commented)
;purchasetimestamp = 0             ; NEW (commented; unix time of DLC purchase, default 0)
[steam_misc]
disableuserinterface = false       ; have (our catalogue has it under steam_misc)
[dlc]                              ; NEW
<dlcid> = <description>            ; DLC not listed here is not unlocked
```
Our catalogue also has `[steam] wrappermode`, `[steam_wrapper] wrapperremotestorage/wrapperuserstats/wrapperugc/saveindirectory/forcefullsavepath` (CreamAPI 4.x-5.x wrapper settings): NOT present in these refs, unverified here. `config_override.ini` (SAC-only helper): `[FileNames] steamapi = steam_api_o.dll`, `steamapi64 = steam_api64_o.dll`.

### 4.4 SKIDROW `steam_api.ini` and OnlineFix `onlinefix.ini`
Nothing in the refs. Only name evidence: `steam_api.ini` is listed as a crack-indicator file (Alt), ALI213's `SaveType=5` mimics SKIDROW's save location. No keys, sections or defaults to add. OnlineFix is not mentioned anywhere (only the HowTo thanks "Online Fix me" for a `StubDRM64.dll` extra_dlls trick, which is a gbe/ColdClientLoader trick, not an OnlineFix config).

### 4.5 Other emulators seen (no catalogue family yet)
| Name | Evidence | Verdict |
|---|---|---|
| SmartSteamEmu (SSE) | `SmartSteamEmu.ini`, `SmartSteamEmu.dll/64.dll`, `SmartSteamEmu.log` in cleanup lists | detect-only candidate; no keys in refs |
| `valve.ini`, `hlm.ini`, `ali213.ini` | cleanup lists | detect-only (ALI213 variants / HLM) |
| Goldberg legacy | `steam_settings/DLC.txt`, `local_save.txt`, `steam_appid.txt`, `steam_interfaces.txt`, `controller.vdf`, `items.json`, `stats.txt` | old layout; gbe_fork migrates (`migrate_gse` tool in the HowTo) |
| GreenLuma | `DLLInjector.ini`, `AppList.ini` | different class (see pitfalls); skip |

### 4.6 gbe extras not in our catalogue (all from alex47 defaults and SteamEmuUtility)
- `configs.user.ini` `[user::general]`: `ticket` (base64 app ticket, commented), `alt_steamid`, `alt_steamid_count` (commented; "replaces SteamId after N calls"). 
- `configs.app.ini`: `[app::general] purchase_date` (format `YYYY/mm/dd HH:MM:SS`, default empty = 4 days ago), `[app::paths]` `<appid>=<relative path>` (sets `GetAppInstallDir`; empty value allowed), `[app::cloud_save::win]` / `[app::cloud_save::linux]` `dir1=...` (variables as `{::Name::}`), and the `[app::dlcs]` `<id>=<name>` list.
- `ColdClientLoader.ini`: `[SteamClient] Exe, ExeRunDir, ExeCommandLine, AppId, SteamClientDll, SteamClient64Dll`; `[Injection] DllsToInjectFolder, IgnoreLoaderArchDifference` (+ `load_order.txt` beside `extra_dlls/`).
- Files in `steam_settings/`: `steam_appid.txt`, `supported_languages.txt`, `steam_interfaces.txt`, `depots.txt`, `branches.json`, `achievements.json`, `stats.json`, `items.json`, `default_items.json`, `mods.json`, `controller/*.txt`, `custom_broadcasts.txt` (IP/host per line), `img|images/`, `sounds/overlay_achievement_notification.wav`, `fonts/` (`Font_Override` in overlay ini names the font file), `emu_version.txt` (alex47 helper only), `account_avatar.jpg|png`.
- `mods.json` entry fields (SteamEmuUtility model, from `ISteamRemoteStorage/GetPublishedFileDetails/v1`): `title, description, steam_id_owner, time_created, time_updated, time_added, tags, primary_filename, primary_filesize, preview_filename, preview_filesize, total_files_sizes, min_game_branch, max_game_branch, workshop_item_url, upvotes, downvotes, num_children, path, preview_url, score, metadata`.

---

## 5. Pitfalls and dangerous material (do NOT copy)

| Source | Finding |
|---|---|
| SAC_Alt_harryeffinpotter | Embeds a 1fichier API key in `OneFichierUploader.cs` and `test_1fichier.py` (a leaked shared secret). Changelog admits an expired embedded Steam API key behind `generate_game_infos.exe`. |
| SAC_Alt | Uploads cracked or clean game archives to a third-party backend (`pydrive.harryeffingpotter.com`, 1fichier) with a `hwid` (SHA-256 of WMI CPU ProcessorId + baseboard serial + disk serial, 16 chars), the client's public IP (looked up via `api.ipify.org`), version and game name; `SubmitRequest(appId, gameName, userId, hwid)` request API. That is telemetry + hardware fingerprint. |
| SAC_Alt | `Program.BootstrapBinFolder` downloads a zip from `share.harryeffingpotter.com` with no hash or signature and extracts it into the app folder (then runs its binaries). Self-updater downloads and launches an exe. Kills processes through `WMIC ... Terminate`. |
| SAC_Alt | ~30 bundled prebuilt binaries (Steamless, 7z, curl + libcurl, ConfuserEx obfuscator and its DLLs, `achievements_parser.exe` 7 MB, `generate_game_infos.exe` 2 MB, `lobby_connect`, `generate_interfaces`, ALI213 and gbe dlls, `inifile.exe`), Costura.Fody-merged assemblies, obfuscation tooling in the repo, `.claude/settings.local.json` committed. Treat the whole repo as untrusted. |
| SAC_Alt | Share window wipes `steam_settings`, deletes cracked files and `.bak`s in "cleanup"; destructive defaults. |
| GSE_Generator_brunolee | Sends a spoofed Safari User-Agent + browser headers (`safari15_5.header/.config`) to get past SteamDB's bot protection and scrapes google.com search results: bot-detection bypass and ToS-violating scraping; regex-HTML parsing breaks silently. Fallback emulator binary `backup.7z` from the author's own GitHub release is downloaded and extracted without any hash check. `mshta.exe` HTA dialogs, PayPal link, bundled `curl.exe` + CA bundle + `7z.exe`. |
| GSE_Fork_Tools_alex47exe | Bundles `au3.exe` (AutoIt) + `7za.exe` and ~14 compiled AutoIt stubs of identical size (83,832 bytes) that read their sibling `.cfg`: classic antivirus false-positive material and unverifiable. Scrapes Google/Bing/Yahoo/DDG/Qwant/Startpage/MetaGer/Dogpile (search-engine scraper), steamcardexchange.net and PCGW by regex. Hardcoded list of ~250 other users' public SteamIDs queried through the CM. Plaintext `my_login.txt` / env vars `GSE_CFG_USERNAME/PASSWORD` and `refresh_tokens.json` (account tokens on disk). |
| Detanup / alex47 generator | `[Crack]` hash pair lines in CODEX/RUNE templates are opaque group markers: keep what exists, never fabricate. Output folder names built from the app name (use a safe-name function, alex47 has one). |
| SAC_Original | `subprocess.call(..., shell=True)` with the exe path in a string; moves every user exe out of the game dir during unpack; README admits the shipped ALI213 dll triggers antivirus; `FullBlockNetwork=1` and `UnLockListedDLCOnly=1` defaults; hard 15 s x 30 retry loop on the UI thread (wft moved to a worker). |
| SAC_Fork_wefalltomorrow | Best hygiene (hash-checked updates, zip-slip guards, no telemetry statement, `shell=False`) but still downloads and runs a third-party Steamless build; SHA-256 comes from the same GitHub API as the file (integrity, not authenticity). Needs .NET 9 for Steamless-KR. Old-layout `game_goldberg` template. |
| SteamEmuUtility | GreenLuma path: kills `steam.exe`, writes `AppList.ini` + `DLLInjector.ini` (`Exe=Steam.exe`, `CommandLine=-inhibitbootstrap`, `EnableFakeParentProcess=1`, `FakeParentProcess=explorer.exe`, `CreateFiles=1`, `FileToCreate_1=StealthMode.bin`) and injects a DLL into the Steam client with a fake parent process ("stealth/family" modes). That patches the user's Steam client and risks the account; out of scope for our plugin. Also sends app ids to the third-party `api.steamcmd.net`, stores the user's Web API key in plain plugin settings, installs symlinks via an external process, and bundles P/Invoke wrappers (Kernel32/Ntdll/user32) for process watching. |
| All | `Steam Web API` keys and Steam passwords must stay with the user: never embed, never log, never prompt for the password inside our plugin. |

---

## 6. Ranked adopt list

Value vs effort, for a settings manager that edits ini/json files of installed games (no cracking, no downloading of emulators).

### HIGH
1. Complete the catalogue for ALI213, CreamAPI and CODEX/RUNE (4.1-4.3). Effort: low (catalogue + meta rows). Include value hints: ALI213 `SaveType` and `Language` as selects with the exact lists; booleans in ALI213 and CreamAPI are `0/1` vs `true/false` (CreamAPI uses `true/false`, ALI213 `0/1` for `FullBlockNetwork`, `UnLockListedDLCOnly`).
2. Section-aware DLC editors per family: gbe `[app::dlcs] <id>=<name>`, CODEX/RUNE `[DLC] DLCUnlockall` + list, ALI213 `[DLC]` (`id = name`), CreamAPI `[dlc]`; shared "convert DLC list between families" (all are `id=name`). Effort: low-medium; fits the existing capped lists rule (cap, "Show all").
3. Family/emulator detection list: sentinel filenames from 3.5 (add `valve.ini`, `hlm.ini`, `SmartSteamEmu.ini` as detect-only), original-dll backup-name probes (`.bak/.org/_orig/_legit/_o`), PE machine read for 32/64 label. Effort: low. Gives correct "which emulator / which bitness / is the original around" without any network.
4. Safe write/backup pattern from wft: write via temp + atomic replace, keep `<file>.sac-replaced`-style sidecar instead of deleting, refuse paths that escape the game root, manifest of what we changed so "Restore" is one click. Effort: medium; high safety value for every settings write.
5. Keep unknown keys, comments and `[Crack]`/hash lines when rewriting `steam_emu.ini` and other inis (alex47 warning: partial files cause problems). Effort: low if the writer is line-based.

### MEDIUM
6. `steam_interfaces.txt` support: read it, show/edit pinned interface versions, offer "generate from original dll" by scanning the backup dll for the regex set (3.4) in the Lua/TS side (pure byte scan, no exe needed), map into CODEX/RUNE `[Interfaces]` with the longest-prefix-first table. Effort: medium.
7. gbe preset toggles from the generator: `-cve` and `-de` bundles (2.3) as one-click presets. Effort: low.
8. gbe extras missing from the catalogue: `purchase_date`, `alt_steamid`, `alt_steamid_count`, `ticket`, `[app::paths]`, `[app::cloud_save::win|linux]` rows with `{::Var::}` helper. Effort: low-medium.
9. ColdClientLoader.ini editor (`Exe`, `ExeRunDir`, `ExeCommandLine`, `AppId`, `DllsToInjectFolder`, `IgnoreLoaderArchDifference`) + `load_order.txt`. Effort: low-medium; useful for the "no game file touched" setup.
10. Achievements data (only if wanted): prefer official `GetSchemaForGame/v2` with a user-supplied key (opt-in) or Steam's own already-loaded data inside the client; fall back to nothing rather than scraping SteamDB. Icons from `cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/<appid>/<hash>.jpg`. Effort: medium-high; CM-based generation needs an account login, do not build it.
11. Fuzzy game-name to appid (wft `storesearch` + normalization; Alt's CamelCase / GOTY stripping) for installs without an obvious id. Effort: low-medium; Steam client likely already knows ids for library games, so only needed for loose folders.
12. Achievement Watcher integration: write `userdir.db` entry for the save folder (`saves_folder_name` / `local_save_path`). Effort: low; niche.

### LOW
13. `mods.json` workshop importer (keyless `GetPublishedFileDetails`). Niche.
14. Controller VDF to `controller/*.txt` conversion, items.json/default_items.json (needs account/CM), depots/branches generation. High effort, small value for an editor.
15. GreenLuma/AppList, SCX trading cards, PCGW pages, screenshots/video downloads, search-engine scraping, uploading/sharing, auto-updating Steamless/gbe binaries. Skip.

---

## 7. Open questions / unverified from the refs
- Whether current gbe_fork still reads legacy `steam_settings/DLC.txt` (SAC ships it): not stated; use `configs.app.ini`.
- CreamAPI `[steam_wrapper]` keys and CODEX `LegacyCallbacks`: not present in any ref.
- SKIDROW / OnlineFix key sets: no ref material; keep what the catalogue already holds.
- `achievements_parser.exe` output format (binary, not opened).
