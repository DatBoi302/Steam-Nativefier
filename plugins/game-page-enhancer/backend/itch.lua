--[[
	Downloading an owned itch.io game into a folder of the user's choice.

	The backend only asks itch.io which files the game has. The download itself runs in a helper of its own (gpe_fetch.exe): it streams to
	disk, unpacks, writes its progress to <data>/downloads/<appid>.status and outlives a UI reload or a Steam restart. The sign-in reaches
	it in a job file that only this Windows user can decrypt (DPAPI) and that it deletes at once; nothing secret is on a command line.
]]

local http = require("http")
local json = require("json")
local logger = require("logger")
local paths = require("paths")

local M = {}

local VERSION = "3"

local SOURCE = [==[
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

// gpe_fetch (Steam Nativefier): downloads one itch.io file, unpacks it and reports progress. gpe_fetch.exe <job file>
static class GpeFetch
{
	static string statusFile, cancelFile, dest, state = "downloading", error = "", folder = "";
	static long done, total;
	static bool created;
	static readonly object gate = new object();

	static void Report()
	{
		lock (gate)
		{
			try
			{
				string s = "state=" + state + "\ndone=" + done + "\ntotal=" + total + "\nfolder=" + folder + "\nerror=" + error
					+ "\nat=" + (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds + "\n";
				File.WriteAllText(statusFile + ".tmp", s, new UTF8Encoding(false));
				if (File.Exists(statusFile)) File.Delete(statusFile);
				File.Move(statusFile + ".tmp", statusFile);
			}
			catch { }
		}
	}

	static void CheckCancel()
	{
		if (File.Exists(cancelFile)) throw new OperationCanceledException();
	}

	// where the file may be asked for: itch.io's API (or this PC, for testing); where it may be sent on to: https only
	static bool Allowed(Uri u, bool first)
	{
		if (u.Scheme == "http" && u.Host == "127.0.0.1") return true;
		if (u.Scheme != "https") return false;
		return !first || u.Host == "api.itch.io";
	}

	static HttpWebResponse Ask(string url, string token)
	{
		Uri u = new Uri(url);
		bool first = true;
		for (int hop = 0; hop < 8; hop++)
		{
			if (!Allowed(u, first)) throw new Exception("refused address");
			HttpWebRequest req = (HttpWebRequest)WebRequest.Create(u);
			req.AllowAutoRedirect = false;
			req.UserAgent = "SteamNativefier";
			req.Timeout = 60000;
			req.ReadWriteTimeout = 60000;
			// the sign-in goes to itch.io's API only, never on to the file host
			if (first) req.Headers["Authorization"] = "Bearer " + token;
			HttpWebResponse res = (HttpWebResponse)req.GetResponse();
			int code = (int)res.StatusCode;
			if (code >= 300 && code < 400)
			{
				u = new Uri(u, res.Headers["Location"]);
				res.Close();
				first = false;
				continue;
			}
			if (code != 200) throw new Exception("itch.io answered " + code);
			return res;
		}
		throw new Exception("too many redirects");
	}

	static string Inside(string root, string name)
	{
		string full = Path.GetFullPath(Path.Combine(root, name.Replace('/', '\\')));
		if (!full.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase)) throw new Exception("the archive points outside its folder");
		return full;
	}

	static void Unzip(string file)
	{
		using (ZipArchive zip = ZipFile.OpenRead(file))
		{
			foreach (ZipArchiveEntry e in zip.Entries)
			{
				CheckCancel();
				string to = Inside(dest, e.FullName);
				if (e.FullName.EndsWith("/") || e.FullName.EndsWith("\\")) { Directory.CreateDirectory(to); continue; }
				Directory.CreateDirectory(Path.GetDirectoryName(to));
				e.ExtractToFile(to, true);
			}
		}
	}

	// .7z / .rar / .tar.gz: Windows' own tar (libarchive), which refuses paths that leave the folder
	static void Untar(string file)
	{
		string tar = Path.Combine(Environment.SystemDirectory, "tar.exe");
		if (!File.Exists(tar)) throw new Exception("this Windows cannot unpack that archive");
		ProcessStartInfo psi = new ProcessStartInfo(tar, "-xf \"" + file + "\" -C \"" + dest + "\"");
		psi.UseShellExecute = false;
		psi.CreateNoWindow = true;
		using (Process p = Process.Start(psi))
		{
			while (!p.WaitForExit(300))
				if (File.Exists(cancelFile)) { p.Kill(); throw new OperationCanceledException(); }
			if (p.ExitCode != 0) throw new Exception("the archive could not be unpacked");
		}
	}

	// an archive that holds one folder and nothing else: its contents move up, so the game sits in the folder named after it
	static void Flatten()
	{
		string[] dirs = Directory.GetDirectories(dest);
		if (dirs.Length != 1 || Directory.GetFiles(dest).Length != 0) return;
		string inner = Path.Combine(dest, "gpe-" + Guid.NewGuid().ToString("N"));
		Directory.Move(dirs[0], inner);
		foreach (string d in Directory.GetDirectories(inner)) Directory.Move(d, Path.Combine(dest, Path.GetFileName(d)));
		foreach (string f in Directory.GetFiles(inner)) File.Move(f, Path.Combine(dest, Path.GetFileName(f)));
		Directory.Delete(inner);
	}

	static void Run(Dictionary<string, string> job)
	{
		string root = job["root"], name = job["name"], file = Path.GetFileName(job["file"]);
		if (!Directory.Exists(root)) throw new Exception("the folder " + root + " is not there");
		// never into a folder that already holds something
		dest = Path.Combine(root, name);
		for (int n = 1; Directory.Exists(dest) && Directory.GetFileSystemEntries(dest).Length > 0; n++)
			dest = Path.Combine(root, name + (n == 1 ? " (itch.io)" : " (itch.io " + n + ")"));
		dest = Path.GetFullPath(dest).TrimEnd('\\');
		created = !Directory.Exists(dest);
		Directory.CreateDirectory(dest);
		folder = dest;

		string part = Path.Combine(dest, "gpe-download-" + file);
		ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
		long length = 0;
		using (HttpWebResponse res = Ask(job["url"], job["token"]))
		{
			// the file host's size; without one, the size itch.io lists (for the progress bar and the free-space check)
			long listed;
			length = res.ContentLength;
			string said;
			if (length > 0) total = length;
			else if (job.TryGetValue("size", out said) && long.TryParse(said, out listed) && listed > 0) total = listed;
			try
			{
				DriveInfo drive = new DriveInfo(Path.GetPathRoot(dest));
				if (total > 0 && drive.AvailableFreeSpace < total * 2) throw new InvalidDataException("not enough free space on " + drive.Name);
			}
			catch (ArgumentException) { }
			using (Stream from = res.GetResponseStream())
			using (FileStream to = File.Create(part))
			{
				byte[] buf = new byte[1 << 17];
				int got;
				while ((got = from.Read(buf, 0, buf.Length)) > 0)
				{
					to.Write(buf, 0, got);
					done += got;
					CheckCancel();
				}
			}
		}
		if (length > 0 && done < length) throw new Exception("the download stopped early");
		string md5;
		if (job.TryGetValue("md5", out md5) && md5.Length == 32)
		{
			using (MD5 h = MD5.Create())
			using (FileStream f = File.OpenRead(part))
				if (!string.Equals(BitConverter.ToString(h.ComputeHash(f)).Replace("-", ""), md5, StringComparison.OrdinalIgnoreCase))
					throw new Exception("the file arrived damaged");
		}

		state = "unpacking";
		Report();
		string low = file.ToLowerInvariant();
		if (low.EndsWith(".zip")) Unzip(part);
		else if (low.EndsWith(".7z") || low.EndsWith(".rar") || low.EndsWith(".tar.gz") || low.EndsWith(".tar")) Untar(part);
		else { File.Move(part, Path.Combine(dest, file)); part = null; }
		if (part != null) { File.Delete(part); Flatten(); }
		state = "done";
	}

	[System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
	struct FileOp
	{
		public IntPtr hwnd;
		public uint func;
		public string from, to;
		public ushort flags;
		public bool aborted;
		public IntPtr map;
		public string title;
	}
	[System.Runtime.InteropServices.DllImport("shell32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
	static extern int SHFileOperation(ref FileOp op);

	// Moves one game folder to the Recycle Bin. The job file holds the folder and the program in it that the shortcut started.
	static string Recycle(string dir, string exe)
	{
		dir = Path.GetFullPath(dir).TrimEnd('\\');
		if (!Directory.Exists(dir)) return "ok"; // already gone
		DirectoryInfo d = new DirectoryInfo(dir);
		if (d.Parent == null) return "that is a whole drive";
		if ((d.Attributes & FileAttributes.ReparsePoint) != 0) return "that folder is a link to another one";
		if (!Path.GetFullPath(exe).StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase)) return "the game does not start from that folder";
		if (Directory.Exists(dir + "\\steamapps") || Directory.Exists(dir + "\\.egstore")) return "that folder belongs to another store";
		foreach (Environment.SpecialFolder s in Enum.GetValues(typeof(Environment.SpecialFolder)))
		{
			string p = Environment.GetFolderPath(s);
			if (p != "" && (p + "\\").StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase)) return "that is a Windows folder";
		}
		FileOp op = new FileOp();
		op.func = 3; // delete
		op.from = dir + "\0";
		// undo allowed (= Recycle Bin), no progress or question, but Windows still asks before it deletes something too big for the bin
		op.flags = 0x40 | 0x10 | 0x4 | 0x400 | 0x4000;
		int code = SHFileOperation(ref op);
		if (op.aborted) return "cancelled";
		return code == 0 && !Directory.Exists(dir) ? "ok" : "some files are in use. Close the game and try again";
	}

	static int Main(string[] args)
	{
		if (args.Length < 1) return 2;
		if (args.Length == 2 && args[0] == "--recycle")
		{
			string result;
			try
			{
				string[] l = File.ReadAllLines(args[1], Encoding.UTF8);
				File.Delete(args[1]);
				result = Recycle(l[0], l[1]);
			}
			catch (Exception e) { result = e.Message; }
			File.WriteAllText(args[1] + ".done", result, new UTF8Encoding(false));
			return result == "ok" ? 0 : 1;
		}
		Dictionary<string, string> job = new Dictionary<string, string>();
		try
		{
			byte[] plain = ProtectedData.Unprotect(File.ReadAllBytes(args[0]), null, DataProtectionScope.CurrentUser);
			File.Delete(args[0]);
			foreach (string line in Encoding.UTF8.GetString(plain).Split('\n'))
			{
				int eq = line.IndexOf('=');
				if (eq > 0) job[line.Substring(0, eq)] = line.Substring(eq + 1);
			}
			statusFile = job["status"];
			cancelFile = job["cancel"];
		}
		catch { return 3; }
		Report();
		using (new Timer(delegate { Report(); }, null, 500, 500))
		{
			try { Run(job); }
			catch (OperationCanceledException) { state = "cancelled"; }
			catch (Exception e) { state = "error"; error = e.Message.Replace('\n', ' ').Replace('\r', ' '); }
		}
		if (state != "done")
		{
			// only what this download made
			try { if (created && dest != null) Directory.Delete(dest, true); } catch { }
			folder = "";
		}
		Report();
		return state == "done" ? 0 : 1;
	}
}
]==]

local function read(p)
	local f = io.open(p, "rb")
	if not f then
		return nil
	end
	local s = f:read("*a")
	f:close()
	return s
end

local function write(p, s)
	local f = io.open(p, "wb")
	if not f then
		return false
	end
	f:write(s)
	f:close()
	return true
end

local function helper()
	local la = os.getenv("LOCALAPPDATA")
	if not la then
		return nil
	end
	local dir = la .. "\\Steam Nativefier"
	local exe, stamp = dir .. "\\gpe_fetch.exe", dir .. "\\gpe_fetch.version"
	if read(stamp) == VERSION and read(exe) then
		return exe
	end
	local csc = require("launcher").csc()
	if not csc then
		return nil
	end
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, dir)
	end
	local src, tmp = dir .. "\\gpe_fetch.cs", dir .. "\\gpe_fetch.new.exe"
	if not write(src, SOURCE) then
		return nil
	end
	os.remove(tmp)
	require("proc").run_wait(
		'"' .. csc:gsub("/", "\\") .. '" /nologo /target:winexe /optimize+ /r:System.Security.dll /r:System.IO.Compression.dll '
			.. '/r:System.IO.Compression.FileSystem.dll /out:"' .. tmp .. '" "' .. src .. '"',
		60000
	)
	if not read(tmp) then
		logger:warn("[itch] the download helper did not compile")
		return nil
	end
	os.remove(exe)
	if not os.rename(tmp, exe) then
		os.remove(tmp)
		return read(exe) and exe or nil
	end
	write(stamp, VERSION)
	return exe
end

local db
local function jobs()
	if not db then
		db = require("store").new(paths.data("downloads.json"))
	end
	return db
end

local function file_of(appid, ext)
	return (paths.data("downloads") .. "\\" .. appid .. "." .. ext):gsub("/", "\\")
end

local function api(token, url)
	local ok, res = pcall(http.request, url, { timeout = 20, headers = { ["Authorization"] = "Bearer " .. token } })
	if not ok or type(res) ~= "table" or tonumber(res.status) ~= 200 then
		return nil
	end
	local okj, body = pcall(json.decode, res.body or "")
	return okj and type(body) == "table" and body or nil
end

--- The download key that says this account owns itch.io game `game`.
local function key_of(token, game)
	for page = 1, 100 do
		local body = api(token, "https://api.itch.io/profile/owned-keys?page=" .. page)
		if not body then
			return nil, "offline"
		end
		local keys = type(body.owned_keys) == "table" and body.owned_keys or {}
		for _, k in ipairs(keys) do
			if type(k) == "table" and string.format("%.0f", tonumber(k.game_id) or 0) == game then
				return string.format("%.0f", tonumber(k.id) or 0)
			end
		end
		if #keys < (tonumber(body.per_page) or 50) then
			break
		end
	end
	return nil, "notOwned"
end

local KINDS = { "%.zip$", "%.7z$", "%.rar$", "%.tar%.gz$", "%.exe$" }

--- The files of `game` that can run on Windows -> { ok, key, uploads = { { id, name, size, demo, md5 } } } or { ok = false, reason }.
function M.uploads(game)
	game = tostring(game or "")
	if not game:match("^%d+$") then
		return { ok = false, reason = "unknown" }
	end
	local token = require("accounts").access_token("itch")
	if not token then
		return { ok = false, reason = "signedOut" }
	end
	local key, why = key_of(token, game)
	if not key and why ~= "notOwned" then
		return { ok = false, reason = why }
	end
	-- not bought or claimed: itch.io then lists just the files anyone may download (all of an always-free game, the demo of a paid one)
	local body = api(token, "https://api.itch.io/games/" .. game .. "/uploads" .. (key and ("?download_key_id=" .. key) or ""))
	if not body then
		return { ok = false, reason = "offline" }
	end
	local out = {}
	for _, u in ipairs(type(body.uploads) == "table" and body.uploads or {}) do
		local name = type(u.filename) == "string" and u.filename or ""
		local low = name:lower()
		local windows, other = false, false
		for _, t in pairs(type(u.traits) == "table" and u.traits or {}) do
			windows = windows or t == "p_windows"
			other = other or t == "p_osx" or t == "p_linux" or t == "p_android"
		end
		-- many authors set no system: then the file's name tells
		other = other or low:find("linux", 1, true) ~= nil or low:find("macos", 1, true) ~= nil or low:find("osx", 1, true) ~= nil or low:find("android", 1, true) ~= nil or low:find("[%W_]mac[%W_]") ~= nil
		local kind = false
		for _, p in ipairs(KINDS) do
			kind = kind or low:match(p) ~= nil
		end
		if kind and u.storage ~= "external" and (u.type == nil or u.type == "default") and (windows or not other) then
			out[#out + 1] = {
				id = string.format("%.0f", tonumber(u.id) or 0),
				name = name,
				size = tonumber(u.size) or 0,
				demo = u.demo == true,
				md5 = type(u.md5_hash) == "string" and u.md5_hash or nil,
				windows = windows,
			}
		end
	end
	-- the full game before a demo, a Windows build before an untagged one, 64 bit first
	table.sort(out, function(a, b)
		local function rank(x)
			return (x.demo and 4 or 0) + (x.windows and 0 or 2) + (x.name:find("64") and 0 or 1)
		end
		return rank(a) < rank(b)
	end)
	-- built now, while the user is reading the list, so Download starts at once
	if #out > 0 then
		helper()
	end
	return { ok = true, key = key, owned = key ~= nil, uploads = out }
end

--- What an itch.io game page is: { ok, id, title, cover, free }.
function M.page(url)
	url = tostring(url or ""):match("^https://[%w%-_]+%.itch%.io/[%w%-_]+")
	if not url then
		return { ok = false }
	end
	local ok, res = pcall(http.request, url .. "/data.json", { timeout = 15, headers = { ["User-Agent"] = "SteamNativefier" } })
	local okj, t = pcall(json.decode, ok and type(res) == "table" and tonumber(res.status) == 200 and res.body or "null")
	if not okj or type(t) ~= "table" or not tonumber(t.id) then
		return { ok = false }
	end
	local cover = type(t.cover_image) == "string" and t.cover_image or nil
	local price = tostring(t.price or "")
	return { ok = true, id = string.format("%.0f", tonumber(t.id)), title = tostring(t.title or ""), cover = cover, free = price == "" or not price:find("[1-9]") }
end

local function safe_name(s, game)
	s = tostring(s or ""):gsub('[<>:"/\\|%?%*%c]', " "):gsub("%s+", " "):gsub("^[%s%.]+", ""):sub(1, 80):gsub("[%s%.]+$", "")
	return s ~= "" and s or ("itch.io game " .. game)
end

local function status_of(appid)
	local out = {}
	for k, v in (read(file_of(appid, "status")) or ""):gmatch("([%a]+)=([^\r\n]*)") do
		out[k] = v
	end
	return out.state and out or nil
end

local function running(s)
	return s and (s.state == "downloading" or s.state == "unpacking") and os.time() - (tonumber(s.at) or 0) < 30
end

--- Starts the download of `upload` for the shortcut `appid` into a new folder under `root`.
function M.start(appid, game, upload, title, root)
	appid, game, upload = tostring(appid or ""), tostring(game or ""), tostring(upload or "")
	root = tostring(root or ""):gsub("/", "\\"):gsub("\\+$", "")
	if not appid:match("^%d+$") or not root:match("^%a:") or root:find('[<>"|%?%*%c]') then
		return { ok = false, error = "choose a folder on this PC" }
	end
	if running(status_of(appid)) then
		return { ok = true }
	end
	local list = M.uploads(game)
	if not list.ok then
		return { ok = false, error = list.reason }
	end
	local pick
	for _, u in ipairs(list.uploads) do
		if u.id == upload then
			pick = u
		end
	end
	if not pick then
		return { ok = false, error = "that file is no longer offered" }
	end
	local token = require("accounts").access_token("itch")
	local exe = helper()
	if not exe or not token then
		return { ok = false, error = "the download helper could not be made" }
	end
	-- all itch.io games together, the way Epic's and GOG's launchers keep theirs (the dialog shows the same path)
	if not root:lower():match("\\itch%.io$") then
		root = root .. "\\Itch.io"
	end
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, paths.data("downloads"))
		pcall(fs.create_directories, root .. "\\")
	end
	os.remove(file_of(appid, "status"))
	os.remove(file_of(appid, "cancel"))
	local title_safe = safe_name(title, game)
	local job = table.concat({
		"url=https://api.itch.io/uploads/" .. pick.id .. "/download" .. (list.key and ("?download_key_id=" .. list.key) or ""),
		"token=" .. token,
		"root=" .. root .. "\\",
		"name=" .. title_safe,
		"file=" .. pick.name:gsub('[<>:"/\\|%?%*%c]', "_"),
		"md5=" .. (pick.md5 or ""),
		"size=" .. string.format("%.0f", pick.size or 0),
		"status=" .. file_of(appid, "status"),
		"cancel=" .. file_of(appid, "cancel"),
	}, "\n")
	local sealed = require("accounts").seal(job)
	if not sealed or not write(file_of(appid, "job"), sealed) then
		return { ok = false, error = "could not prepare the download" }
	end
	jobs():set(appid, { game = game, title = title_safe, at = os.time() })
	if not require("proc").spawn_hidden('"' .. exe:gsub("/", "\\") .. '" "' .. file_of(appid, "job") .. '"') then
		os.remove(file_of(appid, "job"))
		jobs():delete(appid)
		return { ok = false, error = "the download helper did not start" }
	end
	return { ok = true }
end

--- Every download not yet cleared: { [appid] = { state, done, total, folder, exe?, error? } }.
function M.status()
	local out = {}
	for appid, job in pairs(jobs().data or {}) do
		local s = status_of(appid)
		local e = { state = "downloading", done = 0, total = 0, title = job.title, game = job.game }
		if s then
			e.state, e.done, e.total = s.state, tonumber(s.done) or 0, tonumber(s.total) or 0
			e.folder, e.error = s.folder ~= "" and s.folder or nil, s.error ~= "" and s.error or nil
		end
		-- a helper that stopped reporting (PC shut down, process ended)
		if (e.state == "downloading" or e.state == "unpacking") and os.time() - (s and tonumber(s.at) or job.at or 0) > 30 then
			e.state, e.error = "error", "the download was interrupted"
		end
		if e.state == "done" and e.folder then
			local ok, exe = pcall(require("importer").main_exe, e.folder, job.title)
			e.exe = ok and exe or nil
		end
		out[appid] = e
	end
	return out
end

function M.cancel(appid)
	appid = tostring(appid or "")
	if appid:match("^%d+$") then
		write(file_of(appid, "cancel"), "1")
	end
	return { ok = true }
end

--- Is the program a shortcut starts still there? { state = "here" | "gone" | "unknown" } (unknown: its drive is not connected, or a path
--- this cannot read safely).
function M.file_state(exe)
	exe = tostring(exe or ""):gsub('"', ""):gsub("/", "\\")
	local drive = exe:match("^(%a:\\)")
	if not drive or exe:find("[\128-\255]") then
		return { state = "unknown" }
	end
	local f = io.open(exe, "rb")
	if f then
		f:close()
		return { state = "here" }
	end
	local ok_fs, fs = pcall(require, "fs")
	local ok, there = pcall(function() return ok_fs and fs.exists(drive) end)
	return { state = ok and there == true and "gone" or "unknown" }
end

--- Moves a downloaded game's folder to the Recycle Bin (in the helper; `uninstall_state` tells how it went).
function M.uninstall(folder, exe)
	folder, exe = tostring(folder or ""):gsub("/", "\\"), tostring(exe or ""):gsub("/", "\\")
	if not folder:match("^%a:\\[^\\]") or folder:find('[<>"|%?%*%c]') or exe:find("%c") or paths.is_system_dir(folder) then
		return { ok = false, error = "that folder cannot be removed" }
	end
	local tool = helper()
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, paths.data("downloads"))
	end
	local job = file_of("uninstall", "txt")
	os.remove(job .. ".done")
	if not tool or not write(job, folder .. "\n" .. exe .. "\n") then
		return { ok = false, error = "the helper could not be made" }
	end
	if not require("proc").spawn_hidden('"' .. tool:gsub("/", "\\") .. '" --recycle "' .. job .. '"') then
		os.remove(job)
		return { ok = false, error = "the helper did not start" }
	end
	return { ok = true }
end

--- { done, ok?, error? } of the last `uninstall`.
function M.uninstall_state()
	local p = file_of("uninstall", "txt") .. ".done"
	local r = read(p)
	if not r or r == "" then
		return { done = false }
	end
	os.remove(p)
	return { done = true, ok = r == "ok", error = r ~= "ok" and r or nil }
end

--- The frontend has dealt with a finished (or failed) download.
function M.clear(appid)
	appid = tostring(appid or "")
	if appid:match("^%d+$") then
		for _, ext in ipairs({ "status", "cancel", "job" }) do
			os.remove(file_of(appid, ext))
		end
		jobs():delete(appid)
	end
	return { ok = true }
end

return M
