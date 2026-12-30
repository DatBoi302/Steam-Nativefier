--[[
	The served-code patches (Millennium rewrites Steam's own scripts as they are served). ONE list for two readers: main.lua hands it to
	Millennium, and the RPC `patch_patterns` hands the same `find` patterns to Run diagnostics (frontend/diag/checks/more.ts), so the
	check can never test a copy that has drifted. Each entry has an `id` (the check's name) besides Millennium's own find / file / transforms.
	The notes patch swaps the collapsed note preview for frontend/notePreview.tsx (BBCode links become real links).
]]
local function get_patches()
	return {
		{
			id = "notes",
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
			id = "menu",
			-- Steam 2026-12 moved this out of sp.js into a Vite chunk, and the kiosk check shrank from
			-- `!obj.prop.BKioskModeLocked()` to `!XF.BKioskModeLocked()`. The optional extra `.ident` keeps the old form working.
			find = [[!(?:[\w$]+\.)?[\w$]+\.BKioskModeLocked\(\)&&this\.BuildManageSubmenu\([\w$]+,[\w$]+,[\w$]+\),]],
			file = [[sp\.js|chunk~[0-9a-f]+\.js]],
			transforms = {
				{
					match = [[(!(?:[\w$]+\.)?[\w$]+\.BKioskModeLocked\(\))&&this\.BuildManageSubmenu\(([\w$]+),([\w$]+),([\w$]+)\),]],
					replace = [[\1&&(window.__gpeManageMenu??(m=>m))(this.BuildManageSubmenu(\2,\3,\4),\2),\1&&window.__gpeLibraryMenuItems?.(\2),]],
				},
			},
		},
		-- The overlay's Game Overview window returns nothing for a non-Steam game; let it draw for those we have
		-- achievements for (frontend/overlayAchievements.ts).
		{
			id = "overview",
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

local M = { list = get_patches() }

--- id -> find pattern, for Run diagnostics.
function M.finds()
	local out = {}
	for _, p in ipairs(M.list) do
		out[p.id] = p.find
	end
	return out
end

return M
