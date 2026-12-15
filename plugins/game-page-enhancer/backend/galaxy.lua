--[[
	GOG Galaxy's own database (%ProgramData%\GOG.com\Galaxy\storage\galaxy-2.0.db, SQLite in WAL mode), read-only through Windows' own
	SQLite (winsqlite3.dll, part of Windows 10+) and Millennium's ffi. Nothing is written, nothing leaves the PC.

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

--- True when GOG Galaxy's database exists on this PC.
function M.present()
	return exists(db_path())
end

--- Runs one query with text parameters; `row(get)` is called per row, `get(col)` -> string|nil. Returns true or nil, error.
local function query(sql, params, row)
	local L = lib()
	if not L then
		return nil, "no sqlite"
	end
	local path = db_path()
	if not exists(path) then
		return nil, "no galaxy"
	end
	local ffi, sq = L.ffi, L.sq
	local pdb = ffi.new("gpe_sqlite3*[1]")
	local uri = "file:" .. path:gsub("\\", "/") .. "?mode=ro"
	if sq.sqlite3_open_v2(uri, pdb, OPEN_READONLY + OPEN_URI, nil) ~= SQLITE_OK then
		if pdb[0] ~= nil then
			sq.sqlite3_close_v2(pdb[0])
		end
		return nil, "cannot open"
	end
	local db = pdb[0]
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
	sq.sqlite3_close_v2(db)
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

return M
