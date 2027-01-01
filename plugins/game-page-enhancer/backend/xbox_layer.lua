-- Steam's overlay above Xbox games. Windows starts those games, so Steam's overlay cannot get into them, and nothing is ever put into a game
-- (anti-cheat). Steam does put its overlay into our own starter (gpe_store.exe xbox ...), so the starter owns a see-through window: hidden while
-- you play, above the game while the overlay is open or a message of Steam shows. The game itself is not touched.
-- This C# is compiled into gpe_store.exe (importer.lua). Settings reach it through xbox-layer.ini; what it did is in xbox-layer.txt.
local M = {}

M.source = [==[

namespace XboxLayer
{
	using System; using System.Diagnostics; using System.Drawing; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Windows.Forms;

	class Layer : Form
	{
		[StructLayout(LayoutKind.Sequential)] struct PFD { public ushort size, ver; public uint flags; public byte type, color, r, rs, g, gs, b, bs, a, as_, acc, ar, ag, ab, aa, depth, stencil, aux, layer, res; public uint lm, vm, dm; }
		[StructLayout(LayoutKind.Sequential)] struct BB { public uint flags; public bool enable; public IntPtr rgn; public bool max; }
		[StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
		[StructLayout(LayoutKind.Explicit, Size = 40)] struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KI ki; }
		[DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
		[DllImport("gdi32.dll")] static extern int ChoosePixelFormat(IntPtr dc, ref PFD p);
		[DllImport("gdi32.dll")] static extern int DescribePixelFormat(IntPtr dc, int f, uint size, ref PFD p);
		[DllImport("gdi32.dll")] static extern bool SetPixelFormat(IntPtr dc, int f, ref PFD p);
		[DllImport("gdi32.dll")] static extern bool SwapBuffers(IntPtr dc);
		[DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int a, int b, int c, int d);
		[DllImport("opengl32.dll")] static extern IntPtr wglCreateContext(IntPtr dc);
		[DllImport("opengl32.dll")] static extern bool wglMakeCurrent(IntPtr dc, IntPtr rc);
		[DllImport("opengl32.dll")] static extern void glViewport(int x, int y, int w, int h);
		[DllImport("opengl32.dll")] static extern void glClearColor(float r, float g, float b, float a);
		[DllImport("opengl32.dll")] static extern void glClear(uint m);
		[DllImport("dwmapi.dll")] static extern int DwmEnableBlurBehindWindow(IntPtr h, ref BB b);
		[DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint k, byte a, uint f);
		[DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int ht, uint f);
		[DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
		[DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
		[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
		[DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
		[DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int i, int v);
		[DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk);
		[DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
		[DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
		[DllImport("user32.dll")] static extern uint MapVirtualKey(uint vk, uint kind);
		[DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
		[DllImport("user32.dll")] static extern bool SetProcessDPIAware();
		[DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
		[DllImport("kernel32.dll")] static extern IntPtr GetProcAddress(IntPtr m, string n);
		[UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate byte Ask();

		const int THROUGH = 0x20 | 0x08000000; // clicks go through it, it never takes the focus
		const uint SHOW = 0x40, HIDE = 0x80, STILL = 0x10; // SetWindowPos
		static readonly IntPtr TOP = new IntPtr(-1);
		protected override CreateParams CreateParams { get { CreateParams c = base.CreateParams; c.ExStyle |= THROUGH | 0x80 | 0x80000 | 0x8; c.Style = unchecked((int)0x80000000); c.ClassStyle |= 0x20; return c; } }
		protected override void OnPaintBackground(PaintEventArgs e) { }
		protected override void OnPaint(PaintEventArgs e) { }
		bool pressed;
		protected override void WndProc(ref Message m) { if (m.Msg == 0x312) pressed = true; base.WndProc(ref m); }

		static string file; static int lines; static readonly Stopwatch clock = Stopwatch.StartNew();
		static void Say(string s) { if (lines++ < 400) try { File.AppendAllText(file, (clock.ElapsedMilliseconds / 1000.0).ToString("0.00", System.Globalization.CultureInfo.InvariantCulture) + " " + s + "\n"); } catch { } }
		static Ask Fn(string n) { IntPtr m = GetModuleHandle("gameoverlayrenderer64.dll"), p = m == IntPtr.Zero ? m : GetProcAddress(m, n); return p == IntPtr.Zero ? null : (Ask)Marshal.GetDelegateForFunctionPointer(p, typeof(Ask)); }
		static int Owner(IntPtr h) { int pid; GetWindowThreadProcessId(h, out pid); return pid; }
		static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
		static void Key(int vk, bool up) { INPUT[] a = new INPUT[1]; a[0].type = 1; a[0].ki.vk = (ushort)vk; a[0].ki.scan = (ushort)MapVirtualKey((uint)vk, 0); a[0].ki.flags = up ? 2u : 0u; SendInput(1, a, 40); }

		IntPtr dc; int wide, high;
		// null: ready; else what is missing
		string Ready()
		{
			FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; Bounds = Screen.PrimaryScreen.Bounds; Text = "Steam overlay";
			IntPtr h = Handle; // made, not shown
			SetLayeredWindowAttributes(h, 0, 255, 2);
			BB b = new BB(); b.flags = 3; b.enable = true; b.rgn = CreateRectRgn(0, 0, -1, -1);
			if (DwmEnableBlurBehindWindow(h, ref b) != 0) return "no see-through windows";
			dc = GetDC(h);
			PFD p = new PFD(); p.size = 40; p.ver = 1; p.flags = 4 | 0x20 | 1 | 0x8000; p.color = 32; p.a = 8;
			int f = ChoosePixelFormat(dc, ref p);
			if (f == 0 || !SetPixelFormat(dc, f, ref p)) return "no OpenGL picture";
			DescribePixelFormat(dc, f, 40, ref p);
			if (p.a < 8) return "no OpenGL picture with transparency";
			IntPtr rc = wglCreateContext(dc);
			return rc == IntPtr.Zero || !wglMakeCurrent(dc, rc) ? "no OpenGL" : null;
		}
		void Draw() { glViewport(0, 0, wide, high); glClearColor(0, 0, 0, 0); glClear(0x4000); SwapBuffers(dc); }
		void Place(IntPtr game, bool show)
		{
			// one line more than the screen: a window of exactly its size is taken for a full-screen game by the graphics driver and turns black
			Rectangle r = Screen.FromHandle(game).Bounds; wide = r.Width; high = r.Height + 1;
			SetWindowPos(Handle, TOP, r.X, r.Y, wide, high, STILL | (show ? SHOW : 0u));
		}
		void Away() { SetWindowPos(Handle, TOP, 0, 0, 0, 0, STILL | HIDE | 1 | 2); }
		void Through(bool on) { int s = GetWindowLong(Handle, -20); SetWindowLong(Handle, -20, on ? s | THROUGH : s & ~THROUGH); }

		// The shortcut again, now for Steam in this window; keys the player still holds are not touched
		void Rest(int ms) { for (int end = Environment.TickCount + ms; end - Environment.TickCount > 0; Thread.Sleep(5)) { Application.DoEvents(); Draw(); } } // Steam looks for keys while messages are read and pictures drawn
		void Pass(int key, int mod)
		{
			for (int i = 0; i < 60 && (Down(key) || Down(0x10) || Down(0x11) || Down(0x12)); i++) Rest(10); // Steam does not count a press while the player's own is held
			Rest(30);
			int[] vk = { 0xA4, 0xA2, 0xA0, 0x5B }; bool[] mine = new bool[4];
			for (int i = 0; i < 4; i++) if ((mod & (1 << i)) != 0 && !Down(i == 0 ? 0x12 : i == 1 ? 0x11 : i == 2 ? 0x10 : 0x5B)) { mine[i] = true; Key(vk[i], false); }
			Rest(30); if (Down(key)) { Key(key, true); Rest(40); }
			Key(key, false); Rest(70); Key(key, true); Rest(40);
			for (int i = 0; i < 4; i++) if (mine[i]) Key(vk[i], true);
		}

		void Loop(Func<int, bool> game, int key, int mod)
		{
			int me = Process.GetCurrentProcess().Id;
			for (int i = 0; i < 600 && !game(Owner(GetForegroundWindow())); i++) Thread.Sleep(500); // the game's window first
			if (!game(Owner(GetForegroundWindow()))) { Say("the game never came to the front"); return; }
			string no = Ready();
			if (no != null) { Say("not possible: " + no); return; }
			Ask mouse = null, keys = null, needs = null;
			for (int i = 0; i < 40 && mouse == null; i++) { Draw(); mouse = Fn("SteamOverlayIsUsingMouse"); keys = Fn("SteamOverlayIsUsingKeyboard"); needs = Fn("BOverlayNeedsPresent"); Thread.Sleep(250); }
			if (mouse == null || keys == null) { Say("Steam's overlay is not here (switched off in Steam?)"); return; }
			Place(GetForegroundWindow(), false);
			Say("ready " + wide + "x" + high);
			IntPtr back = IntPtr.Zero; bool open = false, seen = false, held = false, shown = false; int tries = 0; double again = 0, since = 0, look = 0, note = 0, off = 0, from = 0; int front = 0; IntPtr top = IntPtr.Zero;
			while (true)
			{
				Application.DoEvents();
				double now = clock.Elapsed.TotalSeconds;
				if (GetForegroundWindow() != top || now - look > 1) { look = now; top = GetForegroundWindow(); int pid = Owner(top); front = pid == me ? 1 : game(pid) ? 2 : 0; }
				if (!open)
				{
					// the shortcut is taken from other programs only while the game is in front, and not while it is still held from closing
					if (front == 2 != held) { if (held) { UnregisterHotKey(Handle, 1); held = false; } else if (!Down(key)) { held = RegisterHotKey(Handle, 1, (uint)mod | 0x4000, (uint)key); if (!held) { Say("the shortcut belongs to another program"); return; } } }
					if (pressed)
					{
						pressed = false;
						if (front != 2) continue;
						if (held) { UnregisterHotKey(Handle, 1); held = false; }
						back = top; open = true; seen = false; since = now; off = 0; shown = true;
						Place(back, true); Through(false);
						bool ok = SetForegroundWindow(Handle); Say("asked, in front: " + ok);
						Rest(60); Pass(key, mod); tries = 1; again = clock.Elapsed.TotalSeconds + 0.35;
						continue;
					}
					// a message of Steam (a friend, an achievement): shown above the game, clicks go through
					// (a single "draw me" comes every two seconds without anything to see)
					if (needs != null && front == 2 && needs() != 0) { if (now - note > 0.12) from = now; note = now; if (!shown && now - from > 0.15) { shown = true; Place(top, true); Say("message"); } }
					else if (shown && (now - note > 1 || front != 2)) { shown = false; Away(); }
					Draw(); Thread.Sleep(shown ? 10 : 40);
					continue;
				}
				bool used = mouse() != 0 || keys() != 0;
				if (used && !seen) { seen = true; Say("open after " + (now - since).ToString("0.0")); }
				if (used) off = 0; else if (off == 0) off = now;
				if (!seen && front == 1 && tries < 4 && now > again && !Down(key)) { tries++; Say("asked again"); Pass(key, mod); again = clock.Elapsed.TotalSeconds + 0.35 * tries; continue; }
				if (seen ? !used && now - off > 0.1 : now - since > 12)
				{
					Say(seen ? "closed" : "did not open");
					open = false; shown = false; pressed = false; Through(true);
					if (front != 0) SetForegroundWindow(back); // the player may have gone to another program meanwhile
					Away(); top = IntPtr.Zero;
					continue;
				}
				// gone to another program with the overlay open: out of the way, and there again with the game
				if (front == 0 && shown) { shown = false; Away(); }
				else if (front == 2 && !shown) { shown = true; Place(top, true); SetForegroundWindow(Handle); }
				Draw(); Thread.Sleep(shown ? 4 : 40);
			}
		}

		public static void Start(string home, Func<int, bool> game)
		{
			int on = 1, key = 9, mod = 4;
			try { foreach (string l in File.ReadAllLines(home + "xbox-layer.ini")) { string[] p = l.Split('='); int v; if (p.Length == 2 && int.TryParse(p[1].Trim(), out v)) { if (p[0] == "on") on = v; else if (p[0] == "key") key = v; else if (p[0] == "mod") mod = v; } } } catch { }
			if (on == 0) return;
			file = home + "xbox-layer.txt"; try { File.WriteAllText(file, ""); } catch { }
			Thread t = new Thread(delegate() { try { SetProcessDPIAware(); using (Layer l = new Layer()) l.Loop(game, key, mod); } catch (Exception e) { Say("ended: " + e.Message); } });
			t.SetApartmentState(ApartmentState.STA); t.IsBackground = true; t.Start();
		}

		// Run diagnostics: can this PC show it? Nothing appears, nothing takes the focus
		public static int Check(string to)
		{
			string no; try { using (Layer l = new Layer()) { no = l.Ready(); l.wide = l.high = 16; if (no == null) l.Draw(); if (no == null && l.Visible) no = "it shows itself"; } } catch (Exception e) { no = e.Message; }
			File.WriteAllText(to, "layer=" + (no ?? "ok") + "\n"); return 0;
		}
	}
}
]==]

local function home()
	return (os.getenv("LOCALAPPDATA") or "") .. "\\Steam Nativefier\\"
end

--- What the starter reads at the next start. key / mod: Windows' key code, 1 Alt + 2 Ctrl + 4 Shift + 8 Windows.
function M.set(on, key, mod)
	local text = "on=" .. (on and 1 or 0) .. "\nkey=" .. math.floor(tonumber(key) or 9) .. "\nmod=" .. math.floor(tonumber(mod) or 4) .. "\n"
	local f = io.open(home() .. "xbox-layer.ini", "rb")
	local have = f and f:read("*a")
	if f then
		f:close()
	end
	if have == text then
		return { ok = true }
	end
	f = io.open(home() .. "xbox-layer.ini", "wb")
	if not f then
		return { ok = false, error = "Windows or a virus scanner keeps the plugin from writing to its own folder (%LOCALAPPDATA%\\Steam Nativefier)" }
	end
	f:write(text)
	f:close()
	return { ok = true }
end

--- For Run diagnostics: the settings as the starter sees them, the last game's trace, and whether this PC can show the window.
function M.state(check)
	local r = { ok = true }
	local f = io.open(home() .. "xbox-layer.ini", "rb")
	if f then
		local t = f:read("*a")
		f:close()
		r.on, r.key, r.mod = tonumber(t:match("on=(%d+)")), tonumber(t:match("key=(%d+)")), tonumber(t:match("mod=(%d+)"))
	end
	f = io.open(home() .. "xbox-layer.txt", "rb")
	if f then
		r.last = f:read("*a"):sub(-900)
		f:close()
	end
	if check then
		local exe = require("importer").launcher()
		if exe then
			local out = home() .. "xbox-layer.check"
			os.remove(out)
			require("proc").run_wait('"' .. exe .. '" layer "' .. out .. '"', 15000)
			f = io.open(out, "rb")
			r.layer = f and f:read("*a"):match("layer=([^\r\n]+)") or "no answer"
			if f then
				f:close()
			end
			os.remove(out)
		end
	end
	return r
end

return M
