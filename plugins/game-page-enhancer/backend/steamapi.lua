--[[
	Steam's Web API, for the one thing this plugin needs a key for: a game's STATS list (`ISteamUserStats/GetSchemaForGame`), which gbe_fork wants as
	`steam_settings/stats.json` so counter achievements ("fire your weapon 1000 times") can reach their goal.

	The user's own key (32 hex characters) comes either with the call or from a file the user pointed the plugin at ("Steam Web API key file" in
	Settings -> API Keys). It is never logged, never returned to the frontend, never part of an error message, and only ever sent to
	api.steampowered.com. Only two endpoints are allowed; answers are cached for six hours and a failing one rests for a minute.
]]

local json = require("json")
local logger = require("logger")
local ok_http, http = pcall(require, "http")

local M = {}

local cache = {} -- appid -> { at, stats, achievements }
local rest = {} -- appid -> time of the last failure

local function clean_key(k)
	k = tostring(k or ""):gsub("%s", "")
	if #k == 32 and k:match("^%x+$") then
		return k
	end
	return nil
end

--- The key from `key` (pasted in the settings) or, when that is empty, from the first 512 bytes of `key_file`. Returns key | nil, message.
function M.read_key(key, key_file)
	local k = clean_key(key)
	if k then
		return k
	end
	local p = tostring(key_file or ""):gsub('^"', ""):gsub('"$', "")
	if p ~= "" then
		local f = io.open(p, "rb")
		if not f then
			return nil, "The key file could not be opened."
		end
		local text = f:read(512)
		f:close()
		k = clean_key(text)
		if k then
			return k
		end
		return nil, "The key file does not hold a 32-character Steam Web API key."
	end
	return nil, "Add your Steam Web API key in the plugin settings (Stores, Accounts)."
end

--- One GET; the URL (with the key in it) never leaves this function. Returns status, body.
local function get(path, query)
	if not ok_http or not http then
		return nil, "No network access."
	end
	local ok, res = pcall(http.request, "https://api.steampowered.com/" .. path .. "?" .. query, {
		method = "GET",
		timeout = 20,
		headers = { ["User-Agent"] = "GamePageEnhancer", ["Accept"] = "application/json" },
	})
	if not ok or not res then
		return nil, "Could not reach Steam."
	end
	return res.status, res.body
end

--- Is the key accepted? (A harmless call: the list of API methods.)
function M.test(key, key_file)
	local k, why = M.read_key(key, key_file)
	if not k then
		return { ok = false, message = why }
	end
	local status, body = get("ISteamWebAPIUtil/GetSupportedAPIList/v1/", "key=" .. k)
	if status == nil then
		return { ok = false, message = body }
	end
	if status == 200 then
		return { ok = true, message = "The key works." }
	end
	if status == 401 or status == 403 then
		return { ok = false, message = "Steam did not accept the key." }
	end
	return { ok = false, message = "Steam answered with an error (" .. tostring(status) .. ")." }
end

--- The stats a game defines: { ok, stats = { { name, default } }, count, achievements }.
function M.schema(appid, key, key_file)
	local id = string.format("%d", tonumber(appid) or 0)
	if id == "0" then
		return { ok = false, error = "No AppID." }
	end
	local hit = cache[id]
	if hit and os.time() - hit.at < 6 * 3600 then
		return { ok = true, stats = hit.stats, count = #hit.stats, achievements = hit.achievements }
	end
	local k, why = M.read_key(key, key_file)
	if not k then
		return { ok = false, error = why, no_key = true }
	end
	if rest[id] and os.time() - rest[id] < 60 then
		return { ok = false, error = "Steam did not answer a moment ago. Try again in a minute." }
	end
	local status, body = get("ISteamUserStats/GetSchemaForGame/v2/", "key=" .. k .. "&appid=" .. id .. "&l=english")
	if status == nil then
		rest[id] = os.time()
		return { ok = false, error = body }
	end
	if status == 401 or status == 403 then
		return { ok = false, error = "Steam did not accept the key.", no_key = true }
	end
	if status ~= 200 then
		rest[id] = os.time()
		return { ok = false, error = "Steam answered with an error (" .. tostring(status) .. ")." }
	end
	local okj, data = pcall(json.decode, body)
	if not okj or type(data) ~= "table" then
		return { ok = false, error = "Steam's answer could not be read." }
	end
	local avail = type(data.game) == "table" and data.game.availableGameStats or nil
	local stats, achievements = {}, 0
	if type(avail) == "table" then
		for _, s in ipairs(avail.stats or {}) do
			if type(s) == "table" and type(s.name) == "string" then
				stats[#stats + 1] = { name = s.name, default = tonumber(s.defaultvalue) or 0 }
			end
		end
		achievements = #(avail.achievements or {})
	end
	cache[id] = { at = os.time(), stats = stats, achievements = achievements }
	return { ok = true, stats = stats, count = #stats, achievements = achievements }
end

return M
