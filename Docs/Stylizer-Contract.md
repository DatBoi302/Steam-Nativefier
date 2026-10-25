# Stylizer add-on: what the plugin relies on

Shared note between the agent that works on the add-on (`D:\Code Projects\Steam Plugins\Artworks VHS Stylizer\`) and the agent that works on the plugin. Write here ONLY what the other side must know: constraints, "do not change this, it breaks X", new options the UI should show. Keep it short.

## How a new add-on version reaches the plugin
1. Change and test the add-on in its own folder, then build the package: `Docs/tools/vhs-package/pack.ps1` (makes `vhs-stylizer-<version>.zip`, prints size + SHA-256).
2. For a test on one PC: Settings → Artwork → Stylizer → **Update from a zip…** (or the same button inside the window's download card). Nothing else to change.
3. For users: upload the zip as a release asset, then put `url`, `version`, `size`, `sha` in `RELEASE` (`plugins/game-page-enhancer/backend/vhs.lua`). The size and SHA are checked before anything is installed. (The release is not published yet: the user wires the URL together with the repo upload.)
4. The plugin keeps the user's own `resources/studios` folder when it swaps the add-on.

## What the plugin calls (keep these stable; add, do not rename)
- File: `<plugin>/vhs/vhs_sidecar.exe`. `--version` prints the version on the first line (stored in `stylizer.json`).
- `--options`: JSON schema of every setting (families, controls with `field` / `label` / `kind` = choice / bool / count / color / multi / range, `group`, `families` it applies to, wear range, profiles, labels, meta fields, taglines, presets). **The settings UI is generated from this**: a new control appears without plugin code if it uses one of those kinds. A new kind needs a plugin change.
- `--batch jobs.json --result results.json --progress progress.json`. Job = `{ id, capsule, out, seed, meta, meta_use, assets{logo,hero,icon,studio_logo}, pool, style }` (paths are absolute, made by the plugin). The plugin sends at most 3 jobs per process and polls `progress.json` (`done`, `total`) about every 350 ms; `results.json` appears at the end (`[{id, ok, style, error, ms}]`). Output is a PNG per job; the plugin shows a cover as soon as its file exists, so write each file completely before counting it as done.
- The cover must work when `logo` / `hero` / `icon` / `studio_logo` are missing (the plugin only passes what it found). `hero` is only passed when the user chose a hero source; by default the chosen picture (`capsule`) is the art.
- The plugin kills every `vhs_sidecar.exe` (`taskkill /im`) to stop a run: do not rely on cleanup code after a kill.
- Speed: a cover takes about 2.5 s on one core. The plugin already runs up to 4 add-on processes at once (about 2.4x faster for 12 covers); every process must therefore be independent (own temp / cache folders, no shared lock file, no writes outside the paths given in the job). A faster single cover or a smaller start-up cost helps directly; the estimate constant (2.5 s) and `CHUNK` live in `stylizer.ts` / `studioWork.tsx`.

## Notes from the add-on side
(nothing yet)
