--[[
	Epic installs without the Epic launcher, through legendary (GPL-3.0): an optional module, downloaded on request from its official release
	and run as a separate program. No GPL code is in this plugin. Version, size and SHA-256 are pinned below; the download helper
	(gpe_fetch.exe, see itch.lua) checks both before the file is put in place.

	* Own config folder (LEGENDARY_CONFIG_PATH = <data>/legendary_config): it never meets the user's own legendary or another Epic plugin.
	* legendary gets its OWN sign-in for each job from a one-time exchange code (accounts.exchange_code). The stored sign-in is never handed
	  over, so nothing legendary rotates can reach it, and `auth --import` (which signs the real Epic launcher out) is never used.
	  The code (valid for minutes, used up at once) is on legendary's command line for a moment; the sign-in files legendary writes
	  (user.json) are deleted when the job ends and legendary's session is ended with `auth --delete`.
	* installed.json of that folder is what says "this plugin installed the game": only such games can be uninstalled from here.
	* Output of legendary is never logged unfiltered (long hex strings are cut).
]]

local json = require("json")
local logger = require("logger")
local paths = require("paths")

local M = {}

local MODULE = {
	version = "0.21.1",
	url = "https://github.com/legendary-gl/legendary/releases/download/0.21.1/legendary_windows_x64.exe",
	size = 17654404,
	sha256 = "6be77857dc0a6dd33ea7442ce8b5291944ec6da53757f81ca95b57ce794baf5b",
	license = "GPL-3.0",
}

local MARKER = "gpe-uninstalled.txt" -- shared with the GOG uninstall: "this folder keeps saved games; installing again uses it"

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
end

local function shared()
	return require("itch").shared
end

local function bin_dir()
	return win(paths.tool("legendary"))
end

local function exe_path()
	return bin_dir() .. "\\legendary.exe"
end

--- legendary's config folder (also read by stores.lua for the games installed through it).
function M.config_dir()
	return win(paths.data("legendary_config"))
end

local function size_of(p)
	local f = io.open(p, "rb")
	if not f then
		return nil
	end
	local n = f:seek("end")
	f:close()
	return n
end

local function mkdir(p)
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, p:gsub("\\", "/") .. "/")
	end
end

-- ---- the module -----------------------------------------------------------------------------------------------------------------------

--- What the Install window says before it downloads: { present, version, size, license, url }.
function M.module()
	local present = false
	if not paths.pretend_fresh() and size_of(exe_path()) == MODULE.size then
		local stamp = shared().read(exe_path() .. ".sha256")
		present = stamp ~= nil and stamp:lower():gsub("%s", "") == MODULE.sha256
	end
	return { present = present, version = MODULE.version, size = MODULE.size, license = MODULE.license, signedIn = require("accounts").account_id("epic") ~= nil }
end

--- Tells the store launcher (gpe_store.exe, which lives outside the plugin so shortcuts keep working) where this legendary and its list of
--- installed games are.
local function point()
	local la = os.getenv("LOCALAPPDATA")
	if not la then
		return
	end
	local want = "exe=" .. exe_path() .. "\nconfig=" .. M.config_dir() .. "\nsignin=" .. win(require("accounts").vault("epic")) .. "\n"
	local p = la .. "\\Steam Nativefier\\legendary.ini"
	if shared().read(p) ~= want then
		mkdir(la .. "\\Steam Nativefier")
		shared().write(p, want)
	end
end

--- The path of the program, only when the module is there.
local function exe_ready()
	if M.module().present then
		point()
		return exe_path()
	end
end

-- its download (program.lua)
local prog = require("program").new({ id = "legendary", exe = "legendary.exe", url = MODULE.url, version = MODULE.version, size = MODULE.size, sha256 = MODULE.sha256, license = MODULE.license })
M.module_start, M.module_state, M.module_cancel = prog.start, prog.state, prog.cancel

-- ---- running legendary (short jobs) ---------------------------------------------------------------------------------------------------

local function clean(s)
	s = tostring(s or ""):gsub("%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x+", "\226\128\166")
	return s
end

--- While an install runs, a question to Epic uses a config folder of its own: legendary keeps one sign-in per folder, and ending the
--- question's sign-in would end the install's.
local function side_dir()
	return require("downloads").busy("epic") and win(paths.data("legendary_info")) or M.config_dir()
end

--- Runs legendary with its own config and returns its output (never logged raw): text | nil, "not downloaded".
local function run(args, wait_ms, dir)
	local exe = exe_ready()
	if not exe then
		return nil, "legendary is not downloaded"
	end
	local sh = shared()
	dir = dir or M.config_dir()
	mkdir(dir)
	mkdir(paths.data("downloads"))
	local out = sh.file_of("epic", "out")
	os.remove(out)
	local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
	local line = '"' .. comspec .. '" /c "set "LEGENDARY_CONFIG_PATH=' .. dir .. '" && set "PYTHONUTF8=1" && "' .. exe .. '" ' .. args .. ' > "' .. out .. '" 2>&1"'
	require("proc").run_wait(line, wait_ms or 60000)
	local text = sh.read(out) or ""
	os.remove(out)
	return text
end

local function user_file(dir)
	return dir .. "\\user.json"
end

--- Signs legendary in with its own session. true | nil, reason ("signedOut", "offline", "refused", "notDownloaded")
local function session(dir)
	if not exe_ready() then
		return nil, "notDownloaded"
	end
	local code, why = require("accounts").exchange_code()
	if not code then
		return nil, why or "signedOut"
	end
	run("auth --token " .. code, 60000, dir)
	if not shared().read(user_file(dir)) then
		return nil, "refused"
	end
	return true
end

local function end_session(dir)
	pcall(run, "auth --delete", 30000, dir)
	os.remove(user_file(dir))
end

--- Our installed.json: { [app] = record } (only what this plugin installed through legendary).
function M.installed()
	local raw = shared().read(M.config_dir() .. "\\installed.json")
	local ok, t = pcall(json.decode, raw or "{}")
	return ok and type(t) == "table" and t or {}
end

local function record(app)
	local r = M.installed()[tostring(app or "")]
	return type(r) == "table" and r or nil
end

--- { ok, title, download, disk } of an Epic game before it is installed (what the Install window shows).
function M.info(app)
	app = tostring(app or "")
	if not app:match("^[%w%-_%.]+$") then
		return { ok = false, reason = "unknown" }
	end
	local dir = side_dir()
	local ok, why = session(dir)
	if not ok then
		return { ok = false, reason = why }
	end
	local text = run("info " .. app .. " --json", 90000, dir) or ""
	end_session(dir)
	local r = M.read_info(text)
	if r then
		M.packs(app, text, r)
	end
	if not r then
		logger:warn("[epic] info gave no answer: " .. clean(text):sub(1, 160))
		return { ok = false, reason = "offline" }
	end
	return r
end

-- ---- optional packs --------------------------------------------------------------------------------------------------------------------------
-- Files of a game that Epic marks as a choice (Fortnite's finer textures, Cyberpunk's voices). legendary keeps a public list with their names and
-- leaves them out when it is not told otherwise. Games without such a list are always downloaded whole.
local CHOICE = { "Fortnite", "Ginger" } -- the games legendary has a list for (its get_sdl_appname)
local packs = {} -- [app] = { always = { tag }, by = { [id] = { tag } } }, from the last look

--- Pure. `list` = legendary's list, `manifest` = that part of `info --json`: { { id, name, about, size } }, the tags, and what the game takes without any.
function M.read_packs(list, manifest)
	local size, down = {}, {}
	for _, x in ipairs(type(manifest.tag_disk_size) == "table" and manifest.tag_disk_size or {}) do
		size[x.tag] = tonumber(x.size) or 0
	end
	for _, x in ipairs(type(manifest.tag_download_size) == "table" and manifest.tag_download_size or {}) do
		down[x.tag] = tonumber(x.size) or 0
	end
	local function sum(tags, of)
		local n = 0
		for _, t in ipairs(tags) do
			n = n + (of[t] or 0)
		end
		return n
	end
	local out, known = {}, { always = { "" }, by = {} }
	for id, p in pairs(list) do
		local tags = {}
		for _, t in ipairs(type(p) == "table" and type(p.tags) == "table" and p.tags or {}) do
			if type(t) == "string" and t:match("^[%w%-_%.]+$") then
				tags[#tags + 1] = t
			end
		end
		if id == "__required" then
			for _, t in ipairs(tags) do
				known.always[#known.always + 1] = t
			end
		elseif #tags > 0 and sum(tags, size) > 0 and tostring(id):match("^[%w_]+$") then
			known.by[id] = tags
			out[#out + 1] = { id = id, name = tostring(p.name or id):gsub("^%b()%s*", ""):gsub("%s*%b()$", ""), about = tostring(p.description or ""):sub(1, 300), size = sum(tags, size) }
		end
	end
	table.sort(out, function(a, b) return a.name < b.name end)
	return out, known, sum(known.always, size), sum(known.always, down)
end

function M.packs(app, text, r)
	local name
	for _, n in ipairs(CHOICE) do
		name = app:sub(1, #n) == n and n or name
	end
	if not name then
		return
	end
	pcall(function()
		local res = require("http").request("https://heroic.legendary.gl/v1/sdl/" .. name .. ".json", { method = "GET", timeout = 8, headers = { ["User-Agent"] = "SteamNativefier" } })
		local list, known, disk, down = M.read_packs(json.decode(res.body), json.decode(text:match("%b{}")).manifest)
		if #list > 0 and disk > 0 then -- until now the size of everything was shown, also of what is left out
			r.packs, r.disk, r.download, packs[app] = list, disk, down, known
		end
	end)
end

--- The tags for `--install-tag`, "a|b", when the user chose packs; "" = none chosen (legendary's own way then).
local function tags_of(app, chosen)
	local k, out = packs[app], nil
	for id in tostring(chosen or ""):gmatch("[^,]+") do
		if k and k.by[id] then
			if not out then
				out = {}
				for _, t in ipairs(k.always) do
					out[#out + 1] = t
				end
			end
			for _, t in ipairs(k.by[id]) do
				out[#out + 1] = t
			end
		end
	end
	return out and table.concat(out, "|") or ""
end

--- legendary's `info --json` as { ok, title, download, disk, version, dlc? }, or nil
function M.read_info(text)
	local okj, t = pcall(json.decode, tostring(text or ""):match("%b{}") or "")
	if not okj or type(t) ~= "table" then
		return nil
	end
	local m = type(t.manifest) == "table" and t.manifest or {}
	local g = type(t.game) == "table" and t.game or {}
	-- owned DLC that is a download of its own (the rest needs none: the game asks Epic)
	local dlc, none = {}, {}
	for _, d in ipairs(type(g.owned_dlc) == "table" and g.owned_dlc or {}) do
		if type(d) == "table" and type(d.app_name) == "string" and d.app_name:match("^[%w%-_%.]+$") then
			dlc[#dlc + 1] = { app = d.app_name, title = tostring(d.title or d.app_name) }
		elseif type(d) == "table" and type(d.id) == "string" and type(d.title) == "string" then
			none[#none + 1] = { app = d.id, title = d.title, none = true }
		end
	end
	return { ok = true, title = g.title, download = tonumber(m.download_size), disk = tonumber(m.disk_size), version = g.version, dlc = #dlc > 0 and dlc or nil, none = #none > 0 and none or nil }
end

--- Pure. Adds each DLC's picture and the day it came to the account: `meta` = Epic's metadata of the game, `rights` = the account's entitlements.
function M.dress(list, meta, rights)
	local days, by = {}, {}
	for _, e in ipairs(type(rights) == "table" and rights or {}) do
		if type(e) == "table" and e.catalogItemId then
			local y, m, d = tostring(e.grantDate or ""):match("^(%d%d%d%d)%-(%d%d)%-(%d%d)")
			days[e.catalogItemId] = y and os.time({ year = tonumber(y), month = tonumber(m), day = tonumber(d), hour = 12 }) or nil
		end
	end
	for _, d in ipairs(type(meta) == "table" and type(meta.dlcItemList) == "table" and meta.dlcItemList or {}) do
		if type(d) == "table" and d.id then
			local pics, first = {}, nil
			for _, k in ipairs(type(d.keyImages) == "table" and d.keyImages or {}) do
				if type(k) == "table" and tostring(k.url):match("^https://[%w%.%-]+/[^%s\"<>]+$") then
					pics[k.type or ""] = k.url
					first = first or k.url
				end
			end
			local it = { pic = pics.OfferImageWide or pics.DieselStoreFrontWide or pics.DieselGameBox or first, added = days[d.id] }
			by[d.id] = it
			for _, r in ipairs(type(d.releaseInfo) == "table" and d.releaseInfo or {}) do
				by[type(r) == "table" and r.appId or ""] = it
			end
		end
	end
	for _, d in ipairs(list) do
		local it = by[d.app] or {}
		d.pic, d.added = it.pic, it.added
	end
	return list
end

--- The same with what the last question left (its own folder, see ask_start).
function M.dressed(list, game)
	local dir = win(paths.data("legendary_info")) .. "-dlc"
	local function doc(p)
		local ok, t = pcall(json.decode, shared().read(p) or "null")
		return ok and type(t) == "table" and t or {}
	end
	return M.dress(list, doc(dir .. "\\metadata\\" .. game .. ".json").metadata, doc(dir .. "\\entitlements.json"))
end

--- Questions to legendary in the background (Epic takes some seconds for each, and nothing here may wait that long).
--- One at a time per `kind`, each kind in a config folder of its own: ending one question's sign-in would end another's.
--- asks = { { name, args } }: each answer lands in <name>.txt. true | nil, why ("busy": the last one still runs)
local function ask_start(kind, asks, installed)
	local exe = exe_ready()
	if not exe then
		return nil, "notDownloaded"
	end
	local conf = win(paths.data("legendary_info")) .. "-" .. kind
	local dir, lock = conf .. "\\answers", conf .. "\\asking.txt"
	local till = tonumber((shared().read(lock) or ""):match("%d+"))
	if till and till > os.time() then
		return nil, "busy"
	end
	local code, why = require("accounts").exchange_code()
	if not code then
		return nil, why or "signedOut"
	end
	mkdir(conf)
	pcall(function() require("fs").remove_all(dir) end)
	mkdir(dir)
	if installed then
		shared().write(conf .. "\\installed.json", installed)
	end
	local function q(p)
		return '"' .. (p:gsub("%%", "%%%%")) .. '"'
	end
	local l = { "@echo off", "chcp 65001 >nul", 'set "LEGENDARY_CONFIG_PATH=' .. conf:gsub("%%", "%%%%") .. '"', 'set "PYTHONUTF8=1"', q(exe) .. " auth --token " .. code .. " >nul 2>&1" }
	for _, a in ipairs(asks) do
		local to = dir .. "\\" .. a[1]
		l[#l + 1] = q(exe) .. " " .. a[2] .. " > " .. q(to .. ".part") .. " 2>nul"
		l[#l + 1] = "move /y " .. q(to .. ".part") .. " " .. q(to .. ".txt") .. " >nul"
	end
	l[#l + 1] = q(exe) .. " auth --delete >nul 2>&1"
	l[#l + 1] = "del /q " .. q(user_file(conf)) .. " 2>nul"
	l[#l + 1] = "echo 1 > " .. q(dir .. "\\done")
	l[#l + 1] = "del /q " .. q(lock) .. " 2>nul"
	l[#l + 1] = '(goto) 2>nul & del "%~f0"' -- the file goes as its last act: the one-time code is in it
	local bat = conf .. "\\ask.cmd"
	shared().write(lock, tostring(os.time() + 90 + 10 * #asks))
	if not shared().write(bat, table.concat(l, "\r\n") .. "\r\n") or not require("proc").spawn_hidden('"' .. (os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe") .. '" /d /c ""' .. bat .. '""') then
		os.remove(bat)
		os.remove(lock)
		return nil, "could not ask"
	end
	return true
end

--- The answer to one of them (nil: not yet), and whether all are in.
local function ask_read(kind, name)
	local dir = win(paths.data("legendary_info")) .. "-" .. kind .. "\\answers"
	return shared().read(dir .. "\\" .. name .. ".txt"), shared().read(dir .. "\\done") ~= nil
end

--- For Run diagnostics: a question that never came to its end (Steam or the PC was closed)? What it left is taken away.
function M.ask_cut(kind)
	local conf = win(paths.data("legendary_info")) .. "-" .. kind
	local till = tonumber((shared().read(conf .. "\\asking.txt") or ""):match("%d+"))
	if not till or till > os.time() then
		return false
	end
	for _, f in ipairs({ "\\ask.cmd", "\\user.json", "\\asking.txt" }) do
		os.remove(conf .. f)
	end
	return true
end

--- What M.info says, for many apps. true | nil, why. The answers appear one by one: M.infos.
function M.infos_start(apps)
	local asks = {}
	for _, app in ipairs(apps) do
		if app:match("^[%w%-_%.]+$") then
			asks[#asks + 1] = { app, "info " .. app .. " --json" }
		end
	end
	return ask_start("dlc", asks)
end

--- { done, apps = { [app] = info } } of what M.infos_start asked for.
function M.infos(apps)
	local out, done = {}, false
	for _, app in ipairs(apps) do
		local text
		text, done = ask_read("dlc", app)
		out[app] = M.read_info(text)
	end
	return { done = done, apps = out }
end

-- for epic_move.lua: a question of its own kind in a folder of its own, its answer, where that folder is; and a short job on our own list
M.ask, M.answer, M.run, M.clean = ask_start, ask_read, run, clean
function M.ask_dir(kind)
	return win(paths.data("legendary_info")) .. "-" .. kind
end

--- A game installed by this plugin is starting: gpe_store.exe needs a sign-in that is still valid, and only this side may renew it.
--- { ok, reason? }
function M.ready()
	exe_ready() -- where the sign-in is, for starts of games that were installed before this was needed
	local token, why = require("accounts").access_token("epic")
	return { ok = token ~= nil, reason = not token and why or nil }
end

--- How the last start of such a game (`check`: the last trial) went: { app, signin, at } or {}. signin: "ok" | "signedOut" | "expired" | "refused" | "offline"
function M.last_start(check)
	local la = os.getenv("LOCALAPPDATA")
	local out = {}
	for k, v in ((la and shared().read(la .. "\\Steam Nativefier\\" .. (check and "epic-check.txt" or "epic-start.txt"))) or ""):gmatch("(%a+)=([^\r\n]*)") do
		out[k] = k == "at" and tonumber(v) or v
	end
	return out
end

--- For Run diagnostics: everything a signed-in start does except starting a game (one one-time code is asked for and thrown away).
function M.try_signin()
	local m = M.module()
	if not m.signedIn or not m.present then
		return { skipped = not m.signedIn and "signedOut" or "notDownloaded" }
	end
	point()
	M.ready()
	local exe, why = require("importer").launcher()
	if not exe then
		return { signin = "noProgram", error = why }
	end
	os.remove(win(os.getenv("LOCALAPPDATA")) .. "\\Steam Nativefier\\epic-check.txt")
	require("proc").run_wait('"' .. win(exe) .. '" epic gpe-check check', 30000)
	local r = M.last_start(true)
	return { signin = r.signin or "noAnswer" }
end

--- For Run diagnostics: { present, version, config, writable, runs?, games } (read only; nothing is signed in or downloaded).
function M.check()
	local m = M.module()
	local cfg = M.config_dir()
	mkdir(cfg)
	local probe = cfg .. "\\gpe-write-test.tmp"
	local writable = shared().write(probe, "x") and true or false
	os.remove(probe)
	local out = { present = m.present, version = m.version, config = cfg, writable = writable, games = 0, signedIn = m.signedIn }
	for _, r in pairs(M.installed()) do
		if type(r) == "table" and not r.is_dlc then
			out.games = out.games + 1
		end
	end
	if m.present then
		local text = run("--version", 20000) or ""
		out.runs = text:find(MODULE.version, 1, true) ~= nil
	end
	return out
end

--- For Run diagnostics, read only (nothing is written, started or signed in). Counts and ids only, never a game name:
--- { sha = "ok" | "bad" | "missing", user_files, installed = "ok" | "bad" | "none", records = { { app, folder, exe } }, markers, stale_jobs, stale_files }
function M.audit()
	local sh = shared()
	local out = { sha = "missing", user_files = 0, installed = "none", records = {}, markers = 0, stale_jobs = 0, stale_files = 0 }
	if size_of(exe_path()) then
		out.sha = require("release").sha256(exe_path()) == MODULE.sha256 and "ok" or "bad"
	end
	for _, name in ipairs({ "user.json", "user.json.tmp", "user.json.bak" }) do
		if sh.read(M.config_dir() .. "\\" .. name) then
			out.user_files = out.user_files + 1
		end
	end
	local raw = sh.read(M.config_dir() .. "\\installed.json")
	if raw then
		local ok, t = pcall(json.decode, raw)
		if ok and type(t) == "table" then
			out.installed = "ok"
			local ok_fs, fs = pcall(require, "fs")
			for app, r in pairs(t) do
				if type(r) == "table" and not r.is_dlc then
					local folder = type(r.install_path) == "string" and win(r.install_path) or ""
					local dir_ok = false
					if ok_fs and folder ~= "" then
						local okd, d = pcall(fs.is_directory, folder)
						dir_ok = okd and d and true or false
					end
					local exe_ok = folder ~= "" and type(r.executable) == "string" and sh.read(folder .. "\\" .. win(r.executable)) ~= nil
					if dir_ok and sh.read(folder .. "\\" .. MARKER) then
						out.markers = out.markers + 1
					end
					out.records[#out.records + 1] = { app = tostring(app), folder = dir_ok, exe = exe_ok }
				end
			end
		else
			out.installed = "bad"
		end
	end
	-- Epic jobs that were never cleared (the frontend clears a job when it ends), and their files
	for appid, job in pairs(sh.jobs().data or {}) do
		-- (one that waits or is paused is not left over)
		if type(job) == "table" and job.store == "epic" and (not job.phase or job.phase == "running") then
			local s = sh.status_of(appid)
			if not (s and sh.running(s)) then
				out.stale_jobs = out.stale_jobs + 1
			end
		end
	end
	local ls = sh.status_of("legendary")
	for _, ext in ipairs({ "cancel", "job" }) do -- a finished .status is normal (the dialog reads it); a sealed .job or a .cancel must not outlive its run
		if sh.read(sh.file_of("legendary", ext)) and not (ls and sh.running(ls)) then
			out.stale_files = out.stale_files + 1
		end
	end
	return out
end

-- ---- install, uninstall ------------------------------------------------------------------------------------------------------------

local function bad_path(p)
	return not p:match("^%a:\\") or p:find('[<>"|%?%*%c]') ~= nil
end

--- Starts the install of `app` for the shortcut `appid` into a new folder under `root` (or back into `kept`, the folder an uninstall left),
--- with the DLC whose app names are in `dlc` (comma separated).
function M.start(appid, app, title, root, kept, dlc, chosen)
	appid, app = tostring(appid or ""), tostring(app or "")
	root, kept = win(root):gsub("\\+$", ""), win(kept):gsub("\\+$", "")
	local sh = shared()
	local keep_name
	if kept ~= "" then
		local parent, leaf = kept:match("^(%a:\\.+)\\([^\\]+)$")
		if not parent or bad_path(kept) or not sh.read(kept .. "\\" .. MARKER) then
			return { ok = false, error = "its earlier folder is not available" }
		end
		root, keep_name = parent, leaf
	end
	if not appid:match("^%d+$") or not app:match("^[%w%-_%.]+$") or bad_path(root) then
		return { ok = false, error = "choose a folder on this PC" }
	end
	if not exe_ready() then
		return { ok = false, error = "notDownloaded" }
	end
	local wanted = {}
	for d in tostring(dlc or ""):gmatch("[^,]+") do
		if d:match("^[%w%-_%.]+$") then
			wanted[#wanted + 1] = d
		end
	end
	if not keep_name and not root:lower():match("\\epic games$") then
		root = root .. "\\Epic Games"
	end
	mkdir(M.config_dir())
	mkdir(root)
	return require("downloads").add(appid, { store = "epic", game = app, title = keep_name or sh.safe_name(title, app), root = root, keep = keep_name and (root .. "\\" .. keep_name) or nil, dlc = table.concat(wanted, ","), tags = tags_of(app, chosen) })
end

--- The lines of a job that name legendary and the game (enough to take a cancelled download away).
function M.describe(job)
	return { "kind=legendary", "exe=" .. exe_path(), "config=" .. M.config_dir(), "app=" .. job.game }
end

--- The same for work on an installed game (care.lua): the game and its installed DLC, or the one DLC it is about.
function M.prepare_work(job)
	local all, apps = M.installed(), { job.game }
	local r = all[job.game]
	if type(r) ~= "table" or win(r.install_path) ~= job.folder then
		return nil, "this plugin did not install that game"
	end
	if job.work == "add" or job.work == "remove" then
		apps[2] = job.dlc
	else
		local dlc = {}
		for app, d in pairs(all) do
			if type(d) == "table" and d.is_dlc and win(d.install_path) == job.folder and app:match("^[%w%-_%.]+$") then
				dlc[#dlc + 1] = app
			end
		end
		table.sort(dlc)
		for _, app in ipairs(dlc) do
			apps[#apps + 1] = app
		end
	end
	local out = M.describe(job)
	for n, app in ipairs(apps) do
		out[#out + 1] = "app" .. n .. "=" .. app
		local tags = type(all[app]) == "table" and all[app].install_tags
		out[#out + 1] = "tags" .. n .. "=" .. (type(tags) == "table" and table.concat(tags, "|") or "")
		if type(all[app]) == "table" then -- the installed version's own list, named the way legendary names it
			out[#out + 1] = "manifest" .. n .. "=" .. M.config_dir() .. "\\manifests\\" .. (app .. "_" .. tostring(all[app].platform) .. "_" .. tostring(all[app].version)):gsub('[<>:"/\\|%?%*]', "") .. ".manifest"
		end
	end
	local code, why = "", nil
	if job.work ~= "verify" then -- checking needs neither Epic nor a connection
		code, why = require("accounts").exchange_code()
		if not code then
			return nil, why or "signedOut"
		end
	end
	out[#out + 1] = "code=" .. code
	return out
end

--- Asks Epic which games of ours have a newer version. true | nil, why (nil, nil: none installed). Then M.updates until it answers.
--- On a copy of our list, so that a running install is not disturbed.
function M.updates_start()
	if not next(M.installed()) then
		return nil
	end
	return ask_start("updates", { { "list", "list-installed --check-updates --tsv" } }, shared().read(M.config_dir() .. "\\installed.json"))
end

--- list | nil, why ("busy": not yet)
function M.updates()
	local text, done = ask_read("updates", "list")
	if not done then
		return nil, "busy"
	end
	if not text or not text:find("App name\t", 1, true) or text:find("Login failed", 1, true) then
		logger:warn("[epic] no answer about updates: " .. clean(text or ""):sub(1, 160))
		return nil, "offline"
	end
	return M.read_updates(text, M.installed())
end

--- legendary's table as a list: one row per game, `dlc` = how many of its DLC have a newer version.
function M.read_updates(text, all)
	local by, out = {}, {}
	for line in text:gmatch("[^\r\n]+") do
		local c = {}
		for f in (line .. "\t"):gmatch("([^\t]*)\t") do
			c[#c + 1] = f
		end
		local r = all[c[1]]
		if #c == 8 and type(r) == "table" and c[5] == "True" then
			local folder = win(r.install_path)
			by[folder] = by[folder] or { store = "epic", folder = folder, dlc = 0 }
			if r.is_dlc then
				by[folder].dlc = by[folder].dlc + 1
			else
				by[folder].have, by[folder].offer = c[3], c[4]
			end
		end
	end
	for app, r in pairs(all) do
		local u = type(r) == "table" and not r.is_dlc and by[win(r.install_path)]
		if u then
			u.game, u.title = app, r.title
			out[#out + 1] = u
		end
	end
	return out
end

--- What the helper needs to (go on to) install a job of downloads.lua: its lines, or nil and why. The one-time code is new at every start.
function M.prepare(job)
	if not exe_ready() then
		return nil, "notDownloaded"
	end
	if job.work then
		return M.prepare_work(job)
	end
	local code, why = require("accounts").exchange_code()
	if not code then
		return nil, why or "signedOut"
	end
	local out = M.describe(job)
	out[#out + 1] = "code=" .. code
	out[#out + 1] = "keep=" .. (job.keep or "")
	out[#out + 1] = "dlc=" .. (job.dlc or "")
	out[#out + 1] = "tags=" .. (job.tags or "")
	return out
end

--- The folder of a game this plugin installed through legendary, or nil.
function M.folder_of(app)
	local r = record(app)
	return r and type(r.install_path) == "string" and win(r.install_path) or nil
end

--- Uninstalls a game this plugin installed (it is in our installed.json, and nothing else): legendary removes the game's own files from
--- its folder. What else is in it (saved games a game keeps there) stays, and the folder is marked so that Install goes back into it.
--- `itch_uninstall_state` tells how it went.
function M.uninstall(app)
	app = tostring(app or "")
	local r = record(app)
	if not app:match("^[%w%-_%.]+$") or not r or r.is_dlc then
		return { ok = false, error = "this plugin did not install that game" }
	end
	if require("downloads").busy("epic") then
		return { ok = false, error = "another Epic game is being installed. Pause it, or wait until it is done" }
	end
	local folder = M.folder_of(app)
	if not folder or bad_path(folder) or paths.is_system_dir(folder) then
		return { ok = false, error = "that folder cannot be removed" }
	end
	local exe = exe_ready()
	if not exe then
		return { ok = false, error = "legendary is not downloaded" }
	end
	local sh = shared()
	mkdir(paths.data("downloads"))
	local done = sh.file_of("uninstall", "txt") .. ".done"
	os.remove(done)
	-- written first: legendary only removes the files of the game, so the mark stays
	sh.write(folder .. "\\" .. MARKER, "Steam Nativefier uninstalled this Epic game and kept what it did not install (saved games) here. Installing it again uses this folder.")
	local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
	local out = sh.file_of("epic", "uninstall.out")
	local line = '"' .. comspec .. '" /c "set "LEGENDARY_CONFIG_PATH=' .. M.config_dir() .. '" && set "PYTHONUTF8=1" && ("' .. exe .. '" -y uninstall ' .. app
		.. ' --skip-uninstaller > "' .. out .. '" 2>&1 && (echo ok> "' .. done .. '") || (echo legendary could not remove it> "' .. done .. '"))"'
	if not require("proc").spawn_hidden(line) then
		return { ok = false, error = "legendary did not start" }
	end
	return { ok = true, folder = folder }
end

--- After an uninstall (Epic or GOG): was anything kept in the game's folder? When our own note is all that is in it, both go.
--- (`rmdir` only removes an empty folder, so a file that appears meanwhile is safe.) { kept }
function M.tidy(folder)
	folder = win(folder):gsub("\\+$", "")
	local sh = shared()
	local note = folder .. "\\" .. MARKER
	local ok_fs, fs = pcall(require, "fs")
	if bad_path(folder) or paths.is_system_dir(folder) or not ok_fs then
		return { kept = true }
	end
	local text = sh.read(note)
	local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
	local lists = folder .. "\\.egstore" -- Epic's lists of files of a game that was with its launcher once (epic_move.lua): of no use now
	if text and fs.exists(lists) then
		pcall(require("proc").run_wait, '"' .. comspec .. '" /d /c "del /q "' .. lists .. '\\*.manifest" "' .. lists .. '\\*.mancpn" & rmdir "' .. lists .. '\\bps" "' .. lists .. '\\Pending" & rmdir "' .. lists .. '""', 10000)
	end
	local ok, list = pcall(fs.list, folder)
	if text and ok and type(list) == "table" and #list == 1 then
		pcall(require("proc").run_wait, '"' .. comspec .. '" /c "del /q "' .. note .. '" & rmdir "' .. folder .. '""', 10000)
		if fs.exists(folder) and not sh.read(note) then
			sh.write(note, text)
		end
	end
	return { kept = fs.exists(folder) == true }
end

--- Run diagnostics: an emptied folder goes, one with a saved game stays. { empty, saves } = is it still there
function M.probe_tidy()
	local sh, out = shared(), {}
	for _, k in ipairs({ "empty", "saves" }) do
		local dir = win(paths.data("downloads/probe tidy " .. k))
		mkdir(dir)
		sh.write(dir .. "\\" .. MARKER, "test")
		mkdir(dir .. "\\.egstore")
		sh.write(dir .. "\\.egstore\\AB.manifest", "test")
		if k == "saves" then
			sh.write(dir .. "\\save.dat", "test")
		end
		out[k] = M.tidy(dir).kept
	end
	local dir = win(paths.data("downloads/probe tidy saves"))
	out.save = sh.read(dir .. "\\save.dat") == "test"
	os.remove(dir .. "\\save.dat")
	M.tidy(dir)
	return out
end

return M
