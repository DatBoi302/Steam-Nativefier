--[[
	Links that start something on this PC: a program, a script, a shortcut, any file or folder, handed to Windows like a double click in Explorer.

	A link's address is then `"C:\path\file.exe" arguments`. Only what is saved as a link can be started: the window names the link, the path is read here.
	Explorer starts it (`itch.shell_open`): everything started below Steam ends when Steam closes or this plugin is loaded again, a mod manager in the
	middle of its work too. Explorer also takes shortcuts, scripts and documents, and lets Windows ask when a program wants administrator rights.
]]

local M = {}

--- The path and the arguments of a link's address; nil when it is no file.
function M.split(address)
	local s = tostring(address or "")
	local path, args = s:match('^"([^"%c]+)"%s*([^%c]*)$')
	if not path or not (path:match("^%a:[\\/]") or path:match("^\\\\[^\\]")) then
		return nil
	end
	return (path:gsub("/", "\\")), args
end

local function exists(path)
	local ok, fs = pcall(require, "fs")
	local okk, there = pcall(function() return fs.exists(require("text").to_acp(path)) end)
	return not ok or not okk or there and true or false
end

--- Starts a link's file, or (`folder`) opens the folder it is in. { ok, error }
function M.open(address, folder)
	local path, args = M.split(address)
	if not path then
		return { ok = false, error = "this link is no file" }
	end
	if not exists(path) then
		return { ok = false, error = "the file is gone" }
	end
	local dir = path:match("^(.*\\)[^\\]+$") or path
	if require("itch").shell_open(folder and dir or path, folder and "" or args, dir) then
		return { ok = true }
	end
	return { ok = false, error = "Windows did not open it" }
end

--- The icon of a link's file as base64 of a PNG, "" without one. Kept on disk, made again when the file changed.
function M.icon(address)
	local path = M.split(address)
	if not path or not exists(path) then
		return ""
	end
	local fs = require("fs")
	local dir = require("paths").data("icons")
	pcall(fs.create_directories, dir)
	local sum = 5381
	for i = 1, #path do
		sum = (sum * 33 + path:lower():byte(i)) % 4294967296
	end
	local okt, t = pcall(fs.last_write_time, require("text").to_acp(path))
	local png = (dir .. "\\link_" .. string.format("%08x_%.0f", sum, okt and tonumber(t) or 0) .. ".png"):gsub("/", "\\")
	local function read()
		local f = io.open(png, "rb")
		if not f then
			return nil
		end
		local d = f:read("*a")
		f:close()
		return d
	end
	local data = read()
	if not data then
		require("itch").exe_icon(path, png, true)
		data = read()
	end
	return data and data ~= "" and require("base64").encode(data) or ""
end

return M
