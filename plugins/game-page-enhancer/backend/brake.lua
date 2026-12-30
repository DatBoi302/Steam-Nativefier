--[[
	brake.lua: the part of gpe_fetch.exe (itch.lua) that keeps a download at Steam's own download limit. The frontend writes the limit
	(<data>/downloads/limit.txt, kilobits per second, 0 = none) whenever Steam's setting changes, also while a download runs.

	itch.io and GOG are fetched by gpe_fetch itself: it reads slower. Epic's files are fetched by legendary, which has no such option, but like
	every program of its kind it honours HTTPS_PROXY: gpe_fetch stands in between on this PC and passes the bytes on at the allowed speed. They stay
	encrypted from Epic to legendary; nothing is opened, looked at or kept. Without a limit nothing stands in between.
	Only one download runs at a time (downloads.lua), so one brake for each run is enough.
]]

return { SOURCE = [==[
// The third part of gpe_fetch.exe (itch.lua): Steam's download limit.
static partial class GpeFetch
{
	static readonly object brakeGate = new object();
	static long brakeRate, brakeRead = -10000; // bytes per second; when it was read last
	static double brakeNext; // when the next byte may arrive, in ms
	static readonly Stopwatch brakeClock = Stopwatch.StartNew();

	static long Limit()
	{
		lock (brakeGate)
		{
			long now = brakeClock.ElapsedMilliseconds;
			if (now - brakeRead > 1000)
			{
				brakeRead = now;
				long kbit;
				brakeRate = !Weak("limit") && statusFile != null && long.TryParse(Read(Path.Combine(Path.GetDirectoryName(statusFile), "limit.txt")).Trim(), out kbit) && kbit > 0 ? Math.Max(kbit * 125, 1024) : 0;
			}
			return brakeRate;
		}
	}
	/// How much to read at once: small bites at a low speed, or it comes in jolts.
	static int Bite(int most) { long l = Limit(); return l == 0 ? most : (int)Math.Max(2048, Math.Min(most, l / 20)); }
	/// So many bytes arrived: waits until the next ones may. Several threads take turns.
	static void Brake(int bytes)
	{
		long rate = Limit();
		if (rate == 0) return;
		double until;
		lock (brakeGate)
		{
			brakeNext = Math.Max(brakeNext, brakeClock.ElapsedMilliseconds - 200.0) + bytes * 1000.0 / rate;
			until = brakeNext;
		}
		for (;;)
		{
			double left = until - brakeClock.ElapsedMilliseconds;
			if (left < 1) return;
			Thread.Sleep((int)Math.Min(left, 200));
			long is_ = Limit();
			if (is_ != rate) { lock (brakeGate) brakeNext = brakeClock.ElapsedMilliseconds; return; } // changed meanwhile
		}
	}

	// ---- in between, for legendary --------------------------------------------------------------------------------------------------------
	static int gatePort;
	static int Gate()
	{
		if (gatePort > 0) return gatePort;
		System.Net.Sockets.TcpListener l = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
		l.Start(64);
		gatePort = ((IPEndPoint)l.LocalEndpoint).Port;
		Thread t = new Thread(delegate()
		{
			for (;;)
			{
				System.Net.Sockets.TcpClient c;
				try { c = l.AcceptTcpClient(); } catch { return; }
				Thread one = new Thread(delegate() { try { Through(c); } catch { } finally { c.Close(); } });
				one.IsBackground = true; one.Start();
			}
		});
		t.IsBackground = true; t.Start();
		return gatePort;
	}
	/// The proxy this PC uses for that host already, or null. The way goes on through it.
	static Uri OwnProxy(string host)
	{
		foreach (string n in new string[] { "HTTPS_PROXY", "ALL_PROXY" })
		{
			string v = Environment.GetEnvironmentVariable(n);
			Uri u;
			if (!string.IsNullOrEmpty(v) && Uri.TryCreate(v.IndexOf("://", StringComparison.Ordinal) < 0 ? "http://" + v : v, UriKind.Absolute, out u)) return u;
		}
		try
		{
			Uri to = new Uri("https://" + host + "/"), by = WebRequest.GetSystemWebProxy().GetProxy(to);
			return by == null || by.Host == to.Host ? null : by;
		}
		catch (Exception) { return null; }
	}
	static string Head(Stream s) // up to the empty line; null: too long, or it ended
	{
		StringBuilder b = new StringBuilder();
		while (b.Length < 16384)
		{
			int c = s.ReadByte();
			if (c < 0) return null;
			b.Append((char)c);
			if (c == '\n' && b.Length > 3 && b.ToString(b.Length - 4, 4) == "\r\n\r\n") return b.ToString();
		}
		return null;
	}
	static void Say(Stream s, string t) { byte[] b = Encoding.ASCII.GetBytes(t); s.Write(b, 0, b.Length); }
	static void Through(System.Net.Sockets.TcpClient a)
	{
		a.NoDelay = true;
		Stream from = a.GetStream();
		string head = Head(from);
		System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(head ?? "", "^CONNECT ([A-Za-z0-9.\\-]+):443 HTTP/1\\.[01]\r\n");
		if (!m.Success) { Say(from, "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return; }
		string host = m.Groups[1].Value;
		Uri by = OwnProxy(host);
		System.Net.Sockets.TcpClient b = new System.Net.Sockets.TcpClient(System.Net.Sockets.AddressFamily.InterNetwork);
		try
		{
			b.NoDelay = true;
			b.ReceiveBufferSize = 1 << 18; // what is on the way already cannot be held back
			Stream to;
			try
			{
				if (by == null) b.Connect(host, 443); else b.Connect(by.Host, by.Port);
				to = b.GetStream();
				if (by != null)
				{
					string who = by.UserInfo.Length == 0 ? "" : "Proxy-Authorization: Basic " + Convert.ToBase64String(Encoding.UTF8.GetBytes(Uri.UnescapeDataString(by.UserInfo))) + "\r\n";
					Say(to, "CONNECT " + host + ":443 HTTP/1.1\r\nHost: " + host + ":443\r\n" + who + "\r\n");
					string said = Head(to);
					if (said == null || !System.Text.RegularExpressions.Regex.IsMatch(said, "^HTTP/1\\.[01] 2")) throw new IOException("refused");
				}
			}
			catch (Exception) { Say(from, "HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return; }
			Say(from, "HTTP/1.1 200 Connection established\r\n\r\n");
			Thread up = new Thread(delegate() { try { from.CopyTo(to); } catch { } try { b.Client.Shutdown(System.Net.Sockets.SocketShutdown.Send); } catch { } });
			up.IsBackground = true; up.Start();
			byte[] buf = new byte[1 << 16];
			int got;
			while ((got = to.Read(buf, 0, Bite(buf.Length))) > 0) { from.Write(buf, 0, got); Brake(got); }
		}
		finally { b.Close(); }
	}

	/// Tests only: `bytes` from <url> at the limit of limit.txt beside <answer>, straight and through the gate. "bytes ms, bytes ms" or what went wrong.
	static void BrakeTest(string url, string answer)
	{
		statusFile = answer;
		string said = "";
		foreach (bool gate in new bool[] { false, true })
		{
			HttpWebRequest q = (HttpWebRequest)WebRequest.Create(url);
			q.Proxy = gate ? new WebProxy("127.0.0.1", Gate()) : null;
			q.UserAgent = "SteamNativefier";
			q.Timeout = q.ReadWriteTimeout = 20000;
			q.ConnectionGroupName = gate ? "g" : "s";
			long n = 0;
			using (HttpWebResponse r = (HttpWebResponse)q.GetResponse())
			using (Stream s = r.GetResponseStream())
			{
				Stopwatch w = Stopwatch.StartNew();
				byte[] buf = new byte[1 << 17];
				int got;
				while (w.ElapsedMilliseconds < 3000 && (got = s.Read(buf, 0, gate ? buf.Length : Bite(buf.Length))) > 0) { n += got; if (!gate) Brake(got); }
				said += n + " " + w.ElapsedMilliseconds + "\n";
				q.Abort();
			}
		}
		File.WriteAllText(answer, said);
	}
}
]==] }
