# Continuation of the Todo_2.md - Steam Game Page Enhancer (Plugin)


---

## Claude status after round 7 (2026-10-10)

**Key:** `Done`: Confirmed, to the best of my ability, as working or in good standing. `Issue`: Problems, will be detailed below. `Improved/Ongoing`: Improved, but continued throughout.

| Item | Status | John Report |
|---|---|---|
| B1 scan mechanics | Unchanged and fine (sliced 8/call, start-up + manual + per visit). Memory of the backend fixed (see New Issues → Performance) | Improved/Ongoing |
| B2 filters | Cause: RetroSpace's store *tag list* really lacks "Indie" (its store genres have it). Now each matched game's store genres are added as tags (all 99 done): RetroSpace has Indie. Please recheck the filter menu | Done |
| B3 Play button | Red not-allowed "not installed" button, no hover, tooltip; streaming dropdown hidden for those. **The dropdown you saw:** I could not find it on 32 sampled shortcut pages — Steam shows it when the same shortcut exists on another logged-in PC (remote-play selector). Which games, and was another PC online? | Issue |
| B4 Global locked colour | Locked = grey (Steam's grey icon, or grayscale fallback) | Done |
| B5 tooltips | Native `TextToolTip` look; removed Clear / Unmatch / long hints | Issue |
| B6 "are screenshots helpful?" | Yes — hugely; annotated ones best. I can now also take my own (CDP screenshots), so a *short note on what is wrong* beats extra screenshots | Done |
| C1 notifications | Built (v1): Settings → General → Achievement Notifications (+ Test, sound). Roadmap + injection options + licences: `Docs/Achievements-Roadmap.md` | Issue |
| C2 tags | Done above | Done |
| Hidden on Global | Native "?" tile + text; unlocked hidden shown in full | Done |
| Performance | Lua heap 1-3 MB garbage → ~250 KB after each call; idle JS ~90 % idle | Improved/Ongoing |
| Page visual anomalies / load | Flash of native notice and header jump gone (flags from router callback), fade-ins, news cached | Improved/Ongoing |
| News | Foreign-script posts filtered | Done |
| Link/News menus | In-window menu at the cursor, instant | Done |
| Logo | Keeps its size (switch to scale it) | Done |
| General polish | Slider, tinted bulk buttons, sticky bar, Shift+click range, progress, accent titles, short descriptions | Done |
| Save location | "Folder or File Path" / "Save Location", saves as blocks when several | Done |
| Patcher log | Not ours: Millennium core's asset patcher (see chat) | Done |

---

## Improved/Ongoing

### B1 scan mechanics

-   Noticeably better. The only time any sort of “scan”lag seems to present itself, is when filtering by a tag/flag. The loaded results seem to populate over-time. (not blocking)
-   Be vigilant for other possible improvemnets.

### Performance

-   As mentioned at the doc start, improvements to performance never stop and are continued throughout the project when applicable.

### Page visual anomalies / load

-   Noticeably better.
-   Improvements to page load, when possible, are encourage.

## Issues

### B3 Play button

-   Correctly Styled, correctly colored (it looks good, nice work)
-   Animation is broken. When hovering over the play button, at-least for this skin in particular, the square play button transitions/morphs into a circular shaped play button. Our current uninstalled/blocked button does do the Square > Circle, but is missing the transition, the transformation being instantaneous & jarring.

### B5 tooltips

-   Correctly visually styled
-   Entrance seemingly bugged, and very weird and strange.
    -   Hovering over a tool tipped item sees the tooltip appear at the top left area of the monitor, and then proceed to float down towards the mouse.
    -   The final resting spot of the tooltip once it completes its “fly down”is not correct either, landing near the mouse, but not where it should be naturally. I will post two screenshots below showing the difference in positioning.

A Native Steam real Tooltip:
![image-20261010191356248](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261010191356248.png)
Our Mock Steam Tooltip:
![image-20261010191447646](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261010191447646.png)

### C1 notifications

-   Very shocked when I was playing a game earlier, and got an achievement pop-up, accompanied with the Standard Steam sound and everything!
-   The timing seems to be somewhat perfect aswell, one achievement seemed to take about 10 seconds to appear afterwards, WHILE another achievement was given the second I completed the action. Overall, very happy.
-   There is an issue with the notifications artwork. The Achievement notification modal looks identical, its PERFECT. However, the artwork of the notification within the modal is not correctly placed. I will attempt to give you a screenshot below.
    -   Obviously, the square image should be fitted within the notification. I unfortunately do not have an example of a real Steam Notification Achievement Unlock.
-   Additionally, if you want me to test it with the test popup, you will also need to somehow attach an achievement artwork to the test notification, so I can confirm the artwork is properly fitted.

Achievement Screenshot; Improperly fitted achievement artwork (Ignore the buttons at the bottom, that is from my image viewer):

![image-20261010192048608](D:\Code Projects\Steam Plugins\Game Page Enhancer\Docs\archive\Images\image-20261010192048608.png)

---

## Continued Features & Improvements

### Achievement Unlock Notifications

-   The ability to change the sound of the notification (if possible)
    -   I particularly want the classic Xbox360 Achievement Unlocked sound.

### Achievement Populating

-   You mentioned previously about writing a doc for the achievement emulator, or how we were going to do that? As I had mentioned, I do not think we could package it with the public build of this plugin, so it have to be a seperate downloadable. Either way, you already wrote something about that, but I cannot seem to find the Doc anywhere. Can you help find that for me?


---

## Claude status after round 8 (2026-10-10)

| Item | Status |
|---|---|
| B3 Play-button morph | Fixed: the skin's own square-to-circle transition is no longer disabled; hover ring stays red |
| B5 tooltip | Fixed: the skin forced `position:absolute` + `transition: all .25s` on Steam's tooltip class (fly-in + offset). Now fixed-position, no transition, centred under the element. Native Steam's tooltip sits slightly left of centre; ours is centred |
| C1 toast artwork | Fixed: icon slot is 44x44, image now fills it. Test toast has a sample trophy icon |
| Custom sound | Built: Settings -> General -> Custom Sound / Sound Volume (your own file, up to 1.5 MB) |
| Emulator doc | `Docs/Achievements-Roadmap.md`, items 5 and 6 (+ "Round 8 additions") |
| B1 tag filter populates over time | Not touched (not blocking): Steam builds its filter results incrementally |
