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

--- What came with an itch.io install, one line per file (written by the helper).
function M.list_file(appid)
	return win(paths.data("downloads")) .. "\\itch-" .. appid .. ".list"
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
function M.installed(appid, job, folder)
	if job.store == "epic" or not folder or type(job.got) ~= "table" then
		return
	end
	local g = job.got
	installs:set(tostring(appid), { store = job.store, game = job.game, title = job.title, folder = win(folder), upload = g.id, md5 = g.md5, size = g.size, name = g.name, version = g.version, demo = g.demo, at = os.time() })
	seen:delete("at")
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
function M.updates(force)
	local at = tonumber(seen:get("at"))
	if not force and at and os.time() - at < FRESH and os.time() >= at then
		return { ok = true, at = at, list = seen:get("list", {}) }
	end
	local list, missed = {}, {}
	local ours, why = require("epic").updates()
	if ours then
		for _, u in ipairs(ours) do
			list[#list + 1] = u
		end
	elseif why then
		missed[#missed + 1] = { store = "epic", why = why }
	end
	local lost = {}
	for appid, r in pairs(installs.data or {}) do
		if type(r) == "table" and r.folder and there(r.folder) and not lost[r.store] then
			local itch = require("itch")
			local a = r.store == "gog" and itch.gog_installers(r.game) or itch.uploads(r.game)
			if not a.ok then
				if a.reason ~= "notOwned" then
					lost[r.store] = true
					missed[#missed + 1] = { store = r.store, why = a.reason }
				end
			elseif r.store == "gog" then
				for _, u in ipairs(a.uploads) do
					if u.id == r.upload and u.version and r.version and u.version ~= r.version then
						list[#list + 1] = { store = "gog", game = r.game, appid = appid, title = r.title, folder = r.folder, have = r.version, offer = u.version, size = u.size }
					end
				end
			else
				local u = M.newer(r, a.uploads)
				if u and require("itch").shared.read(M.list_file(appid)) then
					list[#list + 1] = { store = "itch", game = r.game, appid = appid, title = r.title, folder = r.folder, have = r.name, offer = u.name, size = u.size, upload = u.id }
				end
			end
		end
	end
	if #missed == 0 then
		seen:set("at", os.time())
		seen:set("list", list)
	end
	return { ok = true, at = os.time(), list = list, missed = #missed > 0 and missed or nil }
end

--- Starts work on an installed game. what: "update" | "verify" | "repair" | "add" | "remove" (the last two with `dlc`, Epic only). { ok, error? }
function M.start(appid, store, game, what, dlc)
	appid, game, what, dlc = tostring(appid or ""), tostring(game or ""), tostring(what or ""), tostring(dlc or "")
	if not appid:match("^%d+$") or not ({ update = 1, verify = 1, repair = 1, add = 1, remove = 1 })[what] then
		return { ok = false, error = "unknown" }
	end
	local have = require("itch").shared.jobs():get(appid)
	if type(have) == "table" and have.phase then
		return { ok = false, error = "busy" }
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
		seen:delete("at")
		return require("downloads").add(appid, { store = "epic", game = game, title = tostring(r.title or game), root = folder:match("^(.*)\\[^\\]+$"), folder = folder, work = what, dlc = dlc })
	end
	local r = installs:get(appid)
	if store ~= "itch" or what ~= "update" or type(r) ~= "table" or r.store ~= "itch" or r.game ~= game or not there(r.folder) or paths.is_system_dir(r.folder) then
		return { ok = false, error = "this plugin did not install that game" }
	end
	local a = require("itch").uploads(game)
	if not a.ok then
		return { ok = false, error = a.reason }
	end
	local u = M.newer(r, a.uploads)
	if not u then
		return { ok = false, error = "there is no newer version" }
	end
	seen:delete("at")
	return require("downloads").add(appid, { store = "itch", game = game, title = r.title, root = r.folder:match("^(.*)\\[^\\]+$"), upload = u.id, update = r.folder })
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
	local out = { bad = bad, installs = 0, gone = 0, nolist = 0, halves = 0 }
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
