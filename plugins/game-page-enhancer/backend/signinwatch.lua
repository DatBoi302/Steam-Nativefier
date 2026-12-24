--[[
	"Use my browser": picks the store's answer up from the system browser, so nothing has to be copied. Neither GOG nor Epic lets the
	redirect come to the plugin (only their own addresses), so a small helper (gpe_signin.exe, compiled on first use) reads the browser's
	address bar through Windows UI Automation: Chrome, Edge, Brave, Opera, Vivaldi, Firefox, Zen and other forks. For Epic the code is in
	the page, so there it reads the text of Epic's answer page, and of no other page.

	itch.io does allow a redirect to this PC (127.0.0.1), so for itch the helper simply receives it and reads nothing from the browser.

	It runs only while a sign-in waits (stopped with the window, 5 minutes at most), ignores what was already open when it started, and
	hands the answer over in a file encrypted with DPAPI that is deleted on reading.
]]

local logger = require("logger")
local paths = require("paths")

local M = {}

local SECONDS = 300

local SOURCE = [==[
// gpe_signin (Steam Nativefier): waits for a store's sign-in answer in the user's browser. Built by the plugin from this source.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;
using Microsoft.Win32;

class GpeSignIn
{
	static string store;
	static readonly string[] Known = { "chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "zen", "librewolf", "waterfox", "floorp", "chromium", "thorium", "arc" };

	// args: store runFile runId readyFile answerFile seconds
	static int Main(string[] args)
	{
		if (args.Length < 6) return 2;
		store = args[0];
		string runFile = args[1], runId = args[2], readyFile = args[3], answerFile = args[4];
		DateTime until = DateTime.UtcNow.AddSeconds(int.Parse(args[5]));
		TcpListener local = store == "itch" || store == "xbox" ? Listen() : null; // null: the port is taken, read the address bar instead
		List<string> browsers = Browsers();
		// what is open already is an old answer. Two looks: Chromium shows its page only from the second one.
		HashSet<string> old = new HashSet<string>();
		for (int i = 0; local == null && i < 2; i++) { foreach (string a in Scan(browsers)) old.Add(a); Thread.Sleep(600); }
		if (!Current(runFile, runId)) return 0;
		File.WriteAllText(readyFile, runId);
		while (DateTime.UtcNow < until && Current(runFile, runId))
		{
			if (local != null)
			{
				string got = local.Pending() ? Receive(local) : null;
				if (got != null) { Hand(answerFile, got); return 0; }
				Thread.Sleep(200);
				continue;
			}
			foreach (string a in Scan(browsers))
				if (!old.Contains(a)) { Hand(answerFile, a); return 0; }
			Thread.Sleep(700);
		}
		return 1;
	}

	static void Hand(string answerFile, string answer)
	{
		byte[] sealedBytes = ProtectedData.Protect(Encoding.UTF8.GetBytes(answer), null, DataProtectionScope.CurrentUser);
		File.WriteAllBytes(answerFile + ".tmp", sealedBytes);
		if (File.Exists(answerFile)) File.Delete(answerFile);
		File.Move(answerFile + ".tmp", answerFile);
	}

	// this PC only; a helper of an earlier try may hold the port for a second longer
	static TcpListener Listen()
	{
		for (int i = 0; i < 8; i++)
		{
			try { TcpListener l = new TcpListener(IPAddress.Loopback, 17854); l.Start(); return l; }
			catch (SocketException) { Thread.Sleep(300); }
		}
		return null;
	}

	// one request: the redirect gets a page that sends the user back to Steam, anything else (a favicon) a 404
	static string Receive(TcpListener local)
	{
		try
		{
			using (TcpClient client = local.AcceptTcpClient())
			{
				NetworkStream stream = client.GetStream();
				stream.ReadTimeout = 2000;
				string line = new StreamReader(stream).ReadLine() ?? "";
				string[] parts = line.Split(' ');
				string path = parts.Length > 1 ? parts[1] : "";
				bool ours = path.StartsWith(store == "xbox" ? "/?" : "/itch?");
				bool code = ours && Regex.IsMatch(path, "[?&]code=[^&]+");
				string text = code ? "Done. Go back to Steam; you can close this tab." : "Nothing was signed in. Go back to Steam.";
				string page = ours ? "<!doctype html><meta charset=utf-8><title>Steam Nativefier</title><body style=\"background:#14171c;color:#dcdedf;font:18px sans-serif;text-align:center;padding-top:18vh\">" + text : "";
				byte[] body = Encoding.UTF8.GetBytes(page);
				byte[] head = Encoding.ASCII.GetBytes("HTTP/1.1 " + (ours ? "200 OK" : "404 Not Found") + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + body.Length + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
				stream.Write(head, 0, head.Length);
				stream.Write(body, 0, body.Length);
				return code ? (store == "xbox" ? "http://localhost:17854" : "http://127.0.0.1:17854") + path : null;
			}
		}
		catch (Exception) { return null; }
	}

	static bool Current(string runFile, string runId)
	{
		try { return File.ReadAllText(runFile).Trim() == runId; }
		catch (Exception) { return false; }
	}

	// the known browsers, and whatever Windows opens https links with
	static List<string> Browsers()
	{
		List<string> names = new List<string>(Known);
		try
		{
			using (RegistryKey choice = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice"))
			{
				string id = choice == null ? null : choice.GetValue("ProgId") as string;
				using (RegistryKey cmd = id == null ? null : Registry.ClassesRoot.OpenSubKey(id + @"\shell\open\command"))
				{
					string line = cmd == null ? null : cmd.GetValue("") as string;
					Match m = line == null ? Match.Empty : Regex.Match(line, "([^\\\\\"]+)\\.exe", RegexOptions.IgnoreCase);
					if (m.Success && !names.Contains(m.Groups[1].Value.ToLowerInvariant())) names.Add(m.Groups[1].Value.ToLowerInvariant());
				}
			}
		}
		catch (Exception) { }
		return names;
	}

	static List<string> Scan(List<string> browsers)
	{
		List<string> found = new List<string>();
		HashSet<int> ids = new HashSet<int>();
		foreach (string name in browsers)
			foreach (Process p in Process.GetProcessesByName(name)) { ids.Add(p.Id); p.Dispose(); }
		if (ids.Count == 0) return found;
		TreeWalker walker = TreeWalker.ControlViewWalker;
		try
		{
			for (AutomationElement top = walker.GetFirstChild(AutomationElement.RootElement); top != null; top = walker.GetNextSibling(top))
				if (ids.Contains(top.Current.ProcessId)) Window(top, walker, found);
		}
		catch (Exception) { } // a window closed under the walk: the next look gets it
		return found;
	}

	// the browser's own controls only: a page (Document) is looked at, never walked into
	static void Window(AutomationElement top, TreeWalker walker, List<string> found)
	{
		Queue<KeyValuePair<AutomationElement, int>> queue = new Queue<KeyValuePair<AutomationElement, int>>();
		queue.Enqueue(new KeyValuePair<AutomationElement, int>(top, 0));
		int seen = 0;
		while (queue.Count > 0 && seen++ < 900)
		{
			KeyValuePair<AutomationElement, int> item = queue.Dequeue();
			try
			{
				AutomationElement e = item.Key;
				ControlType type = e.Current.ControlType;
				bool page = type == ControlType.Document;
				if (page || type == ControlType.Edit || type == ControlType.ComboBox)
				{
					string a = Answer(e, page);
					if (a != null) found.Add(a);
				}
				if (!page && item.Value < 20)
					for (AutomationElement c = walker.GetFirstChild(e); c != null; c = walker.GetNextSibling(c))
						queue.Enqueue(new KeyValuePair<AutomationElement, int>(c, item.Value + 1));
			}
			catch (Exception) { }
		}
	}

	static string Answer(AutomationElement e, bool page)
	{
		object o;
		if (!e.TryGetCurrentPattern(ValuePattern.Pattern, out o)) return null;
		string at = (((ValuePattern)o).Current.Value ?? "").Trim();
		// address bars leave the scheme (and www.) out
		if (at.StartsWith("https://")) at = at.Substring(8);
		else if (at.StartsWith("http://")) at = at.Substring(7);
		if (at.StartsWith("www.")) at = at.Substring(4);
		bool code = Regex.IsMatch(at, "[?&]code=[^&]{8,}");
		if (store == "gog") return code && at.StartsWith("embed.gog.com/on_login_success?") ? "https://" + at : null;
		if (store == "xbox") return code && at.StartsWith("localhost:17854/?") ? "http://" + at : null;
		if (store == "itch") return code && at.StartsWith("127.0.0.1:17854/itch?") ? "http://" + at : null;
		if (!page || !at.StartsWith("epicgames.com/id/api/redirect")) return null;
		if (!e.TryGetCurrentPattern(TextPattern.Pattern, out o)) return null;
		Match m = Regex.Match(((TextPattern)o).DocumentRange.GetText(4000), "authorizationCode[^0-9A-Za-z_-]{1,8}([0-9A-Za-z_-]{16,})");
		return m.Success ? "{\"authorizationCode\":\"" + m.Groups[1].Value + "\"}" : null;
	}
}
]==]

local function exists(p)
	local f = io.open(p, "rb")
	if f then
		f:close()
		return true
	end
	return false
end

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

--- The helper's path, compiled on first use and again when its source changes. Returns path or nil.
local function helper()
	local la = os.getenv("LOCALAPPDATA")
	if not la then
		return nil
	end
	local dir = la .. "\\Steam Nativefier"
	local exe, stamp = dir .. "\\gpe_signin.exe", dir .. "\\gpe_signin.version"
	local mark = require("stamp")("gpe_signin", SOURCE)
	if read(stamp) == mark and exists(exe) then
		return exe
	end
	local csc = require("launcher").csc()
	if not csc then
		logger:warn("[accounts] no C# compiler: the browser sign-in cannot be picked up")
		return nil
	end
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, dir)
	end
	local src, tmp = dir .. "\\gpe_signin.cs", dir .. "\\gpe_signin.new.exe"
	if not write(src, SOURCE) then
		return nil
	end
	os.remove(tmp)
	csc = csc:gsub("/", "\\")
	local fw = csc:gsub("\\[^\\]+$", "")
	require("proc").run_wait(
		'"' .. csc .. '" /nologo /target:winexe /optimize+ /r:"' .. fw .. '\\WPF\\UIAutomationClient.dll" /r:"' .. fw
			.. '\\WPF\\UIAutomationTypes.dll" /r:"' .. fw .. '\\WPF\\WindowsBase.dll" /r:System.Security.dll /out:"' .. tmp .. '" "' .. src .. '"',
		60000
	)
	if not exists(tmp) then
		logger:warn("[accounts] the sign-in helper did not compile")
		return nil
	end
	os.remove(exe)
	if not os.rename(tmp, exe) then
		os.remove(tmp)
		return exists(exe) and exe or nil
	end
	write(stamp, mark)
	return exe
end

local function files()
	local dir = paths.data("accounts")
	return dir, dir .. "/watch.run", dir .. "/watch.ready", dir .. "/watch.answer"
end

--- Stops a running watch and removes what it left.
function M.stop()
	local _, run, ready, answer = files()
	os.remove(run)
	os.remove(ready)
	os.remove(answer)
	os.remove(answer .. ".tmp")
	return { ok = true }
end

--- Starts watching for `store`'s answer. The browser is to be opened once poll() says ready.
function M.start(store)
	if store ~= "epic" and store ~= "gog" and store ~= "itch" and store ~= "xbox" then
		return { ok = false }
	end
	local exe = helper()
	if not exe then
		return { ok = false }
	end
	M.stop()
	local dir, run, ready, answer = files()
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, dir)
	end
	local id = tostring(os.time()) .. "-" .. tostring(math.floor(os.clock() * 1000))
	if not write(run, id) then
		return { ok = false }
	end
	local function q(s)
		return '"' .. s:gsub("/", "\\") .. '"'
	end
	local ok = require("proc").spawn_hidden(q(exe) .. " " .. store .. " " .. q(run) .. " " .. id .. " " .. q(ready) .. " " .. q(answer) .. " " .. SECONDS)
	return { ok = ok and true or false }
end

--- -> { ready, answer? }: the answer (an address, or Epic's code as JSON) is handed out once.
function M.poll(unseal)
	local _, run, ready, answer = files()
	local out = { ready = exists(ready) }
	local blob = read(answer)
	if blob then
		os.remove(answer)
		os.remove(run)
		out.answer = unseal(blob)
	end
	return out
end

return M
