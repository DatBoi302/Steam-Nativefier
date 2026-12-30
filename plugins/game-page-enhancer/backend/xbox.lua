--[[
	Xbox / Microsoft Store: what is installed, installing, updating and removing (gpe_xbox.exe, compiled on this PC like the other helpers).

	Installing runs Microsoft's own command line, `store.exe` (part of the Microsoft Store, "Preview"): no window, progress as JSON lines.
	Windows' own install queue (Windows.ApplicationModel.Store.Preview.InstallControl) is only used around it: to follow the progress, to pause
	and cancel, to take a failed attempt away (it blocks every later one) and to get the free licence older app-type games need first. Where
	that queue cannot be opened, installing still works, without pause. Where `store.exe` is missing, the queue starts the install; where
	both are missing the frontend opens the game's page in the Microsoft Store.

	The helper is separate from gpe_fetch.exe on purpose: it is compiled against Windows' own description files (System32\WinMetadata), and a PC
	where that fails must not lose its GOG, Epic and itch.io downloads. It speaks the same job / status files, so downloads.lua drives both.

	A game is known by its product id (12 letters and digits) and its package family (Name_publisher). Installed games: every package Windows lists
	for this user that brings a MicrosoftGame.config, plus those Microsoft's public catalogue calls a game (older app-type games). The answers are
	kept in <data>/xbox-apps.tsv, so each family is asked about once.

	Uninstalling: Windows deletes a package's data folder (saves included) with it. The helper copies that folder first, compares the copy, and
	removes nothing when the copy is not complete.
]]

local json   = require("json")
local paths  = require("paths")
local logger = require("logger")

local M = {}

M.SOURCE = [==[
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Xml;
using Windows.ApplicationModel.Store.Preview.InstallControl;
using Windows.Management.Deployment;

[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")] // long paths

// gpe_xbox (Steam Nativefier): installs, lists and removes games of the Microsoft Store.
//   gpe_xbox.exe <job file> | list <out> <known families> <online 0|1> | remove <family> <copy folder> <out> | updates <out> <families> | addons <out> <game> <file of owned ids> | probe <out>
static class GpeXbox
{
	static string statusFile, cancelFile, pauseFile, state = "downloading", error = "", folder = "", note = "", code = "";
	static long done, total;
	static bool network, begun;
	static readonly object gate = new object();

	class Paused : Exception { }

	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool MoveFileEx(string from, string to, int flags);
	[DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
	[DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFile(string path, uint access, uint share, IntPtr sec, uint how, uint flags, IntPtr t);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern int GetFinalPathNameByHandle(IntPtr h, StringBuilder path, int size, int flags);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr process, ref int length, StringBuilder name);

	static void Report()
	{
		lock (gate)
		{
			try
			{
				string s = "state=" + state + "\ndone=" + done + "\ntotal=" + total + "\nfolder=" + folder + "\nerror=" + error + "\nnet=" + (network ? "1" : "")
					+ "\nnote=" + note + "\ncode=" + code + "\nbegun=" + (begun ? "1" : "") + "\nat=" + (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds + "\n";
				Put(statusFile, s);
			}
			catch { }
		}
	}

	static void Put(string file, string text)
	{
		File.WriteAllText(file + ".tmp", text, new UTF8Encoding(false));
		for (int n = 0; !MoveFileEx(file + ".tmp", file, 1) && n < 100; n++) Thread.Sleep(30);
	}

	// ---- waiting for Windows' answers ----

	static T Get<T>(Windows.Foundation.IAsyncOperation<T> op, int seconds)
	{
		for (int n = 0; op.Status == Windows.Foundation.AsyncStatus.Started && n < seconds * 20; n++) Thread.Sleep(50);
		if (op.Status != Windows.Foundation.AsyncStatus.Completed) { if (op.ErrorCode != null) throw op.ErrorCode; throw new TimeoutException("Windows did not answer"); }
		return op.GetResults();
	}

	// ---- Windows' install queue ----

	static AppInstallManager manager;
	static bool Queue()
	{
		if (manager != null) return true;
		try { manager = new AppInstallManager(); int n = manager.AppInstallItems.Count; return true; } catch { manager = null; return false; }
	}

	static AppInstallItem Item(string id)
	{
		if (!Queue()) return null;
		try { foreach (AppInstallItem i in manager.AppInstallItems) if (string.Equals(i.ProductId, id, StringComparison.OrdinalIgnoreCase)) return i; } catch { }
		return null;
	}

	static void Drop(string id)
	{
		if (Item(id) == null) return;
		try { manager.Cancel(id); } catch { }
		for (int n = 0; n < 40 && Item(id) != null; n++) Thread.Sleep(100);
	}

	static string Hex(int hr) { return "0x" + hr.ToString("X8"); }

	// ---- Microsoft's command line ----

	static Process cli;
	static volatile bool cliEnded, cliDone, cliCurrent;
	static volatile string cliState = "", cliError = "";
	static long cliBytes, cliSize;
	static readonly List<Dictionary<string, object>> cliItems = new List<Dictionary<string, object>>(); // what a question listed

	static bool StartCli(string arguments)
	{
		cliEnded = cliDone = cliCurrent = false; cliState = cliError = ""; cliBytes = cliSize = 0; cliItems.Clear();
		ProcessStartInfo i = new ProcessStartInfo("store.exe", arguments + " --format jsonl");
		i.UseShellExecute = false; i.CreateNoWindow = true; i.RedirectStandardOutput = i.RedirectStandardError = i.RedirectStandardInput = true;
		i.StandardOutputEncoding = Encoding.UTF8;
		string exe = StoreExe();
		if (exe == null) return false;
		i.FileName = exe;
		try { cli = Process.Start(i); } catch { return false; }
		cli.StandardInput.Close();
		Process mine = cli;
		Thread t = new Thread(delegate()
		{
			JavaScriptSerializer js = new JavaScriptSerializer();
			string line;
			try
			{
				while ((line = mine.StandardOutput.ReadLine()) != null)
				{
					int at = line.IndexOf('{');
					if (at < 0) continue;
					Dictionary<string, object> o;
					try { o = js.Deserialize<Dictionary<string, object>>(line.Substring(at)); } catch { continue; }
					Dictionary<string, object> d = Val(o, "data") as Dictionary<string, object>;
					string type = Val(o, "type") as string;
					if (d == null) continue;
					if (type == "progress")
					{
						cliState = Val(d, "state") as string ?? "";
						long.TryParse(Convert.ToString(Val(d, "bytesDownloaded")), out cliBytes);
						long.TryParse(Convert.ToString(Val(d, "downloadSizeInBytes")), out cliSize);
					}
					else if (type == "item") cliItems.Add(d);
					else if (type == "error") cliError = Val(d, "hresult") != null ? Hex(Convert.ToInt32(Val(d, "hresult"))) : (Val(d, "message") ?? Val(d, "code") ?? "unknown").ToString();
					else if (type == "completed") { cliCurrent = (Val(d, "operationStatus") as string) == "AlreadyUpToDate"; cliDone = (Val(d, "status") as string) == "succeeded"; }
				}
			}
			catch { }
			cliEnded = true;
		});
		t.IsBackground = true; t.Start();
		new Thread(delegate() { try { mine.StandardError.ReadToEnd(); } catch { } }) { IsBackground = true }.Start();
		return true;
	}

	static void StopCli() { try { if (cli != null && !cli.HasExited) cli.Kill(); } catch { } }

	static object Val(Dictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) ? v : null; }

	static string StoreExe()
	{
		string p = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft\\WindowsApps\\store.exe");
		// an app alias: File.Exists says no for some of them, its attributes can be read
		try { File.GetAttributes(p); return p; } catch { return null; }
	}

	// ---- installing ----

	static Windows.ApplicationModel.Package Find(string family)
	{
		if (string.IsNullOrEmpty(family)) return null;
		try { foreach (Windows.ApplicationModel.Package p in new PackageManager().FindPackagesForUser("", family)) return p; } catch { }
		return null;
	}

	static string Where(Windows.ApplicationModel.Package p) { try { return p.InstalledLocation.Path; } catch { return ""; } }

	static bool Offline(string hr)
	{
		// no network, name not found, connection lost / refused / timed out, "check your connection" of the Store
		return Regex.IsMatch(hr, "^0x(800704CF|80072EE[2D7]|80072EFD|80072EFE|80072F30|8024402C|80240438|801901F[4-9]|80D0000[25]|80D02002)$", RegexOptions.IgnoreCase);
	}

	static void Fail(string hr)
	{
		code = hr;
		if (Offline(hr)) { network = true; error = "offline"; throw new Paused(); }
		if (Regex.IsMatch(hr, "80070070$|80073CFD$", RegexOptions.IgnoreCase)) throw new Exception("space");
		if (Regex.IsMatch(hr, "80070422$|80080206$", RegexOptions.IgnoreCase)) throw new Exception("services");
		throw new Exception(hr.StartsWith("0x") ? "failed " + hr : Regex.IsMatch(hr, "own this product", RegexOptions.IgnoreCase) ? "notOwned" : hr);
	}

	/// The free licence a game needs before Windows installs it. null = it is there now, else why not.
	static string Licence(string id)
	{
		if (!Queue()) return "notOwned";
		try
		{
			GetEntitlementStatus s = Get(manager.GetFreeUserEntitlementAsync(id, "", ""), 25).Status;
			if (s == GetEntitlementStatus.Succeeded) return null;
			if (s == GetEntitlementStatus.NoStoreAccount) return "storeSignedOut";
			if (s == GetEntitlementStatus.NetworkError) return "offline";
			return "notOwned";
		}
		catch { return "notOwned"; }
	}

	static void Begin(string id, bool update, bool withoutCli)
	{
		if (!withoutCli && StartCli(update ? "update " + wantFamily + " --apply true" : "install " + id)) return;
		cliEnded = true;
		if (!Queue()) throw new Exception("noStore");
		if (update) Get(manager.UpdateAppByPackageFamilyNameAsync(wantFamily), 60);
		else Get(manager.StartAppInstallAsync(id, "", false, false), 60);
	}

	static string wantFamily = "";
	static string claimed = "not asked"; // null = the free licence is there

	static void Run(Dictionary<string, string> job)
	{
		string id = job["game"], family = job.ContainsKey("family") ? job["family"] : "";
		bool update = job.ContainsKey("work") && job["work"] == "update", withoutCli = job.ContainsKey("withoutcli"), licensed = false;
		if (!Regex.IsMatch(id, "^[A-Za-z0-9]{12}$") || family != "" && !Regex.IsMatch(family, "^[A-Za-z0-9.\\-]+_[a-z0-9]{13}$")) throw new Exception("not a Microsoft Store game");
		wantFamily = family;
		if (job.ContainsKey("discard")) { Drop(id); throw new OperationCanceledException(); }
		if (job.ContainsKey("work") && job["work"] == "remove") // an add-on: a package of its own, without saves (those are the game's)
		{
			state = "removing"; Report();
			if (Runs(job["base"])) throw new Exception("the game is running");
			if (Find(family) != null) TakeAway(family);
			state = "done"; return;
		}

		AppInstallItem item = Item(id);
		AppInstallState at = item != null ? item.GetCurrentStatus().InstallState : AppInstallState.Completed;
		if (item != null && (at == AppInstallState.Error || at == AppInstallState.Canceled || at == AppInstallState.Completed)) { Drop(id); item = null; }
		if (item == null)
		{
			// Windows installs a free game without giving the account its licence, and refuses to start it afterwards (0x803F8001): so that comes
			// first. It never buys anything; for a game that costs something it just answers no, and the install itself says whether it is owned.
			if (!update) { claimed = Licence(id); licensed = claimed == null; }
			Begin(id, update, withoutCli);
		}
		else { cliEnded = true; if (at.ToString().StartsWith("Paused")) manager.Restart(id); }

		DateTime alone = DateTime.Now; // since when nothing at all is known about it
		while (true)
		{
			if (File.Exists(cancelFile)) { Drop(id); StopCli(); throw new OperationCanceledException(); }
			if (File.Exists(pauseFile) && Queue() && state == "downloading")
			{
				try { manager.Pause(id); StopCli(); throw new Paused(); } catch (Paused) { throw; } catch { } // cannot be paused now: it goes on
			}
			string s = cliState, bad = cliError;
			long have = cliBytes, size = cliSize;
			item = Item(id);
			if (item != null)
			{
				alone = DateTime.Now;
				try
				{
					AppInstallStatus now = item.GetCurrentStatus();
					s = now.InstallState.ToString();
					have = (long)now.BytesDownloaded; size = (long)now.DownloadSizeInBytes;
					if (family == "") family = item.PackageFamilyName ?? "";
					if (now.InstallState == AppInstallState.Error) bad = now.ErrorCode != null ? Hex(now.ErrorCode.HResult) : (bad != "" ? bad : "unknown");
				}
				catch { }
			}
			if (size > have + 1 || size > 5000000) { total = size; done = Math.Min(have, size); } // before that Windows only knows what has arrived
			state = s == "Installing" || s == "RestoringData" ? "installing" : "downloading";
			note = s == "PausedWiFiRequired" || s == "PausedWiFiRecommended" ? "wifi" : s == "PausedLowBattery" ? "battery" : "";
			if (s == "Canceled") throw new OperationCanceledException(); // by the user, in the Microsoft Store
			if (s == "Paused") throw new Paused(); // the same
			if (bad != "" && (s == "Error" || cliEnded))
			{
				// no licence for it on this PC. An older app-type game that is free: the licence is fetched, as the Store's own button does
				if (bad.EndsWith("803F8001", StringComparison.OrdinalIgnoreCase))
				{
					code = bad;
					string why = licensed || update ? "notOwned" : Licence(id);
					if (why == "offline") Fail("0x80072EE7");
					if (why != null) { Drop(id); throw new Exception(why); }
					licensed = true;
					StopCli(); Drop(id);
					state = "downloading";
					Begin(id, update, withoutCli);
					continue;
				}
				Drop(id);
				Fail(bad);
			}
			if (cliDone || s == "Completed" || item == null && cliEnded)
			{
				Windows.ApplicationModel.Package p = Find(family);
				if (p != null || family == "" && (cliDone || s == "Completed")) { folder = p != null ? Where(p) : ""; if (total > 0) done = total; code = ""; if (cliCurrent) note = "current"; state = "done"; return; }
				if ((DateTime.Now - alone).TotalSeconds > 20) throw new Exception("Windows ended it without a word");
			}
			Thread.Sleep(400);
		}
	}

	// ---- what is installed ----

	/// The drive a folder really lies on: the one in WindowsApps is only a link when the game went to another drive. "" = not readable
	static string Drive(string dir)
	{
		IntPtr h = CreateFile(dir, 0, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero);
		if (h == new IntPtr(-1)) return "";
		StringBuilder b = new StringBuilder(1024);
		int n = GetFinalPathNameByHandle(h, b, b.Capacity, 0);
		CloseHandle(h);
		Match m = Regex.Match(n > 0 ? b.ToString() : "", @"^(?:\\\\\?\\)?([A-Za-z]:)\\");
		return m.Success ? m.Groups[1].Value.ToUpperInvariant() : "";
	}

	static string Clean(string s) { return Regex.Replace(s ?? "", "[\\t\\r\\n]", " ").Trim(); }

	static Dictionary<string, object> Ask(string url)
	{
		HttpWebRequest r = (HttpWebRequest)WebRequest.Create(url);
		r.UserAgent = "SteamNativefier"; r.Timeout = r.ReadWriteTimeout = 12000; r.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
		using (WebResponse a = r.GetResponse()) using (StreamReader b = new StreamReader(a.GetResponseStream(), Encoding.UTF8))
		{
			JavaScriptSerializer js = new JavaScriptSerializer(); js.MaxJsonLength = int.MaxValue; js.RecursionLimit = 200;
			return js.Deserialize<Dictionary<string, object>>(b.ReadToEnd());
		}
	}

	static System.Collections.IList Arr(object d, string k) { return Val(d as Dictionary<string, object>, k) as System.Collections.IList ?? new object[0]; }

	/// family -> "family, product id, 1 = a game, title id, title, poster, when" from Microsoft's public catalogue; null = no answer
	static string Known(string family)
	{
		try
		{
			string market = "US";
			try { market = RegionInfo.CurrentRegion.TwoLetterISORegionName; } catch { }
			if (!Regex.IsMatch(market, "^[A-Z]{2}$")) market = "US";
			System.Collections.IList l = Arr(Ask("https://displaycatalog.mp.microsoft.com/v7.0/products/lookup?alternateId=PackageFamilyName&value=" + family + "&market=" + market + "&languages=en-US&fieldsTemplate=Details"), "Products");
			string day = ((long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds).ToString();
			if (l.Count == 0) return family + "\t\t0\t\t\t\t" + day;
			Dictionary<string, object> p = l[0] as Dictionary<string, object>;
			string title = "", poster = "", xbox = "";
			foreach (object x in Arr(p, "AlternateIds")) if ((Val(x as Dictionary<string, object>, "IdType") as string) == "XboxTitleId") xbox = Val(x as Dictionary<string, object>, "Value") as string;
			foreach (object x in Arr(p, "LocalizedProperties"))
			{
				title = Val(x as Dictionary<string, object>, "ProductTitle") as string ?? "";
				foreach (object i in Arr(x, "Images"))
					if ((Val(i as Dictionary<string, object>, "ImagePurpose") as string) == "Poster") poster = Val(i as Dictionary<string, object>, "Uri") as string ?? "";
				break;
			}
			if (poster.StartsWith("//")) poster = "https:" + poster;
			return family + "\t" + Clean(Val(p, "ProductId") as string) + "\t" + ((Val(p, "ProductFamily") as string) == "Games" ? "1" : "0") + "\t" + Clean(xbox) + "\t" + Clean(title) + "\t" + Clean(poster) + "\t" + day;
		}
		catch { return null; }
	}

	static int List(string outFile, string knownFile, bool online)
	{
		Dictionary<string, string> known = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
		try { foreach (string l in File.ReadAllLines(knownFile, Encoding.UTF8)) if (l.IndexOf('\t') > 0) known[l.Substring(0, l.IndexOf('\t'))] = l; } catch { }
		List<string[]> all = new List<string[]>();
		List<string> ask = new List<string>();
		long now = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds;
		foreach (Windows.ApplicationModel.Package p in new PackageManager().FindPackagesForUserWithPackageTypes("", PackageTypes.Main))
		{
			try
			{
				if (p.SignatureKind != Windows.ApplicationModel.PackageSignatureKind.Store || p.IsFramework) continue;
				string dir = Where(p), family = p.Id.FamilyName;
				if (dir == "" || !File.Exists(dir + "\\AppxManifest.xml")) continue; // its files are gone, or on a drive that is not connected
				bool config = File.Exists(dir + "\\MicrosoftGame.config");
				string old;
				if (!known.TryGetValue(family, out old)) ask.Add(family);
				else { string[] c = old.Split('\t'); long at; if (c.Length < 7 || c[1] == "" && long.TryParse(c[6], out at) && now - at > 30 * 86400) ask.Add(family); }
				string title = "";
				try { title = p.DisplayName; } catch { }
				all.Add(new string[] { family, dir, config ? "1" : "0", title, p.Id.Version.Major + "." + p.Id.Version.Minor + "." + p.Id.Version.Build + "." + p.Id.Version.Revision });
			}
			catch { }
		}
		if (online && ask.Count > 0)
		{
			ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; ServicePointManager.DefaultConnectionLimit = 8;
			int next = -1; List<Thread> ts = new List<Thread>();
			for (int n = 0; n < Math.Min(8, ask.Count); n++)
			{
				Thread t = new Thread(delegate() { int i; while ((i = Interlocked.Increment(ref next)) < ask.Count) { string a = Known(ask[i]); if (a != null) lock (known) known[ask[i]] = a; } });
				t.Start(); ts.Add(t);
			}
			foreach (Thread t in ts) t.Join();
			Put(knownFile, string.Join("\n", new List<string>(known.Values).ToArray()) + "\n");
		}
		List<object> games = new List<object>();
		string drive = ""; DateTime newest = DateTime.MinValue; // where the newest Xbox game went: Windows tells its choice nowhere
		foreach (string[] a in all)
		{
			string l; known.TryGetValue(a[0], out l);
			string[] c = (l ?? "").Split('\t');
			bool game = a[2] == "1" || c.Length > 2 && c[2] == "1";
			if (!game) continue;
			string id = c.Length > 1 ? c[1] : "", exe = "", app = "";
			try
			{
				if (id == "" && a[2] == "1") { Match m = Regex.Match(File.ReadAllText(a[1] + "\\MicrosoftGame.config"), "<StoreId>\\s*([A-Za-z0-9]{12})\\s*</StoreId>"); if (m.Success) id = m.Groups[1].Value; }
				string[] s = App(a[1]); app = s[0]; exe = s[1];
			}
			catch { }
			if (id == "" || app == "") continue; // no product of the Store: nothing here could install or name it again. Nothing to start in it: an add-on
			Dictionary<string, object> g = new Dictionary<string, object>();
			g["id"] = id.ToUpperInvariant(); g["family"] = a[0]; g["folder"] = a[1]; g["version"] = a[4]; g["app"] = app; g["exe"] = exe; g["config"] = a[2] == "1";
			g["title"] = a[3] != "" && !a[3].StartsWith("ms-resource") ? a[3] : c.Length > 4 ? c[4] : a[0];
			g["xbox"] = c.Length > 3 ? c[3] : ""; g["cover"] = c.Length > 5 ? c[5] : "";
			games.Add(g);
			try { DateTime d = Directory.GetCreationTimeUtc(a[1]); if (a[2] == "1" && d > newest) { string v = Drive(a[1]); if (v != "") { drive = v; newest = d; } } } catch { }
		}
		Dictionary<string, object> o = new Dictionary<string, object>(); o["at"] = now; o["games"] = games; o["unknown"] = online ? 0 : ask.Count;
		o["drive"] = drive;
		try { o["services"] = Find("Microsoft.GamingServices_8wekyb3d8bbwe") != null; } catch { }
		JavaScriptSerializer w = new JavaScriptSerializer(); w.MaxJsonLength = int.MaxValue;
		Put(outFile, w.Serialize(o));
		return 0;
	}

	/// { application id, its program } of a package: the first application that shows in the Start menu
	static string[] App(string dir)
	{
		XmlDocument x = new XmlDocument(); x.XmlResolver = null; x.Load(dir + "\\AppxManifest.xml");
		string[] first = null;
		foreach (XmlNode n in x.GetElementsByTagName("Application"))
		{
			XmlElement e = n as XmlElement; if (e == null) continue;
			string exe = e.GetAttribute("Executable");
			string[] r = { e.GetAttribute("Id"), exe != "" ? Path.Combine(dir, exe) : "" };
			if (first == null) first = r;
			if (!e.OuterXml.Contains("AppListEntry=\"none\"")) return r;
		}
		return first ?? new string[] { "", "" };
	}

	// ---- removing ----

	static bool Runs(string family)
	{
		foreach (Process p in Process.GetProcesses())
		{
			IntPtr h = OpenProcess(0x1000, false, p.Id); p.Dispose();
			if (h == IntPtr.Zero) continue;
			try { StringBuilder b = new StringBuilder(200); int n = b.Capacity; if (GetPackageFamilyName(h, ref n, b) == 0 && string.Equals(b.ToString(), family, StringComparison.OrdinalIgnoreCase)) return true; }
			finally { CloseHandle(h); }
		}
		return false;
	}

	/// What a game keeps on this PC, without Windows' own temporary files
	static List<string> Data(string root)
	{
		List<string> files = new List<string>();
		Stack<string> dirs = new Stack<string>(); dirs.Push(root);
		while (dirs.Count > 0)
		{
			string d = dirs.Pop();
			if ((File.GetAttributes(d) & FileAttributes.ReparsePoint) != 0) continue;
			string rel = d.Length > root.Length ? d.Substring(root.Length + 1).ToLowerInvariant() : "";
			if (rel == "ac" || rel == "tempstate" || rel == "settings") continue;
			files.AddRange(Directory.GetFiles(d));
			foreach (string s in Directory.GetDirectories(d)) dirs.Push(s);
		}
		return files;
	}

	static string Sum(string f)
	{
		using (SHA256 h = SHA256.Create()) using (FileStream s = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) return Convert.ToBase64String(h.ComputeHash(s));
	}

	/// Copies the game's data and compares every file. The number of files; throws when anything is missing or different.
	static int Keep(string family, string to)
	{
		return KeepFrom(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Packages\\" + family), to);
	}

	static bool loose; // Run diagnostics proves its check with this: a file in use is passed over

	/// Xbox's save folders have such long names that the path of a copy is over Windows' old limit of 260 letters.
	static string Long(string p) { return p.StartsWith("\\\\") ? p : "\\\\?\\" + Path.GetFullPath(p); }

	static int KeepFrom(string root, string to)
	{
		root = Long(root);
		if (!Directory.Exists(root)) return 0;
		List<string> files = Data(root);
		if (files.Count == 0) return 0;
		long size = 0; foreach (string f in files) size += new FileInfo(f).Length;
		if (new DriveInfo(Path.GetPathRoot(to.Replace("\\\\?\\", ""))).AvailableFreeSpace < size + (200L << 20)) throw new Exception("there is no room to keep a copy of its saves");
		to = Long(to);
		string part = to + ".part";
		if (Directory.Exists(part)) Directory.Delete(part, true);
		foreach (string f in files)
		{
			string t = Path.Combine(part, f.Substring(root.Length + 1));
			Directory.CreateDirectory(Path.GetDirectoryName(t));
			try { using (new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) { } } catch (IOException) { if (loose) continue; throw new Exception("one of its save files is in use"); }
			using (FileStream a = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (FileStream b = new FileStream(t, FileMode.CreateNew)) a.CopyTo(b);
			File.SetLastWriteTimeUtc(t, File.GetLastWriteTimeUtc(f));
			if (Sum(f) != Sum(t)) throw new Exception("the copy of its saves is not the same");
		}
		if (Data(root).Count != files.Count) throw new Exception("its saves changed while they were copied");
		Directory.Move(part, to);
		return files.Count;
	}

	/// The add-ons on this PC that belong to one game and to no other: { product id, family }. Each says so in its own MicrosoftGame.config.
	static List<string[]> AddOnsHere(string id)
	{
		List<string[]> r = new List<string[]>();
		if (!Regex.IsMatch(id, "^[A-Za-z0-9]{12}$")) return r;
		foreach (Windows.ApplicationModel.Package p in new PackageManager().FindPackagesForUserWithPackageTypes("", PackageTypes.Main))
			try
			{
				string c = Where(p) + "\\MicrosoftGame.config";
				if (p.SignatureKind != Windows.ApplicationModel.PackageSignatureKind.Store || !File.Exists(c)) continue;
				XmlDocument x = new XmlDocument(); x.XmlResolver = null; x.Load(c);
				XmlNodeList of = x.GetElementsByTagName("AllowedProduct"), me = x.GetElementsByTagName("StoreId");
				if (of.Count == 1 && me.Count == 1 && string.Equals(of[0].InnerText.Trim(), id, StringComparison.OrdinalIgnoreCase) && App(Where(p))[0] == "") r.Add(new string[] { me[0].InnerText.Trim(), p.Id.FamilyName });
			}
			catch { }
		return r;
	}

	static void TakeAway(string family)
	{
		Windows.Foundation.IAsyncOperationWithProgress<DeploymentResult, DeploymentProgress> op = new PackageManager().RemovePackageAsync(Find(family).Id.FullName);
		for (int n = 0; op.Status == Windows.Foundation.AsyncStatus.Started && n < 6000; n++) Thread.Sleep(50);
		if (op.Status != Windows.Foundation.AsyncStatus.Completed) throw new Exception("Windows refused" + (op.ErrorCode != null ? " (" + Hex(op.ErrorCode.HResult) + ")" : ""));
		if (Find(family) != null) throw new Exception("Windows did not remove it");
	}

	/// The add-ons of a game that the account owns or that are on this PC, when they are a download of their own for Windows. "id, 1 = here,
	/// size, family, name" a line, "end" last. Microsoft's command line lists every add-on that is for sale; `ownedFile` says which are owned.
	static int AddOns(string outFile, string id, string ownedFile)
	{
		if (!Regex.IsMatch(id, "^[A-Za-z0-9]{12}$")) return 2;
		HashSet<string> owned = new HashSet<string>(File.ReadAllLines(ownedFile), StringComparer.OrdinalIgnoreCase);
		if (!StartCli("addons " + id)) { Put(outFile, "failed=noStore\n"); return 1; }
		for (int n = 0; n < 900 && !cliEnded; n++) Thread.Sleep(50);
		StopCli();
		if (!cliDone) { Put(outFile, "failed=offline\n"); return 1; }
		ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
		Dictionary<string, string> names = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
		List<string> ask = new List<string>();
		foreach (Dictionary<string, object> d in cliItems)
		{
			string p = Val(d, "productId") as string ?? "", family = "";
			foreach (object f in Arr(d, "packageFamilyNames")) family = f as string ?? "";
			if (names.ContainsKey(p) || !owned.Contains(p) && (family == "" || Find(family) == null)) continue; // without a package there is nothing to download: the game unlocks it
			names[p] = Clean(Val(d, "name") as string); ask.Add(p);
		}
		string s = "";
		for (int at = 0; at < ask.Count; at += 15)
			foreach (object o in Arr(Ask("https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=" + string.Join(",", ask.GetRange(at, Math.Min(15, ask.Count - at)).ToArray()) + "&market=US&languages=en-US&fieldsTemplate=details"), "Products"))
			{
				Dictionary<string, object> p = o as Dictionary<string, object>;
				string family = "", pid = Val(p, "ProductId") as string ?? "", pic = ""; long size = 0; int best = 9;
				foreach (object x in Arr(p, "LocalizedProperties"))
					foreach (object i in Arr(x, "Images"))
					{
						int rank = Array.IndexOf(new string[] { "SuperHeroArt", "TitledHeroArt", "Hero", "BoxArt", "Tile", "Poster", "Logo" }, Val(i as Dictionary<string, object>, "ImagePurpose") as string);
						if (rank < 0 || rank >= best) continue;
						best = rank; pic = Val(i as Dictionary<string, object>, "Uri") as string ?? "";
					}
				if (pic.StartsWith("//")) pic = "https:" + pic;
				foreach (object sku in Arr(p, "DisplaySkuAvailabilities"))
					foreach (object k in Arr(Val(Val(sku as Dictionary<string, object>, "Sku") as Dictionary<string, object>, "Properties"), "Packages"))
						foreach (object on in Arr(k, "PlatformDependencies"))
						{
							string name = Val(on as Dictionary<string, object>, "PlatformName") as string;
							if (name != "Windows.Desktop" && name != "Windows.Universal") continue; // the others are for the console
							family = Val(k as Dictionary<string, object>, "PackageFamilyName") as string ?? family;
							size = Math.Max(size, Convert.ToInt64(Val(k as Dictionary<string, object>, "MaxDownloadSizeInBytes") ?? 0));
						}
				string title;
				if (names.TryGetValue(pid, out title)) s += pid.ToUpperInvariant() + "\t" + (family == "" ? "3" : Find(family) != null ? "1" : "0") + "\t" + size + "\t" + (family == "" ? "-" : family) + "\t" + Clean(pic) + "\t" + title + "\n";
			}
		Put(outFile, s + "end\n");
		return 0;
	}

	static int Remove(string family, string to, string outFile)
	{
		string said = "ok"; int kept = 0;
		try
		{
			if (!Regex.IsMatch(family, "^[A-Za-z0-9.\\-]+_[a-z0-9]{13}$")) throw new Exception("not a Microsoft Store game");
			Windows.ApplicationModel.Package p = Find(family);
			if (p == null) throw new Exception("it is not installed");
			if (p.SignatureKind != Windows.ApplicationModel.PackageSignatureKind.Store) throw new Exception("Windows needs this app");
			if (Runs(family)) throw new Exception("the game is running");
			kept = Keep(family, to);
			List<string[]> more = new List<string[]>();
			try { Match m = Regex.Match(File.ReadAllText(Where(p) + "\\MicrosoftGame.config"), "<StoreId>\\s*([A-Za-z0-9]{12})\\s*</StoreId>"); if (m.Success) more = AddOnsHere(m.Groups[1].Value); } catch { }
			TakeAway(family);
			foreach (string[] a in more) try { TakeAway(a[1]); } catch { } // its add-ons are of no use without it, and nothing would show them any more
		}
		catch (Exception e) { said = e.Message.Replace('\n', ' ').Replace('\r', ' ').Trim(); }
		Put(outFile, "result=" + said + "\nkept=" + kept + "\n");
		return said == "ok" ? 0 : 1;
	}

	/// Which of these games have a newer version: "family=1" (newer), "" (no), "?" (no answer). Changes nothing.
	static int Updates(string outFile, string families)
	{
		string s = "";
		foreach (string f in families.Split(','))
		{
			if (!Regex.IsMatch(f, "^[A-Za-z0-9.\\-]+_[a-z0-9]{13}$")) continue;
			string a = "?";
			if (StartCli("update " + f))
			{
				for (int n = 0; n < 400 && !cliEnded; n++) Thread.Sleep(50);
				StopCli();
				if (cliDone) a = cliCurrent ? "" : "1";
			}
			s += f + "\t" + a + "\n";
		}
		Put(outFile, s + "end\n");
		return 0;
	}

	/// For Run diagnostics: what this PC has. Starts nothing.
	/// Tries the copy that is made before a game is removed, on made-up saves. "" = all as it should be
	static string TryCopy(string at)
	{
		string from = at + "\\from", a = from + "\\LocalState\\one.sav", deep = "\\SystemAppData\\wgs\\" + new string('1', 49) + "\\" + new string('2', 90) + "\\" + new string('3', 90), b = Long(from + deep);
		try
		{
			at = Long(at);
			if (Directory.Exists(at)) Directory.Delete(at, true);
			Directory.CreateDirectory(Path.GetDirectoryName(a)); Directory.CreateDirectory(Path.GetDirectoryName(b));
			File.WriteAllText(a, "one"); File.WriteAllText(b, "two");
			if (KeepFrom(from, at + "\\to") != 2 || File.ReadAllText(at + "\\to" + deep) != "two") return "a save is missing in the copy";
			using (new FileStream(a, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
				try { KeepFrom(from, at + "\\again"); return "a save that is in use was passed over"; } catch (Exception e) { if (Directory.Exists(at + "\\again")) return "half a copy counts as a whole one: " + e.Message; }
			return "";
		}
		catch (Exception e) { return e.Message.Replace('\n', ' ').Replace('\r', ' '); }
		finally { try { Directory.Delete(at, true); } catch { } }
	}

	static int Probe(string outFile)
	{
		string s = "copy=" + TryCopy(outFile + ".try") + "\ncli=" + (StoreExe() != null ? "1" : "") + "\nqueue=" + (Queue() ? "1" : "") + "\n";
		int stuck = 0; string ids = "";
		if (manager != null) foreach (AppInstallItem i in manager.AppInstallItems) try { if (i.GetCurrentStatus().InstallState == AppInstallState.Error) { stuck++; ids += (ids == "" ? "" : ",") + i.ProductId; } } catch { }
		s += "stuck=" + stuck + "\nstuckids=" + ids + "\nstore=" + (Find("Microsoft.WindowsStore_8wekyb3d8bbwe") != null ? "1" : "") + "\nservices=" + (Find("Microsoft.GamingServices_8wekyb3d8bbwe") != null ? "1" : "")
			+ "\napp=" + (Find("Microsoft.GamingApp_8wekyb3d8bbwe") != null ? "1" : "") + "\n";
		if (StartCli("show 9N3PVJ211XZ2"))
		{
			for (int n = 0; n < 200 && !cliEnded; n++) Thread.Sleep(50);
			StopCli();
			s += "answers=" + (cliEnded ? "1" : "") + "\n";
		}
		// the shop's start page (frontend/xbox.ts XBOX_HOME): Microsoft moves its pages
		string home = "";
		ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
		try { HttpWebRequest r = (HttpWebRequest)WebRequest.Create(loose ? "https://www.xbox.com/games/pc" : "https://www.xbox.com/games/all-games/pc"); r.UserAgent = "Mozilla/5.0"; r.Timeout = 10000; r.CookieContainer = new CookieContainer(); using (HttpWebResponse a = (HttpWebResponse)r.GetResponse()) home = ((int)a.StatusCode).ToString(); }
		catch (WebException e) { HttpWebResponse a = e.Response as HttpWebResponse; home = a != null ? ((int)a.StatusCode).ToString() : "0"; }
		catch { }
		s += "home=" + home + "\n";
		Put(outFile, s);
		return 0;
	}

	[STAThread]
	static int Main(string[] args)
	{
		try
		{
			if (args.Length == 4 && args[0] == "list") return List(args[1], args[2], args[3] == "1");
			if (args.Length == 4 && args[0] == "remove") return Remove(args[1], args[2], args[3]);
			if (args.Length == 4 && args[0] == "addons") return AddOns(args[1], args[2], args[3]);
			if (args.Length == 3 && args[0] == "updates") return Updates(args[1], args[2]);
			if (args.Length >= 2 && args[0] == "probe") { loose = args.Length > 2 && args[2] == "loose"; return Probe(args[1]); }
		}
		catch (Exception e) { try { Put(args[1] + ".failed", e.GetType().Name + ": " + e.Message); } catch { } return 1; }
		if (args.Length != 1) return 2;
		Dictionary<string, string> job = new Dictionary<string, string>();
		try
		{
			byte[] plain = ProtectedData.Unprotect(File.ReadAllBytes(args[0]), null, DataProtectionScope.CurrentUser);
			File.Delete(args[0]);
			foreach (string line in Encoding.UTF8.GetString(plain).Split('\n')) { int eq = line.IndexOf('='); if (eq > 0) job[line.Substring(0, eq)] = line.Substring(eq + 1); }
			statusFile = job["status"]; cancelFile = job["cancel"]; pauseFile = job["pause"];
		}
		catch { return 3; }
		// held as long as this runs: how the backend knows that a download is alive
		FileStream alive;
		try { alive = new FileStream(statusFile + ".lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose); }
		catch { return 4; }
		if (job.ContainsKey("discard")) state = "removing";
		Report();
		using (alive)
		using (new Timer(delegate { Report(); }, null, 500, 500))
		{
			try { Run(job); }
			catch (Paused) { state = "paused"; }
			catch (OperationCanceledException) { state = "cancelled"; }
			catch (Exception e) { state = "error"; error = e.Message.Replace('\n', ' ').Replace('\r', ' ').Trim(); if (code == "" && e.HResult != 0 && e.GetType() != typeof(Exception)) code = Hex(e.HResult); }
			// the list the plugin shows from follows at once, so the game is "installed" the moment this says done
			if (state == "done" && job.ContainsKey("list")) try { List(job["list"], job["known"], job.ContainsKey("online")); } catch { }
			Report();
		}
		return state == "done" ? 0 : 1;
	}
}
]==]

local ID = "^%w%w%w%w%w%w%w%w%w%w%w%w$"
local FAMILY = "^[%w%.%-]+_%w%w%w%w%w%w%w%w%w%w%w%w%w$"

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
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

local function file(name)
	return win(paths.data(name))
end

local function pairs_of(p)
	local out = {}
	for k, v in (read(p) or ""):gmatch("([%a]+)=([^\r\n]*)") do
		out[k] = v
	end
	return next(out) and out or nil
end

M.valid = function(id)
	return type(id) == "string" and id:match(ID) ~= nil
end
M.valid_family = function(f)
	return type(f) == "string" and f:match(FAMILY) ~= nil
end

--- What stops this PC from having Xbox games at all, or nil. (Windows 10 / 11 always have the files; a stripped Windows may not.)
local function metadata()
	local dir = (os.getenv("WINDIR") or "C:\\Windows") .. "\\System32\\WinMetadata\\"
	local out = {}
	for _, n in ipairs({ "Foundation", "ApplicationModel", "Management", "Storage", "System" }) do
		local p = dir .. "Windows." .. n .. ".winmd"
		if not read(p) then
			return nil
		end
		out[#out + 1] = '/r:"' .. p .. '"'
	end
	return table.concat(out, " ")
end

--- gpe_xbox.exe, compiled on first use and again when its source changes. path | nil, why
function M.helper()
	local la = os.getenv("LOCALAPPDATA")
	if not la then
		return nil, "LOCALAPPDATA is not set"
	end
	local dir = la .. "\\Steam Nativefier"
	local exe, stamp = dir .. "\\gpe_xbox.exe", dir .. "\\gpe_xbox.version"
	local mark = require("stamp")("gpe_xbox", M.SOURCE)
	if read(stamp) == mark and read(exe) then
		return exe
	end
	local csc = require("launcher").csc()
	if not csc then
		return nil, "the .NET Framework C# compiler (csc.exe) was not found"
	end
	local refs = metadata()
	if not refs then
		return nil, "this Windows has no Microsoft Store support"
	end
	local net = win(csc):gsub("[^\\]+$", "")
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, dir)
	end
	local src, tmp = dir .. "\\gpe_xbox.cs", dir .. "\\gpe_xbox.new.exe"
	if not write(src, M.SOURCE) then
		return nil, "cannot write " .. src
	end
	os.remove(tmp)
	require("proc").run_wait(
		'"' .. win(csc) .. '" /nologo /target:winexe /optimize+ /r:System.Security.dll /r:System.Web.Extensions.dll /r:System.Xml.dll /r:"' .. net .. 'System.Runtime.dll" /r:"' .. net
			.. 'System.Runtime.WindowsRuntime.dll" /r:"' .. net .. 'System.Runtime.InteropServices.WindowsRuntime.dll" ' .. refs .. ' /out:"' .. tmp .. '" "' .. src .. '"',
		60000
	)
	if not read(tmp) then
		logger:warn("[xbox] the helper did not compile")
		return nil, "the Xbox helper did not compile"
	end
	os.remove(exe)
	if not os.rename(tmp, exe) then -- in use: the old one goes on until next time
		os.remove(tmp)
		return read(exe) and exe or nil, "the Xbox helper is in use"
	end
	write(stamp, mark)
	return exe
end

local function start(args)
	local exe, why = M.helper()
	if not exe then
		return false, why
	end
	if not require("proc").spawn_hidden('"' .. exe .. '" ' .. args) then
		return false, "the Xbox helper did not start"
	end
	return true
end

-- ---- installed games ----

local asked = 0

--- Reads anew what is installed, in the background (about 1.5 seconds). `M.fresh` says when it is there.
function M.refresh(online)
	asked = os.time()
	os.remove(file("xbox-games.json.failed"))
	local ok, why = start('list "' .. file("xbox-games.json") .. '" "' .. file("xbox-apps.tsv") .. '" ' .. (online == false and "0" or "1"))
	return { ok = ok, error = why, at = asked }
end

--- { done, error? } of the reading asked for at `at`
function M.fresh(at)
	local failed = read(file("xbox-games.json.failed"))
	if failed then
		return { done = true, error = failed }
	end
	local okj, t = pcall(json.decode, read(file("xbox-games.json")) or "null")
	return { done = okj and type(t) == "table" and (tonumber(t.at) or 0) >= (tonumber(at) or asked) }
end

--- The installed games as last read: { { id, family, folder, title, app, exe, version, xbox, cover, config } }, or nil when never read.
function M.installed()
	local okj, t = pcall(json.decode, read(file("xbox-games.json")) or "null")
	if not okj or type(t) ~= "table" or type(t.games) ~= "table" then
		return nil
	end
	local out = {}
	for _, g in ipairs(t.games) do
		if M.valid(g.id) and M.valid_family(g.family) then
			out[#out + 1] = g
		end
	end
	return out, tonumber(t.at) or 0
end

--- The drive the newest Xbox game went to (Windows tells its choice nowhere): { path?, present?, free?, total?, services? }
function M.drive()
	local okj, t = pcall(json.decode, read(file("xbox-games.json")) or "null")
	local d = okj and type(t) == "table" and tostring(t.drive or ""):match("^%a:")
	local out = d and require("disks").info(d .. "\\") or {}
	if okj and type(t) == "table" then
		out.services = t.services -- false: Windows adds them with the first game, and new input services with them
	end
	return out
end

--- How the last start through gpe_store.exe went: { game, result, at }
function M.last_start()
	local r = pairs_of((os.getenv("LOCALAPPDATA") or "") .. "\\Steam Nativefier\\xbox-start.txt") or {}
	return { game = r.game, result = r.result, check = r.check, at = tonumber(r.at) }
end

function M.by_id(id)
	for _, g in ipairs(M.installed() or {}) do
		if g.id == id then
			return g
		end
	end
end

-- ---- the queue (downloads.lua) ----

--- Puts a game in the queue. Windows chooses the folder (Settings > System > Storage > where new content is saved).
function M.start(appid, id, title, family, size, work)
	appid, id, family = tostring(appid or ""), tostring(id or ""):upper(), tostring(family or "")
	if not appid:match("^%d+$") or not M.valid(id) or (family ~= "" and not M.valid_family(family)) then
		return { ok = false, error = "not a Microsoft Store game" }
	end
	local exe, why = M.helper()
	if not exe then
		return { ok = false, error = why }
	end
	local have = work == "update" and M.by_id(id) or nil
	return require("downloads").add(appid, {
		store = "xbox", game = id, title = tostring(title or id), family = family ~= "" and family or nil, total = tonumber(size) or 0,
		work = work == "update" and "update" or nil, folder = have and have.folder or nil,
	})
end

local seen = {} -- [game id] = the last whole list
--- An add-on more or less for an installed game. `what`: "add" | "remove". It must be one `M.dlc` listed.
function M.work(appid, g, what, id)
	local d
	-- (the file is gone while the list is asked for again, and does not know what was added since: gpe_xbox.exe looks at Windows itself)
	for _, x in ipairs(M.dlc_list(read(file("xbox-dlc-" .. g.id .. ".txt"))) or seen[g.id] or {}) do
		d = x.app == id and x or d
	end
	if not d or d.none or d.family == g.family then
		return { ok = false, error = "unknown DLC" }
	end
	local exe, why = M.helper()
	if not exe then
		return { ok = false, error = why }
	end
	return require("downloads").add(appid, { store = "xbox", game = g.id, title = g.title, base = g.family, dlc = id, family = d.family, total = what == "add" and d.size or 0, work = what, folder = g.folder })
end

--- Pure. The helper's answer as a list: { { app, title, size, have, family } } | nil = not whole
function M.dlc_list(s)
	if not s or not s:find("end\n", 1, true) then
		return nil
	end
	local out = {}
	for id, here, size, family, pic, title in s:gmatch("(%w+)\t(%d)\t(%d+)\t([^\t\n]+)\t([^\t\n]*)\t([^\n]*)") do
		local none = here == "3" and family == "-"
		if M.valid(id) and (none or M.valid_family(family)) then
			out[#out + 1] = { app = id, title = title ~= "" and title or "Add-on", size = tonumber(size), have = here == "1", none = none or nil, family = family, pic = pic:match("^https?://[%w%.%-]+/[^%s\"<>]+$") }
		end
	end
	table.sort(out, function(a, b) return a.title < b.title end)
	return out
end

--- The add-ons the account owns for an installed game, and which are here. Asked in the background: again while `busy`.
local dlc_ask -- { id, at }
function M.dlc(id)
	id = tostring(id or ""):upper()
	if not M.by_id(id) then
		return { ok = false, reason = "unknown", list = {} }
	end
	local out = file("xbox-dlc-" .. id .. ".txt")
	if dlc_ask and dlc_ask.id == id then
		local s = read(out)
		local list = M.dlc_list(s)
		if list then
			dlc_ask, seen[id] = nil, list
			local days, g = select(2, require("xboxlive").owned_ids("Durable")) or {}, M.by_id(id)
			for n = #list, 1, -1 do
				list[n].added = days[list[n].app]
				if g and list[n].family == g.family then
					table.remove(list, n) -- another edition of the game itself, not a DLC
				end
			end
			return { ok = true, at = os.time(), list = list }
		end
		if s or read(out .. ".failed") or os.time() - dlc_ask.at > 60 then
			logger:warn("[xbox] add-ons: " .. (s or read(out .. ".failed") or "no answer"):sub(1, 160))
			dlc_ask = nil
			return { ok = false, reason = "offline", list = {} }
		end
		return { ok = false, busy = true, list = {} }
	end
	local owned = require("xboxlive").owned_ids("Durable")
	os.remove(out)
	os.remove(out .. ".failed")
	if not write(file("xbox-dlc-owned.txt"), table.concat(owned or {}, "\n")) or not start('addons "' .. out .. '" ' .. id .. ' "' .. file("xbox-dlc-owned.txt") .. '"') then
		return { ok = false, reason = "offline", list = {} }
	end
	dlc_ask = { id = id, at = os.time() }
	return { ok = false, busy = true, list = {} }
end

--- The lines of its job file. `M.describe`: enough to take a cancelled one away.
function M.describe(job)
	return { "game=" .. (job.dlc or job.game), "family=" .. tostring(job.family or ""), "base=" .. tostring(job.base or "") }
end

function M.prepare(job)
	local out = M.describe(job)
	out[#out + 1] = "list=" .. file("xbox-games.json")
	out[#out + 1] = "known=" .. file("xbox-apps.tsv")
	out[#out + 1] = "online=1"
	return out
end

--- Asks which installed games have a newer version (about a second each), in the background. true | nil: none installed
function M.updates_start(ids)
	local fams = {}
	for _, g in ipairs(M.installed() or {}) do
		if ids[g.id] then
			fams[#fams + 1] = g.family
		end
	end
	if #fams == 0 then
		return nil
	end
	os.remove(file("xbox-updates.txt"))
	return start('updates "' .. file("xbox-updates.txt") .. '" ' .. table.concat(fams, ",")) or nil, "helper"
end

--- { [game id] = true } of those with a newer version | nil, "busy" | nil, why
function M.updates()
	local t = read(file("xbox-updates.txt"))
	if not t or not t:find("end\n", 1, true) then
		return nil, "busy"
	end
	local out, missed = {}, false
	for _, g in ipairs(M.installed() or {}) do
		local a = ("\n" .. t):match("\n" .. g.family:gsub("[%-%.]", "%%%0") .. "\t([^\n]*)\n")
		out[g.id] = a == "1" or nil
		missed = missed or a == "?"
	end
	return out, missed and "offline" or nil
end

--- The number Xbox itself uses for a game (other services know it by that), from what was already asked, else from Microsoft's catalogue.
function M.title_number(id, online)
	for line in (read(file("xbox-apps.tsv")) or ""):gmatch("[^\r\n]+") do
		local pid, _, num = line:match("^[^\t]*\t([^\t]*)\t([^\t]*)\t([^\t]*)")
		if pid == id and num ~= "" then
			return num
		end
	end
	if online == false or not M.valid(id) then
		return nil
	end
	local ok, res = pcall(function()
		return require("http").request("https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=" .. id .. "&market=US&languages=en-US", { method = "GET", timeout = 8, headers = { ["User-Agent"] = "SteamNativefier" } })
	end)
	return ok and type(res) == "table" and res.status == 200 and res.body:match('"IdType"%s*:%s*"XboxTitleId"%s*,%s*"Value"%s*:%s*"(%d+)"') or nil
end

--- The product ids of PC Game Pass right now, from Microsoft's public list; kept for a day. { ok, ids?, at? }
function M.pass(market)
	market = tostring(market or ""):match("^%u%u$") or "US"
	local path = file("xbox-pass.json")
	local okj, kept = pcall(json.decode, read(path) or "null")
	kept = okj and type(kept) == "table" and kept.market == market and type(kept.ids) == "table" and kept or nil
	if kept and os.time() - (tonumber(kept.at) or 0) < 86400 then
		return { ok = true, ids = kept.ids, at = kept.at }
	end
	local ok, res = pcall(function()
		return require("http").request("https://catalog.gamepass.com/sigls/v2?id=fdd9e2a7-0fee-49f6-ad69-4354098401ff&language=en-us&market=" .. market, { method = "GET", timeout = 10, headers = { ["User-Agent"] = "SteamNativefier" } })
	end)
	local ids = {}
	if ok and type(res) == "table" and res.status == 200 then
		for id in tostring(res.body):gmatch('"id"%s*:%s*"(%w+)"') do
			if M.valid(id) then
				ids[#ids + 1] = id
			end
		end
	end
	if #ids == 0 then -- no answer: yesterday's list is still better than none
		return kept and { ok = true, ids = kept.ids, at = kept.at } or { ok = false }
	end
	local out = { ids = ids, at = os.time(), market = market }
	local f = io.open(path, "wb")
	if f then
		f:write(json.encode(out))
		f:close()
	end
	return { ok = true, ids = ids, at = out.at }
end

-- ---- uninstalling ----

--- The save folder of the installed game in `dir`: Xbox's own (`wgs`), or its folder on this PC (then true: it may hold more than saves).
function M.save_folder(dir)
	local home = os.getenv("LOCALAPPDATA")
	local function plain(p) return (tostring(p or ""):gsub("/", "\\"):gsub("\\+$", ""):lower()) .. "\\" end
	if not home or not dir or dir == "" then
		return nil
	end
	local own, below = nil, {}
	for _, g in ipairs(M.installed() or {}) do
		if g.folder and g.folder ~= "" and M.valid_family(g.family) then
			if plain(dir):sub(1, #plain(g.folder)) == plain(g.folder) then
				own = g
			elseif plain(g.folder):sub(1, #plain(dir)) == plain(dir) then
				below[#below + 1] = g
			end
		end
	end
	for _, g in ipairs({ own or (#below == 1 and below[1]) or nil }) do -- several games below: nobody knows whose saves are meant
		do
			local fs, at = require("fs"), home .. "\\Packages\\" .. g.family
			local function any(path, depth)
				local ok, l = pcall(fs.list, path)
				for _, f in ipairs(ok and type(l) == "table" and l or {}) do
					local isdir = f.is_directory
					if not isdir or (depth > 0 and any(path .. "\\" .. f.name, depth - 1)) then
						return true
					end
				end
				return false
			end
			if any(at .. "\\SystemAppData\\wgs", 2) then
				return at .. "\\SystemAppData\\wgs"
			elseif any(at .. "\\LocalState", 2) then
				return at .. "\\LocalState", true
			end
			return nil
		end
	end
end

--- Where the copy of a game's saves goes when it is uninstalled.
function M.kept_dir()
	return file("xbox-saves")
end

local removing -- since when; its answer goes into the one file
function M.uninstall(id)
	local g = M.by_id(tostring(id or ""):upper())
	if not g then
		return { ok = false, error = "it is not installed" }
	end
	if require("downloads").busy("xbox") then
		return { ok = false, error = "another Xbox game is being installed. Pause it, or wait until it is done" }
	end
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, M.kept_dir() .. "\\" .. g.family)
	end
	if removing and os.time() - removing < 600 and not read(file("xbox-remove.txt")) then
		return { ok = false, error = "another Xbox game is being uninstalled. Wait until it is done" }
	end
	os.remove(file("xbox-remove.txt"))
	local ok, why = start('remove ' .. g.family .. ' "' .. M.kept_dir() .. "\\" .. g.family .. "\\" .. os.date("%Y-%m-%d %H-%M-%S") .. '" "' .. file("xbox-remove.txt") .. '"')
	removing = ok and os.time() or nil
	return { ok = ok, error = why }
end

function M.uninstall_state()
	local r = pairs_of(file("xbox-remove.txt"))
	if not r then
		return { done = false }
	end
	return { done = true, ok = r.result == "ok", error = r.result ~= "ok" and r.result or nil, kept = tonumber(r.kept) or 0 }
end

-- ---- diagnostics ----

function M.probe_start(loose)
	os.remove(file("xbox-probe.txt"))
	local ok, why = start('probe "' .. file("xbox-probe.txt") .. '"' .. (loose and " loose" or ""))
	return { ok = ok, error = why }
end

function M.probe()
	local r = pairs_of(file("xbox-probe.txt"))
	return r and { done = true, copy = r.copy or "", home = tonumber(r.home) or 0, cli = r.cli == "1", queue = r.queue == "1", answers = r.answers == "1", stuck = tonumber(r.stuck) or 0, store = r.store == "1", services = r.services == "1", app = r.app == "1" } or { done = false }
end

return M
