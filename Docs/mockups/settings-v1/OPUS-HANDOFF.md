# Handoff for the UI pass (Opus)

**Task:** a design and organisation pass on `Docs/mockups/settings-v1/v2.html`, a self-contained prototype of the plugin's own settings window (replaces the Millennium settings page; the Millennium page becomes a stub). Prototype only: nothing is wired, nothing is built into the plugin yet. Do NOT touch `plugins/`, the Stylizer, or the Setup / User Config window (parked on purpose).

**Read first:** `Docs/Settings-Overhaul.md` (decisions + "v2 prototype" section), then v2.html. v1.html (before the owner's review) and index.html (today's UI) are kept for comparison; do not edit them. Work on a copy: `v3.html`.

## Owner's rules (do not re-litigate)
- Keyboard + normal desktop Steam only (no Big Picture / controller).
- Own window, not Millennium's. Accent = the theme's colour via `--gpe-accent` (never hard-code orange; orange is only the last fallback).
- Fight information overload: one label + one control per row, help text lives in the info dot, no paragraphs.
- Steam / Non-Steam / All stays one jelly control (row, card header, beside a value). Non-Steam Play bar differs on purpose.
- Visual direction: pretty, tight, fluid, but **soft radii** (not bubbly, not sharp): tokens are 4 / 6 / 8 / 10 px; the switch stays a pill. Concentric nesting.
- Motion: cheap CSS only (transform/opacity), shared durations `--t1..3`. Animations are polish, not the point.
- Rules already enforced in v2 (keep unless you can show a better one): ONE navigation level (sidebar only); cards never fold, only "Advanced" folds; status card first on a page; every button labelled "…" asks first through one confirm dialog (`CONFIRM` table); bulk actions sit in their own dashed row.
- Writing: plain words, no jargon, no mention of other plugins. The tip text is a draft: run `humanizer` + `unslop` over every `tip:` / label string (owner asked for this); the 5 raw-key labels of the non-gbe emulators (CreamAPI, SKIDROW...) in `EPG` also need real wording.

## Known open items
1. Emulator profile: three columns work at >=1080 px; below that the right card hides. Check the whole window feels balanced; consider whether the nav column + 118 settings need grouping beyond what exists.
2. Non-Steam Play bar item list is a placeholder; Millennium stub numbers are placeholders.
3. API keys: SteamGridDB -> Artwork, Steam Web API -> Emulators (only feeds the stats list). Owner may overrule.
4. Not checked: keyboard flow end to end, other themes' accent (swatches in the top bar simulate it), anything inside real Steam.

## How to check your work
Open the file in a browser at 900 / 1280 / 1500 px wide. No console errors. No row may overflow or clip its label (the checker used so far: compare each `.gs-ctl > *` right edge with its `.gs-row`, and `.t` scrollWidth vs clientWidth). Test search (`/`), `Esc`, the Steam / Non-Steam / All control, the confirm dialog, the profile window. Report what you changed and what still needs the owner's eyes.
