# Working with Millennium: what this project needs to know

The full, tested playbook lives in the `millennium-plugin-dev` skill (`~/.claude/skills/millennium-plugin-dev`, synced to `~/.agents/skills`): workflow, CDP scripts, `references/gotchas.md` (platform facts by topic), `recipes.md`, `native-ui.md`, `live-verify.md`. Read it before touching the Steam UI. This file only records what is specific to this repo.

## Architecture in one screen
- `index.tsx` boots feature modules after the caches (`matchStore`, `presetStore`) load; `pageWatcher.ts` is the one router watcher (`onNavigate`, `onAppPage`, `onLocation`; `refreshCurrentPage()` replays the open page and flags it `refresh` so scroll and open panels stay).
- `dom.ts` is the only place that touches Steam's DOM structure and owns ALL injected CSS (`.gpe-*`); feature files are one concern each (see the README module map). Backend: one Lua module per data source, RPCs only in `rpc_functions.lua`.
- Settings: `prefs.ts` (localStorage `gpe-*`), the Millennium settings page `settings.tsx` (7 tabs + search), per-game Page Settings `linksSection.tsx`. Never rename an existing pref key (users' configuration would reset); add new keys whose default equals the old behaviour.
- Scope switches: `inScope(feature, isShortcut, appid)` = a game's own On/Off, else Steam / Non-Steam / Both.

## Rules this project learned the hard way
- Lua: `require` + `pcall` every module and disk/network call; no `utf8`, no bit operators; RPCs return one `json.encode` object. Verify new Lua by build + an RPC call, `lua_check.py` only parses.
- Never write to a user's game files without a backup, an allow-list and an Undo; test on copies.
- Our React roots need Steam's contexts for native components (`contextBridge.tsx`).
- Other plugins re-render the play bar: re-add your nodes synchronously in a MutationObserver callback.
- Reset Preferences must keep user data (icons, renames, per-game memory, emulator profile).
