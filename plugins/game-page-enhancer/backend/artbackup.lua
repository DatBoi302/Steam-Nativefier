--[[
	Backup of the user's custom artwork.

	Where it lives: Steam keeps every custom picture (capsule, wide capsule, hero, logo, icon, and the logo positions as `<appid>.json`) as a plain
	file in `userdata/<id>/config/grid`. That folder is the only copy: this plugin's JSON export holds records about the art, never the pictures.

	What this module does: keeps a mirror of that folder, `<root>/current/<file>`, plus `<root>/manifest.json` (size and write time of each file as it
	was copied). A file that is new or changed since is copied again; the version it replaces moves to `<root>/history/<timestamp>/` first, so an
	artwork that was overwritten (by another tool, by Apply, by Steam) is still there. Nothing is ever deleted from the mirror, and the grid folder is
	only ever written by `restore`, which puts files back and never deletes anything. Also copied as a reference: `shortcuts.vdf` (the list of
	non-Steam games), to `<root>/extras/`; it is never restored automatically (Steam must be closed for that).

	The work is done in small slices (`scan` lists what is to do, `copy` does a few files per call) because the backend is single threaded and the
	folder is large.
]]

local json       = require("json")
local logger     = require("logger")
local millennium = require("millennium")
local store      = require("store")

local ok_fs, fs = pcall(require, "fs")

local M = {}

local PLUGIN_DIR = require("paths").DATA
local EXTS = { png = true, jpg = true, jpeg = true, webp = true, ico = true, json = true }
local SLICE_BYTES, SLICE_FILES = 24 * 1024 * 1024, 60

local function norm(p)
	return (tostring(p or ""):gsub("\\", "/"):gsub("/+", "/"))
end

local function exists(p)
	local ok, r = pcall(fs.exists, p)
	return ok and r and true or false
end

local function mkdirs(path)
	if ok_fs then
		pcall(fs.create_directories, path)
	end
	return exists(path)
end

local function grid_dir(id3)
	local k = tostring(id3 or ""):match("^%d+$")
	return k and (millennium.steam_path() .. "/userdata/" .. k .. "/config/grid") or nil
end

--- A file name that may be copied: a plain name (no folders) of a picture / json file (not the short-lived cover previews of the art studio).
local function sane_name(n)
	n = tostring(n or "")
	local ext = n:match("%.(%w+)$")
	return n ~= "" and not n:find("[/\\:]") and not n:find("..", 1, true) and not n:find("^gpe_prev_") and ext ~= nil and EXTS[ext:lower()] == true
end

--- The backup folder: the default one inside the plugin folder, or the folder the user chose (used as it is).
local function root_of(extra)
	extra = norm(extra):gsub("/+$", "")
	if extra == "" then
		return PLUGIN_DIR .. "/artwork_backup"
	end
	local steam = norm(millennium.steam_path()):gsub("/+$", ""):lower()
	if not extra:match("^%a:/") or extra:find("..", 1, true) or extra:lower():find("/userdata", 1, true) or extra:lower() == steam then
		return nil
	end
	return extra
end

local function read_all(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local b = f:read("*a")
	f:close()
	return b
end

local function load_manifest(root)
	-- only the .tmp is there: Steam ended between the two steps of the last save (store.lua put)
	local ok, m = pcall(json.decode, read_all(root .. "/manifest.json") or read_all(root .. "/manifest.json.tmp") or "null")
	if not ok or type(m) ~= "table" or type(m.files) ~= "table" then
		return { files = {}, last = 0 }
	end
	return m
end

local function save_manifest(root, m)
	return store.put(root .. "/manifest.json", json.encode(m))
end

local function file_size(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local n = f:seek("end")
	f:close()
	return n
end

local function mtime(path)
	local ok, t = pcall(fs.last_write_time, path)
	return ok and tonumber(t) or 0
end

--- Chunked copy (the biggest files are tens of MB). Returns ok, bytes | error.
local function copy_file(src, dst)
	local fi = io.open(src, "rb")
	if not fi then
		return false, "cannot read"
	end
	local fo = io.open(dst, "wb")
	if not fo then
		fi:close()
		return false, "cannot write"
	end
	local total = 0
	while true do
		local chunk = fi:read(1024 * 1024)
		if not chunk then
			break
		end
		if not fo:write(chunk) then
			fi:close()
			fo:close()
			return false, "disk full?"
		end
		total = total + #chunk
	end
	fi:close()
	fo:close()
	if file_size(dst) ~= total then
		return false, "size mismatch"
	end
	return true, total
end

--- Do the two files hold the same?
local function same(a, b)
	local size = file_size(a)
	if not size or size ~= file_size(b) then
		return false
	end
	local fa, fb = io.open(a, "rb"), io.open(b, "rb")
	local equal = fa ~= nil and fb ~= nil
	while equal do
		local x, y = fa:read(1024 * 1024), fb:read(1024 * 1024)
		equal = x == y
		if not x then
			break
		end
	end
	if fa then
		fa:close()
	end
	if fb then
		fb:close()
	end
	return equal
end

--- Copies beside `dst` first and swaps it in once it is whole: a full disk never leaves half a picture in its place.
--- `keep`: where the file that is replaced goes; without it, it is gone.
local function swap_in(src, dst, keep)
	local part = dst .. ".part"
	local good, n = copy_file(src, part)
	if good and exists(dst) then
		if keep then
			os.remove(keep)
			good = os.rename(dst, keep)
		else
			good = os.remove(dst)
		end
		n = good and n or "the old file is in use"
	end
	if good then
		good = os.rename(part, dst)
		n = good and n or "cannot write"
	end
	if not good then
		os.remove(part)
		if keep and not exists(dst) and exists(keep) then
			os.rename(keep, dst)
		end
		return false, n
	end
	return true, n
end

local function stamp()
	return os.date("%Y%m%d-%H%M%S")
end

--- What is there to do: the files of the grid folder that are new or changed since the last copy, and totals.
---@return table { ok, root?, files, bytes, todo = { { name, size } }, new, changed, last, error? }
function M.scan(id3, extra)
	local gd, root = grid_dir(id3), root_of(extra)
	if not root then
		return { ok = false, error = "That backup location is not allowed: it has to be a full path such as F:/Backups, and not Steam's own folder" }
	end
	if not ok_fs or not gd then
		return { ok = false, error = "no folder to copy" }
	end
	local ok, entries = pcall(fs.list, gd)
	if not ok or type(entries) ~= "table" then
		return { ok = false, error = "Steam's artwork folder could not be read" }
	end
	local man = load_manifest(root)
	local out = { ok = true, root = root, files = 0, bytes = 0, todo = {}, new = 0, changed = 0, last = man.last or 0 }
	for _, e in ipairs(entries) do
		local name = tostring(e.name)
		if not e.is_directory and sane_name(name) then
			local size = tonumber(e.size) or 0
			out.files = out.files + 1
			out.bytes = out.bytes + size
			local rec = man.files[name]
			local t = mtime(gd .. "/" .. name)
			if not rec or file_size(root .. "/current/" .. name) ~= rec.size then -- never copied, or the copy is gone or damaged
				out.new = out.new + 1
				out.todo[#out.todo + 1] = { name = name, size = size }
			elseif rec.size ~= size or rec.mtime ~= t then
				out.changed = out.changed + 1
				out.todo[#out.todo + 1] = { name = name, size = size }
			end
		end
	end
	return out
end

--- Copies some of the files named in `names` (stops after a slice's worth). Returns how many were done so the caller can ask again for the rest.
---@param names string[]
---@return table { ok, done (count of names handled, from the start), copied, bytes, failed = { name }, error? }
function M.copy(id3, extra, names)
	local gd, root = grid_dir(id3), root_of(extra)
	if not ok_fs or not gd or not root or type(names) ~= "table" then
		return { ok = false, error = "no folder to copy" }
	end
	if not mkdirs(root .. "/current") then
		return { ok = false, error = "could not create the backup folder" }
	end
	local man = load_manifest(root)
	local hist
	local done, copied, bytes, failed = 0, 0, 0, {}
	for _, name in ipairs(names) do
		if bytes >= SLICE_BYTES or done >= SLICE_FILES then
			break
		end
		done = done + 1
		if sane_name(name) and exists(gd .. "/" .. name) then
			local src, dst = gd .. "/" .. name, root .. "/current/" .. name
			local good, n
			if same(src, dst) then -- only its date is new, or the record was lost: nothing to copy, nothing for the history
				good, n = true, file_size(dst)
			elseif exists(dst) then
				hist = hist or (root .. "/history/" .. stamp())
				if mkdirs(hist) then
					good, n = swap_in(src, dst, hist .. "/" .. name)
				else
					good, n = false, "could not keep the older copy"
				end
			else
				good, n = swap_in(src, dst)
			end
			if good then
				man.files[name] = { size = n, mtime = mtime(gd .. "/" .. name), at = os.time() }
				copied = copied + 1
				bytes = bytes + n
			else
				failed[#failed + 1] = name .. " (" .. tostring(n) .. ")"
			end
		end
	end
	save_manifest(root, man)
	return { ok = #failed == 0, done = done, copied = copied, bytes = bytes, failed = failed }
end

--- Closes a backup run: copies shortcuts.vdf as a reference and stamps the time.
function M.finish(id3, extra)
	local root = root_of(extra)
	local k = tostring(id3 or ""):match("^%d+$")
	if not root or not k then
		return { ok = false }
	end
	local man = load_manifest(root)
	man.last = os.time()
	save_manifest(root, man)
	if mkdirs(root .. "/extras") then
		local src = millennium.steam_path() .. "/userdata/" .. k .. "/config/shortcuts.vdf"
		local dst = root .. "/extras/shortcuts.vdf"
		if exists(src) and not same(src, dst) then
			if exists(dst) then
				local h = root .. "/history/" .. stamp()
				if mkdirs(h) then
					os.rename(dst, h .. "/shortcuts.vdf")
				end
			end
			swap_in(src, dst)
		end
	end
	local n, b = 0, 0
	for _, rec in pairs(man.files) do
		n = n + 1
		b = b + (tonumber(rec.size) or 0)
	end
	return { ok = true, files = n, bytes = b, last = man.last, root = root }
end

--- What the last backup into this place holds.
function M.status(extra)
	local root = root_of(extra)
	if not root or not exists(root .. "/manifest.json") then
		return { exists = false, root = root }
	end
	local man = load_manifest(root)
	local n, b = 0, 0
	for _, rec in pairs(man.files) do
		n = n + 1
		b = b + (tonumber(rec.size) or 0)
	end
	return { exists = n > 0, root = root, files = n, bytes = b, last = man.last or 0 }
end

--- Every file a backup holds, as paths under its folder.
local function held(root)
	local out = {}
	local function add(sub)
		local ok, l = pcall(fs.list, root .. "/" .. sub)
		for _, e in ipairs(ok and type(l) == "table" and l or {}) do
			local name = tostring(e.name)
			if not e.is_directory and (sane_name(name) or name == "shortcuts.vdf") then
				out[#out + 1] = sub .. "/" .. name
			end
		end
	end
	add("current")
	add("extras")
	local ok, l = pcall(fs.list, root .. "/history")
	for _, e in ipairs(ok and type(l) == "table" and l or {}) do
		if e.is_directory and tostring(e.name):match("^[%w%-]+$") then
			add("history/" .. tostring(e.name))
		end
	end
	table.sort(out)
	return out
end

--- Copies a whole backup (also pictures Steam no longer has, and the history) into another folder: a slice per call, from `start`. Every file is
--- read back. What is there already stays, and the old folder is never touched. The record goes last: half a backup is not taken for one.
---@return table { ok, next, total, copied, failed = { name }, error? }
function M.carry(from, to, start)
	local a, b = root_of(from), root_of(to)
	if not ok_fs or not a or not b then
		return { ok = false, error = "That folder cannot be used" }
	end
	if a:lower() == b:lower() or not exists(a .. "/manifest.json") then
		return { ok = true, next = 0, total = 0, copied = 0, failed = {} }
	end
	local list = held(a)
	local at, copied, bytes, failed = tonumber(start) or 0, 0, 0, {}
	local n = 0
	while at < #list and bytes < SLICE_BYTES and n < SLICE_FILES do
		at, n = at + 1, n + 1
		local rel = list[at]
		local src, dst = a .. "/" .. rel, b .. "/" .. rel
		if not exists(dst) then
			local good, size = false, "could not create the folder"
			if mkdirs((dst:gsub("/[^/]*$", ""))) then
				good, size = swap_in(src, dst)
			end
			if good and same(src, dst) then
				copied, bytes = copied + 1, bytes + size
			else
				failed[#failed + 1] = rel .. " (" .. tostring(size) .. ")"
				break
			end
		end
	end
	if #failed == 0 and at >= #list then
		local old, new = load_manifest(a), load_manifest(b)
		for name, rec in pairs(old.files) do
			if not new.files[name] and file_size(b .. "/current/" .. name) == rec.size then
				new.files[name] = rec
			end
		end
		new.last = math.max(tonumber(new.last) or 0, tonumber(old.last) or 0)
		mkdirs(b)
		save_manifest(b, new)
	end
	return { ok = #failed == 0, next = at, total = #list, copied = copied, failed = failed, error = failed[1] }
end

--- Files of the backup that are gone from Steam's folder (`missing`) or differ from the copy (`differ`, by size), to restore.
function M.restore_scan(id3, extra)
	local gd, root = grid_dir(id3), root_of(extra)
	if not ok_fs or not gd or not root or not exists(root .. "/manifest.json") then
		return { ok = false, error = "no backup there" }
	end
	local man = load_manifest(root)
	local out = { ok = true, missing = {}, differ = {}, total = 0 }
	for name, rec in pairs(man.files) do
		if sane_name(name) and exists(root .. "/current/" .. name) then
			out.total = out.total + 1
			local live = file_size(gd .. "/" .. name)
			if not live then
				out.missing[#out.missing + 1] = name
			elseif live ~= rec.size then
				out.differ[#out.differ + 1] = name
			end
		end
	end
	table.sort(out.missing)
	table.sort(out.differ)
	return out
end

--- Puts files of the backup back into Steam's folder (a slice per call, like `copy`). The file that is replaced is copied to `<root>/history/` first.
---@param names string[]
function M.restore(id3, extra, names)
	local gd, root = grid_dir(id3), root_of(extra)
	if not ok_fs or not gd or not root or type(names) ~= "table" or not exists(gd) then
		return { ok = false, error = "no folder to restore into" }
	end
	local hist
	local man = load_manifest(root)
	local done, restored, bytes, failed = 0, 0, 0, {}
	for _, name in ipairs(names) do
		if bytes >= SLICE_BYTES or done >= SLICE_FILES then
			break
		end
		done = done + 1
		local src = root .. "/current/" .. name
		if sane_name(name) and exists(src) then
			local dst = gd .. "/" .. name
			local safe, rec = true, man.files[name]
			local broken = rec and file_size(src) ~= rec.size
			if not broken and exists(dst) then
				hist = hist or (root .. "/history/" .. stamp() .. "-before-restore")
				safe = mkdirs(hist) and copy_file(dst, hist .. "/" .. name)
			end
			if broken then
				failed[#failed + 1] = name .. " (the copy is damaged)"
			elseif safe then
				local good, n = swap_in(src, dst)
				if good then
					if rec then
						rec.mtime = mtime(dst) -- the same picture, so not "changed" at the next backup
					end
					restored = restored + 1
					bytes = bytes + n
				else
					failed[#failed + 1] = name .. " (" .. tostring(n) .. ")"
				end
			else
				failed[#failed + 1] = name .. " (could not keep the current file)"
			end
		end
	end
	if restored > 0 then
		save_manifest(root, man)
	end
	return { ok = #failed == 0, done = done, restored = restored, bytes = bytes, failed = failed }
end

return M
