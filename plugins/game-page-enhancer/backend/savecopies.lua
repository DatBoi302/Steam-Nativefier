--[[
	Earlier saves: checked copies of a game's save folder, and bringing one back.

	gpe_keep.exe (the C# below, compiled on this PC like the other helpers) does the work; it has no network code. The rules:
	- one history per save FOLDER: every copy of the game that uses it (Steam, Epic, GOG, any other) shares it
	- a copy counts only when every file was read back; a half one is never shown
	- bringing one back first makes such a copy of the current save, fills a new folder beside it, checks that, and swaps the two by
	  renaming. What was cut off is undone or finished at the next start (steps in `cloudsaves/restores`)
	- the save of another folder or account (`use`) is only read; a checked copy of it goes the same way as an earlier save
	- what is unclear is left alone and shown, never removed
	The copies are plain folders under Saved Games, outside the plugin, usable without it.
]]

local json = require("json")
local logger = require("logger")
local paths = require("paths")
local millennium = require("millennium")
local Store = require("store")

local M = {}

local SOURCE = [==[
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

[assembly: TargetFramework(".NETFramework,Version=v4.8")] // long paths

class Item { public string Name; public long Size; public long At; public uint Attr; public string Hash; }

class Tree
{
	public List<Item> Files = new List<Item>();
	public List<string> Dirs = new List<string>(), Links = new List<string>(), Left = new List<string>(); // Left: our own folders of a restore that was cut off
	public long Bytes;
}

/// `Why` is a word the plugin has a sentence for, `What` the file or folder it is about.
class Refused : Exception { public string Why, What; public Refused(string why, string what) : base(why + " " + what) { Why = why; What = what; } }

static class Keep
{
	const int MaxFiles = 20000;
	const long MaxBytes = 4L << 30, Spare = 16L << 20;

	// ---- windows ----
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode, Pack = 4)]
	struct Found
	{
		public uint Attr; public long C, A, W; public uint SizeHigh, SizeLow, Tag, R1;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string Alt;
	}
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindFirstFileW(string p, out Found f);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool FindNextFileW(IntPtr h, out Found f);
	[DllImport("kernel32.dll")] static extern bool FindClose(IntPtr h);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool MoveFileExW(string a, string b, uint flags);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateDirectoryW(string p, IntPtr s);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool RemoveDirectoryW(string p);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool DeleteFileW(string p);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool SetFileAttributesW(string p, uint a);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern uint GetFileAttributesW(string p);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool GetDiskFreeSpaceExW(string p, out ulong free, out ulong total, out ulong all);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFileW(string p, uint access, uint share, IntPtr s, uint how, uint flags, IntPtr t);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern uint GetFinalPathNameByHandleW(IntPtr h, StringBuilder b, uint n, uint flags);
	[DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
	[DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool QueryFullProcessImageNameW(IntPtr h, uint flags, StringBuilder b, ref uint n);
	[DllImport("psapi.dll", SetLastError = true)] static extern bool EnumProcesses(int[] ids, int bytes, out int used);
	[DllImport("shell32.dll")] static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint flags, IntPtr token, out IntPtr path);

	static readonly Guid SavedGames = new Guid("4C5C32FF-BB9D-43B0-B5B4-2D72E54EAAA4"), LocalLow = new Guid("A520A1A4-1780-4FF6-BD18-167343C5AF16");
	static string Known(Guid id)
	{
		IntPtr p;
		if (SHGetKnownFolderPath(id, 0x4000, IntPtr.Zero, out p) != 0) return "";
		try { return Marshal.PtrToStringUni(p); } finally { Marshal.FreeCoTaskMem(p); }
	}
	static string Special(Environment.SpecialFolder f) { return Environment.GetFolderPath(f, Environment.SpecialFolderOption.DoNotVerify); }

	static string Wide(string p) { return p.StartsWith("\\\\") ? p : "\\\\?\\" + p; }
	static bool IsDir(string p) { uint a = GetFileAttributesW(Wide(p)); return a != 0xFFFFFFFF && (a & 0x10) != 0; }
	static bool There(string p) { return GetFileAttributesW(Wide(p)) != 0xFFFFFFFF; }
	static bool Inside(string child, string parent) { return parent != "" && (child + "\\").StartsWith(parent.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase); }
	static bool Same(string a, string b) { return string.Equals(a.TrimEnd('\\'), b.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase); }

	/// Two names inside one folder: the step that must be all or nothing. Refused by Windows while any file in the folder is open.
	static void Rename(string a, string b)
	{
		for (int n = 0; ; n++)
		{
			if (MoveFileExW(Wide(a), Wide(b), 8)) return;
			int e = Marshal.GetLastWin32Error();
			if (n >= 6 || e != 5 && e != 32) throw new Refused(e == 5 || e == 32 ? "inUse" : e == 112 ? "full" : "failed", a);
			Thread.Sleep(250);
		}
	}
	static void MakeDir(string p)
	{
		if (IsDir(p)) return;
		string up = Path.GetDirectoryName(p);
		if (up != null) MakeDir(up);
		if (!CreateDirectoryW(Wide(p), IntPtr.Zero) && !IsDir(p)) throw new Refused(Marshal.GetLastWin32Error() == 112 ? "full" : "noAccess", p);
	}
	static ulong Free(string dir)
	{
		while (dir != null && !IsDir(dir)) dir = Path.GetDirectoryName(dir);
		ulong f, t, a;
		if (dir == null) throw new Refused("noDrive", "");
		return GetDiskFreeSpaceExW(Wide(dir).TrimEnd('\\') + "\\", out f, out t, out a) ? f : 0;
	}

	/// The real place of a folder: links, short names and mapped folders resolved. A missing folder: its nearest parent that exists.
	static string Final(string p)
	{
		if (!Regex.IsMatch(p, "^[A-Za-z]:\\\\")) throw new Refused("wrongFolder", p);
		p = Path.GetFullPath(p).TrimEnd('\\');
		if (Weak("final")) return p;
		if (p.Length < 3) return p + "\\";
		string rest = "";
		string at = p;
		while (at != null && !There(at)) { rest = "\\" + Path.GetFileName(at) + rest; at = Path.GetDirectoryName(at); }
		if (at == null) throw new Refused("noDrive", p);
		IntPtr h = CreateFileW(Wide(at), 0, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero);
		if (h == new IntPtr(-1)) throw new Refused("unreadable", at);
		try
		{
			StringBuilder b = new StringBuilder(33000);
			if (GetFinalPathNameByHandleW(h, b, 32900, 0) == 0) return p;
			string s = b.ToString();
			if (s.StartsWith("\\\\?\\UNC\\")) throw new Refused("wrongFolder", p);
			if (s.StartsWith("\\\\?\\")) s = s.Substring(4);
			return (s.TrimEnd('\\') + rest).TrimEnd('\\');
		}
		finally { CloseHandle(h); }
	}

	// ---- json ----
	static object Parse(string s) { JavaScriptSerializer j = new JavaScriptSerializer(); j.MaxJsonLength = 1 << 29; j.RecursionLimit = 100; return j.DeserializeObject(s); }
	static string Text(object o) { JavaScriptSerializer j = new JavaScriptSerializer(); j.MaxJsonLength = 1 << 29; return j.Serialize(o); }
	static object At(object o, string k) { Dictionary<string, object> d = o as Dictionary<string, object>; object v; return d != null && d.TryGetValue(k, out v) ? v : null; }
	static string Str(object o, string k) { object v = At(o, k); return v == null ? "" : Convert.ToString(v, CultureInfo.InvariantCulture); }
	static long Num(object o, string k) { long n; return long.TryParse(Str(o, k), NumberStyles.Any, CultureInfo.InvariantCulture, out n) ? n : 0; }
	static bool Yes(object o, string k) { return At(o, k) is bool && (bool)At(o, k); }
	static List<string> Strs(object o, string k) { List<string> l = new List<string>(); object[] a = At(o, k) as object[]; if (a != null) foreach (object x in a) if (x is string) l.Add((string)x); return l; }
	static Dictionary<string, object> Map(params object[] kv) { Dictionary<string, object> d = new Dictionary<string, object>(); for (int i = 0; i < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1]; return d; }

	static string ReadText(string p) { using (FileStream s = new FileStream(Wide(p), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (StreamReader r = new StreamReader(s, Encoding.UTF8)) return r.ReadToEnd(); }
	/// Never half written: a new file, on the disk, then its name.
	static void WriteText(string p, string text)
	{
		byte[] b = new UTF8Encoding(false).GetBytes(text);
		using (FileStream s = new FileStream(Wide(p + ".tmp"), FileMode.Create, FileAccess.Write, FileShare.None)) { s.Write(b, 0, b.Length); s.Flush(true); }
		if (!MoveFileExW(Wide(p + ".tmp"), Wide(p), 9)) throw new Refused("noAccess", p);
	}

	// ---- tests: only in a folder of copies that carries a `.test` file ----
	static List<string> weak = new List<string>(); // protections switched off, to prove that the tests notice
	static string stop = "", hold = "";
	static long cap = 0; // room for the automatic copies of one save folder, 0 = no limit
	static bool Weak(string k) { return weak.Contains(k); }
	static void Step(string name)
	{
		if (hold.StartsWith(name + "|"))
		{
			string f = hold.Substring(name.Length + 1);
			File.WriteAllText(f, name);
			for (int n = 0; n < 200 && File.Exists(f); n++) Thread.Sleep(50);
		}
		if (name == stop) { System.Diagnostics.Process.GetCurrentProcess().Kill(); Thread.Sleep(5000); }
	}

	// ---- looking at a folder ----
	static void Walk(string dir, string rel, Tree t)
	{
		Found f;
		IntPtr h = FindFirstFileW(Wide(dir) + "\\*", out f);
		if (h == new IntPtr(-1)) throw new Refused("unreadable", dir);
		try
		{
			do
			{
				if (f.Name == "." || f.Name == "..") continue;
				string name = rel + f.Name;
				if ((f.Attr & 0x400) != 0 && (f.Tag == 0xA0000003 || f.Tag == 0xA000000C)) { t.Links.Add(name); continue; } // leads somewhere else
				if ((f.Attr & 0x10) != 0 && Regex.IsMatch(f.Name, "\\.gpe-(new|old)-")) { t.Left.Add(name); continue; } // never part of a save
				if ((f.Attr & 0x10) != 0) { t.Dirs.Add(name); Walk(dir + "\\" + f.Name, name + "/", t); continue; }
				if ((f.Attr & 0x441000) != 0) throw new Refused("online", name); // OneDrive keeps it online only
				Item x = new Item();
				x.Name = name; x.Size = ((long)f.SizeHigh << 32) | f.SizeLow; x.At = f.W; x.Attr = f.Attr & 0x27;
				t.Files.Add(x);
				t.Bytes += x.Size;
				if (t.Files.Count > MaxFiles || t.Bytes > MaxBytes) throw new Refused("tooLarge", dir);
			}
			while (FindNextFileW(h, out f));
			int e = Marshal.GetLastWin32Error();
			if (e != 18) throw new Refused("unreadable", dir); // ended before the last file
		}
		finally { FindClose(h); }
	}
	static Tree Look(string dir)
	{
		Tree t = new Tree();
		Walk(dir, "", t);
		t.Files.Sort(delegate(Item a, Item b) { return string.CompareOrdinal(a.Name, b.Name); });
		t.Dirs.Sort(string.CompareOrdinal);
		return t;
	}
	static string Under(string dir, string rel) { return dir + "\\" + rel.Replace('/', '\\'); }
	static string Hex(byte[] b) { return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); }
	static string HashOf(string file)
	{
		try { using (FileStream s = new FileStream(Wide(file), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16)) using (SHA256 h = SHA256.Create()) return Hex(h.ComputeHash(s)); }
		catch (FileNotFoundException) { return ""; }
		catch (DirectoryNotFoundException) { return ""; }
		catch (Exception) { throw new Refused("unreadable", file); }
	}
	static bool SameLook(Tree a, Tree b)
	{
		if (a.Files.Count != b.Files.Count || a.Dirs.Count != b.Dirs.Count || a.Links.Count != b.Links.Count) return false;
		for (int i = 0; i < a.Files.Count; i++) if (a.Files[i].Name != b.Files[i].Name || a.Files[i].Size != b.Files[i].Size || a.Files[i].At != b.Files[i].At) return false;
		for (int i = 0; i < a.Dirs.Count; i++) if (a.Dirs[i] != b.Dirs[i]) return false;
		return true;
	}
	/// What is in `dir` against the files of a copy, by content. "" = exactly the same, else the first difference.
	static string Differs(string dir, List<Item> want)
	{
		Tree t = Look(dir);
		Dictionary<string, Item> have = new Dictionary<string, Item>(StringComparer.Ordinal);
		foreach (Item x in t.Files) have[x.Name] = x;
		foreach (Item w in want)
		{
			Item x;
			if (!have.TryGetValue(w.Name, out x) || x.Size != w.Size) return w.Name;
			have.Remove(w.Name);
		}
		foreach (string k in have.Keys) return k;
		foreach (Item w in want) if (HashOf(Under(dir, w.Name)) != w.Hash) return w.Name;
		return "";
	}

	/// Copies one file and says what was read. The new file is on the disk when this returns.
	static string CopyFile(string from, string to, bool plain, Item x)
	{
		byte[] buf = new byte[1 << 17];
		using (SHA256 h = SHA256.Create())
		{
			FileStream i;
			try { i = new FileStream(Wide(from), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16); }
			catch (Exception) { throw new Refused("locked", x.Name); }
			using (i)
			{
				try
				{
					using (FileStream o = new FileStream(Wide(to), FileMode.CreateNew, FileAccess.Write, FileShare.None, 1 << 16))
					{
						for (; ; )
						{
							int n;
							try { n = i.Read(buf, 0, buf.Length); } catch (IOException) { throw new Refused("locked", x.Name); }
							if (n <= 0) break;
							h.TransformBlock(buf, 0, n, null, 0);
							o.Write(buf, 0, n);
						}
						h.TransformFinalBlock(buf, 0, 0);
						o.Flush(true);
					}
				}
				catch (IOException e) { throw new Refused((Marshal.GetHRForException(e) & 0xFFFF) == 112 || (Marshal.GetHRForException(e) & 0xFFFF) == 39 ? "full" : "failed", x.Name); }
				catch (UnauthorizedAccessException) { throw new Refused("noAccess", to); }
			}
			File.SetLastWriteTimeUtc(Wide(to), DateTime.FromFileTimeUtc(x.At));
			if (!plain && x.Attr != 0) SetFileAttributesW(Wide(to), x.Attr);
			return Hex(h.Hash);
		}
	}

	/// Removes a folder of OURS. Links are removed as links; never anything outside our own names.
	static void Remove(string dir)
	{
		if (dir.IndexOf(".gpe-", StringComparison.Ordinal) < 0 && dir.IndexOf("\\.partial-", StringComparison.Ordinal) < 0) throw new Refused("failed", dir);
		if (!IsDir(dir)) return;
		RemoveAll(dir);
	}
	static void RemoveAll(string dir)
	{
		Found f;
		IntPtr h = FindFirstFileW(Wide(dir) + "\\*", out f);
		if (h != new IntPtr(-1))
			try
			{
				do
				{
					if (f.Name == "." || f.Name == "..") continue;
					string p = dir + "\\" + f.Name;
					if ((f.Attr & 0x10) != 0 && (f.Attr & 0x400) == 0) RemoveAll(p);
					else if ((f.Attr & 0x10) != 0) RemoveDirectoryW(Wide(p));
					else { if ((f.Attr & 1) != 0) SetFileAttributesW(Wide(p), 0x80); DeleteFileW(Wide(p)); }
				}
				while (FindNextFileW(h, out f));
			}
			finally { FindClose(h); }
		RemoveDirectoryW(Wide(dir));
	}

	// ---- which folders are allowed ----
	static List<string> Shared()
	{
		List<string> no = new List<string>();
		foreach (Environment.SpecialFolder f in new Environment.SpecialFolder[] { Environment.SpecialFolder.UserProfile, Environment.SpecialFolder.MyDocuments,
			Environment.SpecialFolder.Desktop, Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolder.ApplicationData, Environment.SpecialFolder.CommonDocuments,
			Environment.SpecialFolder.CommonApplicationData, Environment.SpecialFolder.Windows, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 })
			no.Add(Special(f));
		no.Add(Known(SavedGames)); no.Add(Known(LocalLow));
		no.Add(Path.Combine(Special(Environment.SpecialFolder.MyDocuments), "My Games"));
		foreach (string n in no.ToArray()) if (n != "") try { no.Add(Final(n)); } catch (Refused) { }
		no.RemoveAll(delegate(string n) { return n == ""; });
		return no;
	}
	static void Guard(string folder, string root, List<string> installs, List<string> never)
	{
		if (Weak("guard")) return;
		if (folder.TrimEnd('\\').Length < 4) throw new Refused("wrongFolder", folder);
		foreach (string n in Shared()) if (Inside(n, folder)) throw new Refused("wrongFolder", folder);
		if (Inside(folder, Special(Environment.SpecialFolder.Windows))) throw new Refused("wrongFolder", folder);
		foreach (List<string> l in new List<string>[] { installs, never })
			foreach (string n in l) if (n != "" && Inside(n.TrimEnd('\\'), folder)) throw new Refused("wrongFolder", folder);
		if (Inside(root, folder) || Inside(folder, root)) throw new Refused("wrongFolder", folder);
		if (Regex.IsMatch(folder, "\\.gpe-(new|old)-")) throw new Refused("wrongFolder", folder);
	}

	/// The program that runs from one of these folders, "" = none.
	static string Running(object job)
	{
		if (Weak("running")) return "";
		if (Yes(job, "playing")) return "Steam";
		List<string> installs = Strs(job, "installs"), never = Strs(job, "never");
		never.Add(Path.GetDirectoryName(typeof(Keep).Assembly.Location)); // a folder that holds Steam or this helper says nothing about the game
		List<string> look = new List<string>();
		string windows = Special(Environment.SpecialFolder.Windows);
		foreach (string i in installs) if (i.Length > 3 && !never.Exists(delegate(string n) { return n != "" && Inside(n, i); }) && !Inside(windows, i) && !Inside(i, windows)) { look.Add(i.TrimEnd('\\')); try { look.Add(Final(i)); } catch (Refused) { } }
		if (look.Count == 0) return "";
		int[] ids = new int[8192];
		int used;
		if (!EnumProcesses(ids, ids.Length * 4, out used)) return "";
		for (int i = 0; i < used / 4; i++)
		{
			IntPtr h = OpenProcess(0x1000, false, ids[i]);
			if (h == IntPtr.Zero) continue;
			StringBuilder b = new StringBuilder(4096);
			uint n = 4000;
			bool ok = QueryFullProcessImageNameW(h, 0, b, ref n);
			CloseHandle(h);
			if (ok) foreach (string d in look) if (Inside(b.ToString(), d)) return Path.GetFileName(b.ToString());
		}
		return "";
	}

	// ---- accounts and stores inside one folder ----
	const string StoreName = "^(_?steam(_\\d+)?|epic|eos|epic ?games( ?store)?|egs|gog|gog[_ ]?galaxy|galaxy)$";
	const string AccountName = "^(7656119\\d{10}|[0-9a-f]{16}_[0-9a-f]{32}|[0-9a-f]{32}|\\d{17,20}|\\d{8,10})$";
	static List<string> Parts(IEnumerable<string> names)
	{
		SortedDictionary<string, bool> o = new SortedDictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
		foreach (string n in names)
		{
			string[] p = n.Split('/');
			string at = "";
			for (int i = 0; i < p.Length - 1 && i < 4; i++)
			{
				at += (i > 0 ? "/" : "") + p[i];
				if (Regex.IsMatch(p[i], StoreName, RegexOptions.IgnoreCase) || Regex.IsMatch(p[i], AccountName, RegexOptions.IgnoreCase)) { o[at] = true; break; }
			}
			// the account only inside a name (`Save-<id>`, `<id>.sav`): named, so that nobody is rolled back unasked
			if (at.Length > 0 && o.ContainsKey(at)) continue;
			foreach (Match m in Regex.Matches(n, "(?<![0-9a-z])(7656119\\d{10}|[0-9a-f]{32}|\\d{17,20})(?![0-9a-z])", RegexOptions.IgnoreCase)) o["*" + m.Value] = true;
		}
		return new List<string>(o.Keys);
	}
	static List<string> Names(List<Item> l) { List<string> o = new List<string>(); foreach (Item x in l) o.Add(x.Name); return o; }

	// ---- the copies ----
	class Copy { public string Id, Dir, Kind, Bad; public long N; public DateTime At; public bool Shrank, Kept, Playing; public List<Item> Files; public List<string> Dirs, Links; public long Bytes; }

	static bool GoodName(string s)
	{
		if (Weak("names")) return true;
		if (s == "" || s.StartsWith("/") || s.IndexOf(':') >= 0 || s.IndexOf('\\') >= 0) return false;
		foreach (string p in s.Split('/')) if (p == "" || p == "." || p == ".." || p.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return false;
		return true;
	}
	static Copy ReadCopy(string dir)
	{
		object o = Parse(ReadText(dir + "\\copy.json"));
		if (Num(o, "v") != 1) throw new Refused("copyDamaged", dir);
		Copy c = new Copy();
		c.Id = Path.GetFileName(dir); c.Dir = dir; c.Kind = Str(o, "kind"); c.N = Num(o, "n");
		c.At = DateTime.FromFileTimeUtc(Num(o, "at"));
		c.Shrank = Yes(o, "shrank"); c.Playing = Yes(o, "playing");
		c.Kept = c.Kind == "you" || There(dir + "\\keep");
		c.Files = new List<Item>();
		c.Dirs = Strs(o, "dirs"); c.Links = Strs(o, "links");
		foreach (object f in (object[])At(o, "files"))
		{
			Item x = new Item();
			x.Name = Str(f, "p"); x.Size = Num(f, "s"); x.At = Num(f, "t"); x.Attr = (uint)Num(f, "a") & 0x27; x.Hash = Str(f, "h");
			if (!GoodName(x.Name)) throw new Refused("copyDamaged", x.Name);
			c.Files.Add(x);
			c.Bytes += x.Size;
		}
		foreach (string d in c.Dirs) if (!GoodName(d)) throw new Refused("copyDamaged", d);
		return c;
	}
	/// All finished copies of one history, oldest first. One that cannot be read is listed as damaged, never dropped silently.
	static List<Copy> Copies(string history)
	{
		List<Copy> o = new List<Copy>();
		if (!IsDir(history)) return o;
		foreach (string d in Directory.GetDirectories(Wide(history)))
		{
			string dir = history + "\\" + Path.GetFileName(d);
			if (Path.GetFileName(d).StartsWith(".") || !There(dir + "\\copy.json")) continue;
			try
			{
				Copy c = ReadCopy(dir);
				foreach (Item x in c.Files) { FileInfo i = new FileInfo(Wide(Under(dir + "\\files", x.Name))); if (!i.Exists || i.Length != x.Size) { c.Bad = x.Name; break; } }
				o.Add(c);
			}
			catch (Exception) { Copy c = new Copy(); c.Id = Path.GetFileName(d); c.Dir = dir; c.Kind = ""; c.Bad = "copy.json"; c.Kept = true; c.Files = new List<Item>(); c.Dirs = new List<string>(); c.Links = new List<string>(); o.Add(c); }
		}
		o.Sort(delegate(Copy a, Copy b) { return a.N != b.N ? a.N.CompareTo(b.N) : string.CompareOrdinal(a.Id, b.Id); });
		return o;
	}
	/// Every file of a copy read back and compared. Throws when anything is off.
	static void Check(Copy c)
	{
		if (Weak("verify")) return;
		if (c.Bad != null) throw new Refused("copyDamaged", c.Bad);
		foreach (Item x in c.Files) if (HashOf(Under(c.Dir + "\\files", x.Name)) != x.Hash) throw new Refused("copyDamaged", x.Name);
	}

	/// The same folder gets the same history on another PC or under another user name.
	static string Token(string folder)
	{
		string best = "", name = "";
		string[] n = { "%SavedGames%", "%LocalLow%", "%LocalAppData%", "%AppData%", "%Documents%", "%UserProfile%" };
		string[] v = { Known(SavedGames), Known(LocalLow), Special(Environment.SpecialFolder.LocalApplicationData), Special(Environment.SpecialFolder.ApplicationData), Special(Environment.SpecialFolder.MyDocuments), Special(Environment.SpecialFolder.UserProfile) };
		for (int i = 0; i < n.Length; i++)
		{
			string f = v[i];
			if (f == "") continue;
			try { f = Final(f); } catch (Refused) { }
			if (f.Length > best.Length && Inside(folder, f)) { best = f; name = n[i]; }
		}
		return best == "" ? folder : name + folder.Substring(best.Length);
	}
	static string History(string root, string folder, string game)
	{
		string key;
		using (SHA256 h = SHA256.Create()) key = "[" + Hex(h.ComputeHash(Encoding.UTF8.GetBytes(Token(folder).ToLowerInvariant()))).Substring(0, 10) + "]";
		if (IsDir(root)) foreach (string d in Directory.GetDirectories(Wide(root))) if (d.EndsWith(key)) return root + "\\" + Path.GetFileName(d);
		string name = Regex.Replace(game, "[<>:\"/\\\\|?*\\x00-\\x1f]+", " "); name = Regex.Replace(name, "\\s+", " ").Trim(' ', '.');
		if (name.Length > 60) name = name.Substring(0, 60).Trim(' ', '.');
		return root + "\\" + (name == "" ? "Game" : name) + " " + key;
	}

	static bool Shrank(Copy was, Tree now)
	{
		if (was == null || was.Bytes == 0) return false;
		if (now.Bytes * 2 < was.Bytes || now.Files.Count * 2 < was.Files.Count) return true;
		Dictionary<string, long> s = new Dictionary<string, long>();
		foreach (Item x in now.Files) s[x.Name] = x.Size;
		long n;
		foreach (Item x in was.Files) if (x.Size > 0 && s.TryGetValue(x.Name, out n) && n == 0) return true;
		return false;
	}

	/// Makes a checked copy of `folder`. Equal to the newest one: that one counts (after reading it back). null = nothing there to copy.
	static Copy Make(string root, string folder, string game, string kind, bool playing, out bool stored) { return Make(root, folder, folder, game, kind, playing, out stored); }
	/// `source`: where the files are read, `folder`: the save folder they belong to (its history gets the copy).
	static Copy Make(string root, string source, string folder, string game, string kind, bool playing, out bool stored)
	{
		stored = false;
		string history = History(root, folder, game);
		if (IsDir(history)) foreach (string d in Directory.GetDirectories(Wide(history), ".partial-*")) Remove(history + "\\" + Path.GetFileName(d)); // left by a copy that was cut off
		for (int tries = 0; ; tries++)
		{
			Tree t = Look(source);
			if (t.Files.Count == 0) return null;
			List<Copy> have = Copies(history);
			Copy last = null;
			foreach (Copy c in have) if (c.Bad == null) last = c;
			// Xbox writes its list anew at every sync: the same save is not another copy. (Before a restore it has to be the very files.)
			if (last != null && kind != "before" && IsXbox(source) && SameXbox(source, last.Dir + "\\files")) try { Check(last); return last; } catch (Refused r) { if (r.Why != "copyDamaged") throw; }
			if (last != null && last.Files.Count == t.Files.Count)
				try
				{
					if (Differs(source, last.Files) == "" && SameDirs(last.Dirs, t.Dirs)) { Check(last); return last; }
				}
				catch (Refused r) { if (r.Why != "copyDamaged") throw; }

			if (!Weak("space") && Free(root) < (ulong)(t.Bytes + Spare + t.Files.Count * 4096L)) throw new Refused("full", root);
			MakeDir(history);
			string part = history + "\\.partial-" + DateTime.UtcNow.Ticks.ToString("x");
			try
			{
				MakeDir(part + "\\files");
				Step("copy-start");
				foreach (string d in t.Dirs) MakeDir(Under(part + "\\files", d));
				int n = 0;
				foreach (Item x in t.Files)
				{
					string to = Under(part + "\\files", x.Name);
					x.Hash = CopyFile(Under(source, x.Name), to, true, x);
					if (!Weak("verify") && HashOf(to) != x.Hash) throw new Refused("failed", x.Name);
					if (++n == 1) Step("copy-file");
				}
				Step("copy-files");
				bool quiet = SameLook(t, Look(source));
				if (quiet) foreach (Item x in t.Files) if (HashOf(Under(source, x.Name)) != x.Hash) { quiet = false; break; } // written in place: same size, sometimes the same date
				if (!quiet && !Weak("quiet"))
				{
					if (tries >= 3) throw new Refused("busy", folder);
					Remove(part);
					Thread.Sleep(700);
					continue;
				}
				long top = 0;
				foreach (Copy c in have) top = Math.Max(top, c.N);
				List<object> files = new List<object>();
				foreach (Item x in t.Files) files.Add(Map("p", x.Name, "s", x.Size, "t", x.At.ToString(CultureInfo.InvariantCulture), "a", x.Attr, "h", x.Hash));
				DateTime now = DateTime.Now;
				WriteText(part + "\\copy.json", Text(Map("v", 1, "n", top + 1, "at", now.ToFileTimeUtc().ToString(CultureInfo.InvariantCulture), "kind", kind, "game", game, "folder", folder, "token", Token(folder),
					"playing", playing, "shrank", Shrank(last, t), "dirs", t.Dirs, "links", t.Links, "files", files)));
				Step("copy-written");
				string id = now.ToString("yyyy-MM-dd HH.mm.ss", CultureInfo.InvariantCulture), name = id;
				for (int i = 2; There(history + "\\" + name); i++) name = id + " (" + i + ")";
				Rename(part, history + "\\" + name);
				Step("copy-done");
				stored = true;
				return ReadCopy(history + "\\" + name);
			}
			catch (Exception) { try { Remove(part); } catch (Refused) { } throw; }
		}
	}
	static bool SameDirs(List<string> a, List<string> b)
	{
		if (a.Count != b.Count) return false;
		for (int i = 0; i < a.Count; i++) if (a[i] != b[i]) return false;
		return true;
	}

	/// Which copies stay. The counter decides the order, never a date. Copies the user made stay until the user removes them.
	static List<Copy> Extra(List<Copy> all)
	{
		List<Copy> good = new List<Copy>(), go = new List<Copy>();
		foreach (Copy c in all) if (c.Bad == null) good.Add(c); // a damaged one is the user's to look at
		if (Weak("trim")) { for (int i = 0; i < good.Count - 10; i++) go.Add(good[i]); return go; }
		Dictionary<string, bool> stay = new Dictionary<string, bool>();
		List<long> weeks = new List<long>();
		int losses = 0;
		bool before = false, cloud = false;
		for (int i = good.Count - 1, k = 0; i >= 0; i--, k++)
		{
			Copy c = good[i];
			if (k < 10 || i == 0 || c.Kept) stay[c.Id] = true;
			if (!before && c.Kind == "before") { stay[c.Id] = true; before = true; }
			if (!cloud && c.Kind == "cloud") { stay[c.Id] = true; cloud = true; }
			long w = c.At.Ticks / TimeSpan.TicksPerDay / 7;
			if (weeks.Count < 8 && !weeks.Contains(w)) { weeks.Add(w); stay[c.Id] = true; }
			if (c.Shrank && i > 0 && losses++ < 5) stay[good[i - 1].Id] = stay[c.Id] = true; // (this one too: without it nobody knows any more that something was lost)
		}
		// over the limit: first what a newer copy holds as well, then the oldest automatic ones. Never the first, the two newest, a save that was
		// replaced in the last 30 days, or the last one before the save lost most of its files: that may be the only good one
		long used = 0;
		foreach (Copy c in good) if (stay.ContainsKey(c.Id) && !c.Kept) used += c.Bytes;
		string last = "", sky = "";
		foreach (Copy c in good) if (c.Kind == "before") last = c.Id; else if (c.Kind == "cloud") sky = c.Id;
		string whole = "", less = "";
		for (int i = 1; i < good.Count; i++) if (good[i].Shrank && !Weak("whole")) { whole = good[i - 1].Id; less = good[i].Id; }
		for (int pass = 0; pass < 2 && cap > 0 && used > cap; pass++)
		{
			Dictionary<string, bool> newer = new Dictionary<string, bool>();
			if (pass == 0) for (int i = good.Count - 1; i > 0; i--)
			{
				if (!stay.ContainsKey(good[i].Id)) continue;
				string d = Digest(good[i].Files);
				if (newer.ContainsKey(d)) newer["=" + good[i].Id] = true; else newer[d] = true;
			}
			for (int i = 1; used > cap && i < good.Count - (Weak("cap") ? 0 : 2); i++)
			{
				Copy c = good[i];
				if (!stay.ContainsKey(c.Id) || (!Weak("cap") && c.Kept)) continue;
				bool twice = c.Id != less && newer.ContainsKey("=" + c.Id), replaced = c.Kind == "before" && (DateTime.UtcNow - c.At).TotalDays < 30 && !Weak("replaced");
				if (pass == 0 ? !twice : !Weak("cap") && (c.Id == last || c.Id == sky || c.Id == whole || c.Id == less || replaced)) continue;
				stay.Remove(c.Id);
				used -= c.Bytes;
			}
		}
		foreach (Copy c in good) if (!stay.ContainsKey(c.Id)) go.Add(c);
		return go;
	}
	static int Trim(string history)
	{
		int n = 0;
		foreach (Copy c in Extra(Copies(history)))
		{
			// out of the list first, so half a copy is never offered; then only the files we put there
			string gone = history + "\\.partial-old-" + c.N;
			try
			{
				Rename(c.Dir, gone);
				foreach (Item x in c.Files) DeleteFileW(Wide(Under(gone + "\\files", x.Name)));
				DeleteFileW(Wide(gone + "\\copy.json"));
				Remove(gone);
				n++;
			}
			catch (Refused) { }
		}
		return n;
	}

	// ---- bringing one back ----
	static string notes = ""; // where the steps are written down, one file per restore: on this PC, not with the copies (their drive may be gone)

	static void Forget(string note) { if (There(note) && !DeleteFileW(Wide(note))) throw new Refused("noAccess", note); }

	/// The old folder may only go when a copy, read back just now, holds exactly what is in it.
	static bool Covered(string old, string part, Copy safety)
	{
		Tree t = Look(old);
		if (t.Links.Count > 0 || t.Left.Count > 0) return false;
		List<Item> want = new List<Item>();
		if (safety != null) { Check(safety); want = Only(safety.Files, part); }
		return Differs(old, want) == "";
	}
	static List<Item> Only(List<Item> all, string part)
	{
		if (part == "") return all;
		List<Item> o = new List<Item>();
		foreach (Item x in all)
			if (x.Name.StartsWith(part + "/", StringComparison.OrdinalIgnoreCase))
			{
				Item y = new Item();
				y.Name = x.Name.Substring(part.Length + 1); y.Size = x.Size; y.At = x.At; y.Attr = x.Attr; y.Hash = x.Hash;
				o.Add(y);
			}
		return o;
	}

	/// The names inside an account's folder with the other account's number in them (`<id>_0.sav`).
	static string Renamed(string name, string from, string to)
	{
		string a = from.Substring(from.LastIndexOf('/') + 1), b = to.Substring(to.LastIndexOf('/') + 1);
		if (a == b || !Regex.IsMatch(a, AccountName, RegexOptions.IgnoreCase) || !Regex.IsMatch(b, AccountName, RegexOptions.IgnoreCase)) return name;
		return Regex.Replace(name, "(?<![0-9a-zA-Z])" + Regex.Escape(a) + "(?![0-9a-zA-Z])", b, RegexOptions.IgnoreCase);
	}
	static List<string> Real(List<string> parts) { return parts.FindAll(delegate(string p) { return !p.StartsWith("*"); }); }

	/// The save of another folder or account of the same game takes this one's place. It is only read: a checked copy of it is made first,
	/// and that copy is brought in with the same steps as an earlier save.
	static Dictionary<string, object> Use(object job, string root, string folder, string game)
	{
		foreach (string n in Strs(job, "never")) if (Inside(folder, n + "\\userdata")) throw new Refused("steamCloud", folder);
		string source = Final(Str(job, "source")), from = Str(job, "from").Trim('/'), part = Str(job, "part").Trim('/');
		Guard(source, root, Strs(job, "installs"), Strs(job, "never"));
		foreach (string p in new string[] { from, part }) if (p != "" && !GoodName(p)) throw new Refused("wrongFolder", p);
		if (Same(source, folder)) { if (from == "" || part == "" || Inside(from.Replace('/', '\\'), part.Replace('/', '\\')) || Inside(part.Replace('/', '\\'), from.Replace('/', '\\'))) throw new Refused("noCopy", source); }
		else if (Inside(source, folder) || Inside(folder, source)) throw new Refused("wrongFolder", source); // one would be replaced together with the other
		if (!IsDir(source)) throw new Refused("noSave", source);
		if (Regex.IsMatch(source + "\\\n" + folder + "\\", "\\\\wgs\\\\", RegexOptions.IgnoreCase)) throw new Refused("unlike", source); // Xbox's list belongs to one account and one PC
		if ((from == "") != (part == "")) throw new Refused("unlike", source);
		string run = Running(job);
		if (run != "") throw new Refused("running", run);
		if (part == "" && !Weak("unlike"))
		{
			// accounts are told apart in only one of them, or they are not the same ones: which goes where is not for us to guess
			List<string> a = Parts(Names(Look(source).Files)), b = IsDir(folder) ? Parts(Names(Look(folder).Files)) : new List<string>();
			if (string.Join("|", a.ToArray()).ToLowerInvariant() != string.Join("|", b.ToArray()).ToLowerInvariant()) throw new Refused("unlike", source);
		}
		bool stored;
		Copy c = Make(root, source, game, "you", false, out stored);
		if (c == null) throw new Refused("noSave", source);
		return Put(job, root, folder, game, c, from, part);
	}

	static string Both(string file, out string sha1)
	{
		try
		{
			using (FileStream s = new FileStream(Wide(file), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16)) using (SHA256 a = SHA256.Create()) using (SHA1 b = SHA1.Create())
			{
				byte[] buf = new byte[1 << 17];
				for (int n; (n = s.Read(buf, 0, buf.Length)) > 0; ) { a.TransformBlock(buf, 0, n, null, 0); b.TransformBlock(buf, 0, n, null, 0); }
				a.TransformFinalBlock(buf, 0, 0); b.TransformFinalBlock(buf, 0, 0);
				sha1 = Hex(b.Hash);
				return Hex(a.Hash);
			}
		}
		catch (Exception) { throw new Refused("unreadable", file); }
	}
	/// One word for everything that is in a folder.
	static string Digest(List<Item> files)
	{
		if (files.Count == 0) return "none";
		List<string> l = new List<string>();
		foreach (Item x in files) l.Add(x.Name + "|" + x.Hash);
		l.Sort(string.CompareOrdinal);
		using (SHA256 h = SHA256.Create()) return Hex(h.ComputeHash(Encoding.UTF8.GetBytes(string.Join("\n", l.ToArray()))));
	}

	/// The save of a cloud, already downloaded to `source`, becomes a checked copy in this folder's history: the folder as it would look with it.
	/// `mine`: the files here that belong to the store (they give way); every other file in the folder is part of the copy as it is.
	/// The save folder is only read. `seen` in the answer: what was in it, for `restore` to compare.
	static Dictionary<string, object> Hold(object job, string root, string folder, string game)
	{
		string source = Path.GetFullPath(Str(job, "source")).TrimEnd('\\');
		if (source.IndexOf("\\.gpe-sync-", StringComparison.Ordinal) < 0) throw new Refused("wrongFolder", source);
		Dictionary<string, object> mine = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
		foreach (object f in (object[])At(job, "mine")) mine[Str(f, "p")] = f;
		Tree now = IsDir(folder) ? Look(folder) : new Tree();
		if (now.Links.Count > 0 && !Weak("links")) throw new Refused("links", now.Links[0]);
		if (now.Left.Count > 0) throw new Refused("leftover", now.Left[0]);
		List<Item> all = new List<Item>();
		Dictionary<string, string> origin = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
		foreach (Item x in now.Files)
		{
			string sha1;
			object m;
			x.Hash = Both(Under(folder, x.Name), out sha1);
			if (!mine.TryGetValue(x.Name, out m)) { all.Add(x); origin[x.Name] = Under(folder, x.Name); continue; }
			if (Str(m, "h") != sha1 && !Weak("seen")) throw new Refused("busy", x.Name);
			mine.Remove(x.Name);
		}
		if (mine.Count > 0 && !Weak("seen")) throw new Refused("busy", folder);
		string seen = Digest(now.Files);
		foreach (object f in (object[])At(job, "files"))
		{
			Item x = new Item();
			x.Name = Str(f, "p"); x.Size = Num(f, "s"); x.At = Num(f, "t"); x.Hash = Str(f, "h");
			if (!GoodName(x.Name) || origin.ContainsKey(x.Name)) throw new Refused("wrongFolder", x.Name);
			all.Add(x); origin[x.Name] = Under(source, x.Name);
		}
		if (all.Count == 0) throw new Refused("noSave", source);
		List<Copy> have = Copies(History(root, folder, game));
		for (int i = have.Count - 1; i >= 0; i--)
			if (have[i].Bad == null && Digest(have[i].Files) == Digest(all))
				try { Check(have[i]); return Map("ok", true, "id", have[i].Id, "stored", false, "seen", seen); } catch (Refused) { }
		long bytes = 0;
		foreach (Item x in all) bytes += x.Size;
		string merge = Path.GetDirectoryName(source) + "\\.gpe-merge-" + DateTime.UtcNow.Ticks.ToString("x");
		if (!Weak("space") && Free(merge) < (ulong)(bytes + Spare + all.Count * 4096L)) throw new Refused("full", merge);
		try
		{
			MakeDir(merge);
			foreach (string d in now.Dirs) MakeDir(Under(merge, d));
			foreach (Item x in all)
			{
				MakeDir(Path.GetDirectoryName(Under(merge, x.Name)));
				if (CopyFile(origin[x.Name], Under(merge, x.Name), false, x) != x.Hash) throw new Refused("busy", x.Name);
			}
			Step("merged");
			bool stored;
			Copy c = Make(root, merge, folder, game, "cloud", false, out stored);
			if (stored) Trim(Path.GetDirectoryName(c.Dir));
			return Map("ok", true, "id", c.Id, "stored", stored, "seen", seen);
		}
		finally { try { Remove(merge); } catch (Exception) { } }
	}

	// ---- Xbox: the `wgs` folder of a game ----
	// <account>/containers.index lists the saves ("slots") with what Xbox's cloud knows of each; <account>/<slot>/container.<n> names the files of
	// one. Old files over it would carry an old list, and the cloud would win. So an earlier save goes INTO the list as it is now, marked as
	// changed on this PC: Xbox uploads it, or asks when another PC saved in between. A list that does not read back the same is refused.
	const string XboxAccount = "^[0-9a-f]{16}_[0-9a-f]{32}$";
	const int Changed = 2, Gone = 3, New = 5;
	class Slot { public string Name, Second, Cloud; public byte N; public int State; public Guid Dir; public long At, Zero, Size; }
	class Slots { public int State; public string App, Id; public long At, Tail; public List<Slot> All = new List<Slot>(); }
	class Part { public byte[] Name; public Guid Cloud, Here; public string Word { get { return Encoding.Unicode.GetString(Name).TrimEnd('\0'); } } }

	static bool IsXbox(string folder) { return !Weak("xbox") && folder.EndsWith("\\SystemAppData\\wgs", StringComparison.OrdinalIgnoreCase); }
	static byte[] Bytes(string p)
	{
		try { using (FileStream s = new FileStream(Wide(p), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (MemoryStream m = new MemoryStream()) { s.CopyTo(m); return m.ToArray(); } }
		catch (Exception) { throw new Refused("unreadable", p); }
	}
	static void PutBytes(string p, byte[] b) { using (FileStream s = new FileStream(Wide(p), FileMode.Create, FileAccess.Write, FileShare.None)) { s.Write(b, 0, b.Length); s.Flush(true); } }
	static bool Equal(byte[] a, byte[] b) { if (a.Length != b.Length) return false; for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false; return true; }
	static string Word(BinaryReader r)
	{
		int n = r.ReadInt32();
		if (n < 0 || n > 4096) throw new InvalidDataException();
		byte[] b = r.ReadBytes(n * 2);
		if (b.Length != n * 2) throw new InvalidDataException();
		return Encoding.Unicode.GetString(b);
	}
	static void Word(BinaryWriter w, string s) { w.Write(s.Length); w.Write(Encoding.Unicode.GetBytes(s)); }
	static byte[] Write(Slots x)
	{
		MemoryStream m = new MemoryStream();
		BinaryWriter w = new BinaryWriter(m);
		w.Write(14); w.Write((long)x.All.Count); Word(w, x.App); w.Write(x.At); w.Write(x.State); Word(w, x.Id); w.Write(x.Tail);
		foreach (Slot s in x.All) { Word(w, s.Name); Word(w, s.Second); Word(w, s.Cloud); w.Write(s.N); w.Write(s.State); w.Write(s.Dir.ToByteArray()); w.Write(s.At); w.Write(s.Zero); w.Write(s.Size); }
		return m.ToArray();
	}
	static Slots ReadSlots(string file)
	{
		byte[] b = Bytes(file);
		try
		{
			BinaryReader r = new BinaryReader(new MemoryStream(b));
			Slots x = new Slots();
			if (r.ReadInt32() != 14) throw new InvalidDataException();
			long n = r.ReadInt64();
			if (n < 0 || n > MaxFiles) throw new InvalidDataException();
			x.App = Word(r); x.At = r.ReadInt64(); x.State = r.ReadInt32(); x.Id = Word(r); x.Tail = r.ReadInt64();
			for (long i = 0; i < n; i++)
			{
				Slot s = new Slot();
				s.Name = Word(r); s.Second = Word(r); s.Cloud = Word(r); s.N = r.ReadByte(); s.State = r.ReadInt32(); s.Dir = new Guid(r.ReadBytes(16)); s.At = r.ReadInt64(); s.Zero = r.ReadInt64(); s.Size = r.ReadInt64();
				if (s.State < 0 || s.State > 5 || x.All.Exists(delegate(Slot o) { return o.Name == s.Name; })) throw new InvalidDataException();
				x.All.Add(s);
			}
			if (!Equal(Write(x), b)) throw new InvalidDataException(); // something in it that we do not know
			return x;
		}
		catch (Refused) { throw; }
		catch (Exception) { throw new Refused("xboxForm", file); }
	}
	static byte[] Write(List<Part> l)
	{
		MemoryStream m = new MemoryStream();
		BinaryWriter w = new BinaryWriter(m);
		w.Write(4); w.Write(l.Count);
		foreach (Part p in l) { w.Write(p.Name); w.Write(p.Cloud.ToByteArray()); w.Write(p.Here.ToByteArray()); }
		return m.ToArray();
	}
	static List<Part> ReadParts(string file)
	{
		byte[] b = Bytes(file);
		if (b.Length < 8 || BitConverter.ToInt32(b, 0) != 4 || (long)BitConverter.ToInt32(b, 4) * 160 + 8 != b.Length) throw new Refused("xboxForm", file);
		List<Part> l = new List<Part>();
		BinaryReader r = new BinaryReader(new MemoryStream(b));
		r.ReadInt64();
		while (l.Count < BitConverter.ToInt32(b, 4)) { Part p = new Part(); p.Name = r.ReadBytes(128); p.Cloud = new Guid(r.ReadBytes(16)); p.Here = new Guid(r.ReadBytes(16)); l.Add(p); }
		return l;
	}
	static string DirOf(string account, Slot s) { return account + "\\" + s.Dir.ToString("N").ToUpperInvariant(); }
	static string FileOf(string dir, Guid g) { return dir + "\\" + g.ToString("N").ToUpperInvariant(); }
	/// What is in one slot: every file's name and content. What Xbox calls the files and what its cloud knows says nothing about the save.
	static string Holds(string account, Slot s)
	{
		string dir = DirOf(account, s);
		List<string> l = new List<string>();
		foreach (Part p in ReadParts(dir + "\\container." + s.N))
		{
			string h = HashOf(FileOf(dir, p.Here));
			if (h == "") throw new Refused("copyDamaged", s.Name);
			l.Add(p.Word + "|" + h);
		}
		l.Sort(string.CompareOrdinal);
		return string.Join("\n", l.ToArray());
	}
	static List<string> Accounts(string wgs)
	{
		List<string> l = new List<string>();
		if (IsDir(wgs)) foreach (string d in Directory.GetDirectories(Wide(wgs))) { string n = Path.GetFileName(d); if (Regex.IsMatch(n, XboxAccount, RegexOptions.IgnoreCase) && There(d + "\\containers.index")) l.Add(n); }
		return l;
	}
	/// account/slot -> what is in it
	static Dictionary<string, string> Saves(string wgs)
	{
		Dictionary<string, string> d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
		foreach (string a in Accounts(wgs)) foreach (Slot s in ReadSlots(wgs + "\\" + a + "\\containers.index").All) if (s.State != Gone) d[a + "/" + s.Name] = Holds(wgs + "\\" + a, s);
		return d;
	}
	static bool SameSaves(Dictionary<string, string> a, Dictionary<string, string> b)
	{
		if (a.Count == 0 || a.Count != b.Count) return false;
		string v;
		foreach (KeyValuePair<string, string> k in a) if (!b.TryGetValue(k.Key, out v) || v != k.Value) return false;
		return true;
	}
	static bool SameXbox(string folder, string copy) { try { return SameSaves(Saves(folder), Saves(copy)); } catch (Refused) { return false; } }

	/// The folder as it will be is made in a place of ours and read back there; then it goes in with the same steps as any earlier save.
	/// Slots and accounts that are not in the copy stay as they are.
	static Dictionary<string, object> PutXbox(Dictionary<string, object> job, string root, string folder, string game, Copy c, string part)
	{
		string run = Running(job);
		if (run != "") throw new Refused("running", run);
		if (!IsDir(folder)) throw new Refused("xboxFirst", folder);
		Tree t = Look(folder);
		if (t.Links.Count > 0) throw new Refused("links", t.Links[0]);
		if (t.Left.Count > 0) throw new Refused("leftover", t.Left[0]);
		MakeDir(notes);
		foreach (string d in Directory.GetDirectories(Wide(notes), ".gpe-merge-*")) Remove(notes + "\\" + Path.GetFileName(d)); // left by one that was cut off
		if (!Weak("space") && Free(notes) < (ulong)(t.Bytes + c.Bytes + Spare + (t.Files.Count + c.Files.Count) * 4096L)) throw new Refused("full", notes);
		string merge = notes + "\\.gpe-merge-" + DateTime.UtcNow.Ticks.ToString("x"), to = merge + "\\files", from = c.Dir + "\\files";
		try
		{
			MakeDir(to);
			foreach (string d in t.Dirs) MakeDir(Under(to, d));
			foreach (Item x in t.Files) x.Hash = CopyFile(Under(folder, x.Name), Under(to, x.Name), true, x);
			string seen = Digest(t.Files);
			Dictionary<string, string> was = Saves(to), want = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
			List<string> told = Strs(job, "parts"), here = Accounts(to);
			int known = 0, changed = 0;
			foreach (string a in Accounts(from))
			{
				if (part != "" && !string.Equals(part, a, StringComparison.OrdinalIgnoreCase)) continue;
				if (!here.Exists(delegate(string h) { return string.Equals(h, a, StringComparison.OrdinalIgnoreCase); })) continue;
				if (part == "" && !told.Exists(delegate(string p) { return string.Equals(p, a, StringComparison.OrdinalIgnoreCase); })) throw new Refused("parts", a);
				known++;
				Slots old = ReadSlots(from + "\\" + a + "\\containers.index"), now = ReadSlots(to + "\\" + a + "\\containers.index");
				bool touched = false;
				foreach (Slot s in old.All)
				{
					if (s.State == Gone) continue;
					string holds = Holds(from + "\\" + a, s), had;
					want[a + "/" + s.Name] = holds;
					if (was.TryGetValue(a + "/" + s.Name, out had) && had == holds) continue;
					Slot n = now.All.Find(delegate(Slot o) { return o.Name == s.Name; });
					Dictionary<string, Guid> cloud = new Dictionary<string, Guid>();
					if (n == null) { n = new Slot(); n.Name = s.Name; n.Second = s.Second; n.Cloud = ""; n.Dir = Guid.NewGuid(); now.All.Add(n); }
					else if (n.State != Gone)
					{
						string at = DirOf(to + "\\" + a, n);
						foreach (Part p in ReadParts(at + "\\container." + n.N)) { cloud[p.Word] = p.Cloud; DeleteFileW(Wide(FileOf(at, p.Here))); }
						DeleteFileW(Wide(at + "\\container." + n.N));
					}
					string dir = DirOf(to + "\\" + a, n), src = DirOf(from + "\\" + a, s);
					MakeDir(dir);
					List<Part> parts = ReadParts(src + "\\container." + s.N);
					n.Size = 0;
					foreach (Part p in parts)
					{
						byte[] b = Bytes(FileOf(src, p.Here));
						p.Here = Guid.NewGuid();
						if (!cloud.TryGetValue(p.Word, out p.Cloud)) p.Cloud = Guid.Empty;
						PutBytes(FileOf(dir, p.Here), b);
						n.Size += b.Length;
					}
					n.N = (byte)(n.N == 255 ? 1 : n.N + 1);
					n.State = n.Cloud == "" ? New : Changed;
					n.At = DateTime.UtcNow.ToFileTimeUtc();
					PutBytes(dir + "\\container." + n.N, Write(parts));
					touched = true; changed++;
				}
				if (!touched) continue;
				now.State = Changed; now.At = DateTime.UtcNow.ToFileTimeUtc();
				PutBytes(to + "\\" + a + "\\containers.index", Write(now));
			}
			if (known == 0) throw new Refused("xboxFirst", folder);
			if (want.Count == 0) throw new Refused("noCopy", part);
			if (changed == 0) return Map("ok", true, "same", true);
			// read back: the slots of the copy hold what the copy holds, every other one what it held
			foreach (KeyValuePair<string, string> k in was) if (!want.ContainsKey(k.Key)) want[k.Key] = k.Value;
			if (!SameSaves(want, Saves(to))) throw new Refused("failed", folder);
			Copy whole = new Copy();
			Tree made = Look(to);
			foreach (Item x in made.Files) x.Hash = HashOf(Under(to, x.Name));
			whole.Id = c.Id; whole.Dir = merge; whole.Files = made.Files; whole.Dirs = made.Dirs; whole.Links = made.Links;
			Dictionary<string, object> j = new Dictionary<string, object>(job);
			j["seen"] = seen;
			Step("merged");
			return Put(j, root, folder, game, whole, "", "");
		}
		finally { try { Remove(merge); } catch (Exception) { } }
	}

	static Dictionary<string, object> Restore(object job, string root, string folder, string game)
	{
		foreach (string n in Strs(job, "never")) if (Inside(folder, n + "\\userdata")) throw new Refused("steamCloud", folder); // Steam keeps a list of its own of these files
		string part = Str(job, "part").Trim('/'), id = Str(job, "id");
		if (part != "" && !GoodName(part)) throw new Refused("wrongFolder", part);
		if (id == "" || id.IndexOfAny(new char[] { '\\', '/', ':' }) >= 0 || id.StartsWith(".")) throw new Refused("noCopy", id);
		string history = History(root, folder, game);
		if (!There(history + "\\" + id + "\\copy.json")) throw new Refused("noCopy", id);
		Copy c;
		try { c = ReadCopy(history + "\\" + id); } catch (Refused) { throw; } catch (Exception) { throw new Refused("copyDamaged", "copy.json"); }
		Check(c);
		if (IsXbox(folder)) return PutXbox((Dictionary<string, object>)job, root, folder, game, c, part);
		if (!Weak("xbox") && (Regex.IsMatch(folder, "\\\\wgs\\\\", RegexOptions.IgnoreCase) || c.Files.Exists(delegate(Item x) { return Regex.IsMatch(x.Name, "(^|/)containers\\.index$", RegexOptions.IgnoreCase); }))) throw new Refused("xboxFolder", folder);
		return Put(job, root, folder, game, c, part, part);
	}

	/// The files of a copy take the place of what is in the folder; `from`: which part of the copy, `part`: which part of the folder.
	static Dictionary<string, object> Put(object job, string root, string folder, string game, Copy c, string from, string part)
	{
		string history = History(root, folder, game), id = c.Id;
		List<Item> files = new List<Item>();
		Dictionary<string, string> origin = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); // the name here -> the name in the copy
		foreach (Item f in Only(c.Files, from))
		{
			Item x = new Item();
			x.Name = Renamed(f.Name, from, part); x.Size = f.Size; x.At = f.At; x.Attr = f.Attr; x.Hash = f.Hash;
			if (origin.ContainsKey(x.Name)) throw new Refused("unlike", f.Name);
			origin[x.Name] = from == "" ? f.Name : from + "/" + f.Name;
			files.Add(x);
		}
		if (files.Count == 0) throw new Refused("noCopy", from);
		string target = part == "" ? folder : Under(folder, part);
		if (part != "" && !Same(Final(target), target)) throw new Refused("links", part);
		long bytes = 0;
		foreach (Item x in files) bytes += x.Size;

		string run = Running(job);
		if (run != "") throw new Refused("running", run);
		bool was = IsDir(target);
		if (was)
		{
			Tree t = Look(target);
			if (t.Links.Count > 0 && !Weak("links")) throw new Refused("links", t.Links[0]); // they would be left behind
			if (t.Left.Count > 0) throw new Refused("leftover", t.Left[0]); // the only one of its kind: it must not go with the old folder
			if (Differs(target, files) == "") return Map("ok", true, "same", true);
			// what the user was told is rolled back is what is rolled back: nobody else's save slipped in since
			if (part == "" && Str(job, "seen") == "" && !Weak("parts"))
			{
				List<string> told = Strs(job, "parts");
				foreach (string p in Parts(Names(t.Files))) if (!told.Contains(p)) throw new Refused("parts", p);
			}
		}
		if (!Weak("space") && Free(folder) < (ulong)(bytes + Spare + files.Count * 4096L)) throw new Refused("full", folder);

		bool stored = false;
		Copy safety = IsDir(folder) ? Make(root, folder, game, "before", false, out stored) : null;
		if (Weak("safety")) safety = null;
		// from a cloud: only over the very save that was compared with it
		if (Str(job, "seen") != "" && Str(job, "seen") != (safety == null ? "none" : Digest(safety.Files)) && !Weak("seen")) throw new Refused("busy", folder);
		Step("safety");

		string up = Path.GetDirectoryName(target), mark = DateTime.UtcNow.Ticks.ToString("x");
		string fresh = target + ".gpe-new-" + mark, old = target + ".gpe-old-" + mark;
		List<string> made = new List<string>();
		for (string p = up; p != null && !IsDir(p); p = Path.GetDirectoryName(p)) made.Add(p);
		MakeDir(up);
		string note = notes + "\\restore-" + mark + ".json";
		MakeDir(notes);
		WriteText(note, Text(Map("v", 1, "root", root, "history", Path.GetFileName(history), "folder", folder, "game", game, "part", part, "target", target, "fresh", fresh, "old", old, "was", was, "id", id, "safety", safety == null ? "" : safety.Id)));
		Step("noted");
		try
		{
			MakeDir(fresh);
			foreach (string d in c.Dirs) if (from == "" || d.StartsWith(from + "/", StringComparison.OrdinalIgnoreCase)) MakeDir(Under(fresh, from == "" ? d : Renamed(d.Substring(from.Length + 1), from, part)));
			int n = 0;
			foreach (Item x in files)
			{
				string to = Under(fresh, x.Name);
				MakeDir(Path.GetDirectoryName(to));
				if (CopyFile(Under(c.Dir + "\\files", origin[x.Name]), to, false, x) != x.Hash && !Weak("verify")) throw new Refused("copyDamaged", x.Name);
				if (++n == 1) Step("fresh-file");
			}
			if (!Weak("verify")) { string d = Differs(fresh, files); if (d != "") throw new Refused("failed", d); }
			Step("fresh");
			run = Running(job);
			if (run != "") throw new Refused("running", run);
			if (was && Weak("inplace")) // how others do it: file by file over the save
			{
				foreach (Item x in files) try { File.Copy(Wide(Under(fresh, x.Name)), Wide(Under(target, x.Name)), true); } catch (Exception) { }
				Remove(fresh); Forget(note);
				return Map("ok", true);
			}
			if (was) Rename(target, old);
			else if (There(target)) throw new Refused("busy", target);
		}
		catch (Exception) { Remove(fresh); foreach (string p in made) RemoveDirectoryW(Wide(p)); Forget(note); throw; }
		Step("between");
		try { Rename(fresh, target); }
		catch (Exception) { if (was) Rename(old, target); Remove(fresh); Forget(note); throw; }
		Step("swapped");

		bool covered = true;
		if (was) try { covered = Covered(old, part, safety) || Weak("late"); } catch (Refused) { covered = false; }
		if (!covered)
		{
			// something wrote in the moment between the copy and the swap: the newest state wins, nothing was brought back
			Rename(target, fresh);
			Rename(old, target);
			Remove(fresh);
			Forget(note);
			throw new Refused("busy", target);
		}
		if (was) Remove(old);
		Step("cleaned");
		Forget(note);
		return Map("ok", true, "id", id, "safety", safety == null ? "" : safety.Id, "files", files.Count);
	}

	/// Finishes or undoes a restore that was cut off. Always ends with one whole save in place; what it does not understand it leaves alone.
	static Dictionary<string, object> Heal(string folder)
	{
		Dictionary<string, object> last = Map("ok", true, "state", "none");
		if (!IsDir(notes) || Weak("heal")) return last;
		foreach (string n in Directory.GetFiles(Wide(notes), "restore-*.json"))
		{
			if (!n.EndsWith(".json")) continue;
			string note = notes + "\\" + Path.GetFileName(n);
			string of = "";
			try
			{
				try { of = Str(Parse(ReadText(note)), "folder"); } catch (Exception) { throw new Refused("unclear", note); }
				Dictionary<string, object> h = HealOne(note);
				if (Str(h, "state") != "none") last = h;
			}
			catch (Refused e)
			{
				// not understood: nothing is touched and it is not tried again; `list` still shows the folders that were left
				if (e.Why == "unclear") MoveFileExW(Wide(note), Wide(note + ".unclear"), 9);
				if (folder == "") last = Map("ok", false, "why", e.Why, "what", e.What);
				else if (e.Why != "unclear" && Same(of, folder)) throw;
			}
			catch (Exception) { if (Same(of, folder)) throw; } // the drive with the copies is away: next time
		}
		return last;
	}
	static Dictionary<string, object> HealOne(string note)
	{
		object o = Parse(ReadText(note));
		string target = Str(o, "target"), fresh = Str(o, "fresh"), old = Str(o, "old"), root = Str(o, "root"), part = Str(o, "part");
		if (Num(o, "v") != 1 || !fresh.StartsWith(target + ".gpe-new-") || !old.StartsWith(target + ".gpe-old-")) throw new Refused("unclear", note);
		bool t = IsDir(target), n = IsDir(fresh), was = IsDir(old);
		if (!was)
		{
			Remove(fresh); // not swapped yet, or already finished
			Forget(note);
			return Map("ok", true, "state", t ? "kept" : "none", "folder", target);
		}
		if (!t)
		{
			Rename(old, target);
			Remove(fresh);
			Forget(note);
			return Map("ok", true, "state", "undone", "folder", target);
		}
		if (n)
		{
			// a game started in between and made a new, empty save: kept as a copy, then the real one goes back
			bool stored;
			string aside = target + ".gpe-old-found-" + DateTime.UtcNow.Ticks.ToString("x");
			Copy c = Make(root, Str(o, "folder"), Str(o, "game"), "found", false, out stored);
			Rename(target, aside);
			Rename(old, target);
			if (Covered(aside, part, c)) Remove(aside);
			Remove(fresh);
			Forget(note);
			return Map("ok", true, "state", "undone", "folder", target);
		}
		if (!IsDir(root)) throw new Refused("noDrive", root); // tried again when the copies are there
		bool covered = false;
		try { covered = Covered(old, part, Str(o, "safety") == "" ? null : ReadCopy(root + "\\" + Str(o, "history") + "\\" + Str(o, "safety"))); } catch (Exception) { }
		if (!covered) throw new Refused("unclear", old);
		Remove(old);
		Forget(note);
		return Map("ok", true, "state", "finished", "folder", target);
	}

	/// The saves in a folder, each with its own date: one per account or store, or the folder as a whole. `ext`: the kinds of files.
	static List<object> Units(Tree t)
	{
		List<object> l = new List<object>();
		List<string> parts = Real(Parts(Names(t.Files)));
		if (parts.Count == 0) parts.Add("");
		foreach (string p in parts)
		{
			long at = 0, bytes = 0;
			List<Item> files = Only(t.Files, p);
			SortedDictionary<string, bool> ext = new SortedDictionary<string, bool>();
			foreach (Item x in files) { at = Math.Max(at, x.At); bytes += x.Size; ext[Path.GetExtension(x.Name).ToLowerInvariant()] = true; }
			if (files.Count > 0) l.Add(Map("part", p, "files", files.Count, "bytes", bytes, "at", at == 0 ? 0 : Unix(DateTime.FromFileTimeUtc(at)), "ext", new List<string>(ext.Keys)));
		}
		return l;
	}

	static Dictionary<string, object> List(string root, string folder, string game, object job)
	{
		string history = History(root, folder, game);
		Dictionary<string, object> r = Map("ok", true, "folder", folder, "history", history, "running", Running(job));
		Tree t = null;
		if (IsDir(folder))
			try { t = Look(folder); }
			catch (Refused e) { r["why"] = e.Why; r["what"] = e.What; }
		r["exists"] = IsDir(folder);
		if (t != null) { r["files"] = t.Files.Count; r["bytes"] = t.Bytes; r["links"] = t.Links; r["parts"] = Parts(Names(t.Files)); long at = 0; foreach (Item x in t.Files) at = Math.Max(at, x.At); r["at"] = at == 0 ? 0 : Unix(DateTime.FromFileTimeUtc(at)); r["units"] = Units(t); }
		List<object> l = new List<object>();
		List<Copy> all = Copies(history);
		bool found = false;
		Dictionary<string, string> sky = null;
		if (t != null && IsXbox(folder)) try { sky = Saves(folder); r["xbox"] = true; } catch (Refused) { }
		long total = 0;
		for (int i = all.Count - 1; i >= 0; i--)
		{
			Copy c = all[i];
			bool now = false;
			int more = 0; // files only the copy has; `gone`: only the save has
			if (!found && t != null && c.Bad == null && c.Files.Count == t.Files.Count && c.Bytes == t.Bytes) try { now = found = Differs(folder, c.Files) == ""; } catch (Refused) { }
			total += c.Bytes;
			int changed = 0, gone = 0;
			if (t != null && !now)
			{
				Dictionary<string, Item> had = new Dictionary<string, Item>(StringComparer.OrdinalIgnoreCase);
				foreach (Item x in c.Files) had[x.Name] = x;
				Item y;
				foreach (Item x in t.Files) if (!had.TryGetValue(x.Name, out y)) gone++; else { had.Remove(x.Name); if (y.Size != x.Size || y.At != x.At) changed++; }
				more = had.Count;
			}
			if (sky != null && c.Bad == null) // Xbox: by save, its files get new names every time
				try
				{
					Dictionary<string, string> its = Saves(c.Dir + "\\files");
					if (!now && !found && SameSaves(sky, its)) now = found = true;
					string v;
					changed = gone = more = 0;
					foreach (KeyValuePair<string, string> k in sky) if (!its.TryGetValue(k.Key, out v)) gone++; else if (v != k.Value) changed++;
					foreach (string k in its.Keys) if (!sky.ContainsKey(k)) more++;
				}
				catch (Refused) { }
			l.Add(Map("changed", changed, "gone", gone, "more", more, "id", c.Id, "at", c.Bad == "copy.json" ? 0 : Unix(c.At), "kind", c.Kind, "files", c.Files.Count, "bytes", c.Bytes, "bad", c.Bad, "first", i == 0, "kept", c.Kept, "playing", c.Playing, "shrank", c.Shrank, "links", c.Links.Count, "now", now, "parts", Parts(Names(c.Files))));
		}
		// left by a restore that could not be finished or undone: shown, never removed by us
		List<string> left = new List<string>();
		string up = Path.GetDirectoryName(folder);
		if (up != null && IsDir(up)) foreach (string d in Directory.GetDirectories(Wide(up), Path.GetFileName(folder) + ".gpe-old-*")) left.Add(up + "\\" + Path.GetFileName(d));
		if (t != null) foreach (string d in t.Left) if (d.IndexOf(".gpe-old-") > 0) left.Add(Under(folder, d));
		r["left"] = left;
		r["copies"] = l;
		r["total"] = total;
		return r;
	}
	/// The histories in a folder of copies: ours only, by the key at the end of the name.
	static List<string> Histories(string root)
	{
		List<string> o = new List<string>();
		if (IsDir(root)) foreach (string d in Directory.GetDirectories(Wide(root))) if (Regex.IsMatch(d, " \\[[0-9a-f]{10}\\]$")) o.Add(root + "\\" + Path.GetFileName(d));
		return o;
	}
	static Dictionary<string, object> Usage(string root)
	{
		long copies = 0, bytes = 0, at = 0;
		string game = "";
		List<object> all = new List<object>(), each = new List<object>();
		Dictionary<string, long> games = new Dictionary<string, long>(); // a game can have more than one save folder
		foreach (string h in Histories(root))
		{
			long mine = 0, last = 0; int n = 0, hurt = 0;
			string name = Path.GetFileName(h); name = name.Substring(0, name.Length - 13);
			foreach (Copy c in Copies(h)) { copies++; n++; mine += c.Bytes; if (c.Bad != null) { hurt++; continue; } last = Math.Max(last, Unix(c.At)); if (Unix(c.At) > at) { at = Unix(c.At); game = name; } }
			if (n > 0) each.Add(Map("game", name, "dir", h, "copies", n, "damaged", hurt, "bytes", mine, "at", last));
			long had;
			if (mine > 0) games[name] = mine + (games.TryGetValue(name, out had) ? had : 0);
			bytes += mine;
		}
		foreach (KeyValuePair<string, long> g in games) all.Add(Map("game", g.Key, "bytes", g.Value));
		all.Sort(delegate(object a, object b) { return Num(b, "bytes").CompareTo(Num(a, "bytes")); });
		return Map("ok", true, "root", root, "there", IsDir(root), "drive", IsDir(Path.GetPathRoot(root)), "games", games.Count, "copies", copies, "bytes", bytes, "at", at, "game", game, "top", all.GetRange(0, Math.Min(3, all.Count)), "each", each);
	}
	/// Another folder for the copies: every good one is copied over and read back. The old folder stays as it is, nothing is removed.
	static Dictionary<string, object> Relocate(string from, string root)
	{
		if (Same(from, root)) return Map("ok", true, "moved", 0, "skipped", 0);
		if (!IsDir(Path.GetPathRoot(root))) throw new Refused("noDrive", root);
		List<Copy> go = new List<Copy>();
		List<string> into = new List<string>();
		long need = Spare;
		int skipped = 0;
		foreach (string h in Histories(from))
		{
			string name = Path.GetFileName(h), to = root + "\\" + name;
			foreach (string x in Histories(root)) if (x.EndsWith(name.Substring(name.Length - 12))) to = x;
			foreach (Copy c in Copies(h))
			{
				if (c.Bad != null) { skipped++; continue; }
				if (There(to + "\\" + c.Id + "\\copy.json")) continue; // copied over before
				go.Add(c); into.Add(to); need += c.Bytes + c.Files.Count * 4096L;
			}
		}
		MakeDir(root);
		if (!Weak("space") && Free(root) < (ulong)need) throw new Refused("full", root);
		int moved = 0;
		for (int i = 0; i < go.Count; i++)
		{
			Copy c = go[i];
			string part = into[i] + "\\.partial-" + DateTime.UtcNow.Ticks.ToString("x");
			MakeDir(part + "\\files");
			try
			{
				foreach (string d in c.Dirs) MakeDir(Under(part + "\\files", d));
				string bad = "";
				foreach (Item x in c.Files)
				{
					string to = Under(part + "\\files", x.Name);
					if (CopyFile(Under(c.Dir + "\\files", x.Name), to, true, x) != x.Hash) { bad = x.Name; break; } // damaged where it was
					if (!Weak("verify") && HashOf(to) != x.Hash) throw new Refused("failed", x.Name);
				}
				if (bad != "" && !Weak("verify")) { Remove(part); skipped++; continue; }
				if (There(c.Dir + "\\keep")) WriteText(part + "\\keep", "");
				WriteText(part + "\\copy.json", ReadText(c.Dir + "\\copy.json"));
				Step("relocate-copy");
				Rename(part, into[i] + "\\" + c.Id);
				moved++;
			}
			catch (Exception) { try { Remove(part); } catch (Exception) { } throw; }
		}
		return Map("ok", true, "moved", moved, "skipped", skipped);
	}
	/// After a move: the old copies go, each one only when its twin in the new folder was read back and is the same, byte for byte. Anything
	/// else (a damaged copy, a copy that is not there, files of the user) stays where it is.
	static Dictionary<string, object> Retire(string from, string root)
	{
		if (Same(from, root) || !IsDir(root)) return Map("ok", true, "gone", 0, "left", 0);
		int gone = 0, left = 0;
		foreach (string h in Histories(from))
		{
			string name = Path.GetFileName(h), to = "";
			foreach (string x in Histories(root)) if (x.EndsWith(name.Substring(name.Length - 12))) to = x;
			foreach (Copy c in Copies(h))
			{
				string twin = to + "\\" + c.Id;
				bool same = false;
				try
				{
					if (to != "" && c.Bad == null && !Same(twin, c.Dir) && ReadText(twin + "\\copy.json") == ReadText(c.Dir + "\\copy.json") && There(twin + "\\keep") == There(c.Dir + "\\keep"))
					{
						Copy n = ReadCopy(twin);
						Check(n);
						same = true;
						// something in the old folder that is not part of the copy: not ours to remove
						foreach (string e in Directory.GetFileSystemEntries(Wide(c.Dir))) { string k = Path.GetFileName(e); if (k != "files" && k != "copy.json" && k != "keep") same = false; }
						Tree t = Look(c.Dir + "\\files");
						if (t.Files.Count != c.Files.Count) same = false;
					}
				}
				catch (Exception) { same = Weak("twin"); }
				if (!same && !Weak("twin")) { left++; continue; }
				string going = h + "\\.partial-" + DateTime.UtcNow.Ticks.ToString("x"); // out of the list in one step, so half a copy is never listed
				Rename(c.Dir, going);
				Step("retire-copy");
				Remove(going);
				gone++;
			}
			RemoveDirectoryW(Wide(h)); // these two only when empty
		}
		RemoveDirectoryW(Wide(from + "\\Replaced files")); // (care.lua keeps replaced game files there or beside it; all of these only when empty)
		RemoveDirectoryW(Wide(from));
		string above = Path.GetDirectoryName(from);
		if (above != null && Path.GetFileName(above) == "Steam Nativefier") { RemoveDirectoryW(Wide(above + "\\Replaced files")); RemoveDirectoryW(Wide(above)); }
		return Map("ok", true, "gone", gone, "left", left);
	}
	static long Unix(DateTime d) { return (long)(d - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds; }

	static Dictionary<string, object> Do(object job)
	{
		string op = Str(job, "op"), root = Str(job, "root"), game = Str(job, "game");
		if (root == "") root = Known(SavedGames) + "\\Steam Nativefier\\Earlier saves"; // not in the plugin's folder: they stay when the plugin goes
		root = Path.GetFullPath(root).TrimEnd('\\');
		notes = Str(job, "notes");
		cap = Num(job, "cap");
		if (There(root + "\\.test")) { weak = Strs(job, "weak"); stop = Str(job, "stop"); hold = Str(job, "hold"); }
		using (Mutex m = new Mutex(false, "Local\\SteamNativefier.Saves" + (There(root + "\\.test") ? root.ToLowerInvariant().GetHashCode().ToString() : "")))
		{
			bool mine;
			try { mine = m.WaitOne(op == "list" ? 60000 : 20000); } catch (AbandonedMutexException) { mine = true; }
			if (!mine) throw new Refused("otherJob", "");
			try
			{
				if (op == "usage") return Usage(root);
				if (op == "retire") return Retire(Path.GetFullPath(Str(job, "from") == "" ? Known(SavedGames) + "\\Steam Nativefier\\Earlier saves" : Str(job, "from")).TrimEnd('\\'), root);
				if (op == "relocate")
				{
					string from = Str(job, "from") == "" ? Known(SavedGames) + "\\Steam Nativefier\\Earlier saves" : Str(job, "from");
					return Relocate(Path.GetFullPath(from).TrimEnd('\\'), root);
				}
				Dictionary<string, object> healed = Heal(op == "heal" ? "" : Final(Str(job, "folder")));
				if (op == "heal") return healed;
				root = Final(root);
				string folder = Final(Str(job, "folder"));
				Guard(folder, root, Strs(job, "installs"), Strs(job, "never"));
				Dictionary<string, object> r;
				if (op == "list") r = List(root, folder, game, job);
				else if (op == "copy")
				{
					if (!IsDir(folder)) throw new Refused("noSave", folder);
					string run = Running(job);
					bool stored;
					string kind = Str(job, "kind") == "" ? "you" : Str(job, "kind");
					if ((kind == "auto" || kind == "sync") && run != "") throw new Refused("running", run); // a copy nobody asked for waits until the game is really gone
					if (kind == "auto")
					{
						long size = Look(folder).Bytes, reserve = Num(job, "reserve");
						if (cap > 0 && size > cap) throw new Refused("overLimit", folder);
						if (reserve > 0 && Free(root) < (ulong)(size + reserve)) throw new Refused("full", root); // unattended: never the last space of a drive
					}
					Copy c = Make(root, folder, game, kind, run != "", out stored);
					if (c == null) throw new Refused("noSave", folder);
					if (!stored && kind == "you" && !c.Kept) WriteText(c.Dir + "\\keep", "");
					r = Map("ok", true, "id", c.Id, "dir", c.Dir + "\\files", "stored", stored, "files", c.Files.Count, "bytes", c.Bytes, "links", c.Links.Count, "removed", stored ? Trim(Path.GetDirectoryName(c.Dir)) : 0);
				}
				else if (op == "restore") r = Restore(job, root, folder, game);
				else if (op == "hold") r = Hold(job, root, folder, game);
				else if (op == "use") { Heal(Final(Str(job, "source"))); r = Use(job, root, folder, game); }
				else throw new Refused("failed", op);
				if (Str(healed, "state") != "none") r["healed"] = healed["state"];
				return r;
			}
			finally { m.ReleaseMutex(); }
		}
	}

	// ---- Run diagnostics: a made-up save in a folder of our own, copied, changed, brought back, cut off, damaged ----
	static Dictionary<string, object> Try(Dictionary<string, object> job)
	{
		try { return Do(job); } catch (Refused e) { return Map("ok", false, "why", e.Why); } catch (Exception e) { return Map("ok", false, "why", e.GetType().Name); }
	}
	static void Probe(string home, bool loose, string answer)
	{
		List<string> bad = new List<string>();
		string d = home + "\\.gpe-probe-" + DateTime.UtcNow.Ticks.ToString("x"), save = d + "\\Game\\Saves", root = d + "\\copies";
		try
		{
			MakeDir(save + "\\slot 1"); MakeDir(root);
			File.WriteAllText(root + "\\.test", "");
			string[] off = loose ? new string[] { "verify", "guard", "heal", "names", "late", "parts", "cap", "unlike", "twin", "seen", "xbox", "whole", "replaced" } : new string[0];
			object[] offs = Array.ConvertAll<string, object>(off, delegate(string s) { return s; });
			Func<string, Dictionary<string, object>> job = delegate(string op) { return Map("op", op, "root", root, "folder", save, "game", "Probe", "notes", d + "\\notes", "weak", offs); };
			Action<string, Action> group = delegate(string what, Action a) { try { a(); } catch (Exception e) { bad.Add(what + ": " + e.GetType().Name + " " + e.Message); } };
			string id = "";
			Func<string, string> stored = delegate(string rel) { return History(Final(root), Final(save), "Probe") + "\\" + id + "\\files\\" + rel; };
			Func<Dictionary<string, object>> bring = delegate() { Dictionary<string, object> j = job("restore"); j["id"] = id; return j; };
			group("copy and bring back", delegate()
			{
				File.WriteAllText(save + "\\slot 1\\a.sav", "one"); File.WriteAllText(save + "\\b.sav", "same");
				Dictionary<string, object> first = Try(job("copy"));
				id = Str(first, "id");
				if (!Yes(first, "stored")) bad.Add("no copy was made: " + Str(first, "why"));
				if (Yes(Try(job("copy")), "stored")) bad.Add("the same save was stored twice");
				File.WriteAllText(save + "\\slot 1\\a.sav", "two");
				Dictionary<string, object> back = Try(bring());
				if (!Yes(back, "ok") || File.ReadAllText(save + "\\slot 1\\a.sav") != "one") bad.Add("a save was not brought back: " + Str(back, "why"));
				string before = History(Final(root), Final(save), "Probe") + "\\" + Str(back, "safety") + "\\files\\slot 1\\a.sav";
				if (!File.Exists(before) || File.ReadAllText(before) != "two") bad.Add("the save that was replaced was not kept");
			});
			group("another folder's save", delegate()
			{
				string other = d + "\\Game\\eos\\Saves", mine = other + "\\76561198000000002";
				MakeDir(other); File.WriteAllText(other + "\\b.sav", "new game");
				Dictionary<string, object> j = job("use"); j["folder"] = other; j["source"] = save;
				Dictionary<string, object> r = Try(j);
				if (!Yes(r, "ok") || !File.Exists(other + "\\slot 1\\a.sav") || File.ReadAllText(other + "\\b.sav") != "same") bad.Add("another folder's save was not taken: " + Str(r, "why"));
				if (File.ReadAllText(save + "\\b.sav") != "same" || !File.Exists(save + "\\slot 1\\a.sav")) bad.Add("the save that was only to be read changed");
				string before = History(Final(root), Final(other), "Probe") + "\\" + Str(r, "safety") + "\\files\\b.sav";
				if (!File.Exists(before) || File.ReadAllText(before) != "new game") bad.Add("the save another one replaced was not kept");
				MakeDir(mine); File.WriteAllText(mine + "\\s.sav", "x");
				if (Str(Try(j), "why") != "unlike") bad.Add("a save without accounts went over one with accounts");
			});
			group("another account", delegate()
			{
				MakeDir(save + "\\76561198000000001"); File.WriteAllText(save + "\\76561198000000001\\s.sav", "theirs");
				if (Str(Try(bring()), "why") != "parts" || !File.Exists(save + "\\76561198000000001\\s.sav")) bad.Add("another account's save was replaced unasked");
				RemoveAll(save + "\\76561198000000001");
				MakeDir(save + "\\slot 1"); File.WriteAllText(save + "\\b.sav", "same");
			});
			group("a save from a cloud", delegate()
			{
				string sky = d + "\\.gpe-sync-1\\files", h1, h2;
				MakeDir(sky); File.WriteAllText(sky + "\\c.sav", "cloud");
				string h = Both(save + "\\b.sav", out h1), c = Both(sky + "\\c.sav", out h2);
				Dictionary<string, object> j = job("hold");
				j["source"] = sky;
				j["mine"] = new object[] { Map("p", "b.sav", "h", h1) };
				j["files"] = new object[] { Map("p", "c.sav", "s", 5, "t", DateTime.UtcNow.ToFileTimeUtc().ToString(CultureInfo.InvariantCulture), "h", c) };
				Dictionary<string, object> r = Try(j), back = job("restore");
				if (!Yes(r, "ok")) bad.Add("a cloud's save was not kept: " + Str(r, "why"));
				back["id"] = Str(r, "id"); back["seen"] = Str(r, "seen");
				File.WriteAllText(save + "\\b.sav", "went on playing");
				if (Str(Try(back), "why") != "busy" || !File.Exists(save + "\\b.sav")) bad.Add("a cloud's save went over one that was never compared with it");
				MakeDir(save); File.WriteAllText(save + "\\b.sav", "same");
			});
			group("a damaged copy", delegate()
			{
				File.WriteAllText(stored("b.sav"), "sane"); // one letter, same size
				File.WriteAllText(save + "\\b.sav", "mine");
				if (Str(Try(bring()), "why") != "copyDamaged" || File.ReadAllText(save + "\\b.sav") != "mine") bad.Add("a damaged copy was brought back");
			});
			group("folders", delegate()
			{
				foreach (string f in new string[] { "C:\\", Special(Environment.SpecialFolder.MyDocuments), Special(Environment.SpecialFolder.UserProfile), Known(SavedGames), Known(LocalLow), root, d })
				{
					bool refused = false;
					try { weak = new List<string>(off); Guard(f, root, new List<string>(), new List<string>()); } catch (Refused) { refused = true; }
					if (!refused) bad.Add("folder allowed: " + (f == d ? "a parent of the copies" : f == root ? "the copies" : f));
				}
			});
			group("names", delegate() { weak = new List<string>(off); if (GoodName("../a") || GoodName("C:/a") || GoodName("a//b") || !GoodName("slot 1/s\u00e4vegame \u30b2\u30fc\u30e0.sav")) bad.Add("names that leave the folder"); });
			group("the size limit", delegate()
			{
				string other = d + "\\Large\\Saves"; MakeDir(other);
				for (int i = 0; i < 5; i++)
				{
					File.WriteAllText(other + "\\a.sav", i + new string('x', 1000));
					Dictionary<string, object> j = job("copy"); j["folder"] = other; j["cap"] = 2500; if (i != 1) j["kind"] = "auto";
					Try(j);
				}
				Dictionary<string, object> l = job("list"); l["folder"] = other;
				bool mine = false;
				List<object> have = At(Try(l), "copies") as List<object>;
				foreach (object c in have) if (Str(c, "kind") == "you") mine = true;
				if (!mine) bad.Add("a copy the user made was cleaned up");
				if (have.Count > 4) bad.Add("the size limit is not kept: " + have.Count + " copies");
				Dictionary<string, object> m = job("relocate"); m["from"] = root; m["root"] = d + "\\elsewhere";
				Dictionary<string, object> r = Try(m);
				if (!Yes(r, "ok") || Num(r, "moved") < have.Count) bad.Add("the copies were not brought to another folder: " + Str(r, "why"));
				// and on to a third folder; one of them is damaged there, so the old one has to stay
				m["from"] = d + "\\elsewhere"; m["root"] = d + "\\elsewhere2";
				Try(m);
				string twin = "";
				foreach (string h in Histories(d + "\\elsewhere2")) foreach (Copy c in Copies(h)) if (twin == "" && c.Files.Count > 0) twin = Under(c.Dir + "\\files", c.Files[0].Name);
				SetFileAttributesW(Wide(twin), 0x80);
				WriteText(twin, "damaged after the move");
				m["op"] = "retire";
				r = Try(m);
				if (!Yes(r, "ok") || Num(r, "left") != 1 || Num(r, "gone") < 1) bad.Add("after a move the old copies were not handled right: " + Num(r, "gone") + " gone, " + Num(r, "left") + " left " + Str(r, "why"));
			});
			group("the last good save", delegate()
			{
				string other = d + "\\Emptied\\Saves"; MakeDir(other);
				Dictionary<string, object> j = job("copy"); j["folder"] = other; j["cap"] = 1500; j["kind"] = "auto";
				File.WriteAllText(other + "\\a.sav", new string('a', 900)); Try(j);
				File.WriteAllText(other + "\\a.sav", new string('b', 1400));
				string whole = Str(Try(j), "id");
				for (int i = 0; i < 6; i++) { File.WriteAllText(other + "\\a.sav", new string((char)('c' + i), 300 + i)); Try(j); }
				Dictionary<string, object> l = job("list"); l["folder"] = other;
				bool there = false;
				foreach (object c in At(Try(l), "copies") as List<object>) if (Str(c, "id") == whole && whole != "") there = true;
				if (!there) bad.Add("after a save was emptied, its last good copy was cleaned up");
			});
			group("an Xbox save", delegate()
			{
				string wgs = d + "\\Packages\\Made.Up_0123456789abc\\SystemAppData\\wgs", me = "000900000000AAAA_00000000000000000000000012345678", friend = "000900000000BBBB_00000000000000000000000012345678";
				// name, what is in it, what the cloud calls it, number
				Func<string, string, string, byte, Slot> slot = delegate(string who, string name, string text, byte n)
				{
					Slot s = new Slot(); s.Name = s.Second = name; s.Cloud = "\"tag " + n + "\""; s.N = n; s.State = 1; s.Dir = new Guid(name.Length, 7, 7, new byte[8]); s.At = DateTime.UtcNow.ToFileTimeUtc(); s.Size = text.Length;
					Part p = new Part(); p.Name = new byte[128]; Encoding.Unicode.GetBytes("data").CopyTo(p.Name, 0); p.Here = p.Cloud = Guid.NewGuid();
					string at = DirOf(wgs + "\\" + who, s);
					if (IsDir(at)) RemoveAll(at);
					MakeDir(at);
					PutBytes(FileOf(at, p.Here), Encoding.UTF8.GetBytes(text)); PutBytes(at + "\\container." + n, Write(new List<Part>(new Part[] { p })));
					return s;
				};
				Action<string, Slot[]> index = delegate(string who, Slot[] all) { Slots x = new Slots(); x.State = 3; x.App = "Made.Up!Game"; x.Id = "id"; x.At = 1; x.Tail = 1 << 28; x.All.AddRange(all); PutBytes(wgs + "\\" + who + "\\containers.index", Write(x)); };
				Func<string, string, string> text2 = delegate(string who, string name)
				{
					foreach (Slot s in ReadSlots(wgs + "\\" + who + "\\containers.index").All) if (s.Name == name) return Encoding.UTF8.GetString(Bytes(FileOf(DirOf(wgs + "\\" + who, s), ReadParts(DirOf(wgs + "\\" + who, s) + "\\container." + s.N)[0].Here)));
					return "";
				};
				Func<string, Dictionary<string, object>> on = delegate(string op) { Dictionary<string, object> j = job(op); j["folder"] = wgs; j["parts"] = new object[] { me, friend }; return j; };
				index(me, new Slot[] { slot(me, "one", "level 1", 3), slot(me, "gone!", "older", 1) });
				index(friend, new Slot[] { slot(friend, "one", "friend 1", 1) });
				Dictionary<string, object> first = Try(on("copy")), back = on("restore");
				back["id"] = Str(first, "id"); back["part"] = me;
				if (!Yes(first, "stored")) bad.Add("no copy of an Xbox save: " + Str(first, "why"));
				// played on: the cloud has a newer one, one save is gone, one is new; the friend played too
				index(me, new Slot[] { slot(me, "one", "level 9", 255), slot(me, "third", "keep me", 1) });
				index(friend, new Slot[] { slot(friend, "one", "friend 2", 2) });
				if (Yes(Try(back), "same")) bad.Add("an Xbox save that changed counts as the same");
				Slots now = ReadSlots(wgs + "\\" + me + "\\containers.index");
				Slot s1 = now.All.Find(delegate(Slot o) { return o.Name == "one"; }), s2 = now.All.Find(delegate(Slot o) { return o.Name == "gone!"; });
				if (text2(me, "one") != "level 1" || text2(me, "gone!") != "older") bad.Add("an Xbox save was not brought back");
				if (text2(me, "third") != "keep me" || text2(friend, "one") != "friend 2") bad.Add("bringing back an Xbox save took another one along");
				if (s1.State != Changed || s1.Cloud != "\"tag 255\"" || s1.N != 1 || now.State != Changed || s2 == null || s2.State != New) bad.Add("Xbox's cloud would put its own save over the one that was brought back");
				if (!Yes(Try(back), "same")) bad.Add("an Xbox save is put back twice");
				if (Yes(Try(on("copy")), "ok") && Yes(Try(on("copy")), "stored")) bad.Add("the same Xbox save was stored twice");
				// a list we do not know, an account that is not here, a folder inside
				string list = wgs + "\\" + me + "\\containers.index";
				byte[] b = Bytes(list), odd = (byte[])b.Clone();
				odd[0] = 15; PutBytes(list, odd);
				if (Str(Try(back), "why") != "xboxForm" || !Equal(Bytes(list), odd)) bad.Add("an Xbox save of an unknown kind was changed");
				PutBytes(list, b);
				Dictionary<string, object> inside = on("copy"); inside["folder"] = wgs + "\\" + me; inside["game"] = "Inside";
				Dictionary<string, object> r = Try(inside);
				inside["op"] = "restore"; inside["id"] = Str(r, "id"); inside["parts"] = new object[0];
				File.WriteAllText(wgs + "\\" + me + "\\x", "x");
				if (Str(Try(inside), "why") != "xboxFolder") bad.Add("a part of an Xbox save was put back without its list");
				RemoveAll(wgs + "\\" + me);
				if (Str(Try(back), "why") != "xboxFirst") bad.Add("an Xbox save went where Xbox has no list yet");
			});
			group("a restore that was cut off", delegate()
			{
				// between the two renames
				Dictionary<string, object> cut = Map("v", 1, "root", root, "history", "", "folder", save, "game", "Probe", "part", "", "target", save, "fresh", save + ".gpe-new-1", "old", save + ".gpe-old-1", "id", "", "safety", "");
				MakeDir(save + ".gpe-new-1");
				Rename(save, save + ".gpe-old-1");
				MakeDir(d + "\\notes");
				WriteText(d + "\\notes\\restore-1.json", Text(cut));
				Try(job("heal"));
				if (!File.Exists(save + "\\b.sav")) bad.Add("a restore that was cut off was not undone");
			});
		}
		catch (Exception e) { bad.Add("stopped: " + e.GetType().Name + " " + e.Message); }
		try { Remove(d); } catch (Exception) { }
		if (IsDir(d)) bad.Add("the test folder stays behind");
		File.WriteAllText(answer, Text(Map("bad", bad)), new UTF8Encoding(false));
	}

	static int Main(string[] a)
	{
		if (a.Length >= 3 && a[0] == "probe") { Probe(a[1], a.Length == 4, a[2]); return 0; }
		if (a.Length != 1 || !a[0].EndsWith(".job")) return 2;
		string answer = a[0].Substring(0, a[0].Length - 4) + ".out";
		Dictionary<string, object> r;
		try { r = Do(Parse(File.ReadAllText(a[0], Encoding.UTF8))); }
		catch (Refused e) { r = Map("ok", false, "why", e.Why, "what", e.What); }
		catch (Exception e) { r = Map("ok", false, "why", "failed", "what", e.GetType().Name + ": " + e.Message); }
		WriteText(answer, Text(r));
		return 0;
	}
}
]==]

local choice = Store.new(paths.data("save_places.json")) -- { folders = { [game] = folder the user chose }, root = where the copies go ("" = Saved Games) }

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
end

--- gpe_keep.exe, compiled when it is missing or from another version -> path | nil
local function helper()
	local la = os.getenv("LOCALAPPDATA")
	local sh = require("itch").shared
	if not la then
		return nil
	end
	local dir = la .. "\\Steam Nativefier"
	local exe, stamp = dir .. "\\gpe_keep.exe", dir .. "\\gpe_keep.version"
	local mark = require("stamp")("backend/savecopies.lua", SOURCE)
	if sh.read(stamp) == mark and sh.read(exe) then
		return exe
	end
	local csc = require("launcher").csc()
	if not csc then
		return nil
	end
	pcall(function() require("fs").create_directories(dir) end)
	local src, tmp = dir .. "\\gpe_keep.cs", dir .. "\\gpe_keep.new.exe"
	if not sh.write(src, SOURCE) then
		return nil
	end
	os.remove(tmp)
	require("proc").run_wait('"' .. win(csc) .. '" /nologo /target:winexe /optimize+ /r:System.Web.Extensions.dll /out:"' .. tmp .. '" "' .. src .. '"', 60000)
	if not sh.read(tmp) then
		logger:warn("[saves] the helper for earlier saves did not compile")
		return nil
	end
	os.remove(exe)
	if not os.rename(tmp, exe) then
		os.remove(tmp)
		return nil
	end
	sh.write(stamp, mark)
	return exe
end

local function folder()
	return win(paths.data("cloudsaves"))
end
local function notes()
	return folder() .. "\\restores"
end

local count = 0

--- Starts one job. `op`: "list" | "copy" | "restore" | "use" | "heal"; `job`: { folder, game, installs, id, part, parts, source, from, playing } -> { ok, ticket } | { ok = false, why }
function M.start(op, job)
	if not ({ list = 1, copy = 1, restore = 1, heal = 1, usage = 1, relocate = 1, retire = 1, use = 1 })[op] then
		return { ok = false, why = "failed" }
	end
	local exe = helper()
	if not exe then
		return { ok = false, why = "noHelper" }
	end
	pcall(function() require("fs").create_directories(folder()) end)
	count = count + 1
	local ticket = string.format("%d-%d", os.time(), count)
	local installs = {}
	for _, i in ipairs(type(job.installs) == "table" and job.installs or {}) do
		installs[#installs + 1] = win(i)
	end
	local file = folder() .. "\\keep-" .. ticket .. ".job"
	if not require("itch").shared.write(file, json.encode({
		op = op, root = win(op == "relocate" and job.to or choice:get("root", "")), cap = tonumber(job.cap) or 0, reserve = tonumber(job.reserve) or 0, notes = notes(), folder = win(job.folder or ""), game = tostring(job.game or ""), installs = installs, never = { win(millennium.steam_path()) },
		id = tostring(job.id or ""), part = tostring(job.part or ""), parts = type(job.parts) == "table" and job.parts or {}, source = win(job.source or ""), from = op == "relocate" and win(choice:get("root", "")) or op == "retire" and win(job.from or "") or tostring(job.from or ""), playing = job.playing == true, kind = job.kind,
	})) then
		return { ok = false, why = "failed" }
	end
	if not require("proc").spawn_hidden('"' .. exe .. '" "' .. file .. '"') then
		os.remove(file)
		return { ok = false, why = "noHelper" }
	end
	return { ok = true, ticket = ticket }
end

--- What gpe_saves.exe needs to let this helper work for it.
function M.setup()
	local exe = helper()
	return exe and { keep = exe, root = win(choice:get("root", "")), notes = notes(), never = { win(millennium.steam_path()) } }
end

--- The answer of a job: { done = false } until it is there (then it is gone).
function M.answer(ticket)
	if not tostring(ticket):match("^%d+%-%d+$") then
		return { done = true, ok = false, why = "failed" }
	end
	local base = folder() .. "\\keep-" .. ticket
	local text = require("itch").shared.read(base .. ".out")
	if not text then
		return { done = false }
	end
	os.remove(base .. ".out")
	os.remove(base .. ".job")
	local ok, r = pcall(json.decode, text)
	if not ok or type(r) ~= "table" then
		return { done = true, ok = false, why = "failed" }
	end
	r.done = true
	return r
end

--- At every start: a restore that was cut off is finished or undone, answers nobody fetched are removed.
function M.startup()
	local fs = require("fs")
	local function list(dir)
		local ok, l = pcall(fs.list, dir)
		return ok and type(l) == "table" and l or {}
	end
	for _, f in ipairs(list(folder())) do
		if tostring(f.name):match("^keep%-%d+%-%d+%.%a+$") then
			os.remove(folder() .. "\\" .. f.name)
		end
	end
	for _, f in ipairs(list(notes())) do
		if tostring(f.name):match("^restore%-%x+%.json$") then
			logger:warn("[saves] a restore was cut off: finishing or undoing it")
			M.start("heal", {})
			return
		end
	end
end

--- The save folders of a game: { places = { { folder, source = "wiki"|"cloud"|"guess"|"you", store? } }, registry? }
function M.places(key, appid, ctx)
	local mine = choice:get("folders", {})[tostring(key)]
	if type(mine) == "string" and mine ~= "" then
		return { places = { { folder = win(mine), source = "you" } } }
	end
	local r = require("savedata").places(appid, ctx)
	local ok, where, guess = pcall(function() return require("xbox").save_folder(ctx.game_dir) end)
	if ok and where and (not guess or #r.places == 0) then
		for i = #r.places, 1, -1 do -- known now: no guesses beside it
			if not guess and r.places[i].source == "guess" then
				table.remove(r.places, i)
			end
		end
		table.insert(r.places, 1, { folder = win(where), source = guess and "guess" or "xbox" })
	end
	return r
end

--- The user's own choice for a game; "" = back to what we find.
function M.choose(key, path)
	local all = choice:get("folders", {})
	all[tostring(key)] = path ~= "" and win(path) or nil
	choice:set("folders", all)
	return { ok = true }
end

--- Where the copies go; "" = Saved Games.
function M.root(path)
	if path then
		choice:set("root", win(path))
	end
	return { ok = true, root = choice:get("root", "") }
end

--- Run diagnostics: made-up saves in a folder of our own. `loose`: with the protections off, which has to be noticed. { bad = [...] }
function M.probe(loose)
	local exe = helper()
	if not exe then
		return { error = "the helper could not be built" }
	end
	pcall(function() require("fs").create_directories(folder()) end)
	local out = folder() .. "\\keepprobe.txt"
	os.remove(out)
	require("proc").run_wait('"' .. exe .. '" probe "' .. folder() .. '" "' .. out .. '"' .. (loose and " loose" or ""), 30000)
	local text = require("itch").shared.read(out)
	os.remove(out)
	local left = {}
	local ok, l = pcall(function() return require("fs").list(notes()) end)
	for _, f in ipairs(ok and type(l) == "table" and l or {}) do
		left[#left + 1] = f.name
	end
	local r = text and json.decode(text) or { error = "the helper gave no answer" }
	r.open = #left
	-- the save folder another store's version makes beside the known one
	local fs, home = require("fs"), (folder():gsub("\\", "/")) .. "/.gpe-beside"
	local game = home .. "/Harbor Lights"
	for _, p in ipairs({ "/saves", "/eos/saves", "/gog_galaxy/saves", "/backup/saves", "/eos/logs" }) do
		pcall(fs.create_directories, game .. p)
	end
	local seen = {}
	local fine, near = pcall(function() return require("savedata").beside(game .. "/saves", { loose and "anothergame" or "harborlights" }) end)
	for _, n in ipairs(fine and near or {}) do
		seen[#seen + 1] = n.folder:sub(#game + 2) .. "=" .. tostring(n.store)
	end
	table.sort(seen)
	pcall(fs.remove_all, home)
	if type(r.bad) == "table" and table.concat(seen, " ") ~= "eos/saves=Epic gog_galaxy/saves=GOG" then
		r.bad[#r.bad + 1] = "another store's save folder is not found: " .. (fine and table.concat(seen, " ") or tostring(near))
	end
	return r
end

return M
