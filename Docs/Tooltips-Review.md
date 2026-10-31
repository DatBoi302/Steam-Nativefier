# Tooltip wording review (second pass)

Nothing is edited in the source yet. The first version, with your comments, is commit `70e8ba4`. Row numbers are the same as before, so your comments still match. File references are left out; I look each string up by its text when applying.

**Result:** 130 rows → **16 tooltips removed**, 2 pairs merged, the rest shortened or kept. Your decisions are kept as you wrote them: row 1 removed, rows 4 and 5 unchanged, rows 2, 3 and 11 as you edited them.

## Rules used

- **A tooltip is kept only when it adds something the visible label does not:** the control is an icon, the label is vague or jargon, the action has a consequence (replaces, deletes, backs up), or a disabled control needs a reason.
- **Removed** when the label already says it, or the tooltip only restated it.
- Tooltip: one plain sentence, 60 characters or fewer. Setting descriptions: at most two short sentences; the first must work alone.
- No code names or file internals, no other plugins or tools by name, sentence case, app words (picture, cover, Steam’s own, game page).
- One string used in several places (rows 6/40, 9, 24/30, 92) becomes one shared constant.

## A. Tooltip removed (16)

| # | Control | Why it goes |
|---|---|---|
| 1 | “Animated” filter chip | Your decision |
| 8 | Make covers (enabled) | The label says it. Disabled reason stays (row 9) |
| 15 | Copy look | The label says it; “(JSON)” is internal |
| 27 | Select several | The label says it |
| 38 | Forget saved icon | Restates the label |
| 41 | “Also replace existing custom art” switch | Restates its own visible label |
| 42 | Browse SteamGridDB… | The label says it |
| 43 | Adjust Logo | The label says it |
| 69 | Create settings (enabled) | The label says it. Disabled reason stays: “Match this game to its Steam page first” |
| 72 | Restore missing | The label says it. Row 73 covers the contrast |
| 76 | Put the original back | The label says it |
| 86 | Emulator Updates hint | The section title and the row below say it |
| 121 | Setup window hint | You are already inside that window |
| 54 (plain) | Build date “built …” | Restates the label. Only the “newest release is …” tooltip stays |
| 44 (enabled) | Reset Logo | Restates the label. Only the disabled reason stays |
| 30 | Stylizer settings “install from file” | Merged into row 24 (same control, same text) |

## B. New wording (everything else)

### 1. Art studio

| # | Control | Wording |
|---|---|---|
| 2 | Open game page | Open game on SteamGridDB |
| 3 | Open picture page | Open picture on SteamGridDB |
| 4 | Steam’s own (enabled) | *unchanged* |
| 5 | Steam’s own (no match) | *unchanged* |
| 6, 40 | Steam’s own / Apply (nothing to take) | Steam has no picture of this type |
| 7 | Save pictures | Save {n} pictures as a zip / Save this picture |
| 9 | Disabled for non-capsule types (3 places) | Only for the library capsule so far |
| 10 | Apply, several selected | Select one picture to apply |
| 11 | Apply, armed | Click again to replace current |
| 12 | Failed apply (status line) | Couldn’t apply it: the download failed or the file is over 40 MB. |
| 13 | Hint under the grid | Click to select. Point at the big picture, “Applied now” or “Steam’s own” to compare. The corner icon enlarges a picture. |
| 14 | More like this | Make more like this one; only the rest is random |
| 16 | Compare button (icon only) | Compare with what’s applied and Steam’s own *(also as `title`, now it has only an aria-label)* |
| 17 | “Applies to” label | Used by {types} covers / Used by all cover types |
| 18 | Art source hint | “Capsule” reuses your picture. Steam and SteamGridDB use the game’s own hero picture instead. |
| 19 | Studio logos hint | Add your own PNGs, named after the studio, to the Stylizer’s studios folder. |
| 20 | Printed items hint | Taglines come from the game or are left out. *(first sentence only repeated the ticks)* |
| 21 | Apply, several covers | Select one cover to apply |
| 22 | Reset | Restore the previous picture |
| 23 | Save covers | Save {n} covers as a zip / Save as a 600×900 PNG |
| 24 | Install Stylizer from file (studio and Settings) | Choose the Stylizer .zip you downloaded |
| 25 | Stop | Stop after the current cover. Finished ones are kept |
| 26 | Surprise me | Reset every setting and make a new random set |
| 28 | Show: By look / By picture | Add more pictures to compare them |
| 29 | Stylizer row | Makes VHS tape box covers from any picture. It’s a separate download of about 65 MB, opened from a game’s artwork. |
| 31 | Remove Stylizer | Remove the Stylizer. Covers already applied stay |
| 32 | Drafts row | Unapplied covers are deleted when the window closes. Their downloaded pictures are kept. |

### 2. Game page artwork

| # | Control | Wording |
|---|---|---|
| 33 | Library capsule | The cover in your library grid |
| 34 | Wide capsule | The wide picture in Recent Games |
| 35 | Logo | The title logo over the page header |
| 36 | Icon | The small icon in your game list |
| 37 | Lock icon | Lock this icon so it can’t be replaced |
| 39 | Cover button (icon only) | Make a VHS cover from this picture *(while editing: Edit this cover’s look)* |
| 44 | Reset Logo (disabled only) | Already in Steam’s own position |
| 45 | Logo editor reset (icon only) | Back to Steam’s own position |
| 46 | Logo editor hint bar | Drag to move, sides to stretch, corners to scale. Ctrl: no snap. Alt: click through. Arrows nudge (Shift for bigger steps). |
| 47 | Back Up Automatically | Copies new and changed pictures once a day, in the background. The location below is optional. |
| 48 | Backup folder | Empty uses the default folder ({path}). You can pick another, e.g. on another drive. |
| 49 | Restore Artwork | Puts backed-up pictures back into Steam’s folder. “Missing” adds only files that are gone; “All” also replaces changed ones (the old ones are kept). |

### 3. Emulator widget

| # | Control | Wording |
|---|---|---|
| 51 | Rescan | Scan the game folder again |
| 52 | Pop out | Open all settings in a window |
| 53 | Show all settings | Show all settings of this emulator |
| 54 | Build (only when older) | The newest release is {tag}, from {date} |
| 55 | Apply profile | Preview the changes before anything is written |
| 56 | Update DLL | Update to {tag} (a backup is kept) |
| 57 | Re-inject | Reinstall {tag} even if it’s current (backup kept) |
| 58 | Tidy files | Remove comments and blank lines (backup kept) |
| 59 | Plugin setup (icon only) | Backup folders, automation, your name, API keys |
| 60 | Open folder | Open the folder |
| 61 | Remove avatar | Remove the avatar. Undo brings back the previous one |
| 62 | Second copy info | The game ignores this copy. Apply profile still updates it. |
| 63 | Clean up | Backs up the file first. Undo on the main card restores it |
| 64 | Setting checkbox, on | In the file. Untick to remove it and use the default. |
| 65 | Setting checkbox, off | Not in the file. Tick to add it. |
| 66 | Card: DLL present, not set up | This game has the emulator’s DLL but no steam_settings folder, so no achievements are tracked. One click creates the folder, then Set up fills it. |
| 67 | Card: Steam’s own DLL | Steam records nothing for this game. Replacing its DLL with gbe_fork’s lets achievements be tracked (original backed up, Undo restores it). Games with Steam DRM or anti-cheat may refuse to start. |
| 68 | Card: other emulator | This steam_api DLL belongs to another emulator and has no config file beside it, so there’s nothing to read or write. |
| 69 | Create settings (disabled only) | Match this game to its Steam page first |
| 70 | Swap DLL | Keeps the original as a backup. Undo restores it |
| 71 | Start fresh | Start empty, not from the snapshot (it is kept) |
| 73 | Restore all | Also restores changed files (current ones are backed up) |
| 74 | Update snapshot | Save the current files as the new snapshot |
| 75 | Retake snapshot | Retake from the current files ({n} files, taken {date}) |
| 77 | Unpack | Close the game first. The original is kept as a backup. |
| 78 | Always replace | Fixes this on every visit, even with Apply Automatically off |
| 79 | Steam ID | Keep each game’s ID, use your own, or type one. Your own ID makes friends and avatars work, but the game then sees your real ID. |
| 80 | Emulator Achievement Popups | The popup some emulators draw in the game. Turn it off to get only this plugin’s toast, not two per unlock. Steam games are never affected. |
| 81 | Save Folder Name | The folder under %AppData% that holds saves and achievements. One name for every game keeps them together; empty keeps each game’s own. |
| 82 | Apply Automatically | Brings a game’s emulator files in line with this profile when its page opens or it gets linked (backups first). Off by default; items set to “Always replace” are fixed anyway. |
| 83 | Keep a Snapshot | Keeps a copy of each game’s steam_settings in this plugin’s folder. If a game update removes or changes those files, the widget says so and restores them on your click. |
| 84 | Set Up Automatically | Does a game’s waiting Set up steps when its Emulator widget shows (save path, achievement list, stats, your profile, old unlocks). Each step is backed up and Undo reverses it; the DLL update is never automatic. |
| 85 | Display Emulator Widget | Shows the Emulator widget on every game page with an emulator. Off by default: it then opens only with the page settings, and each game can override this. |
| 87 | SteamID64 help | The 17-digit Steam ID the game sees. 7656119796… is the emulator’s default. |
| 88 | Read-only field | Set by the emulator; not editable here. |
| 89 | Allow unknown stats | Lets counter achievements use any stat the game defines. With a Steam Web API key (Settings > API Keys) the game’s real stats list is written instead. |
| 90 | Add stats | Get the game’s stats from Steam for counter achievements |
| 91 | Carry unlocks over | Copy unlocks to the emulator’s save; the old one stays |
| 92 | Add achievements (2 places) | Create the achievement list and pictures from Steam’s data |

### 4. Settings pages

| # | Control | Wording |
|---|---|---|
| 93 | Matching | The plugin searches the Steam store for each non-Steam game by name and links the best result. Wrong or missing? Type its AppID or click Guess. |
| 94 | Bulk select | Shift+click selects a range. |
| 95 | Links | Quick links in a box at the top of a game page’s right column. Switch one off to hide it everywhere, or per game from the page gear. |
| 96 | News | A News section on matched non-Steam games’ pages, taken from the Steam game’s announcements. |
| 97 | News filter | “Update history” shows patch notes and update-like official posts. If there are none, the latest official announcements show instead. |
| 98 | Help Size on Disk… | Lets sizes show for non-Steam games. Applies at the next Steam start. |
| 99 | Check Steam for newest version | Asks a public Steam app-info service for the newest public build. Only the game’s AppID is sent. |
| 100 | Long Version Text | Wrap continues long values on a second line. Shorten cuts them with … (hover for the full text). |
| 101 | Taller Artwork Header | Non-Steam game pages get a shorter header than Steam games. Turn on for the same height. |
| 102 | Header Height | 0 is Steam’s height for non-Steam games, 100 matches a Steam game’s header (the maximum). Below 0 is shorter. |
| 103 | Tidy Page Buttons | Puts the buttons on a game page in a fixed order (fold all, About, favourite, Manage) and moves buttons added by other plugins into the Manage menu. |
| 104 | Foldable Widgets | Click a widget’s title (or the button next to the heart) to fold it to its header. Choose which pages get this: Steam games, non-Steam games, or both. |
| 105 | Widget Fold Animation | Slide is the safest. Fade also fades the content but can flash black on some setups. |
| 106 | Community Content Widget | Shows Steam’s Community Content (screenshots, videos, artwork, guides) at the bottom of matched non-Steam games’ pages. |
| 107 | Widget State Persistence | On: games remember which widgets are folded. Off: every visit starts unfolded. Each game can override this from its gear menu. |
| 108 | Show Achievements | Shows unlocked achievements for matched non-Steam games, read from emulator saves already on this PC. Appears only when a save is found. |
| 109 | Extra Achievement Folders | More folders to search for achievement saves, one per line, for every game. A single game’s save can be set from the gear on its page. |
| 110 | Fullscreen notifications | A notification over a fullscreen game can knock some games out of fullscreen. Wait plays the sound now and shows the notification when you leave the game. |
| 111 | Steam’s Own Notifications Over Fullscreen | Shows Steam’s own toasts (friends, downloads, achievements) over a fullscreen game. Works only in borderless fullscreen, and some games minimize when the toast takes focus. |
| 112 | Notification Sound (Steam Games) | The sound for Steam games’ own achievement toast. “Same as Non-Steam” follows the sound above. |
| 114 | Backup: Settings | All your settings, including the emulator profile and sounds. |
| 115 | Backup: Icon & Artwork Records | Only the records: remembered list icons, icon locks and which pictures were applied. The picture files are in the Artwork Backup below. |
| 116 | Not-installed check | Dims non-Steam games whose exe is gone, hides them from the “Installed” filter and marks their page “Not Installed”. Checked at Steam start, when you open a game, and with Check Now. |
| 117 | Open save location | Adds “Open save location” to Steam’s game menu (right-click a game, or the page gear > Manage). Only save folders that exist on this PC are offered; matched non-Steam games also list their achievement save folders. |
| 118 | Remembered list icons | Keeps showing a non-Steam game’s list icon after its exe is gone, instead of Steam’s grey square. {n} remembered so far; “Capture Now” saves every icon by scrolling the game list. |
| 119 | Tags and features | Gives matched games their Steam tags and features (Single-player, Co-op…) so Steam’s filters and collections include them. Looked up gradually, kept for 30 days. |
| 120 | Reset | Reset forgets this page’s display preferences, not your matches, links, backups, saved icons, fold memory or emulator profile. |
| 122 | Restart in Developer Mode | Restarts Steam with -dev. Untested: if Steam doesn’t come back, start it yourself. |
| 123 | Import play time | Reads play time recorded by the other tool. Its file is never changed, so it’s safe to run again. |
| 124 | Global options badge | Your global launch options, added while this game launches |

### 5. Page buttons / links / play bar

| # | Control | Wording |
|---|---|---|
| 125 | Play time stat | Counted by this plugin |
| 126 | Reset play bar | Reset to the default order, everything shown |
| 127 | “Steam’s own” badge | Drawn by Steam: you can move or hide it, not change it |
| 128 | No-match message | No confident match for “{name}”. Pick the right game or paste its store link to get Store/Community links, About and News here. |

### 6. Other

| # | Control | Wording |
|---|---|---|
| 129 | Dimmed library entry | Not installed |
| 130, 131 | Hidden achievement | Hidden until you unlock it / Details appear once unlocked |
| 132 | Save-source note | No save found. Showing the copy from your last read. |

## Open points for you

- **Rows 98 and 123:** I could not confirm from the code alone what the other plugin or tool does. The wording is the safest guess; tell me if it is off.
- **Row 111:** the advice to turn off the separate fullscreen-notifications plugin is gone. Say so if that conflict still matters.
- **Row 20:** only the tagline rule is left; the first sentence just repeated the tick boxes.
- **Row 59:** the old text named the panel “User Config Panel”; the new one describes what is in it instead.

Say “apply” and I edit the source: one pass through every row above, shared strings as constants, then build and spot-check on the live Steam.
