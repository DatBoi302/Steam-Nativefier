--[[
	Automatic copies of this plugin's settings backup (the JSON the Settings page can also download): written into a folder, the newest ones are
	kept. The frontend builds the content (it holds the settings); this module only validates the place and the name, writes, lists, reads and prunes.
]]

local logger     = require("logger")
local millennium = require("millennium")

local ok_fs, fs = pcall(require, "fs")

local M = {}

local PLUGIN_DIR = require("paths").DATA
local PREFIX, KEEP = "steam-nativefier-settings-", 20

local function norm(p)
	return (tostring(p or ""):gsub("\\", "/"):gsub("/+", "/"))
end

local function exists(p)
	local ok, r = pcall(fs.exists, p)
	return ok and r and true or false
end

--- The folder: the default one in the plugin folder, or the folder the user chose (an absolute path; never inside Steam's own userdata).
local function dir_of(folder)
	folder = norm(folder):gsub("/+$", "")
	if folder == "" then
		return PLUGIN_DIR .. "/settings_backups"
	end
	local steam = norm(millennium.steam_path()):gsub("/+$", ""):lower()
	if not folder:match("^%a:/") or folder:find("..", 1, true) or folder:lower():find("/userdata", 1, true) or folder:lower() == steam then
		return nil
	end
	return folder
end

local function sane_name(n)
	n = tostring(n or "")
	return n:sub(1, #PREFIX) == PREFIX and n:match("^[%w%-_]+%.json$") ~= nil
end

local function list_names(dir)
	local ok, entries = pcall(fs.list, dir)
	local out = {}
	if ok and type(entries) == "table" then
		for _, e in ipairs(entries) do
			local name = tostring(e.name)
			if not e.is_directory and sane_name(name) then
				out[#out + 1] = { name = name, size = tonumber(e.size) or 0 }
			end
		end
	end
	table.sort(out, function(a, b)
		return a.name > b.name
	end)
	return out
end

--- Writes one backup file (name is `steam-nativefier-settings-<stamp>.json`) and keeps only the newest ones.
function M.write(folder, name, content)
	local dir = dir_of(folder)
	if not ok_fs or not dir or not sane_name(name) or type(content) ~= "string" or content == "" then
		return { ok = false, error = "no valid folder or name" }
	end
	pcall(fs.create_directories, dir)
	if not exists(dir) then
		return { ok = false, error = "could not create the folder" }
	end
	local f = io.open(dir .. "/" .. name, "wb")
	if not f then
		return { ok = false, error = "could not write the file" }
	end
	local wrote = f:write(content)
	if not f:close() or not wrote then -- (a full drive often shows only at closing)
		os.remove(dir .. "/" .. name) -- half a backup must not count as the newest one
		return { ok = false, error = "disk full?" }
	end
	local names = list_names(dir)
	for i = KEEP + 1, #names do
		os.remove(dir .. "/" .. names[i].name)
	end
	return { ok = true, dir = dir, name = name, kept = math.min(#names, KEEP) }
end

--- The backups in a folder, newest first.
function M.list(folder)
	local dir = dir_of(folder)
	if not ok_fs or not dir then
		return { ok = false, error = "no valid folder", files = {} }
	end
	return { ok = true, dir = dir, files = list_names(dir) }
end

--- The text of one backup file.
function M.read(folder, name)
	local dir = dir_of(folder)
	if not dir or not sane_name(name) then
		return { ok = false, error = "no valid folder or name" }
	end
	local f = io.open(dir .. "/" .. name, "rb")
	if not f then
		return { ok = false, error = "could not read the file" }
	end
	local body = f:read("*a")
	f:close()
	return { ok = true, content = body }
end

--- Copies (or moves) every backup of one folder into another, then keeps only the newest ones there.
function M.transfer(from_folder, to_folder, mode)
	local a, b = dir_of(from_folder), dir_of(to_folder)
	if not ok_fs or not a or not b or a == b then
		return { ok = false, error = "no valid folders" }
	end
	pcall(fs.create_directories, b)
	if not exists(b) then
		return { ok = false, error = "could not create the folder" }
	end
	local n, failed = 0, 0
	for _, e in ipairs(list_names(a)) do
		local src = io.open(a .. "/" .. e.name, "rb")
		if src then
			local body = src:read("*a")
			src:close()
			local to = b .. "/" .. e.name
			local dst = body and io.open(to, "wb")
			if dst then
				dst:write(body)
				dst:close()
			end
			local back = dst and io.open(to, "rb") -- a full drive often shows only now
			local good = back and back:read("*a") == body
			if back then
				back:close()
			end
			if good then
				n = n + 1
				if mode == "move" then
					os.remove(a .. "/" .. e.name)
				end
			else
				failed = failed + 1
			end
		else
			failed = failed + 1
		end
	end
	local names = list_names(b)
	for i = KEEP + 1, #names do
		os.remove(b .. "/" .. names[i].name)
	end
	return { ok = failed == 0, count = n, failed = failed, error = failed > 0 and (failed .. " could not be copied") or nil }
end

return M
