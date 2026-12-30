--[[
	Moves an installed Epic game between this plugin and Epic's own launcher, without downloading it again. Always exactly one of the two looks
	after a game: two would each update it behind the other's back.

	  to "epic"  The launcher is told the way its predecessor kept its records: `.egstore` in the game's folder (Epic's list of files) and one
	             .item file under ProgramData. The launcher before it reads those; the new one (0.139) takes them over at its next start
	             ("later launch" in its log). legendary has a command for the same (`egl-sync`), but it moves every game at once and fails when
	             that folder is not there, which is so with the new launcher.
	  to "here"  legendary's `import` reads `.egstore` and the files (nothing is downloaded), in a config folder of its own; its record is then
	             added to ours, and the launcher's record is taken out (epic_launcher.lua keeps a copy).

	The launcher keeps its records in memory and writes them back, so it must be closed for either.
]]

local json   = require("json")
local logger = require("logger")
local paths  = require("paths")

local M = {}

local job -- { app, to, folder, step = "close" | "ask" | "done", at, error? }

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"):gsub("\\+$", ""))
end

local function sh()
	return require("itch").shared
end

--- A whole file or none: half a list would be every Epic game gone.
local function put(p, s)
	if not sh().write(p .. ".new", s) or sh().read(p .. ".new") ~= s then
		os.remove(p .. ".new")
		return false
	end
	os.remove(p)
	return os.rename(p .. ".new", p) and true or sh().write(p, s)
end

local function base_name(app, r) -- as legendary names its lists of files
	return (app .. "_" .. tostring(r.platform) .. "_" .. tostring(r.version)):gsub('[<>:"/\\|%?%*]', "") .. ".manifest"
end

--- The game and its installed DLC in this folder, the game first: { { app, rec } } | nil
local function family(all, app)
	local r = all[app]
	if type(r) ~= "table" or r.is_dlc then
		return nil
	end
	local out = { { app = app, rec = r } }
	for a, d in pairs(all) do
		if type(d) == "table" and d.is_dlc and win(d.install_path) == win(r.install_path) then
			out[#out + 1] = { app = a, rec = d }
		end
	end
	return out
end

local function guid()
	return (("x"):rep(32):gsub("x", function() return ("%X"):format(math.random(0, 15)) end))
end

--- Pure. What the launcher is told about one game or DLC. `main`: its game's { app, ns, item } when it is a DLC.
function M.item(app, r, meta, id, main)
	local s, dir = json.encode, win(r.install_path)
	local urls = {}
	for _, u in ipairs(type(r.base_urls) == "table" and r.base_urls or {}) do
		urls[#urls + 1] = s(tostring(u))
	end
	local tags = {}
	for _, t in ipairs(type(r.install_tags) == "table" and r.install_tags or {}) do
		tags[#tags + 1] = s(tostring(t))
	end
	local name = type(meta.customAttributes) == "table" and type(meta.customAttributes.FolderName) == "table" and meta.customAttributes.FolderName.value or ""
	local function yes(v)
		return v and "true" or "false"
	end
	local l = { -- by hand: an empty list must stay a list
		'"FormatVersion": 0', '"AppName": ' .. s(app), '"AppVersionString": ' .. s(tostring(r.version)), '"DisplayName": ' .. s(tostring(r.title or app)),
		'"CatalogNamespace": ' .. s(tostring(meta.namespace)), '"CatalogItemId": ' .. s(tostring(meta.id)), '"InstallationGuid": ' .. s(id),
		'"InstallLocation": ' .. s(dir), '"InstallSize": ' .. string.format("%.0f", tonumber(r.install_size) or 0), '"InstallTags": [' .. table.concat(tags, ", ") .. "]",
		'"ManifestLocation": ' .. s(dir .. "\\.egstore"), '"StagingLocation": ' .. s(dir .. "\\.egstore\\bps"), '"MandatoryAppFolderName": ' .. s(tostring(name)),
		'"LaunchExecutable": ' .. s(tostring(r.executable or "")), '"LaunchCommand": ' .. s(tostring(r.launch_parameters or "")),
		'"BaseURLs": [' .. table.concat(urls, ", ") .. "]", '"BuildLabel": "Live"', '"AppCategories": ["public", "games", "applications"]',
		'"ChunkDbs": []', '"CompatibleApps": []', '"InstallComponents": []', '"ProcessNames": []', '"HostInstallationGuid": ""', '"InstallSessionId": ""',
		'"MainWindowProcessName": ""', '"TechnicalType": ""', '"VaultThumbnailUrl": ""', '"VaultTitleText": ""', '"FullAppName": ""',
		'"MainGameAppName": ' .. s(main and main.app or app), '"MainGameCatalogNamespace": ' .. s(main and main.ns or ""), '"MainGameCatalogItemId": ' .. s(main and main.item or ""),
		'"OwnershipToken": "' .. yes(r.requires_ot) .. '"', '"bCanRunOffline": ' .. yes(r.can_run_offline ~= false), '"bNeedsValidation": ' .. yes(r.needs_verification),
		'"bIsIncompleteInstall": false', '"bIsApplication": ' .. yes(not main), '"bIsExecutable": ' .. yes(not main), '"bIsManaged": false', '"bRequiresAuth": true',
	}
	return "{\n\t" .. table.concat(l, ",\n\t") .. "\n}\n"
end

--- The number the launcher already knows this game by, from an earlier move or install, so that `.egstore` holds one list only.
local function known_guid(dir, app)
	local ok, list = pcall(function() return require("fs").list(dir .. "\\.egstore") end)
	for _, e in ipairs(ok and type(list) == "table" and list or {}) do
		local name = tostring(e.path or e.name or ""):match("([^/\\]+)%.mancpn$")
		local okj, m = pcall(json.decode, name and sh().read(dir .. "\\.egstore\\" .. name .. ".mancpn") or "null")
		if okj and type(m) == "table" and m.AppName == app and name:match("^%x+$") then
			return name
		end
	end
end

--- Our game to the launcher. true | nil, why
local function give(app)
	local epic, el = require("epic"), require("epic_launcher")
	local list = family(epic.installed(), app)
	if not list then
		return nil, "this plugin did not install that game"
	end
	local dir, cfg, items, main = win(list[1].rec.install_path), epic.config_dir(), {}, nil
	local was = sh().read(cfg .. "\\installed.json")
	-- all of it is looked up before anything is written
	for _, x in ipairs(list) do
		local okj, m = pcall(json.decode, sh().read(cfg .. "\\metadata\\" .. x.app .. ".json") or "null")
		local meta = okj and type(m) == "table" and type(m.metadata) == "table" and m.metadata or nil
		local files = sh().read(cfg .. "\\manifests\\" .. base_name(x.app, x.rec))
		if not meta or not meta.id or not meta.namespace or not files then
			return nil, "its list of files is missing. Use Check Files once, then try again"
		end
		local id = known_guid(dir, x.app) or guid()
		items[#items + 1] = { guid = id, app = x.app, files = files, text = M.item(x.app, x.rec, meta, id, main), card = json.encode({ FormatVersion = 0, AppName = x.app, CatalogItemId = meta.id, CatalogNamespace = meta.namespace }) }
		main = main or { app = app, ns = meta.namespace, item = meta.id }
	end
	pcall(function() require("fs").create_directories(dir .. "\\.egstore") end)
	for _, i in ipairs(items) do
		if not sh().write(dir .. "\\.egstore\\" .. i.guid .. ".manifest", i.files) or not sh().write(dir .. "\\.egstore\\" .. i.guid .. ".mancpn", i.card) then
			return nil, "its folder cannot be written to"
		end
	end
	local ok, why = el.give(items)
	if not ok then
		return nil, why
	end
	for n = #list, 1, -1 do -- the DLC first: legendary takes them along with their game otherwise
		epic.run("-y uninstall " .. list[n].app .. " --keep-files --skip-uninstaller", 30000)
	end
	local now, left = epic.installed(), false
	for _, x in ipairs(list) do
		left = left or now[x.app] ~= nil
	end
	if left then -- both would look after it, or after one of its DLC: all of it back to how it was
		if was then
			put(cfg .. "\\installed.json", was)
		end
		el.forget(app)
		return nil, "it could not be taken out of the list here"
	end
	return true
end

--- After legendary's answer: its records become ours, the launcher's goes. true | nil, why
local function adopt(app, folder)
	local epic, el = require("epic"), require("epic_launcher")
	local conf = epic.ask_dir("take")
	local raw = sh().read(conf .. "\\installed.json")
	local okj, all = pcall(json.decode, raw or "null")
	local list = okj and type(all) == "table" and family(all, app)
	if not list or win(list[1].rec.install_path):lower() ~= win(folder):lower() then
		logger:warn("[epic] taking a game over: " .. epic.clean(epic.answer("take", "import") or "no answer"):sub(1, 300))
		return nil, "Epic's tool did not recognise it"
	end
	if sh().read(epic.config_dir() .. "\\installed.json") ~= job.before then
		return nil, "another Epic game was changed meanwhile. Try again"
	end
	pcall(function() require("fs").create_directories(epic.config_dir() .. "\\manifests") end)
	pcall(function() require("fs").create_directories(epic.config_dir() .. "\\metadata") end)
	for _, x in ipairs(list) do
		for _, f in ipairs({ "\\manifests\\" .. base_name(x.app, x.rec), "\\metadata\\" .. x.app .. ".json" }) do
			local body = sh().read(conf .. f)
			if not body or not sh().write(epic.config_dir() .. f, body) then
				return nil, "its list of files could not be kept"
			end
		end
	end
	if el.running() then -- opened meanwhile: it would write its own list over what is changed here
		return nil, "open"
	end
	-- ours first: should the PC go off right here, the game has two keepers for a while, not none
	local ours = epic.config_dir() .. "\\installed.json"
	if not put(ours, raw) then
		return nil, "the list here could not be written"
	end
	local gone, why = el.forget(app)
	if not gone then
		put(ours, job.before or "{}")
		return nil, why
	end
	return true
end

local function finish(ok, why)
	job.step, job.error = "done", not ok and (why or "it did not work") or nil
	logger:info("[epic] move to " .. job.to .. ": " .. (ok and "ok" or tostring(why)))
end

local function begin()
	if job.to == "epic" then
		return finish(give(job.app))
	end
	job.before = sh().read(require("epic").config_dir() .. "\\installed.json")
	local ok, why = require("epic").ask("take", { { "import", "-y import --with-dlcs " .. job.app .. ' "' .. job.folder .. '"' } }, job.before or "{}")
	if not ok then
		return finish(nil, why)
	end
	job.step, job.at = "ask", os.time()
end

--- { launcher = is Epic's launcher on this PC, open = is it running }
function M.state()
	local el = require("epic_launcher")
	local here = el.present()
	return { ok = true, launcher = here, open = here and el.running() }
end

--- to: "epic" | "here". `close`: Epic's launcher is asked to close first. { ok, error? }; then M.step until `done`.
function M.start(app, to, close)
	app = tostring(app or "")
	local el, epic = require("epic_launcher"), require("epic")
	if job and job.step ~= "done" and os.time() - job.at < 150 then
		return { ok = false, error = "busy" }
	end
	if not app:match("^[%w%-_%.]+$") or to ~= "epic" and to ~= "here" then
		return { ok = false, error = "unknown" }
	end
	if require("downloads").busy("epic") then
		return { ok = false, error = "another Epic game is being installed. Pause it, or wait until it is done" }
	end
	for _, j in pairs(sh().jobs().data or {}) do
		if type(j) == "table" and j.store == "epic" and j.game == app and j.phase then
			return { ok = false, error = "busy" }
		end
	end
	local folder
	if to == "epic" then
		folder = epic.folder_of(app)
		if not el.present() then
			return { ok = false, error = "Epic's launcher is not on this PC" }
		end
	else
		for _, g in ipairs(el.installs()) do
			folder = g.app == app and win(g.folder) or folder
		end
		if not epic.module().present then
			return { ok = false, error = "notDownloaded" }
		end
	end
	if not folder or folder:find('[%%"]') or require("paths").is_system_dir(folder) then
		return { ok = false, error = "it is not installed there" }
	end
	if el.running() then
		if not close then
			return { ok = false, error = "open" }
		end
		el.close()
	end
	job = { app = app, to = to, folder = folder, step = "close", at = os.time() }
	return { ok = true }
end

--- { step, done?, error? } of the move that is under way
function M.step()
	if not job then
		return { done = true, error = "nothing was started" }
	end
	if job.step == "close" then
		if not require("epic_launcher").running() then
			begin()
		elseif os.time() - job.at > 20 then -- (its setting "minimize to the tray" can keep it)
			finish(nil, "stillOpen")
		elseif os.time() - (job.asked or job.at) >= 7 then -- one that is still starting does not hear it
			job.asked = os.time()
			require("epic_launcher").close()
		end
	elseif job.step == "ask" then
		local _, done = require("epic").answer("take", "import")
		if done then
			finish(adopt(job.app, job.folder))
		elseif os.time() - job.at > 110 then
			finish(nil, "offline")
		end
	end
	return { step = job.step, done = job.step == "done", error = job.error }
end

--- For Run diagnostics, on a made-up game in a folder of its own: what the launcher would be told, and is a record taken out alone?
function M.probe(loose)
	local bad = {}
	local r = { install_path = "Q:\\gpe\\Game", version = "1.0", title = 'A "B"', executable = "a.exe", install_size = 3000000000, install_tags = {}, base_urls = {}, can_run_offline = true }
	local ok, t = pcall(json.decode, M.item("app1", r, { id = "i1", namespace = "n1" }, "ABC"))
	if not ok or t.InstallSize ~= 3000000000 or t.DisplayName ~= 'A "B"' or t.InstallLocation ~= "Q:\\gpe\\Game" or t.MainGameAppName ~= "app1" then
		bad[#bad + 1] = "the launcher would be told something wrong"
	end
	if not M.item("app1", r, { id = "i1", namespace = "n1" }, "ABC"):find('"BaseURLs": []', 1, true) then
		bad[#bad + 1] = "an empty list is written as something else"
	end
	local _, d = pcall(json.decode, M.item("dlc1", r, { id = "i2", namespace = "n1" }, "ABD", { app = "app1", ns = "n1", item = "i1" }))
	if type(d) ~= "table" or d.MainGameAppName ~= "app1" or d.bIsExecutable ~= false then
		bad[#bad + 1] = "a DLC is told as a game"
	end
	for _, b in ipairs(require("epic_launcher").probe_forget(loose)) do
		bad[#bad + 1] = b
	end
	return { bad = bad, state = M.state() }
end

return M
