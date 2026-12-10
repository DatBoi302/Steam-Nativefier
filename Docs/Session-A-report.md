# Session A report: data and reliability (2026-12-10)

Type-check (`tsc --noEmit -p .`) and `lua_check.py` are clean. A Bun smoke test with a fake backend confirmed lane order, the error
budget and safe mode. **Nothing has run inside Steam: no build was deployed.**

## 1. Data folder

**Finding: no migration needed.** `millennium/plugins/dev.hudock.gamepageenhancer/` is data only (no `plugin.json`); the plugin is the
`.star` file beside it. In Millennium's source:

- Update (`plugin_installer::update_star_plugin`): downloads to a temp file and renames it over the `.star`.
- Uninstall (`uninstall_plugin`): removes `plugin_base_dir`, which for a star plugin is the `.star` file itself
  (`star_parser.cc`: `plugin.plugin_base_dir = star_path`). The data folder is left behind.
- For a **loose-folder** plugin, `plugin_base_dir` is the folder, so uninstall deletes everything in it (update copies over it, so data
  survives updates). If we ever ship that way, user data must move to `millennium/config/<id>/` first.

Read from Millennium's `main` branch on GitHub; the log strings match the installed `millennium.dll`. Not tested by actually uninstalling.

Change: new `backend/paths.lua` (`paths.DATA`, `paths.TOOLS`, `paths.data(n)`, `paths.tool(n)`); every Lua file now gets the folder from
it. Resolved paths are the same strings as before.

## 2. Backend call queue (`frontend/rpcQueue.ts`)

Imported first in `index.tsx`; it replaces each member of the build's `backend` object, so no caller changed.

- Lanes view > normal > background, by method name (table at the top of the file).
- Deliberately not one-at-a-time: view/normal may have 2 calls out, so a long download or unpack cannot hold the page's calls.
  Background goes only when nothing is out; a call older than 8 s stops counting; a background call waiting 60 s is promoted.
- No per-call lane override. `get_achievements` is therefore `normal`, not `view`: the open page uses it, but so does the notifier's
  icon prefetch.

## 3. Safety (`frontend/safety.ts`, `safetyNotice.tsx`)

- `index.tsx`: every feature starts through `run(name, start)`; a throwing start no longer stops the ones after it.
- `pageWatcher.ts`: handlers registered during a start are tied to that feature; 5 errors and they are skipped for the session.
  Limits: errors inside a feature's own timers/observers are not counted, and its already-running observers are not torn down.
  Handlers registered at import time (the `playbar*` side-effect imports) are not tied to a feature.
- Boot sentinel (`localStorage gpe-boot-pending`): cleared 20 s after start or on a clean unload. If found at start: safe mode for that
  boot (achievement memory, art backup, free games, store tags not started) and a notice in our settings window and Millennium page.
  It lasts until one start survives 20 s: if the safe start hangs too, the next one is safe again.
  Closing Steam within 20 s without an unload event would cause one false safe boot.
- Render errors: `console.error` tap for React's boundary reports, plus a check 4 s after a game page opens for Steam's error box
  (English text only). Both go to the plugin log as `safety: render error: ...`.

## How to check live (after a build; CDP, SharedJSContext)

1. `__gpeRpc.stats()`: `wrapped` is the number of backend methods (over 100), **not 0**. This is the main unverified assumption (the `backend` object is writable;
   if not, calls go direct and nothing breaks). Open a few game pages: `totals.view.calls` rises, `queued` returns to 0.
2. `await __gpeAchMemory.run()` while clicking between game pages: pages stay responsive; `slowestWaits` shows background waiting, not view.
3. `__gpeSafety.status()`: `safeMode:false`, `bootSettled:true` after 20 s, no feature with errors.
4. Safe mode: `window.addEventListener('beforeunload', () => localStorage.setItem('gpe-boot-pending','1')); location.reload()`
   (runs after our handler, so the mark survives). Expect `safeMode:true` and the notice in settings; one more reload clears it.
5. `__gpeSafety.disable('freeGames')`, restart UI, `status().features.freeGames.skipped === true`; then `.enable('freeGames')`.
6. Backend: open a matched game (overrides, achievements, art cache load from the same folder as before).

## Merge notes

`index.tsx` start lines changed from `startX();` to `run('x', startX);`: wrap any start lines B/C add the same way.
Small additions in `pageWatcher.ts`, `settingsWindow.tsx`, `settingsStub.tsx`, `rpc_functions.lua`.
New backend methods default to the `normal` lane.
