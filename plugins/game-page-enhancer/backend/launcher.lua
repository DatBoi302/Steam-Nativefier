--[[
	Launch fix for gbe_fork games that check their own AppID.

	Steam starts every non-Steam shortcut with SteamAppId = the shortcut's own id. gbe_fork prefers that variable over steam_appid.txt (no setting
	changes it), so the game sees the wrong AppID; games that check it (Heathen Steamworks: A Tale of Silent Depths) quit at the main menu.
	Verified 2026-12-08: same exe, same env except SteamAppId = the real id -> the game runs; SteamGameId / SteamOverlayGameId (the overlay's
	ids) can stay as Steam set them (gbe_fork can't parse those 64-bit values on Windows and ignores them).

	Windows launch options don't go through a shell (`%command%` is not honoured for shortcuts), so the only lever is the program the shortcut
	starts: a tiny launcher (gpe_launch.exe, compiled once with the C# compiler every Windows 10/11 has) is put beside the game's exe with
	gpe_launch.ini (exe=<the game's exe>, appid=<real id>). It sets SteamAppId, starts the game with the same arguments and folder, and waits for
	it, so Steam keeps tracking the game. It lives in the game folder, so the game still starts if this plugin is removed.
]]

local millennium = require("millennium")
local ok_proc, proc = pcall(require, "proc")
local ok_fs, fs = pcall(require, "fs")

local M = {}

local VERSION = 1
local paths = require("paths")
local BIN = paths.tool("bin")
M.NAME = "gpe_launch.exe"
M.INI = "gpe_launch.ini"

local SOURCE = [[
using System;
using System.Diagnostics;
using System.IO;

// gpe_launch (Steam Nativefier): starts the game named in gpe_launch.ini beside it with SteamAppId = the game's real AppID (Steam sets the
// shortcut's own id, which gbe_fork prefers over steam_appid.txt), passes on its own arguments and waits, so Steam keeps tracking the game.
static class GpeLaunch
{
	[STAThread]
	static int Main()
	{
		string dir = Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location);
		string exe = null, appid = null;
		foreach (string line in File.ReadAllLines(Path.Combine(dir, "gpe_launch.ini")))
		{
			int i = line.IndexOf('=');
			if (i <= 0) continue;
			string k = line.Substring(0, i).Trim().ToLowerInvariant(), v = line.Substring(i + 1).Trim();
			if (k == "exe") exe = v; else if (k == "appid") appid = v;
		}
		if (string.IsNullOrEmpty(exe)) return 1;
		if (!Path.IsPathRooted(exe)) exe = Path.Combine(dir, exe);
		string cl = Environment.CommandLine.TrimStart(), rest;
		if (cl.StartsWith("\"")) { int e = cl.IndexOf('"', 1); rest = e < 0 ? "" : cl.Substring(e + 1); }
		else { int e = cl.IndexOf(' '); rest = e < 0 ? "" : cl.Substring(e); }
		ProcessStartInfo psi = new ProcessStartInfo(exe, rest.Trim());
		psi.UseShellExecute = false;
		psi.WorkingDirectory = Environment.CurrentDirectory;
		if (!string.IsNullOrEmpty(appid)) psi.EnvironmentVariables["SteamAppId"] = appid;
		using (Process p = Process.Start(psi))
		{
			p.WaitForExit();
			return p.ExitCode;
		}
	}
}
]]

local function norm(p)
	return (tostring(p or ""):gsub("\\", "/"):gsub('^"', ""):gsub('"$', ""))
end

local function exists(p)
	local f = io.open(p, "rb")
	if f then
		f:close()
		return true
	end
	return false
end

local function copy_file(src, dst)
	local i = io.open(src, "rb")
	if not i then
		return false
	end
	local data = i:read("*a")
	i:close()
	local o = io.open(dst, "wb")
	if not o then
		return false
	end
	o:write(data)
	o:close()
	return true
end

local function mkdir(p)
	if ok_fs and fs.create_directories then
		pcall(fs.create_directories, p)
	else
		os.execute('mkdir "' .. p:gsub("/", "\\") .. '" 2>nul')
	end
end

local function csc()
	local win = os.getenv("WINDIR") or "C:/Windows"
	for _, fw in ipairs({ "Framework64", "Framework" }) do
		local p = norm(win) .. "/Microsoft.NET/" .. fw .. "/v4.0.30319/csc.exe"
		if exists(p) then
			return p
		end
	end
	return nil
end

--- The .NET Framework C# compiler every Windows 10/11 has, or nil (the importer's store launcher is built with it too).
M.csc = csc

--- The compiled launcher in the plugin folder (built on first use). Returns path or nil, error.
function M.build()
	local out = BIN .. "/gpe_launch_v" .. VERSION .. ".exe"
	if exists(out) then
		return out
	end
	local compiler = csc()
	if not compiler then
		return nil, "the .NET Framework C# compiler (csc.exe) was not found"
	end
	if not ok_proc or not proc.run_wait then
		return nil, "cannot run the compiler"
	end
	mkdir(BIN)
	local src = BIN .. "/gpe_launch.cs"
	local f = io.open(src, "wb")
	if not f then
		return nil, "cannot write " .. src
	end
	f:write(SOURCE)
	f:close()
	local w = function(p)
		return '"' .. p:gsub("/", "\\") .. '"'
	end
	local ran = proc.run_wait(w(compiler) .. " /nologo /target:winexe /optimize+ /out:" .. w(out) .. " " .. w(src), 60000)
	if not ran or not exists(out) then
		return nil, "the launcher did not compile"
	end
	return out
end

local function dir_of(exe)
	return norm(exe):match("^(.*)/[^/]*$")
end

--- True when the folder of `exe` holds our launcher.
function M.is_wrapped(dir)
	return dir ~= nil and exists(norm(dir) .. "/" .. M.NAME) and exists(norm(dir) .. "/" .. M.INI)
end

--- Puts the launcher beside the game's exe. Returns { ok, launcher?, error? }.
function M.wrap(exe, appid)
	exe = norm(exe)
	local dir = dir_of(exe)
	if not dir or not exists(exe) then
		return { ok = false, error = "the game's exe was not found" }
	end
	if exe:lower():sub(-#M.NAME) == M.NAME then
		return { ok = false, error = "already wrapped" }
	end
	local built, err = M.build()
	if not built then
		return { ok = false, error = err }
	end
	local launcher = dir .. "/" .. M.NAME
	if not copy_file(built, launcher) then
		return { ok = false, error = "cannot write " .. launcher }
	end
	local f = io.open(dir .. "/" .. M.INI, "wb")
	if not f then
		os.remove(launcher)
		return { ok = false, error = "cannot write " .. M.INI }
	end
	f:write("; Steam Nativefier: gpe_launch.exe starts this game with its real Steam AppID (some games quit when they see the shortcut's id).\r\n")
	f:write("exe=" .. exe:match("[^/]*$") .. "\r\n")
	f:write("appid=" .. tostring(appid) .. "\r\n")
	f:close()
	return { ok = true, launcher = launcher }
end

--- The game's own exe when `exe` is our launcher (read from the ini beside it), else `exe` unchanged. Every backend reader of a shortcut's
--- exe (bitness, version, save lookups) goes through this, so the launcher never stands in for the game.
function M.real_exe(exe)
	if type(exe) ~= "string" or exe == "" then
		return exe
	end
	local p = norm(exe:gsub('^"', ""):gsub('"$', ""))
	if p:lower():sub(-#M.NAME - 1) ~= "/" .. M.NAME then
		return exe
	end
	local dir = dir_of(p)
	local f = dir and io.open(dir .. "/" .. M.INI, "rb")
	if not f then
		return exe
	end
	local body = f:read("*a") or ""
	f:close()
	local name = body:match("[\r\n]exe=([^\r\n]+)") or body:match("^exe=([^\r\n]+)")
	return name and (dir .. "/" .. name) or exe
end

--- Removes the launcher and its ini from `dir`.
function M.unwrap(dir)
	dir = norm(dir)
	os.remove(dir .. "/" .. M.NAME)
	os.remove(dir .. "/" .. M.INI)
	return not M.is_wrapped(dir)
end

--- Copies a folder tree (robocopy, no window). Existing files in `dst` are kept; with `newer`, files that are newer in `src` replace them.
--- `since`: only what was written from that day on.
function M.copy_tree(src, dst, newer, since)
	if not ok_proc or not proc.run_wait then
		return false
	end
	local w = function(p)
		return '"' .. norm(p):gsub("/", "\\") .. '"'
	end
	local ran, code = proc.run_wait("robocopy " .. w(src) .. " " .. w(dst) .. (newer and " /E /XO" or " /E /XC /XN /XO") .. (since and os.date(" /MAXAGE:%Y%m%d", since) or "") .. " /R:1 /W:1 /NP /NJH /NJS", 120000)
	return ran and (tonumber(code) or 8) < 8
end

return M
