--[[
	Downloading an owned itch.io game into a folder of the user's choice.

	The backend only asks itch.io which files the game has; downloads.lua keeps the queue. The download itself runs in a helper of its own (gpe_fetch.exe): it streams to
	disk, unpacks, writes its progress to <data>/downloads/<appid>.status and outlives a UI reload or a Steam restart. The sign-in reaches
	it in a job file that only this Windows user can decrypt (DPAPI) and that it deletes at once; nothing secret is on a command line.
]]

local http = require("http")
local json = require("json")
local logger = require("logger")
local paths = require("paths")

local M = {}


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

// gpe_fetch (Steam Nativefier): downloads and installs one game of a store and reports progress. gpe_fetch.exe <job file>
// A pause (or a lost connection, a restart of the PC) keeps what is there; the next run with the same folder goes on from it.
static partial class GpeFetch
{
	static string statusFile, cancelFile, pauseFile = "", dest, state = "downloading", error = "", folder = "", programs = "", note = "", part = "", found = "";
	static long done, total;
	static string way = ""; // GOG: "files" = put there file by file; anything else = why its own installer had to do it
	static bool created, network; // created: this download made the folder. network: it stopped because of the connection

	// The drive the game goes to is not connected (any more). Said as "drive": downloads.lua waits for it and goes on by itself.
	static bool Away() { return dest != null && !Directory.Exists(Path.GetPathRoot(dest)); }
	static readonly object gate = new object();

	class Paused : Exception { }

	[System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, SetLastError = true)]
	static extern bool MoveFileEx(string from, string to, int flags);

	static void Report()
	{
		lock (gate)
		{
			try
			{
				string s = "state=" + state + "\ndone=" + done + "\ntotal=" + total + "\nfolder=" + folder + "\nprograms=" + programs + "\nerror=" + error
					+ "\ncreated=" + (created ? "1" : "") + "\nnet=" + (network ? "1" : "") + "\nnote=" + note + "\npart=" + part + "\nfound=" + found + "\nbegun=" + (begun ? "1" : "") + "\nway=" + way
					+ "\nat=" + (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds + "\n";
				File.WriteAllText(statusFile + ".tmp", s, new UTF8Encoding(false));
				// another program (a virus scanner, the reader) can hold the file for a moment. The last word on a job has to arrive
				bool last = state == "done" || state == "error" || state == "paused" || state == "cancelled";
				for (int n = 0; !MoveFileEx(statusFile + ".tmp", statusFile, 1) && n < (last ? 100 : 3); n++) Thread.Sleep(30);
			}
			catch { }
		}
	}

	static void CheckCancel()
	{
		if (File.Exists(cancelFile)) throw new OperationCanceledException();
	}

	static int looked;

	// while downloading: cancel or pause, looked for a few times a second
	static void CheckStop(bool now)
	{
		int tick = Environment.TickCount;
		if (!now && tick - looked >= 0 && tick - looked < 200) return;
		looked = tick;
		if (begun && File.Exists(cancelFile)) throw new Paused();
		CheckCancel();
		if (pauseFile.Length > 0 && File.Exists(pauseFile)) throw new Paused();
	}

	// where the file may be asked for: the store's API (or this PC, for testing); where it may be sent on to: https only
	static bool Allowed(Uri u, bool first)
	{
		if (u.Scheme == "http" && u.Host == "127.0.0.1") return true;
		if (u.Scheme != "https") return false;
		return !first || u.Host == "api.itch.io" || u.Host == "api.gog.com" || u.Host == "content-system.gog.com";
	}

	// token null: a file host's address that the store's API gave
	// from > 0: only the rest of the file, if it is still the one with this tag
	static HttpWebResponse Ask(string url, string token, long from = 0, string tag = "")
	{
		Uri u = new Uri(url);
		bool first = token != null;
		for (int hop = 0; hop < 8; hop++)
		{
			if (!Allowed(u, first)) throw new Exception("refused address");
			HttpWebRequest req = (HttpWebRequest)WebRequest.Create(u);
			req.AllowAutoRedirect = false;
			req.UserAgent = "SteamNativefier";
			req.Timeout = 60000;
			req.ReadWriteTimeout = 60000;
			// the sign-in goes to the store's API only, never on to the file host
			if (first) req.Headers["Authorization"] = "Bearer " + token;
			if (from > 0) req.AddRange(from);
			if (from > 0 && tag.Length > 0) req.Headers["If-Range"] = tag;
			HttpWebResponse res = (HttpWebResponse)req.GetResponse();
			int code = (int)res.StatusCode;
			if (code >= 300 && code < 400)
			{
				u = new Uri(u, res.Headers["Location"]);
				res.Close();
				first = false;
				continue;
			}
			if (code != 200 && code != 206) throw new Exception("the store answered " + code);
			return res;
		}
		throw new Exception("too many redirects");
	}

	delegate HttpWebResponse Opener(long from, string tag, bool again);

	static string Read(string file) { if (file == "") return ""; try { return File.ReadAllText(file); } catch (IOException) { return ""; } catch (UnauthorizedAccessException) { return ""; } }

	static void Drop(string file) { foreach (string f in new string[] { file, file + ".tag", file + ".ok" }) try { File.Delete(f); } catch (IOException) { } catch (UnauthorizedAccessException) { } }

	static string Md5Of(string file)
	{
		using (MD5 h = MD5.Create())
		using (FileStream f = File.OpenRead(file)) return BitConverter.ToString(h.ComputeHash(f)).Replace("-", "").ToLowerInvariant();
	}

	// Downloads one file, going on from what an earlier run left of it, and asks again when the connection drops. <file>.tag says which file
	// the part belongs to (its tag and full size), <file>.ok that it is complete and checked. `factor`: room needed, in sizes of the download.
	static void Fetch(Opener open, string file, string md5, long listed, int factor)
	{
		long start = done;
		md5 = md5.ToLowerInvariant();
		if (File.Exists(file) && File.Exists(file + ".ok") && Read(file + ".ok") == "ok" + md5)
		{
			done += new FileInfo(file).Length;
			if (done > total) total = done;
			return;
		}
		File.Delete(file + ".ok");
		for (int tries = 0; ;)
		{
			CheckStop(true);
			string[] known = Read(file + ".tag").Split('\n');
			long have = File.Exists(file) ? new FileInfo(file).Length : 0, full = 0;
			if (known.Length < 3 || known[2] != md5 || !long.TryParse(known[1], out full) || full <= 0 || have > full) { have = 0; full = 0; }
			long before = have;
			try
			{
				if (have == 0 || have < full)
				using (HttpWebResponse res = open(have, have > 0 ? known[0] : "", tries > 0))
				{
					long size = res.ContentLength;
					if (have > 0 && (int)res.StatusCode == 206)
					{
						System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(res.Headers["Content-Range"] ?? "", "^bytes (\\d+)-\\d+/(\\d+)$");
						if (!m.Success || long.Parse(m.Groups[1].Value) != have || long.Parse(m.Groups[2].Value) != full) { Drop(file); tries++; continue; } // another file by now
						size = full;
					}
					else have = 0; // the host sends the whole file
					string tag = res.Headers["ETag"] ?? "";
					File.WriteAllText(file + ".tag", (tag.StartsWith("W/") ? "" : tag) + "\n" + size + "\n" + md5);
					if (size > 0 && start + size > total) total = start + size;
					long most = size > 0 ? size : listed;
					try
					{
						DriveInfo drive = new DriveInfo(Path.GetPathRoot(file));
						if (most > 0 && drive.AvailableFreeSpace < Math.Max(total, start + most) * factor - start - have) throw new InvalidDataException("not enough free space on " + drive.Name);
					}
					catch (ArgumentException) { }
					done = start + have;
					using (Stream from = res.GetResponseStream())
					using (FileStream to = new FileStream(file, have > 0 ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.Read, 1)) // no buffer: a failed write must not fail again while closing
					{
						byte[] buf = new byte[1 << 17];
						int got;
						while ((got = from.Read(buf, 0, Bite(buf.Length))) > 0)
						{
							try { to.Write(buf, 0, got); }
							catch (IOException e)
							{
								int why = System.Runtime.InteropServices.Marshal.GetHRForException(e) & 0xFFFF;
								throw new InvalidDataException(why == 112 || why == 39 ? "not enough free space on " + Path.GetPathRoot(file) : "the file could not be written: " + e.Message);
							}
							have += got;
							done += got;
							if (done > total) total = done;
							Brake(got);
							CheckStop(false);
						}
					}
					if (size > 0 && have < size) throw new IOException("the download stopped early");
				}
				else done = start + have;
				break;
			}
			catch (Exception e)
			{
				WebException w = e as WebException;
				if (w == null && !(e is IOException) || Away()) throw;
				HttpWebResponse r = w != null ? w.Response as HttpWebResponse : null;
				int code = r != null ? (int)r.StatusCode : 0;
				if (code == 416) Drop(file);
				if (have > before) tries = 0;
				if (code >= 400 && code < 500 && code != 416 && code != 408 && code != 429 && tries > 0) throw new Exception("the store refused the download (" + code + ")");
				if (++tries > 6) { network = code == 0 || code >= 500; throw new Exception(network ? "the connection was lost" : "the store answered " + code); }
				for (int n = 0; n < tries * tries * 5; n++) { CheckStop(true); Thread.Sleep(200); }
			}
		}
		if (md5.Length == 32 && Md5Of(file) != md5) { Drop(file); done = start; throw new Exception("the file arrived damaged"); }
		File.WriteAllText(file + ".ok", "ok" + md5);
	}

	// a file the user downloaded themself (the author keeps it on another site): copied, theirs stays where it is
	static void Bring(string from, string file)
	{
		if (!File.Exists(from)) throw new Exception("the file you chose is no longer there");
		total = new FileInfo(from).Length;
		done = 0;
		DriveInfo drive = null;
		try { drive = new DriveInfo(Path.GetPathRoot(file)); } catch (ArgumentException) { }
		if (drive != null && drive.AvailableFreeSpace < total * 2) throw new Exception("not enough free space on " + drive.Name);
		using (FileStream a = new FileStream(from, FileMode.Open, FileAccess.Read, FileShare.Read))
		using (FileStream b = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.Read))
		{
			byte[] buf = new byte[1 << 20];
			int got;
			while ((got = a.Read(buf, 0, buf.Length)) > 0) { b.Write(buf, 0, got); done += got; CheckStop(false); }
		}
	}

	// the folder all games of a store go into, made when it is new (here and not in the backend, which cannot write every alphabet)
	static void MakeRoot(string root)
	{
		try { Directory.CreateDirectory(root); } catch (IOException) { } catch (UnauthorizedAccessException) { }
		if (!Directory.Exists(root)) throw new Exception("the folder " + root + " is not there");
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

	// the programs in a folder as "path*size|..." (neither sign can be in a file name), nearest first; the backend picks the game among them
	// (it cannot list them itself: Lua only sees names the Windows code page has)
	static string Programs(string root)
	{
		StringBuilder all = new StringBuilder();
		Queue<KeyValuePair<string, int>> todo = new Queue<KeyValuePair<string, int>>();
		todo.Enqueue(new KeyValuePair<string, int>(root, 0));
		for (int folders = 0, n = 0; todo.Count > 0 && folders < 400 && n < 80; folders++)
		{
			KeyValuePair<string, int> at = todo.Dequeue();
			try
			{
				foreach (FileInfo f in new DirectoryInfo(at.Key).GetFiles("*.exe"))
				{
					if (!f.Name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || n++ >= 80) continue;
					if (all.Length > 0) all.Append('|');
					all.Append(f.FullName.Substring(root.Length).TrimStart('\\')).Append('*').Append(f.Length);
				}
				if (at.Value < 4) foreach (string d in Directory.GetDirectories(at.Key)) todo.Enqueue(new KeyValuePair<string, int>(d, at.Value + 1));
			}
			catch (UnauthorizedAccessException) { }
			catch (IOException) { }
		}
		return all.ToString();
	}

	// Run diagnostics: a made-up game with letters of several alphabets goes the way a download goes (zip, unpack, list), then away again
	static void Probe(string work, string answer)
	{
		dest = Path.GetFullPath(work).TrimEnd('\\');
		cancelFile = answer + ".cancel";
		string name = "Acci\u00f3n \u30b2\u30fc\u30e0", zip = dest + ".zip";
		if (Directory.Exists(dest) || File.Exists(zip)) throw new Exception("left over from an earlier run");
		try
		{
			using (ZipArchive z = ZipFile.Open(zip, ZipArchiveMode.Create))
				foreach (string n in new string[] { name + ".exe", "UnityCrashHandler64.exe", "readme.txt" })
					using (Stream s = z.CreateEntry(name + "/" + n).Open()) s.Write(new byte[n[0] == 'U' ? 90 : 60], 0, n[0] == 'U' ? 90 : 60);
			Directory.CreateDirectory(dest);
			Bring(zip, zip + ".got");
			Unzip(zip + ".got");
			Flatten();
			string found = Programs(dest), conf = Path.Combine(dest, "conf"), list = Path.Combine(conf, "tmp\\App.resume");
			// an Epic install that was stopped after its last file: exactly one of the finished files is asked for again
			Directory.CreateDirectory(Path.GetDirectoryName(list));
			File.WriteAllText(list, "a:UnityCrashHandler64.exe\nb:readme.txt\nc:" + name + ".exe\n", new UTF8Encoding(false));
			bool again = OneAgain(conf, "App") && Read(list) == "a:UnityCrashHandler64.exe\nc:" + name + ".exe\n";
			// uninstalled and installed again: a save and a changed file are kept, the game's own files are not
			string mine = dest + ".kept", came = dest + ".list", rows = "";
			List<string> all = new List<string>();
			Under(dest, "", all);
			foreach (string n in all) { FileInfo i = new FileInfo(Inside(dest, n)); rows += Sha(i.FullName) + "\t" + i.Length + "\t" + i.LastWriteTimeUtc.Ticks + "\t" + n + "\n"; }
			File.WriteAllText(came, rows, new UTF8Encoding(false));
			Directory.CreateDirectory(Path.Combine(dest, "saves"));
			File.WriteAllText(Path.Combine(dest, "saves\\one.sav"), "one");
			File.WriteAllText(Path.Combine(dest, "readme.txt"), "changed");
			bool kept = KeepOwn(dest, came, mine, name) == 2;
			File.Delete(Path.Combine(dest, "saves\\one.sav"));
			kept = kept && PutOwn(dest, mine, name) == 1 && Read(Path.Combine(dest, "saves\\one.sav")) == "one";
			File.WriteAllText(answer, name + "\n" + found + "\n" + (again ? "again" : "") + "\n" + (kept ? "kept" : "") + "\n", new UTF8Encoding(false));
		}
		finally
		{
			if (File.Exists(dest + ".list")) File.Delete(dest + ".list");
			if (Directory.Exists(dest + ".kept")) Directory.Delete(dest + ".kept", true);
			if (File.Exists(zip + ".got")) File.Delete(zip + ".got");
			if (File.Exists(zip)) File.Delete(zip);
			if (Directory.Exists(dest)) Directory.Delete(dest, true);
		}
	}

	static string Text(string url, string token)
	{
		using (HttpWebResponse res = Ask(url, token))
		using (StreamReader r = new StreamReader(res.GetResponseStream(), Encoding.UTF8)) return r.ReadToEnd();
	}

	// GOG: its own offline installer (one or more files), checked, then run without questions into the game's folder
	static void RunGog(Dictionary<string, string> job)
	{
		string setup = Path.Combine(dest, "gpe-setup");
		Directory.CreateDirectory(setup);
		List<string> links = new List<string>(), sums = new List<string>(), files = new List<string>();
		string program = null;
		// all addresses first: the sign-in may run out during a long download
		for (int n = 1; job.ContainsKey("url" + n); n++)
		{
			string answer = Text(job["url" + n], job["token"]);
			string link = Field(answer, "downlink"), sum = Field(answer, "checksum");
			if (link == null) throw new Exception("GOG gave no address for the installer");
			string name = Path.GetFileName(Uri.UnescapeDataString(new Uri(link).AbsolutePath));
			if (name.Length == 0 || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) throw new Exception("refused file name");
			if (program == null && name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) program = Path.Combine(setup, name);
			string md5 = "";
			if (sum != null)
			{
				try { md5 = System.Text.RegularExpressions.Regex.Match(Text(sum, null), "\\smd5=\"([0-9a-fA-F]{32})\"").Groups[1].Value; }
				catch (WebException) { }
			}
			links.Add(link); sums.Add(md5); files.Add(Path.Combine(setup, name));
			CheckStop(true);
		}
		if (program == null) throw new Exception("GOG offers no Windows installer for it");
		long.TryParse(job["size"], out total);
		// parts of an installer GOG has replaced since
		foreach (string f in Directory.GetFiles(setup)) if (!files.Exists(delegate(string x) { return f.StartsWith(x, StringComparison.OrdinalIgnoreCase); })) File.Delete(f);
		for (int n = 0; n < links.Count; n++)
		{
			int at = n;
			Fetch(delegate(long from, string tag, bool again)
			{
				if (again) links[at] = Field(Text(job["url" + (at + 1)], job["token"]), "downlink") ?? links[at]; // the address runs out after a while
				return Ask(links[at], null, from, tag);
			}, files[n], sums[n], total, 2);
		}
		CheckCancel();
		bool update = job.ContainsKey("refresh");
		if (update) { state = "verifying"; NotRunning(dest); GogKeep(job); CheckCancel(); NotRunning(dest); }
		// what lies there before the first install (kept saved games) is the user's, not GOG's
		Dictionary<string, string> before = Names2();
		if (!update) EachFile(dest, "", delegate(string n, FileInfo i) { before[n] = i.Length + "|" + i.LastWriteTimeUtc.Ticks; });
		state = "installing";
		Report();
		// GOG's installers ask for administrator rights: Windows shows its own question
		string log = Path.Combine(Path.GetDirectoryName(statusFile), "gog-setup.log");
		try { File.Delete(log); } catch { }
		ProcessStartInfo si = new ProcessStartInfo(program, "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /MERGETASKS=\"!desktopicon\" /LOG=\"" + log + "\" /DIR=\"" + dest + "\"");
		si.UseShellExecute = true;
		if (!Weak("ask")) si.Verb = "runas";
		int code;
		try
		{
			using (Process p = Process.Start(si)) { if (update) begun = true; p.WaitForExit(); code = p.ExitCode; }
		}
		catch (System.ComponentModel.Win32Exception e)
		{
			if (e.NativeErrorCode == 1223) throw new Exception("Windows was not allowed to run the installer");
			throw;
		}
		// some of these installers crash while closing, after everything is in place: their log decides, not the exit code
		if (code != 0 && !Succeeded(log)) throw new Exception("GOG's installer ended with error " + code);
		if (Directory.GetFiles(dest, "goggame-*").Length == 0) throw new Exception("GOG's installer did not install the game");
		try { Directory.Delete(setup, true); } catch { }
		try { File.Delete(Path.Combine(dest, Leftover)); } catch { }
		Dictionary<string, string> own = Names2();
		if (update) GogPutBack(job, own);
		else foreach (KeyValuePair<string, string> k in before) { FileInfo i = new FileInfo(Inside(dest, k.Key)); if (i.Exists && i.Length + "|" + i.LastWriteTimeUtc.Ticks == k.Value) own[k.Key] = null; }
		// no list: it cannot be updated from here later, but it is installed
		if (job.ContainsKey("list")) try { WriteList(dest, job["list"], own); if (update) File.Delete(job["list"] + ".kept"); } catch (Exception) { if (update) throw; }
		if (update) GogDlcAfter(job);
		state = "done";
	}
	static Dictionary<string, string> Names2() { return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); }

	/// Before GOG's installer runs over an installed game: a checked copy of every file that is not as GOG delivered it (settings, saves, mods).
	/// Written down, so that an installer that was stopped and starts again does not take its own half work for the user's.
	static void GogKeep(Dictionary<string, string> job)
	{
		string notes = job["list"] + ".kept";
		string[] had = Read(notes).Split('\n');
		if (job.ContainsKey("begun") && !Weak("resume") && had.Length > 1 && Directory.Exists(had[0]))
		{
			// what is different by now is the installer's half work, or was written since: a copy more, to be sure
			for (int n = 1; n < had.Length; n++)
			{
				int cut = had[n].LastIndexOf('\t');
				if (cut < 0) continue;
				string name = had[n].Substring(cut + 1), f = Inside(dest, name), copy = Inside(had[0], name);
				if (had[n][0] == '-' && File.Exists(f) && File.Exists(copy) && Sha(f) != Sha(copy)) KeepFile(job, dest, name);
			}
			return;
		}
		Dictionary<string, string[]> came = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
		foreach (string l in Read(job["list"]).Split('\n')) { string[] c = l.Split('\t'); if (c.Length == 4) came[c[3]] = c; }
		if (came.Count == 0) throw new Exception("it is not known which files came with the game");
		StringBuilder b = new StringBuilder();
		EachFile(dest, "", delegate(string n, FileInfo i)
		{
			if (n.StartsWith("gpe-setup/", StringComparison.OrdinalIgnoreCase) || i.Length > Huge) return;
			string[] c;
			bool shipped = came.TryGetValue(n, out c);
			if (shipped && (i.Length + "|" + i.LastWriteTimeUtc.Ticks == c[1] + "|" + c[2] || i.Length.ToString() == c[1] && Sha(i.FullName) == c[0])) return;
			KeepFile(job, dest, n);
			b.Append(shipped ? c[0] + "\t" + c[1] + "\t0" : "-").Append('\t').Append(n).Append('\n');
		});
		File.WriteAllText(notes, (kept ?? Path.GetDirectoryName(notes)) + "\n" + b, new UTF8Encoding(false));
	}

	/// After it: the user's file goes back where GOG's own is still the same as before. Where the new version brings another one, that stays
	/// and the copy is kept. A copy of a file nothing happened to goes.
	static void GogPutBack(Dictionary<string, string> job, Dictionary<string, string> own)
	{
		string[] had = Read(job["list"] + ".kept").Split('\n');
		keptCount = 0;
		for (int n = 1; n < had.Length; n++)
		{
			int cut = had[n].LastIndexOf('\t');
			if (cut < 0) continue;
			string name = had[n].Substring(cut + 1), came = had[n].Substring(0, cut), copy = Inside(had[0], name), f = Inside(dest, name);
			if (came == "-") came = null;
			if (!File.Exists(copy)) continue;
			string mine = Sha(copy), now = File.Exists(f) ? Sha(f) : "";
			if (now != mine)
			{
				if (now == "" ? came != null : came == null || now != came.Split('\t')[0]) { keptCount++; continue; }
				if (Weak("putback")) continue;
				if (now != "") Away(f);
				Directory.CreateDirectory(Path.GetDirectoryName(f));
				File.Copy(copy, f);
				if (Sha(f) != mine) throw new Exception("a changed file could not be put back: " + name);
			}
			own[name] = came;
			Away(copy);
		}
		if (keptCount > 0) note = keptCount + (keptCount == 1 ? " changed file was" : " changed files were") + " replaced. Your version is in " + had[0];
		else if (had.Length > 2) Gone(had[0]);
	}

	// Runs GOG's own uninstaller of one game; saved games stay where they are. Administrator rights are needed, also to answer its question,
	// so this program starts itself again with them.
	static string GogRemove(string exe, string info, string log)
	{
		if (!File.Exists(exe)) return "GOG's uninstaller is not in the game's folder";
		ProcessStartInfo si = new ProcessStartInfo(System.Reflection.Assembly.GetExecutingAssembly().Location, "--gog-run \"" + exe + "\" \"" + info + "\" \"" + log + "\"");
		si.UseShellExecute = true;
		si.Verb = "runas";
		si.WindowStyle = ProcessWindowStyle.Hidden;
		try { using (Process p = Process.Start(si)) { p.WaitForExit(); return p.ExitCode == 0 ? "ok" : "GOG's uninstaller stopped before it was done"; } }
		catch (System.ComponentModel.Win32Exception e)
		{
			if (e.NativeErrorCode == 1223) return "Windows was not allowed to run GOG's uninstaller";
			throw;
		}
	}

	const string Leftover = "gpe-uninstalled.txt";

	static int GogRun(string exe, string info, string log)
	{
		try { File.Delete(log); } catch { }
		ProcessStartInfo si = new ProcessStartInfo(exe, "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /LOG=\"" + log + "\"");
		si.UseShellExecute = false;
		using (Process.Start(si)) { }
		// it carries on from a copy of itself in the temp folder and deletes its own program last
		for (int tick = 0, quiet = 0; quiet < 10; tick++, Thread.Sleep(10))
		{
			EnumWindows(delegate(IntPtr h, IntPtr x) { KeepSaves(h, log); return true; }, IntPtr.Zero);
			if (tick % 50 != 0) continue;
			if (!File.Exists(exe) && !File.Exists(info))
			{
				// what stays (saved games) is found again by the next install
				string left = Path.GetDirectoryName(exe);
				for (int w = 0; w < 100 && UninstallerRuns(); w++) Thread.Sleep(100); // its last files go after these two
				// GOG's setup helpers (DirectX, Visual C++): its uninstaller leaves them lying there, 40 MB and more
				try { string redist = Path.Combine(left, "__redist"); if (Directory.Exists(redist)) Directory.Delete(redist, true); } catch { }
				try { if (Directory.Exists(left) && Directory.GetFiles(left, "*", SearchOption.AllDirectories).Length == 0) Directory.Delete(left, true); } catch { } // no saved game in it
				try { if (Directory.Exists(left)) File.WriteAllText(Path.Combine(left, Leftover), "Steam Nativefier uninstalled this GOG game and kept its saved games here. Installing it again uses this folder."); } catch { }
				return 0;
			}
			quiet = UninstallerRuns() ? 0 : quiet + 1;
		}
		return 1;
	}

	static bool UninstallerRuns()
	{
		bool busy = false;
		foreach (Process p in Process.GetProcesses())
			using (p) if (IsUninstaller(p.ProcessName)) busy = true;
		return busy;
	}

	static bool IsUninstaller(string name)
	{
		return name.StartsWith("_iu", StringComparison.OrdinalIgnoreCase) || name.StartsWith("unins", StringComparison.OrdinalIgnoreCase) || name.StartsWith("_unins", StringComparison.OrdinalIgnoreCase);
	}

	// "Do you want to keep all saved games?" comes even in its silent mode: always Yes. Any other question is left for the user.
	static void KeepSaves(IntPtr h, string log)
	{
		StringBuilder cls = new StringBuilder(32);
		if (!IsWindowVisible(h) || GetClassName(h, cls, 32) == 0 || cls.ToString() != "#32770") return;
		uint id;
		GetWindowThreadProcessId(h, out id);
		try
		{
			using (Process p = Process.GetProcessById((int)id)) if (!IsUninstaller(p.ProcessName)) return;
			string said;
			using (StreamReader r = new StreamReader(new FileStream(log, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))) said = r.ReadToEnd();
			int at = said.LastIndexOf("Message box (Yes/No):");
			if (at < 0 || !System.Text.RegularExpressions.Regex.IsMatch(said.Substring(at), "want to keep .*save", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) return;
		}
		catch (Exception) { return; }
		if (GetDlgItem(h, 6) != IntPtr.Zero) PostMessage(h, 0x111, (IntPtr)6, GetDlgItem(h, 6)); // a message box: its Yes button
		else PostMessage(h, 0x466, (IntPtr)6, IntPtr.Zero); // a task dialog: click Yes
	}

	delegate bool WindowSeen(IntPtr h, IntPtr x);
	[System.Runtime.InteropServices.DllImport("user32.dll")]
	static extern bool EnumWindows(WindowSeen f, IntPtr x);
	[System.Runtime.InteropServices.DllImport("user32.dll")]
	static extern bool IsWindowVisible(IntPtr h);
	[System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
	static extern int GetClassName(IntPtr h, StringBuilder s, int max);
	[System.Runtime.InteropServices.DllImport("user32.dll")]
	static extern uint GetWindowThreadProcessId(IntPtr h, out uint id);
	[System.Runtime.InteropServices.DllImport("user32.dll")]
	static extern IntPtr GetDlgItem(IntPtr h, int id);
	[System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
	static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);

	static bool Succeeded(string log)
	{
		try
		{
			using (StreamReader r = new StreamReader(new FileStream(log, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)))
				return r.ReadToEnd().Contains("Installation process succeeded.");
		}
		catch (IOException) { return false; }
	}

	static string Field(string json, string name)
	{
		System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(json, "\"" + name + "\"\\s*:\\s*\"([^\"]+)\"");
		return m.Success ? m.Groups[1].Value.Replace("\\/", "/").Replace("\\u0026", "&") : null;
	}

	// ---- legendary (Epic), a separate program the user downloaded on request -----------------------------------------------------------------
	static string lastError = "";
	static long legBase, legSize; // bytes of the items before this one (or already here), and what this one still downloads
	static bool legSized, legCrashed; // legendary said how much it downloads; it broke off with an error of its own code

	static double Num(string s) { double d; return double.TryParse(s, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out d) ? d : 0; }

	// Runs legendary with its own config folder and reports its "Progress: 12.3%" lines. The cancel file ends it and everything it started.
	static int Leg(string exe, string config, string args, bool progress, string secret, List<string> output = null)
	{
		// a limit set while it runs unbraked: started again, it goes on from where it was
		for (;;) { int rc = LegOnce(exe, config, args, progress, secret, output); if (rc != Again) return rc; }
	}
	const int Again = -77077;
	static int LegOnce(string exe, string config, string args, bool progress, string secret, List<string> output)
	{
		bool braked = progress && Limit() > 0;
		// it gives up on a connection that is silent for 10 s: at a low speed only a few may share it
		if (braked && Limit() < 1000000) args += " --max-workers 2";
		ProcessStartInfo psi = new ProcessStartInfo(exe, args);
		psi.UseShellExecute = false;
		psi.CreateNoWindow = true;
		psi.RedirectStandardOutput = true;
		psi.RedirectStandardError = true;
		psi.StandardOutputEncoding = Encoding.UTF8;
		psi.StandardErrorEncoding = Encoding.UTF8;
		psi.EnvironmentVariables["LEGENDARY_CONFIG_PATH"] = config;
		psi.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";
		psi.EnvironmentVariables["PYTHONUTF8"] = "1";
		if (braked) { psi.EnvironmentVariables["HTTPS_PROXY"] = "http://127.0.0.1:" + Gate(); psi.EnvironmentVariables["NO_PROXY"] = ""; }
		bool crash = false;
		DataReceivedEventHandler on = delegate(object s, DataReceivedEventArgs e)
		{
			if (e.Data == null) return;
			string line = e.Data;
			if (progress)
			{
				System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(line, "Download size:\\s*([0-9.]+) MiB");
				if (m.Success)
				{
					legSize = (long)(Num(m.Groups[1].Value) * 1048576);
					legSized = legSize > 0;
					// going on after a pause: legendary only counts what is still missing
					if (total > legBase) legBase = Math.Max(legBase, total - legSize);
					total = legBase + legSize;
					done = legBase;
				}
				m = System.Text.RegularExpressions.Regex.Match(line, "Progress:\\s*([0-9.]+)%");
				if (m.Success && legSize > 0) done = legBase + (long)(legSize * Num(m.Groups[1].Value) / 100);
			}
			// it crashed: the reason is the last line of what Python prints then, not the "failed to execute" after it
			if (line.IndexOf("names will be obfuscated", StringComparison.Ordinal) >= 0) line = "ERROR: " + line;
			if (line.StartsWith("Traceback", StringComparison.Ordinal)) crash = legCrashed = true;
			else if (crash && line.Length > 0 && line[0] != ' ' && line[0] != '[') { crash = false; line = "ERROR: " + line; }
			else if (crash || line.StartsWith("[PYI-", StringComparison.Ordinal) && lastError.Length > 0) return;
			if (line.IndexOf("ERROR", StringComparison.Ordinal) >= 0 || line.IndexOf("CRITICAL", StringComparison.Ordinal) >= 0 || line.IndexOf("Traceback", StringComparison.Ordinal) >= 0)
			{
				string t = line;
				int i = t.IndexOf(": ", StringComparison.Ordinal);
				if (i >= 0 && i < 40) t = t.Substring(i + 2);
				if (secret.Length > 0) t = t.Replace(secret, "");
				lastError = System.Text.RegularExpressions.Regex.Replace(t, "[0-9a-fA-F]{24,}", "").Trim();
				if (lastError.Length > 160) lastError = lastError.Substring(0, 160);
			}
		};
		using (Process p = Process.Start(psi))
		{
			if (output != null) p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) output.Add(e.Data); };
			else p.OutputDataReceived += on;
			p.ErrorDataReceived += on;
			p.BeginOutputReadLine();
			p.BeginErrorReadLine();
			while (!p.WaitForExit(300))
			{
				bool pause = progress && pauseFile.Length > 0 && File.Exists(pauseFile);
				if (begun && File.Exists(cancelFile)) pause = true;
				bool late = progress && !braked && legSized && Limit() > 0;
				if (pause || late || (progress && File.Exists(cancelFile)))
				{
					try { using (Process k = Process.Start(new ProcessStartInfo("taskkill.exe", "/T /F /PID " + p.Id) { CreateNoWindow = true, UseShellExecute = false })) k.WaitForExit(5000); } catch { }
					try { p.Kill(); } catch { }
					if (pause) throw new Paused();
					if (late && !File.Exists(cancelFile)) { p.WaitForExit(5000); lastError = ""; legSized = legCrashed = false; return Again; }
					throw new OperationCanceledException();
				}
			}
			p.WaitForExit();
			return p.ExitCode;
		}
	}

	// Stopped after the last file arrived, but before legendary wrote the game down: started again it finds nothing to download and breaks off
	// (0.21.1), every time. Its list of finished files loses the smallest one, so that one comes again and the install ends as it should.
	static bool OneAgain(string config, string app)
	{
		string list = Path.Combine(Path.Combine(config, "tmp"), app + ".resume");
		List<string> lines = new List<string>(Read(list).Split('\n'));
		int pick = -1;
		long least = long.MaxValue;
		for (int n = 0; n < lines.Count; n++)
		{
			int c = lines[n].IndexOf(':');
			if (c < 1) continue;
			try
			{
				FileInfo f = new FileInfo(Inside(dest, lines[n].Substring(c + 1).Trim()));
				if (f.Exists && f.Length > 0 && f.Length < least) { least = f.Length; pick = n; }
			}
			catch (Exception) { }
		}
		if (pick < 0) return false;
		lines.RemoveAt(pick);
		File.WriteAllText(list, string.Join("\n", lines.ToArray()), new UTF8Encoding(false));
		return true;
	}

	static bool Has(string config, string app) { return Read(Path.Combine(config, "installed.json")).IndexOf("\"" + app + "\"", StringComparison.Ordinal) >= 0; }

	// The game, then the DLC asked for, each an install of its own: one that is done is not asked for again after a pause.
	static void RunLegendary(Dictionary<string, string> job)
	{
		string exe = job["exe"], config = job["config"], app = job["app"], root = job["root"], code = job["code"], keep, dlc;
		if (!File.Exists(exe)) throw new Exception("legendary is not downloaded");
		List<string> items = new List<string>(new string[] { app });
		if (job.TryGetValue("dlc", out dlc)) foreach (string d in dlc.Split(',')) if (d.Length > 0) items.Add(d);
		foreach (string i in items) if (!System.Text.RegularExpressions.Regex.IsMatch(i, "^[A-Za-z0-9_.\\-]+$")) throw new Exception("refused name");
		if (!System.Text.RegularExpressions.Regex.IsMatch(code, "^[0-9a-fA-F]+$")) throw new Exception("refused name");
		Directory.CreateDirectory(config);
		string user = Path.Combine(config, "user.json");
		if (dest != null) { }
		else if (job.TryGetValue("keep", out keep) && keep.Length > 0) { dest = Path.GetFullPath(keep).TrimEnd('\\'); created = !Directory.Exists(dest); }
		else
		{
			MakeRoot(root);
			dest = Path.Combine(root, job["name"]);
			for (int n = 1; Directory.Exists(dest) && Directory.GetFileSystemEntries(dest).Length > 0; n++) dest = Path.Combine(root, job["name"] + (n == 1 ? " (Epic)" : " (Epic " + n + ")"));
			dest = Path.GetFullPath(dest).TrimEnd('\\');
			created = !Directory.Exists(dest);
		}
		Directory.CreateDirectory(dest);
		folder = dest;
		try
		{
			// its own sign-in from the one-time code: it never sees (or rotates) the stored one
			lastError = "";
			Leg(exe, config, "auth --token " + code, false, code);
			if (!File.Exists(user)) throw new Exception(lastError.Length > 0 ? lastError : "Epic did not accept the sign-in");
			int missed = 0;
			string why = "", chosen, only = " --skip-sdl"; // the optional packs that were ticked; legendary remembers them for updates
			if (job.TryGetValue("tags", out chosen) && chosen.Length > 0)
			{
				only = "";
				foreach (string t in chosen.Split('|')) { if (!System.Text.RegularExpressions.Regex.IsMatch(t, "^[A-Za-z0-9_.\\-]*$")) throw new Exception("refused name"); only += " --install-tag=" + t; }
			}
			for (int n = 0; n < items.Count; n++)
			{
				if (Has(config, items[n])) continue;
				CheckStop(true);
				part = n == 0 ? "" : items.Count == 2 ? "DLC" : "DLC " + n + " of " + (items.Count - 1);
				lastError = "";
				legSize = 0;
				legSized = legCrashed = false;
				string install = "-y install " + items[n] + (n == 0 ? " --game-folder \"" + dest + "\"" + only : " --skip-sdl") + " --skip-dlcs";
				int rc = Leg(exe, config, install, true, "");
				if (legCrashed && !legSized && !Has(config, items[n]) && OneAgain(config, items[n]))
				{
					lastError = "";
					rc = Leg(exe, config, install, true, "");
				}
				string said = lastError;
				if (rc != 0 || !Has(config, items[n]))
				{
					network = System.Text.RegularExpressions.Regex.IsMatch(said, "connection|timed out|getaddrinfo|max retries|temporarily", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
					if (n == 0 || network) throw new Exception(said.Length > 0 ? said : "Epic's installer ended with error " + rc);
					missed++;
					why = said.Length > 0 ? said : "error " + rc;
					continue;
				}
				done = legBase = total;
			}
			if (missed > 0) note = (missed == 1 ? "One DLC could not be installed: " : missed + " DLC could not be installed: ") + why;
			try { File.Delete(Path.Combine(dest, Leftover)); } catch { }
			state = "done";
		}
		finally
		{
			try { Leg(exe, config, "auth --delete", false, ""); } catch { }
			try { File.Delete(user); } catch { }
		}
	}

	// ---- taking care of an installed game: update, check, repair, DLC -------------------------------------------------------------------------
	// Rule: what the store did not put there is not touched. A file that is about to be replaced or deleted and is not what the store delivered
	// (a save, a settings file, a mod) is copied to "Replaced files" first, and that copy is read back.
	static bool begun; // files of the game have been changed: from here on it can be paused, not cancelled
	static List<string> weak = new List<string>(); // tests only: protections that are off
	static bool Weak(string s) { return weak.Contains(s); }
	static string hold = "";
	static void Step(string name) // tests only: waits here until the test has done something
	{
		if (hold != name) return;
		hold = "";
		File.WriteAllText(statusFile + ".at", name);
		while (File.Exists(statusFile + ".at")) Thread.Sleep(20);
	}
	const long Huge = 512L << 20; // damaged files above this are not kept: no save is that large

	class Known { public string Hash; public long Size; }
	static Dictionary<string, Known> Names() { return new Dictionary<string, Known>(StringComparer.OrdinalIgnoreCase); }

	static string Sha(string file)
	{
		using (SHA1 h = SHA1.Create())
		using (FileStream f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16)) return BitConverter.ToString(h.ComputeHash(f)).Replace("-", "").ToLowerInvariant();
	}

	[System.Runtime.InteropServices.DllImport("kernel32.dll")]
	static extern IntPtr OpenProcess(uint access, bool inherit, int id);
	[System.Runtime.InteropServices.DllImport("kernel32.dll")]
	static extern bool CloseHandle(IntPtr h);
	[System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
	static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder name, ref uint size);

	static void NotRunning(string dir)
	{
		if (Weak("running")) return;
		foreach (Process p in Process.GetProcesses())
			using (p)
			{
				IntPtr h = OpenProcess(0x1000, false, p.Id);
				if (h == IntPtr.Zero) continue;
				StringBuilder b = new StringBuilder(4096);
				uint n = 4000;
				bool ok = QueryFullProcessImageName(h, 0, b, ref n);
				CloseHandle(h);
				if (ok && b.ToString().StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase)) throw new Exception("the game is running. Close it first");
			}
	}

	const string Own = "Uninstalled ";
	/// Where the files of one game are kept: a folder with its name.
	static string Shelf(string replaced, string name) { return Path.Combine(replaced, System.Text.RegularExpressions.Regex.Replace(name, "[<>:\"/\\\\|?*\\x00-\\x1f\\s]+", " ").Trim(' ', '.')); }

	static void Under(string dir, string at, List<string> names) // links are not followed
	{
		DirectoryInfo d = new DirectoryInfo(dir);
		foreach (FileInfo i in d.GetFiles()) names.Add(at + i.Name);
		foreach (DirectoryInfo s in d.GetDirectories()) if ((s.Attributes & FileAttributes.ReparsePoint) == 0) Under(s.FullName, at + s.Name + "/", names);
	}

	/// Before a game's folder goes: a checked copy of what the store did not deliver (saves, settings, changed files). Throws when it cannot be made,
	/// and then nothing is removed. Without a list (installed before there was one) what was written after the install counts.
	static int KeepOwn(string dir, string list, string replaced, string name)
	{
		if (Weak("keep")) return 0;
		Dictionary<string, string[]> came = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
		foreach (string l in Read(list).Split('\n')) { string[] c = l.Split('\t'); if (c.Length == 4) came[c[3]] = c; }
		DateTime made = Directory.GetCreationTimeUtc(dir).AddMinutes(10);
		List<string> all = new List<string>(), own = new List<string>();
		Under(dir, "", all);
		long bytes = 0;
		foreach (string n in all)
		{
			FileInfo i = new FileInfo(Inside(dir, n));
			string[] c;
			if (came.Count == 0) { if (i.Length > 64L << 20 || i.LastWriteTimeUtc < made && i.CreationTimeUtc < made) continue; }
			else if (i.Length > Huge || came.TryGetValue(n, out c) && (i.Length + "|" + i.LastWriteTimeUtc.Ticks == c[1] + "|" + c[2] || c[0] != "-" && i.Length.ToString() == c[1] && Sha(i.FullName) == c[0])) continue;
			own.Add(n); bytes += i.Length;
		}
		if (own.Count == 0) return 0;
		string at = Shelf(replaced, name), day = Own + DateTime.Now.ToString("yyyy-MM-dd HH.mm.ss"), to = Path.Combine(at, day);
		for (int n = 2; Directory.Exists(to); n++) to = Path.Combine(at, day + " (" + n + ")");
		Directory.CreateDirectory(at);
		if (new DriveInfo(Path.GetPathRoot(Path.GetFullPath(at))).AvailableFreeSpace < bytes + (50L << 20)) throw new Exception("there is no room to keep your saves");
		string part = to + ".part";
		foreach (string n in own)
		{
			string from = Inside(dir, n), t = Inside(part, n), was = Sha(from);
			Directory.CreateDirectory(Path.GetDirectoryName(t));
			File.Copy(from, t, true);
			File.SetAttributes(t, FileAttributes.Normal);
			using (FileStream f = new FileStream(t, FileMode.Open, FileAccess.ReadWrite)) f.Flush(true);
			File.SetLastWriteTimeUtc(t, File.GetLastWriteTimeUtc(from));
			if (Sha(t) != was || Sha(from) != was) throw new Exception("your saves could not be copied safely");
		}
		Directory.Move(part, to);
		return own.Count;
	}

	/// After a new install: what the last uninstall kept goes back, only where the game has no file of that name. The copy stays.
	static int PutOwn(string dir, string replaced, string name)
	{
		string at = Shelf(replaced, name), last = "";
		if (!Directory.Exists(at)) return 0;
		foreach (string d in Directory.GetDirectories(at, Own + "*")) if (!d.EndsWith(".part") && string.CompareOrdinal(d, last) > 0) last = d;
		if (last == "") return 0;
		List<string> all = new List<string>();
		Under(last, "", all);
		int n = 0;
		foreach (string f in all)
		{
			string t = Inside(dir, f);
			if (File.Exists(t)) continue;
			Directory.CreateDirectory(Path.GetDirectoryName(t));
			File.Copy(Inside(last, f), t + ".gpe-new", true);
			if (Sha(t + ".gpe-new") != Sha(Inside(last, f))) { File.Delete(t + ".gpe-new"); throw new Exception("not the same"); } // (then the note says where they all are)
			File.Move(t + ".gpe-new", t);
			n++;
		}
		return n;
	}

	static string kept; // the folder of this job's copies
	/// A checked copy of one file of the game before it goes. Throws when it cannot be made: then the file stays, and nothing goes on.
	static void KeepFile(Dictionary<string, string> job, string root, string name)
	{
		if (Weak("keep")) return;
		string from = Inside(root, name);
		if (kept == null)
		{
			string at = Shelf(job["replaced"], job["name"]), day = DateTime.Now.ToString("yyyy-MM-dd HH.mm.ss");
			for (int n = 1; kept == null || Directory.Exists(kept); n++) kept = Path.Combine(at, day + (n == 1 ? "" : " (" + n + ")"));
		}
		string to = Inside(kept, name);
		Directory.CreateDirectory(Path.GetDirectoryName(to));
		string was = Sha(from);
		File.Copy(from, to, true);
		File.SetAttributes(to, FileAttributes.Normal);
		using (FileStream f = new FileStream(to, FileMode.Open, FileAccess.ReadWrite)) f.Flush(true);
		Step("kept");
		if (!Weak("readback") && (Sha(to) != was || Sha(from) != was)) throw new Exception("a changed file could not be copied safely: " + name);
		keptCount++;
	}
	static int keptCount;

	// legendary writes a new file straight under its own name, so one that was stopped leaves it half written. Those are noted with what is in
	// them, or the next start would take them for files the user changed. One that is different by then is the user's after all.
	static Dictionary<string, string> halves = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
	static List<string> absent = new List<string>();
	static bool Half(string name, string hash) { string h; return !Weak("half") && halves.TryGetValue(name, out h) && h == hash; }
	static void Awaited(IEnumerable<string> names) { foreach (string n in names) if (!File.Exists(Inside(dest, n))) absent.Add(n); }
	static void NoteHalves(string file, string config, List<string> apps)
	{
		StringBuilder b = new StringBuilder();
		Dictionary<string, bool> whole = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase), said = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
		foreach (string app in apps)
			foreach (string end in new string[] { ".resume", ".repair" })
				foreach (string l in Read(Path.Combine(Path.Combine(config, "tmp"), app + end)).Split('\n')) { int c = l.IndexOf(':'); if (c > 0) whole[l.Substring(c + 1).Trim().Replace('\\', '/')] = true; }
		foreach (string n in absent)
		{
			string f = Inside(dest, n);
			if (whole.ContainsKey(n) || said.ContainsKey(n) || !File.Exists(f)) continue;
			said[n] = true;
			b.Append(Sha(f)).Append(':').Append(n).Append('\n');
		}
		Directory.CreateDirectory(Path.GetDirectoryName(file));
		File.WriteAllText(file, b.ToString(), new UTF8Encoding(false));
	}

	static void Away(string file) // a file of the game that goes: read-only ones too
	{
		FileAttributes a = File.GetAttributes(file);
		if ((a & FileAttributes.ReadOnly) != 0) File.SetAttributes(file, a & ~FileAttributes.ReadOnly);
		File.Delete(file);
	}

	/// The files of a build as Epic lists them: the installed one, or the one offered now. (Without --manifest legendary 0.21.1 always answers
	/// with the newest build, also for an installed game.)
	static Dictionary<string, string> manifests = new Dictionary<string, string>();
	static Dictionary<string, Known> ListOf(string exe, string config, string app, bool now, string tags)
	{
		if (!now && (!manifests.ContainsKey(app) || !File.Exists(manifests[app]))) throw new Exception("the list of this version's files is missing");
		List<string> lines = new List<string>();
		lastError = "";
		int rc = Leg(exe, config, "list-files " + (now ? app + " --force-download" : "--manifest \"" + manifests[app] + "\"") + " --tsv", false, "", lines);
		if (lastError.IndexOf("obfuscated", StringComparison.Ordinal) >= 0) throw new Exception("Epic keeps the names of this game's files secret, so they cannot be checked");
		Dictionary<string, Known> all = Names();
		List<string> want = tags == "" ? null : new List<string>(tags.Split('|'));
		foreach (string l in lines)
		{
			string[] c = l.Split('\t');
			if (c.Length < 4 || !System.Text.RegularExpressions.Regex.IsMatch(c[1], "^[0-9a-f]{40}$")) continue;
			if (want != null && c[3].Length > 0 && !Array.Exists(c[3].Split('|'), delegate(string t) { return want.Contains(t); })) continue; // a language that was not installed
			Known k = new Known();
			k.Hash = c[1];
			long.TryParse(c[2], out k.Size);
			Inside(dest, c[0]);
			all[c[0].Replace('\\', '/')] = k;
		}
		if (all.Count == 0)
		{
			network = Lost(lastError);
			throw new Exception(lastError.Length > 0 ? lastError : now ? "Epic gave no list of the new version's files" : "the list of this version's files is missing");
		}
		return all;
	}
	static bool Lost(string s) { return System.Text.RegularExpressions.Regex.IsMatch(s, "connection|timed out|getaddrinfo|max retries|temporarily", System.Text.RegularExpressions.RegexOptions.IgnoreCase); }

	/// legendary takes the files in this list as whole and fetches only the rest of the installed build.
	static void Repair(string exe, string config, string app, Dictionary<string, Known> build, ICollection<string> bad, bool latest = false)
	{
		StringBuilder b = new StringBuilder();
		foreach (KeyValuePair<string, Known> k in build) if (!bad.Contains(k.Key)) b.Append(k.Value.Hash).Append(':').Append(k.Key).Append('\n');
		string list = Path.Combine(Path.Combine(config, "tmp"), app + ".repair");
		Directory.CreateDirectory(Path.GetDirectoryName(list));
		File.WriteAllText(list, b.ToString(), new UTF8Encoding(false));
		try
		{
			lastError = "";
			legSize = 0;
			int rc = Leg(exe, config, "-y repair " + app + (latest ? " --repair-and-update" : "") + " --skip-sdl --skip-dlcs", true, "");
			string said = lastError;
			foreach (string n in bad)
			{
				string f = Inside(dest, n);
				if (File.Exists(f) && Sha(f) == build[n].Hash) continue;
				network = Lost(said);
				throw new Exception(said.Length > 0 ? said : "a file could not be repaired: " + n);
			}
		}
		finally { try { File.Delete(list); } catch { } }
	}

	static void Checking(long at, long all) { state = "verifying"; done = all > 0 ? at * 1000 / all : 1000; total = 1000; CheckStop(false); }
	static void Downloading() { state = "downloading"; done = total = legBase = legSize = 0; }

	/// The files of a build that are missing or not as delivered.
	static List<string> Compare(Dictionary<string, Known> build, List<string> missing)
	{
		List<string> bad = new List<string>();
		long all = 0, at = 0;
		foreach (Known k in build.Values) all += k.Size;
		foreach (KeyValuePair<string, Known> k in build)
		{
			Checking(at, all);
			string f = Inside(dest, k.Key);
			if (!File.Exists(f)) missing.Add(k.Key);
			else if (new FileInfo(f).Length != k.Value.Size || Sha(f) != k.Value.Hash) bad.Add(k.Key);
			at += k.Value.Size;
		}
		return bad;
	}

	static void UpdateOne(Dictionary<string, string> job, string exe, string config, string app, string tags)
	{
		Dictionary<string, Known> was = ListOf(exe, config, app, false, tags), now = ListOf(exe, config, app, true, tags);
		// only what the new version replaces, removes or adds is looked at; all the rest stays as it is
		List<string> look = new List<string>(), restore = new List<string>(), mine = new List<string>(), keep = new List<string>();
		Known k;
		foreach (string n in was.Keys) if (!now.TryGetValue(n, out k) || k.Hash != was[n].Hash) look.Add(n);
		foreach (string n in now.Keys) if (!was.ContainsKey(n)) look.Add(n);
		for (int i = 0; i < look.Count; i++)
		{
			Checking(i, look.Count);
			string n = look[i], f = Inside(dest, n), h = File.Exists(f) ? Sha(f) : "";
			if (now.TryGetValue(n, out k) && h == k.Hash) continue; // came with an earlier part of this update
			if (was.TryGetValue(n, out k) && h == k.Hash) continue;
			if (h != "") { mine.Add(n); if (!Half(n, h)) keep.Add(n); }
			if (was.ContainsKey(n) && now.ContainsKey(n)) restore.Add(n);
		}
		CheckStop(true);
		NotRunning(dest);
		foreach (string n in keep) if (new FileInfo(Inside(dest, n)).Length <= Huge || !was.ContainsKey(n)) KeepFile(job, dest, n);
		if (look.Count > 0) begun = true;
		Downloading();
		if (!Weak("clean"))
		{
			foreach (string n in mine) Away(Inside(dest, n));
			Awaited(look);
			// a new version is made from the pieces of the old one: those have to be as delivered, or the result is broken
			if (restore.Count > 0)
				try { Repair(exe, config, app, was, restore); }
				catch (Paused) { throw; }
				catch (Exception)
				{
					if (network || Away()) throw;
					// Epic no longer has the old pieces: every file that changes comes whole
					List<string> whole = new List<string>();
					foreach (string n in look) if (now.TryGetValue(n, out k)) { string f = Inside(dest, n); if (!File.Exists(f) || Sha(f) != k.Hash) whole.Add(n); }
					Downloading();
					Repair(exe, config, app, now, whole, true);
					foreach (string n in look) if (!now.ContainsKey(n) && File.Exists(Inside(dest, n))) Away(Inside(dest, n));
					return;
				}
		}
		lastError = "";
		legBase = legSize = done = total = 0;
		legSized = legCrashed = false;
		string line = "-y install " + app + " --update-only --skip-sdl --skip-dlcs";
		int rc = Leg(exe, config, line, true, "");
		if (legCrashed && !legSized && OneAgain(config, app)) { lastError = ""; rc = Leg(exe, config, line, true, ""); }
		string said = lastError;
		if (rc != 0) { network = Lost(said); throw new Exception(said.Length > 0 ? said : "Epic's update ended with error " + rc); }
		if (Weak("after")) return;
		List<string> bad = new List<string>();
		for (int i = 0; i < look.Count; i++)
			if (now.TryGetValue(look[i], out k))
			{
				string f = Inside(dest, look[i]);
				if (!File.Exists(f) || Sha(f) != k.Hash) bad.Add(look[i]);
			}
		if (bad.Count > 0) { Downloading(); Repair(exe, config, app, now, bad); }
	}

	static void Maintain(Dictionary<string, string> job)
	{
		string exe = job["exe"], config = job["config"], work = job["work"], code = job["code"], user = Path.Combine(config, "user.json");
		if (!File.Exists(exe)) throw new Exception("legendary is not downloaded");
		if (!System.Text.RegularExpressions.Regex.IsMatch(code, "^[0-9a-fA-F]*$")) throw new Exception("refused name");
		dest = folder = Path.GetFullPath(job["install"]).TrimEnd('\\');
		created = false;
		if (!Directory.Exists(dest)) throw new Exception("the game's folder is not there");
		List<string> apps = new List<string>(), tags = new List<string>();
		for (int n = 1; job.ContainsKey("app" + n); n++) { apps.Add(job["app" + n]); tags.Add(job["tags" + n]); if (job.ContainsKey("manifest" + n)) manifests[job["app" + n]] = job["manifest" + n]; }
		foreach (string i in apps) if (!System.Text.RegularExpressions.Regex.IsMatch(i, "^[A-Za-z0-9_.\\-]+$")) throw new Exception("refused name");
		foreach (string i in apps) try { File.Delete(Path.Combine(Path.Combine(config, "tmp"), i + ".repair")); } catch { } // of a run that was stopped: made anew
		string halfFile = Path.Combine(Path.Combine(config, "tmp"), apps[0] + ".half");
		foreach (string l in Read(halfFile).Split('\n')) { int c = l.IndexOf(':'); if (c > 0) halves[l.Substring(c + 1)] = l.Substring(0, c); }
		NotRunning(dest);
		Checking(0, 1);
		try
		{
			if (work != "verify")
			{
				lastError = "";
				Leg(exe, config, "auth --token " + code, false, code);
				if (!File.Exists(user)) throw new Exception(lastError.Length > 0 ? lastError : "Epic did not accept the sign-in");
			}
			if (work == "update") for (int i = 0; i < apps.Count; i++) { part = i == 0 ? "" : "DLC"; UpdateOne(job, exe, config, apps[i], tags[i]); }
			else if (work == "verify" || work == "repair")
			{
				int damaged = 0, gone = 0, files = 0;
				for (int i = 0; i < apps.Count; i++)
				{
					part = i == 0 ? "" : "DLC";
					List<string> missing = new List<string>();
					Dictionary<string, Known> build = ListOf(exe, config, apps[i], false, tags[i]);
					List<string> bad = Compare(build, missing);
					damaged += bad.Count; gone += missing.Count; files += build.Count;
					if (work == "verify" || bad.Count + missing.Count == 0) continue;
					CheckStop(true);
					NotRunning(dest);
					foreach (string n in bad) if (new FileInfo(Inside(dest, n)).Length <= Huge && !Half(n, Sha(Inside(dest, n)))) KeepFile(job, dest, n);
					begun = true;
					foreach (string n in bad) Away(Inside(dest, n));
					bad.AddRange(missing);
					Awaited(bad);
					Downloading();
					Repair(exe, config, apps[i], build, bad);
				}
				found = damaged + "," + gone + "," + files;
			}
			else if (work == "remove")
			{
				Dictionary<string, Known> game = ListOf(exe, config, apps[0], false, tags[0]), dlc = ListOf(exe, config, apps[1], false, tags[1]);
				List<string> shared = new List<string>();
				foreach (KeyValuePair<string, Known> k in dlc)
				{
					string f = Inside(dest, k.Key);
					if (!File.Exists(f)) continue;
					string h = Sha(f);
					Known g = null;
					if (game.TryGetValue(k.Key, out g)) shared.Add(k.Key);
					if (h != k.Value.Hash && (g == null || g.Hash != h)) KeepFile(job, dest, k.Key);
				}
				CheckStop(true);
				begun = true;
				state = "removing";
				lastError = "";
				int rc = Leg(exe, config, "-y uninstall " + apps[1] + " --skip-uninstaller", false, "");
				if (Has(config, apps[1])) throw new Exception(lastError.Length > 0 ? lastError : "the DLC could not be removed");
				// legendary deletes by name, also what the game itself needs under that name
				List<string> back = shared.FindAll(delegate(string n) { string f = Inside(dest, n); return !File.Exists(f) || Sha(f) != game[n].Hash; });
				if (back.Count > 0 && !Weak("shared")) { Downloading(); Repair(exe, config, apps[0], game, back); }
			}
			else if (work == "add")
			{
				part = "DLC";
				List<string> mine = new List<string>(), half = new List<string>(), coming = new List<string>();
				foreach (KeyValuePair<string, Known> k in ListOf(exe, config, apps[1], true, ""))
				{
					string f = Inside(dest, k.Key);
					string h = File.Exists(f) ? Sha(f) : "";
					if (h == "" || h == k.Value.Hash) { coming.Add(k.Key); continue; }
					if (Half(k.Key, h)) half.Add(k.Key); else mine.Add(k.Key);
					coming.Add(k.Key);
				}
				CheckStop(true);
				NotRunning(dest);
				foreach (string n in mine) KeepFile(job, dest, n);
				begun = true;
				foreach (string n in half) Away(Inside(dest, n));
				Awaited(coming);
				Downloading();
				lastError = "";
				Leg(exe, config, "-y install " + apps[1] + " --skip-sdl --skip-dlcs", true, "");
				string said = lastError;
				if (!Has(config, apps[1])) { network = Lost(said); throw new Exception(said.Length > 0 ? said : "the DLC could not be installed"); }
			}
			else throw new Exception("refused name");
			if (keptCount > 0) note = keptCount + (keptCount == 1 ? " changed file was" : " changed files were") + (work == "remove" ? " removed" : " replaced") + ". Your version is in " + kept;
			if (work != "verify") try { File.Delete(halfFile); } catch { }
			done = total = 1000;
			state = "done";
		}
		catch (Paused) { if (state == "verifying") done = total = 0; throw; }
		finally
		{
			if (work != "verify")
			{
				if (state != "done" && absent.Count > 0) try { NoteHalves(halfFile, config, apps); } catch (Exception e) { Console.Error.WriteLine(e.Message); }
				try { Leg(exe, config, "auth --delete", false, ""); } catch { }
				try { File.Delete(user); } catch { }
			}
		}
	}

	// ---- itch.io: an update is a whole new download. The list written after an install says what came with it ----
	static void EachFile(string dir, string at, Action<string, FileInfo> f)
	{
		DirectoryInfo d = new DirectoryInfo(dir);
		foreach (FileInfo i in d.GetFiles()) f(at + i.Name, i);
		foreach (DirectoryInfo s in d.GetDirectories())
		{
			if ((s.Attributes & FileAttributes.ReparsePoint) != 0) throw new Exception("a folder of the game is a link to another one: " + s.Name);
			EachFile(s.FullName, at + s.Name + "/", f);
		}
	}
	static void WriteList(string root, string file, Dictionary<string, string> own)
	{
		StringBuilder b = new StringBuilder();
		EachFile(root, "", delegate(string n, FileInfo i)
		{
			string shipped;
			// a file taken over from the version before is not the store's: the list says what the store delivered under that name, if anything
			if (own != null && own.TryGetValue(n, out shipped)) { if (shipped != null) b.Append(shipped).Append('\t').Append(n).Append('\n'); return; }
			b.Append(i.Length <= Huge ? Sha(i.FullName) : "-").Append('\t').Append(i.Length).Append('\t').Append(i.LastWriteTimeUtc.Ticks).Append('\t').Append(n).Append('\n');
		});
		Directory.CreateDirectory(Path.GetDirectoryName(file));
		File.WriteAllText(file + ".new", b.ToString(), new UTF8Encoding(false));
		File.Delete(file);
		File.Move(file + ".new", file);
	}

	static string Bare(string s) { return System.Text.RegularExpressions.Regex.Replace(s, "[\\d\\s._\\-]+", "").ToLowerInvariant(); }
	static bool In(List<string> l, string s) { return l.Exists(delegate(string x) { return string.Equals(x, s, StringComparison.OrdinalIgnoreCase); }); }
	/// A folder whose name carries the version ("Game_1.2") has another name in the new one: { old, new }, or null. Only when there is no doubt.
	static string[] Renamed(IEnumerable<string> was, IEnumerable<string> now)
	{
		List<string> gone = new List<string>(), came = new List<string>();
		bool all = true;
		foreach (string n in was) { int i = n.IndexOf('/'); if (i < 0) all = false; else if (!In(gone, n.Substring(0, i))) gone.Add(n.Substring(0, i)); }
		foreach (string n in now) { int i = n.IndexOf('/'); if (i < 0) all = false; else if (!In(came, n.Substring(0, i))) came.Add(n.Substring(0, i)); }
		all = all && gone.Count == 1 && came.Count == 1; // each version is one folder with everything in it
		List<string> both = gone.FindAll(delegate(string n) { return In(came, n); });
		gone.RemoveAll(delegate(string n) { return In(both, n); });
		came.RemoveAll(delegate(string n) { return In(both, n); });
		return gone.Count == 1 && came.Count == 1 && (all || Bare(gone[0]) != "" && Bare(gone[0]) == Bare(came[0])) ? new string[] { gone[0], came[0] } : null;
	}

	/// The new version stands ready in `fresh`: takes over what the game or the user wrote, then the two folders change places.
	static void Swap(Dictionary<string, string> job, string game, string fresh)
	{
		string list = job["list"], old = game + ".gpe-old";
		Dictionary<string, string[]> came = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
		foreach (string l in Read(list).Split('\n')) { string[] c = l.Split('\t'); if (c.Length == 4) came[c[3]] = c; }
		if (came.Count == 0) throw new Exception("it is not known which files came with the game");
		NotRunning(game);
		List<string> fresher = new List<string>();
		EachFile(fresh, "", delegate(string n, FileInfo i) { fresher.Add(n); });
		string[] renamed = Weak("renamed") ? null : Renamed(came.Keys, fresher);
		Dictionary<string, string> own = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
		Dictionary<string, string> seen = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
		EachFile(game, "", delegate(string n, FileInfo i)
		{
			seen[n] = i.Length + "|" + i.LastWriteTimeUtc.Ticks;
			string[] c;
			bool shipped = came.TryGetValue(n, out c);
			if (shipped && (i.Length + "|" + i.LastWriteTimeUtc.Ticks == c[1] + "|" + c[2] || c[0] != "-" && i.Length.ToString() == c[1] && Sha(i.FullName) == c[0])) return;
			if (Weak("carry")) return;
			string name = renamed != null && n.StartsWith(renamed[0] + "/", StringComparison.OrdinalIgnoreCase) ? renamed[1] + n.Substring(renamed[0].Length) : n;
			string to = Inside(fresh, name), delivered = null;
			if (File.Exists(to))
			{
				string mine = Sha(i.FullName), theirs = Sha(to);
				if (mine == theirs) return;
				if (!shipped || theirs != c[0]) { KeepFile(job, game, n); return; } // the new version brings another one
				delivered = c[0] + "\t" + c[1] + "\t0";
				Away(to); // the store's file is the same as before: the changed one goes on
			}
			Directory.CreateDirectory(Path.GetDirectoryName(to));
			File.Copy(i.FullName, to);
			if (Sha(to) != Sha(i.FullName)) throw new Exception("a file could not be taken over: " + n);
			own[name] = delivered;
		});
		CheckCancel();
		Step("carried");
		NotRunning(game);
		if (!Weak("late"))
		{
			int n2 = 0;
			EachFile(game, "", delegate(string n, FileInfo i) { string x; n2++; if (!seen.TryGetValue(n, out x) || x != i.Length + "|" + i.LastWriteTimeUtc.Ticks) throw new Exception("the game wrote to its folder just now. Try again in a moment"); });
			if (n2 != seen.Count) throw new Exception("the game wrote to its folder just now. Try again in a moment");
		}
		begun = true;
		WriteList(fresh, list + ".next", own);
		// renaming fails while any file in the folder is open, before anything has changed
		try { Directory.Move(game, old); } catch (IOException) { throw new Exception("a file of the game is in use. Close it and try again"); } catch (UnauthorizedAccessException) { throw new Exception("a file of the game is in use. Close it and try again"); }
		if (job.ContainsKey("stop") && job["stop"] == "between") Process.GetCurrentProcess().Kill();
		try { Directory.Move(fresh, game); } catch { Directory.Move(old, game); throw; }
		File.Delete(list);
		File.Move(list + ".next", list);
		dest = folder = game;
		created = false; // it is the installed game now
		Gone(old);
	}

	/// An update that was stopped while the two folders changed places: ends it, or puts the old version back. true: the new version is in place.
	static bool Heal(Dictionary<string, string> job, string game)
	{
		string old = game + ".gpe-old", next = job["list"] + ".next";
		bool swapped = false;
		if (Directory.Exists(old) && !Weak("back"))
		{
			if (Directory.Exists(game) && !Directory.Exists(game + ".gpe-new")) // it had already changed places
			{
				if (File.Exists(next)) { File.Delete(job["list"]); File.Move(next, job["list"]); }
				Gone(old);
				swapped = true;
			}
			else
			{
				if (Directory.Exists(game)) // something made the folder anew meanwhile: what is in it is kept
				{
					EachFile(game, "", delegate(string n, FileInfo i) { KeepFile(job, game, n); });
					Gone(game);
				}
				Directory.Move(old, game);
			}
		}
		if (!Directory.Exists(game)) throw new Exception("the game's folder is not there");
		return swapped;
	}

	static void Gone(string dir)
	{
		// only a folder inside the one the games go into, never that one or a drive
		if (Path.GetDirectoryName(dir) == null || Path.GetDirectoryName(Path.GetDirectoryName(dir)) == null) return;
		for (int n = 0; n < 12 && Directory.Exists(dir); n++)
			try { Directory.Delete(dir, true); } catch (IOException) { Thread.Sleep(400); } catch (UnauthorizedAccessException) { Thread.Sleep(400); }
	}

	// Cancelled, or failed before anything arrived: what this download made goes, nothing else. false: the game itself is in place (stopped
	// while its DLC came), so it stays.
	static bool Clean(Dictionary<string, string> job)
	{
		string kind;
		if (job.ContainsKey("work")) return true; // an installed game: nothing of it is ever taken away here
		if (job.ContainsKey("refresh")) { if (dest != null) Gone(Path.Combine(dest, "gpe-setup")); return true; }
		if (job.ContainsKey("update")) // only the half-made new version goes, never the game
		{
			string game = Path.GetFullPath(job["update"]).TrimEnd('\\');
			try { if (Heal(job, game)) { folder = game; note = "The update was already in place"; return false; } } catch (Exception e) { note = e.Message; return true; }
			Gone(game + ".gpe-new");
			return true;
		}
		if (dest == null) return true;
		if (job.TryGetValue("kind", out kind) && kind == "legendary")
		{
			string app = job["app"], config = job["config"], tmp = Path.Combine(config, "tmp");
			if (Has(config, app)) return false;
			// a folder that was there before (kept saved games): only the files of the game that arrived
			if (!created)
				foreach (string line in Read(Path.Combine(tmp, app + ".resume")).Split('\n'))
					try { int c = line.IndexOf(':'); if (c > 0) File.Delete(Inside(dest, line.Substring(c + 1).Trim())); } catch { }
			// a half-way download must not be "resumed" over a folder that is gone
			try { foreach (string f in Directory.GetFiles(tmp, app + ".*")) File.Delete(f); } catch { }
		}
		if (created) Gone(dest);
		else
		{
			Gone(Path.Combine(dest, "gpe-setup"));
			Gone(Path.Combine(dest, Parts));
			try { foreach (string f in Directory.GetFiles(dest, "gpe-download-*")) File.Delete(f); } catch { }
		}
		return true;
	}

	// a downloadable program (https, any host the first address redirects to): size and SHA-256 checked before it is put in place
	static void RunModule(Dictionary<string, string> job)
	{
		string to = job["file"], want = job["sha256"];
		long.TryParse(job["size"], out total);
		Directory.CreateDirectory(Path.GetDirectoryName(to));
		string part = to + ".part";
		using (HttpWebResponse res = Ask(job["url"], null))
		{
			if (res.ContentLength > 0) total = res.ContentLength;
			using (Stream from = res.GetResponseStream())
			using (FileStream f = File.Create(part))
			{
				byte[] buf = new byte[1 << 17];
				int got;
				while ((got = from.Read(buf, 0, Bite(buf.Length))) > 0) { f.Write(buf, 0, got); done += got; Brake(got); CheckStop(false); }
			}
		}
		long wantSize;
		long.TryParse(job["size"], out wantSize);
		try
		{
			if (new FileInfo(part).Length != wantSize) throw new Exception("the download is not the size it should be");
			using (SHA256 h = SHA256.Create())
			using (FileStream f = File.OpenRead(part))
				if (!string.Equals(BitConverter.ToString(h.ComputeHash(f)).Replace("-", ""), want, StringComparison.OrdinalIgnoreCase))
					throw new Exception("the download does not match its known checksum, so it was discarded");
			if (File.Exists(to)) File.Delete(to);
			File.Move(part, to);
		}
		catch { try { File.Delete(part); } catch { } throw; }
		File.WriteAllText(to + ".sha256", want, new UTF8Encoding(false));
		state = "done";
	}

	static void Run(Dictionary<string, string> job)
	{
		ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
		string kind, was;
		if (job.TryGetValue("dest", out was) && was.Length > 0)
		{
			// going on with an earlier run (or taking away what it left)
			dest = folder = Path.GetFullPath(was).TrimEnd('\\');
			created = job["created"] == "1";
			long.TryParse(job["total"], out total);
		}
		if (job.ContainsKey("discard")) throw new OperationCanceledException();
		if (job.TryGetValue("kind", out kind))
		{
			if (kind == "module") { RunModule(job); return; }
			if (kind == "gogdlc") { GogDlcList(job); return; }
			if (kind == "gogfiles") // an installed game: update | verify | repair | add | remove (one DLC)
			{
				dest = folder = Path.GetFullPath(job["install"]).TrimEnd('\\');
				created = false;
				if (!Directory.Exists(dest)) throw new Exception("the game's folder is not there");
				RunGogFiles(job);
				return;
			}
			if (kind == "legendary") { if (job.ContainsKey("work")) Maintain(job); else RunLegendary(job); return; }
		}
		string root = job["root"], name = job["name"], tag = job.ContainsKey("url1") ? "GOG" : "itch.io";
		string game = null;
		if (job.TryGetValue("update", out game))
		{
			game = Path.GetFullPath(game).TrimEnd('\\');
			Heal(job, game);
			NotRunning(game);
			dest = game + ".gpe-new";
			created = true;
			if (Directory.Exists(dest))
			{
				foreach (string d in Directory.GetDirectories(dest)) Gone(d);
				foreach (string f in Directory.GetFiles(dest)) if (!Path.GetFileName(f).StartsWith("gpe-download-" + Path.GetFileName(job["file"]))) Away(f);
			}
		}
		if (job.ContainsKey("refresh")) // GOG's installer over the installed game
		{
			dest = Path.GetFullPath(job["refresh"]).TrimEnd('\\');
			created = false;
			if (!Directory.Exists(dest)) throw new Exception("the game's folder is not there");
			if (Read(job["list"]).Length == 0) throw new Exception("it is not known which files came with the game"); // before anything is downloaded
			NotRunning(dest);
		}
		if (dest == null)
		{
			MakeRoot(root);
			// never into a folder that already holds something
			dest = Path.Combine(root, name);
			for (int n = 1; Directory.Exists(dest) && Directory.GetFileSystemEntries(dest).Length > 0 && !(tag == "GOG" && File.Exists(Path.Combine(dest, Leftover))); n++)
				dest = Path.Combine(root, name + (n == 1 ? " (" + tag + ")" : " (" + tag + " " + n + ")"));
			dest = Path.GetFullPath(dest).TrimEnd('\\');
			created = !Directory.Exists(dest);
		}
		Directory.CreateDirectory(dest);
		folder = dest;

		if (tag == "GOG")
		{
			// file by file where that is possible, else with GOG's own installer
			if (job.ContainsKey("files") && !job.ContainsKey("refresh"))
			{
				try { RunGogFiles(job); return; }
				catch (NotThisWay e) { way = e.Message; }
				done = total = 0; state = "downloading";
			}
			RunGog(job);
			return;
		}
		string file = Path.GetFileName(job["file"]), pack = Path.Combine(dest, "gpe-download-" + file), md5, said;
		long listed = 0;
		if (job.TryGetValue("size", out said) && long.TryParse(said, out listed) && listed > 0) total = listed;
		string own;
		if (job.TryGetValue("from", out own)) Bring(own, pack);
		else Fetch(delegate(long from, string which, bool again) { return Ask(job["url"], job["token"], from, which); }, pack, job.TryGetValue("md5", out md5) ? md5 : "", listed, 2);

		state = "unpacking";
		Report();
		string low = file.ToLowerInvariant();
		if (low.EndsWith(".zip")) Unzip(pack);
		else if (low.EndsWith(".7z") || low.EndsWith(".rar") || low.EndsWith(".tar.gz") || low.EndsWith(".tar")) Untar(pack);
		else { string to = Path.Combine(dest, file); File.Delete(to); File.Move(pack, to); }
		Drop(pack);
		if (!low.EndsWith(".exe")) Flatten();
		if (game != null) Swap(job, game, dest);
		else if (job.ContainsKey("list")) try { WriteList(dest, job["list"], null); } catch (Exception) { } // no list: it cannot be updated later, but it is installed
		if (game == null) try { int back = PutOwn(dest, job["replaced"], name); if (back > 0) note = back + (back == 1 ? " file of yours is" : " files of yours are") + " back, kept since it was uninstalled"; } catch (Exception) { note = "Your files from before are in " + Shelf(job["replaced"], name); }
		if (keptCount > 0) note = keptCount + (keptCount == 1 ? " changed file was" : " changed files were") + " replaced. Your version is in " + kept;
		programs = Programs(dest);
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
	static string Recycle(string dir, string exe, string list, string replaced, string name)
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
		NotRunning(dir);
		KeepOwn(dir, list, replaced, name);
		FileOp op = new FileOp();
		op.func = 3; // delete
		op.from = dir + "\0";
		// undo allowed (= Recycle Bin), no progress or question, but Windows still asks before it deletes something too big for the bin
		op.flags = 0x40 | 0x10 | 0x4 | 0x400 | 0x4000;
		int code = SHFileOperation(ref op);
		if (op.aborted) return "cancelled";
		return code == 0 && !Directory.Exists(dir) ? "ok" : "some files are in use. Close the game and try again";
	}

	[System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
	static extern uint PrivateExtractIcons(string file, int index, int cx, int cy, IntPtr[] icons, uint[] ids, uint count, uint flags);

	// The first icon in a program as a PNG; 1 when it has none
	static int SaveIcon(string exe, string png)
	{
		IntPtr[] h = new IntPtr[1];
		uint n = PrivateExtractIcons(exe, 0, 256, 256, h, new uint[1], 1, 0);
		if (n == 0 || n == 0xFFFFFFFF || h[0] == IntPtr.Zero) return 1;
		using (System.Drawing.Icon i = System.Drawing.Icon.FromHandle(h[0]))
		using (System.Drawing.Bitmap b = i.ToBitmap())
			b.Save(png, System.Drawing.Imaging.ImageFormat.Png);
		return 0;
	}

	[System.Runtime.InteropServices.DllImport("user32.dll")]
	static extern bool AllowSetForegroundWindow(int pid);
	[System.Runtime.InteropServices.DllImport("user32.dll")]
	static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);

	static object Ask(object o, string name, System.Reflection.BindingFlags how, params object[] a) { return o.GetType().InvokeMember(name, how, null, o, a); }

	// Opens a file as a double click on the desktop does. Steam ends every program started below it when it closes, so Explorer starts this one.
	static int ShellOpen(string file, string args, string dir)
	{
		mouse_event(1, 0, 0, 0, UIntPtr.Zero); // a move by nothing: Windows then lets this program say who may come to the front
		AllowSetForegroundWindow(-1);
		try
		{
			object windows = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39")));
			object[] a = new object[] { 0, null, 8, 0, 1 };
			System.Reflection.ParameterModifier m = new System.Reflection.ParameterModifier(5);
			m[3] = true;
			object desk = windows.GetType().InvokeMember("FindWindowSW", System.Reflection.BindingFlags.InvokeMethod, null, windows, a, new System.Reflection.ParameterModifier[] { m }, null, null);
			object app = Ask(Ask(desk, "Document", System.Reflection.BindingFlags.GetProperty), "Application", System.Reflection.BindingFlags.GetProperty);
			Ask(app, "ShellExecute", System.Reflection.BindingFlags.InvokeMethod, file, args, dir, "", 1);
			return 0;
		}
		catch { }
		// no Explorer (another shell): started from here, it then ends with Steam
		ProcessStartInfo i = new ProcessStartInfo(file, args);
		i.UseShellExecute = true;
		i.WorkingDirectory = dir;
		using (Process.Start(i)) { }
		return 10;
	}

	// What Explorer shows for a file: also for scripts and shortcuts, and for Windows' own programs, which keep their icons elsewhere
	static int SaveFileIcon(string file, string png)
	{
		using (System.Drawing.Icon i = System.Drawing.Icon.ExtractAssociatedIcon(file))
		{
			if (i == null) return 1;
			using (System.Drawing.Bitmap b = i.ToBitmap()) b.Save(png, System.Drawing.Imaging.ImageFormat.Png);
		}
		return 0;
	}

	static int Main(string[] args)
	{
		if (args.Length < 1) return 2;
		if (args.Length == 2 && args[0] == "--shell-open")
		{
			try { string[] l = Encoding.UTF8.GetString(Convert.FromBase64String(args[1])).Split('\n'); return ShellOpen(l[0], l[1], l[2]); } catch { return 1; }
		}
		if (args.Length == 3 && args[0] == "--file-icon")
		{
			try { return SaveIcon(args[1], args[2]) == 0 ? 0 : SaveFileIcon(args[1], args[2]); } catch { return 1; }
		}
		if (args.Length == 3 && args[0] == "--icon")
		{
			try { return SaveIcon(args[1], args[2]); } catch { return 1; }
		}
		if (args.Length == 3 && args[0] == "--probe")
		{
			try { Probe(args[1], args[2]); return 0; } catch { return 1; }
		}
		if (args.Length == 3 && args[0] == "--brake")
		{
			ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
			try { BrakeTest(args[1], args[2]); return 0; } catch (Exception e) { File.WriteAllText(args[2], e.Message); return 1; }
		}
		if (args.Length == 4 && args[0] == "--gog-run")
		{
			try { return GogRun(args[1], args[2], args[3]); } catch { return 1; }
		}
		if (args.Length == 2 && (args[0] == "--recycle" || args[0] == "--gog-remove" || args[0] == "--gog-files-remove"))
		{
			string result;
			// held as long as this runs, like the one of a download: tells an uninstall that goes on from one that was cut off
			FileStream works = null;
			try { works = new FileStream(args[1] + ".lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose); } catch { }
			try
			{
				string[] l = File.ReadAllLines(args[1], Encoding.UTF8);
				File.Delete(args[1]);
				if (l.Length > 5 && File.Exists(Path.Combine(Path.GetDirectoryName(args[1]), ".test"))) weak.Add(l[5]);
				result = args[0] == "--recycle" ? Recycle(l[0], l[1], l[2], l[3], l[4]) : args[0] == "--gog-files-remove" ? GogFilesRemove(l[0], l[1]) : GogRemove(l[0], l[1], Path.Combine(Path.GetDirectoryName(args[1]), "gog-uninstall.log"));
			}
			catch (Exception e) { result = e.Message; }
			File.WriteAllText(args[1] + ".done", result, new UTF8Encoding(false));
			if (works != null) works.Dispose();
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
			if (job.ContainsKey("pause")) pauseFile = job["pause"];
			if (job.ContainsKey("weak") && File.Exists(Path.Combine(Path.GetDirectoryName(statusFile), ".test"))) { weak.AddRange(job["weak"].Split('+')); job.TryGetValue("gogapi", out gogTest); gogTest = gogTest ?? ""; job.TryGetValue("hold", out hold); hold = hold ?? ""; }
		}
		catch { return 3; }
		// held as long as this runs: how the backend knows that a download is alive, and why two never work on the same files
		FileStream alive;
		try { alive = new FileStream(statusFile + ".lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose); }
		catch { return 4; }
		bool module = job.ContainsKey("kind") && job["kind"] == "module", resumed = job.ContainsKey("dest") && job["dest"].Length > 0;
		if (job.ContainsKey("discard")) state = "removing";
		Report();
		using (alive)
		using (new Timer(delegate { Report(); }, null, 500, 500))
		{
			try { Run(job); }
			catch (Paused) { state = "paused"; }
			catch (OperationCanceledException) { state = "cancelled"; }
			catch (Exception e)
			{
				error = e.Message.Replace('\n', ' ').Replace('\r', ' ').Trim();
				bool away = !module && Away();
				if (away) { error = "drive"; network = false; }
				// what has arrived is worth keeping: it can go on from there
				state = !module && (begun || resumed && !job.ContainsKey("work") && !(job.ContainsKey("refresh") && done == 0) || done > 0 && !job.ContainsKey("work") || away || network) ? "paused" : "error";
				if (state == "error" && job.ContainsKey("work")) done = total = 0;
			}
			if (state == "cancelled" || state == "error")
			{
				string how = state;
				state = "removing";
				if (Clean(job)) { state = how; folder = ""; }
				else { state = "done"; if (note == "") note = "Its DLC was left out"; }
			}
			Report();
		}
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
	local mark = require("stamp")("backend/itch.lua", SOURCE, require("gogfiles").SOURCE, require("brake").SOURCE)
	if read(stamp) == mark and read(exe) then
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
	local src, src2, src3, tmp = dir .. "\\gpe_fetch.cs", dir .. "\\gpe_gogfiles.cs", dir .. "\\gpe_brake.cs", dir .. "\\gpe_fetch.new.exe"
	local using = SOURCE:match("^(.-)\n[^\n]*\nstatic partial class") or SOURCE:match("^(.-)\nstatic partial class") -- the other half needs the same ones
	using = using:gsub("//[^\n]*", "") .. "\n"
	if not write(src, SOURCE) or not write(src2, using .. require("gogfiles").SOURCE) or not write(src3, using .. require("brake").SOURCE) then
		return nil
	end
	os.remove(tmp)
	require("proc").run_wait(
		'"' .. csc:gsub("/", "\\") .. '" /nologo /target:winexe /optimize+ /r:System.Security.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.Web.Extensions.dll '
			.. '/r:System.IO.Compression.FileSystem.dll /out:"' .. tmp .. '" "' .. src .. '" "' .. src2 .. '" "' .. src3 .. '"',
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
	write(stamp, mark)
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
	local external = false -- the author keeps the files on another site: itch.io only links there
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
		external = external or u.storage == "external"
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
	return { ok = true, key = key, owned = key ~= nil, uploads = out, external = external }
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

--- What a file of the user's own is worth here -> { ok, path, name, size } or { ok = false, why = "kind" | "gone" }.
function M.own_file(path)
	path = tostring(path or ""):gsub('"', ""):gsub("/", "\\")
	local dir, name = path:match("^(%a:\\.-)\\?([^\\]+)$")
	local fits = false
	for _, p in ipairs(KINDS) do
		fits = fits or (name or ""):lower():match(p) ~= nil
	end
	if not fits or path:find("[%c]") then
		return { ok = false, why = "kind" }
	end
	for _, e in ipairs(require("text").list(dir) or {}) do
		if e.is_file and e.name:lower() == name:lower() then
			return { ok = true, path = path, name = e.name, size = e.size }
		end
	end
	return { ok = false, why = "gone" }
end

--- The archives that came into the user's Downloads folder since `since` (unix seconds), the newest first.
function M.new_files(since)
	since = tonumber(since) or os.time()
	local text = require("text")
	local dir = require("console").registry("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders", "{374DE290-123F-4565-9164-39C4925E467B}")
		or (text.to_utf8(os.getenv("USERPROFILE") or "") .. "\\Downloads")
	local out = {}
	for _, e in ipairs(text.list(dir) or {}) do
		local low, fits = e.name:lower(), false
		for _, p in ipairs(KINDS) do
			fits = fits or low:match(p) ~= nil
		end
		local at = fits and e.is_file and e.size > 0 and text.written(e.path)
		if at and at >= since then
			out[#out + 1] = { path = e.path, name = e.name, size = e.size, at = at }
		end
	end
	table.sort(out, function(a, b)
		return a.at > b.at
	end)
	return { ok = true, files = out }
end

local function safe_name(s, game)
	s = tostring(s or ""):gsub('[<>:"/\\|%?%*%c]', " "):gsub("%s+", " "):gsub("^[%s%.]+", ""):sub(1, 80):gsub("[\194-\244][\128-\191]*$", function(l)
		return #l == (l:byte() >= 240 and 4 or l:byte() >= 224 and 3 or 2) and l or "" -- a letter cut in half
	end):gsub("[%s%.]+$", "")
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
	return s and (s.state == "downloading" or s.state == "unpacking" or s.state == "installing") and os.time() - (tonumber(s.at) or 0) < 30
end

--- Downloads `upload` for the shortcut `appid` into a new folder under `root` (downloads.lua: at once, or after the one that runs).
function M.start(appid, game, upload, title, root)
	appid, game, upload = tostring(appid or ""), tostring(game or ""), tostring(upload or "")
	root = tostring(root or ""):gsub("/", "\\"):gsub("\\+$", "")
	if not appid:match("^%d+$") or not root:match("^%a:") or root:find('[<>"|%?%*%c]') then
		return { ok = false, error = "choose a folder on this PC" }
	end
	-- all itch.io games together, the way Epic's and GOG's launchers keep theirs (the dialog shows the same path)
	if not root:lower():match("\\itch%.io$") then
		root = root .. "\\Itch.io"
	end
	return require("downloads").add(appid, { store = "itch", game = game, upload = upload, title = safe_name(title, game), root = root })
end

--- What the helper needs to (go on to) download a job of downloads.lua: its lines, or nil and why. Asked anew at every start, since the
--- addresses and the sign-in run out.
--- The language of a GOG installer ("installer_windows_de"), as GOG's lists of files call it.
local GOG_LANG = { br = "pt-BR", cn = "zh-Hans", zh = "zh-Hant", jp = "ja", cz = "cs", es_mx = "es-MX", gk = "el" }
local function gog_lang(upload)
	local l = tostring(upload or ""):match("^installer_windows_([%a_]+)$") or "en"
	return GOG_LANG[l] or l
end
M.gog_lang = gog_lang

function M.prepare(job)
	if job.store == "gog" and (job.work == "verify" or job.work == "repair" or job.work == "add" or job.work == "remove") then
		local token = require("accounts").access_token("gog", 600)
		return token and { "kind=gogfiles", "token=" .. token, "game=" .. job.game, "lang=" .. gog_lang(job.upload), "build=" .. tostring(job.build or ""), "version=" .. tostring(job.have or ""), "dlc=" .. tostring(job.dlc or "") } or nil, "signedOut"
	end
	local own = job.store == "itch" and tostring(job.upload or ""):match("^own:(.+)$")
	if own then -- the user's own download: nothing is asked of itch.io, and there is nothing it could be compared with later
		local f = M.own_file(own)
		if not f.ok then
			return nil, f.why == "gone" and "the file you chose is no longer there" or "that file is not a game download"
		end
		job.got = nil
		return { "from=" .. f.path, "file=" .. f.name:gsub('[<>:"/\\|%?%*%c]', "_"), "size=" .. string.format("%.0f", f.size) }
	end
	local list = job.store == "gog" and M.gog_installers(job.game) or M.uploads(job.game)
	if not list.ok then
		return nil, list.reason
	end
	local pick
	for _, u in ipairs(list.uploads) do
		if u.id == job.upload then
			pick = u
		end
	end
	if not pick then
		return nil, job.store == "gog" and "that installer is no longer offered" or "that file is no longer offered"
	end
	local token = require("accounts").access_token(job.store)
	if not token then
		return nil, "signedOut"
	end
	job.got = { id = pick.id, md5 = pick.md5, size = pick.size, name = pick.name, version = pick.version, demo = pick.demo }
	local out = { "token=" .. token, "size=" .. string.format("%.0f", pick.size or 0) }
	if job.store == "gog" then
		for n, u in ipairs(pick.urls) do
			out[#out + 1] = "url" .. n .. "=" .. u
		end
		if not job.refresh then
			out[#out + 1] = "files=1" -- file by file when the game allows it (gogfiles.lua), else with the installer above
			out[#out + 1] = "game=" .. job.game
			out[#out + 1] = "lang=" .. gog_lang(job.upload)
			out[#out + 1] = job.work and "kind=gogfiles" or nil
		else -- its DLC follows to the new version
			out[#out + 1] = "game=" .. job.game
			out[#out + 1] = "lang=" .. gog_lang(job.upload)
			out[#out + 1] = "version=" .. tostring(pick.version or "")
		end
	else
		out[#out + 1] = "url=https://api.itch.io/uploads/" .. pick.id .. "/download" .. (list.key and ("?download_key_id=" .. list.key) or "")
		out[#out + 1] = "file=" .. pick.name:gsub('[<>:"/\\|%?%*%c]', "_")
		out[#out + 1] = "md5=" .. (pick.md5 or "")
	end
	return out
end

--- GOG: the Windows installers of a game the signed-in account owns, English first. Same answer as uploads().
function M.gog_installers(game)
	game = tostring(game or "")
	local token = require("accounts").access_token("gog")
	if not token then
		return { ok = false, reason = "signedOut" }
	end
	if not game:match("^%d+$") then
		return { ok = false, reason = "notOwned" }
	end
	local p = api(token, "https://api.gog.com/products/" .. game .. "?expand=downloads")
	if not p then
		return { ok = false, reason = "offline" }
	end
	local out = {}
	local list = type(p.downloads) == "table" and type(p.downloads.installers) == "table" and p.downloads.installers or {}
	for _, i in ipairs(list) do
		if i.os == "windows" and type(i.files) == "table" and #i.files > 0 then
			local urls = {}
			for _, f in ipairs(i.files) do
				if type(f.downlink) == "string" and f.downlink:match("^https://api%.gog%.com/") then
					urls[#urls + 1] = f.downlink
				end
			end
			if #urls == #i.files then
				local label = tostring(i.language_full or i.language or "Installer")
				if type(i.version) == "string" and i.version ~= "" then
					label = label .. " \194\183 " .. i.version
				end
				table.insert(out, i.language == "en" and 1 or #out + 1, { id = tostring(i.id), name = label, size = tonumber(i.total_size) or 0, demo = false, urls = urls, version = type(i.version) == "string" and i.version ~= "" and i.version or nil })
			end
		end
	end
	return { ok = true, uploads = out }
end

local MARKER = "gpe-uninstalled.txt" -- what the helper leaves in a GOG game's folder after an uninstall that kept the saved games

--- Where games can go: the drive of each folder in `roots_json` (a json list), and for a GOG game the folder it had before an uninstall
--- (`hint`, or found by its name in one of the folders): that one keeps the saved games, and installing there again reuses it.
--- { ok, places = { path, present, free?, total? }[], kept? = { path, present, free?, total? } }
function M.places(roots_json, title, game, hint, store)
	local ok, list = pcall(json.decode, tostring(roots_json or "[]"))
	local disks = require("disks")
	local out = { ok = true, places = {} }
	local roots = {}
	for _, r in ipairs(ok and type(list) == "table" and list or {}) do
		if type(r) == "string" and r:match("^%a:") and not r:find('[<>"|%?%*%c]') then
			roots[#roots + 1] = r
			out.places[#out.places + 1] = disks.info(r)
		end
	end
	if store == "gog" or store == "epic" then
		local function marked(dir)
			return dir:match("^%a:\\") and not dir:find('[<>"|%?%*%c]') and read(dir .. "\\" .. MARKER) ~= nil
		end
		local found
		hint = tostring(hint or ""):gsub("/", "\\"):gsub("\\+$", "")
		if hint ~= "" and marked(hint) then
			found = hint
		end
		local name = safe_name(title, game)
		for _, r in ipairs(roots) do
			r = r:gsub("/", "\\"):gsub("\\+$", "")
			local sub = store == "gog" and "GOG" or "Epic Games"
			local base = r:lower():match("\\" .. sub:lower() .. "$") and r or (r .. "\\" .. sub)
			local tag = store == "gog" and "GOG" or "Epic"
			for _, v in ipairs({ name, name .. " (" .. tag .. ")", name .. " (" .. tag .. " 2)", name .. " (" .. tag .. " 3)" }) do
				if not found and marked(base .. "\\" .. v) then
					found = base .. "\\" .. v
				end
			end
		end
		-- a hint on a drive that is not connected cannot be checked: it is kept and shown as unavailable
		if not found and hint ~= "" and not disks.info(hint).present then
			found = hint
		end
		if found then
			out.kept = disks.info(found)
		end
	end
	return out
end

--- Downloads a GOG game's own installer and runs it: no GOG Galaxy. Progress, cancelling and the end are those of the itch.io downloads.
--- `kept`: the folder an earlier uninstall left (see `places`); the game goes back into it.
function M.gog_start(appid, game, installer, title, root, kept)
	appid, game = tostring(appid or ""), tostring(game or "")
	kept = tostring(kept or ""):gsub("/", "\\"):gsub("\\+$", "")
	local keep_name
	if kept ~= "" then
		local parent, leaf = kept:match("^(%a:\\.+)\\([^\\]+)$")
		if not parent or kept:find('[<>"|%?%*%c]') or not read(kept .. "\\" .. MARKER) then
			return { ok = false, error = "its earlier folder is not available" }
		end
		root, keep_name = parent, leaf
	end
	root = tostring(root or ""):gsub("/", "\\"):gsub("\\+$", "")
	if not appid:match("^%d+$") or not root:match("^%a:") or root:find('[<>"|%?%*%c]') then
		return { ok = false, error = "choose a folder on this PC" }
	end
	if not keep_name and not root:lower():match("\\gog$") then
		root = root .. "\\GOG"
	end
	return require("downloads").add(appid, { store = "gog", game = game, upload = tostring(installer or ""), title = keep_name or safe_name(title, game), root = root })
end

--- Opens a file with Explorer's help, so it does not end with Steam. True when it was handed over.
function M.shell_open(file, args, dir)
	local tool = helper()
	if not tool then
		return false
	end
	local data = require("base64").encode(require("text").to_utf8(file .. "\n" .. args .. "\n" .. dir))
	local _, code = require("proc").run_wait('"' .. tool:gsub("/", "\\") .. '" --shell-open ' .. data, 15000)
	return code == 0 or code == 10
end

--- The first icon of a program as a PNG file; `any`: else what Explorer shows for the file. True when there is one.
function M.exe_icon(exe, png, any)
	local tool = helper()
	if not tool or exe:find('["%c]') then
		return false
	end
	os.remove(png .. ".new")
	require("proc").run_wait('"' .. tool:gsub("/", "\\") .. (any and '" --file-icon "' or '" --icon "') .. exe:gsub("/", "\\") .. '" "' .. png .. '.new"', 10000)
	if not read(png .. ".new") then
		return false
	end
	os.remove(png)
	return os.rename(png .. ".new", png) and true or false
end

--- { ok, path } of the game's list icon as a PNG file: from its program, else the picture given.
function M.icon(appid, exe, b64)
	if not appid:match("^%d+$") then
		return { ok = false }
	end
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, paths.data("icons"))
	end
	local png = (paths.data("icons") .. "\\itch_" .. appid .. ".png"):gsub("/", "\\")
	if exe ~= "" then
		local ok = M.exe_icon(exe, png)
		return { ok = ok, path = ok and png or nil }
	end
	local data = b64 ~= "" and require("base64").decode(b64)
	if type(data) ~= "string" or data:sub(2, 4) ~= "PNG" then
		return { ok = false }
	end
	return { ok = write(png, data), path = png }
end

--- Run diagnostics: the helper packs, unpacks and lists a made-up game whose name has letters of several alphabets, and the program to start is
--- picked from its list like after a real download. { ok, name?, picked?, listed?, error? }
function M.probe_names()
	local tool = helper()
	if not tool then
		return { ok = false, error = "the download helper could not be made" }
	end
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, paths.data("downloads"))
	end
	local dir, answer = file_of("probe", "dir"), file_of("probe", "txt")
	os.remove(answer)
	require("proc").run_wait('"' .. tool:gsub("/", "\\") .. '" --probe "' .. dir .. '" "' .. answer .. '"', 15000)
	local name, listed, again, kept = (read(answer) or ""):match("^([^\n]+)\n([^\n]*)\n([^\n]*)\n([^\n]*)\n")
	os.remove(answer)
	if not name then
		return { ok = false, error = "the helper gave no answer" }
	end
	return { ok = true, name = name, listed = listed, again = again == "again", kept = kept == "kept", picked = require("importer").pick_program(listed, dir, name) }
end

--- Is the program a shortcut starts still there? { state = "here" | "gone" | "unknown" } (unknown: its drive is not connected, or a path
--- this cannot read safely).
function M.file_state(exe)
	exe = tostring(exe or ""):gsub('"', ""):gsub("/", "\\")
	local drive = exe:match("^(%a:\\)")
	if not drive then
		return { state = "unknown" }
	end
	local here = require("text").file_here(exe)
	if here ~= false then
		return { state = here and "here" or "unknown" }
	end
	local ok_fs, fs = pcall(require, "fs")
	local ok, there = pcall(function() return ok_fs and fs.exists(drive) end)
	return { state = ok and there == true and "gone" or "unknown" }
end

--- Starts the helper on one removal; its answer comes through `uninstall_state`.
local function remove_job(verb, ...)
	local tool = helper()
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, paths.data("downloads"))
	end
	local job = file_of("uninstall", "txt")
	os.remove(job .. ".done")
	if not tool or not write(job, table.concat({ ... }, "\n") .. "\n") then
		return { ok = false, error = "the helper could not be made" }
	end
	if not require("proc").spawn_hidden('"' .. tool:gsub("/", "\\") .. '" ' .. verb .. ' "' .. job .. '"') then
		os.remove(job)
		return { ok = false, error = "the helper did not start" }
	end
	return { ok = true }
end

--- Moves a downloaded game's folder to the Recycle Bin (in the helper; `uninstall_state` tells how it went). What the store did not deliver
--- (saves, settings) is copied to the folder for replaced files first, and goes back with the next install.
function M.uninstall(folder, exe)
	folder, exe = tostring(folder or ""):gsub("/", "\\"), tostring(exe or ""):gsub("/", "\\")
	if not folder:match("^%a:\\[^\\]") or folder:find('[<>"|%?%*%c]') or exe:find("%c") or paths.is_system_dir(folder) then
		return { ok = false, error = "that folder cannot be removed" }
	end
	local care = require("care")
	local appid, title = care.at(folder)
	return remove_job("--recycle", folder, exe, appid and care.list_file(appid) or "", care.replaced_dir(), safe_name(title or folder:match("([^\\]+)\\*$"):gsub(" %(itch%.io[ %d]*%)$", ""), "Game"))
end

--- Uninstalls a GOG game with the uninstaller GOG put in its folder (registry: only where that install really is; a copied folder's
--- uninstaller would remove the original). `uninstall_state` tells how it went.
function M.gog_uninstall(game)
	game = tostring(game or "")
	for _, r in ipairs(require("stores").records(0).gog or {}) do
		if tostring(r.id) == game and r.list then -- put there file by file (gogfiles.lua): our own list says what goes
			return remove_job("--gog-files-remove", r.folder, (r.list:gsub("/", "\\")))
		elseif tostring(r.id) == game then
			local exe = tostring(r.uninstaller or ""):gsub('"', ""):gsub("/", "\\")
			local dir, name = exe:match("^(.*)\\([^\\]+)$")
			local info = r.folder .. "\\goggame-" .. game .. ".info"
			if not dir or dir:lower() ~= r.folder:lower() or not name:lower():match("^unins%d+%.exe$") or exe:find("%c") or not read(info) then
				return { ok = false, error = "GOG's uninstaller is not in the game's folder" }
			end
			return remove_job("--gog-remove", exe, info)
		end
	end
	return { ok = false, error = "GOG has no record of this install" }
end

--- Is this file held open by a program? (Only for files that may go: a free one is deleted by asking.)
local function held_open(p)
	local gone, _, code = os.remove(p)
	return not gone and code ~= 2
end

--- { done, ok?, error?, running? } of the last `uninstall`. running: its program is still at work (epic.lua: legendary, which writes to its output).
function M.uninstall_state()
	local p = file_of("uninstall", "txt") .. ".done"
	local busy = held_open(file_of("uninstall", "txt") .. ".lock") or held_open(file_of("epic", "uninstall.out"))
	local r = (read(p) or ""):gsub("%s+$", "") -- (read after the question above: one that ends in between has its answer here)
	if r == "" then
		return { done = false, running = busy }
	end
	os.remove(p)
	pcall(require("stores").records, 0) -- the stores' install records changed just now
	return { done = true, ok = r == "ok", error = r ~= "ok" and r or nil }
end

--- What epic.lua and downloads.lua share: the helper, the job list and the status files.
--- Where Steam's download limit is kept for the helper (brake.lua).
local function limit_file()
	return (paths.data("downloads") .. "\\limit.txt"):gsub("/", "\\")
end

M.shared = { limit_file = limit_file, helper = helper, jobs = jobs, file_of = file_of, status_of = status_of, running = running, safe_name = safe_name, read = read, write = write }

return M
