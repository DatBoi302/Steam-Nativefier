--[[
	gogfiles.lua: the part of gpe_fetch.exe (itch.lua) that installs, checks, repairs and updates a GOG game file by file, from GOG's own list
	(content system, generation 2), without GOG's setup program and without a question from Windows. A game that needs more than files (extra
	components, setup steps with administrator rights) is refused before anything large is fetched: then GOG's installer does it, as before.
]]

return { SOURCE = [==[
// The other half of gpe_fetch.exe (itch.lua): a GOG game file by file, from GOG's own list, without its setup program.
// Install, going on, repair, update and DLC are one thing: what differs from the list is fetched, checked, and only then put in place.
static partial class GpeFetch
{
	class NotThisWay : Exception { public NotThisWay(string why) : base(why) { } } // the game needs GOG's own installer
	class GogChunk { public string Md5, Packed; public long At, Size, PackedSize; }
	class GogFile { public string Name, Md5 = "", Product; public long Size; public List<GogChunk> Chunks = new List<GogChunk>(); public string Part; }
	const string Parts = "gpe-parts";
	const string Content = "https://content-system.gog.com";
	static string gogTest = ""; // tests only: a stand-in on this PC

	static object GogAt(object o, params string[] path)
	{
		foreach (string p in path) { Dictionary<string, object> d = o as Dictionary<string, object>; object v; if (d == null || !d.TryGetValue(p, out v)) return null; o = v; }
		return o;
	}
	static string GogStr(object o, params string[] path) { object v = GogAt(o, path); return v == null ? "" : Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture); }
	static object[] GogArr(object o, params string[] path) { return GogAt(o, path) as object[] ?? new object[0]; }

	// what has arrived of pieces that are not complete yet: at a low speed one takes minutes, and the bar would stand still
	static long live;
	[ThreadStatic] static long mine;
	static void Arrived(int bytes) { mine += bytes; Interlocked.Add(ref live, bytes); }
	static void Counted() { Interlocked.Add(ref live, -mine); mine = 0; }

	static byte[] GogGet(string url, string token)
	{
		if (gogTest.Length > 0) url = gogTest + "/" + url.Substring(url.IndexOf("//") + 2);
		for (int n = 0; ; n++)
		{
			CheckStop(true);
			Counted();
			try
			{
				using (HttpWebResponse r = Ask(url, token))
				using (Stream s = r.GetResponseStream())
				using (MemoryStream m = new MemoryStream())
				{
					byte[] buf = new byte[1 << 16];
					int got;
					while ((got = s.Read(buf, 0, Bite(buf.Length))) > 0) { m.Write(buf, 0, got); if (token == null) Arrived(got); Brake(got); CheckStop(false); }
					if (r.ContentLength >= 0 && m.Length != r.ContentLength) throw new IOException("the answer was cut off");
					return m.ToArray();
				}
			}
			catch (Exception e)
			{
				WebException w = e as WebException;
				if (!(w != null || e is IOException)) throw;
				HttpWebResponse a = w == null ? null : w.Response as HttpWebResponse;
				if (a != null && (int)a.StatusCode < 500 || n >= 4) throw;
				Thread.Sleep(800 * (n + 1));
			}
		}
	}
	static byte[] GogInflate(byte[] b)
	{
		if (b.Length < 3 || b[0] != 0x78) return b;
		using (MemoryStream m = new MemoryStream(b, 2, b.Length - 2))
		using (System.IO.Compression.DeflateStream d = new System.IO.Compression.DeflateStream(m, System.IO.Compression.CompressionMode.Decompress))
		using (MemoryStream o = new MemoryStream()) { d.CopyTo(o); return o.ToArray(); }
	}
	static object GogJson(string url, string token)
	{
		System.Web.Script.Serialization.JavaScriptSerializer j = new System.Web.Script.Serialization.JavaScriptSerializer();
		j.MaxJsonLength = 1 << 29;
		return j.DeserializeObject(Encoding.UTF8.GetString(GogInflate(GogGet(url, token))));
	}
	static string GogHex(byte[] b) { return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); }
	static string GogMd5(byte[] b) { using (MD5 h = MD5.Create()) return GogHex(h.ComputeHash(b)); }
	static string GogPath(string hash)
	{
		if (!System.Text.RegularExpressions.Regex.IsMatch(hash, "^[0-9a-f]{32}$")) throw new Exception("refused name");
		return hash.Substring(0, 2) + "/" + hash.Substring(2, 2) + "/" + hash;
	}

	static string gogBuild = "", gogVersion = "", gogInstall = "";
	static readonly List<string> gogWith = new List<string>(), gogWithout = new List<string>(); // DLC to add, DLC to leave out
	static readonly Dictionary<string, string> gogNames = new Dictionary<string, string>(); // owned DLC -> its name
	static readonly Dictionary<string, List<GogFile>> gogOf = new Dictionary<string, List<GogFile>>(); // every owned DLC -> its files, also when it is not here
	static bool gogAll; // a new install: all of it
	static readonly Dictionary<string, bool> gogHere = new Dictionary<string, bool>();
	/// The files of the newest public build (or of the one that is installed: by its number, else by its version), for one language. DLC the account
	/// owns: all of it with a new install, later what is on this PC (one nobody asked for must not come along with a repair).
	/// `ask`: only to look, so what needs GOG's own setup is no reason to stop.
	static Dictionary<string, GogFile> GogList(string game, string lang, string token, string only, string version, bool fresh, bool ask = false)
	{
		object pick = null;
		foreach (object b in GogArr(GogJson(Content + "/products/" + game + "/os/windows/builds?generation=2", null), "items"))
			if (only.Length > 0 ? GogStr(b, "build_id") == only : version.Length > 0 ? pick == null && GogStr(b, "version_name") == version : pick == null && !false.Equals(GogAt(b, "public")) && GogStr(b, "branch").Length == 0 && GogStr(b, "generation") == "2") pick = b;
		if (pick == null && !fresh) throw new Exception("GOG has no list of files for this version. Update the game first");
		if (pick == null) throw new NotThisWay("no file list");
		gogBuild = GogStr(pick, "build_id"); gogVersion = GogStr(pick, "version_name");
		object meta = GogJson(GogStr(pick, "link"), null);
		if (GogStr(meta, "baseProductId") != game) throw new NotThisWay("another product");
		gogInstall = GogStr(meta, "installDirectory");
		if (fresh && !ask && GogArr(meta, "dependencies").Length > 0) throw new NotThisWay("extra components");
		List<string> dlc = new List<string>();
		foreach (object p in GogArr(meta, "products"))
		{
			string id = GogStr(p, "productId");
			if (id == game || id.Length == 0) continue;
			// GOG gives addresses for what the account owns, and refuses the rest
			try { GogUrl(id, token, "00000000000000000000000000000000", false); dlc.Add(id); gogNames[id] = GogStr(p, "name"); }
			catch (WebException e) { HttpWebResponse r = e.Response as HttpWebResponse; if (r == null || (int)r.StatusCode != 401 && (int)r.StatusCode != 403 && (int)r.StatusCode != 404) throw; }
		}
		List<object> depots = new List<object>();
		Dictionary<string, bool> spoken = new Dictionary<string, bool>();
		foreach (object d in GogArr(meta, "depots"))
		{
			string product = GogStr(d, "productId");
			if (product != game && !dlc.Contains(product)) continue;
			object[] bits = GogArr(d, "osBitness");
			if (bits.Length > 0 && Array.IndexOf(bits, Environment.Is64BitOperatingSystem ? "64" : "32") < 0) continue;
			depots.Add(d);
			foreach (object l in GogArr(d, "languages")) spoken[Convert.ToString(l)] = true;
		}
		// "de" is "de-DE" in GOG's list. One that is not there: a new install takes English, a check must not guess (every text would look damaged)
		if (!spoken.ContainsKey(lang))
		{
			string near = null;
			foreach (string l in spoken.Keys) if (l.StartsWith(lang + "-", StringComparison.OrdinalIgnoreCase)) near = l;
			if (near == null && !fresh && spoken.Count > 1) throw new Exception("GOG has no list of files for the language of this copy");
			lang = near ?? (spoken.ContainsKey("en-US") ? "en-US" : "*");
			if (near == null && !spoken.ContainsKey(lang)) foreach (string l in spoken.Keys) lang = l;
		}
		List<GogFile> rows = new List<GogFile>();
		foreach (object d in depots)
		{
			object[] ls = GogArr(d, "languages");
			if (Array.IndexOf(ls, lang) < 0 && Array.IndexOf(ls, "*") < 0) continue;
			CheckStop(true);
			foreach (object i in GogArr(GogJson("https://gog-cdn-fastly.gog.com/content-system/v2/meta/" + GogPath(GogStr(d, "manifest")), null), "depot", "items"))
			{
				string type = GogStr(i, "type");
				if (type == "DepotDirectory") continue;
				if (type != "DepotFile") { if (ask) continue; throw new NotThisWay("a " + type); }
				if (Array.IndexOf(GogArr(i, "flags"), "support") >= 0) { if (fresh && !ask) throw new NotThisWay("setup files"); continue; }
				GogFile f = new GogFile();
				f.Name = GogStr(i, "path").Replace('\\', '/').TrimStart('/');
				f.Md5 = GogStr(i, "md5"); f.Product = GogStr(d, "productId");
				Inside(dest, f.Name);
				foreach (object c in GogArr(i, "chunks"))
				{
					GogChunk k = new GogChunk();
					k.Md5 = GogStr(c, "md5"); k.Packed = GogStr(c, "compressedMd5"); k.At = f.Size;
					k.Size = Convert.ToInt64(GogAt(c, "size")); k.PackedSize = Convert.ToInt64(GogAt(c, "compressedSize"));
					if (k.Size < 0 || k.Size > 1 << 28) throw new Exception("GOG's list is not understood");
					f.Size += k.Size; f.Chunks.Add(k);
				}
				if (f.Md5.Length == 0 && f.Chunks.Count == 1) f.Md5 = f.Chunks[0].Md5;
				rows.Add(f);
			}
		}
		Dictionary<string, string> ofGame = Names2();
		foreach (GogFile f in rows) if (f.Product == game) ofGame[f.Name] = "";
		foreach (string p in dlc)
		{
			List<GogFile> mine_ = gogOf[p] = rows.FindAll(delegate(GogFile f) { return f.Product == p; });
			// GOG's own mark of it; one without a mark is here when a file is that only it has (a leftover of the game can have the name of one)
			string mark = "goggame-" + p + ".info";
			gogHere[p] = dest != null && (File.Exists(Path.Combine(dest, mark)) || !mine_.Exists(delegate(GogFile f) { return string.Equals(f.Name, mark, StringComparison.OrdinalIgnoreCase); })
				&& mine_.Exists(delegate(GogFile f) { return !ofGame.ContainsKey(f.Name) && File.Exists(Inside(dest, f.Name)); }));
		}
		Dictionary<string, GogFile> files = new Dictionary<string, GogFile>(StringComparer.OrdinalIgnoreCase);
		foreach (GogFile f in rows)
			if (f.Product == game || !gogWithout.Contains(f.Product) && (gogAll || Weak("dlchere") || gogHere[f.Product] || gogWith.Contains(f.Product))) files[f.Name] = f;
		if (files.Count == 0) throw new NotThisWay("an empty list");
		return files;
	}

	/// Is this file what GOG's list says? Chunk by chunk, so a file without a sum of its own can be checked too.
	static bool GogSame(string path, GogFile f)
	{
		FileInfo i = new FileInfo(path);
		if (!i.Exists || i.Length != f.Size) return false;
		using (FileStream s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16))
			foreach (GogChunk c in f.Chunks)
			{
				CheckStop(false);
				byte[] b = new byte[c.Size];
				int at = 0, got;
				while (at < b.Length && (got = s.Read(b, at, b.Length - at)) > 0) at += got;
				if (at != b.Length || GogMd5(b) != c.Md5) return false;
			}
		return true;
	}

	static readonly Dictionary<string, object[]> gogHosts = new Dictionary<string, object[]>();
	static readonly Dictionary<string, DateTime> gogSince = new Dictionary<string, DateTime>();
	static string GogUrl(string product, string token, string hash, bool again)
	{
		object[] urls;
		lock (gogHosts)
		{
			// an address runs out after a while
			if (!gogHosts.TryGetValue(product, out urls) || (DateTime.UtcNow - gogSince[product]).TotalSeconds > (again ? 5 : 900))
			{
				gogHosts[product] = urls = GogArr(GogJson(Content + "/products/" + product + "/secure_link?_version=2&generation=2&path=/", token), "urls");
				gogSince[product] = DateTime.UtcNow;
			}
		}
		if (urls.Length == 0) throw new Exception("GOG gave no address for the files");
		string s = GogStr(urls[0], "url_format");
		Dictionary<string, object> p = GogAt(urls[0], "parameters") as Dictionary<string, object>;
		if (p == null) throw new Exception("GOG's address is not understood");
		foreach (KeyValuePair<string, object> k in p) s = s.Replace("{" + k.Key + "}", Convert.ToString(k.Value) + (k.Key == "path" ? "/" + GogPath(hash) : ""));
		return s;
	}

	/// Everything in `want` into the parts folder, checked. What is there from an earlier run is not fetched again.
	static void GogFetch(List<GogFile> want, string token)
	{
		string parts = Path.Combine(dest, Parts);
		Directory.CreateDirectory(parts);
		File.SetAttributes(parts, FileAttributes.Directory | FileAttributes.Hidden);
		state = "downloading"; done = total = 0;
		Counted(); live = 0;
		Queue<KeyValuePair<GogFile, GogChunk>> todo = new Queue<KeyValuePair<GogFile, GogChunk>>();
		Dictionary<string, bool> mine = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
		foreach (GogFile f in want)
		{
			StringBuilder id = new StringBuilder(f.Name.ToLowerInvariant());
			foreach (GogChunk c in f.Chunks) id.Append('|').Append(c.Md5);
			f.Part = Path.Combine(parts, GogMd5(Encoding.UTF8.GetBytes(id.ToString())));
			mine[f.Part] = mine[f.Part + ".ok"] = true;
			List<string> have = File.Exists(f.Part) && new FileInfo(f.Part).Length == f.Size ? new List<string>(Read(f.Part + ".ok").Split('\n')) : new List<string>();
			if (have.Count == 0) { File.Delete(f.Part + ".ok"); using (FileStream s = new FileStream(f.Part, FileMode.Create)) s.SetLength(f.Size); }
			foreach (GogChunk c in f.Chunks)
			{
				total += c.PackedSize;
				if (have.Contains("+" + c.At + "+")) { done += c.PackedSize; continue; }
				todo.Enqueue(new KeyValuePair<GogFile, GogChunk>(f, c));
			}
		}
		foreach (string f in Directory.GetFiles(parts)) if (!mine.ContainsKey(f)) File.Delete(f); // of a build GOG has replaced since
		Report();
		if (new DriveInfo(Path.GetPathRoot(dest)).AvailableFreeSpace < 64L << 20) throw new InvalidDataException("not enough free space"); // the parts have their full size already
		Exception failed = null;
		List<Thread> ts = new List<Thread>();
		for (int n = 0; n < 8; n++)
		{
			Thread t = new Thread(delegate()
			{
				try
				{
					for (;;)
					{
						KeyValuePair<GogFile, GogChunk> j;
						lock (todo) { if (failed != null || todo.Count == 0) return; j = todo.Dequeue(); }
						byte[] b = GogPiece(j.Key, j.Value, token);
						lock (j.Key)
						{
							using (FileStream s = new FileStream(j.Key.Part, FileMode.Open, FileAccess.Write, FileShare.ReadWrite)) { s.Position = j.Value.At; s.Write(b, 0, b.Length); s.Flush(); }
							File.AppendAllText(j.Key.Part + ".ok", "+" + j.Value.At + "+\n");
						}
						Interlocked.Add(ref done, j.Value.PackedSize);
						Counted();
					}
				}
				catch (Exception e) { lock (todo) if (failed == null) failed = e; }
			});
			t.IsBackground = true; t.Start(); ts.Add(t);
		}
		foreach (Thread t in ts) t.Join();
		live = 0;
		if (failed is IOException) { int why = System.Runtime.InteropServices.Marshal.GetHRForException(failed) & 0xFFFF; if (why == 112 || why == 39) throw new InvalidDataException("not enough free space"); }
		if (failed != null) System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(failed).Throw();
		state = "verifying"; Report();
		foreach (GogFile f in want)
			if (!Weak("check") && !GogSame(f.Part, f)) { File.Delete(f.Part + ".ok"); File.Delete(f.Part); throw new IOException("a downloaded file is damaged: " + f.Name); }
	}
	static byte[] GogPiece(GogFile f, GogChunk c, string token)
	{
		for (int n = 0; ; n++)
		{
			CheckStop(true);
			try
			{
				byte[] raw = GogGet(GogUrl(f.Product, token, c.Packed, n > 0), null), b = GogInflate(raw);
				if (b.Length != c.Size || GogMd5(b) != c.Md5) { if (raw.Length == c.Size && GogMd5(raw) == c.Md5) return raw; throw new IOException("a piece arrived damaged"); }
				return b;
			}
			catch (IOException) { if (n >= 3) throw; }
			catch (WebException) { if (n >= 3) throw; }
		}
	}

	/// The setup script GOG ships with a game. Only what can be done without administrator rights is done here; for the rest its installer runs.
	static void GogScript(string text)
	{
		System.Web.Script.Serialization.JavaScriptSerializer j = new System.Web.Script.Serialization.JavaScriptSerializer();
		foreach (object a in GogArr(j.DeserializeObject(text), "actions"))
		{
			string what = GogStr(a, "install", "action");
			if (what.Length > 0 && what != "savePath") throw new NotThisWay("its setup does " + what);
		}
	}

	/// Does it bring a setup script with steps that cannot be done from here (a program run as administrator, entries in Windows' registry)?
	static bool GogSetup(List<GogFile> its, string token)
	{
		foreach (GogFile f in its)
			if (f.Name.EndsWith(".script", StringComparison.OrdinalIgnoreCase) && f.Name.StartsWith("goggame-", StringComparison.OrdinalIgnoreCase) && f.Size < 1 << 20)
				using (MemoryStream m = new MemoryStream())
				{
					foreach (GogChunk c in f.Chunks) { byte[] b = GogPiece(f, c, token); m.Write(b, 0, b.Length); }
					try { GogScript(Encoding.UTF8.GetString(m.ToArray()).TrimStart('\uFEFF')); }
					catch (NotThisWay) { return true; }
				}
		return false;
	}
	/// One DLC comes or goes; the rest of the game is neither checked nor touched. What the user changed is copied first.
	static void GogDlc(Dictionary<string, string> job, string id, bool add, Dictionary<string, GogFile> build, string token)
	{
		List<GogFile> its;
		if (!gogOf.TryGetValue(id, out its) || its.Count == 0) throw new Exception(gogNames.ContainsKey(id) ? "this DLC has no files of its own" : "GOG says that you do not own this DLC");
		List<GogFile> want = new List<GogFile>();
		List<string> go = new List<string>();
		foreach (GogFile f in its)
		{
			GogFile now;
			if (build.TryGetValue(f.Name, out now)) { if (!want.Contains(now) && !GogSame(Inside(dest, now.Name), now)) want.Add(now); } // removing: the game's own file under that name comes back
			else if (File.Exists(Inside(dest, f.Name))) go.Add(f.Name);
		}
		if (add && GogSetup(its, token)) throw new Exception("this DLC needs its own installer from GOG.com");
		if (want.Count > 0) GogFetch(want, token);
		CheckStop(true);
		NotRunning(dest);
		Dictionary<string, Known> was = GogListed(job["list"]);
		Dictionary<string, GogFile> old = new Dictionary<string, GogFile>(StringComparer.OrdinalIgnoreCase);
		foreach (GogFile f in its) old[f.Name] = f;
		List<string> all = new List<string>(go);
		foreach (GogFile f in want) all.Add(f.Name);
		foreach (string n in all)
		{
			string p = Inside(dest, n);
			Known k; GogFile o;
			if (!File.Exists(p) || new FileInfo(p).Length > Huge) continue;
			if (was.TryGetValue(n, out k) && Sha(p) == k.Hash || !add && old.TryGetValue(n, out o) && GogSame(p, o)) continue;
			KeepFile(job, dest, n);
		}
		state = "installing"; Report();
		begun = true;
		SortedDictionary<string, bool> dirs = new SortedDictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
		foreach (string n in go)
		{
			string p = Inside(dest, n);
			for (string d = Path.GetDirectoryName(p); d.Length > dest.Length; d = Path.GetDirectoryName(d)) dirs[d] = true;
			Away(p);
		}
		List<string> deep = new List<string>(dirs.Keys);
		deep.Reverse(); // the inner ones first
		foreach (string d in deep) if (Directory.Exists(d) && Directory.GetFileSystemEntries(d).Length == 0) Directory.Delete(d);
		foreach (GogFile f in want)
		{
			string p = Inside(dest, f.Name);
			Directory.CreateDirectory(Path.GetDirectoryName(p));
			if (File.Exists(p)) Away(p);
			File.Move(f.Part, p);
			File.Delete(f.Part + ".ok");
			Step("placed");
		}
		try { Directory.Delete(Path.Combine(dest, Parts), true); } catch (DirectoryNotFoundException) { }
		if (File.Exists(job["list"])) // no list: GOG's installer put the game there before lists were kept
		{
			StringBuilder b = new StringBuilder();
			foreach (string l in Read(job["list"]).Split('\n'))
			{
				string[] p = l.Split('\t');
				if (p.Length == 4 && !go.Contains(p[3]) && !want.Exists(delegate(GogFile f) { return string.Equals(f.Name, p[3], StringComparison.OrdinalIgnoreCase); })) b.Append(l).Append('\n');
			}
			foreach (GogFile f in want) b.Append(GogLine(f.Name));
			File.WriteAllText(job["list"] + ".new", b.ToString(), new UTF8Encoding(false));
			File.Delete(job["list"]);
			File.Move(job["list"] + ".new", job["list"]);
		}
		if (keptCount > 0) note = keptCount + (keptCount == 1 ? " changed file was" : " changed files were") + " replaced. Your version is in " + kept;
		state = "done";
	}
	/// After GOG's installer updated the game: the DLC that is here gets the files of the new version too, or it would stay behind.
	static void GogDlcAfter(Dictionary<string, string> job)
	{
		string game, version;
		if (!job.TryGetValue("game", out game) || !job.TryGetValue("version", out version) || Directory.GetFiles(dest, "goggame-*.info").Length < 2) return;
		try
		{
			Dictionary<string, GogFile> build = GogList(game, job["lang"], job["token"], "", version, false);
			foreach (string id in new List<string>(gogOf.Keys)) if (gogHere[id] && gogOf[id].Count > 0) { part = "DLC"; GogDlc(job, id, true, build, job["token"]); }
		}
		catch (Paused) { throw; }
		catch (Exception e) { note = "The game is up to date, its DLC may not be: " + e.Message; }
	}
	/// For the Game files window: "id, here (2: no, and it needs GOG's installer), size, download, name" of every owned DLC that has files.
	static void GogDlcList(Dictionary<string, string> job)
	{
		string game = job["game"], token = job["token"], build, version;
		job.TryGetValue("build", out build); job.TryGetValue("version", out version);
		dest = job["install"].TrimEnd('\\');
		try
		{
			// of the version that is installed; of the newest when GOG has no list for that one
			try { GogList(game, job["lang"], token, build ?? "", version ?? "", string.IsNullOrEmpty(build) && string.IsNullOrEmpty(version), true); }
			catch (Exception e) { if (e is WebException) throw; GogList(game, "en", token, "", "", true, true); }
		}
		finally { dest = null; } // a failure must not tidy up in the game's folder
		Dictionary<string, bool> setup = new Dictionary<string, bool>();
		foreach (string id in gogOf.Keys) setup[id] = !gogHere[id] && GogSetup(gogOf[id], token);
		Dictionary<string, string> pics = new Dictionary<string, string>();
		List<string> every = new List<string>(gogOf.Keys);
		for (int at = 0; at < every.Count; at += 40)
			try
			{
				foreach (object p in GogArr(GogJson("https://api.gog.com/products?ids=" + string.Join(",", every.GetRange(at, Math.Min(40, every.Count - at)).ToArray()), null)))
				{ string u = GogStr(GogAt(p, "images"), "logo2x"); if (u.StartsWith("//")) u = "https:" + u; pics[GogStr(p, "id")] = u; }
			}
			catch { } // only pictures
		StringBuilder b = new StringBuilder("ok\n");
		foreach (string id in gogOf.Keys)
		{
			long size = 0, packed = 0;
			foreach (GogFile f in gogOf[id]) { size += f.Size; foreach (GogChunk c in f.Chunks) packed += c.PackedSize; }
			string pic; pics.TryGetValue(id, out pic);
			b.Append(id + "\t" + (size == 0 ? "3" : gogHere[id] ? "1" : setup[id] ? "2" : "0") + "\t" + size + "\t" + packed + "\t" + System.Text.RegularExpressions.Regex.Replace(pic ?? "", "\\s", "") + "\t" + gogNames[id].Replace('\t', ' ').Replace('\n', ' ') + "\n");
		}
		File.WriteAllText(job["answer"] + ".new", b.ToString(), new UTF8Encoding(false));
		File.Delete(job["answer"]);
		File.Move(job["answer"] + ".new", job["answer"]);
		state = "done";
	}

	/// What was delivered under each name: "sha, size, time, name" lines of the list.
	static Dictionary<string, Known> GogListed(string list)
	{
		Dictionary<string, Known> r = Names();
		foreach (string l in Read(list).Split('\n'))
		{
			string[] p = l.Split('\t');
			if (p.Length != 4) continue;
			Known k = new Known(); k.Hash = p[0]; long.TryParse(p[1], out k.Size);
			r[p[3]] = k;
		}
		return r;
	}

	static void RunGogFiles(Dictionary<string, string> job)
	{
		string game = job["game"], token = job["token"], lang, work, some;
		if (!System.Text.RegularExpressions.Regex.IsMatch(game, "^\\d+$")) throw new Exception("refused name");
		if (!job.TryGetValue("lang", out lang) || lang.Length == 0) lang = "en";
		if (!job.TryGetValue("work", out work)) work = "";
		bool fresh = gogAll = work == "";
		if (!fresh) NotRunning(dest);
		state = "verifying"; Report();
		string fixedTo = "", version = "";
		bool oneDlc = work == "add" || work == "remove";
		if (job.TryGetValue("dlc", out some) && some.Length > 0) (work == "remove" ? gogWithout : gogWith).Add(some); else if (oneDlc) throw new Exception("unknown DLC");
		if (work == "verify" || work == "repair" || oneDlc)
		{
			// against the version that is here, never against a newer one: that would call every new file damaged
			job.TryGetValue("build", out fixedTo); job.TryGetValue("version", out version);
			if (string.IsNullOrEmpty(fixedTo)) fixedTo = System.Text.RegularExpressions.Regex.Match(Read(Path.Combine(dest, "goggame-" + game + ".id")), "\"buildId\"\\s*:\\s*\"(\\d+)\"").Groups[1].Value;
			if (fixedTo.Length == 0 && string.IsNullOrEmpty(version)) throw new Exception("it is not known which version this is. Update the game first");
			version = version ?? "";
		}
		Dictionary<string, GogFile> build = GogList(game, lang, token, fixedTo, version, fresh || work == "update");
		way = "files " + gogBuild;
		if (oneDlc) { GogDlc(job, some, work == "add", build, token); return; }
		Dictionary<string, Known> before = GogListed(job["list"]);
		if (fresh)
		{
			// asked before anything large is fetched: can it be set up from here?
			foreach (GogFile f in build.Values)
				if (f.Name.EndsWith(".script", StringComparison.OrdinalIgnoreCase) && f.Name.StartsWith("goggame-", StringComparison.OrdinalIgnoreCase) && f.Size < 1 << 20)
				{
					using (MemoryStream m = new MemoryStream()) { foreach (GogChunk c in f.Chunks) { byte[] b = GogPiece(f, c, token); m.Write(b, 0, b.Length); } GogScript(Encoding.UTF8.GetString(m.ToArray()).TrimStart('\uFEFF')); }
				}
		}
		// what is different here?
		List<GogFile> want = new List<GogFile>();
		int damaged = 0, gone = 0;
		long all = 0, at = 0;
		foreach (GogFile f in build.Values) all += f.Size;
		foreach (GogFile f in build.Values)
		{
			string p = Inside(dest, f.Name);
			if (File.Exists(p)) { if (!GogSame(p, f)) { damaged++; want.Add(f); } } else { gone++; want.Add(f); }
			at += f.Size; Checking(at, Math.Max(all, 1));
		}
		found = damaged + "," + gone + "," + build.Count;
		if (work == "verify") { state = "done"; return; }
		if (want.Count > 0) GogFetch(want, token);
		CheckStop(true);
		NotRunning(dest);
		// copies of what the user changed come first, all of them; only then is anything replaced
		foreach (GogFile f in want)
		{
			string p = Inside(dest, f.Name);
			Known was;
			if (!File.Exists(p) || new FileInfo(p).Length > Huge) continue;
			if (!before.TryGetValue(f.Name, out was) || Sha(p) != was.Hash) KeepFile(job, dest, f.Name);
		}
		state = "installing"; Report();
		if (!fresh) begun = true;
		foreach (GogFile f in want)
		{
			string p = Inside(dest, f.Name);
			Directory.CreateDirectory(Path.GetDirectoryName(p));
			if (File.Exists(p)) Away(p);
			File.Move(f.Part, p);
			File.Delete(f.Part + ".ok");
			Step("placed");
		}
		// what came with the version before and is not part of this one goes, unless the user changed it
		if (work != "repair")
		foreach (KeyValuePair<string, Known> k in before)
		{
			string p = Inside(dest, k.Key);
			if (build.ContainsKey(k.Key) || !File.Exists(p)) continue;
			if (!Weak("mine") && Sha(p) != k.Value.Hash) continue;
			Away(p);
		}
		try { Directory.Delete(Path.Combine(dest, Parts), true); } catch (DirectoryNotFoundException) { }
		try { File.Delete(Path.Combine(dest, Leftover)); } catch (IOException) { }
		if (Directory.GetFiles(dest, "goggame-" + game + ".info").Length == 0) throw new Exception("GOG's list has no " + "goggame-" + game + ".info");
		if (work != "repair") GogWriteList(job["list"], build);
		found = damaged + "," + gone + "," + build.Count;
		if (keptCount > 0) note = keptCount + (keptCount == 1 ? " changed file was" : " changed files were") + " replaced. Your version is in " + kept;
		state = "done";
	}
	/// Uninstall of a game that was installed file by file: what GOG delivered goes, everything else (saves, mods, changed files) stays.
	static string GogFilesRemove(string dir, string list)
	{
		dest = Path.GetFullPath(dir).TrimEnd('\\');
		Dictionary<string, Known> was = GogListed(list);
		if (was.Count == 0 || !Directory.Exists(dest)) return "it is not known which files came with the game";
		NotRunning(dest);
		SortedDictionary<string, bool> dirs = new SortedDictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
		foreach (KeyValuePair<string, Known> k in was)
		{
			string p = Inside(dest, k.Key);
			for (string d = Path.GetDirectoryName(p); d.Length > dest.Length; d = Path.GetDirectoryName(d)) dirs[d] = true;
			if (File.Exists(p) && (Weak("mine") || new FileInfo(p).Length == k.Value.Size && Sha(p) == k.Value.Hash)) Away(p);
		}
		try { Directory.Delete(Path.Combine(dest, Parts), true); } catch (DirectoryNotFoundException) { }
		List<string> deep = new List<string>(dirs.Keys);
		deep.Reverse(); // the inner ones first
		foreach (string d in deep) if (Directory.Exists(d) && Directory.GetFileSystemEntries(d).Length == 0) Directory.Delete(d);
		if (Directory.GetFileSystemEntries(dest).Length == 0) Directory.Delete(dest);
		else
		{
			// a changed goggame file would make the folder look installed
			foreach (string f in Directory.GetFiles(dest, "goggame-*")) Away(f);
			if (Directory.GetFileSystemEntries(dest).Length == 0) Directory.Delete(dest);
			else File.WriteAllText(Path.Combine(dest, Leftover), "Your saves and changed files of this game. Installing it here again uses them.\r\n");
		}
		File.Delete(list);
		return "ok";
	}
	static string GogLine(string name) { FileInfo i = new FileInfo(Inside(dest, name)); return Sha(i.FullName) + "\t" + i.Length + "\t" + i.LastWriteTimeUtc.Ticks + "\t" + name + "\n"; }
	/// Only what GOG delivered: saves and other files in the folder are never on the list, so they are never taken away.
	static void GogWriteList(string file, Dictionary<string, GogFile> build)
	{
		StringBuilder b = new StringBuilder();
		foreach (GogFile f in build.Values) b.Append(GogLine(f.Name));
		Directory.CreateDirectory(Path.GetDirectoryName(file));
		File.WriteAllText(file + ".new", b.ToString(), new UTF8Encoding(false));
		File.Delete(file);
		File.Move(file + ".new", file);
	}
}
]==] }
