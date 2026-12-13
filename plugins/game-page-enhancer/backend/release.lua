--[[
	Release helpers shared by everything that asks "is there a newer version?": the plugin itself (updates.lua), the Stylizer (vhs.lua),
	gbe_fork (modules.lua) and the update checker.

	  * compare(a, b)  one numeric version compare. Takes every digit run of the string, so it ranks "0.10.0" above "0.9.0", "3.1.0.5" above
	                   "3.1.0", "v1.2" below "v1.10", and gbe_fork's tags ("release-2026_09_27") by date. A plain string compare gets all of
	                   those wrong. Strings with no digits at all fall back to a string compare.
	  * manifest(url)  reads a release manifest ({version, file, size, sha256, notes?, unpacked?}), validates every field before trusting it and
	                   says WHY when there is nothing: "none" (404: no release published yet, the normal state before a first release,
	                   never an error), "offline", or "bad" (the answer did not look like a manifest).
	  * sha256(path)   SHA-256 of a file (hex, lower case) through Windows' own certutil, or nil.
]]

local json = require("json")
local logger = require("logger")
local proc = require("proc")
local paths = require("paths")

local ok_http, http = pcall(require, "http")

local M = {}

--- Every digit run of a version string as numbers: "release-2026_09_27" -> {2026, 9, 27}.
local function parts(v)
	local out = {}
	for n in tostring(v or ""):gmatch("%d+") do
		out[#out + 1] = tonumber(n)
	end
	return out
end

--- -1 when a < b, 0 when equal, 1 when a > b. Missing components count as 0 ("3.1" == "3.1.0").
function M.compare(a, b)
	local pa, pb = parts(a), parts(b)
	if #pa == 0 and #pb == 0 then
		a, b = tostring(a or ""), tostring(b or "")
		return a < b and -1 or (a > b and 1 or 0)
	end
	for i = 1, math.max(#pa, #pb) do
		local x, y = pa[i] or 0, pb[i] or 0
		if x ~= y then
			return x < y and -1 or 1
		end
	end
	return 0
end

--- True when `latest` is strictly newer than `installed`.
function M.newer(latest, installed)
	return M.compare(latest, installed) > 0
end

--- The release manifest at `url`. opts: file_pattern (Lua pattern the file name must match), min_size, timeout.
--- Returns manifest, nil on success ({ version, file, size, sha256, notes, unpacked? }); nil, reason otherwise.
function M.manifest(url, opts)
	opts = opts or {}
	if not ok_http then
		return nil, "offline"
	end
	local ok, r = pcall(http.request, url, { method = "GET", timeout = opts.timeout or 10 })
	if not ok or not r then
		return nil, "offline"
	end
	if r.status == 404 then
		return nil, "none"
	end
	if r.status ~= 200 or type(r.body) ~= "string" then
		return nil, "offline"
	end
	local okj, m = pcall(json.decode, r.body)
	if not okj or type(m) ~= "table" then
		return nil, "bad"
	end
	local ver, file, size, sha = tostring(m.version or ""), tostring(m.file or ""), tonumber(m.size), tostring(m.sha256 or ""):lower()
	if not ver:match("^%d+%.%d+%.%d+$") or not file:match(opts.file_pattern or "^[%w%._%-]+$") or not size or size < (opts.min_size or 1) or not sha:match("^" .. string.rep("%x", 64) .. "$") then
		logger:warn("release manifest ignored (unexpected fields): " .. url)
		return nil, "bad"
	end
	local notes = type(m.notes) == "string" and m.notes:sub(1, 600) or ""
	-- optional: bytes on disk once unpacked (the packaging script writes it), so size labels never need a code change
	local unpacked = tonumber(m.unpacked)
	unpacked = unpacked and unpacked >= size and math.floor(unpacked) or nil
	return { version = ver, file = file, size = math.floor(size), sha256 = sha, notes = notes, unpacked = unpacked }
end

--- SHA-256 of a file through certutil (hex, lower case), or nil.
function M.sha256(path)
	local scratch = paths.data("sha_scratch.txt")
	local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
	local w = function(p)
		return (tostring(p):gsub("/", "\\"))
	end
	pcall(proc.run_wait, '"' .. comspec .. '" /c certutil -hashfile "' .. w(path) .. '" SHA256 > "' .. w(scratch) .. '"', 60000)
	local f = io.open(scratch, "rb")
	local out = f and f:read("*a") or ""
	if f then
		f:close()
	end
	pcall(os.remove, scratch)
	for line in out:gmatch("[^%c]+") do
		local h = line:gsub("%s", "")
		if #h == 64 and h:match("^%x+$") then
			return h:lower()
		end
	end
end

return M
