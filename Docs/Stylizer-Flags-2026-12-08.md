# Stylizer engine 3.0.0: every option, and the preview cards it needs (2026-12-08)

Source: `vhs_sidecar.exe --options` of the installed 3.0.0 engine, and the cards the plugin ships today (`vhs/cards/index.json`, built by `Docs/tools/vhs-package/make_cards.py` for engine 2.0.3).

**Every card has to be re-rendered.** Engine 3.0.0 changed how seeds roll (2026-11-24 "named dice"), so the same seed now makes a different cover; the current cards no longer match what 3.0.0 makes.

**What you choose:** a game for each row in the "Game now" column. Change any you like. A good card game has a clear logo, a hero picture and strong colours; some rows need a particular kind of game (see "Needs").

## 1. The Look tab (big cards)

| Card set | What changes between cards | Game now | Needs |
|---|---|---|---|
| Wear (Pristine / Average / Poor / All) | condition | The Invincible (Poster cover) | any game; dark art shows wear best |
| Busy (Clean / Balanced / Loaded / All) | stickers and print | Palia (Poster cover) | any game |
| Style: one card per cover type (34) | the cover type | S.T.A.L.K.E.R. 2 | one game for all 34, so only the style differs. **Pixel Art has no card yet** |
| Style group stacks (6 groups) | built from the family cards above | (same) | nothing extra |

## 2. The Tune tab (small option cards), by group

Legend: NEW = added in engine 3 and has no card yet. "Game now" is the game the current card shows.

| Group | Option (label in Tune) | Values | Shown on (cover type) | Game now | Needs |
|---|---|---|---|---|---|
| Wear | Wear style | mint, **nearmint (NEW, no card)**, rental, sunned, basement, sealed | Noir | HELLDIVERS 2 | any |
| Wear | Wear amount | slider 0.3 to 2.5 | all | no card (slider) | none |
| Wear | Allow torn edges | on / off | Poster | HELLDIVERS 2 | any |
| Wear (advanced) | Damage kinds (NEW) | fray, edgewear, creases, scratches, residue, ring, tide, strip, sharpie | all | no card | could get 9 small zoomed cards; your call |
| Wear (advanced) | Art director picks damage (NEW) | on / off | all | no card | on/off, probably no card |
| Print | Stickers / marks | rental, burst, new, rating, emblem, score, tape | Noir | HELLDIVERS 2 | a game with a critic score and rating |
| Print | Sticker count | 0 to 5 | all | no card (number row) | none |
| Print | Busy-ness | slider 0 to 1 | all | no card (slider) | none |
| Print | Made-up marks (NEW) | on / off | all | no card | price tags, seals, rental sticker: one on/off pair would help |
| Layout | Tape cutout | none, face, spine | Collector | HELLDIVERS 2 | any |
| Layout | Mirror layout | on / off | Ribbon, Bars, Grid 80, Sunset | HELLDIVERS 2 | any |
| Layout | Artwork presence | frame, full | Grid 80, Ribbon, Sunset | HELLDIVERS 2 | any |
| Layout | Poster artwork | tape, bleed | Poster | HELLDIVERS 2 | any |
| Layout | Rounded picture window | on / off | Rental | HELLDIVERS 2 | any |
| Layout | Sleeve motif | numeral, fan, ring | Sleeve | HELLDIVERS 2 | any |
| Layout | Border colour | black, cream | 7 types | HELLDIVERS 2 | any |
| Layout | Picture frame | gold, double, rounded, ornate, none | Collector | HELLDIVERS 2 | any |
| Layout | Picture across the spine | overlay, extend | Wrap | HELLDIVERS 2 | wide art |
| Layout | Title strip | none, dark, tint, paper | Overprint | HELLDIVERS 2 | any |
| Layout | Pixel size (NEW) | fine, small, medium, large, huge | Pixel Art | no card | detailed art (shows the pixel steps) |
| Layout | Pixel palette (NEW) | art, pico8, c64, gameboy | Pixel Art | no card | colourful art |
| Artwork | Screen strength (NEW) | faint, light, standard, heavy | Grindhouse | no card | dark, gritty art |
| Artwork | Artwork grade | natural, film, dusk, matte, vivid | Collector | Palia | a hero picture with strong colours |
| Artwork | Printed-art look | none, gradmap, posterize, riso, pop, stencil, engrave, comic | Overprint | HELLDIVERS 2 | art with a clear subject |
| Artwork | Artwork source | capsule, hero | Collector | HELLDIVERS 2 | a game whose hero differs from its capsule |
| Spine | Spine colour | black, art, glass | Collector | HELLDIVERS 2 | any |
| Spine | Spine colour from the artwork | deep, soft, sky | Collector | Palia | strong colours |
| Spine | Thumbnail on spine | on / off | Collector | HELLDIVERS 2 | any |
| Spine | Spine emblem | auto, icon, subject, monogram | 5 types | HELLDIVERS 2 | a game with an icon and a clear character |
| Spine | Spine design | classic, mono, tint, bone, stripe | Poster | HELLDIVERS 2 | any |
| Spine | Spine colours | match, contrast | Frost Label | HELLDIVERS 2 | any |
| Title | Title (logo or text) | on / off | Overprint | HELLDIVERS 2 | a game with a logo |
| Title | Logo colours | auto, orig, mono, accent, duo | Collector | HELLDIVERS 2 (blue logo) | a COLOURED logo |
| Title | Print around the logo | plain, tagline, studio, plate | Collector | HELLDIVERS 2 | hero art + a short tagline + studio |
| Colour | Background | cream, black, charcoal, paper | Sleeve | HELLDIVERS 2 | any |
| Colour | Stripe colours | rainbow, muted, sunset, cool, art | Sleeve and others | HELLDIVERS 2 | any |
| Colour | Accent colour | 6 swatches | 6 types | HELLDIVERS 2 | any |
| Advanced | Inverted bars / Serif title / Graph-paper grid / Two-colour wordmark | on / off each | Bars / Wrap / Ribbon / Budget | no cards | probably none (on/off) |
| Data | Use store data | title, subtitle, developer, publisher, year, tags, rating, score, badge, tagline, runtime | all | no card | none |

## 3. Wear, Stickers and Glyphs: slider or not?

- **Wear** is two controls: *Wear style* (the chips: Mint, Nearmint, Rental, Sun-faded, Basement, Sealed) and *Wear amount*, a **slider from 0.3 to 2.5** (on Sealed / Mint it only sets the film sheen, never damage).
- **Busy-ness** ("Glyphs" in the old wording; the engine's Clean card still says "one label or glyph at most") is now a **slider from 0 to 1**. The Busy cards on the Look tab each set a range on that slider (Clean 0 to 0.2, Balanced 0.35 to 0.55, Loaded 0.85 to 1).
- **Stickers** is split off into its own controls: which stickers (chips), *Sticker count* (0 to 5, shown as a row of numbers), and the new *Made-up marks* on/off.
- The plugin already shows both sliders this way (Tune > Wear and Tune > Print). Nothing changed on screen; tell me if you want them presented differently.
