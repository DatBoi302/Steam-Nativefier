--[[
	gogach.lua: the achievements of a GOG game, read from the signed-in GOG account, without GOG Galaxy (epicach.lua does the same for Epic).

	The LIST stays Steam's; GOG only says which are unlocked and when. GOG's keys are the Steam api names in nearly every game, else an
	achievement is paired by its English title, and one that pairs with nothing is left out. What was read is kept per game
	(`gog_achievements.json`): pages read a file, never the network, and signing out or being offline takes nothing away.
	GOG is asked by gpe_saves.exe in the background (cloudsaves.lua `unlocks`), so nothing waits: ask again while `busy`.
]]

local accounts = require("accounts")
local logger   = require("logger")
local paths    = require("paths")
local Store    = require("store")

local M = {}

local MIN_GAP = 45 -- seconds between two looks at one game
local NONE_KEEP = 7 * 86400 -- a game without achievements on GOG is asked again after this
local GIVE_UP = 60

local db
local function store()
	db = db or Store.new(paths.data("gog_achievements.json"))
	return db
end
local function tbl(v)
	return type(v) == "table" and v or {}
end

--- { state = { [Steam api name] = unlock time | 0 | false }, at } or nil.
function M.progress(id)
	local r = store():get(tostring(id or ""))
	return type(r) == "table" and type(r.state) == "table" and next(r.state) and r or nil
end

--- What is kept after an answer: (record, changed). An unlock that was seen is never taken back. Pure.
function M.merge(old, list, steam, me, now)
	old = tbl(old)
	if old.who and old.who ~= me then
		old = {} -- another account: its unlocks are its own
	end
	local pairs_of = {}
	for i, a in ipairs(list) do
		pairs_of[i] = { name = tostring(a.key or ""), title = tostring(a.title or "") }
	end
	local to, lost = require("epicach").pair_names(pairs_of, steam)
	local rec, changed, n = { at = now, who = me, state = tbl(old.state) }, false, 0
	for _, a in ipairs(list) do
		local id = to[tostring(a.key or "")]
		if id then
			local at = tostring(a.at or "") ~= "" and (require("epicach").seconds(a.at) or 0) or false
			n = n + (at and 1 or 0)
			if rec.state[id] == nil or at and not rec.state[id] then
				rec.state[id], changed = at, true
			end
		end
	end
	return rec, changed, n, lost
end

local asking -- { id, at }: one question at a time
local answers = {} -- [id] = what GOG said, until the page of that game takes it (another page may be the one that looks first)

--- What was asked and has been answered is put aside for its own game.
local function collect(now)
	if not asking then
		return
	end
	local games = require("cloudsaves").unlocked()
	if games then
		for _, g in ipairs(games) do
			answers[tostring(g.id)] = g
		end
	elseif now - asking.at < GIVE_UP then
		return
	end
	answers[asking.id] = answers[asking.id] or { would = "offline" }
	asking = nil
end

--- One answer -> what the page is told; keeps the unlocks.
local function take(id, g, steam, me, now)
	if g.would == "none" or g.would == "noCloud" then
		local old = tbl(store():get(id))
		store():set(id, { at = now, who = me, none = true, state = old.who == me and old.state or nil })
		return { ok = true, gog = true, none = true }
	end
	if g.would ~= "ok" or g.who ~= me then
		return { ok = false, gog = true, reason = g.would ~= "ok" and g.would or "signedOut" }
	end
	local schema = steam(id)
	if type(schema) ~= "table" or #schema == 0 then
		return { ok = false, gog = true, reason = "noSteamList" }
	end
	local rec, changed, n, lost = M.merge(store():get(id), tbl(g.list), schema, me, now)
	store():set(id, rec)
	if changed then
		logger:info(string.format("[gog] achievements of %s: %d listed, %d unlocked, %d without a Steam counterpart", id, #tbl(g.list), n, lost))
	end
	return { ok = true, gog = true, changed = changed }
end

--- -> { ok, gog, busy?, changed?, none?, reason? }
function M.refresh(id, steam, force)
	id = tostring(id or "")
	if not id:match("^%d+$") then
		return { ok = true, gog = false }
	end
	local me = accounts.account_id("gog")
	if not me then
		return { ok = false, gog = true, reason = "signedOut" }
	end
	local now = os.time()
	collect(now)
	local g = answers[id]
	if g then
		answers[id] = nil
		return take(id, g, steam, me, now)
	end
	if asking then
		return { ok = true, gog = true, busy = true }
	end
	local old = tbl(store():get(id))
	if old.who == me and now - (old.at or 0) < (old.none and not force and NONE_KEEP or force and 3 or MIN_GAP) then
		return { ok = true, gog = true, changed = false, none = old.none }
	end
	local ok, why = require("cloudsaves").unlocks({ id })
	if not ok then
		return { ok = false, gog = true, reason = why }
	end
	asking = { id = id, at = now }
	return { ok = true, gog = true, busy = true }
end

--- Run diagnostics: the rules, on made-up answers. { bad = [...] }
function M.probe()
	local bad = {}
	local function want(ok, what)
		if not ok then
			bad[#bad + 1] = what
		end
	end
	local steam = { { id = "ACH_ONE", name = "One" }, { id = "ACH_TWO", name = "The Second" }, { id = "ACH_3", name = "Three" } }
	local list = { { key = "ach_one", title = "x", at = "2026-01-02T03:04:05+0000" }, { key = "b", title = "The second!", at = "" }, { key = "c", title = "Unknown", at = "2026-01-02T03:04:05+0000" } }
	local r, changed, n, lost = M.merge(nil, list, steam, "me", 5)
	want(r.state.ACH_ONE == 1767323045, "an unlock is lost, or has a wrong time")
	want(r.state.ACH_TWO == false, "an achievement is not paired by its title")
	want(r.state.ACH_3 == nil and lost == 1, "an achievement without a counterpart is guessed")
	want(changed and n == 1, "news are not noticed")
	local again, news = M.merge(r, { { key = "ACH_ONE", title = "", at = "" } }, steam, "me", 6)
	want(again.state.ACH_ONE == 1767323045 and not news, "an unlock is taken back")
	want(M.merge(r, {}, steam, "other", 7).state.ACH_ONE == nil, "another account gets these unlocks")
	-- two pages at once: each gets its own answer, whoever looks first
	local cs, real_a, real_b, held = require("cloudsaves"), asking, answers, nil
	local real_un, real_me, real_db = cs.unlocked, accounts.account_id, db
	cs.unlocked = function() return held end
	accounts.account_id = function() return "me" end
	local kept = {}
	db = { get = function(_, k) return kept[k] end, set = function(_, k, v) kept[k] = v end }
	asking, answers = { id = "1", at = os.time() }, {}
	local list_of = function() return steam end
	local okp, err = pcall(function()
		want(M.refresh("2", list_of).busy, "a second game does not wait for the first")
		held = { { id = "1", would = "ok", who = "me", list = list } }
		kept["2"] = { at = os.time(), who = "me" }
		M.refresh("2", list_of)
		want(M.refresh("1", list_of).changed and kept["1"].state.ACH_ONE, "another game's page takes the answer away")
		asking, held = { id = "3", at = os.time() }, { { id = "3", would = "refused" } }
		want(M.refresh("3", list_of).ok == false and kept["3"] == nil, "a refusal reads as nothing unlocked")
	end)
	want(okp, tostring(err))
	cs.unlocked, accounts.account_id, db, asking, answers = real_un, real_me, real_db, real_a, real_b
	return { bad = bad }
end

return M
