--[[
	Every file access of the backend takes a path in any alphabet. Loaded first (main.lua); the other modules just use `io`, `os` and `fs`.

	Lua's `io` / `os` and Millennium's `fs` read a path in the Windows ANSI code page, while paths from Steam, the stores and the frontend
	are UTF-8: "C:\Juegos\Civilízame" was never found. Here the path arguments are converted on the way in. Letters the code page does not
	have (Japanese on a western Windows) go through Windows' wide functions.
	Plain ASCII paths pass straight through.
]]

local text = require("text")
local ok_fs, fs = pcall(require, "fs")

local M = {}
local raw_exists = ok_fs and fs.exists or function() return false end

local function raw_there(p)
	local ok, r = pcall(raw_exists, p)
	return ok and r and true or false
end

--- True for a path the ANSI code page cannot spell, so only the wide functions reach it.
local function only_wide(path)
	if type(path) ~= "string" or not path:find("[\128-\255]") then
		return false
	end
	local u = text.to_utf8(path)
	return text.to_acp(u) == u
end

--- The path as the ANSI functions take it.
local function native(path)
	if type(path) ~= "string" or not path:find("[\128-\255]") then
		return path
	end
	local u = text.to_utf8(path)
	local a = text.to_acp(u)
	-- a file an earlier version wrote under the garbled name stays reachable, and so does its folder
	if a ~= path and not raw_there(a) then
		local up_a, up_p = a:match("^(.+)[/\\][^/\\]+[/\\]*$"), path:match("^(.+)[/\\][^/\\]+[/\\]*$")
		if raw_there(path) or (up_a and up_p and not raw_there(up_a) and raw_there(up_p)) then
			return path
		end
	end
	return a
end
M.native = native

local function special(path)
	return type(path) == "string" and path:find("[\128-\255]") ~= nil
end

local function wrap(owner, name, paths)
	local raw = owner[name]
	if type(raw) ~= "function" then
		return
	end
	owner[name] = function(a, b, ...)
		return raw(native(a), paths == 2 and native(b) or b, ...)
	end
end

if not rawget(_G, "GPE_WIDE_PATHS") then
	GPE_WIDE_PATHS = true
	local io_open = io.open
	io.open = function(path, mode)
		if only_wide(path) then
			return text.open(path, mode or "r")
		end
		return io_open(native(path), mode or "r")
	end
	local os_remove, os_rename = os.remove, os.rename
	os.remove = function(path)
		if only_wide(path) then
			if text.remove(path) then
				return true
			end
			return nil, path .. ": could not be deleted"
		end
		return os_remove(native(path))
	end
	os.rename = function(from, to)
		if only_wide(from) or only_wide(to) then
			if text.rename(from, to) then
				return true
			end
			return nil, tostring(from) .. ": could not be renamed"
		end
		return os_rename(native(from), native(to))
	end
	if ok_fs then
		for _, name in ipairs({ "remove", "remove_all", "file_size" }) do
			wrap(fs, name, 1)
		end
		wrap(fs, "rename", 2)
		wrap(fs, "copy", 2)

		-- These ask Windows directly and keep Millennium's versions for when that is impossible (no FFI). Not only for the letters: in
		-- Millennium's listing one file name outside the code page makes the whole folder unreadable.
		local is_directory, create, list, written = fs.is_directory, fs.create_directories, fs.list, fs.last_write_time
		fs.exists = function(path)
			local attr = text.attributes(path)
			if attr == nil then
				return raw_exists(native(path))
			end
			return attr ~= false or (special(path) and raw_there(native(path)))
		end
		fs.is_directory = function(path)
			local attr = text.attributes(path)
			if attr == nil then
				return is_directory(native(path))
			end
			return attr ~= false and math.floor(attr / 16) % 2 == 1
		end
		fs.last_write_time = function(path)
			local t = text.written(path)
			if t == nil then
				return written(native(path))
			end
			return t or nil
		end
		fs.create_directories = function(path)
			return text.make_folders(path) or create(native(path))
		end
		fs.list = function(path)
			local entries = text.list(path)
			if entries == nil then
				return list(native(path))
			end
			return entries or nil
		end
	end
end

return M
