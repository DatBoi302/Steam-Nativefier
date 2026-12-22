--[[
	Privacy filter of the diagnostics report. ONE function (`redact`) is applied to every string that goes into the zip, and `scan` looks for
	what must never be in it (run on the staged files before they are zipped). Both only count what they found; a found value is never
	returned, logged or printed. Lua patterns have no {n,}, so long runs are checked by hand.

	ctx = { user = "Windows user name", machine = "computer name", names = { "account / persona names" }, ids = { "steam ids / account ids" },
	        games = { "game names" } }
]]

local M = {}

local KEYS = { "api_key", "apikey", "access_token", "refresh_token", "authorization", "cookie", "password", "secret", "token" }

--- Replaces every case-insensitive occurrence of `needle` (plain text) in `s`. Returns the new string and the count.
local function replace_ci(s, needle, repl)
	if needle == nil or #needle < 3 then
		return s, 0
	end
	local low, nl = s:lower(), needle:lower()
	local out, pos, n = {}, 1, 0
	while true do
		local a, b = low:find(nl, pos, true)
		if not a then
			break
		end
		out[#out + 1] = s:sub(pos, a - 1)
		out[#out + 1] = repl
		pos, n = b + 1, n + 1
	end
	if n == 0 then
		return s, 0
	end
	out[#out + 1] = s:sub(pos)
	return table.concat(out), n
end

local function urlenc(v)
	return (v:gsub("[^%w%-_%.~]", function(c)
		return string.format("%%%02X", c:byte())
	end))
end

--- Runs longer than 23 characters of [A-Za-z0-9+_=-] (no slash: a path is not a token) that mix letters and digits: a token, a hash, a key.
local function long_tokens(s, repl)
	local n = 0
	local out = s:gsub("[%w%+_=%-]+", function(w)
		if #w >= 24 and w:find("%d") and w:find("%a") and not w:find("^%-+$") then
			n = n + 1
			return repl and "[redacted]" or w
		end
	end)
	return out, n
end

local function public_ip(a, b, c, d)
	a, b, c, d = tonumber(a), tonumber(b), tonumber(c), tonumber(d)
	return a <= 255 and b <= 255 and c <= 255 and d <= 255 and not (a == 127 and b == 0 and c == 0 and d == 1) and not (a == 0 and b == 0 and c == 0 and d == 0)
end

local function ips(s, repl)
	local n = 0
	local out = s:gsub("(%d+)%.(%d+)%.(%d+)%.(%d+)", function(a, b, c, d)
		if #a <= 3 and #b <= 3 and #c <= 3 and #d <= 3 and public_ip(a, b, c, d) then
			n = n + 1
			return repl and "<ip>" or nil
		end
	end)
	return out, n
end

local SHARED_PROFILES = { public = true, default = true, ["default user"] = true, ["all users"] = true, ["%user%"] = true }
local COMMON = { user = true, users = true, steam = true, data = true, admin = true, administrator = true, game = true, games = true, test = true, guest = true, root = true, owner = true, main = true, home = true, pc = true, name = true }

local SHOPS = { steam = true, steamvr = true, epic = true, galaxy = true, itch = true, stylizer = true, artwork = true, default = true }

--- The text with everything personal replaced, and a table of counts per kind (never the values).
function M.redact(s, ctx)
	s = tostring(s or "")
	ctx = ctx or {}
	local c, n = {}, 0
	local function bump(k, m)
		if m and m > 0 then
			c[k] = (c[k] or 0) + m
		end
	end
	-- Whatever follows \Users\ in a path always goes, whatever its length or spelling (shared profiles stay).
	s, n = s:gsub("([Uu][Ss][Ee][Rr][Ss][\\/]+)([^\\/\r\n\"'<>|:*?]+)", function(pre, name)
		if name == "%USER%" or SHARED_PROFILES[name:lower()] then
			return nil
		end
		return pre .. "%USER%"
	end)
	bump("user", n)
	-- The user name on its own (no path): only when it is long and not a common word, or it would damage ordinary text and JSON keys.
	if ctx.user and not ctx.nouser and #ctx.user >= 4 and not COMMON[ctx.user:lower()] then
		for _, form in ipairs({ ctx.user, urlenc(ctx.user), (urlenc(ctx.user):gsub("%%20", "+")) }) do
			s, n = replace_ci(s, form, "%USER%")
			bump("user", n)
		end
	end
	s, n = replace_ci(s, ctx.machine or "", "<host>")
	bump("machine", n)
	for _, nm in ipairs(ctx.names or {}) do
		s, n = replace_ci(s, nm, "<account>")
		bump("account", n)
	end
	for _, id in ipairs(ctx.ids or {}) do
		s, n = replace_ci(s, id, "<id>")
		bump("steamid", n)
	end
	-- Game names. Of several words: in any case, also the way a file or an address spells them. Of one word: only as written and on its own, or
	-- a game called "Control" would eat ordinary text; short ones and the shops' own names stay.
	if ctx.games and #ctx.games > 0 then
		local lower = s:lower()
		for i, g in ipairs(ctx.games) do
			if #g >= 5 and g:find("[%s:%-]") then
				for _, form in ipairs({ g:lower(), (g:lower():gsub("[^%w\128-\255]+", "-")) }) do
					if #form >= 5 and lower:find(form, 1, true) then
						s, n = replace_ci(s, form, "game#" .. i)
						bump("game", n)
						lower = s:lower()
					end
				end
			elseif #g >= 5 and not SHOPS[g:lower()] and s:find(g, 1, true) then
				local plain = g:gsub("%W", "%%%0")
				s, n = s:gsub("%f[%w]" .. plain .. "%f[%W]", "game#" .. i)
				bump("game", n)
				lower = s:lower()
			end
		end
	end
	s, n = s:gsub("userdata([/\\])%d+", "userdata%1<id>")
	bump("userdata", n)
	s, n = s:gsub("7656119%d%d%d%d%d%d%d%d%d%d", "<steamid64>")
	bump("steamid", n)
	s, n = s:gsub("[%w%._%%%+%-]+@[%w%-]+%.[%w%.%-]+", "<email>")
	bump("email", n)
	s, n = s:gsub("%x%x[:%-]%x%x[:%-]%x%x[:%-]%x%x[:%-]%x%x[:%-]%x%x", "<mac>")
	bump("mac", n)
	s, n = ips(s, true)
	bump("ip", n)
	-- anything after a secret-like key
	local low = s:lower()
	for _, k in ipairs(KEYS) do
		local pos = 1
		while true do
			local a, b = low:find(k .. "[\"']?%s*[=:]%s*[\"']?", pos)
			if not a then
				break
			end
			local whole_line = k == "authorization" or k == "cookie" -- "Basic <token>" has a space inside the value
			local e = s:find(whole_line and "[\r\n\"']" or "[%s\"'&,;}]", b + 1) or (#s + 1)
			if e > b + 1 and s:sub(b + 1, e - 1) ~= "[redacted]" then
				s = s:sub(1, b) .. "[redacted]" .. s:sub(e)
				low = s:lower()
				bump("secret", 1)
			end
			pos = b + 2
		end
	end
	s, n = long_tokens(s, true)
	bump("token", n)
	return s, c
end

--- Walks any JSON-like value and redacts every string in it (keys too). Returns the value and the merged counts.
function M.redact_deep(v, ctx, counts)
	counts = counts or {}
	local function add(c)
		for k, m in pairs(c) do
			counts[k] = (counts[k] or 0) + m
		end
	end
	if type(v) == "string" then
		local r, c = M.redact(v, ctx)
		add(c)
		return r, counts
	elseif type(v) == "table" then
		local out = {}
		for k, x in pairs(v) do
			local nk = k
			if type(k) == "string" then
				local r, c = M.redact(k, setmetatable({ nouser = true }, { __index = ctx }))
				add(c)
				nk = r
			end
			out[nk] = (M.redact_deep(x, ctx, counts))
		end
		return out, counts
	end
	return v, counts
end

--- What is still in `s` that must not be: the kinds found (a set), never the values. Stricter than redact, run on the finished files.
function M.scan(s, ctx)
	s = tostring(s or "")
	ctx = ctx or {}
	local found = {}
	local low = s:lower()
	local function has(needle)
		return needle and #needle >= 3 and low:find(needle:lower(), 1, true) ~= nil
	end
	if ctx.user and #ctx.user >= 4 and not COMMON[ctx.user:lower()] and has(ctx.user) then
		found.user = true
	end
	for name in low:gmatch("users[\\/]+([^\\/\r\n\"'<>|:*?]+)") do
		if name ~= "%user%" and not SHARED_PROFILES[name] then
			found.user = true
		end
	end
	if has(ctx.machine) then
		found.machine = true
	end
	for _, nm in ipairs(ctx.names or {}) do
		if has(nm) then
			found.account = true
		end
	end
	for _, id in ipairs(ctx.ids or {}) do
		if has(id) then
			found.steamid = true
		end
	end
	if s:find("7656119%d%d%d%d%d%d%d%d%d%d") then
		found.steamid = true
	end
	if s:find("userdata[/\\]%d") then
		found.userdata = true
	end
	if s:find("[%w%._%%%+%-]+@[%w%-]+%.[%w%.%-]+") then
		found.email = true
	end
	if select(2, long_tokens(s, false)) > 0 then
		found.token = true
	end
	if select(2, ips(s, false)) > 0 then
		found.ip = true
	end
	for _, k in ipairs(KEYS) do
		local pos = 1
		while true do
			local a, b = low:find(k .. "[\"']?%s*[=:]%s*[\"']?", pos)
			if not a then
				break
			end
			if low:sub(b + 1, b + 10) ~= "[redacted]" and low:sub(b + 1, b + 1):find("[%w]") then
				found.secret = true
			end
			pos = b + 2
		end
	end
	return found
end

return M
