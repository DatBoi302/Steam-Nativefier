# Settings overhaul: decisions, inventory, tools (set up 2026-11-08, nothing built yet)

The Stylizer is parked until the other agent delivers the next engine. This is the next block of work. **Order: mock-ups first, then build.** Nothing in the plugin has been changed for it yet.

## Decisions (owner, 2026-11-08)
| # | Decision |
|---|---|
| 1 | **Option C.** Every setting lives in the plugin's OWN window. Millennium's plugin page becomes a stub. |
| 2 | **Stub** (Millennium plugin page): minimal about page, one big **Open Settings** button, under it plugin info (name, version, ...) and one or two stats (modules installed, cache size, ...: to be decided). No setting lives there. |
| 3 | **Keyboard + normal desktop Steam only.** Big Picture / controller / Deck are explicitly not supported. |
| 4 | **Storage moves to the backend** (a versioned file in the plugin folder, today `localStorage` `gpe-*` keys in `prefs.ts`). Reason: Steam can clear browser storage; the owner's settings were reset once and the cause is unknown. Backups stay two-way: automatic by the plugin AND the manual backup feature. Design still to agree (see "Storage" below). |
| 5 | **Steam / Non-Steam / All stays as jelly tabs** (the segmented switch the page already has). Because the window is ours, one consistent implementation replaces today's patchwork. |
| 6 | **Foundation first:** start from today's Millennium tab design + elements of the User Config Panel; only when that foundation is in place do we tweak. The foundation is `Docs/mockups/settings-v1/index.html`. |
| 7 | The UI should be genuinely pretty ("oh wow, that's neat"), not just consistent. |

## What exists today (measured live, 2026-11-08)
- **Millennium page** (`settings.tsx`, `SettingsContent`): search + "User Config Panel" card + 8 jelly tabs: Non-Steam Games, Game Page, Links, News & Updates, Achievements, Emulators, Steam, Library & Backup. About 84 rows captured (`Docs/mockups/settings-v1/capture/inventory.json`, local only).
- **User Config Panel** (`setupWindow.tsx`, an overlay in the library window, not a popup): 3 preset cards (Hands-off / Ask me / Manual), "where the copies go" (one folder for both + 3 folders), "keep it safe" switches, notifications, player name, API keys. "The same switch as in Settings" (`prefBus.ts`).
- **Problems seen while capturing** (for the structure discussion, not decided):
  1. **Same setting in two or three places:** backup folders (Setup: Artwork copies / Emulator file copies / Settings copies + "One folder for both"; Settings > Library & Backup: Backup Folder, Backup Location; Settings > Emulators: Emulator File Copies Folder), automatic backup switches (Setup x2, Library & Backup x2), player name (Setup + Emulators profile), the free-games switch (Setup + Steam tab).
  2. **Steam / Non-Steam is expressed five different ways:** (a) a scope dropdown on 4 features only (`ScopeFeature` = tidy, fold, savemenu, tiersound), (b) duplicated rows per kind (Steam Games / Non-Steam Games: Custom Logo Size; Achievement Sound (Non-Steam Games) vs Steam's own), (c) the Links box scope, (d) per-kind Play Bar order, (e) per-game On / Off / Default overrides. A whole tab is named after the kind ("Non-Steam Games") while the others are named after features.
  3. **"Non-Steam Games" is not settings:** it is a match manager (604 games, Match All Missing, per-game AppID). It belongs to a library / data area, not to the settings list.
  4. **Tab "Steam" is a mixed bag** (menus, launch options, library menu, free games, browser, developer). "Library & Backup" mixes list behaviour, names, backup and About.
  5. **Millennium crush:** other themes (Aika, Space Theme) squeeze the page; a plugin-owned window avoids it.
  6. Wording still needs the human pass (`Docs/Tooltips-Review.md` is the earlier attempt and still waits for the owner's "apply").

## Storage (to agree before building)
Today: `prefs.ts` reads / writes `localStorage` through `read()` / `write()`, but **17 frontend files touch `localStorage` directly (67 sites)**: `prefs`, `libraryList`, `stylizer`, `studioState`, `playbarSize`, `sgdb`, `playtime`, `renamer`, `artwork`, `openLink`, `steamKey` (API key), ... So there is no single door yet. Proposal, not decided:
1. Add ONE storage module (`store`: `get` / `set` / `remove` / `keys`, same string API as localStorage) backed by an in-memory object loaded at start from `<plugin>/settings.json` (backend `store.lua`), written back debounced; point every one of the 17 files at it (mechanical: replace `localStorage.` by `store.`). Loading must finish before the first read (the plugin renders synchronously from caches today).
2. First start after the update: import every `gpe-*` localStorage key once, keep the old keys untouched (rollback), mark `migrated`.
3. Versioned file (`schemaVersion`), the previous good file kept as `settings.json.bak` on every write; the existing backup feature keeps working (it already writes one file per backup).
4. Never write API keys into backups (already the rule).
Verify: change a setting, restart Steam, clear browser storage, check it survives; corrupt the file, check the `.bak` is used.

## Tools in this folder
| Thing | What |
|---|---|
| `Docs/tools/settings-capture/capture.py` | Opens the live Millennium page over CDP, walks all 8 tabs with real clicks, saves screenshots, row inventory (`inventory.json`) and each tab's DOM. |
| `.../capture_setup.py` | Same for the User Config Panel, plus exports the plugin's injected CSS (`gpe.css`). |
| `.../scrub.py` | Empties key / token inputs before anything is written (the captured DOM did contain API keys: never skip this). |
| `.../build_foundation.py` | Builds `Docs/mockups/settings-v1/index.html` from the capture: three pages (Millennium stub = draft, Settings window = today, User Config Panel = today), real DOM + real CSS, tabs / switches / segmented click. Personal data is anonymised (games, paths, player name). |
| `Docs/mockups/settings-v1/capture/` | Raw captures. **Gitignored** (they show the owner's library). Rebuild with the two capture scripts, then the builder. |

Re-run after any UI change: `python capture.py && python capture_setup.py && python build_foundation.py` (Steam must be running with Millennium `-dev`; the capture opens the overlay with `MILLENNIUM_API.openQuickAccess`).

## Skills / MCP to use in the design session (found 2026-11-08, all on disk or listed)
**Process**
- `interview-me`, `grilling`, `idea-refine`: structure discussion with the owner (one question at a time).
- `design-lab`: five distinct variations of a screen in a temp lab, collect feedback, then plan. Good fit for "window layout A / B / C".
- `prototype`, `superpowers:brainstorming`: throwaway answers to a design question.

**Layout, look, feel**
- `interface-design` (explicitly for settings pages / admin tools), `design-system` + `visual-design-foundations` (tokens: one set for the new window), `impeccable` (shape / critique / polish / harden), `frontend-design`, `high-end-visual-design`, `design-taste-frontend`, `ui-ux-pro-max` (palettes, font pairings, UX rules database), `redesign-existing-projects`.
- Dark glass: `glass-dark-ui`, `dark-glass-clean-layout`, `beautiful-shadows`. Colour: `better-colors` / `oklch-skill`. Type: `better-typography`, `ui-typography`.
- Feel: `make-interfaces-feel-better`, `better-ui`, `emil-design-eng`, `micro-interaction`, `interaction-design`, `transitions-dev`, `css-animation-creator`, `improve-animations`, `find-animation-opportunities`, `to-spring-or-not-to-spring`, `fixing-motion-performance` (Steam renders in CEF: compositor-only motion).
- Forms: `forms-inputs`, `interactive-hit-areas` (tabs / segmented controls), `baseline-ui` (quick spacing / hierarchy cleanup).
- Review: `design-audit`, `improve-ui`, `web-design-guidelines`, `design:design-critique`, `design:design-system`, `design:design-handoff`.
- Accessibility (keyboard-first is now the only input): `fixing-accessibility`, `accessibility`, `design:accessibility-review`; MCP `a11y-accessibility` (`check_color_contrast`, `check_aria_attributes`).
- MCP: `chrome-devtools` / `playwright` / the built-in Browser pane to look at the HTML mock-ups; `DesignMD` (design kits, search only); `dashboard-icons`, `thesvg`, `animotion` for icons and motion.
- **Not to use without asking:** `stitch` (sends prompts and screens to Google's service).

**Writing (descriptions, tooltips, About text)**
- `design:ux-copy` (microcopy: labels, hints, errors), `elements-of-style:writing-clearly-and-concisely`, `writing-guidelines`, `humanizer` (strip AI tells), `unslop` (must always apply), `deslop`.
- House rules already agreed: plain words (no "SGDB", no engine jargon), no mention of other plugins in descriptions, one sentence that says what happens when it is ON.

**Plugin work**
- `millennium-plugin-dev` (CDP drive, native-look recipes, gotchas), `Docs/tools/vhs-mockup/css_to_plugin.py` (the mock-up CSS -> generated plugin CSS pipeline, reuse for the settings window).

## v1 prototype (2026-11-09): `Docs/mockups/settings-v1/v1.html` (v0 `index.html` kept untouched as the reference)
Three pages: Millennium stub (draft), settings window (all areas live), emulator profile window. Schema-driven: every row is declared once in `AREAS` (label, tip, control, scope) and rendered by one code path, so layout, info dots, search and the Steam / Non-Steam logic are identical everywhere. CSS is scoped (`.gs` window, `.ep` profile, `.ms` stub) so `css_to_plugin.py` can port it. Tested in the browser pane at 860 and 1180 px width: all 73 visible rows pass an overflow / clipped-label check, no console errors, real clicks on scope, dropdown, tooltip, search, profile window.

**Structure.** Sidebar (7): Game Page [Layout · Play bar · Widgets · Links & news], Achievements, Emulators, Artwork, Library, Steam, Backup & About. Moves versus today: Play Time + Version options -> Play bar; Links, Clicking, News -> Links & news; Free Games, Browser -> Steam; Library Health + Non-Steam match list -> Library; API keys -> Backup & About; the whole emulator profile -> its own window (`Edit profile…`, also meant for the widget on game pages).

**Rules in the prototype (all open to change).**
1. Row = label + info dot (tip text moved off the page) + one control on the right. Dependent rows are indented and dim when their parent is off. A card header may carry a master switch (News, Achievements, Free games).
2. Steam / Non-Steam / All is ONE control (jelly): on a row ("Applies to": tidy buttons, foldable widgets, links box, launch options, save menu), in a card header when several rows share it (Sounds), or beside a value (custom logo size). `All` edits both; when the two differ it shows a `≠` mark. The Play bar list only offers Steam | Non-Steam (an order has no "All").
3. Play bar: Version's four options live behind its gear, so they no longer look like items of the bar. The Non-Steam item list is a PLACEHOLDER (I did not read the real list).
4. Advanced fold at the bottom of Steam (developer restart, Valve menu).

**Not done / not verified.** Wording of tips is my quick rewrite, not yet run through the writing skills. Nothing is wired to real settings. Not seen inside Steam, only in the browser pane. Setup / User Config Panel deliberately ignored for now. The match-list button is a stub (the manager stays where it is for now). Storage move NOT started: owner prefers backups; suggestion pending (see chat).

## Plan
1. Owner reviews `Docs/mockups/settings-v1/index.html` (today's UI, unchanged) and lists what he sees wrong.
2. Structure proposal: areas (tabs), what goes where, one rule for Steam / Non-Steam / All, which items move out of "settings" (match manager).
3. Mock-up v1 (variants via `design-lab` if wanted), owner picks.
4. Build: own window (`settingsWindow.tsx`), generated CSS, `ui.tsx` controls reused; storage move; stub; old Millennium tabs removed once the new window has every row (search must keep working).
5. Text pass (descriptions) + keyboard / accessibility pass + theme check (Aika, Space).

## v2 prototype (2026-11-09): `Docs/mockups/settings-v1/v2.html` (v1 and v0 kept for comparison)
Built from the owner's v1 review. **Rules (checkable):** ONE level of navigation (the sidebar; Game page = Layout / Play bar / Widgets / Links & news as four sidebar pages, no tabs inside pages); cards never fold, the only fold is "Advanced" at the bottom of Steam, closed; a page with a status card shows it first (Emulators, Library); every button whose label ends in "…" asks first through ONE confirm dialog (`CONFIRM` table); the bulk "Match all…" sits in its own dashed row away from "Open match list". Accent: `--gpe-accent` = theme colour, else Windows accent, else orange (same chain as dom.ts); the top-bar swatches prove nothing is locked to orange. Keys: SteamGridDB key -> Artwork; Steam Web API key -> Emulators (it only feeds the stats list gbe_fork needs), owner may overrule. Emulator profile window: three columns (groups | settings | what a game gets); rows are generated from `emulatorCatalog.ts` (118 settings, 8 gbe groups + 5 other emulators), colour quads become one colour picker; every row has "Keep each game's" + an Always-replace lock. Launch-option chips: real `ENGINE_CHIPS` sets (Common, Unity, Unreal, Source, Godot, Electron) under "Launch options for every game". Library check (counts for the library list) and Emulators > Games with an emulator (emulator counts) no longer overlap; both come first on their pages.
**Open:** labels of the non-gbe emulators are still raw key names (writing pass pending); all tip text still awaits humanizer / unslop; animations are cheap CSS only (shared durations `--t1..3`, spring on pills/switches, staggered card entry, reduced-motion respected); real build must still do per-window measure of pills after font load. Screenshots flaky in the pane: show the pane (`show_pane preview`) before screenshotting.

## v3 prototype (2026-11-09, Opus UI pass): `Docs/mockups/settings-v1/v3.html` (v2 kept)
Aim: the three owner points (looks good, feels good, no jumping around). Measured first: v2 Layout and Widgets each filled about half a screen (379 / 307 px of 702), Artwork held 3 rows, Steam ran 1.7 screens.
**Organisation.** Sidebar 10 -> 9 entries, every page about a screen: Overview (new landing page) · Game pages [Page layout (= Layout + Widgets: "Header & logo", "Buttons & widgets"), Play bar, Links & news, Achievements] · Your games [Emulators, Library & artwork (Artwork + SteamGridDB key + Stylizer joined Library)] · Steam & this plugin [Steam, Backup & about]. Still ONE navigation level.
**Overview.** "Needs a look" (62 can't save unlocks, 364 unmatched, 93 old builds, 2 free games: each jumps to the spot), "Changed from default" (live list, Show / Reset), Backups.
**Changed from default.** Accent dot in the row's left gutter, reset arrow on hover, count per page in the sidebar. Mock-up defaults in `DEF` differ from `VAL` on 5 keys so there is something to see.
**Look.** Section titles sentence case in text colour (were grey all-caps, quieter than the rows); content column 800 px (label was up to ~700 px from its switch); accent has one job per row: switch = on, Steam / Non-Steam / All = tinted outline, value choices = neutral raised pill; emulator profile "Keep" is neutral, a real value shows in the accent. Fixed invalid `font: ... inherit` shorthands (kbd, info dot).
**Feel.** Page switch = one 200 ms fade, no card stagger (it taxed every click). Search: Enter jumps to the first match and lights it up; the header says "Results for ...". Emulator profile below 1080 px: the summary column is a drawer behind a "Summary" button instead of vanishing.
**Copy.** Non-gbe emulator raw keys got real labels (`LBLX`); 19 tips rewritten (unslop: no colon connectors, active voice, one idea per sentence). Curly quotes kept on purpose (UI typography). Not covered: the ~80 generated gbe tips (they are "Setting: file > key" lines).
**Checked.** 900 / 1280 / 1500 px: every row on every page and all 13 profile groups pass the overflow / clipped-label check; no console errors; reset, Overview jumps and Enter-to-jump (focus lands on the control, not the info dot), confirm dialog + Esc, `/`, profile Summary drawer + Esc.

**Owner review round 1 (2026-11-09).** Emulators page: profile card first, and it now carries the "Games that differ" row (was in the health card). Motion slowed back down after "too fast": tokens 140/240/380/520 ms, cards arrive one after the other again (60 ms apart, capped at the 5th, about half a second in total), sidebar counts pop in, reset arrow spins in. The "N" logo is a placeholder; its glow is gone. Emulator profile: "Keep" is now "Game's own" everywhere (the value each game already has; nothing written). Custom Steam ID opens a field under the row (digits only, checks 17 digits starting 7656119). File… opens a picker for PNG/JPEG and shows the picture, name and size under the row, plus in the summary card. The lock ("Always replace") is greyed out until the row has a value. Summary column is 336 px with no inner scroll; "Games that differ" shows 3 games plus "Show all 14" (was a stock-scrollbar list that said 62; the real count is 14, and so is the Apply button now). Re-checked at 900/1280/1500 px: clean, no console errors.

## Build (2026-11-10)
Built from v3: `settingsWindow.tsx` (overlay, sidebar, search, confirm, tooltip), `settingsKit.tsx` (controls), `settingsModel.ts` + `settingsBind.ts` (rows read/write the real prefs), `settingsSchema.tsx` (every setting declared once), `settingsCards.tsx` (Overview + the old panels wrapped in the new frame), `settingsStub.tsx` (Millennium page = Open Settings button; old tabbed page behind "Show it"), generated `settingsWindowCss.ts` (`Docs/tools/settings-window/css_to_plugin.py`, never hand-edit). Mapping of every mock key to its real pref: `Docs/Settings-Port-Map.md`. Emulator profile window: `emulatorProfileWindow.tsx` (real profile fields in 4 groups, lock per row, summary, Games that differ tab with Apply per game, Achievement check tab). The 118-setting catalogue is NOT wired: the real profile stores 8 fields; more groups need new profile storage + apply logic in `planFor`.
Open: redesign of the wrapped old panels (play bar, my links, match list, library check, stylizer, backups, gbe updates), Overview visuals, wording pass, keyboard + theme pass, magnetic hover (not in any mock-up, owner to point at the element), removing the old tabbed page.

## Profile window, round 2 (2026-11-10)

- **Catalogue wired as extras.** `EmuProfile.extra` holds any ini key of any emulator by `family|file|section|key`; `profileRows.tsx` builds one row per catalogue key (`emulatorCatalog.ts` + `emulatorMeta.ts`), grouped per emulator in the nav (sections fold). `backend/emulators.lua` `M.plan` writes them (only into files an install already has, never creates one). "Always replace" per extra is `gpe-emu-auto-extras`; `profileOnly()` filters extras by it.
- **Not counted in "Games that differ".** `differences()` only knows the 8 main fields; extras are written on Apply.
- **Wording.** "Game's own" is now "Leave as is" everywhere; rows show which emulators read them (`SUPPORT` in `profileRows.tsx`).
- **No feature gating.** DLC switches, App IDs and the pack's own sections (`crack`, `hashes`, `depots`, `interfaces`, `[app::dlcs]`) are editable in the game's emulator editor (`emulatorMeta.ts`: `READONLY_KEYS`, `HIDDEN_SECTIONS`, `COUNT_SECTIONS` are empty).
- **steam_interfaces.txt** is already made by the Set-up step / "Create it" fix when the original steam_api DLL sits beside the emulator's (port of gbe_fork's generate_interfaces).
- **Hover.** `magnetHover.ts` (tilt + glare; `full` / `soft`) on the brand block, profile cards, nav items, tab bar and Edit profile. Targets are the `TARGETS` list.
- **CSS.** Rules that are not in the mock-up live in `Docs/tools/settings-window/extra.css` (appended by `css_to_plugin.py`). Windows are now 1360 x 860 (still shrink to fit).
- **Avatar.** `ProfileAvatar` shows the chosen picture (Steam's, or a file read by the new `read_picture_file` RPC).

## Profile window, round 3 (2026-11-10)

- **Rows:** one grid for every row (label | control | Always-replace pin). Three-state controls read `—` / On / Off (the dash's tooltip is "Leave as is"). Text boxes are the new `Combo` (settingsKit.tsx): clear, Browse and a ▾ menu of ready-made values sit inside the box, so every box has the same width and nothing shifts. "Use my Steam name" became a ready-made value of the name box.
- **Which emulator reads a setting:** no longer a line under each label; it is in the ⓘ pop-over ("Used by …"). Every setting of every emulator is listed; an emulator without it ignores it.
- **Legend:** gone. A "?" in the header shows a pop-over (hover or focus) with the symbols: the orange pin, the dash, the ⓘ.
- **Always replace:** a pushpin that glows orange (`--pin`) when on; the same pin marks the summary chips.
- **Header:** brand N mark + title left, the three tabs centred in 172 px cells (a changing count no longer moves them), tools right.
- **Nav:** a bar slides to the chosen entry (re-measured after every render, since a count badge can wrap a header), sections fold with the entries arriving one by one (CSS only: `grid-template-rows` + `--i` stagger), width fixed (`scrollbar-gutter: stable`). Reset profile is a red row under a rule at the foot.
- **Card rows:** the card clips its rows (`overflow: hidden`, padding 0) so a row's hover highlight is flush on every side.
- **Pointer effects (magnetHover.ts):** magnet only on the avatar, the N mark and icon buttons (pin, close, ?, ⓘ), not on cards or the nav; a spotlight (two soft radial lights) follows the pointer over the acrylic of both windows (`--sp-x/--sp-y/--sp-o`).
- **Games that differ:** a checkbox per game + select-all, "Apply to N selected…", and a Preview per game that lists the exact lines (setting, old → new, file) from `planFor` without writing.
- **Gotcha:** the user's skin (millennium-injected sheets) beats ordinary rules on inputs: placeholders need `!important` (colour, fill colour, opacity, normal style) and the Combo's inner input needs `border/background/box-shadow: … !important`.

## Round 4 (2026-11-12): emulator reference study + catalogue sync

- **Study:** four read-only passes over `Docs/emulator_ref/` -> `Docs/emulator_ref_notes/` (`gbe-fork-authoritative.md` = the parser's real key list, most reliable; `smartgoldberg-config.md`, `smartgoldberg-features.md`, `generators-and-others.md`; merged and ranked in `GAPS.md`). The studies were cut short by the owner's usage cap; items marked (?) are unverified and the SmartGoldberg "we lack this" claims came from grep.
- **Catalogue sync (gbe):** +38 keys (`ticket`, `alt_steamid(_count)`, `steam_hardware_type`, `steam_hardware_default_config`, `is_under_proton`, `pause_*_when_unfocused`, `use_32bit_inventory_item_ids`, `enable_screenshot`, `show_button_*` x7, `show_checkbox_*` x3, `[overlay::hotkeys]` `key_combo` / `screenshot_combo`, 14 overlay look keys, `[app::controller]` `steam_input` / `type`); removed `app::general/build_id` (deprecated, comes from branches.json), `main::stats/lazy_load_achievements_icons` (not upstream), the duplicate `main::general/disable_leaderboards_create_unknown`; `def` is now the emulator's own default for `unlock_all` (1), `enable_account_avatar` (0), `disable_warning_local_save` (0), `upload_achievements_icons_to_gpu` (1), `PosAchievement` (bot_right), `PosInvitation` (top_right). Profile search now counts 170 settings (was 135).
- **New field type `choice`** (`emulatorMeta.ts` `ch(label, [[value,label],...])`): a dropdown in the per-game editor (`emulatorEditor.tsx`) and the profile (`profileRows.tsx`). Used for Steam hardware, Hardware preset, Controller type (the controller `type` key is matched by section, since other emulators have keys named type).
- **Verified live:** the profile window lists the new rows (Controller group, choice rows, 170 settings). NOT verified: writing any of the new keys into a real game (needs an Apply on a throwaway copy), the Hotkeys group, the editor's choice rows on a real install.
- **Behaviour rules for any writer** (from the source, see GAPS.md section B): ini files are read once at startup (restart the game); the local-save `settings/` ini beats `steam_settings` beats the global one, so per-game edits must go into `steam_settings`; never create an empty `installed_app_ids.txt` / `auto_accept_invite.txt` (an empty file changes meaning); never write `local_save_path` blindly (the emulator then ignores the whole global folder); dynamic rows in `[app::dlcs]` / `[app::paths]` / `[app::cloud_save::*]` are data, never settings.
- **Next candidates (from GAPS.md):** the other emulators' keys, the non-ini files (depots, branches, supported_languages, installed_app_ids, leaderboards, subscribed groups), DLC discovery, DLL hash check against Valve builds, restore manifest, per-game save locations, SHA-256 check of release downloads and the experimental build (the overlay needs it).
