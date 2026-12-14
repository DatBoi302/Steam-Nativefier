--[[
	Games from other stores that can be added to the Steam library (the importer), and which of them are already there.

	Read only: `scan` lists, nothing is added or changed here. Adding is done by the frontend through Steam's own shortcut calls; this
	module keeps the record of what the importer made (`imports.json`: shortcut appid -> store, id, made, when) so it can be undone and
	so owned-but-not-installed games keep their state between Steam sessions.

	Sources (each record is checked against files on disk; stores.lua reads them):
	  GOG   installed: GOG's registry entries with their folder on disk (DLC left out).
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
local base64 = require("base64")
local millennium = require("millennium")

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
		}
	end
	return out
end

local epic_cat -- base games of the Epic catalog, read once per Steam session
local function epic_owned()
	if epic_cat ~= nil then
		return epic_cat or nil
	end
	epic_cat = false
	local pd = os.getenv("ProgramData") or "C:\\ProgramData"
	local f = io.open(pd .. "\\Epic\\EpicGamesLauncher\\Data\\Catalog\\catcache.bin", "rb")
	if not f then
		return nil
	end
	local raw = f:read("*a")
	f:close()
	local ok, items = pcall(function()
		return json.decode(base64.decode(raw) or "")
	end)
	if not ok or type(items) ~= "table" then
		logger:warn("importer: Epic catalog could not be read")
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

local function file_exists(p)
	local f = p and io.open(p, "rb")
	if f then
		f:close()
		return true
	end
	return false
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
		if exe ~= "" and s.exe == exe then
			return s
		end
		if not inner and folder ~= "" and (inside(s.exe, folder) or inside(s.dir, folder)) then
			inner = s
		end
	end
	return inner
end

--- Every store game found, with `shortcut` (appid) when Steam already has it. `{ ok, stores = { gog = {..}, epic = {..} }, games = [..] }`.
function M.scan(steamid3)
	local list = shortcuts(steamid3)
	if not list then
		return { ok = false, error = "could not read the Steam shortcuts of this account" }
	end
	local recs = stores.records()
	local made = imports().data or {}
	local games, status = {}, {}
	local function add(g)
		local s = existing(list, g)
		if s then
			g.shortcut, g.shortcut_name = s.appid, s.name
			local rec = made[tostring(s.appid)]
			g.imported = type(rec) == "table" and rec.made == true or nil
		end
		games[#games + 1] = g
	end

	-- GOG: installed only (the owned list needs Galaxy or a sign-in)
	-- a registry entry counts only when the game is really there: its exe, or GOG's own file for this id in the folder (21 of 44 entries on
	-- the owner's PC pointed at empty folders or at another game copied over the install)
	local gog_n = 0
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
	local owned = epic_owned()
	local seen = {}
	for _, o in ipairs(owned or {}) do
		local r = by_app[o.app:lower()]
		seen[o.app:lower()] = true
		add({
			store = "epic", id = o.app, app = o.app, ns = o.ns, item = o.item, title = o.title, cover = o.cover, installed = r ~= nil,
			folder = r and r.folder or nil, exe = r and r.exe or nil,
		})
	end
	-- installed but not in the catalog file (a launcher that has not written it yet)
	for app, r in pairs(by_app) do
		if not seen[app] then
			add({ store = "epic", id = r.app, app = r.app, ns = r.ns, item = r.item, title = r.title or r.app, installed = true, folder = r.folder, exe = r.exe })
		end
	end
	status.epic = { ok = owned ~= nil, owned = owned and #owned or 0, installed = #(recs.epic or {}), reason = owned == nil and "Epic's library file was not found" or nil }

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
	It is kept outside the plugin (%LOCALAPPDATA%\Steam Nativefier) so the shortcuts keep working if the plugin is removed.
]]

local LAUNCH_VERSION = "1"
local LAUNCH_SOURCE = [==[
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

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

	static string Field(string json, string key)
	{
		Match m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"");
		return m.Success ? Regex.Unescape(m.Groups[1].Value) : null;
	}

	// { install folder, namespace, catalog item } of an installed Epic game, or null
	static string[] Epic(string app)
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

	static void Open(string uri)
	{
		ProcessStartInfo psi = new ProcessStartInfo(uri);
		psi.UseShellExecute = true;
		Process p = Process.Start(psi);
		if (p != null) p.Dispose();
	}

	static bool Running(string root)
	{
		foreach (Process p in Process.GetProcesses())
		{
			string path = null;
			try { path = PathOf(p.Id); } catch { }
			p.Dispose();
			if (path != null && path.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return true;
		}
		return false;
	}

	[STAThread]
	static int Main(string[] args)
	{
		if (args.Length < 2 || args[0] != "epic") return 2;
		string app = args[1];
		string mode = args.Length > 2 ? args[2] : "launch";
		string[] m = Epic(app);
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
		// the launcher may update the game first: wait up to 5 minutes for it, then while any of its programs runs (5 s grace for restarts)
		DateTime until = DateTime.Now.AddMinutes(5);
		bool seen = false;
		int quiet = 0;
		while (true)
		{
			if (Running(root)) { seen = true; quiet = 0; }
			else if (seen) { if (++quiet >= 5) return 0; }
			else if (DateTime.Now > until) return 1;
			Thread.Sleep(1000);
		}
	}
}
]==]

local function launcher_dir()
	local la = os.getenv("LOCALAPPDATA")
	return la and (la .. "\\Steam Nativefier") or nil
end

--- The store launcher's path, compiled on first use (and again when its source changes). Returns path or nil, error.
function M.launcher()
	local dir = launcher_dir()
	if not dir then
		return nil, "LOCALAPPDATA is not set"
	end
	local exe = dir .. "\\gpe_store.exe"
	local stamp = dir .. "\\gpe_store.version"
	local f = io.open(stamp, "rb")
	local have = f and f:read("*a") or ""
	if f then
		f:close()
	end
	if have == LAUNCH_VERSION and file_exists(exe) then
		return exe
	end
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
	proc.run_wait('"' .. csc:gsub("/", "\\") .. '" /nologo /target:winexe /optimize+ /out:"' .. tmp .. '" "' .. src .. '"', 60000)
	if not file_exists(tmp) then
		return file_exists(exe) and exe or nil, "the store launcher did not compile"
	end
	os.remove(exe) -- fails while a game started through it runs: the old one is kept until next time
	if not os.rename(tmp, exe) then
		os.remove(tmp)
		return file_exists(exe) and exe or nil, "the store launcher is in use"
	end
	local w = io.open(stamp, "wb")
	if w then
		w:write(LAUNCH_VERSION)
		w:close()
	end
	return exe
end

--- Opens the store's install page for an owned game (Epic: the launcher's Install dialog).
function M.install(store, app, ns, item)
	if store ~= "epic" or not tostring(app or ""):match("^[%w%-_%.]+$") then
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
	return proc.spawn_detached('"' .. exe .. '" epic ' .. app .. " install " .. arg(ns) .. " " .. arg(item)) and true or false
end

return M
