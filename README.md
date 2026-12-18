<img src="assets/steam-nativefier.svg" width="96" alt="" align="right">

# Steam Nativefier

A [Millennium](https://steambrew.app) plugin that makes your non-Steam games feel like they actually belong in your Steam library.

Add a game to Steam yourself and you get a pretty sad page: a grey box, a Play button, and not much else. Steam Nativefier works out which Steam game it is and fills the page in like a real store game's page. You get achievements that actually work, news, the Community Hub, play time, artwork, and the rest. On top of that it adds a bunch of things I wanted on every game page, Steam games included.

It sticks to Steam's own look and follows whatever theme you run. Roughly 90% of Steam themes work, and Minimal Dark gets extra love.

![System Shock, added to Steam by hand, with its full Steam page: header, play bar stats, news, links and achievements](Docs/Images/readme/game-page.png)
<sub>System Shock is a non-Steam game here. Everything on this page is the plugin's doing.</sub>

> Heads up: this is a personal project that grew a lot. Some parts are rougher than others, and I note those below.

## Getting it

1. Download `SteamNativefierSetup.exe` from the [latest release](https://github.com/DatBoi302/Steam-Nativefier/releases/latest).
2. Run it. If you don't have Millennium yet, it offers to download and run the official Millennium installer for you (or opens the Millennium site if you'd rather do it yourself).
3. Pick the optional modules you want (they're all ticked, and all recommended).
4. Let it start Steam when it finishes. The modules finish installing in the background a few seconds after Steam starts.

The plugin keeps itself up to date (see [Updates](#updates)), so you only run the installer once.

### Two free keys

Neither is required. They each unlock one thing:

- **Steam Web API key**: reads a game's stats list, which achievements based on counters ("kill 100 enemies") need to unlock. Get one at [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey) with any domain name. Takes a minute. It stays on your PC and only goes to Steam.
- **SteamGridDB API key**: the artwork browser. Get one at [steamgriddb.com/profile/preferences/api](https://www.steamgriddb.com/profile/preferences/api). Even quicker.

Both settings have a "Get a key" button that opens the right page.

## What it does

### Non-Steam games get the full Steam treatment

- **Finds the Steam game for you.** It matches each non-Steam game to its Steam AppID by name. If it guesses wrong, or can't find one, you pick the right game yourself.
- **The real page layout.** Store Page, DLC, Community Hub, Points Shop, Discussions, Guides, Workshop, Market and Support buttons. The About panel can use Steam's own Game Info drawer.
- **News and updates** in Steam's Activity style. Click a post to open Steam's own article view, with comments and likes. New posts get a NEW chip.
- **Community Content** widget (screenshots, artwork, guides) from the matched game.
- **Knows where each copy came from.** GOG, Epic, Xbox, Ubisoft, Battle.net, EA, Amazon, itch.io: read from how the game is started, its folder and the store's own records, also for copies made without the store's installer. The game page shows "Store: GOG" in Game Info and a link to the game on that store. A game started through a launcher no longer shows the launcher as the game. A GOG or Epic copy is matched to its Steam game by its store id, before any guess by name. A game with no Steam match still gets a full About panel in Steam's own Game Info drawer: description, developer, publisher, genres, release date and cover from GOG's games database, the store itself or PCGamingWiki, kept on disk. Its store pictures can be set as the game's artwork with one click (never by themselves). Switch: Library & artwork > Look up games by store id and name. A folder that only GOG's registry names shows "GOG (registry only)".
- **Add games from other stores.** Settings > Add games (also in Steam's Games menu) lists your installed GOG and Epic games and your whole Epic library, and shows which are already in Steam. Signing in under Store accounts (optional) also lists what you own on GOG, itch.io and Epic; Without a sign-in, GOG Galaxy's own library file gives the GOG list. Any owned game can be added before it is installed: it looks uninstalled, and Install on an Epic game installs it from Steam through legendary (an optional separate program, downloaded on request; or Epic's own launcher if you prefer), with Play, Uninstall (saved games kept) and Browse local files; a GOG game installs with or without GOG Galaxy. For an itch.io game, Install asks which Windows file and which folder (preselected from Settings > Add games > Download location), downloads and unpacks it with Steam's own "Downloading" bar, and the button turns into Play (games itch.io only offers as a browser game or hosted elsewhere open their page instead). Adding one makes it a Steam game that is matched to its Steam page and gets that game's Steam artwork at once, and goes into a "GOG" or "Epic Games" collection. Epic games you own but have not installed show as not installed, and Install opens Epic's installer. Epic games start through Epic, and GOG games installed with GOG Galaxy start through Galaxy; Steam still sees them running, so play time counts. GOG achievements recorded by GOG Galaxy show on the game's Steam achievement list. Filter the list by store. A notification tells you when a new game from another store is installed (it can also add it by itself). Games you also own on Steam are skipped unless you add them anyway. It can also scan your game folders (itch.io downloads, DRM-free and GOG copies) for games not in Steam yet.
- **GOG games without GOG Galaxy.** Install on a GOG game asks whether Galaxy should do it or the plugin, and says what the difference is. Without Galaxy, GOG's own installer is downloaded, checked and run for you (Windows asks for permission once). Needs the GOG sign-in.
- **Epic achievements.** Signed in to Epic, an Epic game matched to Steam shows the achievements you unlocked there, with their dates.
- **Art for games Steam doesn't have.** An itch.io game with no Steam match gets SteamGridDB art when a game there has the same name (two words or more), else its itch.io cover. Match it to a Steam game later and the official art takes over. Its game page shows the description, screenshots, tags and rating from itch.io.
- **Steam's tags and features**, so your non-Steam games show up when you filter the library by genre, controller support and so on.
- **Play time and last played** are tracked and shown in Steam's own boxes. If you used the Non-Steam Playtimes plugin before, you can import those hours, and you can set a game's total by hand.
- **Post-game summary**: Steam's screenshots-and-clips recap from your last session.
- **Missing games look uninstalled.** If a game's exe is gone, the game is dimmed in the list, dropped from the Installed filter, and its page says Not installed. Its icon stays instead of turning into a grey square.
- **Rename any game** in your library (reversible), and optionally sort the list by your names.

### Achievements that actually work

This is the big one.

![The View My Achievements page for a non-Steam game](Docs/Images/readme/achievements-page.png)

- Unlocks come from the save files of the common Steam emulators that non-Steam games ship with. Names, descriptions, icons and rarity come from Steam's public list for the matched game.
- The achievements section on the game page, the hover card, and a full **View My Achievements** page with your unlocks, global percentages, and a comparison with friends who own the game.
- **Shift+Tab overlay**: the Achievements and Game Overview tabs show up for non-Steam games too.
- **Unlock toasts while you play**, in Steam's own style. Click one to jump to the game.
- **Sounds**: Steam's chime, silence, 16 built-in sounds or your own files. Rare and ultra rare unlocks can each get their own sound.
- **Fullscreen-friendly.** A toast can knock some games out of fullscreen. By default the sound plays right away and the toast waits until you leave the game, then one summary shows what you unlocked. You can change this for each game from its page menu: right away, after the game closes, or your default.
- **Add achievements** to an emulated game that has none set up. It writes the achievement list (and the pictures) from Steam's data, and you can undo it.
- If the game folder carries its own achievement list from an older build, that list wins over Steam's current one, so nothing shows up that your version doesn't have.
- Your unlocks are also kept in a local copy of their own.

<p><img src="Docs/Images/readme/unlock-toast.png" width="420" alt="An unlock toast in Steam's style"></p>

![Achievement settings: toasts, fullscreen behaviour and sounds](Docs/Images/readme/settings-achievements.png)

### Artwork

![The VHS cover studio: dozens of generated covers for one game, with the style and preset panel on the right](Docs/Images/readme/art-studio.jpg)

- **Full SteamGridDB support.** Browse community art for every slot (capsule, wide capsule, hero, logo, icon) with filters, hold to compare against what you have, and apply it as your own art. Select several and save them as one zip. **Browse SteamGridDB** (Community menu) opens it without a game: search any game, apply and stylize when it is in your library, otherwise save or bookmark pictures, and the bookmarks move to the game once you add it.
- **VHS cover art.** The optional Stylizer module turns your artwork into worn VHS tape box covers. There's a pile of presets and settings, so the number of combinations is close to endless. Generate as many as you like, compare them side by side, apply the one you love, and bookmark the rest in your Saved library.
- **Official art for matched games**: Steam's capsule, hero, logo and icon in one click. It never replaces art you set yourself without asking twice, and it can keep that art current when Steam updates it.
- **Logo editor**: drag and resize the logo on any game's header, with snap points, saved per game. Right-click the logo to get to it.
- **Remembered icons**, with an icon lock so Steam stops resetting them.
- **Artwork backup**: a mirror of Steam's artwork folder, keeping the pictures you replaced, so you can always go back.

![A few covers the Stylizer made](Docs/Images/readme/covers-strip.jpg)

<p><img src="Docs/Images/readme/cover-wear.jpg" width="49%" alt="Wear levels: the same cover from pristine to beat up"> <img src="Docs/Images/readme/steamgriddb.jpg" width="49%" alt="The SteamGridDB browser"></p>

<sub>Left: how worn the tape box looks is up to you. Right: the SteamGridDB browser.</sub>

### On every game page

- **Play bar stats** in line with the Play button: game version, achievements, size on disk and current player count, next to Steam's own stats. You can reorder or hide any of them, separately for Steam and non-Steam games. The version reading is best effort, since not every game stores its version somewhere readable.
- **Links box** with buttons that take you straight to the game on SteamDB, PCGamingWiki, Nexus Mods, HowLongToBeat, ProtonDB, IsThereAnyDeal and more. Add your own: any address for one game (a manual, a map), or links for every game with tokens like `{slug}`, `{query}` or `{appid}`, and pick which ones show per game.
- **Open save location**: Steam's game menu gets an entry that opens the save folder. It reads the emulator's files when it can, and otherwise uses PCGamingWiki and a few other sources to offer its best guesses.
- **Open Workshop folder**: the same for a game's Workshop downloads, in any of your Steam libraries, or the mods folder of a copy from elsewhere.
- **Launch options** with one-click chips for the flags the game's engine understands (Unity, Unreal, Source, Godot, Electron), plus "open on this monitor" per game.
- **Foldable widgets** with a little morphing chevron, remembered per game, plus a fold-all button and a tidier button row.
- **Page menu**: the hamburger at the end of the tab row has everything for that one game. That means the match, artwork, name, links, achievement options, launch options and which widgets show.
- Clickable links in your Notes previews.

![The page menu: match, artwork, name, links and per-game options in one place](Docs/Images/readme/page-settings.png)

<p><img src="Docs/Images/readme/manage-menu.png" width="400" alt="Steam's Manage menu with the plugin's entries"></p>

### Emulator tools

For non-Steam games that run on a Steam emulator:

- Finds the emulator files in every game folder.
- **One profile for all of them**: your name, SteamID, language, overlay, offline mode, popups and save folder. It shows every line it would change before it writes anything.
- A full editor for every emulator setting, including ones the files don't have yet.
- Backups of every file it touches, and Undo for every change.
- Avatar: uses your Steam picture, or any file.
- A library overview with Fix All, and a check for newer emulator builds.
- Flags game exes that are wrapped in Steam's copy protection, and offers to unpack them with the optional Steamless module. The original stays, and you can undo.

### Steam itself

These replace a handful of small plugins, which you can then turn off:

- **Random game** from the Library menu.
- **Epic Games, GOG and itch.io in the Store menu**: browse the other shops inside Steam. They open in the plugin's own store browser (Microsoft Edge WebView2, part of Windows; Steam's built-in browser is too old for these shops' security checks), drawn inside the Steam window, and close with nothing left running. Signing in under Store accounts signs you in to the shop too (itch.io's Sign in runs in the same browser; an itch.io API key is the optional second way). An optional **Open in browser** button is on every page. A game's page gets an **Add to Steam** button in the bar; on itch.io that includes games that are always free, and it goes on to ask which file to download and where to put it. Downloads go into an `Itch.io` folder; **Uninstall…** in the game's menu moves the game to the Recycle Bin and keeps it in your library, ready to install again.
- **Plugins and Themes browser**, plus **Free Games** in the Store menu. Free-game alerts tell you once about each game that's 100% off right now, on Steam, Epic and GOG; itch.io's free games are listed in Settings > Steam. Fair warning: they don't fire as often as I'd like yet.
- **Restart Steam**, **Reload UI** and **Restart in Dev Mode** in the Steam menu.
- **Pause and resume all downloads** from the Library menu.
- **Launch options for every game**, with a per-game opt-out, and the "custom arguments" question answered for you.
- **Browser history** for the store and community pages: right-click the address bar, or Ctrl+Shift+H.
- The Valve internal menu.
- Steam's own toasts (friends, downloads) over borderless fullscreen games, if you want them there.

<p><img src="Docs/Images/readme/random-game.png" height="220" alt="Random Game in the Library menu"> <img src="Docs/Images/readme/store-menu.png" height="220" alt="Plugins, Themes and Free Games in the Store menu"> <img src="Docs/Images/readme/steam-menu.png" height="220" alt="The plugin's entry and Restart Steam in the Steam menu"></p>

### Settings, setup and safety

- Its own settings window in Steam's look, with search.
- A **setup window** the first time you start it. Pick Hands-off, Ask me or Manual and it sets everything up to match.
- **Settings backup**, automatic or by hand, with selective restore.
- Nothing touches your files without a backup first, and removing a module never deletes your covers, saves, snapshots or backups.

<p><img src="Docs/Images/readme/settings-overview.png" width="49%" alt="Settings overview"> <img src="Docs/Images/readme/settings-playbar.png" width="49%" alt="Play bar settings"></p>

## Updates

The plugin checks GitHub for a new version a little after Steam starts, and every few hours after that. When there's one, you get a Steam notification. Click it, hit Update, and Steam restarts on the new version. The optional modules are checked the same way and update from the same place, under Settings → Modules & backup.

You can turn the checks off, or check by hand, in the same spot.

![Modules & backup: versions, update checks and the settings backup](Docs/Images/readme/settings-modules.png)

## Optional modules

| Module | What it's for |
|---|---|
| Stylizer | The VHS cover generator. About 130 MB. |
| Emulator files | The emulator files the emulator tools copy into a game when you choose Replace DLL. About 20 MB. |
| Steamless | Unpacks game exes wrapped in Steam's copy protection. |

The installer offers all three. You can add or remove them later under Settings → Modules & backup.

## Compatibility

- Windows, with [Millennium](https://steambrew.app) installed.
- Works with most Steam themes. Everything it adds copies Steam's own markup and classes, so your theme styles it like the rest of Steam.

## Building from source

See [Docs/Developing.md](Docs/Developing.md).
