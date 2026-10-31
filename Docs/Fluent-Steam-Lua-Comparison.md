# Fluent-Steam-Lua vs Steam Nativefier

Researched 2026-10-31 from https://github.com/huanyuejue/Fluent-Steam-Lua (read-only: README, LICENSE, THIRD-PARTY-NOTICES, `Services/` and `CrackTool/` directory listings, release notes for 1.5.3 to 1.5.4.1, and two service files via a summarising fetch). Not read: Views/Themes/XAML, the Chinese project page, the OpenSteamTool fork, most service source. Nothing was cloned or run.

## What it is

Not a Millennium plugin and not a theme. It is a **standalone WPF/.NET 8 desktop app** (Chinese-first, English added in 1.5.3) that manages a Steam "Lua unlock" setup built on the OpenSteamTool kernel (a DLL injected into Steam). Its core job is adding games to a Steam library from Lua manifest files, including games the account does not own. It runs outside Steam and has no per-game-page UI inside the Steam client. The overlap with us is incidental: library covers and names, achievements, SteamStub plus Goldberg handling, Steam restart and account helpers.

## License

Root LICENSE is **zlib**. Ideas are free to use. Code may be reused if altered copies are marked and the notice is kept. In practice reuse is near zero, since it is C#/WPF and we are TypeScript/Lua. It vendors MIT/zlib code (Steam-auto-crack/Steamless, SteamAchievementManager API bindings, SharpCompress) and an embedded CloudRedirect DLL, and lists them in `THIRD-PARTY-NOTICES.md`. No credit is needed for ideas. A short "inspired by" line in our docs would be courteous.

## Scope note

Much of the repo's core is tooling to get games the user has not bought (Lua/manifest unlocking, Denuvo appticket/eticket extraction, OnlineFix and 480 patches, cloud-save redirect for unlocked games, broadcasting fake play status). The table marks these "No, out of scope" and the ranked list leaves them out. They are also the parts that depend on their injected kernel, which we do not have.

## Feature table

| Feature | Theirs | Ours | Worth adopting? |
|---|---|---|---|
| Runs inside Steam, native-looking game pages | No (external app) | Yes, the whole point | n/a |
| Library grid with covers, 3 layouts | Yes (for Lua-added games) | Native library plus our list dimming and icons | No |
| Localised (Chinese) game names | Yes | Rename any game (manual) | Maybe: show Steam's localised name for matched games |
| Lua add / enable / disable / DLC fill / manifest pinning | Yes | No | No, out of scope |
| Denuvo tickets, OnlineFix/480 patch download | Yes | No | No, out of scope |
| SteamStub strip plus Goldberg deploy, restore | Yes (vendored Steamless) | Emulator module: detect, profile, backups, Undo, Steamless offered, checksum-pinned | Ours is broader and safer |
| Achievements: view, toasts, sounds, compare | Not mentioned | Yes, extensive | Ours only |
| Achievements: unlock / re-lock on owned games (SAM) | Yes | Read-only | Optional, L |
| Cloud-save redirect to local dir, WebDAV | Yes (CloudRedirect DLL) | Save-location menu, backups of settings and artwork | Save backup for non-Steam games: yes |
| Steam account quick-switch | Yes | No | Yes |
| Trainer search, bind to game process, auto-launch | Yes (FLiNG) | No | Maybe |
| Quick start/restart Steam | Yes | Yes (Steam menu entries) | Done |
| Theme: system/dark/light, acrylic/mica | Yes (own UI) | Inherits the Millennium theme | n/a |
| UI languages (zh/en) live switch | Yes | None stated in README | Maybe |
| Auto update check, mirror fallback | Yes | Version check of gbe_fork only (read-only) | Maybe |
| In-app feedback channel | Yes | No | Low |
| Art studio, SteamGridDB, logo editor, VHS stylizer | No | Yes | Ours only |
| Play time, play bar, version, links box, news, widgets, free games, setup window | No | Yes | Ours only |

## Ranked ideas

1. **Steam account quick-switch** in Settings > Steam (list saved logins, set the most-recent one, restart Steam). Effort **M**. Needs `loginusers.vdf` and a restart helper we mostly have.
2. **Save-game backup and restore for non-Steam games** using the save roots we already find (PCGamingWiki, emulator saves), with a local folder or WebDAV target. Their WebDAV addition is the transferable part. **M**.
3. **"Disable emulator without deleting"**: their disable moves `{appId}.lua` to a `Disable` subfolder (and scans both). The same pattern as a toggle on our emulator profile, with Undo. **S**.
4. **Localised names** for matched non-Steam games from the store, as an option next to rename. **S**.
5. **Update checker with mirror fallback** for our optional downloads (Stylizer zip, Steamless), direct then mirror, SHA-256 still pinned. **S**.
6. **Trainer binding**: attach a trainer exe to a game and launch it with the game, from Launch Options. Single-player use only. **M**.
7. **UI language switch** (strings table, live apply). Wide change in every file. **L**.
8. **Achievement unlock/lock for owned Steam games**: SAM-style, needs a native steamclient worker. Probably not worth it from a Lua/JS plugin. **L**.

## Technically smarter than us

- **Separate worker process for Steam API calls**: `SteamAppId` has to be set before `steamclient` loads, so each stats session runs in a subprocess. This is a clean way to avoid cross-game contamination. (Read from `SteamAchievementService.cs` via summary.)
- **Debounced file watcher** (500 ms, cancelling the pending wait on each new event) to refresh caches. Worth checking whether our emulator and save scans do the same.
- **Build-time pinned native binary**: the CloudRedirect DLL is fetched at build, SHA-256 verified, with a version pin property. It matches how we pin Steamless.
- **Third-party notices file** listing every vendored component with license and purpose. We have none; add one if we ever vendor code.

Uncertain: how they locate the Steam lua folder and store tokens (`SecureTokenStorage.cs`, `SteamCredentialStore.cs` unread), and the quality of their UI.
