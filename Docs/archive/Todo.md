# Game Page Enhancer

Status key: `EYES` = built, only DOM/geometry-verified (needs your visual check) · `HALF` = partly done · `TODO` = not built · `DECIDE` = needs your call.

**John to Claude Note:** I’ve modified this document as requested. Please read the details throughout for changes, corrections, additions, etc. I would also advise you, since you seemed to have so much fun last time surfing the Steam DOM, to make any improvements, corrections, and even additions that you might see along the way. If you see an addition and feel unsure about including it without asking, send me a question prompt mid-session and I will advise on my position/opinion. 

I would also like to formally thank you for the hard work, and for the general level of polish and competency. This plugin is unbelievably impressive, and I truly do not think their are many other Steam Plugins that manage to achieve what you’ve achieved. Our last attempt to write a Steam plugin took weeks and during that there were days were zero progress or changes were made, so once again thank you, this is TRULY impressive work.

## A. Built but unverified visually (EYES)
| #    | Item                                                         | What to look at                                              | John Corrections                                             |
| ---- | ------------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------ |
| A1   | Achievement hover card                                       | Native look, flips near viewport edges, gold rare %, progress bar | Correct, but see the additional notes located at the bottom of the doc for a correction on displaying hidden achievements |
| A2   | "View My Achievements" page                                  | Centered panel, blurred overlay, shadows/darker bg, Locked + one Hidden row | View section below this table for corrections                |
| A3   | Tab slide + jelly highlight (My / Global)                    | Direction of slide, squish timing                            | You can remove the tab button jelly animation, it doesn’t look as good as I had hoped - favor the Native Steam, which I believe is no button transition. \| The page transition looks good and accurate, possible improvements/touch ups to that animation can be done if desired. Just to make the items fade/transition a bit better. Overall, passable. **NOTE: DO NOT REMOVE THIS TRANSITION FROM OTHER ELEMETNS, JUST THE ACHIEVMENTS POPUP PAGE.** The animation looks good on other items that it was added too. |
| A4   | Global tab                                                   | Fill-bar backgrounds, % right, checkmarks                    |                                                              |
| A5   | Friend comparison                                            | Dropdown lists friends who own the game, avatars, two dates / two progress bars, taller rows | See details below.                                           |
| A6   | Rare glow on icons (section + page)                          | Both places, theme-colored                                   | Unconfirmed. Yet to find a Non-Steam Game with achievements that ALSO happens to have an unlocked rare achievement. \| **CONFIRMED WORKING** and working well I may add. |
| A7   | Left/Right column setting + gear-panel switch                | Switch without closing the gear panel                        | Works, Jelly Animation looks fabulous here!                  |
| A8   | Drop-downs (`Select`)                                        | Speed/feel, themed like Steam's native menu                  | SUPERB, great improvement!                                   |
| A9   | Native-style tooltips                                        | Library window only; check settings page too                 | Looks pretty accurate.                                       |
| A10  | Clear (×) button, "Matched" → red "Unmatch" hover            | Look + hover                                                 | It be nice to have the button not shift size what so ever when transitioning from MATCHED to UNMATCH |
| A11  | Library list greying + "Not Installed" Play button + Installed filter | Rows stay dimmed while scrolling/selecting                   | The `Play` button specifically needs to be restyled for uninstalled games. Currently uninstalled Non-steam games show up as a download icon, which is misleading. Rather a more appropriate choice would either be the standard `play` icon, but faded; or some other visual que like a red icon that conveys the uninstalled state of the game. |
| A12  | Exclusion / multi-select bar in Non-Steam Games tab          | Match/Unmatch/Exclude/Include, mode filter                   | It would be nice to have the entire game containers become the selectable item, rather than just the checkbox. This make clicking them so much easier. For this, you could possibly block all other clicks into the container when the multi-select is active. |

### Table A Extra Details

-   My Achievements Page

    -   Does not blur background in the same effect as the Native Steam equivalent
    -   Clicking outside of this UI element, including clicking into a new game entry from the games list on the left, should instantly close the Achievements page
    -   Spacing in-between achievement containers needs to fine-tuned to be ever so slightly wider/more (I have attached screenshots at the bottom of this doc, you can directly compare the spacing there. The required adjustment is very minor) - note: it could also be that the containers need to be reduced in height, you will have to calculate the adjustments yourself | Additionally the horizontal spacing/margins and width of the achievement containers in relation to the edges of the page need to be adjusted; as before, also see the screenshots for a direct comparison.

-   Global Achievements Page

    -   User Avatar/Steam PFP size needs to be adjusted. See the image at the docs bottom section, I do not think I need to describe it, the issue will be immediately apparent.

-   My Achievements Page - Friend Comparison

    -   The size of the achievement containers along with the user & friends pfp/avatar needs adjustments. Currently they are way larger than they should be. Comparisons to follow...
        Native Steam:
        ![image-20261009085618322](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009085618322.png)

        Non-Steam Game:
        ![image-20261009085547132](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009085547132.png)

    -   One detail that size apparent, other than size, is the spacing. Native Steam seems to offer no spacing in-between the containers. Matching this identically is not necessary. If it can be easily done, great, if not then do not worry about it.

## B. Halfway / known gaps (HALF) — please correct

| #    | Item                                                         | Gap                                                          |
| ---- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| B1   | Library scan vs Steam Librarian                              | Its "Check shortcuts exist" loop stalls Steam ~1 min per UI reload and also sets `installed=false`. DECIDE: you switch it off (our scan is sliced + cached) \| John here, not sure I understand the question. Leave this for next session, with a better explanation. |
| B2   | Installed-only filter                                        | Works by flipping Steam's own flags; not verified with Steam Librarian off, nor across a Steam restart. \| I disabled Steam Librans' option for marking the shortcuts, since our Plugin is handling that. We will need to actually include a bit more depth into this. Using the Steam stores entry for the games, I notice they have a list of flags, or tags, etc. that the Game list uses as filters. So as long as we can get that, we can make sure each game has proper tags, plus the standard other items like whether its installed or not, etc. |
| B3   | Play button on uninstalled non-Steam games                   | Relabelled "Not Installed", click swallowed — maybe should offer a real action (e.g. open folder / locate exe)? \| Awesome, covered this above. We just need to handle the icon to look/be different. |
| B4   | Achievement section vs native                                | Close but "not 1:1" was the last report; remaining pixel diffs unknown until you look \| I’ve attached many screenshots. You will need to do a mix of using those, along with Steam DOM searching, viewing the devtools styling section. |
| B5   | Tooltips                                                     | Delegated on library document only; not applied everywhere (settings page, overlay) |
| B6   | Round-1 questions (RetroSpace, emulator coverage, "are screenshots helpful?") | Answers may not have been delivered in chat — confirm        |

## C. Not built (TODO / future)

| #    | Item                                              | Notes                                                        |
| ---- | ------------------------------------------------- | ------------------------------------------------------------ |
| C1   | Native achievement notifications                  | Feasible: `__TOASTER_INSTANCE.toast` / `SteamClient.ClientNotifications.DisplayClientNotification`. Needs a watcher that detects newly unlocked files \| I would like to look into this, along with a way of assuring all games get achievements, through the methods you spoke about way way earlier in this chat session. This, along with the achievements, can be postponed until we can be more laser focused on them specifically. |
| C2   | Steam tag/category integration for native filters | Shortcuts have empty `m_setStoreTags`/`m_setStoreCategories`; key-less `IStoreBrowseService/GetItems` returns `tagids` + `categories` for the matched game \| Unsure what this means, but I gave you a response to a similar issue above, which I think I addressed it in that response. |
| C3   | Batch actions beyond match/exclude                | You mentioned "other functions"; none chosen yet \| Withheld for later. |

## D. Housekeeping

| #    | Item                                                         |
| ---- | ------------------------------------------------------------ |
| D1   | Commit v0.2.0 (needs your OK; message ends with the Co-Authored-By line) - APPROVED |
| D2   | Optional: rebuild once more (`bun run build`); last edits were docs/skill only - APPROVED |

## Your corrections / new items

-   Hidden Achievements should not be shown in the Game Page UI element, there only effect should be show in the `+<#>` detailing how many more achievements are left to unlock
    -   Below is an example of how a game handles this when there are only 3 achievements left to unlock, + 6 more hidden achievements left to unlock:
        ![image-20261009080720804](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009080720804.png)

-   Increase the size of the Header margin/area (where the Logo and Background Artwork sit) to match that of a Native Steam Games Header area.
    -   Add a setting to the main Millennium plugin settings page that introduces options for: (Enabling/Disabling this feature), (2) Custom value slider, I guess in theory negative (size decrease) is possible... however, the max Header size increase should max out at Steams Native Header max, so that they are equal equivalents to each other.
    -   Here are some rough measurements I took with PowerToys Measurer, note that this app is often not pixel perfect, therefore your own research on measurements is required for accuracy.
        ![image-20261009101005138](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009101005138.png)

-   IDK how to explain this, why, what, or when... but for some reason, every once and a while, the `About this Game` section displays the currency as YEN, lmao. Most of the time it correctly displays as USD, but this should be ALL the time.
    -   As a matter of fact, I do not think Native Games even display price...
    -   **CORRECTION:** You can just remove pricing from the `About this Game` section. So additional information that is not there on Native Steam pages is nice, but the price entry is just not needed.
-   I like that Jelly Transition you did for the [Left|Right] button so much, that I highly encourage you to look around for other areas on our UI for items that could also use as similar enhacements to their design.
-   `Links Box Columns`: Something seems off with the checkmark used in this options dropdown menu, it has a green anomaly inside the acute part of the checkmark. To me this looks like an issue with the SVG being used.

## Example Images for Corrective Help

**Native Steam My Achievements Page (popup)**

![image-20261009083339852](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009083339852.png)

**Non-Native Steam My Achievements Page (plugin popup, current)**

![image-20261009083348299](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009083348299.png)

**Native Steam Global Achievements Page (popup)**

![image-20261009084423490](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009084423490.png)

**Non-Native Steam Global Achievements Page (plugin popup, current)**

![image-20261009084407835](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261009084407835.png)

## Claude status after round 6 (2026-10-09)

| Item | Status |
|---|---|
| A1 hidden achievements out of the page strip | Done: only counted in `+N` |
| A2 blur / outside click / margins / row spacing | Done (blur values read from Steam's overlay; 20 px margins; 88 px pitch; click outside or on games list closes) |
| A3 tab jelly removed on achievements page only; fade added to the page slide | Done (other jelly uses untouched) |
| A5 compare rows + avatars | Done: Steam's own 28 px avatar markup, 88 px rows |
| Global avatar | Done (28 px) |
| A10 Matched/Unmatch no size shift | Done (both labels stacked in one grid cell) |
| A11 Play button | Done: faded play triangle + "Not Installed" |
| A12 whole card selectable | Done (transparent hit layer over the card while selecting) |
| B2/C2 tags/flags from the Steam store entry | Done: Settings > General > Library List; tags + feature categories applied to matched games' overviews. Review scores / Deck compatibility are available the same way if you want them |
| B5 tooltips | Overlay added; settings page was already covered |
| Header height | Done: Settings > General > Game Page (switch + slider, 100 = real-game height) |
| About price | Removed |
| Jelly elsewhere | Added: on/off switches, settings tab underline, selection check pop |
| Links Box Columns check mark | Fixed (skin svg fill) |
| B1, C1, C3, B6 | Left as you said |
