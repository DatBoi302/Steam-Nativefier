local logger     = require("logger")
local millennium = require("millennium")

require("rpc_functions")
require("firstrun") -- the installer's install_request.json (see firstrun.lua)

local function on_load()
	logger:info("Steam Nativefier loaded (Millennium " .. millennium.version() .. ")")
	pcall(function()
		require("storebrowser").cleanup() -- a store browser helper left over from before is ended
	end)
	millennium.ready()
end

local function on_unload()
	logger:info("Steam Nativefier unloaded")
end

local function on_frontend_loaded()
	logger:info("Frontend ready")
end

--[[
	DOM structure confirmed from live dumps (Docs/dom-dumps/, 2026-09-17)
	-- see "DOM findings" in Research and Rough Plan.md for full detail:

	  Native page:    AppDetailsSection.LinksSection
	                     > AppDetailsSectionContainer.RightColumnSection
	                       > Body.LinksSectionBody > Links.Panel
	                         > LinkInner (one per button)
	                           > [role=link].Anchor.Panel > .Link > .Text
	                             (button label: "Store Page" / "Community
	                             Hub" / "Discussions" / "Guides" / ...)

	  Non-Steam page: LinksSection is NOT PRESENT AT ALL (not hidden/empty
	                  -- absent). LeftColumn instead has a plain Body div
	                  with Valve's "...unavailable because it is a
	                  non-Steam game or mod" placeholder text, which is a
	                  usable anchor point for detecting a non-Steam page.

	RESOLVED (2026-09-17) by grepping Steam's own unpacked JS directly off
	disk -- C:\Program Files (x86)\Steam\steamui\chunk~2dcc5aaf7.js (same
	chunk as the Notes stuff). No need for DevTools at all for this kind
	of research: the whole client bundle sits there unminified-in-path
	(if minified-in-content) and is grep-able like any other source tree.

	Found the actual data-model function that builds the button row
	(names below are real, from the live 14MB bundle, not devtools-
	reformatted -- single letters are webpack's own minified names):

		function N(e) {
		    const {overview: t, details: r, workshopVisible: i, marketPresence: s} = e
		    ...
		    const o = function(e, t, r = {}) {
		        let {appid: i} = e;
		        ...
		        return (0, l.q3)(() => {
		            const {bWorkshopVisible: a, bMarketPresence: o} = r,
		                  l = e.BIsModOrShortcut(),          <-- THE gate
		                  c = e.app_type == C.E6;
		            c && e.optional_parent_app_id && (i = e.optional_parent_app_id);
		            const d = c && s?.HasDemoStandaloneStorePage() ? e.appid : i,
		                  m = [];
		            if (!l) {                                 <-- only builds links if NOT a shortcut
		                ... builds m = [
		                  {label: we("#AppDetails_Links_Store"), url: A.B7.BuildStoreAppURL(d, "primarylinks")},
		                  {label: we("#AppDetails_Links_Community"), link: "GameHub", appid: i},
		                  {label: we("#AppDetails_Link_Discussions"), link: "GameHubDiscussions", appid: i},
		                  {label: we("#AppDetails_Link_Guides"), link: "GameHubGuides", appid: i},
		                  ... Workshop / Market / Support, each conditionally ...
		                ]
		            }
		            return m
		        })
		    }(t, r, {...});
		    return a ? jsx(z, {links: o}) : jsx(O, {links: o, ...e});
		}

	This is a MUCH better target than trying to rebuild the button row
	ourselves: `e.BIsModOrShortcut()` is the ONE boolean gate on whether
	Steam's own link-building logic runs at all. For a non-Steam entry
	with a resolved override, we don't need to construct our own UI or
	guess Valve's click handling (confirmed by Scope 2 that guessing is
	risky) -- we just make Steam BELIEVE this shortcut is a real app with
	a real AppID, and its own existing component does the rest: same
	styling, same click behavior, same position, for free.

	The patch: wrap `e.BIsModOrShortcut()` in a check against our own
	override cache (window.__gamePageEnhancerGetOverride, populated by
	frontend/index.tsx). If there's a resolved override, reassign the
	closure's `i` (== appid used for every link below) to the override's
	real AppID and report "not a shortcut" so `if(!l)` proceeds normally.
	No override yet -> behaves exactly as before (`i` untouched, `l` is
	the real BIsModOrShortcut() result) -- fully inert until we have data.

	CAVEAT (see frontend/index.tsx comment): this only re-evaluates on
	render, so a freshly-set override may need a page revisit to show up.

	TRIED, DIDN'T WORK (2026-09-17): built the patch above, confirmed via
	Millennium's own patch-debug log that it DID find and rewrite the
	target text ("1 transform(s)") on every load, including fresh full
	Steam restarts -- but no button row ever appeared. Root cause not
	fully confirmed; suspect `(0,l.q3)(...)` is not a plain per-render
	memo but something keyed off a MobX-style dependency tracker that
	doesn't know our plain `window.__gamePageEnhancerGetOverride()` call
	is a dependency, so it may never schedule a recompute even though
	the underlying values are ready. Possible but unconfirmed; didn't
	chase further, see the actual fix below.

	PIVOTED to a proven-working pattern instead of chasing that further.
	Read the ACTUAL SOURCE of `non-steam-playtimes` (one of the plugins
	already active on this machine, at
	C:\Program Files (x86)\Steam\millennium\plugins\non-steam-playtimes\
	.millennium\Dist\index.js) -- it successfully injects into this same
	non-Steam-game page area, and does it WITHOUT ever touching the
	compiled bundle:

	  - `Millennium.findElement(doc, selector, timeout)` waits for a
	    real DOM node, then it mounts an independently-rendered React
	    tree into it via its own `createRoot(node).render(<Component/>)`
	    -- completely bypassing Steam's own React tree/memoization, so
	    none of the caching risk above applies.
	  - `beforePatch(CollectionStore, "OnAppOverviewChange", ...)` (a
	    real Millennium SDK export -- see node_modules/@steambrew/
	    starlight/.../types/sharedjscontext/utils/patcher.d.ts) hooks a
	    live method instead of editing minified text, so it can't go
	    stale when Steam ships a new build the way a byte-offset regex
	    patch can.
	  - Idempotent re-injection via a `data-nsp="..."` marker attribute
	    + `:has([data-nsp=...])` selector, so it's safe to re-run on
	    every navigation without duplicating nodes.

	Scope 1's button row now uses the same pattern -- see
	frontend/libraryLinks.tsx. No compiled-bundle patch needed for the
	button rows.

	The ONE chunk patch this plugin still uses (absorbed 2026-09-24 from the
	formerly-separate `dev.hudock.notesenhancer` plugin, along with Custom
	Link Buttons) is for the Notes preview -- unlike the link rows, DOM
	injection can't help here because the goal is changing what an EXISTING
	Steam-rendered element displays (its `children`), not adding a new one
	alongside it.

	GOT THE REAL SOURCE for the preview renderer (chunk~2dcc5aaf7.js):

		function S(e) {
		    const {note: t, overview: r} = e
		      , o = !(t.title?.length > 0)
		      , l = () => n.U.ShowGameNotesPopup((0, d.NL)(t), r.display_name, t.id)
		    return (0, i.jsx)(A.Z, {
		        className: (0, u.A)(p.NoteLink, o && p.Untitled),
		        onActivate: l,
		        children: o ? (0, m.we)("#UserGameNotes_Untitled") : t.title
		    })
		}

	`children` is literally `t.title` -- the href of any link typed into the
	note is silently dropped in the collapsed preview. `t` (`note`) already
	carries a `.content` field alongside `.title`, e.g.:
		{ id, shortcut_name, ordinal, time_created, time_modified,
		  title: "SprawlZeroGoogle",
		  content: '[p][url="https://..."]SprawlZeroGoogle[/url][/p]' }
	Content is BBCode, not HTML.

	Patch: swap `t.title` for a call into our own frontend
	(frontend/notePreview.tsx, exposed as `window.__notesEnhancerRenderPreview`
	-- kept that exact global name across the merge to avoid touching this
	regex) which parses the BBCode for `[url=...]` segments and renders real,
	clickable <a> elements instead of flattened text. Falls back to the
	original `t.title` behavior if the global isn't ready yet. CONFIRMED
	WORKING live (2026-09-17/18) -- this is the one case in this plugin where
	chunk patching, not DOM injection, is the right tool: it's rewriting what
	an existing native element renders, not adding a new element beside it.
]]
local function get_patches()
	return {
		{
			-- (Steam 2026-12 writes the key in a backtick template string: `...`)
			-- Anchored on the locale key, which is a stable string, not a
			-- generated identifier -- `\w+` covers the single-letter
			-- minified var names (`m`, `t`, etc.) which may shift between
			-- Steam client builds.
			find = [[#UserGameNotes_Untitled["'`]?\)\s*:\s*\w+\.title]],
			file = [[chunk~[0-9a-f]+\.js]],
			transforms = {
				{
					match = [[(#UserGameNotes_Untitled["'`]?\)\s*:\s*)(\w+)\.title]],
					replace = [[\1(window.__notesEnhancerRenderPreview?window.__notesEnhancerRenderPreview(\2):\2.title)]],
				},
			},
		},
		-- Our entries in Steam's game context menu, after "Manage" and under the same kiosk-mode gate, on every render of the
		-- menu (frontend/nativeMenu.tsx). If Steam's code changes and this stops matching, the DOM injection (saveLocation.ts)
		-- adds the entries as before. Idea from SteamGridDB-Millennium; the code is our own.
		{
			-- Steam 2026-12 moved this out of sp.js into a Vite chunk, and the kiosk check shrank from
			-- `!obj.prop.BKioskModeLocked()` to `!XF.BKioskModeLocked()`. The optional extra `.ident` keeps the old form working.
			find = [[!(?:[\w$]+\.)?[\w$]+\.BKioskModeLocked\(\)&&this\.BuildManageSubmenu\([\w$]+,[\w$]+,[\w$]+\),]],
			file = [[sp\.js|chunk~[0-9a-f]+\.js]],
			transforms = {
				{
					match = [[(!(?:[\w$]+\.)?[\w$]+\.BKioskModeLocked\(\))&&this\.BuildManageSubmenu\(([\w$]+),([\w$]+),([\w$]+)\),]],
					replace = [[\1&&this.BuildManageSubmenu(\2,\3,\4),\1&&window.__gpeLibraryMenuItems?.(\2),]],
				},
			},
		},
		-- The overlay's Game Overview window returns nothing for a non-Steam game; let it draw for those we have
		-- achievements for (frontend/overlayAchievements.ts).
		{
			find = [[[\w$]+\?\.BIsShortcut\(\)\?null:\(0,[\w$]+\.jsxs\)\((?:[\w$]+\.)?[\w$]+,\{strName:[`"']GameOverview]],
			file = [[sp\.js|chunk~[0-9a-f]+\.js]],
			transforms = {
				{
					match = [[([\w$]+)\?\.BIsShortcut\(\)\?null:(\(0,[\w$]+\.jsxs\)\((?:[\w$]+\.)?[\w$]+,\{strName:[`"']GameOverview)]],
					replace = [[\1?.BIsShortcut()&&!window.__gpeOverlayOverview?.(\1.appid)?null:\2]],
				},
			},
		},
	}
end

return {
	on_load = on_load,
	on_unload = on_unload,
	on_frontend_loaded = on_frontend_loaded,
	patches = get_patches(),
}
