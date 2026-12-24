--[[
	The folder a game's Workshop items are in. Steam keeps them in <library>/steamapps/workshop/content/<appid>, in any of its libraries; a copy of
	the game from elsewhere keeps its mods in a folder of its own, so the usual names inside the game's folder are tried too. Only folders that
	exist are returned.
]]

local fs = require("fs")
local millennium = require("millennium")

local M = {}

local OWN = { "steamapps/workshop/content", "workshop", "mods", "addons", "usermods", "custom_maps", "gamedata/mods" }

local function is_dir(p)
	local ok, r = pcall(fs.is_directory, p)
	return ok and r and true or false
end

local function libraries()
	local steam = millennium.steam_path():gsub("\\", "/"):gsub("/+$", "")
	local out, seen = { steam }, { [steam:lower()] = true }
	local f = io.open(steam .. "/steamapps/libraryfolders.vdf", "rb")
	if f then
		for p in (f:read("*a") or ""):gmatch('"path"%s+"([^"]+)"') do
			p = p:gsub("\\+", "/"):gsub("/+$", "")
			if not seen[p:lower()] then
				seen[p:lower()] = true
				out[#out + 1] = p
			end
		end
		f:close()
	end
	return out
end

M.libraries = libraries

function M.find(appid, dir)
	local out, seen = {}, {}
	local function add(p, source)
		if not seen[p:lower()] and is_dir(p) then
			seen[p:lower()] = true
			out[#out + 1] = { path = p, kind = "folder", source = source }
		end
	end
	if appid > 0 then
		for _, lib in ipairs(libraries()) do
			add(lib .. "/steamapps/workshop/content/" .. string.format("%.0f", appid), "Steam Workshop")
		end
	end
	dir = dir:gsub("\\", "/"):gsub("/+$", "")
	if dir:match("^%a:/.") then
		for _, name in ipairs(OWN) do
			add(dir .. "/" .. name, "Guess")
		end
	end
	return out
end

return M
