--[[
	Where a game keeps its save files, so the plugin can offer "Open Save Location" for any game.

	Source: PCGamingWiki. `api/appid.php?appid=<id>` redirects to the game's wiki page; the page's wikitext holds
	`{{Game data/saves|Windows|<path>|<path>}}` with path macros ({{P|appdata}}, {{P|uid}}, {{P|game}} ...). The macros
	are expanded for this PC, wildcards are matched against the disk and only paths that really exist are returned.
	The raw path templates are cached for a month (`savedata_cache.json`), so a game costs two small requests once.

	Never writes to the game folders; only listing / existence checks.
]]

local json = require("json")
local logger = require("logger")
local millennium = require("millennium")
local Store = require("store")

local ok_fs, fs = pcall(require, "fs")
local ok_http, http = pcall(require, "http")

local M = {}

local TTL = 30 * 24 * 60 * 60
local NONE_TTL = 7 * 24 * 60 * 60
local UA = "GamePageEnhancer/0.2 (Steam plugin; save-location lookup)"
local cache = Store.new(require("paths").data("savedata_cache.json"))

local function env(name)
	local v = os.getenv(name)
	return v and v ~= "" and (v:gsub("\\", "/"):gsub("/+$", "")) or nil
end

local function urlencode(s)
	return (tostring(s):gsub("[^%w%-%._~]", function(c)
		return string.format("%%%02X", c:byte())
	end))
end

-- --------------------------------------------------------------------------
-- wikitext parsing
-- --------------------------------------------------------------------------

--- Index of the `}}` that closes the `{{` at position `start`, honouring nesting.
local function close_of(s, start)
	local depth, i = 0, start
	while i <= #s - 1 do
		local two = s:sub(i, i + 1)
		if two == "{{" then
			depth = depth + 1
			i = i + 2
		elseif two == "}}" then
			depth = depth - 1
			i = i + 2
			if depth == 0 then
				return i - 1
			end
		else
			i = i + 1
		end
	end
	return nil
end

--- Splits template arguments on top-level `|`.
local function split_args(body)
	local args, cur, depth, i = {}, {}, 0, 1
	while i <= #body do
		local two = body:sub(i, i + 1)
		if two == "{{" or two == "[[" then
			depth = depth + 1
			table.insert(cur, two)
			i = i + 2
		elseif two == "}}" or two == "]]" then
			depth = depth - 1
			table.insert(cur, two)
			i = i + 2
		elseif body:sub(i, i) == "|" and depth == 0 then
			table.insert(args, table.concat(cur))
			cur = {}
			i = i + 1
		else
			table.insert(cur, body:sub(i, i))
			i = i + 1
		end
	end
	table.insert(args, table.concat(cur))
	return args
end

local STORES = { steam = "Steam", ["epic games launcher"] = "Epic Games", ["gog.com"] = "GOG", ["microsoft store"] = "Microsoft Store" }

--- `{{Game data/saves|OS|path|path}}` blocks -> list of raw path templates for Windows-style installs, and for each the store it is
--- for ("" = any): some games keep a folder per store (Prey, BioShock Infinite, DREDGE ...).
local function extract_templates(wikitext)
	local out, stores = {}, {}
	local pos = 1
	while true do
		local s = wikitext:find("{{Game data/saves|", pos, true)
		if not s then
			break
		end
		local e = close_of(wikitext, s)
		if not e then
			break
		end
		local args = split_args(wikitext:sub(s + 2, e - 2))
		local os_name = (args[2] or ""):lower()
		if os_name == "windows" or os_name == "microsoft store" or os_name == "steam" or os_name == "epic games launcher" or os_name == "gog.com" then
			for i = 3, #args do
				local a = args[i]
				if a and a:match("%S") and not a:find("^%s*[%w_]+=") then
					table.insert(out, a)
					table.insert(stores, STORES[os_name] or "")
				end
			end
		end
		pos = e + 1
	end
	return out, stores
end

--- Developer / publisher names from the infobox (`{{Infobox game/row/developer|Name}}`): their folders hold saves too.
local function extract_makers(wikitext)
	local out, seen = {}, {}
	for kind in ("developer publisher"):gmatch("%a+") do
		for name in wikitext:gmatch("{{Infobox game/row/" .. kind .. "|%s*([^|}]+)") do
			name = name:gsub("%s+$", "")
			if name ~= "" and not seen[name:lower()] then
				seen[name:lower()] = true
				table.insert(out, name)
			end
		end
	end
	return out
end

-- --------------------------------------------------------------------------
-- macro expansion
-- --------------------------------------------------------------------------

local function macro_value(arg, ctx)
	local key, rest = arg:match("^%s*([^\\/]+)[\\/]?(.*)$")
	if not key then
		return nil
	end
	key = key:lower():gsub("%s+$", "")
	local base
	if key == "game" then
		base = ctx.game_dir
	elseif key == "uid" then
		base = "*"
	elseif key == "steam" then
		base = ctx.steam_dir
	elseif key == "appdata" then
		base = env("APPDATA")
	elseif key == "localappdata" then
		base = env("LOCALAPPDATA")
	elseif key == "programdata" then
		base = env("PROGRAMDATA") or "C:/ProgramData"
	elseif key == "userprofile" then
		base = env("USERPROFILE")
	elseif key == "public" then
		base = env("PUBLIC") or "C:/Users/Public"
	elseif key == "username" then
		base = env("USERNAME")
	elseif key == "osdrive" then
		base = (env("SYSTEMDRIVE") or "C:")
	elseif key == "windir" then
		base = env("WINDIR")
	elseif key == "programfiles" then
		base = env("ProgramFiles")
	elseif key:find("^programfiles") then
		base = env("ProgramFiles(x86)") or env("ProgramFiles")
	end
	if not base or base == "" then
		return nil
	end
	rest = rest:gsub("\\", "/")
	if rest ~= "" then
		base = base .. "/" .. rest
	end
	return base
end

--- Resolves `.` / `..` segments (PCGamingWiki writes `{{P|localappdata}}/../LocalLow/...`).
local function collapse(p)
	local segs = {}
	for seg in p:gmatch("[^/]+") do
		if seg == ".." and #segs > 1 then
			table.remove(segs)
		elseif seg ~= "." then
			table.insert(segs, seg)
		end
	end
	return (p:sub(1, 1) == "/" and "/" or "") .. table.concat(segs, "/")
end

--- Expands one raw path template. Returns nil when it needs something unknown here (registry keys, unknown macros).
local function expand(raw, ctx)
	raw = raw:gsub("<!%-%-.-%-%->", ""):gsub("<ref.-</ref>", ""):gsub("<ref[^>]*/>", ""):gsub("''+", "")
	local out, i = {}, 1
	while i <= #raw do
		if raw:sub(i, i + 1) == "{{" then
			local e = close_of(raw, i)
			if not e then
				return nil
			end
			local args = split_args(raw:sub(i + 2, e - 2))
			local name = (args[1] or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
			if name == "p" then
				local v = macro_value(args[2] or "", ctx)
				if not v then
					return nil
				end
				table.insert(out, v)
			end -- every other template ({{note|..}}, {{cn}} ...) is dropped
			i = e + 1
		else
			table.insert(out, raw:sub(i, i))
			i = i + 1
		end
	end
	local p = table.concat(out):gsub("\\", "/"):gsub("^%s+", ""):gsub("%s+$", ""):gsub("//+", "/")
	p = p:gsub("%[%[[^%]|]*|?([^%]]*)%]%]", "%1")
	if p == "" or p:find("[<>|\"]") then
		return nil
	end
	return collapse((p:gsub("/+$", "")))
end

-- --------------------------------------------------------------------------
-- disk matching
-- --------------------------------------------------------------------------

local function exists(path)
	local ok, r = pcall(fs.exists, path)
	return ok and r and true or false
end

local function wild_to_pattern(seg)
	return "^" .. seg:gsub("[%^%$%(%)%%%.%[%]%+%-]", "%%%0"):gsub("%*", ".*"):gsub("%?", ".") .. "$"
end

--- Expands `*` / `?` components against the disk; returns up to `limit` existing paths.
local function match_paths(path, limit)
	if not path:find("[%*%?]") then
		return exists(path) and { path } or {}
	end
	local segs = {}
	for seg in path:gmatch("[^/]+") do
		table.insert(segs, seg)
	end
	local drive = path:match("^(%a:)/")
	local results = { drive and (drive .. "/") or "/" }
	local first = drive and 2 or 1
	for si = first, #segs do
		local seg = segs[si]
		local nextr = {}
		for _, base in ipairs(results) do
			if #nextr >= limit then
				break
			end
			if seg:find("[%*%?]") then
				local ok, entries = pcall(fs.list, base)
				if ok and entries then
					local pat = wild_to_pattern(seg:lower())
					for _, e in ipairs(entries) do
						if tostring(e.name):lower():match(pat) then
							table.insert(nextr, (base:gsub("/$", "")) .. "/" .. tostring(e.name))
						end
					end
				end
			else
				local candidate = (base:gsub("/$", "")) .. "/" .. seg
				if exists(candidate) then
					table.insert(nextr, candidate)
				end
			end
		end
		results = nextr
		if #results == 0 then
			break
		end
	end
	local out = {}
	for _, p in ipairs(results) do
		if #out < limit and exists(p) then
			table.insert(out, p)
		end
	end
	return out
end

local function norm(s)
	return require("text").letters(s)
end

--- Name variants worth matching: the full name, without "The ", without a subtitle / year in brackets.
local function name_variants(names)
	local out, seen = {}, {}
	local function add(v)
		v = norm(v)
		if #v >= 3 and not seen[v] then
			seen[v] = true
			table.insert(out, v)
		end
	end
	for _, n in ipairs(names) do
		n = tostring(n):gsub("_", " "):gsub("%s*%b()", "")
		add(n)
		local bare = n:gsub("^[Tt]he%s+", "")
		add(bare)
		add(bare:match("^(.-)%s*:") or "")
		add(bare:match("^(.-)%s+%-%s") or "")
	end
	return out
end

-- --------------------------------------------------------------------------
-- PCGamingWiki
-- --------------------------------------------------------------------------

--- Fetches one wiki page and returns its save-path templates + developer / publisher names (nil on a failed request).
local function fetch_page(page)
	local r, err = http.request("https://www.pcgamingwiki.com/w/api.php?action=parse&prop=wikitext&format=json&page=" .. page, { method = "GET", timeout = 15, headers = { ["User-Agent"] = UA } })
	if not r or r.status ~= 200 then
		logger:warn("PCGamingWiki page fetch failed: " .. tostring(err or (r and r.status)))
		return nil
	end
	local ok, data = pcall(json.decode, r.body)
	local text = ok and data and data.parse and data.parse.wikitext and data.parse.wikitext["*"]
	if type(text) ~= "string" then
		return {}, {}, {}
	end
	local templates, stores = extract_templates(text)
	return templates, extract_makers(text), stores
end

--- A wiki page whose title IS this game's name (for games without a Steam AppID: itch.io, Epic, GOG ...). nil when unsure.
local function page_by_name(names)
	local want = {}
	for _, v in ipairs(name_variants(names)) do
		want[v] = true
	end
	for i, n in ipairs(names) do
		if i > 2 then
			break
		end
		local r = http.request("https://www.pcgamingwiki.com/w/api.php?action=opensearch&limit=6&namespace=0&format=json&search=" .. urlencode(n), { method = "GET", timeout = 10, headers = { ["User-Agent"] = UA } })
		local ok, data = pcall(json.decode, r and r.body or "")
		local titles = ok and type(data) == "table" and data[2]
		if type(titles) == "table" then
			for _, t in ipairs(titles) do
				if want[norm((tostring(t):gsub("%s*%b()", "")))] then
					return (tostring(t):gsub(" ", "_"))
				end
			end
		end
	end
	return nil
end

--- Save-path templates for a game: by Steam AppID (the wiki redirects `appid.php` to the page), else by exact title.
--- Returns templates, page, makers, stores. `with_stores`: an answer kept from before the stores were noted is asked for again.
local function wiki_templates(appid, names, with_stores)
	local key = appid > 0 and string.format("%d", appid) or ("n:" .. norm(names and names[1] or ""))
	if key == "n:" then
		return {}, nil, {}
	end
	local hit = cache:get(key, nil)
	local now = os.time()
	if hit and hit.v == 2 and (hit.stores or not with_stores or not (hit.templates and #hit.templates > 0)) and hit.at and now - hit.at < (hit.templates and #hit.templates > 0 and TTL or NONE_TTL) then
		return hit.templates or {}, hit.page, hit.makers or {}, hit.stores or {}
	end
	if not ok_http then
		return {}, nil, {}
	end
	local page
	if appid > 0 then
		local redirect, err = http.request("https://www.pcgamingwiki.com/api/appid.php?appid=" .. key, { method = "GET", timeout = 10, follow_redirects = false, headers = { ["User-Agent"] = UA } })
		local loc = redirect and redirect.headers and (redirect.headers["Location"] or redirect.headers["location"])
		page = loc and loc:match("/wiki/([^?#]+)")
		if not page and not redirect then
			logger:warn("PCGamingWiki lookup failed: " .. tostring(err))
			return {}, nil, {}
		end
	end
	if not page and names and #names > 0 then
		page = page_by_name(names)
	end
	if not page then
		cache:set(key, { v = 2, at = now, templates = {} }) -- the wiki answered: no page for this game; remember that
		return {}, nil, {}
	end
	local templates, makers, stores = fetch_page(page)
	if not templates then
		if hit and hit.templates then
			return hit.templates, hit.page, hit.makers or {}, hit.stores or {} -- no connection: what we knew
		end
		return {}, nil, {}
	end
	cache:set(key, { v = 2, at = now, page = page, templates = templates, makers = makers, stores = stores })
	return templates, page, makers, stores
end

-- --------------------------------------------------------------------------
-- heuristic scan: folders named like the game / its developer in the usual save roots
-- --------------------------------------------------------------------------

local SAVE_DIR_NAMES = { save = true, saves = true, savegame = true, savegames = true, savedata = true, saved = true, profile = true, profiles = true, userdata = true, slots = true }
-- engine / asset folders inside a game directory: their "Saved" folders are logs and caches, not the player's saves
local SKIP_IN_GAME = { engine = true, content = true, binaries = true, plugins = true, redist = true, _redist = true, mono = true, monobleedingedge = true, managed = true, resources = true, shaders = true }
-- folders that fuzzy-match too easily and are never a game's saves
local GENERIC = { microsoft = true, packages = true, temp = true, unity = true, google = true, mozilla = true, nvidia = true, steam = true, discord = true, adobe = true, intel = true, amd = true, programs = true, cache = true, crashdumps = true, d3dscache = true, windows = true, apps = true, data = true, config = true, games = true, mygames = true, savedgames = true }

local function match_score(child, vars, exe)
	if GENERIC[child] and not (exe and child == exe) then
		return 0
	end
	local best = 0
	for _, v in ipairs(vars) do
		local sc = 0
		if child == v then
			sc = 100
		elseif #v >= 5 and child:sub(1, #v) == v and not child:sub(#v + 1, #v + 1):match("%d") then -- "breathedge" must not pick "breathedge2game"
			sc = 80
		elseif #child >= 6 and v:sub(1, #child) == child then
			sc = 60
		elseif #v >= 6 and select(2, child:find(v, 1, true)) and not child:sub(select(2, child:find(v, 1, true)) + 1, select(2, child:find(v, 1, true)) + 1):match("%d") then
			sc = 50
		end
		if sc > best then
			best = sc
		end
	end
	if exe and #exe >= 4 and child == exe then
		best = math.max(best, 90)
	end
	return best
end

local function list_dirs(path)
	local ok, entries = pcall(fs.list, path)
	local out = {}
	if ok and entries then
		for _, e in ipairs(entries) do
			if e.is_directory then
				table.insert(out, tostring(e.name))
			end
		end
	end
	return out
end

local function scan_guesses(ctx, wiki_page, makers)
	local profile = env("USERPROFILE")
	local roots = {}
	local function root(label, path, deep)
		if path and exists(path) then
			table.insert(roots, { label = label, path = path, deep = deep })
		end
	end
	if profile then
		root("Documents/My Games", profile .. "/Documents/My Games")
		root("Documents", profile .. "/Documents")
		root("Saved Games", profile .. "/Saved Games")
		root("AppData/LocalLow", profile .. "/AppData/LocalLow", true) -- Unity: <Company>/<Product>
	end
	root("AppData/Roaming", env("APPDATA"))
	root("AppData/Local", env("LOCALAPPDATA"))
	root("ProgramData", env("PROGRAMDATA"))

	local names = {}
	for _, n in ipairs(ctx.names or {}) do
		table.insert(names, n)
	end
	if wiki_page then
		table.insert(names, wiki_page)
	end
	local vars = name_variants(names)
	if #vars == 0 then
		return {}
	end
	local exe = ctx.exe and norm((ctx.exe:gsub("%.[%w]+$", ""))) or nil
	if exe == "" then
		exe = nil
	end
	local makers_norm = {}
	for _, m in ipairs(makers or {}) do
		local v = norm(m)
		if #v >= 3 then
			table.insert(makers_norm, v)
		end
	end

	local found = {}
	local function add(path, score, source)
		table.insert(found, { path = path, kind = "folder", source = source, score = score })
	end
	for _, r in ipairs(roots) do
		for _, name in ipairs(list_dirs(r.path)) do
			local child = norm(name)
			local sc = child ~= "steamnativefier" and match_score(child, vars, exe) or 0 -- never our own folder
			local full = r.path .. "/" .. name
			if sc > 0 then
				add(full, sc, "Guess: name match (" .. r.label .. ")")
			end
			local is_maker = false
			for _, m in ipairs(makers_norm) do
				if child == m or (#m >= 5 and child:sub(1, #m) == m) then
					is_maker = true
				end
			end
			if is_maker or r.deep then
				for _, sub in ipairs(list_dirs(full)) do
					local ssc = match_score(norm(sub), vars, exe)
					if ssc >= 50 then
						add(full .. "/" .. sub, ssc - 5, "Guess: " .. name .. " folder (" .. r.label .. ")")
					end
				end
			end
		end
	end

	-- inside the game's own folder: save-looking sub-folders (two levels)
	if ctx.game_dir and exists(ctx.game_dir) then
		local function walk(dir, depth)
			for _, name in ipairs(list_dirs(dir)) do
				local full = dir .. "/" .. name
				if SAVE_DIR_NAMES[norm(name)] then
					add(full, 40, "Game folder")
				elseif depth < 2 and not SKIP_IN_GAME[norm(name)] then
					walk(full, depth + 1)
				end
			end
		end
		walk(ctx.game_dir, 1)
	end

	table.sort(found, function(a, b)
		if a.score ~= b.score then
			return a.score > b.score
		end
		return a.path:lower() < b.path:lower()
	end)
	return found
end

-- --------------------------------------------------------------------------

--- Existing save locations for a (real) Steam AppID.
--- ctx = { game_dir = string|nil, steam_dir = string, names = string[]|nil, exe = string|nil }
--- Returns { { path, kind = "folder"|"file", source }, ... } best first: PCGamingWiki, Steam Cloud, guesses.
function M.find(appid, ctx)
	local out, seen = {}, {}
	if not ok_fs then
		return out
	end
	appid = tonumber(appid) or 0
	ctx = ctx or {}
	ctx.steam_dir = ctx.steam_dir or env("PROGRAMFILES(X86)") and (env("PROGRAMFILES(X86)") .. "/Steam") or nil
	if ctx.game_dir then
		ctx.game_dir = (ctx.game_dir:gsub("\\", "/"):gsub("/+$", ""))
	end
	local templates, page, makers = wiki_templates(appid, ctx.names)
	local function push(path, kind, source)
		local key = path:lower()
		if not seen[key] then
			seen[key] = true
			table.insert(out, { path = path, kind = kind, source = source })
		end
	end
	for _, raw in ipairs(templates) do
		local p = expand(raw, ctx)
		if p then
			for _, found in ipairs(match_paths(p, 4)) do
				local ok, dir = pcall(fs.is_directory, found)
				push(found, (ok and dir) and "folder" or "file", "PCGamingWiki")
			end
		end
		if #out >= 6 then
			break
		end
	end
	-- Steam Cloud copy of the saves (Steam games that use cloud sync)
	if ctx.steam_dir and appid > 0 then
		local base = ctx.steam_dir:gsub("\\", "/") .. "/userdata/*/" .. string.format("%d", appid)
		local cloud = match_paths(base .. "/remote", 2)
		if #cloud == 0 then
			cloud = match_paths(base, 2)
		end
		for _, found in ipairs(cloud) do
			push(found, "folder", "Steam Cloud")
		end
	end
	local ok, guesses = pcall(scan_guesses, ctx, page, makers)
	if ok then
		local count = 0
		for _, g in ipairs(guesses) do
			-- skip a guess that is (inside) a location we already have
			local gl, dup = g.path:lower(), false
			for _, o in ipairs(out) do
				local ol = o.path:lower()
				if gl == ol or gl:sub(1, #ol + 1) == ol .. "/" or ol:sub(1, #gl + 1) == gl .. "/" then
					dup = true
					break
				end
			end
			if not dup and count < 6 then
				push(g.path, g.kind, g.source)
				count = count + 1
			end
		end
	else
		logger:warn("save-location scan failed: " .. tostring(guesses))
	end
	return out, page
end

local NOT_A_STORE = { "backup", "bak", "old", "temp", "tmp", "cache", "copy", "log", "crash" }
local function store_of(name)
	local n = norm(name)
	return (n:find("^eos") or n:find("epic", 1, true) or n:find("^egs")) and "Epic" or (n:find("^gog") or n:find("galaxy", 1, true)) and "GOG" or n:find("^steam") and "Steam" or nil
end

--- The same save folder of the other stores' versions: they keep it beside the known one, under a name of their own (`DREDGE/saves`,
--- `DREDGE/gog_galaxy/saves`, `DREDGE/eos/saves`), and the wiki often names only some. Looked at on every call: a version makes its folder
--- the first time it saves. Only below a folder with the game's own name. -> { { folder, store?, name? } }
function M.beside(folder, vars, game_dir)
	local leaf, up = folder:match("([^/]+)$"), folder:match("^(.*)/[^/]+$")
	local out = {}
	for _ = 1, 2 do
		local name = up and up:match("([^/]+)$")
		if not name then
			break
		end
		if match_score(norm(name), vars) >= 80 then
			if game_dir and (up:lower() .. "/"):sub(1, #game_dir + 1) == game_dir:lower() .. "/" then
				break -- the game's own program folder
			end
			local function try(path, sub)
				local ok, dir = pcall(fs.is_directory, path)
				if ok and dir and path:lower() ~= folder:lower() then
					out[#out + 1] = { folder = path, store = sub and store_of(sub), name = sub }
				end
			end
			try(up .. "/" .. leaf)
			for _, sub in ipairs(list_dirs(up)) do
				local skip = sub:lower() == leaf:lower()
				for _, w in ipairs(NOT_A_STORE) do
					skip = skip or sub:lower():find(w, 1, true) ~= nil
				end
				if not skip then
					try(up .. "/" .. sub .. "/" .. leaf, sub)
				end
			end
			break
		end
		up = up:match("^(.*)/[^/]+$")
	end
	return out
end

--- The whole save FOLDERS of a game, for copies: { places = { { folder, source = "wiki"|"near"|"cloud"|"guess", store?, name? } }, registry? }
--- "near": beside a folder the wiki names, see `beside`.
--- An account's own folder (`Saves/<id>`) is part of the folder above it; a folder inside another one is left to the outer one. Guesses
--- only when nothing is known. Which folders are never allowed is decided by the helper (savecopies.lua).
function M.places(appid, ctx)
	local out, r = {}, { places = {} }
	if not ok_fs then
		return r
	end
	appid = tonumber(appid) or 0
	if ctx.game_dir then
		ctx.game_dir = (ctx.game_dir:gsub("\\", "/"):gsub("/+$", ""))
	end
	local templates, page, makers, stores = wiki_templates(appid, ctx.names, true)
	r.page = page
	local maker, vars = {}, name_variants(page and { page, unpack(ctx.names or {}) } or ctx.names or {})
	for _, m in ipairs(makers or {}) do
		maker[norm(m)] = true
	end
	local function push(folder, source, store, name)
		for _, p in ipairs(out) do
			if p.folder:lower() == folder:lower() then
				if source ~= "near" then
					p.store = p.store == store and store or nil -- named for several stores: shared
				end
				return
			end
		end
		out[#out + 1] = { folder = folder, source = source, store = store, name = name }
	end
	for i, raw in ipairs(templates) do
		if raw:lower():find("{{p|hk", 1, true) then
			r.registry = true -- (HKCU / HKLM: saves in the Windows registry are not files)
		end
		local p = expand(raw, ctx)
		if p then
			local store = stores and stores[i] ~= "" and stores[i] or nil
			-- `Saves/*` and `Saves/<id>`: the folder above, unless that is only the maker's name
			while p:match("/%*$") do
				local up = p:match("^(.*)/%*$")
				local name = norm(up:match("([^/]+)$") or "")
				if name == "" or name == "userdata" or (maker[name] and match_score(name, vars) == 0) then
					break
				end
				p = up
			end
			for _, found in ipairs(match_paths(p, 4)) do
				local ok, dir = pcall(fs.is_directory, found)
				if not (ok and dir) then
					found = found:match("^(.*)/[^/]+$")
				end
				if found then
					push(found, "wiki", store)
				end
			end
		end
	end
	for i = 1, #out do
		if not out[i].folder:lower():find("/userdata/%d+/") then
			local ok, near = pcall(M.beside, out[i].folder, vars, ctx.game_dir)
			if not ok then
				logger:warn("[saves] looking beside a save folder failed: " .. tostring(near))
			end
			for _, n in ipairs(ok and near or {}) do
				push(n.folder, "near", n.store, n.name)
			end
		end
	end
	if ctx.steam_dir and appid > 0 then
		for _, found in ipairs(match_paths(ctx.steam_dir:gsub("\\", "/") .. "/userdata/*/" .. string.format("%d", appid) .. "/remote", 2)) do
			push(found, "cloud", "Steam")
		end
	end
	if #out == 0 then
		local ok, guesses = pcall(scan_guesses, ctx, page, makers)
		for i, g in ipairs(ok and guesses or {}) do
			if i <= 3 then
				push(g.path, "guess")
			end
		end
	end
	for _, p in ipairs(out) do
		local inside = false
		for _, o in ipairs(out) do
			if o ~= p and p.folder:lower():sub(1, #o.folder + 1) == o.folder:lower() .. "/" then
				inside = true
			end
		end
		if not inside then
			table.insert(r.places, { folder = (p.folder:gsub("/", "\\")), source = (p.source == "wiki" and p.folder:lower():find("/userdata/%d+/")) and "cloud" or p.source, store = p.store, name = p.name })
		end
	end
	return r
end

return M
