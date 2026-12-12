--[[
	First run after the Windows installer (installer/ in the repo).

	The installer cannot (and should not) duplicate our download code, so it only leaves a request file in the data folder:

		<data folder>/install_request.json   {"modules":["stylizer","gbe","steamless"],"at":<unix seconds>}

	On its next start the plugin reads it (frontend/firstRun.ts), installs the listed modules with the SAME code the Modules card
	uses (vhs install, gbe_fork release, Steamless), shows progress as toasts, then asks finish() to delete the file. A module that
	fails (offline, no release yet) stays in the file and is tried again on the next start, up to MAX_TRIES times, so a bad
	connection at install time is not a lost install. Nothing else is read or written here.
]]

local paths = require("paths")
local json = require("json")

local M = {}

local ORDER = { "gbe", "steamless", "stylizer" } -- small downloads first, the big one last
local KNOWN = { stylizer = true, gbe = true, steamless = true }
local MAX_AGE = 30 * 86400 -- a request older than this is stale (the user may have changed their mind since)
local MAX_TRIES = 3

local function file()
	return paths.data("install_request.json")
end

local function read()
	local f = io.open(file(), "rb")
	if not f then
		return nil
	end
	local s = f:read("*a")
	f:close()
	local ok, t = pcall(json.decode, s)
	if ok and type(t) == "table" then
		return t
	end
	return nil
end

--- The module ids still to install (known ids only, no duplicates, fixed order). Empty when there is no (valid) request.
function M.pending()
	local t = read()
	if not t or type(t.modules) ~= "table" then
		return {}
	end
	local at = tonumber(t.at)
	if at and os.time() - at > MAX_AGE then
		os.remove(file())
		return {}
	end
	local want = {}
	for _, id in ipairs(t.modules) do
		if type(id) == "string" and KNOWN[id] then
			want[id] = true
		end
	end
	local out = {}
	for _, id in ipairs(ORDER) do
		if want[id] then
			out[#out + 1] = id
		end
	end
	if #out == 0 then
		os.remove(file())
	end
	return out
end

--- Called when the run is over. `failed` = ids that did not install: they stay for the next start; with none left the file is deleted.
function M.finish(failed)
	local t = read() or {}
	local keep = {}
	for _, id in ipairs(failed or {}) do
		if type(id) == "string" and KNOWN[id] then
			keep[#keep + 1] = id
		end
	end
	local tries = (tonumber(t.tries) or 0) + 1
	if #keep == 0 or tries >= MAX_TRIES then
		os.remove(file())
		return true
	end
	local f = io.open(file(), "wb")
	if not f then
		return false
	end
	f:write(json.encode({ modules = keep, at = tonumber(t.at) or os.time(), tries = tries }))
	f:close()
	return true
end

-- The two backend calls the frontend uses (globals marked ---@ffi are exported by Millennium from any file of the backend;
-- kept here so rpc_functions.lua stays untouched). main.lua pulls this file in with one require.

--- The modules the installer asked for that are not done yet.
---@ffi
---@return string json { ok: boolean, modules: string[] }
function firstrun_pending()
	local ok, r = pcall(M.pending)
	return json.encode({ ok = ok, modules = ok and r or {}, error = (not ok) and tostring(r) or nil })
end

--- Ends the run: `failed_json` = JSON array of the module ids that did not install (they are kept for the next start).
---@ffi
---@param failed_json string
---@return string json { ok: boolean }
function firstrun_finish(failed_json)
	local ok_d, failed = pcall(json.decode, tostring(failed_json or "[]"))
	local ok, good = pcall(M.finish, ok_d and type(failed) == "table" and failed or {})
	return json.encode({ ok = ok and good and true or false })
end

return M
