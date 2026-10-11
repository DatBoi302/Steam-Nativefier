# Continuation of the Todo.md - Steam Game Page Enhancer (Plugin)

I chose to move to a new document as to help you and I both with our focus, and to avoid un-needed context bloat.

**Quick Reminders & Notes:** Remember when styling items, our goal is make things look like Native Steam, or more so to inherit the Theme styling that the user has set in Steam Millennium. Additionally, Steam Dev comes with both a Millennium dev console whose output can be read, and even more importantly Chrome Style DevTools that easily be used to send commands and read the DOM, allowing for easy style ripping.

## Existing Issues

I’ve altered the tables `Gap` section with notes were applicable. `Item` Section left unaltered so you can cross-reference with the original `todo.md`.

| #    | Item                                                         | Gap                                                          |
| ---- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| B1   | Library scan vs Steam Librarian                              | I disabled Steam Librarian Library search functionality, ours seems better anyway. That being said, putting extra thought into its mechanics, and its performance are still welcome regardless of current state. |
| B2   | Installed-only filter                                        | (I am also going to lump additional filters/tags in here aswell) - The installed filter seems to work well, as far as I can tell it is properly filtering only games with local .exe files or installed through Steam. However, the other filters are not working PERFECTLY; some Non-Steam games properly filter, while others do not. I tested this with both *RetroSpace* & *ReStory*, both *Indie* tagged games. *ReStory* appeared in the list filters by *Indie*, but *RetroSpace* did not. Odd... Obviously look into addressing this. **NOTE:** I just saw the settings description that mentions it adds these tags slowly to groups of games over-time. It’s plausible *RetroSpace* just has not been added yet, but I would not use this as a reliable excuse. (Just double-checked after some time passed, still not included...) |
| B3   | Play button on uninstalled non-Steam games                   | The play button is still present and does not accurately convey that a game is not installed. I am still not sure how we should style this, but it certainly needs to be more apparent that the game is not installed. Perhaps completely removing any hover-over effect, or making it a red style of effect. I’m not sure, get creative.  Additionally, some games feature a dropdown looking button next to their play button. This button seemingly does nothing when pressed. Images attached below. |
| B4   | Achievement section vs native                                | Styling is damn near perfect, just a few lose ends addressed here and throughout the rest of this doc. \| One issue is that in `Global Achievements` page, Locked Achievements (Not Hidden ones, just standard Locked; Hidden is addressed further below) need to be greyed instead of with color, just like they appear through the rest of the UI. Locked achievements are greyed out. I will attach an example below. |
| B5   | Tooltips                                                     | Passable. Could use some touch-ups, or implementations in areas were it is not featured. However, I would also advise against over-using tooltips just for the sake of it on everything. You have a bad habit of giving every single thing a tooltip, and  some of them are long... so be smart, assume the user is not a moron. I will attach tooltip examples below. |
| B6   | Round-1 questions (RetroSpace, emulator coverage, "are screenshots helpful?") | Are they helpful???                                          |

## Future Issues

These are the issues I discussed wanting to put more focus towards. We can start working on these areas slowly, when able, or dependent on how much focus is required.

| #    | Item                                              | Notes                                                        |
| ---- | ------------------------------------------------- | ------------------------------------------------------------ |
| C1   | Native achievement notifications                  | Feasible: `__TOASTER_INSTANCE.toast` / `SteamClient.ClientNotifications.DisplayClientNotification`. Needs a watcher that detects newly unlocked files \| I would like to look into this, along with a way of assuring all games get achievements, through the methods you spoke about way way earlier in this chat session. This, along with the achievements, can be postponed until we can be more laser focused on them specifically. |
|      | JOHN                                              | I would like us to begin looking into this, along with a system of injecting achievement functionality into Non-Steam Games. \| Here is my deal, I want to make this plugin public, maybe not to Millennium, but to some forum friends and users. Thus, I cannot just upload someone else work with whatever the program it was you mentioned to inject achievements... so for that  specific part, we may have to make it a module that is only in my build, but it just depends on how we go about it, and how the original author had posted his tool. \| Second, the Native style notifications for getting achievements would be absolutely amazing. We can do custom sound effects, and just, wow that be amazing. My only concern with focus, is that it be performant while ALSO being timely accurate, IE going off roughly as soon as possible when the user accomplishes the achievement. A 30 second delay would just feel so sluggish. We can see what are options are as we dig into this... |
| C2   | Steam tag/category integration for native filters | Shortcuts have empty `m_setStoreTags`/`m_setStoreCategories`; key-less `IStoreBrowseService/GetItems` returns `tagids` + `categories` for the matched game \| Unsure what this means, but I gave you a response to a similar issue above, which I think I addressed it in that response. |
|      |                                                   | Mentioned already above. Currently having mixed reactions with tag/filter/categories already, but with a better and more thorough implementation, I’m sure it’ll be great. |
| C3   | Batch actions beyond match/exclude                | You mentioned "other functions"; none chosen yet \| Withheld for later. |
|      |                                                   | I had ideas for this, but no idea anymore. Just leave this here for posterity, but give it no concern until I bring it up or you think of something, as in an idea. |



## New Issues

| Issue                                   | Description                                                  | Finished? (Yes) | Extra Notes                                                  |
| --------------------------------------- | ------------------------------------------------------------ | --------------- | ------------------------------------------------------------ |
| Locked Achievements Showing Hidden Ach. | So I originally thought this was formatted incorrectly, but upon further inspection, you may have gotten it close to correct. In the `Global Achievements` page, the ‘Hidden Achievements’ need to be more accurately styled. I was unaware that you could reveal the description for these achievements, but even Native Steam Games let me reveal their hidden achievement descriptions on the Global Page, so we’ll allow it. |                 | I’ve Attached an Example below of the Styling for Hidden Achievements on the `Global Achievements` page. |
| Performance                             | This gets a real dedicated issue entry this time. In the Steam Millennium plugins menu, there is a badge next to each plugin showing RAM usage. Our plugin uses the highest at 3-4mbs, not much... but the second highest is about 700kbs, and 3rd 500kbs. I also have nearly every plugin installed, so I have a good sample size to judge by. NOW, I am completely aware of how comprehensive our plugin is, but that still does not mean we can’t make performance improvements or at-least consider that we have areas to improve upon in the performance category. |                 |                                                              |
| Non-Steam Game Page visual anomalies    | When switching to Non-Steam Game pages (especially those that have not had their page linked to an AppID), there is this weird visual artifacting from the AppID input boxes, an other areas such as the headers. It is not a huge issue, and I am not asking for you to remove anything just to fix this. However, if you have any ideas on how to improve upon this and smoothen it out, they would be welcomed. |                 | Additionally, the loading of a Non-Steam game page, even after AppID has been applied, could be improved in some way to be visually smoother. How you handle this is up to you, caching, something... idk, you’ll have to think on how to accomplish this. |
| News Section                            | The News Section seems to be acting a bit strange on some game entries. For instance, the *NieR: Automata* entry is showing a whole host of random web articles, some of which in Russian Cyrillic, which I am not sure if you are aware, but I do not speak... |                 |                                                              |
| Links/News/Other Similar Dropdowns      | The dropdown right-click menus for the Links buttons, News entries, and I assume other similar items that use the same type of menu, is experience a similar issue to the settings menu dropdown menus that we already fixed. They are simply just very slow, and need their responsiveness increased to feel just as responsive as the settings menu dropdowns you fixed. Additionally, it would be preferable to have them act like most standard right-click menus, and spawn where the user clicked their mouse, rather than its current spawn positioning. |                 |                                                              |
| Logo Position - Header Changes          | Logo Positioning might be effected by the increased header size. This needs to be accounted for, and addressed if so. I suggest exploring the DOM to see if its being effected, or however you think is best. |                 |                                                              |
| General Polish                          | Steam Millennium Settings Menu: General Polish over this entire UI + Focused polish, visual improvements, and feedback to the multi-selection menu for linking games. Such as the feeling and feedback from interacting with this menu, and possibly adding colored accenting to some of the buttons where it would make sense.  \| Cleaning up the News Slider amount to look better visually. \| Once again, just more polish over the settings UI, general sweep. |                 |                                                              |
| Game Page Settings Menu                 | Clean-up the Achievements Save location input to match the Clean wording featured in the other input boxes. \| If multiple Achievement locations are found, present them as selectable blocks. |                 | Highly doubt this will be a common issue.                    |

## Attachments - Used to aid visual styling and reference issues

### Global Achievements Page - Hidden Achievement Container Example (Native Steam)

<img src="D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009130329450.png" alt="image-20261009130329450"  />

### Global Achievements Page - Locked vs. Unlocked Achievement Container Example (Native Steam)

![image-20261009203939371](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009203939371.png)

### Global Achievements Page - Locked vs. Unlocked Achievement Container Example (Non-native Steam | Plugin)

![image-20261009204128788](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009204128788.png)

(Note: The ones I have unlocked feature the checkmark. All others should be greyed out. **HOWEVER** the progress bars accenting color strip can stay.)

### Hover Tooltip (Native Steam)

![image-20261009205447730](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009205447730.png)

### Hover Tooltip (Non-native Steam | Plugin)

![image-20261009205354056](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009205354056.png)

**Tooltip Visual Assessment:**  (bear in mind the term native is relative, as I am still using the *Minimal Dark* Steam Millennium skin, just as I have been from the start)
Native Steams tooltip appears to be shorter, which I do like, it feels tighter and less obtrusive. Native Steam, and I believe this is for almost all if not all, using the accent color for the tooltips text color. The background also appears as Acrylic-esque which is major design staple from the *Minimal Dark* skin, basically same as many other items featured by that skin. Essentially **I think you should focus on properly inheriting the styling from Native Steam Tooltips**, and just as with everything else we’ve done that for, it’ll come out damn near perfect.

---

**Does any of our plugin have something called `Patcher`?**
I am seeing this output in the Dev Console a lot. Below is just a very tiny sample.

```
[32:27.152] PATCHER steam_spinner.png: no patches matched (1569.3 KB, 0.00ms)
[32:27.196] PATCHER logo.png: no patches matched (180.7 KB, 0.00ms)
[32:27.197] PATCHER library_hero.jpg: no patches matched (354.9 KB, 0.00ms)
[32:27.223] PATCHER library_hero_blur.jpg: no patches matched (4.0 KB, 0.00ms)
[32:27.224] PATCHER header.jpg: no patches matched (60.3 KB, 0.00ms)
[32:28.002] PATCHER 2336524237.json: no patches matched (0.0 KB, 0.00ms)
[32:28.003] PATCHER 2336524237_hero.jpg: no patches matched (258.9 KB, 0.00ms)
[32:28.005] PATCHER 2336524237.json: no patches matched (0.0 KB, 0.00ms)
[32:28.034] PATCHER 2336524237.json: no patches matched (0.0 KB, 0.00ms)
[32:28.040] PATCHER 2336524237_logo.jpg: no patches matched (0.0 KB, 0.00ms)
[32:28.058] PATCHER 2336524237_logo.jpg: no patches matched (0.0 KB, 0.00ms)
[32:28.067] PATCHER 2336524237_logo.png: no patches matched (67.5 KB, 0.00ms)
[32:29.740] PATCHER library_600x900.jpg: no patches matched (89.5 KB, 0.00ms)
[32:31.108] PATCHER 2336524237_logo.jpg: no patches matched (0.0 KB, 0.01ms)
[32:31.138] PATCHER 2336524237_logo.jpg: no patches matched (0.0 KB, 0.00ms)
[32:52.373] PATCHER 0b809ac6f25e6570fecae5fc47bca0139a7bf70c.jpg: no patches matched (1.6 KB, 0.00ms)
[32:52.373] PATCHER c3e2e34bccda6c2ec494c123739c19560dfc7298.jpg: no patches matched (0.8 KB, 0.00ms)
[32:52.374] PATCHER 28c2cc7176bcced7101dcddadd0bd41cc8d29a04.jpg: no patches matched (0.8 KB, 0.00ms)
[32:52.453] PATCHER 9ad6dd3d173523354385955b5fb2af87639c4163.jpg: no patches matched (1.2 KB, 0.00ms)
[32:52.462] PATCHER 820be4782639f9c4b64fa3ca7e6c26a95ae4fd1c.jpg: no patches matched (1.0 KB, 0.00ms)
[32:52.473] PATCHER cd01f1daaaa3fb022e9913dc2d66a23c5091b5d5.jpg: no patches matched (1.1 KB, 0.00ms)
[32:52.487] PATCHER ee3406fe5ec813b1987ad67e37e5cd6fb4f620e6.jpg: no patches matched (1.1 KB, 0.00ms)
[32:52.495] PATCHER 53f857142ec610ea305df378c4e6abe1e5dc191b.jpg: no patches matched (0.8 KB, 0.00ms)
[32:52.522] PATCHER c61fb24a5e0d348a922ec6b5ea1095c9bcf7ecd0.jpg: no patches matched (0.8 KB, 0.00ms)
```

---

### Great Work

-   I never mentioned this, but great work with the function of remembering the state of the `About this Game` panel being open or not.
-   Jelly Animation looks great.
-   Multi-select feels great now.


---

## Claude status after round 7 (2026-10-10)

| Item | Status | Confirmed |
|---|---|---|
| B1 scan mechanics | Unchanged and fine (sliced 8/call, start-up + manual + per visit). Memory of the backend fixed (see New Issues → Performance) |  |
| B2 filters | Cause: RetroSpace's store *tag list* really lacks "Indie" (its store genres have it). Now each matched game's store genres are added as tags (all 99 done): RetroSpace has Indie. Please recheck the filter menu | Done |
| B3 Play button | Red not-allowed "not installed" button, no hover, tooltip; streaming dropdown hidden for those. **The dropdown you saw:** I could not find it on 32 sampled shortcut pages — Steam shows it when the same shortcut exists on another logged-in PC (remote-play selector). Which games, and was another PC online? | Animation |
| B4 Global locked colour | Locked = grey (Steam's grey icon, or grayscale fallback) |  |
| B5 tooltips | Native `TextToolTip` look; removed Clear / Unmatch / long hints |  |
| B6 "are screenshots helpful?" | Yes — hugely; annotated ones best. I can now also take my own (CDP screenshots), so a *short note on what is wrong* beats extra screenshots |  |
| C1 notifications | Built (v1): Settings → General → Achievement Notifications (+ Test, sound). Roadmap + injection options + licences: `Docs/Achievements-Roadmap.md` |  |
| C2 tags | Done above |  |
| Hidden on Global | Native "?" tile + text; unlocked hidden shown in full |  |
| Performance | Lua heap 1-3 MB garbage → ~250 KB after each call; idle JS ~90 % idle |  |
| Page visual anomalies / load | Flash of native notice and header jump gone (flags from router callback), fade-ins, news cached |  |
| News | Foreign-script posts filtered |  |
| Link/News menus | In-window menu at the cursor, instant |  |
| Logo | Keeps its size (switch to scale it) |  |
| General polish | Slider, tinted bulk buttons, sticky bar, Shift+click range, progress, accent titles, short descriptions |  |
| Save location | "Folder or File Path" / "Save Location", saves as blocks when several |  |
| Patcher log | Not ours: Millennium core's asset patcher (see chat) |  |
