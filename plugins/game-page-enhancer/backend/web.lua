--[[
	Our own web requests, in place of Millennium's `http` (main.lua puts this module there; same calls, same answers). Millennium makes a plugin's
	request in Steam's own process, while no backend call of any plugin gets through: one slow shop held everybody up, one request that hung silenced
	all of them until Steam restarted (2027-01-01).

	Here Windows makes the request (WinHttpRequest 5.1, part of every Windows). While it runs the call that asked is set aside (jobs.lua) and others
	are answered; where that cannot be, this side waits. A request ends at its time limit whatever happens. Without the Windows part (or with M.off)
	Millennium's `http` is used as before.

	The proxy Millennium takes from the environment (HTTPS_PROXY) is the second try, for who is online only through one: tools set it for the whole PC,
	and a tool that hangs must not hold the plugin up.

	Redirects are followed here: a sign-in never travels on to another host. Bodies come whole (Millennium's stop at the first zero byte).
]]

local real = require("http")
local jobs = require("jobs")

local M = { off = false, stats = { n = 0, failed = 0, late = 0, longest = 0, fell_back = 0, hosts = {} } }

local MAX_BODY     = 64 * 1024 * 1024
local MAX_FILE     = 1024 * 1024 * 1024
local MAX_HOPS     = 8
local DEFAULT_S    = 30
local DOWNLOAD_S   = 1800 -- a download that still moves; one that stands still ends after STALL_MS
local STALL_MS     = 30000
local STEP_MS      = 4
local UA           = "Millennium/1.0"

local S -- nil = not tried, false = not there
local function lib()
	if S ~= nil then
		return S
	end
	S = false
	local ok, ffi = pcall(require, "ffi")
	if not ok or not ffi then
		return S
	end
	local okl, made = pcall(function()
		pcall(ffi.cdef, "typedef struct { uint32_t a; uint16_t b, c; uint8_t d[8]; } GPE_GUID;")
		pcall(ffi.cdef, [[
			typedef struct { uint16_t vt, r1, r2, r3; union { int32_t i; void* p; int16_t b; int64_t q; } v; void* more; } GPE_VARIANT;
			typedef struct GPE_WHR GPE_WHR;
			typedef struct {
				void* QueryInterface; void* AddRef; uint32_t (*Release)(GPE_WHR*);
				void* d1; void* d2; void* d3; void* d4;
				int32_t (*SetProxy)(GPE_WHR*, int32_t how, GPE_VARIANT* server, GPE_VARIANT* bypass); void* SetCredentials;
				int32_t (*Open)(GPE_WHR*, void* method, void* url, GPE_VARIANT* async);
				int32_t (*SetRequestHeader)(GPE_WHR*, void* k, void* v);
				void* GetResponseHeader;
				int32_t (*GetAllResponseHeaders)(GPE_WHR*, void** out);
				int32_t (*Send)(GPE_WHR*, GPE_VARIANT* body);
				int32_t (*Status)(GPE_WHR*, int32_t* out);
				void* StatusText; void* ResponseText;
				int32_t (*ResponseBody)(GPE_WHR*, GPE_VARIANT* out);
				void* ResponseStream; void* GetOption;
				int32_t (*PutOption)(GPE_WHR*, int32_t which, GPE_VARIANT* v);
				int32_t (*WaitForResponse)(GPE_WHR*, GPE_VARIANT* seconds, int16_t* done);
				int32_t (*Abort)(GPE_WHR*);
				int32_t (*SetTimeouts)(GPE_WHR*, int32_t resolve, int32_t connect, int32_t send, int32_t receive);
			} GPE_WHR_VT;
			struct GPE_WHR { GPE_WHR_VT* vt; };
		]])
		-- one by one: a name another file has declared already is refused, and that is fine
		for _, d in ipairs({
			"int32_t CoInitializeEx(void* r, uint32_t how);",
			"int32_t CoCreateInstance(const GPE_GUID* c, void* outer, uint32_t where, const GPE_GUID* i, void** out);",
			"void* SysAllocStringLen(const void* s, unsigned int n);",
			"void SysFreeString(void* s);",
			"unsigned int SysStringLen(void* s);",
			"void* SafeArrayCreateVector(unsigned short vt, int32_t low, uint32_t n);",
			"int32_t SafeArrayAccessData(void* a, void** out);",
			"int32_t SafeArrayUnaccessData(void* a);",
			"int32_t SafeArrayGetUBound(void* a, unsigned int dim, int32_t* out);",
			"int32_t VariantClear(GPE_VARIANT* v);",
			"int MultiByteToWideChar(unsigned int cp, unsigned long flags, const char* s, int n, wchar_t* out, int outn);",
			"int WideCharToMultiByte(unsigned int cp, unsigned long flags, const wchar_t* s, int n, char* out, int outn, const char* d, int* used);",
			"void Sleep(unsigned long ms);",
			"uint64_t GetTickCount64(void);",
		}) do
			pcall(ffi.cdef, d)
		end
		local s = { ffi = ffi, ole = ffi.load("ole32"), aut = ffi.load("oleaut32"), k32 = ffi.load("kernel32") }
		s.ole.CoInitializeEx(nil, 0)
		s.clsid = ffi.new("GPE_GUID", { 0x2087C2F4, 0x2CEF, 0x4953, { 0xA8, 0xAB, 0x66, 0x77, 0x9B, 0x67, 0x04, 0x95 } })
		s.iid = ffi.new("GPE_GUID", { 0x016FE2EC, 0xB2C8, 0x45F8, { 0xB2, 0x3B, 0x39, 0xE5, 0x3A, 0x75, 0x39, 0x6B } })
		return s
	end)
	if okl and made then
		S = made
		M.why = nil
	else
		M.why = tostring(made):sub(1, 160)
	end
	return S
end

local function now()
	return tonumber(S.k32.GetTickCount64())
end

local function bstr(s)
	local ffi, k32 = S.ffi, S.k32
	local n = #s == 0 and 0 or k32.MultiByteToWideChar(65001, 0, s, #s, nil, 0)
	local w = ffi.new("wchar_t[?]", n + 1)
	if n > 0 then
		k32.MultiByteToWideChar(65001, 0, s, #s, w, n)
	end
	return S.aut.SysAllocStringLen(w, n)
end

local function utf8(b)
	local ffi, k32 = S.ffi, S.k32
	local len = b ~= nil and S.aut.SysStringLen(b) or 0
	if len == 0 then
		return ""
	end
	local w = ffi.cast("const wchar_t*", b)
	local n = k32.WideCharToMultiByte(65001, 0, w, len, nil, 0, nil, nil)
	local out = ffi.new("char[?]", n + 1)
	k32.WideCharToMultiByte(65001, 0, w, len, out, n, nil, nil)
	return ffi.string(out, n)
end

local NO_HOST, NO_CONNECT = "Could not resolve host", "Could not connect to server"
local WORDS = {
	[0x80072EE2] = "Timeout was reached", [0x80072EE7] = NO_HOST, [0x80072EFD] = NO_CONNECT,
	[0x80072EFE] = "Connection was lost", [0x80072EFF] = "Connection was reset", [0x80072F8F] = "SSL certificate problem",
	[0x80072F7D] = "SSL connect error", [0x80072EE5] = "URL using bad/illegal format", [0x80072EE6] = "Unsupported protocol",
}
local function word(hr)
	hr = hr % 4294967296
	return WORDS[hr] or ("the request failed (" .. string.format("0x%08X", hr) .. ")")
end

--- One request, no redirects. -> { status, body | file bytes, headers } | nil, reason
local function one(method, url, headers, data, until_ms, to_file, proxy)
	local ffi, aut = S.ffi, S.aut
	local out = ffi.new("void*[1]")
	if S.ole.CoCreateInstance(S.clsid, nil, 1, S.iid, out) ~= 0 then
		return nil, "no WinHttpRequest", true
	end
	local r = ffi.cast("GPE_WHR*", out[0])
	local vt = r.vt
	local held = {}
	local function b(s)
		local p = bstr(s)
		held[#held + 1] = p
		return p
	end
	local function finish(...)
		for _, p in ipairs(held) do
			aut.SysFreeString(p)
		end
		vt.Release(r)
		return ...
	end
	local yes = ffi.new("GPE_VARIANT")
	yes.vt, yes.v.b = 11, -1
	local hr = vt.Open(r, b(method), b(url), yes)
	if hr ~= 0 then
		return finish(nil, word(hr))
	end
	if proxy then
		local server, none = ffi.new("GPE_VARIANT"), ffi.new("GPE_VARIANT")
		server.vt, server.v.p = 8, b(proxy)
		vt.SetProxy(r, 2, server, none)
	end
	local left = math.max(1000, until_ms - now())
	local part = math.min(left, STALL_MS)
	vt.SetTimeouts(r, 15000, 15000, part + 1000, part + 1000) -- the limit itself is kept below
	local no = ffi.new("GPE_VARIANT")
	no.vt, no.v.b = 11, 0
	vt.PutOption(r, 6, no) -- EnableRedirects
	for k, v in pairs(headers) do
		if vt.SetRequestHeader(r, b(k), b(v)) ~= 0 then
			return finish(nil, "a header was refused")
		end
	end
	local body = ffi.new("GPE_VARIANT")
	if data and #data > 0 then
		local a = aut.SafeArrayCreateVector(17, 0, #data)
		local p = ffi.new("void*[1]")
		aut.SafeArrayAccessData(a, p)
		ffi.copy(p[0], data, #data)
		aut.SafeArrayUnaccessData(a)
		body.vt, body.v.p = 0x2011, a
	end
	hr = vt.Send(r, body)
	aut.VariantClear(body)
	if hr ~= 0 then
		return finish(nil, word(hr))
	end
	local zero, done = ffi.new("GPE_VARIANT"), ffi.new("int16_t[1]")
	zero.vt = 3
	-- true once there is an answer, an error, or no time left
	local function over()
		hr = vt.WaitForResponse(r, zero, done)
		return hr ~= 0 or done[0] ~= 0 or now() >= until_ms
	end
	while not over() do
		if not jobs.wait(over) then
			S.k32.Sleep(STEP_MS)
		end
	end
	if hr ~= 0 then
		return finish(nil, word(hr))
	end
	if done[0] == 0 then
		vt.Abort(r)
		M.stats.late = M.stats.late + 1
		return finish(nil, "Timeout was reached")
	end
	local st = ffi.new("int32_t[1]")
	vt.Status(r, st)
	local res = { status = tonumber(st[0]), headers = {} }
	local hs = ffi.new("void*[1]")
	if vt.GetAllResponseHeaders(r, hs) == 0 then
		for line in utf8(hs[0]):gmatch("[^\r\n]+") do
			local k, v = line:match("^([^:]+):%s*(.*)$")
			if k then
				res.headers[k] = v
			end
		end
		aut.SysFreeString(hs[0])
	end
	local v = ffi.new("GPE_VARIANT")
	res.body, res.bytes = "", 0
	if vt.ResponseBody(r, v) == 0 and v.vt == 0x2011 and v.v.p ~= nil then
		local top, p = ffi.new("int32_t[1]"), ffi.new("void*[1]")
		aut.SafeArrayGetUBound(v.v.p, 1, top)
		local n = tonumber(top[0]) + 1
		if n > (to_file and MAX_FILE or MAX_BODY) then
			aut.VariantClear(v)
			return finish(nil, "response body exceeded 64 MB limit")
		end
		if n > 0 and aut.SafeArrayAccessData(v.v.p, p) == 0 then
			local bytes = ffi.cast("const char*", p[0])
			if to_file then
				local f = io.open(to_file, "wb")
				if not f then
					aut.SafeArrayUnaccessData(v.v.p)
					aut.VariantClear(v)
					return finish(nil, "failed to open file: " .. to_file)
				end
				local at, fine = 0, true
				while at < n and fine do
					local k = math.min(1048576, n - at)
					fine = f:write(ffi.string(bytes + at, k)) and true or false
					at = at + k
				end
				fine = f:close() and fine
				if not fine then
					os.remove(to_file)
					aut.SafeArrayUnaccessData(v.v.p)
					aut.VariantClear(v)
					return finish(nil, "the file could not be written (is the drive full?)")
				end
			else
				res.body = ffi.string(bytes, n)
			end
			aut.SafeArrayUnaccessData(v.v.p)
			res.bytes = n
		end
	end
	aut.VariantClear(v)
	return finish(res)
end

local function host_of(url)
	return (url:match("^%a+://([^/?#]+)") or ""):lower():gsub("^.*@", ""):gsub(":%d+$", "")
end

--- The address a redirect leads to. Exported for the tests.
function M.resolve(base, to)
	if to:match("^%a[%w+.-]*://") then
		return to
	end
	local scheme, host = base:match("^(%a[%w+.-]*)://([^/?#]+)")
	if not scheme then
		return nil
	end
	if to:sub(1, 2) == "//" then
		return scheme .. ":" .. to
	end
	local root = scheme .. "://" .. host
	if to:sub(1, 1) == "/" then
		return root .. to
	end
	local path = base:sub(#root + 1):gsub("[?#].*$", "")
	if to:sub(1, 1) == "?" then
		return root .. (path == "" and "/" or path) .. to
	end
	return root .. (path:match("^.*/") or "/") .. to
end

--- "host:port" of the environment's proxy, or nil (none, this PC itself is meant, or one that wants a name and password).
local function env_proxy(url)
	local host = host_of(url)
	if host == "localhost" or host:match("^127%.") or host:match("^10%.") then
		return nil
	end
	local v = M.test_proxy or os.getenv("HTTPS_PROXY") or os.getenv("ALL_PROXY") or os.getenv("HTTP_PROXY")
	return v and v:gsub("^http://", ""):gsub("/+$", ""):match("^[%w%.%-]+:%d+$") or nil
end

local via_proxy = false -- true once only the proxy got through

--- One request, straight; where no connection comes about and the environment names a proxy, through that.
local function reach(method, url, headers, data, until_ms, to_file)
	local proxy = env_proxy(url)
	if proxy and via_proxy then
		local res, err, missing = one(method, url, headers, data, until_ms, to_file, proxy)
		if res or missing then
			return res, err, missing
		end
		via_proxy = false
	end
	local cut = proxy and math.min(until_ms, now() + math.max(4000, (until_ms - now()) / 2)) or until_ms
	local res, err, missing = one(method, url, headers, data, to_file and until_ms or cut, to_file)
	if res or missing or not proxy or (method ~= "GET" and err ~= NO_HOST and err ~= NO_CONNECT) or until_ms - now() < 500 then
		return res, err, missing
	end
	local again, err2 = one(method, url, headers, data, until_ms, to_file, proxy)
	if again then
		via_proxy = true
		M.stats.proxied = (M.stats.proxied or 0) + 1
		return again
	end
	return nil, err or err2
end

local function run(url, opts, to_file)
	url = tostring(url)
	local scheme = url:match("^(%a+)://")
	if not scheme or (scheme:lower() ~= "https" and scheme:lower() ~= "http") then
		return nil, "Unsupported protocol"
	end
	jobs.turn()
	local started = now()
	local seconds = tonumber(opts.timeout) or 0
	local limit = started + (seconds > 0 and seconds or (to_file and DOWNLOAD_S or DEFAULT_S)) * 1000
	local method = tostring(opts.method or "GET"):upper()
	local data = type(opts.data) == "string" and method ~= "GET" and method ~= "HEAD" and opts.data or nil
	local headers, have = {}, {}
	for k, v in pairs(type(opts.headers) == "table" and opts.headers or {}) do
		headers[tostring(k)] = tostring(v)
		have[tostring(k):lower()] = tostring(k)
	end
	if not have["user-agent"] then
		headers["User-Agent"] = opts.user_agent or UA
	end
	if data and method == "POST" and not have["content-type"] then
		headers["Content-Type"] = "application/x-www-form-urlencoded"
	end
	if type(opts.auth) == "table" and not have["authorization"] then
		headers["Authorization"] = "Basic " .. require("base64").encode((opts.auth.user or "") .. ":" .. (opts.auth.pass or ""))
		have["authorization"] = "Authorization"
	end
	local st = M.stats
	st.n = st.n + 1
	local host = host_of(url)
	local res, err, missing
	for hop = 0, MAX_HOPS do
		res, err, missing = reach(method, url, headers, data, limit, to_file)
		local to = res and opts.follow_redirects ~= false and res.status >= 301 and res.status <= 308 and res.status ~= 304 and (res.headers["Location"] or res.headers["location"])
		if not to or to == "" then
			break
		end
		if hop == MAX_HOPS then
			res, err = nil, "Number of redirects hit maximum amount"
			break
		end
		local next_url = M.resolve(url, to)
		if not next_url then
			break
		end
		if host_of(next_url) ~= host_of(url) or (url:match("^https") and not next_url:match("^https")) then
			if have["authorization"] then
				headers[have["authorization"]] = nil
				have["authorization"] = nil
			end
		end
		if method == "POST" and res.status <= 303 or res.status == 303 and method ~= "HEAD" then
			method, data = "GET", nil
			if have["content-type"] then
				headers[have["content-type"]] = nil
			end
			headers["Content-Type"] = nil
		end
		url = next_url
	end
	local ms = now() - started
	st.longest = math.max(st.longest, ms)
	local h = st.hosts[host] or { n = 0, ms = 0, max = 0, failed = 0 }
	st.hosts[host] = h
	h.n, h.ms, h.max = h.n + 1, h.ms + ms, math.max(h.max, ms)
	if not res then
		st.failed, h.failed = st.failed + 1, h.failed + 1
	end
	return res, err, missing
end

--- Like Millennium's: http.request(url, { method, data, headers, timeout (s), follow_redirects, auth = { user, pass }, user_agent })
--- -> { status, body, headers } | nil, reason
function M.request(url, opts)
	opts = type(opts) == "table" and opts or {}
	if M.off or opts.proxy or opts.verify_ssl == false or not lib() then
		M.stats.fell_back = M.stats.fell_back + 1
		return real.request(url, opts)
	end
	local res, err, missing = run(url, opts)
	if missing then
		S = false
		return M.request(url, opts)
	end
	if not res then
		return nil, err
	end
	return { status = res.status, body = res.body, headers = res.headers }
end

--- http.download(url, path, opts) -> { success, status, bytes_written } | nil, reason. As with Millennium's, an error page is written too: the caller
--- looks at the status.
function M.download(url, path, opts)
	opts = type(opts) == "table" and opts or {}
	if M.off or not lib() then
		M.stats.fell_back = M.stats.fell_back + 1
		return real.download(url, path, opts)
	end
	local res, err, missing = run(url, opts, tostring(path))
	if missing then
		S = false
		return M.download(url, path, opts)
	end
	if not res then
		os.remove(tostring(path))
		return nil, err
	end
	if res.bytes == 0 then
		local f = io.open(tostring(path), "wb")
		if f then
			f:close()
		end
	end
	return { success = true, status = res.status, bytes_written = res.bytes }
end

local function with(method)
	return function(url, a, b)
		local opts = { method = method }
		local more = a
		if method == "POST" or method == "PUT" then
			opts.data = type(a) == "string" and a or nil
			more = b
		end
		for k, v in pairs(type(more) == "table" and more or {}) do
			opts[k] = v
		end
		return M.request(url, opts)
	end
end
M.get, M.post, M.put, M["delete"] = with("GET"), with("POST"), with("PUT"), with("DELETE")

--- Run diagnostics: a request to an address that never answers, `seconds` long, our way or (`old`) Millennium's; and the figures of this session.
function M.probe(seconds, old)
	local was = M.off
	M.off = old and true or false
	local res, err = M.request("http://10.255.255.1/", { timeout = math.min(5, math.max(1, tonumber(seconds) or 2)) })
	M.off = was
	return { answered = res and true or false, why = err }
end

function M.state()
	return { own = not M.off and lib() and true or false, why = M.why, stats = M.stats }
end

--- Waits for this call's turn: what it read before may be old afterwards (accounts.lua renew).
M.turn = jobs.turn

package.loaded["http"] = M

return M
