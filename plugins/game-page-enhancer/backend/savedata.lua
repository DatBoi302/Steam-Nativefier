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
local cache = Store.new(millennium.steam_path() .. "/millennium/plugins/dev.hudock.gamepageenhancer/savedata_cache.json")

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

--- `{{Game data/saves|OS|path|path}}` blocks -> list of raw path templates for Windows-style installs.
local function extract_templates(wikitext)
	local out = {}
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
				end
			end
		end
		pos = e + 1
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
	return (p:gsub("/+$", ""))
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

-- --------------------------------------------------------------------------
-- PCGamingWiki
-- --------------------------------------------------------------------------

local function wiki_templates(appid)
	local key = string.format("%d", appid)
	local hit = cache:get(key, nil)
	local now = os.time()
	if hit and hit.at and now - hit.at < (hit.templates and #hit.templates > 0 and TTL or NONE_TTL) then
		return hit.templates or {}, hit.page
	end
	if not ok_http then
		return {}, nil
	end
	local redirect, err = http.request("https://www.pcgamingwiki.com/api/appid.php?appid=" .. key, { method = "GET", timeout = 10, follow_redirects = false, headers = { ["User-Agent"] = UA } })
	local loc = redirect and redirect.headers and (redirect.headers["Location"] or redirect.headers["location"])
	local page = loc and loc:match("/wiki/([^?#]+)")
	if not page then
		if redirect then -- the wiki answered: no page for this game; remember that
			cache:set(key, { at = now, templates = {} })
		else
			logger:warn("PCGamingWiki lookup failed: " .. tostring(err))
		end
		return {}, nil
	end
	local r, err2 = http.request("https://www.pcgamingwiki.com/w/api.php?action=parse&prop=wikitext&format=json&page=" .. page, { method = "GET", timeout = 15, headers = { ["User-Agent"] = UA } })
	if not r or r.status ~= 200 then
		logger:warn("PCGamingWiki page fetch failed: " .. tostring(err2 or (r and r.status)))
		return {}, nil
	end
	local ok, data = pcall(json.decode, r.body)
	local text = ok and data and data.parse and data.parse.wikitext and data.parse.wikitext["*"]
	local templates = type(text) == "string" and extract_templates(text) or {}
	cache:set(key, { at = now, page = page, templates = templates })
	return templates, page
end

--- Existing save locations for a (real) Steam AppID.
--- ctx = { game_dir = string|nil, steam_dir = string }
--- Returns { { path, kind = "folder"|"file", source }, ... }
function M.find(appid, ctx)
	local out, seen = {}, {}
	if not ok_fs or not appid or appid <= 0 then
		return out
	end
	ctx = ctx or {}
	ctx.steam_dir = ctx.steam_dir or env("PROGRAMFILES(X86)") and (env("PROGRAMFILES(X86)") .. "/Steam") or nil
	if ctx.game_dir then
		ctx.game_dir = (ctx.game_dir:gsub("\\", "/"):gsub("/+$", ""))
	end
	local templates, page = wiki_templates(appid)
	for _, raw in ipairs(templates) do
		local p = expand(raw, ctx)
		if p then
			for _, found in ipairs(match_paths(p, 4)) do
				local key = found:lower()
				if not seen[key] then
					seen[key] = true
					local ok, dir = pcall(fs.is_directory, found)
					table.insert(out, { path = found, kind = (ok and dir) and "folder" or "file", source = "PCGamingWiki" })
				end
			end
		end
		if #out >= 6 then
			break
		end
	end
	return out, page
end

return M
