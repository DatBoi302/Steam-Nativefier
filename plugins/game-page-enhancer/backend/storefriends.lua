--[[
	storefriends.lua: friends from the signed-in Xbox and Epic accounts who played a Steam game's other copy. Read only: nothing is sent to anybody.

	Which game it is on another store comes from GOG's public games database by the Steam number (`gamesdb.gog.com`), never from a title alone.
	  Xbox  friends with their picture and what they play now, and the minutes each played (`MinutesPlayed`, asked with the shop's title number;
	        the number Windows gives a program it merely saw running answers nothing).
	  Epic  no play time (refused for others), but each friend's profile lists the games they have a record in, with how many achievements.
	        By product or profile only: the query by sandbox answers "nothing" for everybody but oneself. The address takes the sign-in as its
	        cookie; with an Authorization header it also answers "nothing". A private profile is left out.
	Kept in <data>/store_friends.json so a page shows them at once, also offline; signing out forgets that store's. Names never go in the log.
]]

local http   = require("http")
local json   = require("json")
local logger = require("logger")
local paths  = require("paths")
local Store  = require("store")
local text   = require("text")

local M = {}

local DAY = 86400
local PEOPLE_FOR = 300 -- who plays right now
local EPIC_AT_ONCE = 4 -- profiles in one question
local XBOX_AT_ONCE = 12
local EPIC_FRIENDS = "https://friends-public-service-prod.ol.epicgames.com/friends/api/v1/"
local EPIC_NAMES = "https://account-public-service-prod.ol.epicgames.com/account/api/public/account?"
local EPIC_PROFILES = "https://store.epicgames.com/graphql"

local db
local function store()
	db = db or Store.new(paths.data("store_friends.json"))
	return db
end

local function tbl(v)
	return type(v) == "table" and v or {}
end

local function str(v)
	return type(v) == "string" and v ~= "" and v or nil
end

local function https(v)
	v = str(v)
	return v and v:match("^https://[%w%.%-]+/") and v or nil
end

local function get(url, headers, data)
	headers["Accept"] = "application/json"
	headers["User-Agent"] = "SteamNativefier"
	local ok, r = pcall(http.request, url, { method = data and "POST" or "GET", timeout = 12, headers = headers, data = data })
	if not ok or type(r) ~= "table" then
		return nil, 0
	end
	local okj, v = pcall(json.decode, r.body or "")
	return tonumber(r.status) == 200 and okj and type(v) == "table" and v or nil, tonumber(r.status) or 0
end

-- ---- the game on the other stores ------------------------------------------------------------------------------------------------------------

--- Pure. A record of the games database -> { xbox = { title numbers }, epic = bool, gog / epics = { ids }, name = letters of the title }.
function M.read_numbers(g)
	local out = { xbox = {}, epic = false, gog = {}, epics = {}, name = "" }
	local t = tbl(g.title)
	out.name = text.letters(t["en-US"] or t["*"] or "")
	for _, r in ipairs(tbl(tbl(g.game).releases)) do
		local id = tostring(r.external_id or "")
		if r.platform_id == "xboxone" and id:match("^%d+$") and #out.xbox < 8 then
			out.xbox[#out.xbox + 1] = id
		elseif r.platform_id == "epic" then
			out.epic = true
			out.epics[#out.epics + 1] = id
		elseif r.platform_id == "gog" and id:match("^%d+$") then
			out.gog[#out.gog + 1] = id
		end
	end
	return out
end

function M.numbers(appid, online)
	local key = "game:" .. appid
	local c = store():get(key)
	if type(c) == "table" and (online == false or os.time() - (c.at or 0) < (c.ok and c.gog and 30 or 1) * (c.ok and not c.gog and 0 or DAY)) then -- no `gog`: kept by an older version
		return c
	end
	if online == false then
		return nil
	end
	local g, status = get("https://gamesdb.gog.com/platforms/steam/external_releases/" .. appid, {})
	if not g and status ~= 404 then
		return type(c) == "table" and c or nil -- no answer is not "on no other store"
	end
	local n = M.read_numbers(g or {})
	n.ok, n.at = g ~= nil, os.time()
	store():set(key, n)
	store():save()
	return n
end

-- ---- Xbox --------------------------------------------------------------------------------------------------------------------------------------

--- Pure. Xbox's list of people -> { [xuid] = { name, pic, now = title number? } }, friends both ways only.
function M.read_people(d, loose)
	local out = {}
	for _, p in ipairs(tbl(d.people)) do
		if type(p) == "table" and str(p.xuid) and str(p.gamertag) and (loose or p.isFollowingCaller == true and p.isFollowedByCaller == true) then
			local now
			for _, x in ipairs(tbl(p.presenceDetails)) do
				if x.State == "Active" and x.IsGame == true and p.presenceState == "Online" then
					now = tostring(x.TitleId or "")
				end
			end
			local pic = https(p.displayPicRaw)
			out[p.xuid] = { name = p.gamertag, pic = pic and (pic .. (pic:find("?", 1, true) and "&" or "?") .. "w=64&h=64") or nil, now = now }
		end
	end
	return out
end

--- Pure. Xbox's statistics -> { [xuid] = minutes }: a friend counts once, with the longest time over a game's numbers.
function M.read_minutes(d)
	local out = {}
	for _, c in ipairs(tbl(d.statlistscollection)) do
		local id = tostring(c.arrangebyfieldid or "")
		for _, s in ipairs(tbl(c.stats)) do
			local m = tonumber(s.value)
			if id ~= "" and s.name == "MinutesPlayed" and m and m > 0 then
				out[id] = math.max(out[id] or 0, math.floor(m))
			end
		end
	end
	return out
end

local people, people_at = nil, 0
local asking = {} -- { [game] = { ids, at, min } }, each game its own (two pages opened in a row must not start each other over): play time is asked for a few friends at a time (all at once takes 6 s, and nothing else gets an answer)

local function xbox(appid, n)
	local xl = require("xboxlive")
	local key = "xbox:" .. appid
	local kept = store():get(key)
	kept = type(kept) == "table" and kept or nil
	local was = store():get("xbox_people")
	local list = people or type(was) == "table" and was or nil
	if #tbl(n.xbox) == 0 then
		return {}
	end
	local more = false
	if not people or os.time() - people_at > PEOPLE_FOR then
		local d, why = xl.friends()
		if d then
			people, people_at = M.read_people(d), os.time()
			list = people
			store():set("xbox_people", people)
			store():save()
		elseif why == "signedOut" or why == "revoked" then
			return nil, why
		end
	end
	if not list then
		return nil, "offline"
	end
	if not kept or os.time() - (kept.at or 0) > DAY then
		local a = asking[key]
		if not a then
			a = { ids = {}, at = 1, min = {} }
			if M.one_for_all then -- the fault of v0.5.5, for the check
				asking = {}
			end
			asking[key] = a
			for id in pairs(list) do
				a.ids[#a.ids + 1] = id
			end
		end
		local part = {}
		for i = a.at, math.min(a.at + XBOX_AT_ONCE - 1, #a.ids) do
			part[#part + 1] = a.ids[i]
		end
		local d = #part > 0 and xl.minutes(part, n.xbox)
		if d then
			for id, m in pairs(M.read_minutes(d)) do
				a.min[id] = m
			end
			a.at = a.at + #part
			more = a.at <= #a.ids
			if not more then
				kept = { at = os.time(), min = a.min }
				store():set(key, kept)
				store():save()
				asking[key] = nil
			end
		else
			asking[key] = nil
		end
	end
	local out = {}
	local mins = tbl(kept and kept.min)
	for id, p in pairs(list) do
		local now = false
		for _, t in ipairs(n.xbox) do
			now = now or (people ~= nil and p.now == t)
		end
		local m = mins[id]
		if m or now then
			out[#out + 1] = { store = "xbox", id = id, name = p.name, pic = p.pic, min = m, now = now or nil }
		end
	end
	return out, more
end

-- ---- Epic --------------------------------------------------------------------------------------------------------------------------------------

local PROFILE = "{relationship avatar{medium} achievementsSummaries{__typename ... on PlayerAchievementResponseSuccess{data{totalUnlocked sandboxId "
	.. "product(locale:\"en-US\"){name} productAchievements(locale:\"en-US\"){totalAchievements}}}}}"

--- Pure. One profile -> { pic, games = { { k = letters of the title, s = sandbox, n = unlocked, of = all } } } or nil when Epic does not show it.
function M.read_profile(p)
	p = tbl(p)
	local s = tbl(p.achievementsSummaries)
	if s.__typename ~= "PlayerAchievementResponseSuccess" then
		return nil
	end
	local out = { pic = https(tbl(p.avatar).medium), games = {} }
	for _, d in ipairs(tbl(s.data)) do
		out.games[#out.games + 1] = {
			k = text.letters(str(tbl(d.product).name) or ""), s = str(d.sandboxId), n = tonumber(d.totalUnlocked) or 0,
			of = tonumber(tbl(d.productAchievements).totalAchievements),
		}
	end
	return out
end

--- Pure. The friends with a record in the game: by sandbox when it is known, else by the exact title of a game the database lists on Epic.
function M.pick_epic(list, n, sandbox, loose)
	local out = {}
	for id, f in pairs(tbl(list)) do
		for _, g in ipairs(tbl(f.games)) do
			local same = sandbox and g.s == sandbox or (loose or n.epic == true) and n.name ~= "" and g.k == n.name
			if same then
				out[#out + 1] = { store = "epic", id = id, name = f.name, pic = f.pic, n = g.n, of = g.of, steam = f.steam, tag = f.tag }
				break
			end
		end
	end
	return out
end

local work -- { ids, at, list }: profiles are read a few at a time, so other calls get their turn

--- -> people, more | nil, why
local function epic(n, sandbox)
	if rawget(_G, "__gpe_fresh") == true then
		return nil, "signedOut"
	end
	local kept = store():get("epic_people")
	kept = type(kept) == "table" and kept or nil
	if not n.epic and not sandbox then
		return {}
	end
	if kept and os.time() - (kept.at or 0) < DAY / 2 then
		return M.pick_epic(kept.list, n, sandbox)
	end
	local token, me = require("accounts").access_token("epic")
	if not token then
		return nil, me
	end
	local function old(why)
		if kept then
			return M.pick_epic(kept.list, n, sandbox)
		end
		return nil, why
	end
	local bearer = { ["Authorization"] = "Bearer " .. token }
	if not work then
		local d = get(EPIC_FRIENDS .. tostring(me) .. "/summary", bearer)
		if not d then
			return old("offline")
		end
		local ids, list = {}, {}
		for _, f in ipairs(tbl(d.friends)) do
			if tostring(f.accountId or ""):match("^%x+$") and #ids < 200 then
				ids[#ids + 1] = f.accountId
			end
		end
		for i = 1, #ids, 50 do
			local names = get(EPIC_NAMES .. "accountId=" .. table.concat(ids, "&accountId=", i, math.min(i + 49, #ids)), { ["Authorization"] = bearer["Authorization"] })
			if not names then
				return old("offline")
			end
			for _, a in ipairs(names) do
				local ext = tbl(a.externalAuths)
				if str(a.id) and str(a.displayName) then
					list[a.id] = { name = a.displayName, steam = tostring(tbl(ext.steam).externalAuthId or ""):match("^%d+$"), tag = str(tbl(ext.xbl).externalDisplayName) }
				end
			end
		end
		work = { ids = ids, at = 1, list = list }
	end
	local ask = {}
	local to = math.min(work.at + EPIC_AT_ONCE - 1, #work.ids)
	for i = work.at, to do
		ask[#ask + 1] = "f" .. i .. ":playerProfile(epicAccountId:\"" .. work.ids[i] .. "\")" .. PROFILE
	end
	if #ask > 0 then
		local d = get(EPIC_PROFILES, { ["Content-Type"] = "application/json", ["Cookie"] = "EPIC_EG1=" .. token },
			json.encode({ query = "query{PlayerProfile{" .. table.concat(ask, " ") .. "}}" }))
		if not d or type(d.data) ~= "table" then
			work = nil
			return old("offline")
		end
		for i = work.at, to do
			local id = work.ids[i]
			local p = M.read_profile(tbl(d.data.PlayerProfile)["f" .. i])
			if work.list[id] then
				work.list[id].pic, work.list[id].games = p and p.pic, p and p.games or {}
			end
		end
		work.at = to + 1
	end
	if work.at <= #work.ids then
		return kept and M.pick_epic(kept.list, n, sandbox) or {}, true
	end
	store():set("epic_people", { at = os.time(), list = work.list })
	store():save()
	local list = work.list
	work = nil
	return M.pick_epic(list, n, sandbox)
end

-- ----------------------------------------------------------------------------------------------------------------------------------------------

--- who: "xbox" | "epic". `online == false` (the switch "Look games up by their store id"): the game's numbers are only read from what is kept.
--- -> { ok, people, more?, why? }; `more`: ask again, there are profiles left to read.
function M.of(who, appid, sandbox, online)
	appid = tostring(appid or ""):match("^%d+$")
	if not appid then
		return { ok = false, why = "refused" }
	end
	local n = M.numbers(appid, online)
	if not n then
		if not (who == "epic" and sandbox) then
			return { ok = false, why = "unknown" }
		end
		n = { xbox = {}, epic = false, name = "" }
	end
	local list, more
	if who == "xbox" then
		list, more = xbox(appid, n)
	else
		list, more = epic(n, sandbox)
	end
	if not list then
		return { ok = false, why = more }
	end
	return { ok = true, people = list, more = more == true or nil }
end

--- After a sign-out (or another account): that store's people are forgotten.
function M.forget(who)
	local s = store()
	if who == "xbox" then
		people, people_at, asking = nil, 0, {}
	elseif who == "epic" then
		work = nil
	else
		return
	end
	for k in pairs(s.data) do
		if k == who .. "_people" or who == "xbox" and k:match("^xbox:") then
			s.data[k] = nil
		end
	end
	s:save()
end

--- Run diagnostics: the rules above on made-up answers. -> what went wrong
function M.probe(loose)
	local bad = {}
	local n = M.read_numbers({ title = { ["*"] = "Some Game\194\174" }, game = { releases = {
		{ platform_id = "xboxone", external_id = "123" }, { platform_id = "xboxone", external_id = "store_id9N" }, { platform_id = "itch", external_id = "9" }, { platform_id = "epic", external_id = "abc" } } } })
	if #n.xbox ~= 1 or n.xbox[1] ~= "123" or not n.epic or n.name ~= "somegame" then
		bad[#bad + 1] = "the game's numbers are misread"
	end
	local p = M.read_people({ people = {
		{ xuid = "1", gamertag = "a", isFollowingCaller = true, isFollowedByCaller = true, presenceState = "Online", presenceDetails = { { State = "Active", IsGame = true, TitleId = "123" } } },
		{ xuid = "2", gamertag = "b", isFollowingCaller = false, isFollowedByCaller = true } } }, loose)
	if not p["1"] or p["1"].now ~= "123" then
		bad[#bad + 1] = "an Xbox friend who plays now is not seen"
	end
	if p["2"] then
		bad[#bad + 1] = "somebody who is no friend counts as one"
	end
	local m = M.read_minutes({ statlistscollection = { { arrangebyfieldid = "1", stats = { { name = "MinutesPlayed", value = "30" }, { name = "MinutesPlayed", value = "90" } } }, { arrangebyfieldid = "2", stats = { { name = "MinutesPlayed" } } } } })
	if m["1"] ~= 90 or m["2"] then
		bad[#bad + 1] = "play time is misread"
	end
	if M.read_profile({ achievementsSummaries = { __typename = "ServiceError" } }) then
		bad[#bad + 1] = "a private Epic profile counts as one"
	end
	local f = { x = M.read_profile({ achievementsSummaries = { __typename = "PlayerAchievementResponseSuccess", data = { { totalUnlocked = 3, sandboxId = "sb", product = { name = "Some Game" }, productAchievements = { totalAchievements = 9 } } } } }) }
	local e = M.pick_epic(f, n)[1]
	if not e or e.n ~= 3 or e.of ~= 9 then
		bad[#bad + 1] = "an Epic friend's record is not found"
	end
	if #M.pick_epic(f, { name = "somegame", epic = false }, nil, loose) > 0 then
		bad[#bad + 1] = "a game that is not on Epic is matched by its title"
	end
	-- two pages opened in a row, each read in parts and in turns: both must come to their end
	local xl = require("xboxlive")
	local was = { db, people, people_at, asking, xl.minutes }
	local kept, calls, ready = {}, 0, {}
	db = { get = function(_, k) return kept[k] end, set = function(_, k, v) kept[k] = v end, save = function() end }
	people, people_at, asking, M.one_for_all = {}, os.time(), {}, loose
	for i = 1, XBOX_AT_ONCE * 3 do
		people["f" .. i] = { name = "f" .. i }
	end
	xl.minutes = function() calls = calls + 1; return { statlistscollection = {} } end
	local ok, why = pcall(function()
		for _ = 1, 10 do
			for _, id in ipairs({ "1", "2" }) do
				if not ready[id] then
					local _, more = xbox(id, { xbox = { "9" } })
					ready[id] = not more
				end
			end
		end
	end)
	db, people, people_at, asking, xl.minutes = was[1], was[2], was[3], was[4], was[5]
	M.one_for_all = nil
	if not ok or not ready["1"] or not ready["2"] or calls ~= 6 then
		bad[#bad + 1] = "two games read in turns start each other over (" .. (ok and calls .. " questions instead of 6" or tostring(why)) .. ")"
	end
	return bad
end

return M
