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

--[[
	Without a key: the public API the steamgriddb.com website itself uses (no account needed, the same pictures). Three fixed calls only:
	  "autocomplete" <term>     GET  /api/public/search/autocomplete?term=<term>
	  "assets"       <json>     POST /api/public/search/assets (asset_type, game_id[], filters, page, limit)
	  "steam"        <appid>    the SteamGridDB game id of a Steam AppID (steamgriddb.com/steam/<id> redirects to /game/<sgdb id>)
	Same five-minute cache and one-minute rest as the keyed calls; game ids are kept for the session.
]]
local UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) GamePageEnhancer"
local steam_ids = {} -- appid -> sgdb game id (0 = SteamGridDB does not know it)

local function urlencode(s)
	return (s:gsub("[^%w%-%._~]", function(c)
		return string.format("%%%02X", string.byte(c))
	end))
end

local function post(url, body)
	-- the body key differs between Millennium versions: try `data`, then `body`
	local res
	for _, k in ipairs({ "data", "body" }) do
		local opts = { method = "POST", timeout = 20, headers = { ["Content-Type"] = "application/json", ["Accept"] = "application/json", ["User-Agent"] = UA } }
		opts[k] = body
		local ok, r = pcall(http.request, url, opts)
		if ok and r and r.status == 200 and type(r.body) == "string" and r.body:find('"success":true', 1, true) then
			return r
		end
		res = ok and r or res
	end
	return res
end

function M.public(op, arg)
	if not ok_http or not http then
		return { ok = false, error = "No network access." }
	end
	op, arg = tostring(op), tostring(arg or "")
	if op == "steam" then
		local appid = tonumber(arg)
		if not appid or appid <= 0 or appid ~= math.floor(appid) then
			return { ok = false, error = "Not a Steam AppID." }
		end
		if steam_ids[appid] then
			return { ok = true, status = 200, body = '{"success":true,"data":{"id":' .. steam_ids[appid] .. "}}" }
		end
		local ok, res = pcall(http.request, "https://www.steamgriddb.com/steam/" .. appid, { method = "GET", timeout = 15, follow_redirects = false, headers = { ["User-Agent"] = UA } })
		if not ok or not res then
			return { ok = false, error = "Could not reach SteamGridDB." }
		end
		local loc = res.headers and (res.headers["Location"] or res.headers["location"]) or ""
		local id = tonumber(tostring(loc):match("/game/(%d+)") or "")
		if not id and res.status ~= 302 and res.status ~= 301 and res.status ~= 404 and res.status ~= 200 then
			return { ok = false, error = "SteamGridDB answered with an error (" .. tostring(res.status) .. ")." }
		end
		steam_ids[appid] = id or 0
		return { ok = true, status = 200, body = '{"success":true,"data":{"id":' .. (id or 0) .. "}}" }
	end
	local url, body
	if op == "autocomplete" then
		if #arg == 0 or #arg > 200 then
			return { ok = false, error = "Enter a game name." }
		end
		url = "https://www.steamgriddb.com/api/public/search/autocomplete?term=" .. urlencode(arg)
	elseif op == "assets" then
		if #arg > 2000 or arg:sub(1, 1) ~= "{" or not arg:find('"asset_type"', 1, true) then
			return { ok = false, error = "That request is not allowed." }
		end
		url, body = "https://www.steamgriddb.com/api/public/search/assets", arg
	else
		return { ok = false, error = "That request is not allowed." }
	end
	local ck = "public#" .. url .. "#" .. (body or "")
	local hit = cache[ck]
	if hit and os.time() - hit.at < 300 then
		return { ok = true, status = 200, body = hit.body }
	end
	if rest[url] and os.time() - rest[url] < 60 then
		return { ok = false, error = "SteamGridDB did not answer a moment ago. Try again in a minute." }
	end
	local res
	if body then
		res = post(url, body)
	else
		local ok, r = pcall(http.request, url, { method = "GET", timeout = 20, headers = { ["Accept"] = "application/json", ["User-Agent"] = UA } })
		res = ok and r or nil
	end
	if not res then
		rest[url] = os.time()
		return { ok = false, error = "Could not reach SteamGridDB." }
	end
	if res.status == 429 then
		rest[url] = os.time()
		return { ok = false, status = 429, error = "SteamGridDB is limiting requests without a key. Wait a minute, or add your free API key in the plugin settings." }
	end
	if res.status ~= 200 or type(res.body) ~= "string" then
		rest[url] = os.time()
		return { ok = false, status = res.status, error = "SteamGridDB answered with an error (" .. tostring(res.status) .. ")." }
	end
	cache[ck] = { at = os.time(), body = res.body }
	return { ok = true, status = 200, body = res.body }
end

return M
