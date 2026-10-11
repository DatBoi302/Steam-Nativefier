# Session context (written 2026-10-09 before a context compaction)

Read this first after compaction, then `memory/project_game_page_enhancer_state.md`, `README.md` (v0.2.0 sections), and the newest rounds (9–12) of `Docs/Millennium-Plugin-Dev-Notes.md`. User feedback list: `Docs/SteamPlugin.txt` (re-read each round). Skill with the playbook: `millennium-plugin-dev` (`~/.claude/skills`, packaged copy in `~/.agents/.skill`).

## State: everything below is BUILT and live-deployed, NOTHING IS COMMITTED (git: ~40 changed files; commit when the user asks)

Rounds this session (v0.2.0): settings polish + library list dimming + achievements overhaul; then a native-fidelity pass for the achievements section/page.

Done (all in `plugins/game-page-enhancer/`):
- **Achievements 1:1 with Steam**: `achievementsPanel.tsx` (page section, right or left column per setting), `achievementHover.tsx` (hover card), `achievementsOverlay.tsx` (the "View My Achievements" page: My / Global tabs, Locked list, one "Hidden Achievements" row, search, friend comparison, jelly tab pill, native tab slide), `achievementParts.tsx` (AchIcon, rare glow, `getRareColor`), `achievementLocator.tsx` (save-location field, gear panel + page), `friendsCompare.ts` (friends via runtime-found service + `GetFriendAchievementsForApp`), `nativeClasses.ts` (`nat()` anchors, `nc(group,name)`, `applyMenuLook`, `__gpeFind` debug global). Backend `achievements.lua`: many emulator layouts, AW `userdir.db` roots, schema from key-less `IPlayerService/GetGameAchievements` (cache `ach_schema_<id>.json`, v2 = has max_progress), progress parsing (CurProgress/MaxProgress), remembered save path, `get_achievement_config/set_achievement_path/set_achievement_folders`.
- **Library**: `libraryList.ts` — dims missing-exe shortcuts (DOM class swap, list-root observer incl. `class` attributes), flips Steam-side `per_client_data[0].installed=false/display_status=9` (Installed filter, page shows "Not Installed" via relabelled Play button), scan in slices of 8 (`get_shortcut_install_status(steamid3, offset, limit)`), start-up scan after 45 s, single-game check on page visit, cache in localStorage `gpe-missing-cache`, progress in settings "Check Now", `__gpeScan` debug hook.
- **Settings/UI**: `Select` (in-window list, skin menu look), `Segmented` (jelly thumb), `TextInput` (own placeholder span + CSS-drawn clear x), "Matched" tag -> red "Unmatch" on hover, Games tab multi-select (Match/Unmatch/Exclude/Include) + mode filter (All/No Match/Excluded/Not Installed), exclusion backend (`get_excluded`, `set_excluded`; `source='excluded'` in overrides.json), separate click defaults (native / custom / news), About developer/publisher/genre links, gear panel: Steam match above links grid + Achievements block (Left|Right + locator), generic native-style tooltips (`tooltip.ts`), 40-card pagination.
- Verified live over CDP: all native classes resolve, overlay geometry == native (panel 846x954 etc.), compare dropdown lists the friends, global tab bars/checks, jelly pill animation, exclusion round-trip, gear order, column switch without closing the gear, sliced scan with no UI stall.

## Findings the user must hear (not yet fully told)
- The UI "hangs" after every build were **Steam Librarian's `check_shortcuts_exist` loop** (sequential `RequestAppDetails` + `fs_file_exists` for ~590 shortcuts on every `/library/home` navigation; thousands of log lines), amplified by my builds reloading the UI and my CDP tests navigating to `/library/home`. Not our plugin, not RS2 styling. Recommend the user turns that option off (our plugin covers it, sliced + cached); it also flips `installed=false` itself.
- Not built, only researched: native achievement toasts (Millennium `__TOASTER_INSTANCE.toast`, `SteamClient.ClientNotifications.DisplayClientNotification`); tag/category injection so native filters include matched shortcuts (`m_setStoreTags`/`m_setStoreCategories` are empty for shortcuts; `IStoreBrowseService/GetItems/v1` returns `tagids` + `categories` key-less).

## Still to do (updated after the skill + docs were finished)
1. DONE: README v0.2.0 round-3 block, Dev-Notes Round 12, memory paragraph, skill `millennium-plugin-dev` updated (references/native-ui.md, gotchas/live-verify/architecture additions, scripts prof.py + bundle_module.py, cdp.py timeout/utf-8, 2 new evals) and repackaged (`~/.agents/.skill/millennium-plugin-dev.skill`; both skill folders identical).
2. Final reply to the user: lead with the Steam Librarian answer (not RS2 styling, not our plugin: its `check_shortcuts_exist` loop on every /library/home visit; suggest switching it off), summarise what was built, say everything was DOM-verified only (eyeball: hover card, overlay, selects, tooltips, jelly animations, segmented), nothing committed (ask), mention the skill/context file.
3. Open ideas (not built): native achievement toasts, tag/category injection for native filters. Uncommitted: ~30 files — commit when asked (end message with the harness attribution line).


## Round 6 (2026-10-09, after v0.2.0 commit 632eefc) -- see README "follow-up 2" + Dev-Notes Round 13
Done and live-deployed (tsc + lua clean): achievements page geometry/blur/avatars/compare rows, outside-click close, no jelly on achievement tabs, hidden achievements only in `+N`, taller header (prefs `gpe-header-boost*`, `dom.applyHeaderHeight`), `storeMeta.ts` (tags/categories for matched shortcuts), Play icon swap (`libraryList.swapPlayIcon`), whole-card multi-select, badge no width shift, jelly Switch/TabStrip/check-pop, price removed, select-check fill fix, tooltips also on the overlay.
Left for the user: B1 (Steam Librarian explanation, "next session"), C1 native achievement notifications + "make sure all games get achievements" (postponed until a focused achievements session), C3 batch actions (withheld).
Unverified visually: everything (DOM/geometry only). Not committed after 632eefc until the end of this round (check `git log`).


## Round 7 (2026-10-10, Todo_2.md) -- see README "follow-up 3", Dev-Notes Round 14, Docs/Achievements-Roadmap.md
New modules: `pageFlags.ts` (html attributes from router callback), `cursorMenu.tsx`, `achievementNotify.tsx`; `pageWatcher.ts` rewritten (history listen + delayed app handlers); backend `get_achievement_digest`, `list_achievement_locations`, `debug_memory`, GC wrapper; news script filter; store genres in `storeMeta.ts`.
Open: dropdown next to Play (ask user), custom toast sound, injection module (roadmap), B1 nothing. Debug tools: skill scripts `cdp_input.py`, `frames.py`.
