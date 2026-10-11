# Continuation of the Todo_3.md - Steam Game Page Enhancer (Plugin)

## Claude status after round 8 (2026-10-10)

| Item                              | Status                                                       | John Report & Comments                                       |
| --------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| B3 Play-button morph              | Fixed: the skin's own square-to-circle transition is no longer disabled; hover ring stays red | Done \| Cursor change is a nice addition aswell. **Note:** Shorten the hover tool tip for this item. Still deliver the same not installed, missing exe type of tooltip, but not as long as it currently is. |
| B5 tooltip                        | Fixed: the skin forced `position:absolute` + `transition: all .25s` on Steam's tooltip class (fly-in + offset). Now fixed-position, no transition, centred under the element. Native Steam's tooltip sits slightly left of centre; ours is centred | Done \| Mirroring Steams exact design is the goal, for most items at-least, however this is so minute, the difference is negligible. |
| C1 toast artwork                  | Fixed: icon slot is 44x44, image now fills it. Test toast has a sample trophy icon | Done \| Fitment checks out, I assume border edges are correct aswell, I am unsure if Steam uses rounded corners, if it is based on theme, etc. However, to me it looks visually correct. |
| Custom sound                      | Built: Settings -> General -> Custom Sound / Sound Volume (your own file, up to 1.5 MB) | Issue                                                        |
| Emulator doc                      | `Docs/Achievements-Roadmap.md`, items 5 and 6 (+ "Round 8 additions") | Received, will  review.                                      |
| B1 tag filter populates over time | Not touched (not blocking): Steam builds its filter results incrementally | Understood. As always, if possible improvements are welcome. Caching, etc. However, not concerned unless extremely easy to polish. (This is a rarely used system anyway, at least I never filter games by tags) |

---

## Custom Sounds

### Issues

-   Disabling `Notification Sound`  disables the custom sound, despite the description implying it would disable the Native Steam sound.
-   (I want an excuse to use that jelly toggle button more) Originally I was going to say we should make native vs. custom a jelly toggle, then I realized a solution that is cleaner, and still involves a jelly toggle:
    -   `Notification Sound` should become a dropdown selector (with scan and play buttons). The dropdown selector will have its default top selection be the Native Steam sound, and the rest of the list will be populated from the `custom_sounds` folder I created. `Scan` obviously checks the folder for any newly added sounds that have not been read and added to the list yet, and `Play` obviously plays the sound.
    -   **ABOVE** the `Notification Sound` entry, is a Jelly style toggle. The choice are whether to use the dropdown selector of sounds, which includes native, or to use the file path selector currently sectioned as `Custom Sound`. *Of course a cleaner solution would be to just add `Custom Sound` to the drop down selector, which would then enable the filepath box below, but I really love that Jelly toggle and want an excuse to add it to more things.*
-   Certainly should have a button somewhere to open the Custom Sounds folder, for ease of use and QoL.
-   We need to make sure that choosing Native Steam plays the Native Steam notification sound, and vice versa. Currently, enabling a custom sound just plays it overtop of the Native sound, which obviously sounds really bad and is surely not the intended function.

### Native Integration

-   As we progress, I will be looking into more ways we can also modify the Native Steam functions, not JUST Non-Steam Games. Thus, I ask if it were possible to also modify the sounds for Native Steam notifications?

## Forgotten Issue - Mock Native Steam Buttons

Apologies, I meant to bring this up in the original message after last compaction...

### Mock Native Steam Buttons

(Assume default clicking opens in Native Steam)

-   The buttons such as `Store Page`, `Community Hub`, etc. are acting strangely and not properly working.
-   The issue is new, and had been working previously. However, it is now broken in a very strange way...
-   Clicking `Store Page` works as intended
-   Clicking `Community Hub` incorrectly sends me to incorrect but consistent pages. For instance, *Breathedge 2* sent me to a *The Witcher: Enhanced Edition* screenshot (a specific post), and *RetroSpace* sent me to a *Left 4 Dead 2* screenshot (also a specific post).
-   Clicking `Discussions`, `Gudies`, and nearly all other buttons results in nothing happened inside the Steam application.
-   **R-Clicking > Open in Browser:** Correctly opened the Community Hub page for it’s respective game; and correctly opened specific pages such as `Discussions`

## News

### `New` Chip

-   `New` chip - when is the cut-off for this? As in, when does the `New` chip tag disappear? Is it based on viewing that games news, time, etc.?
-   Can we better introduce changes to the `New` chip, such as the ability to clear it? Maybe by clicking it clear, or by viewing the game library page?

### Visual Improvements

-   Is there any more visual polish you can think to give this section? Perhaps viewing a Native Steam games left column could help with improvements to our design.

## Additional “Widgets”+ Features

We have already damn near created a 1:1 Steam Achievement system, along with an insanely improved QoL News system. Now I am starting to wonder what other sort of “Widgets”(seems like an appropriate name) we could add to these pages.

### Widgets

-   Consider Native Steam widgets from Native game pages that we could port over.
-   Consider entirely new widgets that can be used on both Non-Steam & Native Steam pages (similar to how our Link buttons appear on all Steam game pages).
-   For either pages, consider what would be useful, fun, “neat”. We certainly want stuff that would make people go “oh my, that makes things so much easier”, “that is such a great quality of life improvement”, “that is really awesome/neat/cool”. I am currently at a loss for new ideas, but willing to hear yours.

### Features

-   This section is stuff I would certainly like to build in:
    -   Game Icon saving. Currently, if you remove a Non-Steam game, its icon disappears in the games list on the left-side sidebar. This is obviously due to the .exe not being there, and thus steam can’t find the icon to use for the game. Also, SteamGrid Booping the icon usually does not work, and instead it needs to be manually downloaded and then replaced in the games properties, doable but time consuming.
    -   I was hoping we can somehow cache the icons, or properly download them, while also efficiently storing them so that all games, regardless of Native or Non-Steam, have their icons appear in the left-side games list. Here is a screenshot of the game list, you can see how the uninstalled Non-Steam games (faded grey names) do not have their icons anymore:
        ![image-20261010210824450](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261010210824450.png)
    -   Be careful when looking into anything game artwork related. I have custom artwork set for all Non-Steam games (library gird, hero, header, and logo), and some Native games as well. Not their icons though. I am attempting to replace all Steam Library grid artwork with these worn VHS tape stylized designs of the games cover, and it has taken a long time to do. I do not want them being reset. I will show you an example, for no reason other than it looks really cool and I know you appreciate design:
        ![image-20261010210620876](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261010210620876.png)

-   This section is more so something we should consider, without directly committing too just yet. However, given the scope of our plugin, and just how damn near comprehensive it is becoming, there are certain items I am debating on introducing, at the cost of “stepping on others toes”. Here are some:
    -   One of which items is the “Non-Steam Playtimes”(at-least I think that is the name). That is the plugin I use that shows the games playtime near the play button, just like a Native Steam game has. I am begging to consider whether we should integrate our own version or just leave well enough alone. We could discuss this more in the future.
    -   Another item would be the SteamGrid Boop integration. I have both the Boop Browser > To Steam Client .exe installed, and the plugin that allows for downloading from within a panel in the application (The SG button near the About this Game button). However, the author is slow to update, and his code can be a bit buggy. It also lacks some features I have been asking him for... once again though, just a future idea.

### Native vs. Non-Steam Comparison

Below is a direct screenshot comparing the game page for *Helldivers 2* (Native) & *RetroSpace* (Non-Steam). I could not at the time think of much annotation to give, I figured viewing it could still be helpful to you:
![image-20261010211722178](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261010211722178.png)

## Additional Settings + Organization

This section does not need to be addressed immediately, but at some point, assumedly once everything is built-in and there is nothing more left to do, we should most likely re-organize the settings tabs, possibly even the game page settings cogwheel area, just to be categorized and easier to follow along with. Merely a note for future us.

## Native vs. Non-Steam Harmony

This is mainly already covered by the other issues, however I just wanted to make mention of assuring that our plugin meshes well with Native Steam UI/Content, etc. With the more additions, complexities, and other items we add, we need to assure that two scopes (Native vs Non-Steam) interact nicely together, and do not ‘Step on Each Others Toes’. This also introduces the concept of overriding Native Steam content, such as the previously mentioned overriding the Steam Notification sounds. However, this section is not a specific issue or task, merely just a reminder, a gotcha, a thought, an idea, etc... simply put, its a notice.

---

## MILLENNIUM LOG

I saw this in the log, was unsure if it was related to us or not. Thought I would drop it here just in case.

```
[20:14.261] ERROR ffi_binder: failed to evaluate callback: {"columnNumber":73,"exception":{"className":"TypeError","description":"TypeError: Cannot read properties of undefined (reading '__handleResponse')\n    at <anonymous>:1:74","objectId":"6224004011627275102.1.2","subtype":"error","type":"object"},"exceptionId":1,"lineNumber":0,"scriptId":"7","stackTrace":{"callFrames":[{"columnNumber":73,"functionName":"","lineNumber":0,"scriptId":"7","url":""}]},"text":"Uncaught"}
[20:14.261] * FUNCTION: void __cdecl ffi_binder::callback_into_js(const class nlohmann::json_abi_v3_12_0::basic_json<class std::map,class std::vector,class std::basic_string<char,struct std::char_traits<char>,class std::allocator<char> >,bool,__int64,unsigned __int64,double,class std::allocator,struct nlohmann::json_abi_v3_12_0::adl_serializer,class std::vector<unsigned char,class std::allocator<unsigned char> >,void>,const int,class nlohmann::json_abi_v3_12_0::basic_json<struct nlohmann::json_abi_v3_12_0::ordered_map,class std::vector,class std::basic_string<char,struct std::char_traits<char>,class std::allocator<char> >,bool,__int64,unsigned __int64,double,class std::allocator,struct nlohmann::json_abi_v3_12_0::adl_serializer,class std::vector<unsigned char,class std::allocator<unsigned char> >,void>)
[20:14.265] * LOCATION: https://github.com/SteamClientHomebrew/Millennium/blob/6ab9724a19ed871dfabf3236876c0c4b825f4208D:/a/Millennium/Millennium/src/engine/ffi_binder.cc#L97
```

