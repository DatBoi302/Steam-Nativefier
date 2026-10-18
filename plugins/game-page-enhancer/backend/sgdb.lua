--[[
	SteamGridDB API v2 (https://www.steamgriddb.com/api/v2), called from the artwork browser.

	The user's key (a bearer token) comes with every call and is never stored or logged here. Only a short list of read endpoints is allowed
	(grids / heroes / logos / icons / search), the answer is cached for five minutes, and a failing endpoint rests for a minute so the
	window cannot hammer the service.
]]

local ok_http, http = pcall(require, "http")

local M = {}

local PREFIXES = { "grids/", "heroes/", "logos/", "icons/", "search/autocomplete/" }
local cache = {} -- endpoint .. key tail -> { at, body }
local rest = {} -- endpoint -> time of the last failure

local function allowed(endpoint)
	if type(endpoint) ~= "string" or #endpoint > 500 or endpoint:find("..", 1, true) or endpoint:find("//", 1, true) then
		return false
	end
	if not endpoint:match("^[%w_%-%./%?=&,:%%+]+$") then
		return false
	end
	for _, p in ipairs(PREFIXES) do
		if endpoint:sub(1, #p) == p then
			return true
		end
	end
	return false
end

--- GET <api>/<endpoint> with `Authorization: Bearer <key>`. Returns { ok, status, body? , error? }.
function M.call(endpoint, key)
	if not allowed(endpoint) then
		return { ok = false, error = "That request is not allowed." }
	end
	if type(key) ~= "string" or not key:match("^[%w]+$") or #key < 16 or #key > 80 then
		return { ok = false, status = 401, error = "Add your SteamGridDB API key in the plugin settings." }
	end
	if not ok_http or not http then
		return { ok = false, error = "No network access." }
	end
	local ck = endpoint .. "#" .. key:sub(-6)
	local hit = cache[ck]
	if hit and os.time() - hit.at < 300 then
		return { ok = true, status = 200, body = hit.body }
	end
	if rest[endpoint] and os.time() - rest[endpoint] < 60 then
		return { ok = false, error = "SteamGridDB did not answer a moment ago. Try again in a minute." }
	end
	local ok, res = pcall(http.request, "https://www.steamgriddb.com/api/v2/" .. endpoint, {
		method = "GET",
		timeout = 20,
		headers = { ["Authorization"] = "Bearer " .. key, ["Accept"] = "application/json", ["User-Agent"] = "GamePageEnhancer" },
	})
	if not ok or not res then
		rest[endpoint] = os.time()
		return { ok = false, error = "Could not reach SteamGridDB." }
	end
	if res.status == 401 or res.status == 403 then
		return { ok = false, status = res.status, error = "SteamGridDB did not accept the API key." }
	end
	if res.status == 404 then
		return { ok = true, status = 404, body = '{"success":true,"data":[]}' } -- a game SteamGridDB does not know: an empty list, not an error
	end
	if res.status ~= 200 or type(res.body) ~= "string" then
		rest[endpoint] = os.time()
		return { ok = false, status = res.status, error = "SteamGridDB answered with an error (" .. tostring(res.status) .. ")." }
	end
	cache[ck] = { at = os.time(), body = res.body }
	return { ok = true, status = 200, body = res.body }
end

return M
