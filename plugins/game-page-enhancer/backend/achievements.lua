--[[
	Achievements for non-Steam games, read from what's already on disk -- never
	written to, never sent anywhere (the only network call is the public,
	key-less Steam schema lookup below, which sends just the AppID).

	PROGRESS (which achievements are unlocked, and when) comes from the files
	achievement emulators write per Steam AppID. Every known layout is a list of
	candidate files; the one with the most unlocks wins:
	  Goldberg / GSE (gbe_fork)   %APPDATA%/{Goldberg SteamEmu Saves,GSE Saves}/<id>/achievements.json
	                              { "ACH": { "earned": true, "earned_time": 1687334678 } }
	  CODEX / RUNE / RLD!         <Public Documents>/Steam/{CODEX,RUNE}/<id>/achievements.ini, %APPDATA%/Steam/{CODEX,RUNE}/<id>,
	                              %PROGRAMDATA%/Steam/RLD!/<id>   ([ACH] Achieved=1 UnlockTime=...)
	  OnlineFix                   <Public Documents>/OnlineFix/<id>/Stats/Achievements.ini   ([ACH] achieved=true timestamp=...)
	  EMPRESS                     <Public Documents>/EMPRESS/<id>/remote/<id>/achievements.json (also under %APPDATA%)
	  SKIDROW                     <Public Documents|%APPDATA%>/SKIDROW/<id>/SteamEmu/UserStats/achiev.ini
	  3DM-style                   %PROGRAMDATA%/Steam/Player/<id>/stats/achievements.ini   ([Steam] ACH001 = NAME ...)
	  + every folder Achievement Watcher watches (%APPDATA%/Achievement Watcher/cfg/userdir.db),
	    + folders the user added in the plugin's settings, + the game's own folder,
	    + a per-game location the user set (a file or a folder).
	The one save file written is by `carry_over` (a button): it COPIES the unlocks an old emulator (or the plugin's own copy) holds into the one the
	live gbe emulator reads, only when that file does not exist yet. The old file is never touched.

	SCHEMA (names, descriptions, icons, the REAL total, rarity) matters because
	CODEX/RUNE-style files only list what was unlocked: without a schema "2 of 2" is
	meaningless and there are no icons. Order of preference:
	  1. Steam's public, key-less IPlayerService/GetGameAchievements (cached on disk, 14 days)
	  2. Achievement Watcher's own schema cache (%APPDATA%/Achievement Watcher/steam_cache/schema/english/<id>.db)
	  3. none -- only the unlocked ids are shown, as "N unlocked" (no total, no bar).
	Icons are `<hash>.jpg` files on Steam's community CDN.
]]

local json       = require("json")
local emulators  = require("emulators")
local galaxy     = require("galaxy")
local epicach    = require("epicach")
local gogach     = require("gogach")
local logger     = require("logger")
local millennium = require("millennium")

local ok_http, http = pcall(require, "http")
local ok_fs, fs = pcall(require, "fs")

local M = {}

local SCHEMA_TTL = 14 * 24 * 60 * 60
local EMPTY_TTL = 24 * 60 * 60
local PLUGIN_DIR = require("paths").DATA
-- Steam's embedded browser cannot load the old `steamcommunity/public/images/apps/...` paths (verified: every
-- host fails there, incl. the steamcdn-a.akamaihd.net URLs Achievement Watcher caches); `community_assets` works.
local ICON_BASE = "https://shared.cloudflare.steamstatic.com/community_assets/images/apps/"

--- Rebuilds a working icon URL from either a bare `<hash>.jpg` or any old-style full URL.
local function icon_url(id, icon)
	if type(icon) ~= "string" or icon == "" then
		return nil
	end
	local file = icon:match("([^/]+)$")
	return file and (ICON_BASE .. id .. "/" .. file) or nil
end

local function read_file(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local text = f:read("*a")
	f:close()
	if text and text:sub(1, 3) == "\239\187\191" then
		text = text:sub(4) -- strip a UTF-8 BOM
	end
	return text
end

local function env(name)
	local v = os.getenv(name)
	return v and v:gsub("\\", "/"):gsub("/+$", "") or nil
end

local function norm(path)
	return (path:gsub("\\", "/"):gsub("//+", "/"))
end

-- --------------------------------------------------------------------------
-- progress parsers. Each returns { state = { [id] = false | unix_time(0 = unknown) }, count = n } or nil
-- --------------------------------------------------------------------------

local function truthy(v)
	if v == nil then
		return false
	end
	v = tostring(v):lower()
	return v == "1" or v == "true" or v == "yes"
end

local function parse_json_progress(text)
	local ok, data = pcall(json.decode, text)
	if not ok or type(data) ~= "table" then
		return nil
	end
	local state, count, progress = {}, 0, {}
	for id, v in pairs(data) do
		if type(v) == "table" then
			local cur, max = tonumber(v.progress or v.CurProgress), tonumber(v.max_progress or v.MaxProgress)
			if max and max > 0 then
				progress[id] = { cur = cur or 0, max = max }
			end
			local earned = v.earned
			if earned == nil then
				earned = v.Achieved
			end
			if earned == nil then
				earned = v.achieved
			end
			local t = v.earned_time or v.UnlockTime or v.unlock_time or v.unlocktime or v.timestamp or v.Time
			state[id] = truthy(earned) and (tonumber(t) or 0) or false
			count = count + 1
		end
	end
	if count == 0 then
		return nil
	end
	return { state = state, count = count, progress = progress }
end

local function parse_ini_progress(text)
	if not text:find("%[") then
		return nil
	end
	local state, count, current, list_mode, progress = {}, 0, nil, false, {}
	for line in text:gmatch("[^\r\n]+") do
		local section = line:match("^%s*%[(.-)%]")
		if section then
			local low = section:lower()
			list_mode = (low == "steam")
			current = (low ~= "steamachievements" and low ~= "steam" and low ~= "settings") and section or nil
			if current then
				state[current] = false
				count = count + 1
			end
		else
			local k, v = line:match("^%s*([%w_]+)%s*=%s*(.-)%s*$")
			if k then
				local kl = k:lower()
				if current then
					if kl == "achieved" or kl == "haveachieved" then
						if truthy(v) then
							state[current] = state[current] or 0
						end
					elseif kl == "curprogress" or kl == "maxprogress" then
						progress[current] = progress[current] or { cur = 0, max = 0 }
						progress[current][kl == "curprogress" and "cur" or "max"] = tonumber(v) or 0
					elseif kl == "unlocktime" or kl == "timestamp" or kl == "time" or kl == "haveachievedtime" then
						if state[current] ~= false then
							state[current] = tonumber(v) or state[current]
						end
					end
				elseif list_mode and kl:match("^ach%d+$") and v ~= "" then
					-- 3DM-style: "ACH001 = NAME" lists the UNLOCKED achievements
					state[v] = 0
					count = count + 1
				end
			end
		end
	end
	if count == 0 then
		return nil
	end
	for id, p in pairs(progress) do
		if not (p.max and p.max > 0) then
			progress[id] = nil
		end
	end
	return { state = state, count = count, progress = progress }
end

local function parse_file(path)
	local epic_ns, gog_own = path:match("^epic:([%w_%-]+)$"), path:match("^gog:(%d+)$")
	if epic_ns or gog_own then
		-- an Epic or GOG game: what the signed-in account has unlocked, as read last (epicach.lua, gogach.lua)
		local r = epic_ns and epicach.progress(epic_ns) or gog_own and gogach.progress(gog_own)
		if not r then
			return nil
		end
		local st, count = {}, 0
		for k, v in pairs(r.state) do
			st[k], count = v, count + 1
		end
		return { state = st, count = count, progress = {} }
	end
	local gog_id = path:match("^galaxy:(%d+)$")
	if gog_id then
		-- GOG Galaxy's database: the unlocks of a GOG game (its api keys are the Steam api names)
		local ok_g, st = pcall(galaxy.achievements, gog_id)
		if not ok_g or type(st) ~= "table" then
			return nil
		end
		local count = 0
		for k, v in pairs(st) do
			count = count + 1
			if v == true then
				st[k] = 0
			end
		end
		return count > 0 and { state = st, count = count, progress = {} } or nil
	end
	local text = read_file(path)
	if not text or text == "" then
		return nil
	end
	local first = text:match("^%s*(.)")
	if first == "{" then
		return parse_json_progress(text)
	end
	if text:match("^%s*%[%s*[{%]\"]") then
		return nil -- a JSON array is a schema list (steam_settings/achievements.json written by "Add achievements"), never an INI save
	end
	return parse_ini_progress(text)
end

-- --------------------------------------------------------------------------
-- where to look
-- --------------------------------------------------------------------------

local FILE_NAMES = { "achievements.json", "achievements.ini", "Achievements.ini", "achiev.ini" }

--- Sub-folders tried under any "root" the user (or Achievement Watcher) points at.
local function suffixes(id)
	return {
		"",
		id .. "/",
		"Stats/",
		id .. "/Stats/",
		"stats/",
		id .. "/stats/",
		"remote/" .. id .. "/",
		id .. "/remote/" .. id .. "/",
		"SteamEmu/UserStats/",
		id .. "/SteamEmu/UserStats/",
		"steam_settings/",
		"saves/",
		"saves/" .. id .. "/",
	}
end

--- `ids`: the AppID(s) a folder may be keyed by -- the matched Steam AppID, and (opts.launch_id) the shortcut's own id, see `candidates`.
local function add_root(cands, root, ids, source, keyed_only)
	root = norm(root):gsub("/+$", "")
	cands.roots_seen = cands.roots_seen or {}
	local lower = root:lower()
	if cands.roots_seen[lower] then
		return -- Achievement Watcher's list, the user's folders and the game dirs often overlap
	end
	cands.roots_seen[lower] = true
	cands.paths_seen = cands.paths_seen or {}
	for _, id in ipairs(type(ids) == "table" and ids or { ids }) do
		for _, suffix in ipairs(suffixes(id)) do
			local use = not keyed_only or suffix:find(id, 1, true) ~= nil
			for _, name in ipairs(FILE_NAMES) do
				local path = root .. "/" .. suffix .. name
				if use and not cands.paths_seen[path] then
					cands.paths_seen[path] = true
					table.insert(cands, { path = path, source = source })
				end
			end
		end
	end
end

local aw_roots_cache

--- The GOG ids of the base game(s) in a game folder (its goggame-<id>.info files whose gameId is the rootGameId), when Galaxy is here.
local function gog_ids(dir)
	local out = {}
	if not ok_fs or not galaxy.present() then
		return out
	end
	local ok, entries = pcall(fs.list, dir)
	if not ok or type(entries) ~= "table" then
		return out
	end
	for _, e in ipairs(entries) do
		local p = type(e) == "table" and tostring(e.path or "") or tostring(e)
		local gid = p:lower():match("goggame%-(%d+)%.info$")
		if gid then
			local okj, info = pcall(json.decode, read_file(p) or "")
			local root = okj and type(info) == "table" and tostring(info.rootGameId or gid) or gid
			if root == gid then
				out[#out + 1] = gid
			end
		end
	end
	return out
end

--- Folders Achievement Watcher is configured to watch.
local function aw_roots()
	if aw_roots_cache then
		return aw_roots_cache
	end
	aw_roots_cache = {}
	local a = env("APPDATA")
	if a then
		local text = read_file(a .. "/Achievement Watcher/cfg/userdir.db")
		if text then
			local ok, data = pcall(json.decode, text)
			if ok and type(data) == "table" then
				for _, e in ipairs(data) do
					if type(e) == "table" and type(e.path) == "string" then
						table.insert(aw_roots_cache, e.path)
					end
				end
			end
		end
	end
	return aw_roots_cache
end

--- Where a save is looked for. Two AppIDs matter: `id` (the Steam AppID the shortcut was matched to, which is also what the game's
--- steam_appid.txt says) and `opts.launch_id` (the shortcut's own id). Steam starts a non-Steam game with SteamAppId / SteamGameId set
--- to the shortcut's id, and gbe_fork reads those variables BEFORE steam_appid.txt, so a game started from Steam saves under the
--- shortcut id (measured: Quantum Void, Probably Stolen, Neuron Activation, all steam_appid.txt different from the folder name).
--- A copy that came from a store (`opts.copy`) has unlocks of its own: the folders every other copy of the game shares, keyed by its Steam
--- AppID, say nothing about it (a second copy of the game writes there), so only those keyed by the shortcut's own id count.
--- @param opts table { custom?: string, folders?: string[], game_dirs?: string[], launch_id?: string, copy?: string }
local function candidates(id, opts)
	local c = {}
	local a, pub, pd = env("APPDATA"), "C:/Users/Public/Documents", env("PROGRAMDATA") or "C:/ProgramData"
	local ids = { id }
	if opts.launch_id and opts.launch_id ~= "" and opts.launch_id ~= id then
		table.insert(ids, opts.launch_id)
	end
	-- no launch_id = started through our launcher: the game itself sees (and saves under) the real AppID
	local shared = opts.copy and opts.launch_id and opts.launch_id ~= "" and { opts.launch_id } or ids

	if opts.custom and opts.custom ~= "" then
		local p = norm(opts.custom)
		table.insert(c, { path = p, source = "Custom location" })
		add_root(c, p, ids, "Custom location")
	end

	for _, id in ipairs(shared) do
		if a then
			table.insert(c, { path = a .. "/Goldberg SteamEmu Saves/" .. id .. "/achievements.json", source = "emulator" })
			table.insert(c, { path = a .. "/GSE Saves/" .. id .. "/achievements.json", source = "emulator" })
			table.insert(c, { path = a .. "/Steam/CODEX/" .. id .. "/achievements.ini", source = "emulator" })
			table.insert(c, { path = a .. "/Steam/RUNE/" .. id .. "/achievements.ini", source = "emulator" })
			table.insert(c, { path = a .. "/EMPRESS/" .. id .. "/remote/" .. id .. "/achievements.json", source = "emulator" })
			table.insert(c, { path = a .. "/SKIDROW/" .. id .. "/SteamEmu/UserStats/achiev.ini", source = "emulator" })
		end
		table.insert(c, { path = pub .. "/Steam/CODEX/" .. id .. "/achievements.ini", source = "emulator" })
		table.insert(c, { path = pub .. "/Steam/RUNE/" .. id .. "/achievements.ini", source = "emulator" })
		table.insert(c, { path = pub .. "/OnlineFix/" .. id .. "/Stats/Achievements.ini", source = "emulator" })
		table.insert(c, { path = pub .. "/EMPRESS/" .. id .. "/remote/" .. id .. "/achievements.json", source = "emulator" })
		table.insert(c, { path = pub .. "/SKIDROW/" .. id .. "/SteamEmu/UserStats/achiev.ini", source = "emulator" })
		table.insert(c, { path = pd .. "/Steam/RLD!/" .. id .. "/achievements.ini", source = "emulator" })
		table.insert(c, { path = pd .. "/Steam/Player/" .. id .. "/stats/achievements.ini", source = "emulator" })
	end

	if opts.epic then
		table.insert(c, { path = "epic:" .. opts.epic, source = "Epic Games" })
	end
	if opts.gog then
		table.insert(c, { path = "gog:" .. opts.gog, source = "GOG" }) -- the account's own answer; needs no Galaxy
		table.insert(c, { path = "galaxy:" .. opts.gog, source = "GOG Galaxy" }) -- also while it is not installed: Galaxy still knows
	end
	for _, root in ipairs(opts.folders or {}) do
		add_root(c, root, shared, "Added folder", opts.copy ~= nil)
	end
	for _, root in ipairs(aw_roots()) do
		local r, inside = norm(root):lower() .. "/", false
		for _, dir in ipairs(opts.game_dirs or {}) do
			local d = (norm(dir):gsub("/+$", "")):lower() .. "/"
			inside = inside or r:sub(1, #d) == d
		end
		add_root(c, root, inside and ids or shared, "Achievement Watcher folder", not inside)
	end
	for _, dir in ipairs(opts.game_dirs or {}) do
		-- a GOG game: GOG Galaxy keeps its unlocks (only while it is started through Galaxy, see galaxy.lua)
		for _, gid in ipairs(gog_ids(dir)) do
			table.insert(c, { path = "galaxy:" .. gid, source = "GOG Galaxy" })
		end
		add_root(c, dir, ids, "Game folder")
		-- a gbe_fork install whose save folder was renamed (Settings -> Emulators -> Save Folder Name)
		local ok, roots = pcall(emulators.saves_roots, dir, a)
		if ok then
			for _, root in ipairs(roots) do
				add_root(c, root, ids, "Emulator save folder")
			end
		end
	end
	return c
end

--- The save with the most unlocks among everything found (so a stale empty file never hides a real one).
local remembered = {} -- own_key -> path of the save found last time (re-reading ONE file beats probing ~700 candidate paths)

--- What is remembered and kept is per copy of a game: "1562430", or "1562430_epic" for the one from Epic.
local function own_key(id, copy)
	return copy and copy ~= "" and (id .. "_" .. copy) or id
end

--- Forget remembered locations (after the user changed a save location or the extra folders).
function M.forget()
	remembered = {}
end

local function count_earned(p)
	local earned = 0
	for _, v in pairs(p.state) do
		if v ~= false then
			earned = earned + 1
		end
	end
	return earned
end

local function by_unlocks(x, y)
	if x.earned ~= y.earned then
		return x.earned > y.earned
	end
	return (x.ord or 0) < (y.ord or 0)
end

--- Everything every save says, as one: an achievement is unlocked when ANY of the files says so (the earliest time wins), so a game
--- started once from Steam (saves under the shortcut id) and once on its own (the Steam AppID) shows all its unlocks.
--- @param found table[] parsed saves with `earned`, `source`, `path`; the one with the most unlocks first
local function merge_progress(found)
	if #found == 1 then
		return found[1]
	end
	local state, progress, paths = {}, {}, {}
	for _, p in ipairs(found) do
		paths[#paths + 1] = { path = p.path, source = p.source }
		for key, v in pairs(p.state) do
			local cur = state[key]
			if v ~= false then
				if cur == nil or cur == false then
					state[key] = v
				elseif type(v) == "number" and v > 0 and (cur == 0 or v < cur) then
					state[key] = v
				end
			elseif cur == nil then
				state[key] = false
			end
		end
		for key, pr in pairs(p.progress or {}) do
			local have = progress[key]
			if not have or (pr.cur or 0) > (have.cur or 0) then
				progress[key] = pr
			end
		end
	end
	local out = { state = state, progress = progress, source = found[1].source, path = found[1].path, paths = paths }
	out.count = 0
	for _ in pairs(state) do
		out.count = out.count + 1
	end
	out.earned = count_earned(out)
	return out
end

-- ---- the plugin's own copy of the unlocks ----------------------------------------------------------------------------------------
local DATA_DIR = PLUGIN_DIR .. "/achievement_data"

local function ensure_data_dir()
	if ok_fs and fs then
		pcall(function()
			if not fs.exists(DATA_DIR) then
				fs.create_directories(DATA_DIR)
			end
		end)
	end
end

local function progress_path(id)
	return DATA_DIR .. "/progress_" .. id .. ".json"
end

--- Writes beside the target first, so Steam closing mid-write never leaves half a file where the only copy was. `keep`: the file
--- being replaced stays as `<path>.bak`, so there is always one whole generation behind the newest (a power cut can leave the
--- newest one empty).
local function write_file(path, text, keep)
	local tmp = path .. ".tmp"
	local f = io.open(tmp, "wb")
	if not f then
		return false
	end
	local written = f:write(text)
	if not (f:close() and written) then
		os.remove(tmp)
		return false
	end
	local there = io.open(path, "rb")
	if there then
		there:close()
		if keep then
			os.remove(path .. ".bak")
			os.rename(path, path .. ".bak") -- if this fails the rename below fails too, and the old file stays
		else
			os.remove(path)
		end
	end
	return os.rename(tmp, path) and true or false
end

local function read_copy(path)
	local text = read_file(path)
	if not text then
		return nil
	end
	local ok, data = pcall(json.decode, text)
	return ok and type(data) == "table" and type(data.state) == "table" and data or nil
end

local function load_saved_progress(id)
	local path = progress_path(id)
	local main = read_copy(path)
	local data = main or read_copy(path .. ".tmp") or read_copy(path .. ".bak")
	if not data then
		return nil
	end
	local p = { state = data.state, progress = data.progress or {}, source = "saved copy", path = path, whole = main ~= nil }
	p.earned = count_earned(p)
	return p
end

local function signature(p)
	local parts = {}
	for k, v in pairs(p.state) do
		if v ~= false then
			parts[#parts + 1] = tostring(k):lower() .. "=" .. tostring(type(v) == "number" and v or 1)
		end
	end
	for k, pr in pairs(p.progress or {}) do
		parts[#parts + 1] = tostring(k):lower() .. "~" .. tostring(pr.cur or 0)
	end
	table.sort(parts)
	return table.concat(parts, ";")
end

--- Adds what a save says to the plugin's copy and returns the two as one. An unlock once seen is never dropped (as on Steam): a
--- reinstalled game starts with an empty save, and that must not replace everything earned before. Written only when something is new.
--- Ids are matched without regard to case (as Steam does); the live save's spelling wins, the earliest unlock time wins.
local function save_progress(id, p)
	local old = load_saved_progress(id)
	local state, progress, spelled = {}, {}, {}
	local function key_of(k)
		local l = tostring(k):lower()
		spelled[l] = spelled[l] or k
		return spelled[l]
	end
	local function add(from)
		for k, v in pairs(from.state) do
			local key = key_of(k)
			local cur = state[key]
			if v == false then
				if cur == nil then
					state[key] = false
				end
			elseif not cur or (type(v) == "number" and v > 0 and (type(cur) ~= "number" or cur == 0 or v < cur)) then
				state[key] = v
			end
		end
		for k, pr in pairs(from.progress or {}) do
			local key = key_of(k)
			if not progress[key] or (pr.cur or 0) > (progress[key].cur or 0) then
				progress[key] = pr
			end
		end
	end
	add(p)
	if old then
		add(old)
	end
	local out = { state = state, progress = progress, source = p.source, path = p.path, paths = p.paths }
	out.earned = count_earned(out)
	if not old or not old.whole or signature(old) ~= signature(out) then -- also repairs a copy read from .tmp / .bak
		ensure_data_dir()
		local path = progress_path(id)
		if read_file(path) and not read_copy(path) then
			os.remove(path .. ".bad") -- a copy that cannot be read is set aside, never simply written over
			os.rename(path, path .. ".bad")
		end
		write_file(path, json.encode({ v = 1, saved_at = os.time(), source = p.source, path = p.path, state = state, progress = progress }), true)
	else
		-- the spare is one write behind; it catches up on the next read with nothing new, so a damaged main file loses nothing
		local path = progress_path(id)
		local spare = read_copy(path .. ".bak")
		if not spare or signature(spare) ~= signature(old) then
			local text = read_file(path)
			if text then
				write_file(path .. ".bak", text, false)
			end
		end
	end
	return out
end

--- A store copy kept its unlocks together with every other copy's until now. What was read from one of ITS places (its game folder, GOG
--- Galaxy, its account) starts its own history; anything else belongs to another copy and stays there. The shared file is not changed.
local function split_history(id, opts)
	if not opts.copy or read_copy(progress_path(own_key(id, opts.copy))) then
		return
	end
	local old = read_copy(progress_path(id))
	if not old or type(old.path) ~= "string" then
		return
	end
	local want = norm(old.path):lower()
	for _, c in ipairs(candidates(id, opts)) do
		if norm(c.path):lower() == want then
			save_progress(own_key(id, opts.copy), { state = old.state, progress = old.progress or {}, source = old.source, path = old.path })
			return
		end
	end
end

--- True when `live` holds everything `kept` does: the same playthrough, or further along. A fresh install is not.
local function at_least(live, kept)
	local have, counts = {}, {}
	for k, v in pairs(live.state) do
		if v ~= false then
			have[tostring(k):lower()] = true
		end
	end
	for k, pr in pairs(live.progress or {}) do
		counts[tostring(k):lower()] = pr.cur or 0
	end
	for k, v in pairs(kept.state) do
		if v ~= false and not have[tostring(k):lower()] then
			return false
		end
	end
	for k, pr in pairs(kept.progress or {}) do
		local l = tostring(k):lower()
		if not have[l] and (counts[l] or 0) < (pr.cur or 0) then
			return false
		end
	end
	return true
end

local function stats_copy_dir(id)
	return DATA_DIR .. "/stats_" .. id
end

--- Copies the small files of one folder (an emulator's stats/: the counters behind "kill 50 enemies").
local function copy_files(from, to)
	if not (ok_fs and fs) then
		return
	end
	local ok, entries = pcall(fs.list, from)
	if not ok or type(entries) ~= "table" or #entries == 0 or #entries > 500 then
		return
	end
	pcall(function()
		if not fs.exists(to) then
			fs.create_directories(to)
		end
	end)
	for _, e in ipairs(entries) do
		local name = tostring(e.name)
		local f = not e.is_directory and not name:match("%.tmp$") and io.open(from .. "/" .. name, "rb")
		if f then
			-- the size first: a folder that only happens to be called stats may hold anything
			local bytes = (f:seek("end") or math.huge) <= 1048576 and f:seek("set") and f:read("*a")
			f:close()
			if bytes then
				write_file(to .. "/" .. name, bytes)
			end
		end
	end
end

--- A save kept inside the game folder goes away with the game, so its stats are copied too (the unlocks are in progress_<id>.json).
--- Only while the save is at least as far as the kept copy, so a reinstall's zeroed counters never replace the old ones.
local function backup_game_stats(id, p, game_dirs)
	local kept = load_saved_progress(id)
	if kept and not at_least(p, kept) then
		return
	end
	for _, loc in ipairs(p.paths or { { path = p.path } }) do
		local file = norm(loc.path)
		for _, dir in ipairs(game_dirs or {}) do
			local root = (norm(dir):gsub("/+$", "")):lower() .. "/"
			if file:lower():sub(1, #root) == root then
				local folder = file:match("^(.*)/[^/]*$")
				ensure_data_dir()
				copy_files(folder .. "/stats", stats_copy_dir(id))
				return
			end
		end
	end
end

local REMEMBER_FOR = 30 -- seconds a remembered location is trusted before the whole search runs again (a second save can appear later)

--- @param fast boolean|nil trust the remembered location whatever its age (the unlock watcher's poll)
local function load_progress(id, opts, fast)
	local key = own_key(id, opts.copy)
	local mem = remembered[key]
	if not mem and not fast then
		pcall(split_history, id, opts) -- before anything writes this copy's own file
	end
	if mem and not (opts.custom and opts.custom ~= "") and (fast or os.time() - (mem.at or 0) < REMEMBER_FOR) then
		local found = {}
		for i, loc in ipairs(mem.paths) do
			local p = parse_file(loc.path)
			if p then
				p.earned, p.source, p.path, p.ord = count_earned(p), loc.source, loc.path, i
				found[#found + 1] = p
			end
		end
		if #found > 0 then
			table.sort(found, by_unlocks)
			return merge_progress(found)
		end
		remembered[key] = nil
	end
	local found = {}
	local seen = {}
	for i, cand in ipairs(candidates(id, opts)) do
		if not seen[cand.path] then
			seen[cand.path] = true
			local p = parse_file(cand.path)
			if p then
				p.earned, p.source, p.path, p.ord = count_earned(p), cand.source, cand.path, i
				found[#found + 1] = p
			end
		end
	end
	if #found == 0 then
		return nil
	end
	table.sort(found, by_unlocks)
	local out = merge_progress(found)
	local paths = {}
	for _, p in ipairs(found) do
		paths[#paths + 1] = { path = p.path, source = p.source }
	end
	remembered[key] = { paths = paths, at = os.time() }
	return out
end

--- Which achievements are unlocked, nothing else -- the change probe of the unlock-notification watcher.
--- With `opts` nil it only re-reads the save found last time (one small file; cheap enough to poll every couple of
--- seconds) and returns nil when no save has been found yet, so the caller can do the one expensive search itself.
--- @return table|nil { found = true, path, source, ids = { { id, time? } } } | { found = false }
--- @param copy string|nil the store the copy came from (only read when `opts` is nil)
function M.digest(appid, opts, copy)
	local id = string.format("%d", appid)
	local key = own_key(id, opts and opts.copy or copy)
	if not opts and not remembered[key] then
		return nil
	end
	local p = load_progress(id, opts or { copy = copy }, opts == nil)
	if not p then
		return { found = false }
	end
	pcall(save_progress, key, p) -- kept at once: the game can be uninstalled before any page is opened
	local ids = {}
	for k, v in pairs(p.state) do
		if v ~= false then
			table.insert(ids, { id = k, time = (type(v) == "number" and v > 0) and v or nil })
		end
	end
	return { found = true, path = p.path, source = p.source, ids = ids }
end

--- Every save found for a game (not just the best one): `{ { path, source, earned } }`, most unlocks first.
--- Probes all candidate paths, so it is meant for the "where are the saves?" panel, not for every page view.
function M.locations(appid, opts)
	local id = string.format("%d", appid)
	local out, seen = {}, {}
	for _, cand in ipairs(candidates(id, opts or {})) do
		if not seen[cand.path] then
			seen[cand.path] = true
			local p = parse_file(cand.path)
			if p then
				local earned = 0
				for _, v in pairs(p.state) do
					if v ~= false then
						earned = earned + 1
					end
				end
				-- GOG Galaxy's unlocks are rows in its database: show that file, not the internal "galaxy:<id>" key
				table.insert(out, { path = cand.path:match("^galaxy:") and galaxy.db_file() or cand.path:match("^epic:") and "your Epic account" or cand.path:match("^gog:") and "your GOG account" or cand.path, source = cand.source, earned = earned,
					no_folder = cand.path:match("^%l%l+:") ~= nil or nil }) -- an account or a database ("epic:", "gog:", "galaxy:"; a drive has one letter)
			end
		end
	end
	table.sort(out, function(x, y)
		return x.earned > y.earned
	end)
	return out
end


-- --------------------------------------------------------------------------
-- save status: is the live emulator set up so that unlocks end up where this plugin reads them?
-- --------------------------------------------------------------------------

local function file_exists(path)
	local f = io.open(path, "rb")
	if f then
		f:close()
		return true
	end
	return false
end

--- The live emulator install of a game folder and its checklist: DLL, achievement list, save path, save file.
--- @return table { ok, found, family?, rel?, state?, target?, earned?, elsewhere?, checks? }
function M.save_status(game_dir, appid, opts)
	local ok, rows = pcall(emulators.scan, { { key = 1, dir = game_dir, appid = appid } })
	local installs = ok and rows and rows[1] and rows[1].installs or {}
	local pick
	for _, s in ipairs(installs) do
		if s.live == true then
			pick = s
			break
		end
	end
	if not pick then
		for _, s in ipairs(installs) do
			if not s.shadowed then
				pick = s
				break
			end
		end
	end
	if not pick then
		return { ok = true, found = false }
	end
	local real = tostring((pick.family == "gbe" and pick.values and pick.values.appid) or appid)
	local target = emulators.save_target(pick, real, opts and opts.launch_id)
	local out = { ok = true, found = true, family = pick.family, rel = pick.rel, target = target, checks = {} }
	local function check(state, text)
		out.checks[#out.checks + 1] = { state = state, text = text }
	end
	local kind = pick.dll and pick.dll.kind
	if pick.family == "gbe" then
		if kind == "gbe" then
			check("ok", pick.dll.variant == "goldberg" and "An older emulator DLL is in place (it saves to the older save folder)" or "The emulator's DLL is in place")
		elseif kind then
			out.blocked = kind == "steam" and "dll" or nil
			check("warn", "The DLL beside steam_settings is not the plugin's emulator, so the emulator is not active")
		end
		if pick.has_achievements then
			check("ok", "The achievement list (steam_settings/achievements.json) is there")
		else
			local oks, list = pcall(M.schema_entries, tonumber(real) or appid)
			if oks and type(list) == "table" and #list > 0 then
				out.blocked = out.blocked or "no_list"
				check("warn", "No achievement list yet (steam_settings/achievements.json): nothing can unlock")
			else
				check("info", "No achievement list in steam_settings, and Steam lists none for this game (or they could not be fetched)")
			end
		end
	else
		if kind == "steam" then
			check("warn", "The DLL beside it is Steam's original, so this emulator is probably not active")
		elseif kind then
			check("ok", (pick.label or pick.family) .. "'s DLL is in place")
		end
	end
	if not target then
		out.state = "unknown"
		return out
	end
	if ok_fs and fs then
		local oke, there = pcall(fs.exists, target.dir)
		out.dir_exists = oke and there and true or false
	end
	local gd = (norm(game_dir):gsub("/+$", "")):lower()
	local td = norm(target.dir):lower()
	out.inside_game = gd ~= "" and (td == gd or td:sub(1, #gd + 1) == gd .. "/")
	if target.bogus then
		check("warn", "The config still has the template's example save path, so unlocks would be saved INSIDE the game folder: " .. target.dir)
	elseif out.inside_game then
		check("info", "Unlocks are saved inside the game folder (" .. target.dir .. "): removing or reinstalling the game would remove them too")
	else
		check("ok", "Unlocks are saved to " .. target.dir .. ", outside the game folder")
	end
	if target.via_shortcut then
		check("info", "Started from Steam, the emulator names the save folder after this shortcut (" .. tostring(target.appid_dir) .. "), not after the AppID in steam_appid.txt (" .. tostring(target.file_appid) .. ")")
	end
	local there = file_exists(target.file)
	local p = there and parse_file(target.file) or nil
	if there and ok_fs then
		local okt, t = pcall(fs.last_write_time, target.file)
		out.saved_at = okt and tonumber(t) or nil -- the frontend compares it with the last time the game was played
	end
	-- CODEX / RUNE write an empty list ("Count=0") at the first start and rewrite it on every unlock they store: an empty file means nothing was
	-- ever recorded (the frontend says so when the game was played well after it was written)
	out.stub = there and not p and pick.family == "codex" or nil
	if p then
		local earned = 0
		for _, v in pairs(p.state) do
			if v ~= false then
				earned = earned + 1
			end
		end
		out.earned = earned
		check("ok", earned .. " unlocked in the save file")
	else
		-- progress that exists somewhere else (the emulator was set up differently when it was made)
		local okl, locs = pcall(M.locations, appid, opts or {})
		if okl and type(locs) == "table" then
			local want = norm(target.file):lower()
			for _, l in ipairs(locs) do
				if l.earned > 0 and norm(l.path):lower() ~= want then
					out.elsewhere = l
					break
				end
			end
		end
		-- the plugin's own copy, when it holds more than any save on this PC (the game was uninstalled and set up again)
		local saved = load_saved_progress(own_key(tostring(math.floor(tonumber(appid) or 0)), opts and opts.copy))
		if saved and saved.earned > 0 and (not out.elsewhere or saved.earned > out.elsewhere.earned) then
			out.elsewhere = { path = saved.path, source = "saved copy", earned = saved.earned }
		end
		check("todo", out.elsewhere and ("No save file here yet, but unlocks exist in " .. (out.elsewhere.path:match("^galaxy:") and "GOG Galaxy" or out.elsewhere.path:match("^epic:") and "your Epic account" or out.elsewhere.path:match("^gog:") and "your GOG account" or out.elsewhere.path)) or out.stub and "The save file is there but lists no unlock yet" or "No save file yet: it appears with the first unlock in game")
	end
	local warn = false
	for _, c in ipairs(out.checks) do
		warn = warn or c.state == "warn"
	end
	if warn then
		out.state = "attention"
	elseif p then
		out.state = "saving"
	elseif out.elsewhere then
		out.state = "elsewhere"
	else
		out.state = "waiting"
	end
	return out
end

--- Where the live gbe_fork install of a game saves when Steam starts it (`launch_id`, the shortcut's id) and when it sees its real AppID
--- (launcher.lua): { from = dir, to = dir } or nil when the live install is not gbe_fork.
function M.save_dirs(game_dir, appid, launch_id)
	local ok, rows = pcall(emulators.scan, { { key = 1, dir = game_dir, appid = appid } })
	local pick
	for _, s in ipairs(ok and rows and rows[1] and rows[1].installs or {}) do
		if s.live == true or (not pick and not s.shadowed) then
			pick = s
		end
	end
	if not pick or pick.family ~= "gbe" then
		return nil
	end
	local real = tostring((pick.values and pick.values.appid) or appid)
	local from = emulators.save_target(pick, real, launch_id)
	local to = emulators.save_target(pick, tostring(appid), nil) -- (the launcher's AppID wins over steam_appid.txt)
	if not from or not to or from.dir == to.dir then
		return nil
	end
	return { from = from.dir, to = to.dir }
end

--- Copies the unlocks an old emulator wrote elsewhere (a CODEX / RUNE ini, another folder) into the save file the live gbe_fork emulator reads,
--- so the game and this plugin agree. Only when that file does not exist yet and the save path is sane; the old file is not touched.
--- gbe_fork's format: { "ACH": { "earned": true, "earned_time": 123, "progress": 1, "max_progress": 5 } }.
--- @return table { ok, count?, target?, error? }
function M.carry_over(game_dir, appid, opts)
	local st = M.save_status(game_dir, appid, opts)
	if not (st.ok and st.found and st.family == "gbe" and st.target) then
		return { ok = false, error = "No supported emulator found for this game." }
	end
	if st.target.bogus then
		return { ok = false, error = "Fix the save path first (the template's example path is still in configs.user.ini)." }
	end
	if not st.elsewhere then
		return { ok = false, error = "No unlocks found in another place." }
	end
	if file_exists(st.target.file) then
		return { ok = false, error = "The emulator already has a save file; nothing was changed." }
	end
	if not ok_fs or not fs or not norm(st.target.file):match("^%a:/.+/achievements%.json$") then
		return { ok = false, error = "Cannot write there." }
	end
	local from_copy = st.elsewhere.source == "saved copy"
	local copy_id = own_key(tostring(math.floor(tonumber(appid) or 0)), opts and opts.copy)
	local p
	if from_copy then
		p = load_saved_progress(copy_id)
	else
		p = parse_file(st.elsewhere.path)
	end
	if not p then
		return { ok = false, error = "Could not read the old save file." }
	end
	local out, n, now = {}, 0, os.time()
	for id, v in pairs(p.state) do
		if v ~= false then
			local e = { earned = true, earned_time = (type(v) == "number" and v > 0) and v or now }
			local pr = p.progress and p.progress[id]
			if pr and pr.max and pr.max > 0 then
				e.progress = pr.cur or 0
				e.max_progress = pr.max
			end
			out[id] = e
			n = n + 1
		end
	end
	if n == 0 then
		return { ok = false, error = "The old save file has no unlocked achievements." }
	end
	local made, merr = pcall(function()
		if not fs.exists(st.target.dir) then
			fs.create_directories(st.target.dir)
		end
	end)
	if not made then
		return { ok = false, error = "Could not create the folder: " .. tostring(merr) }
	end
	local tmp = st.target.file .. ".gpe-tmp"
	local f = io.open(tmp, "wb")
	if not f then
		return { ok = false, error = "Could not write " .. st.target.file }
	end
	local written = f:write(json.encode(out))
	if not (f:close() and written and os.rename(tmp, st.target.file)) then
		os.remove(tmp)
		return { ok = false, error = "Could not write " .. st.target.file }
	end
	if from_copy and ok_fs and not select(2, pcall(fs.exists, st.target.dir .. "/stats")) then
		pcall(copy_files, stats_copy_dir(copy_id), st.target.dir .. "/stats")
	end
	return { ok = true, count = n, target = st.target.file, source = st.elsewhere.path }
end

-- --------------------------------------------------------------------------
-- schema
-- --------------------------------------------------------------------------

-- Everything about a game's achievements that this plugin keeps lives in <plugin>/achievement_data/: the list as Steam publishes it
-- (schema_<id>.json) and a copy of the unlocks last read from the emulator's save (progress_<id>.json), so an uninstalled game
-- (or one whose save moved) still shows its achievements.
local function schema_cache_path(id)
	return DATA_DIR .. "/schema_" .. id .. ".json"
end

local function old_schema_cache_path(id)
	return PLUGIN_DIR .. "/ach_schema_" .. id .. ".json"
end

local function progress_path(id)
	return DATA_DIR .. "/progress_" .. id .. ".json"
end

-- ---- remembered entries ----------------------------------------------------------------------------------------------------------
-- Every achievement this plugin ever saw described (Steam's schema, the game's own steam_settings list, Achievement Watcher) is kept in
-- known_<id>.json and never forgotten. A game update that rewrites steam_settings/achievements.json, or a developer deleting achievements
-- from Steam, would otherwise turn unlocked achievements back into raw ids with no picture (TerraScape, 2026-11-30: the new build's list
-- dropped 16 achievements the save still holds, and no other source had them anymore).
local function known_path(id)
	return DATA_DIR .. "/known_" .. id .. ".json"
end

local known_cache = {}

local function load_known(id)
	if known_cache[id] then
		return known_cache[id]
	end
	local map = {}
	local text = read_file(known_path(id))
	if text then
		local ok, data = pcall(json.decode, text)
		if ok and type(data) == "table" and type(data.entries) == "table" then
			for k, e in pairs(data.entries) do
				if type(e) == "table" then
					map[k] = e
				end
			end
		end
	end
	known_cache[id] = map
	return map
end

--- Adds / refreshes descriptions from a schema list; written only when something new was learned.
local function remember(id, list)
	if type(list) ~= "table" or #list == 0 then
		return
	end
	local map, changed = load_known(id), false
	for _, s in ipairs(list) do
		local key = s.id and tostring(s.id):lower()
		if key and s.name and s.name ~= "" and s.name ~= s.id then
			local e = map[key] or {}
			local n = { id = s.id, name = s.name, desc = s.desc or e.desc, hidden = s.hidden or false, icon = s.icon or e.icon, icongray = s.icongray or e.icongray }
			if e.name ~= n.name or e.desc ~= n.desc or e.icon ~= n.icon or e.icongray ~= n.icongray then
				map[key], changed = n, true
			end
		end
	end
	if changed then
		ensure_data_dir()
		write_file(known_path(id), json.encode({ v = 1, entries = map }))
	end
end

local offline_until = 0

--- Normalised schema list: { { id, name, desc, hidden, icon, icongray, percent } } or nil
local function fetch_schema(id)
	if not ok_http or not http or os.time() < offline_until then
		return nil
	end
	local url = "https://api.steampowered.com/IPlayerService/GetGameAchievements/v1/?appid=" .. id .. "&language=english"
	local call_ok, res = pcall(http.request, url, { method = "GET", timeout = 12 })
	if not call_ok or not res then
		offline_until = os.time() + 300 -- the backend serves one call at a time: a pass offline must not wait out the timeout per game
	end
	if not call_ok or not res or res.status ~= 200 then
		logger:warn("achievements: schema fetch failed for " .. id .. ": " .. tostring(call_ok and res and res.status or res))
		return nil
	end
	local ok, data = pcall(json.decode, res.body)
	if not ok or type(data) ~= "table" then
		return nil
	end
	local list = {}
	local raw = data.response and data.response.achievements
	if type(raw) == "table" then
		for _, a in ipairs(raw) do
			if a.internal_name and not a.archived then
				table.insert(list, {
					id = a.internal_name,
					name = a.localized_name,
					desc = a.localized_desc,
					hidden = a.hidden == true,
					icon = icon_url(id, a.icon),
					icongray = icon_url(id, a.icon_gray),
					percent = tonumber(a.player_percent_unlocked),
					max_progress = tonumber(a.max_progress_int),
				})
			end
		end
	end
	return list
end

local function load_cached_schema(id)
	local text = read_file(schema_cache_path(id)) or read_file(old_schema_cache_path(id))
	if not text then
		return nil
	end
	local ok, data = pcall(json.decode, text)
	if ok and type(data) == "table" and type(data.fetched_at) == "number" and data.v == 2 then -- v2: entries carry max_progress
		return data
	end
	return nil
end

local function aw_schema(id)
	local a = env("APPDATA")
	if not a then
		return nil
	end
	local text = read_file(a .. "/Achievement Watcher/steam_cache/schema/english/" .. id .. ".db")
	if not text then
		return nil
	end
	local ok, data = pcall(json.decode, text)
	if not (ok and type(data) == "table" and type(data.achievement) == "table" and type(data.achievement.list) == "table") then
		return nil
	end
	local list = {}
	for _, m in ipairs(data.achievement.list) do
		if m.name then
			table.insert(list, {
				id = m.name,
				name = m.displayName,
				desc = m.description,
				hidden = m.hidden == 1 or m.hidden == true,
				icon = icon_url(id, m.icon),
				icongray = icon_url(id, m.icongray),
			})
		end
	end
	return #list > 0 and list or nil
end

local function english(v)
	if type(v) == "table" then
		return v.english or v.English -- (other keys are languages or the string `token`: never a fallback)
	end
	return v
end

--- The game's OWN emulator schema (`steam_settings/achievements.json`, gbe_fork / Goldberg format: an array of
--- { name, displayName, description, hidden, icon, icon_gray }). Steam's public schema describes the CURRENT game build, so
--- a game installed at an older build keeps ids Steam no longer lists (TerraScape: 16 unlocked achievements showed as raw
--- ids); the emulator's file describes the build that is actually installed. Icons are `<hash>.jpg` files that Steam's CDN
--- still serves. Returns the ordered list, or nil.
local function game_schema(id, opts)
	local dirs, seen = {}, {}
	local function add(d)
		d = norm(d):gsub("/+$", "")
		if d ~= "" and not seen[d:lower()] then
			seen[d:lower()] = true
			table.insert(dirs, d)
		end
	end
	for _, dir in ipairs(opts.game_dirs or {}) do
		add(dir)
		add((norm(dir):gsub("/[^/]*$", ""))) -- the exe may sit one level below the emulator's steam_settings folder
	end
	for _, dir in ipairs(dirs) do
		local text = read_file(dir .. "/steam_settings/achievements.json")
		local ok, data = false, nil
		if text then
			ok, data = pcall(json.decode, text)
		end
		if ok and type(data) == "table" and #data > 0 then
			local list = {}
			for _, a in ipairs(data) do
				if type(a) == "table" and a.name then
					table.insert(list, {
						id = a.name,
						name = english(a.displayName),
						desc = english(a.description),
						hidden = a.hidden == 1 or a.hidden == "1" or a.hidden == true,
						icon = icon_url(id, a.icon),
						icongray = icon_url(id, a.icon_gray),
					})
				end
			end
			if #list > 0 then
				return list
			end
		end
	end
	return nil
end

--- Cached Steam schema, refreshed when stale; a failed refresh falls back to the stale copy, then to Achievement Watcher's.
local function load_schema(id)
	local cached = load_cached_schema(id)
	local age = cached and (os.time() - cached.fetched_at) or math.huge
	local ttl = (cached and #(cached.list or {}) == 0) and EMPTY_TTL or SCHEMA_TTL
	if cached and age < ttl then
		if #(cached.list or {}) > 0 then
			return cached.list, "steam"
		end
	else
		local fresh = fetch_schema(id)
		if fresh then
			ensure_data_dir()
			local f = io.open(schema_cache_path(id), "w")
			if f then
				f:write(json.encode({ v = 2, fetched_at = os.time(), list = fresh }))
				f:close()
			end
			if #fresh > 0 then
				return fresh, "steam"
			end
		elseif cached and #(cached.list or {}) > 0 then
			return cached.list, "steam"
		end
	end
	local aw = aw_schema(id)
	if aw then
		return aw, "achievement-watcher"
	end
	return nil, nil
end

--- Background pass (no save needed): reads the game's own steam_settings list and Steam's schema (cached; fetched only when stale) so
--- known_<id>.json holds every achievement before a game update or a deleted Steam entry can take one away. Returns counts.
function M.remember_game(appid, opts)
	local id = string.format("%d", appid)
	-- the unlocks first (a game just closed, maybe with Steam closing next, must not wait for a web request): a game played but
	-- whose page was never opened afterwards would otherwise lose them when it is uninstalled (its save often lives in the game folder)
	local ok_p, progress = pcall(load_progress, id, opts or {})
	if ok_p and progress then
		local key = own_key(id, (opts or {}).copy)
		pcall(backup_game_stats, key, progress, (opts or {}).game_dirs) -- before the copy is brought up to date: it compares the two
		pcall(save_progress, key, progress)
	end
	local schema = load_schema(id)
	local own = game_schema(id, opts or {})
	remember(id, schema)
	remember(id, own)
	local n = 0
	for _ in pairs(load_known(id)) do
		n = n + 1
	end
	return { steam = schema and #schema or 0, game = own and #own or 0, known = n }
end

--- Did Steam answer that this game has no achievements? Reads the kept answer only (asked again after EMPTY_TTL), never the network.
function M.steam_has_none(appid)
	local c = load_cached_schema(string.format("%d", tonumber(appid) or 0))
	return c ~= nil and (c.fetched_at or 0) > 0 and #(c.list or {}) == 0
end

--- The game's achievement list as Steam publishes it (cached copy, stale copy when offline): { id, name, desc, hidden, icon, icongray }[].
function M.schema_entries(appid)
	local list, source = load_schema(tostring(appid))
	return list, source
end

--- "achievement_unlock_terra_6" / "ACH_WIN_10" -> "Unlock Terra 6" / "Win 10": an id made readable when no name is known.
local function readable_id(id)
	local s = tostring(id)
	local stripped = s:gsub("^[Nn][Ee][Ww]_", ""):gsub("^[Aa][Cc][Hh][Ii][Ee][Vv][Ee][Mm][Ee][Nn][Tt][Ss]?_", ""):gsub("^[Aa][Cc][Hh]_", "")
	s = stripped:find("%a") and stripped or (stripped ~= "" and ("achievement " .. stripped) or s) -- only numbers left: "Achievement 1 2"
	s = s:gsub("[_%-%.]+", " "):gsub("^%s+", ""):gsub("%s+$", "")
	if s:upper() == s then
		s = s:lower()
	end
	s = s:gsub("(%a)(%w*)", function(a, b)
		return a:upper() .. b
	end)
	return s ~= "" and s or tostring(id)
end

-- --------------------------------------------------------------------------

--- Forgets the unlocks the plugin keeps for a game, on the user's explicit word. Its files go to achievement_data/trash/ (never
--- deleted); the game's own save is not touched, so what it still lists is copied again at the next read.
---@return table { ok, kept, only_here, error? }
function M.forget_saved(appid, opts, dry)
	local id = string.format("%d", appid)
	local key = own_key(id, opts and opts.copy)
	local saved = load_saved_progress(key)
	local kept, only_here = 0, 0
	if saved then
		local live = load_progress(id, opts or {})
		local there = {}
		for k, v in pairs(live and live.state or {}) do
			if v ~= false then
				there[tostring(k):lower()] = true
			end
		end
		for k, v in pairs(saved.state) do
			if v ~= false then
				kept = kept + 1
				only_here = only_here + (there[tostring(k):lower()] and 0 or 1)
			end
		end
	end
	if dry then
		return { ok = true, kept = kept, only_here = only_here }
	end
	ensure_data_dir()
	local trash = DATA_DIR .. "/trash/" .. key .. "-" .. os.date("%Y%m%d-%H%M%S")
	local made = pcall(fs.create_directories, trash)
	if not made then
		return { ok = false, error = "could not create the trash folder" }
	end
	local main = progress_path(key)
	for _, path in ipairs({ main, main .. ".bak", main .. ".tmp", main .. ".bad", stats_copy_dir(key) }) do
		if fs.exists(path) then
			local moved = os.rename(path, trash .. "/" .. path:match("[^/]*$"))
			if not moved then
				return { ok = false, error = "could not move " .. path:match("[^/]*$") }
			end
		end
	end
	M.forget()
	return { ok = true, kept = kept, only_here = only_here }
end

--- Run diagnostics: a copy of a game from a store must not be given the unlocks of another copy (same Steam AppID). Reads nothing, only looks at
--- where would be looked. `loose`: without the split, which has to be noticed. -> what is wrong
function M.probe_copies(loose)
	local bad, id = {}, "999000111"
	local function places(copy)
		local out = {}
		for _, c in ipairs(candidates(id, { launch_id = "4000000001", copy = not loose and copy or nil, folders = { "C:/added" }, game_dirs = { "C:/games/one" } })) do
			out[#out + 1] = norm(c.path):lower()
		end
		return out
	end
	local own, all = places("epic"), places(nil)
	local function any(list, test)
		for _, p in ipairs(list) do
			if test(p) then
				return p
			end
		end
	end
	local function shared(p)
		return p:find(id, 1, true) and p:sub(1, 13) ~= "c:/games/one/"
	end
	local seen = any(own, shared)
	if seen then
		bad[#bad + 1] = "the copy from a store also reads " .. seen
	end
	if not any(all, shared) then
		bad[#bad + 1] = "a copy without a store no longer reads the shared folders"
	end
	if not any(own, function(p) return p:find("4000000001", 1, true) end) or not any(own, function(p) return p:sub(1, 13) == "c:/games/one/" end) then
		bad[#bad + 1] = "the copy from a store no longer finds its own save"
	end
	if own_key(id, not loose and "epic" or nil) == own_key(id, nil) then
		bad[#bad + 1] = "both copies keep their unlocks in one file"
	end
	return bad
end

--- @param appid number real Steam AppID
--- @param opts table|nil { custom?: string, folders?: string[], game_dirs?: string[] }
--- @return table { ok, found, source?, path?, total?, earned?, partial?, list?: table[] }
function M.get(appid, opts)
	opts = opts or {}
	local id = string.format("%d", appid)
	local key = own_key(id, opts.copy)
	local progress = load_progress(id, opts)
	local pending = false
	if progress then
		local ok_s, kept = pcall(save_progress, key, progress)
		if ok_s and kept then
			progress = kept
		end
	else
		-- no save on this PC (uninstalled, or the first unlock is still to come): the copy kept from an earlier read, else -- when asked
		-- and Steam lists achievements -- every achievement as locked, like a Steam game with nothing unlocked
		progress = load_saved_progress(key)
		if not progress and opts.pending then
			if load_schema(id) then
				progress = { state = {}, progress = {}, earned = 0, source = "no unlocks yet", path = "" }
				pending = true
			end
		end
		if not progress then
			return { ok = true, found = false }
		end
	end

	local schema, schema_source = load_schema(id)
	-- The game's own emulator schema becomes THE list when it is the only one, or when it names achievements Steam's
	-- current schema no longer has (an older build installed: Steam's list would add content the player can't have and
	-- hide the old achievements behind raw ids). If it merely lists fewer entries than Steam it may be a stub: Steam wins.
	local own_list = game_schema(id, opts)
	pcall(remember, id, schema)
	pcall(remember, id, own_list)
	if own_list then
		local steam_by = {}
		for _, s in ipairs(schema or {}) do
			steam_by[tostring(s.id):lower()] = s
		end
		local diverges = schema == nil
		for _, e in ipairs(own_list) do
			local s = steam_by[tostring(e.id):lower()]
			if s then
				e.percent, e.max_progress = s.percent, s.max_progress -- rarity still comes from Steam
			else
				diverges = true
			end
		end
		if diverges then
			schema, schema_source = own_list, "game-folder"
		end
	end
	local by_lower = {}
	for k, v in pairs(progress.state) do
		by_lower[k:lower()] = v
	end

	local prog_lower = {}
	for k, v in pairs(progress.progress or {}) do
		prog_lower[k:lower()] = v
	end
	--- {cur, max} for achievements that track progress (e.g. "kill 50 enemies": 12 / 50); full when unlocked
	local function progress_of(key, schema_max, earned)
		local p = prog_lower[tostring(key):lower()]
		local max = (schema_max and schema_max > 0) and schema_max or (p and p.max) or nil
		if not max then
			return nil
		end
		return { cur = earned and max or math.min(max, (p and p.cur) or 0), max = max }
	end

	local list, used = {}, {}
	for _, s in ipairs(schema or {}) do
		local t = by_lower[tostring(s.id):lower()]
		used[tostring(s.id):lower()] = true
		local earned = t ~= nil and t ~= false
		table.insert(list, {
			id = s.id,
			name = (s.name and s.name ~= "") and s.name or s.id,
			-- like Steam: a hidden achievement keeps its description secret until it's unlocked
			desc = (earned or not s.hidden) and s.desc or nil,
			hidden = s.hidden or false,
			icon = icon_url(id, s.icon),
			icongray = icon_url(id, s.icongray),
			percent = s.percent,
			progress = progress_of(s.id, s.max_progress, earned),
			earned = earned,
			time = (type(t) == "number" and t > 0) and t or nil,
		})
	end
	-- saved ids the schema doesn't know about (only worth showing when they were actually unlocked, unless there is no schema at all)
	local has_locked = false
	for k, t in pairs(progress.state) do
		if t == false then
			has_locked = true
		end
		if not used[k:lower()] and (t ~= false or schema == nil) then
			-- With a schema, an unlocked id it doesn't list was removed from the game in an update: Steam calls that ARCHIVED and
			-- still counts it when unlocked (no source keeps its real name or icon: Steam's API, the game's own file and Achievement
			-- Watcher all drop it), so it gets a readable name made from the id. Without a schema the id is all there is.
			local archived = schema ~= nil
			local known = load_known(id)[k:lower()] -- described once by an earlier list (game folder / Steam) before an update dropped it
			table.insert(list, {
				id = k,
				name = known and known.name or readable_id(k),
				desc = known and known.desc or (archived and "Removed from the game in an update." or nil),
				icon = known and icon_url(id, known.icon) or nil,
				icongray = known and icon_url(id, known.icongray) or nil,
				archived = archived or nil,
				hidden = false,
				earned = t ~= false,
				time = (type(t) == "number" and t > 0) and t or nil,
			})
		end
	end

	local earned = 0
	for _, e in ipairs(list) do
		if e.earned then
			earned = earned + 1
		end
	end
	-- newest unlocks first, then the rest easiest-first (highest global unlock rate), schema order otherwise
	table.sort(list, function(x, y)
		if x.earned ~= y.earned then
			return x.earned
		end
		if x.earned then
			return (x.time or 0) > (y.time or 0)
		end
		return (x.percent or -1) > (y.percent or -1)
	end)

	logger:info("achievements: appid " .. id .. " -> " .. earned .. "/" .. #list .. " via " .. progress.source .. " (" .. progress.path .. "), schema=" .. tostring(schema_source))
	return {
		ok = true,
		found = true,
		source = progress.source,
		path = progress.path,
		total = #list,
		earned = earned,
		-- no schema and a save that only lists unlocked ids (CODEX/RUNE) => the total is NOT the game's real total
		partial = schema == nil and not has_locked,
		pending = pending,
		schema = schema_source,
		list = list,
	}
end

--- Folders worth showing the user as "where I looked" (the built-in locations + the extra roots).
function M.search_roots(opts)
	local roots, seen = {}, {}
	local a, pub, pd = env("APPDATA"), "C:/Users/Public/Documents", env("PROGRAMDATA") or "C:/ProgramData"
	local function add(p)
		if p and not seen[p] then
			seen[p] = true
			table.insert(roots, p)
		end
	end
	if a then
		add(a .. "/Goldberg SteamEmu Saves")
		add(a .. "/GSE Saves")
	end
	add(pub .. "/Steam/CODEX")
	add(pub .. "/Steam/RUNE")
	add(pub .. "/OnlineFix")
	add(pub .. "/EMPRESS")
	add(pd .. "/Steam/RLD!")
	for _, r in ipairs(aw_roots()) do
		add(norm(r))
	end
	for _, r in ipairs((opts or {}).folders or {}) do
		add(norm(r))
	end
	return roots
end

return M
