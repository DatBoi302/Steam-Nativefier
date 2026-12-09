# Self-healing native UI (the pattern, 2026-12-08)

Proven on "View My Achievements" for non-Steam games (`frontend/nativeAchievements.ts`). Use it for every place the plugin COPIES a Steam UI.

## The idea
Don't rebuild Steam's UI. Find where Steam's own component gets its DATA, give it our data, and open Steam's own component. Steam then draws
it (layout, classes, theme, animations), so every Steam redesign and every theme applies by itself. Our copy stays only as the fallback.

## Recipe (what worked)
1. **Find the data hooks.** `bundle_module.py --loc "<visible English text>"` -> localization key -> grep the bundle for the key
   (scratchpad `g.py` pattern: regex over `steamui/*.js`, print context). Read the component: which hooks feed it?
   Achievements: `T.iq / T.vG / T.dP` in module 17879 = react-query hooks.
2. **Find the store.** Steam uses react-query (TanStack) for newer pages. The client = a module export with `getQueryCache` +
   `setQueryData` + `invalidateQueries` (`MILLENNIUM_API.findModuleExport`, webpack scan as fallback). List keys:
   `qc.getQueryCache().getAll().map(q => q.queryKey)` after opening the native page on a real game. Older parts use MobX stores
   (`appStore`, `appDetailsStore`, `friendStore`, ...): same idea, different write.
3. **Copy the exact data shape** from a real game's cache entry (`qc.getQueryData(key)`). Watch types: achievements `schema.groups` must be an
   ARRAY (an object made the page render an empty frame: the select threw, `Dn` returned null). Diagnose an empty frame by walking React
   fibers from the empty element (`__reactFiber*`, `.child`/`.return`, `type.toString()`) to the component that returned null.
4. **Seed only what is ours.** Write only non-Steam shortcut ids (>= 0x80000000) so real games are never touched.
5. **Open Steam's own route / navigator** (`SteamUIStore.WindowStore.GetWindowInstanceFromWindow(win).Navigator.<Page>(id)`).
6. **Guard against refetch.** Subscribe to the query cache; when Steam refetches one of our keys (its servers know nothing about a shortcut id)
   put ours back. Mark our objects with a field (`__gpe: 1`): the cache copies data structurally, identity can't be compared.
7. **Skip identical re-seeds** (signature of the list): each write starts new derived entries keyed by update time.
8. **Verify, then fall back.** After opening, check our data is on screen (a known name in the page text) within ~3 s. If not: close it,
   open our own copy, and stay on the fallback until restart. Debug hook per module (`__gpeNativeAch.status/log/reset/force`).
9. **Test**: our game (non-Steam), a native game NOT at 100% (Halo MCC, not HELLDIVERS 2), refetch (`invalidateQueries`), forced failure
   (`force('off')`), and a real click (synthetic `.click()` does not open native pages). Then the same on a second theme.

## Inventory (2026-12-08): every place the plugin copies Steam UI
| Area (file) | Steam's own version | Verdict |
|---|---|---|
| Achievements page (`achievementsOverlay.tsx`) | `Navigator.MyAchievements` + query cache | DONE (`nativeAchievements.ts`); ours = fallback |
| Play bar Achievements stat (`playbarAchievements.ts`) | `MiniAchievements` (`kt`) reads the same `iq` summary query, no section gate | Convert: seeding alone makes Steam draw it (it doubled ours after the first page open: bug in 954f0c5) |
| Game-page Achievements section (`achievementsPanel.tsx`) | `Be` (module 71293 export `tm`), shown when `GetSections()` (app page class, method name unminified) has `"achievements"`; shortcuts get `["nonsteam","notes","screenshots"]` | Convert: wrap `GetSections` to add `"achievements"` for seeded shortcuts (POC rendered our 46 with Steam's hover cards and button) |
| Achievement hover card (`achievementHover.tsx`) | comes with Steam's section | Free with the section; ours stays for our panel/overlay |
| Toasts (`achievementNotify.tsx`) | already Steam's NotificationStore | Native already |
| Steam menu entries (`menuItems.ts`) | clones of the menu's own items | Native already |
| Friends compare (`friendsCompare.ts`) | Steam's page has "Compare", keyed `['achievements', id, 'user_achievements', friendSteamid]` | Candidate: seed friends' entries under the shortcut id from the matched game's data |
| About panel (`aboutPanel.tsx`) | `"info"` section, store data by appid | Research: what feeds it; seeding under a shortcut id may work like achievements |
| News (`newsPanel.tsx`) | partner-events store by appid | Research, lower value |
| Section frames (`ui.tsx` Section, links, emulator, news) | `u.nZ` section component (`feature`, `label`, `rightColumnSection`, `primaryAction`) | Candidate: render our content inside Steam's own section component |
| Play time / last played (`playbarPlaytime.ts`) | Steam's boxes read app details | Keep: ours only shows when Steam shows none; writing Steam's details store is riskier than it is worth |
| Version / Size / Players stats | none in Steam | Keep (stat-box classes resolved at run time) |
| Right-click menus (`cursorMenu.tsx`) | `showContextMenu` (separate popup window, slow, not at cursor) | Keep: deliberate |
| Tooltips (`tooltip.ts`) | Steam's tooltip component needs React ownership of each element | Keep |

## Where else to look (candidates, not yet checked)
- Achievement hover card (`achievementHover*`, `achtip_dump.js`): Steam's card component may take the same achievement data.
- Game page achievements section on the right column (Steam's `Be` component in the same module uses `T.iq/T.vG/T.dP`): it did NOT appear
  for a seeded shortcut (checked once); find what gates it (feature check) before relying on it.
- Friends compare, global achievements view, news / patch notes, play-bar items, context menus, tooltips, dropdowns, toggles: anything built
  by copying markup + hashed classes (`nativeClasses.ts` `nc()` groups) is a candidate.
- Settings-like controls: prefer Steam's exported components (DialogButton, Toggle, Dropdown) from `@steambrew/client` / webpack over copies.

## Themes
A theme restyles Steam's own components, so a native component is themed for free; our copies only follow a theme as far as they reuse the
same classes. Check each converted area on plain Steam AND Minimal Dark AND one more theme (`Docs/tools/cdp/themecheck.sh`; always end on
Minimal-Dark-for-Steam).
