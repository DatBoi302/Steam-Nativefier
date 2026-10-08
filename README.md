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
