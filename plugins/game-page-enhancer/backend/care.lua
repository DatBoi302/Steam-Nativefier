--[[
	Looks after games this plugin installed: is there a newer version, is every file as the store delivered it, DLC later or no longer.
	Only for copies whose install we did ourselves: Epic's are in our installed.json, itch.io's and GOG's are noted here when their download
	ends (installs.json). A game added as Standalone, or found by its registry entry, is never offered anything. Nothing here runs by itself.
	The work is a job of downloads.lua (one thing at a time, pause, resume); gpe_fetch.exe does it (itch.lua: Maintain, Swap).
]]

local json = require("json")
local logger = require("logger")
local paths = require("paths")
local Store = require("store")

local M = {}

local installs = Store.new(paths.data("installs.json")) -- { [appid] = { store, game, title, folder, upload, md5, size, name, version, demo, at } }
local seen = Store.new(paths.data("game_updates.json")) -- { at, list }
local FRESH = 6 * 3600

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"):gsub("\\+$", ""))
end

local function there(folder)
	local ok, yes = pcall(function() return require("fs").is_directory(folder) end)
	return ok and yes == true
end

--- An itch.io or GOG install of ours that is still there. An uninstalled GOG game leaves its folder behind when there are saves in it.
local function present(r)
	if not r.folder or not there(r.folder) then
		return false
	end
	return r.store ~= "gog" or require("itch").shared.read(r.folder .. "\\goggame-" .. tostring(r.game) .. ".info") ~= nil
end

--- GOG games put there file by file (gogfiles.lua): Windows has no entry for them, so stores.lua adds these to the ones it finds there.
function M.gog_files()
	installs:get("") -- (reads the file)
	local out = {}
	for appid, r in pairs(installs.data or {}) do
		if type(r) == "table" and r.store == "gog" and r.files and present(r) then
			out[#out + 1] = { id = tostring(r.game), title = r.title, folder = r.folder, list = M.list_file(appid) }
		end
	end
	return out
end

--- The GOG games installed from here -> { [id] = folder }. GOG's installer tells Galaxy of every game and Galaxy takes it up as its own: these stay ours,
--- and start without it (comet.lua tells the launcher), with Steam's overlay and our cloud saves.
function M.gog_ours()
	local out = {}
	for _, r in pairs(installs.data or {}) do
		if type(r) == "table" and r.store == "gog" and present(r) then
			out[tostring(r.game)] = win(r.folder)
		end
	end
	return out
end

--- What came with an itch.io install, one line per file (written by the helper).
function M.list_file(appid)
	return win(paths.data("downloads")) .. "\\itch-" .. appid .. ".list"
end

--- The itch.io install in this folder -> appid, title | nil
function M.at(folder)
	installs:get("") -- (reads the file)
	for appid, r in pairs(installs.data or {}) do
		if type(r) == "table" and r.store == "itch" and win(r.folder):lower() == win(folder):lower() then
			return appid, r.title
		end
	end
end

--- Where a changed file goes before it is replaced.
function M.replaced_dir()
	local ok, r = pcall(function() return require("savecopies").root().root end)
	if ok and type(r) == "string" and r ~= "" then
		return win(r) .. "\\Replaced files"
	end
	return win(os.getenv("USERPROFILE")) .. "\\Saved Games\\Steam Nativefier\\Replaced files"
end

--- downloads.lua: a download of ours ended well.
function M.installed(appid, job, folder, way)
	-- what was offered for it is there now
	if not job.work or job.work == "update" then
		local left = {}
		for _, u in ipairs(seen:get("list", {})) do
			if u.store ~= job.store or u.game ~= job.game then
				left[#left + 1] = u
			end
		end
		seen:set("list", left)
	end
	if job.store == "epic" or not folder or type(job.got) ~= "table" then
		return
	end
	local g, build = job.got, tostring(way or ""):match("^files (%d+)$")
	installs:set(tostring(appid), { store = job.store, game = job.game, title = job.title, folder = win(folder), upload = g.id, md5 = g.md5, size = g.size, name = g.name, version = g.version, files = build and true or nil, build = build, demo = g.demo, at = os.time() })
	if job.store == "gog" then
		require("comet").point() -- the launcher starts it itself, not through GOG Galaxy
	end
end

--- The newer upload of an itch.io install, or nil. The same upload with other contents; or, when the author took that one away, the only one left.
function M.newer(rec, uploads)
	local full = {}
	for _, u in ipairs(uploads) do
		if u.id == rec.upload then
			if rec.md5 and rec.md5 ~= "" and u.md5 and u.md5 ~= "" then
				return u.md5 ~= rec.md5 and u or nil
			end
			return (u.size or 0) > 0 and u.size ~= rec.size and u or nil
		end
		if not u.demo then
			full[#full + 1] = u
		end
	end
	return not rec.demo and #full == 1 and full[1] or nil
end

--- { ok, at, list = { { store, game, appid?, title, folder, have, offer, size?, dlc? } }, missed? = stores that gave no answer }
--- Kept for some hours; `force` asks now.
--- Asked in small steps, one store question per call at most: call again while `busy`.
local scan
function M.updates(force, peek)
	local at = tonumber(seen:get("at"))
	local function answer(busy)
		local left, epic = {}, nil -- one uninstalled since then is not offered any more
		for _, u in ipairs(seen:get("list", {})) do
			local r = u.appid and installs:get(u.appid)
			if u.store == "epic" then
				epic = epic or require("epic").installed()
			end
			if u.store == "epic" and epic[u.game] or u.store == "xbox" and require("xbox").by_id(u.game) or type(r) == "table" and present(r) then
				left[#left + 1] = u
			end
		end
		local mine = {} -- the shortcuts whose GOG or itch.io files we installed
		for appid, r in pairs(installs.data or {}) do
			if type(r) == "table" and present(r) then
				mine[#mine + 1] = appid
			end
		end
		return { ok = true, mine = mine, at = tonumber(seen:get("at")), list = left, missed = seen:get("missed") or nil, busy = busy or nil }
	end
	if peek then
		return answer()
	end
	if scan and os.time() - (scan.last or scan.at) > 300 then -- left lying, not merely long
		scan = nil
	end
	if scan then
		scan.last = os.time()
	end
	if not scan then
		if not force and at and os.time() - at < (seen:get("missed") and 1800 or FRESH) and os.time() >= at then
			return answer()
		end
		scan = { at = os.time(), list = {}, missed = {}, lost = {}, ids = {}, epic = "start", xbox = "start" }
		for appid, r in pairs(installs.data or {}) do
			if type(r) == "table" and r.folder and present(r) then
				scan.ids[#scan.ids + 1] = appid
			end
		end
		table.sort(scan.ids)
	end
	local list, missed = scan.list, scan.missed
	if scan.epic == "start" then
		local ok, why = require("epic").updates_start()
		if ok then
			scan.epic = "wait"
		elseif why ~= "busy" then
			scan.epic = nil
			missed[#missed + 1] = why and { store = "epic", why = why } or nil
		end
		return answer(true)
	end
	if scan.xbox == "start" then
		scan.xbox, scan.ours = nil, {}
		for a, rec in pairs(require("importer").all()) do
			if type(rec) == "table" and rec.store == "xbox" and rec.made then
				scan.ours[tostring(rec.id)] = a
			end
		end
		local ok, why = require("xbox").updates_start(scan.ours)
		if ok then
			scan.xbox = "wait"
			return answer(true)
		end
		missed[#missed + 1] = why and { store = "xbox", why = why } or nil
	end
	if scan.xbox == "wait" then
		local new, why = require("xbox").updates()
		if new or why ~= "busy" then
			scan.xbox = nil
			for id in pairs(new or {}) do
				local g = require("xbox").by_id(id)
				list[#list + 1] = { store = "xbox", game = id, appid = scan.ours[id], title = g.title, folder = g.folder, have = g.version }
			end
			missed[#missed + 1] = why and { store = "xbox", why = why } or nil
		end
	end
	local appid = table.remove(scan.ids)
	local r = appid and installs:get(appid)
	if type(r) == "table" and not scan.lost[r.store] then
		local itch = require("itch")
		local a = r.store == "gog" and itch.gog_installers(r.game) or itch.uploads(r.game)
		if not a.ok then
			if a.reason ~= "notOwned" then
				scan.lost[r.store] = true
				missed[#missed + 1] = { store = r.store, why = a.reason }
			end
		elseif not itch.shared.read(M.list_file(appid)) then
			r = nil -- it is not known what came with it: it cannot be updated from here
		elseif r.store == "gog" then
			for _, u in ipairs(a.uploads) do
				if u.id == r.upload and u.version and r.version and u.version ~= r.version then
					list[#list + 1] = { store = "gog", game = r.game, appid = appid, title = r.title, folder = r.folder, have = r.version, offer = u.version, size = u.size }
				end
			end
		else
			local u = M.newer(r, a.uploads)
			if u then
				list[#list + 1] = { store = "itch", game = r.game, appid = appid, title = r.title, folder = r.folder, have = r.name, offer = u.name, size = u.size, upload = u.id }
			end
		end
	end
	if scan.epic == "wait" then
		local ours, why = require("epic").updates()
		if ours or why ~= "busy" then
			scan.epic = nil
			for _, u in ipairs(ours or {}) do
				list[#list + 1] = u
			end
			missed[#missed + 1] = why and { store = "epic", why = why } or nil
		end
	end
	if scan.epic or scan.xbox or #scan.ids > 0 then
		return answer(true)
	end
	-- what a store did not answer for is what was known before
	for _, u in ipairs(seen:get("list", {})) do
		for _, m in ipairs(missed) do
			if m.store == u.store then
				list[#list + 1] = u
			end
		end
	end
	seen:set("at", os.time())
	seen:set("list", list)
	seen:set("missed", #missed > 0 and missed or nil)
	scan = nil
	return answer()
end

--- Starts work on an installed game. what: "update" | "verify" | "repair" | "add" | "remove" (the last two with `dlc`; not itch.io). { ok, error? }
function M.start(appid, store, game, what, dlc)
	appid, game, what, dlc = tostring(appid or ""), tostring(game or ""), tostring(what or ""), tostring(dlc or "")
	if not appid:match("^%d+$") or not ({ update = 1, verify = 1, repair = 1, add = 1, remove = 1 })[what] then
		return { ok = false, error = "unknown" }
	end
	local have = require("itch").shared.jobs():get(appid)
	if type(have) == "table" and have.phase then
		return { ok = false, error = "busy" }
	end
	if store == "xbox" then
		local g = require("xbox").by_id(game)
		if not g or what ~= "update" and what ~= "add" and what ~= "remove" then
			return { ok = false, error = "it is not installed" }
		end
		if what ~= "update" then
			return require("xbox").work(appid, g, what, dlc)
		end
		return require("xbox").start(appid, g.id, g.title, g.family, 0, "update")
	end
	if store == "epic" then
		local epic = require("epic")
		local r = epic.installed()[game]
		local folder = epic.folder_of(game)
		if type(r) ~= "table" or r.is_dlc or not folder or not there(folder) or paths.is_system_dir(folder) then
			return { ok = false, error = "this plugin did not install that game" }
		end
		local d = epic.installed()[dlc]
		if (what == "add" or what == "remove") and (not dlc:match("^[%w%-_%.]+$") or dlc == game) or what == "add" and d or what == "remove" and not (type(d) == "table" and d.is_dlc and win(d.install_path) == folder) then
			return { ok = false, error = "unknown DLC" }
		end
		return require("downloads").add(appid, { store = "epic", game = game, title = tostring(r.title or game), root = folder:match("^(.*)\\[^\\]+$"), folder = folder, work = what, dlc = dlc })
	end
	local r = installs:get(appid)
	if store ~= "itch" and store ~= "gog" or type(r) ~= "table" or what ~= "update" and r.store ~= "gog" or r.store ~= store or r.game ~= game or not present(r) or paths.is_system_dir(r.folder) then
		return { ok = false, error = "this plugin did not install that game" }
	end
	local root = r.folder:match("^(.*)\\[^\\]+$")
	local one = what == "add" or what == "remove"
	if one and (not dlc:match("^%d+$") or dlc == game) then
		return { ok = false, error = "unknown DLC" }
	end
	if store == "gog" and (r.files or what ~= "update") then
		return require("downloads").add(appid, { store = "gog", game = game, title = r.title, root = root, folder = r.folder, upload = r.upload, build = r.build, have = r.version, work = what, dlc = one and dlc or nil })
	end
	if store == "gog" then
		if not require("itch").shared.read(M.list_file(appid)) then
			return { ok = false, error = "it was installed before updates were possible" }
		end
		return require("downloads").add(appid, { store = "gog", game = game, title = r.title, root = root, upload = r.upload, refresh = r.folder, folder = r.folder })
	end
	local a = require("itch").uploads(game)
	if not a.ok then
		return { ok = false, error = a.reason }
	end
	local u = M.newer(r, a.uploads)
	if not u then
		return { ok = false, error = "there is no newer version" }
	end
	return require("downloads").add(appid, { store = "itch", game = game, title = r.title, root = root, upload = u.id, update = r.folder })
end

local function letters(rel) -- a program's name without its version: "Game-1.2.exe" and "Game-1.3.exe" are the same one
	return ((rel:match("([^\\]+)$") or rel):lower():gsub("%.exe$", ""):gsub("[%d%s%._%-]+", ""))
end

--- After an update: the program a shortcut has to start from now on, or nil when the one it starts is still there (or is none of the game's
--- own programs, which is the user's choice). `programs` = the helper's list of what lies in the folder.
function M.program(exe, folder, programs, title)
	exe, folder = win((tostring(exe or ""):gsub('^"(.*)"$', "%1"))), win(folder)
	if folder == "" or exe:sub(1, #folder + 1):lower() ~= folder:lower() .. "\\" or not exe:lower():match("%.exe$") then
		return nil
	end
	local rel, twin, twins = exe:sub(#folder + 2), nil, 0
	for r in tostring(programs or ""):gmatch("([^|*]+)%*%d+") do
		if r:lower() == rel:lower() then
			return nil
		end
		if letters(r) == letters(rel) and letters(rel) ~= "" then
			twin, twins = r, twins + 1
		end
	end
	if require("itch").shared.read(exe) then
		return nil
	end
	return twins == 1 and folder .. "\\" .. twin or require("importer").pick_program(programs, folder, title)
end

--- What the Game files window shows without asking a store: { ok, title, folder, version, size, updatable, dlc = { { app, title, size } } }
function M.details(appid, store, game)
	appid, game = tostring(appid or ""), tostring(game or "")
	if store == "epic" then
		local epic = require("epic")
		local all, folder = epic.installed(), epic.folder_of(game)
		local r = all[game]
		if type(r) ~= "table" or r.is_dlc or not folder or not there(folder) then
			return { ok = false }
		end
		local dlc = {}
		for app, d in pairs(all) do
			if type(d) == "table" and d.is_dlc and win(d.install_path) == folder then
				dlc[#dlc + 1] = { app = app, title = tostring(d.title or app), size = tonumber(d.install_size) }
			end
		end
		return { ok = true, title = r.title, folder = folder, version = r.version, size = tonumber(r.install_size), updatable = true, dlc = #dlc > 0 and dlc or nil }
	end
	if store == "xbox" then
		local g = require("xbox").by_id(game)
		return g and { ok = true, title = g.title, folder = g.folder, version = g.version, updatable = true } or { ok = false }
	end
	local r = installs:get(appid)
	if type(r) ~= "table" or r.store ~= store or r.game ~= game or not present(r) then
		return { ok = false }
	end
	return { ok = true, title = r.title, folder = r.folder, name = r.name, version = r.version, size = r.size, files = r.files, updatable = require("itch").shared.read(M.list_file(appid)) ~= nil }
end

local owned = Store.new(paths.data("game_dlc.json")) -- { [Epic game] = { at, version, download, list = { { app, title, size, download } } } }
local asking = {} -- [Epic game] = { at, step, apps }: what runs in the background now
local DAY = 86400

local function lines(s)
	local list = {}
	for id, here, size, packed, pic, title in tostring(s):gmatch("(%d+)\t(%d)\t(%d+)\t(%d+)\t([^\t\n]*)\t([^\n]*)") do
		list[#list + 1] = { app = id, title = title ~= "" and title or "DLC " .. id, size = tonumber(size), download = tonumber(packed), have = here == "1", setup = here == "2" or nil, none = here == "3" or nil, pic = pic:match("^https://[%w%.%-]+/[^%s\"<>]+$") }
	end
	return list
end

--- The same for a GOG game this plugin installed (`appid`), with `have` = is it on this PC. The helper asks GOG and looks into the folder (a few
--- seconds; nothing is changed). Never kept: what is on the PC changes with every Add and Remove.
local gog_ask -- { appid, at }
function M.gog_dlc(appid)
	appid = tostring(appid or "")
	local r, sh = installs:get(appid), require("itch").shared
	if type(r) ~= "table" or r.store ~= "gog" or not present(r) then
		return { ok = false, reason = "unknown", list = {} }
	end
	local file = sh.file_of(appid, "dlc")
	if gog_ask and gog_ask.appid == appid then
		local said = sh.read(file)
		if said then
			os.remove(file)
			gog_ask = nil
			return { ok = true, at = os.time(), list = lines(said) }
		end
		local s = sh.read(file .. ".status") or ""
		if s:match("state=error") or s:match("state=cancelled") or os.time() - gog_ask.at > 90 then
			logger:warn("[care] GOG's DLC list: " .. (s:match("\nerror=([^\n]*)") or "no answer"):sub(1, 160))
			gog_ask = nil
			return { ok = false, reason = "offline", list = {} }
		end
		return { ok = false, busy = true, list = {} }
	end
	local token = require("accounts").access_token("gog", 300)
	if not token then
		return { ok = false, reason = "signedOut", list = {} }
	end
	local exe = sh.helper()
	os.remove(file)
	os.remove(file .. ".status")
	pcall(function() require("fs").create_directories(paths.data("downloads")) end)
	local sealed = exe and require("accounts").seal(table.concat({
		"kind=gogdlc", "token=" .. token, "game=" .. r.game, "lang=" .. require("itch").gog_lang(r.upload), "build=" .. tostring(r.build or ""), "version=" .. tostring(r.version or ""),
		"install=" .. r.folder, "answer=" .. file, "status=" .. file .. ".status", "cancel=" .. file .. ".cancel",
	}, "\n"))
	if not sealed or not sh.write(file .. ".job", sealed) or not require("proc").spawn_hidden('"' .. win(exe) .. '" "' .. file .. '.job"') then
		os.remove(file .. ".job")
		return { ok = false, reason = "offline", list = {} }
	end
	gog_ask = { appid = appid, at = os.time() }
	return { ok = false, busy = true, list = {} }
end

--- The DLC the account owns for an Epic game: { ok, at, list = { { app, title, size?, download? } }, busy?, reason? }. Epic answers slowly, so it is
--- asked in the background: ask again while `busy`. Kept for a day; `force` asks now.
function M.dlc(game, force)
	game = tostring(game or "")
	local have = owned:get(game)
	have = type(have) == "table" and have or nil
	local function answer(more)
		local out = { ok = have ~= nil, at = have and have.at, list = have and have.list or {} }
		for k, v in pairs(more or {}) do
			out[k] = v
		end
		return out
	end
	if not game:match("^[%w%-_%.]+$") then
		return { ok = false, reason = "unknown", list = {} }
	end
	local epic, job = require("epic"), asking[game]
	if not job then
		if have and have.full and have.form == 2 and not force and os.time() - (tonumber(have.at) or 0) < DAY then
			return answer()
		end
		local ok, why = epic.infos_start({ game })
		if not ok then
			return answer(why == "busy" and { busy = true } or { reason = why }) -- another game's question is still running
		end
		asking[game] = { at = os.time(), step = 1, apps = { game } }
		return answer({ busy = true })
	end
	local r = epic.infos(job.apps)
	if job.step == 1 and r.done then
		local g = r.apps[game]
		if not g then
			asking[game] = nil
			return answer({ reason = "offline" })
		end
		local known, apps = {}, {}
		for _, d in ipairs(have and have.list or {}) do
			known[d.app] = d
		end
		have = { at = os.time(), version = g.version, download = g.download, list = epic.dressed(g.dlc or {}, game), form = 2 }
		for _, d in ipairs(have.list) do
			d.size, d.download = known[d.app] and known[d.app].size, known[d.app] and known[d.app].download
			apps[#apps + 1] = d.app
		end
		for _, d in ipairs(epic.dressed(g.none or {}, game)) do -- the game unlocks these by itself
			have.list[#have.list + 1] = d
		end
		have.full = #apps == 0
		owned:set(game, have)
		asking[game] = #apps > 0 and { at = os.time(), step = 1.5, apps = apps } or nil
	elseif job.step == 1.5 then
		local ok, why = epic.infos_start(job.apps)
		if ok then
			job.step = 2
		elseif why ~= "busy" then
			asking[game] = nil
		end
	elseif job.step == 2 then
		for _, d in ipairs(have and have.list or {}) do
			local i = r.apps[d.app]
			if i then
				d.size, d.download = i.disk, i.download
			end
		end
		if r.done then
			have.full = true
			asking[game] = nil
			owned:set(game, have)
		end
	end
	if asking[game] and os.time() - asking[game].at > 180 + 10 * #asking[game].apps then
		asking[game] = nil
		return answer({ reason = "offline" })
	end
	return answer({ busy = asking[game] ~= nil or nil })
end

--- For Run diagnostics, read only and on made-up data where it can be. `loose`: with the rules off, which has to be noticed.
function M.probe(loose)
	local bad = {}
	local function want(ok, what)
		if not ok then
			bad[#bad + 1] = what
		end
	end
	local newer = loose and function(_, l) return l[1] end or M.newer
	local rec = { upload = "1", md5 = "a", size = 5 }
	want(not newer(rec, { { id = "1", md5 = "a", size = 5 } }), "the same file counts as an update")
	want((newer(rec, { { id = "1", md5 = "b", size = 5 } }) or {}).id == "1", "a new file is not seen")
	want(not newer(rec, { { id = "2", md5 = "b" }, { id = "3", md5 = "c" } }), "guesses between two files")
	want(not newer(rec, { { id = "2", md5 = "b", demo = true } }), "a demo counts as an update")
	local program = loose and function() return nil end or M.program
	want(program('"Q:\\gpe none\\Harbor-1.2.exe"', "Q:/gpe none", "Harbor-1.3.exe*9|tools\\edit.exe*99", "Harbor") == "Q:\\gpe none\\Harbor-1.3.exe", "a renamed program is not found after an update")
	want(not M.program("Q:\\gpe none\\a.exe", "Q:\\gpe none", "a.exe*9|b.exe*9", "b"), "a program that is still there is replaced")
	want(not M.program("Q:\\other\\a.exe", "Q:\\gpe none", "b.exe*9", "b"), "a program of the user's own choice is replaced")
	local r = loose and { ok = true } or M.start("1", "epic", "gpe-not-installed", "repair")
	want(not r.ok, "work on a game this plugin did not install")
	r = loose and { ok = true } or M.start("1", "gog", "9", "repair")
	want(not r.ok, "repairs a GOG game this plugin did not install")
	r = loose and { ok = true } or M.start("1", "gog", "9", "add", "10")
	want(not r.ok, "adds DLC to a GOG game this plugin did not install")
	local l = lines(loose and "" or "ok\n10\t1\t2517\t99\thttps://images.gog.com/a.jpg\tBonus: Hats\n11\t2\t5\t5\t\t\n12\t3\t0\t0\t\tSong\n")
	want(#l == 3 and l[1].pic == "https://images.gog.com/a.jpg" and l[3].none and not l[2].pic and l[1].have and l[1].title == "Bonus: Hats" and l[1].size == 2517 and not l[2].have and l[2].setup and l[2].title == "DLC 11", "GOG's list of DLC is misread")
	local e = require("epic").dress({ { app = loose and "x" or "a1" }, { app = "i2" } }, { dlcItemList = { { id = "i1", releaseInfo = { { appId = "a1" } }, keyImages = { { type = "Thumbnail", url = "https://c.x/t.jpg" }, { type = "DieselGameBox", url = "https://c.x/w.jpg" } } }, { id = "i2" } } }, { { catalogItemId = "i1", grantDate = "2017-07-06T17:10:52.629Z" } })
	local pk, kn, base = require("epic").read_packs({ __required = { tags = { "core" } }, hd = { name = "(Pack) Fine Pictures (streamed)", tags = { "x", "y" } }, gone = { name = "Old", tags = { "z" } }, bad = { name = "B", tags = { "a b" } } }, { tag_disk_size = { { tag = "", size = 1 }, { tag = "core", size = 10 }, { tag = "x", size = 3 }, { tag = loose and "" or "y", size = 4 } } })
	want(#pk == 1 and pk[1].name == "Fine Pictures" and pk[1].size == 7 and base == 11 and table.concat(kn.always, "|") == "|core", "Epic's optional packs are misread")
	want(e[1].pic == "https://c.x/w.jpg" and os.date("%Y-%m-%d", e[1].added or 0) == "2017-07-06" and not e[2].pic, "a DLC of an Epic game has no picture or day")
	-- a check against the files of another language would call half the game damaged
	local lang = loose and function() return "en" end or require("itch").gog_lang
	want(lang("installer_windows_de") == "de" and lang("installer_windows_br") == "pt-BR" and lang("") == "en", "a GOG copy is checked against another language")
	-- a question to Epic that was cut off: its one-time code would stay on the disk
	local cut = 0
	for _, kind in ipairs({ "dlc", "updates" }) do
		cut = cut + (require("epic").ask_cut(kind) and 1 or 0)
	end
	local out = { bad = bad, cut = cut, installs = 0, gone = 0, nolist = 0, halves = 0 }
	for appid, e in pairs(installs.data or {}) do
		if type(e) == "table" and e.folder then
			out.installs = out.installs + 1
			if there(e.folder .. ".gpe-old") then
				out.halves = out.halves + 1 -- stopped while the versions changed places: Resume puts it right
			elseif not there(e.folder) then
				out.gone = out.gone + 1
			elseif e.store == "itch" and not require("itch").shared.read(M.list_file(appid)) then
				out.nolist = out.nolist + 1
			end
		end
	end
	return out
end

return M
