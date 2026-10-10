# Achievements — where we are and what's next

## Built (v0.2.x)
- **Read**: unlocked achievements from emulator saves (Goldberg / GSE, CODEX, RUNE, OnlineFix, EMPRESS, SKIDROW, RLD!, Achievement Watcher folders, custom path) + Steam's public schema (names, icons, rarity, progress).
- **Show**: native-looking section on the game page, the "View My Achievements" page (Mine / Global / friend comparison), hover cards.
- **Notify (new)**: `achievementNotify.tsx` — Steam-style "Achievement Unlocked" toast (Steam's own toast window/position/sound/skin) while a matched non-Steam game runs.
  - How: `SteamClient.GameSessions.RegisterForAppLifetimeNotifications` says when a game starts/stops. While one of OUR matched games runs, the backend re-reads only its save file every 2.5 s (`get_achievement_digest`, one tiny parse) and diffs against the unlocked set at launch. A new id → fetch names/icon/rarity → `__TOASTER_INSTANCE.toast({title, body, subtext, logo: <img/>, playSound})` (Millennium's toaster pushes through Steam's NotificationStore).
  - Latency: ≤ 2.5 s after the emulator writes the file (poll interval). If no save exists yet (first unlock creates it) the full search repeats every 20 s, so the very first unlock of a game can take up to 20 s.
  - Cost: nothing runs while no matched non-Steam game is open. Debug: `__gpeAchWatch(shortcutAppid)` starts watching without launching; settings → General has Test / on-off / sound.
  - Verified: toast shows with the achievement icon at Steam's toast position; a simulated unlock (temp save file set as the game's custom path) fired it within seconds.

## Ideas / options for the next focused session
1. **Custom sound.** `toast({ sound })` takes Steam's built-in sound ids only. A custom file: the backend reads the chosen file and returns it base64 → frontend `new Audio('data:audio/…')` (or blob URL). Keep files small (< 1 MB); settings: sound file picker (path input), volume, per-rarity sound (rare = different).
2. **Faster / earlier detection.** Options: shorten the poll while the game window is focused; a Lua-side `io.open` + `seek('end')` size probe first (skip parsing when unchanged); keep the digest RPC but make the frontend loop adaptive (1 s for 20 s after an unlock — multi-unlock bursts).
3. **Rarity styling.** Gold border / glow on the toast for rare (< 10 %) like the page; "N of M" counter in the subtext.
4. **Notification when the game is launched outside Steam.** Lifetime events only exist for games Steam launched. Fallback: a slow (30–60 s) probe of the last-played games' remembered saves, or process detection by exe name (backend has no process API yet).
5. **Injecting achievement support into games that don't have any.** Two public projects exist, both **LGPL-3.0** (checked via the GitHub API 2026-10-10):
   - *gbe_fork* (Goldberg Steam emulator fork): replaces `steam_api(64).dll`, writes `achievements.json` saves — the format we already read.
   - *Achievement Watcher* (xan105): parses those saves and shows notifications / overlay; it does not bundle an emulator.
   For a **public release**: LGPL allows redistribution with licence text + source offer, but the cleaner design is a *separate optional module* the user installs on purpose (the plugin downloads the upstream release on request, never ships it, and never touches a game folder without a confirmation + backup of the original dll). It is only appropriate for DRM-free / legitimately owned copies; the plugin must never be marketed for cracked games. Needs: per-game "Enable achievements" action, dll backup/restore, steam_appid.txt, schema generation (`achievements.json` template from the public schema we already fetch), and a clear "undo".
6. **Own-build only module.** If the public build must stay free of third-party code, keep (5) in a private branch behind a build flag.

## Round 8 additions
- **Custom sound: built.** Settings -> General -> Custom Sound (file path, Play, volume). The plugin never ships a sound; the user supplies it (for example the classic Xbox 360 chime they own) because those recordings are copyrighted.
- **Where the emulator / injection write-up lives:** items 5 and 6 above. Summary: gbe_fork and Achievement Watcher are LGPL-3.0; for a public build keep it a separate optional download, never bundled, with dll backup/restore and a confirmation.
