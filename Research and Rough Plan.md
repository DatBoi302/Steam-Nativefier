# Research & Rough Plan

## READ THIS FIRST -- status as of 2026-09-19, going into context compaction

**Working and confirmed live, end to end, right now:**
- `game-page-enhancer`: Store/Community/Discussions/Guides button row on non-Steam games with a resolved AppID override. Injection, positioning, click-through to correct URLs via system browser -- all confirmed.
- `notes-enhancer` (user-facing title now "Custom Link Buttons" -- see rename note below): a note's own embedded links render as real clickable text in the collapsed preview. Confirmed, unchanged, working since early in this session.
- Both plugins' settings panels now actually appear (root cause of them not appearing at all: `definePlugin` requires an `icon`, neither plugin had one -- fixed).

**Just fixed this session, NOT YET re-verified live (deployed, waiting on next test round):**
- Custom Link Buttons panel rendered with empty button text and `href=undefined` on every click -- root cause found and fixed: a field-name mismatch (`{label,href}` vs `{name,url}`) crossing an untyped `window` global bridge between `index.tsx` and `linkButtons.tsx`. See "Global-window bridges" in the dev-notes doc -- this class of bug is easy to reintroduce, watch for it in any NEW cross-file `window.__x` bridge.
- "Open in Steam" (as opposed to system browser): two prior attempts (`Navigation.NavigateToExternalWeb`, then `BrowserView.Create`) both confirmed NOT working live (see dev-notes doc for exact evidence). Now on attempt 3: `CreatePopup` + `window.open` + `LoadURL`, matching what `extendium` actually does. **This is the single most important thing to verify next** -- if it still doesn't work, seriously consider dropping the feature rather than a 4th attempt (system browser via `OpenInSystemBrowser` has been reliable since very early this session).
- Settings-panel layout bug (buttons rendering squished/wrapped mid-word) -- root cause found (multiple `ButtonItem`s inside one `Field`) and fixed in both plugins.

**Confirmed NOT working, unresolved, needs fresh investigation:** the button row still does not visibly reflect the user's installed Millennium theme (Minimal-Dark-for-Steam) despite reusing Steam's real CSS classes with the `.BasicUI`/`Panel` wrapper that seemed (on paper, reading the theme's actual CSS) like it should be sufficient. Do not re-assume this is solved -- see "Theming" in the dev-notes doc, which was corrected this session after screenshot evidence contradicted the earlier confident write-up.

**Also done this session:** architecture pivot away from putting quick-links inside the Notes preview (user feedback: made note editing "nearly impossible" since the preview is also the click-to-edit target) -- reverted Notes to just its original, working, liked link-click fix; rebuilt the preset/quick-link feature as its own injected button panel on *every* game's page (native + non-Steam), reusing game-page-enhancer's proven injection mechanism. This is the current, intended architecture -- don't revert to the notes-integrated version.

**Open decision, not yet acted on:** user suggested renaming the `notes-enhancer` plugin since its scope grew beyond notes. Currently: internal id/folder unchanged (`dev.hudock.notesenhancer`) to avoid orphaning installed data; user-facing title changed to "Custom Link Buttons". A real rename (id + folder + reinstall) is a legitimate future task, not done yet.

**For full technical detail on every fact/gotcha referenced above (with evidence), read [Docs/Millennium-Plugin-Dev-Notes.md](Docs/Millennium-Plugin-Dev-Notes.md) -- it is organized by topic and kept up to date, including corrections when something earlier turned out wrong. This narrative log below is chronological background, not the source of truth for current status.**

## Scope 1 status update (2026-09-17): pivoted approach

The chunk-regex patch (making Steam's `N()` link-builder treat a resolved shortcut as a real app) applied cleanly every time, confirmed fresh-restart, but never produced a visible button row -- likely because its memoization (`(0,l.q3)(...)`) doesn't know our plain global lookup is a dependency worth re-running for. Abandoned in favor of a proven pattern: read the source of `non-steam-playtimes` (an already-installed plugin touching this same page) and found it never touches the compiled bundle at all -- it mounts an independent React root into a found DOM node (`Millennium.findElement` + `createRoot(...).render(...)`) and hooks live methods with `beforePatch`, not text-patching. Scope 1's button row is reimplemented that way in `frontend/libraryLinks.tsx`. Full detail in `backend/main.lua`'s comment.

**Debugging chain since (2026-09-17/18), each confirmed live via Millennium's own `[frontend]`/`[backend]` log panel, not guesses:**
1. `Steam/ext/` (where plugin data lived) got wiped by a Steam client update mid-testing -- moved storage to `millennium/plugins/<id>/` instead (matches `non-steam-playtimes`'s own `sessions.json` convention, confirmed to survive updates).
2. A raw Lua table returned from an `---@ffi` function with a non-sequential string key (e.g. `{["2820438294"]=570}`) silently became `null` in JS -- fixed by having Lua pre-encode with our own `json.lua` (cjson isn't actually shipped in this Millennium build despite the docs) and returning a string instead.
3. **Important, general fact about Millennium's RPC bridge**: it auto-parses `---@return string` results as JSON before resolving the JS promise -- confirmed via `get_override_map raw result: {"2820438294":570}` printing as a real object with no escaped quotes. `JSON.parse()`-ing the resolved value again throws `"[object Object]" is not valid JSON` -- a real, reproduced error, not a hypothesis. **Any `---@ffi` function that returns `---@return string json` resolves to the already-parsed value on the JS side -- never JSON.parse() it again.**
4. Also learned: `console.log()` with a non-primitive (object) argument gets silently dropped by whatever forwards frontend console output into that log panel -- always pass a single pre-stringified string, or the line just never appears with no error either.

5. `Millennium.findElement(document, ...)` timed out every time despite the `.RightColumn` hash being verified correct (grepped the live bundle directly) -- root cause was trusting the ambient `document` global. Fixed by fetching the document explicitly via `g_PopupManager.GetExistingPopup("SP Desktop_uid0").window.document`, matching `non-steam-playtimes`'s own code exactly. This is likely a general gotcha for any Millennium frontend code that needs to query/mutate the actual Library window's DOM.
6. Once mounted, Steam's own `Links`/`LinkInner` classes turned out to be JS-measured absolute-position layout (explicit inline `left`/`top` px, not CSS flow) -- reusing them without the measurement math produced overlapping buttons. Replaced with a plain flexbox. Reusing `Anchor`/`Link`/`Text` for button *appearance* then rendered as unstyled plain text rows -- Steam's CSS likely scopes those rules to a parent selector we no longer match. Not worth chasing; button look is now fully our own inline CSS, only the outer section wrapper (`AppDetailsSection`/`RightColumnSection`/`Body`) still borrows Steam's classes for correct spacing/positioning in the right column.

**Status (2026-09-18): Scope 1's button row is live and confirmed working end-to-end** -- non-Steam shortcut with a resolved override now shows a Store Page/Community Hub/Discussions/Guides row in the right column, positioned like a native section, clicking opens the right URL. Next: replace the manually-seeded test override with the real matching logic (AppID guessing + settings UI), and consider whether the button row should sit in a different position within the right column (currently first child, above Notes -- roughly matches where native's LinksSection sits).

## Feasibility: Yes, both scopes are buildable on Millennium

Framework confirmed current (post code-migration) architecture — ignore any Python/`plugin.json` era docs/tutorials still floating around:

| Layer | Language | Purpose | Access |
|---|---|---|---|
| `backend/` | Lua (LuaJIT) | Native PC access: filesystem, HTTP, storage | Full system access, no UI |
| `frontend/` | TypeScript + React (TSX) | Injects into Steam's own UI (library, etc.) | Steam's live React instance/components |
| `webview/` (optional) | Plain TypeScript | Injects into embedded browser views (Store, Community pages) | No React access |
| `millennium.toml` | TOML | Manifest: id, backend/frontend globs, resources, build output | — |

Frontend ↔ backend talk over RPC (`Millennium.callServerMethod` from JS calling into Lua).

## DOM findings (from live `-dev` dumps, 2026-09-17)

Confirmed by diffing real DOM dumps of a native game page, a non-Steam game page, the Notes popout editor, and the sticky play-bar header. Bear in mind the dumps were captured with the user's existing Millennium plugins active (`aerothemesteam_plugin`, `browser_history`, `dwmx`, `extendium`, `non-steam-playtimes`, `size-on-disk`, `steam-easygrid`) — open question below on whether any of these touch the structures we care about.

**Scope 1 target — the Store/Community/Discussions/Guides row:**
- Lives at `AppDetailsSection LinksSection` → `AppDetailsSectionContainer RightColumnSection` → `Body LinksSectionBody` → `Links Panel` → one `LinkInner` per button → `role="link" Anchor Panel` → `Link` → `Text` span (button label).
- Buttons are `role="link"` divs, not real `<a href>` — navigation is handled by a JS click handler (React), not a plain link. The handler/URL construction lives in the compiled JS bundle, not in the DOM dump, so it's still unknown exactly how it resolves — likely an internal router call keyed on AppID.
- On the non-Steam page, `LinksSection` is **entirely absent** — not hidden, not empty, just not rendered. Confirms this is a section we inject wholesale, not a section we unhide/repoint.
- The non-Steam page's `LeftColumn` instead has a plain `Body` div with Valve's placeholder text ("Some detailed information on X is unavailable because it is a non-Steam game or mod...") — a candidate anchor point for where to mount our injected `RightColumn` section, or just to detect "this is a non-Steam page" from JS.

**Scope 2 target — the Notes preview:**
- Identical DOM structure on native and non-Steam pages (`AppDetailsSection` "Notes" header → `RightColumnSection` → `Body` → `NoteLink Panel role="button"` + `New Note` button) — one shared patch target, no native/non-Steam branching needed.
- `NoteLink`'s visible text is **already flattened to plain text** (title, or first line of content when untitled) — confirms the plan's premise exactly: whatever rich content/links exist in the note are lost in this preview, and the whole `NoteLink` div is one big click target that opens the popup editor. We need to intercept what renders inside `NoteLink` and swap the flattened string for real markup (with `stopPropagation` on any `<a>` clicks so they don't also trigger the popup-open).
- Confirmed the popout editor (`Note.html`, body class `GameNotesPopup`) uses **ProseMirror** (`contenteditable` div, class `ProseMirror`, `<p class="pm_paragraph ...">` nodes) — a real, well-documented rich text editor. This is good news: ProseMirror's doc model is structured (JSON or serialized HTML), not ad-hoc, so once we find the read API there should be a real link mark to key off rather than regex-scraping rendered text.
- **Update (2nd capture, real link content):** confirmed. In the popout editor, a link is a real anchor: `<a href="https://..." class="BB_Link">display text</a>` inside `<p class="pm_paragraph">`. `BB_Link` strongly suggests the underlying storage is BBCode (`[url=...]text[/url]`) rendered to HTML by ProseMirror, not raw HTML — matches how Steam does links elsewhere (forum posts, profile comments).
- **Update — actual source code, not just DOM:** got the real (devtools-formatted) source for the chunk that renders this list, `chunk~2dcc5aaf7.js` (contenthash `7e9d063cfb819cd56045`), archived at `Docs/js-snippets/notes-section-chunk.txt`. Three functions matter:
  - `w(e)` — renders the whole "Notes" `AppDetailsSection`, maps each note through `S`, and (if more notes exist than shown) a "View all" link via `v`.
  - `S(e)` — renders **one** note's preview link. The whole thing, confirmed from real source:
    ```js
    function S(e) {
        const {note: t, overview: r} = e
          , o = !(t.title?.length > 0)
          , l = () => n.U.ShowGameNotesPopup((0, d.NL)(t), r.display_name, t.id);
        return (0, i.jsx)(A.Z, {
            className: (0, u.A)(p.NoteLink, o && p.Untitled),
            onActivate: l,
            children: o ? (0, m.we)("#UserGameNotes_Untitled") : t.title
        })
    }
    ```
  - **This is the exact patch target** — `children` is either the localized "Untitled" string or literally `t.title`, nothing else.
- **Critical open gap:** `t.title` is confirmed to be a flattened plain string (that's *why* "SprawlZeroGoogle" — the link's display text — showed up as the whole preview with no href). We don't yet know if the `note` object (`t`) carries the original rich body/BBCode anywhere else, or if the preview component genuinely only ever receives the flattened title with the real content living elsewhere (fetched only when the popup opens via `ShowGameNotesPopup`). This decides the whole approach:
  - If `t` already has a richer field (e.g. `t.body`), we just render that instead of `t.title` — cheap, all client-side.
  - If not, we need our own RPC to independently read the note's raw content by id/appid (parallel to `shortcuts.vdf` reading — find where Steam persists note content on disk, or call the same data layer Millennium/Steam uses).
  - **Resolved (2026-09-17), via direct CDP access — see note below):**
    ```json
    {
      "id": "mu5cq0y2",
      "shortcut_name": "SPRAWL zero",
      "ordinal": 0,
      "time_created": 1789638780,
      "time_modified": 1789639058,
      "title": "SprawlZeroGoogle",
      "content": "[p][url=\"https://www.google.com/search?...\"]SprawlZeroGoogle[/url][/p]"
    }
    ```
    `note` (`t`) already carries a full `.content` field alongside `.title` — **no extra RPC needed**, everything required is already in the props `S(e)` receives. Content is BBCode, not HTML (`[p]...[/p]`, `[url="href"]text[/url]`), confirming the `BB_Link` CSS class hunch. This fully unblocks Scope 2 — see implementation below.

  **How this got answered:** Millennium's `-dev` mode exposes Steam's whole CEF instance on a normal Chrome DevTools Protocol port (`127.0.0.1:8080`). I connected to it directly with the browser tool (`/json` → picked the "Steam" target → opened its `devtoolsFrontendUrl` → used the Console drawer) and ran the fiber-walk snippet myself instead of relying on copy/paste. This is a **live, if read-only, interaction with your running Steam client** — flagging it explicitly per our "ping before live stuff" agreement. It worked well and is much faster than manual DOM/JS capture-and-paste. Want me to keep using this directly for future read-only inspection (console evaluation, chunk source lookups), or would you rather keep driving DevTools yourself and hand me captures?

## Open items before real patch code can be written

- **Scope 1:** exact regex/target for the compiled JS chunk that builds `LinksSection` and wires each button's click handler to a URL/router call — needs a live chunk search (F10 → Sources/Network, or `-dev` console), not just DOM. *(Still open — not yet captured.)*
- **Scope 2 preview patch: WORKING, confirmed live (2026-09-17).** First real build hit `module 'cjson' not found` — the installed Millennium build doesn't actually ship cjson despite the docs (checked disk: no `cjson.dll` anywhere under `millennium/`). Fixed by vendoring a small pure-Lua JSON module (`backend/json.lua`, both plugins) instead of depending on it. After that fix: rebuilt, hot-reloaded, and the SPRAWL zero note now renders as a real clickable link in the collapsed preview instead of flattened text — confirmed visually (screenshot via the CDP connection) and by the user directly. Still unconfirmed: whether `SteamClient.System.OpenInSystemBrowser` (our guess) is actually what fires when the link is clicked, vs. the `window.open` fallback — next thing to check.
- **Both:** confirmed no conflict — `non-steam-playtimes` (the only one of the 7 active plugins with obvious overlap potential) "doesn't add any buttons, it's just a text label" per the user, so it doesn't touch `LinksSection`, `NoteLink`, or the non-Steam placeholder `Body`.

## Prior art & no-duplicate-effort check

**Prior art directly validates Scope 1 is not just possible but already done once**, by [senkumil/NativeGameLink-for-Steam](https://github.com/senkumil/NativeGameLink-for-Steam) ([DeepWiki architecture breakdown](https://deepwiki.com/senkumil/NativeGameLink-for-Steam)). It does almost exactly what's described: heuristic AppID matching (`steam_appid.txt`, launch args, manifests, fallback to exe-path analysis, confidence-scored candidates, manual override), React/app-store patching (`Object.defineProperty` on Steam's `appStore`) to reconstruct the library page with official metadata/art/achievements/activity, Big Picture shims, and local persistence with rotating backups. **Study this repo before writing code** — both as an architecture reference and to decide how much to build vs. how much overlaps (it's more ambitious than our Scope 1, e.g. simulated achievements/playtime — we can scope down to "just make the buttons work + look native").

No existing plugin found for Scope 2 (notes/hyperlinks) — appears to be an open niche, not a duplicate-effort risk.

## Key technical facts gathered

- Non-Steam entries live in `shortcuts.vdf` (binary Valve KeyValues, per-user under `userdata/<id>/config/`) — fields: `appid`, `AppName`, `Exe`, `StartDir`, `LaunchOptions`, tags map. Lua backend reads this via `fs`.
- Steam's native Notes feature (added ~2023) already stores **rich text** — the popout editor (see `Notes_Pop-out_Editor.png`) has B/I/U/strikethrough, H3-H5, lists, a link (🔗) button, and text color. So notes can already contain real `<a>`-style links; the gap is purely that the **sidebar preview** renders them as flattened plain text and requires opening the popup to click anything. Scope 2 is a frontend DOM/React patch on that preview panel, not a new data format.
- Steam windows run off a shared headless context (`SharedJSContext`) that owns login/launch/data; most library-page work happens in the normal Library window's React tree, inspectable via Steam's built-in CEF DevTools (launch Steam with `-dev`, then Ctrl+Shift+I / F10 on the target window; use a Chromium-based browser to attach — Firefox has issues).
- Config format itself confirms the plan's warning was correct: current docs use `millennium.toml` + Lua backend; older tutorials referencing `plugin.json`/Python are stale — don't follow those.

## Rough plan — Scope 1 (Non-Steam Library Page Overhaul)

1. **Spin up dev environment**: Millennium installed, Steam in `-dev` mode, clone [PluginTemplate](https://github.com/SteamClientHomebrew/PluginTemplate) as the skeleton (`bun install && bun run build`).
2. **Study NativeGameLink's source** for the React-store patch pattern and shortcuts.vdf parsing — decide reuse-the-pattern vs. reference-only (check its license before borrowing code).
3. **Backend (Lua)**: read `shortcuts.vdf`; per-entry AppID resolution — start simple (name-based Steam Store search API match + `steam_appid.txt`/exe heuristics), always overridable by user; local JSON store for user overrides + a manual "export/import backup" of the ID mapping file (per the plan's backup requirement).
4. **Frontend (TSX)**: patch the non-Steam game's library page to render the native layout — Store Page/Community Hub/Discussions/Guides buttons wired to `https://store.steampowered.com/app/<appid>` etc.; gracefully degrade (hide) sections we can't spoof (Friends Who Play, Achievements) rather than faking them, matching the plan's "limited but honest" success bar.
5. **Settings UI**: simple override field (AppID or store URL) per non-Steam entry.
6. **Test matrix**: game with a perfect name match, ambiguous match, no match (manual-only), and re-verify after a shortcuts.vdf edit/regeneration (Steam rewrites this file — watch for it clobbering plugin state, this bit NativeGameLink too per its playtime-session notes).

## Rough plan — Scope 2 (Notes Enhancement)

1. **Inspect the real DOM** with DevTools (`-dev` + F10) on the library page's Notes panel to find the actual React component/selector rendering the preview list — this determines whether we can patch in place or need to replace the component.
2. **Backend (Lua)**: small local store (JSON) for user-defined preset link templates (name → URL pattern, e.g. `Nexus Mods → https://www.nexusmods.com/{game-slug}`), with a name→slug guesser and per-game manual override, mirroring Scope 1's override pattern.
3. **Frontend (TSX)**:
   - Patch the collapsed sidebar preview to render actual anchor tags (parse Steam's rich-text note content instead of stripping it to plain text) so links are clickable without opening the popup.
   - Add UI (toggle chips or a small menu) to insert/toggle preset template entries into a note.
4. **Test matrix**: manual link pasted by user, preset-generated link, toggling a preset off/on, very long/multiple links in one note, note with no links (make sure nothing regresses the default view).

## Suggested next step

Before writing any code: install Millennium + `-dev` Steam locally, clone `PluginTemplate`, and get a "hello world" frontend patch showing on the library page — that de-risks the whole toolchain before either scope's real logic starts. Want me to scaffold that starter plugin next?
