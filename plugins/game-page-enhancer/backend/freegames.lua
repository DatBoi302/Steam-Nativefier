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

return M
