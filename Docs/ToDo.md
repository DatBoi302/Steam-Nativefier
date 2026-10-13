# ToDo - Remaining Items for Steam Millennium Plugin

*Over-all the plugin has turned out better than I could have ever dreamed. The amount of polished features that work so smoothly, go beyond anything I thought possible. I sincerely think we might have one of, if not thee, best Steam Millennium plugin that has ever been created. I cannot wait to see the reaction from others once it goes public, it will either be people astonished, or it will die quietly, but none of that matters because I LOVE IT.*

Below are multiple phases to conduct for our final sessions working on this plugin. I’ve detailed issues, instructions, ideas, sources, and much much more to help guide you through everything.

However, I do want to make a few quick notes before you begin:

-   Remember my commonly stated rules and mentions. **(1)** Always take any “no loss wins” that you see. Just because I did not explicitly mention it in the instructions or details below, does not mean that it should not be done. If you see something while deep in the code and think *oh it would be useful to also add this feature/put this here/do that there*, then do it. It saves us time and effort in the long run, versus re-prompting in another session. Plus it helps me to see things that I naturally would not have thought of. If curious, a “no loss win” is anything that adds extra features/polish/items/content/etc. without any downsides, taking anything away, or reduced functionality. **(2)** I am a sucker for beautiful, pretty, cool, fancy, polished UI. I love animations. The visuals are always my favorite part of every project. UI should be so good that I’m too busy starring at the game page instead of playing because it just looks so damn good, and the I should get entranced by the different animations we’ve created, sitting there collapsing and expanding the widgets repeatedly, just because it looks so good (Obviously hyperbole, but you get what I mean).
-   I am unsure if you know this, but while in Steam Dev mode, pressing `F12` opens two Chrome Style DevTools windows, just like a browser. You can use this to locate DOM elements, or whatever else it would be useful to you for coding. I am unsure why 2 spawn, but that is irrelevant. I just want you knowing it’s an tool that you can use.

Ok, with that out of the way, you are good to begin. Dedicate a session to each phase, complete a phase and deliver it. I will then review it, and after that you move onto the next phase. If you require an additional planning phase before building said phase, that is more thank ok, simply deliver me your plan/questions/concerns/(even additional ideas), and then you can use that plan to better implement your code.

---

**PHASE 1**

---

## Issues

### Achievement Bug

-   [ ] Done

-   While browsing the UI and testing things, I noticed an Achievement bug for the game *TerraScape*. Something is clearly wrong with the name of the Achievement, and it plus a handful of others are not showing images correctly. I’m unsure if this is on us, or the Achievement Emulators file (`E:\Games\TerraScape\steam_settings\achievements.json`), or what... Here is a screenshot(s):
    ![image-20261012013854706](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261012013854706.png)
    ![image-20261012013923688](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261012013923688.png)
-   Given as I said earlier, I am unsure what the route cause of this issue is. However, if it happens to do with a fault in the emulators achievements or such, then we can simply implement a feature to hopefully fix/correct bugged achievements if they are found.

### UI Animations & Visuals

-   [ ] Done

While I do absolutely appreciate the obvious effort you put into the animations for the Collapsing & Expanding of the widgets, along with their chevron, hover state, and text, they have some issues that need addressing.

For this area, you *might* want to use animations from one of your MCP/Connectors/Tools

**Widgets**

-   [Chevron] Font/Weight - Something about the Chevrons font or weight seems off, almost as if it is just one size larger than the text font.
-   [Chevron] Positioning - When collapsed, the Chevron points to the right. This would be fine, except for the fact it seems to hang what looks like 1-2pxs lower than the text due to its shape... I assume the easiest solution is to just have it face upwards.
    ![image-20261012023725082](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261012023725082.png)
    **However,** a flip is so standard. We should use a more unique and stylish transformation. I will attempt to get you an example.
-   [Missing Animations] - Multiple items on the page seem to be lacking ‘reverse' animations. What I mean by that is that they have the animation for something to collapse upward, but not expand downward. Now keep in mind, that just one example. Each item should have smooth transition back and forth.

**Collapse/Expand All Widgets Button**

-   The collapse/expand all widgets button has no transition what so ever, this obviously feels bad. I would suggest whatever you do, to perhaps make the animation return to its normal look, that way if someone were to manually open all the widgets themselves, the button wouldn’t look wrong... that is UNLESS the button would re-expand everything, regardless if everything had already been manually re-exanded. In that case, the button can have two looks. One for ‘Collapse the entire page’, and another for ‘Expand the entire page’.
-   Missing accent color highlighting when moused over
-   As mentioned about the individual widgets, there is no expand animation for this either (I imagine they share the same animations). When collapsing the widgets, the smoothly transition up. However, when expanding all widgets, they all just automatically becoming expanded, no transition at all.
-   I would like to re-order the row entirely to both look visually more appealing, and make logic sense.
    ![image-20261013043218509](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261013043218509.png)
    [Management Options, Collections+ (plugin), SteamGrid (plugin), About (plugin on Non-Steam, Native on Steam games), Expand/Collapse all Widgets, Favorite]
    What do you think the most logical and best looking order would be? I personally lean towards:
    [Expand/Collapse All, About, Fav, Manage, SG, C+]
    **IMPORTANT NOTE:** Honestly, if possible, I would much prefer that if the SteamGrid and CollectionsPlus/+ plugins are detected by our plugin, that you tuck their buttons away, making them entries in that ‘Manage’ settings wheel that they currently sit next too. They are very much eye sores...

**General Animation & Transition Sweep/Polish**

-   Assure the rest of the UI gets properly implemented and polish animations
-   Review existing animations to assure they *feel good* and seem correct
-   Give the widget title text a different animation, one that *feels* better as the current one is a bit jarring

### Default Game Artwork - SteamGridDB Adjacent

-   [ ] Done

As previously mentioned, despite the author being slow to update and me personally feeling we could make a better version, I do not want to step on the toes of another developer by re-creating what they’ve already made. What I am referencing/referring too is the installed SteamGrid/SteamDB-Boop plugin (unsure the true name) which is responsible for the `SG` button present near the Fav, About, and other buttons on the upper right section of the game pages, just below the header. This button opens a window, locates or infers the games AppID, and presents user uploaded custom Steam Game Artwork for you to easily replace your games artwork with, all from within the Steam Application itself. Extremely handy, albeit like I said, I feel as though we *could* do better.

However, despite my feelings we will leave well enough alone for now, and instead we will be focusing on covering a much more straightforward gap that their plugin does not handle:

**Default Game Artwork**

You see, one thing their plugin cannot do is allow you to set the default artwork, it only displays options for the user uploaded artwork. Without artwork game entries appear bland, having only their text name as the artwork. Setting the games artwork is arguably just as important as everything else we’ve managed to accomplish with our extension. It is the first thing I do when linking a Non-Steam game into my library. SteamGrid even offers a thing called Boop (possibly paired with a browser extension too, I cannot remember if that is part of the work flow, or if it just Boop). Essentially Boop is an .exe that you drop into the Steam folder, and then the Artworks on SteamGrid get a little + icon on them. You click it, a window pops up showing you a text list of your Steam games (filtered by one tab being Steam and the other Non-Steam). It then attempts to auto-locate the game, and then you either press confirm, or change the game. It is all very simple, and a nice QoL tool.

None of this is really important for you to know however. What my goal would be is to add a section to our game page cog wheel settings area that handles Game Artwork. For now, my only concern/goal is for this section to retrieve/handle/set the default Artwork for a game. These artworks include: Both Library Grid Capsules (Horizontal & Vertical | Horizontal being the `Recent Game` capsule, vertical being the primary one you see displayed looking at my entire library grid), Game Page Hero/Header (Usually wordless, acts as the backdrop on a game page, where the logo sits), Game Name Logo (self explanatory, needs to be a `.png` to allow for transparency), and the Icon (Boop applying these is hit or miss, generally only ever applies if you have the `.ico` downloaded | occasionally differs from the icon attached to the executable). 
In total this comes out to be 5 items.

I have two sources so far, however you are also allowed to consider alternative options and consider the best solution to this function. Sources:
[SteamDB](https://steamdb.info/) - Sometimes has Cloudflare captcha, however there are also multiple extensions and plugins for Steam regarding SteamDB, so to me that tells me this is not a concern. Has the most information, complete game metadata, etc.
[SteamDBGrid](https://www.steamgriddb.com/) - All around solid source, includes custom artworks as well.
**Example Links - (Game) *TerraScape* **
SteamDB - [MetaData](https://steamdb.info/app/2290000/info/), [Header Link 1](https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/2290000/library_header.jpg), [Header Link 2](https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/2290000/library_header.jpg)
SteamDBGrid - [TerraScape Artwork Page](https://www.steamgriddb.com/game/5384178/grids/1), [Header](https://shared.steamstatic.com/store_item_assets/steam/apps/2290000/header.jpg?t=1754164069), [Icon](https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/2290000/261012036371fb8015bab5f0728c0518a0e7a50d.jpg)
SteamDB seemingly has a lot of information, along with multiple different links ultimately pointing towards the same thing, hence the two versions of the Header link. Depending on how you choose to implement this, it’ll be up to you which way to grab these images/what links to use. 
SteamDB MetaData Example Image:
![image-20261013005023224](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Images\image-20261013005023224.png)

Now how we will present this on our side will be simple. Inside the Game Page Settings Menu (our cogwheel menu), there will be a new section called Artwork, or Game Artwork, something along those lines. It will have all the same standards as the other areas, collapsible header title, etc. It does not need any special AppID or name inputs given that it’ll just grab that info from our existing AppID info. The section will include buttons for the 5 individual artwork items, along with a button for applying all 5 at once, so 6 options in total.

### Icon Handling

-   [ ] Done

With the addition of the above Game Artwork integration, and hopefully a more reliable way of retrieve icons, plus our already existing icon cache/saving feature, I feel we need to assure everything plays nicely together. Essentially, if this doesn’t exist already, we need a way of:

-   Clearing save icons for games on the individual level. I know we can purge the whole cache, but we need to be able to purge individual games saved icon/cache
-   Being able to set, for individual games, ‘Do not Replace Icon’. This is for entries which might not be installed. You apply an Icon, custom or from the official sources like above, but then you re-link an `.exe`. That re-linking might overwrite your existing set icon, and as I mentioned before sometimes games `.exe`'s use a different icon than the one featured in the metadata. So it just be nice to make sure these do not get overwritten.

### Page Navigation (Polish)

-   [ ] Done

Polish navigating between different pages, taking into account the state of the game page so it feels correct. Let me explain with an example: On a Non-Steam Game Page I load more news > I then open a news post > click to go to the comments (which moves me from the game page and takes me to the community hub posting) > then I go BACK to the game page (either through clicking the library button up top, some sort of return button on the post, or the literal back forward arrows featured in Steam) = This results in me being much further down, past the 5 default posts as the “load more” posts did not persist. 
While not a massive issue, it still didn't feel great.
We should attempt to make the page location/loaded posts persist, to some reasonable degree. Obviously at some point it would reset, however I do not know when that point should be. As you being the more expert veteran coder, you should handle this in the way you feel is appropriate.

### Extra Sounds (& other Content if applicable)

-   [ ] Done

You mentioned not being able to package the Xbox360 sound with the release, and while that is probably true, if I am uploading this to a forum, the rules would be a bit different. That being said, I would love for you to either add a few extra sounds, or point me towards were I could get more sounds that would be appropriate for this purpose.

I also mentioned “other content” in the title, as part of me felt there was more content to this plugin, customizable content, but I may be miss-remembering. 

### Native vs. Non-Steam Cohesion

-   [ ] Done

Assure that native Steam game pages and options get a similar level of polish and/or features to what we offer for Non-Steam games.

### Official Name

-   [ ] Done

 A rather simple task, curious your ideas for a better sounding official name. Our current project name is very literal, which is good, but for something public it’s not as catchy. If you have any ideas, lets hear them.

---

**PHASE 2**

---

## Achievement Emulator

Your idea of an amazingly user friendly, QoL style, one click install has me sold. However, it’s never THAT easy (with me), so I’d like to assure that this can be used to not just install the emulator, but customize certain aspects (as I’ve read before it can set the defaults for certain settings). I also do not want to limit it to just the defaults. Certain items like retro-actively correcting information (username, etc.) would be so monumentally appreciated.

For us both to best understand what we are working with here, and how to handle it, could you provide me with basically a list of every single setting that this file would have?

Note: I partially want this section to also be about auto editing certain variables, equalizing them so to speak. What variables? Well thing like Username, Steam Overlay, Language,  and a handful of other settings I often find in these emulator packs, don’t limit it to purely the ones I mentioned. The one cause for concern, is that I have no idea how they work or who is who (like which emulator), WHICH I DO NOT CARE, but what is important is they do not all have the same file structure. That is my point I am trying to get across. Some use single files for your settings, while others use individual files for each setting, and so on... so it is going to have to be a mix of first outlining our main emulators structure, but then also observing enough data files (through my installed Non-Steam games) to properly outline and structure the editor/auto-equalizer for those other items. Essentially, I‘d set my username in the plugins settings. Then when I link a game, the plugin would automatically correct the username (that is if there was already an emulator installed, if not then obviously it would use the one we’ve installed and setup). All of these functions will be toggle-able to be automatic or not, and can edited through the UI we setup.

---

**PHASE 3**

---

## Settings Organization, Performance Review, Bug Hunting, & Final Thoughts

settings organization plus integrate some settings into the native game page

Performance improvements

bug hunt & fix

final thoughts

---

**PHASE 4**

---

## Cleaning, Commiting, Updating, & Packaging

At official completion/entering maintenance phase 

Update the Millennium plugin skill, correcting anything wrong, updating and adding new or existing information, etc.

Commit changes

Backup to my F backup drive in the appropriate location.

POSSIBLY: Package me a deliverable in a .7z folder for sharing with friends to test. Might post the repo, might wait.