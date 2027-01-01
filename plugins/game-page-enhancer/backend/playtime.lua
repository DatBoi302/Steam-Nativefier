--[[
	Play time of non-Steam games, kept by this plugin (Steam keeps none for them).

	One file (playtime.json in the plugin folder): per shortcut appid a list of sessions { s = start, e = end, id = instance (while it runs) }
	plus `zero` (seconds of sessions older than two weeks, collapsed so the file stays small) and `zi` (how many of those seconds came from
	the import of the "Non-Steam Playtimes" plugin's file, so importing again never counts them twice).

	A session is opened when the game starts, its end time is moved forward by a heartbeat every minute and closed when the game quits; a
	session still open when the plugin loads (Steam / the PC crashed) is closed at its last heartbeat. The file is written atomically
	(temp file, then rename).
]]

local json = require("json")
local logger = require("logger")
local millennium = require("millennium")
local ok_fs, fs = pcall(require, "fs")

local M = {}

local DIR = require("paths").DATA
local PATH = DIR .. "/playtime.json"
local OTHER = millennium.steam_path() .. "/millennium/plugins/non-steam-playtimes/sessions.json"
local TWO_WEEKS = 14 * 24 * 60 * 60

local data = nil

local function read_all(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local s = f:read("*a")
	f:close()
	return s
end

local function save()
	local tmp = PATH .. ".tmp"
	local f = io.open(tmp, "wb")
	if not f then
		logger:error("playtime: cannot write " .. tmp)
		return false
	end
	f:write(json.encode(data))
	f:close()
	local renamed = ok_fs and pcall(fs.rename, tmp, PATH)
	if not renamed then
		os.remove(PATH)
		if not os.rename(tmp, PATH) then
			-- last resort: copy over the old file
			local src = read_all(tmp)
			local out = src and io.open(PATH, "wb")
			if out then
				out:write(src)
				out:close()
			end
			os.remove(tmp)
		end
	end
	return true
end

local function app(id)
	local key = tostring(id)
	local a = data[key]
	if type(a) ~= "table" then
		a = {}
		data[key] = a
	end
	a.sessions = type(a.sessions) == "table" and a.sessions or {}
	a.zero = tonumber(a.zero) or 0
	a.zi = tonumber(a.zi) or 0
	a.last = tonumber(a.last) or 0 -- the end of the latest session ever (collapsed ones included)
	return a
end

local function load()
	if data then
		return
	end
	data = {}
	local raw = read_all(PATH)
	if raw and raw ~= "" then
		local ok, decoded = pcall(json.decode, raw)
		if ok and type(decoded) == "table" then
			data = decoded
		else
			logger:error("playtime: playtime.json could not be read, starting empty (the broken file is kept as playtime.json.broken)")
			local f = io.open(PATH .. ".broken", "wb")
			if f then
				f:write(raw)
				f:close()
			end
		end
	end
	-- sessions left open by a crash end at their last heartbeat
	local changed = false
	for _, a in pairs(data) do
		for _, s in ipairs(type(a) == "table" and type(a.sessions) == "table" and a.sessions or {}) do
			if s.id then
				s.id = nil
				changed = true
			end
		end
	end
	if changed then
		save()
	end
end

--- Sessions older than two weeks fold into `zero`.
local function collapse(a, now)
	local keep, folded = {}, 0
	for _, s in ipairs(a.sessions) do
		local e = tonumber(s.e) or 0
		if not s.id and not s.imp and e < now - TWO_WEEKS then
			folded = folded + math.max(0, e - (tonumber(s.s) or e))
			a.last = math.max(a.last, e)
		else
			keep[#keep + 1] = s
		end
	end
	if folded > 0 then
		a.sessions = keep
		a.zero = a.zero + folded
	end
end

local function totals(a, now)
	local total, recent, last = a.zero, 0, a.last
	for _, s in ipairs(a.sessions) do
		local st, e = tonumber(s.s) or 0, tonumber(s.e) or 0
		if e > st then
			total = total + (e - st)
			local from = math.max(st, now - TWO_WEEKS)
			if e > from then
				recent = recent + (e - from)
			end
		end
		if e > last then
			last = e
		end
	end
	return total, recent, last
end

--- What Steam itself counted for shortcuts: { [appid] = { f, w } } minutes, from the signed-in user's localconfig.vdf (a shortcut's id stands there as
--- a negative number). Read again when ten minutes are over.
local steam_counts, steam_at = {}, 0
function M.parse_steam(text)
	local out = {}
	for id, body in tostring(text or ""):gmatch('"(%-%d+)"%s*{([^{}]*)}') do
		local f = tonumber(body:match('"[Pp]lay[Tt]ime"%s*"(%d+)"'))
		if f and f > 0 then
			out[string.format("%.0f", tonumber(id) + 4294967296)] = { f = f, w = tonumber(body:match('"[Pp]laytime2wks"%s*"(%d+)"')) or 0 }
		end
	end
	return out
end
local function steam_now()
	local now = os.time()
	if now - steam_at > 600 then
		steam_at = now
		local who = rawget(_G, "detect_steamid3")
		local ok, r = pcall(function()
			return json.decode(who()).id
		end)
		if ok and tostring(r or ""):match("^%d+$") then
			steam_counts = M.parse_steam(read_all(millennium.steam_path() .. "/userdata/" .. r .. "/config/localconfig.vdf"))
		end
	end
	return steam_counts
end

--- Ours and Steam's count as one: the higher one, unless the user typed a number (`hand`).
function M.join(out, steam, by_hand)
	for id, s in pairs(steam) do
		local o = out[id]
		if not by_hand[id] and s.f > (o and o.f or 0) then
			out[id] = { f = s.f, w = math.max(s.w, o and o.w or 0), l = o and o.l or 0 }
		end
	end
	return out
end

--- { [appid] = { f = minutes forever, w = minutes in the last two weeks, l = last played (unix seconds) } } for every game with any time.
function M.summary()
	load()
	local now, out, hand = os.time(), {}, {}
	for id, a in pairs(data) do
		if type(a) == "table" then
			local aa = app(id)
			local total, recent, last = totals(aa, now)
			hand[id] = aa.hand
			if total > 0 then
				out[id] = { f = math.floor(total / 60 + 0.5), w = math.floor(recent / 60 + 0.5), l = last, h = aa.hand }
			end
		end
	end
	return M.join(out, steam_now(), hand)
end

local function valid_id(appid)
	return tostring(appid):match("^%d+$") ~= nil
end

--- "launch" opens a session, "heartbeat" moves its end forward, "quit" closes it.
function M.event(appid, kind, iid)
	if not valid_id(appid) or type(iid) ~= "string" or #iid > 40 then
		return false
	end
	load()
	local a = app(appid)
	local now = os.time()
	local cur
	for _, s in ipairs(a.sessions) do
		if s.id == iid then
			cur = s
		end
	end
	if kind == "launch" then
		for _, s in ipairs(a.sessions) do
			if s.id and s.id ~= iid then
				s.id = nil -- a leftover: it ends where its last heartbeat was
			end
		end
		if not cur then
			a.sessions[#a.sessions + 1] = { s = now, e = now, id = iid }
		end
	elseif kind == "heartbeat" then
		if cur then
			cur.e = now
		else
			a.sessions[#a.sessions + 1] = { s = now, e = now, id = iid } -- the plugin restarted while the game runs
		end
	elseif kind == "quit" then
		if cur then
			cur.e = now
			cur.id = nil
		end
	else
		return false
	end
	collapse(a, now)
	return save()
end

--- Drops everything kept for a shortcut that no longer exists (the importer's Remove).
function M.forget(appid)
	if not valid_id(appid) then
		return false
	end
	load()
	if data[tostring(appid)] == nil then
		return true
	end
	data[tostring(appid)] = nil
	return save()
end

--- Sets the total to `minutes` (lowering it below what the sessions add up to forgets the dated sessions).
function M.set(appid, minutes)
	minutes = tonumber(minutes)
	if not valid_id(appid) or not minutes or minutes < 0 or minutes > 60 * 24 * 365 * 25 then
		return false
	end
	load()
	local a = app(appid)
	local now = os.time()
	local total = totals(a, now)
	local want = math.floor(minutes) * 60
	if want >= total then
		a.zero = a.zero + (want - total)
	else
		a.sessions = {}
		a.zero = want
		a.zi = 0
	end
	a.hand = true -- typed by the user: Steam's own count does not overrule it
	return save()
end

--- Raises the total to what a store counted, once per store figure: a total the user lowered by hand stays until the store counted more.
function M.raise(appid, minutes)
	minutes = math.floor(tonumber(minutes) or 0)
	if not valid_id(appid) or minutes <= 0 then
		return false
	end
	load()
	local a = app(appid)
	if (tonumber(a.store) or 0) >= minutes then
		return false
	end
	a.store = minutes
	if totals(a, os.time()) >= minutes * 60 then
		save()
		return false
	end
	local hand = a.hand
	local done = M.set(appid, minutes)
	a.hand = hand
	return done and save()
end

-- ---- import from the "Non-Steam Playtimes" plugin ------------------------------------------------------------------------------

--- { name = number of sessions } of that plugin's sessions.json, or nil when it is not there.
function M.other_names()
	local raw = read_all(OTHER)
	if not raw or #raw > 8 * 1024 * 1024 then
		return nil
	end
	local ok, d = pcall(json.decode, raw)
	if not ok or type(d) ~= "table" then
		return nil
	end
	local out = {}
	for name, list in pairs(d) do
		out[name] = type(list) == "table" and #list or 0
	end
	return out
end

--- Adds the sessions the other plugin recorded for `name` (or a list of names: a renamed game stands there under each) to `appid`; running it twice adds nothing new. Returns the minutes now.
function M.import(appid, name)
	if not valid_id(appid) or (type(name) ~= "string" and type(name) ~= "table") then
		return nil
	end
	local raw = read_all(OTHER)
	local ok, d = pcall(json.decode, raw or "")
	local list = {}
	for _, n in ipairs(type(name) == "table" and name or { name }) do
		for _, s in ipairs(ok and type(d) == "table" and type(d[n]) == "table" and d[n] or {}) do
			list[#list + 1] = s
		end
	end
	if #list == 0 then
		return nil
	end
	load()
	local a = app(appid)
	local now = os.time()
	-- what an earlier import added is replaced, never added to
	local mine = {}
	for _, s in ipairs(a.sessions) do
		if not s.imp then
			mine[#mine + 1] = s
		end
	end
	local zi = 0
	local newest = 0
	for _, s in ipairs(list) do
		local st, e = tonumber(s.started_at) or 0, tonumber(s.ended_at) or 0
		if st > 0 and e > newest then
			newest = e
		end
		if st == 0 then
			zi = zi + math.max(0, e) -- the plugin's collapsed old sessions: ended_at holds the summed seconds
		elseif e > st then
			local overlaps = false
			for _, m in ipairs(mine) do
				if (tonumber(m.s) or 0) < e and (tonumber(m.e) or 0) > st then
					overlaps = true -- both plugins saw this session: ours counts
				end
			end
			if not overlaps then
				if e < now - TWO_WEEKS then
					zi = zi + (e - st)
				else
					mine[#mine + 1] = { s = st, e = e, imp = true }
				end
			end
		end
	end
	a.sessions = mine
	a.zero = a.zero - a.zi + zi
	a.zi = zi
	a.last = math.max(a.last, newest)
	collapse(a, os.time())
	save()
	local total = totals(a, os.time())
	return math.floor(total / 60 + 0.5)
end

return M
