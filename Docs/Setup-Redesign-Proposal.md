# Setup window / EMU profile: proposal for discussion (2026-11-05)

Nothing here is built. It answers the ToDo section "Setup Window & EMU Profile Window", for you to accept or change.

## 1. Setup window (User Config Panel)
1. **Three preset cards** at the top (how much the plugin does by itself), as now.
2. **"Fine-tune" fold-out** under the cards: the individual switches the presets set (snapshots, heal by itself, apply profile automatically, automatic backups, free games...). Picking a card sets them all; changing one switch afterwards marks the card "Custom" (no card highlighted, a small "Custom" tag).
3. **Folders: two paths, not four.**
   - **Backups folder** (one path). Inside it the plugin keeps `Artworks/`, `Settings/`, `Emulator snapshots/` (folders where many files are kept, a single `.json` where there is one file). The separate "set a path for both" row goes away.
   - **Emulator data folder** (optional, default = gbe_fork's own `%AppData%\GSE Saves`, which already keeps one folder per AppID). Only shown under an "Advanced" fold, because most people never change it.
   - Browse + "move my old data?" as now, for each of the two.
4. The Browse button problem (first click does nothing): to be reproduced with the real dialog before fixing; `backupFolder.tsx` currently retries only if the dialog rejects within 400 ms.

## 2. Our own roomier EMU profile window
A page like the User Config Panel, opened from Settings > Emulators ("Edit profile...") and from the Emulator widget:
- Left: the profile fields in groups (You: name, Steam ID, avatar; Game: language, overlay, offline, popups; Saves: save folder name), each with its "Always replace" switch on the same line.
- Right: a live preview card ("what a game will get") and the list of games it differs from, with the same Fix / Fix all buttons as the tab.
- Bottom: Apply to all / Revert (Undo) and "Achievement check" (the new card) as a tab of the same window.
The Settings side panel keeps a short version (name, avatar, language) plus "Open the full profile window".

## 3. Achievements, "proactive" handling
Done so far: unlocks saved under the shortcut id are now read (this was the main miss). Proposal for the rest:
- The Achievement check card (Settings > Emulators) already lists games that cannot save unlocks, with one-click fixes.
- Proactive part: when a non-Steam game is first launched and its emulator is not ready (Steam's DLL in place, no list), the existing launch-time notice offers "Set up before you play" (one click, backed up). Needs your OK because it touches game files at launch time.
- RUNE / CODEX games whose game keeps its own save (SPRAWL zero writes `Silas\Saved\SaveGames\Achievements.sav`, and RUNE's `achievements.ini` has stayed `Count=0` since 09-16): the emulator never receives the unlock call, so there is nothing for the plugin to read. Needs a play-test with the game's `steam_appid.txt` / exe patch checked (the game rewrites `steam_appid.txt` with 1866006 at each start while the emulator says 3748520).

## 4. The "no DRM Steam game" question
Technically yes: a DRM-free Steam game needs no emulator to RUN, but for achievements we would be replacing Steam's real API with gbe, so progress would no longer count on your Steam account. Detecting "has achievements" is easy (Steam's public list). I do not recommend injecting gbe into games you own on Steam; the plugin already shows their real Steam achievements natively. If the case is a game you do NOT own (copied), it is the same flow as today's non-Steam games.
