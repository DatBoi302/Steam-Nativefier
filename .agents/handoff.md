# Handoff (pointer file)

This project keeps its live state in `Docs/`, not here. Read in this order:

1. `Docs/Handoff.md`: state, facts, agreements, tools (the full project handoff).
2. `Docs/Pass-2026-11-25.md`: the latest passes (ToDo sweep, unbuilt cards, 2026-11-26 polish): what is done, verified, and open.
3. `Docs/Pass-2026-12-04.md`: the current working list (settings, Stylizer, walk, ToDo, repo); section G = the 2026-12-08 owner round (done: Steam's own achievements page/section/play bar stat/compare for non-Steam games, background launch fix; owner to verify F12 + the look). Self-healing playbook + inventory: `Docs/Self-Healing-Native-UI.md` (next candidate: our sections inside Steam's own section component).
4. `Docs/ToDo.md`: the owner's list (✅ = done, 🔶 = needs the owner). The owner edits it; never commit it.
5. `.agents/notes.md`: gotchas + the debug-hook rule (`__gpe*` globals).
6. The `millennium-plugin-dev` skill for the CDP toolkit and gotchas.

## Goal
Steam Nativefier (`dev.hudock.gamepageenhancer`), a Millennium plugin. State (2026-11-26, committed): settings/Setup/Overview polish, Not-on-Steam card, EMU card + empty-emulator card restyle, theme sweep of the 5 newest themes (all mount; Steam-Enhanced hides some widgets behind its own tabs), even play-bar button gaps after Steam's `InfoIcon` rename. Open: Stylizer full install test from the public release, catno/runtime question for the Stylizer agent, rest of Steam-Enhanced, Aika/Space re-check, right column darker/acrylic (mock-up first), post-game achievement sound (needs a repro from the owner), Stylizer items (parked).

## Working
- Steam Dev starts with `SteamDev.lnk` in the repo root (allowed). CDP on 127.0.0.1:8080.
- Build: `bun run build` in `plugins/game-page-enhancer`; type-check `node_modules/.bin/tsc --noEmit -p .`.
- After a build, page features re-run only on the next route change.

## Never
- Commit without being asked; `git add -A Docs` (the owner's files must stay out).
- Hand-edit `settingsWindowCss.ts` or `studioV2Css.ts` (generated).
