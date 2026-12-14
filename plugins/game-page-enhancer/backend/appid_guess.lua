--[[
	AppID guessing: given a non-Steam shortcut's display name, search Steam's
	public store search endpoint and score candidates by name similarity.

	`http` is CONFIRMED real (2026-09-24) -- the already-installed, working
	`non-steam-linker` plugin depends on `require("http")` and
	`http.request(url, {method="GET", timeout=8})` for its own store search.
	Matched that exact call shape here instead of the previously-guessed
	`http.get(url, {...})`. Every call is still pcall-guarded and fails soft
	(returns ok=false with a message), since a bad response shouldn't crash
	the whole backend, but the module itself is no longer in doubt.
]]

local json       = require("json")
local logger     = require("logger")

local M = {}

local ok_http, http = pcall(require, "http")

-- --------------------------------------------------------------------------
-- Name normalization
-- --------------------------------------------------------------------------

--- Edition/release-noise suffixes that commonly appear on a shortcut's
--- display name but not on the store's canonical title (or vice versa) --
--- stripped before comparison so e.g. "Doom Eternal Deluxe Edition"
--- matches "DOOM Eternal". Longest/most-specific phrases first so a
--- shorter one doesn't partially eat a longer one first.
local EDITION_SUFFIXES = {
	"game of the year edition", "goty edition", "definitive edition",
	"ultimate edition", "complete edition", "enhanced edition",
	"deluxe edition", "gold edition", "special edition", "anniversary edition",
	"director's cut", "directors cut", "remastered edition", "remastered",
	"redux", "hd edition", "goty",
}

--- Roman numerals I-XX <-> arabic, both directions folded to arabic during
--- comparison so "Civilization VI" and "Civilization 6" score as equal.
--- Small fixed table, not a general converter -- sequel numbers rarely go
--- past the low teens.
local ROMAN_TO_ARABIC = {
	i = "1", ii = "2", iii = "3", iv = "4", v = "5", vi = "6", vii = "7",
	viii = "8", ix = "9", x = "10", xi = "11", xii = "12", xiii = "13",
	xiv = "14", xv = "15",
}

--- Strip characters commonly seen decorating shortcut names (leading "*" from
--- some other installed plugin's own marking convention, trademark symbols,
--- edition/version noise) before searching, so search terms stay clean.
local function normalize_name(name)
	local n = name
	n = n:gsub("^%*+%s*", "") -- leading "*" seen on many shortcut names in this user's list
	n = n:gsub("%.exe$", "")
	n = n:gsub("\226\132\162", ""):gsub("\194\174", ""):gsub("\194\169", "") -- (tm) (R) (c) as UTF-8 sequences: a byte class would also cut bytes out of letters like e-acute
	n = n:gsub("%s+", " ")
	n = n:match("^%s*(.-)%s*$") or n
	return n
end

--- Cheap case/punctuation-insensitive comparable form, for similarity scoring.
--- Also strips known edition-noise phrases and folds roman numerals to
--- arabic, so scoring compares the actual title rather than release cruft.
local function simplify(s)
	s = s:lower()
	s = s:gsub("\226\132\162", ""):gsub("\194\174", ""):gsub("\194\169", "")
	s = s:gsub("[:,'\"!?.]", "")
	s = s:gsub("[%-_]", " ")
	s = s:gsub("%s+", " ")
	s = s:match("^%s*(.-)%s*$") or s

	for _, suffix in ipairs(EDITION_SUFFIXES) do
		-- only strip from the END of the string -- a phrase like "gold"
		-- appearing mid-title (e.g. a game actually named "Gold Rush") is
		-- real content, not release noise.
		local pattern = "%s*" .. suffix:gsub("%p", "%%%1") .. "$"
		s = s:gsub(pattern, "")
	end
	s = s:match("^%s*(.-)%s*$") or s

	-- fold each whole word that's a bare roman numeral to arabic digits
	local words = {}
	for word in s:gmatch("%S+") do
		table.insert(words, ROMAN_TO_ARABIC[word] or word)
	end
	return table.concat(words, " ")
end

--- Millennium's http module type defs (checked) don't declare a url_encode
--- helper, so this is our own -- standard percent-encoding, space as %20
--- (not "+", since this goes in a query string via manual concatenation,
--- not a application/x-www-form-urlencoded body).
local function url_encode(s)
	return (s:gsub("[^%w%-%.%_%~]", function(c)
		return string.format("%%%02X", string.byte(c))
	end))
end

--- Confidence in [0,1] for how likely `candidate_name` is the same game as
--- `query_name`. Deliberately simple (exact/substring/prefix checks, not a
--- real edit-distance metric) -- good enough to separate "obviously right"
--- from "needs a human to confirm", which is all this is used for.
local function score_match(query_name, candidate_name)
	local q = simplify(query_name)
	local c = simplify(candidate_name)
	if q == "" or c == "" then
		return 0
	end
	if q == c then
		return 0.98
	end
	if c:find(q, 1, true) or q:find(c, 1, true) then
		return 0.75
	end
	-- share a decent prefix (handles "Half-Life 2: Lost Coast" vs "Half-Life 2")
	local shorter, longer = q, c
	if #longer < #shorter then
		shorter, longer = longer, shorter
	end
	local prefix_len = 0
	for i = 1, #shorter do
		if shorter:sub(i, i) == longer:sub(i, i) then
			prefix_len = i
		else
			break
		end
	end
	if prefix_len >= 6 or (prefix_len > 0 and prefix_len == #shorter) then
		return 0.4 + 0.3 * (prefix_len / #shorter)
	end
	return 0.15
end

-- --------------------------------------------------------------------------
-- Steam store search (primary source -- fast, but region-filtered and blind
-- to delisted/unlisted apps)
-- --------------------------------------------------------------------------

local function search_store(query)
	-- Steam's public (informal but widely used) store search endpoint --
	-- no auth required, returns { total, items: [{id, name, ...}] }.
	local url = "https://store.steampowered.com/api/storesearch/?term=" .. url_encode(query) .. "&l=english&cc=US"

	local call_ok, response = pcall(http.request, url, { method = "GET", timeout = 8 })
	if not call_ok then
		logger:error("appid_guess: http.request threw: " .. tostring(response))
		return false, "request failed: " .. tostring(response)
	end
	if not response or response.status ~= 200 then
		return false, "unexpected response status: " .. tostring(response and response.status)
	end

	local decode_ok, decoded = pcall(json.decode, response.body)
	if not decode_ok then
		logger:error("appid_guess: failed to parse response: " .. tostring(decoded))
		return false, "could not parse response"
	end

	local items = decoded and decoded.items
	if type(items) ~= "table" then
		return true, {} -- valid response, just no results
	end

	local results = {}
	for _, item in ipairs(items) do
		if item.id and item.name then
			table.insert(results, { appid = item.id, name = item.name })
		end
	end
	return true, results
end

-- --------------------------------------------------------------------------
-- Public API
-- --------------------------------------------------------------------------

-- Names that say nothing about the game -- a shortcut pointing at
-- "Launcher.exe" / "game.exe" would otherwise search the store for those.
local GENERIC_ALT_NAMES = {
	launcher = true, game = true, start = true, play = true, run = true, main = true,
	setup = true, install = true, bin = true, win64 = true, win32 = true, x64 = true,
	app = true, client = true, shipping = true, binaries = true, release = true,
	steam = true, stub = true, bootstrap = true,
	-- programs a shortcut starts the game through (stores.lua): their name is not the game's
	conhost = true, explorer = true, cmd = true, powershell = true, pwsh = true, rundll32 = true, system32 = true, windows = true,
	legendary = true, heroic = true, epicgameslauncher = true, galaxyclient = true, upc = true, uplay = true, ubisoftconnect = true,
	eadesktop = true, origin = true, itch = true,
}

--- Extra search names derived from the shortcut's own exe / folder -- the
--- install folder's name is often a much better title than a display name
--- like "Launcher". Returns only plausible, deduplicated, non-generic ones.
local function derive_alt_names(display_query, exe, start_dir)
	local seen = { [simplify(display_query)] = true }
	local out = {}
	local function consider(raw)
		if not raw or raw == "" then
			return
		end
		-- split CamelCase / separators into words, drop version-ish noise
		local s = raw:gsub("%.exe$", ""):gsub("[_%.]", " "):gsub("(%l)(%u)", "%1 %2")
		s = normalize_name(s)
		local key = simplify(s)
		if #key < 4 or GENERIC_ALT_NAMES[key] or seen[key] then
			return
		end
		seen[key] = true
		table.insert(out, s)
	end
	if exe then
		consider((exe:gsub('"', ""):match("([^/\\]+)$")))
	end
	if start_dir then
		consider((start_dir:gsub('"', ""):gsub("[/\\]+$", ""):match("([^/\\]+)$")))
	end
	return out
end

--- @param name string shortcut display name, e.g. "*Half-Life 2"
--- @param exe string|nil shortcut's Exe path (optional extra signal)
--- @param start_dir string|nil shortcut's StartDir (optional extra signal)
--- @return boolean ok
--- @return table|string results_or_error { appid, name, confidence }[] sorted best-first, or an error string
function M.guess(name, exe, start_dir)
	if not ok_http or not http then
		return false, "http module unavailable"
	end

	local query = normalize_name(name)
	if query == "" then
		return false, "empty search term after normalization"
	end

	local by_appid = {}
	local function add_results(q, weight)
		local call_ok, raw_results = search_store(q)
		if not call_ok then
			logger:warn("appid_guess: store search unavailable (" .. tostring(raw_results) .. ")")
			return
		end
		for _, item in ipairs(raw_results) do
			local conf = score_match(q, item.name) * weight
			local prev = by_appid[item.appid]
			if not prev or conf > prev.confidence then
				by_appid[item.appid] = { appid = item.appid, name = item.name, confidence = conf }
			end
		end
	end

	add_results(query, 1.0)

	-- Display name didn't produce a confident hit: also try names derived
	-- from the exe/install folder (slightly down-weighted so a direct
	-- display-name match always wins ties).
	local best = 0
	for _, r in pairs(by_appid) do
		best = math.max(best, r.confidence)
	end
	if best < 0.9 then
		for _, alt in ipairs(derive_alt_names(query, exe, start_dir)) do
			add_results(alt, 0.95)
		end
	end

	local results = {}
	for _, r in pairs(by_appid) do
		table.insert(results, r)
	end

	table.sort(results, function(a, b)
		return a.confidence > b.confidence
	end)

	table.sort(results, function(a, b)
		return a.confidence > b.confidence
	end)

	-- cap it -- we only ever show/use the top handful, no reason to serialize more
	local top = {}
	for i = 1, math.min(5, #results) do
		top[i] = results[i]
	end

	return true, top
end

--- Live name search for the UI (type-ahead): up to 8 store results, scored
--- against the query, nothing applied or remembered.
--- @param query string
--- @return boolean ok
--- @return table|string results_or_error { appid, name, confidence }[] best-first
function M.search(query)
	if not ok_http or not http then
		return false, "http module unavailable"
	end
	local q = normalize_name(query or "")
	if #q < 2 then
		return true, {}
	end
	local ok, raw = search_store(q)
	if not ok then
		return false, raw
	end
	-- Demos / soundtracks / artbooks / playtests are rarely what the user wants
	-- to link a game to: sort them below real games (kept, never hidden).
	local NOISE = { "demo", "soundtrack", "artbook", "art book", "playtest", "dedicated server", "ost", "wallpaper", "beta" }
	local function noisy(name)
		local n = " " .. name:lower() .. " "
		for _, w in ipairs(NOISE) do
			if n:find("[%s%-:%(]" .. w .. "[%s%-:%)]") then
				return true
			end
		end
		return false
	end
	local results = {}
	for _, item in ipairs(raw) do
		local conf = score_match(q, item.name)
		table.insert(results, { appid = item.appid, name = item.name, confidence = conf, _rank = conf - (noisy(item.name) and 0.5 or 0) })
	end
	table.sort(results, function(a, b)
		return a._rank > b._rank
	end)
	for _, r in ipairs(results) do
		r._rank = nil
	end
	local top = {}
	for i = 1, math.min(8, #results) do
		top[i] = results[i]
	end
	return true, top
end

return M
