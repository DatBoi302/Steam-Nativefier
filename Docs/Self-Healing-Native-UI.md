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
| Play bar Achievements stat (`playbarAchievements.ts`) | `MiniAchievements` (`kt`) reads the same `iq` summary query, no section gate | DONE: seeding draws it; `playbarHost` drops ours while Steam's box is anywhere on the page (Steam draws it only in the in-page bar, not the sticky header) |
| Game-page Achievements section (`achievementsPanel.tsx`) | `Be` (module 71293 export `tm`), shown when `GetSections()` lists `"achievements"`; shortcuts get `["nonsteam","notes","screenshots"]` | DONE: `GetSections` wrapped at start (adds it for seeded shortcuts), page re-rendered, checked by our icon URLs on the page; ours for left column / pending / partial lists or when the check fails |
| Achievement hover card (`achievementHover.tsx`) | comes with Steam's section | DONE with the section; ours stays for our panel/overlay |
| Toasts (`achievementNotify.tsx`) | already Steam's NotificationStore | Native already |
| Steam menu entries (`menuItems.ts`) | clones of the menu's own items | Native already |
| Friends compare (`friendsCompare.ts`) | Steam's page: `['FriendsGameplayInfo', viewer, id, true]` (plain object) + `['achievements', id, 'user_achievements', friend]` | DONE: both seeded under the shortcut id from the matched game (friends' unlocks filled when Steam asks for them) |
| About panel (`aboutPanel.tsx`) | `"info"` section, store data from `CStoreItemCache.m_mapApps` | NO: tried (store item aliased + `"info"` listed): Steam renders its fixed "unavailable because it is a non-Steam game" text for shortcuts. Keep ours |
| News (`newsPanel.tsx`) | Steam shows news inside its Activity feed (`"activity"` section), fed by its partner-event store, not the query cache (no news key on a real game's page) | Later: own research pass; feeding a MobX event store under a shortcut id is a different technique |
| Section frames (`ui.tsx` Section: Links, Page Settings, Emulator, News, Game Info, Find on Steam, About this game, our Achievements fallback) | Steam's section module (2026-12: `nZ` section = `memo(observer)`, `l_` body, `Zt` highlight) | DONE (`nativeSection.tsx`): found by the module's shape (a function naming `BodyGutter` + one memo export), our content in Steam's section + body; each section checks its own markup after mount, a throw / null / odd markup latches the copied markup (`CopiedSection` in ui.tsx) until restart. `__gpeNativeSection.status/log/force('off'\|'on'\|'auto')/reset`. Native vs forced copy, per section, pixel-identical apart from the blurred backdrop behind translucent panels: System Shock (Links, Page Settings, Emulator, News, Game Info) + Halo MCC (Links, Page Settings) on plain Steam / Material / Minimal Dark (`Docs/Images/native-sections-*-2026-12-08.png`); Find on Steam + About this game on an unmatched shortcut (Assetto Corsa Content Manager, Minimal Dark). Halo's Game Info sits under Steam's endlessly loading community feed: not captured. Also checked live: fold/unfold, real typing + Backspace + Esc in a Page Settings field (same as the copy, no back-navigation), `test('null'\|'throw')` latch and `reset()`. Not checked: gamepad focus. Not converted on purpose: `achievementsPanel.tsx` (the fallback of Steam's own Achievements section), `linksRow.tsx` (row variant without a header), `activityFeed.tsx` (only list items inside News) |
| Play time / last played (`playbarPlaytime.ts`) | Steam's boxes read app details | Keep: ours only shows when Steam shows none; writing Steam's details store is riskier than it is worth |
| Version / Size / Players stats | none in Steam | Keep (stat-box classes resolved at run time) |
| Right-click menus (`cursorMenu.tsx`) | `showContextMenu` (separate popup window, slow, not at cursor) | Keep: deliberate |
| Tooltips (`tooltip.ts`) | Steam's tooltip component needs React ownership of each element | Keep |

## Learned on the game page (2026-12-08)
- The app page is a class component whose `GetSections(overview, details)` (unminified) decides which sections render; wrap it once at plugin
  start (`proto.__gpeOrigSections` keeps Steam's own across hot reloads) and return a memoized Set, or the columns re-render each time.
- A page rendered before the wrapper is found by walking React fibers up from `[class*="AppDetails"]` to the `stateNode` with `GetSections`;
  `forceUpdate()` it after seeding.
- Verify with data only we have (our icon URLs as `img[src]` outside our own UI): language-free.
- The page has two play bars (in-page + sticky header); Steam draws `MiniAchievements` only in the in-page one.
- Not everything is data-driven: Steam's About ("info") renders a fixed non-Steam text for shortcuts whatever the store cache holds.
- Steam's presentational components can simply be RENDERED from our own `createRoot` (same React instance): the section component needs no
  gamepad nav tree or page context. Its source is hidden behind `memo(mobx observer)`, so find it through its plain-function siblings.
- Steam's section header wraps only a STRING label in `.LabelText`; pass a richer title already wrapped (fold keys and header CSS read
  `.LabelText`). It returns null offline unless `availableOffline`, and when the `feature` is parental-blocked (default 0 never is).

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
