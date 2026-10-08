local logger     = require("logger")
local millennium = require("millennium")

require("rpc_functions")

local function on_load()
	logger:info("Library Notes Enhancer loaded (Millennium " .. millennium.version() .. ")")
	millennium.ready()
end

local function on_unload()
	logger:info("Library Notes Enhancer unloaded")
end

local function on_frontend_loaded()
	logger:info("Frontend ready")
end

--[[
	DOM structure confirmed from live dumps (Docs/dom-dumps/, 2026-09-17)
	-- see "DOM findings" in Research and Rough Plan.md for full detail:

	  Identical on native AND non-Steam pages:
	    AppDetailsSection ("Notes" header)
	      > AppDetailsSectionContainer.RightColumnSection > Body
	        > NoteLink.Panel[role=button]   -- already flattened to plain
	          text (title, or first line of content); this whole div is
	          one big click target that opens the popout editor.
	        > "New Note" button (shown instead of NoteLink when no note exists)

	  Popout editor confirmed to use ProseMirror; a real inserted link is
	  a genuine anchor: <a href="..." class="BB_Link">text</a> inside
	  <p class="pm_paragraph">. Likely BBCode ([url=...]text[/url])
	  under the hood, rendered to that HTML by the editor.

	GOT THE REAL SOURCE for the preview renderer (not just DOM) --
	chunk~2dcc5aaf7.js, contenthash 7e9d063cfb819cd56045, archived at
	Docs/js-snippets/notes-section-chunk.txt:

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

	THE patch target: `children` is literally `t.title` (or the
	localized "Untitled" string) -- nothing richer, confirmed by the
	captured example rendering the link's plain display text with the
	href silently dropped.

	RESOLVED (2026-09-17, live console check -- see plan doc): `note`
	(`t`) already carries a `.content` field alongside `.title`, e.g.:
		{ id, shortcut_name, ordinal, time_created, time_modified,
		  title: "SprawlZeroGoogle",
		  content: '[p][url="https://..."]SprawlZeroGoogle[/url][/p]' }
	Content is BBCode, not HTML. No extra RPC needed -- everything the
	patch needs is already in the props `S(e)` receives.

	Patch below: swap `t.title` for a call into our own frontend
	(frontend/notePreview.tsx, exposed as `window.__notesEnhancerRenderPreview`)
	which parses the BBCode for `[url=...]` segments and renders real,
	clickable <a> elements instead of flattened text. Falls back to the
	original `t.title` behavior if the global isn't ready yet.

	UNTESTED -- needs a real `bun run build` + Steam UI reload to confirm
	the regex actually matches the live (non-pretty-printed) bundle and
	that the patch doesn't break anything else in this chunk.
]]
local function get_patches()
	return {
		{
			-- Anchored on the locale key, which is a stable string, not a
			-- generated identifier -- `\w+` covers the single-letter
			-- minified var names (`m`, `t`, etc.) which may shift between
			-- Steam client builds.
			find = [[#UserGameNotes_Untitled["']?\)\s*:\s*\w+\.title]],
			file = [[chunk~[0-9a-f]+\.js]],
			transforms = {
				{
					match = [[(#UserGameNotes_Untitled["']?\)\s*:\s*)(\w+)\.title]],
					replace = [[\1(window.__notesEnhancerRenderPreview?window.__notesEnhancerRenderPreview(\2):\2.title)]],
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
