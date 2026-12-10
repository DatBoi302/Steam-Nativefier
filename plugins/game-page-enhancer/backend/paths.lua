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

return paths
