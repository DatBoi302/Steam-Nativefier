// gpe_browser (Steam Nativefier): the store browser. One borderless Microsoft Edge WebView2 window, owned by Steam's main window and laid over the
// plugin's panel there, so the GOG / itch.io / Epic shops (whose bot checks Steam's old built-in browser cannot pass) feel built into Steam.
//   gpe_browser.exe run    <dir> <steam pid> <pins>       the browser; <dir> holds state.json, browser.log and profile\
//   gpe_browser.exe probe  <dir> <out file> <pins>        pins / runtime version / our processes, written as JSON, then exit
// <pins> = "file=sha256;file=sha256;..." for the DLLs next to this program. The plugin's panel talks to us over a WebSocket on 127.0.0.1 (random port,
// random secret, Steam's own origin only). Nothing is left running: we exit when the panel closes, when Steam exits, when the panel's pings stop
// (plugin reload / crash) and on any crash of our own; a job object makes Windows end every msedgewebview2.exe child of ours even if we are killed.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Management;
using System.Net;
using System.Net.WebSockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Native
{
	public delegate bool EnumCb(IntPtr h, IntPtr l);
	public delegate void WinEventCb(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);
	[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
	[DllImport("user32")] public static extern bool EnumWindows(EnumCb c, IntPtr l);
	[DllImport("user32", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
	[DllImport("user32", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
	[DllImport("user32")] public static extern bool IsWindowVisible(IntPtr h);
	[DllImport("user32")] public static extern bool IsWindow(IntPtr h);
	[DllImport("user32")] public static extern bool IsIconic(IntPtr h);
	[DllImport("user32")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
	[DllImport("user32")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
	[DllImport("user32")] public static extern bool GetClientRect(IntPtr h, out RECT r);
	[DllImport("user32")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
	[DllImport("user32")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hgt, uint flags);
	[DllImport("user32", EntryPoint = "SetWindowLongPtrW")] public static extern IntPtr SetWindowLongPtr(IntPtr h, int idx, IntPtr v);
	[DllImport("user32")] public static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventCb cb, uint pid, uint tid, uint flags);
	[DllImport("user32")] public static extern bool UnhookWinEvent(IntPtr h);
	[DllImport("user32")] public static extern IntPtr GetForegroundWindow();
	[DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr h);
	[DllImport("user32")] public static extern bool ShowWindow(IntPtr h, int cmd);
	[DllImport("user32")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
	[DllImport("user32")] public static extern uint GetDpiForWindow(IntPtr h);
	[DllImport("kernel32")] public static extern IntPtr CreateJobObject(IntPtr a, string name);
	[DllImport("kernel32")] public static extern bool SetInformationJobObject(IntPtr job, int cls, IntPtr info, int len);
	[DllImport("kernel32")] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);
	[DllImport("kernel32")] public static extern IntPtr GetCurrentProcess();
	[DllImport("kernel32", CharSet = CharSet.Unicode)] public static extern IntPtr LoadLibrary(string path);
	[StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}

class HostForm : Form
{
	protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x80; /* WS_EX_TOOLWINDOW: no taskbar entry, not in Alt+Tab */ return p; } }
	protected override bool ShowWithoutActivation { get { return true; } }
}

/// Windows Forms does not tell a control that its window was hidden: the page went on drawing behind a minimised Steam.
class View : WebView2
{
	public void TellVisible() { OnVisibleChanged(EventArgs.Empty); }
}

static class Browser
{
	static string dir, profile, logFile, stateFile, secret;
	static int steamPid, port;
	static HostForm form;
	static View web;
	static CoreWebView2Environment env;
	static CoreWebView2 core; // kept: after a page crashed the control gives it out no more, though it works
	static IntPtr owner = IntPtr.Zero;
	static Rectangle rel = Rectangle.Empty; // the panel's content area, in physical pixels of Steam's window client area
	static int panelW, panelH; // the size of Steam's window client area as the PANEL counts it (innerWidth x devicePixelRatio): 0 = not told
	static Rectangle placed = Rectangle.Empty; // where our window was last put (screen pixels)
	static double placedScale = 1;
	static string sim = ""; // debug switch of the fallback paths ("noRuntime"): see backend/storebrowser.lua start
	static bool wantShow, quitting;
	static readonly Stopwatch clock = Stopwatch.StartNew();
	static long lastSeen = 0;
	static bool everConnected;
	static WebSocket client;
	static readonly object sendGate = new object();
	static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 1 << 22 };
	static Native.WinEventCb hookCb;
	static IntPtr hook1, hook2, hook3;
	static string gogToken, gogThen;

	static void Log(string s)
	{
		try { File.AppendAllText(logFile, DateTime.Now.ToString("HH:mm:ss.fff") + " " + s + "\r\n"); } catch { }
	}

	static string Sha(string path)
	{
		using (var s = SHA256.Create()) using (var f = File.OpenRead(path)) return BitConverter.ToString(s.ComputeHash(f)).Replace("-", "").ToLowerInvariant();
	}

	/// pins "name=sha;name=sha" -> list of files that are missing or differ
	static List<string> BadPins(string pins)
	{
		var bad = new List<string>();
		string here = AppDomain.CurrentDomain.BaseDirectory;
		foreach (var kv in (pins ?? "").Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
		{
			int i = kv.IndexOf('=');
			if (i < 1) continue;
			string f = Path.Combine(here, kv.Substring(0, i));
			try { if (!File.Exists(f) || Sha(f) != kv.Substring(i + 1).ToLowerInvariant()) bad.Add(kv.Substring(0, i)); } catch { bad.Add(kv.Substring(0, i)); }
		}
		return bad;
	}

	[STAThread]
	static int Main(string[] a)
	{
		try { Native.SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
		if (a.Length >= 4 && a[0] == "probe") return Probe(a[1], a[2], a[3]);
		if (a.Length < 4 || a[0] != "run") return 2;
		dir = a[1];
		int.TryParse(a[2], out steamPid);
		Directory.CreateDirectory(dir);
		logFile = Path.Combine(dir, "browser.log");
		stateFile = Path.Combine(dir, "state.json");
		profile = Path.Combine(dir, "profile");
		try { if (File.Exists(logFile) && new FileInfo(logFile).Length > 200000) File.Delete(logFile); } catch { }
		Log("start pid " + Process.GetCurrentProcess().Id);
		// one at a time: a helper left from before holds the profile
		foreach (var p in Process.GetProcessesByName("gpe_browser")) using (p) if (p.Id != Process.GetCurrentProcess().Id) try { p.Kill(); p.WaitForExit(3000); } catch { }
		try { File.Delete(stateFile); } catch { }
		if (a.Length > 4) sim = a[4];
		var bad = BadPins(a[3]);
		if (bad.Count > 0) return Fail("pin mismatch: " + string.Join(", ", bad.ToArray()));
		try { Job(); } catch (Exception e) { Log("job: " + e.Message); }
		AppDomain.CurrentDomain.UnhandledException += (s, e) => { Log("unhandled: " + e.ExceptionObject); Environment.Exit(3); };
		Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
		Application.ThreadException += (s, e) => { Log("ui exception: " + e.Exception); Quit(); };
		Application.EnableVisualStyles();
		string rt;
		if (sim == "noRuntime") return Fail("the WebView2 runtime is missing (simulated)"); // debug switch: the same answer the two checks below give
		try
		{
			Native.LoadLibrary(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "WebView2Loader.dll"));
			rt = CoreWebView2Environment.GetAvailableBrowserVersionString();
		}
		catch (Exception e) { return Fail("the WebView2 runtime is missing (" + e.Message + ")"); }
		if (string.IsNullOrEmpty(rt)) return Fail("the WebView2 runtime is missing");
		form = new HostForm { FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, Bounds = new Rectangle(0, 0, 200, 200), BackColor = Color.FromArgb(23, 26, 33) };
		var _h = form.Handle;
		web = new View { Dock = DockStyle.Fill, DefaultBackgroundColor = form.BackColor }; // no white flash before the first page; white again after it, pages count on that
		form.Controls.Add(web);
		form.Load += async (s, e) => { };
		var init = Init(rt);
		var timer = new System.Windows.Forms.Timer { Interval = 1000 };
		timer.Tick += (s, e) => Tick();
		timer.Start();
		Application.Run();
		return 0;
	}

	static int Fail(string why)
	{
		Log("fail: " + why);
		try { File.WriteAllText(stateFile, json.Serialize(new Dictionary<string, object> { { "error", why }, { "pid", Process.GetCurrentProcess().Id } })); } catch { }
		return 4;
	}

	static void Job()
	{
		IntPtr job = Native.CreateJobObject(IntPtr.Zero, null);
		IntPtr info = Marshal.AllocHGlobal(144);
		for (int i = 0; i < 144; i++) Marshal.WriteByte(info, i, 0);
		Marshal.WriteInt32(info, 16, 0x2000); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
		Native.SetInformationJobObject(job, 9, info, 144);
		if (!Native.AssignProcessToJobObject(job, Native.GetCurrentProcess())) Log("job: assign failed " + Marshal.GetLastWin32Error());
		// the handle stays open for the life of the process: when we die, Windows ends everything in the job
	}

	static async Task Init(string runtime)
	{
		try
		{
			env = await CoreWebView2Environment.CreateAsync(null, profile, new CoreWebView2EnvironmentOptions("--disk-cache-size=104857600")); // 100 MB: without a limit it grew to several hundred
			await web.EnsureCoreWebView2Async(env);
			var c = core = web.CoreWebView2;
			c.Settings.AreDevToolsEnabled = false;
			c.Settings.IsStatusBarEnabled = true;
			c.Settings.IsPasswordAutosaveEnabled = true; // offers to save a sign-in, fills it next time (kept in our own profile)
			c.Settings.IsGeneralAutofillEnabled = true;
			c.NavigationStarting += (s, e) =>
			{
				string u = e.Uri ?? "";
				if (u.StartsWith("http://127.0.0.1:17854/", StringComparison.Ordinal) || u.StartsWith("http://localhost:17854/", StringComparison.Ordinal)) { e.Cancel = true; Send(new Dictionary<string, object> { { "t", "redirect" }, { "url", u } }); return; }
				Send(NavState(true));
			};
			c.SourceChanged += (s, e) => Send(NavState(null));
			c.DocumentTitleChanged += (s, e) => Send(NavState(null));
			c.HistoryChanged += (s, e) => Send(NavState(null));
			c.AddWebResourceRequestedFilter("https://www.gog.com/userData.json*", CoreWebView2WebResourceContext.All);
			c.WebResourceRequested += (s, e) =>
			{
				// GOG's own launcher sign-in carried over: one request to one address with the launcher's token, GOG answers with its normal login cookie
				if (gogToken != null && e.Request.Uri.StartsWith("https://www.gog.com/userData.json", StringComparison.Ordinal)) e.Request.Headers.SetHeader("Authorization", "Bearer " + gogToken);
			};
			c.NavigationCompleted += async (s, e) =>
			{
				if (gogToken != null && (c.Source ?? "").StartsWith("https://www.gog.com/userData.json", StringComparison.Ordinal))
				{
					gogToken = null;
					string then = gogThen; gogThen = null;
					Send(new Dictionary<string, object> { { "t", "gogdone" } });
					if (!string.IsNullOrEmpty(then)) c.Navigate(then);
					return;
				}
				Send(NavState(false));
				if (web.DefaultBackgroundColor != Color.White) web.DefaultBackgroundColor = Color.White;
				try
				{
					string r = await c.ExecuteScriptAsync("(function(){var m=function(n){var e=document.querySelector('meta[name=\"'+n+'\"],meta[property=\"'+n+'\"]');return e?e.content:''};return JSON.stringify({itchPath:m('itch:path'),ogTitle:m('og:title'),ogImage:m('og:image'),canonical:(document.querySelector('link[rel=canonical]')||{}).href||''})})()");
					string inner = json.Deserialize<string>(r);
					Send(new Dictionary<string, object> { { "t", "page" }, { "url", c.Source }, { "facts", json.DeserializeObject(inner) } });
				}
				catch (Exception ex) { if (!quitting) Log("facts: " + ex.Message); }
			};
			c.NewWindowRequested += (s, e) => { e.Handled = true; try { c.Navigate(e.Uri); } catch { } };
			c.DownloadStarting += (s, e) => { e.Cancel = true; Send(new Dictionary<string, object> { { "t", "blocked" }, { "what", "download" }, { "url", e.DownloadOperation.Uri } }); };
			c.DOMContentLoaded += (s, e) => { if (gogToken == null) Reveal(); };
			c.ProcessFailed += (s, e) =>
			{
				Log("process failed " + e.ProcessFailedKind);
				// a page that crashed is loaded again, once; without the browser itself nothing works: the panel then says so and offers to open it again
				bool page = e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited, again = page && clock.ElapsedMilliseconds - lastCrash > 15000;
				if (page) lastCrash = clock.ElapsedMilliseconds;
				if (again) form.BeginInvoke((Action)(() => { try { c.Reload(); } catch { Quit(); } }));
				else if (page || e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) form.BeginInvoke((Action)Quit);
			};
			c.PermissionRequested += (s, e) =>
			{
				// a shop needs none of these, and Edge's question would hang over Steam
				var k = e.PermissionKind;
				if (k == CoreWebView2PermissionKind.Notifications || k == CoreWebView2PermissionKind.Geolocation || k == CoreWebView2PermissionKind.Camera || k == CoreWebView2PermissionKind.Microphone) e.State = CoreWebView2PermissionState.Deny;
			};
			c.ContextMenuRequested += (s, e) => Menu(e);
			web.ZoomFactorChanged += (s, e) =>
			{
				// what the user zooms to counts for this page only, unless it is set from here
				double z = Math.Round(web.ZoomFactor, 2);
				if (Math.Abs(z - zoom) < 0.01) return;
				zoom = z;
				web.ZoomFactor = z;
				Send(new Dictionary<string, object> { { "t", "zoom" }, { "z", z } });
			};
			web.KeyDown += (s, e) =>
			{
				if (!e.Control || e.Alt || e.Shift) return;
				if (e.KeyCode == Keys.D0 || e.KeyCode == Keys.NumPad0) { e.Handled = true; web.ZoomFactor = 1; }
				else if (e.KeyCode == Keys.L) { e.Handled = true; Native.SetForegroundWindow(owner); Send(new Dictionary<string, object> { { "t", "key" }, { "k", "address" } }); }
				else if (e.KeyCode == Keys.W) { e.Handled = true; Native.SetForegroundWindow(owner); Send(new Dictionary<string, object> { { "t", "key" }, { "k", "close" } }); }
			};
			FindOwner();
			StartHooks();
			StartServer(runtime);
		}
		catch (Exception e)
		{
			Log("init: " + e);
			Fail("the browser could not start (" + e.Message + ")");
			Environment.Exit(4);
		}
	}

	static long lastCrash = -60000, hiddenSince = NEVER;
	const long NEVER = long.MinValue;
	static double zoom = 1;
	static bool painted, asleep;
	static long wantSince;
	/// The first page is there: only now our window covers the panel, which said "Opening" until then.
	static void Reveal() { if (!painted) { painted = true; Place(); } }

	// Entries of Edge's menu that do nothing here (no downloads, no second window) or belong to another program
	static readonly HashSet<string> useless = new HashSet<string> { "openLinkInNewWindow", "saveAs", "saveLinkAs", "saveImageAs", "saveMediaAs", "saveFrameAs", "share", "webCapture", "webSelect", "print", "other", "inspectElement" };
	static void Menu(CoreWebView2ContextMenuRequestedEventArgs e)
	{
		try
		{
			var items = e.MenuItems;
			for (int i = items.Count - 1; i >= 0; i--) if (useless.Contains(items[i].Name)) items.RemoveAt(i);
			string link = e.ContextMenuTarget.HasLinkUri ? e.ContextMenuTarget.LinkUri : "";
			if (link.StartsWith("https://") || link.StartsWith("http://"))
			{
				var it = env.CreateContextMenuItem("Open link in your browser", null, CoreWebView2ContextMenuItemKind.Command);
				it.CustomItemSelected += (s, x) => { try { Process.Start(new ProcessStartInfo(link) { UseShellExecute = true }); } catch (Exception ex) { Log("open link: " + ex.Message); } };
				items.Insert(0, it);
			}
			// no line at an end, no two in a row
			for (int i = items.Count - 1; i >= 0; i--)
				if (items[i].Kind == CoreWebView2ContextMenuItemKind.Separator && (i == 0 || i == items.Count - 1 || items[i - 1].Kind == CoreWebView2ContextMenuItemKind.Separator)) items.RemoveAt(i);
		}
		catch (Exception ex) { Log("menu: " + ex.Message); }
	}

	/// Out of sight for a while (Steam minimised, a game running): the page stops working and gives memory back. Showing it wakes it up by itself.
	static async void Rest()
	{
		if (form.Visible || !painted) { hiddenSince = NEVER; return; }
		if (hiddenSince == NEVER) hiddenSince = clock.ElapsedMilliseconds;
		if (asleep || clock.ElapsedMilliseconds - hiddenSince < 15000) return;
		asleep = true;
		try { web.TellVisible(); core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low; bool ok = await core.TrySuspendAsync(); Log("resting: " + ok); } catch (Exception e) { Log("rest: " + e.Message); }
	}
	static void Wake()
	{
		hiddenSince = NEVER;
		if (!asleep) return;
		asleep = false;
		try { core.Resume(); core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal; } catch (Exception e) { Log("wake: " + e.Message); }
	}

	static Dictionary<string, object> NavState(bool? loading)
	{
		var c = core;
		var d = new Dictionary<string, object> { { "t", "nav" }, { "url", c.Source }, { "title", c.DocumentTitle }, { "canBack", c.CanGoBack }, { "canForward", c.CanGoForward } };
		if (loading.HasValue) d["loading"] = loading.Value;
		return d;
	}

	// ---- Steam's window --------------------------------------------------------------------------------------------------------
	static bool FindOwner()
	{
		if (owner != IntPtr.Zero && Native.IsWindow(owner)) return true;
		IntPtr best = IntPtr.Zero; long bestArea = 0;
		Native.EnumWindows((h, l) =>
		{
			if (!Native.IsWindowVisible(h)) return true;
			var cls = new StringBuilder(64); Native.GetClassName(h, cls, 64);
			if (cls.ToString() != "SDL_app") return true;
			var t = new StringBuilder(64); Native.GetWindowText(h, t, 64);
			if (t.ToString() != "Steam") return true;
			Native.RECT r; Native.GetClientRect(h, out r);
			long area = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
			if (area > bestArea) { bestArea = area; best = h; }
			return true;
		}, IntPtr.Zero);
		if (best == IntPtr.Zero) return false;
		owner = best;
		Native.SetWindowLongPtr(form.Handle, -8, owner); // GWLP_HWNDPARENT: OWNER (not parent): stays above Steam, minimises and restores with it
		Log("owner " + owner.ToInt64().ToString("x"));
		return true;
	}

	static void StartHooks()
	{
		uint pid; uint tid = Native.GetWindowThreadProcessId(owner, out pid);
		hookCb = (hk, ev, hwnd, idObject, idChild, th, time) => { if (hwnd == owner && idObject == 0) Place(); };
		hook1 = Native.SetWinEventHook(0x16, 0x17, IntPtr.Zero, hookCb, pid, tid, 0); // minimise start / end
		hook3 = Native.SetWinEventHook(0x8002, 0x8003, IntPtr.Zero, (hk, ev, hwnd, idObject, idChild, th, time) => { if (idObject == 0 && hwnd != form.Handle) { try { form.BeginInvoke((Action)Place); } catch { } } }, pid, 0, 0); // a window of Steam's shown / hidden: a menu or pop-up
		hook2 = Native.SetWinEventHook(0x800B, 0x800B, IntPtr.Zero, hookCb, pid, tid, 0); // location change (drag, resize, maximise)
	}

	static bool snapping, wasCovered;
	/// A pop-up of Steam's is over us: a picture of the page goes to the panel (it shows it where we were), then we hide. No blank flash.
	static async void SnapThenHide()
	{
		snapping = true;
		try
		{
			using (var ms = new MemoryStream())
			{
				await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Jpeg, ms);
				Send(new Dictionary<string, object> { { "t", "snap" }, { "data", Convert.ToBase64String(ms.ToArray()) } });
			}
		}
		catch (Exception e) { Log("snap: " + e.Message); }
		wasCovered = true;
		try { form.Hide(); } catch { }
		snapping = false;
		Place();
	}
	static bool lastVis;
	static void Place()
	{
		PlaceInner();
		if (form != null && form.Visible != lastVis) { lastVis = form.Visible; if (lastVis) Wake(); Send(new Dictionary<string, object> { { "t", "vis" }, { "v", lastVis } }); }
	}
	static void PlaceInner()
	{
		if (quitting || form == null) return;
		if (!FindOwner()) { form.Hide(); return; }
		if (!wantShow || !painted || rel.Width < 2 || rel.Height < 2 || Native.IsIconic(owner)) { if (form.Visible) form.Hide(); return; }
		var p = new Native.POINT { X = 0, Y = 0 };
		Native.ClientToScreen(owner, ref p);
		// the panel counts in the pixels Steam's page has; when Steam's window is scaled differently from our own view of it (another monitor's
		// scale, a window Windows scales for Steam) the area is stretched by the ratio of the two client sizes
		Native.RECT cr; double k = 1;
		if (Native.GetClientRect(owner, out cr) && panelW > 0 && panelH > 0)
		{
			double kx = (double)(cr.Right - cr.Left) / panelW, ky = (double)(cr.Bottom - cr.Top) / panelH;
			if (kx > 0.2 && kx < 5 && Math.Abs(kx - 1) > 0.015 && Math.Abs(kx - ky) < 0.05) k = kx;
		}
		placedScale = k;
		var area = new Rectangle(p.X + (int)Math.Round(rel.X * k), p.Y + (int)Math.Round(rel.Y * k), (int)Math.Round(rel.Width * k), (int)Math.Round(rel.Height * k));
		if (Covered(area))
		{
			if (form.Visible && !snapping) SnapThenHide();
			return;
		}
		if (!form.Visible && wasCovered) { wasCovered = false; Send(new Dictionary<string, object> { { "t", "uncovered" } }); }
		const uint NOACTIVATE = 0x10, SHOW = 0x40;
		placed = area;
		Native.SetWindowPos(form.Handle, IntPtr.Zero, area.X, area.Y, area.Width, area.Height, NOACTIVATE | SHOW);
		if (!form.Visible) form.Show();
	}

	/// A pop-up of Steam's own (a menu, a context menu, a dialog) is open over the area: our window would hide it, so we step aside until it closes.
	static bool Covered(Rectangle area)
	{
		uint opid; Native.GetWindowThreadProcessId(owner, out opid);
		bool hit = false;
		Native.EnumWindows((h, l) =>
		{
			if (hit || h == owner || h == form.Handle || !Native.IsWindowVisible(h)) return true;
			uint pid; Native.GetWindowThreadProcessId(h, out pid);
			if (pid != opid) return true;
			var cls = new StringBuilder(64); Native.GetClassName(h, cls, 64);
			if (cls.ToString() != "SDL_app") return true;
			var t = new StringBuilder(64); Native.GetWindowText(h, t, 64);
			if (t.ToString() == "Steam") return true; // the main window itself
			Native.RECT r; Native.GetWindowRect(h, out r);
			if (r.Right - r.Left < 20 || r.Bottom - r.Top < 20) return true;
			if (Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom).IntersectsWith(area)) hit = true;
			return true;
		}, IntPtr.Zero);
		return hit;
	}

	// ---- the panel's connection ------------------------------------------------------------------------------------------------
	static void StartServer(string runtime)
	{
		var rnd = new byte[18];
		using (var g = RandomNumberGenerator.Create()) g.GetBytes(rnd);
		secret = Convert.ToBase64String(rnd).Replace('+', 'a').Replace('/', 'b').Replace('=', 'c');
		HttpListener l = null;
		var r = new Random();
		for (int i = 0; i < 40 && l == null; i++)
		{
			port = 20000 + r.Next(40000);
			var t = new HttpListener();
			t.Prefixes.Add("http://127.0.0.1:" + port + "/");
			try { t.Start(); l = t; } catch { }
		}
		if (l == null) { Fail("no free local port"); Environment.Exit(4); }
		File.WriteAllText(stateFile, json.Serialize(new Dictionary<string, object> { { "pid", Process.GetCurrentProcess().Id }, { "port", port }, { "secret", secret }, { "runtime", runtime }, { "profile", profile } }));
		Log("listening " + port + " runtime " + runtime);
		lastSeen = clock.ElapsedMilliseconds;
		Task.Run(async () =>
		{
			while (!quitting)
			{
				HttpListenerContext ctx;
				try { ctx = await l.GetContextAsync(); } catch { return; }
				var _ = Task.Run(() => Serve(ctx));
			}
		});
	}

	static async Task Serve(HttpListenerContext ctx)
	{
		try
		{
			string origin = ctx.Request.Headers["Origin"] ?? "";
			if (!ctx.Request.IsWebSocketRequest || origin != "https://steamloopback.host" || ctx.Request.QueryString["s"] != secret) { ctx.Response.StatusCode = 403; ctx.Response.Close(); return; }
			var wsc = await ctx.AcceptWebSocketAsync(null);
			var ws = wsc.WebSocket;
			var old = client;
			client = ws;
			everConnected = true;
			lastSeen = clock.ElapsedMilliseconds;
			if (old != null) { try { await old.CloseAsync(WebSocketCloseStatus.NormalClosure, "replaced", CancellationToken.None); } catch { } }
			Send(new Dictionary<string, object> { { "t", "hello" }, { "v", 1 }, { "pid", Process.GetCurrentProcess().Id } });
			var buf = new byte[65536];
			while (ws.State == WebSocketState.Open && !quitting)
			{
				var ms = new MemoryStream();
				WebSocketReceiveResult res;
				do
				{
					res = await ws.ReceiveAsync(new ArraySegment<byte>(buf), CancellationToken.None);
					if (res.MessageType == WebSocketMessageType.Close) break;
					ms.Write(buf, 0, res.Count);
					if (ms.Length > 1 << 20) throw new Exception("message too long");
				} while (!res.EndOfMessage);
				if (res.MessageType == WebSocketMessageType.Close) break;
				lastSeen = clock.ElapsedMilliseconds;
				string text = Encoding.UTF8.GetString(ms.ToArray());
				try { var m = json.DeserializeObject(text) as Dictionary<string, object>; if (m != null) form.BeginInvoke((Action)(() => Handle(m))); }
				catch (Exception e) { Log("bad message: " + e.Message); }
			}
		}
		catch (Exception e) { Log("serve: " + e.Message); }
	}

	static void Send(Dictionary<string, object> m)
	{
		var ws = client;
		if (ws == null || ws.State != WebSocketState.Open) return;
		try
		{
			byte[] b = Encoding.UTF8.GetBytes(json.Serialize(m));
			lock (sendGate) ws.SendAsync(new ArraySegment<byte>(b), WebSocketMessageType.Text, true, CancellationToken.None).Wait(2000);
		}
		catch (Exception e) { Log("send: " + e.Message); }
	}

	static string S(Dictionary<string, object> m, string k) { object v; return m.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }
	static int I(Dictionary<string, object> m, string k) { object v; double d; return m.TryGetValue(k, out v) && v != null && double.TryParse(v.ToString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out d) ? (int)Math.Round(d) : 0; }

	// itch.io has a dark theme of its own (an account setting): a class on the body. Only on its own pages; a game's page looks as its maker chose.
	const string DARK = "(function(){if(!/^(www\\.)?itch\\.io$/.test(location.hostname))return;var f=function(){document.body.classList.add('dark_theme')};if(document.body)f();else new MutationObserver(function(m,o){if(document.body){o.disconnect();f()}}).observe(document,{childList:true,subtree:true})})()";
	static string darkId;

	static async void Handle(Dictionary<string, object> m)
	{
		try
		{
			var c = core;
			string id = S(m, "id");
			switch (S(m, "t"))
			{
				case "ping": break;
				case "rect": rel = new Rectangle(I(m, "x"), I(m, "y"), I(m, "w"), I(m, "h")); panelW = I(m, "cw"); panelH = I(m, "ch"); Place(); break;
				case "where": // for Run diagnostics: where our window really is, against Steam's window
				{
					Native.RECT cr; Native.POINT o = new Native.POINT();
					Native.GetClientRect(owner, out cr); Native.ClientToScreen(owner, ref o);
					Native.RECT fr; Native.GetWindowRect(form.Handle, out fr);
					uint dpi = 0; try { dpi = Native.GetDpiForWindow(owner); } catch { }
					Send(new Dictionary<string, object> { { "t", "where" }, { "id", id }, { "visible", form.Visible }, { "zoom", web.ZoomFactor }, { "resting", asleep }, { "scale", placedScale }, { "dpi", (int)dpi },
						{ "ownerX", o.X }, { "ownerY", o.Y }, { "ownerW", cr.Right - cr.Left }, { "ownerH", cr.Bottom - cr.Top },
						{ "x", fr.Left }, { "y", fr.Top }, { "w", fr.Right - fr.Left }, { "h", fr.Bottom - fr.Top },
						{ "relX", rel.X }, { "relY", rel.Y }, { "relW", rel.Width }, { "relH", rel.Height } });
					break;
				}
				case "show": if (!wantShow) wantSince = clock.ElapsedMilliseconds; wantShow = true; Place(); break;
				case "hide": wantShow = false; Place(); if (S(m, "soon") == "True") hiddenSince = clock.ElapsedMilliseconds - 15000; break; // soon: for Run diagnostics, which does not wait for the rest
				case "nav": { string u = S(m, "url"); if (u.StartsWith("https://") || u.StartsWith("http://")) c.Navigate(u); break; }
				case "zoom": { double z; if (double.TryParse(S(m, "z").Replace(',', '.'), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out z) && z >= 0.25 && z <= 5) { zoom = z; web.ZoomFactor = z; } break; }
				case "back": if (c.CanGoBack) c.GoBack(); break;
				case "forward": if (c.CanGoForward) c.GoForward(); break;
				case "reload": c.Reload(); break;
				case "stop": c.Stop(); break;
				case "dark":
				{
					bool on = S(m, "on") == "True";
					if (on && darkId == null) darkId = await c.AddScriptToExecuteOnDocumentCreatedAsync(DARK);
					if (!on && darkId != null) { c.RemoveScriptToExecuteOnDocumentCreated(darkId); darkId = null; }
					string r = await c.ExecuteScriptAsync((on ? DARK : "document.body&&document.body.classList.remove('dark_theme')") + ";document.body?(document.body.classList.contains('dark_theme')?'1':'0')+getComputedStyle(document.body).backgroundColor:''");
					Send(new Dictionary<string, object> { { "t", "dark" }, { "id", id }, { "on", on }, { "now", r.StartsWith("\"1") }, { "color", r.Trim('"').TrimStart('0', '1') } }); // the colour: Run diagnostics sees whether the theme still does anything
					break;
				}
				case "close": Quit(); break;
				case "focus": web.Focus(); break;
				case "gog": gogToken = S(m, "token"); gogThen = S(m, "then"); c.Navigate("https://www.gog.com/userData.json"); break;
				case "cookie":
				{
					var ck = c.CookieManager.CreateCookie(S(m, "name"), S(m, "value"), S(m, "domain"), string.IsNullOrEmpty(S(m, "path")) ? "/" : S(m, "path"));
					ck.IsSecure = true; ck.IsHttpOnly = S(m, "httpOnly") == "True";
					if (I(m, "expires") > 0) ck.Expires = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(I(m, "expires"));
					c.CookieManager.AddOrUpdateCookie(ck);
					Send(new Dictionary<string, object> { { "t", "done" }, { "id", id } });
					break;
				}
				case "text": // the page's visible text (Epic's sign-in answer is a JSON page)
				{
					string r = await c.ExecuteScriptAsync("document.body?document.body.innerText:''");
					Send(new Dictionary<string, object> { { "t", "text" }, { "id", id }, { "url", c.Source }, { "text", json.Deserialize<string>(r) } });
					break;
				}
				case "cookies": // names only, never values
				{
					var list = await c.CookieManager.GetCookiesAsync(S(m, "url"));
					var names = new List<string>();
					foreach (var k in list) names.Add(k.Name);
					Send(new Dictionary<string, object> { { "t", "cookies" }, { "id", id }, { "names", names } });
					break;
				}
			}
		}
		catch (Exception e) { Log("command: " + e.Message); Send(new Dictionary<string, object> { { "t", "error" }, { "msg", e.Message } }); }
	}

	// ---- lifetime --------------------------------------------------------------------------------------------------------------
	static void Tick()
	{
		if (quitting) return;
		long now = clock.ElapsedMilliseconds;
		if (steamPid > 0)
		{
			try { using (var p = Process.GetProcessById(steamPid)) if (p.HasExited) { Log("steam exited"); Quit(); return; } }
			catch { Log("steam gone"); Quit(); return; }
		}
		if (!everConnected && now - lastSeen > 30000) { Log("nobody connected"); Quit(); return; }
		if (everConnected && now - lastSeen > 8000) { Log("pings stopped"); Quit(); return; }
		if (!painted && wantShow && now - wantSince > 6000) Reveal(); // a page that takes its time is shown as it is
		Place();
		Rest();
	}

	static void Quit()
	{
		if (quitting) return;
		quitting = true;
		Log("quit");
		new Thread(() => { Thread.Sleep(4000); Environment.Exit(0); }) { IsBackground = true }.Start(); // failsafe
		try { if (hook1 != IntPtr.Zero) Native.UnhookWinEvent(hook1); if (hook2 != IntPtr.Zero) Native.UnhookWinEvent(hook2); if (hook3 != IntPtr.Zero) Native.UnhookWinEvent(hook3); } catch { }
		try { form.Hide(); } catch { }
		try { File.Delete(stateFile); } catch { }
		try
		{
			var gone = new ManualResetEvent(false);
			if (env != null) env.BrowserProcessExited += (s, e) => gone.Set();
			web.Dispose();
			if (env != null) gone.WaitOne(3000);
		}
		catch (Exception e) { Log("dispose: " + e.Message); }
		Environment.Exit(0);
	}

	// ---- probe (diagnostics) ----------------------------------------------------------------------------------------------------
	static int Probe(string d, string outFile, string pins)
	{
		var o = new Dictionary<string, object>();
		o["badPins"] = BadPins(pins);
		try { Native.LoadLibrary(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "WebView2Loader.dll")); o["runtime"] = ProbeRuntime(); } catch (Exception e) { o["runtime"] = ""; o["runtimeError"] = e.Message; }
		string prof = Path.Combine(d, "profile").ToLowerInvariant();
		var mine = new List<object>();
		int web = 0, self = 0;
		try
		{
			using (var q = new ManagementObjectSearcher("SELECT ProcessId, Name, CommandLine FROM Win32_Process WHERE Name = 'msedgewebview2.exe' OR Name = 'gpe_browser.exe'"))
				foreach (ManagementObject p in q.Get())
				{
					string name = (string)p["Name"], cl = ((string)p["CommandLine"] ?? "").ToLowerInvariant();
					if (name == "gpe_browser.exe") { if (Process.GetCurrentProcess().Id != Convert.ToInt32(p["ProcessId"])) self++; mine.Add(Convert.ToInt32(p["ProcessId"])); }
					else if (cl.Contains(prof)) { web++; mine.Add(Convert.ToInt32(p["ProcessId"])); }
				}
		}
		catch (Exception e) { o["procError"] = e.Message; }
		o["webviewProcesses"] = web; o["helperProcesses"] = self; o["pids"] = mine;
		long size = 0;
		try { foreach (var f in new DirectoryInfo(Path.Combine(d, "profile")).EnumerateFiles("*", SearchOption.AllDirectories)) size += f.Length; } catch { }
		o["profileBytes"] = size;
		File.WriteAllText(outFile, new JavaScriptSerializer().Serialize(o));
		return 0;
	}
	static string ProbeRuntime() { return CoreWebView2Environment.GetAvailableBrowserVersionString(); }
}
