--[[
	Games from other stores that can be added to the Steam library (the importer), and which of them are already there.

	Read only: `scan` lists, nothing is added or changed here. Adding is done by the frontend through Steam's own shortcut calls; this
	module keeps the record of what the importer made (`imports.json`: shortcut appid -> store, id, made, when) so it can be undone and
	so owned-but-not-installed games keep their state between Steam sessions.

	Sources (each record is checked against files on disk; stores.lua reads them):
	  GOG   installed: GOG's registry entries with their folder on disk (DLC left out), plus GOG copies found by the folder scan (a
	        `goggame-<id>.info` file, no registry entry: copied or extracted without GOG's installer).
	  Folders: every sub-folder of the folders the user chose (Settings > Add games) that no shortcut starts: itch.io downloads (an `.itch`
	        marker when the itch app installed it), DRM-free copies, anything else. Its main exe is guessed (`main_exe`); the shortcut is named
	        after the folder.
	  Epic  installed: the launcher's manifests; owned: the launcher's own catalog file (catcache.bin), base games only (no DLC, no
	        add-ons, nothing without a Windows release).

	A store game is "already in Steam" when a shortcut starts it: its exe or start folder lies inside the game's install folder, or its
	command line is that store's launch link for the same game. Never by name: shortcut names are the user's.
]]

local json   = require("json")
local paths  = require("paths")
local Store  = require("store")
local logger = require("logger")
local stores = require("stores")
local vdf    = require("vdf")
local millennium = require("millennium")
local ok_fs, fs = pcall(require, "fs")
local text = require("text")

local M = {}

local db -- imports.json, opened on first use
local function imports()
	if not db then
		db = Store.new(paths.data("imports.json"))
	end
	return db
end

local function unq(s)
	return (tostring(s or ""):gsub('^%s*"', ""):gsub('"%s*$', ""))
end

local function norm(p)
	return (unq(p):gsub("\\", "/"):gsub("/+$", ""):lower())
end

local function inside(p, folder)
	return p ~= "" and folder ~= "" and (p == folder or p:sub(1, #folder + 1) == folder .. "/")
end

local function field(t, name)
	return t[name] or t[name:lower()]
end

--- The user's shortcuts as { appid, name, exe, dir, cmd } (paths normalised).
local function shortcuts(steamid3)
	local f = io.open(millennium.steam_path() .. "/userdata/" .. tostring(steamid3) .. "/config/shortcuts.vdf", "rb")
	if not f then
		return nil
	end
	local bytes = f:read("*a")
	f:close()
	local entries = vdf.parse_shortcuts(bytes)
	if not entries then
		return nil
	end
	local out = {}
	for _, e in ipairs(entries) do
		local exe, dir, opts = tostring(field(e, "Exe") or ""), tostring(field(e, "StartDir") or ""), tostring(field(e, "LaunchOptions") or "")
		local d = norm(dir)
		out[#out + 1] = {
			appid = e.appid, name = tostring(field(e, "AppName") or ""), exe = norm(exe),
			dir = (d ~= "" and not paths.is_system_dir(d)) and d or "", how = stores.from_command(unq(exe) .. " " .. opts),
			exe_as = unq(exe), opts = opts,
		}
	end
	return out
end

M.shortcuts = shortcuts

local epic_cat -- base games of the Epic catalog, read once per Steam session
local function epic_owned()
	if epic_cat ~= nil then
		return epic_cat or nil
	end
	epic_cat = false
	local items = require("epic_launcher").owned_items()
	if not items then
		return nil
	end
	local out = {}
	for _, it in ipairs(items) do
		local main = type(it) == "table" and type(it.mainGameItem) == "table" and it.mainGameItem.id or ""
		local game = false
		for _, c in ipairs(type(it) == "table" and type(it.categories) == "table" and it.categories or {}) do
			if type(c) == "table" and c.path == "games" then
				game = true
			end
		end
		if game and (main == nil or main == "") then
			local app
			for _, r in ipairs(type(it.releaseInfo) == "table" and it.releaseInfo or {}) do
				if type(r) == "table" and type(r.appId) == "string" and type(r.platform) == "table" then
					for _, p in ipairs(r.platform) do
						if p == "Windows" then
							app = app or r.appId
						end
					end
				end
			end
			if app then
				local cover
				for _, k in ipairs(type(it.keyImages) == "table" and it.keyImages or {}) do
					if type(k) == "table" and k.type == "DieselGameBoxTall" then
						cover = k.url
					end
				end
				out[#out + 1] = { app = app, ns = it.namespace, item = it.id, title = it.title, cover = cover }
			end
		end
	end
	epic_cat = out
	return out
end

--- The Epic app names (lower case) whose title the launcher's catalog file already has.
function M.launcher_titles()
	local out = {}
	for _, o in ipairs(epic_owned() or {}) do
		out[o.app:lower()] = true
	end
	return out
end

local function file_exists(p)
	return p ~= nil and text.file_here(p) == true
end

--- The primary play task of a GOG game (`goggame-<id>.info`): { exe, args, dir } with absolute paths, or nil.
local function gog_task(info_path, folder)
	local f = io.open(info_path, "rb")
	if not f then
		return nil
	end
	local raw = f:read("*a")
	f:close()
	local ok, info = pcall(json.decode, raw)
	if not ok or type(info) ~= "table" or type(info.playTasks) ~= "table" then
		return nil
	end
	local abs = function(p)
		p = tostring(p or ""):gsub("[/\\]+", "\\"):gsub("\\$", "")
		if p == "" then
			return folder
		end
		return p:match("^%a:\\") and p or (folder .. "\\" .. p)
	end
	for _, t in ipairs(info.playTasks) do
		if type(t) == "table" and t.isPrimary and (t.type == nil or t.type == "FileTask") and type(t.path) == "string" then
			local exe = abs(t.path)
			if file_exists(exe) then
				return { exe = exe, args = type(t.arguments) == "string" and t.arguments or nil, dir = abs(t.workingDir) }
			end
		end
	end
end

--- The shortcut that already starts this game, or nil: the store's launch link for it, else the game's own exe, else any shortcut whose
--- exe or start folder is inside the game's folder.
local function existing(list, g)
	local folder = g.folder and norm(g.folder) or ""
	local exe = g.exe and norm(g.exe) or ""
	local inner
	for _, s in ipairs(list) do
		local how = s.how
		if how and how.store == g.store and g.store == "epic" and how.app and g.app and how.app:lower() == g.app:lower() then
			return s
		end
		if how and how.store == g.store and how.launcher == "gpe_store.exe" and how.id and how.id == tostring(g.id) then
			return s
		end
		if exe ~= "" and s.exe == exe then
			return s
		end
		if not inner and folder ~= "" and (inside(s.exe, folder) or inside(s.dir, folder)) then
			inner = s
		end
	end
	return inner
end

-- ---- folder scan ---------------------------------------------------------------------------------------------------------------------

local function list(dir)
	if not ok_fs then
		return {}
	end
	local ok, entries = pcall(fs.list, text.to_acp(dir)) -- a folder that came from the frontend or a store record is UTF-8
	return (ok and type(entries) == "table") and entries or {}
end

local function base(p)
	return tostring(p or ""):gsub("[/\\]+$", ""):match("([^/\\]+)$") or ""
end

local function squash(s)
	return text.letters(s)
end

-- exes that are never the game: installers, redistributables, crash reporters, anti-cheat services, helper processes
local NOT_GAME = {
	"^unins", "setup", "^install", "redist", "^vc_?redist", "^dxsetup", "^dxwebsetup", "crash", "report", "^update", "patcher", "helper", "dotnet",
	"prereq", "easyanticheat", "^eac", "^beservice", "battleye", "cefprocess", "subprocess", "dedicated", "server", "^7z", "^python", "^node",
	"notification", "touchup", "^upc$", "uplay", "^steam", "^unitycrash", "^ue4", "^ue5", "^zfgamebrowser", "^dowser", "^quicksfv", "^cleanup",
}
-- folders an exe search never goes into
local SKIP_DIR = { _commonredist = true, redist = true, redistributables = true, directx = true, vcredist = true, support = true, ["__installer"] = true,
	installers = true, ["$pluginsdir"] = true, prereqs = true, dotnet = true, ["easyanticheat"] = true, battleye = true, mono = true, ["monobleedingedge"] = true }

local function exe_score(name, folder_name, depth)
	local n = name:lower():gsub("%.exe$", "")
	for _, p in ipairs(NOT_GAME) do
		if n:find(p) then
			return nil
		end
	end
	local a, f = squash(n), squash(folder_name)
	local s = 0
	if a == f then
		s = 100
	elseif a ~= "" and (f:find(a, 1, true) or a:find(f, 1, true)) then
		s = 60
	end
	if n:find("launcher") then
		s = s - 15
	end
	if n:find("64") then
		s = s + 3
	end
	return s - depth * 12
end

-- folders an exe search goes down into when the top level has no game exe (Unreal: Binaries/Win64, others: bin/x64 ...)
local DEEP = { bin = true, bin64 = true, bin32 = true, binaries = true, win64 = true, win32 = true, x64 = true, x86 = true, game = true, windows = true,
	windowsnoeditor = true, ["windows-x64"] = true, release = true, build = true }

--- The exe that most likely starts the game in `folder`: its top level; only when that has none, down (3 levels at most) through folders
--- named like bin / Binaries / Win64 or like the game. Few folders are read: on a hard disk every folder read costs.
local function main_exe(folder, folder_name)
	local best, best_s, best_size = nil, -1e9, -1
	local queue, reads = { { folder, 0 } }, 0
	local fname = squash(folder_name)
	while #queue > 0 and reads < 25 do
		local cur = table.remove(queue, 1)
		reads = reads + 1
		local deeper = {}
		for _, e in ipairs(list(cur[1])) do
			local name = e.path and base(e.path) or ""
			if e.is_symlink then
				-- skipped
			elseif e.is_directory then
				local low, sq = name:lower(), squash(name)
				if cur[2] < 3 and not SKIP_DIR[low] and (DEEP[low] or (sq ~= "" and (sq == fname or fname:find(sq, 1, true) or sq:find(fname, 1, true)))) then
					deeper[#deeper + 1] = { e.path, cur[2] + 1 }
				end
			elseif e.is_file and name:lower():match("%.exe$") then
				local s = exe_score(name, folder_name, cur[2])
				local size = tonumber(e.size) or 0
				if s and (s > best_s or (s == best_s and size > best_size)) then
					best, best_s, best_size = (e.path:gsub("/", "\\")), s, size
				end
			end
		end
		-- a game exe on this level ends the search; deeper folders only when there is none yet
		if not best then
			for _, d in ipairs(deeper) do
				queue[#queue + 1] = d
			end
		end
	end
	return best
end

M.main_exe = main_exe

--- The program that starts a downloaded game, from the helper's own list of what it unpacked: "rel\\path.exe*size|..." (UTF-8, so names in any
--- alphabet work; `main_exe` reads the disk through the ANSI code page). Same rules as `main_exe` first; a download holds only that game, so
--- then any other folder counts too, and at last a program the rules rule out by name when it is called like the game ("Crash Course.exe").
function M.pick_program(programs, folder, title)
	local all, want = {}, squash(title)
	for rel, size in tostring(programs or ""):gmatch("([^|*]+)%*(%d+)") do
		local dirs, depth, skip, usual = rel:match("^(.*)\\[^\\]+$"), 0, false, true
		for d in tostring(dirs or ""):gmatch("[^\\]+") do
			local low, sq = d:lower(), squash(d)
			depth = depth + 1
			skip = skip or SKIP_DIR[low] or false
			usual = usual and (DEEP[low] or (sq ~= "" and want ~= "" and (sq:find(want, 1, true) or want:find(sq, 1, true)))) and true or false
		end
		if not skip then
			all[#all + 1] = { rel = rel, name = base(rel), size = tonumber(size) or 0, depth = depth, usual = usual }
		end
	end
	local function best_of(test, score)
		local best, best_d, best_s
		for _, e in ipairs(all) do
			local s = test(e) and score(e)
			if s and (not best or e.depth < best_d or (e.depth == best_d and (s > best_s or (s == best_s and e.size > best.size)))) then
				best, best_d, best_s = e, e.depth, s
			end
		end
		return best
	end
	local by_rules = function(e) return exe_score(e.name, title, e.depth) end
	local hit = best_of(function(e) return e.usual end, by_rules)
		or best_of(function() return true end, by_rules)
		or best_of(function(e) return want ~= "" and squash((e.name:gsub("%.[^.]+$", ""))) == want end, function() return 0 end)
	return hit and (tostring(folder):gsub("[/\\]+$", "") .. "\\" .. hit.rel) or nil
end

local function marker(entries, test)
	for _, e in ipairs(entries) do
		if test(base(e.path), e) then
			return e
		end
	end
end

-- What a game folder holds, kept per folder (`folder_scan.json`) until the folder's own date changes: the watcher looks again every
-- 15 minutes and must only read folders that are new or changed.
local scan_db
local function scan_cache()
	if not scan_db then
		scan_db = Store.new(paths.data("folder_scan.json"))
	end
	return scan_db
end

local function mtime(p)
	if not ok_fs then
		return 0
	end
	local ok, t = pcall(fs.last_write_time, text.to_acp(p))
	return ok and tonumber(t) or 0
end

--- { kind = "steam" | "gog" | "game" | "none", gid?, exe?, itch?, epic? } for one folder.
local function classify(path, name)
	local entries = list(path)
	local has = function(test)
		return marker(entries, test) ~= nil
	end
	if has(function(b) return b:lower() == "steamapps" end) then
		return { kind = "steam" }
	end
	local eg = marker(entries, function(b) return b:lower() == ".egstore" end)
	if eg then
		-- whole games only: Epic's card of the game is there and nothing waits in "Pending"
		local inside_eg = list(eg.path)
		local pending = marker(inside_eg, function(b) return b:lower() == "pending" end)
		local whole = marker(inside_eg, function(b) return b:lower():match("%.mancpn$") ~= nil end) and not (pending and #list(pending.path) > 0)
		local exe = whole and main_exe(path, name) or nil
		return exe and { kind = "game", exe = exe, epic = true } or { kind = "none" }
	end
	local gog = marker(entries, function(b) return b:lower():match("^goggame%-%d+%.info$") ~= nil end)
	if gog then
		return { kind = "gog", gid = base(gog.path):match("(%d+)") }
	end
	local exe = main_exe(path, name)
	if not exe then
		return { kind = "none" }
	end
	return { kind = "game", exe = exe, itch = has(function(b) return b:lower() == ".itch" or b:lower() == ".itch.toml" end) or nil }
end

--- The game folders inside the folders the user chose. GOG copies the registry does not know are listed as GOG games; Steam's folders are left
--- to Steam. An Epic game is left to Epic's reader when its launcher knows the folder (`epic`, by `norm`); one it forgot is a game on the disk.
function M.folder_games(folders, add, gog_ids, list_sc, epic)
	local n = 0
	local t0 = os.clock()
	local cache = scan_cache()
	local dirty = false
	local stat = { kids = 0, free = 0, read = 0 }
	local roots, seen = {}, {}
	for _, root in ipairs(folders or {}) do
		roots[#roots + 1] = root
	end
	-- the list grows: the "Itch.io", "GOG" and "Epic Games" folders our downloads go to, inside a game folder, are game folders of their own
	local STORE_DIRS = { ["itch.io"] = true, gog = true, ["epic games"] = true }
	local at = 0
	while at < #roots do
		at = at + 1
		local root = tostring(roots[at] or ""):gsub("/", "\\"):gsub("\\+$", "")
		if root ~= "" and not seen[root:lower()] and not paths.is_system_dir(root) then
			seen[root:lower()] = true
			local epic_root = base(root):lower() == "epic games" -- Epic's launcher can stand in there too: only what is Epic's game counts
			for _, child in ipairs(list(root)) do
				local name = child.path and base(child.path) or ""
				local low = name:lower()
				stat.kids = stat.kids + 1
				if child.is_directory and not child.is_symlink and STORE_DIRS[low] then
					roots[#roots + 1] = root .. "\\" .. name
				elseif child.is_directory and not child.is_symlink and name ~= "" and not low:match("^[%.%$]") and low ~= "steamlibrary" and low ~= "steamapps" then
					-- `name` / `child.path` are in the Windows ANSI code page (they open files); `folder` / `title` are UTF-8 (they are compared with
					-- the shortcuts, which Steam keeps in UTF-8, and go to the frontend)
					local fs_folder = child.path:gsub("/", "\\")
					local folder = root .. "\\" .. text.to_utf8(name)
					-- already started by a shortcut: nothing to look for (most folders, so this comes before any file search)
					if not existing(list_sc, { folder = folder }) then
						stat.free = stat.free + 1
						local key, t = norm(folder), mtime(child.path)
						local c = cache.data[key]
						if type(c) ~= "table" or c.t ~= t or c.kind == "skip" or (c.exe and not file_exists(c.exe)) then
							stat.read = stat.read + 1
							c = classify(child.path, name)
							c.t = t
							cache.data[key] = c
							dirty = true
						end
						if c.kind == "gog" and c.gid and not gog_ids[c.gid] then
							local info_path = fs_folder .. "\\goggame-" .. c.gid .. ".info"
							local task = gog_task(info_path, fs_folder)
							if task then
								local title = text.to_utf8(name)
								pcall(function()
									local f = io.open(info_path, "rb")
									local info = f and json.decode(f:read("*a"))
									if f then
										f:close()
									end
									if type(info) == "table" and type(info.name) == "string" and info.name ~= "" then
										title = info.name
									end
								end)
								n = n + 1
								gog_ids[c.gid] = true
								add({ store = "gog", id = c.gid, title = title, installed = true, folder = folder, exe = text.to_utf8(task.exe), args = task.args, workdir = text.to_utf8(task.dir), copy = true })
							end
						elseif c.kind == "game" and c.exe and not (c.epic and epic[key]) and (c.epic or not epic_root) then
							n = n + 1
							local exe = text.to_utf8(c.exe)
							local dir = exe:match("^(.*)\\[^\\]+$") or folder
							add({ store = c.itch and "itch" or "folder", id = key, title = text.to_utf8(name), installed = true, folder = folder, exe = exe, workdir = dir })
						end
					end
				end
			end
		end
	end
	if dirty then
		pcall(function()
			cache:save()
		end)
	end
	logger:info(string.format("import: folder scan %d children, %d not in Steam, %d read, %.2f s cpu", stat.kids, stat.free, stat.read, os.clock() - t0))
	return n
end

--- `path` (lower case, from the normalised shortcut paths) written the way the folders are really named: "d:\\games" -> "D:\\Games".
local function real_case(path)
	local out = path:sub(1, 2):upper()
	for part in path:sub(4):gmatch("[^\\]+") do
		local found
		for _, e in ipairs(list(out .. "\\")) do
			local b = base(e.path or "")
			if e.is_directory and text.to_utf8(b):lower() == part then
				found = text.to_utf8(b)
				break
			end
		end
		out = out .. "\\" .. (found or part)
	end
	return out
end

--- Does the program a shortcut starts still exist? Old shortcuts stay in Steam for years: they name drives and folders that are long gone.
local function alive(s)
	return s.exe_as:match("^%a:[/\\]") ~= nil and file_exists((s.exe_as:gsub("/", "\\")))
end

--- Folders that hold several of the user's shortcut games (`D:\\Games`): offered as folders to scan. `{ { path, games } }`, most first.
--- Only games that are there count. `list_sc`, `is_alive`: made-up ones for the tests.
function M.folder_roots(steamid3, list_sc, is_alive)
	list_sc = list_sc or shortcuts(steamid3) or {}
	is_alive = is_alive or alive
	local kids = {}
	for _, s in ipairs(list_sc) do
		local p = s.dir ~= "" and s.dir or (s.exe:match("^(.*)/[^/]+$") or "")
		if p ~= "" and not p:find("/steamapps/", 1, true) and is_alive(s) then
			local parts = {}
			for c in p:gmatch("[^/]+") do
				parts[#parts + 1] = c
			end
			-- every prefix two levels deep or more ("d:/games") counts the game folder right under it
			for d = 2, math.min(#parts - 1, 4) do
				local root = table.concat(parts, "/", 1, d)
				kids[root] = kids[root] or {}
				kids[root][parts[d + 1]] = true
			end
		end
	end
	local out = {}
	for root, set in pairs(kids) do
		local c = 0
		for _ in pairs(set) do
			c = c + 1
		end
		local win = root:gsub("/", "\\")
		if c >= 3 and not paths.is_system_dir(win) then
			out[#out + 1] = { path = win, games = c }
		end
	end
	table.sort(out, function(a, b)
		return a.games > b.games
	end)
	-- a folder inside another one that is listed already adds little: keep the top nine (the settings leave the stores' own out)
	local keep = {}
	for _, r in ipairs(out) do
		if #keep >= 9 then
			break
		end
		r.path = real_case(r.path)
		keep[#keep + 1] = r
	end
	return keep
end

--- Where the games of the shortcuts are, for the storage picture: { { appid, folder } }. `known`: { [appid] = folder } from the stores' own
--- records. A shortcut may start something deep inside its game, so the folder right under "D:\\Games" counts. Games inside Steam's own
--- folders are left out (Steam counts them), and so is a folder inside another one of the list.
function M.on_disk(steamid3, known, list_sc, is_alive, roots)
	list_sc = list_sc or shortcuts(steamid3) or {}
	is_alive = is_alive or alive
	local tops = {}
	for _, r in ipairs(roots or M.folder_roots(steamid3, list_sc, is_alive)) do
		tops[#tops + 1] = norm(r.path)
	end
	table.sort(tops, function(a, b)
		return #a > #b
	end)
	local is_top = {}
	for _, r in ipairs(tops) do
		is_top[r] = true
	end
	local STORES = { ["itch.io"] = true, gog = true, ["epic games"] = true }
	local function top(p)
		for _, r in ipairs(tops) do
			if p ~= r and inside(p, r) then
				local first, rest = p:sub(#r + 2):match("^([^/]+)/?(.*)$")
				local second = STORES[first] and rest:match("^[^/]+")
				if STORES[first] and not second then
					return nil
				end
				return r .. "/" .. first .. (second and "/" .. second or "")
			end
		end
		return p
	end
	local out, ids = {}, {}
	for _, s in ipairs(list_sc) do
		local id = string.format("%.0f", (tonumber(s.appid) or 0) % 4294967296)
		local own = known and known[id]
		local at = s.dir ~= "" and s.dir or (s.exe:match("^(.*)/[^/]+$") or "")
		if at:find("/steamapps", 1, true) then
			at = "" -- before `top`: "D:\\Games\\Steam" would stand for a tool somewhere in it
		end
		local p = own and norm(own) or is_alive(s) and top(at) or nil
		if p and p:match("^%a:/[^/]+") and not is_top[p] and not paths.is_system_dir((p:gsub("/", "\\"))) and not ids[p] then
			ids[p] = id
			out[#out + 1] = { appid = id, folder = p }
		end
	end
	local left = {}
	for _, g in ipairs(out) do
		local within = false
		for _, o in ipairs(out) do
			within = within or (o ~= g and inside(g.folder, o.folder))
		end
		if not within then
			left[#left + 1] = { appid = g.appid, folder = (g.folder:gsub("/", "\\")) }
		end
	end
	return left
end

--- The base games the account owns on Epic: the launcher's catalog file, and those it does not list (bought since, or no launcher on this PC).
--- `lib` = owned.cached(). nil: neither is there.
function M.epic_library(lib)
	local owned = epic_owned()
	if lib.epic then
		local listed, merged = {}, {}
		for _, o in ipairs(owned or {}) do
			listed[o.app:lower()] = true
			merged[#merged + 1] = o
		end
		for _, r in ipairs(lib.epic) do
			local t = lib.titles[r.item]
			if not listed[r.app:lower()] and t and t.game then
				listed[r.app:lower()] = true
				merged[#merged + 1] = { app = r.app, ns = r.ns, item = r.item, title = t.title, cover = t.cover }
			end
		end
		owned = merged
	end
	return owned
end

--- Every store game found, with `shortcut` (appid) when Steam already has it. `{ ok, stores = { gog = {..}, epic = {..} }, games = [..] }`.
function M.scan(steamid3, folders)
	local list = shortcuts(steamid3)
	if not list then
		return { ok = false, error = "could not read the Steam shortcuts of this account" }
	end
	local recs = stores.records(5)
	local made = imports().data or {}
	-- the shortcuts the importer made, by store and id: they stay this game's wherever they point
	local by_record = {}
	for _, s in ipairs(list) do
		local rec = made[tostring(s.appid)]
		if type(rec) == "table" and (rec.made == true or rec.linked == true) and rec.store and rec.id then
			by_record[rec.store .. ":" .. tostring(rec.id)] = s
		end
	end
	local games, status = {}, {}
	local function add(g)
		local s = by_record[g.store .. ":" .. tostring(g.id)] or existing(list, g)
		if s then
			g.shortcut, g.shortcut_name = s.appid, s.name
			local rec = made[tostring(s.appid)]
			g.imported = type(rec) == "table" and rec.made == true or nil
			-- a GOG game the importer added before it started Galaxy games through Galaxy: the shortcut is moved over (frontend)
			if g.galaxy and g.imported and not (s.how and s.how.store == "gog" and s.how.launcher == "gpe_store.exe") then
				g.relaunch = true
			end
		end
		games[#games + 1] = g
	end

	-- what the signed-in accounts own (owned.lua's cache; no requests here)
	local ok_ow, owned_mod = pcall(require, "owned")
	local lib = ok_ow and owned_mod.cached() or { titles = {} }

	local ok_gx, galaxy = pcall(require, "galaxy")
	local gx = ok_gx and galaxy.library() or nil

	-- GOG: installed (registry) here; owned and not installed below
	-- a registry entry counts only when the game is really there: its exe, or GOG's own file for this id in the folder (21 of 44 entries on
	-- the owner's PC pointed at empty folders or at another game copied over the install)
	local gog_n = 0
	local via_galaxy = ok_gx and galaxy.present() and galaxy.installed_all() or {}
	for id in pairs(require("care").gog_ours()) do
		via_galaxy[id] = nil -- installed from here, though Galaxy has taken it up
	end
	local gog_ids = {}
	for _, r in ipairs(recs.gog or {}) do
		gog_ids[tostring(r.id)] = true
	end
	for _, r in ipairs(recs.gog or {}) do
		local info_path = r.folder .. "\\goggame-" .. r.id .. ".info"
		if r.exe or file_exists(info_path) then
			gog_n = gog_n + 1
			local g = { store = "gog", id = r.id, title = r.title or ("GOG game " .. r.id), installed = true, folder = r.folder, exe = r.exe }
			-- GOG's own file says how the game starts: DOSBox / ScummVM games need their arguments and working folder
			local task = gog_task(info_path, r.folder)
			if task then
				g.exe, g.args, g.workdir = task.exe, task.args, task.dir
			end
			-- installed through GOG Galaxy: started through Galaxy (its GOG SDK needs the client; it also records play time and achievements)
			if via_galaxy[tostring(r.id)] then
				g.galaxy = true
			end
			add(g)
		end
	end
	status.gog = { ok = true, installed = gog_n }

	-- Epic: installed (manifests) + owned (catalog)
	local by_app = {}
	for _, r in ipairs(recs.epic or {}) do
		if r.app then
			by_app[r.app:lower()] = r
		end
	end
	local owned = M.epic_library(lib)
	local seen = {}
	for _, o in ipairs(owned or {}) do
		local r = by_app[o.app:lower()]
		seen[o.app:lower()] = true
		add({
			store = "epic", id = o.app, app = o.app, ns = o.ns, item = o.item, title = o.title, cover = o.cover, installed = r ~= nil,
			folder = r and r.folder or nil, exe = r and r.exe or nil, own = r and r.own or nil,
		})
	end
	-- installed but not in the catalog file (a launcher that has not written it yet)
	for app, r in pairs(by_app) do
		if not seen[app] then
			add({ store = "epic", id = r.app, app = r.app, ns = r.ns, item = r.item, title = r.title or r.app, installed = true, folder = r.folder, exe = r.exe, own = r.own })
		end
	end
	status.epic = { ok = owned ~= nil, owned = owned and #owned or 0, installed = #(recs.epic or {}), reason = owned == nil and "Epic's library file was not found" or nil }

	-- Xbox / Microsoft Store: what Windows has installed (xbox.lua reads it in the background; nil = not read yet)
	local ok_xb, xb = pcall(require, "xbox")
	local here = ok_xb and xb.installed() or nil
	for _, x in ipairs(here or {}) do
		add({ store = "xbox", id = x.id, title = x.title, installed = true, folder = x.folder, family = x.family, xbox = x.xbox, cover = x.cover ~= "" and x.cover or nil })
	end
	status.xbox = { ok = here ~= nil, installed = #(here or {}), none = lib.xbox_none }

	-- the folders the user chose
	if type(folders) == "table" and #folders > 0 then
		local known = {}
		for _, r in ipairs(recs.epic or {}) do
			if r.folder then
				known[norm(r.folder)] = true
			end
		end
		local ok, n = pcall(M.folder_games, folders, add, gog_ids, list, known)
		status.folder = { ok = ok, installed = ok and n or 0, reason = not ok and tostring(n) or nil }
	end

	-- GOG and itch.io games owned and not found installed above. A shortcut is theirs only by the store id the plugin identified it as.
	local by_id, names = {}, {}
	for _, s in ipairs(list) do
		names[tostring(s.appid)] = s.name
	end
	for appid, r in pairs(stores.all() or {}) do
		if type(r) == "table" and r.store and r.id and r.sure ~= false and names[tostring(appid)] then
			by_id[r.store .. ":" .. tostring(r.id)] = tonumber(appid)
		end
	end
	local have = {}
	for _, g in ipairs(games) do
		have[g.store .. ":" .. tostring(g.id)] = true
	end
	local by_appid = {}
	for _, s in ipairs(list) do
		by_appid[s.appid] = s
	end
	-- signed in: the account's own list; else what GOG Galaxy's library shows
	local own = { gog = lib.gog or (gx and gx.games) or {}, itch = lib.itch or {}, xbox = lib.xbox or {} }
	for _, store in ipairs({ "gog", "itch", "xbox" }) do
		for _, o in ipairs(own[store]) do
			local key = store .. ":" .. o.id
			if not have[key] and not (store == "gog" and gx and gx.dlc[o.id]) then
				have[key] = true
				local g = { store = store, id = o.id, title = o.title, cover = o.cover, page = o.page, family = o.family, installed = false, owned = true }
				local s = by_record[key] or existing(list, g)
				if not s and by_id[key] then
					s = by_appid[by_id[key]]
				end
				-- a shortcut that runs a program of its own that is there: installed somewhere the store's records do not know
				if s and not (s.how and s.how.launcher == "gpe_store.exe") and s.exe ~= "" and file_exists(s.exe) then
					g.installed = true
				end
				if s then
					g.shortcut, g.shortcut_name = s.appid, s.name
					local rec = made[tostring(s.appid)]
					g.imported = type(rec) == "table" and rec.made == true or nil
					-- one row per shortcut: the owned game replaces the folder entry the same shortcut has
					for i = #games, 1, -1 do
						if games[i].shortcut == s.appid and games[i].store ~= store then
							table.remove(games, i)
						end
					end
				end
				games[#games + 1] = g
			end
		end
	end

	-- GOG rows: Galaxy's 2:3 cover and Steam appids, for installed games and copies too
	local api_cover = {}
	for _, o in ipairs(lib.gog or {}) do
		api_cover[o.id] = o.cover
	end
	for _, g in ipairs(games) do
		if g.store == "gog" then
			local i = gx and gx.info[tostring(g.id)]
			g.cover = (i and i.cover) or g.cover or api_cover[tostring(g.id)]
			g.steams = i and i.steam or nil
		end
	end
	status.gog.galaxy = gx ~= nil

	return { ok = true, stores = status, games = games }
end

--- Remembers that the importer made (or linked) this shortcut.
function M.remember(appid, rec)
	if type(rec) ~= "table" then
		imports():delete(tostring(appid))
		return true
	end
	rec.at = rec.at or os.time()
	return imports():set(tostring(appid), rec)
end

function M.all()
	return imports().data or {}
end

-- ---- the store launcher (gpe_store.exe) ----------------------------------------------------------------------------------------------------

--[[
	Games of launcher stores (Epic) must be started through the store's launcher, which returns at once: Steam would see the game end at
	once (no "Running", no play time). gpe_store.exe opens the store's launch link and waits while any program from the game's install folder
	runs, so Steam tracks the game. It reads the install folder from Epic's own manifests at every start, so a moved or reinstalled game
	keeps working, and a game that is not installed opens Epic's Install page instead.

	Shortcut: gpe_store.exe epic <AppName> launch <namespace> <catalogItemId>   (install mode: same with "install")

	An Epic game this plugin installed itself (no Epic launcher) starts the way the launcher starts it: with a one-time code that signs the
	game in (online play, friends, achievements). gpe_store.exe asks Epic for that code with the plugin's saved sign-in, which only this Windows
	user can decrypt; it never changes or renews it (the backend does, when a game starts: epic.lua `ready`). No code (offline, signed out)
	never stops a start. How the last start went is in epic-start.txt beside the program. `gpe_store.exe epic <AppName> check` does all of
	it except starting the game (Run diagnostics).
	It is kept outside the plugin (%LOCALAPPDATA%\Steam Nativefier) so the shortcuts keep working if the plugin is removed.
]]

local LAUNCH_SOURCE = [==[
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Management;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

// gpe_store (Steam Nativefier): starts a store game through its launcher and waits while the game runs, so Steam tracks it.
static class GpeStore
{
	[DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder name, ref int size);
	[DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

	static string PathOf(int pid)
	{
		IntPtr h = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION: also works for elevated games
		if (h == IntPtr.Zero) return null;
		try
		{
			StringBuilder sb = new StringBuilder(1024);
			int n = sb.Capacity;
			return QueryFullProcessImageName(h, 0, sb, ref n) ? sb.ToString(0, n) : null;
		}
		finally { CloseHandle(h); }
	}

	// ---- closing a store's launcher the way an installer does (Windows' Restart Manager): it ends by itself and writes what it has to. A plain
	// "close" only reaches a window, and a launcher that this program started has none. Never by force.
	[StructLayout(LayoutKind.Sequential)] struct RmProcess { public int id; public System.Runtime.InteropServices.ComTypes.FILETIME since; }
	[DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint session, int flags, StringBuilder key);
	[DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint session);
	[DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint session, uint files, string[] f, uint processes, [In] RmProcess[] p, uint services, string[] s);
	[DllImport("rstrtmgr.dll")] static extern int RmShutdown(uint session, uint flags, IntPtr progress);

	static int CloseGently(string name)
	{
		int bad = 0;
		foreach (Process p in Process.GetProcessesByName(name))
			try
			{
				uint session;
				if (RmStartSession(out session, 0, new StringBuilder(64)) != 0) { bad = 1; continue; }
				long t = p.StartTime.ToFileTimeUtc();
				RmProcess r = new RmProcess(); r.id = p.Id; r.since.dwLowDateTime = unchecked((int)t); r.since.dwHighDateTime = (int)(t >> 32);
				if (RmRegisterResources(session, 0, null, 1, new RmProcess[] { r }, 0, null) != 0 || RmShutdown(session, 0, IntPtr.Zero) != 0) bad = 1;
				RmEndSession(session);
			}
			catch { bad = 1; }
		return bad;
	}

	static string Field(string json, string key)
	{
		Match m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"");
		return m.Success ? Regex.Unescape(m.Groups[1].Value) : null;
	}

	// { install folder, namespace, catalog item } of an installed Epic game, or null
	static string[] Epic(string app) { return EpicNew(app) ?? EpicOld(app); }

	// the launcher of 2026: a log of installations, one JSON object a line, the last line of an installation wins; artifactId is the AppName of before
	static string[] EpicNew(string app)
	{
		string file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "com.epicgames.eglv2\\installations.jsonl");
		string text;
		try
		{
			using (FileStream s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
			using (StreamReader r = new StreamReader(s, Encoding.UTF8)) text = r.ReadToEnd();
		}
		catch { return null; }
		Dictionary<string, object> last = new Dictionary<string, object>();
		foreach (string line in text.Split('\n'))
		{
			object o;
			try { o = line.Trim() == "" ? null : Obj(line); } catch { continue; }
			string id = Str(o, "installationId");
			if (id != "") last[id] = o;
		}
		foreach (object o in last.Values)
		{
			if (!string.Equals(Str(o, "artifactId"), app, StringComparison.OrdinalIgnoreCase)) continue;
			object gone = At(o, "deleted");
			if (false.Equals(At(o, "complete")) || (gone != null && !false.Equals(gone))) continue;
			string loc = Str(o, "dir");
			if (loc == "" || !Directory.Exists(loc)) continue;
			return new string[] { loc, Str(o, "namespace"), Str(o, "itemId") };
		}
		return null;
	}

	static string[] EpicOld(string app)
	{
		string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Epic\\EpicGamesLauncher\\Data\\Manifests");
		if (!Directory.Exists(dir)) return null;
		foreach (string f in Directory.GetFiles(dir, "*.item"))
		{
			string j;
			try { j = File.ReadAllText(f); } catch { continue; }
			if (!string.Equals(Field(j, "AppName"), app, StringComparison.OrdinalIgnoreCase)) continue;
			if (Regex.IsMatch(j, "\"bIsIncompleteInstall\"\\s*:\\s*true")) continue;
			string loc = Field(j, "InstallLocation");
			if (string.IsNullOrEmpty(loc) || !Directory.Exists(loc)) continue;
			return new string[] { loc, Field(j, "CatalogNamespace"), Field(j, "CatalogItemId") };
		}
		return null;
	}

	// ---- Epic games this plugin installed through its own legendary (backend/epic.lua) ----

	static string Here(string name)
	{
		return Path.Combine(Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location), name);
	}

	// legendary.ini beside this program (exe=, config=, signin=): written by the plugin, so the shortcut works without the plugin being asked
	static string Ini(string key, string file = "legendary.ini")
	{
		try { foreach (string line in File.ReadAllLines(Here(file))) if (line.StartsWith(key + "=")) return line.Substring(key.Length + 1).Trim(); }
		catch { }
		return "";
	}

	static Dictionary<string, object> Obj(string json)
	{
		JavaScriptSerializer js = new JavaScriptSerializer();
		js.MaxJsonLength = 1 << 28;
		return js.DeserializeObject(json) as Dictionary<string, object>;
	}

	// the value at a path of keys, or null
	static object At(object o, params string[] path)
	{
		foreach (string k in path)
		{
			Dictionary<string, object> d = o as Dictionary<string, object>;
			if (d == null || !d.TryGetValue(k, out o)) return null;
		}
		return o;
	}

	static string Str(object o, params string[] path) { return At(o, path) as string ?? ""; }

	static string Quoted(string s) { return s.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0 ? s : "\"" + s.Replace("\"", "\\\"") + "\""; }

	static byte[] Epic(string method, string url, string token, string body)
	{
		HttpWebRequest q = (HttpWebRequest)WebRequest.Create(url);
		q.Method = method;
		q.Timeout = q.ReadWriteTimeout = 8000;
		q.AllowAutoRedirect = false; // the sign-in goes nowhere but to Epic
		q.UserAgent = "SteamNativefier";
		q.Headers["Authorization"] = "Bearer " + token;
		if (body != null)
		{
			byte[] b = Encoding.UTF8.GetBytes(body);
			q.ContentType = "application/x-www-form-urlencoded";
			using (Stream s = q.GetRequestStream()) s.Write(b, 0, b.Length);
		}
		using (WebResponse r = q.GetResponse())
		using (Stream s = r.GetResponseStream())
		using (MemoryStream m = new MemoryStream()) { s.CopyTo(m); return m.ToArray(); }
	}

	// The arguments that sign the game in, as the Epic launcher passes them. how: "ok", or why there is no code ("signedOut", "expired",
	// "refused", "offline"): the game is started all the same, offline when the account is known.
	static string SignIn(string app, object meta, bool ownership, out string how, out string proof)
	{
		proof = null;
		string file = Ini("signin"), test = Ini("api");
		bool local = Regex.IsMatch(test, "^http://127\\.0\\.0\\.1:\\d+$"); // tests only
		object t = null;
		how = "signedOut";
		// a code needs a sign-in that is still valid: the plugin renews it when it sees the game start, so an old one is given a moment
		for (int n = 0; n < 24; n++)
		{
			try { t = Obj(Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(file), null, DataProtectionScope.CurrentUser))); }
			catch { if (t == null && !File.Exists(file) && !File.Exists(file + ".tmp") && !File.Exists(file + ".bak")) return ""; }
			if (t != null && true.Equals(At(t, "revoked"))) { how = "refused"; return ""; }
			double until = 0;
			try { until = Convert.ToDouble(At(t, "access_until") ?? 0); } catch { }
			how = until - (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds > 30 ? "ok" : "expired";
			if (how == "ok") break;
			Thread.Sleep(500);
		}
		string account = Str(t, "account"), token = Str(t, "access"), code = "";
		if (account == "") { how = "signedOut"; return ""; }
		string ns = Str(meta, "metadata", "namespace"), item = Str(meta, "metadata", "id");
		if (how == "ok")
		{
			try
			{
				ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
				code = Str(Obj(Encoding.UTF8.GetString(Epic("GET", (local ? test : "https://account-public-service-prod03.ol.epicgames.com") + "/account/api/oauth/exchange", token, null))), "code");
				if (code == "") how = "refused";
				else if (ownership && ns != "" && item != "")
				{
					byte[] ovt = Epic("POST", (local ? test : "https://ecommerceintegration-public-service-ecomprod02.ol.epicgames.com") + "/ecommerceintegration/api/public/platforms/EPIC/identities/" + account + "/ownershipToken", token, "nsCatalogItemId=" + Uri.EscapeDataString(ns + ":" + item));
					string dir = Path.Combine(Ini("config"), "tmp");
					Directory.CreateDirectory(dir);
					proof = Path.Combine(dir, ns + item + ".ovt");
					File.WriteAllBytes(proof, ovt);
				}
			}
			catch (WebException e) { how = e.Response is HttpWebResponse && (int)((HttpWebResponse)e.Response).StatusCode < 500 ? "refused" : "offline"; }
			catch { how = "offline"; }
		}
		List<string> a = new List<string>();
		a.Add("-AUTH_LOGIN=unused");
		a.Add("-AUTH_PASSWORD=" + code);
		a.Add("-AUTH_TYPE=exchangecode");
		a.Add("-epicapp=" + app);
		a.Add("-epicenv=Prod");
		if (proof != null) a.Add("-epicovt=" + proof);
		a.Add("-EpicPortal");
		a.Add("-epicusername=" + Str(t, "name"));
		a.Add("-epicuserid=" + account);
		a.Add("-epiclocale=" + System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName);
		if (ns != "") a.Add("-epicsandboxid=" + ns);
		string deployment = Str(meta, "sidecar", "config", "deploymentId");
		if (deployment != "") a.Add("-epicdeploymentid=" + deployment);
		StringBuilder all = new StringBuilder();
		foreach (string s in a) all.Append(' ').Append(Quoted(s));
		return all.ToString();
	}

	// null: not a game this plugin installed. Else the exit code of this program.
	static int? EpicOwn(string app, bool check, string extra)
	{
		object game = null, meta = null;
		string config = Ini("config");
		try { game = At(Obj(File.ReadAllText(Path.Combine(config, "installed.json"))), app); } catch { }
		string folder = Str(game, "install_path");
		if (!check && (folder == "" || !Directory.Exists(folder))) return null;
		try { meta = Obj(File.ReadAllText(Path.Combine(config, "metadata", app + ".json"))); } catch { }
		string how, proof;
		string signin = SignIn(app, meta, true.Equals(At(game, "requires_ot")), out how, out proof);
		try { File.WriteAllText(Here(check ? "epic-check.txt" : "epic-start.txt"), "app=" + app + "\nsignin=" + how + "\nat=" + (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds + "\n"); } catch { }
		try
		{
			if (check) return how == "ok" ? 0 : 1;
			string root = Path.GetFullPath(folder).TrimEnd('\\') + "\\", exe = Path.GetFullPath(Path.Combine(root, Str(game, "executable").Replace('/', '\\').TrimStart('\\')));
			if (!File.Exists(exe) || !exe.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return 3;
			ProcessStartInfo p = new ProcessStartInfo(exe, (Str(game, "launch_parameters").Trim() + " " + Str(meta, "metadata", "customAttributes", "AdditionalCommandLine", "value").Trim()).Trim() + extra + signin);
			p.UseShellExecute = false; // a child of this program, so it has Steam's overlay
			p.WorkingDirectory = Path.GetDirectoryName(exe);
			try { Process.Start(p).Dispose(); }
			catch (System.ComponentModel.Win32Exception e)
			{
				if (e.NativeErrorCode != 740) throw;
				p.UseShellExecute = true; // the game wants administrator rights: Windows asks
				Process.Start(p).Dispose();
			}
			return Wait(root, 10);
		}
		finally { try { if (proof != null) File.Delete(proof); } catch { } }
	}

	// Starts a store's launcher through Windows (WMI), not as a child of this program. As a child it would get Steam's overlay and pass it on to
	// the game, where it fights the store's own overlay (Shadow Warrior 2: stack overflow), and Steam would count the launcher as the game.
	static bool Detached(string commandLine, string folder)
	{
		try
		{
			using (ManagementClass c = new ManagementClass("Win32_Process"))
			using (ManagementBaseObject p = c.GetMethodParameters("Create"))
			{
				p["CommandLine"] = commandLine;
				p["CurrentDirectory"] = folder;
				using (ManagementBaseObject r = c.InvokeMethod("Create", p, null)) return Convert.ToUInt32(r["returnValue"]) == 0;
			}
		}
		catch { return false; }
	}

	// opens a store link with the program Windows has registered for it
	static void Open(string uri)
	{
		try
		{
			using (RegistryKey k = Registry.ClassesRoot.OpenSubKey(uri.Substring(0, uri.IndexOf(':')) + "\\shell\\open\\command"))
			{
				string cmd = k != null ? k.GetValue("") as string : null;
				Match m = cmd != null ? Regex.Match(cmd, "^\\s*\"([^\"]+)\"") : Match.Empty;
				if (m.Success && File.Exists(m.Groups[1].Value)
					&& Detached(cmd.Contains("%1") ? cmd.Replace("%1", uri) : cmd + " \"" + uri + "\"", Path.GetDirectoryName(m.Groups[1].Value))) return;
			}
		}
		catch { }
		ProcessStartInfo psi = new ProcessStartInfo(uri);
		psi.UseShellExecute = true;
		Process p = Process.Start(psi);
		if (p != null) p.Dispose();
	}

	// Steam's Stop button ends this program, not the game: the game's processes are put in a job that Windows closes together with this program.
	// Programs the game starts elsewhere (a browser) stay out of it.
	[StructLayout(LayoutKind.Sequential)]
	struct JobLimits
	{
		public long PerProcessTime, PerJobTime; public uint Flags; public UIntPtr MinSet, MaxSet; public uint ActiveProcesses; public UIntPtr Affinity;
		public uint Priority, Scheduling; public ulong IoA, IoB, IoC, IoD, IoE, IoF; public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
	}
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr sec, string name);
	[DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int cls, ref JobLimits info, int size);
	[DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
	static IntPtr job = IntPtr.Zero;
	static readonly HashSet<int> inJob = new HashSet<int>();

	static void Limit(uint flags)
	{
		JobLimits l = new JobLimits();
		l.Flags = flags;
		SetInformationJobObject(job, 9, ref l, Marshal.SizeOf(typeof(JobLimits)));
		foreach (IntPtr j in others) SetInformationJobObject(j, 9, ref l, Marshal.SizeOf(typeof(JobLimits)));
	}

	// Windows refuses a process whose own job does not fit the one the game's first process was in (Xbox games: each has its own): it gets one for itself
	static readonly List<IntPtr> others = new List<IntPtr>();
	static readonly Dictionary<int, int> refused = new Dictionary<int, int>();
	static string held = ""; // what became of each process of the game, for a report

	static void Tie(int pid)
	{
		if (inJob.Contains(pid)) return;
		if (job == IntPtr.Zero)
		{
			job = CreateJobObject(IntPtr.Zero, null);
			Limit(0x2000 | 0x1000); // KILL_ON_JOB_CLOSE | SILENT_BREAKAWAY_OK
		}
		IntPtr h = OpenProcess(0x0101, false, pid); // PROCESS_SET_QUOTA | PROCESS_TERMINATE; refused for elevated or protected games: they are left alone
		if (h == IntPtr.Zero)
		{
			// a protected game stays closed to us, but one that has only just started opens up a moment later (seen with Xbox games): tried for a while
			int n; refused.TryGetValue(pid, out n); refused[pid] = ++n;
			if (n == 60) { inJob.Add(pid); held += pid + ":refused "; }
			return;
		}
		inJob.Add(pid);
		if (AssignProcessToJobObject(job, h)) held += pid + ":held ";
		else
		{
			held += pid + ":own " + Marshal.GetLastWin32Error() + " ";
			IntPtr own = CreateJobObject(IntPtr.Zero, null);
			JobLimits l = new JobLimits(); l.Flags = 0x2000 | 0x1000;
			SetInformationJobObject(own, 9, ref l, Marshal.SizeOf(typeof(JobLimits)));
			if (AssignProcessToJobObject(own, h)) others.Add(own); else CloseHandle(own);
		}
		CloseHandle(h);
	}

	// waits for the game to start (at most `minutes`: the launcher may have to start or update first), then while any program from its folder runs
	// (5 s grace for restarts)
	static int Wait(string root, int minutes)
	{
		DateTime until = DateTime.Now.AddMinutes(minutes);
		bool seen = false;
		int quiet = 0;
		while (true)
		{
			if (Running(root)) { seen = true; quiet = 0; }
			else if (seen) { if (++quiet >= 5) { if (job != IntPtr.Zero) Limit(0); return 0; } }
			else if (DateTime.Now > until) return 1;
			Thread.Sleep(1000);
		}
	}

	// The crash reporters that come with game engines: one that outlives its game is not the game, or Steam would say "Running" until it is ended by hand
	static bool Helper(string exe)
	{
		return Regex.IsMatch(exe, "^(UnityCrashHandler(32|64)?|crashpad_handler|CrashReportClient|CrashSender\\d*|BsSndRpt(64)?)\\.exe$", RegexOptions.IgnoreCase);
	}

	static bool Running(string root)
	{
		bool any = false;
		foreach (Process p in Process.GetProcesses())
		{
			int pid = p.Id;
			string path = null;
			try { path = PathOf(pid); } catch { }
			p.Dispose();
			if (path == null || !path.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
			if (!Helper(Path.GetFileName(path))) any = true;
			Tie(pid);
		}
		return any;
	}


	// GOG Galaxy's client exe, or null when Galaxy is not installed
	static string GalaxyExe()
	{
		foreach (string key in new string[] { "SOFTWARE\\WOW6432Node\\GOG.com\\GalaxyClient", "SOFTWARE\\GOG.com\\GalaxyClient" })
		{
			try
			{
				using (RegistryKey k = Registry.LocalMachine.OpenSubKey(key))
				{
					if (k == null) continue;
					string exe = k.GetValue("clientExecutable") as string;
					using (RegistryKey p = k.OpenSubKey("paths"))
					{
						string dir = p != null ? p.GetValue("client") as string : null;
						if (dir != null && exe != null && File.Exists(Path.Combine(dir, exe))) return Path.Combine(dir, exe);
					}
				}
			}
			catch { }
		}
		return null;
	}

	// the primary play task of a GOG game folder (goggame-<id>.info): { exe, arguments, working folder } or null
	static string[] GogTask(string dir, string id)
	{
		string f = Path.Combine(dir, "goggame-" + id + ".info");
		if (!File.Exists(f)) return null;
		string j;
		try { j = File.ReadAllText(f); } catch { return null; }
		foreach (Match t in Regex.Matches(j, "\\{[^{}]*\\}"))
		{
			string o = t.Value;
			if (!Regex.IsMatch(o, "\"isPrimary\"\\s*:\\s*true") || Field(o, "path") == null) continue;
			string exe = Path.Combine(dir, Field(o, "path").Replace('/', '\\'));
			string wd = Field(o, "workingDir");
			return new string[] { exe, Field(o, "arguments") ?? "", string.IsNullOrEmpty(wd) ? Path.GetDirectoryName(exe) : Path.Combine(dir, wd) };
		}
		return null;
	}

	// where the registry says GOG game `id` is, when its own info file is really there (stale entries point at empty folders)
	static string GogFolder(string id)
	{
		foreach (string key in new string[] { "SOFTWARE\\WOW6432Node\\GOG.com\\Games\\", "SOFTWARE\\GOG.com\\Games\\" })
		{
			try
			{
				using (RegistryKey k = Registry.LocalMachine.OpenSubKey(key + id))
				{
					string dir = k != null ? k.GetValue("path") as string : null;
					if (dir != null && File.Exists(Path.Combine(dir, "goggame-" + id + ".info"))) return dir;
				}
			}
			catch { }
		}
		return null;
	}

	// itch <id> launch|install <page>: not downloaded yet, so the game's page opens
	// xbox <product id> launch <package family>: Windows starts the game itself (its programs cannot be started like others) and says which process
	// it is; then this waits while any program of that package runs. How the start went is in xbox-start.txt beside the program: a game whose
	// Game Pass has ended, or that belongs to another Microsoft account, is refused with a code.
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr process, ref int length, StringBuilder name);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackagesByPackageFamily(string family, ref int count, IntPtr[] names, ref int length, char[] buffer);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackagePathByFullName(string full, ref int length, StringBuilder path);
	[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
	interface IActivator { [PreserveSig] int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string app, [MarshalAs(UnmanagedType.LPWStr)] string arguments, int options, out int pid); }
	[ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")] class Activator { }
	[DllImport("ole32.dll")] static extern int CoAllowSetForegroundWindow(IntPtr o, IntPtr reserved);

	static string PackageFolder(string family)
	{
		int count = 0, length = 0;
		GetPackagesByPackageFamily(family, ref count, null, ref length, null);
		if (count == 0) return null;
		IntPtr[] names = new IntPtr[count]; char[] text = new char[length];
		if (GetPackagesByPackageFamily(family, ref count, names, ref length, text) != 0) return null;
		string full = new string(text, 0, Array.IndexOf(text, '\0'));
		StringBuilder path = new StringBuilder(1024); int n = path.Capacity;
		return GetPackagePathByFullName(full, ref n, path) == 0 && File.Exists(path + "\\AppxManifest.xml") ? path.ToString() : null;
	}

	// the application of the package that shows in the Start menu
	static string PackageApp(string folder)
	{
		string first = null;
		foreach (Match m in Regex.Matches(File.ReadAllText(folder + "\\AppxManifest.xml"), "<Application\\s[^>]*?\\bId=\"([^\"]+)\".*?</Application>", RegexOptions.Singleline))
		{
			first = first ?? m.Groups[1].Value;
			if (!m.Value.Contains("AppListEntry=\"none\"")) return m.Groups[1].Value;
		}
		return first;
	}

	static bool OfPackage(int pid, string family)
	{
		IntPtr h = OpenProcess(0x1000, false, pid);
		if (h == IntPtr.Zero) return false;
		try { StringBuilder b = new StringBuilder(200); int n = b.Capacity; return GetPackageFamilyName(h, ref n, b) == 0 && string.Equals(b.ToString(), family, StringComparison.OrdinalIgnoreCase); }
		finally { CloseHandle(h); }
	}

	static bool PackageRuns(string family)
	{
		bool any = false;
		foreach (Process p in Process.GetProcesses())
		{
			int pid = p.Id; p.Dispose();
			if (!OfPackage(pid, family)) continue;
			string path = PathOf(pid) ?? "";
			if (path.EndsWith("\\RuntimeBroker.exe", StringComparison.OrdinalIgnoreCase)) continue; // Windows' own helper, stays longer than the game
			any = true;
			Tie(pid);
		}
		return any;
	}

	static int Xbox(string[] args, string extra)
	{
		string id = args[1].ToUpperInvariant(), family = args.Length > 3 ? args[3] : "", mode = args.Length > 2 ? args[2] : "launch";
		if (!Regex.IsMatch(id, "^[A-Z0-9]{12}$")) return 2;
		string folder = Regex.IsMatch(family, "^[A-Za-z0-9.\\-]+_[a-z0-9]{13}$") ? PackageFolder(family) : null, app = folder != null ? PackageApp(folder) : null;
		if (mode == "check")
		{
			File.WriteAllText(Here("xbox-start.txt"), "game=" + id + "\ncheck=" + (app != null ? family + "!" + app : "") + "\n");
			return app != null ? 0 : 1;
		}
		if (mode == "install" || app == null) { Open("ms-windows-store://pdp/?productid=" + id); return 0; }
		// Windows starts it, never this program: also through the game's own GameLaunchHelper.exe (tried), so Steam's overlay cannot follow into
		// it. It is shown above the game instead (xbox_layer.lua)
		int pid = 0, hr;
		object o = new Activator();
		try { CoAllowSetForegroundWindow(Marshal.GetIUnknownForObject(o), IntPtr.Zero); } catch { }
		hr = ((IActivator)o).ActivateApplication(family + "!" + app, extra.Trim(), 0, out pid);
		try { File.WriteAllText(Here("xbox-start.txt"), "game=" + id + "\nresult=" + (hr == 0 ? "ok" : "0x" + hr.ToString("X8")) + "\nat=" + (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds + "\n"); } catch { }
		if (hr != 0) return 1;
		XboxLayer.Layer.Start(Path.GetDirectoryName(Here("x")) + "\\", delegate(int p) { return OfPackage(p, family); });
		DateTime until = DateTime.Now.AddMinutes(2);
		bool seen = false; int quiet = 0;
		while (true)
		{
			string was = held;
			if (PackageRuns(family)) { seen = true; quiet = 0; }
			if (held != was) try { File.AppendAllText(Here("xbox-start.txt"), "held=" + held.Trim() + "\n"); } catch { }
			else if (seen) { if (++quiet >= 5) { if (job != IntPtr.Zero) Limit(0); return 0; } }
			else if (DateTime.Now > until) return 1;
			Thread.Sleep(1000);
		}
	}

	static int Itch(string[] args)
	{
		string page = args.Length > 3 ? args[3].Trim('"') : "";
		Open(Regex.IsMatch(page, "^https://[A-Za-z0-9._-]+\\.itch\\.io/[A-Za-z0-9._/-]*$") ? page : "https://itch.io/my-purchases");
		return 0;
	}

	// gog <id> launch|install <folder>: games installed through GOG Galaxy start through Galaxy (their GOG SDK needs it: Shadow Warrior 2
	// crashes in GalaxyPeer64.dll when started directly, also outside Steam), then this waits while a program from the folder runs.
	// Without Galaxy the game's own primary play task starts directly.
	/// GOG games report achievements to Galaxy's service on this PC only. Without Galaxy, comet stands in for it while the game runs
	/// (backend/comet.lua writes comet.ini). The sign-in reaches it in a file that is gone once it has been read, never on a command line.
	static Process Comet()
	{
		string exe = Ini("exe", "comet.ini"), vault = Ini("signin", "comet.ini"), data = Ini("data", "comet.ini"), home = Path.GetDirectoryName(Here("x"));
		try { foreach (string old in Directory.GetDirectories(home, "comet-*")) Directory.Delete(old, true); } catch { }
		if (exe == "" || !File.Exists(exe) || Listening()) return null; // Galaxy, or another stand-in, is there already
		string box = null;
		try
		{
			Dictionary<string, object> t = Obj(Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(vault), null, DataProtectionScope.CurrentUser)));
			if (Str(t, "refresh") == "" || Str(t, "account") == "") return null; // signed out: the game runs without achievements
			Dictionary<string, object> k = new Dictionary<string, object>(), all = new Dictionary<string, object>();
			k["access_token"] = Str(t, "access"); k["refresh_token"] = Str(t, "refresh"); k["user_id"] = Str(t, "account");
			all["46899977096215655"] = k;
			box = Here("comet-" + Guid.NewGuid().ToString("N"));
			Directory.CreateDirectory(box + "\\heroic\\gog_store");
			File.WriteAllText(box + "\\heroic\\gog_store\\auth.json", new JavaScriptSerializer().Serialize(all));
			Directory.CreateDirectory(data);
			ProcessStartInfo i = new ProcessStartInfo(exe, "--from-heroic --quit --username " + Arg(Str(t, "name") == "" ? "Player" : Str(t, "name")));
			i.UseShellExecute = false; i.CreateNoWindow = true; i.WorkingDirectory = data;
			i.EnvironmentVariables["APPDATA"] = box;
			i.EnvironmentVariables["LOCALAPPDATA"] = data;
			i.EnvironmentVariables["COMET_IDLE_WAIT"] = "10";
			Process p = Process.Start(i);
			Tie(p.Id); // Steam's Stop ends it too
			for (int n = 0; n < 60 && !p.HasExited && !Listening(); n++) Thread.Sleep(100);
			// Its very first start fetches GOG's own library files (27 MB) that it hands to the game. A game that asks before they are there
			// gives up until it is started again, so it waits for them; not for long when nothing arrives (offline).
			for (int n = 0; n < 450 && !p.HasExited && !Peer(data) && (n < 80 || Directory.Exists(data + "\\comet\\redist")); n++) Thread.Sleep(100);
			return p;
		}
		catch { return null; } // never a reason for a game not to start
		finally { try { if (box != null) Directory.Delete(box, true); } catch { } }
	}
	static bool Peer(string data) { return File.Exists(data + "\\comet\\redist\\.desktop-galaxy-peer-windows.toml"); } // written last

	// A game talks to Galaxy only while Windows has a service of Galaxy's name that can be started. Without Galaxy this program stands in for
	// it: a copy of it where only administrators can write, run by Windows with next to no rights. It does nothing and ends by itself.
	class StandIn : System.ServiceProcess.ServiceBase
	{
		Timer t;
		protected override void OnStart(string[] a) { t = new Timer(delegate { Stop(); }, null, 60000, Timeout.Infinite); }
	}
	static string ServiceFile(string name) { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Steam Nativefier\\" + name + ".exe"); }
	static string ServiceIs(string name) // the command Windows has for it, "" = no such service
	{
		using (RegistryKey k = Registry.LocalMachine.OpenSubKey("SYSTEM\\CurrentControlSet\\Services\\" + name)) return k == null ? "" : (k.GetValue("ImagePath") as string ?? "?");
	}
	static int Sc(string args)
	{
		ProcessStartInfo i = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "sc.exe"), args);
		i.UseShellExecute = false; i.CreateNoWindow = true;
		using (Process p = Process.Start(i)) { p.WaitForExit(15000); return p.HasExited ? p.ExitCode : 1; }
	}
	// comet ready: fetches what comet needs before the first game. comet on|off <service>: asks Windows and does it as administrator (on!|off!);
	// the outcome is in comet-service.txt: 0 done, 1223 the user said no, 5 the service belongs to somebody else
	static int CometTool(string what, string name)
	{
		if (what == "ready")
		{
			Process p = Comet();
			try { if (p != null) p.Kill(); } catch { }
			return Peer(Ini("data", "comet.ini")) ? 0 : 1;
		}
		if (!Regex.IsMatch(name, "^[A-Za-z0-9]{6,40}$")) return 2;
		string file = ServiceFile(name), now = ServiceIs(name);
		bool ours = now.IndexOf(file, StringComparison.OrdinalIgnoreCase) >= 0;
		if (what == "on" || what == "off")
		{
			int code = 1;
			try
			{
				ProcessStartInfo i = new ProcessStartInfo(Here("gpe_store.exe"), "comet " + what + "! " + name);
				i.UseShellExecute = true; i.Verb = "runas"; i.WindowStyle = ProcessWindowStyle.Hidden;
				using (Process p = Process.Start(i)) { p.WaitForExit(); code = p.ExitCode; }
			}
			catch (System.ComponentModel.Win32Exception e) { code = e.NativeErrorCode; }
			File.WriteAllText(Here("comet-service.txt"), code.ToString());
			return code;
		}
		if (now != "" && !ours) return 5; // Galaxy's own: never touched
		if (what == "on!")
		{
			if (ours) return 0;
			Directory.CreateDirectory(Path.GetDirectoryName(file));
			File.Copy(Here("gpe_store.exe"), file, true);
			int made = Sc("create " + name + " binPath= \"\\\"" + file + "\\\" service\" start= demand obj= \"NT AUTHORITY\\LocalService\" DisplayName= \"GOG achievements without Galaxy (Steam Nativefier)\"");
			if (made == 0) made = Sc("sdset " + name + " D:(A;;CCLCSWRPWPLORC;;;WD)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;SY)"); // everyone may start it
			if (made != 0) { Sc("delete " + name); File.Delete(file); }
			return made;
		}
		if (what != "off!") return 2;
		if (ours) { Sc("stop " + name); int gone = Sc("delete " + name); if (gone != 0) return gone; }
		for (int n = 0; n < 30 && File.Exists(file); n++) try { File.Delete(file); } catch { Thread.Sleep(200); }
		try { Directory.Delete(Path.GetDirectoryName(file)); } catch { } // only when nothing else is in it
		return 0;
	}
	static bool Listening()
	{
		foreach (System.Net.IPEndPoint e in System.Net.NetworkInformation.IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners()) if (e.Port == 9977) return true;
		return false;
	}
	static string Arg(string s) { return "\"" + s.Replace("\\", "").Replace("\"", "") + "\""; }

	static int Gog(string[] args, string extra)
	{
		string id = args[1];
		string mode = args.Length > 2 ? args[2] : "launch";
		string dir = args.Length > 3 ? args[3].Trim('"') : null;
		string galaxy = GalaxyExe();
		// added before it was installed (or moved since): the folder GOG's installer or Galaxy wrote to the registry
		if (mode != "install" && (dir == null || !Directory.Exists(dir))) dir = GogFolder(id);
		if (mode == "install" || dir == null)
		{
			Open(galaxy != null ? "goggalaxy://openGameView/" + id : "https://www.gog.com/en/account");
			return 0;
		}
		string root = Path.GetFullPath(dir).TrimEnd('\\') + "\\", known = GogFolder(id);
		string ours = Ini("own." + id, "comet.ini"); // installed from here (comet.lua)
		bool own = ours != "" && string.Equals(Path.GetFullPath(ours).TrimEnd('\\') + "\\", root, StringComparison.OrdinalIgnoreCase);
		// the switch "Start GOG games without GOG Galaxy" is on, or it is a copy Galaxy has no entry for (installed by this plugin, file by file) is started directly
		if (galaxy != null && !own && Ini("direct", "comet.ini") != "1" && known != null && string.Equals(Path.GetFullPath(known).TrimEnd('\\') + "\\", root, StringComparison.OrdinalIgnoreCase))
		{
			string run = "/command=runGame /gameId=" + id + " /path=\"" + root.TrimEnd('\\') + "\"";
			if (!Detached("\"" + galaxy + "\" " + run, Path.GetDirectoryName(galaxy)))
			{
				ProcessStartInfo psi = new ProcessStartInfo(galaxy, run);
				psi.UseShellExecute = false;
				psi.WorkingDirectory = Path.GetDirectoryName(galaxy);
				Process.Start(psi).Dispose();
			}
		}
		else
		{
			string[] t = GogTask(dir, id);
			if (t == null || !File.Exists(t[0])) return 3;
			ProcessStartInfo psi = new ProcessStartInfo(t[0], (t[1] + extra).Trim());
			psi.UseShellExecute = false;
			psi.WorkingDirectory = t[2];
			Process stand = Comet();
			Process.Start(psi).Dispose();
			int how = Wait(root, 10);
			// what the game said last is on its way: a moment, then it goes
			try { if (stand != null && !stand.WaitForExit(6000)) stand.Kill(); } catch { }
			return how;
		}
		return Wait(root, 10);
	}

	// The user's own launch options stand behind ours ("epic <app> launch <ns> <item> -- -windowed"; typed in Steam's Properties the "--" may be
	// missing). Returns ours, `extra` = the user's, ready to be put behind the game's own arguments.
	static string[] Ours(string[] args, out string extra)
	{
		int i = 3, end = 3 + (args.Length > 0 && args[0] == "epic" ? 2 : 1);
		while (i < args.Length && i < end && (args[i] == "-" || !args[i].StartsWith("-"))) i++;
		StringBuilder b = new StringBuilder();
		for (int n = i; n < args.Length; n++) if (n != i || args[n] != "--") b.Append(' ').Append(Quoted(args[n]));
		extra = b.ToString();
		if (i >= args.Length) return args;
		string[] ours = new string[i];
		Array.Copy(args, ours, i);
		return ours;
	}

	[STAThread]
	static int Main(string[] args)
	{
		if (args.Length == 2 && args[0] == "close") return args[1] == "epic" ? CloseGently("EpicGamesLauncher") : 2;
		if (args.Length == 1 && args[0] == "service") { System.ServiceProcess.ServiceBase.Run(new StandIn()); return 0; }
		if (args.Length == 2 && args[0] == "layer") return XboxLayer.Layer.Check(args[1]);
		if (args.Length >= 2 && args[0] == "comet") return CometTool(args[1], args.Length > 2 ? args[2] : "GalaxyCommunication");
		string extra;
		args = Ours(args, out extra);
		if (args.Length >= 2 && args[0] == "gog") return Gog(args, extra);
		if (args.Length >= 2 && args[0] == "itch") return Itch(args);
		if (args.Length >= 2 && args[0] == "xbox") return Xbox(args, extra);
		if (args.Length < 2 || args[0] != "epic") return 2;
		string app = args[1];
		string mode = args.Length > 2 ? args[2] : "launch";
		string[] m = Epic(app);
		if (mode == "find") // Run diagnostics: where Epic's launcher has it installed. Nothing is opened
		{
			File.WriteAllText(Here("epic-find.txt"), m != null ? m[0] : "none", new UTF8Encoding(false));
			return m != null ? 0 : 4;
		}
		if (Regex.IsMatch(app, "^[A-Za-z0-9_.\\-]+$") && (mode == "check" || (m == null && mode != "install")))
		{
			int? own = EpicOwn(app, mode == "check", extra);
			if (own != null) return own.Value;
		}
		string ns = m != null && m[1] != null ? m[1] : (args.Length > 3 ? args[3] : null);
		string item = m != null && m[2] != null ? m[2] : (args.Length > 4 ? args[4] : null);
		if (ns == "-") ns = null;
		if (item == "-") item = null;
		string id = ns != null && item != null ? ns + "%3A" + item + "%3A" + app : app;
		if (m == null || mode == "install")
		{
			Open("com.epicgames.launcher://apps/" + id + "?action=install");
			return 0;
		}
		string root = Path.GetFullPath(m[0]).TrimEnd('\\') + "\\";
		Open("com.epicgames.launcher://apps/" + id + "?action=launch&silent=true");
		return Wait(root, 10);
	}
}
]==]

local function launcher_dir()
	local la = os.getenv("LOCALAPPDATA")
	return la and (la .. "\\Steam Nativefier") or nil
end

LAUNCH_SOURCE = LAUNCH_SOURCE .. require("xbox_layer").source -- Steam's overlay above Xbox games

--- The store launcher's path, compiled on first use (and again when its source changes). Returns path or nil, error.
function M.launcher()
	local dir = launcher_dir()
	if not dir then
		return nil, "LOCALAPPDATA is not set"
	end
	local exe = dir .. "\\gpe_store.exe"
	local stamp = dir .. "\\gpe_store.version"
	local mark = require("stamp")("gpe_store", LAUNCH_SOURCE)
	local f = io.open(stamp, "rb")
	local have = f and f:read("*a") or ""
	if f then
		f:close()
	end
	if have == mark and file_exists(exe) then
		return exe
	end
	logger:info("importer: building the store launcher v" .. mark .. " (have '" .. tostring(have) .. "')")
	local launcher = require("launcher")
	local ok_proc, proc = pcall(require, "proc")
	local csc = launcher.csc and launcher.csc()
	if not csc or not ok_proc then
		return file_exists(exe) and exe or nil, "the .NET Framework C# compiler (csc.exe) was not found"
	end
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs and fs.create_directories then
		pcall(fs.create_directories, dir)
	end
	local src = dir .. "\\gpe_store.cs"
	local o = io.open(src, "wb")
	if not o then
		return nil, "cannot write " .. src
	end
	o:write(LAUNCH_SOURCE)
	o:close()
	local tmp = dir .. "\\gpe_store.new.exe"
	os.remove(tmp)
	proc.run_wait('"' .. csc:gsub("/", "\\") .. '" /nologo /target:winexe /optimize+ /r:System.Management.dll /r:System.Security.dll /r:System.ServiceProcess.dll /r:System.Web.Extensions.dll /out:"' .. tmp .. '" "' .. src .. '"', 60000)
	if not file_exists(tmp) then
		logger:warn("importer: the store launcher did not compile")
		return file_exists(exe) and exe or nil, "the store launcher did not compile"
	end
	os.remove(exe) -- fails while a game started through it runs: the old one is kept until next time
	if not os.rename(tmp, exe) then
		os.remove(tmp)
		return file_exists(exe) and exe or nil, "the store launcher is in use"
	end
	local w = io.open(stamp, "wb")
	if w then
		w:write(mark)
		w:close()
	end
	return exe
end

--- Shortcuts start the launcher on their own, so after a plugin update it has to be made anew without being asked for. Only where it is in use.
--- check: only says whether it is up to date (true also when there is none).
function M.refresh_launcher(check)
	local dir = launcher_dir()
	if not dir or not file_exists(dir .. "\\gpe_store.exe") then
		return true
	end
	if not check then
		return M.launcher() ~= nil
	end
	local f = io.open(dir .. "\\gpe_store.version", "rb")
	local have = f and f:read("*a") or ""
	if f then
		f:close()
	end
	return have == require("stamp")("gpe_store", LAUNCH_SOURCE)
end

--- Opens the store's install page for an owned game (Epic: the launcher's Install dialog).
function M.install(store, app, ns, item)
	if (store ~= "epic" and store ~= "gog" and store ~= "xbox") or not tostring(app or ""):match("^[%w%-_%.]+$") then
		return false, "unsupported"
	end
	local exe, err = M.launcher()
	if not exe then
		return false, err
	end
	local function arg(v)
		v = tostring(v or "")
		return v:match("^[%w%-_%.]+$") and v or "-"
	end
	local ok, proc = pcall(require, "proc")
	if not ok then
		return false, "cannot start programs"
	end
	local args = store ~= "epic" and (store .. " " .. app .. " install") or ("epic " .. app .. " install " .. arg(ns) .. " " .. arg(item))
	return proc.spawn_detached('"' .. exe .. '" ' .. args) and true or false
end

return M
