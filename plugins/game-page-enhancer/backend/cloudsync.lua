--[[
	Cloud saves, the part that syncs one game. The C# below is compiled into gpe_saves.exe together with the one in cloudsaves.lua.

	- It never writes to a save folder. It talks to the store and works in a folder of its own; gpe_keep.exe (savecopies.lua, no network
	  code) makes the checked copies and puts a save in place, with the same steps as "Earlier saves".
	- What both sides held after the last good sync is remembered per account (`cloudsaves/state`). Only one side changed since: it goes to the
	  other. Both changed, nothing remembered, or the winner looks damaged: the user is asked, with the facts of both and no advice.
	- Contents decide, dates never. Before anything is replaced, here or in the cloud, a checked copy of it exists on this PC.
	- An upload counts only after it was read back. Epic keeps every upload as a version of its own: the list of a version goes last, so
	  one that was cut off is never taken for a save. GOG has one set of files that is overwritten one by one: a note beside them says
	  "being written" until all of them were read back.

	`LIVE` false: the helper talks to nothing but a stand-in on this PC (tests), whatever asks it to.
]]

local json = require("json")
local paths = require("paths")
local Store = require("store")

local M = {}

local LIVE = true -- (since 2026-12-23, after the tests with the real Epic and GOG on throwaway saves); every game is off until the user turns it on

M.SOURCE = [==[
static partial class Saves
{
	// ---- tests: only with a stand-in for the store, and copies in a folder that carries a `.test` file ----
	static List<string> weak = new List<string>(); // protections switched off, to prove that the tests notice
	static string stop = "", hold = "";
	static bool live;
	static bool Weak(string k) { return weak.Contains(k); }
	static void Step(string name)
	{
		if (hold.StartsWith(name + "|"))
		{
			string f = hold.Substring(name.Length + 1);
			File.WriteAllText(f, name);
			for (int n = 0; n < 400 && File.Exists(f); n++) Thread.Sleep(50);
		}
		if (name == stop) { Process.GetCurrentProcess().Kill(); Thread.Sleep(5000); }
	}

	static Dictionary<string, object> Map(params object[] kv) { Dictionary<string, object> d = new Dictionary<string, object>(); for (int i = 0; i < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1]; return d; }
	static bool Yes(object o, params string[] path) { return true.Equals(At(o, path)); }
	static long Num(object o, params string[] path) { long n; return long.TryParse(Str(o, path), out n) ? n : 0; }
	static List<string> Strs(object o, params string[] path) { List<string> l = new List<string>(); foreach (object x in Arr(o, path)) if (x is string) l.Add((string)x); return l; }
	static byte[] Utf(string s) { return new UTF8Encoding(false).GetBytes(s); }
	static string Under(string dir, string rel) { return dir + "\\" + rel.Replace('/', '\\'); }
	static string Sha2(byte[] b) { using (SHA256 h = SHA256.Create()) return Hex(h.ComputeHash(b)); }
	static string Md5(byte[] b) { using (MD5 h = MD5.Create()) return Hex(h.ComputeHash(b)); }

	static void WriteNew(string path, byte[] b)
	{
		Directory.CreateDirectory(Wide(Path.GetDirectoryName(path)));
		using (FileStream s = new FileStream(Wide(path), FileMode.Create, FileAccess.Write, FileShare.None)) { s.Write(b, 0, b.Length); s.Flush(true); }
	}

	// ---- one place: a save folder and its part of the cloud ----
	class Place
	{
		public string Name, Folder, Act = "";
		public List<Entry> Here, Cloud = new List<Entry>(), Base; // Base null = nothing remembered
		public string Copy = "";     // the checked copy of this PC's save, what an upload is read from
		public string Staged = "";   // the cloud's save, downloaded and checked
	}

	static Dictionary<string, Entry> ByName(List<Entry> l)
	{
		Dictionary<string, Entry> d = new Dictionary<string, Entry>(StringComparer.OrdinalIgnoreCase);
		foreach (Entry x in l) d[x.Name] = x;
		return d;
	}
	static bool SameSet(List<Entry> a, List<Entry> b)
	{
		if (a == null || b == null || a.Count != b.Count) return false;
		Dictionary<string, Entry> d = ByName(b);
		Entry y;
		foreach (Entry x in a) if (!d.TryGetValue(x.Name, out y) || x.Hash == null || x.Hash != y.Hash) return false;
		return true;
	}
	/// The side that would win has far less in it than the last good sync had.
	static bool Damaged(List<Entry> win, List<Entry> was)
	{
		if (Weak("damaged") || Blank(was)) return false;
		if (Blank(win)) return true;
		long a = 0, b = 0;
		Dictionary<string, Entry> d = ByName(win);
		Entry y;
		foreach (Entry x in win) a += x.Size;
		foreach (Entry x in was) { b += x.Size; if (x.Size > 0 && d.TryGetValue(x.Name, out y) && y.Size == 0) return true; }
		return win.Count * 2 < was.Count || a * 2 < b;
	}
	static DateTime Newest(List<Entry> l) { DateTime t = DateTime.MinValue; foreach (Entry x in l) if (x.At > t) t = x.At; return t; }

	/// "nothing" | "remember" | "upload" | "download" | "ask"
	static string Judge(List<Entry> here, List<Entry> cloud, List<Entry> was)
	{
		if (here.Count == 0 && cloud.Count == 0) return "nothing";
		if (SameSet(here, cloud)) return SameSet(here, was) ? "nothing" : "remember";
		if (Weak("dates")) return Newest(here) > Newest(cloud) ? "upload" : "download"; // how others do it
		if (was == null)
		{
			if (here.Count == 0) return Blank(cloud) ? "ask" : "download";
			if (cloud.Count == 0) return Blank(here) ? "ask" : "upload";
			return "ask";
		}
		if (SameSet(cloud, was)) return Damaged(here, was) ? "ask" : "upload";
		if (SameSet(here, was)) return Damaged(cloud, was) ? "ask" : "download";
		return Weak("both") ? "upload" : "ask";
	}

	/// Names from a cloud: one form, none that leaves the folder, none twice; what the store's own filter leaves out is not a save.
	static List<Entry> Tidy(List<Entry> l, List<string> inc, List<string> exc)
	{
		List<Entry> o = new List<Entry>();
		HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
		foreach (Entry x in l)
		{
			string n = Weak("names") ? x.Name : Clean(x.Name);
			if (n == null || !seen.Add(n)) throw new Refused("badName");
			x.Name = n;
			if (Weak("filter") || Wanted(n, inc, exc)) o.Add(x);
		}
		return o;
	}

	// ---- what is remembered: one file per game and account; not readable, or of another account = nothing is remembered ----
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool MoveFileExW(string a, string b, uint flags);
	static string state = "";
	static Dictionary<string, object> memo = new Dictionary<string, object>();
	static void ReadMemo(string dir, string store, string id, string account)
	{
		state = dir + "\\" + store + "-" + Regex.Replace(id, "[^A-Za-z0-9_-]", "_") + "-" + (Weak("account") ? "any" : Sha1(Utf(account)).Substring(0, 12)) + ".json";
		memo = Map("v", 1, "store", store, "id", id, "account", account, "places", new Dictionary<string, object>());
		try
		{
			string t = File.ReadAllText(state, Encoding.UTF8);
			string body = t.Substring(t.IndexOf('\n') + 1);
			if (t.Substring(0, t.IndexOf('\n')) != Sha1(Utf(body)) && !Weak("sum")) return;
			Dictionary<string, object> m = Parse(body) as Dictionary<string, object>;
			if (m == null || Num(m, "v") != 1 || Str(m, "id") != id || Str(m, "account") != account && !Weak("account") || !(At(m, "places") is Dictionary<string, object>)) return;
			memo = m;
		}
		catch (Exception) { }
	}
	static void SaveMemo()
	{
		string body = Text(memo);
		WriteNew(state + ".new", Utf(Sha1(Utf(body)) + "\n" + body));
		// a virus scanner or a backup program can hold either file for a moment
		for (int n = 0; !MoveFileExW(Wide(state + ".new"), Wide(state), 9); n++) { if (n >= 20) { what = state; throw new Refused("noAccess"); } Thread.Sleep(100); }
	}
	static Dictionary<string, object> Places() { return (Dictionary<string, object>)memo["places"]; }
	static List<Entry> Remembered(Place p, string filter)
	{
		object o = At(memo, "places", p.Name);
		// another folder or another file filter: what was remembered is about something else
		if (o == null || !(At(o, "files") is object[]) || !Str(o, "folder").Equals(p.Folder, StringComparison.OrdinalIgnoreCase) || Str(o, "filter") != filter) return null;
		List<Entry> l = new List<Entry>();
		foreach (object f in Arr(o, "files")) { Entry x = new Entry(); x.Name = Str(f, "p"); x.Size = Num(f, "s"); x.Hash = Str(f, "h"); x.Token = Str(f, "t"); l.Add(x); }
		return l;
	}
	static void Remember(Place p, string filter, List<Entry> l)
	{
		List<object> files = new List<object>();
		foreach (Entry x in l) files.Add(Map("p", x.Name, "s", x.Size, "h", x.Hash, "t", x.Token ?? ""));
		Places()[p.Name] = Map("folder", p.Folder, "filter", filter, "files", files.ToArray());
		SaveMemo();
		p.Base = l;
	}

	// ---- sending ----
	static byte[] Send(string method, string url, string token, byte[] body, string type, params string[] headers)
	{
		if (test != "" && url.StartsWith("https://")) url = test + "/" + url.Substring(8);
		if (test != "" ? !url.StartsWith("http://127.0.0.1:") : !live || !url.StartsWith("https://")) throw new Refused("notYet");
		for (int n = 0; ; n++)
		{
			try
			{
				HttpWebRequest q = (HttpWebRequest)WebRequest.Create(url);
				q.Method = method;
				q.Timeout = q.ReadWriteTimeout = 60000;
				q.UserAgent = "SteamNativefier";
				q.AllowAutoRedirect = false;
				q.ServicePoint.Expect100Continue = false;
				if (type != "") q.ContentType = type;
				if (token != null) q.Headers["Authorization"] = "Bearer " + token;
				for (int i = 0; i < headers.Length; i += 2) q.Headers[headers[i]] = headers[i + 1];
				if (body != null) { q.ContentLength = body.Length; using (Stream s = q.GetRequestStream()) s.Write(body, 0, body.Length); }
				using (HttpWebResponse r = (HttpWebResponse)q.GetResponse())
				using (Stream s = r.GetResponseStream())
				using (MemoryStream m = new MemoryStream())
				{
					s.CopyTo(m);
					if ((int)r.StatusCode >= 300) throw new Refused("odd");
					return m.ToArray();
				}
			}
			catch (WebException e)
			{
				int s = Status(e);
				if (s == 413 || s == 507) throw new Refused("cloudFull");
				if (s > 0 && s < 500 || n >= 2) throw;
				Thread.Sleep(500 * (n + 1));
			}
		}
	}

	abstract class Cloud
	{
		public List<Place> Places;
		public List<string> Inc, Exc;
		public string Stage, Token = "", Key;
		public bool Unfinished, Hidden;
		public abstract void Read();                       // fills Place.Cloud; Token: one word for the whole state of this game's cloud
		public abstract string Look();                     // the same word, asked again
		public abstract void Fetch(Place p, string into);  // the files of Place.Cloud, each one checked
		public abstract void Upload(Place p);              // Place.Here from Place.Copy; returns only after reading it back
		public virtual void Settled() { }                  // both sides hold the same now
	}

	// ---- Epic: every upload is a version of its own ----
	class Epic : Cloud
	{
		public string App, Account;
		Dictionary<string, object> files;
		string top = "";
		List<string> whole = new List<string>();
		Dictionary<string, List<Entry>> read = new Dictionary<string, List<Entry>>();

		Dictionary<string, object> List()
		{
			Dictionary<string, object> f = At(Parse(Encoding.UTF8.GetString(Get(EpicHost + Account + "/" + Uri.EscapeDataString(App) + "/", Key))), "files") as Dictionary<string, object>;
			if (f == null) { if (Weak("odd")) return new Dictionary<string, object>(); throw new Refused("odd"); }
			return f;
		}
		static string TokenOf(Dictionary<string, object> f) { List<string> k = new List<string>(f.Keys); k.Sort(string.CompareOrdinal); return Sha1(Utf(string.Join("\n", k.ToArray()))); }
		static string Version(string key) { return key.Substring(key.LastIndexOf('/') + 1).Replace(".manifest", ""); }
		static List<string> Dated(Dictionary<string, object> f)
		{
			List<string> l = new List<string>();
			foreach (string k in f.Keys) if (k.EndsWith(".manifest", StringComparison.OrdinalIgnoreCase)) l.Add(k);
			l.Sort(delegate(string a, string b) { return string.CompareOrdinal(Version(b), Version(a)); });
			return l;
		}
		/// The files of one version, null when a part of it is missing or damaged.
		List<Entry> Load(string key)
		{
			List<Entry> l;
			string v = Version(key);
			if (read.TryGetValue(v, out l)) return l;
			DateTime at;
			if (!DateTime.TryParseExact(v, "yyyy.MM.dd-HH.mm.ss", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out at)) at = DateTime.MinValue;
			List<string> chunks = new List<string>();
			try { l = Manifest(Get(Str(files[key], "readLink"), null), at, chunks); }
			catch (WebException) { throw; }
			catch (Exception) { read[v] = null; return null; }
			Dictionary<string, string> have = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
			foreach (string f in files.Keys) have[f.Substring(f.LastIndexOf('/') + 1)] = f;
			foreach (string c in chunks) if (!have.ContainsKey(c) && !Weak("whole")) { read[v] = null; return null; }
			foreach (Entry x in l) foreach (Piece p in x.Pieces) { string f; p.Key = have.TryGetValue(p.Chunk, out f) ? f : ""; }
			read[v] = l = Tidy(l, Inc, Exc);
			return l;
		}
		public override void Read()
		{
			files = List();
			Token = TokenOf(files);
			read.Clear(); whole.Clear(); top = "";
			List<string> dated = Dated(files), seen = Strs(memo, "seen");
			foreach (string k in dated)
			{
				if (top != "" && seen.Contains(Version(k))) continue;
				if (top != "" && !memo.ContainsKey("seen")) break; // first time: older versions are history
				List<Entry> l = Load(k);
				if (l == null) continue;
				whole.Add(Version(k));
				if (top == "") { top = k; Places[0].Cloud = l; }
			}
			if (dated.Count > 0 && top == "") throw new Refused("cloudDamaged");
			// the one on top is ours or was seen before, and below it is one we never saw: another PC uploaded at the same moment, or its clock is
			// behind, and its save is covered
			if (top != "" && memo.ContainsKey("seen") && (Version(top) == Str(memo, "ours") || seen.Contains(Version(top))) && !Weak("hidden"))
				foreach (string v in whole)
				{
					if (v == Version(top) || SameSet(read[v], read[Version(top)]) || SameSet(read[v], Places[0].Base) || SameSet(read[v], Places[0].Here)) continue;
					Hidden = true;
					Places[0].Cloud = read[v];
					break;
				}
		}
		public List<Entry> Top() { return read[Version(top)]; }
		public override string Look() { return TokenOf(List()); }
		public override void Settled()
		{
			// every whole version there is was seen; one that is not whole may still be on its way
			List<string> seen = Strs(memo, "seen"), now = new List<string>();
			foreach (string k in Dated(files)) if (whole.Contains(Version(k)) || seen.Contains(Version(k)) || !memo.ContainsKey("seen") && string.CompareOrdinal(Version(k), top == "" ? "" : Version(top)) < 0) now.Add(Version(k));
			memo["seen"] = now.ToArray();
		}

		byte[] Chunk(string key)
		{
			if (key == "") throw new Refused("cloudDamaged");
			byte[] b = Get(Str(files[key], "readLink"), null);
			if (b.Length < 66 || BitConverter.ToUInt32(b, 0) != 0xB1FE3AA2) throw new Refused("cloudDamaged");
			int head = BitConverter.ToInt32(b, 8), size = BitConverter.ToInt32(b, 12);
			if (head < 62 || head > b.Length || size != b.Length - head || (b[40] & 2) != 0) throw new Refused("cloudDamaged");
			byte[] data = new byte[size];
			Buffer.BlockCopy(b, head, data, 0, size);
			try { if ((b[40] & 1) != 0) data = Unpack(data, true); } catch (Exception) { throw new Refused("cloudDamaged"); }
			byte[] sha = new byte[20];
			Buffer.BlockCopy(b, 41, sha, 0, 20);
			if ((b[61] & 2) != 0 && Sha1(data) != Hex(sha) && !Weak("verify")) throw new Refused("cloudDamaged");
			return data;
		}
		public override void Fetch(Place p, string into)
		{
			string last = null; byte[] data = null;
			foreach (Entry x in p.Cloud.ToArray())
			{
				string to = Under(into, x.Name);
				Directory.CreateDirectory(Wide(Path.GetDirectoryName(to)));
				using (SHA1 one = SHA1.Create())
				using (SHA256 two = SHA256.Create())
				{
					long size = 0;
					using (FileStream s = new FileStream(Wide(to), FileMode.Create, FileAccess.Write, FileShare.None))
					{
						foreach (Piece c in x.Pieces)
						{
							if (last != c.Key)
								try { data = Chunk(c.Key); last = c.Key; }
								catch (WebException) { if (!Weak("partial")) throw; data = new byte[0]; last = null; }
								catch (Refused) { if (!Weak("verify")) throw; data = new byte[0]; last = null; }
							if (c.Off + c.Len > data.Length) { if (!Weak("verify")) throw new Refused("cloudDamaged"); continue; }
							s.Write(data, (int)c.Off, (int)c.Len);
							one.TransformBlock(data, (int)c.Off, (int)c.Len, null, 0); two.TransformBlock(data, (int)c.Off, (int)c.Len, null, 0);
							size += c.Len;
						}
						s.Flush(true);
					}
					one.TransformFinalBlock(new byte[0], 0, 0); two.TransformFinalBlock(new byte[0], 0, 0);
					if (Hex(one.Hash) != x.Hash && !Weak("verify")) throw new Refused("cloudDamaged");
					x.Two = Hex(two.Hash); x.Size = size;
				}
				Step("sync-got-file");
			}
		}

		static ulong[] table;
		static ulong Rolling(byte[] b)
		{
			if (table == null)
			{
				ulong[] t = new ulong[256];
				for (int i = 0; i < 256; i++) { ulong v = (ulong)i; for (int k = 0; k < 8; k++) v = (v & 1) != 0 ? (v >> 1) ^ 0xC96C5795D7870F42UL : v >> 1; t[i] = v; }
				table = t;
			}
			ulong h = 0;
			for (int i = 0; i < b.Length; i++) h = ((h << 1) | (h >> 63)) ^ table[b[i]];
			return h;
		}
		static byte[] Pack(byte[] b)
		{
			using (MemoryStream o = new MemoryStream())
			{
				o.WriteByte(0x78); o.WriteByte(0x9C);
				using (DeflateStream z = new DeflateStream(o, CompressionMode.Compress, true)) z.Write(b, 0, b.Length);
				uint x = 1, y = 0;
				for (int i = 0; i < b.Length; i++) { x = (x + b[i]) % 65521; y = (y + x) % 65521; }
				o.WriteByte((byte)(y >> 8)); o.WriteByte((byte)y); o.WriteByte((byte)(x >> 8)); o.WriteByte((byte)x);
				return o.ToArray();
			}
		}
		static void FText(BinaryWriter w, string s)
		{
			if (s == "") { w.Write(0); return; }
			bool plain = true;
			foreach (char c in s) if (c > 126) plain = false;
			if (plain) { w.Write(s.Length + 1); w.Write(Encoding.ASCII.GetBytes(s)); w.Write((byte)0); }
			else { w.Write(-(s.Length + 1)); w.Write(Encoding.Unicode.GetBytes(s)); w.Write((short)0); }
		}
		/// A block that starts with its own length.
		static byte[] Block(Action<BinaryWriter> fill)
		{
			using (MemoryStream m = new MemoryStream())
			using (BinaryWriter w = new BinaryWriter(m))
			{
				w.Write(0); fill(w); w.Flush();
				m.Position = 0; w.Write((int)m.Length); w.Flush();
				return m.ToArray();
			}
		}
		class Bit { public byte[] Id; public ulong Roll; public byte[] Sha; public byte Group; public long Size; public string Name; }

		/// The save as Epic's launcher stores it: pieces of 1 MB and a list. Returns the names, the list last; the files are in `dir`.
		List<string> Build(Place p, string version, string template, string dir)
		{
			const int Window = 1 << 20;
			List<Bit> bits = new List<Bit>();
			List<string> names = new List<string>();
			byte[] window = new byte[Window];
			int used = 0;
			byte[] id = Guid.NewGuid().ToByteArray();
			Action close = delegate()
			{
				Array.Clear(window, used, Window - used);
				Bit c = new Bit();
				c.Id = id; c.Roll = Rolling(window); c.Group = (byte)(Crc(id) % 100);
				using (SHA1 h = SHA1.Create()) c.Sha = h.ComputeHash(window);
				byte[] z = Pack(window);
				using (MemoryStream m = new MemoryStream())
				using (BinaryWriter w = new BinaryWriter(m))
				{
					w.Write(0xB1FE3AA2); w.Write(3); w.Write(66); w.Write(z.Length); w.Write(id); w.Write(c.Roll); w.Write((byte)1); w.Write(c.Sha); w.Write((byte)3); w.Write(Window); w.Write(z); w.Flush();
					c.Size = m.Length;
					c.Name = "ChunksV4/" + c.Group.ToString("00") + "/" + c.Roll.ToString("X16") + "_";
					for (int i = 0; i < 16; i += 4) c.Name += BitConverter.ToUInt32(id, i).ToString("X8");
					c.Name += ".chunk";
					WriteNew(Under(dir, c.Name), m.ToArray());
				}
				bits.Add(c); names.Add(c.Name);
				id = Guid.NewGuid().ToByteArray(); used = 0;
			};
			List<Entry> all = new List<Entry>(p.Here);
			all.Sort(delegate(Entry a, Entry b) { return string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase); });
			List<List<object[]>> parts = new List<List<object[]>>();
			foreach (Entry x in all)
			{
				List<object[]> l = new List<object[]>();
				using (SHA1 h = SHA1.Create())
				using (FileStream s = new FileStream(Wide(Under(p.Copy, x.Name)), FileMode.Open, FileAccess.Read, FileShare.Read))
				{
					long left = s.Length;
					while (left > 0)
					{
						int want = (int)Math.Min(left, Window - used), got = 0;
						while (got < want) { int n = s.Read(window, used + got, want - got); if (n <= 0) throw new Refused("busy"); got += n; }
						h.TransformBlock(window, used, want, null, 0);
						l.Add(new object[] { id, used, want });
						used += want; left -= want;
						if (used == Window) close();
					}
					h.TransformFinalBlock(new byte[0], 0, 0);
					if (Hex(h.Hash) != x.Hash && !Weak("compared")) throw new Refused("busy"); // not what was compared
				}
				parts.Add(l);
			}
			if (used > 0) close();
			byte[] meta = Block(delegate(BinaryWriter w)
			{
				w.Write((byte)0); w.Write(18); w.Write((byte)0); w.Write(0);
				FText(w, App + Account); FText(w, version); FText(w, ""); FText(w, ""); w.Write(0); FText(w, ""); FText(w, ""); FText(w, "");
			});
			byte[] chunks = Block(delegate(BinaryWriter w)
			{
				w.Write((byte)0); w.Write(bits.Count);
				foreach (Bit c in bits) w.Write(c.Id);
				foreach (Bit c in bits) w.Write(c.Roll);
				foreach (Bit c in bits) w.Write(c.Sha);
				foreach (Bit c in bits) w.Write(c.Group);
				foreach (Bit c in bits) w.Write(Window);
				foreach (Bit c in bits) w.Write(c.Size);
			});
			byte[] list = Block(delegate(BinaryWriter w)
			{
				w.Write((byte)0); w.Write(all.Count);
				foreach (Entry x in all) FText(w, x.Name);
				foreach (Entry x in all) FText(w, "");
				foreach (Entry x in all) for (int i = 0; i < 40; i += 2) w.Write(Convert.ToByte(x.Hash.Substring(i, 2), 16));
				foreach (Entry x in all) w.Write((byte)0);
				foreach (Entry x in all) w.Write(0);
				foreach (List<object[]> l in parts) { w.Write(l.Count); foreach (object[] c in l) { w.Write(28); w.Write((byte[])c[0]); w.Write((int)c[1]); w.Write((int)c[2]); } }
			});
			byte[] own = Block(delegate(BinaryWriter w) { w.Write((byte)0); w.Write(1); FText(w, "CloudSaveFolder"); FText(w, template); });
			byte[] body = new byte[meta.Length + chunks.Length + list.Length + own.Length];
			int at = 0;
			foreach (byte[] b in new byte[][] { meta, chunks, list, own }) { Buffer.BlockCopy(b, 0, body, at, b.Length); at += b.Length; }
			byte[] packed = Pack(body);
			using (MemoryStream m = new MemoryStream())
			using (BinaryWriter w = new BinaryWriter(m))
			{
				w.Write(0x44BEC00C); w.Write(41); w.Write(body.Length); w.Write(packed.Length);
				using (SHA1 h = SHA1.Create()) w.Write(h.ComputeHash(body));
				w.Write((byte)1); w.Write(18); w.Write(packed); w.Flush();
				WriteNew(Under(dir, "manifests/" + version + ".manifest"), m.ToArray());
			}
			names.Add("manifests/" + version + ".manifest");
			return names;
		}
		public string Template = "";

		public override void Upload(Place p)
		{
			// the newest one is found by its name, so ours has to sort after all others, whatever the clocks say
			DateTime at = DateTime.UtcNow, other;
			List<string> dated = Dated(files), before = new List<string>();
			foreach (string k in dated)
			{
				before.Add(Version(k));
				if (!Weak("clock") && DateTime.TryParseExact(Version(k), "yyyy.MM.dd-HH.mm.ss", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out other) && other >= at) at = other.AddSeconds(1);
			}
			string version = at.ToString("yyyy.MM.dd-HH.mm.ss", CultureInfo.InvariantCulture), dir = Stage + "\\out";
			if (before.Contains(version)) throw new Refused("cloudChanged");
			List<string> names = Build(p, version, Template, dir);
			if (Weak("order")) names.Reverse();
			// written down first: a version we never saw under this one is somebody else's, not an old one
			Settled();
			memo["ours"] = version;
			SaveMemo();
			Step("sync-before-recheck");
			if (!Weak("recheck") && Look() != Token) throw new Refused("cloudChanged");
			Step("sync-rechecked");
			object links = At(Parse(Encoding.UTF8.GetString(Send("POST", EpicHost + Account + "/" + Uri.EscapeDataString(App) + "/", Key, Utf(Text(Map("files", names))), "application/json"))), "files");
			foreach (string n in names)
			{
				string to = "";
				Dictionary<string, object> d = links as Dictionary<string, object>;
				if (d != null) foreach (string k in d.Keys) if (k == n || k.EndsWith("/" + n, StringComparison.OrdinalIgnoreCase)) to = Str(d[k], "writeLink");
				if (to == "") throw new Refused("odd");
				Send("PUT", to, null, File.ReadAllBytes(Wide(Under(dir, n))), "");
				Step("sync-sent-file");
			}
			Step("sync-sent");
			if (Weak("readback")) { files = List(); return; }
			for (int tries = 0; ; tries++)
			{
				files = List();
				read.Clear();
				string mine = "";
				foreach (string k in Dated(files)) if (Version(k) == version) mine = k;
				List<Entry> l = mine == "" ? null : Load(mine);
				if (l != null && SameSet(l, p.Here))
				{
					Place check = new Place(); check.Cloud = l;
					Fetch(check, Stage + "\\back"); // every byte, not only the list
					whole.Add(version);
					top = mine;
					Token = TokenOf(files);
					foreach (string k in Dated(files)) if (Version(k) != version && !before.Contains(Version(k)) && !Weak("hidden")) throw new Refused("cloudChanged");
					return;
				}
				if (tries >= 3) throw new Refused("uploadFailed");
				Thread.Sleep(700 * (tries + 1));
			}
		}
	}

	// ---- GOG: one set of files ----
	const string Gone = "aadd86936a80ee8a369579c3926f1b3c"; // an emptied file: how GOG marks a deleted one
	const string Note = "steam-nativefier/"; // beside the saves, not in any place of the game
	const long Quota = 200L << 20;

	static byte[] Unzip(byte[] b)
	{
		if (b.Length < 2 || b[0] != 0x1f || b[1] != 0x8b) return b;
		byte[] o;
		try { o = Unpack(b, false); } catch (Exception) { throw new Refused("cloudDamaged"); }
		if (!Weak("verify") && (b.Length < 18 || BitConverter.ToUInt32(b, b.Length - 4) != (uint)o.Length || BitConverter.ToUInt32(b, b.Length - 8) != Crc(o))) throw new Refused("cloudDamaged"); // cut off: .NET does not say so
		return o;
	}
	static byte[] Zip(byte[] b)
	{
		using (MemoryStream o = new MemoryStream()) { using (GZipStream z = new GZipStream(o, CompressionMode.Compress, true)) z.Write(b, 0, b.Length); return b.Length == 0 && o.Length == 0 ? new byte[] { 0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0xff, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0 } : o.ToArray(); }
	}

	class Gog : Cloud
	{
		public string User, Client;
		class Raw { public string Name, Hash, At; public long Bytes; public string Token { get { return Hash + "|" + At; } } }
		List<Raw> all;
		string Url(string name) { return "https://cloudstorage.gog.com/v1/" + User + "/" + Client + "/" + string.Join("/", Array.ConvertAll(name.Split('/'), new Converter<string, string>(Uri.EscapeDataString))); }
		List<Raw> List()
		{
			object[] l;
			try { l = Parse(Encoding.UTF8.GetString(Get("https://cloudstorage.gog.com/v1/" + User + "/" + Client, Key))) as object[]; }
			catch (WebException e) { if (Status(e) == 404) return new List<Raw>(); throw; }
			catch (ArgumentException) { throw new Refused("odd"); }
			if (l == null) { if (Weak("odd")) return new List<Raw>(); throw new Refused("odd"); }
			List<Raw> o = new List<Raw>();
			foreach (object f in l)
			{
				Raw r = new Raw();
				r.Name = Str(f, "name"); r.Hash = Str(f, "hash"); r.At = Str(f, "last_modified"); r.Bytes = Num(f, "bytes");
				if (r.Name == "" || r.Hash == "") throw new Refused("odd");
				if (r.Hash != Gone) o.Add(r);
			}
			return o;
		}
		static string TokenOf(List<Raw> l)
		{
			List<string> k = new List<string>();
			foreach (Raw r in l) if (!r.Name.StartsWith(Note)) k.Add(r.Name + "|" + r.Token);
			k.Sort(string.CompareOrdinal);
			return Sha1(Utf(string.Join("\n", k.ToArray())));
		}
		public override string Look() { return TokenOf(List()); }
		static string Plain(Raw r) { return Weak("names") ? r.Name : r.Name.Replace('\\', '/'); }
		static bool In(Raw r, Place p) { return Plain(r).StartsWith(p.Name + "/", StringComparison.OrdinalIgnoreCase); }
		string Kept(Place p, Entry x) { return Stage + "\\read-" + Places.IndexOf(p) + "\\" + Sha1(Utf(x.Url)); }

		void Get1(Place p, Entry x)
		{
			byte[] b = Unzip(Get(Url(x.Url), Key));
			string h = Sha1(b);
			if (x.Hash != null && x.Hash != h && !Weak("verify")) throw new Refused("cloudDamaged");
			x.Hash = h; x.Size = b.Length; x.Two = Sha2(b);
			WriteNew(Kept(p, x), b);
			Step("sync-got-file");
		}
		public override void Read()
		{
			all = List();
			Token = TokenOf(all);
			foreach (Place p in Places)
			{
				Dictionary<string, Entry> was = ByName(p.Base ?? new List<Entry>());
				List<Entry> l = new List<Entry>();
				foreach (Raw r in all)
				{
					if (!In(r, p)) continue;
					Entry x = new Entry(), y;
					x.Name = Plain(r).Substring(p.Name.Length + 1); x.Url = r.Name; x.Token = r.Token; x.Packed = r.Bytes;
					DateTimeOffset d;
					if (DateTimeOffset.TryParse(r.At, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out d)) x.At = d.UtcDateTime;
					if (was.TryGetValue(x.Name, out y) && y.Token == x.Token) { x.Hash = y.Hash; x.Size = y.Size; } // read and checked before, not touched since
					l.Add(x);
				}
				p.Cloud = Tidy(l, Inc, Exc);
				foreach (Entry x in p.Cloud.ToArray()) if (x.Hash == null) try { Get1(p, x); } catch (WebException) { if (!Weak("partial")) throw; p.Cloud.Remove(x); }
				Unfinished |= !Settle(p);
			}
			if (!Weak("recheck") && Look() != Token) throw new Refused("cloudChanged"); // written to while it was read: half of each
		}
		/// An upload that was cut off leaves some new and some old files. Ours: everything there is known, so the cloud still counts as what it was
		/// before. Somebody else's: not a save anyone made.
		bool Settle(Place p)
		{
			if (Weak("note")) return true;
			Raw n = all.Find(delegate(Raw r) { return r.Name == Note + p.Name + ".json"; });
			if (n == null) return true;
			object o;
			try { o = Parse(Encoding.UTF8.GetString(Unzip(Get(Url(n.Name), Key)))); } catch (WebException) { throw; } catch (Exception) { return true; }
			if (Str(o, "state") != "writing") return true;
			Dictionary<string, object> want = At(o, "files") as Dictionary<string, object> ?? new Dictionary<string, object>();
			bool done = want.Count == p.Cloud.Count;
			foreach (Entry x in p.Cloud) if (Str(want, x.Name) != x.Hash) done = false;
			if (done || SameSet(p.Cloud, p.Here) || SameSet(p.Cloud, p.Base)) return true; // all of it arrived, only the last word is missing
			object up = At(memo, "up", p.Name);
			if (up == null || p.Base == null || Str(up, "note") != Str(o, "by")) return false;
			foreach (Entry x in p.Cloud) if (Str(up, "before", x.Name) != x.Token && Str(up, "want", x.Name) != x.Hash) return false;
			foreach (Entry x in p.Base) if (!ByName(p.Cloud).ContainsKey(x.Name) && Str(up, "want", x.Name) != "") return false;
			Resume = true;
			return true;
		}
		public bool Resume; // our own upload that was cut off: the cloud is a mix of the last good sync and what we were sending
		public override void Fetch(Place p, string into)
		{
			foreach (Entry x in p.Cloud.ToArray())
			{
				try { if (!File.Exists(Kept(p, x))) Get1(p, x); } catch (WebException) { if (!Weak("partial")) throw; p.Cloud.Remove(x); continue; }
				string to = Under(into, x.Name);
				Directory.CreateDirectory(Wide(Path.GetDirectoryName(to)));
				File.Copy(Kept(p, x), Wide(to), true);
			}
		}
		void Say(Place p, string how, string by, Dictionary<string, object> want)
		{
			byte[] b = Zip(Utf(Text(Map("v", 1, "state", how, "by", by, "files", want))));
			Send("PUT", Url(Note + p.Name + ".json"), Key, b, "application/octet-stream", "Etag", Md5(b), "Content-Encoding", "gzip");
		}
		string Said(Place p) { try { return Str(Parse(Encoding.UTF8.GetString(Unzip(Get(Url(Note + p.Name + ".json"), Key)))), "by"); } catch (Refused) { return ""; } catch (ArgumentException) { return ""; } }

		public override void Upload(Place p)
		{
			Dictionary<string, Entry> there = ByName(p.Cloud), here = ByName(p.Here);
			Dictionary<string, object> want = new Dictionary<string, object>(), before = new Dictionary<string, object>();
			List<Entry> send = new List<Entry>(), drop = new List<Entry>();
			long total = 0;
			foreach (Raw r in all) total += r.Bytes;
			string dir = Stage + "\\out-" + Places.IndexOf(p);
			foreach (Entry x in p.Here)
			{
				want[x.Name] = x.Hash;
				Entry y;
				if (there.TryGetValue(x.Name, out y) && y.Hash == x.Hash) continue;
				byte[] b = File.ReadAllBytes(Wide(Under(p.Copy, x.Name)));
				if (Sha1(b) != x.Hash && !Weak("compared")) throw new Refused("busy"); // not what was compared
				b = Zip(b);
				WriteNew(dir + "\\" + send.Count, b);
				send.Add(x);
				total += b.Length - (y == null ? 0 : y.Packed);
			}
			foreach (Entry x in p.Cloud) { before[x.Name] = x.Token; if (!here.ContainsKey(x.Name)) drop.Add(x); }
			if (total > Quota && !Weak("quota")) throw new Refused("cloudFull"); // before the first byte: a half upload helps nobody
			string by = Guid.NewGuid().ToString("N");
			Dictionary<string, object> up = At(memo, "up") as Dictionary<string, object>;
			if (up == null) memo["up"] = up = new Dictionary<string, object>();
			up[p.Name] = Map("note", by, "before", before, "want", want);
			SaveMemo();
			Step("sync-before-recheck");
			if (!Weak("recheck") && Look() != Token) throw new Refused("cloudChanged");
			if (!Weak("note")) Say(p, "writing", by, want);
			Step("sync-rechecked");
			if (!Weak("recheck"))
			{
				// two at the same moment: the last note wins, the other one stops
				Thread.Sleep(test != "" ? 100 : 1500);
				if (Look() != Token || !Weak("note") && Said(p) != by)
				{
					if (!Weak("note") && Said(p) == by) Say(p, "none", by, want); // nothing was sent: no half upload for others to wait for
					throw new Refused("cloudChanged");
				}
			}
			for (int i = 0; i < send.Count; i++)
			{
				Entry y;
				byte[] b = File.ReadAllBytes(dir + "\\" + i);
				string name = there.TryGetValue(send[i].Name, out y) ? y.Url : p.Name + "/" + send[i].Name;
				Send("PUT", Url(name), Key, b, "application/octet-stream", "Etag", Md5(b), "Content-Encoding", "gzip", "X-Object-Meta-LocalLastModified", send[i].At.ToString("yyyy-MM-ddTHH:mm:ss.ffffff+00:00", CultureInfo.InvariantCulture));
				Step("sync-sent-file");
			}
			// what is no longer in the save goes last, when all of the new ones are really there
			List<Entry> now = Back(p, there, here, drop);
			if (!Weak("note") && !Weak("recheck") && Said(p) != by) throw new Refused("cloudChanged");
			foreach (Entry x in drop) { Send("DELETE", Url(x.Url), Key, null, ""); Step("sync-dropped-file"); }
			if (drop.Count > 0) now = Back(p, there, here, new List<Entry>());
			Step("sync-sent");
			if (!Weak("note")) Say(p, "done", by, want);
			up.Remove(p.Name);
			all = List();
			Token = TokenOf(all);
			p.Cloud = now;
		}
		/// The place as it is in the cloud now: exactly our files (and those that still have to go), read again and compared.
		List<Entry> Back(Place p, Dictionary<string, Entry> there, Dictionary<string, Entry> here, List<Entry> still)
		{
			List<Entry> o = new List<Entry>();
			HashSet<string> left = new HashSet<string>(here.Keys, StringComparer.OrdinalIgnoreCase), more = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
			foreach (Entry x in still) more.Add(x.Name);
			foreach (Raw r in List())
			{
				if (!In(r, p)) continue;
				string n = Plain(r).Substring(p.Name.Length + 1);
				Entry x = new Entry(), y, h;
				x.Name = n; x.Url = r.Name; x.Token = r.Token; x.Packed = r.Bytes;
				if (more.Contains(n) || !Wanted(n, Inc, Exc)) continue;
				if (!here.TryGetValue(n, out h)) { if (Weak("readback")) continue; throw new Refused("cloudChanged"); }
				x.Hash = h.Hash; x.Size = h.Size; x.At = h.At;
				if (!Weak("readback") && !(there.TryGetValue(n, out y) && y.Token == r.Token && y.Hash == h.Hash) && Sha1(Unzip(Get(Url(r.Name), Key))) != h.Hash) throw new Refused("uploadFailed");
				left.Remove(n);
				o.Add(x);
			}
			if (left.Count > 0 && !Weak("readback")) throw new Refused("uploadFailed");
			return Weak("readback") ? new List<Entry>(here.Values) : o;
		}
		public override void Settled() { memo.Remove("up"); }
	}

	static uint[] crc;
	static uint Crc(byte[] b)
	{
		if (crc == null) { uint[] t = new uint[256]; for (uint i = 0; i < 256; i++) { uint v = i; for (int k = 0; k < 8; k++) v = (v & 1) != 0 ? (v >> 1) ^ 0xEDB88320 : v >> 1; t[i] = v; } crc = t; }
		uint c = 0xFFFFFFFF;
		foreach (byte x in b) c = crc[(c ^ x) & 0xFF] ^ (c >> 8);
		return ~c;
	}

	// ---- the other helper: all that touches a save folder ----
	static object Keep(object job, string stage, string op, Place p, params object[] more)
	{
		Dictionary<string, object> k = Map("op", op, "folder", p.Folder);
		foreach (string n in new string[] { "root", "notes", "game", "installs", "never", "playing", "cap", "weak", "stop", "hold" }) if (At(job, n) != null) k[n] = At(job, n);
		for (int i = 0; i < more.Length; i += 2) k[(string)more[i]] = more[i + 1];
		string f = stage + "\\keep-" + DateTime.UtcNow.Ticks.ToString("x") + ".job";
		File.WriteAllText(f, Text(k), new UTF8Encoding(false));
		ProcessStartInfo i2 = new ProcessStartInfo(Str(job, "keep"), "\"" + f + "\"");
		i2.UseShellExecute = false; i2.CreateNoWindow = true;
		using (Process q = Process.Start(i2)) q.WaitForExit();
		string o = f.Substring(0, f.Length - 4) + ".out";
		if (!File.Exists(o)) throw new Refused("cutOff");
		object r = Parse(File.ReadAllText(o, Encoding.UTF8));
		if (!Yes(r, "ok")) { what = Str(r, "what"); throw new Refused(Str(r, "why")); }
		return r;
	}
	static string what = "";

	/// A checked copy of what is on this PC, and proof that it is what was compared.
	static void Safe(object job, string stage, Place p)
	{
		if (p.Here.Count == 0 || p.Copy != "") return;
		object r = Keep(job, stage, "copy", p, "kind", "sync");
		p.Copy = Str(r, "dir");
		ids.Add(Str(r, "id"));
		if (Weak("copyfirst")) p.Copy = p.Folder;
		else if (!Weak("compared")) foreach (Entry x in p.Here)
			using (SHA1 h = SHA1.Create())
				try { using (FileStream s = new FileStream(Wide(Under(p.Copy, x.Name)), FileMode.Open, FileAccess.Read, FileShare.Read)) if (Hex(h.ComputeHash(s)) != x.Hash) throw new Refused("busy"); }
				catch (IOException) { throw new Refused("busy"); }
	}
	static List<object> ids = new List<object>();

	/// The cloud's save becomes a checked copy on this PC, whatever happens to it afterwards.
	static object Hold(object job, Cloud c, Place p)
	{
		if (p.Staged == "")
		{
			p.Staged = c.Stage + "\\.gpe-sync-" + c.Places.IndexOf(p);
			Directory.CreateDirectory(p.Staged);
			c.Fetch(p, p.Staged);
		}
		List<object> mine = new List<object>(), files = new List<object>();
		foreach (Entry x in p.Here) mine.Add(Map("p", x.Name, "h", x.Hash));
		foreach (Entry x in p.Cloud) files.Add(Map("p", x.Name, "s", x.Size, "h", x.Two, "t", (x.At.Year < 1980 ? DateTime.UtcNow : x.At).ToFileTimeUtc().ToString(CultureInfo.InvariantCulture)));
		object r = Keep(job, c.Stage, "hold", p, "source", p.Staged, "mine", mine, "files", files);
		ids.Add(Str(r, "id"));
		return r;
	}

	static string Facts(List<Place> places)
	{
		List<string> l = new List<string>();
		foreach (Place p in places) foreach (List<Entry> s in new List<Entry>[] { p.Here, p.Cloud }) { foreach (Entry x in s) l.Add(p.Name + "|" + x.Name.ToLowerInvariant() + "|" + x.Hash); l.Add("-"); }
		l.Sort(string.CompareOrdinal);
		return Sha1(Utf(string.Join("\n", l.ToArray())));
	}

	static Dictionary<string, object> Round(object job, string stage, bool decided)
	{
		string store = Str(job, "store"), pick = Str(job, "pick");
		object g = At(job, "game1");
		string id = Str(g, "id"), install = Str(g, "install");
		if (install == "") throw new Refused("notInstalled");
		object vault = null;
		try { vault = Parse(Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Str(job, "vault")), null, DataProtectionScope.CurrentUser))); } catch (Exception) { }
		string account = Str(vault, "account");
		if (account == "") throw new Refused("signedOut");
		ReadMemo(Str(job, "state"), store, id, account);

		Dictionary<string, object> info = (Dictionary<string, object>)g;
		List<string[]> where = Where(info, store);
		string filter = store + "|" + Str(g, "include") + "|" + Str(g, "exclude");
		List<Place> places = new List<Place>();
		Cloud c;
		if (store == "epic") { Epic e = new Epic(); e.App = id; e.Account = account; e.Key = Str(vault, "access"); e.Template = Str(g, "template"); c = e; }
		else
		{
			object k = GogKey(info, vault);
			Gog o = new Gog(); o.User = Str(k, "user_id"); o.Client = Str(info, "_client"); o.Key = Str(k, "access_token"); c = o;
		}
		c.Places = places; c.Stage = stage;
		c.Inc = Patterns(Str(g, "include")); c.Exc = Patterns(Str(g, "exclude"));
		// a save that was being put in place when the PC went off: finished or undone first, or its folder looks empty
		if (Directory.Exists(Str(job, "notes")) && Directory.GetFiles(Str(job, "notes"), "restore-*.json").Length > 0) { Place all = new Place(); all.Folder = ""; try { Keep(job, stage, "heal", all, "stop", ""); } catch (Refused) { } }
		foreach (string[] w in where)
		{
			Place p = new Place();
			p.Name = w[0]; p.Folder = Resolve(store, w[1], install, account);
			if (!Weak("guard")) Guard(p.Folder, install, false);
			foreach (Place q in places) if (Inside(p.Folder, q.Folder) || Inside(q.Folder, p.Folder)) throw new Refused("wrongFolder");
			p.Here = Local(p.Folder, c.Inc, c.Exc);
			if (Weak("bad")) p.Here.RemoveAll(delegate(Entry x) { return x.Bad != null; });
			foreach (Entry x in p.Here) if (x.Bad != null) { what = x.Name; throw new Refused(x.Bad); }
			p.Base = Remembered(p, filter);
			places.Add(p);
		}
		Step("sync-looked");
		c.Read();
		Step("sync-read");
		if (Weak("memory")) foreach (Place p in places) if (p.Base == null) p.Base = p.Cloud;

		int ups = 0, downs = 0;
		bool ask = c.Hidden || c.Unfinished;
		foreach (Place p in places)
		{
			p.Act = Judge(p.Here, p.Cloud, p.Base);
			if (c is Gog && ((Gog)c).Resume && p.Base != null && p.Act != "nothing" && p.Act != "remember") p.Act = SameSet(p.Here, p.Base) ? "ask" : Damaged(p.Here, p.Base) ? "ask" : "upload";
			if (decided && p.Act == "ask") p.Act = "upload";
			if (p.Act == "ask") ask = true; else if (p.Act == "upload") ups++; else if (p.Act == "download") downs++;
		}
		bool split = ups > 0 && downs > 0;
		if (split && !Weak("split")) ask = true; // the parts of one save went different ways
		List<Entry> here = new List<Entry>(), cloud = new List<Entry>();
		foreach (Place p in places) { here.AddRange(p.Here); cloud.AddRange(p.Cloud); }
		Dictionary<string, object> r = Map("ok", true, "here", Side(here), "cloud", Side(cloud));
		if (Weak("empty") && ask && Blank(here)) { ask = false; foreach (Place p in places) p.Act = "upload"; }
		if (ask)
		{
			string facts = Facts(places);
			if (c.Hidden) r["hidden"] = true;
			if (c.Unfinished) r["unfinished"] = true;
			r["facts"] = facts;
			r["reason"] = Reason(places, c, split);
			if (pick == "" || Str(job, "facts") != facts && !Weak("facts")) { r["did"] = "ask"; if (pick != "") r["moved"] = true; return r; }
			if (Blank(pick == "here" ? here : cloud)) throw new Refused("nothingThere"); // an empty save never replaces one
			foreach (Place p in places) p.Act = SameSet(p.Here, p.Cloud) ? "remember" : pick == "here" ? "upload" : "download";
		}

		ids.Clear();
		string did = "nothing";
		foreach (Place p in places)
		{
			if (p.Act == "nothing" && p.Base != null || p.Act == "nothing" && p.Here.Count == 0) continue;
			if (did == "nothing") did = "remember";
			if (p.Act == "upload")
			{
				Safe(job, stage, p);
				Step("sync-copied");
				if (p.Cloud.Count > 0 && !Weak("holdcloud") && !(c is Gog && ((Gog)c).Resume)) Hold(job, c, p); // (a mix of two saves is not a save; both of them were kept before)
				Step("sync-held");
				Epic e = c as Epic;
				if (e != null && c.Hidden && SameSet(p.Here, e.Top())) p.Cloud = e.Top(); // ours is there already, the covered one is a copy now
				else c.Upload(p);
				did = "upload";
			}
			else if (p.Act == "download")
			{
				Turn(job);
				object h = Hold(job, c, p);
				Step("sync-held");
				Keep(job, stage, "restore", p, "id", Str(h, "id"), "seen", Str(h, "seen"));
				Step("sync-placed");
				List<Entry> now = Local(p.Folder, c.Inc, c.Exc);
				if (!SameSet(now, p.Cloud) && !Weak("verify")) throw new Refused("busy");
				did = "download";
			}
			Step("sync-before-memo");
			if (c.Hidden && p.Act == "download")
			{
				// the one that was covered is wanted: it goes on top again
				p.Cloud = ((Epic)c).Top();
				c.Settled();
				Remember(p, filter, p.Cloud);
				Dictionary<string, object> again = Round(job, stage, true);
				again["did"] = "download";
				return again;
			}
			List<Entry> both = p.Act == "upload" ? new List<Entry>(p.Here) : p.Cloud;
			if (p.Act == "upload") { Dictionary<string, Entry> t = ByName(p.Cloud); Entry y; foreach (Entry x in both) x.Token = t.TryGetValue(x.Name, out y) && y.Hash == x.Hash ? y.Token : ""; }
			c.Settled();
			Remember(p, filter, both);
		}
		if (did == "nothing" && c is Epic && here.Count + cloud.Count > 0) { c.Settled(); SaveMemo(); }
		r["did"] = did;
		r["copies"] = ids;
		return r;
	}

	/// Only one of the two goes on: files are put into the save folder, or the game starts. Whoever makes the file first has the turn.
	static bool turned;
	static void Turn(object job)
	{
		string f = Str(job, "turn");
		if (turned || f == "" || Weak("turn")) return;
		File.WriteAllText(f + ".place", "place");
		try { File.Move(f + ".place", f); }
		catch (IOException) { try { File.Delete(f + ".place"); } catch (IOException) { } throw new Refused("started"); }
		turned = true;
	}

	/// Why the user is asked, for the words in the window.
	static string Reason(List<Place> places, Cloud c, bool split)
	{
		if (c.Unfinished) return "unfinished";
		if (c.Hidden) return "hidden";
		bool first = true;
		foreach (Place p in places)
		{
			if (p.Base == null) continue;
			first = false;
			if (p.Act != "ask") continue;
			if (Damaged(p.Here, p.Base) && !SameSet(p.Here, p.Base)) return "damagedHere";
			if (Damaged(p.Cloud, p.Base) && !SameSet(p.Cloud, p.Base)) return "damagedCloud";
		}
		return first ? "first" : split ? "split" : "both";
	}

	static Dictionary<string, object> Sync(object job)
	{
		if (Regex.IsMatch(Str(job, "api"), "^http://127\\.0\\.0\\.1:\\d+$")) test = Str(job, "api");
		live = Yes(job, "live");
		if (test == "" && !live) return Map("ok", false, "why", "notYet");
		bool trial = test != "" && File.Exists(Str(job, "root") + "\\.test");
		if (trial) { weak = Strs(job, "weak"); stop = Str(job, "stop"); hold = Str(job, "hold"); }
		string home = Str(job, "work"), mark = ".gpe-sync-";
		using (Mutex m = new Mutex(false, "Local\\SteamNativefier.Sync" + (trial ? home.ToLowerInvariant().GetHashCode().ToString() : "")))
		{
			bool mine;
			try { mine = m.WaitOne(20000); } catch (AbandonedMutexException) { mine = true; }
			if (!mine) return Map("ok", false, "why", "otherJob");
			try
			{
				Directory.CreateDirectory(home);
				foreach (string d in Directory.GetDirectories(home, mark + "*")) Drop(d); // left by one that was cut off
				string why = "";
				for (int n = 0; n < 4; n++)
				{
					string stage = home + "\\" + mark + DateTime.UtcNow.Ticks.ToString("x");
					what = "";
					try
					{
						Directory.CreateDirectory(stage);
						return Round(job, stage, false);
					}
					catch (Refused e) { why = e.Message; }
					catch (WebException e)
					{
						int s = Status(e);
						string said = ""; try { using (StreamReader x = new StreamReader(e.Response.GetResponseStream())) said = x.ReadToEnd(); } catch (Exception) { }
						return Map("ok", false, "why", said.Contains("no_license") ? "notOwned" : s == 401 || s == 403 ? "refused" : "offline", "status", s);
					}
					catch (IOException e)
					{
						int k = Marshal.GetHRForException(e) & 0xFFFF;
						why = k == 112 || k == 39 ? "full" : "offline";
						what = e.Message;
					}
					catch (ArgumentException e) { why = "odd"; what = e.Message; }        // not json
					catch (InvalidDataException e) { why = "odd"; what = e.Message; }
					catch (InvalidOperationException e) { why = "odd"; what = e.Message; }
					finally { Drop(stage); }
					// somebody wrote in between, here or there: look again from the start, the answer can be another one now
					if (why != "busy" && why != "cloudChanged") break;
					Thread.Sleep(700);
				}
				return Map("ok", false, "why", why, "what", what);
			}
			finally { m.ReleaseMutex(); }
		}
	}
	/// A work folder of ours, by its name; nothing else is ever removed here.
	static void Drop(string dir)
	{
		if (!Path.GetFileName(dir).StartsWith(".gpe-sync-")) return;
		try { foreach (string f in Directory.GetFiles(Wide(dir), "*", SearchOption.AllDirectories)) File.SetAttributes(f, FileAttributes.Normal); Directory.Delete(Wide(dir), true); } catch (Exception) { }
	}

	// ---- Run diagnostics: the decisions, on made-up lists; no store is asked ----
	static void ProbeSync(string home, List<object> bad)
	{
		weak = loose ? new List<string>(new string[] { "damaged", "both", "sum", "account", "names" }) : new List<string>();
		List<Entry> none = Made(), a = Made("a=1", "b=1", "c=1"), b = Made("a=2", "b=1", "c=1"), d = Made("a=3", "b=1", "c=1");
		Action<string, string, string> want = delegate(string got, string must, string what) { if (got != must) bad.Add(what + ": " + got); };
		want(Judge(a, a, a), "nothing", "nothing changed");
		want(Judge(b, b, a), "remember", "the same change on both sides");
		want(Judge(b, a, a), "upload", "played here");
		want(Judge(a, b, a), "download", "played on another PC");
		want(Judge(b, d, a), "ask", "played on two PCs");
		want(Judge(a, b, null), "ask", "nothing remembered, two saves");
		want(Judge(none, a, null), "download", "a new PC");
		want(Judge(none, a, a), "ask", "the save is gone here");
		want(Judge(a, none, a), "ask", "the save is gone in the cloud");
		want(Judge(Made("a="), a, a), "ask", "the save was emptied");
		want(Judge(Made("a=1"), a, a), "ask", "most of the save is gone");
		List<Entry> old = Made("a=1", "b=1", "c=1"), newer = Made("a=2", "b=1", "c=1");
		foreach (Entry x in newer) x.At = new DateTime(2099, 1, 1);
		want(Judge(old, newer, newer), "upload", "a clock that is years off");
		bool thrown = false;
		try { Tidy(Made("../a=1"), new List<string>(), new List<string>()); } catch (Refused) { thrown = true; }
		if (!thrown) bad.Add("a cloud name that leaves the folder");
		// what is remembered: comes back, but not when the file was changed, and not for another account
		string dir = home + "\\.gpe-sync-probe-" + DateTime.UtcNow.Ticks.ToString("x");
		try
		{
			Place p = new Place(); p.Name = "x"; p.Folder = "C:\\Harbor\\Saves";
			ReadMemo(dir, "epic", "app", "one");
			Directory.CreateDirectory(dir);
			Remember(p, "f", a);
			ReadMemo(dir, "epic", "app", "one");
			if (!SameSet(Remembered(p, "f"), a)) bad.Add("a good sync is not remembered");
			if (Remembered(p, "other") != null) bad.Add("remembered for another file filter");
			ReadMemo(dir, "epic", "app", "two");
			if (Remembered(p, "f") != null) bad.Add("another account's sync is taken for this one's");
			ReadMemo(dir, "epic", "app", "one");
			File.WriteAllText(state, File.ReadAllText(state).Replace("\"h\":\"1\"", "\"h\":\"2\""));
			ReadMemo(dir, "epic", "app", "one");
			if (Remembered(p, "f") != null) bad.Add("a damaged memory is believed");
		}
		finally { Drop(dir); }
		test = ""; live = false;
		bool sent = true;
		try { Send("PUT", "https://127.0.0.1/", null, null, ""); } catch (Refused) { sent = false; } catch (Exception) { }
		if (sent) bad.Add("something can be sent to a store although syncing is not live");
	}
}
]==]

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
end
local function plain(p)
	return (win(p):lower():gsub("\\+$", ""))
end

-- { games = { [shortcut] = true | false }, default = true, gog = { [id] = folder }, said = { [id] = { folder, yes } } }: off for every game until somebody turns it on
local switches = Store.new(paths.data("cloud_sync.json"))

--- May this game be synced? Only a game the user added as Epic or GOG, installed by this plugin. `ctx`: what is installed, by store. -> game | nil, why
function M.eligible(rec, ctx)
	if type(rec) ~= "table" or rec.store ~= "epic" and rec.store ~= "gog" or rec.made ~= true or tostring(rec.id or "") == "" then
		return nil, "notAdded" -- a repack looks like a GOG game on the disk: what the user added decides, nothing else
	end
	local id = tostring(rec.id)
	if ctx.theirs[id] and not (rec.store == "gog" and ctx.direct) then
		return nil, "theirs" -- the store's own launcher syncs what it installed; not when its games start without it (GOG's installer tells Galaxy of every game)
	end
	local folder = ctx.ours[id]
	if not folder or folder == "" then
		return nil, "notInstalled"
	end
	-- a repack made with GOG's installer writes the same registry entry: only a folder this plugin installed GOG's own files to counts
	if rec.store == "gog" and plain(ctx.mine[id]) ~= plain(folder) then
		-- what the user said about this very folder; another folder is asked about again
		local said = (ctx.said or {})[id]
		if type(said) ~= "table" or plain(said.folder) ~= plain(folder) then
			return nil, "notSure"
		end
		if said.yes ~= true then
			return nil, "notMine"
		end
	end
	return { id = id, store = rec.store, install = win(folder) }
end

--- Called when the plugin's own GOG download is installed.
function M.installed(id, folder)
	local all = switches:get("gog", {})
	if all[tostring(id)] ~= win(folder) then
		all[tostring(id)] = win(folder)
		switches:set("gog", all)
	end
end

local function context(store, id)
	local ctx = { theirs = {}, ours = {}, mine = switches:get("gog", {}), said = switches:get("said", {}) }
	if store == "epic" then
		ctx.ours[id] = require("epic").folder_of(id)
		if not ctx.ours[id] then
			for _, e in ipairs(require("stores").records().epic or {}) do
				if e.app == id or e.item == id then
					ctx.theirs[id] = true
				end
			end
		end
	elseif store == "gog" then
		local ok, theirs = pcall(require("galaxy").installed_all)
		ctx.theirs = ok and type(theirs) == "table" and theirs or {}
		for id in pairs(require("care").gog_ours()) do
			ctx.theirs[id] = nil -- installed from here: it starts without Galaxy, which then syncs nothing
		end
		ctx.direct = require("comet").is_direct()
		for _, g in ipairs(require("stores").records().gog or {}) do
			ctx.ours[g.id] = g.folder
		end
	end
	return ctx
end

local function look(shortcut)
	local rec = require("importer").all()[tostring(shortcut)]
	local ctx = type(rec) == "table" and context(rec.store, tostring(rec.id)) or { theirs = {}, ours = {}, mine = {} }
	local game, why = M.eligible(rec, ctx)
	return rec, game, why, ctx
end

--- Is a game synced? What was chosen for it counts first; the global default only reaches a game that may be synced at all.
function M.wanted(own, default, may)
	if own ~= nil then
		return own == true
	end
	return default == true and may == true
end

--- What the windows show: { live, store?, title?, on, own?, ok, why? }. No store is asked.
function M.info(shortcut)
	local rec, game, why = look(shortcut)
	rec = type(rec) == "table" and rec or {}
	local own = switches:get("games", {})[tostring(shortcut)]
	return { live = LIVE, store = rec.store, title = rec.title, on = M.wanted(own, switches:get("default", false), game ~= nil), own = own, ok = game ~= nil, why = why }
end

--- The user's answer to "Is this copy from your GOG account?". Kept apart from what our own install wrote down, and only for the folder it is in now.
function M.vouch(shortcut, yes)
	local rec, _, why, ctx = look(shortcut)
	if type(rec) ~= "table" or rec.store ~= "gog" or why ~= "notSure" and why ~= "notMine" then
		return { ok = false, why = why }
	end
	local all = switches:get("said", {})
	all[tostring(rec.id)] = { folder = win(ctx.ours[tostring(rec.id)]), yes = yes == true }
	switches:set("said", all)
	return { ok = true }
end

--- The games that are synced, and the global default: { live, on = "id,id", default }.
function M.all_on()
	local on, own, default = {}, switches:get("games", {}), switches:get("default", false) == true
	for k, v in pairs(own) do
		if v == true then
			on[#on + 1] = tostring(k)
		end
	end
	if default then
		for k, rec in pairs(require("importer").all()) do
			if own[k] == nil and type(rec) == "table" and (rec.store == "epic" or rec.store == "gog") and M.enabled(k) then
				on[#on + 1] = tostring(k)
			end
		end
	end
	return { live = LIVE, on = table.concat(on, ","), default = default }
end

function M.enabled(shortcut)
	local own = switches:get("games", {})[tostring(shortcut)]
	local default = switches:get("default", false) == true
	local game
	if own == nil and default then
		_, game = look(shortcut)
	end
	return M.wanted(own, default, game ~= nil)
end

--- `to`: "on", "off", or anything else to follow the global default again.
function M.enable(shortcut, to)
	local all = switches:get("games", {})
	if to == "on" or to == "off" then
		all[tostring(shortcut)] = to == "on"
	else
		all[tostring(shortcut)] = nil
	end
	switches:set("games", all)
	return { ok = true }
end

function M.set_default(on)
	switches:set("default", on == true)
	return { ok = true }
end

--- Starts a sync of one game. `opts`: { title, playing, cap, pick = "here" | "cloud", facts } -> { ok, ticket } | { ok = false, why }
function M.start(shortcut, opts)
	opts = type(opts) == "table" and opts or {}
	local _, game, why = look(shortcut)
	if not game then
		return { ok = false, why = why }
	end
	if not M.enabled(shortcut) then
		return { ok = false, why = "off" }
	end
	if not LIVE then
		return { ok = false, why = "notYet" }
	end
	opts.live = LIVE
	return require("cloudsaves").sync(game, opts)
end

--- Run diagnostics: which games may be synced, on made-up records. A list of what is wrong.
function M.probe(loose)
	local bad = {}
	local ctx = { ours = { ["1"] = "C:\\Games\\A", ["2"] = "C:\\Games\\B", ["3"] = "", ["4"] = "C:\\Games\\D" }, theirs = { ["2"] = true }, mine = { ["1"] = "c:\\games\\a\\", ["4"] = loose and "C:\\Games\\D" or "E:\\Games\\D" } }
	local function want(rec, must, what)
		local game, why = M.eligible(loose and rec and { store = "gog", id = rec.id, made = true } or rec, ctx)
		local got = game and "yes" or why
		if got ~= must then
			bad[#bad + 1] = what .. ": " .. tostring(got)
		end
	end
	want({ store = "gog", id = "1", made = true }, "yes", "an added GOG game")
	want({ store = "epic", id = "1", made = true }, "yes", "an added Epic game")
	want(nil, "notAdded", "a repack that is not added")
	want({ store = "gog", id = "1" }, "notAdded", "a game that was only recognised")
	want({ store = "gog", id = "4", made = true }, "notSure", "a repack with the number of an added game")
	want({ store = "itch", id = "1", made = true }, "notAdded", "an itch.io game")
	want({ store = "gog", id = "2", made = true }, "theirs", "a game GOG Galaxy installed")
	ctx.direct = true
	want({ store = "gog", id = "2", made = true }, "notSure", "a repack while GOG games start without Galaxy")
	ctx.mine["2"] = "C:\\Games\\B"
	want({ store = "gog", id = "2", made = true }, "yes", "a game Galaxy knows but does not start")
	want({ store = "epic", id = "2", made = true }, "theirs", "an Epic game while GOG games start without Galaxy")
	ctx.direct = nil
	want({ store = "gog", id = "3", made = true }, "notInstalled", "a game that is not installed")
	for _, c in ipairs({ { false, true, true, false }, { nil, true, false, false }, { nil, true, true, true }, { nil, false, true, false }, { true, false, true, true } }) do
		if M.wanted(loose and true or c[1], c[2], c[3]) ~= c[4] then
			bad[#bad + 1] = "the global default for syncing: " .. tostring(c[1]) .. ", " .. tostring(c[2]) .. ", " .. tostring(c[3])
		end
	end
	-- the way to the helper and back, with sending not allowed: it has to refuse before it reads or asks anything
	local cs = require("cloudsaves")
	local started = cs.sync({ id = "probe", store = "gog", install = "C:\\Harbor" }, { dry = true, title = "Probe" })
	local answer = started.ok and cs.synced(started.ticket) or started
	if answer.why ~= "notYet" then
		bad[#bad + 1] = "the lock on sending: " .. tostring(answer.why or answer.did)
	end
	if M.enabled("0") then
		bad[#bad + 1] = "syncing is on for a game nobody turned it on for"
	end
	return bad
end

return M
