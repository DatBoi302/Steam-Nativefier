--[[
	Nexus Mods game-domain lookup.

	Nexus game pages are https://www.nexusmods.com/games/<domain>, and the
	domain is NOT always the plain lowercase title (confirmed from the user's
	examples: helldivers2, restorychillelectronicrepairs -- and Nexus itself
	spells it "Electronic", not Steam's "Electronics"). Nexus publishes the
	full game list publicly (no key, no Cloudflare challenge, unlike the site):
	https://data.nexusmods.com/file/nexus-data/games.json (~5.5k games, each
	with `name` and `domain_name`).

	Fetched once through the Lua http module, reduced to a compact
	name -> domain index, cached to disk for 14 days (decoding the 1.7MB
	original with the pure-Lua JSON module is slow, so only ever done on a
	refresh). Matching: exact compact-name match, else the best bigram-Dice
	similarity above a high threshold (tolerates "Electronics"/"Electronic",
	missing subtitles' punctuation, etc).
]]

local json       = require("json")
local logger     = require("logger")
local millennium = require("millennium")

local ok_http, http = pcall(require, "http")

local M = {}

local MAX_AGE_SECONDS = 14 * 24 * 60 * 60
local MIN_SIMILARITY = 0.84

local index = nil -- { { key = "helldivers2", domain = "helldivers2" }, ... }
local by_key = nil
local resolved = {} -- name -> domain | false

local function compact(s)
	s = (s or ""):lower()
	s = s:gsub("[^%w]", "")
	return s
end

local function cache_path()
	return millennium.steam_path() .. "/millennium/plugins/dev.hudock.gamepageenhancer/nexus_games_cache.json"
end

local function build_lookup(list)
	index, by_key = {}, {}
	for _, g in ipairs(list) do
		local key = compact(g[1])
		if key ~= "" then
			table.insert(index, { key = key, domain = g[2] })
			if by_key[key] == nil then
				by_key[key] = g[2]
			end
		end
	end
end

local function load_cache()
	local f = io.open(cache_path(), "r")
	if not f then
		return false
	end
	local contents = f:read("*a")
	f:close()
	local ok, data = pcall(json.decode, contents or "")
	if not ok or type(data) ~= "table" or type(data.games) ~= "table" then
		return false
	end
	if type(data.fetched_at) ~= "number" or (os.time() - data.fetched_at) > MAX_AGE_SECONDS then
		return false
	end
	build_lookup(data.games)
	return true
end

local function fetch_and_cache()
	if not ok_http or not http then
		return false
	end
	local call_ok, res = pcall(http.request, "https://data.nexusmods.com/file/nexus-data/games.json", { method = "GET", timeout = 30 })
	if not call_ok or not res or res.status ~= 200 then
		logger:warn("nexus: games.json fetch failed: " .. tostring(call_ok and res and res.status or res))
		return false
	end
	local ok, data = pcall(json.decode, res.body)
	if not ok or type(data) ~= "table" then
		logger:warn("nexus: games.json did not parse")
		return false
	end
	local games = {}
	for _, g in ipairs(data) do
		if g.name and g.domain_name then
			table.insert(games, { g.name, g.domain_name })
		end
	end
	build_lookup(games)
	local f = io.open(cache_path(), "w")
	if f then
		f:write(json.encode({ fetched_at = os.time(), games = games }))
		f:close()
	end
	logger:info("nexus: indexed " .. #games .. " games")
	return true
end

local function bigrams(s)
	local set, n = {}, 0
	for i = 1, #s - 1 do
		local bg = s:sub(i, i + 1)
		set[bg] = (set[bg] or 0) + 1
		n = n + 1
	end
	return set, n
end

local function dice(a_set, a_n, b)
	local b_set, b_n = bigrams(b)
	if a_n == 0 or b_n == 0 then
		return 0
	end
	local overlap = 0
	for bg, c in pairs(a_set) do
		local other = b_set[bg]
		if other then
			overlap = overlap + math.min(c, other)
		end
	end
	return (2 * overlap) / (a_n + b_n)
end

--- @param name string game title (preferably the official Steam title)
--- @return string|nil domain Nexus domain name, or nil when unknown
function M.resolve(name)
	local key = compact(name)
	if key == "" then
		return nil
	end
	if resolved[key] ~= nil then
		return resolved[key] or nil
	end
	if not index and not load_cache() and not fetch_and_cache() then
		return nil -- offline etc: caller falls back, nothing cached so a later call retries
	end

	local domain = by_key[key]
	if not domain then
		local a_set, a_n = bigrams(key)
		local best, best_score = nil, 0
		for _, g in ipairs(index) do
			-- cheap pre-filter: very different lengths can't be the same title
			if math.abs(#g.key - #key) <= math.max(6, #key * 0.25) then
				local score = dice(a_set, a_n, g.key)
				if score > best_score then
					best, best_score = g.domain, score
				end
			end
		end
		if best_score >= MIN_SIMILARITY then
			domain = best
		end
	end
	resolved[key] = domain or false
	return domain
end

return M
