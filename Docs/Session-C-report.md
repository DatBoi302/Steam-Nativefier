# Session C report: art, overlay, menu, stats card

All five items are written. `tsc --noEmit` and `lua_check.py` are clean. Nothing was built or deployed.

## Built, by file

| Item | Files | What |
|---|---|---|
| 1 Live icon refresh | new `appOverviewRefresh.ts`; `artwork.ts` (`showShortcutIcon`) | Copy of the overview into `appStore.m_mapApps` (`icon_data` / `local_cache_version`), kept through `InitFromProto` and `set`, undone in `onDismount`. Only icon changes are hooked. Capsule/hero/logo go through Steam's own `SetCustomArtworkForApp` and I assumed (did not test) that Steam redraws those itself. |
| 2 Steam game icons | new `backend/steamicon.lua`, `steamIcon.ts`; 3 RPCs in `rpc_functions.lua`; `artworkPanel.tsx` (Choose picture… / Restore); `artwork.ts` (SteamGridDB icon on a Steam game) | Backs up `librarycache/<appid>/<icon_hash>.jpg` (the one file Steam shows; matched on 60/60 sampled games) and any existing grid icon to `<plugin>/steamicon_backup/<appid>/`, verified, with a manifest written before any overwrite. Reset restores byte for byte. |
| 3 Overlay | new `overlayAchievements.ts`; 1 patch in `main.lua`; export `seededAchievements` in `nativeAchievements.ts` | Toolbar `buttonVisible`/`buttonDisabled` hooks, `appDetailsStore.GetAchievements` summary (running shortcuts only), seeds on game start, served patch lets Game Overview draw. No jsx hook needed. |
| 4 Context menu | new `nativeMenu.tsx`; 1 patch in `main.lua`; `saveLocation.ts`, `pageButtons.ts` skip their copies | Open save location, Browse SteamGridDB…, Stylize capsule… |
| 5 Date added | new `dateAdded.tsx`; one line in `playbarHost.ts`; `box` exported from `playbarPlaytime.ts` | A normal play-bar stat: both rows, last by default, hidden from Settings → Play bar. |

`index.tsx`: imports, two start calls, and a new `onDismount`.

## Visible changes to confirm with the owner
- With the menu patch live, the three entries sit in the **top level** of the game menu, after Manage, not inside Manage. "Page Settings…" and "Adjust Logo…" stay in Manage. If the patch stops matching, everything is where it was.
- The native "Open save location" does not grey itself out when none is known; choosing it says so.
- **Date added is Steam games only.** Shortcuts have `rt_purchased_time` 0 (all 627) and `shortcuts.vdf` has no add date. We could record first-seen dates for newly added shortcuts: owner's call.

## Checked
- Live (throwaway shortcut, removed): the real `appOverviewRefresh.ts` code swaps the icon, `GetIconURLForApp` returns it, it survives a Steam update (rename), restore leaves no own properties. `SetShortcutIcon` alone did not update `icon_data` (on a notepad shortcut that had none to begin with).
- Live (in memory only, on one real Steam game, then restored): the Steam-game refresh path changes the icon URL and the list row still draws. `local_cache_version` is a bitmask of cached assets: only its upper 16 bits are bumped (a timestamp, as SGDB does, made the icon disappear).
- Live (read-only): the overlay resolver predicate finds the toolbar config; `GetAchievements` returns `nTotal: 0` for a seeded shortcut (hence the hook); Steam's label is "Added"; Steam-game list icons load from `/assets/<appid>/<hash>.jpg?c=<local_cache_version>`.
- On disk: each of the three `main.lua` regexes matches `sp.js` exactly once.
- Offline: `steamicon.lua` against a fake Steam folder: set twice, reset byte-identical, user's grid icon restored, bad input refused.

## Not verified (needs a deployed build): steps
Served patches need a Steam restart (or UI reload) after the build.

1. **Menu:** right-click a game in the list. Expect the three entries once each, after Manage; none duplicated inside Manage. `__gpeNativeMenu.status()` → `renders > 0`, `lastError ''`. Try each entry, and the gear menu on a game page. Check keyboard navigation through the menu. Watch the **first** right-click after a UI reload for duplicates (the fallback's check for native entries is a point-in-time DOM query).
2. **Overlay:** `__gpeOverlay.status()` → `toolbar: true, details: true`. Start a matched non-Steam game with achievements, Shift+Tab: Achievements and Game Overview buttons show; both windows draw. Quit: `running` empties. If something is missing, `__gpeOverlay.status().calls` (0 = Steam never reached the hook) and `__gpeOverlay.log()` say where. While it runs, also open that game's library page: the play bar must still show exactly one achievements box (`GetAchievements` is overridden for running shortcuts). Watch for the toolbar not updating if the overlay is opened within a second of launch.
3. **Shortcut icon:** on a throwaway shortcut, apply a SteamGridDB icon: the list updates at once.
4. **Steam icon** (writes a real game's icon: ask the owner which game, or use a free one): artwork panel → Icon → Choose picture… → list updates (`__gpeIconRefresh.status()`); Restore → original back. The file picker in Steam's window, and whether Steam keeps our file after a restart, are untested.
5. **Date added:** open a Steam game page: card last in the play bar and in the sticky bar; Settings → Play bar lists "Date added" under Steam games and hides it. `__gpeDateAdded(appid)`.
6. Disable the plugin: no console errors, overlay buttons hidden again for shortcuts.

## Risks / merge notes
- `steamicon.lua` uses the usual `PLUGIN_DIR` line: Session A's `paths.lua` should treat `steamicon_backup/` as **user data**.
- `nativeAchievements.ts` (Session B): only the added export.
- `index.tsx` gains `onDismount`; Session A also edits this file.
- The overlay's playtime figure is not patched (Cartridges does); Steam's own number shows.
- JPEG has no transparency: Steam-game icons are drawn on a dark square.
