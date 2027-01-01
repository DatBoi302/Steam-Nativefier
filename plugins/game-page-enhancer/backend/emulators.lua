--[[
	Achievement-emulator configuration for non-Steam games.

	What this module does: finds the emulator files a game ships with (gbe_fork / Goldberg, CODEX / RUNE, ALI213, SKIDROW, OnlineFix,
	cream_api), reads them, plans and applies a user profile (name, SteamID, language, overlay, offline, achievement popups, save
	folder) line by line, keeps a backup of every file it ever changes, and can undo, tidy (strip comments) and diagnose.

	Rules that keep it safe:
	  * only files with a known emulator name are ever read or written (see ALLOWED), never anything else in a game folder;
	  * the first change to a file copies it to `<file>.gpe-bak` (never overwritten afterwards, so it is always the true original);
	    a file this module creates is recorded as "created" so Undo removes it again; every backup is listed in a manifest too;
	  * INI files are edited in place (comments, order, spacing, line endings and the BOM are kept);
	  * it never touches DLC lists / unlock switches, hashes, or the [Crack] section, and it does not replace or install DLLs.

	Lua notes (this build): no bit operators, no `utf8`; every disk call is pcall'd; nothing here may raise out of an RPC.
]]

local json       = require("json")
local logger     = require("logger")
local millennium = require("millennium")
local Store      = require("store")

local ok_fs, fs = pcall(require, "fs")

local M = {}

local BAK = ".gpe-bak"
local paths = require("paths")
local PLUGIN_DIR = paths.DATA
local GBE_DIR = paths.tool("gbe_fork")
local manifest = Store.new(paths.data("emulator_backups.json"))

-- os.execute starts cmd.exe with a console window that flashes (or stays, with its "press any key"): commands go through CreateProcessW with
-- CREATE_NO_WINDOW instead (proc.lua). True when the command exited with 0.
local ok_proc, proc_mod = pcall(require, "proc")
local function hidden_cmd(cmd, wait_ms)
	if ok_proc and type(proc_mod) == "table" and proc_mod.run_wait then
		local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
		local ran, code = proc_mod.run_wait('"' .. comspec .. '" /c ' .. cmd, wait_ms or 120000)
		if ran then
			return code == 0
		end
	end
	local r = os.execute(cmd)
	if type(r) == "number" then
		return r == 0
	end
	return r == true
end

-- --------------------------------------------------------------------------------------------------------------------------
-- small helpers
-- --------------------------------------------------------------------------------------------------------------------------

local function norm(p)
	return (tostring(p or ""):gsub("\\", "/"):gsub("/+", "/"))
end

local function trim(s)
	return (tostring(s):gsub("^%s+", ""):gsub("%s+$", ""))
end

local function basename(p)
	return (norm(p):match("([^/]+)$")) or ""
end

local function dirname(p)
	return (norm(p):match("^(.*)/[^/]*$")) or ""
end

local function exists(p)
	local ok, r = pcall(fs.exists, p)
	return ok and r and true or false
end

local function list(dir)
	if not ok_fs then
		return {}, false
	end
	local ok, entries = pcall(fs.list, dir)
	return (ok and type(entries) == "table") and entries or {}, ok and true or false
end

local function read_bytes(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local b = f:read("*a")
	f:close()
	return b
end

local function write_bytes(path, bytes)
	local f, err = io.open(path, "wb")
	if not f then
		return false, tostring(err)
	end
	local ok, werr = f:write(bytes)
	f:close()
	if not ok then
		return false, tostring(werr)
	end
	return read_bytes(path) == bytes, "verify failed"
end

--- The same, but what is there stays whole until the new one is (a full drive must not empty the only copy).
local function swap_bytes(path, bytes)
	local ok, err = write_bytes(path .. ".gpe-new", bytes)
	if ok then
		local old = path .. ".gpe-old"
		os.remove(old)
		local had = os.rename(path, old)
		ok, err = os.rename(path .. ".gpe-new", path)
		if had then
			if ok then
				os.remove(old)
			else
				os.rename(old, path)
			end
		end
	end
	if not ok then
		os.remove(path .. ".gpe-new")
	end
	return ok and true or false, err
end

--- Names (lower case) of the only files this module reads or writes.
local ALLOWED = {}
for _, n in ipairs({
	"configs.user.ini", "configs.main.ini", "configs.app.ini", "configs.overlay.ini",
	"steam_emu.ini", "steamconfig.ini", "ali213.ini", "steam_api.ini", "onlinefix.ini", "cream_api.ini",
	"force_account_name.txt", "force_language.txt", "force_steamid.txt", "force_listen_port.txt",
	"offline.txt", "disable_networking.txt", "disable_overlay.txt",
	"account_name.txt", "language.txt", "user_steam_id.txt", "steam_appid.txt",
	"account_avatar.jpg", "account_avatar.png", "steam_interfaces.txt", "stats.json",
}) do
	ALLOWED[n] = true
end

local function allowed(path)
	local p = norm(path)
	if p:find("..", 1, true) or p == "" or not (p:match("^%a:/") or p:match("^//")) then
		return false
	end
	return ALLOWED[basename(p):lower()] == true
end

--- The two steam_api DLLs of a gbe install: replaced by M.replace_dll, put back by Undo (the only DLLs this module touches).
local function dll_name(path)
	local p = norm(path)
	if p:find("..", 1, true) or not (p:match("^%a:/") or p:match("^//")) then
		return false
	end
	local n = basename(p):lower()
	return n == "steam_api.dll" or n == "steam_api64.dll"
end

local content_mark -- defined with the list code below

--- `<game>/steam_settings/achievements.json` that this module itself wrote (recorded in the manifest): only Undo may touch it.
local function created_json(path)
	local p = norm(path)
	if p:find("..", 1, true) or basename(p):lower() ~= "achievements.json" or basename(p:gsub("/[^/]*$", "")):lower() ~= "steam_settings" then
		return false
	end
	local rec = manifest:get(p, nil)
	return type(rec) == "table" and rec.created == true
end

-- --------------------------------------------------------------------------------------------------------------------------
-- INI documents (line preserving)
-- --------------------------------------------------------------------------------------------------------------------------

local function split_lines(text)
	local lines, pos, n = {}, 1, #text
	while pos <= n do
		local s, e = text:find("\r?\n", pos)
		if not s then
			lines[#lines + 1] = text:sub(pos)
			break
		end
		lines[#lines + 1] = text:sub(pos, s - 1)
		pos = e + 1
	end
	return lines
end

--- UTF-16LE text that is plain ASCII -> bytes of that text (nil when it holds anything else).
local function utf16_to_ascii(b)
	local out = {}
	for i = 3, #b - 1, 2 do
		if b:byte(i + 1) ~= 0 then
			return nil
		end
		out[#out + 1] = string.char(b:byte(i))
	end
	return table.concat(out)
end

local function ascii_to_utf16(s)
	return "\255\254" .. (s:gsub(".", function(c)
		return c .. "\0"
	end))
end

--- @return table|nil doc, string|nil err
local function parse_ini(bytes)
	local doc = { bom = "", utf16 = false, nl = "\r\n", trail = true, lines = {} }
	local text = bytes
	if bytes:sub(1, 2) == "\255\254" then
		text = utf16_to_ascii(bytes)
		if not text then
			return nil, "UTF-16 file with non-ASCII text"
		end
		doc.utf16 = true
	elseif bytes:sub(1, 3) == "\239\187\191" then
		doc.bom = "\239\187\191"
		text = bytes:sub(4)
	elseif bytes:find("\0", 1, true) then
		return nil, "not a text file"
	end
	if text:find("\r\n", 1, true) then
		doc.nl = "\r\n"
	elseif text:find("\n", 1, true) then
		doc.nl = "\n"
	end
	doc.trail = text == "" or text:sub(-1) == "\n"
	local sec = ""
	for _, raw in ipairs(split_lines(text)) do
		local line = { raw = raw }
		local head = raw:match("^%s*%[(.-)%]%s*$")
		if raw:match("^%s*$") then
			line.t = "blank"
		elseif raw:match("^%s*[;#]") then
			line.t = "comment"
		elseif head then
			line.t = "sec"
			sec = head
			line.sec = head
		else
			local pre, key, mid, post_eq, val, tail = raw:match("^(%s*)([^=]-)(%s*)=(%s*)(.-)(%s*)$")
			if key and key ~= "" then
				line.t = "kv"
				line.sec, line.key, line.val = sec, key, val
				line.pre, line.mid, line.sp, line.tail = pre, mid, post_eq, tail
			else
				line.t = "raw"
			end
		end
		line.sec = line.sec or sec
		doc.lines[#doc.lines + 1] = line
	end
	return doc
end

local function render_line(l)
	if l.t == "kv" and l.dirty then
		return l.pre .. l.key .. l.mid .. "=" .. l.sp .. l.val .. l.tail
	end
	return l.raw
end

local function serialize_ini(doc)
	local out = {}
	for _, l in ipairs(doc.lines) do
		out[#out + 1] = render_line(l)
	end
	local text = table.concat(out, doc.nl) .. ((doc.trail and #out > 0) and doc.nl or "")
	if doc.utf16 then
		return ascii_to_utf16(text)
	end
	return doc.bom .. text
end

local function ieq(a, b)
	return tostring(a):lower() == tostring(b):lower()
end

local function ini_find(doc, sec, key)
	for _, l in ipairs(doc.lines) do
		if l.t == "kv" and ieq(l.sec, sec) and ieq(l.key, key) then
			return l
		end
	end
end

local function ini_get(doc, sec, key)
	local l = ini_find(doc, sec, key)
	return l and l.val or nil
end

local function ini_set(doc, sec, key, value)
	local l = ini_find(doc, sec, key)
	if l then
		l.val = value
		l.dirty = true
		return
	end
	local new = { t = "kv", sec = sec, key = key, val = value, pre = "", mid = " ", sp = " ", tail = "", dirty = true, raw = "" }
	local last_in_sec, sec_header
	for i, ln in ipairs(doc.lines) do
		if ln.t == "sec" and ieq(ln.sec, sec) then
			sec_header = i
			last_in_sec = i
		elseif sec_header and ln.t == "sec" then
			break
		elseif sec_header and ln.t == "kv" then
			last_in_sec = i
		end
	end
	if last_in_sec then
		table.insert(doc.lines, last_in_sec + 1, new)
	else
		local n = #doc.lines
		if n > 0 and doc.lines[n].t ~= "blank" then
			doc.lines[#doc.lines + 1] = { t = "blank", raw = "", sec = "" }
		end
		doc.lines[#doc.lines + 1] = { t = "sec", sec = sec, raw = "[" .. sec .. "]" }
		doc.lines[#doc.lines + 1] = new
	end
	doc.trail = true
end

--- Removes a key line (the setting goes back to the emulator's built-in default). True when something was removed.
local function ini_unset(doc, sec, key)
	local target = ini_find(doc, sec, key)
	if not target then
		return false
	end
	for i, ln in ipairs(doc.lines) do
		if ln == target then
			table.remove(doc.lines, i)
			doc.trail = true
			return true
		end
	end
	return false
end

local function load_ini(path)
	local bytes = read_bytes(path)
	if not bytes then
		return nil, "could not read " .. basename(path)
	end
	return parse_ini(bytes)
end

-- --------------------------------------------------------------------------------------------------------------------------
-- backups
-- --------------------------------------------------------------------------------------------------------------------------

--- Copies `path` to `<path>.gpe-bak` the first time only. Returns true when a backup exists afterwards.
local function ensure_backup(path)
	local bak = path .. BAK
	if exists(bak) then
		return true
	end
	-- a file this module created has no original to keep: Undo removes it (a backup of our own file would "restore" it instead)
	local made = manifest:get(norm(path), nil)
	if type(made) == "table" and made.created == true then
		return true
	end
	local bytes = read_bytes(path)
	if not bytes then
		return false
	end
	local ok = swap_bytes(bak, bytes) -- half a copy must never pass for the original
	if ok then
		manifest:set(norm(path), { at = os.time(), size = #bytes, created = false })
	end
	return ok
end

local function note_created(path)
	manifest:set(norm(path), { at = os.time(), size = 0, created = true })
end

-- --------------------------------------------------------------------------------------------------------------------------
-- finding emulator files
-- --------------------------------------------------------------------------------------------------------------------------

local SKIP_DIRS = {
	data = true, content = true, paks = true, assets = true, streamingassets = true, managed = true, locale = true, movies = true,
	videos = true, shadercache = true, gamedata = true, workshop = true, mods = true, saves = true, logs = true, screenshots = true, music = true, sounds = true, audio = true, textures = true,
	localization = true, languages = true, achievement_images = true, images = true, fonts = true, controller = true, ["il2cpp_data"] = true,
}
local MAX_DEPTH, MAX_NODES, MAX_HINT_DEPTH = 5, 9000, 9

-- fs.list raises a C++ exception on some folders (a file name it cannot convert, e.g. in MudRunner's): for those the files that matter
-- are looked up by name instead
local PROBE = { "steam_settings", "steam_api.dll", "steam_api64.dll", "steam_appid.txt", "steam_interfaces.txt" }
for name in pairs(ALLOWED) do
	PROBE[#PROBE + 1] = name
end

local function probe(dir)
	local names = {}
	for _, n in ipairs(PROBE) do
		if exists(dir .. "/" .. n) then
			names[n:lower()] = n
		end
	end
	return names
end

--- Walks a game folder breadth first (the shallow folders where emulators live are always reached before a huge mod / content tree
--- can use up the budget); returns { [abs dir] = { lower name -> real name } } for every folder visited.
local function walk(root)
	local found, nodes = {}, 0
	root = norm(root):gsub("/$", "")
	local queue, head = { { root, 0, false } }, 1
	while head <= #queue do
		local dir, depth, hint = queue[head][1], queue[head][2], queue[head][3]
		head = head + 1
		local names = {}
		local entries, listed = list(dir)
		if not listed then
			names = probe(dir)
			entries = {}
		end
		for _, e in ipairs(entries) do
			nodes = nodes + 1
			local name = tostring(e.name)
			local lower = name:lower()
			names[lower] = name
			if e.is_directory and (depth < MAX_DEPTH or (hint and depth < MAX_HINT_DEPTH)) and (not SKIP_DIRS[lower] or lower == "steam_settings") then

				-- Unreal Engine games keep the Steam API far down (Engine/Binaries/ThirdParty/Steamworks/Steamv161/Win64, ...redistributable_bin/win64):
				-- below a folder that looks Steam related the walk may go deeper
				local hinted = hint or lower:find("steam", 1, true) ~= nil or lower == "thirdparty" or lower == "redistributable_bin"
				queue[#queue + 1] = { dir .. "/" .. name, depth + 1, hinted }
			end
		end
		found[dir] = names
		if nodes > MAX_NODES then
			break
		end
	end
	return found
end

local FAMILY_LABEL = {
	gbe = "steam_settings", codex = "steam_emu.ini", ali213 = "SteamConfig.ini", skidrow = "steam_api.ini", onlinefix = "Online patch", cream = "DLC unlocker",
}

local LOOSE = {
	"force_account_name.txt", "force_language.txt", "force_steamid.txt", "force_listen_port.txt", "offline.txt", "disable_networking.txt",
	"disable_overlay.txt",
}

local function file_entry(role, path)
	return { role = role, path = path, name = basename(path), backup = exists(path .. BAK) }
end

--- Finds the emulator installs under a game folder.
local function detect(root)
	root = norm(root):gsub("/$", "")
	local tree = walk(root)
	local installs = {}
	local function rel(dir)
		local r = dir:sub(#root + 2)
		return r == "" and "." or r
	end
	for dir, names in pairs(tree) do
		-- gbe_fork / Goldberg: a steam_settings folder, the game's emulated DLL sits in its parent
		if names["steam_settings"] then
			local ss = dir .. "/" .. names["steam_settings"]
			local inner = {}
			for _, e in ipairs(list(ss)) do
				inner[tostring(e.name):lower()] = tostring(e.name)
			end
			local inst = { family = "gbe", dir = dir, rel = rel(dir), settings = ss, files = {}, loose = {} }
			for _, pair in ipairs({ { "user", "configs.user.ini" }, { "main", "configs.main.ini" }, { "overlay", "configs.overlay.ini" }, { "app", "configs.app.ini" } }) do
				local role, fname = pair[1], pair[2]
				if inner[fname] then
					inst.files[#inst.files + 1] = file_entry(role, ss .. "/" .. inner[fname])
				end
			end
			for _, fname in ipairs(LOOSE) do
				if inner[fname] then
					inst.loose[#inst.loose + 1] = file_entry(fname, ss .. "/" .. inner[fname])
				end
			end
			-- the original Goldberg keeps its one-line files in steam_settings/settings
			local sd = inner["settings"]
			if sd then
				local sdir = ss .. "/" .. sd
				for _, e in ipairs(list(sdir)) do
					local ln = tostring(e.name):lower()
					if ln == "account_name.txt" or ln == "language.txt" or ln == "user_steam_id.txt" then
						inst.loose[#inst.loose + 1] = file_entry(ln, sdir .. "/" .. tostring(e.name))
					end
				end
			end
			if inner["steam_appid.txt"] then
				inst.appid_file = ss .. "/" .. inner["steam_appid.txt"]
			elseif names["steam_appid.txt"] then
				inst.appid_file = dir .. "/" .. names["steam_appid.txt"]
			end
			inst.has_achievements = inner["achievements.json"] ~= nil
			inst.has_stats = inner["stats.json"] ~= nil
			inst.has_interfaces = inner["steam_interfaces.txt"] ~= nil or names["steam_interfaces.txt"] ~= nil
			local dll64, dll32 = names["steam_api64.dll"], names["steam_api.dll"]
			inst.dll = dll64 and (dir .. "/" .. dll64) or (dll32 and (dir .. "/" .. dll32)) or nil
			-- loader layout: no steam_api DLL here, but gbe's steamclient DLL + its ini, and a loader exe that starts the real game (often one
			-- folder down, which may carry a steam_api DLL and a steam_settings of its own)
			local sc = names["steamclient64.dll"] or names["steamclient.dll"]
			if not inst.dll and sc then
				inst.dll = dir .. "/" .. sc
				local ini = names["steamclient64.ini"] or names["steamclient.ini"]
				local target, start_in
				for _, l in ipairs(ini and split_lines(read_bytes(dir .. "/" .. ini) or "") or {}) do
					local k, v = tostring(l):match("^%s*([%w_]+)%s*=%s*(.-)%s*$")
					if k and k:lower() == "target" then
						target = v
					elseif k and k:lower() == "startin" then
						start_in = v
					end
				end
				inst.loader = { dll = inst.dll, ini = ini and (dir .. "/" .. ini) or nil, target = target, start_in = start_in }
				if target and target ~= "" then
					local sub = (start_in and start_in ~= "") and (norm(start_in):gsub("^%./", "") .. "/") or ""
					inst.loader.game_exe = dir .. "/" .. sub .. norm(target)
				end
			end
			installs[#installs + 1] = inst
		end
		-- the single-file emulators
		for lname, spec in pairs({
			["steam_emu.ini"] = { "codex", "ini" }, ["steamconfig.ini"] = { "ali213", "ini" }, ["ali213.ini"] = { "ali213", "ini" },
			["steam_api.ini"] = { "skidrow", "ini" }, ["onlinefix.ini"] = { "onlinefix", "ini" }, ["cream_api.ini"] = { "cream", "ini" },
		}) do
			if names[lname] and not (spec[1] == "ali213" and names["steamconfig.ini"] and lname == "ali213.ini") then
				local inst = { family = spec[1], dir = dir, rel = rel(dir), files = { file_entry("main", dir .. "/" .. names[lname]) }, loose = {} }
				local dll64, dll32 = names["steam_api64.dll"], names["steam_api.dll"]
				inst.dll = dll64 and (dir .. "/" .. dll64) or (dll32 and (dir .. "/" .. dll32)) or nil
				installs[#installs + 1] = inst
			end
		end
	end
	table.sort(installs, function(a, b)
		return a.dir < b.dir
	end)
	return installs
end

-- --------------------------------------------------------------------------------------------------------------------------
-- what each emulator calls things: profile setting -> where it lives
-- --------------------------------------------------------------------------------------------------------------------------

-- ini targets: { role, section, key, kind }. kind: "text" copies the value, "bool10" writes 1 / 0, "booltf" writes true / false,
-- "invert10" is bool10 reversed (a "disable_*" switch), "accountid" the 32-bit part of the SteamID.
local MAP = {
	gbe = {
		username = { { "user", "user::general", "account_name", "text" }, { "main", "main::general", "account_name", "text", "only_if_present" } },
		steamid = { { "user", "user::general", "account_steamid", "text" }, { "main", "main::general", "account_steamid", "text", "only_if_present" } },
		language = { { "user", "user::general", "language", "text" }, { "main", "main::general", "language", "text", "only_if_present" } },
		overlay = { { "overlay", "overlay::general", "enable_experimental_overlay", "bool10", "only_if_present" } },
		offline = { { "main", "main::connectivity", "offline", "bool10" } },
		popups = { { "overlay", "overlay::general", "disable_achievement_notification", "invert10" } },
		saves = { { "user", "user::saves", "saves_folder_name", "text" } },
	},
	codex = {
		username = { { "main", "Settings", "UserName", "text" } },
		language = { { "main", "Settings", "Language", "text" } },
		overlay = { { "main", "Settings", "Overlays", "bool10" } },
		offline = { { "main", "Settings", "Offline", "bool10" } },
	},
	ali213 = {
		username = { { "main", "Settings", "PlayerName", "text" } },
		language = { { "main", "Settings", "Language", "text" } },
	},
	skidrow = {
		username = { { "main", "GameSettings", "UserName", "text" } },
		steamid = { { "main", "GameSettings", "AccountId", "accountid" } },
		language = { { "main", "GameSettings", "Language", "text" } },
		offline = { { "main", "GameSettings", "Offline", "bool10" } },
	},
	onlinefix = {
		language = { { "main", "Main", "Language", "text" } },
	},
	cream = {},
}
-- VOICES38's "SteamLAN" (Ace Combat 8) reads a steam_api.ini too, with other sections. It has no code for unlocks: "earned?" is always answered with
-- no and nothing is written (read from its DLL, 2026-12-31).
local MAP_LAN = {
	username = { { "main", "User", "UserName", "text" } },
	language = { { "main", "Game", "Language", "text" } },
}
local function is_lan(inst, docs)
	local d = docs and docs.main
	if inst.lan == nil and inst.family == "skidrow" and d then
		inst.lan = ini_get(d, "Game", "AppID") ~= nil and ini_get(d, "LAN", "DiscoveryPort") ~= nil
	end
	return inst.lan == true
end

-- one-line files next to a gbe install (old Goldberg and `force_*` overrides): setting -> file names that, when present, carry it
local MAP_LOOSE = {
	username = { "force_account_name.txt", "account_name.txt" },
	steamid = { "force_steamid.txt", "user_steam_id.txt" },
	language = { "force_language.txt", "language.txt" },
}

local function find_file(inst, role)
	for _, f in ipairs(inst.files) do
		if f.role == role then
			return f
		end
	end
end

local function find_loose(inst, name)
	for _, f in ipairs(inst.loose) do
		if f.role == name then
			return f
		end
	end
end

local function to_flag(v)
	local s = tostring(v):lower()
	return s == "1" or s == "true" or s == "yes" or s == "on"
end

local function read_values(inst)
	local vals = {}
	local docs = {}
	local function doc(role)
		if docs[role] == nil then
			local f = find_file(inst, role)
			local d = f and load_ini(f.path)
			docs[role] = d or false
		end
		return docs[role] or nil
	end
	doc("main")
	local map = is_lan(inst, docs) and MAP_LAN or MAP[inst.family] or {}
	for setting, targets in pairs(map) do
		for _, t in ipairs(targets) do
			local d = doc(t[1])
			local v = d and ini_get(d, t[2], t[3])
			if v ~= nil and vals[setting] == nil then
				if t[4] == "bool10" then
					vals[setting] = to_flag(v)
				elseif t[4] == "invert10" then
					vals[setting] = not to_flag(v)
				else
					vals[setting] = v
				end
			end
		end
	end
	if inst.family == "gbe" then
		for setting, names in pairs(MAP_LOOSE) do
			if vals[setting] == nil then
				for _, n in ipairs(names) do
					local f = find_loose(inst, n)
					local b = f and read_bytes(f.path)
					if b then
						vals[setting] = trim(b)
						break
					end
				end
			end
		end
		if vals.offline == nil and find_loose(inst, "offline.txt") then
			vals.offline = true
		end
		if vals.overlay == nil and find_loose(inst, "disable_overlay.txt") then
			vals.overlay = false
		end
	end
	if inst.family == "codex" then
		local d = doc("main")
		local v = d and ini_get(d, "Settings", "AppId")
		if v and trim(v) ~= "" then
			vals.appid = trim(v)
		end
	end
	if inst.family == "gbe" and inst.appid_file then
		local b = read_bytes(inst.appid_file)
		vals.appid = b and trim(b) or nil
	end
	return vals, docs
end

-- --------------------------------------------------------------------------------------------------------------------------
-- DLL bitness (PE header), used by the doctor
-- --------------------------------------------------------------------------------------------------------------------------

local function le(b, i, n)
	local v = 0
	for k = n, 1, -1 do
		v = v * 256 + (b:byte(i + k - 1) or 0)
	end
	return v
end

--- Bitness (64 / 32) and link time (epoch seconds) of a PE file, read from its header only.
local function pe_info(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local head = f:read(64)
	if not head or head:sub(1, 2) ~= "MZ" then
		f:close()
		return nil
	end
	local off = le(head, 61, 4)
	f:seek("set", off)
	local pe = f:read(12)
	f:close()
	if not pe or #pe < 12 or pe:sub(1, 4) ~= "PE\0\0" then
		return nil
	end
	local machine = le(pe, 5, 2)
	local bits = (machine == 0x8664 and 64) or (machine == 0x14c and 32) or nil
	local built = le(pe, 9, 4)
	return bits, (built > 0 and built or nil)
end

--- Does the exe carry a SteamStub wrapper (Steam's copy protection, a `.bind` section)? Such a game refuses to start without Steam itself unless the
--- exe is unpacked first; no steam_api replacement helps. Reads the section table only.
local function has_steam_stub(path)
	local f = path and path ~= "" and io.open(path, "rb")
	if not f then
		return false
	end
	local head = f:read(64)
	if not head or head:sub(1, 2) ~= "MZ" then
		f:close()
		return false
	end
	f:seek("set", le(head, 61, 4))
	local pe = f:read(24)
	if not pe or #pe < 24 or pe:sub(1, 4) ~= "PE\0\0" then
		f:close()
		return false
	end
	local n, opt = le(pe, 7, 2), le(pe, 21, 2)
	f:seek("cur", opt)
	local found = false
	for _ = 1, math.min(n, 40) do
		local sec = f:read(40)
		if not sec or #sec < 40 then
			break
		end
		if sec:sub(1, 5) == ".bind" then
			found = true
			break
		end
	end
	f:close()
	return found
end

local function pe_bits(path)
	local bits = pe_info(path)
	return bits
end

-- --------------------------------------------------------------------------------------------------------------------------
-- public API (called from rpc_functions.lua)
-- --------------------------------------------------------------------------------------------------------------------------

-- ---- which emulator is the DLL? ------------------------------------------------------------------------------------------------
-- gbe_fork's DLL carries its own folder / project names ("steam_settings", "gbe_fork"); Valve's original is a small Valve-signed DLL;
-- anything else is some other emulator's (CODEX / RUNE / ALI213 ... DLLs hold no readable name of their config file). Measured on 254 DLLs
-- of one library: 123 gbe, 114 Valve-signed (92 of them under 700 KB = the original), 17 others without the signer.
local dll_cache = {}

--- "gbe" | "steam" (Valve's original) | "other" | nil (could not be read), and for "gbe" its `variant`: "gse" (gbe_fork: saves to `GSE Saves`) or
--- "goldberg" (the older Goldberg builds, no "gbe_fork" inside: saves to `Goldberg SteamEmu Saves`). Cached per file (path, size, write time).
local function dll_kind(path)
	if not path or not ok_fs then
		return nil
	end
	local okt, t = pcall(fs.last_write_time, path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local size = f:seek("end") or 0
	local key = norm(path) .. "|" .. size .. "|" .. tostring(okt and t or 0)
	local hit = dll_cache[key]
	if hit then
		f:close()
		return hit[1], hit[2]
	end
	local kind, variant
	if size > 0 and size <= 60 * 1024 * 1024 then
		f:seek("set", 0)
		local data = f:read("*a")
		if data then
			if data:find("gbe_fork", 1, true) then
				kind, variant = "gbe", "gse"
			elseif data:find("steam_settings", 1, true) then
				kind, variant = "gbe", (data:find("GSE Saves", 1, true) and "gse" or "goldberg")
			elseif size < 700 * 1024 and (data:find("Valve", 1, true) or data:find("V\0a\0l\0v\0e\0", 1, true)) then
				kind = "steam"
			else
				kind = "other"
			end
		end
	end
	f:close()
	dll_cache[key] = { kind, variant }
	return kind, variant
end

local KIND_LABEL = { gbe = "the plugin's emulator", steam = "Steam's original", other = "another emulator's" }

local PLACEHOLDER = { "path/relative/to/dll", "folder_where_steam_api_is" }

local function has_placeholder(v)
	local s = tostring(v or ""):lower()
	for _, p in ipairs(PLACEHOLDER) do
		if s:find(p, 1, true) then
			return true
		end
	end
	return false
end

-- ---- steam_interfaces.txt ---------------------------------------------------------------------------------------------------------
-- gbe_fork's own generator (tools/generate_interfaces) ported: it scans the ORIGINAL steam_api DLL for the interface version strings the game's
-- Steamworks SDK knows, in this order; of several SteamClient versions only 017 stays when it is among them.
local IFACE_PATTERNS = {
	"STEAMAPPS_INTERFACE_VERSION", "SteamApps", "STEAMAPPLIST_INTERFACE_VERSION", "STEAMAPPTICKET_INTERFACE_VERSION", "SteamClient",
	"=STEAMCONTROLLER_INTERFACE_VERSION", "SteamController", "SteamFriends", "SteamGameServerStats", "SteamGameCoordinator", "SteamGameServer",
	"STEAMHTMLSURFACE_INTERFACE_VERSION_", "STEAMHTTP_INTERFACE_VERSION", "SteamInput", "STEAMINVENTORY_INTERFACE_V", "SteamMatchMakingServers",
	"SteamMatchMaking", "SteamMatchGameSearch", "SteamParties", "STEAMMUSIC_INTERFACE_VERSION", "STEAMMUSICREMOTE_INTERFACE_VERSION",
	"SteamNetworkingMessages", "SteamNetworkingSockets", "SteamNetworkingUtils", "SteamNetworking", "STEAMPARENTALSETTINGS_INTERFACE_VERSION",
	"STEAMREMOTEPLAY_INTERFACE_VERSION", "STEAMREMOTESTORAGE_INTERFACE_VERSION", "STEAMSCREENSHOTS_INTERFACE_VERSION", "STEAMTIMELINE_INTERFACE_V",
	"STEAMUGC_INTERFACE_VERSION", "SteamUser", "STEAMUSERSTATS_INTERFACE_VERSION", "SteamUtils", "STEAMVIDEO_INTERFACE_V",
	"STEAMUNIFIEDMESSAGES_INTERFACE_VERSION", "SteamMasterServerUpdater",
}

--- The interface list of an original steam_api DLL as the text of steam_interfaces.txt, and how many lines it has (nil when nothing is found).
local function interfaces_text(dll_path)
	local data = read_bytes(dll_path)
	if not data or #data > 4 * 1024 * 1024 then
		return nil
	end
	local lines, seen = {}, {}
	local function add(s)
		if not seen[s] then
			seen[s] = true
			lines[#lines + 1] = s
		end
	end
	for _, p in ipairs(IFACE_PATTERNS) do
		if p:sub(1, 1) == "=" then
			local lit = p:sub(2)
			if data:find(lit, 1, true) then
				add(lit)
			end
		else
			local found, has17 = {}, false
			for m in data:gmatch(p .. "%d+") do
				found[#found + 1] = m
				if m == "SteamClient017" then
					has17 = true
				end
			end
			for _, m in ipairs(found) do
				if p ~= "SteamClient" or not has17 or #found == 1 or m == "SteamClient017" then
					add(m)
				end
			end
		end
	end
	if #lines == 0 then
		return nil
	end
	return table.concat(lines, "\r\n") .. "\r\n", #lines
end

local ORIGINAL_SUFFIX = { ".gpe-bak", ".bak", ".orig", ".original", ".rne", ".zei", ".goldberg" }

--- A Valve-signed original of the steam_api DLL `dll` (the live one): the DLL itself when it still is the original, else a backup beside it.
local function original_dll(dll)
	local dir, base = dirname(dll), basename(dll)
	local stem = base:gsub("%.dll$", "")
	local function valve(p)
		return exists(p) and dll_kind(p) == "steam"
	end
	if valve(dll) then
		return dll
	end
	for _, suf in ipairs(ORIGINAL_SUFFIX) do
		for _, name in ipairs({ base .. suf, stem .. suf }) do
			local p = dir .. "/" .. name
			if valve(p) then
				return p
			end
		end
	end
	return nil
end

--- Every value of an install's ini files, for the comparison with the profile: { [file name] = { ["section|key"] = value } }, all names lower case.
local function ini_values(inst, docs)
	local out
	for _, f in ipairs(inst.files) do
		local d = docs[f.role] or load_ini(f.path)
		if d then
			local t = {}
			for _, l in ipairs(d.lines) do
				if l.t == "kv" then
					t[(tostring(l.sec) .. "|" .. tostring(l.key)):lower()] = l.val
				end
			end
			out = out or {}
			out[basename(f.path):lower()] = t
		end
	end
	return out
end

--- The config files a profile may create: an install our own setup makes starts with `steam_appid.txt` alone, and a repack often has none either, so
--- there was nothing to write the profile into. Only for the build that reads them (the old one has one-line files), and not the overlay's: a
--- profile does not switch the overlay on in a game that has none.
local CREATABLE = { { "user", "configs.user.ini" }, { "main", "configs.main.ini" } }
local function missing_files(inst)
	local out = {}
	if FAMILY_LABEL[inst.family] ~= "steam_settings" or not inst.settings or not inst.dll then
		return out
	end
	local ok, _, variant = pcall(dll_kind, inst.dll)
	if ok and variant == "gse" then
		for _, c in ipairs(CREATABLE) do
			if not find_file(inst, c[1]) then
				out[#out + 1] = { role = c[1], path = norm(inst.settings) .. "/" .. c[2], name = c[2], backup = false }
			end
		end
	end
	return out
end

local function summarize(game_dir, inst, opts)
	local vals, docs = read_values(inst)
	local out = {
		family = inst.family,
		label = FAMILY_LABEL[inst.family],
		lan = inst.lan or nil,
		dir = inst.dir,
		rel = inst.rel,
		settings = inst.settings,
		files = inst.files,
		loose = inst.loose,
		values = vals,
		has_achievements = inst.has_achievements,
		has_stats = inst.has_stats,
		has_interfaces = inst.has_interfaces,
		-- the avatar in steam_settings: "steam" (made from the user's Steam picture) | "file" (any other) | "none"; the profile compares against it
		avatar = (inst.family == "gbe" and inst.settings) and (function()
			local okA, a = pcall(M.avatar_info, inst.settings)
			return (okA and type(a) == "table" and a.exists) and (a.source or "file") or "none"
		end)() or nil,
		dll = inst.dll and (function()
			local bits, built = pe_info(inst.dll)
			local kind, variant = dll_kind(inst.dll)
			return { path = inst.dll, bits = bits, built = built, kind = kind, variant = variant, kind_label = KIND_LABEL[kind or ""], loader = inst.loader ~= nil or nil }
		end)() or nil,
		loader = inst.loader and { game_exe = inst.loader.game_exe, target = inst.loader.target } or nil,
		ini = ini_values(inst, docs),
		makes = (function()
			local names = {}
			for _, f in ipairs(missing_files(inst)) do
				names[#names + 1] = f.name
			end
			return #names > 0 and names or nil
		end)(),
		issues = {},
	}
	local function issue(sev, text, fix)
		out.issues[#out.issues + 1] = { sev = sev, text = text, fix = fix }
	end
	if inst.lan then
		issue("info", "This emulator does not save achievements: nothing the game unlocks is written anywhere, so none can be shown.")
	end
	if inst.family == "gbe" then
		if not inst.dll then
			issue("warn", "steam_settings has no steam_api DLL beside it (it is read from the folder of the DLL the game loads)")
		end
		if #inst.files == 0 and #inst.loose == 0 then
			issue("info", "steam_settings holds no config files yet")
		end
		if opts and opts.appid and vals.appid and tostring(vals.appid) ~= tostring(opts.appid) then
			issue("warn", "steam_appid.txt says " .. tostring(vals.appid) .. " but the game is matched to " .. tostring(opts.appid))
		end
		if inst.dll and opts and opts.exe_bits then
			local bits = pe_bits(inst.dll)
			if bits and bits ~= opts.exe_bits then
				issue("warn", "the DLL is " .. bits .. "-bit but the game is " .. opts.exe_bits .. "-bit")
			end
		end
		if opts and opts.exe and opts.exe ~= "" then
			local packed = has_steam_stub(opts.exe)
			local rec = manifest:get(norm(opts.exe), nil)
			if packed then
				out.stub = { exe = norm(opts.exe), state = "packed" }
				issue("warn", basename(opts.exe) .. " is wrapped in Steam's copy protection (SteamStub), which the emulator DLL alone cannot get around.")
			elseif type(rec) == "table" and rec.exe == true and exists(opts.exe .. BAK) then
				out.stub = { exe = norm(opts.exe), state = "unpacked" }
			end
		end
		-- Steam was asked before (at most a day ago when it had none) and lists no achievements: nothing is missing. A list added later shows up by itself.
		local real = tonumber(opts and opts.appid) or tonumber(vals.appid)
		if not inst.has_achievements and real then
			local ok_a, none = pcall(function() return require("achievements").steam_has_none(real) end)
			out.no_achievements = (ok_a and none) or nil
		end
		if not inst.has_achievements and not out.no_achievements then
			issue("info", "No achievement list (steam_settings/achievements.json) yet, so the emulator cannot unlock any achievements. Set up (below) adds it.")
		end
		-- steam_interfaces.txt: gbe_fork is told which interface versions the game's SDK uses; without it some games fail to start
		if not inst.has_interfaces and inst.settings and not inst.loader then
			local src = inst.dll and original_dll(inst.dll)
			local text, n = nil, nil
			if src then
				text, n = interfaces_text(src)
			end
			if text then
				issue("info", "No steam_interfaces.txt: the emulator has to guess which interface versions the game uses, which breaks some games. It can be made from " .. basename(src) .. " (" .. n .. " interfaces).",
					{ label = "Create it", changes = { { path = inst.settings .. "/steam_interfaces.txt", name = "steam_interfaces.txt", label = "steam_interfaces.txt", setting = "interfaces", old = nil, new = text, kind = "file" } } })
			else
				issue("info", "No steam_interfaces.txt, and no original steam_api DLL beside the emulator's to make it from.")
			end
		end
		-- does the emulator accept stats the game defines itself? (counter achievements need their stats)
		do
			local mf = find_file(inst, "main")
			local md = mf and load_ini(mf.path)
			out.allow_unknown_stats = md and to_flag(ini_get(md, "main::stats", "allow_unknown_stats") or "0") or false
		end
		-- template placeholders that were never replaced (`local_save_path=./path/relative/to/dll` sends every unlock to a made-up folder)
		for _, role in ipairs({ "user", "main" }) do
			local f = find_file(inst, role)
			local d = f and load_ini(f.path)
			if d then
				local changes, names = {}, {}
				for _, l in ipairs(d.lines) do
					if l.t == "kv" and has_placeholder(l.val) then
						changes[#changes + 1] = { path = f.path, name = basename(f.path), label = l.key, setting = "placeholder", old = l.val, new = "(removed)", kind = "unset", sec = l.sec, key = l.key }
						names[#names + 1] = l.key
					end
				end
				if #changes > 0 then
					if names[1] == "local_save_path" then
						issue("warn", basename(f.path) .. " still has the template's example save path (local_save_path). Unlocks would be saved INSIDE the game folder, where removing or reinstalling the game removes them too.",
							{ label = "Use normal save folder", changes = changes })
					else
						issue("warn", basename(f.path) .. " still has template values (" .. table.concat(names, ", ") .. "): they point at folders that do not exist.", { label = "Remove them", changes = changes })
					end
				end
			end
		end
		-- the same key spelled differently in two files of one install
		if vals.username and find_loose(inst, "force_account_name.txt") then
			local b = read_bytes(find_loose(inst, "force_account_name.txt").path)
			if b and trim(b) ~= vals.username then
				issue("warn", "force_account_name.txt and configs.user.ini name different players")
			end
		end
	end
	for _, f in ipairs(inst.files) do
		local d, err = load_ini(f.path)
		if not d then
			issue("bad", basename(f.path) .. ": " .. tostring(err))
		end
	end
	return out
end

--- Which of the installs that share one DLL is the one that DLL reads? Sets `live` (true / false / nil = cannot tell) and, only when another
--- install of the same DLL IS live, `shadowed` (the reason): the widget folds those away. Without a live partner a mismatch is only an issue.
local function classify(list)
	local groups = {}
	for _, s in ipairs(list) do
		if s.dll and s.dll.kind then
			local key = norm(s.dll.path):lower()
			groups[key] = groups[key] or {}
			table.insert(groups[key], s)
		end
	end
	for _, g in pairs(groups) do
		local kind = g[1].dll.kind
		local has_gbe, has_other = false, false
		for _, s in ipairs(g) do
			if s.family == "gbe" then
				has_gbe = true
			else
				has_other = true
			end
		end
		for _, s in ipairs(g) do
			local file = s.files[1] and basename(s.files[1].path) or "its config"
			if kind == "gbe" then
				s.live = s.family == "gbe"
				if not s.live then
					if has_gbe then
						s.shadowed = "the DLL beside it is the plugin's emulator: it reads steam_settings, never " .. file
					else
						s.issues[#s.issues + 1] = { sev = "warn", text = "The DLL beside " .. file .. " is the plugin's emulator, which does not read it." }
					end
				end
			elseif kind == "steam" then
				s.live = false
				s.issues[#s.issues + 1] = { sev = s.family == "gbe" and "warn" or "info", text = "The DLL beside it is Steam's original, so this emulator is probably not active" .. (s.family == "gbe" and " (Update DLL puts the plugin's emulator in its place)." or ".") }
			elseif s.family == "gbe" then
				s.live = false
				if has_other then
					s.shadowed = "the DLL beside it is another emulator's, which does not read steam_settings"
				else
					s.issues[#s.issues + 1] = { sev = "warn", text = "steam_settings is here, but the DLL beside it is not the plugin's emulator (Update DLL puts it in place)." }
				end
			end
		end
	end
end

--- Loader layout (a steamclient loader folder with the real game one level down): which of the installs does the shortcut really use?
--- The loader exe in the top folder -> its steamclient DLL + steam_settings count and the steam_api DLL further down is not used; the game's own exe
--- started directly -> the other way round. `shortcut_exe` unknown: nothing is hidden.
local function loader_roles(list, shortcut_exe)
	local ex = shortcut_exe and shortcut_exe ~= "" and norm(shortcut_exe):lower() or nil
	for _, L in ipairs(list) do
		if L.loader then
			local ldir = norm(L.dir):lower()
			local inner = {}
			for _, N in ipairs(list) do
				if N ~= L and not N.loader and norm(N.dir):lower():sub(1, #ldir + 1) == ldir .. "/" then
					inner[#inner + 1] = N
				end
			end
			local game = L.loader.game_exe and basename(L.loader.game_exe)
			if ex then
				local in_top = dirname(ex) == ldir
				local in_below = ex:sub(1, #ldir + 1) == ldir .. "/" and not in_top
				if in_top then
					L.starts = "loader" .. (game and (" > " .. game) or "")
					for _, N in ipairs(inner) do
						N.live = false
						N.shadowed = "the shortcut starts the loader in the folder above (" .. basename(shortcut_exe) .. "): its steamclient DLL and steam_settings are what the game uses"
					end
				elseif in_below then
					L.starts = basename(shortcut_exe) .. " (not the loader)"
					local live_inner = false
					for _, N in ipairs(inner) do
						live_inner = live_inner or N.live ~= false
					end
					if live_inner then
						L.live = false
						L.shadowed = "the shortcut starts the game's own exe (" .. basename(shortcut_exe) .. ") and not the loader, so this loader's steamclient DLL is not used"
					else
						L.issues[#L.issues + 1] = { sev = "warn", text = "The shortcut starts " .. basename(shortcut_exe) .. " directly, not the loader here, so this steamclient DLL and steam_settings are not used." }
					end
				end
			end
		end
	end
end

--- Scans game folders. `dirs` = array of { key = <anything the caller wants back>, dir = <game folder>, appid?, exe_bits? }.
function M.scan(entries)
	local out = {}
	for _, e in ipairs(entries or {}) do
		local row = { key = e.key, dir = e.dir, installs = {} }
		if e.dir and e.dir ~= "" and exists(e.dir) then
			local ok, found = pcall(detect, e.dir)
			if ok then
				for _, inst in ipairs(found) do
					local ok2, s = pcall(summarize, e.dir, inst, e)
					if ok2 then
						row.installs[#row.installs + 1] = s
					else
						logger:warn("emulators.scan: " .. tostring(s))
					end
				end
			else
				logger:warn("emulators.scan: " .. tostring(found))
			end
		end
		pcall(classify, row.installs)
		pcall(loader_roles, row.installs, e.exe)
		out[#out + 1] = row
	end
	return out
end

local function change(inst, file, label, setting, old, new, extra)
	local c = { path = file.path, name = basename(file.path), label = label, setting = setting, old = old, new = new, kind = "ini" }
	for k, v in pairs(extra or {}) do
		c[k] = v
	end
	return c
end

local function wanted(profile, setting)
	local v = profile[setting]
	if v == nil or v == "" or v == "keep" then
		return nil
	end
	return v
end

local function fmt(kind, v, profile)
	if kind == "text" then
		return tostring(v)
	elseif kind == "bool10" then
		return (v == true or v == "on") and "1" or "0"
	elseif kind == "invert10" then
		-- popups: "on" = the emulator draws its popups (disable_ = 0)
		return (v == true or v == "on") and "0" or "1"
	elseif kind == "booltf" then
		return (v == true or v == "on") and "true" or "false"
	elseif kind == "accountid" then
		return tostring(profile.accountid or "")
	end
	return tostring(v)
end

local function file_size_of(path)
	local b = read_bytes(tostring(path))
	return b and #b or -1
end

--- The changes `profile` would make to the installs under `dir` (nothing is written).
--- Does the file already say what we would write? One rule for every emulator and setting, so a value that only differs in spelling is
--- never listed as a change (and the frontend's "Apply profile" never stays for nothing): surrounding spaces never count; switches compare
--- as on / off (1, true, yes, on are the same); names and languages ignore case.
local BOOL_WORDS = { ["1"] = true, ["true"] = true, ["yes"] = true, ["on"] = true, ["0"] = false, ["false"] = false, ["no"] = false, ["off"] = false }
local function matches(cur, new, setting)
	if cur == nil then
		return false
	end
	local a, b = trim(cur), trim(new)
	if a == b then
		return true
	end
	if setting == "username" or setting == "language" then
		return a:lower() == b:lower()
	end
	local x, y = BOOL_WORDS[a:lower()], BOOL_WORDS[b:lower()]
	return x ~= nil and x == y
end

function M.plan(dir, profile, only_rel)
	local plan = {}
	local ok, found = pcall(detect, dir)
	if not ok then
		return plan
	end
	for _, inst in ipairs(found) do
		if not only_rel or inst.rel == only_rel then
			local item = { family = inst.family, label = FAMILY_LABEL[inst.family], rel = inst.rel, changes = {} }
			local vals, docs = read_values(inst)
			for _, f in ipairs(missing_files(inst)) do
				inst.files[#inst.files + 1] = f
				docs[f.role] = parse_ini("")
			end
			local map = is_lan(inst, docs) and MAP_LAN or MAP[inst.family] or {}
			for setting, targets in pairs(map) do
				local want = wanted(profile, setting)
				if want ~= nil then
					for _, t in ipairs(targets) do
						local f = find_file(inst, t[1])
						local d = docs[t[1]]
						if f and d then
							local cur = ini_get(d, t[2], t[3])
							if not (t[5] == "only_if_present" and cur == nil) then
								local new = fmt(t[4], want, profile)
								if new ~= "" and not matches(cur, new, setting) then
									item.changes[#item.changes + 1] = change(inst, f, t[3], setting, cur, new, { sec = t[2], key = t[3] })
								end
							end
						end
					end
				end
			end
			-- the profile's extra settings: { family, file, sec, key, val } for any key of any of an emulator's ini files. Only files the install
				-- has (or `missing_files` may make) are written; a value that already matches changes nothing.
				for _, x in ipairs(type(profile.extra) == "table" and profile.extra or {}) do
					if type(x) == "table" and x.family == inst.family and not inst.lan and type(x.file) == "string" and type(x.sec) == "string" and type(x.key) == "string" and x.val ~= nil then
						for _, f in ipairs(inst.files) do
							local d = docs[f.role]
							if d and basename(f.path):lower() == x.file:lower() then
								local cur = ini_get(d, x.sec, x.key)
								local new = tostring(x.val)
								if not matches(cur, new, "extra") then
									item.changes[#item.changes + 1] = change(inst, f, x.key, "extra", cur, new, { sec = x.sec, key = x.key })
								end
							end
						end
					end
				end
				-- the avatar: not an ini value, so it is planned here and written by emu_apply (kind "avatar")
			local av = profile.avatar
			if inst.family == "gbe" and inst.settings and type(av) == "table" and (av.mode == "steam" or av.mode == "path") and type(av.data) == "string" and av.data ~= "" then
				local okA, cur = pcall(M.avatar_info, inst.settings)
				cur = okA and type(cur) == "table" and cur or { exists = false }
				local same_avatar = cur.exists and ((av.mode == "steam" and cur.source == "steam") or (av.mode == "path" and cur.source == "file" and cur.size == file_size_of(av.data)))
				if not same_avatar then
					item.changes[#item.changes + 1] = {
						path = norm(inst.settings) .. "/account_avatar." .. (cur.name and cur.name:match("%.(%w+)$") or "png"),
						name = "account_avatar",
						label = "avatar",
						setting = "avatar",
						old = cur.exists and ((cur.source == "steam") and "your Steam picture" or "a picture") or nil,
						new = av.mode == "steam" and "your Steam picture" or basename(av.data),
						kind = "avatar",
						settings = inst.settings,
						avatar_mode = av.mode,
						avatar_data = av.data,
					}
				end
			end
			-- the one-line files next to a gbe install stay in step with the ini files
			if inst.family == "gbe" then
				for setting, names in pairs(MAP_LOOSE) do
					local want = wanted(profile, setting)
					if want ~= nil then
						for _, n in ipairs(names) do
							local f = find_loose(inst, n)
							if f then
								local cur = read_bytes(f.path)
								cur = cur and trim(cur) or nil
								local new = tostring(want)
								if not matches(cur, new, setting) then
									item.changes[#item.changes + 1] = change(inst, f, n, setting, cur, new, { kind = "file" })
								end
							end
						end
					end
				end
				local ov = wanted(profile, "overlay")
				local f = find_loose(inst, "disable_overlay.txt")
				if ov ~= nil and f and (ov == true or ov == "on") then
					item.changes[#item.changes + 1] = change(inst, f, "disable_overlay.txt", "overlay", "present", "removed", { kind = "delete" })
				end
				local off = wanted(profile, "offline")
				local f2 = find_loose(inst, "offline.txt")
				if off ~= nil and f2 and not (off == true or off == "on") then
					item.changes[#item.changes + 1] = change(inst, f2, "offline.txt", "offline", "present", "removed", { kind = "delete" })
				end
			end
			plan[#plan + 1] = item
		end
	end
	return plan
end

--- A change that cannot corrupt an ini file: no line breaks anywhere, and a section / key without the characters that structure the file.
local function sane_change(c)
	if type(c) ~= "table" then
		return false
	end
	if c.kind == "unset" or c.kind == "ini" then
		for _, part in ipairs({ tostring(c.sec or ""), tostring(c.key or "") }) do
			if part:find("[\r\n%[%]=]") then
				return false
			end
		end
		if c.sec == nil or c.key == nil then
			return false
		end
	end
	return not tostring(c.new or ""):find("[\r\n]")
end

--- Writes a config that is there: whole or not at all. One that may not be written (read-only, in use) is left alone.
local function put_config(path, bytes)
	local f, err = io.open(path, "r+b")
	if not f then
		return false, tostring(err)
	end
	f:close()
	return swap_bytes(path, bytes)
end

--- Writes changes (as returned by plan). Every file is backed up first (once). Returns { written, failed, backups }.
function M.apply(changes)
	local by_path, order, rejected = {}, {}, {}
	for _, c in ipairs(changes or {}) do
		if c.path and allowed(c.path) then
			if c.kind == "file" or sane_change(c) then
				if not by_path[c.path] then
					by_path[c.path] = {}
					order[#order + 1] = c.path
				end
				table.insert(by_path[c.path], c)
			else
				rejected[#rejected + 1] = { path = c.path, error = "refused: a value with a line break, or a section / key with [ ] = in it" }
			end
		end
	end
	local res = { written = {}, failed = rejected }
	for _, path in ipairs(order) do
		local cs = by_path[path]
		local there = exists(path)
		local ok, err = pcall(function()
			if cs[1].kind == "delete" then
				assert(ensure_backup(path), "could not back up " .. basename(path))
				assert(os.remove(path))
				return
			end
			if cs[1].kind == "file" then
				if exists(path) then
					assert(ensure_backup(path), "could not back up " .. basename(path))
				else
					note_created(path)
				end
				local keep_nl = (read_bytes(path) or ""):find("\n", 1, true) and "\n" or ""
				local good, werr = (there and put_config or write_bytes)(path, tostring(cs[#cs].new) .. keep_nl)
				assert(good, werr)
				return
			end
			-- an install can lack a whole file (gbe_fork reads steam_settings/configs.overlay.ini only when it exists): the editor may create it
			local created_now = false
			if not exists(path) then
				note_created(path)
				assert(write_bytes(path, ""))
				created_now = true
			end
			local doc, perr = load_ini(path)
			assert(doc, perr)
			if not created_now then
				assert(ensure_backup(path), "could not back up " .. basename(path))
			end
			for _, c in ipairs(cs) do
				if c.kind == "unset" then
					ini_unset(doc, c.sec, c.key)
				else
					ini_set(doc, c.sec, c.key, tostring(c.new))
				end
			end
			local good, werr = put_config(path, serialize_ini(doc))
			assert(good, werr)
		end)
		if not ok and not there then
			os.remove(path) -- what is left of it is ours
			manifest:delete(norm(path)) -- nothing was created: a stale "created" mark would make Undo delete the user's own file later
		end
		if ok then
			res.written[#res.written + 1] = path
		else
			res.failed[#res.failed + 1] = { path = path, error = tostring(err) }
		end
	end
	return res
end

--- Parsed content of one emulator file for the editor: sections with their keys (comments are listed too, so the user sees what is there).
function M.read_file(path)
	if not allowed(path) then
		return { ok = false, error = "not an emulator file" }
	end
	local name = basename(path):lower()
	if name:match("%.txt$") then
		local b = read_bytes(path)
		return { ok = b ~= nil, kind = "txt", text = b and trim(b) or nil, backup = exists(path .. BAK) }
	end
	local doc, err = load_ini(path)
	if not doc then
		return { ok = false, error = err }
	end
	local rows = {}
	for _, l in ipairs(doc.lines) do
		if l.t == "kv" then
			rows[#rows + 1] = { sec = l.sec, key = l.key, val = l.val }
		end
	end
	return { ok = true, kind = "ini", rows = rows, backup = exists(path .. BAK), size = #(read_bytes(path) or "") }
end

--- Strips comments and repeated blank lines from an INI file (backed up first). dry = report only.
function M.tidy(path, dry)
	if not allowed(path) or not basename(path):lower():match("%.ini$") then
		return { ok = false, error = "not an emulator ini file" }
	end
	local doc, err = load_ini(path)
	if not doc then
		return { ok = false, error = err }
	end
	local keep, removed, prev_blank = {}, 0, true
	for _, l in ipairs(doc.lines) do
		if l.t == "comment" then
			removed = removed + 1
		elseif l.t == "blank" then
			if prev_blank then
				removed = removed + 1
			else
				keep[#keep + 1] = l
			end
			prev_blank = true
		else
			if l.t == "sec" and #keep > 0 and not prev_blank then
				keep[#keep + 1] = { t = "blank", raw = "", sec = "" }
			end
			keep[#keep + 1] = l
			prev_blank = false
		end
	end
	if #keep > 0 and keep[#keep].t == "blank" then
		keep[#keep] = nil
	end
	if dry or removed == 0 then
		return { ok = true, removed = removed, dry = dry and true or false }
	end
	doc.lines = keep
	if not ensure_backup(path) then
		return { ok = false, error = "could not back up the file" }
	end
	local good, werr = put_config(path, serialize_ini(doc))
	return { ok = good, removed = removed, error = (not good) and werr or nil }
end

--- Puts a backed-up file back (a file this module created is removed instead).
function M.restore(path)
	if M.unpacked_exe(path) then
		return M.restore_exe(path)
	end
	if not allowed(path) and not dll_name(path) and not created_json(path) then
		return { ok = false, error = "not an emulator file" }
	end
	local bak = path .. BAK
	local rec = manifest:get(norm(path), nil)
	if exists(bak) then
		local bytes = read_bytes(bak)
		if not bytes then
			return { ok = false, error = "could not read the backup" }
		end
		local good, werr = write_bytes(path, bytes)
		if good and basename(path):lower() == "achievements.json" then
			manifest:delete(norm(path)) -- the restored list is not this module's
		end
		return { ok = good, error = (not good) and werr or nil }
	end
	if type(rec) == "table" and rec.created and exists(path) then
		local good = os.remove(path)
		if type(rec.images) == "table" and #rec.images > 0 then
			local images = dirname(path) .. "/images"
			for _, n in ipairs(rec.images) do
				if tostring(n):match("^[%w_%-]+%.%a+$") then
					pcall(os.remove, images .. "/" .. n)
				end
			end
			pcall(hidden_cmd, 'rmdir "' .. images:gsub("/", "\\") .. '" 2>nul') -- rmdir only removes an empty folder
		end
		manifest:delete(norm(path))
		return { ok = good and true or false, removed = true }
	end
	return { ok = false, error = "no backup of this file" }
end

--- Every backup this module made under a game folder (scanned, so a backup is found even if the manifest was lost).
function M.backups(dir)
	local out, seen = {}, {}
	local ok, tree = pcall(walk, dir)
	if not ok then
		return out
	end
	local function add(path, name)
		local key = norm(path):lower()
		if not seen[key] then
			seen[key] = true
			out[#out + 1] = { path = path, name = name }
		end
	end
	local function consider(d, real)
		local lower = real:lower()
		if lower:sub(-#BAK) == BAK and lower:sub(-#BAK - 4, -#BAK - 1) == ".exe" and M.unpacked_exe(d .. "/" .. real:sub(1, #real - #BAK)) then
			local name = real:sub(1, #real - #BAK)
			add(d .. "/" .. name, name)
		elseif lower:sub(-#BAK) == BAK and (ALLOWED[lower:sub(1, #lower - #BAK)] or dll_name(lower:sub(1, #lower - #BAK))) then
			local name = real:sub(1, #real - #BAK)
			add(d .. "/" .. name, name)
		elseif ALLOWED[lower] and not exists(d .. "/" .. real .. BAK) then
			local rec = manifest:get(norm(d .. "/" .. real), nil)
			if type(rec) == "table" and rec.created == true then
				add(d .. "/" .. real, real)
			end
		end
	end
	for d, names in pairs(tree) do
		for _, real in pairs(names) do
			consider(d, real)
		end
		local ss = names["steam_settings"]
		if ss then
			for _, sub in ipairs({ "", "/settings" }) do
				local p = d .. "/" .. ss .. sub
				for _, e in ipairs(list(p)) do
					consider(p, tostring(e.name))
				end
			end
			local made = d .. "/" .. ss .. "/achievements.json"
			if exists(made) and created_json(made) then
				add(made, "achievements.json")
			end
		end
	end
	return out
end

--- Writes a whole (allowed) file, backing up the old one first or recording that this module created it.
function M.put_file(path, bytes)
	if not allowed(path) then
		return false, "not an emulator file"
	end
	if exists(path) then
		if not ensure_backup(path) then
			return false, "could not back up " .. basename(path)
		end
	else
		note_created(path)
		local good, werr = write_bytes(path, bytes)
		if not good then
			manifest:delete(norm(path)) -- nothing was created: a stale "created" mark would make Undo delete the user's own file later
		end
		return good, werr
	end
	return write_bytes(path, bytes)
end

-- --------------------------------------------------------------------------------------------------------------------------
-- the achievement list after a match was corrected
-- --------------------------------------------------------------------------------------------------------------------------

--- Tells "still the file this module wrote" from one edited or replaced since.
content_mark = function(bytes)
	local h = 5381
	for i = 1, #bytes do
		h = (h * 33 + bytes:byte(i)) % 4294967296
	end
	return #bytes .. ":" .. h
end

local function settings_folder(settings_dir)
	local dir = norm(settings_dir):gsub("/+$", "")
	if dir:find("..", 1, true) or basename(dir):lower() ~= "steam_settings" or not exists(dir) then
		return nil
	end
	return dir
end

--- Keeps the file as it is now beside it: `<name>.gpe-bak`, or `<name>.2.gpe-bak` when the first one already holds an older one.
local function keep_old(path)
	local bak, n = path .. BAK, 2
	while exists(bak) do
		bak, n = path .. "." .. n .. BAK, n + 1
	end
	local bytes = read_bytes(path)
	return bytes ~= nil and write_bytes(bak, bytes) and true or false
end

--- The addresses of the pictures a list this module wrote names but the folder does not have (a download cut short by a reload).
local function missing_pictures(dir, entries)
	local out, seen = {}, {}
	for _, e in ipairs(entries or {}) do
		for _, u in ipairs({ e.icon or "", e.icongray or "" }) do
			local name = u:match("([^/]+)$")
			if name and not seen[u] and not exists(dir .. "/images/" .. name) then
				seen[u] = true
				out[#out + 1] = u
			end
		end
	end
	return out
end

--- What is in an install's steam_settings, seen from the game it is matched to. `matches` is nil when it cannot be told.
---@return table|nil { has, ours, matches?, appid_files: { path, value, ours }[] }
function M.list_state(settings_dir, appid, entries)
	local dir = settings_folder(settings_dir)
	if not dir then
		return nil
	end
	appid = string.format("%d", tonumber(appid) or 0)
	local out = { has = false, ours = false, appid_files = {} }
	local path = dir .. "/achievements.json"
	if exists(path) then
		out.has = true
		local bytes = read_bytes(path)
		local rec = manifest:get(path, nil)
		out.ours = type(rec) == "table" and rec.created == true and (rec.mark == nil or (bytes ~= nil and rec.mark == content_mark(bytes))) or false
		if out.ours and rec.appid then
			out.matches = string.format("%d", rec.appid) == appid
		else
			-- an update only adds achievements, so the same game's list stays mostly inside Steam's; another game's does not
			local ok, list = pcall(json.decode, bytes and bytes:gsub("^\239\187\191", "") or "")
			local steam = {}
			for _, e in ipairs(entries or {}) do
				steam[tostring(e.id):lower()] = true
			end
			local total, hit = 0, 0
			for _, e in ipairs(ok and type(list) == "table" and list or {}) do
				if type(e) == "table" and e.name then
					total = total + 1
					hit = hit + (steam[tostring(e.name):lower()] and 1 or 0)
				end
			end
			if total > 0 and next(steam) then
				out.matches = hit * 2 >= total
			end
		end
	end
	if out.ours and out.matches then
		out.pictures_missing = #missing_pictures(dir, entries)
	end
	for _, p in ipairs({ dir .. "/steam_appid.txt", (dir:match("^(.*)/[^/]*$") or dir) .. "/steam_appid.txt" }) do
		local text = read_bytes(p)
		local value = text and text:match("^[%s\239\187\191]*(%d+)")
		if value and value ~= appid then
			out.appid_files[#out.appid_files + 1] = { path = p, value = value, ours = manifest:get(p, nil) ~= nil }
		end
	end
	return out
end

--- Makes the install's list the one of the game it is matched to. `mode`: "fill" adds a missing list and touches nothing else;
--- "correct" (the match was changed) also replaces what this module wrote for the other game; "force" (the user confirmed) replaces
--- whatever is there. Every replaced file is kept beside the new one as .gpe-bak.
---@return table { ok, action: "added"|"replaced"|"present"|"no_list"|"other", appid_fixed?, count?, icons?, error? }
function M.sync_list(settings_dir, appid, entries, mode)
	local state = M.list_state(settings_dir, appid, entries)
	if not state then
		return { ok = false, error = "not a steam_settings folder" }
	end
	local dir = settings_folder(settings_dir)
	local path = dir .. "/achievements.json"
	local have = entries and #entries > 0
	local out = { ok = true, action = "present" }
	local function write_list()
		local good, werr, count, icons = M.put_achievements(dir, entries, appid)
		out.ok, out.count, out.icons, out.error = good and true or false, count, icons, (not good) and tostring(werr) or nil
		return good
	end
	if not state.has then
		out.action = "no_list"
		if have and write_list() then
			out.action = "added"
		end
	elseif state.matches == false then
		out.action = "other"
		if have and (mode == "force" or (mode == "correct" and state.ours)) then
			local rec = manifest:get(path, nil)
			if not keep_old(path) then
				return { ok = false, error = "could not back up achievements.json" }
			end
			os.remove(path)
			if write_list() then
				out.action = "replaced"
				local new = manifest:get(path, nil)
				if type(rec) == "table" and type(new) == "table" then
					new.images = rec.images -- the old pictures stay removable by Undo
					manifest:set(path, new)
				end
			end
		end
	end
	if out.action == "present" and (state.pictures_missing or 0) > 0 then
		out.icons = missing_pictures(dir, entries)
	end
	for _, f in ipairs(state.appid_files) do
		if mode == "force" or (mode == "correct" and f.ours) then
			if keep_old(f.path) then
				if not manifest:get(f.path, nil) then
					manifest:set(f.path, { at = os.time(), size = 0, created = false })
				end
				if write_bytes(f.path, string.format("%d", tonumber(appid))) then
					out.appid_fixed = true
				end
			end
		end
	end
	return out
end

--- Writes `steam_settings/achievements.json` (the list gbe_fork unlocks against) for an install that has none. Never overwrites an
--- existing one. Recorded as created, so Undo removes it again.
---@param settings_dir string the install's steam_settings folder
---@param entries table[] { id, name, desc, hidden, icon, icongray }
function M.put_achievements(settings_dir, entries, appid)
	local dir = norm(settings_dir):gsub("/+$", "")
	if dir:find("..", 1, true) or basename(dir):lower() ~= "steam_settings" or not exists(dir) then
		return false, "not a steam_settings folder"
	end
	local path = dir .. "/achievements.json"
	if exists(path) then
		return false, "this install already has an achievements.json"
	end
	local out = {}
	for _, e in ipairs(entries or {}) do
		local icon = e.icon and e.icon:match("([^/]+)$")
		local gray = e.icongray and e.icongray:match("([^/]+)$")
		out[#out + 1] = {
			description = e.desc or "",
			displayName = e.name or e.id,
			hidden = e.hidden and "1" or "0",
			icon = icon and ("images/" .. icon) or "",
			icon_gray = gray and ("images/" .. gray) or "",
			name = e.id,
		}
	end
	if #out == 0 then
		return false, "no achievements to write"
	end
	note_created(path)
	local text = json.encode(out)
	local good, werr = write_bytes(path, text)
	if good then
		manifest:set(path, { at = os.time(), size = #text, created = true, appid = tonumber(appid), mark = content_mark(text) })
	else
		manifest:delete(norm(path))
	end
	local icons, seen = {}, {}
	for _, e in ipairs(entries or {}) do
		for _, u in ipairs({ e.icon or "", e.icongray or "" }) do
			if u ~= "" and not seen[u] then
				seen[u] = true
				icons[#icons + 1] = u
			end
		end
	end
	return good, werr, #out, icons
end

--- Adds one achievement picture to `steam_settings/images/` of an install whose achievements.json this module wrote (the folder
--- gbe_fork reads the pictures of its achievement pop-ups from). Only `<name>.jpg|png|jpeg` of a sane size, recorded in the manifest
--- next to the json so Undo removes the pictures with it.
function M.put_image(settings_dir, name, bytes)
	local dir = norm(settings_dir):gsub("/+$", "")
	if dir:find("..", 1, true) or basename(dir):lower() ~= "steam_settings" then
		return false, "not a steam_settings folder"
	end
	local json_path = dir .. "/achievements.json"
	if not created_json(json_path) then
		return false, "the achievements.json of this install was not created by the plugin"
	end
	local lname = tostring(name):lower()
	if not tostring(name):match("^[%w_%-]+%.%a+$") or not (lname:match("%.jpg$") or lname:match("%.png$") or lname:match("%.jpeg$")) or #bytes < 64 or #bytes > 700 * 1024 then
		return false, "not an achievement picture"
	end
	local images = dir .. "/images"
	if not exists(images) and ok_fs then
		pcall(fs.create_directories, images)
	end
	local path = images .. "/" .. name
	if exists(path) then
		return true
	end
	local rec = manifest:get(norm(json_path), nil)
	if type(rec) == "table" then
		rec.images = type(rec.images) == "table" and rec.images or {}
		rec.images[#rec.images + 1] = name
		manifest:set(norm(json_path), rec)
	end
	return write_bytes(path, bytes)
end

--- The folder the old (pre-fork) emulator saves to when `local_save.txt` sits beside its DLL, else nil.
local function local_save_txt(dir)
	local text = read_bytes(norm(dir) .. "/local_save.txt")
	local name = text and trim((text:gsub("^\239\187\191", ""):match("^[^\r\n]*")))
	if not name or name == "" then
		return nil
	end
	name = norm(name):gsub("^%./", ""):gsub("/+$", "")
	return (name:match("^%a:") and name) or (norm(dir) .. "/" .. name)
end

--- Where this game's gbe_fork install keeps its saves when the folder name was changed: `<AppData>/<saves_folder_name>` (and a local
--- save path, relative to the DLL). Used by the achievement reader, so a unified save folder is still found.
function M.saves_roots(game_dir, appdata)
	local out = {}
	local ok, found = pcall(detect, game_dir)
	if not ok then
		return out
	end
	for _, inst in ipairs(found) do
		if inst.family == "gbe" then
			local old = local_save_txt(inst.dir)
			if old then
				out[#out + 1] = old -- read even when the DLL has since been replaced: the unlocks made before are there
			end
			local f = find_file(inst, "user")
			local doc = f and load_ini(f.path)
			if doc then
				local name = ini_get(doc, "user::saves", "saves_folder_name")
				if name and name ~= "" and appdata then
					out[#out + 1] = norm(appdata) .. "/" .. name
				end
				local lp = ini_get(doc, "user::saves", "local_save_path")
				if lp and lp ~= "" and not lp:find("path/relative", 1, true) then
					out[#out + 1] = (lp:match("^%a:") and norm(lp)) or (inst.dir .. "/" .. norm(lp):gsub("^%./", ""))
				end
			end
		end
	end
	return out
end

--- The newest published gbe_fork release. GitHub's API wants a User-Agent.
local release_cache, release_at = nil, 0

--- The last release `latest_release` found, without any network (nil before the first check).
function M.cached_release()
	return release_cache
end

function M.latest_release()
	local now = os.time()
	if release_cache and now - release_at < 3600 then
		return release_cache
	end
	local ok_http, http = pcall(require, "http")
	if not ok_http or not http then
		return nil, "No network access."
	end
	local ok, res = pcall(http.request, "https://api.github.com/repos/Detanup01/gbe_fork/releases/latest", {
		method = "GET",
		timeout = 10,
		headers = { ["User-Agent"] = "GamePageEnhancer", ["Accept"] = "application/vnd.github+json" },
	})
	if not ok or not res or res.status ~= 200 then
		return nil, "GitHub did not answer (" .. tostring(ok and res and res.status or "no connection") .. ")."
	end
	local okj, data = pcall(json.decode, res.body)
	if not okj or type(data) ~= "table" or type(data.tag_name) ~= "string" then
		return nil, "Unexpected answer from GitHub."
	end
	local y, mo, d, h, mi, s = tostring(data.published_at or ""):match("^(%d+)-(%d+)-(%d+)T(%d+):(%d+):(%d+)Z$")
	local published
	if y then
		-- days from civil (UTC), so no os.time/timezone surprises
		local yy, mm = tonumber(y), tonumber(mo)
		if mm <= 2 then
			yy = yy - 1
		end
		local era = math.floor(yy / 400)
		local yoe = yy - era * 400
		local doy = math.floor((153 * (mm + (mm > 2 and -3 or 9)) + 2) / 5) + tonumber(d) - 1
		local doe = yoe * 365 + math.floor(yoe / 4) - math.floor(yoe / 100) + doy
		published = (era * 146097 + doe - 719468) * 86400 + tonumber(h) * 3600 + tonumber(mi) * 60 + tonumber(s)
	end
	local asset
	if type(data.assets) == "table" then
		for _, a in ipairs(data.assets) do
			-- the release ships one archive per Visual Studio build (emu-win-release-vs22.7z, -vs26.7z ...): the oldest toolset runs on the most PCs
			if type(a) == "table" and type(a.name) == "string" and a.name:match("^emu%-win%-release.-%.7z$") and type(a.browser_download_url) == "string" then
				local digest = type(a.digest) == "string" and a.digest:match("^sha256:(%x+)$") or nil
				local cand = { name = a.name, url = a.browser_download_url, size = tonumber(a.size) or 0, sha256 = digest and digest:lower() or nil }
				if not asset or cand.name < asset.name then
					asset = cand
				end
			end
		end
	end
	release_cache = {
		tag = data.tag_name,
		name = type(data.name) == "string" and data.name or data.tag_name,
		published = published,
		url = type(data.html_url) == "string" and data.html_url or "https://github.com/Detanup01/gbe_fork/releases",
		asset = asset,
	}
	release_at = now
	return release_cache
end

-- --------------------------------------------------------------------------------------------------------------------------
-- gbe_fork release download and DLL replacement
-- --------------------------------------------------------------------------------------------------------------------------

--- A release tag that is safe as a folder name.
local function safe_tag(tag)
	return type(tag) == "string" and tag:match("^[%w%._%-%(%)]+$") ~= nil and not tag:find("..", 1, true)
end

--- Windows form of a path, for cmd.exe and tar.exe.
local function win(p)
	return (norm(p):gsub("/", "\\"))
end

--- Runs a command; true when it exited with 0 (Lua 5.1 returns the code, 5.2+ returns true / nil).
local function run(cmd)
	return hidden_cmd(cmd)
end

local function file_size(path)
	local f = io.open(path, "rb")
	if not f then
		return 0
	end
	local size = f:seek("end") or 0
	f:close()
	return size
end

--- The file `name` inside a folder whose path ends with `sub` (e.g. "/regular/x64"), from a walk() result.
local function find_in_tree(tree, sub, name)
	local key = name:lower()
	for dir, names in pairs(tree) do
		if dir:lower():sub(-#sub) == sub and names[key] then
			return dir .. "/" .. names[key]
		end
	end
end

--- SHA-256 of a file (hex, lower case) through Windows' own certutil, or nil.
local function sha256_of(path, scratch)
	pcall(run, 'certutil -hashfile "' .. win(path) .. '" SHA256 > "' .. win(scratch) .. '"')
	local out = read_bytes(scratch) or ""
	pcall(os.remove, scratch)
	for line in out:gmatch("[^%c]+") do
		local h = line:gsub("%s", "")
		if #h == 64 and h:match("^%x+$") then
			return h:lower()
		end
	end
end

-- Windows' tar.exe cannot read the LZMA-compressed .7z of the release, so a 7-Zip is needed: an installed one, else the official
-- stand-alone 7zr.exe from 7-zip.org (pinned by SHA-256, kept in the plugin folder).
local SEVENZR_URL = "https://www.7-zip.org/a/7zr.exe"
local SEVENZR_SHA = "256feca8e274e5da655e2a284fabafd9f554365eb164862089dacd4e8276d282"

local function find_7z(http)
	for _, p in ipairs({
		"C:/Program Files/7-Zip/7z.exe",
		"C:/Program Files (x86)/7-Zip/7z.exe",
		paths.tool("tools/7zr.exe"),
	}) do
		if file_size(p) > 0 then
			if not p:find("/tools/7zr.exe", 1, true) or sha256_of(p, paths.tool("tools/sha.txt")) == SEVENZR_SHA then
				return p
			end
			pcall(os.remove, p) -- a changed / damaged copy is never run
		end
	end
	pcall(fs.create_directories, paths.tool("tools"))
	local target = paths.tool("tools/7zr.exe")
	local ok, res = pcall(http.download, SEVENZR_URL, target)
	if ok and res and res.status == 200 and sha256_of(target, paths.tool("tools/sha.txt")) == SEVENZR_SHA then
		return target
	end
	pcall(os.remove, target)
	return nil
end

--- True once <plugin>/gbe_fork/<tag>/ holds both regular DLLs of that release.
function M.release_ready(tag)
	if not safe_tag(tag) or paths.pretend_fresh() then
		return false
	end
	local dir = GBE_DIR .. "/" .. tag
	return file_size(dir .. "/steam_api64.dll") > 0 and file_size(dir .. "/steam_api.dll") > 0
end

--- Downloads the newest gbe_fork release (emu-win-release.7z) and keeps its regular x64 / x86 DLLs in <plugin>/gbe_fork/<tag>/.
--- @return table|nil { tag, dir }, string|nil err
local AV_REMOVED = "Windows Security removed the emulator download (antivirus programs flag every Steam emulator). "
	.. "To allow it: Windows Security > Virus & threat protection > Protection history, open the blocked item, Actions > Allow. "
	.. "Then install it again from Settings > Modules."

function M.download_release()
	local ok_http, http = pcall(require, "http")
	if not ok_fs or not ok_http or not http or not http.download then
		return nil, "No network or file access."
	end
	local rel, err = M.latest_release()
	if not rel then
		return nil, err or "GitHub did not answer."
	end
	if not safe_tag(rel.tag) then
		return nil, "Unexpected release tag."
	end
	if not rel.asset then
		return nil, "The newest release has no Windows release download (emu-win-release*.7z)."
	end
	local dir = GBE_DIR .. "/" .. rel.tag
	local work = dir .. "/_work"
	local function fail(msg)
		pcall(run, 'rmdir /s /q "' .. win(work) .. '" 2>nul')
		return nil, msg
	end
	pcall(fs.create_directories, work)
	local archive = work .. "/release.7z"
	local dl_ok, res = pcall(http.download, rel.asset.url, archive)
	-- Windows Security flags every Steam emulator as a threat and removes the archive the moment it is written (seen on a fresh PC,
	-- "Trojan:Win32/Suschil"): the download "worked" but the file is gone or empty. Say so, with the way out, instead of a vague error.
	if (dl_ok and res and res.status == 200) and file_size(archive) == 0 then
		return fail(AV_REMOVED)
	end
	if not dl_ok or not res or res.status ~= 200 then
		local code = dl_ok and res and res.status
		if code == nil then -- a file removed while it was being written also ends the download this way
			return fail("Download failed. If Windows Security just showed \"Threat blocked\": " .. AV_REMOVED)
		end
		return fail("Download failed (" .. (code and ("HTTP " .. tostring(code)) or "no connection") .. ").")
	end
	if file_size(archive) < 1024 * 1024 or (rel.asset.size > 0 and file_size(archive) ~= rel.asset.size) then
		return fail("The downloaded archive is incomplete.")
	end
	-- GitHub publishes a SHA-256 for every release file: compare it before anything is unpacked
	if rel.asset.sha256 and sha256_of(archive, work .. "/sha.txt") ~= rel.asset.sha256 then
		return fail("The download does not match GitHub's checksum, so it was discarded.")
	end
	local sevenz = find_7z(http)
	if not sevenz then
		return fail("Could not unpack the release: no 7-Zip found and 7zr.exe could not be fetched (install 7-Zip, then try again).")
	end
	if not run('""' .. win(sevenz) .. '" x -y -bso0 -bsp0 "-o' .. win(work) .. '" "' .. win(archive) .. '""') then -- the extra outer quotes keep cmd.exe from eating the first pair
		return fail("Could not unpack the release.")
	end
	local tree = walk(work)
	local src64 = find_in_tree(tree, "/regular/x64", "steam_api64.dll")
	local src32 = find_in_tree(tree, "/regular/x86", "steam_api.dll")
	if not src64 or not src32 then
		-- unpacked fine but the DLLs are not there: removed by the antivirus as they were written
		return fail(AV_REMOVED)
	end
	local b64, b32 = read_bytes(src64), read_bytes(src32)
	if not b64 or not b32 or #b64 < 1024 * 1024 or #b32 < 1024 * 1024 then
		return fail(exists(src64) and exists(src32) and "The extracted DLLs look incomplete." or AV_REMOVED)
	end
	local good64, e64 = write_bytes(dir .. "/steam_api64.dll", b64)
	local good32, e32 = write_bytes(dir .. "/steam_api.dll", b32)
	pcall(run, 'rmdir /s /q "' .. win(work) .. '" 2>nul')
	if not good64 or not good32 then
		return nil, "Could not save the DLLs: " .. tostring(e64 or e32)
	end
	return { tag = rel.tag, dir = dir }
end

--- Replaces a gbe install's steam_api DLL with the downloaded build of the same bitness. The current DLL is backed up to
--- <dll>.gpe-bak first (an existing backup is kept, so Undo always returns to the original).
--- @return boolean ok, string|nil err
function M.replace_dll(dll_path, tag)
	if not safe_tag(tag) or not dll_name(dll_path) or not exists(dll_path) then
		return false, "Not an existing steam_api DLL."
	end
	local bits = pe_bits(dll_path)
	if not bits then
		return false, "Could not read the bitness of " .. basename(dll_path) .. "."
	end
	local new = read_bytes(GBE_DIR .. "/" .. tag .. (bits == 64 and "/steam_api64.dll" or "/steam_api.dll"))
	if not new or #new < 1024 * 1024 then
		return false, "Download this release first."
	end
	local old = read_bytes(dll_path)
	if not old then
		return false, "Could not read " .. basename(dll_path) .. "."
	end
	if not ensure_backup(dll_path) then
		return false, "Could not back up " .. basename(dll_path) .. "."
	end
	local good, werr = write_bytes(dll_path, new)
	if good and file_size(dll_path) ~= #new then
		good, werr = false, "the copy has the wrong size"
	end
	if not good then
		write_bytes(dll_path, old) -- the copy may have stopped halfway: put the original back
		return false, "Could not write " .. basename(dll_path) .. " (is the game running?): " .. tostring(werr)
	end
	return true
end

--- The file version (a.b.c.d) a Windows exe / dll carries in its version resource, or nil. Reads only the section table and the .rsrc section.
function M.file_version(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local ok, res = pcall(function()
		local head = f:read(64)
		if not head or head:sub(1, 2) ~= "MZ" then
			return nil
		end
		local off = le(head, 61, 4)
		f:seek("set", off)
		local pe = f:read(24)
		if not pe or pe:sub(1, 4) ~= "PE\0\0" then
			return nil
		end
		local nsec, optsize = le(pe, 7, 2), le(pe, 21, 2)
		f:seek("set", off + 24 + optsize)
		local sections = f:read(nsec * 40)
		if not sections or #sections < nsec * 40 then
			return nil
		end
		for i = 0, nsec - 1 do
			local s0 = i * 40
			if sections:sub(s0 + 1, s0 + 5) == ".rsrc" then
				local rawsize, rawptr = le(sections, s0 + 17, 4), le(sections, s0 + 21, 4)
				f:seek("set", rawptr)
				local data = f:read(math.min(rawsize, 4 * 1024 * 1024))
				if not data then
					return nil
				end
				local at = data:find("V\0S\0_\0V\0E\0R\0S\0I\0O\0N\0_\0I\0N\0F\0O\0", 1, true)
				if not at then
					return nil
				end
				local sig = data:find("\189\4\239\254", at, true)
				if not sig or sig - at > 120 then
					return nil
				end
				local ms, ls = sig + 8, sig + 12
				local major = le(data, ms + 2, 2)
				local minor = le(data, ms, 2)
				local build = le(data, ls + 2, 2)
				local rev = le(data, ls, 2)
				if major == 0 and minor == 0 and build == 0 and rev == 0 then
					return nil
				end
				return string.format("%d.%d.%d.%d", major, minor, build, rev)
			end
		end
		return nil
	end)
	f:close()
	return ok and res or nil
end

M.pe_bits = pe_bits
M.detect = detect

-- ---- what a game folder holds, with or without an emulator -----------------------------------------------------------------------

--- Every steam_api DLL under a game folder (whose it is: gbe_fork's, Steam's original, another emulator's; is there a steam_settings beside it) and
--- which store / launcher SDKs the folder ships (GOG Galaxy, Epic Online Services, Ubisoft, Xbox). Read-only; the widget uses it to say WHY a game
--- has no achievements tracking and what the next step is.
---@param dir string the game folder
---@return table { dlls = { { path, rel, kind, variant, bits, settings, backup } }, marks = { gog?, galaxy?, epic?, ubisoft?, xbox? } }
function M.probe(dir)
	local out = { dlls = {}, marks = {} }
	if not dir or dir == "" or not exists(dir) then
		return out
	end
	local okw, tree = pcall(walk, dir)
	if not okw then
		return out
	end
	local root = norm(dir):gsub("/$", "")
	for d, names in pairs(tree) do
		for lname, real in pairs(names) do
			if lname == "steam_api64.dll" or lname == "steam_api.dll" then
				local p = d .. "/" .. real
				local okk, kind, variant = pcall(dll_kind, p)
				local okb, bits = pcall(pe_bits, p)
				out.dlls[#out.dlls + 1] = {
					path = p, rel = d:sub(#root + 2) == "" and "." or d:sub(#root + 2), kind = okk and kind or nil, variant = okk and variant or nil,
					bits = okb and bits or nil, settings = names["steam_settings"] ~= nil, backup = exists(p .. BAK),
				}
			elseif lname:match("^goggame%-%d+%.info$") then
				out.marks.gog = true
			elseif lname == "galaxy64.dll" or lname == "galaxy.dll" or lname:find("^galaxycsharp") then
				out.marks.galaxy = true
			elseif lname:find("^eossdk") or lname == ".egstore" then
				out.marks.epic = true
			elseif lname:find("^uplay_r%d_loader") or lname:find("^upc_r%d_loader") then
				out.marks.ubisoft = true
			elseif lname == "gamelaunchhelper.exe" or lname:find("^xgamingruntime") then
				out.marks.xbox = true
			end
		end
	end
	table.sort(out.dlls, function(a, b)
		return a.path < b.path
	end)
	return out
end

-- ---- snapshots of a steam_settings folder ----------------------------------------------------------------------------------------
-- A copy of everything an install's `steam_settings` holds (configs, achievements.json, stats.json, steam_interfaces.txt, avatar, the pictures
-- in images/) kept in the plugin folder, away from the game: when a game update or a re-install removes or changes those files, the copy
-- brings them back. The DLL is not part of it (it is big and the downloaded release is already kept). One snapshot per non-Steam game.

local SNAP_DIR = PLUGIN_DIR .. "/emulator_snapshots"
local SNAP_MAX_FILE, SNAP_MAX_TOTAL, SNAP_MAX_COUNT, SNAP_CMP = 2 * 1024 * 1024, 40 * 1024 * 1024, 800, 256 * 1024

--- The folder the snapshots live in: the one the user chose (a full path on a drive) or the plugin's own.
local function snap_root(root)
	root = norm(tostring(root or "")):gsub("/+$", "")
	if root:match("^%a:/") and not root:find("..", 1, true) then
		return root
	end
	return SNAP_DIR
end

--- A snapshot key: the game's appid, or "appid_number" for a further copy of the emulator in the same game.
local function snap_key(key)
	key = tostring(key or "")
	return key:match("^%d+$") or key:match("^%d+_%d+$")
end

local function snap_dir(key, root)
	local k = snap_key(key)
	return k and (snap_root(root) .. "/" .. k) or nil
end

local function sane_rel(rel)
	rel = norm(rel)
	return rel ~= "" and not rel:find("..", 1, true) and not rel:match("^/") and not rel:match("^%a:") and not rel:lower():find("%.gpe%-bak$")
end

--- Every file under a steam_settings folder (two levels deep: images/ and settings/), { rel, path, size }.
local function settings_files(ss)
	local out = {}
	local function walk_dir(dir, rel, depth)
		for _, e in ipairs(list(dir)) do
			local name = tostring(e.name)
			if e.is_directory then
				if depth < 2 and sane_rel(rel .. name) then
					walk_dir(dir .. "/" .. name, rel .. name .. "/", depth + 1)
				end
			elseif sane_rel(rel .. name) then
				local f = io.open(dir .. "/" .. name, "rb")
				local size = 0
				if f then
					size = f:seek("end") or 0
					f:close()
				end
				out[#out + 1] = { rel = rel .. name, path = dir .. "/" .. name, size = size }
			end
		end
	end
	walk_dir(ss, "", 0)
	table.sort(out, function(a, b)
		return a.rel < b.rel
	end)
	return out
end

local function mkdirs(path)
	if ok_fs then
		pcall(fs.create_directories, path)
	end
	return exists(path)
end

local function under(dir, path)
	local d, p = norm(dir):gsub("/$", ""):lower(), norm(path):lower()
	return p:sub(1, #d + 1) == d .. "/"
end

--- Saves a snapshot of the install's steam_settings folder (replacing the previous one of this game).
---@param key number|string the non-Steam game's appid
---@param game_dir string the game folder (the snapshot remembers where steam_settings is inside it)
---@param settings_dir string
---@return table { ok, count?, bytes?, error? }
function M.snapshot_save(key, game_dir, settings_dir, root)
	local sd = snap_dir(key, root)
	local ss = norm(settings_dir):gsub("/+$", "")
	if not sd or basename(ss):lower() ~= "steam_settings" or not exists(ss) or not under(game_dir, ss) then
		return { ok = false, error = "not a steam_settings folder of this game" }
	end
	local files = settings_files(ss)
	local keep, total = {}, 0
	for _, f in ipairs(files) do
		if f.size <= SNAP_MAX_FILE and total + f.size <= SNAP_MAX_TOTAL and #keep < SNAP_MAX_COUNT then
			keep[#keep + 1] = f
			total = total + f.size
		end
	end
	if #keep == 0 then
		return { ok = false, error = "steam_settings holds no files" }
	end
	local dest = sd .. "/steam_settings"
	if not mkdirs(dest) then
		return { ok = false, error = "could not create the snapshot folder" }
	end
	-- files of the previous snapshot that are gone now
	local old = read_bytes(sd .. "/manifest.json")
	local okj, prev = pcall(json.decode, old or "null")
	local now = {}
	for _, f in ipairs(keep) do
		now[f.rel] = true
	end
	if okj and type(prev) == "table" and type(prev.files) == "table" then
		for _, f in ipairs(prev.files) do
			if type(f) == "table" and sane_rel(f.rel or "") and not now[f.rel] then
				pcall(os.remove, dest .. "/" .. f.rel)
			end
		end
	end
	local written = 0
	for _, f in ipairs(keep) do
		local bytes = read_bytes(f.path)
		if bytes then
			local sub = dirname(f.rel)
			if sub ~= "" then
				mkdirs(dest .. "/" .. sub)
			end
			if swap_bytes(dest .. "/" .. f.rel, bytes) then
				written = written + 1
			end
		end
	end
	if written < #keep then
		return { ok = false, error = (#keep - written) .. " file(s) could not be copied" }
	end
	local rel = norm(ss):sub(#norm(game_dir):gsub("/$", "") + 2)
	local entries = {}
	for _, f in ipairs(keep) do
		entries[#entries + 1] = { rel = f.rel, size = f.size }
	end
	local ok = swap_bytes(sd .. "/manifest.json", json.encode({ key = tostring(key), at = os.time(), settings_rel = rel, files = entries }))
	if not ok then
		return { ok = false, error = "could not write the snapshot list" }
	end
	return { ok = true, count = written, bytes = total, skipped = #files - #keep }
end

--- What differs between the snapshot of a game and its steam_settings now.
---@return table { exists, at?, count?, settings_exists?, missing?, changed? }
function M.snapshot_status(key, game_dir, root)
	local sd = snap_dir(key, root)
	if not sd then
		return { exists = false }
	end
	local okj, man = pcall(json.decode, read_bytes(sd .. "/manifest.json") or "null")
	if not okj or type(man) ~= "table" or type(man.files) ~= "table" or not sane_rel(man.settings_rel or "") then
		return { exists = false }
	end
	local ss = norm(game_dir):gsub("/$", "") .. "/" .. man.settings_rel
	local out = { exists = true, at = man.at, count = #man.files, settings_exists = exists(ss), settings_rel = man.settings_rel, missing = {}, changed = {} }
	for _, f in ipairs(man.files) do
		if type(f) == "table" and sane_rel(f.rel or "") then
			local live = ss .. "/" .. f.rel
			if not exists(live) then
				out.missing[#out.missing + 1] = f.rel
			elseif (f.size or 0) <= SNAP_CMP then
				if read_bytes(live) ~= read_bytes(sd .. "/steam_settings/" .. f.rel) then
					out.changed[#out.changed + 1] = f.rel
				end
			end
		end
	end
	return out
end

--- Puts files of the snapshot back: `mode` "missing" only the ones that are gone, "all" also the ones that were changed (a changed config is
--- copied to `<file>.gpe-bak` first, once). Creates steam_settings when it is gone. Never writes outside it.
---@return table { ok, restored?, error? }
function M.snapshot_restore(key, game_dir, mode, root)
	local sd = snap_dir(key, root)
	if not sd then
		return { ok = false, error = "no snapshot" }
	end
	local okj, man = pcall(json.decode, read_bytes(sd .. "/manifest.json") or "null")
	if not okj or type(man) ~= "table" or type(man.files) ~= "table" or not sane_rel(man.settings_rel or "") then
		return { ok = false, error = "no snapshot of this game" }
	end
	local ss = norm(game_dir):gsub("/$", "") .. "/" .. man.settings_rel
	if not under(game_dir, ss) or basename(ss):lower() ~= "steam_settings" then
		return { ok = false, error = "the snapshot does not belong to this folder" }
	end
	if not exists(dirname(ss)) then
		return { ok = false, error = "the folder of the DLL is gone" }
	end
	if not mkdirs(ss) then
		return { ok = false, error = "could not create steam_settings" }
	end
	local restored, failed, replaced, stamp_now = 0, 0, 0, os.date("%Y-%m-%d %H-%M-%S")
	for _, f in ipairs(man.files) do
		if type(f) == "table" and sane_rel(f.rel or "") then
			local live, src = ss .. "/" .. f.rel, sd .. "/steam_settings/" .. f.rel
			local gone = not exists(live)
			local diff = false
			if not gone and mode == "all" and (f.size or 0) <= SNAP_CMP then
				diff = read_bytes(live) ~= read_bytes(src)
			end
			if gone or diff then
				local bytes = read_bytes(src)
				if bytes and (bytes ~= "" or (f.size or 0) == 0) then -- (an emptied copy is no copy)
					local sub = dirname(f.rel)
					if sub ~= "" then
						mkdirs(ss .. "/" .. sub)
					end
					-- the first original stays beside the file (.gpe-bak); what was changed since goes to replaced/, or a restore would be its end
					local safe = true
					if diff then
						ensure_backup(live)
						local now, kept = read_bytes(live), sd .. "/replaced/" .. stamp_now .. "/" .. f.rel
						safe = now ~= nil and mkdirs(dirname(kept)) and write_bytes(kept, now) and read_bytes(kept) == now
						replaced = replaced + (safe and 1 or 0)
					end
					if safe and write_bytes(live, bytes) then
						restored = restored + 1
					else
						failed = failed + 1
					end
				else
					failed = failed + 1
				end
			end
		end
	end
	return { ok = failed == 0, restored = restored, failed = failed, kept = replaced > 0 and (sd .. "/replaced/" .. stamp_now) or nil, error = failed > 0 and (failed .. " file(s) could not be written") or nil }
end

--- Copies the snapshots of the plugin's own folder that the chosen folder does not have yet into it (the old ones stay where they were).
---@return table { ok, copied, failed }
function M.snapshot_migrate(root, from)
	local dest_root, src_root = snap_root(root), snap_root(from)
	if dest_root:lower() == src_root:lower() then
		return { ok = true, copied = 0, failed = 0 }
	end
	local copied, failed = 0, 0
	for _, e in ipairs(list(src_root)) do
		local key = tostring(e.name)
		if e.is_directory and snap_key(key) and exists(src_root .. "/" .. key .. "/manifest.json") and not exists(dest_root .. "/" .. key .. "/manifest.json") then
			local src, dst = src_root .. "/" .. key, dest_root .. "/" .. key
			local okj, man = pcall(json.decode, read_bytes(src .. "/manifest.json") or "null")
			local good = okj and type(man) == "table" and type(man.files) == "table" and mkdirs(dst .. "/steam_settings")
			if good then
				for _, f in ipairs(man.files) do
					if type(f) == "table" and sane_rel(f.rel or "") then
						local bytes = read_bytes(src .. "/steam_settings/" .. f.rel)
						local sub = dirname(f.rel)
						if sub ~= "" then
							mkdirs(dst .. "/steam_settings/" .. sub)
						end
						if not (bytes and write_bytes(dst .. "/steam_settings/" .. f.rel, bytes) and read_bytes(dst .. "/steam_settings/" .. f.rel) == bytes) then
							good = false
						end
					end
				end
			end
			-- the manifest goes last: a half-copied snapshot is not taken for a snapshot
			if good and write_bytes(dst .. "/manifest.json", read_bytes(src .. "/manifest.json") or "") then
				copied = copied + 1
			else
				failed = failed + 1
			end
		end
	end
	return { ok = failed == 0, copied = copied, failed = failed }
end

--- Every snapshot key of a game that holds a snapshot: its appid and one "appid_number" per further copy of the emulator.
---@return table { keys: string[] }
function M.snapshot_keys(key, root)
	local base = tostring(key or ""):match("^%d+$")
	local keys = {}
	if base then
		local dir = snap_root(root)
		for _, e in ipairs(list(dir)) do
			local name = tostring(e.name)
			if e.is_directory and snap_key(name) and name:match("^%d+") == base and exists(dir .. "/" .. name .. "/manifest.json") then
				keys[#keys + 1] = name
			end
		end
		table.sort(keys)
	end
	return { keys = keys }
end

--- Removes the snapshot of a game.
function M.snapshot_drop(key, root)
	local sd = snap_dir(key, root)
	if not sd or not exists(sd) then
		return { ok = true }
	end
	local okj, man = pcall(json.decode, read_bytes(sd .. "/manifest.json") or "null")
	if okj and type(man) == "table" and type(man.files) == "table" then
		for _, f in ipairs(man.files) do
			if type(f) == "table" and sane_rel(f.rel or "") then
				pcall(os.remove, sd .. "/steam_settings/" .. f.rel)
			end
		end
	end
	pcall(os.remove, sd .. "/manifest.json")
	pcall(hidden_cmd, 'rmdir /s /q "' .. sd:gsub("/", "\\") .. '" 2>nul')
	return { ok = not exists(sd .. "/manifest.json") }
end

--- Gives a gbe_fork DLL that has no settings yet its `steam_settings` folder (with `steam_appid.txt`), so the install is found and the Set up
--- panel can finish the job. Only next to a DLL that really is gbe_fork's, never over an existing folder.
---@param dll_path string
---@param appid number|string the game's real Steam AppID
---@return boolean ok, string|nil err
function M.create_settings(dll_path, appid)
	local p = norm(dll_path or "")
	if not dll_name(p) or not exists(p) then
		return false, "Not an existing steam_api DLL."
	end
	local okk, kind = pcall(dll_kind, p)
	if not okk or kind ~= "gbe" then
		return false, "That DLL is not the plugin's emulator."
	end
	local id = tostring(appid or ""):match("^%d+$")
	if not id or id == "0" then
		return false, "The game needs its Steam AppID first (match it to its Steam page)."
	end
	local ss = dirname(p) .. "/steam_settings"
	if exists(ss) then
		return false, "steam_settings is already there."
	end
	if not ok_fs then
		return false, "No file access."
	end
	pcall(fs.create_directories, ss)
	if not exists(ss) then
		return false, "Could not create the steam_settings folder."
	end
	local good, err = M.put_file(ss .. "/steam_appid.txt", id)
	if not good then
		return false, tostring(err or "could not write steam_appid.txt")
	end
	return true
end

-- ---- stats.json -------------------------------------------------------------------------------------------------------------------

--- Writes steam_settings/stats.json from a game's stats (`{ { name, default } }`, as Steam's schema lists them). The schema does not say whether a stat
--- is a whole number or a decimal, so every stat is written as a whole number (what counter achievements use); the file is recorded as created (Undo
--- removes it) and an existing one is never touched.
function M.put_stats(settings_dir, stats)
	local dir = norm(settings_dir):gsub("/+$", "")
	if dir:find("..", 1, true) or basename(dir):lower() ~= "steam_settings" or not exists(dir) or not (dir:match("^%a:/") or dir:match("^//")) then
		return false, "not a steam_settings folder"
	end
	local path = dir .. "/stats.json"
	if exists(path) then
		return false, "this install already has a stats.json"
	end
	local out = {}
	for _, s in ipairs(stats or {}) do
		local name = tostring(s.name or "")
		if name ~= "" and #name <= 120 and not name:find("[%c\"]") then
			out[#out + 1] = { default = tostring(math.floor(tonumber(s.default) or 0)), global = "0", name = name, type = "int" }
		end
	end
	if #out == 0 then
		return false, "no stats to write"
	end
	note_created(path)
	local good, werr = write_bytes(path, json.encode(out))
	if not good then
		manifest:delete(norm(path))
	end
	return good, werr, #out
end

-- ---- the avatar of a gbe install ---------------------------------------------------------------------------------------------

local AVATAR_NAMES = { "account_avatar.png", "account_avatar.jpg" }

local function avatar_dir(settings_dir)
	local dir = norm(settings_dir):gsub("/+$", "")
	if dir:find("..", 1, true) or basename(dir):lower() ~= "steam_settings" or not (dir:match("^%a:/") or dir:match("^//")) then
		return nil
	end
	return dir
end

--- Remembers where the avatar came from ("steam" | "file"); the size tells later whether somebody replaced the file since.
function M.note_avatar(settings_dir, source, size)
	local dir = avatar_dir(settings_dir)
	if dir then
		manifest:set("avatar-source:" .. dir, { source = source, size = size, at = os.time() })
	end
end

--- The current avatar of an install: { exists, name?, size?, source? ("steam" | "file"), bytes? (the picture, for a thumbnail, up to 400 KB) }.
function M.avatar_info(settings_dir)
	local dir = avatar_dir(settings_dir)
	if not dir then
		return { exists = false }
	end
	local newest, newest_t = nil, -1
	for _, name in ipairs(AVATAR_NAMES) do
		local path = dir .. "/" .. name
		if exists(path) then
			local okt, t = pcall(fs.last_write_time, path)
			t = okt and tonumber(t) or 0
			if t > newest_t then
				newest, newest_t = name, t
			end
		end
	end
	for _, name in ipairs(newest and { newest } or {}) do
		local path = dir .. "/" .. name
		do
			local bytes = read_bytes(path)
			if bytes then
				local rec = manifest:get("avatar-source:" .. dir, nil)
				local source = (type(rec) == "table" and rec.size == #bytes) and rec.source or "file"
				return { exists = true, name = name, size = #bytes, source = source, bytes = #bytes <= 400 * 1024 and bytes or nil }
			end
		end
	end
	return { exists = false }
end

--- After a new avatar was written as `keep` (account_avatar.png | .jpg): the copy with the other extension would be ambiguous, so it is set aside
--- (backed up, then removed; Undo brings it back).
function M.drop_other_avatar(settings_dir, keep)
	local dir = avatar_dir(settings_dir)
	if not dir then
		return
	end
	for _, name in ipairs(AVATAR_NAMES) do
		local path = dir .. "/" .. name
		if name ~= keep and exists(path) and ensure_backup(path) then
			os.remove(path)
		end
	end
end

--- Takes the avatar away (a copy is kept as .gpe-bak, Undo puts it back; a file this module created is simply deleted).
function M.remove_avatar(settings_dir)
	local dir = avatar_dir(settings_dir)
	if not dir then
		return { ok = false, error = "not a steam_settings folder" }
	end
	local removed, kept = 0, 0
	for _, name in ipairs(AVATAR_NAMES) do
		local path = dir .. "/" .. name
		if exists(path) then
			if not ensure_backup(path) then
				return { ok = false, error = "could not back up " .. name }
			end
			if exists(path .. BAK) then
				kept = kept + 1
			end
			if not os.remove(path) then
				return { ok = false, error = "could not delete " .. name }
			end
			local rec = manifest:get(norm(path), nil)
			if type(rec) == "table" and rec.created == true then
				manifest:delete(norm(path))
			end
			removed = removed + 1
		end
	end
	manifest:delete("avatar-source:" .. dir)
	return { ok = true, removed = removed, kept = kept }
end

-- ---- where an install saves its unlocks -------------------------------------------------------------------------------------------

local function expand_env(p)
	local out = tostring(p or ""):gsub("%%(%w+)%%", function(n)
		return os.getenv(n) or ("%" .. n .. "%")
	end)
	return norm(out)
end

--- Where the emulator behind `sum` (a scan summary) writes the achievements of `appid`, worked out from ITS OWN config:
--- { dir, file, how, bogus?, note? } or nil when this family has no known save location.
function M.save_target(sum, appid, launch_id)
	local id = tostring(appid)
	local appdata = os.getenv("APPDATA")
	local pub = (os.getenv("PUBLIC") or "C:/Users/Public") .. "/Documents"
	local function target(dir, file, how, extra)
		local t = { dir = norm(dir), file = norm(dir .. "/" .. file), how = how }
		for k, v in pairs(extra or {}) do
			t[k] = v
		end
		return t
	end
	if sum.family == "gbe" then
		local f = find_file(sum, "user")
		local doc = f and load_ini(f.path)
		local lp = doc and ini_get(doc, "user::saves", "local_save_path")
		local name = doc and ini_get(doc, "user::saves", "saves_folder_name")
		-- a game started from Steam as a non-Steam shortcut gets the shortcut's id in SteamAppId / SteamGameId, which gbe_fork prefers
		-- over steam_appid.txt: its folder is named by that id
		local via = launch_id and tostring(launch_id) ~= "" and tostring(launch_id) ~= id and tostring(launch_id) or nil
		local gid = via or id
		local extra = { appid_dir = gid, via_shortcut = via ~= nil, file_appid = id }
		local old = sum.dll and sum.dll.variant == "goldberg" and local_save_txt(sum.dir)
		if old then
			return target(old .. "/" .. gid, "achievements.json", "local_save.txt", extra)
		end
		if lp and trim(lp) ~= "" then
			lp = trim(lp)
			local base = (lp:match("^%a:") or lp:match("^//")) and norm(lp) or (norm(sum.dir) .. "/" .. norm(lp):gsub("^%./", ""))
			extra.bogus = has_placeholder(lp)
			return target(base .. "/" .. gid, "achievements.json", "local_save_path", extra)
		end
		if not appdata then
			return nil
		end
		local fallback = (sum.dll and sum.dll.variant == "goldberg") and "Goldberg SteamEmu Saves" or "GSE Saves"
		return target(norm(appdata) .. "/" .. ((name and trim(name) ~= "") and trim(name) or fallback) .. "/" .. gid, "achievements.json", "default", extra)
	elseif sum.family == "codex" then
		-- CODEX / RUNE name the folder in the header of their own ini ("Game data is stored at %SystemDrive%\Users\Public\Documents\Steam\RUNE\<id>")
		local f = find_file(sum, "main")
		local head = f and read_bytes(f.path)
		local where = head and head:sub(1, 3000):match("Game data is stored at%s+([^\r\n]+)")
		if where then
			return target(expand_env(trim(where)), "achievements.ini", "ini header")
		end
		-- no header (a tidied ini, or a release that never had one): the folder that exists wins (RUNE and CODEX, Public Documents then
		-- %APPDATA%); with none yet, a RUNE build (it keeps the original DLL as *.rne beside its own) means RUNE, otherwise CODEX
		local roots = { pub .. "/Steam" }
		if appdata then
			roots[#roots + 1] = norm(appdata) .. "/Steam"
		end
		for _, root in ipairs(roots) do
			for _, grp in ipairs({ "RUNE", "CODEX" }) do
				local d = root .. "/" .. grp .. "/" .. id
				if exists(d .. "/achievements.ini") then
					return target(d, "achievements.ini", "found")
				end
			end
		end
		local dllp = sum.dll and sum.dll.path
		local rune = dllp and exists((dllp:gsub("%.dll$", ".rne")))
		return target(pub .. "/Steam/" .. (rune and "RUNE" or "CODEX") .. "/" .. id, "achievements.ini", "default")
	elseif sum.family == "skidrow" and appdata and not sum.lan then
		return target(norm(appdata) .. "/SKIDROW/" .. id .. "/SteamEmu/UserStats", "achiev.ini", "default")
	elseif sum.family == "onlinefix" then
		return target(pub .. "/OnlineFix/" .. id .. "/Stats", "Achievements.ini", "default")
	end
	return nil
end

-- --------------------------------------------------------------------------------------------------------------------------
-- SteamStub: unpack the game's exe with Steamless (an optional download, never bundled)
-- --------------------------------------------------------------------------------------------------------------------------
-- Steamless (atom0s) is the tool every "auto cracker" wraps. v3.1.0.5 is the last release (2024); its zip and its CLI are pinned by SHA-256.
-- Nothing runs from the game folder: the exe is copied into <plugin>/steamless/_work, unpacked there, checked, and only then written over the
-- game's exe, after the original was copied to <exe>.gpe-bak (Undo puts it back).

local SL_URL = "https://github.com/atom0s/Steamless/releases/download/v3.1.0.5/Steamless.v3.1.0.5.-.by.atom0s.zip"
local SL_ZIP_SHA = "e3e2d22e098ff3fb359b2876aa2bed9596f0501e6ff588cbffae90a76d2dc4f5"
local SL_ZIP_SIZE = 610646
local SL_CLI_SHA = "70cd54354865ede605ec0fbfadf15f5302aa85a777394f28b0de6acfd243e795"
local SL_DIR = paths.tool("steamless")

--- Copies a file in 1 MiB pieces (game exes can be big); true when the copy has the size of the original.
local function copy_file(src, dst)
	local a = io.open(src, "rb")
	if not a then
		return false, "could not read " .. basename(src)
	end
	local b, err = io.open(dst, "wb")
	if not b then
		a:close()
		return false, tostring(err)
	end
	local ok = true
	while true do
		local chunk = a:read(1048576)
		if not chunk then
			break
		end
		if not b:write(chunk) then
			ok = false
			break
		end
	end
	a:close()
	b:close()
	if not ok or file_size(dst) ~= file_size(src) then
		return false, "the copy is incomplete (disk full?)"
	end
	return true
end

local function sl_cli()
	return SL_DIR .. "/Steamless.CLI.exe"
end

--- True once the pinned Steamless is in <plugin>/steamless/.
function M.steamless_ready()
	return not paths.pretend_fresh() and file_size(sl_cli()) > 100000 and file_size(SL_DIR .. "/Plugins/Steamless.Unpacker.Variant31.x64.dll") > 0
end

--- Downloads Steamless v3.1.0.5 from its GitHub release (size and SHA-256 checked before it is unpacked).
function M.steamless_download()
	local ok_http, http = pcall(require, "http")
	if not ok_fs or not ok_http or not http or not http.download then
		return false, "No network or file access."
	end
	local work = SL_DIR .. "/_dl"
	local function fail(msg)
		pcall(run, 'rmdir /s /q "' .. win(work) .. '" 2>nul')
		return false, msg
	end
	pcall(run, 'rmdir /s /q "' .. win(work) .. '" 2>nul')
	pcall(fs.create_directories, work)
	local archive = work .. "/steamless.zip"
	local dl_ok, res = pcall(http.download, SL_URL, archive)
	if not dl_ok or not res or res.status ~= 200 then
		local code = dl_ok and res and res.status
		return fail("Download failed (" .. (code and ("HTTP " .. tostring(code)) or "no connection") .. ").")
	end
	if file_size(archive) ~= SL_ZIP_SIZE then
		return fail("The downloaded archive is not the expected size.")
	end
	if sha256_of(archive, work .. "/sha.txt") ~= SL_ZIP_SHA then
		return fail("The download does not match the known checksum of Steamless v3.1.0.5, so it was discarded.")
	end
	local tar = (os.getenv("SystemRoot") or "C:\\Windows") .. "\\System32\\tar.exe"
	local ex = work .. "/x"
	pcall(fs.create_directories, ex)
	if not run('""' .. tar .. '" -xf "' .. win(archive) .. '" -C "' .. win(ex) .. '""') then
		return fail("Could not unpack the download.")
	end
	-- only the command-line unpacker and its plugins are kept (no GUI, no example plugin)
	pcall(os.remove, ex .. "/Steamless.exe")
	pcall(os.remove, ex .. "/Steamless.exe.config")
	pcall(os.remove, ex .. "/ExamplePlugin.zip")
	pcall(os.remove, ex .. "/Plugins/ExamplePlugin.dll")
	if file_size(ex .. "/Steamless.CLI.exe") < 100000 then
		return fail("Steamless.CLI.exe is missing after unpacking: Windows Security may have removed it (it flags unpackers). Allow it there, then try again.")
	end
	pcall(run, 'rmdir /s /q "' .. win(SL_DIR .. "/Plugins") .. '" 2>nul')
	if not run('xcopy "' .. win(ex) .. '\\*" "' .. win(SL_DIR) .. '\\" /e /i /y /q >nul') then
		return fail("Could not put Steamless in the plugin folder.")
	end
	pcall(run, 'rmdir /s /q "' .. win(work) .. '" 2>nul')
	if not M.steamless_ready() then
		return false, "Steamless is not usable after unpacking: Windows Security may have removed a file. Allow it there, then try again."
	end
	return true
end

--- The exe at `path` is one this module unpacked (recorded) and its backup is still there.
function M.unpacked_exe(path)
	local p = norm(path)
	if p:find("..", 1, true) or not (p:match("^%a:/") or p:match("^//")) or basename(p):lower():sub(-4) ~= ".exe" then
		return false
	end
	local rec = manifest:get(p, nil)
	return type(rec) == "table" and rec.exe == true and exists(p .. BAK)
end

--- Unpacks the SteamStub of a game's exe. Returns { ok, error?, before?, after? }.
function M.steamless_unpack(exe)
	local ok_proc, proc = pcall(require, "proc")
	local p = norm(exe)
	if not ok_fs or not ok_proc or type(proc.run_wait) ~= "function" then
		return { ok = false, error = "No file or process access." }
	end
	if p:find("..", 1, true) or not (p:match("^%a:/") or p:match("^//")) or basename(p):lower():sub(-4) ~= ".exe" or not exists(p) then
		return { ok = false, error = "Not an existing exe." }
	end
	if not M.steamless_ready() then
		return { ok = false, error = "Download Steamless first." }
	end
	if exists(p .. BAK) then
		return { ok = false, error = "There is a backup of this exe already (" .. basename(p) .. BAK .. "): put the original back first." }
	end
	if not has_steam_stub(p) then
		return { ok = false, error = "No SteamStub found in this exe." }
	end
	if sha256_of(sl_cli(), SL_DIR .. "/sha.txt") ~= SL_CLI_SHA then
		return { ok = false, error = "Steamless.CLI.exe is not the pinned file (changed or damaged): download it again." }
	end
	local before = file_size(p)
	local bits = pe_bits(p)
	local job = SL_DIR .. "/_work"
	pcall(run, 'rmdir /s /q "' .. win(job) .. '" 2>nul')
	pcall(fs.create_directories, job)
	local function cleanup()
		pcall(run, 'rmdir /s /q "' .. win(job) .. '" 2>nul')
	end
	local copy = job .. "/game.exe"
	local good, err = copy_file(p, copy)
	if not good then
		cleanup()
		return { ok = false, error = err }
	end
	proc.run_wait('"' .. win(sl_cli()) .. '" "' .. win(copy) .. '"', 120000, win(SL_DIR))
	local out = copy .. ".unpacked.exe"
	local head = exists(out) and read_bytes(out) or nil
	local after = file_size(out)
	if not head or after < 4096 or head:sub(1, 2) ~= "MZ" or pe_bits(out) ~= bits or has_steam_stub(out) then
		cleanup()
		return { ok = false, error = "Steamless could not unpack this exe (a SteamStub version it does not know, or another protection on top)." }
	end
	head = nil
	-- the original first, then the unpacked file over it
	good, err = copy_file(p, p .. BAK)
	if not good then
		pcall(os.remove, p .. BAK)
		cleanup()
		return { ok = false, error = "Could not back up the exe: " .. tostring(err) }
	end
	manifest:set(p, { at = os.time(), size = before, created = false, exe = true })
	good, err = copy_file(out, p)
	if not good then
		copy_file(p .. BAK, p) -- a half-written exe: the original goes back
		pcall(os.remove, p .. BAK)
		manifest:delete(p)
		cleanup()
		return { ok = false, error = "Could not write the unpacked exe (is the game running?): " .. tostring(err) }
	end
	cleanup()
	return { ok = true, before = before, after = after }
end

--- Puts the original exe back (the unpacked one is overwritten) and removes the backup, so the exe can be unpacked again.
function M.restore_exe(path)
	local p = norm(path)
	if not M.unpacked_exe(p) then
		return { ok = false, error = "No backup of this exe." }
	end
	local good, err = copy_file(p .. BAK, p)
	if not good then
		return { ok = false, error = "Could not put the original back (is the game running?): " .. tostring(err) }
	end
	pcall(os.remove, p .. BAK)
	manifest:delete(p)
	return { ok = true }
end

return M
