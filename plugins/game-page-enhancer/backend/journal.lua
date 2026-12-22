--[[
	The plugin's own memory of what it logged. Millennium writes plugin logs to a file only when Steam runs in developer mode; on everybody
	else's PC the lines are gone, so a diagnostics report had nothing in it. Every `require("logger")` gets this stand-in: it passes the line on
	and keeps it.

	In memory: the newest lines of this session, all levels. On disk (<data>/journal.log, this PC only, at most 256 KB): warnings and errors of
	both halves of the plugin, so a report made after a restart still knows what went wrong before it. A repeated line is written once a session.
	Loaded right after safeerrors (main.lua).
]]

local paths = require("paths")
local real = require("logger")

local M = { FILE = paths.data("journal.log") }
local MAX_LINES, MAX_FILE, MAX_SESSION = 600, 256 * 1024, 64 * 1024
local lines, written, session_bytes = {}, {}, 0

local function flat(s, n)
	return (tostring(s or ""):gsub("[%c]+", " "):sub(1, n))
end

local function append(level, text, t)
	local key = level .. text:gsub("%d+", "#")
	if written[key] or session_bytes > MAX_SESSION then
		return
	end
	written[key] = true
	local line = os.date("!%Y-%m-%dT%H:%M:%SZ", t or os.time()) .. " " .. level .. " " .. text .. "\n"
	local f = io.open(M.FILE, "ab")
	if f then
		f:write(line)
		f:close()
		session_bytes = session_bytes + #line
	end
end

local function record(level, msg)
	local text = flat(msg, 400)
	if level == "info" and text:match("^store: ") then
		return -- one per file read: noise
	end
	lines[#lines + 1] = { t = os.time(), level = level, text = text }
	if #lines > MAX_LINES then
		table.remove(lines, 1)
	end
	if level ~= "info" then
		append(level, text)
	end
end

--- What was logged since `t` (seconds, 0 = everything kept), at most `max` of the newest.
function M.since(t, max)
	local out = {}
	for i = #lines, 1, -1 do
		if lines[i].t < (t or 0) or #out >= (max or MAX_LINES) then
			break
		end
		table.insert(out, 1, lines[i])
	end
	return out
end

--- Lines of the window half: { { t = seconds, level, text } }. Only written to the file (the window keeps its own list).
function M.add(list)
	for i, l in ipairs(type(list) == "table" and list or {}) do
		if i > 50 then
			break
		end
		append("ui-" .. flat(l.level, 12):gsub("[^%w]", ""), flat(l.text, 400), tonumber(l.t))
	end
end

--- The end of the file (earlier sessions too).
function M.history(bytes)
	local f = io.open(M.FILE, "rb")
	if not f then
		return ""
	end
	local size = f:seek("end")
	f:seek("set", math.max(0, size - (bytes or 60000)))
	local s = f:read("*a") or ""
	f:close()
	return size > (bytes or 60000) and s:gsub("^[^\n]*\n", "", 1) or s
end

function M.start(what)
	pcall(function()
		local f = io.open(M.FILE, "rb")
		local size = f and f:seek("end") or 0
		if f then
			f:close()
		end
		if size > MAX_FILE then
			local newer = M.history(MAX_FILE / 2)
			f = io.open(M.FILE, "wb")
			if f then
				f:write(newer)
				f:close()
			end
		end
		append("start", what)
	end)
end
function M.stop()
	pcall(append, "stop", "unloaded")
end

local proxy = {}
for _, level in ipairs({ "info", "warn", "error" }) do
	proxy[level] = function(_, msg)
		pcall(record, level, msg)
		return real[level](real, msg)
	end
end
package.loaded["logger"] = setmetatable(proxy, { __index = function(_, k)
	local v = real[k]
	return type(v) == "function" and function(_, ...)
		return v(real, ...)
	end or v
end })

return M
