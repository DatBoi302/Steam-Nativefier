--[[
	Which store a non-Steam shortcut came from (GOG, Epic, Xbox, Ubisoft, Battle.net, EA, Amazon, itch, Riot, Steam), with the store's id,
	title, real install folder and game exe when they can be found. Read only: nothing is changed, nothing is started.

	Evidence, strongest first; the first that names a store wins, later ones only fill in what is missing:
	  1. the launch form: the command line of the shortcut is a store link or a store program (`com.epicgames.launcher://apps/...`,
	     `conhost --headless legendary launch <app>`, `goggalaxy://`, GalaxyClient `/gameId=`, `uplay://launch/<id>`, `battlenet://<code>`,
	     `shell:AppsFolder\<package>!<app>`, `link2ea://`, `amazon-games://play/<id>`, Riot `--launch-product=`, `steam://rungameid/`)
	  2. files the store writes into the game folder: `goggame-<id>.info` (GOG id and name), `.egstore\*.mancpn` (Epic ids),
	     `MicrosoftGame.config` (Xbox), `.itch`, `fuel.json` (Amazon), `__Installer\installerdata.xml` (EA); `gog.ico` / `goglog.ini`
	     say GOG without an id. These also work for copies made without the store's installer.
	  3. the stores' own records, each checked against files on disk: GOG and Ubisoft registry keys, Epic launcher manifests (old launcher
	     and the Preview launcher's `installations.jsonl`), legendary's `installed.json`
	     For GOG, Epic and itch these files alone are NOT proof (repacked copies keep them): the shortcut must be one the importer made, start
	     through a store link / our helper, or (Epic) lie in a folder the launcher's own install record names; else it is a hint
	     (`marker = true`). GOG's registry entry is no proof either: repacks made with GOG's offline installer write the same one.
	  4. hints only (`sure = false`): a GOG Galaxy DLL in the folder; a GOG / Epic record for a folder that holds none of that store's
	     files (a copy put over a store's install keeps its registry entry: 7 such folders on the owner's PC). Never shown as fact.

	A shortcut that starts the game through another program (conhost, explorer, cmd, a store launcher) is `stub = true`: its exe and start
	folder say nothing about the game (System32 is not the game's folder). `folder` / `exe` are then the game's own when a record names them.

	Results are cached per shortcut with the exe / start folder / options they were read from (stores.json): a changed shortcut, a folder,
	exe or store file (`proof`) that has gone, or a result without a sure store older than a day is read again, so nothing wrong or unknown sticks.
]]

local text = require("text")
local json   = require("json")
local paths  = require("paths")
local Store  = require("store")
local logger = require("logger")

local ok_fs, fs = pcall(require, "fs")
local ok_http, http = pcall(require, "http")

local M = {}

local DAY = 86400
local VERSION = 6 -- raise when the rules change: every cached result is read again
local RECORDS_TTL = 600 -- the stores' own records are read again after 10 minutes

local cache -- Store, opened on first use

local function db()
	if not cache then
		cache = Store.new(paths.data("stores.json"))
	end
	return cache
end

-- ---- small file helpers ------------------------------------------------------------------------------------------------------------------

local function unq(s)
	return ((tostring(s or "")):gsub('^%s*"', ""):gsub('"%s*$', ""))
end

local function norm(p) -- comparable form: forward slashes, no trailing slash, lower case
	p = unq(p):gsub("\\", "/"):gsub("/+$", "")
	return p:lower()
end

local function win(p) -- display form: backslashes, no trailing slash
	return (unq(p):gsub("/", "\\"):gsub("\\+$", ""))
end

local function exists(p)
	if not ok_fs or not p or p == "" then
		return false
	end
	local ok, r = pcall(fs.exists, text.to_acp(p))
	return ok and r == true
end

local function is_dir(p)
	if not ok_fs or not p or p == "" then
		return false
	end
	local ok, r = pcall(fs.is_directory, text.to_acp(p))
	return ok and r == true
end

local function list(dir) -- { lower name = real name }, folders included
	local out = {}
	if not ok_fs then
		return out
	end
	local ok, entries = pcall(fs.list, text.to_acp(dir))
	if ok and type(entries) == "table" then
		for _, e in ipairs(entries) do
			local name = e.name or (tostring(e.path or ""):match("([^/\\]+)[/\\]?$"))
			if name then
				out[name:lower()] = name
			end
		end
	end
	return out
end

local function read(p, max)
	local f = io.open(p, "rb")
	if not f then
		return nil
	end
	local s = f:read(max or "*a")
	f:close()
	return s
end

local function read_json(p)
	local s = read(p, 4 * 1024 * 1024)
	if not s then
		return nil
	end
	s = s:gsub("^\239\187\191", "") -- BOM
	local ok, v = pcall(json.decode, s)
	return ok and type(v) == "table" and v or nil
end

local function parent(p)
	return (win(p):match("^(.*)\\[^\\]+$"))
end

local function join(dir, name)
	return win(dir) .. "\\" .. name
end

local function url_decode(s)
	return (s:gsub("%%(%x%x)", function(h)
		return string.char(tonumber(h, 16))
	end))
end

--- UTF-16LE (a `reg export` file) to UTF-8.
local function utf16le(s)
	local out, i, n = {}, 1, #s
	if s:sub(1, 2) == "\255\254" then
		i = 3
	end
	while i + 1 <= n do
		local c = s:byte(i) + s:byte(i + 1) * 256
		i = i + 2
		if c >= 0xD800 and c <= 0xDBFF and i + 1 <= n then
			local c2 = s:byte(i) + s:byte(i + 1) * 256
			if c2 >= 0xDC00 and c2 <= 0xDFFF then
				i = i + 2
				c = 0x10000 + (c - 0xD800) * 0x400 + (c2 - 0xDC00)
			end
		end
		if c < 0x80 then
			out[#out + 1] = string.char(c)
		elseif c < 0x800 then
			out[#out + 1] = string.char(0xC0 + math.floor(c / 0x40), 0x80 + c % 0x40)
		elseif c < 0x10000 then
			out[#out + 1] = string.char(0xE0 + math.floor(c / 0x1000), 0x80 + math.floor(c / 0x40) % 0x40, 0x80 + c % 0x40)
		else
			out[#out + 1] = string.char(0xF0 + math.floor(c / 0x40000), 0x80 + math.floor(c / 0x1000) % 0x40, 0x80 + math.floor(c / 0x40) % 0x40, 0x80 + c % 0x40)
		end
	end
	return table.concat(out)
end

-- ---- stores and programs -----------------------------------------------------------------------------------------------------------------

M.NAMES = {
	gog = "GOG", epic = "Epic Games Store", xbox = "Xbox app", ubisoft = "Ubisoft Connect", battlenet = "Battle.net", ea = "EA app",
	amazon = "Amazon Games", itch = "itch.io", riot = "Riot Client", rockstar = "Rockstar Games Launcher", steam = "Steam",
}

-- programs that only start something else: the shortcut's exe and start folder are not the game's
local STUBS = {
	["conhost.exe"] = true, ["explorer.exe"] = true, ["cmd.exe"] = true, ["powershell.exe"] = true, ["pwsh.exe"] = true,
	["rundll32.exe"] = true, ["wscript.exe"] = true, ["cscript.exe"] = true,
}
-- store programs, and the store they belong to
local LAUNCHERS = {
	["epicgameslauncher.exe"] = "epic", ["legendary.exe"] = "epic", ["gpe_store.exe"] = "epic", ["heroic.exe"] = false, ["galaxyclient.exe"] = "gog",
	["upc.exe"] = "ubisoft", ["uplay.exe"] = "ubisoft", ["ubisoftconnect.exe"] = "ubisoft", ["battle.net.exe"] = "battlenet",
	["battle.net launcher.exe"] = "battlenet", ["eadesktop.exe"] = "ea", ["origin.exe"] = "ea", ["amazon games.exe"] = "amazon",
	["itch.exe"] = "itch", ["riotclientservices.exe"] = "riot", ["launcher.exe"] = false, ["steam.exe"] = "steam",
}
-- launcher.exe is far too common a game file name to mean the Rockstar launcher: only its folder says so
local function launcher_of(exe)
	local base = norm(exe):match("([^/]+)$") or ""
	local store = LAUNCHERS[base]
	if base == "launcher.exe" then
		store = norm(exe):find("/rockstar games/launcher/", 1, true) and "rockstar" or nil
	end
	return base, store
end

function M.is_stub(exe)
	local e = norm(exe)
	if e == "" then
		return false
	end
	local base, store = launcher_of(e)
	if STUBS[base] or store or LAUNCHERS[base] == false then
		return true
	end
	return paths.is_system_dir(parent(e) or "")
end

-- ---- 3. the stores' own records (cached a few minutes) ------------------------------------------------------------------------------------

local records = { at = 0 }

--- `reg export` of one key (UTF-16 file) -> { [subkey name] = { [value name lower] = string } }. Read only.
local function reg_export(key)
	local proc_ok, proc = pcall(require, "proc")
	if not proc_ok then
		return {}
	end
	local out = paths.data("stores_reg.tmp")
	os.remove(out)
	local reg = (os.getenv("SystemRoot") or "C:\\Windows") .. "\\System32\\reg.exe"
	pcall(proc.run_wait, '"' .. reg .. '" export "' .. key .. '" "' .. out:gsub("/", "\\") .. '" /y', 8000)
	local raw = read(out)
	os.remove(out)
	local keys = {}
	if not raw then
		return keys
	end
	local cur
	local tail = key:gsub("^HK[%w_]+\\", ""):lower() -- the export writes HKEY_LOCAL_MACHINE\..., not HKLM\...
	for line in utf16le(raw):gmatch("[^\r\n]+") do
		local k = line:match("^%[(.-)%]$")
		if k then
			local pos = k:lower():find(tail, 1, true)
			local sub = pos and k:sub(pos + #tail + 1) or ""
			cur = nil
			if sub ~= "" and not sub:find("\\", 1, true) then
				cur = {}
				keys[sub] = cur
			end
		elseif cur then
			local name, val = line:match('^"(.-)"="(.*)"$')
			if name then
				cur[name:lower()] = (val:gsub('\\"', '"'):gsub("\\\\", "\\"))
			end
		end
	end
	return keys
end

--- `max_age`: seconds the last read may be old (a scan for games passes a few: one installed a minute ago must count)
local function load_records(max_age)
	local now = os.time()
	if records.at > now - (max_age or RECORDS_TTL) then
		return records
	end
	local r = { at = now, gog = {}, ubisoft = {}, epic = {}, epic_dirs = {} }

	-- GOG: one key per installed product; DLC have `dependsOn`
	for id, v in pairs(reg_export("HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games")) do
		if id:match("^%d+$") and (v.dependson or "") == "" and v.path and is_dir(v.path) then
			r.gog[#r.gog + 1] = { id = id, title = v.gamename, folder = win(v.path), exe = v.exe and exists(v.exe) and win(v.exe) or nil, uninstaller = v.uninstallcommand }
		end
	end
	local ok_c, ours = pcall(function() return require("care").gog_files() end)
	for _, g in ipairs(ok_c and ours or {}) do
		table.insert(r.gog, 1, g)
	end
	-- Ubisoft: Installs\<id>\InstallDir
	for id, v in pairs(reg_export("HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs")) do
		if id:match("^%d+$") and v.installdir and is_dir(v.installdir) then
			r.ubisoft[#r.ubisoft + 1] = { id = id, folder = win(v.installdir) }
		end
	end

	local function add_epic(e)
		if e.folder and is_dir(e.folder) then
			r.epic[#r.epic + 1] = e
		end
	end
	-- Epic, old launcher: one JSON manifest per install
	local pd = os.getenv("ProgramData") or "C:\\ProgramData"
	local mdir = pd .. "\\Epic\\EpicGamesLauncher\\Data\\Manifests"
	for lname, name in pairs(list(mdir)) do
		if lname:match("%.item$") then
			local m = read_json(mdir .. "\\" .. name)
			if m and m.InstallLocation and (m.MainGameAppName == nil or m.MainGameAppName == "" or m.MainGameAppName == m.AppName) and not m.bIsIncompleteInstall then
				add_epic({
					app = m.AppName, ns = m.CatalogNamespace, item = m.CatalogItemId, title = m.DisplayName, folder = win(m.InstallLocation),
					exe = (m.LaunchExecutable and m.LaunchExecutable ~= "") and join(m.InstallLocation, m.LaunchExecutable) or nil,
				})
			end
		end
	end
	-- Epic, Preview launcher (replaces the old one): an append-only log, the last line per installation wins
	local la = os.getenv("LOCALAPPDATA")
	local log = la and read(la .. "\\com.epicgames.eglv2\\installations.jsonl", 8 * 1024 * 1024)
	if log then
		local last = {}
		for line in log:gmatch("[^\r\n]+") do
			local ok, v = pcall(json.decode, line)
			if ok and type(v) == "table" and v.installationId then
				last[v.installationId] = v
			end
		end
		for _, v in pairs(last) do
			if not v.deleted and (v.parentInstallationId == nil or v.parentInstallationId == "") and v.dir then
				add_epic({ ns = v.namespace, item = v.itemId, folder = win(v.dir) })
			end
		end
	end
	-- legendary (and the tools built on it): installed.json by app name
	local home = os.getenv("USERPROFILE")
	local lg = home and read_json(home .. "\\.config\\legendary\\installed.json")
	if lg then
		for app, v in pairs(lg) do
			if type(v) == "table" and v.install_path and not v.is_dlc then
				add_epic({ app = app, title = v.title, folder = win(v.install_path), exe = v.executable and join(v.install_path, v.executable) or nil })
			end
		end
	end
	-- the same, for the games this plugin installed through its own copy of legendary (epic.lua keeps its config apart from the user's)
	local own = read_json(paths.data("legendary_config"):gsub("/", "\\") .. "\\installed.json")
	if own then
		for app, v in pairs(own) do
			-- the launcher's own install of the same game wins: it is not ours to uninstall
			local dup = false
			for _, e in ipairs(r.epic) do
				dup = dup or (e.app ~= nil and e.app:lower() == app:lower())
			end
			if type(v) == "table" and v.install_path and not v.is_dlc and not dup then
				add_epic({ app = app, title = v.title, folder = win(v.install_path), exe = v.executable and join(v.install_path, v.executable) or nil, own = true })
			end
		end
	end
	records = r
	return r
end

local function epic_by(field, value)
	if not value or value == "" then
		return nil
	end
	for _, e in ipairs(load_records().epic) do
		if e[field] and e[field]:lower() == value:lower() then
			return e
		end
	end
end

local function by_id(list_, id)
	for _, e in ipairs(list_) do
		if e.id == id then
			return e
		end
	end
end

--- The record whose install folder is `dir` or contains it (the deepest one wins).
local function by_folder(list_, dir)
	local d = norm(dir)
	local best, len = nil, 0
	for _, e in ipairs(list_) do
		local f = norm(e.folder)
		if f ~= "" and (d == f or d:sub(1, #f + 1) == f .. "/") and #f > len then
			best, len = e, #f
		end
	end
	return best
end

-- ---- 1. the launch form --------------------------------------------------------------------------------------------------------------------

local function from_command(cmd)
	local c = cmd
	local lc = c:lower()
	local app = lc:find("com.epicgames.launcher://apps/", 1, true) and c:match("[Cc]om%.epicgames%.launcher://apps/([^?\"%s&]+)")
	if app then
		local parts = {}
		for p in url_decode(app):gmatch("[^:]+") do
			parts[#parts + 1] = p
		end
		return { store = "epic", ns = #parts == 3 and parts[1] or nil, item = #parts == 3 and parts[2] or nil, app = parts[#parts], via = "launcher", reason = "Epic launcher link" }
	end
	-- the importer's own store launcher, GOG games installed through Galaxy: gpe_store.exe gog <id> launch "<folder>"
	local gid = lc:find("gpe_store.exe", 1, true) and c:match("[Gg][Pp][Ee]_[Ss][Tt][Oo][Rr][Ee]%.[Ee][Xx][Ee]\"?%s+gog%s+(%d+)")
	if gid then
		return { store = "gog", id = gid, via = "launcher", reason = "started through GOG Galaxy", launcher = "gpe_store.exe" }
	end
	-- the importer's own store launcher, an itch.io game added before it was downloaded: gpe_store.exe itch <id> ...
	local iid = lc:find("gpe_store.exe", 1, true) and c:match("[Gg][Pp][Ee]_[Ss][Tt][Oo][Rr][Ee]%.[Ee][Xx][Ee]\"?%s+itch%s+(%d+)")
	if iid then
		return { store = "itch", id = iid, via = "launcher", reason = "added from your itch.io library", launcher = "gpe_store.exe" }
	end
	-- the importer's own store launcher, a game of the Microsoft Store: gpe_store.exe xbox <product id> launch <package family>
	local xid, xfam = lc:match("gpe_store%.exe\"?%s+xbox%s+(%w+)%s+launch%s*([%w%.%-_]*)")
	if xid and #xid == 12 then
		return { store = "xbox", id = xid:upper(), pfn = xfam ~= "" and xfam or nil, via = "launcher", reason = "started through Windows", launcher = "gpe_store.exe" }
	end
	-- the importer's own store launcher: gpe_store.exe epic <AppName> launch <namespace> <item>
	app =lc:find("gpe_store.exe", 1, true) and c:match("[Gg][Pp][Ee]_[Ss][Tt][Oo][Rr][Ee]%.[Ee][Xx][Ee]\"?%s+epic%s+([^%s\"]+)")
	if app then
		return { store = "epic", app = app, via = "launcher", reason = "started through the Epic launcher", launcher = "gpe_store.exe" }
	end
	app = c:match("[Ll]egendary[%w%.]*\"?%s+launch%s+\"([^\"]+)\"") or c:match("[Ll]egendary[%w%.]*\"?%s+launch%s+([^%s\"]+)")
	if app then
		return { store = "epic", app = app, via = "launcher", reason = "started through legendary", launcher = "legendary.exe" }
	end
	local h = c:match("heroic://launch/([^%s\"]+)")
	if h then
		local runner, id = h:match("^(%w+)/([^/?]+)")
		if runner == "legendary" then
			return { store = "epic", app = id, via = "launcher", reason = "Heroic link", launcher = "Heroic" }
		elseif runner == "gog" then
			return { store = "gog", id = id, via = "launcher", reason = "Heroic link", launcher = "Heroic" }
		end
	end
	local id = c:match("goggalaxy://openGameView/(%d+)") or c:match("[/%-]gameId=(%d+)")
	if id then
		return { store = "gog", id = id, via = "launcher", reason = "GOG Galaxy link" }
	end
	id = c:match("uplay://launch/(%d+)") or c:match("ubisoft://launch/(%d+)")
	if id then
		return { store = "ubisoft", id = id, via = "launcher", reason = "Ubisoft Connect link" }
	end
	id = c:match("battlenet://([%w_]+)") or c:match("%-%-exec=\"?launch ([%w_]+)")
	if id then
		return { store = "battlenet", id = id, via = "launcher", reason = "Battle.net link" }
	end
	local pfn = c:match("[Ss]hell:[Aa]pps[Ff]older\\([^!%s\"]+)!")
	if pfn then
		return { store = "xbox", pfn = pfn, via = "launcher", reason = "Windows app link" }
	end
	id = c:match("link2ea://launchgame/([%w%.:_%-]+)") or c:match("origin2?://[%w/]-[?&]offerIds=([%w%.:_%-]+)") or c:match("origin2?://launchgame/([%w%.:_%-]+)")
	if id then
		return { store = "ea", id = id, via = "launcher", reason = "EA app link" }
	end
	id = c:match("amazon%-games://play/([%w%.%-_]+)")
	if id then
		return { store = "amazon", id = id, via = "launcher", reason = "Amazon Games link" }
	end
	id = c:match("%-%-launch%-product=([%w_%-]+)")
	if id and lc:find("riotclient", 1, true) then
		return { store = "riot", id = id, via = "launcher", reason = "Riot Client" }
	end
	id = c:match("steam://rungameid/(%d+)") or c:match("steam://run/(%d+)")
	if id then
		return { store = "steam", id = id, via = "launcher", reason = "Steam link" }
	end
	return nil
end

-- ---- 2. files in the game folder -----------------------------------------------------------------------------------------------------------

local function from_folder(dir)
	local d = win(dir)
	-- the exe can sit a few folders below the root the store installed (bin\x64): look up to three levels, never at a drive root or
	-- a system folder
	local hint
	for _ = 1, 4 do
		if not d or d == "" or paths.is_system_dir(d) then
			break
		end
		local names = list(d)
		for lname, name in pairs(names) do
			local gid = lname:match("^goggame%-(%d+)%.info$")
			if gid then
				local info = read_json(join(d, name)) or {}
				if info.rootGameId == nil or tostring(info.rootGameId) == gid then
					local exe
					for _, t in ipairs(type(info.playTasks) == "table" and info.playTasks or {}) do
						if t.isPrimary and t.path then
							exe = join(d, (tostring(t.path):gsub("/+", "\\")))
						end
					end
					return { store = "gog", id = gid, title = info.name, folder = d, exe = exe and exists(exe) and exe or nil, via = "files", reason = name, proof = join(d, name) }
				end
			end
		end
		if names[".egstore"] then
			local eg = join(d, names[".egstore"])
			for lname, name in pairs(list(eg)) do
				if lname:match("%.mancpn$") then
					local m = read_json(join(eg, name))
					if m and m.AppName then
						return { store = "epic", app = m.AppName, ns = m.CatalogNamespace, item = m.CatalogItemId, folder = d, via = "files", reason = ".egstore", proof = eg }
					end
				end
			end
			return { store = "epic", folder = d, via = "files", reason = ".egstore", proof = eg }
		end
		if names["microsoftgame.config"] then
			local x = read(join(d, names["microsoftgame.config"]), 512 * 1024) or ""
			return {
				store = "xbox", id = x:match("<StoreId>%s*([%w]+)%s*</StoreId>"), pfn = nil, title = x:match('DefaultDisplayName="([^"]+)"'),
				folder = parent(d) and d:lower():match("\\content$") and parent(d) or d, via = "files", reason = "MicrosoftGame.config",
				proof = join(d, names["microsoftgame.config"]),
			}
		end
		if names[".itch"] then
			return { store = "itch", folder = d, via = "files", reason = ".itch", proof = join(d, names[".itch"]) }
		end
		if names["fuel.json"] then
			return { store = "amazon", folder = d, via = "files", reason = "fuel.json", proof = join(d, names["fuel.json"]) }
		end
		if names["__installer"] and exists(join(join(d, names["__installer"]), "installerdata.xml")) then
			return { store = "ea", folder = d, via = "files", reason = "installerdata.xml", proof = join(d, names["__installer"]) }
		end
		if names["gog.ico"] or names["goglog.ini"] then
			return { store = "gog", folder = d, via = "files", reason = names["gog.ico"] or names["goglog.ini"], proof = join(d, names["gog.ico"] or names["goglog.ini"]) }
		end
		if not hint and (names["galaxy64.dll"] or names["galaxy.dll"]) then
			-- some Steam builds ship it too: a hint, never a fact; a real GOG file further up still wins
			hint = { store = "gog", folder = d, via = "hint", sure = false, reason = names["galaxy64.dll"] or names["galaxy.dll"] }
		end
		d = parent(d)
	end
	return hint
end

-- ---- putting it together ---------------------------------------------------------------------------------------------------------------------

--- Fills folder / exe / title / ids from the stores' records for a result that has a store.
local function complete(r)
	local rec
	if r.store == "epic" then
		rec = epic_by("app", r.app) or epic_by("item", r.item) or (r.folder and by_folder(load_records().epic, r.folder))
		if rec then
			r.app = r.app or rec.app
			r.ns = r.ns or rec.ns
			r.item = r.item or rec.item
		end
	elseif r.store == "gog" then
		rec = (r.id and by_id(load_records().gog, r.id)) or (r.folder and by_folder(load_records().gog, r.folder))
		if rec then
			r.id = r.id or rec.id
		end
	elseif r.store == "ubisoft" then
		rec = (r.id and by_id(load_records().ubisoft, r.id)) or (r.folder and by_folder(load_records().ubisoft, r.folder))
		if rec then
			r.id = r.id or rec.id
		end
	end
	if rec then
		r.title = r.title or rec.title
		r.folder = r.folder or rec.folder
		r.exe = r.exe or (rec.exe and exists(rec.exe) and rec.exe or nil)
		r.reason = r.reason .. " + store records"
	end
	if r.store == "epic" then
		r.id = r.app -- the id other services (gamesdb) know an Epic game by
	end
	return r
end

-- Stores whose files in a folder prove nothing alone: repacked and copied games keep `goggame-<id>.info`, `.egstore`, `.itch`, `gog.ico`.
-- A shortcut counts as theirs only when it is `ours` (the importer made it: imports.json), starts through a store link or our helper
-- (the launch form), or the Epic launcher's own install record names the same folder. GOG's registry record does not count: its offline
-- installer writes it, and repacked copies are often that installer. Anything else keeps the id for finding the Steam match
-- (`marker = true`) but is a hint: not linked, not badged, no Install / Uninstall.
local MARKER_STORES = { gog = true, epic = true, itch = true }

local function demote_marker(r, ours)
	if ours or not r then
		return r
	end
	if not (r.via == "files" and MARKER_STORES[r.store]) and not (r.via == "registry" and r.store == "gog") then
		return r
	end
	if r.store == "epic" and r.folder and by_folder(load_records().epic, r.folder) then
		return r
	end
	r.sure = false
	r.via = "hint"
	r.marker = true
	r.reason = tostring(r.reason) .. " (not proof, not linked)"
	return r
end

--- Reads which store a shortcut came from. `exe`, `dir`, `options` as Steam stores them (quotes allowed). `ours`: the importer made it.
function M.detect(exe, dir, options, ours)
	exe, dir, options = unq(exe), unq(dir), tostring(options or "")
	local stub = M.is_stub(exe)
	local base, lstore = launcher_of(exe)
	local r = from_command(exe .. " " .. options)
	if not r and lstore then
		r = { store = lstore, via = "launcher", reason = "started through " .. base }
	end
	-- the folder the game is in: the start folder, else the exe's folder; neither when a stub starts it
	local folder = dir ~= "" and is_dir(dir) and not paths.is_system_dir(dir) and win(dir) or nil
	if not folder and not stub and exe ~= "" then
		folder = parent(exe)
	end
	if r then
		if folder then
			r.folder = r.folder or folder
		end
		local files = (r.folder or folder) and from_folder(r.folder or folder)
		if files and files.store == r.store and files.sure ~= false then
			for k, v in pairs(files) do
				if r[k] == nil then
					r[k] = v
				end
			end
		end
	elseif folder then
		r = from_folder(folder)
		if not r or r.sure == false then
			local rec = by_folder(load_records().gog, folder)
			if rec then
				r = { store = "gog", via = "registry", sure = false, reason = "GOG registry, but no GOG file in the folder" }
			else
				rec = by_folder(load_records().epic, folder)
				if rec then
					r = { store = "epic", via = "registry", sure = false, reason = "Epic launcher records, but no .egstore in the folder" }
				else
					rec = by_folder(load_records().ubisoft, folder)
					if rec then
						r = { store = "ubisoft", via = "registry", reason = "Ubisoft registry" }
					end
				end
			end
			if r and r.via == "registry" then
				r.folder = rec.folder
			end
		end
	end
	if not r then
		return { stub = stub, launcher = (stub and base ~= "") and base or nil }
	end
	r = demote_marker(r, ours)
	r = complete(r)
	if r.sure == nil then
		r.sure = true
	end
	r.name = M.NAMES[r.store]
	r.stub = stub
	r.launcher = stub and (r.launcher or base) or nil
	if r.folder and not is_dir(r.folder) then
		r.folder = nil
	end
	if r.exe and not exists(r.exe) then
		r.exe = nil
	end
	-- an exe the store knows only counts when the shortcut is not already the game itself
	if not stub then
		r.exe = nil
	end
	if r.store == "xbox" then
		r.url = (r.id and "https://www.xbox.com/games/store/x/" .. r.id) or (r.pfn and "ms-windows-store://pdp/?PFN=" .. r.pfn) or nil
	end
	return r
end

-- Results written under the previous rules (versions 4 and 5) are moved to the current ones in place, without reading the shortcut again.
local function migrated(key, c, made)
	if type(c) == "table" and (c.v == 4 or c.v == 5) and type(c.r) == "table" then
		c.r = demote_marker(c.r, type(made) == "table" and made[key] ~= nil)
		c.v = VERSION
	end
	return c
end

--- `detect` through the per-shortcut cache. `force` reads again whatever the cache says.
function M.identify(appid, exe, dir, options, force)
	local key = tostring(appid)
	local sig = unq(exe) .. "|" .. unq(dir) .. "|" .. tostring(options or "")
	local made = read_json(paths.data("imports.json"))
	local c = migrated(key, db():get(key), made)
	local now = os.time()
	if not force and type(c) == "table" and c.v == VERSION and c.sig == sig and type(c.r) == "table" then
		local r = c.r
		local fresh = (r.store and r.sure ~= false) or (now - (c.at or 0) < DAY)
		local still = (not r.folder or is_dir(r.folder)) and (not r.exe or exists(r.exe)) and (not r.proof or exists(r.proof))
		if fresh and still then
			return r
		end
	end
	local ok, r = pcall(M.detect, exe, dir, options, type(made) == "table" and made[key] ~= nil)
	if not ok then
		logger:warn("stores: detect failed for " .. key .. ": " .. tostring(r))
		return { error = true }
	end
	db():set(key, { v = VERSION, sig = sig, at = now, r = r })
	db():save()
	return r
end

--- Drops the cached results of shortcuts that no longer exist (`ids` = appids, comma separated). Returns how many went.
function M.forget(ids)
	local n = 0
	for id in tostring(ids or ""):gmatch("%d+") do
		if db():get(id) ~= nil then
			db().data[id] = nil
			n = n + 1
		end
	end
	if n > 0 then
		db():save()
	end
	return n
end

--- Every cached result: { [appid] = result }, for the frontend's synchronous lookups at start-up.
function M.all()
	local out = {}
	local made = read_json(paths.data("imports.json"))
	for k, v in pairs(db().data or {}) do
		if type(v) == "table" and k:match("^%d+$") then
			v = migrated(k, v, made)
			if v.v == VERSION and type(v.r) == "table" then
				out[k] = v.r
			end
		end
	end
	return out
end

-- ---- store details from the network (title, store page, Steam ids), cached ------------------------------------------------------------------

local function get_json(url)
	if not ok_http then
		return nil
	end
	local ok, res = pcall(http.request, url, { method = "GET", timeout = 8, headers = { ["User-Agent"] = "SteamNativefier", ["Accept"] = "application/json" } })
	if not ok or not res or res.status ~= 200 or not res.body then
		return nil, ok and res and res.status or nil
	end
	local okd, v = pcall(json.decode, res.body)
	return okd and type(v) == "table" and v or nil
end

--- Title, store page and the Steam appids GOG's games database links to a store id. gamesdb.gog.com takes GOG ids, Epic app names and Xbox title numbers.
--- `online == false` (the user's switch "Look games up by their store id" is off): only what is already cached; nothing is sent.
function M.details(store, id, online)
	if (store ~= "gog" and store ~= "epic" and store ~= "xbox") or not id or id == "" then
		return { ok = false }
	end
	local key = "meta:" .. store .. ":" .. id
	local c = db():get(key)
	local now = os.time()
	-- v2 added the cover: older answers are asked again when the lookup is allowed
	if type(c) == "table" and ((c.ok and (c.v == 2 or online == false)) or (not c.ok and now - (c.at or 0) < DAY)) then
		return c
	end
	if online == false then
		return { ok = false, offline = true }
	end
	local out = { at = now, v = 2, ok = false, steam = {} }
	local key_there, platform = id, store
	if store == "xbox" then
		key_there, platform = require("xbox").title_number(id, online), "xboxone"
		out.url = "https://apps.microsoft.com/detail/" .. id
	end
	local g = key_there and get_json("https://gamesdb.gog.com/platforms/" .. platform .. "/external_releases/" .. key_there)
	if g then
		out.ok = true
		out.title = type(g.title) == "table" and (g.title["en-US"] or g.title["*"]) or nil
		local tall = type(g.game) == "table" and type(g.game.vertical_cover) == "table" and g.game.vertical_cover.url_format
		if type(tall) == "string" and tall:match("^https://") then
			out.cover = (tall:gsub("{formatter}", "_glx_vertical_cover"):gsub("{ext}", "webp"))
		end
		for _, rel in ipairs(type(g.game) == "table" and type(g.game.releases) == "table" and g.game.releases or {}) do
			if rel.platform_id == "steam" and tostring(rel.external_id or ""):match("^%d+$") then
				out.steam[#out.steam + 1] = tonumber(rel.external_id)
			end
		end
	end
	if store == "gog" then
		local p = get_json("https://api.gog.com/products/" .. id)
		if p then
			out.ok = true
			out.title = out.title or p.title
			out.url = type(p.links) == "table" and p.links.product_card or nil
		end
	end
	db():set(key, out)
	db():save()
	return out
end

-- ---- the Steam game a store id stands for --------------------------------------------------------------------------------------------------

local basic_cache = {} -- appid -> { type, name } or false (the store has no such app); not kept on disk, asked once per Steam session

--- Steam's type and name for an appid (`appdetails`, basic fields only). nil when the store did not answer (asked again next time).
local function steam_basic(appid)
	local hit = basic_cache[appid]
	if hit ~= nil then
		return hit or nil
	end
	local g = get_json("https://store.steampowered.com/api/appdetails?appids=" .. tostring(appid) .. "&filters=basic&cc=us&l=english")
	local e = g and g[tostring(appid)]
	if type(e) ~= "table" then
		return nil
	end
	local d = e.success and type(e.data) == "table" and e.data or nil
	basic_cache[appid] = d and { type = d.type, name = d.name } or false
	return basic_cache[appid] or nil
end

--- Comparable form of a title: lower case, letters and digits only (no spaces, punctuation, trademark signs).
local function plain_title(s)
	return text.letters(s)
end

--- The one Steam game GOG's games database links to a store id, or nil and why. The ids it lists can be a game and its playtest, demo
--- or soundtrack: only apps Steam calls a game count, and when several are left only the one whose title is the store's (or the shortcut's)
--- title wins. Several with that title, or none: nil, so nothing is guessed from it.
function M.steam_match(store, id, name, online)
	local d = M.details(store, id, online)
	if not d.ok or type(d.steam) ~= "table" or #d.steam == 0 then
		return nil, d.offline and "lookup switched off" or "no Steam id for this store id"
	end
	local games = {}
	for _, appid in ipairs(d.steam) do
		local b = steam_basic(appid)
		if b and b.type == "game" then
			games[#games + 1] = { appid = appid, name = b.name }
		end
	end
	if #games == 1 then
		return games[1]
	end
	for _, want in ipairs({ d.title or "", name or "" }) do
		local w = plain_title(want)
		local hits = {}
		if w ~= "" then
			for _, g in ipairs(games) do
				if plain_title(g.name) == w then
					hits[#hits + 1] = g
				end
			end
		end
		if #hits == 1 then
			return hits[1]
		end
	end
	return nil, #games == 0 and "no game among the Steam ids" or "several Steam games and none has the store's title"
end

--- Debug: the stores' records as read now (counts and folders).
M.records = load_records
--- The store a command line starts (launcher link, legendary, ...), or nil. Used by the importer to spot shortcuts it would duplicate.
M.from_command = from_command

return M
