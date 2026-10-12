# Handoff — Game Page Enhancer (written 2026-10-11, end of round 10)

Read this, then `README.md`, then load the **`millennium-plugin-dev`** skill (workflow, CDP toolkit, recipes, gotchas). The user's CURRENT feedback is `Docs/SteamPlugin.txt` (re-read it every round; its questions need answers in your reply). Persistent memory: `~/.claude/projects/D--Code-Projects-Steam-Plugins-Game-Page-Enhancer/memory/`.

## Who / how
- User (John) iterates in rounds: they run the build in their real Steam, write a feedback file (bullets, screenshots, pasted Millennium logs), you fix, verify live, reply. Detail-oriented about visuals; goal is "as close to native Steam as possible, inheriting their Millennium theme (Minimal Dark)". Welcomes extra improvements but wants concise answers, a clear split of *verified* vs *needs your eyes*, honest statements of what is unproven.
- Never modify their custom artwork or shortcut names (they have VHS-style custom grid/hero/logo art on every non-Steam game). Features that touch their data are opt-in. Third-party code (achievement emulators etc.) must never be bundled with a public build (see `Docs/Achievements-Roadmap.md`).
- Windows 10, PowerShell 7. Commits only when asked/at a checkpoint (they have approved commits so far); end messages with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## State
- Plugin `dev.hudock.gamepageenhancer` v0.2.0, source `plugins/game-page-enhancer/`. Last feature commit: round 10 `2f95316`; the 2026-10-11 cleanup/handoff commit follows it (`git log`). Everything is built and live-deployed in the user's Steam.
- What exists: see README (features, module map). Rounds 1-10 detail: `Docs/Millennium-Plugin-Dev-Notes.md` (long, historical, partly superseded: the skill's references are the distilled version), `Docs/archive/` (finished feedback rounds Todo*.md with their screenshots, old plans, old README).
- Build/verify: `cd plugins/game-page-enhancer && bun run build` (compiles AND live-deploys; backend restarts for ~10 s), `node_modules/.bin/tsc --noEmit -p .` (never `npx tsc`), `python ~/.claude/skills/millennium-plugin-dev/scripts/lua_check.py backend`. Live: `scripts/cdp.py` (eval), `cdp_input.py` (screenshot + trusted mouse), `frames.py` (timed frames). If the backend crashes ("Not our finest moment" dialog) press **Restart Plugin** in it (`cdp_input.py click`).
- Debug globals (call over CDP in `SharedJSContext`): `__gpeAchWatch(shortcutAppid)` (pretend a matched game started: watches its save file), `__gpeAchTest()` (test toast), `__gpeCaptureIcons()` (scroll the list once, remember icons), `__gpeScan`, `__gpeStoreMeta`, `__gpeOpenAch`, `__gpeFind(pred)`. localStorage keys all start `gpe-` (icon cache `gpe-icon-cache-v1`, missing-exe cache `gpe-missing-cache`, news seen `gpe-news-seen`, sound prefs `gpe-ach-sound-*`, `gpe-notif-sound-scope`).
- Deployed data lives in `<Steam>/millennium/plugins/dev.hudock.gamepageenhancer/` (overrides.json, presets.json, ach_schema_*.json, savedata_cache.json, `custom_sounds/` = where the sound list reads from; the source-tree `plugins/.../custom_sounds` is only the user's staging copy, git-ignored).
- Other installed plugins interact with ours: Non-Steam Playtimes (`data-nsp`), Size on Disk, Steam Librarian (its start-up scan stalls Steam ~1 min after every UI reload: not our bug), SteamGrid/C+ buttons (insert late and shift the gear). The old `dev.hudock.notesenhancer` is retired; it must stay disabled.

## OPEN WORK (round 13 done; user's words in `Docs/SteamPlugin.txt`)

Done in round 13 (verified live over CDP with real input unless noted):
- **Collapsible widgets** (`widgetCollapse.ts`): every `.AppDetailsSection` (native and ours) folds to its header; chevron only on hover / while moving, flips with overshoot, title "breathes"; body animates (height+padding+margin+opacity, Web Animations); state in `data-gpe-collapsed` on the section. Toolbar button (chevron pair, before the heart) folds / unfolds all, staggered. Persistence per game: `prefs.ts` (`getCollapsePersist` global default On, `getPagePersist` default/on/off per game, `gpe-collapse-state`). Settings: General tab "Default Widget State Persistence"; per game: Links gear panel "Widgets on this page". Off = state lives only for the current visit.
- **Community Content widget on matched non-Steam pages** (`communityHub.tsx`): renders Steam's OWN component (found by webpack module scan, prop `appid` = matched AppID); toggle in General settings.
- **News**: cards open Steam's native article popover (router state `event_to_show`, see the skill's native-ui.md), comments / likes bar like native (shows on hover; counts from the events feed), "Load N more (M left)" with rising rows + "Show less", cap raised to 50 (setting "Maximum Posts", default 15). Shared pieces in `activityFeed.tsx`. Native pages need no "load more": their Activity already loads everything while scrolling.
- Save-location menu item now also in the Manage menu of uninstalled NATIVE games (anchor "Hide this game").
- **Dropdown-not-closing issue (not our plugin):** reproduced in a game's Properties window (our plugin injects nothing there); it disappears when the Minimal-Dark-for-Steam theme's `webkit.css` (imported by its `libraryroot.custom.css`) is not loaded. Narrowed to the last rules of that 540 KB file (around the `ContextMenuAutoFocus` / `DialogDropDown:hover` block) but no single rule override fixed it. Report it to the theme author or test with the theme switched off.

Next (user): Achievement road-map module ("simple install button", user has questions), settings review / reorganisation + [Native | Non-Steam | Both] for features like custom achievement sounds. Ideas still open: Quick Actions row, Time to Beat, store snapshot.

### Deferred ideas (from the user, not scheduled)
Widget ideas ranked earlier: quick actions for non-Steam games (open install folder, copy exe path), store snapshot (Deck status, reviews, price), time to beat (HowLongToBeat, unofficial). Tag-filter results populate gradually (Steam builds them; caching would help, low priority). News section visual polish vs. native left column. Settings/gear reorganisation once features settle. Possibly absorbing Non-Steam Playtimes / SteamGrid Boop features ("stepping on toes": discuss first). Optional separate download for achievement injection (gbe_fork / Achievement Watcher, LGPL-3.0; never bundled). Custom-sound ideas (per-rarity) in `Docs/Achievements-Roadmap.md`.

## Facts that cost hours (full list: the skill's `references/gotchas.md` and `recipes.md`)
- `steam://url/<Route>` names must be Steam's own (`GameHub`, `GameHubDiscussions`, `GameHubGuides`, ...); wrong ones open a screenshot page or nothing.
- Lua: `local fs = require("fs")` (not a global); an uncaught error in an RPC can crash the backend; no `utf8` library; no `>>`/`&`; return `json.encode({...})` objects; GC wrapper keeps the RAM badge small.
- Toast sound = `sound` (0 silent), Millennium drops `playSound`; toast logo slot 44x44.
- Skins restyle Steam classes: inline `!important`; page flags from `m_history.listen` before React renders; two play bars on library pages; menus are in-window `.LibraryContextMenu`.
- Tooling quirks: bash heredoc python halves backslashes (use the Write tool for scripts, `chr(92)`); the Read tool shows one extra leading tab; a hook redirects `curl` (use a Python script) and blocks long `sleep` chains (use a background command / Monitor).
- Windows-MCP `Screenshot(display=[0])` shows toasts and menus; `cdp_input.py shot` only the main window.

## Suggested skills
- `millennium-plugin-dev`: invoke at the start (yes, every session on this project). It carries the CDP scripts used above.
- `skill-creator`: only when updating that skill (validate with `scripts/quick_validate`, package to `~/.agents/.skill`, sync `~/.claude/skills` AND `~/.agents/skills`, note `~/.claude/skills/skill-creator` is a symlink to `~/.agents/skills`).
- Nothing else is needed; keep answers short.

## Kickoff prompt for the next session
"Read Docs/Handoff.md and Docs/SteamPlugin.txt, load the millennium-plugin-dev skill, then work through the open items in order. Verify live with screenshots, split verified vs. unverified in your reply, and commit when a round is done."
