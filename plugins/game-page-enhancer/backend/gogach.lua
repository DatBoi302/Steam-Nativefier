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

local asking -- { id, at }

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
	if asking then
		local games = require("cloudsaves").unlocked()
		if not games and now - asking.at < GIVE_UP then
			return { ok = true, gog = true, busy = true }
		end
		local was = asking.id
		asking = nil
		local g = tbl(tbl(games)[1])
		if g.id == was then
			local schema = g.would == "ok" and steam(was) or nil
			if g.would == "none" or g.would == "noCloud" then
				local old = tbl(store():get(was))
				store():set(was, { at = now, who = me, none = true, state = old.who == me and old.state or nil })
			elseif schema and #schema > 0 then
				local rec, changed, n, lost = M.merge(store():get(was), tbl(g.list), schema, me, now)
				store():set(was, rec)
				if changed then
					logger:info(string.format("[gog] achievements of %s: %d listed, %d unlocked, %d without a Steam counterpart", was, #tbl(g.list), n, lost))
				end
				if was == id then
					return { ok = true, gog = true, changed = changed }
				end
			end
			if was == id then
				return { ok = g.would == "none" or g.would == "noCloud", gog = true, none = g.would == "none" or nil, reason = g.would == "ok" and "noSteamList" or g.would }
			end
		elseif was == id then
			return { ok = false, gog = true, reason = "offline" }
		end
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
	return { bad = bad }
end

return M
