--[[
	Folder sizes for the Size on Disk play bar stat.

	`measure` walks a folder iteratively with fs.list (Millennium's list_recursive leaves `size` at 0), skips symlinks / junctions (no double
	counting, no loops) and works in slices: a call handles at most BUDGET entries and says "not done", the frontend asks again, so a 200 GB
	game never holds Steam up. `stat` is the cheap staleness check (the folder's own write time; nested writes do not bump it, hence the
	"recalculate" click).
]]

local ok_fs, fs = pcall(require, "fs")
local paths = require("paths")

local M = {}

local BUDGET = 4000
local walks = {} -- path -> { pending = {dirs}, total, files, nodes }

local function valid(path)
	-- never a drive root or a system folder: a shortcut started through conhost / explorer has System32 as its "game folder"
	return type(path) == "string" and path:match("^%a:[/\\]") ~= nil and not path:find("..", 1, true) and not paths.is_system_dir(path)
end

--- The folder's own last write time (nil when it is not a folder).
function M.stat(path)
	if not ok_fs or not valid(path) then
		return nil
	end
	local ok, is_dir = pcall(fs.is_directory, require("text").to_acp(path))
	if not ok or not is_dir then
		return nil
	end
	local okt, t = pcall(fs.last_write_time, require("text").to_acp(path))
	return okt and tonumber(t) or 0
end

--- One slice of a measurement. `restart` starts over. Returns { done, bytes, files } (bytes / files so far while not done), or nil + a reason.
function M.measure(path, restart)
	if not ok_fs then
		return nil, "no fs"
	end
	if not valid(path) then
		return nil, "not a folder path"
	end
	local w = walks[path]
	if restart or not w then
		if M.stat(path) == nil then
			return nil, "not a folder"
		end
		w = { pending = { path }, total = 0, files = 0 }
		walks[path] = w
	end
	local budget = BUDGET
	while #w.pending > 0 and budget > 0 do
		local current = table.remove(w.pending)
		local ok, entries = pcall(fs.list, require("text").to_acp(current))
		if ok and type(entries) == "table" then
			for _, e in ipairs(entries) do
				budget = budget - 1
				if e.is_symlink then
					-- skipped
				elseif e.is_directory then
					w.pending[#w.pending + 1] = e.path
				elseif e.is_file then
					w.total = w.total + (tonumber(e.size) or 0)
					w.files = w.files + 1
				end
			end
		end
		budget = budget - 1
	end
	if #w.pending == 0 then
		walks[path] = nil
		return { done = true, bytes = w.total, files = w.files }
	end
	return { done = false, bytes = w.total, files = w.files }
end

return M
