# Steam Nativefier

(Formerly "Game Page Enhancer"; the plugin id, folder and `gpe-` keys keep the old name.)

A [Millennium](https://steambrew.app) (Steam Client Homebrew) plugin, id `dev.hudock.gamepageenhancer`, v0.2.0. It makes non-Steam games' library pages look and behave like native Steam games' pages, and adds a few widgets to every game page, always inheriting the user's Millennium theme (currently the *Minimal Dark* skin).

New here? Read [Docs/Handoff.md](Docs/Handoff.md) first (current state, open work, how to work), then the `millennium-plugin-dev` skill.

## What it does

**Non-Steam game pages** (matched to a Steam AppID automatically by name, or by hand)
- Native-style row: Store Page / DLC / Community Hub / Points Shop / Discussions / Guides / Workshop / Market / Support, plus About panel, News & Updates (native Activity look, opens Steam's article popover, comments / likes, load more, NEW chip), foldable widgets on every game page (per-game memory), Steam's Community Content widget on matched non-Steam pages, Steam tags/features for Steam's filters, taller artwork header, "uninstalled" look when the exe is gone, remembered list icons.
- Achievements read from emulator save files (Goldberg/GSE, CODEX, RUNE, OnlineFix, ...) + Steam's public schema: page section, hover card, "View My Achievements" page (Mine / Global / friend comparison), Steam-style "Achievement Unlocked" toasts while a matched game runs, notification sound list (Steam / none / eight built-in synthesised sounds / files in `custom_sounds/`) with separate sounds for rare and ultra rare unlocks; a game with no unlock yet lists all its achievements as locked, and the unlocks are kept in a local copy. When the game folder has its own emulator schema (`steam_settings/achievements.json`) that names achievements Steam's current list lacks (an older build is installed), it becomes the list.

**Every game page**
- Links box (SteamDB, PCGamingWiki, Nexus Mods, CS.RIN.RU, ... plus user links), clickable hyperlinks in Notes previews.
- Foldable widgets (morphing chevron, animated both ways, remembered per game), a fold-all button, and a tidy button row (fold all, About, favourite, Manage; the SteamGridDB and Collections+ buttons move into the Manage menu).
- Page Settings (the hamburger button at the end of the tab row, or Manage > Page Settings...): game match, artwork, library name (rename any game, reversible), the Links buttons, links on this game, add a link, achievements, widgets (per-game On/Off for foldable widgets, tidy button row, save-location menu, emulator widget); Achievements stat in the play bar for non-Steam games; the About panel remembers its state per game; posts open and close with an animation.
- The Emulator widget's Avatar button shows the avatar the emulator will use as a thumbnail (green check: your Steam picture); its panel unfolds from that button: preview, Steam picture, file, Remove (backed up, Undo restores).
- The Emulator widget unfolds together with the page settings (or stays out all the time with "Display Emulator Widget"); its "All settings" editor lists every setting of the emulator, including the ones its files do not hold yet.
- The play bar (the stats in line with the Play button) is one host: Version, Achievements (non-Steam), Size on disk, Players online are ours, Cloud / Last played / Play time / Achievements (Steam games) are Steam's; all can be ordered and hidden per scope (Steam / non-Steam) in Settings -> Game Page -> Play Bar. Stats are asked for at navigation and remembered per game, so they are there in the first frame.
- Version: a Steam game's build (+ whether it is the newest), a non-Steam game's version (exe unless it is the engine's, Unity Application.version, a version file, the folder name, or one you type in Page Settings); wording / note / wrapping are settings.
- Play time of non-Steam games is tracked (launch / quit events + heartbeat) and fed into Steam's own Play time / Last played boxes; the hours of the Non-Steam Playtimes plugin are imported (Settings -> Game Page -> Play Time); the total can be set per game.
- Logo editor (Page Settings -> Logo, the gear menu, or right-click the logo / hero: Adjust Logo, Browse SteamGridDB; Ctrl = no snapping): drag / stretch the logo on the page header with nine snap points, saved per game; Settings -> Page Logos sets a default size for custom logos.
- SteamGridDB browser (Page Settings -> Game Artwork -> Browse SteamGridDB, key in Settings -> Game Page -> API Keys): community artwork per slot with filters, hold-to-compare, applied as your own art.
- Art studio (2026-10-24): the SteamGridDB window and the **Stylizer** are one window of two panes that trade places (`studio*.tsx`). Select several pictures (toggle, Ctrl-click or the circle on a tile; they fan out as a card stack, Save = one zip), press **Stylize** and the preview pane grows into a workspace of generated worn VHS tape box covers (presets, every setting of the add-on, where the logo / hero / icon come from, compare several base pictures, apply / reset / save). The window follows the library list. The Stylizer is an OPTIONAL download (`backend/vhs.lua`, about 50 MB; "I have the zip" until the release is published). Game Artwork on native Steam games shows all five slots: a slot is Custom only when a file exists for it, otherwise Steam's own.
- Add achievements: for emulated games with no achievement list, writes the emulator's achievements.json (and pictures) from Steam's list; undoable.
- Emulators (Settings -> Emulators and an Emulator widget on the game page): finds the emulator files of every non-Steam game (gbe_fork / Goldberg, CODEX / RUNE, ALI213, SKIDROW, OnlineFix, CreamAPI), one profile (name, SteamID, language, overlay, offline, popups, save folder) with a preview of every changed line, per-file backups and Undo, an editor for every setting, tidy, avatar, library overview with Fix All, and a read-only check of the newest gbe_fork release against the build date of each installed DLL (nothing is downloaded or installed). A game exe wrapped in Steam's copy protection (SteamStub) is flagged, and a card offers Steamless (optional download, checksum-pinned) to unpack it, with the original kept and Undo.
- Game Artwork in the gear panel: Steam's official capsule / wide capsule / hero / logo / icon for a matched non-Steam game (never replaces custom art without a second click), icon lock + forget saved icon; native games can restore their official art.
- "Open save location" in Steam's game menu (right-click / gear -> Manage).
- Modules (Settings -> Modules & backup): install or remove the optional downloads (Stylizer, gbe_fork, Steamless) in one place. Remove deletes only that module's program folder (`backend/modules.lua` lists each one exactly); saved covers, original pictures, exports, snapshots, backups and sounds stay. "Pretend no modules are installed" makes every module report not installed (a marker file, nothing moved) to see the plugin as a new user does.
- Launch Options in Page Settings: the game's launch text with one-click chips for the flags its engine understands (Unity, Unreal, Source, Godot, Electron; found from the files in its folder).

**Steam itself** (Settings -> Steam; these replace small plugins, which can then stay off)
- Menu entries: Store drop-down "Plugins" / "Themes" / "Free Games" (Millennium Pages Integration), Steam menu "Restart Steam" / "Reload UI" / "Restart Steam in Developer Mode" (Easy Restart / Reload), Library drop-down "Random Game" and optional "Pause / Resume Downloads".
- Launch options for every game (merged while a game launches, restored after; per-game opt-out), "Accept custom arguments by itself" (Auto Accept Custom Launch Arguments), Valve Internal menu (Valve Internal Enabler), Browser History (the Browser History plugin, kept between sessions).
- Free Games: reads the store's 100 %-off list, toasts each new one once, "Open Store Page" (nothing is added by itself).
- Setup window (opens once on a fresh start, then from Settings): presets (Hands-off / Ask me / Manual), where safe copies go, what heals and backs up by itself, notification behaviour, keys. Same prefs as Settings, always in sync.
- Backups (Settings -> Library & Backup): settings backup (also automatic, to a folder) and Artwork Backup (a mirror of Steam's grid folder, with history of replaced pictures); each has ONE location: a default folder in the plugin folder, or a folder of your own (path box + Browse).
- Tooltips, cursor menus, settings controls in Steam's own look.

Settings live in Millennium's plugin page (search box + 8 tabs: Non-Steam Games, Game Page, Links, News & Updates, Achievements, Emulators, Steam, Library & Backup; Library Health summary, selective backup / restore) and in the Page Settings panel of each game page (the hamburger). Foldable widgets, the tidy button row and the save-location menu each have a Steam / Non-Steam / Both switch; Steam's own achievement toasts get their own sound setting.

## Layout

```
plugins/game-page-enhancer/
  frontend/   TypeScript/React, injected into Steam's library window (one concern per file; dom.ts owns ALL injected CSS)
  backend/    Lua (---@ffi RPC functions in rpc_functions.lua; one module per data source)
  custom_sounds/   the user's own sound files (git-ignored; the deployed copy lives under Steam/millennium/plugins/<id>/custom_sounds)
Docs/
  Handoff.md             start here: state, open work, working agreements, handy tools
  Millennium-Notes.md    what this repo needs to know about working with Millennium (the full playbook is the millennium-plugin-dev skill)
  Emulators.md           the emulator module: what it does, safety rules
  ToDo.md                the user's plan and feedback (they edit it)
  Settings-Overhaul.md   the settings window + emulator profile window: decisions, rounds, gotchas, open items
  emulator_ref/          the owner's reference repos (untrusted data, never run); emulator_ref_notes/GAPS.md = what we learned and what is missing
  tools/emulator-catalog/  survey of installs -> frontend/emulatorCatalog.ts (the gbe part was hand-synced to the gbe_fork source: do not regenerate blindly)
  tools/settings-window/   css_to_plugin.py: mock-up v3.html + extra.css -> frontend/settingsWindowCss.ts (generated, never hand-edit)
  Images/, snippets/, dom-dumps/   screenshots, animation references, DOM snapshots
  archive/               history: old handoff rounds, old plans, long dev notes
```

Settings UI: `settingsWindow.tsx` (the window) + `settingsSchema.tsx` / `settingsModel.ts` (pages as data) + `settingsKit.tsx` (controls: Seg, Sel, Combo, Inp, Sw, tooltips) + `settingsCards.tsx` (Overview + wrapped legacy panels) + `settingsStub.tsx` (the Millennium page) + `settingsWindowCss.ts` (GENERATED) + `magnetHover.ts` (pointer effects); emulator profile: `emulatorProfileWindow.tsx` + `profileRows.tsx` (rows from `emulatorCatalog.ts` + `emulatorMeta.ts`). Module map: `index.tsx` boot -> `pageWatcher.ts` (router) / `pageFlags.ts` (html attributes) / `libraryLinks.tsx` (non-Steam page) / `linkButtons.tsx`+`linksSection.tsx` (Links box) / `achievements*.tsx` + `achievementNotify.tsx` + `fullscreenToasts.ts` + `notifySound.ts` / `libraryList.ts` (left list: dimming, remembered icons) / `saveLocation.ts` / `storeMeta.ts` / `newsPanel.tsx` + `activityFeed.tsx` (Activity-style cards, popover, load more) / `widgetCollapse.ts` (fold widgets) / `chevronMorph.ts` (the two-bar morphing chevron) / `pageButtons.ts` (button row order, SG / C+ tucked into Manage) / `artwork.ts` + `artworkPanel.tsx` + `artPeek.ts` (default artwork + hover preview) / `logoPosition.ts` + `logoEditor.tsx` (per-game logo position / size editor) / `sgdb.ts` + `sgdbBrowser.tsx` + `apiKeys.tsx` (SteamGridDB browser, API Keys card) / `studio.tsx` + `studioState.tsx` (hook + context) + `studioBrowse.tsx` + `studioPreview.tsx` + `studioPool.tsx` (generation pool / base pictures, drag and drop) + `studioMagnet.ts` (the magnetic preview card) + `studioSaved.ts` + `studioSavedUi.tsx` (the Saved library: bookmarks, header toggle, grid) + `windowFront.ts` (what a click on a toast does) + `studioWork.tsx` + `studioSettings.tsx` (right column: tabs, Look tab, footer) + `studioTune.tsx` + `studioPieces.tsx` + `studioV2Parts.tsx` (fan stack, icons) + `studioFly.ts` (imperative fly-outs, coverflow, popover) + `studioV2Css.ts` (GENERATED from the mock-up by `Docs/tools/vhs-mockup/css_to_plugin.py`) + `studioParts.tsx` + `studioCss.ts` (the art studio window) / `stylizer.ts` (add-on client, covers session, apply / reset / save) + `stylizerMeta.ts` (store data for the covers) + `stylizerSettings.tsx` (Settings card) + `presetArt.ts` (generated sample covers; `Docs/tools/vhs-mockup/gen_preset_art.py`); backend `vhs.lua` (install worker, hidden renders, covers, zip) + `vhs_*` RPCs / `playbarSettings.tsx` (Play Bar settings card) / `playbarHost.ts` (the play bar: every stat we add, order / hide of ALL stats per scope, Steam's own included) + `playbarAchievements.ts` / `playbarVersion.ts` / `playbarSize.ts` / `playbarPlayers.ts` (the stats) / `nativeAbout.ts` / `postTransition.ts` / `pageSettingsStore.ts` + `pageBurger.ts` (page-settings open state and the hamburger button) / `emulators.ts` + `emulatorMeta.ts` + `emulatorCatalog.ts` + `emulatorPanel.tsx` + `emulatorEmpty.tsx` + `emulatorSnapshot.tsx` / `artBackup.ts` + `artBackupPanel.tsx` (artwork picture backup, backend `artbackup.lua`) + `emulatorSetup.tsx` (the one-click "Set up" panel) + `emulatorEditor.tsx` + `emulatorOverlay.tsx` (pop-out) + `emulatorsTab.tsx` + `emulatorMount.tsx` (Emulators module) / `achievementInject.tsx` (Add achievements) / `scrollMemory.ts` (page position on return) / `builtinSounds.ts` / `communityHub.tsx` (native Community Content) / `settings.tsx` / `ui.tsx` / `openLink.tsx` (every "open a URL" decision) / `nativeClasses.ts` (Steam CSS-module class lookup). `contextBridge.tsx` (Steam's React contexts for native components in our roots) / `renamer.ts` (library names) / `libraryHealth.tsx` / `backupParts.ts` (selective backup). Backend: `achievements.lua`, `savedata.lua` (PCGamingWiki), `news.lua`, `appid_guess.lua`, `nexus.lua`, `store.lua` (JSON store), `vdf.lua`, `json.lua`, `artwork.lua` + `base64.lua` (artwork downloads, parallel curl batches, custom-art detection), `disksize.lua` (sliced folder sizes), `sgdb.lua` (SteamGridDB API calls), `emulators.lua` (emulator detection, INI editor, backups / Undo, doctor, avatar, saves roots), `main.lua` (Notes chunk patch). `tipText.ts` (tooltip strings used in several places); art-studio cover previews are served by Steam's image server (`stylizer.ts` `workBlobUrl`, backend `vhs_cover_link`).

## Build / run

```bash
cd plugins/game-page-enhancer
bun run build                      # compiles AND live-deploys into Steam (backend restarts; RPCs fail for ~10 s)
node_modules/.bin/tsc --noEmit -p .   # type-check (NOT `npx tsc`)
python ~/.claude/skills/millennium-plugin-dev/scripts/lua_check.py backend
```

Steam must run with Millennium's `-dev` flag (CDP on `127.0.0.1:8080`) for live verification; see the skill.

## History (details: Docs/archive/README-history.md, git log)

| Version | When | What |
|---|---|---|
| 0.1.0 | 2026-10-08 | ship pass: links row, About, News, achievements, type-ahead search |
| 0.2.0 | 2026-10-09..15 | rounds 2-17 (Phase 1 polish, Phase 2 Emulators module, hamburger page settings, Add achievements); rounds 2-10: native-fidelity achievements page, library list dimming + icons, native tooltips / cursor menus, toasts + sounds, store tags, save-location menu, news NEW chip |

The earlier separate `dev.hudock.notesenhancer` plugin was merged in on 2026-09-24 and its source deleted on 2026-10-11 (recoverable from git history). Do not re-enable it in Steam.
