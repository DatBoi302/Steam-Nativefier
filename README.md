# Game Page Enhancer

One Millennium (Steam Client Homebrew) plugin (as of 2026-09-24 -- see "History" below for why this used to be two). See [Project Plan.md](Project%20Plan.md) for the original spec, [Research and Rough Plan.md](Research%20and%20Rough%20Plan.md) for the narrative research/debugging log, and **[Docs/Millennium-Plugin-Dev-Notes.md](Docs/Millennium-Plugin-Dev-Notes.md) for the organized, topic-by-topic reference of everything confirmed working (read this first for any new Millennium plugin work).**

```
plugins/
  game-page-enhancer/   "Game Page Enhancer" -- the one active plugin (id: dev.hudock.gamepageenhancer)
  notes-enhancer/       retired 2026-09-24 -- source kept for history only, see below. Do NOT build/deploy this folder.
```

Scaffolded from [SteamClientHomebrew/PluginTemplate](https://github.com/SteamClientHomebrew/PluginTemplate) (own `millennium.toml`, `backend/` Lua, `frontend/` TSX, `webview/` TS).

## ⚠️ Action needed before testing: disable the old `dev.hudock.notesenhancer` plugin

The merge (below) means `game-page-enhancer` now ALSO contains the Notes
chunk-patch and the Custom Link Buttons panel that `notes-enhancer` used to
provide on its own. Both plugins are currently still enabled
(`millennium/config/config.json` lists both `dev.hudock.notesenhancer` and
`dev.hudock.gamepageenhancer`). Running both at once will very likely:
- inject **two** Custom Link Buttons panels on every game page, and
- apply the **same regex chunk-patch twice** to the Notes preview component,
  which could double-wrap the patched code and break Notes rendering
  entirely rather than just looking redundant.

**Disable or uninstall `dev.hudock.notesenhancer` via Millennium's own
plugin list before testing this build.** Its data (`presets.json` under
`millennium/plugins/dev.hudock.notesenhancer/`) is migrated automatically
into the merged plugin's own store on first load if the merged plugin's
own store is still empty -- so disabling the old one first is safe, nothing
needs exporting/importing by hand. The old plugin's `.star` file and data
folder are left untouched on disk (not deleted by this session) in case
anything needs to be checked against it.

## Tooling note

The workflow, CDP live-verification scripts and gotchas for this kind of work are captured in the `millennium-plugin-dev` Claude skill (`~/.agents/skills/millennium-plugin-dev`, packaged at `~/.agents/.skill/millennium-plugin-dev.skill`).

## v0.2.0 -- settings polish, achievements overhaul, library list (2026-10-09)

- **Settings:** own drop-down (`Select`) that closes on outside click / Esc / window blur (Millennium's stayed open); "Add a Link" moved to the top of Link Buttons; Title Case everywhere; clear (x) button on the AppID / search / filter inputs (clearing never deletes a match by itself -- Enter on an empty box or "Unmatch" does); the hover "Use" label is now an accent pill with a sliding highlight bar.
- **Library list:** non-Steam games whose exe no longer exists are greyed exactly like uninstalled Steam games (skin colour, via the `Uninstalled` class pair). Checked at start, on opening a game, every ~90 s and from General & Backup ("Check Now"; switch to turn off). "Not installed" badge on the Games tab cards.
- **Achievements:** real totals + names + descriptions + icons + global rarity from Steam's key-less `IPlayerService/GetGameAchievements` (cached 14 days; Achievement Watcher's schema is the offline fallback) -- fixes "2 / 2" with broken pictures for CODEX/RUNE games (those saves only list *unlocked* ids). Icons now load from `shared.cloudflare.steamstatic.com/community_assets/...` (the old `steamcommunity/public/images` URLs fail in Steam's browser for every host). Many more save locations (OnlineFix, EMPRESS, SKIDROW, RLD!, 3DM-style, every folder Achievement Watcher watches, the game's own folder), extra folders in settings, and a per-game location field in the gear panel / "Change location" on the section. Hidden achievements keep their description secret until unlocked; All / Unlocked / Locked filter.

### v0.2.0 follow-up 6 (2026-10-10, round 10)

- **Open Save Location** in Steam's game menu (right-click a game, or the gear -> Manage), for Steam and non-Steam games: paths from PCGamingWiki that exist on this PC, plus achievement-emulator save folders for matched games. Switch in Settings -> General.
- **Size on Disk** now shows on non-Steam game pages (it was hidden by Non-Steam Playtimes' stylesheet; the plugin marks the box so both coexist).

### v0.2.0 follow-up 5 (2026-10-10, round 9)

- **Fixed: Community Hub / Discussions / Guides buttons** (Open in Steam) used wrong `steam://url` routes (a screenshot page / nothing); now the same routes Steam's own row uses.
- **Notification sound rework** (Settings -> General): "Use a File Path" switch; Notification Sound list = Steam (default) / None / every file in the plugin's `custom_sounds` folder, with Scan, Play and Open Folder; exactly one sound plays (Steam's is muted while a file is chosen); optional replacement of the sound of Steam's *other* toasts.
- **Game icons are remembered** (Settings -> Library List): non-Steam games keep their list icon after the exe is gone.
- **NEW chip** tracks what you have seen (per game), clears after viewing / on click, choice in Settings -> News.
- Shorter tooltip on the uninstalled Play button.

### v0.2.0 follow-up 4 (2026-10-10, round 8)

- **Tooltips**: no more fly-in from the top-left corner; they appear centred under the element (the skin's `position:absolute` + `transition` on Steam's tooltip class is overridden).
- **Achievement toast**: the artwork now fits the toast's icon slot; the Settings "Test" toast carries a sample trophy icon.
- **Custom notification sound** (Settings -> General): point it at your own mp3/wav/ogg (up to 1.5 MB), Play button to preview, volume slider. Steam's sound is muted while a custom file is set. No sound is bundled.
- **Uninstalled Play button**: the skin's square-to-circle hover morph animates again; the hover ring stays red.

### v0.2.0 follow-up 3 (2026-10-10, round 7)

- **Load smoothness**: the page flags (`data-gpe-ns / -hide-notice / -hdr / -missing-page` on `<html>`) are set from the router's own history callback before Steam renders the page, so Steam's "information unavailable" box never flashes, the taller header is there from the first frame and the red Play button is styled immediately. App-page handlers wait for the new page DOM; injected sections fade in; News is cached for the session (revisits show instantly).
- **Native tooltips** (Steam's `TextToolTip`: accent text, acrylic, 13 px) and far fewer of them; **right-click menus** (links, news, about) open instantly **at the cursor** in the skin's menu look.
- **Uninstalled non-Steam games**: red, not-allowed "not installed" Play button (no hover glow, own tooltip), Steam's download arrow replaced.
- **Filters**: matched games also get their store *genres* as tags (RetroSpace is "Indie" on its store page but its top-20 tags lack it), so Steam's Tags filters match what the store says.
- **Achievements**: Global tab greys locked icons, hidden ones are the native "?" tile; "Save Location" panel lists every save found as selectable blocks; **Steam-style "Achievement Unlocked" toasts** while a matched game runs (Settings → General).
- **News**: posts in a script you don't read (Cyrillic, CJK ...) are filtered out.
- **Header**: the logo keeps its size when the header grows (switch "Scale Logo With Header").
- **Settings polish**: own slider (the Millennium one collapsed), tinted bulk buttons, sticky bulk bar, Shift+click range select, progress counts, accent section titles, row hover; simple "Name" / "Link" placeholders everywhere.
- **Memory**: the Lua backend collects garbage after every call (heap stays ~250 KB; it used to show 1-3 MB of garbage in Millennium's plugin list).

### v0.2.0 follow-up 2 (2026-10-09, round 6)

- **Achievements page now measures identical to Steam's**: blurred + dimmed backdrop (same blur/brightness as Steam's), 20 px side margins (a missing literal `_TabContentsScroll` class was leaving 54 px of padding), 88 px row pitch (76 on Global), 28 px Steam avatars on the Global header and friend comparison (Steam's own avatar markup), 88 px compare rows. A click anywhere outside the page (also on the games list) closes it. The jelly tab highlight is gone from this page (Steam has none); the tab slide gained a soft fade.
- **Game page achievements**: still-hidden achievements no longer show as icons; they only add to the `+N` chip, like Steam.
- **Taller artwork header** on non-Steam pages (Settings > General > Game Page): height blends between Steam's non-Steam default (24vw) and a real game's header (544 px at 1920 wide); slider -100..100, 100 = native max.
- **Steam tags and features for matched games** (Settings > General > Library List, on by default): a matched shortcut gets its match's tag ids and feature categories (Single-player, Co-op, Controller support ...), fetched key-less from the Steam store (batches of 20, cached 30 days), so Steam's own filters and dynamic collections include it.
- **Library list**: an uninstalled non-Steam game's Play button shows a faded play triangle (not the download arrow) with "Not Installed".
- **Settings**: whole game card is the multi-select target; "Matched" / "Unmatch" never changes width; jelly switch knob, jelly tab underline, check-pop; the About panel no longer shows a price; the green fill inside the drop-down check mark is fixed (a skin's svg `path` fill).

### v0.2.0 follow-up (2026-10-09, round 3)

- **Achievements, 1:1 with Steam:** section and page are built from Steam's own markup and classes (`nativeClasses.ts`); hover card (flips near edges, gold rare %, progress bars), rare glow in both places, "Locked Achievements" list, a single "Hidden Achievements" row, Global tab (bars, %, checkmarks, spoiler click), friend comparison (only when friends own the game; two unlock dates / progress bars per row), native tab slide + jelly tab highlight, left/right column setting (also a Left|Right switch in the gear panel).
- **Library:** missing non-Steam games are also marked uninstalled in Steam's own data (the Installed filter leaves them out, the page shows "Not Installed"); the full check runs in small slices (no UI freeze) and shows progress.
- **Settings:** Games tab can multi-select games (Match / Unmatch / Exclude / Include) and filter by No Match / Excluded / Not Installed; the "Matched" tag turns into a red "Unmatch" on hover; drop-downs are instant in-window lists in the skin's menu look; native-looking tooltips; separate click defaults for Steam-page buttons, Links and News; About developer / publisher / genre names are links; the gear panel shows the Steam match above the links.
- **Heads-up:** Steam Librarian's "Check shortcuts exist" option freezes Steam for about a minute after every UI reload (it loops over every shortcut on each `/library/home` visit) — this plugin does the same job in slices and caches it, so that option can be switched off.

### v0.2.0 follow-up (2026-10-09, round 2)

Library scan no longer runs on a timer (start-up + "Check Now" + a one-game check when you open it; last result cached so dimming is instant); Achievements rebuilt in Steam's own markup (right column by default, left optional) with a native-style "View My Achievements" page (tabs, search, rarity, unlock times) and no on-page "Change location"; separate left-click defaults for the Steam-page row and the Links box; drop-downs use Steam's own context menu (skin inherited, closes on outside click); placeholders drawn by the plugin (skins hid `::placeholder`); no more "No games found" under a matched game.

## v0.1.0 -- ship pass (2026-10-08)

Type-ahead game search (match card + Games tab); native-complete links row (Points Shop, Workshop, Market, Support, DLC when applicable); About gains reviews / price / Metacritic; Achievements section from Goldberg/GSE/CODEX/RUNE saves (+ Achievement Watcher schema); `{underscore}` token; descriptive placeholders; Esc closes the gear panel; Reset-preferences + version in settings; noisy store results ranked down.

## Round 7 (2026-10-08)

Native-style info button (toggles About) next to the favourite heart; reformatted Add-a-link (name+Add / URL / token chips / live preview); "All plugin settings" beside the cog; built-in links can't be removed; official-name swap removed; extra opt-in built-in links; dead GetAppList fallback removed.

## How a game gets matched (non-Steam -> Steam AppID)

1. On the first visit to a non-Steam page with no match, the backend searches Steam's store (`storesearch`) for the shortcut's display name, scoring candidates by normalized-name similarity (edition suffixes stripped, roman numerals folded, punctuation ignored). >= 0.9 confidence is applied automatically.
2. If that misses, it also tries names derived from the shortcut's exe / install-folder name.
3. Anything below the threshold is shown as candidates; the user can pick one, paste a store link / AppID, or search by another name. Failed guesses are remembered for 3 days.

## Round 6 (2026-10-08) -- pending live verification

Open-in-Steam now uses `MainWindowBrowserManager.ShowURL` (verified); account-folder detection fixed (RPC bridge number-parsing bug); gear panel rebuilt (compact buttons, hover/focus feedback, animated open/close, cog icon, match card with paste-a-link, token chips, URL-first Add form); About/Links hosts are now the native elements (theme inheritance); news rows keep bold on hover; `{plus}` token; settings Games tab is a grid of cards.

## Round 5 (2026-10-07) -- pending live verification

Left-click default is now a setting, right-click opens a context menu (open in Steam / browser / copy link); On/Off toggles replaced by switches; Links/News headers copy native header classes; news links fixed; update detection widened; Nexus via Nexus's own game list (`{nexus}`); About panel + NEW badge + official Steam names; steam-id detection fixed; "All plugin settings" opens this plugin's page; Links-box scope setting; per-game gear trimmed.

## Round 4 (2026-10-07) -- pending live verification

- Custom links moved to a "Links" box at the top of the right column (3-column grid, configurable), with a gear for per-game toggles, adding links, and correcting the Steam match from the game page.
- Non-Steam pages with no match now show a "Find this game on Steam" panel instead of nothing; Steam's own "information unavailable" box is hidden (toggle in settings).
- News & Updates no longer overlaps the right column; items open via `steam://openurl`; "All news" link added.
- Native-style row gains Support, and DLC when the game has DLC. Nexus link fixed (`/games/{compact}`); CS.RIN.RU added as a built-in.
- Removed the unused `[webkit]` entry (it made Millennium reload store/community pages).

## Round 3 (2026-10-06) -- what changed, all pending live verification

- Link row moved to sit directly under the play bar (same place as a real game's row) and rebuilt to match the native markup exactly (no `.BasicUI`) -- aimed at both the "not in line" and "not themed" reports.
- New: **News & Updates** section for non-Steam games (patch notes / official news / everything; settings tab).
- Settings panel rebuilt as four tabs with compact rows.
- Nexus Mods preset fixed (see dev notes); template filling now replaces every token.
- AppID guessing also tries the shortcut's exe / install-folder name; manual Guess bypasses the failed-guess cooldown; "Match all missing" bulk button.
- Found that `npx tsc` is not TypeScript -- earlier "clean" type-checks were unverified (now genuinely passing via `node_modules/.bin/tsc`).

## Status as of 2026-09-24

- **Store Page / Community Hub / Discussions / Guides row** (non-Steam
  library entries with a resolved AppID): positioned like a native section
  -- confirmed live. Left-click navigates in-window via `SteamClient.URL.
  ExecuteSteamURL("steam://url/...")` -- **confirmed live, good**.
  Right-click opens the OS browser -- **confirmed live, good**. Middle-click
  previously did nothing; now wired to always force a floating Steam popup
  via `SteamClient.WebChat.OpenURLInClient` -- **not yet live-tested**.
  Previously only ever appeared for one specific shortcut (the only one
  that had been manually guessed) -- **fixed**: visiting any non-Steam page
  with no override now auto-triggers an AppID guess, with a server-side
  cooldown on repeat failures so an unguessable shortcut doesn't get
  re-queried against the store-search API on every visit.
- **Custom Link Buttons** (preset/user-defined quick-link panel, every
  game's page): previously all three clicks (L/R/M) ended up opening the OS
  browser regardless of setting -- root cause was calling `window.open(...)`
  on the wrong window/document realm (Steam's own equivalent code resolves
  the window from the clicked element's own document, not the ambient
  `window` global -- see dev notes). Fixed, and switched to
  `SteamClient.WebChat.OpenURLInClient` (the same API backing "click a link
  in Steam chat", confirmed Steam-native popup behavior) as the "steam"
  method for links with no `steam://` equivalent. **Not yet live-tested
  since the fix.**
- **Theming**: still unresolved. Ruled out two prior theories this round
  (theme CSS not loaded into the library document; stale/mismatched class
  hashes) via static analysis -- both are confirmed NOT the cause. See dev
  notes for the narrowed remaining hypotheses; needs live CDP access to
  settle (Steam wasn't running in `-dev` mode this session).
- **Notes fix** (a note's own embedded links render as real, clickable text
  in the collapsed library preview): unchanged, confirmed working.
- **AppID guessing**: `http` Lua module confirmed real; store-search is the
  primary source, with a lazily-fetched, disk-cached `GetAppList` exact-match
  fallback for delisted/region-blocked apps; name normalization now strips
  common edition suffixes and folds roman numerals.

## History: from two plugins to one

**2026-09-19**: the quick-link-buttons idea originally appended preset
links directly into the Notes preview. Live feedback: this made editing a
note "nearly impossible", since the collapsed preview is *also* the click
target that opens the note editor. Reverted; rebuilt as "Custom Link
Buttons", its own dedicated button panel, shipped as a second, separate
Millennium plugin (`dev.hudock.notesenhancer`) reusing game-page-enhancer's
DOM-injection pattern.

**2026-09-24**: merged back into one plugin (`dev.hudock.gamepageenhancer`)
per direct user request -- one plugin to install/manage, not two. The two
feature panels (native-style Store/Community row, Custom Link Buttons) stay
visually separate on the page; only the install/settings/backend storage
were unified. See `backend/rpc_functions.lua`'s `migrate_legacy_
notesenhancer_presets()` for the one-time data migration, and `Docs/
Millennium-Plugin-Dev-Notes.md` for why two of the cross-file
`window.__global` bridges this merge removed were worth removing (one of
them -- the `{label,href}` vs `{name,url}` mismatch -- was the exact cause
of a real bug earlier in the session).
