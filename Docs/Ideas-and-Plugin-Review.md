# Ideas and plugin review (2026-10-20)

**User verdicts (same evening):** take / rewrite: Free Games (as a store item with notifications, not a widget), Global Launch Options (+ engine chips), Easy Restart / Reload, Browser History, Steam Librarian, Collections+, Valve Internal Enabler, Auto Accept Custom Launch Arguments. Skip: Steam Share, DWMX, Office 2007 theme plugin, Change Window Params, Extendium, HizSearch, CS.RIN Plus (the user has their own Store plugin), Library Notes Enhancer (already part of this plugin). Built so far: see Docs/Handoff.md ("Round 2026-10-20 evening").

Source: the 24 plugins installed in the user's Steam (read from `Steam/millennium/plugins`, descriptions, READMEs and the small sources), Millennium's plugin directory (`steambrew.app/plugins`, 36 plugins listed that day), and web searches about other Steam / library tools (Augmented Steam, Playnite, Decky Loader, Depressurizer / SteamLibraryManager, Ludusavi, IsThereAnyDeal). The web search results were thin; only what is written here was actually read.

**Licences:** only some installed plugins ship one. MIT (copy with the notice, or just rewrite): Auto Claim, Extendium, Millennium Pages, Steam Librarian, Custom Logo Position. NO licence file (all rights reserved: take the IDEA, write our own code, never copy): Collections+, Global Launch Options, Browser History, Easy Restart, Steam Share, Change Window Params, DWMX, Valve Internal Enabler, Auto Accept Launch Args, Non-Steam Linker, Non-Steam Playtimes, Size on Disk, Player Count, Easy SteamGrid.

## Installed plugins, one by one

| Plugin | What it does | Verdict |
|---|---|---|
| Non-Steam Playtimes, Size on Disk, Player Count, Easy SteamGrid, Custom Logo Position, Non-Steam Linker | replaced by our own versions | stay off (already the case) |
| Fullscreen Notifications Fix | clear of the toast queue ignored all the time, usable area follows focus | our `fullscreenToasts.ts` does the same as an opt-in switch; this one can stay off |
| **Millennium Pages Integration** | "Plugins" / "Themes" in the Store menu (30 lines) | **BUILT** into ours (Settings > Library & Backup > "Plugins and Themes in the Store Menu"); that plugin can go off |
| **Auto Claim** (BambooFury, v2.1.0) | scans the store for 100 % off games, claims them from a hidden off-screen popup that loads the store page and calls `AddFreeLicense` / submits the form, toast after a claim, free weekends, modes Claim / Notify only, multi account | **rewrite as our own "Free Games" widget** (see below) |
| Global Launch Options | applies default launch options to every game while it launches, per-game exclusions | take the idea: per-game launch presets in Page Settings (very useful for non-Steam games: `-windowed`, `-novid`), plus a global default |
| Easy Restart / Reload | "Restart", "Reload UI", "Restart in dev mode" in the Steam menu | tiny, take: it also gives the `-dev` restart the user needs for testing |
| Browser History | URL-bar history of Steam's browser (not kept between sessions) | take with a fix: keep it between sessions, optional |
| Steam Librarian | auto-select a game on opening the Library, always open Game Details, hide "What's New", hide the "recommend" box, custom items in a game's menu (`<APPID>` / `<NAME>` placeholders), scroll-to-app, tray / Steam-menu Restart, mark non-installed, depot up/downgrade, screenshot download button, run a command or shut down when a download finishes, pause / resume all downloads | pick: auto-select, hide What's New / recommend box, run-command-after-download, pause all. Skip: depot downgrade (risky) |
| Collections+ | bulk add / remove to collections, random game from a collection (installed only), folders for collections, collection images | take the ideas: random pick, bulk edit, and auto-collections (see ideas) |
| Steam Share | "Share" on store pages: pick friends, send the store link | take a library version: "Share store link…" in the game's Manage menu |
| Valve Internal Enabler | turns on Steam's hidden Valve Internal menu (3 KB) | optional "Developer" switch in an Advanced section; low value |
| Change Window Params | system title bar, transparent windows, no min size | cosmetic, skip unless asked |
| DWMX, Office 2007 theme plugin | window backdrops / theme extras, need a supporting theme | skip (theme-bound) |
| Extendium | Chrome extensions inside Steam (SteamDB, Augmented Steam, uBlock) | leave as is, it is a platform; the store-side features of Augmented Steam / SteamDB come from it |
| HizSearch, CS.RIN Plus | a Chrome extension for Extendium / store links | our Links box already carries these sites |
| Auto Accept Custom Launch Arguments | skips Steam's "custom launch options" warning | leave off: it removes a safety prompt |
| Library Notes Enhancer | the user's own | stays |

### Auto Claim: what a better "Free Games" widget would do
Observed in its source: free items are found by a backend scan (`curl` through FFI / popen, `store.steampowered.com`), ownership by `appuserdetails` and `dynamicstore/userdata`, claiming by scraping the store page for `AddFreeLicense(subid)` in an off-screen popup (`SetBounds(-32000, -32000)`), notification as a Millennium toast. Weak spots: the DOM scraping breaks with every store redesign, an off-screen popup can flash or steal focus, errors are silent (its log file is empty), and the toast is the generic one. Ours would: use the store's `freelicense` POST from a store-origin context (the claim itself is one form POST), keep a visible history (what was claimed / skipped / failed and why), skip DLC / demos / soundtracks by type, show a "Free right now" list on a page of its own, use our toast with our sound plan (and the fullscreen handling), and support Notify-only per game type. Needs a decision on how often to scan and on the claim mechanism (hidden browser view vs. direct POST), and a test with a real free game.

## Ideas from the community pass (ranked by fit and value)

1. **"Add a game" wizard.** Drop a game folder or pick an exe: create the shortcut (`AddShortcut`, then flush it: see the gotcha about `SetShortcutLaunchOptions`), guess the Steam match, apply official art / open SGDB, run the emulator Set up, offer the launch options. Steam ROM Manager, Steam Bridge Builder, Playnite and Heroic all do a piece of this; nothing does all of it inside Steam. Biggest QoL for a library of 375+ non-Steam games.
2. **Save-game backup** (Ludusavi's idea). We already resolve save locations (PCGamingWiki + emulator folders) for "Open save location". Back those folders up per game with history, restore with one click; non-Steam games have no Steam Cloud. Ludusavi keeps a per-game mapping file, full / differential backups with retention, and a manifest that comes from PCGamingWiki, the same source we use.
3. **Free Games widget** (rewrite of Auto Claim, above).
4. **Collections tools**: random game (all or installed), bulk add / remove, and **auto-collections** from rules (Depressurizer and SteamLibraryManager sort by tags, genres, HowLongToBeat, achievements, with boolean combinations that Steam's own filters lack). We already give matched non-Steam games their Steam tags and features, so "Strategy", "Co-op", "Has achievements (tracked)", "Emulator set up" collections are cheap.
5. **HowLongToBeat on the play bar.** Two directory plugins (114 K and more downloads) and Augmented Steam show it; our Play Bar already has a stat system (Version, Size, Players, Achievements).
6. **Launch options per game / global** (Global Launch Options idea).
7. **Library health + config backup extension**: the Artwork Backup mirror pattern also fits `shortcuts.vdf` (already copied as a reference), collections / favourites (`userdata/<id>/config/cloudstorage`) and `localconfig.vdf`.
8. **Download helpers** (Librarian): pause all, run a command / shut down when downloads finish. Small and popular; Windows taskbar progress for downloads (a 124 K plugin) is another, probably through Win32 FFI from the backend (Auto Claim shows `CreateProcessW` works through FFI).
9. **Smaller**: RSS feed in What's New, Gifted games reminder (needs the store page once), "Share store link", Browser History, Easy Restart, Steam Deck compatibility badge for matched games (a public store endpoint; low value on Windows), game theme music (Decky has it; our sound pipeline exists).
10. **Not for us**: ProtonDB badges (Windows), CS2 / Dota / FaceIt / Leetify profile stats, depot downgrade, window styling.

## Things the other tools do that we should keep in mind
- Playnite: metadata from several sources, links cleanup, image-cache saver, game activity hooks on start / stop; the Ludusavi plugin always merges so one game's backup never overwrites another's.
- Decky: many plugins are CSS or sound replacements; Junk-Store adds Epic / GOG libraries into the Steam UI (the "equalize non-Steam entries" idea from another angle).
- Augmented Steam: per-game notes, owned / wishlisted highlighting, sorting everywhere, custom profile styles: store-side, covered by Extendium.
