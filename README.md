<img src="assets/icon/readme.webp" width="128" alt="" align="right">

# Steam Nativefier

A [Millennium](https://steambrew.app) plugin that makes your non-Steam games feel like they actually belong in your Steam library.

Add a game to Steam yourself and you get a pretty sad page: a grey box, a Play button, and not much else. Steam Nativefier works out which Steam game it is and fills the page in like a real store game's page. On top of that it brings your Epic, GOG, itch.io and Xbox games into Steam, turns your covers into worn VHS tapes, and adds a bunch of things I wanted on every game page, Steam games included.

**[Download the latest release](https://github.com/DatBoi302/Steam-Nativefier/releases/latest)** · [Getting it](#getting-it) · [What it does](#what-it-does) · [Optional modules](#optional-modules)

![System Shock, added to Steam by hand, with its full Steam page: header, play bar stats, news, links and achievements](Docs/Images/readme/game-page.png)
<sub>System Shock is a non-Steam game here. Everything on this page is the plugin's doing.</sub>

## The short version

| | |
|---|---|
| **[Real game pages](#non-steam-games-get-the-full-steam-treatment)** | Activity, friends who play, DLC, Workshop, guides, play time and artwork for games you added yourself. In Big Picture too. |
| **[Working achievements](#achievements-that-actually-work)** | Unlock pop-ups, sounds, rarity, friend comparison and the Shift+Tab overlay. |
| **[Epic, GOG, itch.io and Xbox](#epic-gog-itchio-and-xbox-inside-steam)** | Browse the shops, install, update and play your games without leaving Steam. |
| **[Your saves, kept safe](#your-saves-kept-safe)** | Checked copies after you play, and cloud saves for Epic and GOG. |
| **[Console games](#console-games)** | Your emulator's games with artwork, play time and achievements. |
| **[Artwork](#artwork)** | The whole of SteamGridDB, a logo editor, backups, and a VHS cover generator. |
| **[Better game pages](#on-every-game-page)** | Version, size and player count in the play bar, your own links, foldable widgets, a menu for each game. |
| **[Steam extras](#steam-itself)** | Random game, free-game alerts, restart Steam, browser history, pause all downloads. |

It sticks to Steam's own look and takes the colours, corners and accent of whatever theme you run, light ones too. Minimal Dark gets extra love.

> Heads up: this is a personal project that grew a lot. Some parts are rougher than others, and I note those below.

## Getting it

1. Download `SteamNativefierSetup.exe` from the [latest release](https://github.com/DatBoi302/Steam-Nativefier/releases/latest).
2. Run it. If you don't have Millennium yet, it offers to download and run the official Millennium installer for you (or opens the Millennium site if you'd rather do it yourself).
3. Pick the optional modules you want (they're all ticked, and all recommended).
4. Let it start Steam when it finishes. The modules finish installing in the background a few seconds after Steam starts.

The plugin keeps itself up to date (see [Updates](#updates)), so you only run the installer once.

<details>
<summary><b>Three free keys, all optional</b></summary>

- **Steam Web API key**: reads a game's stats list, which achievements based on counters ("kill 100 enemies") need to unlock. Get one at [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey) with any domain name. Takes a minute. It stays on your PC and only goes to Steam.
- **SteamGridDB API key**: the artwork browser. Get one at [steamgriddb.com/profile/preferences/api](https://www.steamgriddb.com/profile/preferences/api). Even quicker.
- **RetroAchievements key**: shows the achievements of old console games. It is in your settings on [retroachievements.org](https://retroachievements.org/settings), and goes in Settings → Stores → Accounts with your user name.

All three settings have a "Get a key" button that opens the right page.

</details>

## What it does

### Non-Steam games get the full Steam treatment

- **Finds the Steam game for you.** Each game is matched to its Steam page by store id or name. If it guesses wrong, or can't find one, you pick the right game yourself.
- **The real page layout.** Store Page, DLC, Community Hub, Points Shop, Discussions, Guides, Workshop, Market and Support buttons, plus Steam's own Game Info drawer.
- **Steam's own Activity**: news, updates, your unlocks and what your friends did, drawn by Steam itself. You choose what shows. Click a post to open Steam's article view, with comments and likes.
- **Friends Who Play**, with your Xbox, Epic and GOG friends in the same box if you like.
- **Steam's DLC, Workshop, Trading Cards and Review boxes**, where the game has them.
- **Community Content**: screenshots, artwork and guides from the matched game.
- **Play time and last played**, tracked and shown in Steam's own boxes. You can set a game's total by hand, or import hours from the Non-Steam Playtimes plugin.
- **Post-game summary**: Steam's screenshots-and-clips recap from your last session.
- **Big Picture**: achievements, Game Info, Activity, Community, play time and last played on your non-Steam games' pages there.
- **Steam's tags and features**, so your non-Steam games show up when you filter the library by genre, controller support and so on.
- **Not on Steam at all?** The page still gets a description, developer, genres, release date and cover from the game's own store, GOG's games database or PCGamingWiki.

<details>
<summary><b>More</b></summary>

- **Missing games look uninstalled.** If a game's exe is gone, the game is dimmed in the list, dropped from the Installed filter, and its page says Not installed. Its icon stays instead of turning into a grey square.
- **Rename any game** in your library (reversible), and optionally sort the list by your names. A shortcut with a messy name takes its Steam name with one click.
- A game started through a launcher shows as the game, not the launcher.
- Accented letters and other alphabets work in names and folders.

</details>

### Console games

Open **Settings → Non-Steam Games → Add Games**. The plugin finds your emulator and the games in its folders, and **Add** puts them in your library:

- **Official name, artwork and achievements**, told by the game file itself, not guessed from its name.
- **Play time that is right.** The emulator closes together with the game, so Steam stops counting when you stop playing.
- **A real game page** with pictures, maker and release date, the size of the game file, and "Open save location".
- A shortcut you made yourself keeps its name and artwork. **Finish setup** adds what it lacks.

GameCube is tested. Wii, PlayStation 1 and 2, PSP, 3DS, N64, Game Boy, DS, SNES, Dreamcast and multi-console emulators are set up from their own documentation: tell us if one does not start.

### Achievements that actually work

This is the big one.

![The View My Achievements page for a non-Steam game](Docs/Images/readme/achievements-page.png)

- **The full set**: the achievements section on the game page, the hover card, and a full **View My Achievements** page with your unlocks, global percentages, and a comparison with friends who own the game.
- **Counts in your library**: sort by achievement percentage and your non-Steam games take their real place.
- **Shift+Tab overlay**: the Achievements and Game Overview tabs show up for non-Steam games too.
- **Unlock pop-ups while you play**, in Steam's own style. Click one to jump to the game.
- **Sounds**: Steam's chime, silence, 16 built-in sounds or your own files. Rare and ultra rare unlocks can each get their own.
- **Fullscreen-friendly.** A pop-up can knock some games out of fullscreen. By default the sound plays right away and the pop-up waits until you leave the game, then one summary shows what you unlocked. You can change this for each game.
- **From Epic, GOG and Xbox too**: sign in, and what you unlocked there shows on the game's page. Two copies of one game keep their own.
- **Old console games**: with a free [RetroAchievements](https://retroachievements.org) account, their achievements show like any other. Your emulator does the unlocking.

<p><img src="Docs/Images/readme/unlock-toast.png" width="420" alt="An unlock toast in Steam's style"></p>

<details>
<summary><b>How it works</b></summary>

- Unlocks come from the save files of the common Steam emulators that non-Steam games ship with. Names, descriptions, icons and rarity come from Steam's public list for the matched game.
- **Add achievements** to an emulated game that has none set up. It writes the achievement list (and the pictures) from Steam's data, and you can undo it.
- If the game folder carries its own achievement list from an older build, that list wins over Steam's current one, so nothing shows up that your version doesn't have.
- Epic, GOG and Xbox achievements need the sign-in for that store. GOG games can also earn them without GOG Galaxy, through the optional Comet module.
- Your unlocks are also kept in a local copy of their own.

</details>

### Epic, GOG, itch.io and Xbox inside Steam

- **Browse the shops in Steam.** Epic Games, GOG, itch.io and the Xbox / Microsoft Store sit in the Store menu and open inside the Steam window. A game's page gets an **Add to Steam** button.
- **Your whole library from other stores.** Settings → Non-Steam Games → Add Games lists what you own, and you can add any of it before it's installed. Any other game: type its name or Steam AppID there and choose its program. Each game gets its Steam page and artwork at once, plus a collection for its store.
- **Install and Play from Steam's own button.** Games download and install from their Steam page, with progress on Steam's Downloads page. Epic, GOG and itch.io downloads can be paused and queued, and you pick the drive. For Xbox games Windows picks it. GOG and Epic games can use the store's own launcher, or do without it.
- **One window for each game.** The store's button in the play bar opens it, laid out like Steam's Properties: updates, installed files, DLC, saves and cloud saves. A dot on the button means something is waiting for you. Files you changed are copied before anything replaces them.
- **DLC like on Steam**: tick what you want for Epic, GOG and Xbox games. Epic games with optional packs ask which ones you want.
- **Move an Epic game** between here and Epic's own launcher without downloading it again.
- **Uninstall keeps your saves.** Always. The game stays in your library, ready to install again.
- **Steam's overlay above Xbox games.** Shift+Tab works there too, and nothing is put into the game. One switch turns it off.
- **Free games**: one page with what's 100% off right now, and an alert for each new one. Fair warning: the alerts don't fire as often as I'd like yet.

<details>
<summary><b>The fine print</b></summary>

- Signing in under Settings → Stores → Accounts is optional. Without it you still get the games that are installed, and GOG Galaxy's own library file gives the GOG list. Installing a GOG game without Galaxy does need the GOG sign-in.
- The shops open in the plugin's own store browser (Microsoft Edge WebView2, part of Windows), because Steam's built-in browser is too old for their security checks. Nothing keeps running once you close it, and every page can have an **Open in browser** button.
- Epic games install through legendary, a separate program the plugin downloads when you ask for it, or through Epic's own launcher.
- Xbox games install through Windows' own Microsoft Store service. PC Game Pass games are marked and should install the same way, but I don't have a subscription, so that part is untested. Tell me how it goes.
- For an itch.io game you choose which Windows file you want. Games that itch.io only offers in the browser open their page instead. For one that is hosted somewhere else, you download the file and the plugin takes it from there.
- Games started through Epic or Galaxy still count as running in Steam, so play time works.
- Games you also own on Steam are skipped unless you add them anyway.
- It can also scan your game folders for games that aren't in Steam yet, and tell you when a new one gets installed.

</details>

### Your saves, kept safe

- **Earlier saves**: checked copies of a game's save, made after you play or when you ask, and a way back to any of them. Your current save is always copied first. It works for Xbox games too.
- **Cloud saves for Epic and GOG**, with the store's own cloud, synced before and after you play. When both sides changed, you see both and pick. Off for every game until you turn it on.
- **From one version to another**: a game can use the save of another store's version or another account of yours.
- **Your folder**: move the copies to another drive in Settings. Each one is checked there before the old one goes, and you set how much room they may take.

### Artwork

![The VHS cover studio: dozens of generated covers for one game, with the style and preset panel on the right](Docs/Images/readme/art-studio.jpg)

- **Overlays.** A small mark of the store (GOG, Epic, itch.io, Xbox) or the console (GameCube, PlayStation, Game Boy and more) on covers, wide pictures, page headers and list icons. It's drawn over the picture, so your files stay as they are. Pick from four looks, choose per game, or use your own PNGs. Off until you turn it on.
- **VHS cover art.** The optional Stylizer turns your artwork into worn VHS tape box covers. There's a pile of presets and settings, so the number of combinations is close to endless. Generate as many as you like, compare them side by side, apply the one you love, and keep the rest in your Saved library.
- **Full SteamGridDB support.** Browse community art for every slot (capsule, wide capsule, hero, logo, icon) with filters, compare it with what you have, and apply it.
- **Official art for matched games**: Steam's capsule, hero, logo and icon in one click. It never replaces art you set yourself without asking.
- **Artwork for many games at once**: the moment a game is matched, or for every game you pick under Non-Steam Games. Choose Steam or SteamGridDB first, and whether it may replace official, custom or stylized artwork. Pictures of yours are copied away before they're replaced.
- **Optimize very large images**: one click makes huge animated artwork lighter, so its page opens fast. The original is kept.
- **Logo editor**: drag and resize the logo on any game's header, with snap points. Right-click the logo to get to it.
- **Header position**: drag and zoom the header picture of any game until the right part shows.
- **Artwork backup**: a mirror of Steam's artwork folder that keeps the pictures you replaced, so you can always go back.
- **Remembered icons**, with a lock so Steam stops resetting them.

![A few covers the Stylizer made](Docs/Images/readme/covers-strip.jpg)

![The Stylizer page in the settings: your tapes, and a slider between the original and the tape](Docs/Images/readme/settings-stylizer.png)
<sub>Drag the slider to see any of your tapes before and after.</sub>

<p><img src="Docs/Images/readme/cover-wear.jpg" width="38%" alt="Wear levels: the same cover from pristine to beat up"> <img src="Docs/Images/readme/steamgriddb.jpg" width="60%" alt="The SteamGridDB window with dozens of community covers for System Shock"></p>

<sub>Left: how worn the tape box looks is up to you. Right: the SteamGridDB window.</sub>

### On every game page

![The page menu open on System Shock, with its pieces of artwork](Docs/Images/readme/page-settings.png)
<sub>The page menu: everything for this one game, opened from the end of the button row.</sub>

- **Page menu** with a tab each for the game, its artwork, this page and the Steam emulator.
- **Play bar stats** next to the Play button: version, achievements, size on disk, players online and date added. Reorder or hide any of them, separately for Steam and non-Steam games. The version is best effort, since not every game stores it somewhere readable.
- **Links box** that takes you straight to the game on SteamDB, PCGamingWiki, Nexus Mods, HowLongToBeat, ProtonDB, IsThereAnyDeal and more. Add your own for one game or for all of them: web pages, or programs on your PC such as a game's mod manager. Icons are optional.
- **Steam's own game menu** gets **Open folder** (game, saves, Workshop) and **Artwork**, and your store games get their updates, saves and uninstall under **Manage**. When the save folder isn't certain, you get the best guesses.
- **Launch options** as one-click chips the game's engine understands (Unity, Unreal, Source, Godot, Electron), plus "open on this monitor" per game. They also reach Epic games installed from here.
- **Foldable widgets**, remembered per game, and clickable links in your Notes previews.

### Settings that show you what they do

![The play bar settings with a live sample page beside them](Docs/Images/readme/settings-playbar.png)

- **A live preview** beside the settings, with art from your own library and the colours of your theme. Point at a setting and it lights up where it shows.
- **Search** across every setting, and an overview with what's worth a look and what you changed.
- **A setup window** under Settings → About. Pick Hands-off, Ask me or Manual and it sets everything up to match.
- **Settings backup**, automatic or by hand, and you choose what to restore.
- **Run diagnostics** checks the whole plugin and gives you a report to attach when something breaks.
- The plugin backs up your files before it changes them. Removing a module never deletes your covers, saves or backups.

### Steam itself

![The Steam menus page: every entry the plugin adds, shown in a picture of Steam's menus](Docs/Images/readme/settings-menus.png)

These replace a handful of small plugins, which you can then turn off:

- **Random game** from the Library menu.
- **Plugins & Themes**, in the Store menu: every plugin and theme on steambrew.app in one window. Look, install, update and remove without leaving Steam, or add one from GitHub.
- **Restart Steam**, **Reload UI** and **Restart in Dev Mode** in the Steam menu.
- **Pause and resume all downloads** at once.
- **Launch options for every game**, with a per-game opt-out, and the "custom arguments" question answered for you.
- **Browser history** for the store and community pages and for the store windows: right-click the address at the top, or Ctrl+Shift+H.
- Steam's own pop-ups (friends, downloads) over borderless fullscreen games, if you want them there.

### Steam emulator tools

For non-Steam games that run on a Steam emulator:

- **One profile for all of them**: your name, SteamID, language, avatar, overlay, offline mode and save folder. It shows every line it would change before it writes anything.
- **A library overview** that finds the emulator files in every game folder, with Fix All and a check for newer builds.
- **A full editor** for every emulator setting, including ones the files don't have yet.
- **Backups** of every file it touches, and Undo for every change.
- Flags game exes that are wrapped in Steam's copy protection, and offers to unpack them with an optional module. The original stays.

## Updates

The plugin checks GitHub for a new version a little after Steam starts, and every few hours after that. When there's one, you get a Steam notification. Click it, hit Update, and Steam restarts on the new version.

The optional modules update from the same place, on the first page of the settings. You can turn the checks off there, or check by hand.

![The modules in the settings, each with its version and size](Docs/Images/readme/settings-modules.png)

## Optional modules

| Module | What it's for |
|---|---|
| VHS Stylizer | The VHS cover generator. About 390 MB to download. |
| Steam API | The emulator files the emulator tools copy into a game. About 20 MB. |
| Exe unpacker | Unpacks game exes wrapped in Steam's copy protection. Under 1 MB. |
| legendary | Installs Epic games without Epic's launcher. About 17 MB. |
| Comet | Lets GOG games earn achievements without GOG Galaxy. About 13 MB. |

The installer offers the first three, and legendary is offered when you install an Epic game. Comet is in the settings. You can add or remove any of them later under Settings → Modules & backup.

## Compatibility

- Windows, with [Millennium](https://steambrew.app) installed.
- Works with most Steam themes. What it adds to Steam's pages copies Steam's own markup, so your theme styles it like the rest of Steam.

## Building from source

See [Docs/Developing.md](Docs/Developing.md).
