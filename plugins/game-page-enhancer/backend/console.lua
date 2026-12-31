--[[
	Console games: the emulators on this PC, the folders their own settings name, the games in there, and which of them Steam has already.

	Read only: nothing here writes, not to the emulators' settings either. Adding is done by the frontend through Steam's own shortcut calls
	(consoleGames.ts), which also knows how each emulator is started.

	Emulators come from the user's shortcuts (one that starts an emulator names its place), the folders beside those, the usual program folders,
	and what the user picked. A new emulator is one entry in EMUS here and one in consoleLaunch.ts.

	A disc picture says what it is in its first bytes (`header`); a file whose name ending belongs to one console is that console's; anything else
	belongs to the emulator whose settings name the folder. What cannot be told is left out, never guessed.
]]

local json     = require("json")
local text     = require("text")
local logger   = require("logger")
local importer = require("importer")
local ok_ffi, ffi = pcall(require, "ffi")

local M = {}

local GC, WII, PS1, PS2, PSP, N3DS = 16, 19, 12, 21, 41, 62 -- the site's own numbers of the consoles

local function set(s)
	local out = {}
	for w in s:gmatch("%S+") do
		out[w] = true
	end
	return out
end

local function base(p)
	return tostring(p or ""):gsub("[/\\]+$", ""):match("([^/\\]+)$") or ""
end
local function up(p)
	return tostring(p or ""):gsub("[/\\]+$", ""):match("^(.*)[/\\][^/\\]+$") or ""
end
local function win(p)
	return (tostring(p or ""):gsub("/", "\\"):gsub("\\+$", ""))
end
local function key(p)
	return win(p):lower()
end
M.key = key

local function read(path, from, n)
	local f = text.open(path, "rb")
	if not f then
		return nil
	end
	if from and from > 0 then
		f:seek("set", from)
	end
	local s = f:read(n or "*a")
	f:close()
	return s
end

--- An .ini file as section -> name -> list of values (names in lower case); a name may stand there more than once. Pure.
function M.ini(s)
	local out, sec = {}, ""
	out[""] = {}
	for line in (tostring(s or ""):gsub("^\239\187\191", "") .. "\n"):gmatch("(.-)\r?\n") do
		local name = line:match("^%s*%[(.-)%]%s*$")
		if name then
			sec = name:lower()
			out[sec] = out[sec] or {}
		else
			local k, v = line:match("^%s*([^=;#]-)%s*=%s*(.-)%s*$")
			if k and k ~= "" then
				local t = out[sec]
				t[k:lower()] = t[k:lower()] or {}
				table.insert(t[k:lower()], (v:gsub('^"(.*)"$', "%1")))
			end
		end
	end
	return out
end
local function first(ini, sec, name)
	local t = ini[sec] and ini[sec][name]
	return t and t[1] ~= "" and t[1] or nil
end

local function registry(path, name)
	if not ok_ffi then
		return nil
	end
	local ok, v = pcall(function()
		pcall(ffi.cdef, "long RegGetValueW(void* root, const wchar_t* key, const wchar_t* name, unsigned long flags, unsigned long* type, void* data, unsigned long* size);")
		local function w(s)
			local b = ffi.new("wchar_t[?]", #s + 1)
			for i = 1, #s do
				b[i - 1] = s:byte(i)
			end
			return b
		end
		pcall(ffi.cdef, "int WideCharToMultiByte(unsigned int cp, unsigned long flags, const wchar_t* w, int n, char* out, int size, const char* d, int* used);")
		local buf, size = ffi.new("wchar_t[1024]"), ffi.new("unsigned long[1]", 2048)
		if ffi.load("advapi32").RegGetValueW(ffi.cast("void*", ffi.cast("intptr_t", -2147483647)), w(path), w(name), 2 + 4, nil, buf, size) ~= 0 then
			return nil
		end
		local out = ffi.new("char[4096]")
		local n = ffi.load("kernel32").WideCharToMultiByte(65001, 0, buf, -1, out, 4096, nil, nil)
		return n > 1 and ffi.string(out, n - 1) or nil
	end)
	return ok and v or nil
end

M.registry = registry

local function documents()
	return win(registry("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders", "Personal") or (text.to_utf8(os.getenv("USERPROFILE") or "") .. "\\Documents"))
end
M.documents = documents
local function folder_here(p)
	return p ~= nil and p ~= "" and text.list(p) and true or false
end

-- ---- the emulators ---------------------------------------------------------------------------------------------------------------------

--- A path in an emulator's settings: absolute, or below `home`.
local function under(home, p)
	p = win(p)
	return p:match("^%a:\\") and p or (home .. "\\" .. p)
end

local function lists(home, ini, sec)
	local out = {}
	for _, k in ipairs({ "paths", "recursivepaths" }) do
		for _, p in ipairs(ini[sec] and ini[sec][k] or {}) do
			if p ~= "" then
				out[#out + 1] = under(home, p)
			end
		end
	end
	return out
end

local EMUS = {
	{
		id = "dolphin", exe = "^dolphin%.exe$", ext = set("iso gcm rvz wia wbfs ciso gcz"), systems = { [GC] = true, [WII] = true },
		home = function(dir)
			if text.file_here(dir .. "\\portable.txt") or registry("Software\\Dolphin Emulator", "LocalUserConfig") == "1" then
				return dir .. "\\User"
			end
			local set_path = registry("Software\\Dolphin Emulator", "UserConfigPath")
			if set_path and folder_here(set_path) then
				return win(set_path)
			end
			local docs = documents() .. "\\Dolphin Emulator"
			return folder_here(docs) and docs or (win(text.to_utf8(os.getenv("APPDATA") or "")) .. "\\Dolphin Emulator")
		end,
		config = "Config\\Dolphin.ini",
		folders = function(home, ini)
			local out = {}
			for i = 0, tonumber(first(ini, "general", "isopaths")) and math.min(tonumber(first(ini, "general", "isopaths")), 50) - 1 or -1 do
				local p = first(ini, "general", "isopath" .. i)
				if p then
					out[#out + 1] = under(home, p)
				end
			end
			return out
		end,
		saves = function(home, ini, info)
			if info.sys == WII and #(info.gid or "") >= 4 then
				local hex = info.gid:sub(1, 4):gsub(".", function(c) return string.format("%02x", c:byte()) end)
				return { { (first(ini, "general", "nandrootpath") and win(first(ini, "general", "nandrootpath")) or (home .. "\\Wii")) .. "\\title\\00010000\\" .. hex .. "\\data" } }
			end
			if info.sys ~= GC then
				return {}
			end
			local r = (info.gid or ""):sub(4, 4)
			local region = r == "E" and "USA" or (r == "J" or r == "K") and "JAP" or "EUR"
			local out = {}
			for _, s in ipairs({ "A", "B" }) do
				local how = tonumber(first(ini, "core", "slot" .. s:lower())) or (s == "A" and 8 or 255)
				if how == 8 then -- every save a file of its own, in one folder for all games of a region
					out[#out + 1] = { first(ini, "core", "gcifolder" .. s:lower() .. "path") or (home .. "\\GC\\" .. region .. "\\Card " .. s) }
				elseif how == 1 then -- one file that is the whole memory card
					out[#out + 1] = { first(ini, "core", "memcard" .. s:lower() .. "path") or (home .. "\\GC\\MemoryCard" .. s .. "." .. region .. ".raw"), "file" }
				end
			end
			return out
		end,
	},
	{
		id = "pcsx2", exe = "^pcsx2.*%.exe$", ext = set("iso chd cso zso gz"), systems = { [PS2] = true }, sole = PS2,
		home = function(dir)
			return (text.file_here(dir .. "\\portable.ini") or text.file_here(dir .. "\\portable.txt")) and dir or (documents() .. "\\PCSX2")
		end,
		config = "inis\\PCSX2.ini",
		folders = function(home, ini) return lists(home, ini, "gamelist") end,
		saves = function(home, ini) return { { under(home, first(ini, "folders", "memorycards") or "memcards") } } end,
	},
	{
		id = "duckstation", exe = "^duckstation.*%.exe$", ext = set("cue chd pbp m3u iso"), systems = { [PS1] = true }, sole = PS1,
		home = function(dir)
			if text.file_here(dir .. "\\portable.txt") or text.file_here(dir .. "\\settings.ini") then
				return dir
			end
			local docs = documents() .. "\\DuckStation"
			return folder_here(docs) and docs or (win(text.to_utf8(os.getenv("LOCALAPPDATA") or "")) .. "\\DuckStation")
		end,
		config = "settings.ini",
		folders = function(home, ini) return lists(home, ini, "gamelist") end,
		saves = function(home, ini) return { { under(home, first(ini, "memorycards", "directory") or "memcards") } } end,
	},
	{
		id = "ppsspp", exe = "^ppsspp.*%.exe$", ext = set("iso cso chd pbp"), systems = { [PSP] = true }, sole = PSP,
		home = function(dir)
			return text.file_here(dir .. "\\installed.txt") and (documents() .. "\\PPSSPP") or (dir .. "\\memstick")
		end,
		config = "PSP\\SYSTEM\\ppsspp.ini",
		folders = function(home, ini)
			local p = first(ini, "general", "currentdirectory")
			return p and { under(home, p) } or {}
		end,
		saves = function(home) return { { home .. "\\PSP\\SAVEDATA" } } end,
	},
	{
		-- one program for many consoles: which part of it runs a game, only its own lists say
		id = "retroarch", exe = "^retroarch%.exe$", ext = {}, systems = {},
		home = function(dir)
			local d = win(text.to_utf8(os.getenv("APPDATA") or "")) .. "\\RetroArch"
			return text.file_here(dir .. "\\retroarch.cfg") and dir or folder_here(d) and d or dir
		end,
		config = "retroarch.cfg",
		folders = function() return {} end,
		playlists = true,
		saves = function(home, ini)
			local p = first(ini, "", "savefile_directory")
			return { { (not p or p == "default") and (home .. "\\saves") or (p:gsub("^:", function() return home end)) } }
		end,
	},
	{
		id = "azahar", exe = "^azahar.*%.exe$", also = { "^citra%-qt%.exe$", "^lime3ds.*%.exe$" }, ext = set("3ds cci cxi 3dsx zcci zcxi"), systems = { [N3DS] = true },
		home = function(dir, exe)
			local n = exe:lower()
			return folder_here(dir .. "\\user") and (dir .. "\\user") or (win(text.to_utf8(os.getenv("APPDATA") or "")) .. "\\" .. (n:find("^citra") and "Citra" or n:find("^lime") and "Lime3DS" or "Azahar"))
		end,
		config = "config\\qt-config.ini",
		folders = function(_, ini)
			local out = {}
			for k, v in pairs(ini.ui or {}) do
				if k:match("gamedirs\\%d+\\path$") and v[1]:match("^%a:") then -- ("INSTALLED" and "SYSTEM" stand there too)
					out[#out + 1] = win(v[1])
				end
			end
			return out
		end,
		saves = function(home, _, info)
			local zero = ("0"):rep(32)
			return info.gid and { { home .. "\\sdmc\\Nintendo 3DS\\" .. zero .. "\\" .. zero .. "\\title\\00040000\\" .. info.gid .. "\\data\\00000001" } } or {}
		end,
	},
	-- these play what they are handed; their games are looked for in the folders the user adds
	{ id = "project64", exe = "^project64.*%.exe$", ext = set("z64 n64 v64"), systems = { [2] = true } },
	{ id = "mgba", exe = "^mgba.*%.exe$", ext = set("gba gb gbc"), systems = { [4] = true, [5] = true, [6] = true } },
	{ id = "melonds", exe = "^melonds.*%.exe$", ext = set("nds"), systems = { [18] = true } },
	{ id = "snes9x", exe = "^snes9x.*%.exe$", ext = set("sfc smc"), systems = { [3] = true } },
	{ id = "flycast", exe = "^flycast.*%.exe$", ext = set("gdi chd cdi"), systems = { [40] = true }, sole = 40 },
}
local by_id = {}
for _, e in ipairs(EMUS) do
	by_id[e.id] = e
end

--- The emulator a program is, by its file name, or nil. Pure.
function M.emu_of(exe)
	local n = base(exe):lower()
	for _, e in ipairs(EMUS) do
		if n:match(e.exe) then
			return e.id
		end
		for _, x in ipairs(e.also or {}) do
			if n:match(x) then
				return e.id
			end
		end
	end
end

--- RetroArch as Steam sells it, in every Steam library.
local function from_steam()
	local out = {}
	local ok, libs = pcall(function() return require("workshop").libraries() end)
	for _, l in ipairs(ok and libs or {}) do
		out[#out + 1] = win(l) .. "\\steamapps\\common\\RetroArch\\retroarch.exe"
	end
	return out
end

--- The game file a shortcut hands to an emulator, or nil. The same rules as readStart in frontend/consoleLaunch.ts. Pure.
function M.rom_of(exe, opts)
	exe, opts = tostring(exe or ""), tostring(opts or "")
	local prog, rest = exe:match('^%s*"([^"]+)"%s*(.*)$')
	if not prog then
		prog, rest = exe:match("^%s*(.-%.[eE][xX][eE])%s*(.*)$")
	end
	if not prog then
		return nil
	end
	local all = rest .. " " .. opts
	if not (M.emu_of(prog) or base(prog):lower() == "steam.exe" and all:find("%-applaunch%s+1118310%f[%D]")) then
		return nil
	end
	local rom
	local function look(p)
		p = win(p):gsub("#[^\\]*$", "") -- (a file inside an archive)
		local ext = p:match("^%a:\\.*%.(%w+)$")
		if ext and #ext <= 5 and not ({ dll = 1, exe = 1, cfg = 1, ini = 1 })[ext:lower()] then
			rom = p
		end
	end
	for p in all:gsub('"([^"]*)"', function(p)
		look(p)
		return " "
	end):gmatch("%S+") do
		if not rom then
			look(p)
		end
	end
	return rom
end

--- A folder named after an emulator ("Dolphin-x64", "RetroArch-Win64").
local function named(folder)
	for _, e in ipairs(EMUS) do
		if folder:find(e.id, 1, true) then
			return true
		end
	end
	return folder:find("citra", 1, true) or folder:find("lime3ds", 1, true)
end

local function settings(id, exe)
	local e = by_id[id]
	if not e.home then
		return e, nil, {}
	end
	local home = e.home(up(win(exe)), base(exe))
	return e, home, M.ini(read(home .. "\\" .. e.config) or "")
end

-- ---- what a file is ----------------------------------------------------------------------------------------------------------------------

-- endings only one console has
local EXT = {
	nes = 7, sfc = 3, smc = 3, gb = 4, gbc = 6, gba = 5, z64 = 2, n64 = 2, v64 = 2, nds = 18, sms = 11, gg = 15, pce = 8, a26 = 25, a78 = 51, lnx = 13, ngp = 14, ngc = 14, ws = 53, wsc = 53, vb = 28, gdi = 40,
	gcm = GC, wbfs = WII, ["3ds"] = N3DS, cci = N3DS, cxi = N3DS, ["3dsx"] = N3DS, zcci = N3DS, zcxi = N3DS,
}

-- the parts of RetroArch that play a console, the best known first (file names without "_libretro.dll")
local CORES = {
	[7] = "mesen nestopia fceumm quicknes", [3] = "snes9x bsnes bsnes_hd_beta mesen-s bsnes_mercury_balanced snes9x2010 snes9x2005_plus", [4] = "gambatte sameboy mgba gearboy tgbdual",
	[6] = "gambatte sameboy mgba gearboy tgbdual", [5] = "mgba vbam vba_next gpsp", [2] = "mupen64plus_next parallel_n64", [18] = "melondsds melonds desmume desmume2015",
	[11] = "genesis_plus_gx picodrive gearsystem smsplus", [15] = "genesis_plus_gx gearsystem smsplus", [1] = "genesis_plus_gx picodrive blastem", [8] = "mednafen_pce mednafen_pce_fast",
	[25] = "stella stella2014", [51] = "prosystem", [13] = "handy mednafen_lynx", [14] = "mednafen_ngp race", [53] = "mednafen_wswan", [28] = "mednafen_vb", [40] = "flycast",
}
-- what RetroArch calls its own lists, for a packed game whose name says nothing
local LISTS = { { "super nintendo", 3 }, { "nintendo entertainment", 7 }, { "game boy advance", 5 }, { "game boy color", 6 }, { "game boy", 4 }, { "nintendo 64", 2 }, { "nintendo ds", 18 }, { "mega drive", 1 }, { "master system", 11 }, { "game gear", 15 }, { "dreamcast", 40 } }
local function sys_of_list(name)
	for _, l in ipairs(LISTS) do
		if tostring(name or ""):lower():find(l[1], 1, true) and not tostring(name):lower():find("dsi", 1, true) then
			return l[2]
		end
	end
end
--- The installed part for a console, out of a folder's file names. Pure.
local function pick_core(sys, there)
	for n in (CORES[sys] or ""):gmatch("%S+") do
		if there[n .. "_libretro.dll"] then
			return n .. "_libretro.dll"
		end
	end
end
local function core_for(p, sys)
	if not p.cores then
		p.cores = {}
		local set_dir = first(p.ini or {}, "", "libretro_directory")
		local dir = set_dir and set_dir ~= "default" and win((set_dir:gsub("^:", function() return p.home end))) or (p.home .. "\\cores")
		for _, e in ipairs(text.list(dir) or {}) do
			if not e.is_directory then
				p.cores[e.name:lower()] = win(e.path)
			end
		end
	end
	local n = pick_core(sys, p.cores)
	return n and p.cores[n]
end

--- What a disc picture says about itself: { sys, gid?, name? }, or nil. `get(from, n)` reads bytes. Pure.
function M.header(get)
	local h = get(0, 0x100) or ""
	local at = 0
	if h:sub(1, 4) == "WBFS" then
		at = 0x200
	elseif h:sub(1, 4) == "CISO" and #h == 0x100 and (h:byte(5) + h:byte(6) * 256 + h:byte(7) * 65536) % 0x8000 == 0 then
		at = 0x8000 -- (a PSP .cso starts with the same four letters; its next number is the header's own small size)
	elseif h:sub(1, 3) == "RVZ" or h:sub(1, 3) == "WIA" then
		at = 0x58
	end
	local d = at == 0 and h or (get(at, 0x80) or "")
	local sys = d:sub(0x1D, 0x20) == "\194\51\159\61" and GC or d:sub(0x19, 0x1C) == "\93\28\158\163" and WII or nil
	if sys then
		local gid = d:sub(1, 6)
		return { sys = sys, gid = gid:match("^%w+$") and gid or nil }
	end
	local n = get(0x100, 0x20) or ""
	if n:sub(1, 4) == "NCSD" or n:sub(1, 4) == "NCCH" then
		local id = n:sub(1, 4) == "NCSD" and n:sub(9, 12) or n:sub(25, 28)
		return { sys = N3DS, gid = (id:reverse():gsub(".", function(c) return string.format("%02x", c:byte()) end)) }
	end
	local v = get(0x8000, 0x30) or ""
	if v:sub(2, 6) == "CD001" then
		local who = v:sub(9, 40)
		return who:find("^PSP GAME") and { sys = PSP } or who:find("^PLAYSTATION") and { sys = PS2 } or nil
	end
end

local seen = {} -- path -> { size, what }: a file's first bytes are read once
local function what(path, size)
	local c = seen[key(path)]
	if c and c[1] == size then
		return c[2] or nil
	end
	local f = text.open(path, "rb")
	if not f then
		return nil
	end
	local ok, r = pcall(M.header, function(from, n)
		f:seek("set", from)
		return f:read(n)
	end)
	f:close()
	seen[key(path)] = { size, ok and r or false }
	return ok and r or nil
end

--- "Star Wars - The Clone Wars (USA) (Rev 1)" -> "Star Wars: The Clone Wars"; "Legend of Zelda, The - …" -> "The Legend of Zelda: …". Pure.
function M.title(name)
	local t = name:gsub("%b()", " "):gsub("%b[]", " "):gsub("_", " "):gsub("%s+", " "):gsub("^ ", ""):gsub(" $", "")
	t = t:gsub("^(.-), (%u%l?%l?)%f[%A]", function(a, b)
		return (b == "The" or b == "A" or b == "An") and not a:find(" %- ") and (b .. " " .. a) or nil
	end)
	t = t:gsub(" %- ", ": ", 1)
	return t ~= "" and t or name
end

local function disc_no(name)
	return tonumber(name:lower():match("[%(%[ ]dis[ck] ?(%d+)"))
end

-- ---- looking -----------------------------------------------------------------------------------------------------------------------------

local MAX_FILES = 3000

-- what a folder of the user is looked through for: endings of one console, discs that say what they are, and lists of discs
local GAME = { iso = true, rvz = true, wia = true, ciso = true, m3u = true }
for ext in pairs(EXT) do
	GAME[ext] = true
end

--- `mixed`: a folder of the user, with PC games in it as well. A folder in it that holds a program is a PC game: nothing in there is looked at.
local function walk(dir, depth, out, mixed, list, inner)
	local here = (list or text.list)(dir) or {}
	if mixed and inner then
		for _, e in ipairs(here) do
			if not e.is_directory and e.name:lower():match("%.exe$") and not M.emu_of(e.name) then
				return
			end
		end
	end
	for _, e in ipairs(here) do
		if #out >= MAX_FILES then
			return
		end
		if e.is_directory then
			if depth > 0 and not e.is_symlink and not e.name:match("^[%.%$]") then
				walk(e.path, depth - 1, out, mixed, list, true)
			end
		else
			local ext = e.name:match("%.(%w+)$")
			if ext and (not mixed or GAME[ext:lower()]) then
				out[#out + 1] = { path = e.path, name = e.name:sub(1, #e.name - #ext - 1), ext = ext:lower(), size = e.size, dir = dir }
			end
		end
	end
end

--- The emulators found: { { id, path, home, folders } }. `extra`: programs the user picked.
--- `dirs`: folders the user added; an emulator may lie in one, or one level deeper in a folder named after it.
function M.programs(list, extra, dirs)
	local out, have = {}, {}
	local function try(path)
		path = win(path)
		local id = M.emu_of(path)
		if not id or have[key(path)] or not text.file_here(path) then
			return
		end
		have[key(path)] = true
		local ok, e, home, ini = pcall(settings, id, path)
		local p = { id = id, path = path, name = base(path):gsub("%.%w+$", ""), folders = {} }
		if ok and home then
			p.home = home
			if by_id[id].playlists then
				p.ini = ini
			end
			local ok2, f = pcall(e.folders, home, ini)
			p.folders = ok2 and f or {}
		end
		out[#out + 1] = p
	end
	local function look_in(dir)
		for _, e in ipairs(text.list(dir) or {}) do
			if not e.is_directory and M.emu_of(e.name) then
				try(e.path)
			end
		end
	end
	for _, p in ipairs(extra or {}) do
		try(p)
	end
	for _, d in ipairs(dirs or {}) do
		look_in(win(d))
		for _, e in ipairs(text.list(win(d)) or {}) do
			if e.is_directory and named(e.name:lower()) then
				look_in(e.path)
			end
		end
	end
	for _, s in ipairs(list) do
		try(s.exe_as)
	end
	for _, p in ipairs(from_steam()) do
		try(p)
	end
	-- emulators mostly live side by side: "Emulators\This\this.exe", "Emulators\That\that.exe"
	local roots = {}
	for _, p in ipairs(out) do
		roots[up(up(p.path))] = true
	end
	for _, v in ipairs({ "ProgramFiles", "ProgramFiles(x86)" }) do
		if os.getenv(v) then
			roots[win(text.to_utf8(os.getenv(v)))] = true
		end
	end
	roots[win(text.to_utf8(os.getenv("LOCALAPPDATA") or "")) .. "\\Programs"] = true
	for root in pairs(roots) do
		if #root > 3 then
			for _, e in ipairs(text.list(root) or {}) do
				local n = e.name:lower()
				-- only folders named after an emulator, so nothing else of a program folder is opened
				if e.is_directory and named(n) then
					look_in(e.path)
				end
			end
		end
	end
	return out
end

--- The emulators without those the user hid (`skip`: their paths), and how many that were. Pure.
function M.without(programs, skip)
	local off, out = {}, {}
	for _, s in ipairs(skip or {}) do
		off[key(win(s))] = true
	end
	for _, p in ipairs(programs) do
		if not off[key(p.path)] then
			out[#out + 1] = p
		end
	end
	return out, #programs - #out
end

--- { ok, programs, hidden, games = { { id, file, name, title, sys?, gid?, size, emu, exe, core?, shortcut?, shortcut_name?, opts? } } }
--- opts = { programs = {..}, folders = {..}, emus = {..}, skip = {..} }: what the user added; `skip`: emulators they hid; `emus`: folders looked in for an emulator only.
function M.look(steamid3, opts)
	local list = importer.shortcuts(steamid3)
	if not list then
		return { ok = false, error = "Steam\226\128\153s list of shortcuts could not be read." }
	end
	local t0 = os.clock()
	local dirs = {}
	for _, from in ipairs({ opts.folders or {}, opts.emus or {} }) do
		for _, d in ipairs(from) do
			dirs[#dirs + 1] = d
		end
	end
	local programs, hidden = M.without(M.programs(list, opts.programs, dirs), opts.skip)
	local games, have = {}, {}
	local function add(f, sys, gid, p, core, title)
		if have[key(f.path)] then
			return
		end
		have[key(f.path)] = true
		local g = { id = key(f.path), file = win(f.path), name = f.name, title = title or M.title(f.name), sys = sys, gid = gid, size = f.size, emu = p.id, exe = p.path, core = core }
		for _, s in ipairs(list) do
			if s.opts:gsub("/", "\\"):lower():find(g.id, 1, true) then
				g.shortcut, g.shortcut_name, g.opts, g.shortcut_exe = s.appid, s.name, s.opts, s.exe_as
				break
			end
		end
		games[#games + 1] = g
	end
	local function for_system(sys, ext, prefer)
		if prefer and prefer.systems[sys] and prefer.e.ext[ext] then
			return prefer.p
		end
		for _, p in ipairs(programs) do
			if by_id[p.id].systems[sys] and by_id[p.id].ext[ext] then
				return p
			end
		end
		for _, p in ipairs(programs) do
			local core = by_id[p.id].playlists and EXT[ext] == sys and core_for(p, sys)
			if core then
				return p, core
			end
		end
	end
	local function folder(dir, owner)
		local files, lists_here = {}, {}
		walk(dir, 3, files, owner == nil)
		for _, f in ipairs(files) do
			if f.ext == "m3u" then
				lists_here[f.dir] = true
			end
		end
		for _, f in ipairs(files) do
			local e = owner and by_id[owner.id]
			local disc = disc_no(f.name)
			if not (disc and (disc > 1 or lists_here[f.dir])) then
				local sys, gid = EXT[f.ext], nil
				if f.ext == "iso" or f.ext == "gcm" or f.ext == "rvz" or f.ext == "wia" or f.ext == "wbfs" or f.ext == "ciso" then
					local h = what(f.path, f.size)
					sys, gid = h and h.sys or sys, h and h.gid or nil
				end
				if not sys and e and e.sole and e.ext[f.ext] then
					sys = e.sole
				end
				local p, core
				if sys then
					p, core = for_system(sys, f.ext, owner and { p = owner, e = e, systems = e.systems })
				end
				if p then
					add(f, sys, gid, p, core)
				end
			end
		end
	end
	for _, p in ipairs(programs) do
		for _, d in ipairs(p.folders) do
			folder(d, p)
		end
		if by_id[p.id].playlists then
			for _, l in ipairs(text.list((p.home or "") .. "\\playlists") or {}) do
				if l.name:lower():match("%.lpl$") and not l.name:lower():match("^content_") then
					local ok, j = pcall(json.decode, read(l.path) or "")
					for _, it in ipairs(ok and type(j) == "table" and type(j.items) == "table" and j.items or {}) do
						local core = type(it) == "table" and tostring(it.core_path or "") or ""
						core = (core == "" or core == "DETECT") and tostring(j.default_core_path or "") or core
						core = core:gsub("^:", function() return p.home end)
						local file = type(it) == "table" and tostring(it.path or "") or ""
						local sys = EXT[(file:match("%.(%w+)$") or ""):lower()] or sys_of_list(type(it) == "table" and it.db_name) or sys_of_list(l.name)
						if not core:lower():match("%.dll$") and sys then
							core = core_for(p, sys) or "" -- RetroArch writes DETECT for every game it found by itself
						end
						if core:lower():match("%.dll$") and file ~= "" and text.file_here((file:gsub("#.*$", ""))) and #games < MAX_FILES then
							local n = base(file):gsub("%.%w+$", "")
							add({ path = file, name = n, size = 0 }, sys, nil, p, win(core), it.label ~= "" and type(it.label) == "string" and M.title(it.label) or nil)
						end
					end
				end
			end
		end
	end
	for _, d in ipairs(opts.folders or {}) do
		folder(win(d), nil)
	end
	table.sort(games, function(a, b)
		return a.title:lower() < b.title:lower()
	end)
	logger:info(string.format("console games: %d program(s), %d game(s), %.2f s cpu", #programs, #games, os.clock() - t0))
	for _, p in ipairs(programs) do
		p.ini, p.cores = nil, nil
	end
	return { ok = true, programs = programs, hidden = hidden, games = games }
end

-- ---- the fingerprint the site knows a game by ----------------------------------------------------------------------------------------------

local function md5(feed)
	pcall(ffi.cdef, "typedef struct { unsigned int i[2]; unsigned int buf[4]; unsigned char rest[64]; unsigned char digest[16]; } GPE_MD5;")
	pcall(ffi.cdef, "void MD5Init(GPE_MD5* c); void MD5Update(GPE_MD5* c, const void* p, unsigned int n); void MD5Final(GPE_MD5* c);")
	local dll, c = ffi.load("advapi32"), ffi.new("GPE_MD5")
	dll.MD5Init(c)
	feed(function(s)
		dll.MD5Update(c, s, #s)
	end)
	dll.MD5Final(c)
	return (ffi.string(c.digest, 16):gsub(".", function(b) return string.format("%02x", b:byte()) end))
end

local function be32(s, at)
	local a, b, c, d = s:byte(at + 1, at + 4)
	return d and ((a * 256 + b) * 256 + c) * 256 + d or 0
end

local WHOLE = { [1] = true, [4] = true, [5] = true, [6] = true, [11] = true, [14] = true, [15] = true, [28] = true, [53] = true }

--- The site's fingerprint of a game file, or nil when this kind of file is not covered (then only the name can say what it is).
--- `get(from, n)` reads bytes. GameCube: the disc's start up to the end of its loader, then every part of its main program.
function M.fingerprint(sys, ext, get, size, wrong)
	if not ok_ffi then
		return nil
	end
	if sys == GC and (ext == "iso" or ext == "gcm") then
		return md5(function(put)
			local h = get(0x2440, 0x20)
			put(get(0, math.min(0x2440 + 0x20 + be32(h, 0x14) + be32(h, 0x18), 1024 * 1024)))
			local dol = be32(get(0x420, 4), 0)
			local t = get(dol, 0xD8)
			for i = 0, 17 do
				local from, n = be32(t, i * 4), be32(t, 0x90 + i * 4)
				if n > 64 * 1024 * 1024 then
					error("not a game disc")
				end
				if n > 0 then
					put(get(wrong and dol + from or from, n)) -- (the site counts from the start of the disc)
				end
			end
		end)
	end
	if size > 64 * 1024 * 1024 then
		return nil
	end
	if WHOLE[sys] then
		return md5(function(put) put(get(0, size)) end)
	elseif sys == 7 then
		return md5(function(put) put(get(get(0, 4) == "NES\26" and 16 or 0, size)) end)
	elseif sys == 3 then
		return md5(function(put) put(get(size % 1024 == 512 and 512 or 0, size)) end)
	end
end

function M.hash(file, sys)
	local ext = (file:match("%.(%w+)$") or ""):lower()
	local size = M.size(file)
	local f = size and text.open(file, "rb")
	if not f then
		return nil
	end
	local ok, r = pcall(M.fingerprint, tonumber(sys), ext, function(from, n)
		f:seek("set", from)
		return f:read(n) or ""
	end, size)
	f:close()
	return ok and r or nil
end

--- The size of one file, or nil when it is not there.
function M.size(file)
	for _, e in ipairs(text.list(up(win(file))) or {}) do
		if not e.is_directory and e.name:lower() == base(file):lower() then
			return e.size
		end
	end
end

--- The rules on made-up bytes, for Run diagnostics: a list of what is wrong. `wrong`: works out a disc the way that is known to be false.
function M.selftest(wrong)
	local bad = {}
	local function want(ok, what)
		if not ok then
			bad[#bad + 1] = what
		end
	end
	local function bytes(s)
		return function(from, n) return s:sub(from + 1, from + n) end
	end
	local function u32(n)
		return string.char(math.floor(n / 16777216) % 256, math.floor(n / 65536) % 256, math.floor(n / 256) % 256, n % 256)
	end
	local function head(gid, at, magic)
		return gid .. ("\0"):rep(at - #gid) .. magic .. ("\0"):rep(0x200 - at - 4)
	end
	local gc = head("GDIE01", 0x1C, "\194\51\159\61")
	local h = M.header(bytes(gc))
	want(h and h.sys == GC and h.gid == "GDIE01", "a GameCube disc is not recognised")
	h = M.header(bytes("RVZ\1" .. ("\0"):rep(0x54) .. head("RDIE01", 0x18, "\93\28\158\163")))
	want(h and h.sys == WII and h.gid == "RDIE01", "a packed Wii disc is not recognised")
	h = M.header(bytes(("\0"):rep(0x8000) .. "\1CD001\1\0PSP GAME" .. (" "):rep(40)))
	want(h and h.sys == PSP, "a PSP disc is not recognised")
	h = M.header(bytes(("\0"):rep(0x100) .. "NCSD\0\0\0\0\0\52\18\0\0\0\4\0" .. ("\0"):rep(0x40)))
	want(h and h.sys == N3DS and h.gid == "00123400", "a 3DS game is not recognised")
	want(M.header(bytes(("x"):rep(0x9000))) == nil and M.header(bytes("")) == nil, "any file is taken for a game")
	local tree = {
		["G"] = { { name = "Quest", path = "G\\Quest", is_directory = true }, { name = "Roms", path = "G\\Roms", is_directory = true }, { name = "setup.exe", path = "G\\setup.exe" } },
		["G\\Quest"] = { { name = "quest.exe", path = "G\\Quest\\quest.exe" }, { name = "bonus.gba", path = "G\\Quest\\bonus.gba" } },
		["G\\Roms"] = { { name = "Diag.gba", path = "G\\Roms\\Diag.gba" }, { name = "read me.txt", path = "G\\Roms\\read me.txt" } },
	}
	local seen_here = {}
	walk("G", 3, seen_here, not wrong, function(d) return tree[d] end)
	want(#seen_here == 1 and seen_here[1].name == "Diag", "files of a PC game are taken for console games")
	want(pick_core(3, { ["mgba_libretro.dll"] = 1, ["bsnes_libretro.dll"] = 1, ["snes9x_libretro.dll"] = 1 }) == "snes9x_libretro.dll" and not pick_core(3, { ["mgba_libretro.dll"] = 1 }), "RetroArch does not get the part for a console")
	want(sys_of_list("Nintendo - Super Nintendo Entertainment System.lpl") == 3 and sys_of_list("Nintendo - Game Boy Advance.lpl") == 5 and sys_of_list("Nintendo - Game Boy.lpl") == 4, "RetroArch's own lists are not told apart")
	want(M.rom_of('"C:\\e\\retroarch.exe"', '-f -L "C:\\e\\cores\\snes9x_libretro.dll" "E:\\r\\A b.sfc"') == "E:\\r\\A b.sfc" and M.rom_of('"C:\\Steam\\steam.exe"', '-applaunch 1118310 -L c.dll E:/r/a.zip#a.sfc') == "E:\\r\\a.zip"
		and not M.rom_of('"C:\\g\\game.exe"', '"E:\\r\\a.sfc"') and not M.rom_of('"C:\\Steam\\steam.exe"', '-applaunch 11183101 E:\\a.sfc'), "the game file of a shortcut is not read")
	want(M.title("Star Wars - The Clone Wars (USA) (Rev 1)") == "Star Wars: The Clone Wars" and M.title("Legend of Diag, The - Part One [!]") == "The Legend of Diag: Part One", "a file name is not turned into a title")
	local left, gone = M.without({ { path = "C:\\A\\one.exe" }, { path = "C:\\B\\two.exe" } }, not wrong and { "c:/a/ONE.exe", "C:\\C\\three.exe" } or {})
	if #left ~= 1 or gone ~= 1 or left[1].path ~= "C:\\B\\two.exe" then
		bad[#bad + 1] = "a hidden emulator is still used"
	end
	local ini = M.ini("[General]\r\nISOPath0 = E:\\Games\r\n[GameList]\nRecursivePaths = A\nRecursivePaths = B\n")
	want(ini.general.isopath0[1] == "E:\\Games" and #ini.gamelist.recursivepaths == 2, "an emulator's settings are not read")
	want(M.fingerprint(4, "gb", bytes("abc"), 3) == "900150983cd24fb0d6963f7d28e17f72", "a fingerprint is wrong")
	want(M.fingerprint(7, "nes", bytes("NES\26" .. ("\0"):rep(12) .. "abc"), 19) == "900150983cd24fb0d6963f7d28e17f72", "the added start of a file is counted")
	-- a small disc: 0x2480 bytes of start (loader of 0x10 + 0x10), the program at 0x3000 with one part that lies at 0x4000 of the disc
	local start = gc .. ("\0"):rep(0x420 - #gc) .. u32(0x3000) .. ("\0"):rep(0x2440 + 0x14 - 0x424) .. u32(0x10) .. u32(0x10) .. ("\0"):rep(0x2480 - 0x2440 - 0x1C)
	local dol = u32(0x4000) .. ("\0"):rep(0x90 - 4) .. u32(3) .. ("\0"):rep(0xD8 - 0x94)
	local disc = start .. ("\0"):rep(0x3000 - #start) .. dol .. ("\0"):rep(0x1000 - #dol) .. "abc" .. ("z"):rep(0x3100)
	local whole = start .. "abc"
	want(M.fingerprint(GC, "iso", bytes(disc), #disc, wrong) == M.fingerprint(4, "gb", bytes(whole), #whole), "the fingerprint of a GameCube disc is wrong")
	return bad
end

--- Where the emulator keeps the saves of this game: { { path, kind } }, only what is there.
function M.saves(exe, file)
	local id = M.emu_of(exe)
	if not id then
		return {}
	end
	local e, home, ini = settings(id, exe)
	local out = {}
	if not e.saves then
		return out
	end
	for _, s in ipairs(e.saves(home, ini, what(win(file), M.size(file)) or {})) do
		local path, kind = win(s[1]), s[2] or "folder"
		if kind == "file" and text.file_here(path) or kind == "folder" and folder_here(path) then
			out[#out + 1] = { path = path, kind = kind }
		end
	end
	return out
end

return M
