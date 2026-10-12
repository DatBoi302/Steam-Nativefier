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

## OPEN WORK (round 12 done; user's words in `Docs/SteamPlugin.txt`)

Done in round 12 (all verified live except where noted):
- Save-location menu item now also appears on the **Recent Games box** (`capsuleAppId` in `libraryList.ts`: fiber prop `app`) and in the Manage menu of **uninstalled** games (anchor falls back to "Add desktop shortcut"). Unmatched non-Steam games now get PCGamingWiki lookup by exact page title (`opensearch`) plus the folder scan; sequel guard (`breathedge` must not match `breathedge2game`) and engine-folder skip (`Engine/Saved`).
- **News widget restyled to Steam's native Activity feed**: markup `AppActivityDay > h4.AppActivityDate + .Rule`, `PartnerEventMediumImage` cards (classes via `nat(name, 'AppActivityDay')`), grouped by day, type label from `#PartnerEvent_<type>`, capsule art; first 5 shown, rest behind "Show N more". Data now from `store.steampowered.com/events/ajaxgetpartnereventspageable` (`news.lua fetch_events`), falling back to the old ISteamNews path. Native comment/like counts are not in that response, so the rating bar is not replicated.
- Options discussed with the user: widgets for non-Steam pages (see the reply of round 12), Friends Who Play dropped (irrelevant for non-Steam games), native-game port of custom achievement sounds + `[Native | Non-Steam | Both]` settings re-design and a final settings polish pass are planned for later sessions.
- Achievement Road-map module: user wants to discuss later (`Docs/Achievements-Roadmap.md`).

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
