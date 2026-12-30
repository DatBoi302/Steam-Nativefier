--[[
	ownedon.lua: on which other stores the signed-in accounts own a Steam game, for "Owned On" in the play bar. No request to a store: the lists
	are the ones Add Games keeps (owned.lua, GOG Galaxy's library, the catalog of Epic's launcher).

	Which game it is on another store comes from GOG's public games database (storefriends.lua `numbers`), by the store's own id:
	  GOG, Epic  the id itself is compared. Where the database knows no id there (Graveyard Keeper has its Epic one in a record of its own),
	             the exact name counts; where it knows one that is not owned, the name does not.
	  Xbox       the database has other numbers than the Store, so: it says the game is on Xbox, and the name is the same.
	  itch.io    never: its entries there can be rubbish (a repack is listed as Cuphead), and names like "Rotten" fit many games.
]]

local text = require("text")

local M = {}

--- "Some Game for Windows" and "Some Game (PC)" are that game; an edition is another thing to own and stays.
local function same_name(s)
	s = tostring(s or ""):gsub("%s*[%(%[].-[%)%]]", ""):gsub("%s+for [Ww]indows.*$", ""):gsub("%s*%-?%s*[Ww]indows [Ee]dition$", "")
	return text.letters(s)
end

--- Pure. n = the game's numbers, lists = { gog, epic, xbox = { { id, title, page } } } -> { { store, id, title, page } }, one per store.
function M.pick(n, lists, loose)
	local out = {}
	local function first(store, fits)
		for _, g in ipairs(lists[store] or {}) do
			if fits(g) then
				out[#out + 1] = { store = store, id = tostring(g.id), title = g.title, page = g.page }
				return
			end
		end
	end
	local function among(ids)
		local set = {}
		for _, id in ipairs(ids or {}) do
			set[tostring(id):lower()] = true
		end
		return function(g)
			return set[tostring(g.id):lower()] == true
		end
	end
	local function named(g)
		return (n.name or "") ~= "" and same_name(g.title) == n.name
	end
	local function curated(store, ids)
		first(store, (#(ids or {}) > 0 and not loose) and among(ids) or named)
	end
	curated("gog", n.gog)
	curated("epic", n.epics)
	if #(n.xbox or {}) > 0 then
		first("xbox", named)
	end
	return out
end

local kept, kept_at -- the lists; Galaxy's database and Epic's catalog are too slow to read for every page
function M.fresh()
	kept = nil
end

local function lists()
	if kept and os.time() - kept_at < 300 then
		return kept
	end
	local lib = require("owned").cached()
	local gog = lib.gog
	if not gog then
		local ok, gx = pcall(function() return require("galaxy").library() end)
		gog = ok and gx and gx.games or {}
	end
	local epic = {}
	for _, o in ipairs(require("importer").epic_library(lib) or {}) do
		epic[#epic + 1] = { id = o.app, title = o.title }
	end
	kept, kept_at = { gog = gog, epic = epic, xbox = lib.xbox or {} }, os.time()
	return kept
end

--- `online == false` (the switch "Look games up by their store id"): only what is known already. -> { ok, on } | { ok = false }: not known
function M.of(appid, online)
	appid = tostring(appid or ""):match("^%d+$")
	local l = appid and lists()
	if not l then
		return { ok = false }
	end
	if #l.gog + #l.epic + #l.xbox == 0 then
		return { ok = true, on = {} } -- nothing is owned anywhere else: nobody is asked
	end
	local n = require("storefriends").numbers(appid, online)
	return n and { ok = true, on = M.pick(n, l) } or { ok = false }
end

--- Run diagnostics: the rules above on made-up games. -> what went wrong
function M.probe(loose)
	local bad = {}
	local own = {
		gog = { { id = "11", title = "Other" }, { id = "12", title = "Some Game" } },
		epic = { { id = "AbC", title = "Whatever Epic calls it" } },
		xbox = { { id = "9N", title = "Some Game\194\174 for Windows" }, { id = "9P", title = "Some Game Demo" } },
	}
	local function say(n)
		local s = {}
		for _, g in ipairs(M.pick(n, own, loose)) do
			s[#s + 1] = g.store .. ":" .. g.id
		end
		return table.concat(s, " ")
	end
	for _, t in ipairs({
		{ "a game on three stores", { gog = { "12" }, epics = { "abc" }, xbox = { "1" }, name = "somegame" }, "gog:12 epic:AbC xbox:9N" },
		{ "a game whose GOG id is not known", { epics = { "zz" }, xbox = {}, name = "somegame" }, "gog:12" },
		{ "another game of the same name", { gog = { "99" }, epics = { "zz" }, xbox = {}, name = "somegame" }, "" },
		{ "a game that is not owned", { gog = { "99" }, epics = { "zz" }, xbox = { "1" }, name = "somethingelse" }, "" },
	}) do
		local got = say(t[2])
		if got ~= t[3] then
			bad[#bad + 1] = t[1] .. ": " .. (got == "" and "nothing" or got)
		end
	end
	return bad
end

return M
