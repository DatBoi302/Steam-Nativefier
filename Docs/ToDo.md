# ToDo - Steam Nativefier

Agent: read `Docs/Handoff.md` first. Show mock-ups before any new UI. ✅ = done (2026-10-22), 🔶 = needs the user's decision or eyes. The full earlier list (with the user's screenshots and the facts table about the other plugins) is `Docs/archive/ToDo-2026-10-22-before-trim.md`. Everything from the older phases is built (see README) or rejected: Workshop widget, Collections tools, HowLongToBeat, save-game backup, more Librarian picks, Add-a-game wizard.

## EMU
- ✅ (2026-10-31) 🔶 **Off-site master location for emulator files** (configurable folder; snapshots stored there; one shared avatar copy), added to the Setup window. Agreed idea; waits for the Setup naming below. Snapshot folder is choosable (Settings > Emulators and the User Config Panel; existing copies are copied over). One shared avatar copy is still open.
- ✅ (2026-10-31) `Update DLL` - Seems to always appear, which confuses me as it’s somewhat hard to tell what the installed `DLL` version is. However, if the installed `DLL` is the same version as the current updatable one, then that button shouldn’t be there as it serves no purpose other than to confuse the user? Now only shown when the DLL is older than the newest release; a re-inject icon sits in the icon row.
    - There can still be a forced update/re-inject `DLL` button, just for the sake of it, incase it is needed. However, it shouldn't be front and center, it should be tucked away somewhere in the EMU UI, in a place that makes sense.
- ✅ (2026-10-31) Idea: Currently we can set EMU profiles to ALWAYS APPLY, however, this encompasses the entire profiles settings. Rather, I think a neat idea would be allow to set “Always Replace” for individual items, such as the username. There are some settings I do not want to change on certain EMU’s, etc. etc., but there has never once been a time where I did not want to change my username. Every profile row has an "Always replace" switch (Settings > Emulators).
- Discussion Issue: HYPOTHETICALLY SPEAKING... if a game on Steam does NOT have any DRM what so ever, but still has Steam achievements, could we use any of current tools to inject GBE/Steamless in order to get these achievements working?
    - Currently, in this situation (I do not know if the game has achievements) could we detect if the game HAS Achievements, and then inject GBE in order to gain those achievements, despite the game not needing it due to its lack of DRM?
- Below I will detail some specific game issues in the hopes it may harden our plugins features and capabilities. This is similiar to how *Cast n Chill* & *Solar Expanse* helped us to improve our plugin.
    - *Quantum Void*: Achievements show as installed, all EMU/DLL settings appear correct in the EMU menu. Despite this, and having a few hours in game, I have yet to receive/unlock a single achievement for the game. 
- ✅ (2026-10-31) Achievements for the game *Probably Stolen - Cyberpunk Shopkeep Sim* are not working correctly. They are tracked through a different EMU, which our plugin says, and also displays those achievements. However, the progress is not being displayed or awarded. Given that the achievements themselves show up, just not unlocked, I wonder if our plugin is just not looking for the correct file. Looked at: it uses RUNE; our reader looks in the right place (`Public\Documents\Steam\RUNE\4348910`) and the file is `Count=0` since 10-29, i.e. the emulator never wrote an unlock. Needs a play-test (unlock one, then check the file) before changing anything.

## Setup window
- Built: presets, folders, safety switches, notification mode, player name, API keys, opens once at start, "Open Setup" in Settings (Emulators and Library & Backup); every control shares its pref with Settings (`prefBus.ts`).
- 🔶 Do not repeat the same button in two Settings tabs; add a small icon button for it inside the Emulator widget; name it for what it is (backups + keys + emulator), not "EMU Profile". Candidates: **Home Base**, **Control Room**, **Nativefier Hub**. Proposal: one entry point per place (Emulator widget icon + ONE card at the top of Settings) and, in Settings, replace duplicated rows (API keys, backup folders) by a one-line summary with an "Open" button.
    - **User Config Panel** <-- Sounds decent, right? As long as it’s just an icon on the EMU screen, then the name can be that long. When viewed from millennium settings or the window panel itself, the title can be present as UI space is more forgiving in those areas.
    - Yes on the one point per area. Game Page/Emulator gets the stylish, easy to use, roomy, config panel. Millennium gets the same settings, however they do not exactly need to be all grouped to one card. The Millennium settings can still be grouped depending on logical placement, what the setting is, and what Millennium tab that it would logically be under. Just no repeating a setting more than once in either menu.

## Steam Store / Free Games
- ✅ (2026-10-31) 🔶 Also list free-game notices in Steam's notification menu (the bell beside the avatar), and maybe a Free Games window (list, history, notification settings). `NotificationStore.m_rgNotificationTray` holds groups `{ eType, notifications }`; a custom type probably is not drawn: needs a prototype. Sound picker + 7 new built-in sounds are done. The bell menu itself is not: Steam draws each notification type from a closed table in its bundle.
    - User: We should allow the user to choose the sound that plays for these notifications, allowing them to be distinct.
        - We should also add a few more sounds to the sound library as the current ones are extremely generic and all sound similar. Something, anything a bit different than what we have. 
    - User: FYI - Free games do properly notify me, I’ve seen the achievement style notification multiple times now. AWESOME.

## Game page & library

- ✅ (2026-10-31) A way to add a game that is on no platform (itch.io etc.) with a good page and SteamGridDB support. "Not on Steam" button in the match box.
    - I suggest in the same spot where a user would search and select the game (both on the game page, and version of that menu in Steam Millennium settings) we also add a new button that would mark the game as, idk, as a shortcut/Non-Store game, etc. Like pick a good word for it, because I cannot think of one right now. This would basically allow the user to STILL have some benefits, such as Artwork tools, links, etc., and would avoid the page from being somewhat locked up until an AppID was matched.
    - A big factor in this is still having support where we can, ie; Voices of the Void, an absolutely freaking amazing game. There are many custom artworks for this game on SteamGridDB, etc. However, the game is not on Steam, OR ANY OTHER MAIN PLATFORM. The game is available only on Itch.io, for free. So, we’d need to think about what we can support in a situation like this, and how to handle it.
- When Expanding and Collapsing widgets the game page’s scroll bar obviously changes sizes during the animation, but once  the animation is complete, the scrollbar then snaps to a new size (I assume due the the Community Hub widget changing its size due to having to change width as it now occupies the news widgets column, which is much more narrow). We should try to smoothen out this transition.
    - Smoothen the transition of the Game page scrollbar when collapsing the News widget (and general collapsing/expanding/resizing widgets)
    - Smoothen the transition of the Game pages Community Hub widget when it is forced to resize to a more narrow width (ie; when the News widget is collapsed).
- Unrelated to us, my game page for *Helldivers 2* always causes Steam to flash black when accessing it. No idea why, and its the only game that makes this happen.

## Plugin "borrowing"

- We will need to give some credits to the correct sources for certain items. We can discuss this more later.

## Artwork

- ✅ (2026-10-31) "Artwork settings do not show on native Steam games until their art was edited" - checked live on Space Haven, Team Fortress 2, Dota 2 and Half-Life 2: all five rows are listed (the screenshot below is from before the fix). Tell me if you still see an empty section anywhere. Walk every place (capsules, recent games, list, cog, logo / header) x (Steam | non-Steam) x (installed | not).
    **[JOHN HERE] Here is the screenshot you requested:**

    ![image-20261024022258536](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261024022258536.png)

    - As you can see I have the game page for Space Haven open (A Steam Game). If you direct your attention to the right-side column were we handle our game page settings, you will notice the artwork section is completely blank. THIS IS WHAT I WAS REFERING TOO...
    - It would seem there is something about Native Steam Games, and grabbing their artwork. Now I believe if I were to click browse SteamGridDB and then apply an artwork, that artwork would NOW show up in the game page settings > Game Artwork section. I also believe it only pertains to the TYPE of artwork I apply, meaning if I apply a capsule, only capsule will show up, not the whole set (Capsule, Wide, Hero, Logo, Icon).
    - Believe me now? LoL

- SteamGridDB Window could also use some general improvements to design:
    ![image-20261024030210935](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261024030210935.png)

    - A big goal of the items I moved around was to avoid the UI pushing or moving UI elements around, and to attempt to place things were they would make sense.

- Another Area:
    ![image-20261024030429528](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261024030429528.png)

    - `Select Steam’s own` > `Select Default`
        - Tooltip: “Steam’s Official <Capsule/Wide/Hero/Logo/Icon> Artwork” (obvious switching out the artwork type depending on page).

- **VHS packaging (your note 2026-10-23):** the package is large (66.5 MB zip), so it ships as an OPTIONAL download like the gbe_fork release: a button in the plugin downloads and unpacks it into the plugin folder; nothing is bundled. (Not started.)

- ⏳ **Stylizer release link (user, 2026-10-25): do it WITH the repo upload, all at once.** When the project repo exists: upload `vhs-stylizer-1.0.0.zip` (built by `Docs/tools/vhs-package/pack.ps1`; its size + SHA-256 are already pinned in `backend/vhs.lua`, so rebuilding the zip means re-pinning) as a release asset, set `RELEASE.url` in `backend/vhs.lua`, build, then test the Download button once (never verified). Until then: Download stays hidden, "I have the zip…" works.

- **Rule for Game Artwork rows on NATIVE Steam games (user, 2026-10-24; applies to new users too):** show all five rows. A slot is **Custom** only when a file for it exists in the grid folder (today's check, `art[slot]`), and is then left exactly as it is. A slot without a file is **Steam's own** (shows Steam's picture, never written, never labelled custom). Only Restore removes anything (existing two-click confirm). Today's code hides non-custom rows and the whole section when there is no custom art (`artworkPanel.tsx`: `if (native && !custom) return null`, `native && customCount === 0`).

- VHS Stylizer: the other agent delivers code + docs; discuss artwork handling (temporary vs saved), the UI (tuning, presets, randomizer), SteamGridDB + Steam sources. Waits for the user.
    - Update: The agent has delivered the “sidecar” for our VHS styler. I think you will be EXTREMELY impressed with the results. Truly.
    - There have also included documents for it. I’m not sure of the layout, but look for something regarding “VHS”. Edit: I think the kept it here, unless they also dropped it into our existing folder. From the agent:
    - **Where it is**
        -   **Package folder:** `D:\Code Projects\Steam Plugins\Artworks VHS Stylizer\Delivery\VHS-Cover-Generator\`
        -   **Zip of the same:** `Delivery\VHS-Cover-Generator_v1.0.0.zip` (66.5 MB)
        -   **Pointer doc:** `D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\VHS-Handoff.md`. It is one new doc and no plugin code was touched.
    - What is left of us: (1) Setting up the UI, including the tuning options, the randomizer, the ability to grab artworks from both the Default Steam Artwork and SteamGridDB to use as the base for the stylizer, etc. - all things related to that. (2) Finding a places to inject the buttons to access this menu. Most likely a button in the existing SteamGridDB window for sending/opening the selected artwork in our VHS  Stylizer, a button somewhere in the gamepage settings, and most likely an entry added to all of the artwork related context menus.

- ✅ (2026-10-31) Tidy-up the UI for the game artwork settings:
    ![image-20261026093558205](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261026093558205.png)

    - The folder icon for browse SteamGridDB makes no sense, and honestly its not even needed considering there is a large `Browse SteamGridDB` button at the bottom of the section.
    - Despite them not being implemented yet, the Stylize buttons are aligned perfectly... all except for `Icon`.

- ✅ (2026-10-31) **Save PNG:** Does not work. Saving works with a folder (checked one PNG and a zip); if Steam's folder window fails the covers now go to the exports folder and the message says where. Real dialog not tried by me.

    - Seems to be working, however one single cover artwork gives the save dialogue for folder selection... is this correct? Wouldn’t it give the dialogue for where to save a `.png` file and that files name, not folder selection? Same goes for a `.zip` folder.
    - ✅ (2026-10-31) You were right. One picture / cover and the zip now open Steam’s own save-as window (the one its screenshot export uses): you type the file name and pick the place. Tested with the window faked (name and type filter passed in, the file lands under the name typed); the real window is yours to try.

- ✅ (2026-10-31) (redone) The tooltip for artwork seeds is incorrectly styled: Now a small label / value list with an arrow.
    ![image-20261029104353281](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261029104353281.png)

    - **INCORRECT:** I was not asking for you to change the UI in that way (although the arrow is nice).
        I was tasking you with checking the styling, AKA the colors of the UI tooltip, to make sure it was in-line with the rest of the UI’s style
    - ✅ (2026-10-31) Sorry, I misread it. The popover now has the plugin’s own tooltip look (same background, border, corner radius, text colour and shadow as every other tooltip); the arrow stays.

    

- ✅ (2026-10-31) Artworks Bookmarks Issues:

    - Button does not appear on artwork cards, depending on their position (i.e., if the card is in the selected slot, or in the generation pool, they did not get a bookmark option).
        - Fixed: the big selected picture / cover and the tiles in the generation pool and base pictures now have the bookmark too (on hover). Checked live.
    - In the generated pool of artworks, inside of the styler, if you bookmark an artwork and then regenerate the set of artworks, where-ever that bookmarked artwork was previous, the newly generated artwork replacing it will also show on its UI as if you had bookmarked it.
        - This does not actually add the newly generated artwork as a bookmark, nor does it replace the old one. It is imply a UI visual bug.
        - Fixed: a cover is now recognised by its own content, not by its place in the grid. Checked live: bookmark, Re-roll all, no bookmark shows on the new covers.

- ✅ (2026-10-31) Fanned Artwork Card Area:
    ![image-20261031030506701](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261031030506701.png)

    - Scroll works well and feels great.
    - (Green A) Add some sort of flowing animation, mouse wheel, type of item to convey to the users that the mouse wheel scroll function exists.
        - A small mouse wheel (its dot rolls) sits with the position label under the fan, and two arrows drift outward beside it. They stop once the pointer is on the fan.
    - Double check that (GREEN B) is correctly styled.
        - The label (“3–7 of 7”) was a different dark-blue chip; it now uses the same translucent chip look as the rest of the studio and is always visible, not only on hover.

## Themes

- Check the plugin with other themes (only MAJOR breakage matters; **Minimal Dark must work**).
    - Our plugin was built on *Minimal Dark*, so it is safe to assume it is working, unless changes are made for compatibility with other themes. This could have unforeseen effects. *Minimal Dark* stays the priority theme.
    - We will have to enable other themes, then check different areas of our plugin, to see how they appear. If broken, we will have to see how easily a fix could be implemented allow for robust compatibility.
- John Tested - Themes I have tested. While not 100% ABSOLUTE, I can give rough working/not-working ratings. However, we should try our best to patch the themes below as best we can.
    Theme Appears:
    - Glass Dusk - Working
    - Mont Blanc - Working
    - Juxtematic - Working
    - Simple Dark - Working
    - Aika - Working
    - Space Theme - Mostly Working (Missing Game `About` info dot - Play Bar is a bit “wonky” | Game Page About section seems missing on Non-Steam Games | Game Page Buttons, such as favorite, do not seem to be animated other than our fold/unfold widgets button)
    - Zehn - Some items show signs of working, or being there, but overall heavily broken.
        - (2026-10-31) Steam game pages look right now; fixed the white-square play bar icons. Still open: the first widgets on non-Steam pages hide under its About panel (see `Docs/Theme-Checklist.md`).
    - Fluenty - Slightly broken, but seems like it could be fixed with a few fine tuned adjustments.
    - Metro By Rose - Working (However, no animations)
    - Material - Working well (mock game page buttons, like “Store Page”, are tight)
- Obviously not every theme looks perfect, as it wasn’t built with other themes in mind. However, there was only a few issue(s) that I spotted across multiple themes. The Favorite (heart) & Manage (cog wheel) buttons seemed to be missing their gap. This issue seemed to appear on almost every single theme:
    ![image-20261024134455021](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261024134455021.png)
- NEW ISSUE FOUND: *Aika* theme, and possibly others, do not display the Millennium settings menu correctly. See the example below:
    ![image-20261024135934787](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261024135934787.png)
    - Also occurs in the Space Theme - This theme uses a modal in the middle of the viewport, but the results are the same. The UI being crushed into a much smaller width.
- *Aika*: The Store Link History does not display upon right-click.
    ![image-20261024140342491](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261024140342491.png)

### Theme Compatibility

Wanted to make this semi-important section down here to be very clear about my goal with this. We obviously cannot guarantee complete theme compatibility, not that other themes will look good. However, through disect our plugins interaction with other themes, we can HOPEFULLY harden our plugin to be more compatible with other themes in general.

Additionally, there are still a handful of themes that I do want actually focus in on, and improve our plugins interactions with them. For this, it will require to things,  the list of themes, and a checklist of areas for you/me to investigate. Additionally, do not forget about the Steam Chrome-Style DevTools you can use to search the DOM if needed. (**For the Checklist, I also need you to add items/things to check that I forgot to add**)

**Themes:** Aika, Space Theme

**Checklist:** Steam Store Link History; Game Page Play Bar Items, Buttons to the right of the Play Bar, About Section, Widgets Look

### Theme Asset Ripping

I wasn’t sure what to call this section, however there were a few things I found while investigating that I had never really used before, allowing me to see some REALLY neat stuff. I basically want you to look into it for yourself, and see if we could make somehow make use of their functions in SOME WAY SHAPE OR FORM.

-   Aika: Check this themes way of handling (1) Store Game Pages, (2) Store Game Page Text Descriptions Under Titles
    ![image-20261024141900338](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261024141900338.png)

-   Space Theme: Has support for Mica and Acrylic effects through the `Window Styler (DWMX)` plugin. This leads me to wonder if we could introducing any patching for this, perhaps through our own integration, that would allow for Windows10 style acrylic patching, most likely with support added via DWMBlurGlass.
    -   Despite the claims of it being for Windows11, I have just enabled `Windows Styler (DWMX)` and it appears to have added acrylic on my Windows10 Steam, for Space Theme.
    -   Update: The effect is “hit or miss”, some menus benefitting from Acrylic, while others remaining transparent.

## Other Issues

-   ✅ (2026-10-31) Mentioning this here for now, despite not being a true “issue”: improving tooltips. There are still a handful of tooltips that are suffering from the AI language issue (too large, or just seem “off” - or even too literal like *hey we stole this from some other plugin*). Table: `Docs/Tooltips-Review.md` (second pass: 16 tooltips removed, the rest shortened) waits for your “apply”.
    -   We can discuss how to handle this beforehand, however we might have to create a table of the current tooltips, then your proposed refinement to their wording. Then I would make changes as needed, and then we finalize into code.
-   ✅ (2026-10-31) I REALLY want for us to add a Hover-Card Style Tilt-Card animation to something, somewhere in the UI. Magnetic preview card in the art studio.
- ✅ (2026-10-31)   A little bummed out about this one... I randomly came across this [Repo](https://github.com/huanyuejue/Fluent-Steam-Lua) I had not seen before, seems like it does a lot of the same stuff ours does... can you compare and contrast features? Maybe we can include even more based on what theirs has that ours doesn't. Comparison: `Docs/Fluent-Steam-Lua-Comparison.md` (it is a standalone WPF app around Lua unlocking, small overlap; best ideas: Steam account quick-switch, save backup for non-Steam games, disable-without-deleting for emulators).
-   ✅ (2026-10-31) I cannot click the notifications for things such as free games. I am unsure if I am SUPPOSED to be able to do this, but my natural assumption was I click the notification and it would take me to the game. Free-game toasts open the store page, achievement toasts open the game's page, and both bring Steam to the front.

## Settings

- Organize & Improve the Millennium Settings Menu. Group Logic Areas Together, include settings for Steam and Non-Steam items so each area gains our added improvements from our plugin (grouping areas such as these in Steam | Non-Steam Jelly Switch buttons).
    - John will review the settings, then present any issues he sees. Then you will go through, using his logic, create a proposal for the final settings menu (Tabs, and the settings under said tabs), then together you will iterate and improve if needed, then finalize into the code.

---

**Absolute Last Items We Handle**

*We should at-least consider looking at our skills and Tools/MCP library, along with the MCP for searching new skills, to see if anything at our disposal could prove beneficial during these last polishing steps.*

## Final Passes

-   Animation + look pass; Millennium settings pass (logical tabs, human descriptions, no mention of other plugins, the About entry with repo info) 
-   Performance Improvements + bug hunt & fix. **Pass 1 done (2026-10-31):** idle cost is about 1 ms of script per second, page navigation and studio open/close leave no growth, but every byte that crosses the plugin bridge stays in Steam’s memory (49 MB sent = +46 MB in steam.exe): covers now reach the screen through Steam’s image server instead (+12 MB per Stylize round became 0). Each `bun run build` in dev mode also leaks about 65 MB of heap / 400 MB of process memory in Steam itself (reproduced with the plugin switched off): restart Steam every ~8 builds (details in `Docs/Handoff.md`).

## Showcase

This is one part of the project I am particularly excited for, as I have never made something like this before! We will be creating a really nice and polished show-case that will serve as our way of showing off all the different features of the plugin, along with being somewhat of the guide to it aswell.

-    I would like to achieve something in the neighborhood of both text descriptions, images, and .gifs/videos.
    -   The more of this that YOU CAN DO AND “RECORD” YOURSELF, THE BETTER!
    -   We will need to consider how to handle this, such as the format, what would be the most efficient, and be the most compatible (if that makes sense).

## Final Commits

- Docs (README, Handoff, skill), commit, backup to F:, optional `.7z` for friends, first-run tour (the Setup window already opens once; a tour for the hamburger / fold-all / emulator widget could follow).
- Commit to an actual Repo (we will set this up together) & use the `/gh-index` to log this project.
    - Given this projects MASSIVE scope, it will receive its own entry in the Project Index, not being grouped with the other low-level Steam Plugins
