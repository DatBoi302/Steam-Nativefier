--[[
	Page facts for a non-Steam game that has no Steam match: description, developers, publishers, genres, release date and the store's
	pictures, in the shape of the Steam facts the page already shows (`app_info`), so Steam's Game Info drawer and our About panel take them.

	Sources, first answer wins per field, later ones only fill what is missing:
	  1. GOG's games database (`gamesdb.gog.com`), by GOG id or Epic app name: summary, developers, publishers, genres, first release, cover,
	     background, logo, screenshots
	  2. the store itself: api.gog.com (description, store page) for GOG; the Epic launcher's own catalog file (`catcache.bin`, on this PC:
	     description, developer, key pictures) for Epic
	  3. PCGamingWiki by title (infobox: developers, publishers, release date, genres, cover), for games with no store id or facts still missing

	Kept on disk (`store_pages/<store>-<id>.json`, pictures in `store_pages/<store>-<id>/`), so a page still has its facts offline and after
	the source changes. A page is read again after 30 days, a failed one after a day. `online == false` (the user's switch is off): only what
	is kept, and the Epic catalog file (it is on this PC).
]]

local json = require("json")
local paths = require("paths")
local Store = require("store")
local logger = require("logger")
local base64 = require("base64")

local ok_fs, fs = pcall(require, "fs")
local ok_http, http = pcall(require, "http")

local M = {}

local DAY = 86400
local KEEP = 30 * DAY
local VERSION = 2 -- raise when the record's shape or the sources change: every kept page is read again
local DIR = paths.data("store_pages")
local MAX_PICTURE = 8 * 1024 * 1024

local MONTHS = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" }

-- ---- helpers -----------------------------------------------------------------------------------------------------------------------------------

local function get(url, accept)
	if not ok_http then
		return nil
	end
	local ok, res = pcall(http.request, url, { method = "GET", timeout = 10, headers = { ["User-Agent"] = "SteamNativefier", ["Accept"] = accept or "application/json" } })
	if not ok or not res or res.status ~= 200 or type(res.body) ~= "string" then
		return nil
	end
	return res.body
end

local function get_json(url)
	local body = get(url)
	if not body then
		return nil
	end
	local ok, v = pcall(json.decode, body)
	return ok and type(v) == "table" and v or nil
end

--- gamesdb's localised value ({ ["*"] = ..., ["en-US"] = ... }) or a plain string.
local function loc(v)
	if type(v) == "table" then
		v = v["en-US"] or v["*"]
	end
	return type(v) == "string" and v ~= "" and v or nil
end

local function url_encode(s)
	return (tostring(s):gsub("[^%w%-%._~]", function(c)
		return string.format("%%%02X", c:byte())
	end))
end

--- Plain text from HTML or wiki text, cut at a word near `max` characters.
local function plain(text, max)
	if type(text) ~= "string" then
		return nil
	end
	local s = text:gsub("\r", "")
	s = s:gsub("<[bB][rR]%s*/?>", "\n"):gsub("</[pP]>", "\n\n"):gsub("</?[hH]%d[^>]*>", "\n"):gsub("<li[^>]*>", "\n- "):gsub("<[^>]->", "")
	s = s:gsub("%[%[[^%]|]-|([^%]]-)%]%]", "%1"):gsub("%[%[([^%]]-)%]%]", "%1"):gsub("'''?", "") -- wiki links and bold / italics
	s = s:gsub("&nbsp;", " "):gsub("&quot;", '"'):gsub("&#39;", "'"):gsub("&lt;", "<"):gsub("&gt;", ">"):gsub("&#(%d+);", function(n)
		n = tonumber(n)
		return n and n < 128 and string.char(n) or ""
	end):gsub("&amp;", "&")
	s = s:gsub("[ \t]+", " "):gsub(" *\n *", "\n"):gsub("\n\n+", "\n\n"):gsub("^%s+", ""):gsub("%s+$", "")
	if s == "" then
		return nil
	end
	if max and #s > max then
		s = s:sub(1, max):gsub("%s+%S*$", "") .. "…"
	end
	return s
end

--- "2021-10-19T00:00:00+0000" -> "19 Oct, 2021" (the store's own way of writing dates, which the page reads).
local function date_of(iso)
	local y, m, d = tostring(iso or ""):match("^(%d%d%d%d)%-(%d%d)%-(%d%d)")
	if not y or not MONTHS[tonumber(m)] then
		return nil
	end
	return string.format("%d %s, %s", tonumber(d), MONTHS[tonumber(m)], y)
end

--- Names from gamesdb lists ({ name = "..." } or { name = { ["*"] = ... } }), without repeats.
local function names(list)
	local out, seen = {}, {}
	for _, v in ipairs(type(list) == "table" and list or {}) do
		local n = type(v) == "table" and loc(v.name) or loc(v)
		if n and not seen[n:lower()] then
			seen[n:lower()] = true
			out[#out + 1] = n
		end
	end
	return out
end

local function fill(p, field, value)
	if value ~= nil and (p[field] == nil or (type(p[field]) == "table" and #p[field] == 0)) and not (type(value) == "table" and #value == 0) then
		p[field] = value
	end
end

local function pic(p, kind, url)
	if type(url) == "string" and url:match("^https://") and not p.images[kind] then
		p.images[kind] = url
	end
end

--- gamesdb picture address: "...{formatter}.{ext}?namespace=gamesdb" -> the full-size picture.
local function gdb_pic(v, ext)
	local f = type(v) == "table" and v.url_format
	if type(f) ~= "string" then
		return nil
	end
	return (f:gsub("{formatter}", ""):gsub("{ext}", ext or "jpg"))
end

-- ---- sources ---------------------------------------------------------------------------------------------------------------------------------

local function from_gamesdb(p, store, id)
	local g = get_json("https://gamesdb.gog.com/platforms/" .. store .. "/external_releases/" .. url_encode(id))
	if not g then
		return
	end
	local game = type(g.game) == "table" and g.game or {}
	fill(p, "name", loc(g.title) or loc(game.title))
	fill(p, "short_description", plain(loc(g.summary) or loc(game.summary), 700))
	fill(p, "developers", names(game.developers))
	fill(p, "publishers", names(game.publishers))
	fill(p, "genres", names(game.genres))
	fill(p, "release_date", date_of(g.first_release_date or game.first_release_date))
	pic(p, "cover", gdb_pic(game.vertical_cover or game.cover))
	pic(p, "background", gdb_pic(game.background))
	pic(p, "logo", gdb_pic(game.logo or g.logo, "png"))
	local shots = {}
	for i, s in ipairs(type(game.screenshots) == "table" and game.screenshots or {}) do
		if i > 8 then
			break
		end
		shots[#shots + 1] = gdb_pic(s)
	end
	fill(p, "screenshots", shots)
	local steam = {}
	for _, rel in ipairs(type(game.releases) == "table" and game.releases or {}) do
		if rel.platform_id == "steam" and tostring(rel.external_id or ""):match("^%d+$") then
			steam[#steam + 1] = tonumber(rel.external_id)
		end
	end
	fill(p, "steam", steam)
	p.sources[#p.sources + 1] = "GOG games database"
end

local function from_gog(p, id)
	local g = get_json("https://api.gog.com/products/" .. url_encode(id) .. "?expand=description")
	if not g then
		return
	end
	fill(p, "name", g.title)
	local d = type(g.description) == "table" and g.description or {}
	fill(p, "short_description", plain(d.lead, 700) or plain(d.full, 700))
	if type(g.links) == "table" and type(g.links.product_card) == "string" and g.links.product_card:match("^https://") then
		p.url = p.url or g.links.product_card
	end
	local im = type(g.images) == "table" and g.images or {}
	local bg = type(im.background) == "string" and im.background:gsub("^//", "https://") or nil
	pic(p, "background", bg)
	p.sources[#p.sources + 1] = "GOG"
end

local epic_items -- the Epic launcher's catalog, read once per Steam session

local function epic_catalog()
	if epic_items ~= nil then
		return epic_items or nil
	end
	epic_items = false
	local pd = os.getenv("ProgramData") or "C:\\ProgramData"
	local f = io.open(pd .. "\\Epic\\EpicGamesLauncher\\Data\\Catalog\\catcache.bin", "rb")
	if not f then
		return nil
	end
	local raw = f:read("*a")
	f:close()
	local ok, items = pcall(function()
		return json.decode(base64.decode(raw) or "")
	end)
	if ok and type(items) == "table" then
		epic_items = items
	else
		logger:warn("storepage: Epic catalog could not be read")
	end
	return epic_items or nil
end

local function from_epic(p, app)
	local items = epic_catalog()
	if not items then
		return
	end
	for _, it in ipairs(items) do
		local hit = false
		for _, r in ipairs(type(it) == "table" and type(it.releaseInfo) == "table" and it.releaseInfo or {}) do
			if type(r) == "table" and r.appId == app then
				hit = true
			end
		end
		if hit then
			fill(p, "name", it.title)
			if type(it.description) == "string" and it.description ~= it.title then
				fill(p, "short_description", plain(it.longDescription or it.description, 700))
			end
			if type(it.developer) == "string" and it.developer ~= "" then
				fill(p, "developers", { it.developer })
			end
			for _, k in ipairs(type(it.keyImages) == "table" and it.keyImages or {}) do
				if type(k) == "table" then
					if k.type == "DieselGameBoxTall" then
						pic(p, "cover", k.url)
					elseif k.type == "DieselGameBox" then
						pic(p, "background", k.url)
					elseif k.type == "DieselGameBoxLogo" then
						pic(p, "logo", k.url)
					end
				end
			end
			p.sources[#p.sources + 1] = "Epic Games Launcher"
			return
		end
	end
end

--- Values of one infobox row template: {{Infobox game/row/developer|Name}} ...
local function rows(w, kind)
	local out, seen = {}, {}
	for raw in w:gmatch("{{Infobox game/row/" .. kind .. "|([^|}]+)") do
		local v = raw:gsub("^%s+", ""):gsub("%s+$", "")
		if v ~= "" and not seen[v:lower()] then
			seen[v:lower()] = true
			out[#out + 1] = v
		end
	end
	return out
end

local function from_pcgw(p, title)
	if not title or title == "" then
		return
	end
	local page = title:gsub(" ", "_")
	local w = get_json("https://www.pcgamingwiki.com/w/api.php?action=parse&prop=wikitext&format=json&redirects=1&page=" .. url_encode(page))
	w = w and type(w.parse) == "table" and type(w.parse.wikitext) == "table" and w.parse.wikitext["*"]
	if type(w) ~= "string" or not w:find("{{Infobox game", 1, true) then
		return
	end
	fill(p, "name", title)
	fill(p, "developers", rows(w, "developer"))
	fill(p, "publishers", rows(w, "publisher"))
	local date = w:match("{{Infobox game/row/date|Windows|([^|}]+)")
	fill(p, "release_date", date and date:gsub("^%s+", ""):gsub("%s+$", "") or nil)
	local genres = w:match("{{Infobox game/row/taxonomy/genres%s*|([^}]*)}}")
	if genres then
		local list = {}
		for raw in genres:gmatch("[^,]+") do
			local g = raw:gsub("^%s+", ""):gsub("%s+$", "")
			if g ~= "" then
				list[#list + 1] = g
			end
		end
		fill(p, "genres", list)
	end
	local intro = w:match("|introduction[ \t]*=[ \t]*(.-)\n|")
	fill(p, "short_description", plain(intro, 700))
	local cover = w:match("|cover%s*=%s*([^\n|]+)")
	cover = cover and cover:gsub("^%s+", ""):gsub("%s+$", "")
	if cover and cover ~= "" then
		pic(p, "cover", "https://www.pcgamingwiki.com/wiki/Special:FilePath/" .. url_encode(cover:gsub(" ", "_")))
	end
	p.sources[#p.sources + 1] = "PCGamingWiki"
end

-- ---- pictures kept beside the page ---------------------------------------------------------------------------------------------------------------

local function picture_type(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local size = f:seek("end")
	f:seek("set", 0)
	local head = f:read(12) or ""
	f:close()
	if not size or size == 0 or size > MAX_PICTURE then
		return nil
	end
	local b1, b2 = head:byte(1, 2)
	if b1 == 0xFF and b2 == 0xD8 then
		return "jpg"
	elseif b1 == 0x89 and b2 == 0x50 then
		return "png"
	elseif head:sub(1, 4) == "RIFF" and head:sub(9, 12) == "WEBP" then
		return "webp"
	end
	return nil
end

--- Downloads the cover, background and logo into the page's folder (`http.request` cuts binary bodies; `http.download` writes the file).
local function keep_pictures(p, folder)
	p.files = {}
	if not ok_http or not http.download then
		return
	end
	if ok_fs then
		pcall(fs.create_directories, folder)
	end
	for _, kind in ipairs({ "cover", "background", "logo" }) do
		local url = p.images[kind]
		if url then
			local tmp = folder .. "/" .. kind .. ".tmp"
			local ok, res = pcall(http.download, url, tmp)
			local ext = ok and res and res.status == 200 and picture_type(tmp)
			if ext then
				local final = folder .. "/" .. kind .. "." .. ext
				for _, e in ipairs({ "jpg", "png", "webp" }) do
					os.remove(folder .. "/" .. kind .. "." .. e)
				end
				if os.rename(tmp, final) then
					p.files[kind] = final
				end
			end
			os.remove(tmp)
		end
	end
end

-- ---- the page -------------------------------------------------------------------------------------------------------------------------------------

local function plain_key(s)
	return (tostring(s or ""):lower():gsub("[^%w]", ""))
end

--- The page for a store id (`store` = "gog" / "epic" with `id`), or for a title alone (`store` = "" or any other store, `id` = "").
function M.get(store, id, title, online)
	store = tostring(store or "")
	id = tostring(id or "")
	title = tostring(title or "")
	local by_id = (store == "gog" or store == "epic") and id ~= ""
	local key = by_id and (store .. "-" .. id:gsub("[^%w%-_]", "")) or ("title-" .. plain_key(title))
	if key == "title-" then
		return { ok = false }
	end
	local folder = DIR .. "/" .. key
	if ok_fs then
		pcall(fs.create_directories, DIR)
	end
	local s = Store.new(DIR .. "/" .. key .. ".json")
	local old = s:get("page")
	local now = os.time()
	if type(old) == "table" and old.v == VERSION and now - (old.at or 0) < (old.ok and KEEP or DAY) then
		return old
	end
	local p = { v = VERSION, at = now, ok = false, key = key, store = by_id and store or nil, id = by_id and id or nil, images = {}, sources = {} }
	if by_id and online ~= false then
		pcall(from_gamesdb, p, store, id)
	end
	if by_id and store == "gog" and online ~= false then
		pcall(from_gog, p, id)
	end
	if by_id and store == "epic" then
		pcall(from_epic, p, id)
	end
	if online ~= false and (not p.developers or not p.short_description) then
		pcall(from_pcgw, p, p.name or title)
	end
	p.ok = (p.short_description ~= nil or (p.developers and #p.developers > 0)) and true or false
	if not p.ok then
		if online == false then
			return type(old) == "table" and old or p -- nothing asked: what was kept stays
		end
		if type(old) == "table" and old.ok then
			old.at = now - KEEP + DAY -- the sources did not answer: the kept page is used, and asked again tomorrow
			s:set("page", old)
			return old
		end
	elseif online ~= false then
		pcall(keep_pictures, p, folder)
	end
	s:set("page", p)
	return p
end

--- A kept picture as base64 (for "use as artwork"): only files inside the pages folder.
function M.picture(path)
	path = tostring(path or ""):gsub("\\", "/")
	if path:sub(1, #DIR + 1):lower() ~= (DIR .. "/"):gsub("\\", "/"):lower() or path:find("%.%.") then
		return nil, "Not a store page picture."
	end
	local ext = picture_type(path)
	if not ext then
		return nil, "Picture not found."
	end
	local f = io.open(path, "rb")
	local data = f and f:read("*a")
	if f then
		f:close()
	end
	if not data then
		return nil, "Picture not found."
	end
	local ok_u, utils = pcall(require, "utils")
	local b64 = ok_u and type(utils) == "table" and type(utils.base64_encode) == "function" and utils.base64_encode(data) or nil
	return { b64 = (type(b64) == "string" and #b64 > 0) and b64 or base64.encode(data), ext = ext }
end

return M
