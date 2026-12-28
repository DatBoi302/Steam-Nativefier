--[[
	Cloud saves of Epic and GOG games: what is on this PC, what is in the store's cloud, and what a sync would do.

	READ ONLY: gpe_saves.exe (the C# below, compiled on this PC like the other helpers) asks the stores with GET requests only and writes
	nothing but its own answer file. Syncing one game is in cloudsync.lua, compiled into the same program; it is not live yet.

	Rules (the reasons are in the design): dates never decide, contents do; what is unclear is asked; a folder that cannot be a save folder
	(a drive, the user's profile, the game itself) is refused; names from a cloud that would leave the folder are refused.

	Epic: the save folder and file filter are in the game's catalog data (`CloudSaveFolder`, `CloudIncludeList`, `CloudExcludeList`), a save
	is a dated manifest with a SHA-1 per file. GOG: the folders are public (remote-config), the files are plain gzip files; the service wants
	a key per game, asked for with `without_new_session=1` so the plugin's own GOG sign-in stays as it is. The helper reads the sign-ins from
	the accounts module's encrypted files (only this Windows user can) and never writes them.
]]

local json = require("json")
local logger = require("logger")
local paths = require("paths")

local M = {}

local SOURCE = [==[
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

[assembly: TargetFramework(".NETFramework,Version=v4.8")] // long paths

class Piece { public string Chunk, Key = ""; public long Off, Len; }
class Entry { public string Name; public long Size, Packed; public DateTime At; public string Hash, Two, Url, Bad, Token; public List<Piece> Pieces = new List<Piece>(); } // Hash: SHA-1, Two: SHA-256

class Refused : Exception { public Refused(string why) : base(why) { } }

static partial class Saves
{
	const int MaxFiles = 5000;
	const long MaxBytes = 2L << 30, MaxFetch = 60L << 20;

	// ---- json ----
	static object Parse(string s) { JavaScriptSerializer j = new JavaScriptSerializer(); j.MaxJsonLength = 1 << 29; j.RecursionLimit = 200; return j.DeserializeObject(s); }
	static string Text(object o) { JavaScriptSerializer j = new JavaScriptSerializer(); j.MaxJsonLength = 1 << 29; return j.Serialize(o); }
	static object At(object o, params string[] path)
	{
		foreach (string k in path)
		{
			Dictionary<string, object> d = o as Dictionary<string, object>;
			if (d == null || !d.TryGetValue(k, out o)) return null;
		}
		return o;
	}
	static string Str(object o, params string[] path) { object v = At(o, path); return v == null ? "" : Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture); }
	static object[] Arr(object o, params string[] path) { return At(o, path) as object[] ?? new object[0]; }

	// ---- the stores: GET only ----
	static string test = ""; // tests only: a stand-in for the stores on this PC
	static byte[] Get(string url, string token)
	{
		if (test != "" && url.StartsWith("https://")) url = test + "/" + url.Substring(8);
		for (int n = 0; ; n++)
		{
			try
			{
				HttpWebRequest q = (HttpWebRequest)WebRequest.Create(url);
				q.Method = "GET";
				q.Timeout = q.ReadWriteTimeout = 20000;
				q.UserAgent = "SteamNativefier";
				q.Accept = "application/json, */*";
				if (token != null) { q.Headers["Authorization"] = "Bearer " + token; q.AllowAutoRedirect = false; } // a key goes nowhere but to its store
				using (WebResponse r = q.GetResponse())
				using (Stream s = r.GetResponseStream())
				using (MemoryStream m = new MemoryStream())
				{
					s.CopyTo(m);
					if (r.ContentLength >= 0 && m.Length != r.ContentLength) throw new IOException("the answer was cut off");
					return m.ToArray();
				}
			}
			catch (Exception e)
			{
				WebException w = e as WebException;
				HttpWebResponse a = w == null ? null : w.Response as HttpWebResponse;
				if (a != null && (int)a.StatusCode < 500 || n >= 2) throw;
				Thread.Sleep(700 * (n + 1));
			}
		}
	}
	static int Status(Exception e)
	{
		WebException w = e as WebException;
		HttpWebResponse a = w == null ? null : w.Response as HttpWebResponse;
		return a == null ? 0 : (int)a.StatusCode;
	}
	static byte[] Unpack(byte[] b, bool zlib)
	{
		using (MemoryStream i = new MemoryStream(b, zlib ? 2 : 0, b.Length - (zlib ? 2 : 0)))
		using (Stream z = zlib ? (Stream)new DeflateStream(i, CompressionMode.Decompress) : new GZipStream(i, CompressionMode.Decompress))
		using (MemoryStream o = new MemoryStream()) { z.CopyTo(o); return o.ToArray(); }
	}
	static string Sha1(byte[] b) { using (SHA1 h = SHA1.Create()) return Hex(h.ComputeHash(b)); }
	static string Hex(byte[] b) { return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); }

	// ---- folders ----
	static readonly Guid SavedGames = new Guid("4C5C32FF-BB9D-43B0-B5B4-2D72E54EAAA4"), LocalLow = new Guid("A520A1A4-1780-4FF6-BD18-167343C5AF16");
	[DllImport("shell32.dll")] static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint flags, IntPtr token, out IntPtr path);
	static string Known(Guid id)
	{
		IntPtr p;
		if (SHGetKnownFolderPath(id, 0x4000, IntPtr.Zero, out p) != 0) return "";
		try { return Marshal.PtrToStringUni(p); } finally { Marshal.FreeCoTaskMem(p); }
	}
	static string Special(Environment.SpecialFolder f) { return Environment.GetFolderPath(f, Environment.SpecialFolderOption.DoNotVerify); }

	static string Resolve(string store, string template, string install, string account)
	{
		string s = template.Replace('\\', '/');
		Dictionary<string, string> v = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
		if (store == "epic")
		{
			v["{AppData}"] = Special(Environment.SpecialFolder.LocalApplicationData);
			v["{UserDir}"] = Special(Environment.SpecialFolder.MyDocuments);
			v["{UserProfile}"] = Special(Environment.SpecialFolder.UserProfile);
			v["{UserSavedGames}"] = Known(SavedGames);
			v["{EpicID}"] = account;
			v["{InstallDir}"] = install;
		}
		else
		{
			v["<?INSTALL?>"] = install;
			v["<?SAVED_GAMES?>"] = Known(SavedGames);
			v["<?DOCUMENTS?>"] = Special(Environment.SpecialFolder.MyDocuments);
			v["<?APPLICATION_DATA_LOCAL?>"] = Special(Environment.SpecialFolder.LocalApplicationData);
			v["<?APPLICATION_DATA_LOCAL_LOW?>"] = Known(LocalLow);
			v["<?APPLICATION_DATA_ROAMING?>"] = Special(Environment.SpecialFolder.ApplicationData);
		}
		foreach (KeyValuePair<string, string> k in v)
		{
			if (s.IndexOf(k.Key, StringComparison.OrdinalIgnoreCase) < 0) continue;
			if (string.IsNullOrEmpty(k.Value)) throw new Refused(k.Key == "{InstallDir}" || k.Key == "<?INSTALL?>" ? "notInstalled" : "unknownFolder");
			s = Regex.Replace(s, Regex.Escape(k.Key), k.Value.Replace('\\', '/').Replace("$", "$$"), RegexOptions.IgnoreCase);
		}
		if (s.IndexOfAny(new char[] { '{', '}', '<', '>', '%', '?', '*', '|', '"' }) >= 0 || !Regex.IsMatch(s, "^[A-Za-z]:/")) throw new Refused("unknownFolder");
		return Path.GetFullPath(s.Replace('/', '\\')).TrimEnd('\\');
	}

	static bool loose; // Run diagnostics: the guards switched off, to prove that its check can fail
	static bool Inside(string child, string parent)
	{
		return parent != "" && (child + "\\").StartsWith(parent.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
	}

	// A folder that holds more than one game's saves is never a save folder, whatever a store says.
	static void Guard(string folder, string install, bool filtered)
	{
		if (loose) return;
		if (Path.GetPathRoot(folder).TrimEnd('\\').Equals(folder.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) throw new Refused("wrongFolder");
		List<string> no = new List<string>();
		foreach (Environment.SpecialFolder f in new Environment.SpecialFolder[] { Environment.SpecialFolder.UserProfile, Environment.SpecialFolder.MyDocuments,
			Environment.SpecialFolder.Desktop, Environment.SpecialFolder.LocalApplicationData, Environment.SpecialFolder.ApplicationData,
			Environment.SpecialFolder.CommonApplicationData, Environment.SpecialFolder.Windows, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 })
			no.Add(Special(f));
		no.Add(Known(SavedGames));
		no.Add(Known(LocalLow));
		no.Add(Path.Combine(Special(Environment.SpecialFolder.MyDocuments), "My Games"));
		foreach (string n in no) if (n != "" && Inside(n.TrimEnd('\\'), folder)) throw new Refused("wrongFolder");
		if (Inside(folder, Special(Environment.SpecialFolder.Windows))) throw new Refused("wrongFolder");
		if (install != "")
		{
			string i = Path.GetFullPath(install).TrimEnd('\\');
			if (Inside(i, folder) && !(filtered && i.Equals(folder, StringComparison.OrdinalIgnoreCase))) throw new Refused("wrongFolder");
		}
	}

	// ---- names and filters ----
	static string Clean(string name)
	{
		string s = name.Replace('\\', '/');
		if (loose) return s;
		if (s == "" || s.StartsWith("/") || s.IndexOf(':') >= 0) return null;
		foreach (string p in s.Split('/'))
		{
			if (p == "" || p == "." || p == ".." || p.EndsWith(".") || p.EndsWith(" ") || p.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return null;
			if (Regex.IsMatch(p, "^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\\..*)?$", RegexOptions.IgnoreCase)) return null;
		}
		return s;
	}
	static List<string> Patterns(string list)
	{
		List<string> o = new List<string>();
		foreach (string p in (list ?? "").Split(',')) if (p.Trim() != "") o.Add(p.Trim().Replace('\\', '/').TrimStart('/'));
		return o;
	}
	static bool Hit(string rel, List<string> patterns)
	{
		string file = rel.Substring(rel.LastIndexOf('/') + 1);
		foreach (string p in patterns)
		{
			if (p.EndsWith("/")) { if (rel.StartsWith(p, StringComparison.OrdinalIgnoreCase)) return true; continue; }
			string rx = "^" + Regex.Escape(p).Replace("\\*", ".*").Replace("\\?", ".") + "$";
			if (Regex.IsMatch(rel, rx, RegexOptions.IgnoreCase) || p.IndexOf('/') < 0 && Regex.IsMatch(file, rx, RegexOptions.IgnoreCase)) return true;
		}
		return false;
	}
	static bool Wanted(string rel, List<string> inc, List<string> exc) { return (inc.Count == 0 || Hit(rel, inc)) && !Hit(rel, exc); }

	// ---- this PC ----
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

	static string Wide(string p) { return p.StartsWith("\\\\") ? p : "\\\\?\\" + p; }

	static void Walk(string dir, string rel, List<string> inc, List<string> exc, List<Entry> into, ref long bytes)
	{
		Found f;
		IntPtr h = FindFirstFileW(Wide(dir) + "\\*", out f);
		if (h == new IntPtr(-1))
		{
			int e = Marshal.GetLastWin32Error();
			if (e == 2 || e == 3) return;
			throw new Refused("unreadable");
		}
		try
		{
			do
			{
				if (f.Name == "." || f.Name == "..") continue;
				string name = rel + f.Name;
				bool link = (f.Attr & 0x400) != 0 && (f.Tag == 0xA0000003 || f.Tag == 0xA000000C); // a link leads somewhere else: not followed
				if (link) continue;
				if ((f.Attr & 0x10) != 0) { Walk(dir + "\\" + f.Name, name + "/", inc, exc, into, ref bytes); continue; }
				if (!Wanted(name, inc, exc)) continue;
				Entry x = new Entry();
				x.Name = name;
				x.Size = ((long)f.SizeHigh << 32) | f.SizeLow;
				x.At = DateTime.FromFileTimeUtc(f.W);
				if ((f.Attr & 0x441000) != 0) x.Bad = "notHere"; // OneDrive keeps it online only
				into.Add(x);
				bytes += x.Size;
				if (into.Count > MaxFiles || bytes > MaxBytes) throw new Refused("tooLarge");
			}
			while (FindNextFileW(h, out f));
		}
		finally { FindClose(h); }
	}
	static List<Entry> Local(string folder, List<string> inc, List<string> exc)
	{
		List<Entry> o = new List<Entry>();
		long bytes = 0;
		if (Directory.Exists(Wide(folder))) Walk(folder, "", inc, exc, o, ref bytes);
		foreach (Entry x in o)
		{
			if (x.Bad != null) continue;
			try
			{
				using (FileStream s = new FileStream(Wide(folder + "\\" + x.Name.Replace('/', '\\')), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
				using (SHA1 h = SHA1.Create()) x.Hash = Hex(h.ComputeHash(s));
			}
			catch (Exception) { x.Bad = "unreadable"; }
		}
		return o;
	}

	// ---- Epic: a save is a manifest ----
	class Reader
	{
		readonly BinaryReader r;
		public Reader(byte[] b) { r = new BinaryReader(new MemoryStream(b)); }
		public long Pos { get { return r.BaseStream.Position; } set { if (value < 0 || value > r.BaseStream.Length) throw new InvalidDataException(); r.BaseStream.Position = value; } }
		public uint U32() { return r.ReadUInt32(); }
		public ulong U64() { return r.ReadUInt64(); }
		public byte U8() { return r.ReadByte(); }
		public byte[] Bytes(int n) { byte[] b = r.ReadBytes(n); if (b.Length != n) throw new EndOfStreamException(); return b; }
		public int Count() { uint n = U32(); if (n > 1000000) throw new InvalidDataException(); return (int)n; }
		public string S()
		{
			int n = r.ReadInt32();
			if (n == 0) return "";
			if (n > 100000 || n < -100000) throw new InvalidDataException();
			return (n < 0 ? Encoding.Unicode.GetString(Bytes(-n * 2)) : Encoding.UTF8.GetString(Bytes(n))).TrimEnd('\0');
		}
	}
	static List<Entry> Manifest(byte[] raw, DateTime at, List<string> chunks)
	{
		Reader h = new Reader(raw);
		if (h.U32() != 0x44BEC00C) throw new InvalidDataException("not a manifest");
		int head = (int)h.U32();
		h.U32(); h.U32();
		string sha = Hex(h.Bytes(20));
		bool packed = (h.U8() & 1) != 0;
		byte[] body = new byte[raw.Length - head];
		Buffer.BlockCopy(raw, head, body, 0, body.Length);
		if (packed) body = Unpack(body, true);
		if (Sha1(body) != sha) throw new InvalidDataException("the manifest is damaged");
		Reader r = new Reader(body);
		long p = r.Pos; r.Pos = p + r.U32();             // about the game: not needed
		p = r.Pos; long end = p + r.U32(); r.U8();       // the pieces
		int n = r.Count();
		string[] ids = new string[n];
		for (int i = 0; i < n; i++) ids[i] = r.U32().ToString("X8") + r.U32().ToString("X8") + r.U32().ToString("X8") + r.U32().ToString("X8");
		Dictionary<string, string> named = new Dictionary<string, string>();
		for (int i = 0; i < n; i++) { chunks.Add(r.U64().ToString("X16") + "_" + ids[i] + ".chunk"); named[ids[i]] = chunks[chunks.Count - 1]; }
		r.Pos = end;
		r.U32(); r.U8();                                 // the files
		n = r.Count();
		List<Entry> o = new List<Entry>();
		for (int i = 0; i < n; i++) { Entry x = new Entry(); x.Name = r.S(); x.At = at; o.Add(x); }
		for (int i = 0; i < n; i++) r.S();
		for (int i = 0; i < n; i++) o[i].Hash = Hex(r.Bytes(20));
		r.Bytes(n);
		for (int i = 0; i < n; i++) for (int c = r.Count(); c > 0; c--) r.S();
		for (int i = 0; i < n; i++)
			for (int c = r.Count(); c > 0; c--) 
			{
				long q = r.Pos; uint len = r.U32();
				Piece c1 = new Piece();
				string of = r.U32().ToString("X8") + r.U32().ToString("X8") + r.U32().ToString("X8") + r.U32().ToString("X8");
				if (!named.TryGetValue(of, out c1.Chunk)) throw new InvalidDataException("a piece that is not listed");
				c1.Off = r.U32(); c1.Len = r.U32(); o[i].Size += c1.Len; o[i].Pieces.Add(c1); r.Pos = q + len;
			}
		return o;
	}

	static readonly string EpicHost = "https://datastorage-public-service-liveegs.live.use1a.on.epicgames.com/api/v1/access/egstore/savesync/";

	static void EpicCloud(Dictionary<string, object> g, string app, string account, string token, List<Entry> cloud)
	{
		Dictionary<string, object> files = At(Parse(Encoding.UTF8.GetString(Get(EpicHost + account + "/" + Uri.EscapeDataString(app) + "/", token))), "files") as Dictionary<string, object>;
		if (files == null) throw new InvalidDataException("Epic's answer was not understood");
		List<string> dated = new List<string>();
		foreach (string k in files.Keys) if (k.EndsWith(".manifest", StringComparison.OrdinalIgnoreCase)) dated.Add(k);
		dated.Sort(delegate(string a, string b) { return string.CompareOrdinal(b.Substring(b.LastIndexOf('/') + 1), a.Substring(a.LastIndexOf('/') + 1)); });
		List<object> versions = new List<object>();
		foreach (string k in dated) versions.Add(k.Substring(k.LastIndexOf('/') + 1).Replace(".manifest", ""));
		g["versions"] = versions;
		int broken = 0;
		foreach (string k in dated)
		{
			string name = k.Substring(k.LastIndexOf('/') + 1).Replace(".manifest", "");
			DateTime at;
			if (!DateTime.TryParseExact(name, "yyyy.MM.dd-HH.mm.ss", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out at)) at = DateTime.MinValue;
			List<string> chunks = new List<string>();
			List<Entry> all;
			try { all = Manifest(Get(Str(files[k], "readLink"), null), at, chunks); }
			catch (WebException) { throw; }
			catch (Exception) { broken++; continue; }
			// an upload that was cut off leaves a manifest without all of its pieces: an older whole one is the real save
			bool whole = true;
			foreach (string c in chunks)
			{
				bool there = false;
				foreach (string f in files.Keys) if (f.EndsWith("/" + c, StringComparison.OrdinalIgnoreCase)) { there = true; break; }
				if (!there) { whole = false; break; }
			}
			if (!whole) { broken++; continue; }
			cloud.AddRange(all);
			g["version"] = name;
			break;
		}
		if (broken > 0) g["broken"] = broken;
		if (dated.Count > 0 && !g.ContainsKey("version")) throw new Refused("cloudDamaged");
	}

	// ---- GOG: plain files ----
	static void GogKeys(Dictionary<string, object> g, string id)
	{
		object builds = Parse(Encoding.UTF8.GetString(Get("https://content-system.gog.com/products/" + id + "/os/windows/builds?generation=2", null)));
		object[] items = Arr(builds, "items");
		if (items.Length == 0) throw new Refused("noCloud");
		byte[] raw = Get(Str(items[0], "link"), null);
		object meta = Parse(Encoding.UTF8.GetString(raw.Length > 2 && raw[0] == 0x78 ? Unpack(raw, true) : raw));
		g["_client"] = Str(meta, "clientId");
		g["_secret"] = Str(meta, "clientSecret");
		if (Str(meta, "clientId") == "") throw new Refused("noCloud");
	}

	static void GogCloud(string where, string user, string client, string key, List<Entry> cloud, Dictionary<string, object> g)
	{
		object[] list;
		try { list = Parse(Encoding.UTF8.GetString(Get("https://cloudstorage.gog.com/v1/" + user + "/" + client, key))) as object[]; }
		catch (WebException e) { if (Status(e) == 404) return; throw; }
		if (list == null) throw new InvalidDataException("GOG's answer was not understood");
		long total = 0;
		foreach (object f in list) { long b; if (long.TryParse(Str(f, "bytes"), out b)) total += b; }
		g["cloudBytes"] = total;
		foreach (object f in list)
		{
			string name = Str(f, "name").Replace('\\', '/');
			if (!name.StartsWith(where + "/", StringComparison.OrdinalIgnoreCase)) continue;
			if (Str(f, "hash") == "aadd86936a80ee8a369579c3926f1b3c") continue; // an emptied file: how GOG marks a deleted one
			Entry x = new Entry();
			x.Name = name.Substring(where.Length + 1);
			DateTimeOffset d;
			if (DateTimeOffset.TryParse(Str(f, "last_modified"), System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out d)) x.At = d.UtcDateTime;
			x.Url = "https://cloudstorage.gog.com/v1/" + user + "/" + client + "/" + string.Join("/", Array.ConvertAll(Str(f, "name").Split('/'), new Converter<string, string>(Uri.EscapeDataString)));
			long size;
			long.TryParse(Str(f, "bytes"), out size);
			x.Size = size;
			cloud.Add(x);
		}
		// what is in them is only known after reading them
		if (total > MaxFetch) return;
		foreach (Entry x in cloud)
		{
			byte[] b = Get(x.Url, key);
			if (b.Length > 2 && b[0] == 0x1f && b[1] == 0x8b) b = Unpack(b, false);
			x.Hash = Sha1(b);
			x.Size = b.Length;
		}
	}

	// ---- what a sync would do ----
	static Dictionary<string, object> Side(List<Entry> l)
	{
		long size = 0; DateTime at = DateTime.MinValue; int empty = 0;
		foreach (Entry x in l) { size += x.Size; if (x.At > at) at = x.At; if (x.Size == 0) empty++; }
		Dictionary<string, object> o = new Dictionary<string, object>();
		o["files"] = l.Count; o["size"] = size; o["empty"] = empty;
		if (at > new DateTime(1980, 1, 1)) o["at"] = (long)(at - new DateTime(1970, 1, 1)).TotalSeconds;
		return o;
	}
	static bool Blank(List<Entry> l) { foreach (Entry x in l) if (x.Size > 0) return false; return true; }

	// No earlier sync is remembered yet, so two sides that differ are always a question.
	static string Decide(List<Entry> here, List<Entry> cloud, Dictionary<string, object> g)
	{
		Dictionary<string, Entry> a = new Dictionary<string, Entry>(StringComparer.OrdinalIgnoreCase);
		foreach (Entry x in here) { if (x.Bad != null) return x.Bad; a[x.Name] = x; }
		int same = 0, differ = 0, only = 0; bool unknown = false;
		HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
		foreach (Entry x in cloud)
		{
			string n = Clean(x.Name);
			if (n == null || !seen.Add(n)) return "badName";
			Entry m;
			if (!a.TryGetValue(n, out m)) only++;
			else if (x.Hash == null) unknown = true;
			else if (x.Hash == m.Hash) same++;
			else differ++;
		}
		g["same"] = same; g["differ"] = differ; g["onlyCloud"] = only; g["onlyHere"] = here.Count - same - differ;
		if (here.Count == 0 && cloud.Count == 0) return "nothing";
		if (unknown) return "notCompared";
		if (same == here.Count && same == cloud.Count) return "same";
		if (here.Count == 0) return Blank(cloud) ? "ask" : "download";
		if (cloud.Count == 0) return Blank(here) ? "ask" : "upload";
		return "ask";
	}

	/// The save folders of a game as its store names them: { name in the cloud, folder }.
	static List<string[]> Where(Dictionary<string, object> g, string store)
	{
		List<string[]> places = new List<string[]>();
		if (store == "epic") { places.Add(new string[] { "", Str(g, "template") }); return places; }
		GogKeys(g, Str(g, "id"));
		string client = Str(g, "_client");
		object cs = At(Parse(Encoding.UTF8.GetString(Get("https://remote-config.gog.com/components/galaxy_client/clients/" + client + "?component_version=2.0.45", null))), "content", "Windows", "cloudStorage");
		if (!true.Equals(At(cs, "enabled"))) throw new Refused("noCloud");
		foreach (object l in Arr(cs, "locations")) places.Add(new string[] { Str(l, "name"), Str(l, "location") });
		if (places.Count == 0) places.Add(new string[] { "__default", "<?APPLICATION_DATA_LOCAL?>/GOG.com/Galaxy/Applications/" + client + "/Storage/Shared/Files" });
		return places;
	}
	/// `without_new_session`: a key for this game only, the plugin's own sign-in stays valid. The answer's refresh token is thrown away.
	static object GogKey(Dictionary<string, object> g, object vault)
	{
		object k = Parse(Encoding.UTF8.GetString(Get("https://auth.gog.com/token?client_id=" + Str(g, "_client") + "&client_secret=" + Uri.EscapeDataString(Str(g, "_secret"))
			+ "&grant_type=refresh_token&refresh_token=" + Uri.EscapeDataString(Str(vault, "refresh")) + "&without_new_session=1", null)));
		if (Str(k, "access_token") == "") throw new Refused("signedOut");
		return k;
	}

	/// What the account has unlocked in a GOG game: GOG answers this without Galaxy. "none" = the game has no achievements there. (gogach.lua)
	static void Unlocks(Dictionary<string, object> g, object vault)
	{
		GogKeys(g, Str(g, "id"));
		object k = GogKey(g, vault);
		string user = Str(k, "user_id");
		if (user == "") throw new Refused("odd");
		object r = Parse(Encoding.UTF8.GetString(Get("https://gameplay.gog.com/clients/" + Str(g, "_client") + "/users/" + user + "/achievements?limit=1000", Str(k, "access_token"))));
		if (!(At(r, "items") is object[])) throw new Refused("odd"); // never "nothing unlocked" for an answer that is not understood
		List<object> l = new List<object>();
		foreach (object x in Arr(r, "items"))
		{
			Dictionary<string, object> a = new Dictionary<string, object>();
			a["key"] = Str(x, "achievement_key"); a["title"] = Str(x, "name"); a["at"] = Str(x, "date_unlocked");
			l.Add(a);
		}
		g["list"] = l; g["who"] = user; g["would"] = l.Count == 0 ? "none" : "ok";
	}

	static void One(Dictionary<string, object> g, string store, object job, object vault)
	{
		if (Str(job, "op") == "unlocks") { Unlocks(g, vault); return; }
		string id = Str(g, "id"), install = Str(g, "install"), account = Str(vault, "account");
		List<string[]> places = Where(g, store);
		string client = Str(g, "_client"), key = null;
		List<string> inc = Patterns(Str(g, "include")), exc = Patterns(Str(g, "exclude"));
		List<Entry> here = new List<Entry>(), cloud = new List<Entry>();
		List<object> folders = new List<object>();
		g["folders"] = folders;
		bool several = places.Count > 1;
		string no = null; // why nothing here can be used; the cloud is looked at all the same
		try
		{
			foreach (string[] p in places)
			{
				string folder = Resolve(store, p[1], install, account);
				folders.Add(folder);
				Guard(folder, install, inc.Count > 0 && !inc.Exists(delegate(string one) { return Regex.IsMatch(one, @"^[*?./]+$"); }));
				foreach (Entry x in Local(folder, inc, exc)) { if (several) x.Name = p[0] + "/" + x.Name; here.Add(x); }
			}
			g["here"] = Side(here);
		}
		catch (Refused e) { no = e.Message; }
		if (account == "") throw new Refused("signedOut");
		if (store == "epic") EpicCloud(g, id, account, Str(vault, "access"), cloud);
		else
		{
			object k = GogKey(g, vault);
			key = Str(k, "access_token");
			foreach (string[] p in places)
			{
				List<Entry> c = new List<Entry>();
				GogCloud(p[0], Str(k, "user_id"), client, key, c, g);
				foreach (Entry x in c) { if (several) x.Name = p[0] + "/" + x.Name; cloud.Add(x); }
			}
		}
		g["cloud"] = Side(cloud);
		g["would"] = Decide(here, cloud, g);
		// saves without the game: another copy of it (Steam, GOG) plays in the same folder. Those are not this store's to sync.
		if (no != null || install == "") g["would"] = no ?? "notInstalled";
	}

	static void Plan(object job, string answer)
	{
		string store = Str(job, "store");
		if (Regex.IsMatch(Str(job, "api"), "^http://127\\.0\\.0\\.1:\\d+$")) test = Str(job, "api");
		object vault = null;
		try { vault = Parse(Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Str(job, "vault")), null, DataProtectionScope.CurrentUser))); } catch { }
		List<Dictionary<string, object>> games = new List<Dictionary<string, object>>();
		foreach (object o in Arr(job, "games")) games.Add((Dictionary<string, object>)o);
		int next = -1;
		List<Thread> t = new List<Thread>();
		for (int n = 0; n < Math.Min(6, games.Count); n++)
		{
			Thread w = new Thread(delegate()
			{
				for (int i; (i = Interlocked.Increment(ref next)) < games.Count; )
				{
					Dictionary<string, object> g = games[i];
					try { One(g, store, job, vault); }
					catch (Refused e) { g["would"] = e.Message; }
					catch (WebException e)
					{
						int s = Status(e);
						string said = ""; try { using (StreamReader x = new StreamReader(e.Response.GetResponseStream())) said = x.ReadToEnd(); } catch { }
						g["would"] = said.Contains("no_license") ? "notOwned" : s == 401 || s == 403 ? "refused" : "offline"; g["status"] = s; }
					catch (Exception e) { g["would"] = "error"; g["error"] = e.GetType().Name + ": " + e.Message; }
					g.Remove("_secret"); g.Remove("_client");
				}
			});
			w.Start(); t.Add(w);
		}
		foreach (Thread w in t) w.Join();
		Dictionary<string, object> r = new Dictionary<string, object>();
		r["games"] = games;
		if (store == "epic" && Str(vault, "account") != "")
		{
			// everything in the account's cloud in one question: a game the catalog data does not know still shows up
			try
			{
				Dictionary<string, object> apps = new Dictionary<string, object>();
				Dictionary<string, object> all = At(Parse(Encoding.UTF8.GetString(Get(EpicHost + Str(vault, "account") + "/", Str(vault, "access")))), "files") as Dictionary<string, object>;
				r["understood"] = all != null;
				if (all != null) foreach (string k in all.Keys)
				{
					string[] p = k.Split('/');
					string app = p.Length > 2 ? p[2] : k;
					object n;
					apps[app] = (apps.TryGetValue(app, out n) ? (int)n : 0) + 1;
				}
				r["apps"] = apps;
			}
			catch (Exception e) { r["status"] = Status(e); }
		}
		File.WriteAllText(answer + ".new", Text(r), new UTF8Encoding(false));
		File.Delete(answer);
		File.Move(answer + ".new", answer);
	}

	// ---- Run diagnostics: the rules, on made-up saves; nothing is written ----
	static bool Refuses(string folder, string install) { try { Guard(folder, install, false); return false; } catch (Refused) { return true; } }
	static List<Entry> Made(params string[] files)
	{
		List<Entry> l = new List<Entry>();
		foreach (string f in files) { string[] p = f.Split('='); Entry x = new Entry(); x.Name = p[0]; x.Hash = p[1]; x.Size = p[1] == "" ? 0 : 10; l.Add(x); }
		return l;
	}
	static string Would(List<Entry> here, List<Entry> cloud) { return Decide(here, cloud, new Dictionary<string, object>()); }
	static void Probe(string answer)
	{
		List<object> bad = new List<object>();
		string docs = Special(Environment.SpecialFolder.MyDocuments), local = Special(Environment.SpecialFolder.LocalApplicationData);
		foreach (string f in new string[] { "C:\\", "D:\\", docs, local, Special(Environment.SpecialFolder.UserProfile), Known(LocalLow), Known(SavedGames), docs + "\\My Games", "C:\\Games\\Harbor", "C:\\Games" })
			if (!Refuses(f.Length > 3 ? f.TrimEnd('\\') : f, "C:\\Games\\Harbor")) bad.Add("folder " + f);
		foreach (string f in new string[] { local + "\\Harbor\\Saves", "C:\\Games\\Harbor\\Saves" }) if (Refuses(f, "C:\\Games\\Harbor")) bad.Add("refuses " + f);
		foreach (string n in new string[] { "../a.sav", "a/../../b", "C:/a", "/a", "a:b", "con", "x/NUL.txt", "a//b", "a. ", "..\\a", "" }) if (Clean(n) != null) bad.Add("name " + n);
		foreach (string n in new string[] { "slot 1/s\u00e4vegame \u30b2\u30fc\u30e0.sav", "a\\b.dat" }) if (Clean(n) == null) bad.Add("refuses name " + n);
		if (Would(Made("a=1"), Made("a=1")) != "same") bad.Add("same");
		if (Would(Made("a=1"), Made("a=2")) != "ask") bad.Add("different, not asked");
		if (Would(Made("a=1", "b=1"), Made("a=1")) != "ask") bad.Add("more files here, not asked");
		if (Would(Made(), Made("a=1")) != "download") bad.Add("empty here");
		if (Would(Made("a=1"), Made()) != "upload") bad.Add("empty cloud");
		if (Would(Made("a="), Made()) != "ask" || Would(Made(), Made("a=")) != "ask") bad.Add("emptied files not noticed");
		if (Would(Made("a\\b=1".Replace('\\', '/')), Made("a\\b=1")) != "same") bad.Add("backslash names");
		if (Would(Made("a=1"), Made("A=1", "a=1")) != "badName") bad.Add("one name twice");
		if (Hit("x/eu07.ini", Patterns("a.txt, eu07.ini")) != true || Hit("Player.log", Patterns("*.sav")) || !Hit("Misc/deep/a.bin", Patterns("Misc/,sts.lvp"))) bad.Add("file filter");
		try { ProbeSync(Path.GetDirectoryName(answer), bad); } catch (Exception e) { bad.Add("stopped: " + e.GetType().Name + " " + e.Message); }
		Dictionary<string, object> r = new Dictionary<string, object>();
		r["bad"] = bad;
		File.WriteAllText(answer, Text(r), new UTF8Encoding(false));
	}

	static int Main(string[] a)
	{
		if (a.Length >= 2 && a[0] == "probe") { loose = a.Length == 3; Probe(a[1]); return 0; }
		if (a.Length != 1) return 2;
		string answer = a[0].Substring(0, a[0].Length - 4) + ".out";
		try
		{
			ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
			ServicePointManager.DefaultConnectionLimit = 12;
			object job = Parse(File.ReadAllText(a[0], Encoding.UTF8));
			if (Str(job, "op") == "sync")
			{
				File.WriteAllText(answer + ".new", Text(Sync(job)), new UTF8Encoding(false));
				File.Delete(answer);
				File.Move(answer + ".new", answer);
				return 0;
			}
			Plan(job, answer);
			return 0;
		}
		catch (Exception e) { File.WriteAllText(answer, "{\"error\":" + Text(e.GetType().Name + ": " + e.Message) + "}", new UTF8Encoding(false)); return 1; }
	}
}
]==]

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
end

local USING = SOURCE:match("^(.-)\n\n%[assembly") .. "\n" -- the other half needs the same ones

--- gpe_saves.exe, compiled when it is missing or from another version -> path | nil
local function helper()
	local la = os.getenv("LOCALAPPDATA")
	local sh = require("itch").shared
	if not la then
		return nil
	end
	local dir = la .. "\\Steam Nativefier"
	local exe, stamp = dir .. "\\gpe_saves.exe", dir .. "\\gpe_saves.version"
	local mark = require("stamp")("backend/cloudsaves.lua", SOURCE, USING, require("cloudsync").SOURCE)
	if sh.read(stamp) == mark and sh.read(exe) then
		return exe
	end
	local csc = require("launcher").csc()
	if not csc then
		return nil
	end
	pcall(function() require("fs").create_directories(dir) end)
	local src, src2, tmp = dir .. "\\gpe_saves.cs", dir .. "\\gpe_sync.cs", dir .. "\\gpe_saves.new.exe"
	if not sh.write(src, SOURCE) or not sh.write(src2, USING .. require("cloudsync").SOURCE) then
		return nil
	end
	os.remove(tmp)
	require("proc").run_wait('"' .. win(csc) .. '" /nologo /target:winexe /optimize+ /r:System.Security.dll /r:System.Web.Extensions.dll /out:"' .. tmp .. '" "' .. src .. '" "' .. src2 .. '"', 60000)
	if not sh.read(tmp) then
		logger:warn("[saves] the helper did not compile")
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

local function file(ext)
	return win(paths.data("cloudsaves")) .. "\\plan." .. ext
end

local function attribute(meta, name)
	local a = type(meta.customAttributes) == "table" and meta.customAttributes[name]
	return type(a) == "table" and type(a.value) == "string" and a.value or ""
end

--- Owned Epic games with cloud saves (base games), from legendary's catalog data.
local function epic_games(only)
	local installed, ours = {}, {}
	for _, e in ipairs(require("stores").records().epic or {}) do
		installed[e.app or e.item or ""] = e.folder
		installed[e.item or ""] = e.folder
	end
	local dir = require("epic").config_dir() .. "\\metadata"
	local out = {}
	local ok, list = pcall(function() return require("fs").list(dir) end)
	for _, f in ipairs(ok and type(list) == "table" and list or {}) do
		local app = tostring(f.name):match("^(.+)%.json$")
		if app and (not only or only[app]) then
			local okj, m = pcall(json.decode, require("itch").shared.read(dir .. "\\" .. f.name) or "")
			local meta = okj and type(m) == "table" and type(m.metadata) == "table" and m.metadata
			local template = meta and attribute(meta, "CloudSaveFolder") or ""
			if template ~= "" and type(meta.mainGameItem) ~= "table" then
				ours = require("epic").folder_of(app)
				out[#out + 1] = {
					id = app, title = m.app_title, template = template, include = attribute(meta, "CloudIncludeList"), exclude = attribute(meta, "CloudExcludeList"),
					install = ours or installed[app] or installed[meta.id or ""] or "",
					by = ours and "us" or (installed[app] or installed[meta.id or ""]) and "launcher" or nil,
				}
			end
		end
	end
	return out
end

--- GOG games: the installed ones, and those asked for by id.
local function gog_games(only)
	local galaxy = require("galaxy")
	local ok, theirs = pcall(galaxy.installed_all)
	theirs = ok and type(theirs) == "table" and theirs or {}
	local out, have = {}, {}
	for _, g in ipairs(require("stores").records().gog or {}) do
		if not only or only[g.id] then
			have[g.id] = true
			out[#out + 1] = { id = g.id, title = g.title, install = g.folder, by = theirs[g.id] and "launcher" or "us" }
		end
	end
	for id in pairs(only or {}) do
		if not have[id] and id:match("^%d+$") then
			out[#out + 1] = { id = id, install = "" }
		end
	end
	return out
end

--- Starts looking. `ids`: json list of Epic app names / GOG product ids, "" = every game known. -> { ok, error?, count? }
function M.look(store, ids)
	if store ~= "epic" and store ~= "gog" then
		return { ok = false, error = "this store has no cloud saves" }
	end
	local only
	if ids and ids ~= "" then
		only = {}
		for _, id in ipairs(json.decode(ids)) do
			only[tostring(id)] = true
		end
	end
	local token, why = require("accounts").access_token(store) -- (renews an old one: the helper only reads it)
	if not token then
		return { ok = false, error = why }
	end
	local games = store == "epic" and epic_games(only) or gog_games(only)
	if #games == 0 then
		return { ok = true, count = 0 }
	end
	local exe = helper()
	if not exe then
		return { ok = false, error = "the helper could not be built" }
	end
	local sh = require("itch").shared
	pcall(function() require("fs").create_directories(paths.data("cloudsaves")) end)
	os.remove(file(store .. ".out"))
	local job = file(store .. ".job")
	if not sh.write(job, json.encode({ store = store, vault = win(require("accounts").vault(store)), games = games })) then
		return { ok = false, error = "could not write the question" }
	end
	if not require("proc").spawn_hidden('"' .. exe .. '" "' .. job .. '"') then
		return { ok = false, error = "the helper did not start" }
	end
	return { ok = true, count = #games }
end

--- Asks GOG what the account has unlocked in these games; the answer comes from `unlocked`. -> true when it asks
function M.unlocks(ids)
	local token = require("accounts").access_token("gog", 300)
	local exe = token and helper()
	if not exe then
		return false, token and "helper" or "signedOut"
	end
	pcall(function() require("fs").create_directories(paths.data("cloudsaves")) end)
	local games = {}
	for _, id in ipairs(ids) do
		games[#games + 1] = { id = id }
	end
	os.remove(file("unlocks.out"))
	return require("itch").shared.write(file("unlocks.job"), json.encode({ op = "unlocks", store = "gog", vault = win(require("accounts").vault("gog")), games = games }))
		and require("proc").spawn_hidden('"' .. exe .. '" "' .. file("unlocks.job") .. '"') and true or false, "helper"
end

--- -> { { id, would, list? } } once the answer is there, else nil
function M.unlocked()
	local text = require("itch").shared.read(file("unlocks.out"))
	if not text then
		return nil
	end
	os.remove(file("unlocks.out"))
	os.remove(file("unlocks.job"))
	local ok, r = pcall(json.decode, text)
	return ok and type(r) == "table" and type(r.games) == "table" and r.games or {}
end

--- Run diagnostics: are the rules kept (wrong folders, wrong names, when to ask)? `loose`: with the guards off, which has to be noticed. { bad = [...] }
function M.probe(loose)
	local exe = helper()
	if not exe then
		return { error = "the helper could not be built" }
	end
	pcall(function() require("fs").create_directories(paths.data("cloudsaves")) end)
	local out = file("probe")
	os.remove(out)
	require("proc").run_wait('"' .. exe .. '" probe "' .. out .. '"' .. (loose and " loose" or ""), 20000)
	local text = require("itch").shared.read(out)
	os.remove(out)
	local r = text and json.decode(text) or { error = "the helper gave no answer" }
	if type(r.bad) == "table" then
		for _, b in ipairs(require("cloudsync").probe(loose)) do
			r.bad[#r.bad + 1] = b
		end
		-- the turn: a start gets it once, and not when files are being placed
		os.remove(file("0-1.turn"))
		if not M.stop("0-1").stopped then
			r.bad[#r.bad + 1] = "a game that starts cannot stop a sync"
		end
		if not loose and M.stop("0-1").stopped then
			r.bad[#r.bad + 1] = "a game may start while its save is being placed"
		end
		os.remove(file("0-1.turn"))
	end
	return r
end

--- Syncs one game (cloudsync.lua decides whether it may, and sets `opts.live`; without it the helper sends nothing anywhere). -> { ok, ticket } | { ok = false, why }; the answer comes from `synced`.
local count = 0
function M.sync(game, opts)
	if not opts.dry then
		local token, why = require("accounts").access_token(game.store, 900) -- a sync of large saves takes minutes: never begin with a sign-in that is about to end
		if not token then
			return { ok = false, why = why == "revoked" and "signedOut" or why or "signedOut" }
		end
	end
	local meta = game.store == "epic" and epic_games({ [game.id] = true })[1] or { id = game.id }
	if game.store == "epic" and not meta.template then
		return { ok = false, why = "noCloud" }
	end
	meta.install = game.install
	local exe, setup = helper(), require("savecopies").setup()
	if not exe or not setup then
		return { ok = false, why = "noHelper" }
	end
	pcall(function() require("fs").create_directories(paths.data("cloudsaves")) end)
	count = count + 1
	local ticket = string.format("%d-%d", os.time(), count)
	local job = file(ticket .. ".job")
	setup.op, setup.live, setup.store, setup.game1, setup.game, setup.vault = "sync", opts.live == true, game.store, meta, tostring(opts.title or meta.title or "Game"), win(require("accounts").vault(game.store))
	setup.installs, setup.playing, setup.cap = { game.install }, opts.playing == true, tonumber(opts.cap) or 0
	setup.turn = file(ticket .. ".turn")
	setup.pick, setup.facts = tostring(opts.pick or ""), tostring(opts.facts or "")
	setup.state, setup.work = win(paths.data("cloudsaves")) .. "\\state", win(paths.data("cloudsaves")) .. "\\work"
	if opts.dry and require("itch").shared.write(job, json.encode(setup)) then
		require("proc").run_wait('"' .. exe .. '" "' .. job .. '"', 20000)
		return { ok = true, ticket = ticket }
	end
	if not require("itch").shared.write(job, json.encode(setup)) or not require("proc").spawn_hidden('"' .. exe .. '" "' .. job .. '"') then
		return { ok = false, why = "noHelper" }
	end
	return { ok = true, ticket = ticket }
end

--- The game wants to start: from now on this sync may not put files into its save folder. { stopped = false }: it is doing so right now (a
--- moment's work on this PC, nothing is loaded any more), so the start has to wait for the answer. Whoever makes the file first has the turn.
function M.stop(ticket)
	if not tostring(ticket):match("^%d+%-%d+$") then
		return { stopped = true }
	end
	local turn = file(ticket .. ".turn")
	local mine = turn .. ".start"
	if not require("itch").shared.write(mine, "start") then
		return { stopped = false }
	end
	local ok = os.rename(mine, turn) -- (fails when it is there already)
	os.remove(mine)
	return { stopped = ok == true }
end

--- The answer of a sync: { done = false } until it is there (then it is gone).
function M.synced(ticket)
	if not tostring(ticket):match("^%d+%-%d+$") then
		return { done = true, ok = false, why = "failed" }
	end
	local text = require("itch").shared.read(file(ticket .. ".out"))
	if not text then
		return { done = false }
	end
	os.remove(file(ticket .. ".out"))
	os.remove(file(ticket .. ".job"))
	os.remove(file(ticket .. ".turn"))
	local ok, r = pcall(json.decode, text)
	r = ok and type(r) == "table" and r or { ok = false, why = "failed" }
	r.done = true
	return r
end

--- What `look` found: { done = false } | { done = true, games = [...], error? }
function M.found(store)
	local text = require("itch").shared.read(file((store == "gog" and "gog" or "epic") .. ".out"))
	if not text then
		return { done = false }
	end
	local ok, r = pcall(json.decode, text)
	if not ok or type(r) ~= "table" then
		return { done = true, error = "the answer cannot be read" }
	end
	r.done = true
	return r
end

return M
