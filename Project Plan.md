# Project Scope

A two part project which can be packaged as one single, or two individual Steam Millennium plugins.

Some Useful Links, however you are still encourage to research on your own aswell:

https://docs.steambrew.app/plugins/

https://docs.steambrew.app/developers/devtools

https://docs.steambrew.app/users/#plugins

Note: Make sure to use the most up-to-date documentation as Steam Millennium had at one point in the recent past shifted their plugins from one code to another, therefore verify you will be using the correct code language structure.

### First Scope:

An overhaul to the UI of any non-Steam game that is linked/added to the user Steam library. It will essentially make this library page look just as the users native library looks, and will include near identical functions such as working buttons for Store Page, Community Hub, Discussions, Guides. There will obvious be limited support given that we most likely cannot spoof “friends who play”, achievements (even with achievement watcher installed), and other items. However, as long as some core feature such as the button to take the user to the store/discussion/etc. page work, and a few other items, then we will consider it a success. 

-   Applies only to Non-Steam games that have been added to the user library.
-   Guess the appropriate SteamID for a game based on it’s name (so we can know which store page, community hub, etc. to link it too), but can be manually overridden by the user.
-   Entries and their respective SteamID settings can be backed up in case of Data loss.

**Native Steam Game Page**

![Steam_Game](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Steam_Game.png)

**NON-Steam Game Page**

![Non-Steam_Game](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Non-Steam_Game.png)

---

### Second Scope:

Enhancements to a Steam’s Game library page, this time focused on the Notepad. Improving it so that it is more useful, such as being able to directly click hyper-links inside of it without having to open the notepad pop-up window, and being able to custom set pre-define page listings as notes (For Example: “Nexus Mods” > which would be a hyper link to the games Nexusmods.com page).

-   Customizable and toggleable entries.
-   Appropriate pages and items guess based off the games name, however can be specifically overridden by the user.
-   Clickable Hyper-links directly on the library page, without needing to open the Notes UI.

**Empty Notes**

![Empty_Notes](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Empty_Notes.png)

**Notes with a Hyperlinked Text Entry**

![Notes_With_Hyperlink](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Notes_With_Hyperlink.png)

**Notes Editor Pop-out Window**

![Notes_Pop-out_Editor](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\Notes_Pop-out_Editor.png)