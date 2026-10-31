# Theme compatibility: checklist and findings (2026-10-26)

Minimal Dark is the reference and must not change. Everything below is about other themes; "only MAJOR breakage matters".
Research was done by reading the theme folders in `Steam\millennium\themes\` (static: no theme was switched on in the live Steam). Items marked **live?** still need an eye on the real theme.

## Checklist (what to look at per theme)

The user's list plus what was missing:

| Area | What to check |
|---|---|
| Store link history | right-click / click on the store address strip opens our history popup |
| Play bar | stat boxes (Version, Size, Players, Achievements), order, no wrapping / clipping, the sticky copy of the bar |
| Buttons right of the play bar | fold-all, About "i", heart, gear: icons visible, spacing equal, hover life (gear turns, heart beats, "i" flips) |
| About section | opens from the "i", also on non-Steam games, height follows the content |
| Widgets look | header title line, fold chevron, fold animation, spacing between widgets, Community Content header |
| Links row | chips spaced (not touching), wrap onto a second line |
| Game Artwork rows | five rows aligned, buttons same width, chips readable |
| Emulator widget | icon row, Update DLL / Re-inject, avatar panel |
| Art studio window | opens centred over the library, text contrast, header alignment, the morph, magnetic card |
| Millennium settings drawer | our settings readable in the drawer width the theme gives (Aika 420 px, Space modal 700 px) |
| Toasts | achievement and free-game toast colours, icon, sound |
| Context menus | Manage menu additions, art menu additions (Adjust Logo, Browse SteamGridDB) |
| Tooltips | our tooltips and the compare card readable on the theme's background |
| Scroll / layout | game page scrollbar, right column stays a column, nothing hidden behind the header |

## Findings, by cause

| # | Finding | Evidence | Status |
|---|---|---|---|
| 1 | Heart touches the gear on most themes. Steam gives every round button a right margin except the last DOM child; the tidy layout moves the heart (last child) in front of the gear with `order`, so it keeps margin 0. Not theme-driven: Minimal Dark showed it too (heart 0 px from gear). | `sp.css` `.AppButtonsContainer>:last-child{margin-inline-end:0}`; live measure: gap 0 before, 10 px after | **Fixed** (`pageButtons.ts` `fixHeartGap`: measures info→heart and gives heart→gear the same) |
| 2 | About "i" missing on Space Theme: its "Always show game infos" option hides every `.MenuButton:has(.SVGIcon_Information)`, ours matches | `Steam/.../alwaysShowGameInfo.css:7` | **Fixed** (`display:flex !important` on `[data-gpe-info]`) **live?** |
| 3 | Fluenty / Space replace round-button icons with a font glyph and hide the svg | `fluenty/src/styles/library.css:1228-1241`, Space `fluent.css:631-682` | **Fixed** svg forced visible on our "i"; hover life also set on `::before` **live?** |
| 4 | Material removes the native link spacing; our inline `margin-inline-end:0` wins, chips touch | `Material-Theme/css/main/steam/library.css:479-482`, `linksRow.tsx` | **Fixed** (measures; adds a 12 px column gap when chips are closer than 10 px) **live?** |
| 5 | Fold-all button cloned the heart's classes (could carry `FavoriteButton` / `Favorited`) | `widgetCollapse.ts` | **Fixed** (clones a non-favourite button; strips the two classes; the `MenuActive` regex had been saved with backspace characters and never matched) |
| 6 | Millennium settings crushed on Aika / Space. Not a rule in either theme: our row is a flex row with a squeezed label next to fixed-width controls. Drawer 350 px default, Aika 420, Space modal 700. | `settings.tsx` `SettingRow`; Aika `sections/millennium.css:88`; Space `millenniumSettings.css:20` | **Open**: a wrap rule keyed on width would also change Minimal Dark (its drawer is 350 px). Needs a look at Aika live first |
| 7 | Aika hides Steam's address strip (`.ContentFrame .BrowserWrapper > .URLBar{display:none}`), so our history popup (hooked to `.URLBarText`) has nothing to click. Aika draws its own capsule (`.aika-url-text`) inside the store page. | Aika `sections/store.css:55-58`, `js/url-capsule.js`; ours `browserHistory.ts:105-133` | **Open**: needs a store-page hook (webkit entry was removed on purpose) or a "History" entry in the Manage menu / hotkey. Decision for the user |
| 8 | Zehn re-wraps and hides what it does not know: wraps every `.RightColumn` child lacking `SeekTarget`; hides `.RightColumn` / `.LeftColumn` per Zehn tab; collapses our links host (it carries `AppDetailsSection LinksSection Panel`) with `scaleY(0); max-height:0`; prepends its own buttons at `order:0`; forces `.MenuButton` size and hides their svg | Zehn `js/library.js:111-126`, `css/library.css:6512-6621`, `css/bootstrap.css:15731`, `:52844-52904` | **Open**, theme specific. Cheapest wins: give right-column hosts the class `SeekTarget`; drop `LinksSection` from our links host when Zehn is active; give Zehn's `.zehnButton` an `order`. Detect via a `[class*=zehn]` marker. Not done: Zehn is rated heavily broken and a proper fix needs live iteration |
| 9 | Fluenty: `.Body:not(.InnerContainer){margin-top:50px;border-top:1px solid}` probably hits our section bodies | `fluenty/src/styles/library.css:921-924` | **Open**, unconfirmed; fix would be `.gpe-host .Body{margin-top:0;border-top:0}` (not applied: could change Minimal Dark) |
| 10 | Space: play bar in banner + `GameStatsSection` forced visible, so our stat boxes also land in the sticky copy and wrap | Space `playbarInBanner.css`, `gamepage.css:211-236` | **Open** **live?** |
| 11 | Space: About missing on non-Steam games: the toggle was hidden (finding 2) and `.Glassy.AppGameInfoContainer` height override beats our 196 px host | Space `gamepage.css:424`, `libraryLinks.tsx:87` | Partly fixed by 2; panel height by content still open |
| 12 | Themes using `:nth-child` on the round buttons (flewently `libraryContainerObserver.js:11-43`) can mis-assign icons when we reorder with `order` | | **Open**, only matters for that fork |

## Aika: what is worth borrowing (user's "asset ripping" note)

- Store game page: `js/store-app.js` (patched onto `store.steampowered.com/app/*`) loads `store-hero.js`; the "Cinematic" mode builds a window-sized hero (poster, then muted trailers crossfading), puts the logo in place of the title, and moves facts / tags / Hub button into a strip. The description under the title is `<p class="aika-cine-desc">` filled from `.game_description_snippet` and styled in `sections/store-cinematic.css:176-202`.
- Settings rows: Aika puts the description under the label over the full row (`FieldDescription{order:1; flex:1 0 100%}`, `FieldLeftColumn{display:contents}`, `sections/millennium.css:130-150`). The same pattern would make our `SettingRow` read better in a narrow drawer.
- Menus use `menu-motion.js` + `menu.css:67-82`: menus stay folded until `html.aika-menu-open`.

## Space Theme: acrylic

Space uses `Window Styler (DWMX)` for Mica / Acrylic. Nothing in our plugin needs to change for that; windows we open (art studio, setup window) are plain library overlays and inherit whatever the theme does to the library window. A separate acrylic patch would be a Windows-level feature (DWM blur), not something a plugin can promise; the user reports it works "hit or miss".

## How to detect a theme at runtime (when a theme-specific rule is unavoidable)

Probe a CSS variable the theme sets on `:root`: Aika `--aika-bg-elevated`, Space `--st-color-1`; Zehn: `[class*=zehn]` classes on `html`.

## Live test 2026-10-31 (themes switched for real through `Core_ChangeActiveTheme`, Minimal Dark restored afterwards)

How: `Millennium.callServerMethod('core','Core_ChangeActiveTheme',{theme_name:<folder name>})` then reload the library window (editing config.json does nothing: Millennium keeps its settings in memory). Scripts: `Docs/tools/showcase` is unrelated; the theme scripts live in the session scratchpad only.

| Theme | Result | What was fixed |
|---|---|---|
| Aika | Works | the "i" ring was a grey disc (Aika fills every svg shape): the ring is `fill:none` now; the Millennium drawer was 420 px: it is widened to ~1000 px while our page is in it (as Minimal Dark does itself); store link history has a keyboard way (Ctrl+Shift+H) because Aika hides the address text |
| Space Theme | Works | the About "i" button was hidden by its "Always show game infos" option: forced visible, and the About panel opens from it; hover life for the glyph icons; heart / gear spacing measured (2 px added) |
| Fluenty | Works | Fluenty gives each round button its glyph by `:nth-child`, our buttons shifted the count (heart blank, star on our button, controller on the heart): ours go to the end of the row and the three glyphs are set by name (code points from the theme's own file); the fold button gets the same gap as the others |
| Material | Works | light round buttons made our fold icon white on light grey: it now takes the button's own ink; link chips get a 12 px gap |
| Zehn | Partly fixed (2026-10-31) | Steam game pages look right. Fixed: our play bar icons (Version, Size on Disk, Players) were white squares, because Zehn paints Steam's stat icons as a white plate with a mask picked by the SVG's class; ours now drop the plate and take the plate colour as their line colour (`checkMaskedIcons` in `playbarHost.ts`, only on themes that use mask icons). Still open: on a non-Steam page the first rows of the widget column (Achievements / Emulator) sit under Zehn's dark About panel (the section heads are hidden, only the bottoms show), and our Links chips are low-contrast grey. Zehn adds `zehnReveal` / `zehnDisplayed` classes with its own script; it needs a pass with real mouse input on its tabs. The heart gap measure ignores layouts like that (it had written a 336 px gap there) |

Open: Zehn; Space play bar crowding (version text overflows its box); Aika / Space `Millennium` drawer is now wide but not re-themed.
