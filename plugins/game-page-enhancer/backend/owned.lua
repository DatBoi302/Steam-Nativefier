--[[
	The games the signed-in accounts own on GOG, Epic, itch.io and Xbox, for Settings > Add Games. Cached in <data>/owned.json.

	The backend answers one call at a time, so a sync is sliced: each call makes a few requests and says whether there is more. A store's
	list is replaced only when its whole listing came through; a failed request keeps what was there. Epic's library holds ids only: the
	titles come from the launcher's own catalog file where it has them, the others are asked once each and remembered for good.
]]

local http = require("http")
local json = require("json")
local logger = require("logger")
local paths = require("paths")

local M = {}

local MAX_AGE = 6 * 3600
local PER_CALL = 5 -- requests in one call
local XBOX_AT_ONCE = 8 -- products in one question: about 55 KB each
local ORDER = { "gog", "itch", "epic", "xbox" }

local cache
local failed = {} -- store -> true: not asked again in this round

local function file()
	return paths.data("owned.json")
end

local function load()
	if cache then
		return cache
	end
	cache = {}
	local f = io.open(file(), "rb")
	if f then
		local ok, t = pcall(json.decode, f:read("*a"))
		f:close()
		if ok and type(t) == "table" then
			cache = t
		end
	end
	cache.titles = type(cache.titles) == "table" and cache.titles or {}
	if cache.xbox and not cache.shop then
		cache.xbox = nil -- up to v0.5.5 this was the list of games *played*
	end
	cache.products = nil
	cache.shop = type(cache.shop) == "table" and cache.shop or {}
	cache.work = {} -- half-done listings are never trusted across a restart
	return cache
end

--- What goes to disk: every store's list and the names looked up, not the half-done work.
local function kept(c)
	local out = { titles = c.titles, shop = c.shop }
	for _, s in ipairs(ORDER) do
		out[s] = c[s]
	end
	return out
end

--- Run diagnostics: the stores whose list would not be kept.
function M.probe_kept()
	local c, lost = { titles = {}, shop = { a = false } }, {}
	for _, s in ipairs(ORDER) do
		c[s] = { at = 1, games = {} }
	end
	local back = json.decode(json.encode(kept(c)))
	for k in pairs(c) do
		if back[k] == nil then
			lost[#lost + 1] = k
		end
	end
	return table.concat(lost, ", ")
end

local function save()
	local ok, body = pcall(json.encode, kept(load()))
	if not ok then
		return
	end
	require("store").put(file(), body)
end

local function get(token, url)
	local ok, res = pcall(http.request, url, { timeout = 20, headers = { ["Authorization"] = "Bearer " .. token } })
	if not ok or type(res) ~= "table" or tonumber(res.status) ~= 200 then
		return nil, ok and type(res) == "table" and tostring(res.status) or "no answer"
	end
	local okj, body = pcall(json.decode, res.body or "")
	if not okj or type(body) ~= "table" then
		return nil, "unreadable answer"
	end
	return body
end

local function enc(s)
	return (tostring(s or ""):gsub("[^%w%-%._~]", function(c)
		return string.format("%%%02X", c:byte())
	end))
end

local function str(v)
	return type(v) == "string" and v ~= "" and v or nil
end

-- ---- one page of a listing: adds to work.games, returns true when it was the last page -------------------------------------------------

local pages = {}

function pages.gog(token, work)
	work.page = (work.page or 0) + 1
	local body, err = get(token, "https://embed.gog.com/account/getFilteredProducts?mediaType=1&page=" .. work.page)
	if not body then
		return nil, err
	end
	for _, p in ipairs(type(body.products) == "table" and body.products or {}) do
		if p.id and p.isGame ~= false and str(p.title) then
			local image = str(p.image)
			local url = str(p.url)
			work.games[#work.games + 1] = {
				id = string.format("%.0f", tonumber(p.id) or 0),
				title = p.title,
				cover = image and ("https:" .. image .. "_196.jpg") or nil,
				page = url and ("https://www.gog.com" .. url) or nil,
			}
		end
	end
	return work.page >= (tonumber(body.totalPages) or 1) or work.page >= 100
end

--- itch lists downloads of every kind: keep games that can run on Windows (or that name no system at all).
local function for_windows(game)
	local other = false
	for _, t in ipairs(type(game.traits) == "table" and game.traits or {}) do
		if t == "p_windows" then
			return true
		end
		if t == "p_osx" or t == "p_linux" or t == "p_android" then
			other = true
		end
	end
	return not other and game.type ~= "html"
end

function pages.itch(token, work)
	work.page = (work.page or 0) + 1
	local body, err = get(token, "https://api.itch.io/profile/owned-keys?page=" .. work.page)
	if not body then
		return nil, err
	end
	local keys = type(body.owned_keys) == "table" and body.owned_keys or {}
	work.seen = work.seen or {}
	for _, k in ipairs(keys) do
		local g = type(k) == "table" and type(k.game) == "table" and k.game or nil
		local id = g and tonumber(g.id) and string.format("%.0f", tonumber(g.id))
		if id and not work.seen[id] and str(g.title) and (g.classification == nil or g.classification == "game") and for_windows(g) then
			work.seen[id] = true
			work.games[#work.games + 1] = { id = id, title = g.title, cover = str(g.cover_url), page = str(g.url) }
		end
	end
	return #keys < (tonumber(body.per_page) or 50) or work.page >= 100
end

function pages.epic(token, work)
	local url = "https://library-service.live.use1a.on.epicgames.com/library/api/public/items?includeMetadata=true"
	if work.cursor then
		url = url .. "&cursor=" .. enc(work.cursor)
	end
	local body, err = get(token, url)
	if not body then
		return nil, err
	end
	for _, r in ipairs(type(body.records) == "table" and body.records or {}) do
		-- "ue" is the Unreal asset store; private sandboxes are test builds
		if str(r.appName) and str(r.namespace) and str(r.catalogItemId) and r.namespace ~= "ue" and r.sandboxType ~= "PRIVATE" then
			work.games[#work.games + 1] = { app = r.appName, ns = r.namespace, item = r.catalogItemId }
		end
	end
	work.cursor = type(body.responseMetadata) == "table" and str(body.responseMetadata.nextCursor) or nil
	work.page = (work.page or 0) + 1
	return work.cursor == nil or work.page >= 100
end

--- What Epic's catalog says about one library item: { game, title, cover } (game = a base game for Windows).
local function epic_title(token, r)
	local body, err = get(token, "https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace/" .. enc(r.ns) .. "/bulk/items?id=" .. enc(r.item) .. "&includeMainGameDetails=true&country=US&locale=en")
	if not body then
		return nil, err
	end
	local it = body[r.item]
	if type(it) ~= "table" then
		return { game = false }
	end
	local game, windows, cover = false, false, nil
	for _, c in ipairs(type(it.categories) == "table" and it.categories or {}) do
		if type(c) == "table" and c.path == "games" then
			game = true
		end
	end
	if type(it.mainGameItem) == "table" or (type(it.mainGameItemList) == "table" and #it.mainGameItemList > 0) then
		game = false -- an add-on of another game
	end
	for _, info in ipairs(type(it.releaseInfo) == "table" and it.releaseInfo or {}) do
		for _, p in ipairs(type(info) == "table" and type(info.platform) == "table" and info.platform or {}) do
			windows = windows or p == "Windows"
		end
	end
	for _, k in ipairs(type(it.keyImages) == "table" and it.keyImages or {}) do
		if type(k) == "table" and (k.type == "DieselGameBoxTall" or (not cover and k.type == "DieselStoreFrontTall")) then
			cover = str(k.url)
		end
	end
	return { game = game and windows and str(it.title) ~= nil, title = str(it.title), cover = cover }
end

-- ---- the sync --------------------------------------------------------------------------------------------------------------------------

--- One slice. `first` starts a round (failed stores are asked again), `force` refetches lists that are still fresh.
--- `known` = Epic app names whose title is already at hand (the launcher's catalog). -> { more, changed, errors }
function M.sync(first, force, known)
	local accounts = require("accounts")
	local c = load()
	if first then
		failed = {}
		if force then
			c.work = {}
			for _, s in ipairs(ORDER) do
				if c[s] then
					c[s].at = 0
				end
			end
		end
	end
	local budget, changed, more, errors = PER_CALL, false, false, {}
	for _, s in ipairs(ORDER) do
		local token, why = accounts.access_token(s)
		if not token then
			if why == "signedOut" and c[s] then
				c[s], c.work[s], changed = nil, nil, true
			end
		elseif not failed[s] and (not c[s] or os.time() - (c[s].at or 0) >= MAX_AGE) then
			c.work[s] = c.work[s] or { games = {} }
			local work = c.work[s]
			while budget > 0 do
				budget = budget - 1
				local done, err = pages[s](token, work)
				if s == "xbox" then
					budget = 0 -- big answers: one in each call, so that other questions get their turn
				end
				if done == nil then
					failed[s], c.work[s] = true, nil
					errors[s] = err
					logger:warn("[owned] " .. s .. " library could not be read (" .. tostring(err) .. ")")
					break
				end
				if done then
					-- `none`: there was nothing to read the list from; asked again soon
					c[s] = { at = os.time() - (work.none and MAX_AGE - 60 or 0), games = work.games, none = work.none }
					c.work[s] = nil
					changed = true
					break
				end
			end
			more = more or c.work[s] ~= nil or (budget == 0 and not failed[s] and (not c[s] or os.time() - (c[s].at or 0) >= MAX_AGE))
		end
		if s == "epic" and token and c.epic and not failed.epic_titles then
			for _, r in ipairs(c.epic.games) do
				if not c.titles[r.item] and not known[r.app:lower()] then
					if budget == 0 then
						more = true
						break
					end
					budget = budget - 1
					local info, err = epic_title(token, r)
					if not info then
						failed.epic_titles = true
						errors.epic = err
						break
					end
					c.titles[r.item] = info
					changed = true
				end
			end
		end
	end
	if changed then
		save()
	end
	return { more = more, changed = changed, errors = errors }
end

--- Xbox: the ids the Store app keeps, then what the catalogue says of each (remembered for good; false = nothing for Windows).
function pages.xbox(_, work)
	local xl = require("xboxlive")
	local c = load()
	if not work.ids then
		work.ids = xl.owned_ids()
		if not work.ids then
			work.none = true
			return true
		end
	end
	local ask = {}
	for _, id in ipairs(work.ids) do
		if c.shop[id] == nil and #ask < XBOX_AT_ONCE then
			ask[#ask + 1] = id
		end
	end
	if #ask > 0 then
		local got = xl.products_of(ask)
		if not got then
			return nil, "no answer"
		end
		for id, p in pairs(got) do
			c.shop[id] = p
		end
		if #ask == XBOX_AT_ONCE then
			return false
		end
	end
	for _, id in ipairs(work.ids) do
		local p = c.shop[id]
		if p then
			work.games[#work.games + 1] = { id = p.id, title = p.title, cover = p.cover, family = p.family, page = "https://apps.microsoft.com/detail/" .. p.id }
		end
	end
	return true
end

--- The cached lists (no requests): { gog = games?, itch = games?, epic = records? } plus titles for Epic's items.
function M.cached()
	local c = load()
	return { gog = c.gog and c.gog.games, itch = c.itch and c.itch.games, xbox = c.xbox and c.xbox.games, epic = c.epic and c.epic.games, titles = c.titles, xbox_none = c.xbox and c.xbox.none or nil }
end

--- A signed-out store's list is forgotten.
function M.forget(store)
	local c = load()
	if c[store] then
		c[store] = nil
		c.work[store] = nil
		save()
	end
	return true
end

return M
