--[[
	News / update-history fetch for the "News & Updates" panel shown on
	non-Steam game pages (using the resolved Steam AppID of the matched game).

	Source: ISteamNews/GetNewsForApp/v2 -- public, no key. Confirmed live
	2026-10-06 (HELLDIVERS 2, 553850):
	  - `tags=patchnotes` filters to developer posts tagged as patch notes
	    (= "update history").
	  - `feeds=steam_community_announcements` restricts to official posts
	    (drops third-party feeds like SteamDB / press sites).
	  - Items carry `tags` (e.g. {"patchnotes"}), `date`, `title`, `contents`.
	Done in the Lua backend (not a browser fetch) so CORS never applies.

	Modes:
	  "updates"  patch notes only; if the game has none tagged, falls back to
	             official announcements and says so (`fallback = true`)
	  "news"     official announcements (includes patch notes)
	  "all"      everything, including third-party feeds
]]

local json   = require("json")
local logger = require("logger")

local ok_http, http = pcall(require, "http")

local M = {}

local CACHE_TTL_SECONDS = 30 * 60
local cache = {} -- key -> { at = os.time(), payload = <table> }

local ENTITIES = { amp = "&", lt = "<", gt = ">", quot = '"', apos = "'", nbsp = " " }

--- Cut `s` to at most `limit` bytes without splitting a UTF-8 sequence,
--- preferring a word boundary, appending an ellipsis when something was cut.
local function truncate(s, limit)
	if #s <= limit then
		return s
	end
	local cut = limit
	while cut > 0 do
		local b = s:byte(cut + 1)
		if b and b >= 0x80 and b < 0xC0 then
			cut = cut - 1 -- landed mid-character, back up
		else
			break
		end
	end
	local piece = s:sub(1, cut)
	local space = piece:match("^.*()%s")
	if space and space > limit * 0.6 then
		piece = piece:sub(1, space - 1)
	end
	return piece .. "\226\128\166" -- "…"
end

--- Steam news bodies are BBCode / light HTML. The panel shows plain text
--- only (never injects markup), so strip everything down to readable text.
local function to_plain(s, limit)
	s = s or ""
	-- Steam's embedded browser has no emoji font: 4-byte UTF-8 sequences (all
	-- emoji) and the emoji variation selector render as empty tofu boxes
	-- (confirmed live, same in Steam's own store UI), so drop them.
	s = s:gsub("[\240-\244][\128-\191][\128-\191][\128-\191]", "")
	s = s:gsub("\239\184\143", "")
	s = s:gsub("%[img[^%]]*%].-%[/img%]", "")
	s = s:gsub("{STEAM_CLAN_IMAGE}[^%s%]]*", "")
	s = s:gsub("%[%*%]", " \226\128\162 ") -- list bullets -> "•"
	s = s:gsub("%[/%*%]", " ")
	s = s:gsub("%[/?[%a][^%]]*%]", " ")
	s = s:gsub("<[^>]*>", " ")
	s = s:gsub("&#(%d+);", function(n)
		n = tonumber(n)
		if n and n < 128 then
			return string.char(n)
		end
		return " "
	end)
	s = s:gsub("&(%a+);", function(e)
		return ENTITIES[e] or " "
	end)
	s = s:gsub("%s+", " ")
	s = s:match("^%s*(.-)%s*$") or s
	return truncate(s, limit)
end

--- Developers often post patch notes WITHOUT Steam's `patchnotes` tag, so
--- tag-only filtering misses real updates. Heuristic on the title (lowercased).
local UPDATE_WORDS = {
	"patch", "update", "hotfix", "hot fix", "changelog", "change log", "release notes",
	"version", "fixes", "bugfix", "bug fix", "build %d", "balance", "playtest",
}

local function looks_like_update(item)
	if item.patchnotes then
		return true
	end
	local t = (item.title or ""):lower()
	for _, w in ipairs(UPDATE_WORDS) do
		if t:find(w) then
			return true
		end
	end
	return t:find("%f[%d]v?%d+%.%d+") ~= nil -- "0.1.015", "v1.2", "7.0.1"
end

--- Languages written in a non-Latin script. A reader of any OTHER language doesn't want Cyrillic / CJK /
--- Arabic ... press posts (Steam's news feed mixes in regional sites such as PlayGround.ru for popular games).
local NON_LATIN_LANGS = {
	russian = true, ukrainian = true, bulgarian = true, greek = true, thai = true, japanese = true,
	koreana = true, schinese = true, tchinese = true, arabic = true,
}

--- Share of the letters in `s` that are not Latin script (0..1). Counted from the UTF-8 lead bytes (no utf8 library:
--- a crash was traced to it in the plugin host): A-Z a-z and C3..C9 (accented Latin) are Latin; CD..DF (Greek,
--- Cyrillic, Hebrew, Arabic), E0 (Thai, Indic) and E3..ED (CJK, Hangul) are not; everything else is neutral.
local function non_latin_share(s)
	local latin, other = 0, 0
	for i = 1, #s do
		local b = s:byte(i)
		if (b >= 0x41 and b <= 0x5A) or (b >= 0x61 and b <= 0x7A) or (b >= 0xC3 and b <= 0xC9) then
			latin = latin + 1
		elseif (b >= 0xCD and b <= 0xE0) or (b >= 0xE3 and b <= 0xED) then
			other = other + 1
		end
	end
	local total = latin + other
	return total == 0 and 0 or other / total
end

local function is_foreign(title)
	local ok, share = pcall(non_latin_share, title or "")
	return ok and share > 0.3
end

local function fetch_items(appid, count, tags, official_only, skip_foreign)
	local url = "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=" .. tostring(appid)
		.. "&count=" .. tostring(count) .. "&maxlength=1500&format=json"
	if tags then
		url = url .. "&tags=" .. tags
	end
	if official_only then
		url = url .. "&feeds=steam_community_announcements"
	end

	local call_ok, res = pcall(http.request, url, { method = "GET", timeout = 12 })
	if not call_ok or not res or res.status ~= 200 then
		logger:warn("news: request failed (" .. tostring(call_ok and res and res.status or res) .. ") for appid " .. tostring(appid))
		return nil
	end
	local decode_ok, data = pcall(json.decode, res.body)
	if not decode_ok or type(data) ~= "table" or type(data.appnews) ~= "table" then
		logger:warn("news: unexpected response shape for appid " .. tostring(appid))
		return nil
	end

	local items = {}
	for _, it in ipairs(data.appnews.newsitems or {}) do
		local is_patch = false
		for _, t in ipairs(it.tags or {}) do
			if t == "patchnotes" then
				is_patch = true
			end
		end
		local link = it.url
		if it.feedname == "steam_community_announcements" and it.gid then
			-- The store's /news/app/<id>/view/<gid> page spins forever inside
			-- Steam's embedded browser (confirmed live); the community
			-- announcement page is server-rendered and loads.
			link = "https://steamcommunity.com/games/" .. tostring(appid) .. "/announcements/detail/" .. tostring(it.gid)
		end
		-- first embedded image (a Steam-hosted clan image) as a thumbnail
		local thumb
		local img = (it.contents or ""):match("{STEAM_CLAN_IMAGE}(/[^%s%[%]\"']+)")
		if img then
			thumb = "https://clan.akamai.steamstatic.com/images" .. img
		else
			thumb = (it.contents or ""):match('<img[^>]-src="(https://[^"]+)"')
		end
		if not (skip_foreign and is_foreign(it.title)) then
		table.insert(items, {
			thumb = thumb,
			gid = tostring(it.gid),
			title = to_plain(it.title, 140),
			url = link,
			date = it.date,
			feed = it.feedlabel,
			patchnotes = is_patch,
			text = to_plain(it.contents, 360),
		})
		end
	end
	return items
end

--- Steam's own Activity feed (what a native game page lists): partner events with their type (News / Regular Update /
--- Major Update ...), capsule art and a summary. Same data the Steam client uses; no key needed.
local UA = "GamePageEnhancer/0.2 (Steam plugin; news)"
local UPDATE_TYPES = { [12] = true, [13] = true, [14] = true } -- small update / regular update / major update

local function first_string(list)
	if type(list) ~= "table" then
		return nil
	end
	for i = 1, 40 do
		local v = list[i]
		if type(v) == "string" and v ~= "" then
			return v
		end
	end
	return nil
end

local function fetch_events(appid, count, lang, skip_foreign)
	local url = "https://store.steampowered.com/events/ajaxgetpartnereventspageable/?clan_accountid=0&appid=" .. tostring(appid)
		.. "&offset=0&count=" .. tostring(count) .. "&l=" .. lang .. "&origin=https://store.steampowered.com"
	local call_ok, res = pcall(http.request, url, { method = "GET", timeout = 12, headers = { ["User-Agent"] = UA } })
	if not call_ok or not res or res.status ~= 200 then
		logger:warn("news: events request failed for appid " .. tostring(appid))
		return nil
	end
	local decode_ok, data = pcall(json.decode, res.body)
	if not decode_ok or type(data) ~= "table" or type(data.events) ~= "table" then
		return nil
	end
	local items = {}
	for _, e in ipairs(data.events) do
		local ab = type(e.announcement_body) == "table" and e.announcement_body or {}
		local jd = {}
		if type(e.jsondata) == "string" then
			local ok, v = pcall(json.decode, e.jsondata)
			if ok and type(v) == "table" then
				jd = v
			end
		end
		local title = to_plain(e.event_name or ab.headline, 140)
		if title ~= "" and not (skip_foreign and is_foreign(title)) then
			local clan = tostring(ab.clanid or "")
			local img = first_string(jd.localized_capsule_image) or first_string(jd.localized_title_image)
			local thumb
			if img and clan ~= "" then
				thumb = "https://clan.akamai.steamstatic.com/images/" .. clan .. "/" .. img
			else
				local body_img = tostring(ab.body or ""):match("{STEAM_CLAN_IMAGE}(/[^%s%[%]\"']+)")
				thumb = body_img and ("https://clan.akamai.steamstatic.com/images" .. body_img) or nil
			end
			local summary = first_string(jd.localized_summary)
			local etype = tonumber(e.event_type) or 0
			local gid = tostring(ab.gid or e.gid)
			table.insert(items, {
				gid = tostring(e.gid),
				eid = tostring(e.gid), -- the partner-event id Steam's own event popup opens by
				comments = tonumber(ab.commentcount) or tonumber(ab.comment_count) or tonumber(e.comment_count),
				likes = tonumber(ab.voteupcount) or tonumber(ab.votes_up),
				title = title,
				url = "https://steamcommunity.com/games/" .. tostring(appid) .. "/announcements/detail/" .. gid,
				date = tonumber(e.rtime32_start_time) or tonumber(ab.posttime) or 0,
				etype = etype,
				patchnotes = UPDATE_TYPES[etype] or false,
				thumb = thumb,
				text = to_plain(summary or ab.body, 320),
			})
		end
	end
	return items
end

--- @param appid number resolved Steam AppID
--- @param mode string "updates" | "news" | "all"
--- @param count number
--- @return table payload { ok, items?, fallback?, error? }
function M.get(appid, mode, count, lang)
	if not ok_http or not http then
		return { ok = false, error = "http module unavailable" }
	end
	count = math.max(1, math.min(tonumber(count) or 5, 50))
	mode = (mode == "news" or mode == "all") and mode or "updates"
	lang = type(lang) == "string" and lang ~= "" and lang or "english"
	local skip_foreign = not NON_LATIN_LANGS[lang]

	local key = tostring(appid) .. "|" .. mode .. "|" .. tostring(count) .. "|" .. (skip_foreign and "l" or "x")
	local hit = cache[key]
	if hit and (os.time() - hit.at) < CACHE_TTL_SECONDS then
		return hit.payload
	end

	local payload = M.build(appid, mode, count, skip_foreign, lang)
	if payload.ok and skip_foreign and #payload.items == 0 then
		payload = M.build(appid, mode, count, false, lang) -- everything is foreign-script: better than an empty panel
	end
	if payload.ok then
		cache[key] = { at = os.time(), payload = payload }
	end
	return payload
end

local function build_from_events(appid, mode, count, skip_foreign, lang)
	local events = fetch_events(appid, 100, lang, skip_foreign)
	if not events or #events == 0 then
		return nil
	end
	local items, fallback = {}, false
	if mode == "updates" then
		for _, it in ipairs(events) do
			if UPDATE_TYPES[it.etype] or looks_like_update(it) then
				table.insert(items, it)
			end
		end
		if #items == 0 then
			items, fallback = events, true
		end
	elseif mode == "all" then
		-- press and other third-party feeds, merged in by date
		local seen = {}
		for _, it in ipairs(events) do
			seen[it.title] = true
			table.insert(items, it)
		end
		for _, it in ipairs(fetch_items(appid, count * 3, nil, false, skip_foreign) or {}) do
			if it.feed ~= "Community Announcements" and not seen[it.title] then
				table.insert(items, it)
			end
		end
		table.sort(items, function(a, b)
			return (a.date or 0) > (b.date or 0)
		end)
	else
		items = events
	end
	local out = {}
	for i = 1, math.min(count, #items) do
		out[i] = items[i]
	end
	return { ok = true, items = out, fallback = fallback }
end

function M.build(appid, mode, count, skip_foreign, lang)
	local from_events = build_from_events(appid, mode, count, skip_foreign, lang or "english")
	if from_events then
		return from_events
	end
	local items, fallback
	if mode == "updates" then
		-- tagged patch notes + official posts that merely LOOK like updates,
		-- merged newest-first and de-duplicated
		local tagged = fetch_items(appid, count, "patchnotes", true, skip_foreign) or {}
		local official = fetch_items(appid, math.max(count * 4, 20), nil, true, skip_foreign)
		if not official and #tagged == 0 then
			items = nil
		else
			local seen, merged = {}, {}
			for _, it in ipairs(tagged) do
				seen[it.gid] = true
				table.insert(merged, it)
			end
			for _, it in ipairs(official or {}) do
				if not seen[it.gid] and looks_like_update(it) then
					seen[it.gid] = true
					table.insert(merged, it)
				end
			end
			table.sort(merged, function(a, b)
				return (a.date or 0) > (b.date or 0)
			end)
			items = {}
			for i = 1, math.min(count, #merged) do
				items[i] = merged[i]
			end
			if #items == 0 then
				items = fetch_items(appid, count, nil, true)
				fallback = true
			end
		end
	elseif mode == "news" then
		items = fetch_items(appid, count * 2, nil, true, skip_foreign)
	else
		items = fetch_items(appid, count * 4, nil, false, skip_foreign)
	end

	if not items then
		return { ok = false, error = "could not reach Steam news" }
	end
	while #items > count do
		table.remove(items)
	end

	return { ok = true, items = items, fallback = fallback or false }
end

-- --------------------------------------------------------------------------
-- Store-page facts (appdetails) -- used to decide whether to show a DLC link,
-- and available for an "About" panel later.
-- --------------------------------------------------------------------------

local INFO_TTL_SECONDS = 6 * 60 * 60
local info_cache = {}

local function names_of(list)
	local out = {}
	for _, v in ipairs(list or {}) do
		local text = type(v) == "table" and v.description or tostring(v)
		-- store entries with a missing localisation come back as "#category_foo_bar"
		if text:sub(1, 1) == "#" then
			text = text:gsub("^#category_", ""):gsub("^#tag_", ""):gsub("^#", ""):gsub("_", " ")
			text = text:sub(1, 1):upper() .. text:sub(2)
		end
		table.insert(out, text)
	end
	return out
end

--- Store category ids (what Steam's Game Info feature badges are keyed by).
local function ids_of(list)
	local out = {}
	for _, v in ipairs(list or {}) do
		if type(v) == "table" and tonumber(v.id) then
			table.insert(out, tonumber(v.id))
		end
	end
	return out
end

local reviews_cache = {}

--- The store's user-review summary { desc, positive, total, percent } (nil when it has none or did not answer). Its own call because
--- the page reads the store's other facts itself (the review service does not allow the page to read it), see frontend/webFetch.ts.
function M.reviews(appid)
	local hit = reviews_cache[appid]
	if hit and (os.time() - hit.at) < INFO_TTL_SECONDS then
		return hit.reviews
	end
	if not ok_http or not http then
		return nil
	end
	local reviews
	local rok, rres = pcall(http.request, "https://store.steampowered.com/appreviews/" .. tostring(appid) .. "?json=1&num_per_page=0&language=all&purchase_type=all", { method = "GET", timeout = 8 })
	if rok and rres and rres.status == 200 then
		local dok, rdata = pcall(json.decode, rres.body)
		local q = dok and type(rdata) == "table" and rdata.query_summary
		if type(q) == "table" and (q.total_reviews or 0) > 0 then
			reviews = {
				desc = q.review_score_desc,
				positive = q.total_positive,
				total = q.total_reviews,
				percent = math.floor(100 * (q.total_positive or 0) / q.total_reviews + 0.5),
			}
		end
		reviews_cache[appid] = { at = os.time(), reviews = reviews }
	end
	return reviews
end

--- @param appid number real Steam AppID
--- @return table { ok, name?, dlc_count?, short_description?, developers?, publishers?, release_date?, genres?, error? }
function M.app_info(appid)
	if not ok_http or not http then
		return { ok = false, error = "http module unavailable" }
	end
	local hit = info_cache[appid]
	if hit and (os.time() - hit.at) < INFO_TTL_SECONDS then
		return hit.payload
	end

	local url = "https://store.steampowered.com/api/appdetails?appids=" .. tostring(appid) .. "&l=english"
	local call_ok, res = pcall(http.request, url, { method = "GET", timeout = 12 })
	if not call_ok or not res or res.status ~= 200 then
		return { ok = false, error = "store unreachable" }
	end
	local decode_ok, data = pcall(json.decode, res.body)
	local entry = decode_ok and type(data) == "table" and data[tostring(appid)]
	if type(entry) ~= "table" or not entry.success or type(entry.data) ~= "table" then
		return { ok = false, error = "store has no details for this app" }
	end

	local d = entry.data

	-- category ids: 29 = Steam Trading Cards (=> Points Shop + Market links on
	-- the native row), 30/51 = Steam Workshop
	local has_cards, has_workshop = false, false
	for _, c in ipairs(d.categories or {}) do
		if c.id == 29 then
			has_cards = true
		elseif c.id == 30 or c.id == 51 then
			has_workshop = true
		end
	end

	-- user-review summary (public, no key); best-effort, never blocks the rest
	local reviews = M.reviews(appid)

	local payload = {
		ok = true,
		has_cards = has_cards,
		has_workshop = has_workshop,
		reviews = reviews,
		metacritic = type(d.metacritic) == "table" and d.metacritic.score or nil,
		website = type(d.website) == "string" and d.website or nil,
		name = d.name,
		dlc_count = type(d.dlc) == "table" and #d.dlc or 0,
		short_description = to_plain(d.short_description, 400),
		developers = d.developers or {},
		publishers = d.publishers or {},
		release_date = type(d.release_date) == "table" and d.release_date.date or nil,
		genres = names_of(d.genres),
		categories = names_of(d.categories),
		category_ids = ids_of(d.categories),
	}
	info_cache[appid] = { at = os.time(), payload = payload }
	return payload
end

return M
