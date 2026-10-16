# Millennium Plugin Development — Confirmed Facts & Gotchas

> **Status (2026-10-11): historical record.** Sections are from rounds 1-17 and some were superseded later (for example
> "Theming: STILL UNRESOLVED" was resolved in round 5 by reproducing native markup + CSS-module class lookup; the early
> "open in Steam" attempts ended with `MainWindowBrowserManager.ShowURL`). The distilled, current playbook is the
> `millennium-plugin-dev` skill (`references/gotchas.md`, `native-ui.md`, `recipes.md`). Where this file and the skill
> disagree, the skill and the newest "Round N findings" sections win. Start with `Docs/Handoff.md`.

Everything in this file was confirmed live against a real Millennium install
(v3.4.1, checked 2026-09-18) via Millennium's own `[frontend]`/`[backend]` log
panel and/or by grepping the actual unpacked client bundle on disk. None of
this is guessed — where something is still a guess, it says so explicitly.
Organized by topic, not chronologically; see `Docs/archive/Research-and-Rough-Plan.md` for
the blow-by-blow narrative if you want the "how we found this" story.

## `definePlugin` MUST return an `icon`, or the settings panel silently never appears

Confirmed by reading Millennium's own loader (`non-steam-playtimes`'s
compiled output): `void 0!==a.title&&void 0!==a.icon&&void 0!==a.content` --
all three required, checked explicitly, and on failure it just
`console.warn`s and skips registering the plugin's sidebar panel entirely.
No error, no crash, the plugin's backend/frontend both load and work fine --
the settings panel (Millennium Settings → Plugins → your plugin) simply
never shows up. Cost real debugging time treating this as some deeper
routing/mounting bug before finding the actual (trivial) cause. Always
supply `icon: <SomeJSXElement/>` in the object `definePlugin`'s callback
returns -- a plain inline SVG is enough, no icon-asset pipeline needed.

## Theming: STILL UNRESOLVED -- reusing real classes did NOT visibly pick up the theme live

Earlier reasoning (kept below because the underlying facts are still
true and useful) predicted that reusing Steam's real classes, correctly
scoped with `.BasicUI`/`Panel`, would be theme-compatible "for free."
**Confirmed live (2026-09-19) that this prediction was WRONG, or at least
incomplete**: after deploying the `.BasicUI`/`Panel`-wrapped version,
screenshot feedback showed the button row still NOT visibly reflecting
the user's installed theme (Minimal-Dark-for-Steam) -- looks like default
Steam styling. This is a real, unresolved contradiction between "the CSS
selectors clearly match on paper" and "it doesn't look themed live" --
**not chased down yet**, next session should treat the theming problem as
open again, not solved. Possible directions not yet tried: verify via
live DevTools/computed-styles on the actual injected element whether the
theme's stylesheet is even loaded into the document our content is
injected into; check whether the theme CSS file academy needs to be
"enabled"/selected as a Millennium theme vs. just present on disk; check
for a more specific/higher-specificity selector in the theme that's being
missed.

**Ruled out (2026-09-24): copying `non-steam-linker`'s button classes
(`btnv6_blue_hoverfade btn_medium`) does NOT apply here.** That plugin is a
`webkit/` plugin injecting into Steam's CEF-rendered *store/community web
pages*, where those are real shipped web CSS classes. Both plugins in this
repo inject into the SP Desktop *library window* (React, hashed CSS
modules) -- a completely different realm/bundle. `btnv6_*` almost
certainly doesn't exist in `steamui`'s CSS at all; swapping to it would
produce **unstyled** buttons, strictly worse than the current state. Not
tried, correctly rejected on realm-mismatch grounds alone.

**Fastest next step, not yet run (needs Steam in `-dev` mode / live CDP)**:
via CDP, read the actual `class` attribute string on the injected panel
and on a native sibling section in the *same* document, and diff them
directly -- rather than continuing to reason from "the selectors match on
paper."

**Two more theories ruled out (2026-09-24), static-analysis only (still no
live CDP access this round -- Steam wasn't running with `-dev`)**:

1. **"Theme CSS isn't loaded into this document" -- RULED OUT.**
   `millennium/config/config.json` confirms `"activeTheme":
   "Minimal-Dark-for-Steam"` and `injectCSS: true` are both actually set.
   That theme's `libraryroot.custom.css` (the file Millennium injects into
   the *library* window specifically, by name convention -- every other
   installed theme has one too) `@import`s `elements/gamepage.css`. The
   theme's CSS for this exact button row IS present in the right document.
2. **"The theme's hash is stale (from an older Steam build)" -- RULED
   OUT.** Both `DY4_wSF8h9T5o46hO5I9V` (Anchor) and
   `_1b6LYWVijW-9E4YV0keDWZ` (Link) -- the exact hashes the theme's CSS
   targets -- still exist in the currently-installed
   `steamui/css/chunk~2dcc5aaf7.css`. Not a version-mismatch problem.
3. **Also checked: the theme's own selector doesn't require the
   `AppDetailsSection`/`LinksSection`/`.BasicUI` ancestor structure at
   all** -- it's a plain `.DY4_wSF8h9T5o46hO5I9V ._1b6LYWVijW-9E4YV0keDWZ`
   descendant selector with `!important` on every property (padding,
   border, border-radius, transition -- not color, interestingly), read
   directly from `elements/gamepage.css` lines 1352-1373. So a compound-
   ancestor-class mismatch in our own markup (which is real -- our
   `LinksSection`/`LinksPanel` components only ever apply ONE of each
   pair of classes the real native markup carries together, e.g.
   `sectionClasses.AppDetailsSection` alone rather than
   `AppDetailsSection.LinksSection` combined, per the DOM dump in
   `backend/main.lua`'s comment) does NOT explain why *this specific*
   rule fails to apply, since it doesn't require that ancestor chain.

**Remaining live hypotheses, narrowed but unconfirmed**: (a) `buttonClasses.
Anchor`/`buttonClasses.Link` as resolved by `findClassModule` at runtime
might not actually equal these hash strings -- `findClassModule` matches a
module by which *keys* it exports (`LinksSection && LinksSectionBody &&
Anchor`), and if more than one CSS module in the bundle happens to export
a same-named `Anchor`/`Link` pair, the wrong one could be getting picked
up silently (`typeof` checks don't catch this, only a live value dump
would); (b) the screenshot evidence this was judged against may itself be
stale (Steam's UI is known to heavily cache until a full restart, and it's
unconfirmed whether a full restart happened between deploying the
`.BasicUI`/`Panel` fix and taking that screenshot). Both need live
CDP/console access to settle -- not attempted further this round per
explicit advice to stop re-reasoning from static analysis alone.

Original (still factually true, just not sufficient on its own) reasoning:
confirmed by reading an actual installed theme's CSS directly
(`millennium/themes/<theme>/elements/gamepage.css`): themes target the
exact same hashed selectors Steam's own compiled CSS uses (e.g.
`.DY4_wSF8h9T5o46hO5I9V ._1b6LYWVijW-9E4YV0keDWZ:hover`, the literal
`.Anchor .Link:hover` chain), using their own theme-scoped CSS custom
properties (e.g. `var(--minimal_dark_color)`, not any universal Steam
design-token system). That much is still true -- it just isn't the whole
story for why the button row doesn't visibly look themed.

## Opening a URL in Steam's own browser (not the OS browser) -- RESOLVED 2026-09-24

Three attempts at heavyweight BrowserView-popup machinery, in order, each
confirmed NOT working (or not visibly working) live:

1. `Navigation.NavigateToExternalWeb(url)` -- confirmed NOT working live,
   no visible effect.
2. `SteamClient.BrowserView.Create({ strInitialURL, parentPopupBrowserID })`
   -- confirmed live it "succeeds" (returns a real, complete
   `BrowserViewPopup` object, no error) but nothing visible ever appears.
   `Create` gives you a *detached* BrowserView (no window/bounds/
   visibility) -- fine for embedding yourself, useless standalone.
3. `CreatePopup({ parentPopupBrowserID })` + `window.open(popup.strCreateURL)`
   + `popup.browserView.LoadURL(url)` (the `extendium` pattern, there used
   for an internal `chrome://` page) -- implemented, never actually
   confirmed working for a plain `https://`/`steam://` URL.

**The actual answer, found by reading how Steam's OWN UI opens links** (grep
`steamui/chunk~2dcc5aaf7.js` for `ExecuteSteamURL`): every native link click
in Steam's own React tree funnels through one tiny helper, roughly:

```js
function openLink(url, currentTarget) {
  const win = currentTarget.ownerDocument.defaultView; // or ambient window
  if (url.indexOf('steam://') === 0) {
    if (typeof win.SteamClient?.URL?.ExecuteSteamURL === 'function') {
      win.SteamClient.URL.ExecuteSteamURL(url);
    } else {
      win.location.href = url; // steam:// is an OS-registered protocol too
    }
  } else {
    win.open(url, undefined, 'menubar,location,resizable,scrollbars,status,noopener');
  }
}
```

No `BrowserView`/`CreatePopup` anywhere. Confirmed identically in a
separate, already-installed, working plugin (`non-steam-linker`, LuaJIT
backend + `webkit/` frontend) -- it just sets a plain `<a href="steam://
url/StoreAppPage/<id>">` and lets Steam's own protocol handling do the
rest; for arbitrary non-`steam://` URLs its right-click "open inside
Steam" handler is a bit of a red herring (see the callout below) -- the
real in-Steam mechanism for those is the `window.open(url, undefined,
"menubar,...")` branch above, which is what actually produces a real
popup window under CEF (a bare `window.open(url)` with no features
string -- what attempt 3 above did via `strCreateURL` -- does not).

**Practical upshot, adopted in both plugins (2026-09-24):**
- For real `steam://` commands (e.g. `steam://url/StoreAppPage/<id>`,
  `steam://url/CommunityFilePage/<id>`, `steam://url/SteamPIDiscussionsPage/
  <id>`, `steam://url/SteamPIGuidesPage/<id>` -- all four confirmed used by
  `non-steam-linker` for exactly this purpose): call
  `SteamClient.URL.ExecuteSteamURL(url)`. This is genuinely in-window
  navigation, not a popup -- directly answers the user's earlier UX ask
  ("should feel like clicking Store Page/Community Hub natively does").
- For arbitrary `https://` URLs with no `steam://` equivalent (Custom Link
  Buttons' preset/user templates): `window.open(url, undefined,
  "menubar,location,resizable,scrollbars,status,noopener")`.
- "Open in system/OS browser" stays `SteamClient.System.
  OpenInSystemBrowser(url)` -- unrelated to the above, confirmed reliably
  working since Scope 2's first live test, unchanged.
- **NOT YET LIVE-TESTED** as of this write-up -- deployed, `tsc --noEmit`
  clean, next live-test round should confirm all four `steam://url/...`
  buttons actually navigate and that the `window.open(...menubar...)` path
  produces a real visible window for Custom Link Buttons.

**Caveat found while reading `non-steam-linker`'s Lua side**: its backend
`open_in_steam(url)` function execs `start "" "<plain https url>"` via
shell, despite its name/comment/tooltip claiming "open inside Steam" --
that actually hands the URL to the OS's default browser, not Steam. Its
own fallback path (`window.location.href = 'steam://openurl/' + url`) is
the one that's actually Steam-specific. **Don't copy the primary
`open_in_steam` implementation from that plugin** -- it has a latent bug;
what's implemented in this repo intentionally does not shell out at all.

## Opening a URL "in Steam", round 2 (2026-09-24) -- the window-realm bug, and `WebChat.OpenURLInClient`

Live test after the round above: left-click (in-window `steam://` nav) was
confirmed working, but right/middle-click on arbitrary (non-`steam://`)
URLs (Custom Link Buttons' SteamDB/PCGamingWiki/etc) still opened the OS
browser instead of anything Steam-native, despite calling
`window.open(url, undefined, "menubar,location,resizable,scrollbars,status,noopener")`
-- the exact feature-string Steam's own code uses.

**Root cause, found by reading Steam's generic link-open helper more
carefully** (`function B(e,t,r)` in `chunk~2dcc5aaf7.js`, which backs
every plain `<a>` Steam itself renders, not just the `steam://`-specific
one found in round 1): it resolves the window to act on via
`e.currentTarget.ownerDocument.defaultView`, not the ambient `window`
global. Every version of this plugin's code up to this point called the
bare `window.open(...)`/`window.SteamClient...` from inside the plugin's
own module scope. Our injected React root is mounted into a *different*
document than whatever realm the plugin module itself executes in (the SP
Desktop popup's document, fetched via `g_PopupManager`) -- close enough
that `SteamClient.URL.ExecuteSteamURL` (an IPC call, realm-agnostic) still
worked, but not close enough for `window.open(...)` to be treated as a
same-context user-gesture popup by CEF; it silently degraded to opening
the OS browser instead, exactly like a popup-blocked window.open normally
would. **Fix: resolve the window from `e.currentTarget.ownerDocument.
defaultView` in every click handler**, exactly like Steam's own `B()` --
implemented in `frontend/openLink.ts`, shared by every button now.

**Second finding from the same function**: `B()` tries
`SteamClient.WebChat.OpenURLInClient(url, unPID, bForceExternal)` FIRST,
before falling back to the `steam://`/`window.open` branches. This is the
API backing "click a link in Steam chat" -- well-known Steam behavior:
arbitrary external links clicked in a chat window open in Steam's own
floating browser popup, not the OS browser. Adopted here as the primary
"give me a Steam-native popup for this arbitrary URL" mechanism (feature-
detected, falls back to the `window.open` approach if a future/older
client doesn't have it) -- used both for the "steam" preferred-method
branch on non-`steam://` links, and unconditionally for middle-click
(which now always forces a popout, regardless of the left/right
preference setting) across both button panels. **Implemented, NOT YET
LIVE-TESTED as of this write-up.**

Also found, not yet used here but worth remembering:
`MainWindowBrowserManager.ShowURL(url, "store")` -- confirmed working live
in the already-installed `steam-librarian` plugin (its "extra options"
feature passes arbitrary external URLs, e.g. a SteamDB depot-history page,
through this for genuinely IN-WINDOW navigation, replacing what the main
Steam window is showing, the same mechanism real Store/Community button
clicks use internally). Deliberately NOT used for Custom Link Buttons:
hijacking the user's current Library view to go look up a wiki page felt
like the wrong UX for a "quick lookup" action compared to a non-blocking
popup: `WebChat.OpenURLInClient` was chosen instead for that reason, not
because `ShowURL` doesn't work. Worth reconsidering if popout ever proves
unreliable live.

## Detecting "is this page a non-Steam shortcut" without a shortcuts.vdf round-trip

`overview.BIsShortcut()` (confirmed via the already-installed
`steam-librarian` plugin's source, which calls it directly on
`appStore.allApps` entries) is a real, synchronous method on the object
`appStore.GetAppOverviewByAppID(appid)` returns -- no need to read/parse
`shortcuts.vdf` from the frontend just to know whether the currently-
viewed page is a non-Steam entry. Used in `libraryLinks.tsx`'s watcher to
trigger an automatic AppID guess the first time any non-Steam page with no
existing override is visited, instead of requiring the user to open the
settings panel and click "Guess" per game manually (the latter was the
actual root cause of a live bug report: the native-style button row only
ever appeared for the one shortcut that had been manually guessed during
earlier testing, silently never appearing for any other non-Steam game).

## Global-window bridges between your own files bypass TypeScript entirely

When one of your own files exposes data via `window.__yourGlobal = fn` (the
pattern used throughout this codebase for synchronous cross-module access
-- override caches, preset caches, the note-render hook) and another file
reads it back via `window.__yourGlobal as SomeLocalType`, **TypeScript
never checks that the two sides agree** -- both ends are just asserting a
type onto an untyped `any`. Confirmed live: `index.tsx`'s
`getLinksForApp` returned `{name, url}` objects; `linkButtons.tsx`
declared its own local `LinkDescriptor = {label, href}` and cast the
global to `(appid, name) => LinkDescriptor[]`. Every button rendered with
empty text and every click fired with `href=undefined` -- `tsc --noEmit`
reported zero errors, because nothing in the type system actually
connects the two files' declarations. This is a real blind spot of the
whole cross-file-global-bridge pattern used everywhere in this codebase --
when adding a new bridge, either share one literal type definition
between both files (import it, don't redeclare it), or verify with an
actual runtime log of the real object shape (not just `typeof`) before
trusting it's correct.

## Millennium's `Field` component: one control per row

Packing multiple `ButtonItem`s (or a `ButtonItem` alongside other
controls) inside one `<Field>` renders visibly broken -- labels
mid-word-wrapping, buttons squeezed to a few px wide. Confirmed live via
screenshot feedback. `Field`'s control column is narrow and meant for a
single control; put each `ButtonItem` in its own row (a bare `<Field
label=... description=... />` for the label/description, then separate
top-level `ButtonItem`s below it) instead of nesting several as children
of one `Field`.

## Injected/patched content and settings changes: needs a re-navigation to pick up

Content injected via `Millennium.findElement` + `createRoot(...).render()`
(see the DOM-injection section below) is only (re-)evaluated when its
poll-based watcher sees the route change -- not reactively when a setting
changes elsewhere (e.g. in the plugin's settings panel, a separate React
root entirely). A module-level cache update (e.g. `refreshPresetCache()`)
takes effect on the *next* navigation to a page needing it, not
immediately, and the idempotent-injection marker means revisiting the
*same* page without truly navigating away won't re-run the injector
either. Not fixed -- documenting the limitation so it doesn't get
mistaken for a *bug* ("doesn't save"/"needs a restart to take effect")
during testing.

## Architecture basics

- Plugin root: `millennium.toml` (`[plugin]` id/name/version, `[backend]`
  entry, `[frontend]` entry, `[webkit]` entry, `[compiler] output_path`).
- `backend/` — Lua (LuaJIT), full filesystem/network access, no UI.
- `frontend/` — TypeScript + React, injected into Steam's own live React
  instance (import from the `millennium` npm package + `react`).
- `webview/` (optional) — plain TS injected into Store/Community browser
  views. No React access there.
- Frontend calls backend via `backend.<luaFunctionName>(...)` (returns a
  Promise). Lua functions need a `---@ffi` doc-comment immediately above them
  to be exposed this way.
- Build: `bun install && bun run build` (via `@steambrew/starlight`). On
  success it writes `<id>.star` directly into
  `<SteamPath>/millennium/plugins/` and (if Steam is running with `-dev` and
  `[dev] auto_restart = true`) **hot-reloads the plugin automatically** —
  and per `reload_steamui_when = "both"`, can reload the whole Steam UI.
  **This means `bun run build` is not side-effect-free if Steam is running
  — treat it like a live deploy, not just a compile step.**

## Missing/incorrect docs vs. this actual install

- **`cjson` is NOT shipped**, despite `docs.steambrew.app` describing it as
  built into every plugin. `require("cjson")` throws `module 'cjson' not
  found` (confirmed: no `cjson.dll` anywhere under `Steam/millennium/`).
  Fix: vendor a small pure-Lua JSON module instead
  (`plugins/*/backend/json.lua` in this repo) and `require("json")`.
- Docs mention a Lua `fs` module for filesystem ops; never verified to exist
  in this build either (didn't try — `json` being phantom was enough reason
  not to trust it blind). Plain `io.open`/`os.execute` used instead.
- **`http` IS real, unlike `cjson`** — confirmed 2026-09-24 by reading the
  already-installed, working `non-steam-linker` plugin, which depends on
  `require("http")` and `http.request(url, {method="GET", timeout=8})` for
  its own store-search/CS.RIN lookups. This repo's `appid_guess.lua`
  originally guessed at a `http.get(url, {...})` call shape — switched to
  match the confirmed-working `http.request` shape instead. Long-open
  unknown, now closed.

## Storage: where plugin data should live

- **`<SteamPath>/ext/data/<plugin-id>/` gets wiped by a Steam client
  update.** Confirmed the hard way — lost seeded test data mid-session when
  Steam auto-updated.
- Use `<SteamPath>/millennium/plugins/<plugin-id>/<file>` instead — this is
  the plugin's own install directory, confirmed to survive updates (matches
  how the already-installed `non-steam-playtimes` plugin stores its own
  `sessions.json`, directly in its plugin root).
- In `[dev]` mode the compiled output is a packed `<id>.star` **file**, not
  an unpacked folder — the plugin's own directory (`millennium/plugins/<id>/`,
  no `.star` extension) does not exist until something creates it. `io.open`
  can't create missing parent directories, so create it yourself on first
  run (see `Store:ensure_dir()` in `backend/store.lua`).
- `os.execute('mkdir ...')` on Windows **pops a visible `cmd.exe` window**.
  Don't call it unconditionally on every plugin load/restart — probe first
  (try a throwaway write; only shell out if that fails) so it only ever
  fires once, on true first-run.

## The Lua↔JS RPC bridge has real, reproducible quirks

1. **A raw Lua table with a non-sequential string key can silently become
   `null` in JS.** E.g. `{["2820438294"] = 570}` (a real AppID override map
   with one entry) — the backend-side data was confirmed correct
   (`logger:info` right before `return` showed it), but the JS `.then()`
   received `null`. Root cause unconfirmed (looks like it's guessing
   array-vs-object off Lua's `#` operator, which is `0` for that shape, and
   giving up rather than falling back to an object) — but the fix is solid:
   **have Lua pre-encode with `json.encode(...)` and return a string
   instead of a raw table for anything non-trivial.**
2. **The bridge auto-parses `---@return string` results as JSON before
   resolving the JS promise.** Confirmed live: `get_override_map` returns
   `json.encode(map)` (a Lua string), and the JS `.then()` callback receives
   the **already-parsed object** — logging it showed
   `{"2820438294":570}` printed as a real object (no escaped quotes). Calling
   `JSON.parse()` on it again throws `"[object Object]" is not valid JSON`
   — a real, reproduced error. **Never `JSON.parse()` the resolved value of
   an `---@ffi` call that returns `---@return string` — it's already the
   parsed value.** (This means `---@return string` is a slightly misleading
   annotation — Lua returns a string, JS receives an object/array/whatever
   that string decoded to.)
3. **`console.log()` with a non-primitive (object) argument gets silently
   dropped** by whatever forwards frontend console output into Millennium's
   log panel — no error, the whole line just never appears, even the string
   parts before the object. Multi-arg calls with only primitives (strings/
   numbers/undefined) work fine. **Always pass one pre-stringified string**
   to `console.log`/`warn`/`error` in code you might need to debug this way.

## Finding the right `document`/`window`

Don't trust the ambient `document`/`window` globals in frontend code that
needs to query or mutate the actual visible Library window's DOM — your
plugin's frontend module may execute in a different realm than the one the
page content renders into (this cost a lot of debugging time: `Millennium.
findElement(document, '.RightColumn', 5000)` timed out every time even
though the selector/hash was independently confirmed correct by grepping
the live CSS).

Fix, confirmed via `non-steam-playtimes`'s own source — get the document
explicitly from the desktop popup:

```ts
// @ts-expect-error -- runtime global, not in Millennium's type defs
const popup = window.g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0');
const doc: Document = popup?.window?.document ?? document; // fallback
```

`"SP Desktop_uid0"` is the desktop (non-Big-Picture) main window's popup
name. This doesn't handle Big Picture/gamepad mode (`"SP BPM_uid0"`,
unconfirmed) — fine for v1 scope, revisit if that mode matters later.

Other confirmed-reachable runtime globals (all via `window.X`, none in
Millennium's official type defs for this exact use — the type defs cover
`SteamClient`/`appStore` etc., not these):
- `window.MainWindowBrowserManager` — `.m_lastLocation.pathname` tracks the
  current in-app route (confirmed working for detecting `/library/app/<id>`
  navigation via polling — see "no route-change event" below). Can read
  `typeof` as `"undefined"` briefly right at plugin-init before it's ready;
  don't gate logic on a single check, poll until it's truthy.
- `window.g_PopupManager` — `.GetExistingPopup(name)` for cross-window
  access (see above).
- `window.SteamClient.System.OpenInSystemBrowser(url)` — confirmed working
  live to open an external URL from injected/patched UI (user clicked a
  patched note link, their system browser opened). `window.Navigation.
  NavigateToExternalWeb(url)` (from the `millennium` package's own type
  defs, `modules/Router.d.ts`) looks like the more "official" equivalent —
  untried, worth switching to if `OpenInSystemBrowser` ever misbehaves.

There's no documented "route changed" event for this window — polling
`MainWindowBrowserManager.m_lastLocation.pathname` on an interval (1s used
here) is the pattern `non-steam-playtimes` uses too, not just us improvising.

## Two ways to modify Steam's UI — pick DOM injection, not chunk patching, by default

**Chunk (regex) patching** — `backend/main.lua`'s `get_patches()` returning
`{find, file, match, replace}` entries that regex-rewrite the compiled JS
before it loads. Confirmed working for a *simple* case (swapping a
component's `children` expression in Scope 2/notes — worked first try,
verified live). But confirmed **failing silently** for a more complex case
(Scope 1/game links): the patch demonstrably applied every time (Millennium
logs `"1 transform(s)"`), the rewritten code was byte-correct, but the UI
never changed. Best guess: the surrounding code was wrapped in a
memoization/dependency-tracking hook (`(0,l.q3)(...)`, looks MobX-esque)
that doesn't know a plain global function call is a dependency worth
re-running for — so the patched branch may simply never re-evaluate at the
right time. Not confirmed, wasn't worth chasing further given a working
alternative existed.

**DOM injection instead** (`Millennium.findElement` + your own
`createRoot(node).render(...)`) — mounts a fully independent React tree
into a real, found DOM node, completely bypassing Steam's own React
reconciliation/memoization. No caching-risk class of bug possible. This is
what the already-installed `non-steam-playtimes` plugin does for its own
library-page injection, and it's what Scope 1 (game links) ended up using
successfully. **Default to this approach; only reach for chunk patching
when you specifically need to change *existing* rendered output that DOM
injection can't reach (e.g. swapping what a specific prop renders, as with
Scope 2's note-preview text).**

Idempotent re-injection pattern (also copied from `non-steam-playtimes`):
mark the injected host element (`data-your-plugin-marker="true"`), check for
it before injecting again on the next poll tick — safe to call injection
logic repeatedly without duplicating nodes.

## CSS classes: `findClassModule`, and why colors don't follow themes automatically

- Steam's CSS module classnames are hashed per-build
  (`LinksSection: "_3-V8vjmrwuJM6Ws3tsjFJj"`), **not stable across client
  updates** — confirmed: an enum called `eRightColumn` (Steam Input/gamepad
  button-glyph code, nothing to do with layout) happened to contain the
  literal substring `"RightColumn"`, which is a trap if you go hunting for a
  class by literal text search instead of via the module system.
- **Use `findClassModule((m) => m.SomeKey && m.OtherKey)` from the
  `millennium` package** to resolve the *current* hash for a class by its
  stable semantic property name — this is exactly how `non-steam-playtimes`
  does it (`findClassModule(e => e.GameStat)`), and it's why our injected
  code should survive Steam client updates even though hardcoded hashes
  wouldn't. Filter on a *combination* of keys unique to the module you want
  (e.g. `m.LinksSection && m.LinksSectionBody && m.Anchor`) — generic single
  names like `Anchor`/`Link`/`Text` alone risk matching an unrelated module.
- **A class name alone often isn't enough — check the actual CSS rule for
  required ancestor/child structure before assuming a class "doesn't work."**
  Confirmed for `.Anchor` (`DY4_wSF8h9T5o46hO5I9V`): the bare rule is just
  `display:inline`; the real background/padding/color only applies under
  `.BasicUI .Anchor` and `.Anchor .Link` (a required *child*, not just the
  Anchor div itself). `.BasicUI` is a desktop-vs-gamepad design-system
  marker that this specific page doesn't naturally carry anywhere in its
  DOM (confirmed empty across all our DOM captures) — you may need to
  supply it yourself as a wrapper around injected content.
- Native markup also carries a generic **`Panel`** class alongside every
  semantic one (`class="<hash> Anchor Panel"`, `class="<hash>
  AppDetailsSection Panel"`, etc, confirmed via DOM captures) — part of
  Steam's own base UI framework (focus/accessibility handling, presumably).
  Reproduce it when copying native markup shape.
- **These specific colors are hardcoded hex in Steam's CSS
  (`background-color:#3d4450` etc), not CSS custom properties.** There is
  no accent-color/design-token variable to hook into for this component (a
  `--SystemAccentColor` custom property *does* exist globally — seen
  injected via a `<style id="SystemAccentColorInject">` — but this
  component's CSS doesn't reference it). **This means "make it follow the
  user's theme" is achieved by reusing Steam's real classes (correctly
  scoped, per above), not by using CSS variables** — installed themes work
  by directly overriding these same hashed selectors in their own injected
  stylesheet, so anything using the real classes gets re-themed "for free"
  alongside the rest of the app; anything using custom inline/hardcoded CSS
  never will, no matter what.
- Steam's own hover/focus feedback for `Panel`-class elements is driven by
  a JS "Focusable" framework (keyboard/gamepad focus-ring), not plain CSS
  `:hover` — don't expect mouse hover to work for free just from using
  their classes. Supply your own minimal `:hover` CSS override if mouse
  feedback matters and you're not reimplementing their focus framework.
- Some Steam layouts (`Links`/`LinkInner` specifically) aren't plain CSS
  flow at all — they get explicit inline `left`/`top` pixel positions
  computed by JS at render time (a measured custom layout). Don't try to
  reuse a class like this without also reimplementing whatever measures it;
  cheaper to lay out injected content with your own plain flexbox/grid and
  only borrow Steam's classes for leaf-level appearance.

## Research technique: read the real bundle off disk, skip DevTools when possible

The entire unpacked client UI bundle sits on disk, human-greppable (content
is minified but the *files* aren't zipped/obfuscated):
`C:\Program Files (x86)\Steam\steamui\` — JS chunks, CSS, and per-language
locale JSON all as plain files. For most "what does this class/string/
function actually do" questions, grepping this directly (e.g. for a stable
locale key like `#AppDetails_Shortcut_Explanation`, then reading outward
from the match) is much faster and more reliable than driving DevTools
through the browser-automation tooling, and gives you the **real, current,
un-reformatted** bytes to build a chunk-patch regex against — devtools
"pretty print" reformatting inserts whitespace that isn't in the actual
file, which can mislead a regex built from a devtools capture.

DevTools is still useful for things you can't get from static files: live
object shapes (e.g. discovering a React component's actual props via the
fiber tree), confirming a global exists at runtime, or visually verifying a
render. Steam's `-dev` mode exposes a completely normal Chrome DevTools
Protocol endpoint at `127.0.0.1:8080` — connectable directly with browser
tooling (`/json` lists targets, pick the one titled `"Steam"`, open its
`devtoolsFrontendUrl`) instead of relying on the user to manually drive
their own DevTools window and paste results back. The frame/context
selector dropdown in that UI (`top` vs the actual page's own origin
context) was unreliable to click through browser-automation tooling in
practice — if console evaluation is needed, prefer other means (e.g. have
the plugin log via `console.log`, which surfaces in Millennium's log panel
instead) over fighting that dropdown.

## `shortcuts.vdf` gotcha: signed vs. unsigned AppID

Non-Steam entries live in `<SteamPath>/userdata/<SteamID3>/config/
shortcuts.vdf` (binary Valve KeyValues format — type-byte-prefixed
object/string/int32 nodes, see `backend/vdf.lua` for a from-scratch
parser). The `appid` field is stored as a **signed int32**, but every
client-side API/URL that references the same shortcut
(`overview.appid`, `/library/app/<id>` route, etc.) uses the same 32 bits
read as **unsigned**. Confirmed with a real example: `-1474529002`
(signed, as read from the file) `== 2820438294` (unsigned, as seen in a
live `/library/app/2820438294` route for that same shortcut). Convert with
`n + 4294967296` when `n < 0`, once, at parse time — don't make every
consumer remember to do it.

## Type-checking without touching Steam

`bun run build` (`starlight pack`) both compiles *and deploys* — if Steam is
running with `[dev] auto_restart`/`reload_steamui_when` on, it hot-reloads
the plugin or the whole Steam UI. That's not safe to run on demand (e.g.
while the user is actively using Steam for something else).

A plain `tsc --noEmit` against the project's own `tsconfig.json` works fine
as a completely inert, local-only check — it needs a real `typescript`
devDependency (`bun add -d typescript@5.6` — the newest majors, 7.x as of
writing, have dropped some options this generated `tsconfig.json` uses,
e.g. `baseUrl`/old-style `moduleResolution`; use 5.x) and the project must
have been built at least once already so `.millennium/types`/`.millennium/
lsp/ts` (the `millennium` module's generated types) exist. This genuinely
catches real bugs — e.g. it's exactly what surfaces the "auto-parsed JSON,
don't `JSON.parse()` it again" mistake above as a compile error instead of
a silent runtime `null`, if the `.then()` callback's parameter type doesn't
match the (`Promise<string>`, always, misleadingly) generated return type.

**Known, confirmed-benign gaps in the generated types** (present in both
plugins here, on code that's independently confirmed working live — don't
waste time "fixing" these unless something's actually broken):
- `TextField`'s `.d.ts` doesn't declare `placeholder`/`readOnly`, even
  though passing them works fine at runtime (presumably spread through to
  a real `<input>` under the hood).
- `definePlugin`'s `Plugin` type declares `icon` as required; omitting it
  works fine at runtime (both plugins here do, and both load and show a
  settings panel correctly).

## Confirmed environment

- Millennium v3.4.1, Steam client on Windows.
- Active plugins on the dev machine during this work (relevant for
  spotting conflicts / prior art): `aerothemesteam_plugin`, `browser_
  history`, `dwmx`, `extendium`, `non-steam-playtimes`, `size-on-disk`,
  `steam-easygrid`. `non-steam-playtimes` in particular was the single
  biggest unlock in this whole effort — when stuck, read a working
  plugin's actual compiled output
  (`<plugin>/.millennium/Dist/index.js`) rather than guessing.

## Native game-page DOM: where things actually live (confirmed from real dumps, 2026-10-06)

From `Docs/dom-dumps/Steam_Native_Library_Game.html` and `Non-Steam_Game_Library_Page.html`
(parsed with BeautifulSoup -- much faster than eyeballing):

- The native Store Page / DLC / Community Hub / ... row is
  `AppDetailsSection.LinksSection`, a **direct child of the overview panel's
  `Container.Glassy`**, after the play bar (`Container.InPage`) and
  immediately before `.ColumnContainer` (left/right columns). It is NOT in
  `.RightColumn`. Injecting there is why it's "in line with the play bar".
  Non-Steam pages lack `LinksSection` and `AppGameInfoContainer` but have the
  same parent, `Container.InPage`, and `.ColumnContainer`.
- Native markup, exactly: `AppDetailsSection.LinksSection.Panel[role=region] >
  AppDetailsSectionContainer.RightColumnSection.Panel > Body.LinksSectionBody >
  Links.Panel > LinkInner > Anchor.Panel[role=link] > Link > Text`. Real nodes
  carry **both** the hash and the literal name (`class="_2r4TK... AppDetailsSection
  _3-V8v... LinksSection Panel"`).
- **No `.BasicUI` ancestor on this row.** Steam's CSS gives `.BasicUI .Anchor`
  its own variant (`background:#3d4450; padding:10px 24px`); our old
  `.BasicUI` wrapper opted into that grey-box look, which is the "default Steam
  skin, not the theme" the user kept reporting. Theme rules target
  `.Anchor .Link` with no ancestor requirement.
- `LinkInner` is `position:absolute` with JS-measured `left`/`top`; we use flex
  and neutralize it inline (`position:static`).
- Titled sections (Notes, Screenshots, ...): `div.AppDetailsSection > h2.Reset.
  SectionHeader.PadLeft > div.Label > div.LabelText`, then
  `div.AppDetailsSectionContainer.AppDetailsSectionHasLabel > div.Body`.
- The left column (`.LeftColumn`) is where a non-Steam page's placeholder
  ("information ... is unavailable because it is a non-Steam game") lives --
  the News & Updates section is appended there.

## `npx tsc` is NOT TypeScript -- use `node_modules/.bin/tsc`

`npx tsc` here resolves to an unrelated npm package named `tsc` (prints "This
is not the tsc command you are looking for") and the `rtk` wrapper summarized
that as "No errors found". Several earlier "tsc clean" claims were therefore
unverified. Run `node_modules/.bin/tsc --noEmit -p .` and check the exit code.
Also: the generated backend types (`backend.<fn>`) are regenerated by `bun run
build`, so a newly added Lua RPC function shows as missing until a build runs.

## News & Updates source (ISteamNews)

`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=A&count=N&maxlength=1500&format=json`
-- public, no key. `&tags=patchnotes` = developer patch notes ("update
history"); `&feeds=steam_community_announcements` = official posts only (drops
SteamDB/press feeds). Items carry `tags`, `date`, `title`, `contents`, `gid`.
Community announcements are linked as
`https://store.steampowered.com/news/app/<appid>/view/<gid>`. Fetched in the Lua
backend (`backend/news.lua`, 30-min cache) so CORS never applies. Games with no
tagged patch notes (small indies) fall back to official announcements.

## Nexus Mods search -- no verifiable GET search URL

The old preset (`nexusmods.com/search/?gsearch={query}&gsearchtype=games`)
landed on an empty-query results page (`""`). Nexus sits behind a Cloudflare
bot check (automated fetches and the in-app browser both get the challenge --
deliberately not bypassed) and its site search is POST-driven, so a correct GET
parameter could not be verified. The built-in preset is now a site-restricted
web search (`duckduckgo.com/?q=site:nexusmods.com+{query}`), and a built-in
preset still holding the exact old template is upgraded in place on load. Users
can paste any URL they like into the preset.

## Round 4 findings (2026-10-07)

- **Layout trap: `.RightColumn` is `float:right; width:33%`, `.LeftColumn` is a plain
  block.** A block injected into the left column spans under the float (our News
  box "bled over" the right column). Native sections avoid it because they set
  `overflow:hidden` (a new block formatting context). Our left-column hosts use
  `display:flow-root` for the same effect (`.gpe-host` in `dom.ts`).
- **Valid `steam://url/<Name>` names** are listed in the bundle (search for
  `"GameHubGuides"` in `steamui/chunk~2dcc5aaf7.js`): `GameHub`,
  `GameHubDiscussions`, `GameHubGuides`, `GameHubNews`, `GameHubReviews`,
  `AppNewsPage`, `EventAnnouncementPage`, `HelpAppPage`, `StoreAppPage`,
  `NewsHomePage`, ... Native "recent news" clicks do
  `ResolveURL("GameHubNews", appid)`. We still use the originally-confirmed
  names for the four existing links; DLC/Support/news use `steam://openurl/<https url>`.
- **`window.open(...)` from the library window opens a tab in the MAIN Steam
  window** (log showed `pathname -> /browser/` right after the "popout" fallback),
  not a floating window; `SteamClient.WebChat.OpenURLInClient` is absent in
  this build (`openPopout: window.open fallback` in the log). Middle-click is
  therefore "open in a Steam browser tab".
- **Having a `[webkit]` entry makes Millennium register an isolated world in --
  and reload -- every store/community page you open** (log: `webkit_world_mgr:
  registered isolated world ... reloaded page for session`). Our webview script
  did nothing, so the entry was removed. (`CDP response for unknown request ID`
  lines are Millennium-internal noise.)
- **Nexus Mods**: game pages are `https://www.nexusmods.com/games/<domain>`; for
  most games the domain is the lowercase alphanumeric-only title
  (`helldivers2`). New `{compact}` template token produces it. Example supplied
  by the user -- ask them for example URLs instead of guessing.
- **CS.RIN.RU** search: `https://cs.rin.ru/forum/search.php?keywords={appid}&fid%5B%5D=10&sr=topics&sf=firstpost`
  (from `non-steam-linker`), built-in preset using the REAL matched AppID.
- Store facts (`appdetails`: DLC list, description, developers, release date, genres)
  are fetched by `get_app_info` -- used now only to decide whether to show a DLC
  link; available for an "About" panel.

## Round 5 findings (2026-10-07, second pass)

- **Opening a plugin's own settings page from code:** Millennium's frontend (embedded in
  `millennium/lib/millennium.dll`) exposes `window.MILLENNIUM_API.openQuickAccess({ plugin: '<plugin id>' })`
  -- the same call its own "Configure" menu item makes. `Navigate('/millennium/settings')` only reaches
  the general page. Other Millennium URLs: `steam://millennium/settings`, `steam://millennium/sidebar`,
  `steam://millennium/settings/plugins/disable/<id>`.
- **Nexus Mods domains:** `https://data.nexusmods.com/file/nexus-data/games.json` is public (no key, no Cloudflare
  challenge, unlike the site) -- ~5.5k games with `name` + `domain_name`. `backend/nexus.lua` indexes it
  (14-day disk cache) and matches by compact name, else bigram-Dice >= 0.84 (handles Steam's
  "Electronics" vs Nexus's "Electronic"). Template token `{nexus}`; falls back to `{compact}`.
- **SteamID3 without `SteamClient`:** `SteamClient.User.GetSteamID` isn't available from the plugin-settings
  window (hence "Could not detect your Steam account folder"). `config/loginusers.vdf` lists the
  SteamID64(s) (`MostRecent "1"` marks the active one); id3 = id64 - 76561197960265728 -- do the
  subtraction in two pieces in Lua (a 17-digit id exceeds a double's 2^53 exact range).
- **News links:** `store.steampowered.com/news/app/<id>/view/<gid>` loads forever inside Steam's browser;
  `steamcommunity.com/games/<id>/announcements/detail/<gid>` is server-rendered and loads.
  Many developers post patch notes without Steam's `patchnotes` tag, so "Update history" is now tagged
  posts + official posts whose titles look like updates (patch/hotfix/version numbers/...).
  Emoji (4-byte UTF-8) render as tofu boxes in Steam's browser (store UI too) and are stripped.
- **Section headers looked bold** because the h2 reset class (`Reset`) has no resolvable CSS-module key
  (only its hash is in the DOM). `getNativeHeaderClass()` copies a live native header's class string instead.
- **Native "About" panel** (`AppGameInfoContainer.AppDetailsExpanded.Glassy`, height animates 0..196px,
  children are scaled 0.5 until `AppDetailsExpanded`): `Container > InnerContainer` grid areas
  portrait/desc/stats/features; a sibling of the play bar, before the links row. Reproduced in
  `aboutPanel.tsx` from the real DOM dump + steamui CSS.
- **Middle-click does not reach our handlers** the way it does on web pages, so the model is now:
  left-click = default (setting), right-click = Steam context menu (`showContextMenu`, `Menu`,
  `MenuItem` from the `millennium` package, same as `steam-librarian`).
- **`OpenInSystemBrowser` after the window-realm change:** the clicked window's `SteamClient` may lack
  `System.OpenInSystemBrowser`; `openInBrowser` tries the plugin realm's `SteamClient`, then the window's,
  then `steam://openurl_external/<url>`.
- CDP (`127.0.0.1:8080`) was reachable this session but only listed DevTools / SharedJSContext /
  uBlock targets -- not the library window -- so the library DOM could not be inspected live.

## Round 6 findings (2026-10-08)

- **CDP works again and CAN see the library window** when run against the `SharedJSContext` target:
  `g_PopupManager.GetExistingPopup('SP Desktop_uid0').window.document` is the library document;
  `MainWindowBrowserManager`, `SteamUIStore.Navigate('/library/app/<id>')` are there too. (The "DevTools"
  target has none of them.) Helper used: a ~20-line `websockets` script sending `Runtime.evaluate` with
  `awaitPromise`+`returnByValue`. Keep inspections read-only except deliberate nav.
- **The RPC bridge JSON-parses *string* results -- including bare numeric strings.** `detect_steamid3`
  returned "368524757" and JS received the NUMBER 368524757; the frontend's `typeof id === 'string'`
  check discarded it => "Could not find your Steam account folder" in the settings window (this was the
  real cause, not `SteamClient` availability). Rule: **always return a JSON object** (`{ id = ... }`)
  from Lua, never a bare string.
- **Open an arbitrary page in Steam's own browser tab:** `MainWindowBrowserManager.ShowURL(url)` --
  verified live (loaded steamdb.info, `/browser/` route, `m_URL` updated). `window.open(https://...)`
  from the library window ALWAYS goes to the OS browser (only Steam-owned domains stay in-client).
  `openLink.tsx` order: ExecuteSteamURL(steam://) -> ShowURL -> `steam://openurl/` -> window.open.
- **Make the injected host element BE the native element** (`hostClass` in `dom.ts`) instead of wrapping a
  native-class div inside a plain host div: native CSS/theme selectors use child combinators
  (`.Container.Glassy > .AppGameInfoContainer`). The About panel's `Glassy` class also needs its HASH
  (`_2QAgOXmz... Glassy`) -- a bare literal `Glassy` doesn't match `._2QAg...._25oB...{background:transparent}`;
  it was giving the panel Steam's opaque default background (the "no theme inheritance" report).
- **`.gpe-*` CSS must exist in the main window document** even if no game page was visited (the plugin
  settings page is a route in the same window); `ensureStyles()` rewrites the <style> every call so a
  plugin hot-reload doesn't leave stale CSS.
- Store `appdetails` categories can come back un-localized (`#category_playable_at_your_own_pace`) --
  cleaned in `news.lua` and `aboutPanel.tsx`.
- The ISteamNews `contents` field is already rendered text (no `[img]`/`{STEAM_CLAN_IMAGE}`) for many
  feeds, so news thumbnails mostly won't exist; the code only shows one when present.
- How guessing works: see README "How a game gets matched".

## Round 7 findings (2026-10-08, later)

- **Native info button** (the circled "i" left of the favourite heart) exists only on real games; markup:
  `div.MenuButton.Focusable[role=button] > div.DotDotDot > svg.SVGIcon_Button.SVGIcon_Information`, inside
  `.AppButtonsContainer` (children: gear `.MenuButtonContainer`, info, `.FavoriteButton`). Injected as plain DOM before
  the heart (`infoButton.ts`; same trick `steam-librarian` uses for its "+" button) and it toggles the About panel.
- **A skin's `!important` hover rules beat our stylesheet `!important`** (Minimal Dark:
  `.Anchor .Link:hover .Text { font-weight: 400 !important }`). Only an INLINE `!important`
  (`el.style.setProperty('font-weight','600','important')`) wins.
- **`ISteamApps/GetAppList/v2` (and v0002) now return 404** and `IStoreService/GetAppList` needs a key -> the
  exact-match app-list fallback was removed from `appid_guess.lua` (it was re-attempting a 30s fetch on every
  low-confidence guess).
- Built-in presets can be switched off but never removed (backend `delete_preset` ignores `default` presets);
  seed_version 3 adds HowLongToBeat / IsThereAnyDeal / SteamGridDB / ProtonDB (all OFF by default; URL patterns
  are unverified guesses -- use the Test button).
- The "official Steam name" display swap was REMOVED (confusing; user keeps their own names/artwork). The matched
  name is still used, invisibly, to build link URLs. NEVER modify a user's artwork automatically.

## Round 8 findings (2026-10-08, ship pass)

- **Native links row logic** (read from `steamui/chunk~2dcc5aaf7.js`, function `N`): Store, DLC (store lists DLC),
  Community, Points Shop (game has trading cards, `store.../points/shop/app/<id>`), Discussions, Guides,
  Workshop (`SteamWorkshopPage`), Market (`CommunityMarketApp`, trading cards), Support (`HelpAppPage`).
  Verified live: `steam://url/SteamWorkshopPage/<appid>` navigates to the workshop page.
  Store appdetails category ids: 29 = Trading Cards, 30/51 = Workshop, 22 = Achievements.
- **Type-ahead search** = backend `search_store_names` (storesearch API, 8 results, demos/soundtracks/artbooks ranked
  down, never hidden). The suggestion list picks on `mousedown` (+`preventDefault`) so a click lands before the
  input's blur handler resets things.
- **Non-Steam achievements are readable from disk:** Goldberg `%APPDATA%/Goldberg SteamEmu Saves/<appid>/achievements.json`,
  GSE/gbe_fork `%APPDATA%/GSE Saves/<appid>/achievements.json` (`{ID:{earned,earned_time}}`), CODEX/RUNE
  `C:/Users/Public/Documents/Steam/{CODEX,RUNE}/<appid>/achievements.ini`; names/icons/descriptions from Achievement
  Watcher's cache `%APPDATA%/Achievement Watcher/steam_cache/schema/english/<appid>.db` (JSON; hidden ones have no
  description). Saves are keyed by the REAL Steam AppID, i.e. our matched id. `backend/achievements.lua`, read-only.
  Not implemented: writing/tracking achievements, notifications, other emulators' formats.
- **appdetails extras:** `appreviews/<id>?json=1&num_per_page=0` gives review summary without a key; appdetails has
  `price_overview`, `metacritic`, `website`.
- Heredocs containing apostrophes inside nested quoted heredocs broke the bash tool once ("unexpected EOF") and ran
  NOTHING -- when a multi-file edit fails that way, write a script file with the Write tool and run it.

## Round 9 findings (2026-10-09)

- **Millennium's `Dropdown` never closes on outside click** (it is Steam's own control). Replaced by `Select` in `ui.tsx` (document-level `mousedown` capture listener on `root.ownerDocument`, Esc, window blur, arrow keys).
- **Library list rows:** `.GameListEntryContainer` > parent `.Container.<hash> Installed|Uninstalled .Focusable`. The row's colour comes from the *parent's* hashed `Uninstalled` class (skin-controlled; this skin: `rgba(163,170,185,.69)` vs installed `rgb(214,202,183)`), so `libraryList.ts` swaps the Installed pair for the Uninstalled pair (hash from `findClassModule(['Installed','Uninstalled'])`, fallback: read off a live row). The list is virtualised and React reuses nodes -> a debounced MutationObserver re-syncs; rows are identified by the `appid` prop found by walking `__reactFiber$*`.return (depth ~2; for shortcuts it is the same unsigned appid as `/library/app/<id>`), never by the displayed name. `get_shortcut_install_status(steamid3)` stats each shortcut's `Exe` (quotes stripped, `%VAR%` expanded; bare commands / UNC / WindowsApps count as present).
- **Achievement icons:** `.../steamcommunity/public/images/apps/<id>/<hash>.jpg` fails in the library window on EVERY CDN host (cdn.fastly, cdn.cloudflare, steamcdn-a.akamaihd.net, media.steampowered, akamai) although it returns 200 from Python; `https://shared.cloudflare.steamstatic.com/community_assets/images/apps/<id>/<hash>.jpg` (and `shared.fastly`) load. Achievement Watcher's cached schemas contain the broken akamai form -> `achievements.lua` rebuilds every icon URL from its file name.
- **Key-less schema:** `https://api.steampowered.com/IPlayerService/GetGameAchievements/v1/?appid=<id>&language=english` -> `response.achievements[{internal_name, localized_name, localized_desc, icon, icon_gray, hidden, player_percent_unlocked, archived}]`. `ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2` also works without a key. Do NOT lift the API key out of Achievement Watcher's options.ini.
- **CODEX/RUNE `achievements.ini`** lists only UNLOCKED achievements (`[SteamAchievements] Count=` = how many were written), so a total derived from the save is wrong; stats.ini keeps the game's stat names. `OnlineFix/<id>/Stats/Achievements.ini` uses `achieved=true`/`timestamp=`; `ProgramData/Steam/Player/<id>/stats/achievements.ini` is `[Steam] ACH001 = NAME` (unlocked list, no times).
- Achievement Watcher's `cfg/userdir.db` is a JSON list of `{path, notify}` -- every folder it watches; used as extra scan roots.
- **Tooling gotcha:** the Bash tool halves backslashes inside heredoc'd Python (`\` arrives as `\`, `
` becomes a real CR); build Lua/regex text with `chr(92)` or use the Edit tool. `Read` output shows one extra leading tab versus the real file indentation.

## Round 10 findings (2026-10-09, later)

- **Custom drop-down lost the skin** (hard-coded dark list). `Select` now opens Steam's own `showContextMenu` (same as the link right-click menu): skin inherited, native outside-click/Esc close.
- **Skins can blank `::placeholder`** (Add-a-link / paste fields looked empty). `TextInput` draws its own placeholder span over the empty box.
- **Native Achievements section** (right column) = `AppDetailsSection > h2 + AppDetailsSectionContainer.RightColumnSection > [Highlight HighlightDiv (UnlockedLabel, AchievementProgressContainer>AchievementProgress{width%}, GlobalStatLabel)] + Body > [RightAchievementSection.Achieved.Featured (AchievementHoverContainer>AchievementIconWrapper.Icon>img, TextSection>Name+Desc), Additional>InnerContainer>ItemWrapper>AdditionalItem.Achieved (7) + RemainderContainer "+N", UnachievedSection.ShowDivider>Label+Additional (NotAchieved items), button.AppDetailsButton.BottomRight "View My Achievements"]`; rare (<10% of players) icons get `RareAchievementIconGlowContainerRoot>...Glow`. The page ("View My Achievements") is `AchievementsOverlayContainer` absolutely covering `.AppDetailsMain`. Native icons are served from `shared.steamstatic.com/community_assets/images/apps/<id>/<hash>.jpg`.
- **CSS-module resolution gotchas** (`nativeClasses.ts`): the same key (`InnerContainer`, `Highlight`, `Body`) exists in several modules with different hashes; resolve with an anchor key of the RIGHT module (`InnerContainer`+`ItemWrapper` is its own tiny module; `Highlight`/`Body` live in the `AppDetailsSection` module, i.e. `dom.ts` `sectionClass`). Probe from CDP with the debug global `__gpeFind(m => m.Key === '<hash>')` (set by nativeClasses.ts) to see which keys sit in a module.
- **Library scan cost:** ~1.8 s warm for 589 shortcuts but about a minute cold (spun-down HDDs) -> never on a timer; start-up (after 20 s) + manual + single-game check; cached in localStorage `gpe-missing-cache`. The old whole-`body` MutationObserver is now scoped to the list's scroll container.


## Round 11 findings (2026-10-09, performance + fixes)

- `showContextMenu(menu, el, { bForcePopup: true })` alone opens the menu BESIDE the element (it landed far left of a right-aligned drop-down); `bOverlapHorizontal: true` puts it directly under the element, left edges aligned (verified: button x=1684 -> menu x=1684, y just below). There is no `onHidden`; don't keep an "open" state for a context-menu drop-down.
- Native achievement icons overflow their wrapper in our context (256px images over 48px boxes): `.gpe-ach .AchievementIconWrapper { overflow:hidden } img { 100% / cover }` is required. The achievements overlay needs its own opaque backdrop (native class is a 40% tint over the page behind it).
- Performance pass: `ensureStyles` rewrote the <style> (full-window restyle) on every mount -> now versioned by content hash; failed CSS-module lookups (`findClassModule` walks every module) are backed off for 3-5 s instead of repeating each render; `nat()` memoised; library MutationObserver scoped to the list, no attribute observing; Games tab renders 40 cards at a time (589 live cards each had effects/store lookups/listeners); achievements backend remembers the save it found (one file read instead of ~700 candidate paths); search roots de-duplicated.
- (Round 11b) `Icon` exists in several CSS modules; the native icon wrapper's `Icon` is the one in the `RightAchievementSection` module (`zcasgBSVIteabq-j_3g1m`) -- the one from the `AchievementIconWrapper` module painted an opaque placeholder OVER the `<img>` (diagnose with `document.elementFromPoint` at the icon's centre: it returned the wrapper, not the img). Native list-row icons use the wrapper WITHOUT `Icon`. The native achievements page = full-size overlay with blur + a centered 846px opaque panel and a separate square close button to its right.

## Round 12 findings (2026-10-09, native-fidelity pass)

Full, general versions of these live in the `millennium-plugin-dev` skill (`references/native-ui.md`); project-specific summary:

- **The UI "hangs" after builds were Steam Librarian's, not ours:** with `check_shortcuts_exist` on, it runs on every `/library/home` `finished-request` a SEQUENTIAL loop over all shortcuts (`await appDetailsStore.RequestAppDetails(id)` + `fs_file_exists`; thousands of `STEAM-LIBRARIAN fs_file_exists` log lines) and sets `per_client_data[0].installed = false` itself. Every `bun run build` reloads the UI and my CDP tests navigated to `/library/home`, so `/json` stalled ~1 min and the renderer reached 3+ GB. Don't `Navigate('/library/home')` in tests. Our own scan: backend `get_shortcut_install_status(steamid3, offset, limit)` in slices of 8 (~7 s warm, UI never stalls).
- **Install state:** `overview.installed` = getter over `per_client_data[0].installed`; `display_status` 11 ready to launch, 9 ready to install ("Install" on the page), 23 "Download". Plain objects, so setting them re-renders nothing live but every filter pass / page render reads them. `libraryList.ts` flips + restores, re-applies on `RegisterForAppOverviewChanges`, relabels the Play button text node in place ("Not Installed") and swallows its click.
- **Native achievements page / section / hover card markup, `nc(group, name)` CSS-module groups, friend service discovery, context-menu look:** see the skill reference; code in `nativeClasses.ts`, `achievements*.tsx`, `friendsCompare.ts`, `ui.tsx`.
- **Native page geometry verified identical:** panel 846x954 at (682,97), header 97 px, tab 36 px, row bg rgb(35,38,46), close 50x50 at (1539,96); only difference found was `EnterActive` left on the tab content (it changes padding) — drop transition classes after ~460 ms.
- **Not built, researched:** native achievement toasts (`__TOASTER_INSTANCE.toast`, `SteamClient.ClientNotifications.DisplayClientNotification`); tag/category injection for the library filters (shortcut overviews have empty `m_setStoreTags` / `m_setStoreCategories`; key-less `IStoreBrowseService/GetItems/v1` returns `tagids` + `categories` for the matched game).

## Round 13 findings (2026-10-09, round-6 feedback)

- **Missing literal class = missing rules.** Steam elements carry hashed + literal class pairs and some rules are scoped by a literal (`.<AchievementTabs hash> ._TabContentsScroll {padding-inline:0}`). Our scroll pane lacked `_TabContentsScroll`, so `padding: 58px 2.8vw 40px` stayed (54 px each side). Copy every literal class from the live node, not only the ones with a CSS-module key.
- **Row pitch**: Steam's list is virtualised, rows 75 px high at 88 px pitch (constants `nAchievementHeight` 80 / `nAchievementGap` 8 in the module; the rendered 75 comes from the virtual list), Global rows 70 at 76. We use flex flow, so the pitch is reproduced with margins (`.AchievementListItemBase + *{margin-top:5px}`, Global `-2px`). With a friend picked rows are 88 px and touch; some skin rule beats a plain `height`, so it needs `!important`.
- **Steam avatar**: `avatarHolder no-drag Small > (avatarStatus none, img.avatar)`; module keys `avatarHolder, avatarStatus, avatar` (group `avatar` in nativeClasses). A bare `<img>` in `AvatarContainer` renders at natural size (330 px).
- **Backdrop**: the overlay container needs `background: rgba(18,18,18,.4); backdrop-filter: blur(10px) brightness(.65) saturate(.7)` (read off Steam's own overlay); the class pair alone did not apply it for our host.
- **Header height**: every header carries `--header-height: <px>` (real-game value, ~28.3vw at 1920) inline, but a non-Steam page's `.FallbackArt` rule pins `height: 24vw`. `TopCapsule[data-gpe-hdr]{height: calc(24vw + (var(--header-height) - 24vw) * var(--gpe-hdr-k)) !important}`. Remove the attribute again on real games (React reuses the node).
- **Tags/categories for shortcuts**: overview has `m_setStoreTags` / `m_setStoreCategories` Sets (and `store_tag` / `store_category` getters). `SetStoreTags(msg)` takes a protobuf message (`msg.store_tag()`), so assign `ov.m_setStoreTags = new Set(ids)` directly. `fetch('https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=...')` works from the frontend (CORS ok, ~260 ms); `tagids` + `categories.{supported_player,feature,controller}_categoryids` map to `store_tag` / `store_category`. Re-apply on `RegisterForAppOverviewChanges`. Verified: 63 shortcuts got tags, `BHasStoreTag/BHasStoreCategory` true.
- **Play button icon**: the Install state renders `svg.SVGIcon_Download`; swapping the svg's attributes/children to `SVGIcon_Play` (node stays) and fading it works without upsetting React.
- **Testing gotcha**: the plugin `<style>` is rewritten only when a game page mounts, so after a build navigate to ANOTHER game and back before measuring, or you measure stale CSS. `getComputedStyle().height` returns the used value (a flex item's min-content can win over `height`).
- **Skin svg fill**: a skin's `svg path{fill:...}` paints the inner triangle of an open stroked path (the check mark's "green anomaly"): force `fill:none !important`.

## Round 14 findings (2026-10-10, Todo_2)

- **CDP gives real screenshots and real input now** (skill scripts `cdp_input.py`, `frames.py`): `Page.captureScreenshot` works on the visible main window target (title exactly `Steam`), `Input.dispatchMouseEvent` produces trusted hover/right-click (native tooltips need it; synthetic `mouseover` does nothing for Steam's tooltips). `frames.py` tiles timed frames after a navigation: that is how the load-time flashes (native notice box, short header, jump) were found. Windows-MCP screenshots (`display=[0]`) show separate toast windows.
- **Never use the Lua `utf8` library in this plugin host**: `utf8.codes(s, true)` crashed the backend (0xC0000005) and Millennium then shows "Not our finest moment" and flags the plugin crashed — the dialog comes back after EVERY restart until you press its "Restart Plugin" (Dismiss is not enough). Crash reports are in `Steam/millennium/crashes/<id>-<stamp>/`. `_ENV` is nil there (`pairs(_ENV)` = plugin not running): use `_G`.
- **Lua memory**: the badge in Millennium's plugin list shows the raw heap. Live data ~250 KB, one `shortcuts.vdf` parse leaves 1-3 MB garbage. Fix: `collectgarbage('setpause', 110)` + a full collect after every RPC (wrapper over the new globals at the end of rpc_functions.lua). `debug_memory()` RPC prints heap before/after a collect.
- **Router history**: `MainWindowBrowserManager.m_history.listen(cb)` fires on navigation BEFORE React renders the page. Good for flags/CSS; DOM injection must wait for the new page (`.ColumnContainer` node changes, or 450 ms; verify at 1.6 s and re-run if none of our hosts survived), otherwise hosts mounted into the old page are discarded with it.
- **Native tooltip** = `TextToolTip` (module keys `TextToolTip, ToolTipCustom, ToolTipTitle`): colour = accent, bg rgba(18,18,18,.6) + blur(8px), 1px #262626 border, radius 5, padding 2px 8px, 13px. Steam wraps it in `HoverPositionOuter > HoverPosition`; a fixed-position copy with the same class looks identical.
- **Play button states**: `PlayButtonContainer` shows the streaming dropdown (`StreamingSelector`) when `per_client_data.length > 1` (the same shortcut on another logged-in PC); it does nothing for shortcuts — hidden on missing pages. Uninstalled native state is an icon-only square (the `ButtonText` is not visible).
- **Store tags**: top-20 `tagids` often lack a game's genres. `appdetails?appids=ID&filters=genres` (CORS ok, ~200 req / 5 min) → map genre name to tag id (Indie 492, Action 19, Adventure 21, RPG 122, Simulation 599, Strategy 9, Casual 597, Racing 699, Sports 701, MMO 128, F2P 113, Early Access 493 ...) and add to `m_setStoreTags`.
- **News feed**: `ISteamNews/GetNewsForApp` without `feeds=` mixes press and regional sites (PlayGround.ru in Cyrillic for NieR / RetroSpace). Filter by script on the lead bytes (no utf8 lib); fall back to unfiltered when everything is foreign.
- **Achievement toast**: `__TOASTER_INSTANCE.toast({title, body, subtext, logo: <ReactNode>, icon, duration, sound, playSound, showNewIndicator})` (Millennium; pushes `NotificationStore.ProcessNotification` with eType 12). `logo` must be a React element (a string prints as text). `SteamClient.GameSessions.RegisterForAppLifetimeNotifications(({unAppID, bRunning}))` gives game start/stop; `RegisterForAchievementNotification` is only for Steam's own achievements.
- **Header / logo**: `.BoxSizerContainer` is the header minus 16 px top/bottom and the logo is sized in % of it, so a taller header scales the logo. Keep it: `top:auto; bottom:16px; height:min(24vw-32px, header-32px)`.

## Round 15 findings (2026-10-10, Todo_3)

- **Skins restyle Steam's own tooltip class.** Minimal Dark gives `TextToolTip` `position:absolute` + `transition: all .25s`: an element appended to `body` with that class flew in from (0,0) and landed offset by the page scroll. Set `position:fixed`, `transition:none`, `margin:0`, `width:max-content` inline with `!important` (inline `!important` beats any skin rule). Verified: centred under its element, `position: fixed`, no transition.
- **Toast logo slot is 44x44** (`DesktopToastPopup` > `.Panel` padding 10 in a 60 px toast). A 64 px `<img>` overflowed it. Use `width/height: 100%`, `object-fit: cover`.
- **Don't kill a skin's hover transition just to avoid glow.** The skin morphs the Play button square to circle with `transition: .25s ease-out`; our missing-state rule had `transition: none !important`, so the morph was instant. Only override colours (`background`, `box-shadow`, `border-color`), never `transition`/`transform`/`border-radius`.
- **Custom toast sound**: Steam's toast only plays its own sound. `read_sound_file` RPC (path, <=1.5 MB, mp3/wav/ogg/m4a/flac) returns base64; the frontend plays a data URL with `new Audio` and mutes Steam's sound for that toast. The Lua parser used by the build rejects `>>` and `&`: use `math.floor(v / 2^n) % 64`.
- **CDP input coordinates = the library window's own DOM coordinates** (same as a screenshot of the `Steam` target; the DOM can contain hidden/sticky duplicates, e.g. two "About this game" buttons).

## Round 16 findings (2026-10-10, Todo_4)

- **`steam://url/<Route>/<appid>` routes must be Steam's own names.** The native links row uses `GameHub` (Community Hub), `GameHubDiscussions`, `GameHubGuides`, `SteamWorkshopPage`, `CommunityMarketApp`, `HelpAppPage`, `StoreAppPage`. `CommunityFilePage` is a *published file* (screenshot) page: `steam://url/CommunityFilePage/<appid>` opened whichever screenshot has that id (Witcher / L4D2 shots). Unknown routes (`SteamPIDiscussionsPage`, `SteamPIGuidesPage`) silently do nothing. The route list lives next to `"GameHubGuides"` in `chunk~2dcc5aaf7.js`; the links row is `#AppDetails_Links_Community` with `link:"GameHub"`.
- **A plain Lua error inside an RPC can take the whole backend down (exit 0xC0000409, "Not our finest moment").** `fs` is NOT a global: `local fs = require("fs")` (a missing `require` made `fs.exists` index nil and crashed the host instead of returning an error). Always `require` modules and `pcall` filesystem work. `fs.list(path)` -> entries `{name, path, is_file, is_directory, size}`.
- **Millennium's `toast()` never forwards `playSound`**; Steam's `NotificationStore.ChooseSound(o, n)` plays `o.sound` (Millennium defaults it to 6) whenever `playSound ?? !!sound`. Silence a toast with `sound: 0`. Because `ChooseSound` returns the sound id for EVERY toast, wrapping it (see `notifySound.ts`) lets the plugin keep, silence or replace Steam's own notification sounds.
- **Shortcut list icons**: Steam keeps `overview.icon_data` / `icon_data_format` (bmp, jpg, vdf) per shortcut, filled lazily by `SteamClient.Apps.RequestIconDataForApp(appid)` (the row calls it when drawn). Missing exe => empty icon_data and Steam's grey placeholder. Assigning `icon_data` on the overview does not re-render the row; swapping the row's `<img src>` does. Cache icons as 32px PNG data URLs (~1 KB each) in localStorage while the exe exists. Use `window.appStore` (not `globalThis.appStore`) from plugin code.
- **NEW chip** (News header): was just "newest post < 14 days". Now tracks the newest post seen per game (`gpe-news-seen`); modes in Settings -> News: clear after viewing (4 s on the page, chip stays for that visit), clear on click, 14-day age only, never.
- **Millennium log `ffi_binder ... Cannot read properties of undefined (reading '__handleResponse')`**: a backend reply arrived for a JS callback whose page/realm no longer exists (frontend reloaded while an RPC was in flight, e.g. right after a build or a backend restart). Harmless; not caused by a bug in the plugin.

## Round 17 findings (2026-10-10, Todo_4 widgets)

- **Steam's game menus (gear / right-click) are in-window**, not popups: `.LibraryContextMenu` > `.contextMenuContents` > `.contextMenuItem` (role=menuitem), sub-menus (Manage, Add to) are more `.LibraryContextMenu` siblings under a `.FocusNavigationRoot`, with a `.ContextMenuMouseOverlay` that closes them on click. A short-lived MutationObserver (started on `contextmenu` / left-click on `.MenuButton`) can clone "Browse local files" (`#GameAction_BrowseLocalFiles`) to add an item; closing = dispatch mousedown/up/click on the overlay. The page has TWO play bars (a sticky copy at the top comes first in `querySelector`): use the one with `top > 300`. Other plugins (SG, C+) insert buttons late and shift the gear: read positions right before clicking.
- **Save locations**: `https://www.pcgamingwiki.com/api/appid.php?appid=<id>` answers 302 with `Location: /wiki/<Page>` (use `follow_redirects=false`); `api.php?action=parse&prop=wikitext&format=json&page=<Page>` gives the wikitext; `{{Game data/saves|Windows|<path>|...}}` holds paths with `{{P|appdata}}`, `{{P|uid}}`, `{{P|game}}`, `{{P|userprofile\Documents}}`... (Cargo queries are not allowed for anonymous users). Expand macros, turn `uid`/`*` into a directory wildcard, keep only paths that exist. Backend: `savedata.lua`, RPC `find_save_locations`.
- **Size on Disk vs Non-Steam Playtimes**: Size on Disk builds its stat box from the `GameStat LastPlayed` classes; Non-Steam Playtimes hides every `.GameStat.LastPlayed:not([data-nsp])` on non-Steam pages, so the size was invisible there. Adding `data-nsp` to `[data-size-on-disk]` (statsHarmony.ts) fixes it without touching either plugin. Size on Disk also adds an "Installed Files" tab in properties via a patch of `Array.prototype.map`; it stores per-app folders in localStorage `size-on-disk:app-folders` / `size-on-disk:folder-sizes:v2`.
- **Icon cache**: `localStorage['gpe-icon-cache-v1']`, `{ "<shortcut appid>": "data:image/png;base64,..." }`, ~2.5 KB each (about 660 KB for 267 games). Key = the shortcut's AppID (the number Steam stores in shortcuts.vdf), not the name or list position. No grey tint is applied by the plugin: the grey square is Steam's own placeholder.
