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
local other = {}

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

--- itch.io: the games on sale at -100 %, for Windows, from the feed itch.io publishes of that list (36 a page, best sellers first, so most
--- giveaways are not on the first page). A feed without a single entry means its format changed: an error, never "nothing free".
local ITCH_PAGES, ITCH_MAX, ITCH_SECONDS = 6, 24, 6
local function itch()
	local out
	local started = os.time()
	for page = 1, ITCH_PAGES do
		local xml = get("https://itch.io/games/on-sale/platform-windows.xml?page=" .. page)
		if not xml then
			break
		end
		local entries = 0
		for item in xml:gmatch("<item>(.-)</item>") do
			local function tag(name)
				return item:match("<" .. name .. ">(.-)</" .. name .. ">")
			end
			local url = tag("link") or ""
			if tag("discountpercent") then
				entries = entries + 1
			end
			if tonumber(tag("discountpercent")) == 100 and url:match("^https://[%w%-_]+%.itch%.io/[%w%-_]+$") then
				local img = tag("imageurl")
				out = out or {}
				out[#out + 1] = {
					store = "itch",
					id = "itch:" .. url:gsub("^https://", ""),
					name = unescape(tag("plainTitle") or tag("title")),
					url = url,
					img = img and img:find("^https://img%.itch%.zone/") and img or nil,
					ends = tag("saleends"),
				}
			end
		end
		if entries == 0 then
			if page == 1 then
				error("the sale feed has no readable entries (" .. #xml .. " bytes)")
			end
			break
		end
		out = out or {}
		if #out >= ITCH_MAX or os.time() - started >= ITCH_SECONDS then -- slow line: what was read so far is enough
			break
		end
	end
	return out
end
local READ = { epic = epic, gog = gog, itch = itch }

--- What one store gives away: { ok, items, at }. One store a call, because a call that takes too long is given up on by Millennium.
--- A store that does not answer is not ok, and keeps what it said last.
function M.scan_other(force, store)
	local had = other[store]
	if had and had.ok and not force and os.time() - had.at < OTHER_TTL then
		return had
	end
	if not READ[store] then
		return { ok = false, error = "unknown store", items = {} }
	end
	local ok, list = pcall(READ[store])
	if not ok or not list then
		logger:warn("free games: " .. store .. ": " .. tostring(list or "no answer"):sub(1, 160))
		return { ok = false, items = had and had.items or {}, at = os.time() }
	end
	other[store] = { ok = true, items = list, at = os.time() }
	return other[store]
end

return M
