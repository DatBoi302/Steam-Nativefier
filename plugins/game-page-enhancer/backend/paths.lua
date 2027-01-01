--[[
	Where the plugin keeps its files. The only place that names the folder.

	<Steam>/millennium/plugins/dev.hudock.gamepageenhancer/ holds no plugin code: the plugin itself is the
	.star file NEXT TO it. Millennium's update renames the new .star over the old one and its uninstall deletes
	only that file (plugin_installer::update_star_plugin / uninstall_plugin, plugin_base_dir = the .star), so
	this folder survives both and nothing needs to move (checked 2026-12-10). If the plugin is ever shipped as
	a loose folder with a plugin.json in it, uninstall WOULD delete it: move DATA out first.

	Two kinds of content, same root today, named apart so either can move on its own:
	  DATA   the user's own files and our caches of them (json stores, achievement memory, sounds, snapshots,
	         saved covers, backups). Losing it loses something.
	  TOOLS  shipped or downloaded programs (bin/, gbe_fork/, steamless/, tools/, vhs*/ runtime and work
	         folders). Can always be downloaded again.
]]

local millennium = require("millennium")

local ID = "dev.hudock.gamepageenhancer"
local ROOT = millennium.steam_path() .. "/millennium/plugins/" .. ID

-- Test switch (Docs/tools/fresh_start.py): the folder named in this file is used instead, so a first start can be walked through beside the real data.
local mark = io.open(ROOT .. "/dev_data_folder", "rb")
if mark then
	local other = mark:read("*a")
	mark:close()
	local there = io.open(other .. "/dev_fresh_ok", "rb")
	if there then
		there:close()
		ROOT = other
	end
end

local paths = {
	ID = ID,
	DATA = ROOT,
	TOOLS = ROOT,
}

--- A file or folder inside the data folder.
function paths.data(name)
	return paths.DATA .. "/" .. name
end

--- A file or folder inside the tools folder.
function paths.tool(name)
	return paths.TOOLS .. "/" .. name
end

--- Test switch: while the marker file exists, every module (Stylizer, Goldberg emulator, Steamless) reports "not installed", so the
--- plugin looks as it does for someone who just installed it. Nothing is moved or deleted. See modules.lua.
paths.FRESH_MARKER = paths.data("dev_pretend_fresh")
function paths.pretend_fresh()
	if rawget(_G, "__gpe_fresh") == true then
		return true
	end
	local f = io.open(paths.FRESH_MARKER, "rb")
	if f then
		f:close()
		return true
	end
	return false
end

--- True for a folder that is never a game's own folder: a drive root, the Windows folder or anything inside it (a shortcut that
--- starts its game through conhost / explorer / cmd has its "game folder" in System32), and the bare roots of Program Files,
--- ProgramData and Users. Measuring or searching such a folder would walk the whole system.
function paths.is_system_dir(dir)
	local d = tostring(dir or ""):gsub('^"', ""):gsub('"$', ""):gsub("/", "\\"):gsub("\\+$", ""):lower()
	if d == "" or d:match("^%a:$") then
		return true
	end
	local win = (os.getenv("SystemRoot") or "C:\\Windows"):gsub("/", "\\"):gsub("\\+$", ""):lower()
	if d == win or d:sub(1, #win + 1) == win .. "\\" then
		return true
	end
	local tail = d:match("^%a:\\(.+)$")
	local roots = { ["program files"] = true, ["program files (x86)"] = true, ["programdata"] = true, ["users"] = true }
	return tail ~= nil and roots[tail] == true
end

return paths
