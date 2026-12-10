--[[
	Custom icons for real Steam games. Steam has no call for this: what the library shows is the cached file
	appcache/librarycache/<appid>/<40 hex chars>.jpg, so those files are overwritten (and userdata/<id>/config/grid/<appid>_icon.png
	is written, where artwork tools look). Every file is copied to our data folder BEFORE it is first overwritten, and the copy is
	read back and compared; `reset` puts the originals back byte for byte. Nothing is deleted unless this module created it.
	Idea from SteamGridDB-Millennium (set_steam_icon); the code is our own.
]]

local json       = require("json")
local logger     = require("logger")
local millennium = require("millennium")
local base64     = require("base64")
local ok_fs, fs = pcall(require, "fs")

local M = {}

local PLUGIN_DIR = millennium.steam_path() .. "/millennium/plugins/dev.hudock.gamepageenhancer"
local BACKUP_DIR = PLUGIN_DIR .. "/steamicon_backup"
local MAX_BYTES = 2 * 1024 * 1024
local HASH_NAME = "^" .. string.rep("%x", 40) .. "%."

local function read(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local data = f:read("*a")
	f:close()
	return data
end

local function write(path, data)
	local f = io.open(path, "wb")
	if not f then
		return false
	end
	local ok = f:write(data)
	f:close()
	return ok ~= nil and read(path) == data
end

local function valid_appid(appid)
	local n = tonumber(appid)
	if not n or n <= 0 or n >= 2147483648 or n ~= math.floor(n) then
		return nil
	end
	return string.format("%d", n)
end

--- The cached icon file of a Steam game: <icon_hash>.jpg, the hash being the one Steam's app overview names.
local function cached_files(id, hash)
	local out = {}
	local dir = millennium.steam_path() .. "/appcache/librarycache/" .. id
	local ok, entries = pcall(fs.list, dir)
	if not ok or type(entries) ~= "table" then
		return out
	end
	for _, e in ipairs(entries) do
		local name = tostring(e.name)
		if name:lower() == hash .. ".jpg" then
			out[#out + 1] = { name = name, path = dir .. "/" .. name }
		end
	end
	return out
end

local function manifest_path(id)
	return BACKUP_DIR .. "/" .. id .. "/manifest.json"
end

local function load_manifest(id)
	local text = read(manifest_path(id))
	if not text then
		return nil
	end
	local ok, m = pcall(json.decode, text)
	if not ok or type(m) ~= "table" then
		return false -- there is one but it cannot be read: never overwrite it
	end
	return m
end

local function decode(b64, magic)
	if type(b64) ~= "string" or #b64 == 0 or #b64 > MAX_BYTES * 2 then
		return nil
	end
	local ok_u, utils = pcall(require, "utils")
	local data = ok_u and type(utils) == "table" and type(utils.base64_decode) == "function" and utils.base64_decode(b64) or nil
	if type(data) ~= "string" or #data == 0 then
		data = base64.decode(b64)
	end
	if type(data) ~= "string" or data:sub(1, #magic) ~= magic then
		return nil
	end
	return data
end

--- Has this plugin changed the icon of `appid`?
function M.changed(appid)
	local id = valid_appid(appid)
	return id ~= nil and read(manifest_path(id)) ~= nil
end

--- @return boolean ok, string|nil error, number|nil files written
function M.set(steamid3, appid, jpg_b64, png_b64, icon_hash)
	local id = valid_appid(appid)
	if not id then
		return false, "Not a Steam game."
	end
	local hash = tostring(icon_hash or ""):lower()
	if not (hash .. "."):match(HASH_NAME .. "$") then
		return false, "Steam has no icon on record for this game."
	end
	if not ok_fs then
		return false, "No file access."
	end
	if not tostring(steamid3 or ""):match("^%d+$") then
		return false, "Could not find your Steam account folder."
	end
	local jpg = decode(jpg_b64, "\255\216")
	local png = decode(png_b64, "\137PNG")
	if not jpg or not png then
		return false, "The picture could not be read."
	end
	local files = cached_files(id, hash)
	if #files == 0 then
		return false, "Steam has not cached an icon for this game yet. Open the library once and try again."
	end
	local manifest = load_manifest(id)
	if manifest == false then
		return false, "The backup record of this icon is damaged, so nothing was changed."
	end
	manifest = manifest or { files = {} }
	manifest.files = manifest.files or {}
	local dir = BACKUP_DIR .. "/" .. id
	pcall(fs.create_directories, dir)

	-- 1. back everything up (only the first time a file is touched: later the file holds OUR picture)
	for _, f in ipairs(files) do
		if not manifest.files[f.name] then
			local original = read(f.path)
			if not original or not write(dir .. "/" .. f.name, original) then
				return false, "Could not back up Steam's icon, so nothing was changed."
			end
			manifest.files[f.name] = true
		end
	end
	local grid_dir = millennium.steam_path() .. "/userdata/" .. steamid3 .. "/config/grid"
	pcall(fs.create_directories, grid_dir)
	local grid = grid_dir .. "/" .. id .. "_icon.png"
	if not manifest.grid then
		local existing = read(grid)
		if existing and not write(dir .. "/grid_icon.png", existing) then
			return false, "Could not back up your grid icon, so nothing was changed."
		end
		manifest.grid = { path = grid, existed = existing ~= nil }
	end
	-- 2. the record is on disk before anything is overwritten, so a crash half way can still be undone
	if not write(manifest_path(id), json.encode(manifest)) then
		return false, "Could not save the backup record, so nothing was changed."
	end

	local written = 0
	for _, f in ipairs(files) do
		if write(f.path, jpg) then
			written = written + 1
		else
			logger:warn("steamicon: could not overwrite " .. f.path)
		end
	end
	if written == 0 then
		return false, "Could not write Steam's icon files."
	end
	if write(grid, png) then
		written = written + 1
	end
	logger:info("steamicon: new icon for " .. id .. " (" .. written .. " files)")
	return true, nil, written
end

--- Puts the original files back. The backups are removed only when every one of them was restored.
--- @return boolean ok, string|nil error, number|nil files restored
function M.reset(appid)
	local id = valid_appid(appid)
	if not id then
		return false, "Not a Steam game."
	end
	local manifest = load_manifest(id)
	if not manifest then
		return false, manifest == false and "The backup record of this icon is damaged." or "This plugin has not changed this icon."
	end
	local dir = BACKUP_DIR .. "/" .. id
	local cache = millennium.steam_path() .. "/appcache/librarycache/" .. id
	local restored, failed = 0, 0
	for name in pairs(manifest.files or {}) do
		local safe = tostring(name):match(HASH_NAME .. "%a+$") and name
		local original = safe and read(dir .. "/" .. safe)
		if original and write(cache .. "/" .. safe, original) then
			restored = restored + 1
		else
			failed = failed + 1
		end
	end
	local grid = manifest.grid
	if grid and type(grid.path) == "string" then
		if grid.existed then
			local original = read(dir .. "/grid_icon.png")
			if original and write(grid.path, original) then
				restored = restored + 1
			else
				failed = failed + 1
			end
		elseif read(grid.path) and not os.remove(grid.path) then
			failed = failed + 1
		end
	end
	if failed > 0 then
		return false, "Could not restore " .. failed .. " file(s); the backups are kept.", restored
	end
	for name in pairs(manifest.files or {}) do
		os.remove(dir .. "/" .. name)
	end
	os.remove(dir .. "/grid_icon.png")
	os.remove(manifest_path(id))
	logger:info("steamicon: restored " .. id .. " (" .. restored .. " files)")
	return true, nil, restored
end

return M
