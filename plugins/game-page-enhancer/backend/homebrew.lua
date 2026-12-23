--[[
	The lists behind the "Plugins & themes" window (frontend/homebrew*.ts*).

	- catalogue: everything on steambrew.app, read live. The site does not let Steam's pages read its two lists, so they come through here,
	  cut down to what the window shows. The last good answer is kept in homebrew.json for when the site is away.
	- github: what a repository is (a theme has skin.json, a plugin plugin.json) and which file of its newest release can be installed.
	- package: Millennium unpacks a plugin's zip straight into its plugins folder. A zip without one folder of its own would spill its files over
	  everything there, so the zip is downloaded and its table of contents read before Millennium gets the address.
]]

local json = require("json")
local paths = require("paths")
local ok_http, http = pcall(require, "http")

local M = {}
local SITE = "https://steambrew.app"
local KEPT = paths.data("homebrew.json")
local ZIP = paths.data("homebrew.zip")
local MAX_ZIP = 80 * 1024 * 1024

local function get(url, seconds)
	if not ok_http or not http then
		return nil, 0
	end
	local ok, res = pcall(http.request, url, { method = "GET", timeout = seconds or 20, headers = { ["User-Agent"] = "SteamNativefier" } })
	if not ok or type(res) ~= "table" then
		return nil, 0
	end
	return res.status == 200 and res.body or nil, tonumber(res.status) or 0
end

local function decode(s)
	local ok, v = pcall(json.decode, s or "")
	return ok and type(v) == "table" and v or nil
end
local function str(v)
	return type(v) == "string" and v or ""
end
local function https(v)
	return str(v):match("^https://[%w%-%.]+/%S*$") or ""
end

local function theme(t)
	local d = type(t.data) == "table" and t.data or {}
	local g = type(d.github) == "table" and d.github or {}
	local c = type(t.commit_data) == "table" and t.commit_data or {}
	if str(d.id) == "" or str(t.name) == "" then
		return nil
	end
	local tags = {}
	for _, x in ipairs(type(t.tags) == "table" and t.tags or {}) do
		tags[#tags + 1] = type(x) == "string" and x or nil
	end
	return {
		kind = "theme", id = d.id, name = t.name, by = str(g.owner), repo = str(g.repo or g.repo_name), text = str(t.description), version = str(t.version),
		downloads = tonumber(d.download) or 0, at = str(c.committedDate), picture = https(t.header_image), big = https(t.splash_image), tags = tags,
	}
end

local function plugin(p)
	local j = type(p.pluginJson) == "table" and p.pluginJson or {}
	if str(p.id) == "" or str(j.name) == "" or p.unlisted == true then
		return nil
	end
	return {
		kind = "plugin", id = p.id, key = j.name, name = str(j.common_name) ~= "" and j.common_name or j.name, by = str(p.repoOwner), repo = str(p.repoName),
		text = str(j.description), version = str(j.version), downloads = tonumber(p.downloadCount) or 0, at = str(p.commitDate), size = str(p.downloadSize), tags = {},
	}
end

--- Both lists of the site, cut down. nil when an answer is not what it used to be.
function M.slim(themes, plugins)
	local out = {}
	for _, x in ipairs(type(themes) == "table" and themes or {}) do
		out[#out + 1] = type(x) == "table" and theme(x) or nil
	end
	local n = #out
	for _, x in ipairs(type(plugins) == "table" and (plugins.plugins or plugins) or {}) do
		out[#out + 1] = type(x) == "table" and plugin(x) or nil
	end
	return n > 0 and #out > n and out or nil
end

local function kept()
	local f = io.open(KEPT, "rb")
	local v = f and decode(f:read("*a"))
	if f then
		f:close()
	end
	return v and type(v.items) == "table" and v or nil
end

--- { ok, live, at, items }. `away` (diagnostics): as if the site could not be reached.
function M.catalogue(away)
	local themes, plugins
	if not away then
		themes = decode((get(SITE .. "/api/v2")))
		plugins = themes and decode((get(SITE .. "/api/v1/plugins")))
	end
	local items = themes and plugins and M.slim(themes, plugins)
	if items then
		local v = { at = os.time(), items = items }
		local f = io.open(KEPT .. ".new", "wb")
		if f then
			f:write(json.encode(v))
			f:close()
			os.remove(KEPT)
			os.rename(KEPT .. ".new", KEPT)
		end
		return { ok = true, live = true, at = v.at, items = items }
	end
	local old = kept()
	if old then
		return { ok = true, live = false, at = old.at, items = old.items }
	end
	return { ok = false }
end

--- "owner/name" out of a link or what was typed. nil when it is neither.
function M.repo_of(text)
	local s = str(text):gsub("^%s+", ""):gsub("%s+$", ""):gsub("^https?://", ""):gsub("^www%.", "")
	if s:find("^github%.com/") then
		s = s:gsub("^github%.com/", "")
	elseif s:find("^[%w%-]+%.[%w%-%.]+/") and select(2, s:gsub("/", "")) > 1 then
		return nil
	end
	local owner, name = s:match("^([%w%-]+)/([%w%-%._]+)")
	if not owner then
		return nil
	end
	name = name:gsub("%.git$", "")
	return name ~= "" and name ~= "." and name ~= ".." and owner or nil, name
end

--- What a repository holds: { ok, item, package? = { url, file, size } } or { ok = false, why }.
function M.github(text)
	local owner, name = M.repo_of(text)
	if not owner then
		return { ok = false, why = "link" }
	end
	local body, status = get("https://api.github.com/repos/" .. owner .. "/" .. name)
	local repo = decode(body)
	if not repo then
		return { ok = false, why = status == 404 and "missing" or (status == 403 or status == 429) and "busy" or "offline" }
	end
	local raw = "https://raw.githubusercontent.com/" .. owner .. "/" .. name .. "/HEAD/"
	local item = { id = "gh:" .. owner .. "/" .. name, by = owner, repo = name, github = true, downloads = 0, tags = {}, stars = tonumber(repo.stargazers_count) or 0, at = str(repo.pushed_at), text = str(repo.description) }
	local skin = decode((get(raw .. "skin.json")))
	local plug = not skin and decode((get(raw .. "plugin.json")))
	local package
	if skin then
		item.kind, item.name, item.version = "theme", str(skin.name) ~= "" and skin.name or name, str(skin.version)
		item.text = str(skin.description) ~= "" and skin.description or item.text
		item.picture, item.big = https(skin.header_image), https(skin.splash_image)
	else
		local rel = decode((get("https://api.github.com/repos/" .. owner .. "/" .. name .. "/releases/latest")))
		for _, a in ipairs(rel and type(rel.assets) == "table" and rel.assets or {}) do
			local file, url = str(a.name), https(a.browser_download_url)
			if (not package or file:lower():find("%.star$")) and (file:lower():find("%.zip$") or file:find("^[%w%-%._]+%.star$")) and url:find("^https://github%.com/") and (tonumber(a.size) or 0) <= MAX_ZIP then
				package = { url = url, file = file, size = tonumber(a.size) or 0 }
			end
		end
		if not plug and not package then
			return { ok = false, why = "neither" }
		end
		plug = plug or {}
		item.kind, item.key, item.name = "plugin", str(plug.name), str(plug.common_name) ~= "" and plug.common_name or str(plug.name) ~= "" and plug.name or name
		item.version = str(rel and rel.tag_name):gsub("^v", "")
		item.text = str(plug.description) ~= "" and plug.description or item.text
		if not package then
			return { ok = false, why = "nofile", item = item }
		end
	end
	item.readme = get(raw .. "README.md") or ""
	return { ok = true, item = item, package = package }
end

--- The names in a zip's table of contents, or nil when it is not a whole zip.
function M.zip_names(s)
	local from = math.max(1, #s - 66000)
	local e
	local at = from
	while true do
		local p = s:find("PK\5\6", at, true)
		if not p then
			break
		end
		e, at = p, p + 1
	end
	if not e or #s < e + 21 then
		return nil
	end
	local function u16(i)
		local a, b = s:byte(i, i + 1)
		return a and b and a + b * 256
	end
	local function u32(i)
		local a, b = u16(i), u16(i + 2)
		return a and b and a + b * 65536
	end
	local n, pos = u16(e + 10), (u32(e + 16) or 0) + 1
	local out = {}
	for _ = 1, n do
		if s:sub(pos, pos + 3) ~= "PK\1\2" then
			return nil
		end
		local len = u16(pos + 28)
		out[#out + 1] = (s:sub(pos + 46, pos + 45 + len):gsub("\\", "/"))
		pos = pos + 46 + len + u16(pos + 30) + u16(pos + 32)
	end
	return out
end

--- May Millennium unpack this? Everything in one folder that holds plugin.json, and nothing that climbs out of it. -> folder | nil, why
function M.folder_of(names)
	local folder
	local whole = false
	for _, n in ipairs(names or {}) do
		local top = n:match("^([^/]+)/")
		if not top or top == ".." or top == "." or n:find("/../", 1, true) or n:find("/%.%.$") or n:find(":", 1, true) or (folder and folder ~= top) then
			return nil, "loose"
		end
		folder = top
		whole = whole or n == top .. "/plugin.json"
	end
	return whole and folder or nil, "notplugin"
end

--- A plugin packed as one .star file: Millennium lists it as soon as it lies in its folder. Never over a file that was not put there from here (`again`).
local function place_star(s, name, again)
	if not s:sub(1, 4096):find("MILLENNIUM_DECOMPRESS", 1, true) then
		return { ok = false, why = "damaged" }
	end
	local to = require("millennium").steam_path() .. "/millennium/plugins/" .. name
	local f = io.open(to, "rb")
	if f then
		f:close()
		if not again then
			return { ok = false, why = "exists" }
		end
	end
	f = io.open(to, "wb")
	if not f then
		return { ok = false, why = "write" }
	end
	local done = f:write(s)
	f:close()
	return { ok = done and true or false, star = true, folder = name, why = not done and "write" or nil }
end

--- Is this a plugin packed without a folder of its own, with nothing in it that could land elsewhere?
function M.flat(names)
	local whole = false
	for _, n in ipairs(names or {}) do
		if n:find("^[/\\]") or n:find("\\", 1, true) or n:find(":", 1, true) or ("/" .. n .. "/"):find("/../", 1, true) then
			return false
		end
		whole = whole or n == "plugin.json"
	end
	return whole
end

--- Unpacks such a zip into a folder named after its project. Never into one that was not made from here (`again`).
local function place_flat(name, again)
	local to = require("millennium").steam_path() .. "/millennium/plugins/" .. name
	local fs = require("fs")
	if fs.exists(to) and not again then
		return { ok = false, why = "exists" }
	end
	fs.create_directories(to)
	local win = (os.getenv("SystemRoot") or "C:\\Windows") .. "\\System32\\tar.exe"
	require("proc").run_wait(('"%s" -xf "%s" -C "%s"'):format(win, ZIP:gsub("/", "\\"), to:gsub("/", "\\")), 20000)
	local f = io.open(to .. "/plugin.json", "rb")
	if not f then
		return { ok = false, why = "write" }
	end
	f:close()
	return { ok = true, star = true, folder = name }
end

local fetching
--- Starts the download of a release's file: a zip to look into it, a .star to put it into place.
function M.package(url, again)
	if not str(url):find("^https://github%.com/[%w%-]+/[%w%-%._]+/releases/download/[%w%-%._~%+/]+$") then
		return { ok = false, why = "link" }
	end
	os.remove(ZIP)
	os.remove(ZIP .. ".part")
	local file = ZIP:gsub("/", "\\")
	-- the file gets its name when it is whole; a failed download leaves an empty one
	local cmd = ('cmd.exe /d /s /c "curl.exe -sSfL --proto =https --proto-redir =https --max-filesize %d --max-time 170 -o "%s.part" "%s" && move /y "%s.part" "%s" || type nul > "%s""'):format(MAX_ZIP, file, url, file, file, file)
	fetching = require("proc").spawn_hidden(cmd) and { at = os.time(), star = url:match("/([%w%-%._]+%.star)$"), again = again, name = url:match("^https://github%.com/[^/]+/([^/]+)/") } or nil
	return { ok = fetching ~= nil, why = not fetching and "curl" or nil }
end

--- { busy } while it runs, then { ok, folder } or { ok = false, why }.
function M.package_state()
	if not fetching then
		return { ok = false, why = "curl" }
	end
	local f = io.open(ZIP, "rb")
	if not f and os.time() - fetching.at < 180 then
		return { busy = true }
	end
	local job = fetching
	fetching = nil
	local s = f and f:read("*a")
	if f then
		f:close()
	end
	os.remove(ZIP .. ".part")
	local r = M.unpack(s, job)
	os.remove(ZIP)
	return r
end

function M.unpack(s, job)
	if not s or s == "" then
		return { ok = false, why = "download" }
	end
	if job.star then
		return place_star(s, job.star, job.again)
	end
	local names = M.zip_names(s)
	if not names then
		return { ok = false, why = "damaged" }
	end
	local folder, why = M.folder_of(names)
	if not folder and M.flat(names) and job.name:find("%w") then
		return place_flat(job.name, job.again)
	end
	return { ok = folder ~= nil, folder = folder, why = not folder and why or nil }
end

--- Run diagnostics: the rules, on made-up lists and archives. A list of what is wrong.
function M.probe(loose)
	local bad = {}
	local function want(got, must, what)
		if got ~= must then
			bad[#bad + 1] = what .. ": " .. tostring(got)
		end
	end
	local fold = loose and function()
		return "x"
	end or M.folder_of
	want((fold({ "good/", "good/plugin.json", "good/a/b.js" })), "good", "a whole plugin")
	want((fold({ "plugin.json", ".millennium/Dist/index.js" })), nil, "a zip without its own folder")
	want((fold({ "a/plugin.json", "b/x" })), nil, "two folders")
	want((fold({ "a/plugin.json", "a/../../x" })), nil, "a path that climbs out")
	want((fold({ "a/readme.md" })), nil, "a folder without plugin.json")
	want(table.concat({ M.repo_of("https://github.com/One/two.git") }, "/"), "One/two", "a link")
	want(table.concat({ M.repo_of("One/two") }, "/"), "One/two", "owner/name")
	want((M.repo_of("https://example.com/One/two")), nil, "another site")
	local items = M.slim({ { name = "T", data = { id = "1", github = { owner = "o", repo = "r" } } } }, { { id = "2", pluginJson = { name = "p" } } })
	want(items and #items, 2, "the site's two lists")
	want(M.flat({ "plugin.json", "backend/main.lua" }), true, "a zip without a folder")
	want(M.flat({ "plugin.json", "../x" }), loose and true or false, "a flat zip that climbs out")
	want(M.flat({ "plugin.json", "C:/x" }), false, "a flat zip with a drive")
	return bad
end

return M
