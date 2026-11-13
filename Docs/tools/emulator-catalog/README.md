# Emulator settings catalog (how `frontend/emulatorCatalog.ts` was made)

The editor in the Emulator widget lists every setting an emulator install *could* have next to the ones its files hold. The list of known settings
comes from surveying the real emulator files of the user's library (2026-10-15: 150 installs, 6 families).

Regenerate when the library gains new emulator packs:

1. Make sure Steam runs with CDP (see the `millennium-plugin-dev` skill) and the plugin is built.
2. `python ~/.claude/skills/millennium-plugin-dev/scripts/cdp.py < catalog.js` (prints the JSON length; the JSON stays in `window.__cat`).
3. cdp.py prints at most ~8000 characters per call: read the string in slices (`window.__cat.slice(0, 7000)`, `slice(7000, 14000)`, ...) and concatenate them into `catalog.json`
   (each call returns a JSON string literal: `json.loads` it before joining).
4. `python gen_catalog.py catalog.json ../../../plugins/game-page-enhancer/frontend/emulatorCatalog.ts`, review the diff, build, type-check.

Nothing here touches the game folders (it only reads settings files through the plugin's own `readFile`).

## Warning (2026-11-12)
`frontend/emulatorCatalog.ts` is no longer pure generator output: its gbe part was synced by hand to the gbe_fork source (`Docs/emulator_ref_notes/gbe-fork-authoritative.md`): added keys (hardware type, hotkeys, controller, show_button_*, ...), removed dead ones (`build_id`, `lazy_load_achievements_icons`, the misplaced `disable_leaderboards_create_unknown`) and `def` = the emulator's own default. Regenerating from a survey of installs would drop all of that. If you rerun `gen_catalog.py`, diff the result and merge by hand, or teach the script an overrides file first.
