--[[
	Free promotions of the Steam store: games (and DLC, software) that cost nothing right now because of a 100 % discount ("free to keep"; they stay
	in the library for good once added). Source: the store's own search with the "special offers" and "free" filters (the page's data, without
	a login), then one `appdetails` call per hit for its type. Nothing is claimed here: the frontend lists them, tells the user, and opens the store
	page where "Add to Account" is one click. Owned games are left out by the frontend (it knows the library).
]]

local json       = require("json")
local logger     = require("logger")

local ok_http, http = pcall(require, "http")

local M = {}

local SEARCH = "https://store.steampowered.com/search/results/?query&start=0&count=100&dynamic_data=&sort_by=_ASC&specials=1&maxprice=free&infinite=1&cc=us&l=english"
local MAX_DETAILS = 30
local cache

local function get(url)
	if not ok_http or not http then
		return nil, "No network access."
	end
	local ok, res = pcall(http.request, url, { method = "GET", timeout = 20, headers = { ["User-Agent"] = "SteamNativefier", ["Accept"] = "application/json" } })
	if not ok or not res then
		return nil, "Could not reach the Steam store."
	end
	if res.status ~= 200 then
		return nil, "The Steam store answered with an error (" .. tostring(res.status) .. ")."
	end
	return res.body
end

local ENTITIES = { amp = "&", quot = '"', lt = "<", gt = ">", apos = "'" }
local function unescape(s)
	s = tostring(s or "")
	s = s:gsub("&(%a+);", function(n)
		return ENTITIES[n]
	end)
	s = s:gsub("&#(%d+);", function(n)
		local c = tonumber(n)
		return c and c < 128 and string.char(c) or nil
	end)
	return (s:gsub("^%s+", ""):gsub("%s+$", ""))
end

--- The 100 %-off items of the search result page: { { appid, name } }.
local function parse(html)
	local out, seen = {}, {}
	local pos = 1
	while true do
		local s, e, id = html:find('<a [^>]-data%-ds%-appid="(%d+)"', pos)
		if not s then
			break
		end
		local nxt = html:find("<a [^>]-data%-ds%-appid=", e + 1) or (#html + 1)
		local block = html:sub(s, nxt - 1)
		pos = nxt
		local discount = tonumber(block:match('data%-discount="(%-?%d+)"')) or 0
		local final = tonumber(block:match('data%-price%-final="(%d+)"'))
		local name = block:match('<span class="title">(.-)</span>')
		if (math.abs(discount) >= 100 or final == 0) and name and not seen[id] then
			seen[id] = true
			out[#out + 1] = { appid = tonumber(id), name = unescape(name) }
		end
	end
	return out
end

--- What the store lists as free right now. Cached for 20 minutes (the store is not asked more often than that).
---@return table { ok, items = { { appid, name, type } }, at, error? }
function M.scan(force)
	if cache and not force and os.time() - cache.at < 20 * 60 then
		return cache
	end
	local body, why = get(SEARCH)
	if not body then
		return { ok = false, error = why, items = {} }
	end
	local ok, data = pcall(json.decode, body)
	if not ok or type(data) ~= "table" or type(data.results_html) ~= "string" then
		return { ok = false, error = "The store's answer could not be read.", items = {} }
	end
	local items = parse(data.results_html)
	for i, it in ipairs(items) do
		if i > MAX_DETAILS then
			break
		end
		local b = get("https://store.steampowered.com/api/appdetails?appids=" .. it.appid .. "&filters=basic&cc=us&l=english")
		local okd, d = pcall(json.decode, b or "null")
		local info = okd and type(d) == "table" and d[tostring(it.appid)]
		if type(info) == "table" and type(info.data) == "table" then
			it.type = tostring(info.data.type or "")
			if info.data.name then
				it.name = unescape(info.data.name)
			end
			if type(info.data.fullgame) == "table" then
				it.parent = tonumber(info.data.fullgame.appid)
			end
			if type(info.data.header_image) == "string" and info.data.header_image:find("^https://[%w%.%-]*steamstatic%.com/") then
				it.img = info.data.header_image
			end
		end
	end
	cache = { ok = true, items = items, at = os.time() }
	logger:info("free games: " .. tostring(#items) .. " free promotion(s)")
	return cache
end

-- ---- the other stores -------------------------------------------------------------------------------------------------------------------

local OTHER_TTL = 3600
local other

local function decoded(url)
	local ok, t = pcall(json.decode, get(url) or "null")
	return ok and type(t) == "table" and t or nil
end

--- Epic: its own list of promotions. Free now = an offer running now at 0 % of the price.
local function epic()
	local t = decoded("https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US")
	local list = t and t.data and t.data.Catalog and t.data.Catalog.searchStore and t.data.Catalog.searchStore.elements
	if type(list) ~= "table" then
		return nil
	end
	local now, out = os.date("!%Y-%m-%dT%H:%M:%S"), {}
	for _, e in ipairs(list) do
		local promos = type(e.promotions) == "table" and e.promotions.promotionalOffers
		local ends
		for _, group in ipairs(type(promos) == "table" and promos or {}) do
			for _, o in ipairs(type(group.promotionalOffers) == "table" and group.promotionalOffers or {}) do
				local d = type(o.discountSetting) == "table" and o.discountSetting.discountPercentage
				if d == 0 and tostring(o.startDate) <= now and tostring(o.endDate) > now then
					ends = tostring(o.endDate)
				end
			end
		end
		if ends then
			local slug = type(e.productSlug) == "string" and e.productSlug ~= "" and e.productSlug:gsub("/home$", "") or nil
			local maps = { e.offerMappings, type(e.catalogNs) == "table" and e.catalogNs.mappings or nil }
			for i = 1, 2 do
				local m = maps[i]
				if not slug and type(m) == "table" and type(m[1]) == "table" and type(m[1].pageSlug) == "string" then
					slug = m[1].pageSlug
				end
			end
			local img
			for _, k in ipairs(type(e.keyImages) == "table" and e.keyImages or {}) do
				if type(k.url) == "string" and k.url:find("^https://") and (not img or k.type == "OfferImageWide") then
					img = k.url
				end
			end
			out[#out + 1] = {
				store = "epic",
				id = "epic:" .. tostring(e.id),
				name = tostring(e.title),
				url = slug and slug:match("^[%w%-_/]+$") and ("https://store.epicgames.com/en-US/p/" .. slug) or "https://store.epicgames.com/en-US/free-games",
				img = img,
				ends = ends,
			}
		end
	end
	return out
end

--- GOG: discounted to nothing in the catalogue, and the giveaway its front page shows now and then.
local function gog()
	local t = decoded("https://catalog.gog.com/v1/catalog?limit=20&price=between:0,0&discounted=eq:true&productType=in:game,pack&countryCode=US&currencyCode=USD&locale=en-US")
	if not t or type(t.products) ~= "table" then
		return nil
	end
	local out, seen = {}, {}
	for _, p in ipairs(t.products) do
		local slug = tostring(p.slug or ""):gsub("%-", "_")
		if slug:match("^[%w_]+$") then
			seen[slug] = true
			out[#out + 1] = { store = "gog", id = "gog:" .. slug, name = tostring(p.title), url = "https://www.gog.com/en/game/" .. slug, img = type(p.coverHorizontal) == "string" and p.coverHorizontal or nil }
		end
	end
	local home = get("https://www.gog.com/en/") or ""
	local at = home:find('<[^>]-class="[^"]*giveaway[^"]*"')
	local block = at and home:sub(at, at + 6000) or ""
	local slug = block:match('href="[^"]-/game/([%w_]+)"')
	if slug and not seen[slug] then
		local name = slug:gsub("_", " "):gsub("(%a)([%w]*)", function(a, b)
			return a:upper() .. b
		end)
		out[#out + 1] = { store = "gog", id = "gog:" .. slug, name = name, url = "https://www.gog.com/en/" }
	end
	return out
end

--- itch.io: the games on sale at -100 %, for Windows.
local function itch()
	local html = get("https://itch.io/games/on-sale/platform-windows")
	if not html then
		return nil
	end
	local out = {}
	for cell in (html .. '<div class="game_cell end'):gmatch('data%-game_id="%d+".-%f[<]<div class="game_author') do
		if cell:find("-100%", 1, true) and #out < 12 then
			local id = cell:match('data%-game_id="(%d+)"')
			local url, name = cell:match('<a href="(https://[%w%-_]+%.itch%.io/[%w%-_]+)" class="title game_link"[^>]*>(.-)</a>')
			local img = cell:match('data%-lazy_src="(https://img%.itch%.zone/[^"]+)"') or cell:match('src="(https://img%.itch%.zone/[^"]+)"')
			if id and url then
				out[#out + 1] = { store = "itch", id = "itch:" .. id, name = unescape(name), url = url, img = img }
			end
		end
	end
	return out
end

--- { ok, items, at }; a store that does not answer keeps what it said last.
function M.scan_other(force)
	if other and not force and os.time() - other.at < OTHER_TTL then
		return other
	end
	local items, any = {}, false
	for store, read in pairs({ epic = epic, gog = gog, itch = itch }) do
		local ok, list = pcall(read)
		if not ok then
			logger:warn("free games: " .. store .. ": " .. tostring(list):sub(1, 160))
			list = nil
		end
		any = any or list ~= nil
		if not list then
			list = {}
			for _, i in ipairs(other and other.items or {}) do
				if i.store == store then
					list[#list + 1] = i
				end
			end
		end
		for _, i in ipairs(list) do
			items[#items + 1] = i
		end
	end
	other = { ok = any, items = items, at = os.time() }
	return other
end

return M
