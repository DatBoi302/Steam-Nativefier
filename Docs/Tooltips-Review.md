# Tooltip wording review

Paths are relative to `plugins/game-page-enhancer/frontend/`. Only entries worth changing are listed; good ones are left out. Nothing has been edited in the source yet.

## Style rules applied

- Tooltip: one plain sentence, ideally 60 characters or fewer. Setting descriptions: at most two short sentences. The first sentence of a SettingRow description is shown in the row (the splitter in `settings.tsx:167` cuts at the first 110-character sentence), so it has to work alone.
- No code names or file internals the user does not act on: `.gpe-bak` becomes "backup", `slot` becomes "picture type", `allow_unknown_stats`, `generation pool` and `configs.main.ini` are dropped.
- No other plugins or tools by name (Size on Disk, Achievement Watcher, Collections+, "Fullscreen Notifications Fix", PCGamingWiki, api.steamcmd.net, crack-group lists). "gbe_fork" stays only where the user must know the emulator.
- Use the app’s own words: picture, cover, Steam’s own, game page. Sentence case. Keep the typographic ’.
- Say what the control does, not how it works. No "Click to…", no trailing summary, no "(for example…)" asides.
- Disabled-state reasons say what to do: "Select one cover to apply", not "Apply needs exactly one cover".
- Where one string appears in several places (`Capsule only for now`, `Steam has no picture for this slot`), the same proposal is meant for all of them.
- `{n}`, `{k}`, `{tag}`, `{label}` in the proposed column stand for the template values already in the code.

## 1. Art studio

| # | file:line | control | current | proposed | Comment |
|---|---|---|---|---|---|
| 1 | studioBrowse.tsx:184 | "Animated" filter chip | Animated pictures (webp). They play in your library; ones over 10 MB cannot be applied. | Moving pictures. Ones over 10 MB can’t be applied. | Remove |
| 2 | studioBrowse.tsx:368 | Button: game on steamgriddb.com | This game's page on steamgriddb.com | Open game on SteamGridDB |  |
| 3 | studioBrowse.tsx:371 | Button: picture on steamgriddb.com | The selected picture on steamgriddb.com | Open picture on SteamGridDB |  |
| 4 | studioBrowse.tsx:375 | "Steam’s own" button (enabled) | Steam’s Official {label} Artwork |                                                              | No Change |
| 5 | studioBrowse.tsx:375 | same (no match) | No Steam match | This game has no Steam match | No Change |
| 6 | studioBrowse.tsx:375, studioState.tsx:239 | same (nothing to take) | Steam has no picture for this slot | Steam has no picture of this type |  |
| 7 | studioBrowse.tsx:378 | Save picture(s) | Save the {n} picture files in one zip / Save the picture file anywhere you like | Save the {n} pictures as a zip / Save this picture to your PC |  |
| 8 | studioBrowse.tsx:384 | "Make covers" button | Make worn VHS tape boxes from the selected picture (or: the {n} selected pictures) | Make covers from the selected picture (or: from the {n} selected pictures) |  |
| 9 | studioBrowse.tsx:384, studioWork.tsx:224, artworkPanel.tsx:263 | Disabled for non-capsule types | Capsule only for now / Only the capsule for now | Only for the library capsule so far |  |
| 10 | studioBrowse.tsx:391 | Apply (several selected) | Apply needs exactly one picture | Select one picture to apply |  |
| 11 | studioBrowse.tsx:391 | Apply (armed) | Click again to replace what is applied now | Click again to replace current |  |
| 12 | studioState.tsx:239 | Status after a failed apply | Could not apply that picture (the download failed, or it is over 40 MB). Try another or try again | Couldn’t apply it: the download failed or the file is over 40 MB. |  |
| 13 | studioPreview.tsx:207 | Hint under the picture grid | Click a picture to select it. Point at the big picture, “Applied now” or “Steam’s own” to compare them large. The corner icon on a picture opens it big. | Click to select. Point at the big picture, “Applied now” or “Steam’s own” to compare. The corner icon enlarges a picture. |  |
| 14 | studioPreview.tsx:211 | "More like this" | Pins this cover’s type and look and makes new ones with only the rest random | Make more like this one, with only the rest random |  |
| 15 | studioPreview.tsx:217 | Copy look | Copies this cover’s settings (JSON) | Copy this cover’s settings |  |
| 16 | studioPreview.tsx:223 | Compare button (aria-label is its only hint) | Compare: selected, current, Steam’s default | Compare with what’s applied and Steam’s own |  |
| 17 | studioSettings.tsx:151 | Setting label | Applies to: {types} / Applies to every cover type | Used by {types} covers / Used by all cover types |  |
| 18 | studioSettings.tsx:333 | Hint, art source | “Capsule” makes the art from the picture you chose. Steam and SteamGridDB bring in that game’s own hero picture instead (a different image). | “Capsule” reuses the picture you chose. Steam and SteamGridDB use the game’s own hero picture instead. |  |
| 19 | studioSettings.tsx:342 | Hint, studio logos | Put your own PNGs (named after the studio) in the Stylizer’s *resources/studios* folder. | Add your own PNGs, named after the studio, to the Stylizer’s studios folder. |  |
| 20 | studioSettings.tsx:357 | Hint, printed items | Only ticked items may be printed. Taglines are real or absent. | Only ticked items appear on the cover. Taglines come from the game or are left out. |  |
| 21 | studioSettings.tsx:407 | Apply (several covers) | Apply needs exactly one cover | Select one cover to apply |  |
| 22 | studioSettings.tsx:411 | Reset | Put back the picture the capsule had before | Restore the previous picture |  |
| 23 | studioSettings.tsx:417 | Save covers | Save {n} PNG files in one zip / Save the 600×900 PNG anywhere you like | Save {n} covers as a zip / Save as a 600×900 PNG |  |
| 24 | studioWork.tsx:105 | Install from file | Pick the package file (.zip) you already have | Choose the Stylizer .zip you downloaded |  |
| 25 | studioWork.tsx:243 | Stop | Stops after the cover being made; the finished ones stay | Stop after the current cover. Finished ones are kept |  |
| 26 | studioWork.tsx:250 | Surprise me | Clears every setting and makes a fresh set at once | Reset every setting and make a new random set |  |
| 27 | studioWork.tsx:260 | Select several covers | Pick several covers at once, for example to save them | Select several covers, e.g. to save them |  |
| 28 | studioWork.tsx:267 | "Show: By look / By picture" group | Put more pictures in the generation pool to compare them | Add more pictures to compare them |  |
| 29 | stylizerSettings.tsx:53 | Stylizer row | Makes worn VHS tape box covers from any picture. It is a separate download (about 65 MB); open it from a game’s artwork, the capsule’s right-click menu or the SteamGridDB window. | Makes VHS tape box covers from any picture. It’s a separate download (about 65 MB). Open it from a game’s artwork or the capsule’s right-click menu. |  |
| 30 | stylizerSettings.tsx:62 | Install from file | Install from the package file (.zip) you already have | Install from a .zip you already have |  |
| 31 | stylizerSettings.tsx:73 | Remove Stylizer | Deletes the add-on (covers already applied stay) | Remove the Stylizer. Covers already applied stay |  |
| 32 | stylizerSettings.tsx:84 | Drafts row | Covers you have not applied are deleted when the window closes; the pictures downloaded for them wait here. | Unapplied covers are deleted when the window closes. Their downloaded pictures are kept. |  |

## 2. Game page artwork

| # | file:line | control | current | proposed |
|---|---|---|---|---|
| 33 | artwork.ts:39 | Library capsule row hint | Vertical cover shown in the library grid | The cover in your library grid |
| 34 | artwork.ts:40 | Wide capsule row hint | Horizontal capsule (Recent Games) | The wide picture in Recent Games |
| 35 | artwork.ts:42 | Logo row hint | Transparent title logo over the hero | The title logo over the page header |
| 36 | artwork.ts:43 | Icon row hint | Small icon in the game list (replaces the one from the exe) | The small icon in your game list |
| 37 | artworkPanel.tsx:236 | Lock icon | Keeps this icon: apply is blocked until you unlock | Lock this icon so it can’t be replaced |
| 38 | artworkPanel.tsx:250 | Forget saved icon | Drop the saved copy of this icon | Delete the saved copy of this icon |
| 39 | artworkPanel.tsx:263 | Cover button | Make a VHS tape box cover from this picture | Make a VHS cover from this picture |
| 40 | artworkPanel.tsx:270 | Apply (disabled) | Steam has no picture for this to apply | Steam has no picture of this type |
| 41 | artworkPanel.tsx:279 | "Replace" checkbox | Also overwrite slots that already have custom artwork | Also replace pictures you’ve already customised |
| 42 | artworkPanel.tsx:289 | SteamGridDB button | Community artwork from SteamGridDB: capsules, wide capsules, heroes, logos and icons | Browse community pictures on SteamGridDB |
| 43 | linksSection.tsx:145 | Logo editor button | Drag and resize the logo on the page header | Move or resize the logo |
| 44 | linksSection.tsx:155 | Logo reset (already default) | The logo is in Steam’s own position | Already in Steam’s own position |
| 45 | logoEditor.tsx:385 | Reset | Reset: back to Steam's own position | Back to Steam’s own position |
| 46 | logoEditor.tsx:396 | Hint bar | Drag to move · sides stretch, corners scale · dot = snap · Ctrl no snap · Alt click through · arrows nudge (Shift ×10) | Drag to move, sides to stretch, corners to scale. Ctrl: no snap. Alt: click through. Arrows nudge (Shift for bigger steps). |
| 47 | artBackupPanel.tsx:69 | Back Up Automatically | Once a day, shortly after Steam’s library loads, in the background (only what is new or changed is copied). That is all it takes; the location below is optional. | Copies new and changed pictures once a day, in the background. The location below is optional. |
| 48 | artBackupPanel.tsx:81 | Backup folder | Empty: the default folder ({path}). Or pick your own, for example on another drive. | Empty uses the default folder ({path}). You can pick another, e.g. on another drive. |
| 49 | artBackupPanel.tsx:96 | Restore Artwork | Puts pictures of the backup (the location above) back into Steam’s folder. “Missing” only adds files that are gone; “All” also replaces files that differ (each replaced file is kept in the backup’s history first). Steam shows them after the library reloads. | Puts backed-up pictures back into Steam’s folder. “Missing” adds only files that are gone; “All” also replaces files that differ (the old ones are kept in the backup history). Reload the library to see them. |

## 3. Emulator widget

| # | file:line | control | current | proposed |
|---|---|---|---|---|
| 51 | emulatorPanel.tsx:211 | Rescan | Look at the game folder again | Scan the game folder again |
| 52 | emulatorPanel.tsx:214 | Pop out | Open every setting in a window over the page | Open all settings in a window |
| 53 | emulatorPanel.tsx:222 | Show all settings | Every setting of this emulator, with one Save | Show all settings of this emulator |
| 54 | emulatorPanel.tsx:248 | Build date | The newest gbe_fork release ({tag}) was published {date} / Date this emulator DLL was built | The newest release is {tag}, from {date} / When this emulator was built |
| 55 | emulatorPanel.tsx:295 | Set up / Apply preview | Shows exactly which lines would change before anything is written | Preview the changes before anything is written |
| 56 | emulatorPanel.tsx:299 | Update DLL | This DLL is older than gbe_fork {tag}: copy the newest over it (backup kept) | Replace it with the newer {tag} (backup kept) |
| 57 | emulatorPanel.tsx:314 | Re-inject | Copy gbe_fork {tag} over this DLL again, even when it is current (backup kept) | Reinstall {tag} even if it’s current (backup kept) |
| 58 | emulatorPanel.tsx:318 | Tidy files | Strip comments and blank lines (originals kept) | Remove comments and blank lines (backup kept) |
| 59 | emulatorPanel.tsx:325 | User Config Panel | User Config Panel: where safe copies go, what runs by itself, your name, API keys | Plugin setup: backup folders, automation, your name, API keys |
| 60 | emulatorPanel.tsx:328 | Open folder | Open this install's folder | Open the folder |
| 61 | emulatorPanel.tsx:351 | Remove avatar | Takes the picture away (a picture that was there before can be brought back with Undo) | Remove the avatar. Undo brings back the previous one |
| 62 | emulatorPanel.tsx:414 | Info on a second copy | This copy of the emulator sits in another folder than the exe Steam starts, so the game does not read it. Usually left over from the release. Apply profile still writes to it to keep both in sync. | This copy isn’t in the folder the game starts from, so the game ignores it. It’s usually left over from the download. Apply profile still updates it. |
| 63 | emulatorPanel.tsx:454 | Clean up | The file is copied to .gpe-bak first; Undo on the live card brings it back | Backs up the file first. Undo on the main card restores it |
| 64 | emulatorEditor.tsx:58 | Setting checkbox (on) | Written in the file. Untick to remove the line (the emulator then uses its own default). | In the file. Untick to remove it and use the default. |
| 65 | emulatorEditor.tsx:58 | Setting checkbox (off) | Not in the file yet. Tick to write it. | Not in the file. Tick to add it. |
| 66 | emulatorEmpty.tsx:41 | Card text: DLL present, not set up | The game carries gbe_fork’s DLL and no steam_settings folder, so no achievements are tracked yet. One click creates the folder; the Set up panel then fills it. | This game has the emulator’s DLL but no steam_settings folder, so no achievements are tracked. One click creates the folder, then Set up fills it. |
| 67 | emulatorEmpty.tsx:42 | Card text: Steam’s own DLL | Steam records nothing for this game, so there are no unlocks to show. Replacing the DLL with gbe_fork’s makes its achievements trackable. The original is kept as .gpe-bak and Undo puts it back. A game protected by Steam DRM or an anti-cheat may refuse to start with another DLL. | Steam records nothing for this game, so there are no unlocks to show. Replacing the DLL with gbe_fork’s lets its achievements be tracked. The original is backed up and Undo restores it. Games with Steam DRM or anti-cheat may refuse to start. |
| 68 | emulatorEmpty.tsx:43 | Card text: other emulator | The steam_api DLL here is not Valve’s and not gbe_fork’s, and no emulator config file was found beside it, so there is nothing this plugin can read or write. | This steam_api DLL belongs to another emulator and has no config file beside it, so there’s nothing to read or write. |
| 69 | emulatorEmpty.tsx:127 | Create | Creates steam_settings next to the DLL | Create the steam_settings folder next to the DLL |
| 70 | emulatorEmpty.tsx:131 | Swap DLL | Backs the original up as .gpe-bak, Undo restores it | Keeps the original as a backup. Undo restores it |
| 71 | emulatorEmpty.tsx:136 | Start fresh | Ignores the snapshot and starts with a fresh, empty steam_settings (the snapshot stays) | Start empty instead of from the snapshot (the snapshot is kept) |
| 72 | emulatorSnapshot.tsx:125 | Restore missing | Puts back the files that are gone; nothing is overwritten | Restore the missing files only |
| 73 | emulatorSnapshot.tsx:130 | Restore all | Puts the snapshot's version of the changed files back (the current ones are copied to .gpe-bak first) | Restore changed files from the snapshot (current ones are backed up first) |
| 74 | emulatorSnapshot.tsx:134 | Update snapshot | Keep the files as they are now as the new snapshot | Save the current files as the new snapshot |
| 75 | emulatorSnapshot.tsx:157 | Retake snapshot | Take the snapshot again from the files as they are now ({n} files, last taken {date}) | Retake the snapshot from the current files ({n} files, last taken {date}) |
| 76 | emulatorStub.tsx:41 | Restore exe | Puts the original exe back (the unpacked one is overwritten) | Restore the original exe |
| 77 | emulatorStub.tsx:78 | Unpack | Close the game first. The original is kept as .gpe-bak. | Close the game first. The original is kept as a backup. |
| 78 | emulatorsTab.tsx:27 | "Always replace" label | Put this right on every visit to a game page, even though Apply Automatically is off | Fix this on every game page visit, even with Apply Automatically off |
| 79 | emulatorsTab.tsx:77 | Steam ID | Keep each game’s ID (the stock 7656119796… one for most), use your own, or type one. Your own ID makes friends and avatars work, and it is your real ID inside the game. | Keep each game’s ID, use your own, or type one. Your own ID makes friends and avatars work, but the game then sees your real ID. |
| 80 | emulatorsTab.tsx:114 | Emulator Achievement Popups | The popup some emulators draw inside the game. Turn it Off when this plugin’s Steam-style toast should be the only one; otherwise a game with both shows two popups for one unlock. Native Steam games are never affected. | The popup some emulators draw in the game. Turn it off if you want only this plugin’s toast, or you get two per unlock. Steam games are never affected. |
| 81 | emulatorsTab.tsx:118 | Save Folder Name | gbe_fork games: the folder under %AppData% that holds saves and achievements. One name for every game keeps them in a single place (and in front of Achievement Watcher). Empty keeps each game’s. | The folder under %AppData% that holds saves and achievements. One name for every game keeps them together. Empty keeps each game’s own. |
| 82 | emulatorsTab.tsx:124 | Apply Automatically | When a game’s page opens or a game gets linked, bring its emulator files in line with this whole profile (backups are made first). Off by default: use Apply on the game’s page or Fix All below, or switch on “Always replace” for only the items you never want to differ (your name, say). | Brings a game’s emulator files in line with this profile when its page opens or it gets linked (backups first). Off by default: use Apply on the game’s page or Fix All below. Items set to “Always replace” are fixed anyway. |
| 83 | emulatorsTab.tsx:134 | Keep a Snapshot of steam_settings | A copy of each gbe game’s steam_settings (configs, achievement list and pictures, stats, avatar) is kept in this plugin’s folder, away from the game. When a game update removes or changes those files the widget says so and puts them back (with Set Up Automatically on, files that are only missing come back by themselves). Changed files are never overwritten without a click. | Keeps a copy of each game’s steam_settings in this plugin’s folder. If a game update removes or changes those files, the widget says so and restores them. Changed files are never overwritten without a click. |
| 84 | emulatorsTab.tsx:144 | Set Up Automatically | When a game’s Emulator widget is shown, do its waiting Set up steps by itself (save path, interfaces file, achievement list with pictures, stats, your profile, unlocks from an old save). Each step is backed up and Undo takes it back. The optional DLL update is never done on its own. Off by default. | Does a game’s waiting Set up steps when its Emulator widget shows (save path, achievement list, stats, your profile, old unlocks). Each step is backed up and Undo reverses it. The DLL update is never automatic. Off by default. |
| 85 | emulatorsTab.tsx:154 | Display Emulator Widget | Show the Emulator widget on every game page that has an emulator. Off by default: the widget then only unfolds together with the page settings (the button at the right end of the tab row). Each game can override this in its page settings. | Shows the Emulator widget on every game page with an emulator. Off by default: it then opens only with the page settings. Each game can override this. |
| 86 | emulatorsTab.tsx:246 | Emulator Updates hint | Compares the build date of each game’s emulator DLL with the newest gbe_fork release, and can put that release’s DLL into place. | Checks each game’s emulator against the newest release and can update it. |
| 87 | emulatorMeta.ts:17 | SteamID64 field help | The 17-digit Steam ID the game sees. The default 7656119796… is the stock one. | The 17-digit Steam ID the game sees. 7656119796… is the emulator’s default. |
| 88 | emulatorMeta.ts:132 | Read-only field help | Managed by the emulator pack; not edited here. | Set by the emulator; not editable here. |
| 89 | statsControl.tsx:40 | Accept any stat | Counter achievements need stats the emulator does not know yet. This lets it accept any stat the game defines (allow_unknown_stats=1 in configs.main.ini). With a Steam Web API key (Settings, API Keys) the plugin writes the game's real stats list instead. | Counter achievements need stats the emulator doesn’t know yet. This lets it accept any stat the game uses. With a Steam Web API key (Settings > API Keys) the game’s real stats list is written instead. |
| 90 | statsControl.tsx:69 | Get stats | Writes steam_settings/stats.json from the stats Steam lists for this game, so counter achievements can reach their goal | Get this game’s stats from Steam so counter achievements can finish |
| 91 | saveStatus.tsx:100 | Carry unlocks over | Copies the {n} unlocks into the save file this emulator reads. The old file is not changed. | Copy the {n} unlocks to where this emulator reads them. The old file stays |
| 92 | achievementInject.tsx:55, :67 | Create achievement list | Creates steam_settings/achievements.json (with the pictures) from the game’s Steam achievement list (… so the emulator can unlock them) | Create the achievement list, with pictures, from Steam’s data |

## 4. Settings pages

| # | file:line | control | current | proposed |
|---|---|---|---|---|
| 93 | settings.tsx:542 | Matching hint | How matching works: the plugin searches the Steam store for each non-Steam game by its name (and, if that misses, by its exe / install-folder name) and links it to the best result — that powers the Store / Community / Guides row, About and News & Updates on its page. Wrong or missing? Type its AppID (the number in its Steam store URL) or click Guess to see candidates. You can also fix it from the gear on the game’s own page. | The plugin searches the Steam store for each non-Steam game by name (then by exe or folder name) and links the best result. That powers its Store/Community row, About and News. Wrong or missing? Type its AppID (the number in its store URL) or click Guess. The gear on the game’s page works too. |
| 94 | settings.tsx:580 | Bulk-select tip | Tip: Shift+click selects a range. | Shift+click selects a range. |
| 95 | settings.tsx:737 | Links hint | Quick links shown in a Links box at the top of the right column of a game’s page. Switch a link off here to hide it everywhere; the gear on a game’s page can switch links for just that game. | Quick links in a box at the top of a game page’s right column. Switch one off to hide it everywhere, or per game from the page gear. |
| 96 | settings.tsx:822 | News hint | For non-Steam games matched to a Steam game: a section on the game’s page, like a real game’s. Pulled from that game’s Steam announcements. | A News section on matched non-Steam games’ pages, taken from the Steam game’s announcements. |
| 97 | settings.tsx:838 | News filter | “Update history” shows posts Steam tags as patch notes plus official posts whose titles look like updates (patch, hotfix, version numbers…). If a game has none, the latest official announcements are shown instead. | “Update history” shows patch-note posts and official posts that look like updates (patch, hotfix, version numbers…). If there are none, the latest official announcements show instead. |
| 98 | settings.tsx:939 | Help Size on Disk With Non-Steam Games | Tells the Size on Disk plugin where each non-Steam game lives (it otherwise waits for Steam to answer and sometimes gives up). Folders it already knows, or you cleared there, are left alone. Applies at the next Steam start. | Shows sizes for non-Steam games in the Size on Disk stat. Folders already known are left alone. Applies at the next Steam start. |
| 99 | settings.tsx:977 | Check Steam for the Newest Version | Asks api.steamcmd.net (a public mirror of Steam’s app info) which build is the newest public one. Only the game’s AppID is sent. Off: the installed version only. | Asks a public Steam app-info service for the newest public build. Only the game’s AppID is sent. Off: installed version only. |
| 100 | settings.tsx:1010 | Long Version Text | Wrap: a long value goes onto a second line. Shorten: it is cut with … (the full text stays in the tooltip). | Wrap: long values continue on a second line. Shorten: they’re cut with … (hover for the full text). |
| 101 | settings.tsx:1069 | Taller Artwork Header | Steam gives non-Steam game pages a shorter header (logo + background art) than real games. Turn this on to use the same height a real game gets. | Non-Steam game pages get a shorter header than Steam games. Turn on for the same height. |
| 102 | settings.tsx:1080 | Header Height | 0 is Steam’s own height for non-Steam games; 100 is exactly a real game’s header, the maximum. Below 0 makes it shorter. | 0 is Steam’s height for non-Steam games, 100 matches a Steam game’s header (the maximum). Below 0 is shorter. |
| 103 | settings.tsx:1111 | Tidy Page Buttons | Puts the button row on a game page in a fixed order (fold all, About, favourite, Manage) and moves the SteamGridDB (SG) and Collections+ (C+) buttons into the Manage menu, as entries that open the same thing. Off: the row stays as Steam and the other plugins make it. | Puts the buttons on a game page in a fixed order (fold all, About, favourite, Manage) and moves buttons added by other plugins into the Manage menu. Off: Steam’s own layout. |
| 104 | settings.tsx:1124 | Foldable Widgets | Click a widget’s title on a game page (or the button next to the heart) to fold it down to its header. Choose which pages get this: games from Steam’s store, non-Steam games, or both. | Click a widget’s title (or the button next to the heart) to fold it to its header. Choose which pages get this: Steam games, non-Steam games, or both. |
| 105 | settings.tsx:1127 | Widget Fold Animation | How a widget folds on a game page. Slide: only the height moves (safest). Fade: the content fades as well, can flash black on some GPUs or page colours. Instant: no animation. | Slide is the safest. Fade also fades the content but can flash black on some setups. Instant: no animation. |
| 106 | settings.tsx:1142 | Community Content Widget | Non-Steam games matched to a Steam game: Steam’s own Community Content section (screenshots, videos, artwork, guides) at the bottom of the page, like a real game’s. | Shows Steam’s Community Content (screenshots, videos, artwork, guides) at the bottom of matched non-Steam games’ pages. |
| 107 | settings.tsx:1153 | Default Widget State Persistence | Fold any widget on a game page by clicking its title (or all of them with the button next to the heart). On: games remember which widgets are folded. Off: every visit starts unfolded. A game’s gear menu can override this per game. | On: games remember which widgets are folded. Off: every visit starts unfolded. Each game can override this from its gear menu. |
| 108 | settings.tsx:1270 | Show Achievements | For non-Steam games matched to a Steam game: unlocked achievements read from the save files Steam emulators (Goldberg / GSE, CODEX / RUNE, OnlineFix, EMPRESS, …) already keep on this PC, with names, icons and rarity from Steam. Appears only when a save is found. Read-only. | Shows unlocked achievements for matched non-Steam games, read from the emulator save files already on this PC, with names, icons and rarity from Steam. Appears only when a save is found. Read-only. |
| 109 | settings.tsx:1293 | Extra Achievement Folders | Other places to look for achievement saves, one folder per line — searched for every game, on top of the usual emulator locations and the folders Achievement Watcher watches. A single game’s save can be set from the gear on its page. | More folders to search for achievement saves, one per line, for every game. A single game’s save can be set from the gear on its page. |
| 110 | settings.tsx:1337 | Fullscreen notifications | A notification on top of a fullscreen game can knock it out of fullscreen (The Last Flight does). Wait: the sound plays at once and the notification shows when you leave the game. Right away: it shows over the game. | A notification over a fullscreen game can knock some games out of fullscreen. Wait: the sound plays now and the notification shows when you leave the game. Right away: it shows over the game. |
| 111 | settings.tsx:1352 | Steam’s Own Notifications Over Fullscreen Games | Steam hides its own toasts (friends, downloads, achievements of games from its store) while a fullscreen game is on the main monitor. On: they are shown anyway, like the separate “Fullscreen Notifications Fix” plugin (turn that one off). Works only in borderless fullscreen, and the toast window can take the focus from the game: some games then minimize. Our own unlock toasts for non-Steam games are always shown over fullscreen games. | Steam hides its toasts (friends, downloads, achievements) while a fullscreen game is on the main monitor. On: they show anyway. Works only in borderless fullscreen, and the toast can take focus from the game, so some games minimize. Unlock toasts for non-Steam games always show. |
| 112 | settings.tsx:1407 | Notification Sound (Steam Games) | Steam draws the achievement toast of a game from its store itself; this is the sound that plays with it. “Same as Non-Steam” follows the sound above. | The sound for Steam games’ own achievement toast. “Same as Non-Steam” follows the sound above. |
| 114 | backupParts.ts:21 (shown by settings.tsx:1563, :1638) | "Settings" backup item | Every option of this plugin, including your emulator profile and sound choices. | All your settings, including the emulator profile and sounds. |
| 115 | backupParts.ts:23 | "Icon & Artwork Records" backup item | Only the records: the list icons the plugin remembers, icon locks, and which pictures it applied. The picture files themselves are in the Artwork Backup (below). | Only the records: remembered list icons, icon locks and which pictures were applied. The picture files are in the Artwork Backup below. |
| 116 | settings.tsx:1694 | Not-installed check | Dims a non-Steam game whose exe is gone, leaves it out of the “Installed” filter, and shows “Not Installed” on its page. Checked shortly after Steam starts, when you open a game, and with Check Now. | Dims non-Steam games whose exe is gone, hides them from the “Installed” filter and marks their page “Not Installed”. Checked at Steam start, when you open a game, and with Check Now. |
| 117 | settings.tsx:1723 | Open save location | Adds “Open save location” next to “Browse local files” in Steam’s game menu (right-click a game, or the gear on its page → Manage), for Steam and non-Steam games. Paths come from PCGamingWiki and only ones that exist on this PC are offered; for matched non-Steam games the achievement save folders are listed too. | Adds “Open save location” to Steam’s game menu (right-click a game, or the page gear > Manage). Only save folders that exist on this PC are offered; matched non-Steam games also list their achievement save folders. |
| 118 | settings.tsx:1738 | Remembered list icons | Steam draws a non-Steam game’s list icon from its exe, so it turns into a grey square once the exe is gone. This keeps a copy of each icon while the game exists and keeps showing it afterwards. {n} remembered so far (a game whose exe is already gone can’t be remembered). “Capture Now” scrolls the game list once so every game’s icon is saved. | Keeps showing a non-Steam game’s list icon after its exe is gone, instead of Steam’s grey square. {n} remembered so far. “Capture Now” scrolls the game list once to save every icon. |
| 119 | settings.tsx:1762 | Tags and features | Gives a matched game its Steam match’s tags and features (Single-player, Co-op, Indie …) so Steam’s own filters and collections include it. Looked up a few at a time, remembered for 30 days. | Gives matched games their Steam tags and features (Single-player, Co-op…) so Steam’s filters and collections include them. Looked up gradually, kept for 30 days. |
| 120 | settings.tsx:1782 | Reset note | Native-style game pages for non-Steam games, News & Updates, About panel and quick links. Reset forgets the display preferences on this page (not your matches, links, backups, saved icons, fold memory or emulator profile). | Reset forgets this page’s display preferences, not your matches, links, backups, saved icons, fold memory or emulator profile. |
| 121 | setupWindow.tsx:197 | Setup window hint | Reopen any time: the card at the top of Settings, or the sliders button of the emulator widget | Reopen it from the card at the top of Settings or from the emulator widget. |
| 122 | steamToolsTab.tsx:84 | Restart in Developer Mode | Closes Steam and starts it again with -dev. Untested: if Steam stays closed, start it yourself. | Restarts Steam with -dev. Untested: if Steam doesn’t come back, start it yourself. |
| 123 | playtimeUi.tsx:73 | Import play time | Reads the hours that plugin recorded (its file is never changed). Safe to run again. | Reads play time recorded by the other tool. Its file is never changed, so it’s safe to run again. |
| 124 | launchOptionsPanel.tsx:91 | Global options badge | The options set in Settings > Steam, added while this game launches | Your global launch options, added while this game launches |

## 5. Page buttons / links / play bar

| # | file:line | control | current | proposed |
|---|---|---|---|---|
| 125 | playbarPlaytime.ts:82 | Play time stat tooltip | Counted by Steam Nativefier | Counted by this plugin |
| 126 | playbarSettings.tsx:106 | Reset play bar | Default order, everything shown | Reset to the default order, everything shown |
| 127 | playbarSettings.tsx:150 | "Native" badge | Steam draws this one itself: it is only moved or hidden, never changed | Drawn by Steam: you can move or hide it, not change it |
| 128 | matchPanel.tsx:186 | No-match message | No confident match for “{name}”. Pick the right game from the list, or paste its store link — then this page gets Store/Community links, About and News & Updates. | No confident match for “{name}”. Pick the right game or paste its store link to get Store/Community links, About and News here. |

## 6. Other

| # | file:line | control | current | proposed |
|---|---|---|---|---|
| 129 | libraryList.ts:574 | Hover on a dimmed library entry | Not installed (exe missing) | Not installed |
| 130 | achievementsOverlay.tsx:279 | Hidden achievement text | Details for this achievement will be revealed once unlocked | Hidden until you unlock it |
| 131 | achievementsOverlay.tsx:409 | Hidden achievements note | Details for each achievement will be revealed once unlocked | Details appear once unlocked |
| 132 | achievementsPanel.tsx:113 | Save-source note | No save found on this PC: showing the copy kept from your last read. | No save found. Showing the copy from your last read. |

## Notes for the approval pass

- Row numbers 50 and 113 are intentionally unused; there are 130 rows.
- Rows 98 and 123 were written without a way to confirm what the other plugin or tool exactly does from the strings alone; check the wording against what the feature really shows.
- Row 111 drops the advice to turn off the separate fullscreen-notifications plugin. If that conflict still matters, say "Don’t combine with another fullscreen-notification fix" instead.
- Row 9: if more picture types gain covers later, this one string becomes wrong. A shared constant would keep the three places in sync when it is applied.
- Not listed because they were fine: short button titles (Close (Esc), Undo, Open folder, Hide/Show the key), Section/SettingRow labels, the achievement and rarity descriptions, library-health hints, and the `launchOptions.ts` chip hints.
