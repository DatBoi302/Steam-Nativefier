--[[
	GOG Galaxy's own database (%ProgramData%\GOG.com\Galaxy\storage\galaxy-2.0.db, SQLite in WAL mode), read-only through Windows' own
	SQLite (winsqlite3.dll, part of Windows 10+) and Millennium's ffi. Nothing is written, nothing leaves the PC.

	  library()          the GOG games in Galaxy's library, with title, cover and Steam appids: the owned list without a sign-in
  installed(id)      the folder Galaxy installed a GOG game to (InstalledBaseProducts), or nil
	  achievements(id)   { [apikey] = unlock time (UTC seconds) | false } from UserAchievements / Achievements, or nil

	GOG achievement api keys are the Steam api names for most games (Shadow Warrior 2: 64 of 64), so the unlocks go on Steam's list.
	Galaxy only learns new unlocks while the game runs through Galaxy (its SDK talks to the client): the importer starts such games
	through Galaxy (gpe_store.exe gog ...).
]]

local logger = require("logger")

local M = {}

local SQLITE_OK, SQLITE_ROW = 0, 100
local OPEN_READONLY, OPEN_URI = 0x00000001, 0x00000040

local state
local function lib()
	if state ~= nil then
		return state or nil
	end
	state = false
	local ok, ffi = pcall(require, "ffi")
	if not ok or not ffi then
		return nil
	end
	pcall(
		ffi.cdef,
		[[
		typedef struct gpe_sqlite3 gpe_sqlite3;
		typedef struct gpe_sqlite3_stmt gpe_sqlite3_stmt;
		int sqlite3_open_v2(const char* filename, gpe_sqlite3** db, int flags, const char* vfs);
		int sqlite3_close_v2(gpe_sqlite3* db);
		int sqlite3_busy_timeout(gpe_sqlite3* db, int ms);
		int sqlite3_prepare_v2(gpe_sqlite3* db, const char* sql, int n, gpe_sqlite3_stmt** stmt, const char** tail);
		int sqlite3_bind_text(gpe_sqlite3_stmt* stmt, int i, const char* text, int n, intptr_t destructor);
		int sqlite3_step(gpe_sqlite3_stmt* stmt);
		const unsigned char* sqlite3_column_text(gpe_sqlite3_stmt* stmt, int col);
		long long sqlite3_column_int64(gpe_sqlite3_stmt* stmt, int col);
		int sqlite3_column_type(gpe_sqlite3_stmt* stmt, int col);
		int sqlite3_finalize(gpe_sqlite3_stmt* stmt);
	]]
	)
	local okl, sq = pcall(ffi.load, "winsqlite3")
	if not okl then
		logger:warn("galaxy: winsqlite3.dll not available: " .. tostring(sq))
		return nil
	end
	state = { ffi = ffi, sq = sq }
	return state
end

local function db_path()
	local pd = os.getenv("ProgramData") or "C:\\ProgramData"
	return pd .. "\\GOG.com\\Galaxy\\storage\\galaxy-2.0.db"
end

local function exists(p)
	local f = io.open(p, "rb")
	if f then
		f:close()
		return true
	end
	return false
end

--- GOG Galaxy's database file (shown to the user as where GOG unlocks come from).
M.db_file = db_path

local test_db -- Run diagnostics: a made-up database in memory instead of Galaxy's
local loose_ids = false

--- A key of Galaxy's -> the GOG id, or nil. People connect Epic, Xbox, Steam and more to Galaxy: their games stand in the same tables.
local function gog_id(key)
	if loose_ids then
		return tostring(key or ""):match("_(%d+)$")
	end
	return tostring(key or ""):match("^gog_(%d+)$")
end

--- True when GOG Galaxy's database exists on this PC.
function M.present()
	return test_db ~= nil or exists(db_path())
end

--- Runs one query with text parameters; `row(get)` is called per row, `get(col)` -> string|nil. Returns true or nil, error.
local function query(sql, params, row)
	local L = lib()
	if not L then
		return nil, "no sqlite"
	end
	local path = db_path()
	if not test_db and not exists(path) then
		return nil, "no galaxy"
	end
	local ffi, sq = L.ffi, L.sq
	local db = test_db
	if not db then
		local pdb = ffi.new("gpe_sqlite3*[1]")
		local uri = "file:" .. path:gsub("\\", "/") .. "?mode=ro"
		if sq.sqlite3_open_v2(uri, pdb, OPEN_READONLY + OPEN_URI, nil) ~= SQLITE_OK then
			if pdb[0] ~= nil then
				sq.sqlite3_close_v2(pdb[0])
			end
			return nil, "cannot open"
		end
		db = pdb[0]
	end
	sq.sqlite3_busy_timeout(db, 1500)
	local pst = ffi.new("gpe_sqlite3_stmt*[1]")
	local okq, err = pcall(function()
		if sq.sqlite3_prepare_v2(db, sql, -1, pst, nil) ~= SQLITE_OK then
			error("prepare failed")
		end
		local st = pst[0]
		for i, v in ipairs(params or {}) do
			sq.sqlite3_bind_text(st, i, v, #v, -1) -- SQLITE_TRANSIENT: sqlite copies the text
		end
		local function get(col)
			local t = sq.sqlite3_column_text(st, col)
			return t ~= nil and ffi.string(t) or nil
		end
		local guard = 0
		while sq.sqlite3_step(st) == SQLITE_ROW and guard < 100000 do
			guard = guard + 1
			row(get)
		end
	end)
	if pst[0] ~= nil then
		sq.sqlite3_finalize(pst[0])
	end
	if db ~= test_db then
		sq.sqlite3_close_v2(db)
	end
	if not okq then
		return nil, tostring(err)
	end
	return true
end

--- "YYYY-MM-DD HH:MM:SS" (UTC, as Galaxy writes it) -> seconds since 1970 (UTC), or nil.
local function utc_seconds(s)
	local y, mo, d, h, mi, se = tostring(s or ""):match("^(%d+)%-(%d+)%-(%d+)[ T](%d+):(%d+):(%d+)")
	if not y then
		return nil
	end
	y, mo, d = tonumber(y), tonumber(mo), tonumber(d)
	-- days from the civil date (Howard Hinnant's algorithm)
	if mo <= 2 then
		y = y - 1
	end
	local era = math.floor(y / 400)
	local yoe = y - era * 400
	local mp = (mo + 9) % 12
	local doy = math.floor((153 * mp + 2) / 5) + d - 1
	local doe = yoe * 365 + math.floor(yoe / 4) - math.floor(yoe / 100) + doy
	local days = era * 146097 + doe - 719468
	return days * 86400 + tonumber(h) * 3600 + tonumber(mi) * 60 + tonumber(se)
end
M._utc_seconds = utc_seconds

--- The folder Galaxy installed GOG game `id` to, or nil (not installed through Galaxy, or no Galaxy).
function M.installed(id)
	id = tostring(id or "")
	if not id:match("^%d+$") then
		return nil
	end
	local found
	local ok = query("SELECT installationPath FROM InstalledBaseProducts WHERE productId = ?", { id }, function(get)
		found = found or get(0)
	end)
	return ok and found or nil
end

--- { [id] = minutes played } of every GOG game Galaxy timed (the most of any Galaxy user on this PC), {} without Galaxy.
function M.playtimes()
	local out = {}
	query("SELECT releaseKey, MAX(minutesInGame) FROM GameTimes WHERE releaseKey LIKE 'gog_%' GROUP BY releaseKey", {}, function(get)
		local id, m = gog_id(get(0)), tonumber(get(1))
		if id and m and m > 0 then
			out[id] = m
		end
	end)
	return out
end

--- { [id] = folder } of every game installed through Galaxy (one database read), {} without Galaxy.
function M.installed_all()
	local out = {}
	query("SELECT productId, installationPath FROM InstalledBaseProducts", {}, function(get)
		local id, path = get(0), get(1)
		if id and path then
			out[id] = path
		end
	end)
	return out
end

--- Galaxy's library, no sign-in needed: { games = { { id, title, cover?, steam? } }, info = { [id] = { title?, cover?, steam? } },
--- dlc = { [id] = true } }, or nil without Galaxy. `games` are the base games Galaxy shows; `info` covers every GOG release it knows.
function M.library()
	if not M.present() then
		return nil
	end
	local json = require("json")
	local info, dlc, games = {}, {}, {}
	local ok = query(
		"SELECT p.releaseKey, t.type, p.value FROM GamePieces p JOIN GamePieceTypes t ON t.id = p.gamePieceTypeId "
			.. "WHERE p.releaseKey LIKE 'gog_%' AND t.type IN ('title', 'originalTitle', 'originalImages', 'allGameReleases')",
		{},
		function(get)
			local id = gog_id(get(0))
			local okj, v = pcall(json.decode, get(2) or "")
			if not id or not okj or type(v) ~= "table" then
				return
			end
			local i = info[id] or {}
			info[id] = i
			local kind = get(1)
			if (kind == "title" or (kind == "originalTitle" and not i.title)) and type(v.title) == "string" then
				i.title = v.title
			elseif kind == "originalImages" and type(v.verticalCover) == "string" and v.verticalCover:match("^https://") then
				i.cover = v.verticalCover
			elseif kind == "allGameReleases" then
				for _, r in ipairs(type(v.releases) == "table" and v.releases or {}) do
					local appid = tostring(r):match("^steam_(%d+)$")
					if appid then
						i.steam = i.steam or {}
						i.steam[#i.steam + 1] = tonumber(appid)
					end
				end
			end
		end
	)
	if not ok then
		return nil
	end
	query("SELECT releaseKey FROM ReleaseProperties WHERE isDlc = 1", {}, function(get)
		local id = gog_id(get(0))
		if id then
			dlc[id] = true
		end
	end)
	query(
		"SELECT DISTINCT l.releaseKey FROM LibraryReleases l JOIN ReleaseProperties r ON r.releaseKey = l.releaseKey "
			.. "WHERE l.releaseKey LIKE 'gog_%' AND r.isDlc = 0 AND r.isVisibleInLibrary = 1",
		{},
		function(get)
			local id = gog_id(get(0))
			local i = id and info[id]
			if i and i.title then
				games[#games + 1] = { id = id, title = i.title, cover = i.cover, steam = i.steam }
			end
		end
	)
	return { games = games, info = info, dlc = dlc }
end

--- { [apikey] = unlock time | false } for GOG game `id` (every Galaxy user on this PC merged), or nil when Galaxy knows no achievements.
function M.achievements(id)
	id = tostring(id or "")
	if not id:match("^%d+$") then
		return nil
	end
	local key = "gog_" .. id
	local state_by, any = {}, false
	local ok = query("SELECT apikey, isUnlocked, unlockTime FROM UserAchievements WHERE gameReleaseKey = ?", { key }, function(get)
		local api = get(0)
		if api and api ~= "" then
			any = true
			if get(1) == "1" then
				state_by[api] = utc_seconds(get(2)) or true
			elseif state_by[api] == nil then
				state_by[api] = false
			end
		end
	end)
	if not ok then
		return nil
	end
	if not any then
		-- the definitions alone (no user rows yet): everything locked
		query("SELECT apikey FROM Achievements WHERE gameReleaseKey = ?", { key }, function(get)
			local api = get(0)
			if api and api ~= "" then
				any = true
				state_by[api] = false
			end
		end)
	end
	return any and state_by or nil
end

--- Run diagnostics: a made-up Galaxy with other launchers connected to it. Never touches Galaxy's own file. -> what went wrong | nil, why
function M.probe(loose)
	local L = lib()
	if not L then
		return nil, "no sqlite"
	end
	local pdb = L.ffi.new("gpe_sqlite3*[1]")
	if L.sq.sqlite3_open_v2(":memory:", pdb, 0x00000006, nil) ~= SQLITE_OK then
		return nil, "no database in memory"
	end
	test_db, loose_ids = pdb[0], loose == true
	local bad = {}
	local ok, err = pcall(function()
		local function run(sql)
			local done, why = query(sql, {}, function() end)
			if not done then
				error(why)
			end
		end
		run("CREATE TABLE GamePieces (releaseKey TEXT, gamePieceTypeId INT, value TEXT)")
		run("CREATE TABLE GamePieceTypes (id INT, type TEXT)")
		run("CREATE TABLE ReleaseProperties (releaseKey TEXT, isDlc INT, isVisibleInLibrary INT)")
		run("CREATE TABLE LibraryReleases (releaseKey TEXT)")
		run("CREATE TABLE GameTimes (releaseKey TEXT, minutesInGame INT)")
		run("INSERT INTO GamePieceTypes VALUES (1, 'title')")
		-- `gogs_5`: the _ in LIKE 'gog_%' stands for any letter
		for _, k in ipairs({ "gog_1", "epic_2", "xboxone_3", "steam_4", "gogs_5", "psn_6", "gog_x7" }) do
			run("INSERT INTO GamePieces VALUES ('" .. k .. "', 1, '{\"title\":\"T\"}')")
			run("INSERT INTO ReleaseProperties VALUES ('" .. k .. "', 0, 1)")
			run("INSERT INTO LibraryReleases VALUES ('" .. k .. "')")
			run("INSERT INTO GameTimes VALUES ('" .. k .. "', 60)")
		end
		local lib_ = M.library()
		if not lib_ or #lib_.games ~= 1 or lib_.games[1].id ~= "1" then
			bad[#bad + 1] = "a game of another launcher counts as a GOG game (" .. (lib_ and #lib_.games or 0) .. " instead of 1)"
		end
		local n = 0
		for _ in pairs(M.playtimes()) do
			n = n + 1
		end
		if n ~= 1 then
			bad[#bad + 1] = "play time of another launcher counts as GOG's"
		end
	end)
	L.sq.sqlite3_close_v2(test_db)
	test_db, loose_ids = nil, false
	if not ok then
		return nil, tostring(err)
	end
	return bad
end

return M
