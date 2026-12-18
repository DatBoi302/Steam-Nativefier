--[[
	Which game engine a game folder belongs to, from the files in it (read-only, a handful of directory listings). Used by the launch-option chips
	of the game's Page Settings: a Unity game gets Unity's flags, an Unreal game Unreal's, and so on. A guess, never more than the names of files.
]]

local ok_fs, fs = pcall(require, "fs")

local M = {}

local function norm(p)
	return (tostring(p or ""):gsub("\\", "/"):gsub("/+", "/"):gsub('^"', ""):gsub('"$', ""))
end

local function exists(p)
	local ok, r = pcall(fs.exists, require("text").to_acp(p))
	return ok and r and true or false
end

local function list(dir)
	local ok, entries = pcall(fs.list, require("text").to_acp(dir))
	local out = {}
	if ok and type(entries) == "table" then
		for _, e in ipairs(entries) do
			out[#out + 1] = { name = tostring(e.name), dir = e.is_directory and true or false }
		end
	end
	return out
end

--- The engines found in `dir` (and one level below it), most certain first. Returns a list of ids: unity, unreal, godot, source, gamemaker, electron, renpy, java.
function M.detect(dir)
	dir = norm(dir):gsub("/+$", "")
	if not ok_fs or dir == "" or not dir:match("^%a:/") or dir:find("..", 1, true) then
		return {}
	end
	local top = list(dir)
	local found, seen = {}, {}
	local function add(id)
		if not seen[id] then
			seen[id] = true
			found[#found + 1] = id
		end
	end
	local subdirs = {}
	for _, e in ipairs(top) do
		local n = e.name:lower()
		if e.dir then
			subdirs[#subdirs + 1] = e.name
			if n:sub(-5) == "_data" and (exists(dir .. "/" .. e.name .. "/globalgamemanagers") or exists(dir .. "/" .. e.name .. "/Managed") or exists(dir .. "/" .. e.name .. "/data.unity3d") or exists(dir .. "/" .. e.name .. "/il2cpp_data")) then
				add("unity")
			elseif n == "monobleedingedge" then
				add("unity")
			elseif n == "engine" or n == "content" and exists(dir .. "/Content/Paks") then
				add("unreal")
			elseif n == "renpy" then
				add("renpy")
			end
		else
			if n == "unityplayer.dll" then
				add("unity")
			elseif n:sub(-4) == ".pck" then
				add("godot")
			elseif n == "data.win" then
				add("gamemaker")
			elseif n == "gameinfo.txt" or n == "hl2.exe" then
				add("source")
			elseif n:sub(-13) == "-win64-shipping.exe" or n:sub(-17) == "-win64-shipping.exe" then
				add("unreal")
			elseif n == "chrome_100_percent.pak" or n == "resources.pak" or n == "libegl.dll" then
				add("electron")
			elseif n:sub(-4) == ".jar" then
				add("java")
			end
		end
	end
	-- one level down: Unreal keeps its exe in <Game>/Binaries/Win64, Source mods keep gameinfo.txt in the mod folder, Electron its code in resources/app.asar
	for i, sub in ipairs(subdirs) do
		if i > 24 then
			break
		end
		if exists(dir .. "/" .. sub .. "/Binaries/Win64") then
			add("unreal")
		end
		if exists(dir .. "/" .. sub .. "/gameinfo.txt") then
			add("source")
		end
	end
	if exists(dir .. "/resources/app.asar") or exists(dir .. "/resources/app") then
		add("electron")
	end
	if exists(dir .. "/Binaries/Win64") or exists(dir .. "/../Engine/Binaries") then
		add("unreal")
	end
	return found
end

return M
