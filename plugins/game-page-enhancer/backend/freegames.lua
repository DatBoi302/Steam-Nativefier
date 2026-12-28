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

local function get(url, seconds)
	if not ok_http or not http then
		return nil, "No network access."
	end
	local ok, res = pcall(http.request, url, { method = "GET", timeout = seconds or 20, headers = { ["User-Agent"] = "SteamNativefier", ["Accept"] = "application/json" } })
	if not ok or not res then
		return nil, "Could not reach the store."
	end
	if res.status ~= 200 then
		return nil, "The store answered with an error (" .. tostring(res.status) .. ")."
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
local other = {}

--- A second try right after the first: most failures are one lost request.
local function again(url, seconds)
	local body, why = get(url, seconds)
	if not body then
		body, why = get(url, seconds)
	end
	return body, why
end

local function decoded(url)
	local ok, t = pcall(json.decode, again(url, 8) or "null")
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
		-- its real title and its picture stand in the catalogue; without an answer the name made from the address stays
		local img
		local found = decoded("https://catalog.gog.com/v1/catalog?limit=20&productType=in:game,pack&query=like:" .. slug:gsub("_", "%%20"))
		for _, p in ipairs(found and type(found.products) == "table" and found.products or {}) do
			if tostring(p.slug or ""):gsub("%-", "_") == slug then
				name = type(p.title) == "string" and p.title or name
				img = type(p.coverHorizontal) == "string" and p.coverHorizontal or nil
			end
		end
		out[#out + 1] = { store = "gog", id = "gog:" .. slug, name = name, url = "https://www.gog.com/en/", img = img }
	end
	return out
end

--- itch.io: the games on sale at -100 %, for Windows, best sellers first, 36 a page and dozens of pages. Two sources with the same order: the feed
--- itch.io publishes of that list, and the list's own page when the feed cannot be read. Each reader gives the free games of one page and how
--- many entries it could read at all: none means the format changed, never "nothing free".
local ITCH_LIST = "https://itch.io/games/on-sale/platform-windows"
local function itch_item(url, name, img, ends)
	if not url or not name or not url:match("^https://[%w%-_]+%.itch%.io/[%w%-_]+$") then
		return nil
	end
	return {
		store = "itch",
		id = "itch:" .. url:gsub("^https://", ""),
		name = unescape(name),
		url = url,
		img = img and img:find("^https://img%.itch%.zone/") and img or nil,
		ends = ends,
	}
end

local function itch_feed(page)
	local xml, why = get(ITCH_LIST .. ".xml?page=" .. page, 8)
	if not xml then
		return nil, 0, why
	end
	local out, entries = {}, 0
	for item in xml:gmatch("<item>(.-)</item>") do
		local function tag(name)
			return item:match("<" .. name .. ">(.-)</" .. name .. ">")
		end
		local off = tonumber(tag("discountpercent"))
		entries = entries + (off and 1 or 0)
		if off == 100 and not (tag("price") or ""):find("[1-9]") then -- the price too: 99.6 % is rounded up
			out[#out + 1] = itch_item(tag("link"), tag("plainTitle") or tag("title"), tag("imageurl"), tag("saleends"))
		end
	end
	return out, entries, "the feed has no readable entries"
end

local function itch_page(page)
	local body, why = get(ITCH_LIST .. "?page=" .. page .. "&format=json", 8)
	local ok, t = pcall(json.decode, body or "null")
	local html = ok and type(t) == "table" and t.content
	if type(html) ~= "string" then
		return nil, 0, why or "the page could not be read"
	end
	local out, entries, at = {}, 0, 1
	while true do
		local s = html:find("<div[^>]-game_cell[ \"]", at)
		if not s then
			break
		end
		local nxt = html:find("<div[^>]-game_cell[ \"]", s + 4)
		local cell = html:sub(s, (nxt or #html + 1) - 1)
		at = nxt or #html + 1
		-- itch.io writes the attributes of a tag in any order: the whole tag is taken first, then read
		local tag, name = cell:match("(<a [^>]-title game_link[^>]*>)(.-)</a>")
		if tag then
			entries = entries + 1
			if cell:find("-100%", 1, true) then
				out[#out + 1] = itch_item(tag:match('href="([^"]+)"'), name, cell:match('data%-lazy_src="([^"]+)"'))
			end
		end
	end
	return out, entries, "the page has no readable entries"
end

local ITCH_LAST, ITCH_MANY, ITCH_SECONDS = 100, 18, 6
--- Reads on from `page` until there are enough for the card. Returns the games and the page to go on with (nil: that was all).
local function itch(page)
	page = math.max(1, math.floor(tonumber(page) or 1))
	local out, started, first = {}, os.time(), page
	while page <= ITCH_LAST do
		local list, entries, why = itch_feed(page)
		if not list or entries == 0 then
			local list2, entries2, why2 = itch_page(page)
			if not list2 or entries2 == 0 then
				if page == first and first == 1 then
					error(tostring(why) .. " / " .. tostring(why2))
				end
				return out, list and list2 and nil or page -- both readable and empty: past the last page
			end
			list = list2
		end
		for _, i in ipairs(list) do
			out[#out + 1] = i
		end
		page = page + 1
		if #out >= ITCH_MANY or os.time() - started >= ITCH_SECONDS then
			break
		end
	end
	return out, page <= ITCH_LAST and page or nil
end

local READ = { epic = epic, gog = gog, itch = itch }

--- What one store gives away: { ok, items, at, next }. One store a call, because a call that takes too long is given up on by Millennium.
--- `page` (itch.io): goes on from there; `next` is the page to ask for after this one.
function M.scan_other(force, store, page)
	local go_on = (tonumber(page) or 0) > 1
	local had = other[store]
	if had and not go_on and not force and os.time() - had.at < OTHER_TTL then
		return had
	end
	if not READ[store] then
		return { ok = false, error = "unknown store", items = {} }
	end
	local ok, list, nxt = pcall(READ[store], page)
	if not ok or not list then
		logger:warn("free games: " .. store .. ": " .. tostring(list or "no answer"):sub(1, 200))
		return { ok = false, items = {}, at = os.time() }
	end
	local r = { ok = true, items = list, at = os.time(), next = nxt }
	if not go_on then
		other[store] = r
	end
	return r
end

--- For Run diagnostics: can both itch.io sources be read? { feed = entries, page = entries }
function M.itch_sources()
	local _, a = itch_feed(1)
	local _, b = itch_page(1)
	return { feed = a, page = b }
end

return M
