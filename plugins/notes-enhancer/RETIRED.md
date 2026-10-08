# Retired 2026-09-24 -- merged into `game-page-enhancer`

This plugin's features (Custom Link Buttons + the Notes hyperlink fix) were
merged into `plugins/game-page-enhancer` on 2026-09-24, per direct user
request to have one plugin install instead of two. See the root
[README.md](../../README.md) and `Docs/Millennium-Plugin-Dev-Notes.md` for
details.

This source is kept here for reference only -- **do not run `bun run build`
in this folder**, it would re-deploy a duplicate `dev.hudock.notesenhancer.
star` alongside the merged plugin and cause double-injected panels / a
doubled chunk-patch. If you're looking at this folder to understand how a
feature originally worked, the current, maintained version is in
`plugins/game-page-enhancer/frontend/linkButtons.tsx` and
`frontend/notePreview.tsx`.

The already-installed `dev.hudock.notesenhancer.star` and its data folder
(`millennium/plugins/dev.hudock.notesenhancer/`) were intentionally left
untouched on the user's machine -- disable/uninstall it via Millennium's own
plugin list once the merged plugin is confirmed working.
