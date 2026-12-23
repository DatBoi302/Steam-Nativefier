--[[
	epicach.lua: the achievements of an Epic game, read from the signed-in Epic account (Settings > Add games > Store accounts).

	The LIST stays Steam's (achievements.lua); Epic only says which are unlocked and when. Epic's names are the Steam api names in nearly
	every game; where a game uses names of its own, an achievement is paired by its English title, and one that pairs with nothing is
	left out, never guessed. What was read is kept per game (`epic_achievements.json`), so pages read a file, never the network, and
	signing out or being offline takes nothing away.
]]

local http     = require("http")
local json     = require("json")
local logger   = require("logger")
local accounts = require("accounts")
local paths    = require("paths")
local Store    = require("store")

local M = {}

local URL = "https://store.epicgames.com/graphql"
local LIST_KEEP = 7 * 86400
local MIN_GAP = 45 -- seconds between two reads of one game's unlocks

local LIST = "query A($s:String!,$l:String!){Achievement{productAchievementsRecordBySandbox(sandboxId:$s,locale:$l)"
	.. "{achievements{achievement{name unlockedDisplayName}}}}}"
local MINE = "query P($a:String!,$s:String!){PlayerAchievement{playerAchievementGameRecordsBySandbox(epicAccountId:$a,sandboxId:$s)"
	.. "{records{playerAchievements{playerAchievement{achievementName unlocked unlockDate}}}}}}"

local db
local function store()
	db = db or Store.new(paths.data("epic_achievements.json"))
	return db
end

local function tbl(v)
	return type(v) == "table" and v or {}
end

-- The store's own address takes the sign-in as its cookie (an Authorization header is ignored there: the answer is an empty list).
local function ask(query, vars, token)
	local ok, res = pcall(http.request, URL, {
		method = "POST",
		timeout = 12,
		headers = { ["Content-Type"] = "application/json", ["User-Agent"] = "SteamNativefier", ["Cookie"] = token and ("EPIC_EG1=" .. token) or nil },
		data = json.encode({ query = query, variables = vars }),
	})
	if not ok or type(res) ~= "table" or tonumber(res.status) ~= 200 then
		return nil, ok and type(res) == "table" and res.status or 0
	end
	local okj, body = pcall(json.decode, res.body or "")
	return okj and type(body) == "table" and type(body.data) == "table" and body.data or nil, 200
end

--- "2026-12-14T20:11:05.123Z" -> seconds since 1970, or nil
local function seconds(iso)
	local y, m, d, h, mi, s = tostring(iso or ""):match("^(%d%d%d%d)%-(%d%d)%-(%d%d)T(%d%d):(%d%d):(%d%d)")
	if not y then
		return nil
	end
	y, m, d = tonumber(y), tonumber(m), tonumber(d)
	if y < 2000 then
		return nil -- Epic's "never"
	end
	-- days from the civil date (no os.time: that one is local time)
	local yy = m <= 2 and y - 1 or y
	local era = math.floor(yy / 400)
	local yoe = yy - era * 400
	local doy = math.floor((153 * (m + (m > 2 and -3 or 9)) + 2) / 5) + d - 1
	local days = era * 146097 + yoe * 365 + math.floor(yoe / 4) - math.floor(yoe / 100) + doy - 719468
	return days * 86400 + tonumber(h) * 3600 + tonumber(mi) * 60 + tonumber(s)
end

M.seconds = seconds

local function squash(s)
	return (tostring(s or ""):lower():gsub("[%s%p]", ""))
end

--- { [Epic name] = Steam api name } for the game's achievements.
local function pair_names(list, steam)
	local by_id, by_title = {}, {}
	for _, s in ipairs(steam or {}) do
		by_id[tostring(s.id):lower()] = s.id
		local t = squash(s.name)
		if t ~= "" then
			by_title[t] = by_title[t] == nil and s.id or false -- two with one title: neither is sure
		end
	end
	local out, lost = {}, 0
	for _, a in ipairs(list) do
		local to = by_id[a.name:lower()] or by_title[squash(a.title)] or nil
		if to then
			out[a.name] = to
		else
			lost = lost + 1
		end
	end
	return out, lost
end
M.pair_names = pair_names

--- What is known of the game: { state = { [Steam api name] = unlock time | 0 | false }, at } or nil.
function M.progress(ns)
	local r = store():get(tostring(ns or ""))
	return type(r) == "table" and type(r.state) == "table" and next(r.state) and r or nil
end

--- Reads the game's unlocks from Epic. `steam()` gives Steam's list of the matched game. -> { ok, epic, changed, reason? }
function M.refresh(ns, steam, force)
	ns = tostring(ns or "")
	if not ns:match("^[%w_%-]+$") then
		return { ok = true, epic = false }
	end
	local me = accounts.account_id("epic")
	local old = tbl(store():get(ns))
	if me and old.who and old.who ~= me then
		old = { list = old.list, list_at = old.list_at } -- another account signed in: its unlocks are its own
	end
	local now = os.time()
	if now - (old.at or 0) < (force and 3 or MIN_GAP) then
		return { ok = true, epic = true, changed = false }
	end
	local token = accounts.access_token("epic")
	if not me or not token then
		return { ok = false, epic = true, reason = "signedOut" }
	end
	local list, list_at = old.list, old.list_at
	if type(list) ~= "table" or now - (list_at or 0) > LIST_KEEP then
		local d = ask(LIST, { s = ns, l = "en-US" })
		if not d then
			return { ok = false, epic = true, reason = "offline" }
		end
		list, list_at = {}, now
		for _, e in ipairs(tbl(tbl(tbl(d.Achievement).productAchievementsRecordBySandbox).achievements)) do
			local a = tbl(tbl(e).achievement)
			if type(a.name) == "string" and a.name ~= "" then
				list[#list + 1] = { name = a.name, title = type(a.unlockedDisplayName) == "string" and a.unlockedDisplayName or "" }
			end
		end
	end
	local rec = { list = list, list_at = list_at, at = now, who = me, state = tbl(old.state) }
	if #list == 0 then
		store():set(ns, rec) -- the game has none on Epic: asked again when the list is old
		return { ok = true, epic = true, changed = false, none = true }
	end
	local schema = steam()
	if type(schema) ~= "table" or #schema == 0 then
		return { ok = false, epic = true, reason = "noSteamList" }
	end
	local d = ask(MINE, { a = me, s = ns }, token)
	if not d then
		return { ok = false, epic = true, reason = "offline" }
	end
	local to, lost = pair_names(list, schema)
	local changed, n = false, 0
	for _, id in pairs(to) do
		if rec.state[id] == nil then
			rec.state[id], changed = false, true
		end
	end
	for _, r in ipairs(tbl(tbl(tbl(d.PlayerAchievement).playerAchievementGameRecordsBySandbox).records)) do
		for _, p in ipairs(tbl(tbl(r).playerAchievements)) do
			local a = tbl(tbl(p).playerAchievement)
			local id = a.unlocked == true and to[tostring(a.achievementName or "")]
			if id then
				n = n + 1
				if not rec.state[id] then
					rec.state[id], changed = seconds(a.unlockDate) or 0, true
				end
			end
		end
	end
	store():set(ns, rec)
	if changed then
		logger:info(string.format("[epic] achievements of %s: %d listed, %d unlocked, %d without a Steam counterpart", ns, #list, n, lost))
	end
	return { ok = true, epic = true, changed = changed }
end

return M
