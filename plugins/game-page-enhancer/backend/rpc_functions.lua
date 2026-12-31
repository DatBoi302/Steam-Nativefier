--[[
	RPC surface callable from the frontend as `backend.<name>(...)`.
	Functions must be annotated with `---@ffi` to be exposed (per the
	Millennium plugin template convention).
]]

-- Memory: the Lua heap here is ~250 KB of live data, but one parse of shortcuts.vdf or an HTTP response leaves
-- 1-3 MB of garbage that the default collector (waits for the heap to double) keeps around, and Millennium's
-- plugin list shows the raw heap. So: a tighter collector setting, and a full collection after every RPC (see the
-- end of this file). Names defined from here on that are functions = the RPC surface.
pcall(collectgarbage, "setpause", 110)
pcall(collectgarbage, "setstepmul", 400)
local globals_before = {}
for k in pairs(_G) do
	globals_before[k] = true
end

local logger    = require("logger")
local millennium = require("millennium")
local vdf       = require("vdf")
local paths     = require("paths")
local Store     = require("store")
local json      = require("json")
local appid_guess = require("appid_guess")
local news        = require("news")
local nexus       = require("nexus")
local achievements = require("achievements")
local savedata = require("savedata")
local artwork = require("artwork")
local artbackup = require("artbackup")
local settingsbackup = require("settingsbackup")
local proc = require("proc")
local engines = require("engines")
local freegames = require("freegames")
local winprobe = require("winprobe")
local base64 = require("base64")
local emulators = require("emulators")
local disksize = require("disksize")
local text = require("text")
local sgdb = require("sgdb")
local playtime = require("playtime")
local gameversion = require("version")
local steamapi = require("steamapi")
local launcher = require("launcher")
local vhs = require("vhs")
local modules = require("modules")
local updates = require("updates")

-- Overrides (and only overrides) live in our own file, never in Steam's.
-- Lives directly in this plugin's own install folder (millennium/plugins/<id>/),
-- same convention `non-steam-playtimes` uses for its sessions.json -- confirmed
-- the hard way that `steam_path .. "/ext/data/<id>/"` does NOT survive a Steam
-- client update (the whole `ext/` dir got wiped mid-testing); this does.
local overrides_path = paths.data("overrides.json")
local overrides = Store.new(overrides_path)

-- --------------------------------------------------------------------------
-- Custom Link Buttons (absorbed 2026-09-24 from the formerly-separate
-- `dev.hudock.notesenhancer` plugin, per direct user request to install
-- this as one plugin). Own store file, same plugin folder.
-- --------------------------------------------------------------------------

local presets_path = paths.data("presets.json")
local presets_store = Store.new(presets_path)

--- One-time migration: if this plugin's own presets store is empty (fresh
--- merge, never seeded/used yet) AND the OLD `dev.hudock.notesenhancer`
--- plugin's presets.json still exists on disk, copy its contents in wholesale
--- rather than losing the user's presets/per-game toggles on switchover.
--- Runs before the default-presets seed below so migrated data always wins
--- over reseeding. Safe to call every load -- becomes a no-op the moment
--- `presets_store` has any data of its own.
local function migrate_legacy_notesenhancer_presets()
	if presets_store:get("presets", nil) ~= nil then
		return
	end
	local legacy_path = millennium.steam_path() .. "/millennium/plugins/dev.hudock.notesenhancer/presets.json"
	local f = io.open(legacy_path, "r")
	if not f then
		return
	end
	local contents = f:read("*a")
	f:close()
	if not contents or contents == "" then
		return
	end
	local ok = presets_store:import_json(contents)
	if ok then
		logger:info("rpc_functions: migrated legacy dev.hudock.notesenhancer presets.json into merged plugin store")
	else
		logger:error("rpc_functions: found legacy presets.json but failed to import it")
	end
end

migrate_legacy_notesenhancer_presets()

--- First-run seed: a small, genuinely useful default set so the feature does
--- something out of the box instead of starting empty. `default = true` just
--- marks these as pre-installed for the UI -- otherwise a completely normal
--- preset, deletable/editable like any user-added one. Skipped entirely if
--- migration above already populated the store.
--- Nexus Mods: the old template (`.../search/?gsearch={query}&gsearchtype=games`)
--- landed on a results page for an empty query (`""`) -- confirmed live
--- 2026-10-06. The user then supplied a working example of a game's page,
--- https://www.nexusmods.com/games/helldivers2 -- Nexus game pages are
--- `/games/<domain>`, where the domain is (for most games) the lowercase
--- alphanumeric-only title. `{compact}` produces exactly that. (An interim
--- DuckDuckGo site-search workaround shipped for one round; replaced.)
local NEXUS_TEMPLATE = "https://www.nexusmods.com/games/{nexus}"

--- CS.RIN.RU forum search by AppID -- same URL the already-installed
--- `non-steam-linker` plugin uses (fid 10 = the games subforum, first-post
--- search). `{appid}` is the REAL Steam AppID (the matched one for non-Steam).
local CSRIN_TEMPLATE = "https://cs.rin.ru/forum/search.php?keywords={appid}&fid%5B%5D=10&sr=topics&sf=firstpost"

local DEFAULT_PRESETS = {
	{ name = "SteamDB", url_template = "https://steamdb.info/search/?a=all&q={query}", enabled_by_default = false, default = true },
	{ name = "PCGamingWiki", url_template = "https://www.pcgamingwiki.com/wiki/{slug}", enabled_by_default = true, default = true },
	{ name = "Nexus Mods", url_template = NEXUS_TEMPLATE, enabled_by_default = true, default = true },
	{ name = "CS.RIN.RU", url_template = CSRIN_TEMPLATE, enabled_by_default = true, default = true },
}

if presets_store:get("presets", nil) == nil then
	presets_store:set("presets", DEFAULT_PRESETS)
end

--- Built-in templates that shipped broken get replaced in place -- but only
--- if the stored value is still EXACTLY a known-bad one, so a template the
--- user edited themselves is never touched. (`{nexus}` = the game's real
--- Nexus domain, looked up from Nexus's public game list -- see nexus.lua.)
local KNOWN_BAD_TEMPLATES = {
	["Nexus Mods"] = {
		["https://www.nexusmods.com/search/?gsearch={query}&gsearchtype=games"] = true,
		["https://duckduckgo.com/?q=site%3Anexusmods.com+{query}"] = true,
		["https://www.nexusmods.com/games/{compact}"] = true,
	},
}

local function upgrade_known_bad_presets()
	local presets = presets_store:get("presets", {})
	local changed = false
	for _, p in ipairs(presets) do
		local bad = p.default and KNOWN_BAD_TEMPLATES[p.name]
		if bad and bad[p.url_template] then
			p.url_template = NEXUS_TEMPLATE
			changed = true
		end
	end
	if changed then
		presets_store:set("presets", presets)
		logger:info("rpc_functions: upgraded broken built-in Nexus Mods preset template")
	end
end

upgrade_known_bad_presets()

--- One-time additions of newly introduced built-ins to an EXISTING store
--- (a fresh store already has them via DEFAULT_PRESETS). Version-flagged so a
--- preset the user later deletes doesn't keep coming back.
local function seed_new_builtins()
	if presets_store:get("seed_version", 1) >= 2 then
		return
	end
	local presets = presets_store:get("presets", {})
	local have = {}
	for _, p in ipairs(presets) do
		have[p.name] = true
	end
	if not have["CS.RIN.RU"] then
		table.insert(presets, { name = "CS.RIN.RU", url_template = CSRIN_TEMPLATE, enabled_by_default = true, default = true })
		presets_store:set("presets", presets)
	end
	presets_store:set("seed_version", 2)
end

seed_new_builtins()

--- Seed v3: extra built-ins, all OFF by default (switch them on in settings or
--- per game). Added to an existing store only once, so deleting a user-added
--- copy never resurrects them.
local EXTRA_BUILTINS = {
	{ name = "HowLongToBeat", url_template = "https://howlongtobeat.com/?q={query}" },
	{ name = "IsThereAnyDeal", url_template = "https://isthereanydeal.com/search/?q={query}" },
	{ name = "SteamGridDB", url_template = "https://www.steamgriddb.com/search/grids?term={query}" },
	{ name = "ProtonDB", url_template = "https://www.protondb.com/app/{appid}" },
}

local function seed_extra_builtins()
	if presets_store:get("seed_version", 1) >= 3 then
		return
	end
	local presets = presets_store:get("presets", {})
	local have = {}
	for _, p in ipairs(presets) do
		have[p.name] = true
	end
	for _, e in ipairs(EXTRA_BUILTINS) do
		if not have[e.name] then
			table.insert(presets, { name = e.name, url_template = e.url_template, enabled_by_default = false, default = true })
		end
	end
	presets_store:set("presets", presets)
	presets_store:set("seed_version", 3)
end

seed_extra_builtins()

--- Read & parse the given user's shortcuts.vdf into a flat list of non-Steam entries.
--- Returns a JSON STRING, not a raw table -- see get_override_map's comment for why
--- (a raw Lua table with non-sequential/string keys came back as `null` in JS; a
--- pre-encoded string sidesteps whatever's going on in that bridge entirely).
---@ffi
---@param steamid3 string the logged-in user's SteamID3 (folder name under userdata/)
---@return string json { ok: boolean, entries: table[]|nil, error: string|nil }
function list_nonsteam_shortcuts(steamid3)
	local path = millennium.steam_path() .. "/userdata/" .. steamid3 .. "/config/shortcuts.vdf"
	local f = io.open(path, "rb")
	if not f then
		return json.encode({ ok = false, error = "could not open " .. path })
	end
	local bytes = f:read("*a")
	f:close()

	local entries, err = vdf.parse_shortcuts(bytes)
	if not entries then
		logger:error("list_nonsteam_shortcuts: parse failed: " .. tostring(err))
		return json.encode({ ok = false, error = err })
	end

	-- attach any saved override alongside each entry, keyed by the client-facing
	-- (unsigned) appid -- see vdf.lua's parse_shortcuts for the sign-conversion note.
	for _, entry in ipairs(entries) do
		entry.override = overrides:get(tostring(entry.appid), nil)
	end

	return json.encode({ ok = true, entries = entries })
end

--- Manually set (or clear, by passing nil fields) the resolved AppID for one shortcut.
---@ffi
---@param shortcut_appid number the shortcut's client-facing (unsigned) appid
---@param appid number|nil the real Steam AppID to link to; nil clears the override
---@param name string|nil the Steam game's title, when known (shown in the UI)
---@return boolean ok
function set_override(shortcut_appid, appid, name)
	local key = tostring(shortcut_appid)
	if appid == nil then
		return overrides:delete(key)
	end
	-- a name in the place of the number made the page of that game fail
	if type(appid) ~= "number" then return false end
	return overrides:set(key, { appid = appid, source = "manual", name = name ~= nil and tostring(name) or nil })
end

--- Store an automatically-guessed AppID, distinct from a manual override so the
--- UI can show "guessed" vs "you set this" differently.
---@ffi
---@param shortcut_appid number
---@param appid number
---@param confidence number 0-1 confidence score from the matching heuristic
---@param name string|nil the matched Steam game's title (shown in the UI)
---@return boolean ok
function set_guessed_appid(shortcut_appid, appid, confidence, name)
	return overrides:set(tostring(shortcut_appid), { appid = appid, source = "guessed", confidence = confidence, name = name })
end

-- A shortcut whose name genuinely can't be matched (a launcher exe, a
-- private mod, a typo'd name) would otherwise get re-queried against the
-- store-search API on every single page visit forever, since the frontend's
-- auto-guess-on-visit (libraryLinks.tsx) has no server-side memory of past
-- failures. Cooldown before retrying a shortcut that already failed.
local GUESS_FAILED_COOLDOWN_SECONDS = 3 * 24 * 60 * 60 -- 3 days

--- Search Steam's store for candidates matching a shortcut's display name, and
--- auto-apply the top one as a "guessed" override if it's confident enough
--- (>= 0.9 -- effectively an exact or near-exact name match) so the user
--- doesn't have to manually confirm the obvious cases. Always returns the
--- full candidate list either way, so the settings UI can show/override
--- lower-confidence matches instead of silently guessing wrong.
---
--- `http` is confirmed real (see appid_guess.lua) -- source is Steam's store
--- search (also tried with names derived from the shortcut's exe/folder).
--- Look up one shortcut's entry (for its Exe / StartDir, extra matching
--- signals) in the given user's shortcuts.vdf. Best-effort: nil on any failure.
local function find_shortcut(steamid3, shortcut_appid)
	if not steamid3 or steamid3 == "" then
		return nil
	end
	local path = millennium.steam_path() .. "/userdata/" .. steamid3 .. "/config/shortcuts.vdf"
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local bytes = f:read("*a")
	f:close()
	local entries = vdf.parse_shortcuts(bytes)
	for _, e in ipairs(entries or {}) do
		if e.appid == shortcut_appid then
			return e
		end
	end
	return nil
end

---@ffi
---@param shortcut_appid number
---@param name string shortcut display name to search for
---@param steamid3 string|nil logged-in user's SteamID3 -- lets the guess also use the shortcut's exe/install-folder name
---@param force boolean|nil true for an explicit user-clicked Guess: ignore the failed-guess cooldown
---@return string json { ok: boolean, results?: {appid:number, name:string, confidence:number}[], applied?: boolean, cooldown?: boolean, error?: string }
function guess_appid_for_shortcut(shortcut_appid, name, steamid3, force)
	local key = tostring(shortcut_appid)
	local existing = overrides:get(key, nil)
	if not force and type(existing) == "table" and existing.source == "excluded" then
		return json.encode({ ok = true, results = {}, applied = false, excluded = true })
	end
	if not force and type(existing) == "table" and existing.source == "guess_failed" then
		local age = os.time() - (existing.checked_at or 0)
		if age < GUESS_FAILED_COOLDOWN_SECONDS then
			return json.encode({ ok = true, results = {}, applied = false, cooldown = true })
		end
	end

	local sc = find_shortcut(steamid3, shortcut_appid)
	local ok, results_or_err = appid_guess.guess(name, sc and sc.Exe, sc and sc.StartDir)
	if not ok then
		return json.encode({ ok = false, error = results_or_err })
	end

	local results = results_or_err
	local applied = false
	if results[1] and results[1].confidence >= 0.9 then
		overrides:set(key, {
			appid = results[1].appid,
			source = "guessed",
			confidence = results[1].confidence,
			name = results[1].name,
		})
		applied = true
	else
		-- Not confident enough to auto-apply -- remember that this shortcut
		-- was checked so the frontend's per-navigation auto-guess doesn't
		-- hit the search API again immediately. Doesn't touch/clear any
		-- existing real override (there shouldn't be one, since a confident
		-- override would already exist and short-circuit this whole call
		-- from the frontend side -- but never overwrite one just in case).
		if not (type(existing) == "table" and (existing.appid or existing.source == "excluded")) then
			overrides:set(key, { source = "guess_failed", checked_at = os.time() })
		end
	end

	return json.encode({ ok = true, results = results, applied = applied })
end

--- Flat { [shortcut_appid_string]: resolved_appid } map for the frontend to preload
--- into libraryLinks.tsx's module-level cache on startup -- its nav watcher
--- needs a synchronous lookup, so this gets fetched once and cached
--- client-side rather than RPC'd per navigation.
---
--- Returns a JSON STRING, not a raw table. Confirmed live (2026-09-17): the
--- backend-side data was correct (logged "iterated 1 entries" right before
--- returning) but the frontend received `null` anyway -- the Lua->JS FFI
--- bridge apparently can't reliably marshal a table whose only key is a
--- non-sequential string like "2820438294" (looks like it's guessing
--- array-vs-object off the Lua `#` length operator, which is 0 for that
--- shape, and giving up rather than falling back to an object). Our own
--- json.encode (already proven correct, see backend/json.lua) doesn't have
--- that problem, so we do the encoding ourselves and let the frontend
--- JSON.parse it -- same fix export_overrides/import_overrides already used.
---@ffi
---@return string json
function get_override_map()
	local map = {}
	for key, entry in pairs(overrides.data) do
		if type(entry) == "table" and entry.appid then
			map[key] = entry.appid
		end
	end
	return json.encode(map)
end

--- Shortcut appids the user excluded from matching (batch-selected in settings): never auto-guessed,
--- no "find this game" panel. Stored as `{ source = "excluded" }` in the overrides file.
---@ffi
---@return string json { excluded: number[] }
function get_excluded()
	local list = {}
	for key, entry in pairs(overrides.data) do
		if type(entry) == "table" and entry.source == "excluded" then
			table.insert(list, tonumber(key))
		end
	end
	return json.encode({ excluded = list })
end

--- Exclude / include many shortcuts at once (one file write). Excluding drops any existing match.
---@ffi
---@param list_json string JSON array of shortcut appids
---@param excluded boolean
---@return string json { ok: boolean, count?: number }
function set_excluded(list_json, excluded)
	local ok, list = pcall(json.decode, list_json)
	if not ok or type(list) ~= "table" then
		return json.encode({ ok = false })
	end
	local n = 0
	for _, id in ipairs(list) do
		local key = string.format("%d", tonumber(id) or 0)
		local entry = overrides.data[key]
		if key == "0" then
			-- not a game
		elseif excluded then
			overrides.data[key] = { source = "excluded" }
			n = n + 1
		elseif type(entry) == "table" and entry.source == "excluded" then
			overrides.data[key] = nil
			n = n + 1
		end
	end
	overrides:save()
	return json.encode({ ok = true, count = n })
end

--- Full detail per match -- { [shortcut_appid_string]: { appid, name?, source, confidence? } } --
--- so the page UI can say WHAT a non-Steam game was matched to, not just an id.
---@ffi
---@return string json
function get_override_info()
	local info = {}
	for key, entry in pairs(overrides.data) do
		if type(entry) == "table" and entry.appid then
			info[key] = { appid = entry.appid, name = entry.name, source = entry.source, confidence = entry.confidence }
		end
	end
	return json.encode(info)
end

--- Full backup of the override map, as a JSON string the frontend can offer to save to disk.
---@ffi
---@return string json
function export_overrides()
	return overrides:export_json()
end

--- Restore the override map from a previously exported JSON string. Overwrites everything.
--- Returns a JSON STRING (single value) rather than Lua's usual (ok, err)
--- multi-return -- untested/unconfirmed how multi-return maps across the FFI
--- bridge, and this session has repeatedly found that bridge doesn't behave
--- how the Lua-side signature alone would suggest (see json.lua/store.lua's
--- comments). Safer to keep this consistent with every other non-trivial
--- return value here: one JSON-encoded object, decoded once on the JS side.
---@ffi
---@param json_str string
---@return string json { ok: boolean, error: string|nil }
function import_overrides(json_str)
	local ok, err = overrides:import_json(json_str)
	return json.encode({ ok = ok, error = err })
end

-- --------------------------------------------------------------------------
-- Custom Link Buttons RPC surface (moved from dev.hudock.notesenhancer)
-- --------------------------------------------------------------------------

--- Slugify a game name into a best-guess URL path segment, e.g.
--- "Baldur's Gate 3" -> "baldurs-gate-3". Deliberately conservative --
--- this is a starting suggestion, always user-overridable, never applied silently.
---@ffi
---@param name string
---@return string slug
function guess_slug(name)
	local slug = require("text").fold(name)
	slug = slug:gsub("'", "")
	slug = slug:gsub("[^%w]+", "-")
	slug = slug:gsub("^-+", ""):gsub("-+$", "")
	return slug
end

--- List all globally-defined preset link templates.
---@ffi
---@return string json presets
function list_presets()
	return json.encode(presets_store:get("presets", {}))
end

--- `url_template` must contain "{slug}" and/or "{query}" and/or "{appid}".
---@ffi
---@param name string display name, e.g. "Nexus Mods"
---@param url_template string
---@param enabled_by_default boolean|nil omit to leave an existing preset's flag unchanged (defaults to false for a brand new one)
---@return boolean ok
function save_preset(name, url_template, enabled_by_default)
	local presets = presets_store:get("presets", {})
	for _, p in ipairs(presets) do
		if p.name == name then
			p.url_template = url_template
			if enabled_by_default ~= nil then
				p.enabled_by_default = enabled_by_default
			end
			return presets_store:set("presets", presets)
		end
	end
	table.insert(presets, { name = name, url_template = url_template, enabled_by_default = enabled_by_default or false })
	return presets_store:set("presets", presets)
end

--- Sets the order of the link buttons (settings: drag to re-order). Presets not named keep their relative order at the end.
---@ffi
---@param names_json string json array of preset names, first = shown first
---@return boolean ok
function reorder_presets(names_json)
	local ok, names = pcall(json.decode, names_json or "[]")
	if not ok or type(names) ~= "table" then
		return false
	end
	local presets = presets_store:get("presets", {})
	local by_name, out = {}, {}
	for _, p in ipairs(presets) do
		by_name[p.name] = p
	end
	for _, n in ipairs(names) do
		if by_name[n] then
			table.insert(out, by_name[n])
			by_name[n] = nil
		end
	end
	for _, p in ipairs(presets) do
		if by_name[p.name] then
			table.insert(out, p)
		end
	end
	return presets_store:set("presets", out)
end

---@ffi
---@param name string
---@return boolean ok
function delete_preset(name)
	local presets = presets_store:get("presets", {})
	local kept = {}
	for _, p in ipairs(presets) do
		-- built-in presets can be switched off but never removed
		if p.name ~= name or p.default then
			table.insert(kept, p)
		end
	end
	-- its on / off per game goes with it, else a later link of the same name would take that over
	local games_state, touched = presets_store:get("game_state", {}), false
	local still = false
	for _, p in ipairs(kept) do
		still = still or p.name == name -- a built-in one stays, and so do its choices
	end
	if not still then
		for _, rec in pairs(games_state) do
			if type(rec) == "table" and type(rec.preset_overrides) == "table" and rec.preset_overrides[name] ~= nil then
				rec.preset_overrides[name], touched = nil, true
			end
		end
	end
	if touched then
		presets_store:set("game_state", games_state)
	end
	return presets_store:set("presets", kept)
end

--- Per-game record: explicit per-preset on/off overrides, plus an optional
--- manual slug/query override for when the auto-guessed one is wrong.
---@ffi
---@param app_key string the game's own AppID, stringified (native or non-Steam pseudo-appid) -- works uniformly for any game page
---@return string json record { preset_overrides: table<string,boolean>, slug_override: string|nil }
function get_game_preset_state(app_key)
	local all = presets_store:get("game_state", {})
	return json.encode(all[app_key] or { preset_overrides = {}, slug_override = nil })
end

---@ffi
---@param app_key string
---@param record table { preset_overrides: table<string,boolean>, slug_override: string|nil }
---@return boolean ok
function set_game_preset_state(app_key, record)
	local all = presets_store:get("game_state", {})
	all[app_key] = record
	return presets_store:set("game_state", all)
end

--- Everything the Custom Link Buttons injector needs, in one call -- presets
--- list + every game's per-preset overrides -- so it can be cached
--- client-side at startup instead of an RPC round-trip per game-page render.
---@ffi
---@return string json { presets: table[], game_state: table<string, table> }
function get_all_preset_data()
	return json.encode({
		presets = presets_store:get("presets", {}),
		game_state = presets_store:get("game_state", {}),
	})
end

---@ffi
---@return string json
function export_all()
	return presets_store:export_json()
end

---@ffi
---@param json_str string
---@return string json { ok: boolean, error: string|nil }
function import_all(json_str)
	local ok, err = presets_store:import_json(json_str)
	return json.encode({ ok = ok, error = err })
end

-- --------------------------------------------------------------------------
-- News & Updates panel (non-Steam games, via the resolved Steam AppID)
-- --------------------------------------------------------------------------

--- Latest news / patch notes for a (resolved, real) Steam AppID. Cached
--- backend-side for 30 minutes per (appid, mode, count).
---@ffi
---@param appid number real Steam AppID (the resolved override, NOT the shortcut's pseudo-appid)
---@param mode string "updates" (patch notes) | "news" (official announcements) | "all"
---@param count number
---@param lang string Steam UI language ("english", "russian" ...): posts in a script the reader doesn't use are left out
---@return string json { ok: boolean, items?: table[], fallback?: boolean, error?: string }
function get_app_news(appid, mode, count, lang)
	return json.encode(news.get(appid, mode, count, lang))
end

--- Store-page facts for a real Steam AppID (has DLC? title, developers, ...).
--- Cached backend-side for 6 hours. `ok = false` when the store won't say
--- (region/age-gated, delisted) -- callers must treat that as "unknown".
---@ffi
---@param appid number
---@return string json { ok: boolean, name?: string, dlc_count?: number, short_description?: string, developers?: string[], publishers?: string[], release_date?: string, genres?: string[], categories?: string[], has_cards?: boolean, has_workshop?: boolean, reviews?: table, metacritic?: number, website?: string, error?: string }
function get_app_info(appid)
	return json.encode(news.app_info(appid))
end

--- The store's user-review summary alone (the page reads the other store facts itself, see frontend/webFetch.ts).
---@ffi
---@param appid number
---@return string json { ok: boolean, reviews?: { desc: string, positive: number, total: number, percent: number } }
function get_app_reviews(appid)
	local ok, r = pcall(news.reviews, appid)
	return json.encode({ ok = ok, reviews = ok and r or nil })
end

--- The game's real Nexus Mods domain name (e.g. "helldivers2"), from Nexus's
--- public game list; "" when unknown (caller falls back to a compacted name).
---@ffi
---@param name string
---@return string json { domain: string }
function resolve_nexus(name)
	-- JSON object, not a bare string: the RPC bridge JSON-parses string results,
	-- and a bare numeric-looking string (e.g. "368524757") arrives as a NUMBER.
	return json.encode({ domain = nexus.resolve(name) or "" })
end

--- The logged-in user's SteamID3 (folder name under userdata/), read from
--- config/loginusers.vdf (most recent user, else the first listed). Used when
--- the frontend can't derive it from SteamClient (it can't from the settings
--- window).
---@ffi
---@return string json { id: string } -- "" when it can't be determined. A JSON OBJECT on purpose: the RPC bridge JSON-parses string results, so a bare "368524757" arrived in JS as the NUMBER 368524757 and the frontend's `typeof id === "string"` check threw it away ("Could not find your account folder", live-confirmed)
function detect_steamid3()
	local f = io.open(millennium.steam_path() .. "/config/loginusers.vdf", "r")
	if not f then
		return json.encode({ id = "" })
	end
	local text = f:read("*a")
	f:close()
	local first, recent
	for id, body in text:gmatch('"(7656%d+)"%s*(%b{})') do
		first = first or id
		if body:find('"MostRecent"%s*"1"') then
			recent = id
		end
	end
	local id64 = recent or first
	if not id64 then
		return json.encode({ id = "" })
	end
	-- SteamID3 = id64 - 76561197960265728. A 17-digit id64 doesn't fit a Lua
	-- double exactly (> 2^53), so subtract the offset in two small pieces.
	local hi, lo = tonumber(id64:sub(1, -9)), tonumber(id64:sub(-8))
	return json.encode({ id = string.format("%d", (hi - 765611979) * 100000000 + (lo - 60265728)) })
end

--- Type-ahead search over Steam's store for the match editors: up to 8 results
--- for what the user has typed so far. Nothing is applied or remembered.
---@ffi
---@param query string
---@return string json { ok: boolean, results?: {appid:number, name:string, confidence:number}[], error?: string }
function search_store_names(query)
	local ok, results_or_err = appid_guess.search(query)
	if not ok then
		return json.encode({ ok = false, error = results_or_err })
	end
	return json.encode({ ok = true, results = results_or_err })
end

--- Achievement progress for a (real, matched) Steam AppID from emulator save files
--- on disk (Goldberg / GSE / CODEX / RUNE) + Achievement Watcher's schema cache.
--- `found = false` when no save exists. Read-only.
-- Achievement locations the user set (per game) or added (global folders): own small store, same plugin folder.
local ach_prefs = Store.new(paths.data("achievement_paths.json"))

-- Shortcuts started through gpe_launch.exe (launcher.lua): { [shortcut id] = { exe, dir, appid, at } }
local launch_fix = Store.new(paths.data("launch_fix.json"))
local ach_lists = Store.new(paths.data("achievement_lists.json"))

-- shortcut id -> the store it was added from ("" = none), as seen last: the unlock watcher asks every few seconds
local copy_of = {}

--- The key of a game's own save location: per Steam AppID, and apart for a copy that came from a store.
local function ach_key(appid, copy)
	return tostring(appid) .. ((copy or "") ~= "" and "_" .. copy or "")
end

local function ach_options(appid, shortcut_appid, steamid3)
	local games = ach_prefs:get("games", {})
	local opts = { folders = ach_prefs:get("folders", {}), game_dirs = {} }
	-- the shortcut's own (unsigned 32-bit) id: gbe_fork saves under it when Steam starts the game (see achievements.lua `candidates`)
	local sid = tonumber(shortcut_appid)
	if sid and sid ~= 0 then
		if sid < 0 then
			sid = sid + 4294967296
		end
		-- a game started through our launcher sees (and saves under) its real AppID, not the shortcut's
		local fixed = launch_fix:get(string.format("%d", sid), nil)
		if not (fixed and fixed.dir and launcher.is_wrapped(fixed.dir)) then
			opts.launch_id = string.format("%d", sid)
		end
	end
	local sc =shortcut_appid and shortcut_appid ~= 0 and find_shortcut(steamid3, shortcut_appid) or nil
	if sc then
		local exe = tostring(sc.Exe or sc.exe or ""):gsub('^"', ""):gsub('"$', "")
		local dir = exe:match("^(.*)[/\\][^/\\]*$")
		-- a launcher stub (conhost, explorer, cmd) is not the game: its folder would be System32
		if dir and dir ~= "" and not paths.is_system_dir(dir) then
			table.insert(opts.game_dirs, dir)
		end
		local start = tostring(sc.StartDir or ""):gsub('^"', ""):gsub('"$', "")
		if start ~= "" and start ~= dir and not paths.is_system_dir(start) then
			table.insert(opts.game_dirs, start)
		end
		local ok_s, origin = pcall(require("stores").identify, opts.launch_id or tostring(shortcut_appid), exe, start, sc.LaunchOptions)
		if ok_s and type(origin) == "table" and type(origin.store) == "string" and origin.store ~= "steam" and origin.sure ~= false then
			opts.copy = origin.store:match("^[%w%-]+$")
		end
		if ok_s and type(origin) == "table" and origin.store == "epic" then
			-- not installed: Epic's files say nothing, but a shortcut this plugin made carries it (epic <app> launch <namespace> <item>)
			local ns = origin.ns or tostring(sc.LaunchOptions or ""):match("^epic%s+%S+%s+%a+%s+([%w_%-]+)")
			opts.epic = ns and ns ~= "-" and tostring(ns):match("^[%w_%-]+$") or nil
		end
	end
	if sid and sid ~= 0 then
		-- our own record of what was added from a store: also when the shortcut could not be read (no Steam user yet)
		local ok_r, made = pcall(function() return require("importer").all()[string.format("%d", sid)] end)
		made = ok_r and type(made) == "table" and made or {}
		if made.store == "gog" then
			opts.gog = tostring(made.id or ""):match("^%d+$")
		end
		if not opts.copy then
			local from = made.store
			if type(from) == "string" and from ~= "folder" then
				opts.copy = from:match("^[%w%-]+$")
				opts.epic = opts.epic or (from == "epic" and tostring(made.ns or ""):match("^[%w_%-]+$")) or nil
			end
		end
		copy_of[tostring(shortcut_appid)] = opts.copy or ""
	end
	opts.custom = games[ach_key(appid, opts.copy)]
	return opts
end

--- Unlocked achievements (and the game's full list, when Steam's schema can be fetched) for a matched non-Steam game.
---@ffi
---@param appid number the REAL Steam AppID the shortcut was matched to
---@param shortcut_appid number|nil the shortcut's own appid (lets the search include the game's install folder)
---@param steamid3 string|nil
---@param pending boolean|nil true: a game with no save yet gets its full list as locked (when Steam lists achievements for it)
---@return string json { ok: boolean, found: boolean, source?: string, path?: string, total?: number, earned?: number, partial?: boolean, pending?: boolean, list?: table[] }
function get_achievements(appid, shortcut_appid, steamid3, pending)
	local opts = ach_options(appid, shortcut_appid, steamid3)
	opts.pending = pending == true
	local ok, result = pcall(achievements.get, appid, opts)
	if not ok then
		logger:error("get_achievements failed: " .. tostring(result))
		return json.encode({ ok = false, error = tostring(result) })
	end
	if not result.found then
		result.roots = achievements.search_roots(opts)
		result.custom = opts.custom
	end
	return json.encode(result)
end

--- Asks Epic or GOG for the unlocks of such a game (signed in under Store accounts); the pages read the copy this keeps. `busy`: ask again.
---@ffi
---@param appid number the real Steam AppID
---@param shortcut_appid number
---@param steamid3 string|nil
---@param force boolean also right after the last look
---@return string json { ok, epic = a store game, busy?, changed?, reason? }
function epic_achievements(appid, shortcut_appid, steamid3, force)
	local ok, r = pcall(function()
		local opts = ach_options(appid, shortcut_appid, steamid3)
		if opts.gog and not opts.epic then
			local res = require("gogach").refresh(opts.gog, function(id)
				return id == opts.gog and achievements.schema_entries(appid) or nil
			end, force == true)
			if res.changed then
				achievements.forget()
			end
			return { ok = res.ok, epic = res.gog, busy = res.busy, changed = res.changed, none = res.none, reason = res.reason }
		end
		if not opts.epic then
			if not find_shortcut(steamid3, shortcut_appid) then
				return { ok = false } -- just added, not on disk yet: no answer, so it is asked again
			end
			return { ok = true, epic = false }
		end
		local res = require("epicach").refresh(opts.epic, function()
			return achievements.schema_entries(appid)
		end, force == true)
		if res.changed then
			achievements.forget() -- the unlocks may come from a place that was empty at the last look
		end
		return res
	end)
	if not ok then
		logger:warn("epic_achievements " .. tostring(appid) .. ": " .. tostring(r))
		return json.encode({ ok = false, epic = true })
	end
	return json.encode(r)
end

--- Background pass: remembers every achievement description of a matched game (see achievements.remember_game).
---@ffi
---@param appid number the real Steam AppID
---@param shortcut_appid number|nil
---@param steamid3 string|nil
---@return string json { ok: boolean, steam?: number, game?: number, known?: number }
function remember_achievements(appid, shortcut_appid, steamid3)
	local ok, r = pcall(achievements.remember_game, appid, ach_options(appid, shortcut_appid, steamid3))
	if not ok then
		logger:warn("remember_achievements " .. tostring(appid) .. ": " .. tostring(r))
		return json.encode({ ok = false })
	end
	r.ok = true
	return json.encode(r)
end

--- Unlocked achievement ids of a matched game, for the unlock-notification watcher (polled every few seconds while
--- the game runs). Re-reads only the save found before; the first call, when none is known yet, does the full search.
---@ffi
---@param appid number the real Steam AppID
---@param shortcut_appid number|nil
---@param steamid3 string|nil
---@return string json { ok: boolean, found: boolean, path?: string, source?: string, ids?: { id: string, time?: number }[] }
function get_achievement_digest(appid, shortcut_appid, steamid3)
	local copy = copy_of[tostring(shortcut_appid)]
	local ok, result = true, nil
	if copy then
		ok, result = pcall(achievements.digest, appid, nil, copy)
	end
	if ok and result == nil then
		ok, result = pcall(achievements.digest, appid, ach_options(appid, shortcut_appid, steamid3))
	end
	if not ok then
		logger:error("get_achievement_digest failed: " .. tostring(result))
		return json.encode({ ok = false, found = false })
	end
	result.ok = true
	return json.encode(result)
end

--- Run diagnostics: two copies of one game keep their unlocks apart.
---@ffi
---@param loose boolean the split switched off (has to be noticed)
---@return string json { bad?: string[], error?: string }
function ach_copies_probe(loose)
	local ok, r = pcall(achievements.probe_copies, loose == true)
	return json.encode(ok and { ok = #r == 0, bad = r } or { ok = false, error = tostring(r) })
end

--- Run diagnostics: every kind of unlock file, on made-up texts.
---@ffi
---@param loose boolean one of them not understood (has to be noticed)
---@return string json { bad?: string[], tried?: number, error?: string }
function ach_files_probe(loose)
	local ok, bad, tried = pcall(require("achfiles").probe, loose == true)
	return json.encode(ok and { ok = #bad == 0, bad = bad, tried = tried } or { ok = false, error = tostring(bad) })
end

--- Run diagnostics: the rules for unlocks read from a GOG account, on made-up answers.
---@ffi
---@param loose boolean one of them broken on purpose (has to be noticed)
---@return string json { bad: string[], error?: string }
function gog_unlocks_probe(loose)
	local gogach = require("gogach")
	local real = gogach.merge
	if loose == true then
		gogach.merge = function(_, ...) return real(nil, ...) end
	end
	local ok, r = pcall(gogach.probe)
	gogach.merge = real
	return json.encode(ok and r or { bad = {}, error = tostring(r) })
end

--- Friends from the signed-in Xbox or Epic account who played the game (read only).
---@ffi
---@param who string "xbox" | "epic"
---@param appid number the Steam game
---@param sandbox string Epic's own id of the game when it is known, else ""
---@param online boolean false: do not look the game up
---@return string json { ok, people?, more?, why? }
function store_friends(who, appid, sandbox, online)
	local ok, r = pcall(function()
		return require("storefriends").of(who, string.format("%d", appid), sandbox ~= "" and sandbox or nil, online)
	end)
	if ok then
		return json.encode(r)
	end
	logger:warn("[friends] " .. tostring(who) .. " failed: " .. tostring(r):sub(1, 200))
	return json.encode({ ok = false, why = "refused" })
end

--- Run diagnostics: other launchers connected to GOG Galaxy or shown in Epic's launcher, on made-up entries.
---@ffi
---@param loose boolean one of the rules broken on purpose (has to be noticed)
---@return string json { bad: string[], error?: string }
function store_connect_probe(loose)
	local ok, r, why = pcall(require("galaxy").probe, loose == true)
	local bad = ok and r or {}
	local foreign = require("stores").foreign_folder
	for path, want in pairs({ ["D:\\Steam\\steamapps\\common\\Game"] = true, ["C:/XboxGames/Game/Content"] = true, ["D:\\Epic Games\\Game"] = false, ["D:\\steamapps common\\Game"] = false }) do
		if foreign(path) ~= want then
			bad[#bad + 1] = "Epic's list: " .. path
		end
	end
	return json.encode({ bad = bad, error = not ok and tostring(r) or not r and tostring(why) or nil })
end

--- The other stores the signed-in accounts own this Steam game on (reads the kept lists; asks GOG's games database which game it is).
---@ffi
---@param appid number the Steam game
---@param online boolean false: do not look the game up
---@return string json { ok, on?: { store, id, title?, page? }[] }
function owned_on(appid, online)
	local ok, r = pcall(function()
		return require("ownedon").of(string.format("%d", appid), online)
	end)
	if ok then
		return json.encode(r)
	end
	logger:warn("[ownedon] failed: " .. tostring(r):sub(1, 200))
	return json.encode({ ok = false })
end

--- The lists of owned games changed: read again for the next page.
---@ffi
---@return string json { ok }
function owned_on_fresh()
	require("ownedon").fresh()
	return json.encode({ ok = true })
end

--- Run diagnostics: which game on another store is this one, on made-up games.
---@ffi
---@param loose boolean one of the rules broken on purpose (has to be noticed)
---@return string json { bad: string[], error?: string }
function owned_on_probe(loose)
	local ok, r = pcall(require("ownedon").probe, loose == true)
	return json.encode({ bad = ok and r or {}, error = not ok and tostring(r) or nil })
end

--- Run diagnostics: the rules for friends of other stores, on made-up answers.
---@ffi
---@param loose boolean one of them broken on purpose (has to be noticed)
---@return string json { bad: string[], error?: string }
function store_friends_probe(loose)
	local ok, r = pcall(require("storefriends").probe, loose == true)
	return json.encode({ bad = ok and r or {}, error = not ok and tostring(r) or nil })
end

--- Every achievement save found for a game (several emulators / old copies can each have one), most unlocks first.
---@ffi
---@param appid number the real Steam AppID
---@param shortcut_appid number|nil
---@param steamid3 string|nil
---@return string json { ok: boolean, items: { path: string, source: string, earned: number }[] }
function list_achievement_locations(appid, shortcut_appid, steamid3)
	local opts = ach_options(appid, shortcut_appid, steamid3)
	opts.custom = nil -- the point is to show what exists, whatever is chosen now
	local ok, items = pcall(achievements.locations, appid, opts)
	if not ok then
		logger:error("list_achievement_locations failed: " .. tostring(items))
		return json.encode({ ok = false, items = {} })
	end
	return json.encode({ ok = true, items = items })
end

--- Whether the live emulator of a non-Steam game is set up so unlocks land where this plugin reads them (DLL, achievement list, save path, save file).
---@ffi
---@param appid number the REAL Steam AppID the shortcut was matched to
---@param shortcut_appid number|nil
---@param game_dir string the game's folder
---@param steamid3 string|nil
---@return string json { ok: boolean, found: boolean, family?: string, rel?: string, state?: string, target?: table, earned?: number, elsewhere?: table, checks?: table[] }
function get_save_status(appid, shortcut_appid, game_dir, steamid3)
	local opts = ach_options(appid, shortcut_appid, steamid3)
	opts.custom = nil
	local ok, r = pcall(achievements.save_status, tostring(game_dir or ""), appid, opts)
	if not ok then
		logger:error("get_save_status failed: " .. tostring(r))
		return json.encode({ ok = false, found = false })
	end
	return json.encode(r)
end

--- Copies the unlocks an old emulator left in another folder into the save file the live gbe_fork emulator reads (never overwrites a save file).
---@ffi
---@param appid number the REAL Steam AppID the shortcut was matched to
---@param shortcut_appid number|nil
---@param game_dir string the game's folder
---@param steamid3 string|nil
---@return string json { ok: boolean, count?: number, error?: string }
function emu_carry_unlocks(appid, shortcut_appid, game_dir, steamid3)
	local opts = ach_options(appid, shortcut_appid, steamid3)
	opts.custom = nil
	local ok, r = pcall(achievements.carry_over, tostring(game_dir or ""), appid, opts)
	if not ok then
		logger:error("emu_carry_unlocks failed: " .. tostring(r))
		return json.encode({ ok = false, error = "That did not work: " .. tostring(r) })
	end
	return json.encode(r)
end

--- Folders worth opening for a game: where its save files live (PCGamingWiki, only paths that exist on this PC) plus the
--- achievement emulator save folders found for it. Native Steam games pass their own AppID, matched non-Steam games the
--- AppID they are matched to.
---@ffi
---@param appid number the real Steam AppID (0 when unknown)
---@param shortcut_appid number|nil
---@param steamid3 string|nil
---@param game_dir string|nil the game's install folder (for paths relative to it)
---@param hints string|nil json { names?: string[], exe?: string }: what the game is called here (folder-name guesses)
---@return string json { ok: boolean, items: { path: string, kind: string, source: string }[], page?: string }
function find_save_locations(appid, shortcut_appid, steamid3, game_dir, hints)
	local items, page = {}, nil
	appid = tonumber(appid) or 0
	local okh, h = pcall(json.decode, hints and hints ~= "" and hints or "{}")
	h = okh and type(h) == "table" and h or {}
	local ok, found, wiki_page = pcall(savedata.find, appid, { game_dir = game_dir ~= "" and game_dir or nil, steam_dir = millennium.steam_path(), names = h.names, exe = h.exe })
	if ok then
		items, page = found or {}, wiki_page
	else
		logger:error("find_save_locations failed: " .. tostring(found))
	end
	if appid > 0 and shortcut_appid and tonumber(shortcut_appid) and tonumber(shortcut_appid) ~= 0 then
		local opts = ach_options(appid, shortcut_appid, steamid3)
		opts.custom = nil
		local ok2, locs = pcall(achievements.locations, appid, opts)
		if ok2 then
			local seen = {}
			for _, it in ipairs(items) do
				seen[it.path:lower()] = true
			end
			for _, l in ipairs(locs or {}) do
				local dir = tostring(l.path):gsub("\\", "/"):gsub("/[^/]*$", "")
				-- (unlocks read from an account or from Galaxy's database are not a folder of saves)
				if not l.no_folder and dir ~= "" and not seen[dir:lower()] then
					seen[dir:lower()] = true
					table.insert(items, { path = dir, kind = "folder", source = "Achievements (" .. tostring(l.source) .. ")" })
				end
			end
		end
	end
	return json.encode({ ok = true, items = items, page = page })
end

--- Where achievements are looked for besides the built-in locations.
---@ffi
---@return string json { ok: boolean, folders: string[], games: table<string,string> }
function get_achievement_config()
	return json.encode({ ok = true, folders = ach_prefs:get("folders", {}), games = ach_prefs:get("games", {}) })
end

--- Sets (or, with an empty path, clears) the achievement save location for one game: a file or a folder.
---@ffi
---@param appid number the real Steam AppID
---@param path string
---@param shortcut_appid number|nil a copy from a store keeps a location of its own
---@param steamid3 string|nil
---@return string json { ok: boolean }
function set_achievement_path(appid, path, shortcut_appid, steamid3)
	local key = ach_key(appid, ach_options(appid, shortcut_appid, steamid3).copy)
	local games = ach_prefs:get("games", {})
	path = tostring(path or ""):gsub('^%s*"?', ""):gsub('"?%s*$', "")
	if path == "" then
		games[key] = nil
	else
		games[key] = path
	end
	ach_prefs:set("games", games)
	achievements.forget()
	return json.encode({ ok = true })
end

--- Replaces the list of extra folders searched for every game (newline-separated).
---@ffi
---@param folders_text string
---@return string json { ok: boolean, folders: string[] }
function set_achievement_folders(folders_text)
	local list = {}
	for line in tostring(folders_text or ""):gmatch("[^\r\n]+") do
		local p = line:gsub('^%s*"?', ""):gsub('"?%s*$', "")
		if p ~= "" then
			table.insert(list, p)
		end
	end
	ach_prefs:set("folders", list)
	achievements.forget()
	return json.encode({ ok = true, folders = list })
end

-- --------------------------------------------------------------------------
-- Is a non-Steam game still installed? Steam doesn't know (shortcuts always
-- look installed), so check that the shortcut's exe is still on disk.
-- --------------------------------------------------------------------------

--- A drive that isn't connected makes every game on it look "uninstalled"; those must not be greyed out.
--- (os.rename onto itself is a cheap existence probe; only a plain "no such file" counts as offline.)
local function drive_online(drives, letter)
	if drives[letter] == nil then
		local ok, err = os.rename(letter .. ":/", letter .. ":/")
		drives[letter] = ok and true or not (type(err) == "string" and err:find("No such file", 1, true))
	end
	return drives[letter]
end

local function exe_missing(exe, drives, offline, opts)
	exe = tostring(exe or "")
	-- a console game is its game file: gone, or on a drive that is not there, and the emulator has nothing to start
	local rom = opts and require("console").rom_of(exe, opts)
	if rom then
		if not drive_online(drives, rom:sub(1, 1):upper()) or require("text").file_here(rom) == false then
			return true
		end
	end
	local quoted = exe:match('^%s*"([^"]*)"') or exe:match("^%s*(%a:.-%.[eE][xX][eE])%s+%S") -- (with its options behind it)
	if opts and (quoted or exe):match("^%s*$") then
		return true -- a shortcut that starts nothing
	end
	local path = (quoted or exe):gsub("^%s+", ""):gsub("%s+$", "")
	path = path:gsub("%%([%w_]+)%%", function(name)
		return os.getenv(name) or ("%" .. name .. "%")
	end)
	-- only judge plain local absolute paths: bare commands, URLs, UNC shares and the
	-- sandboxed WindowsApps folder can't be checked reliably, so they count as present
	if not path:match("^%a:[/\\]") or path:lower():find("windowsapps", 1, true) then
		return false
	end
	local letter = path:sub(1, 1):upper()
	if not drive_online(drives, letter) then
		offline[letter] = true
		return false
	end
	return require("text").file_here(path) == false -- not io.open: it cannot open a path with accented letters
end

--- Shortcut appids (unsigned, as the library uses them) whose exe no longer exists -- ONE SLICE at a time.
--- Checking ~600 exes can take a minute on cold / slow disks, and a long backend call stalls Steam's UI while
--- it runs, so the frontend walks the list in small slices (`offset`, `limit`) and yields between them.
---@ffi
---@param steamid3 string
---@param offset number first entry of the slice (0-based; entries are ordered by appid)
---@param limit number slice length
---@return string json { ok: boolean, total?: number, next?: number, missing?: number[], offline?: string[], error?: string }
function get_shortcut_install_status(steamid3, offset, limit)
	local path = millennium.steam_path() .. "/userdata/" .. tostring(steamid3) .. "/config/shortcuts.vdf"
	local f = io.open(path, "rb")
	if not f then
		return json.encode({ ok = false, error = "could not open " .. path })
	end
	local bytes = f:read("*a")
	f:close()
	local entries, err = vdf.parse_shortcuts(bytes)
	if not entries then
		return json.encode({ ok = false, error = err })
	end
	table.sort(entries, function(a, b)
		return (a.appid or 0) < (b.appid or 0)
	end)
	offset = tonumber(offset) or 0
	limit = tonumber(limit) or 10
	local missing, drives, offline_set = {}, {}, {}
	local last = math.min(#entries, offset + limit)
	for i = offset + 1, last do
		local e = entries[i]
		if e.appid and exe_missing(e.Exe or e.exe, drives, offline_set, e.LaunchOptions or e.launchoptions or "") then
			table.insert(missing, e.appid)
		end
	end
	local offline = {}
	for letter in pairs(offline_set) do
		table.insert(offline, letter .. ":")
	end
	table.sort(offline)
	return json.encode({ ok = true, total = #entries, next = last < #entries and last or nil, missing = missing, offline = offline })
end

--- Re-checks ONE shortcut's exe (used when its page is opened; the full scan is slow).
---@ffi
---@param steamid3 string
---@param shortcut_appid number
---@return string json { ok: boolean, found?: boolean, missing?: boolean }
function check_shortcut_install(steamid3, shortcut_appid)
	local e = find_shortcut(steamid3, shortcut_appid)
	if not e then
		return json.encode({ ok = true, found = false })
	end
	local offline = {}
	return json.encode({ ok = true, found = true, missing = exe_missing(e.Exe or e.exe, {}, offline, e.LaunchOptions or e.launchoptions or "") })
end

--- Run diagnostics: a made-up program with letters of several alphabets in its name is judged like a real shortcut's, there and then gone.
---@ffi
---@return string json { ok: boolean, name?: string, there?: boolean, gone?: boolean, state?: string, error?: string }
function install_probe_names()
	local text = require("text")
	local plain, name = paths.data("probe-install.tmp"), "Acci\195\179n \227\130\178\227\131\188\227\131\160.exe"
	local exe = paths.data(name)
	text.rename(exe, plain) -- left over from a run that was cut off
	local f = io.open(plain, "wb")
	if not f then
		return json.encode({ ok = false, error = "could not write in the plugin's data folder" })
	end
	f:write("probe")
	f:close()
	if not text.rename(plain, exe) then
		os.remove(plain)
		return json.encode({ ok = false, error = "the test file could not be given its name" })
	end
	local ok, there, state = pcall(function()
		return not exe_missing('"' .. exe .. '"', {}, {}), require("itch").file_state(exe).state
	end)
	local back = text.rename(exe, plain)
	os.remove(plain)
	if not ok or not back then
		return json.encode({ ok = false, error = ok and "the test file could not be removed" or text.to_utf8(tostring(there)) })
	end
	return json.encode({ ok = true, name = name, there = there, state = state, gone = exe_missing('"' .. exe .. '"', {}, {}) })
end

--- Run diagnostics: ordinary mistakes inside a pcall come back as errors (backend/safeerrors.lua). Without that guard they would end the
--- backend, so then nothing is tried.
---@ffi
---@return string json { ok: boolean, on: boolean, missed?: string[] }
function mistake_probe()
	local guard = package.loaded.safeerrors -- as main.lua left it: not loaded here, that would switch it on
	if not guard or not guard.on then
		return json.encode({ ok = true, on = false })
	end
	local none, missed = nil, {}
	for what, fn in pairs({
		index = function() return none.x end,
		call = function() return none() end,
		join = function() return "a" .. none end,
		add = function() return none + 1 end,
		length = function() return #none end,
	}) do
		local ok, why = pcall(fn)
		if ok or not tostring(why):find("attempt to", 1, true) then
			missed[#missed + 1] = what
		end
	end
	return json.encode({ ok = true, on = true, missed = #missed > 0 and missed or nil })
end

--- Run diagnostics: the ways the plugin's features reach files (write, read, list, rename, delete), tried in a folder with accented letters,
--- then with a Japanese file name in it. `bad` names what did not work.
---@ffi
---@return string json { ok: boolean, bad?: string[], error?: string }
function path_probe()
	local text = require("text")
	local okf, fs = pcall(require, "fs")
	if not okf then
		return json.encode({ ok = false, error = "no fs module" })
	end
	local dir = paths.data("probe-path \195\177\195\169")
	local a, b, jp = dir .. "/Acci\195\179n.txt", dir .. "/\195\156ber.txt", dir .. "/\227\130\178\227\131\188\227\131\160.txt"
	for _, p in ipairs({ a, b, jp }) do
		text.remove(p) -- left over from a run that was cut off
	end
	local bad = {}
	local function expect(what, fn)
		local ok, r = pcall(fn)
		if not ok or not r then
			bad[#bad + 1] = what
		end
	end
	local function content(p)
		local f = io.open(p, "rb")
		local s = f and f:read("*a")
		if f then
			f:close()
		end
		return s
	end
	local function listed(name)
		for _, e in ipairs(fs.list(dir) or {}) do
			if text.to_utf8(tostring(e.name)) == name then
				return e
			end
		end
	end
	expect("make a folder", function()
		fs.create_directories(dir)
		return text.attributes(dir) and fs.is_directory(dir)
	end)
	expect("write", function()
		local f = io.open(a, "wb")
		f:write("probe")
		f:close()
		return text.file_here(a)
	end)
	expect("read", function() return content(a) == "probe" end)
	expect("exists", function() return fs.exists(a) and not fs.exists(b) end)
	expect("date", function() return (tonumber(fs.last_write_time(a)) or 0) > 0 end)
	expect("read a listed file", function()
		local e = listed("Acci\195\179n.txt")
		return content(dir .. "/" .. e.name) == "probe" and content(e.path) == "probe"
	end)
	expect("rename", function() return os.rename(a, b) and text.file_here(b) and not text.file_here(a) end)
	expect("list a folder with a Japanese name in it", function()
		return text.rename(b, jp) and fs.exists(jp) and listed("\227\130\178\227\131\188\227\131\160.txt")
	end)
	expect("open a file with a Japanese name", function()
		local f = io.open(jp, "rb")
		local size, _, first, rest = f:seek("end"), f:seek("set", 0), f:read(2), f:read("*a")
		f:close()
		return size == 5 and first == "pr" and rest == "obe" and io.open(jp .. "x", "rb") == nil
	end)
	expect("write a file with a Japanese name", function()
		local f = io.open(jp, "wb")
		f:write("one\ntwo")
		f:close()
		f = io.open(jp, "rb")
		local l1, l2, l3 = f:read("*l"), f:read("*l"), f:read("*l")
		f:close()
		return l1 == "one" and l2 == "two" and l3 == nil
	end)
	expect("date, rename back (Japanese name)", function()
		return math.abs((tonumber(fs.last_write_time(jp)) or 0) - os.time()) < 600 and os.rename(jp, b) and text.file_here(b)
	end)
	text.rename(jp, b)
	expect("delete", function()
		os.remove(b)
		return text.attributes(b) == false
	end)
	expect("compare titles", function()
		return text.letters("Civil\195\173zame: Esta Jorge\226\132\162") == "civilizameestajorge" and text.letters("POK\195\137MON") == "pokemon"
			and text.letters("\227\130\178") ~= ""
	end)
	-- what came out, byte by byte: one PC (Spanish Windows 11) failed the check above and the report could not say why
	local seen = {}
	for _, t in ipairs({ "Civil\195\173zame: Esta Jorge\226\132\162", "POK\195\137MON", "\227\130\178" }) do
		local ok, r = pcall(text.letters, t)
		seen[#seen + 1] = (tostring(r):gsub("[^%w]", function(c)
			return "<" .. c:byte() .. ">"
		end))
	end
	os.remove(a)
	text.remove_folder(dir)
	if text.attributes(dir) then
		bad[#bad + 1] = "remove the test folder"
	end
	return json.encode({ ok = true, bad = #bad > 0 and bad or nil, letters = seen })
end

local ok_fs, fs = pcall(require, "fs") -- a missing module must not take the whole backend down
local SOUNDS_DIR = paths.data("custom_sounds")
local SOUND_EXTS = { mp3 = true, wav = true, ogg = true, oga = true, m4a = true, flac = true, aac = true }

--- The audio files in the plugin's `custom_sounds` folder (created when missing): what the notification sound list shows.
---@ffi
---@return string json { ok: boolean, dir: string, files: {name:string, size:number}[], error?: string }
function list_custom_sounds()
	local files = {}
	local ok, err = pcall(function()
		if not fs.exists(SOUNDS_DIR) then
			fs.create_directories(SOUNDS_DIR)
		end
		for _, e in ipairs(fs.list(SOUNDS_DIR) or {}) do
			local ext = e.is_file and tostring(e.name):match("%.(%w+)$")
			if ext and SOUND_EXTS[ext:lower()] then
				table.insert(files, { name = tostring(e.name), size = tonumber(e.size) or 0 })
			end
		end
	end)
	table.sort(files, function(a, b)
		return a.name:lower() < b.name:lower()
	end)
	return json.encode({ ok = ok, dir = SOUNDS_DIR, files = files, error = (not ok) and tostring(err) or nil })
end

--- The folder with the user's own overlay pictures (made when it is missing) and the PNGs in it (overlays.ts). Read-only apart from the folder.
---@ffi
---@return string json { ok: boolean, path: string, files: string[] }
function overlay_folder()
	local dir = paths.DATA .. "/overlays"
	local files = {}
	local ok, entries = pcall(function()
		if not fs.exists(dir) then
			fs.create_directories(dir)
		end
		return fs.list(dir)
	end)
	for _, e in ipairs(ok and type(entries) == "table" and entries or {}) do
		local name = tostring(e.name)
		if name:lower():match("%.png$") then
			files[#files + 1] = name
		end
	end
	table.sort(files)
	return json.encode({ ok = ok, path = dir, files = files })
end

--- Reads a picture file (png / jpg, up to 2 MB) as base64 for a preview (the emulator profile's avatar). Read-only.
---@ffi
---@param path string
---@return string json { ok: boolean, mime?: string, b64?: string, size?: number, error?: string }
function read_picture_file(path)
	path = tostring(path or ""):gsub('^%s*"?', ""):gsub('"?%s*$', "")
	local ext = path:match("%.(%w+)$")
	local mime = ext and ({ png = "image/png", jpg = "image/jpeg", jpeg = "image/jpeg" })[ext:lower()]
	if not mime or not path:find("^%a:[/\\]") then
		return json.encode({ ok = false, error = "Use a PNG or JPEG file." })
	end
	local f = io.open(path, "rb")
	if not f then
		return json.encode({ ok = false, error = "File not found." })
	end
	local size = f:seek("end")
	if not size or size > 2097152 then
		f:close()
		return json.encode({ ok = false, error = "Too large (limit 2 MB)." })
	end
	f:seek("set", 0)
	local data = f:read("*a")
	f:close()
	return json.encode({ ok = true, mime = mime, b64 = base64.encode(data), size = size })
end

--- Reads a short audio file (mp3 / wav / ogg / m4a / flac, up to 1.5 MB) for the achievement toast's custom sound
--- and returns it base64-encoded so the frontend can play it from a data URL. Read-only.
---@ffi
---@param path string
---@return string json { ok: boolean, mime?: string, b64?: string, size?: number, error?: string }
function read_sound_file(path)
	path = tostring(path or ""):gsub('^%s*"?', ""):gsub('"?%s*$', "")
	if not path:find("[/\\]") then
		path = SOUNDS_DIR .. "/" .. path -- a bare file name = a file in the custom_sounds folder
	end
	local ext = path:match("%.(%w+)$")
	local mimes = { mp3 = "audio/mpeg", wav = "audio/wav", ogg = "audio/ogg", oga = "audio/ogg", m4a = "audio/mp4", flac = "audio/flac", aac = "audio/aac" }
	local mime = ext and mimes[ext:lower()]
	if not mime then
		return json.encode({ ok = false, error = "Use an mp3, wav, ogg, m4a or flac file." })
	end
	local f = io.open(path, "rb")
	if not f then
		return json.encode({ ok = false, error = "File not found." })
	end
	local size = f:seek("end")
	if not size or size > 1572864 then
		f:close()
		return json.encode({ ok = false, error = "Too large (limit 1.5 MB)." })
	end
	f:seek("set", 0)
	local data = f:read("*a")
	f:close()
	return json.encode({ ok = true, mime = mime, b64 = base64.encode(data), size = size })
end

-- --------------------------------------------------------------------------
-- Game artwork (see artwork.lua)
-- --------------------------------------------------------------------------

--- Which artwork slots of a game hold custom art right now (never changes anything).
---@ffi
---@param steamid3 string
---@param appid number the game's AppID (a shortcut's own id for non-Steam games)
---@return string json { ok: boolean, slots: { capsule?: string, wide?: string, hero?: string, logo?: string, icon?: string } }
function art_state(steamid3, appid)
	local ok, slots = pcall(artwork.state, steamid3, appid)
	slots = ok and slots or {}
	-- a shortcut whose `icon` field is filled has had an icon chosen (Steam's Properties dialog, SetShortcutIcon, another tool)
	local sc = find_shortcut(steamid3, appid)
	local icon = sc and tostring(sc.icon or sc.Icon or "")
	if icon and icon ~= "" and not slots.icon then
		slots.icon = (icon:gsub('^"', ""):gsub('"$', ""))
	end
	return json.encode({ ok = ok, slots = slots })
end

--- Sizes of a game's custom art files, by slot.
---@ffi
---@param steamid3 string
---@param appid number
---@return string json { ok: boolean, sizes: { capsule?: number, wide?: number, hero?: number, logo?: number, icon?: number } }
function art_sizes(steamid3, appid)
	local ok, sizes = pcall(artwork.sizes, steamid3, appid)
	return json.encode({ ok = ok, sizes = ok and sizes or {} })
end

--- Keeps a copy of a custom art file in the plugin folder (art_originals) before it is replaced by a lighter copy.
---@ffi
---@param steamid3 string
---@param name string the file name in the grid folder
---@param every boolean keep this one too when an older copy of the same name exists
---@return string json { ok: boolean, path?: string }
function art_keep_original(steamid3, name, every)
	local ok, path = pcall(artwork.keep_original, steamid3, name, every == true)
	return json.encode({ ok = ok and path ~= nil, path = ok and path or nil })
end

--- The official icon of a Steam game: where to fetch it and where Steam's browser can show it.
---@ffi
---@param appid number the real Steam AppID
---@return string json { ok: boolean, fetch?: string, show?: string }
function art_icon_url(appid)
	local ok, r = pcall(artwork.icon_url, appid)
	if not ok or not r then
		return json.encode({ ok = false })
	end
	return json.encode({ ok = true, fetch = r.fetch, show = r.show })
end

--- A picture from Steam's own image servers, base64 (used for the icon, which the library window cannot fetch itself).
---@ffi
---@param url string
---@return string json { ok: boolean, b64?: string, ext?: string, error?: string }
function art_fetch(url)
	local ok, r, err = pcall(artwork.fetch, url)
	if not ok then
		logger:error("art_fetch failed: " .. tostring(r))
		return json.encode({ ok = false, error = "Download failed." })
	end
	if not r then
		return json.encode({ ok = false, error = err })
	end
	return json.encode({ ok = true, b64 = r.b64, ext = r.ext })
end

--- One 3 MiB part of a big picture (animated SteamGridDB art), base64; the frontend asks part 0, 1, ... until `parts` are in and joins them.
---@ffi
---@param url string
---@param part number
---@return string json { ok: boolean, b64?: string, ext?: string, parts?: number, size?: number, error?: string }
function art_fetch_part(url, part)
	local ok, r, err = pcall(artwork.fetch_part, tostring(url), part)
	if not ok then
		logger:error("art_fetch_part failed: " .. tostring(r))
		return json.encode({ ok = false, error = "Download failed." })
	end
	if not r then
		return json.encode({ ok = false, error = err })
	end
	return json.encode({ ok = true, b64 = r.b64, ext = r.ext, parts = r.parts, size = r.size })
end

--- Downloads the official icon of a Steam game to a file in the plugin folder (for SteamClient.Apps.SetShortcutIcon).
---@ffi
---@param appid number the real Steam AppID
---@return string json { ok: boolean, path?: string, error?: string }
function art_icon_file(appid)
	local ok, path, err = pcall(artwork.icon_file, appid)
	if not ok then
		logger:error("art_icon_file failed: " .. tostring(path))
		return json.encode({ ok = false, error = "Download failed." })
	end
	if not path then
		return json.encode({ ok = false, error = err })
	end
	return json.encode({ ok = true, path = path })
end


--- Sets a custom icon on a real Steam game (see steamicon.lua: the original files are backed up first).
---@ffi
---@param steamid3 string
---@param appid number
---@param jpg string base64 JPEG
---@param png string base64 PNG
---@param icon_hash string the app overview's icon_hash (names the file Steam shows)
---@return string json { ok: boolean, written?: number, error?: string }
function steam_icon_set(steamid3, appid, jpg, png, icon_hash)
	local ok, done, err, written = pcall(require("steamicon").set, steamid3, appid, jpg, png, icon_hash)
	if not ok then
		logger:error("steam_icon_set failed: " .. tostring(done))
		return json.encode({ ok = false, error = "Could not set the icon." })
	end
	return json.encode({ ok = done, error = err, written = written })
end

--- Puts a Steam game's own icon files back.
---@ffi
---@param appid number
---@return string json { ok: boolean, restored?: number, error?: string }
function steam_icon_reset(appid)
	local ok, done, err, restored = pcall(require("steamicon").reset, appid)
	if not ok then
		logger:error("steam_icon_reset failed: " .. tostring(done))
		return json.encode({ ok = false, error = "Could not restore the icon." })
	end
	return json.encode({ ok = done, error = err, restored = restored })
end

--- Has this plugin changed the icon of a Steam game (is there something to restore)?
---@ffi
---@param appid number
---@return string json { ok: boolean, changed: boolean }
function steam_icon_state(appid)
	local ok, changed = pcall(require("steamicon").changed, appid)
	return json.encode({ ok = ok, changed = ok and changed or false })
end

--- SteamGridDB API call (read endpoints only; the key is the user's own, kept in the frontend).
---@ffi
---@param endpoint string e.g. "grids/steam/1782120?dimensions=600x900"
---@param key string
---@return string json { ok: boolean, status?: number, body?: string, error?: string }
function sgdb_call(endpoint, key)
	local ok, r = pcall(sgdb.call, tostring(endpoint), tostring(key))
	if not ok then
		logger:error("sgdb_call failed: " .. tostring(r))
		return json.encode({ ok = false, error = "SteamGridDB call failed." })
	end
	return json.encode(r)
end

--- SteamGridDB without an API key (the website's public API): "autocomplete" <term>, "assets" <json body>, "steam" <appid>.
---@ffi
---@param op string
---@param arg string
---@return string json { ok: boolean, status?: number, body?: string, error?: string }
function sgdb_public(op, arg)
	local ok, r = pcall(sgdb.public, tostring(op), tostring(arg))
	if not ok then
		logger:error("sgdb_public failed: " .. tostring(r))
		return json.encode({ ok = false, error = "SteamGridDB call failed." })
	end
	return json.encode(r)
end

--- A SteamGridDB picture downloaded to a file in the plugin folder (for SteamClient.Apps.SetShortcutIcon).
---@ffi
---@param url string
---@return string json { ok: boolean, path?: string, error?: string }
function sgdb_icon_file(url)
	local ok, path, err = pcall(artwork.sgdb_file, tostring(url))
	if not ok or not path then
		return json.encode({ ok = false, error = (ok and err) or "Download failed." })
	end
	return json.encode({ ok = true, path = path })
end

-- --------------------------------------------------------------------------
-- Play time of non-Steam games (see playtime.lua)
-- --------------------------------------------------------------------------

--- Minutes forever / in the last two weeks and the last play time of every non-Steam game that has any.
---@ffi
---@return string json { ok: boolean, apps: table<string, { f: number, w: number, l: number }> }
function pt_all()
	local ok, apps = pcall(playtime.summary)
	if not ok then
		logger:error("pt_all failed: " .. tostring(apps))
		return json.encode({ ok = false, apps = {} })
	end
	return json.encode({ ok = true, apps = apps })
end

--- Raises the play time of imported GOG / Epic games to the store's own figure (Galaxy's database, Epic's playtime service) where higher.
---@ffi
---@return string json { ok, gog?, epic?, raised?, epic_why? } figures each store gave, games raised
function pt_inherit()
	local ok, r = pcall(function()
		return require("storetime").inherit()
	end)
	if not ok then
		logger:warn("pt_inherit failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false })
	end
	r.ok = true
	return json.encode(r)
end

--- A game started / is still running / quit (`kind` = launch | heartbeat | quit; `iid` = this run).
---@ffi
---@param appid string shortcut appid (digits)
---@param kind string
---@param iid string
---@return string json { ok: boolean }
function pt_event(appid, kind, iid)
	local ok, r = pcall(playtime.event, tostring(appid), tostring(kind), tostring(iid))
	return json.encode({ ok = ok and r == true })
end

--- Sets the total play time of a game.
---@ffi
---@param appid string
---@param minutes number
---@return string json { ok: boolean }
function pt_set(appid, minutes)
	local ok, r = pcall(playtime.set, tostring(appid), minutes)
	return json.encode({ ok = ok and r == true })
end

--- The names (and session counts) in the "Non-Steam Playtimes" plugin's file, for the import.
---@ffi
---@return string json { ok: boolean, names?: table<string, number> }
function pt_other_names()
	local ok, names = pcall(playtime.other_names)
	if not ok or not names then
		return json.encode({ ok = false })
	end
	return json.encode({ ok = true, names = names })
end

--- Imports what the other plugin recorded under `name` into `appid` (idempotent).
---@ffi
---@param appid string
---@param name string
---@return string json { ok: boolean, minutes?: number }
function pt_import(appid, name)
	local ok, minutes = pcall(playtime.import, tostring(appid), tostring(name))
	if not ok or not minutes then
		return json.encode({ ok = false })
	end
	return json.encode({ ok = true, minutes = minutes })
end

--- The version of a non-Steam game (exe version info unless it is the engine's, Unity's Application.version, a version file, the folder name).
---@ffi
---@param exe string path of the shortcut's exe
---@param folder string the shortcut's start folder ("" = the exe's folder)
---@return string json { ok: boolean, version?: string, source?: string, detail?: string, date?: number }
function get_game_version(exe, folder)
	local ok, r = pcall(gameversion.detect, tostring(exe), tostring(folder or ""))
	if not ok or not r then
		return json.encode({ ok = false })
	end
	return json.encode({ ok = true, version = r.version, source = r.source, detail = r.detail, date = r.date })
end

-- --------------------------------------------------------------------------
-- Which store a non-Steam shortcut came from (see stores.lua)
-- --------------------------------------------------------------------------

local stores = require("stores")

--- Which store a shortcut came from; cached per shortcut and read again when the shortcut or its folder changes.
---@ffi
---@param appid number the shortcut's appid
---@param exe string the shortcut's exe as Steam has it
---@param dir string its start folder
---@param options string its launch options
---@param force boolean read the files again whatever the cache says
---@return string json { ok: boolean, r?: { store?, name?, id?, title?, folder?, exe?, via?, sure?, reason?, stub?, launcher?, url? } }
function store_identify(appid, exe, dir, options, force)
	local ok, r = pcall(stores.identify, tostring(appid), tostring(exe or ""), tostring(dir or ""), tostring(options or ""), force == true)
	return json.encode({ ok = ok and not (type(r) == "table" and r.error), r = ok and r or nil })
end

--- Every cached store result, by shortcut appid.
---@ffi
---@return string json { ok: boolean, games: { [appid]: result } }
function store_cache()
	local ok, r = pcall(stores.all)
	return json.encode({ ok = ok, games = ok and r or {} })
end

--- Forgets the cached store results of shortcuts that are gone.
---@ffi
---@param ids string appids, comma separated
---@return string json { ok: boolean, removed: number }
function store_forget(ids)
	local ok, n = pcall(stores.forget, tostring(ids or ""))
	return json.encode({ ok = ok, removed = ok and n or 0 })
end

--- Title, store page and linked Steam appids for a GOG id or Epic app name (GOG's games database, api.gog.com), cached.
---@ffi
---@param store string "gog" | "epic"
---@param id string the store's id
---@param online boolean false: only what is cached (the user switched the lookup off)
---@return string json { ok: boolean, title?: string, url?: string, steam?: number[] }
function store_details(store, id, online)
	local ok, r = pcall(stores.details, tostring(store or ""), tostring(id or ""), online ~= false)
	return json.encode(ok and r or { ok = false })
end

--- Matches a shortcut to the Steam game its store id stands for (GOG id / Epic app name -> GOG's games database -> Steam appid), before
--- any guessing by name. Only a shortcut without a match: a match the user set, one already made, or an excluded shortcut is never touched.
---@ffi
---@param shortcut_appid number
---@param store string "gog" | "epic"
---@param id string the store's id (sure results only: the frontend checks)
---@param name string the shortcut's name (breaks a tie between several Steam games)
---@param online boolean false: only cached store details
---@return string json { ok: boolean, applied?: boolean, appid?: number, name?: string, why?: string }
function store_match(shortcut_appid, store, id, name, online)
	local key = tostring(shortcut_appid)
	local existing = overrides:get(key, nil)
	if type(existing) == "table" and (existing.appid or existing.source == "excluded" or existing.source == "manual") then
		return json.encode({ ok = true, applied = false, why = "kept" })
	end
	local ok, m, why = pcall(stores.steam_match, tostring(store or ""), tostring(id or ""), tostring(name or ""), online ~= false)
	if not ok then
		return json.encode({ ok = false, why = tostring(m) })
	end
	if not m then
		return json.encode({ ok = true, applied = false, why = why })
	end
	overrides:set(key, { appid = m.appid, source = "store id", confidence = 1, name = m.name, store = tostring(store) })
	return json.encode({ ok = true, applied = true, appid = m.appid, name = m.name })
end

local storepage = require("storepage")

--- Page facts for a game with no Steam match (description, developers, publishers, genres, release date, store pictures), kept on disk.
---@ffi
---@param store string "gog" | "epic" with an id; anything else = by title alone
---@param id string the store's id ("" for none)
---@param title string the game's title (PCGamingWiki is asked by it)
---@param online boolean false: only what is kept (the user switched the lookup off)
---@return string json { ok: boolean, name?, short_description?, developers?, publishers?, genres?, release_date?, images?, files?, sources?, url? }
function store_page(store, id, title, online)
	local ok, p = pcall(storepage.get, tostring(store or ""), tostring(id or ""), tostring(title or ""), online ~= false)
	if not ok then
		logger:warn("store_page failed: " .. tostring(p))
	end
	return json.encode(ok and p or { ok = false })
end

--- A kept store picture as base64, to set as the game's artwork when the user asks.
---@ffi
---@param path string a file from store_page's `files`
---@return string json { ok: boolean, b64?: string, ext?: string, error?: string }
function store_page_picture(path)
	local ok, r, err = pcall(storepage.picture, tostring(path or ""))
	if not ok or not r then
		return json.encode({ ok = false, error = ok and err or "Could not read the picture." })
	end
	return json.encode({ ok = true, b64 = r.b64, ext = r.ext })
end

-- --------------------------------------------------------------------------
-- Achievement emulators (see emulators.lua)
-- --------------------------------------------------------------------------

local function unquote(s)
	return (tostring(s or ""):gsub('^"', ""):gsub('"$', ""))
end

--- Every non-Steam shortcut with the folder to look in for emulator files.
---@ffi
---@param steamid3 string
---@return string json { ok: boolean, games?: { appid: number, name: string, dir: string, exe: string, icon: string }[] }
function emu_game_dirs(steamid3)
	local path = millennium.steam_path() .. "/userdata/" .. tostring(steamid3) .. "/config/shortcuts.vdf"
	local f = io.open(path, "rb")
	if not f then
		return json.encode({ ok = false, error = "could not open shortcuts.vdf" })
	end
	local bytes = f:read("*a")
	f:close()
	local entries = vdf.parse_shortcuts(bytes) or {}
	local games = {}
	for _, e in ipairs(entries) do
		local exe = launcher.real_exe(unquote(e.Exe or e.exe))
		local start = unquote(e.StartDir or e.startdir)
		local dir = start
		if dir == "" then
			dir = (exe:gsub("\\", "/"):match("^(.*)/[^/]*$")) or ""
		end
		games[#games + 1] = { appid = e.appid, name = e.AppName or e.appname or "", dir = dir, exe = exe, icon = unquote(e.icon or e.Icon) }
	end
	return json.encode({ ok = true, games = games })
end

--- Detects the emulator files in a batch of game folders. entries = [{ key, dir, appid?, exe }].
---@ffi
---@param entries_json string
---@return string json { ok: boolean, rows?: table[] }
function emu_scan(entries_json)
	local ok, entries = pcall(json.decode, entries_json)
	if not ok or type(entries) ~= "table" then
		return json.encode({ ok = false, error = "bad request" })
	end
	for _, e in ipairs(entries) do
		if e.exe and e.exe ~= "" then
			e.exe = launcher.real_exe(e.exe) -- the game, not gpe_launch.exe (a .NET AnyCPU file reads as 32-bit)
			e.exe_bits = emulators.pe_bits(e.exe)
		end
	end
	local ok2, rows = pcall(emulators.scan, entries)
	if not ok2 then
		logger:error("emu_scan: " .. tostring(rows))
		return json.encode({ ok = false, error = tostring(rows) })
	end
	return json.encode({ ok = true, rows = rows })
end

--- What a profile would change in one game folder (writes nothing).
---@ffi
---@param dir string
---@param profile_json string { username?, steamid?, accountid?, language?, overlay?, offline?, popups?, saves? }
---@param rel string|nil only the install at this relative folder
---@return string json { ok: boolean, plan?: table[] }
function emu_plan(dir, profile_json, rel)
	local ok, profile = pcall(json.decode, profile_json)
	if not ok or type(profile) ~= "table" then
		return json.encode({ ok = false, error = "bad profile" })
	end
	local ok2, plan = pcall(emulators.plan, dir, profile, (rel and rel ~= "") and rel or nil)
	if not ok2 then
		logger:error("emu_plan: " .. tostring(plan))
		return json.encode({ ok = false, error = tostring(plan) })
	end
	return json.encode({ ok = true, plan = plan })
end

--- Writes the avatar (see emu_set_avatar); returns the encoded JSON.
local function set_avatar_impl(settings_dir, mode, data)
	local bytes
	if mode == "steam" then
		local pic, why = artwork.profile_avatar(data)
		if not pic then
			return json.encode({ ok = false, error = tostring(why) })
		end
		bytes = base64.decode(pic.b64)
	elseif mode == "path" then
		local f = io.open(tostring(data), "rb")
		if not f then
			return json.encode({ ok = false, error = "could not open that file" })
		end
		bytes = f:read("*a")
		f:close()
	else
		bytes = base64.decode(data)
	end
	if not bytes or #bytes < 100 or #bytes > 2 * 1024 * 1024 then
		return json.encode({ ok = false, error = "the image is empty or larger than 2 MB" })
	end
	local is_png = bytes:sub(1, 4) == "\137PNG"
	local is_jpg = bytes:sub(1, 2) == "\255\216"
	if not (is_png or is_jpg) then
		return json.encode({ ok = false, error = "not a PNG or JPEG image" })
	end
	local target = tostring(settings_dir):gsub("\\", "/") .. "/account_avatar." .. (is_png and "png" or "jpg")
	local ok, good, err = pcall(emulators.put_file, target, bytes)
	if not ok then
		return json.encode({ ok = false, error = tostring(good) })
	end
	if good then
		pcall(emulators.note_avatar, settings_dir, mode == "steam" and "steam" or "file", #bytes)
		pcall(emulators.drop_other_avatar, settings_dir, "account_avatar." .. (is_png and "png" or "jpg"))
	end
	return json.encode({ ok = good and true or false, error = (not good) and tostring(err) or nil })
end

--- Writes changes returned by emu_plan (each file is backed up first).
---@ffi
---@param changes_json string
---@return string json { ok: boolean, written?: string[], failed?: table[] }
function emu_apply(changes_json)
	local ok, changes = pcall(json.decode, changes_json)
	if not ok or type(changes) ~= "table" then
		return json.encode({ ok = false, error = "bad request" })
	end
	-- avatar changes are pictures, not ini lines: written here (the picture is backed up by put_file), the rest goes to emulators.apply
	local rest, avatar_done, avatar_failed = {}, {}, {}
	for _, c in ipairs(changes) do
		if type(c) == "table" and c.kind == "avatar" then
			local okA, raw = pcall(set_avatar_impl, tostring(c.settings or ""), tostring(c.avatar_mode or ""), tostring(c.avatar_data or ""))
			local r = okA and select(2, pcall(json.decode, raw)) or nil
			if type(r) == "table" and r.ok then
				avatar_done[#avatar_done + 1] = tostring(c.path)
			else
				avatar_failed[#avatar_failed + 1] = { path = tostring(c.path), error = (type(r) == "table" and r.error) or tostring(raw) }
			end
		else
			rest[#rest + 1] = c
		end
	end
	changes = rest
	local ok2, res = pcall(emulators.apply, changes)
	if not ok2 then
		logger:error("emu_apply: " .. tostring(res))
		return json.encode({ ok = false, error = tostring(res) })
	end
	for _, p in ipairs(avatar_done) do
		res.written[#res.written + 1] = p
	end
	for _, f in ipairs(avatar_failed) do
		res.failed[#res.failed + 1] = f
	end
	res.ok = #res.failed == 0
	return json.encode(res)
end

---@ffi
---@param path string
---@return string json
function emu_read_file(path)
	local ok, res = pcall(emulators.read_file, path)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param path string
---@param dry boolean|nil
---@return string json
function emu_tidy(path, dry)
	local ok, res = pcall(emulators.tidy, path, dry and true or false)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param path string
---@return string json
function emu_restore(path)
	local ok, res = pcall(emulators.restore, path)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param dir string
---@return string json { ok: boolean, backups?: { path: string, name: string }[] }
function emu_backups(dir)
	local ok, res = pcall(emulators.backups, dir)
	return json.encode({ ok = ok, backups = ok and res or {}, error = (not ok) and tostring(res) or nil })
end

--- Sets the in-game avatar of a gbe install (steam_settings/account_avatar.jpg|png). `mode` "b64": data is base64 image data; "path": a file on disk; "steam": data is a SteamID64 whose public profile picture is used.
---@ffi
---@param settings_dir string the install's steam_settings folder
---@param mode string "b64" | "path" | "steam"
---@param data string
---@return string json
function emu_set_avatar(settings_dir, mode, data)
	return set_avatar_impl(settings_dir, mode, data)
end

--- The avatar a gbe install currently has (for the thumbnail on the card): { ok, exists, name?, size?, source?, mime?, b64? }.
---@ffi
---@param settings_dir string the install's steam_settings folder
---@return string json
function emu_avatar_info(settings_dir)
	local ok, r = pcall(emulators.avatar_info, tostring(settings_dir))
	if not ok or type(r) ~= "table" then
		return json.encode({ ok = false, exists = false })
	end
	local out = { ok = true, exists = r.exists, name = r.name, size = r.size, source = r.source }
	if r.bytes then
		out.mime = (r.name or ""):match("%.png$") and "image/png" or "image/jpeg"
		out.b64 = base64.encode(r.bytes)
	end
	return json.encode(out)
end

--- Removes the avatar of a gbe install (kept as .gpe-bak so Undo brings it back).
---@ffi
---@param settings_dir string the install's steam_settings folder
---@return string json { ok: boolean, removed?: number, kept?: number, error?: string }
function emu_remove_avatar(settings_dir)
	local ok, r = pcall(emulators.remove_avatar, tostring(settings_dir))
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

--- Writes steam_settings/achievements.json for a gbe install that has none, from Steam's public achievement list of the game.
---@ffi
---@param appid number the game's real Steam AppID
---@param settings_dir string the install's steam_settings folder
---@return string json { ok: boolean, count?: number, source?: string, error?: string }
function emu_add_achievements(appid, settings_dir)
	local ok, list, source = pcall(achievements.schema_entries, appid)
	if not ok then
		return json.encode({ ok = false, error = tostring(list) })
	end
	if not list or #list == 0 then
		return json.encode({ ok = false, error = "Steam lists no achievements for this AppID (or they could not be fetched while offline)" })
	end
	local ok2, good, err, count, icons = pcall(emulators.put_achievements, settings_dir, list, appid)
	if not ok2 then
		return json.encode({ ok = false, error = tostring(good) })
	end
	return json.encode({ ok = good and true or false, count = count, source = source, icons = icons, error = (not good) and tostring(err) or nil })
end

--- The achievement list of one install against the game it is matched to (emulators.sync_list; "check" only looks).
---@ffi
---@param appid number the game's real Steam AppID
---@param settings_dir string the install's steam_settings folder
---@param mode string "check" | "fill" | "correct" | "force"
---@return string json
function emu_sync_list(appid, settings_dir, mode)
	local ok, r = pcall(function()
		local entries = achievements.schema_entries(appid)
		if mode == "check" then
			local state = emulators.list_state(settings_dir, appid, entries)
			if not state then
				return { ok = false }
			end
			state.ok, state.count = true, entries and #entries or 0
			return state
		end
		return emulators.sync_list(settings_dir, appid, entries or {}, tostring(mode))
	end)
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

--- Which games the automatic list pass has dealt with: { [shortcut id] = { appid, status, at } }.
---@ffi
---@return string json
function ach_list_marks()
	return json.encode({ marks = ach_lists:get("marks", {}) })
end

---@ffi
---@param shortcut_appid number
---@param appid number
---@param status string
---@return boolean
function ach_list_mark(shortcut_appid, appid, status)
	local all = ach_lists:get("marks", {})
	all[string.format("%d", shortcut_appid)] = { appid = appid, status = tostring(status), at = os.time() }
	return ach_lists:set("marks", all)
end

--- "Forget saved unlocks": moves the plugin's own copy to its trash folder (`dry`: only counts). Game saves are not touched.
---@ffi
---@param appid number
---@param shortcut_appid number
---@param steamid3 string
---@param dry boolean
---@return string json { ok, kept, only_here, error? }
function forget_saved_unlocks(appid, shortcut_appid, steamid3, dry)
	local ok, r = pcall(function()
		return achievements.forget_saved(appid, ach_options(appid, shortcut_appid, steamid3), dry)
	end)
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

--- Is the Steam Web API key (typed in the settings, or read from the key file) accepted by Steam? The key is never returned.
---@ffi
---@param key string
---@param key_file string
---@return string json { ok: boolean, message: string }
function test_steam_key(key, key_file)
	local ok, r = pcall(steamapi.test, tostring(key or ""), tostring(key_file or ""))
	if not ok then
		return json.encode({ ok = false, message = "The check failed." })
	end
	return json.encode(r)
end

--- How many stats a game defines on Steam (for the "Add stats" button): needs the user's Web API key.
---@ffi
---@param appid number the game's real Steam AppID
---@param key string
---@param key_file string
---@return string json { ok: boolean, count?: number, achievements?: number, error?: string, no_key?: boolean }
function get_steam_stats(appid, key, key_file)
	local ok, r = pcall(steamapi.schema, appid, tostring(key or ""), tostring(key_file or ""))
	if not ok then
		return json.encode({ ok = false, error = "The stats could not be read." })
	end
	return json.encode({ ok = r.ok, count = r.count, achievements = r.achievements, error = r.error, no_key = r.no_key })
end

--- Writes steam_settings/stats.json for a gbe install that has none, from the stats Steam lists for the game (needs the user's Web API key).
---@ffi
---@param appid number the game's real Steam AppID
---@param settings_dir string the install's steam_settings folder
---@param key string
---@param key_file string
---@return string json { ok: boolean, count?: number, error?: string }
function emu_add_stats(appid, settings_dir, key, key_file)
	local ok, r = pcall(steamapi.schema, appid, tostring(key or ""), tostring(key_file or ""))
	if not ok or not r.ok then
		return json.encode({ ok = false, error = (ok and r.error) or "The stats could not be read.", no_key = ok and r.no_key or nil })
	end
	if r.count == 0 then
		return json.encode({ ok = false, error = "Steam lists no stats for this game." })
	end
	local ok2, good, err, count = pcall(emulators.put_stats, tostring(settings_dir), r.stats)
	if not ok2 then
		return json.encode({ ok = false, error = tostring(good) })
	end
	return json.encode({ ok = good and true or false, count = count, error = (not good) and tostring(err) or nil })
end

--- The newest gbe_fork release on GitHub, to tell the user which installs carry an older build.
---@ffi
---@return string json { ok: boolean, tag?: string, name?: string, published?: number, url?: string, error?: string }
function emu_latest_release()
	local ok, rel, err = pcall(emulators.latest_release)
	if not ok then
		return json.encode({ ok = false, error = tostring(rel) })
	end
	if not rel then
		return json.encode({ ok = false, error = err or "unknown error" })
	end
	return json.encode({ ok = true, tag = rel.tag, name = rel.name, published = rel.published, url = rel.url, downloaded = emulators.release_ready(rel.tag) })
end

--- Downloads the newest gbe_fork release (checksum-verified) into the plugin folder; nothing in a game folder is touched.
---@ffi
---@return string json { ok: boolean, tag?: string, error?: string }
function emu_download_release()
	local ok, rel, err = pcall(emulators.download_release)
	if not ok then
		return json.encode({ ok = false, error = tostring(rel) })
	end
	if not rel then
		return json.encode({ ok = false, error = err or "unknown error" })
	end
	return json.encode({ ok = true, tag = rel.tag })
end

--- Replaces one steam_api DLL of a game with the downloaded release (original kept as .gpe-bak, Undo restores it).
---@ffi
---@param dll_path string
---@param tag string
---@return string json { ok: boolean, error?: string }
function emu_replace_dll(dll_path, tag)
	local ok, good, err = pcall(emulators.replace_dll, dll_path, tag)
	if not ok then
		return json.encode({ ok = false, error = tostring(good) })
	end
	return json.encode({ ok = good and true or false, error = (not good) and tostring(err or "unknown error") or nil })
end

--- Steamless (the SteamStub unpacker): is the pinned copy in the plugin folder?
---@ffi
---@return string json { ok: boolean, ready: boolean }
function steamless_status()
	local ok, ready = pcall(emulators.steamless_ready)
	return json.encode({ ok = ok, ready = ok and ready and true or false })
end

--- Downloads Steamless v3.1.0.5 (size + SHA-256 checked) into the plugin folder; nothing in a game folder is touched.
---@ffi
---@return string json { ok: boolean, error?: string }
function steamless_download()
	local ok, good, err = pcall(emulators.steamless_download)
	if not ok then
		return json.encode({ ok = false, error = tostring(good) })
	end
	return json.encode({ ok = good and true or false, error = (not good) and tostring(err or "unknown error") or nil })
end

--- Unpacks the SteamStub of one game exe (original kept as <exe>.gpe-bak; Undo = emu_restore on the exe).
---@ffi
---@param exe string
---@return string json { ok: boolean, error?: string, before?: number, after?: number }
function steamless_unpack(exe)
	local ok, res = pcall(emulators.steamless_unpack, exe)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

-- --------------------------------------------------------------------------
-- The Stylizer add-on (see vhs.lua): an optional download that makes worn VHS tape box covers
-- --------------------------------------------------------------------------

--- Is the add-on installed? { installed, version?, bytes?, can_download, release = { version, size } }
---@ffi
---@return string json
function vhs_status()
	local ok, r = pcall(vhs.status)
	return json.encode(ok and r or { installed = false, can_download = false, error = tostring(r) })
end

--- Starts installing the add-on in a hidden worker: source "url" (the release) or "zip" (a file the user picked, path = that file).
---@ffi
---@param source string
---@param path string
---@return string json { ok: boolean, error?: string }
function vhs_install_start(source, path)
	local ok, good, err = pcall(vhs.install_start, tostring(source), tostring(path or ""))
	if not ok then
		return json.encode({ ok = false, error = tostring(good) })
	end
	return json.encode({ ok = good and true or false, error = (not good) and tostring(err or "unknown error") or nil })
end

--- Progress of the install worker: { phase = idle | download | verify | unpack | install | done | error, msg?, error?, bytes?, total? }
---@ffi
---@return string json
function vhs_install_state()
	local ok, r = pcall(vhs.install_state)
	return json.encode(ok and r or { phase = "error", error = tostring(r) })
end

--- Deletes the add-on and its temporary files (covers already applied stay).
---@ffi
---@return string json { ok: boolean }
function vhs_remove()
	local ok, good = pcall(vhs.remove)
	return json.encode({ ok = ok and good and true or false })
end

--- What the add-on can do (its settings schema), its built-in presets and the curated taglines.
---@ffi
---@return string json { ok: boolean, options?: table, presets?: table, taglines?: table, error?: string }
function vhs_options()
	local ok, r, err = pcall(vhs.options)
	if not ok then
		return json.encode({ ok = false, error = tostring(r) })
	end
	if not r then
		return json.encode({ ok = false, error = tostring(err or "unknown error") })
	end
	return json.encode({ ok = true, options = r.options, presets = r.presets, taglines = r.taglines })
end

--- The window's picture set (Wear / Busy / Style cards, option previews). set = "index" | "look" | "options".
---@ffi
---@param set string
---@return string json { ok: boolean, index?: table, files?: table, error?: string }
function vhs_cards(set)
	local ok, r, err = pcall(vhs.cards, tostring(set))
	if not ok then
		return json.encode({ ok = false, error = tostring(r) })
	end
	if not r then
		return json.encode({ ok = false, error = tostring(err or "unknown error") })
	end
	return json.encode({ ok = true, index = r.index, files = r.files })
end

--- The user's own studio logo files (vhs/resources/studios).
---@ffi
---@return string json { ok: boolean, names: string[] }
function vhs_studios()
	local ok, r = pcall(vhs.studios)
	return json.encode({ ok = ok, names = ok and r or {} })
end

--- Downloads one picture (Steam's / SteamGridDB's servers only) into the add-on's work folder under `name`.
---@ffi
---@param url string
---@param name string
---@return string json { ok: boolean, name?: string, error?: string }
function vhs_asset(url, name)
	local ok, r, err = pcall(vhs.asset, tostring(url), tostring(name))
	if not ok then
		return json.encode({ ok = false, error = tostring(r) })
	end
	return json.encode(r and { ok = true, name = r } or { ok = false, error = tostring(err or "unknown error") })
end

--- Copies the custom picture a game already has in a slot into the work folder.
---@ffi
---@param steamid3 string
---@param appid number
---@param slot string
---@param name string
---@return string json { ok: boolean, name?: string, file?: string, error?: string }
function vhs_grid_copy(steamid3, appid, slot, name)
	local ok, r, file = pcall(vhs.grid_copy, tostring(steamid3), appid, tostring(slot), tostring(name))
	if not ok then
		return json.encode({ ok = false, error = tostring(r) })
	end
	return json.encode(r and { ok = true, name = r, file = file } or { ok = false, error = tostring(file or "unknown error") })
end

--- Removes work files whose names start with `prefix`.
---@ffi
---@param prefix string
---@return string json { ok: boolean, n: number }
function vhs_clean(prefix)
	local ok, n = pcall(vhs.clean, tostring(prefix))
	return json.encode({ ok = ok, n = ok and n or 0 })
end

--- Starts one batch of covers (jobs = JSON list, see vhs.lua); returns its name for `vhs_render_poll`.
---@ffi
---@param jobs string
---@return string json { ok: boolean, batch?: string, error?: string }
function vhs_render_start(jobs)
	local okd, list = pcall(json.decode, tostring(jobs))
	if not okd or type(list) ~= "table" then
		return json.encode({ ok = false, error = "Bad job list." })
	end
	local ok, b, err = pcall(vhs.render_start, list)
	if not ok then
		logger:error("vhs_render_start failed: " .. tostring(b))
		return json.encode({ ok = false, error = tostring(b) })
	end
	return json.encode(b and { ok = true, batch = b } or { ok = false, error = tostring(err or "unknown error") })
end

---@ffi
---@param batch string
---@return string json { ok: boolean, done: number, total: number, finished: boolean, results?: table }
function vhs_render_poll(batch)
	local ok, r = pcall(vhs.render_poll, tostring(batch))
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

---@ffi
---@return string json { ok: boolean }
function vhs_render_cancel()
	local ok = pcall(vhs.render_cancel)
	return json.encode({ ok = ok })
end

--- A cover (work file) as base64.
---@ffi
---@param name string
---@return string json { ok: boolean, b64?: string, error?: string }
function vhs_cover(name)
	local ok, b64, err = pcall(vhs.cover, tostring(name))
	if not ok then
		return json.encode({ ok = false, error = tostring(b64) })
	end
	return json.encode(b64 and { ok = true, b64 = b64 } or { ok = false, error = tostring(err or "unknown error") })
end

--- Makes a cover (work file) loadable by the page through Steam's image server (https://steamloopback.host/customimages/<file>) instead of sending its bytes over the plugin bridge.
---@ffi
---@param steamid3 string
---@param name string
---@return string json { ok: boolean, file?: string, error?: string }
function vhs_cover_link(steamid3, name)
	local ok, file, err = pcall(vhs.cover_link, tostring(steamid3), tostring(name))
	if not ok then
		return json.encode({ ok = false, error = tostring(file) })
	end
	return json.encode(file and { ok = true, file = file } or { ok = false, error = tostring(err or "unknown error") })
end

--- Deletes the copies `vhs_cover_link` made: the listed work files (JSON array), or all of them when the list is empty (`steamid3` empty = every Steam user).
---@ffi
---@param steamid3 string
---@param names string json array
---@return string json { ok: boolean, n: number }
function vhs_cover_unlink(steamid3, names)
	local okd, list = pcall(json.decode, tostring(names))
	local ok, n = pcall(vhs.cover_unlink, tostring(steamid3), okd and type(list) == "table" and list or {})
	return json.encode({ ok = ok, n = ok and n or 0 })
end

--- Saves covers as PNG file(s) (one file) or one zip, into `dest` (empty = the add-on's exports folder). entries = JSON list of { file, as }.
---@ffi
---@param entries string
---@param dest string
---@param zip_name string
---@return string json { ok: boolean, path?: string, error?: string }
function vhs_save(entries, dest, zip_name)
	local okd, list = pcall(json.decode, tostring(entries))
	if not okd or type(list) ~= "table" then
		return json.encode({ ok = false, error = "Bad list." })
	end
	local ok, path, err = pcall(vhs.save, list, tostring(dest or ""), tostring(zip_name or ""))
	if not ok then
		return json.encode({ ok = false, error = tostring(path) })
	end
	return json.encode(path and { ok = true, path = path } or { ok = false, error = tostring(err or "unknown error") })
end

--- Keeps a copy of the custom picture now in a slot (before a stylized cover replaces it).
---@ffi
---@param steamid3 string
---@param appid number
---@param slot string
---@return string json { ok: boolean, kept: boolean }
function vhs_stash(steamid3, appid, slot)
	local ok, kept = pcall(vhs.stash, tostring(steamid3), appid, tostring(slot))
	return json.encode({ ok = ok, kept = ok and kept and true or false })
end

--- The kept picture of a slot (base64 + type), optionally deleting it.
---@ffi
---@param appid number
---@param slot string
---@param drop boolean
---@return string json { ok: boolean, b64?: string, ext?: string }
function vhs_unstash(appid, slot, drop)
	local ok, r = pcall(vhs.unstash, appid, tostring(slot), drop and true or false)
	if not ok or not r then
		return json.encode({ ok = false })
	end
	return json.encode({ ok = true, b64 = r.b64, ext = r.ext })
end

--- The stylized cover of a slot was replaced for good: what it had replaced moves to the kept originals.
---@ffi
---@param appid number
---@param slot string
---@return string json { ok: boolean }
function vhs_retire(appid, slot)
	local ok, r = pcall(vhs.stash_retire, appid, tostring(slot))
	return json.encode({ ok = ok and r == true })
end

--- Copies the kept picture of a slot (what a stylized cover replaced) into the work folder.
---@ffi
---@param appid number
---@param slot string
---@param name string
---@return string json { ok: boolean, name?: string, error?: string }
function vhs_stash_copy(appid, slot, name)
	local ok, r, err = pcall(vhs.stash_copy, appid, tostring(slot), tostring(name))
	if not ok then
		return json.encode({ ok = false, error = tostring(r) })
	end
	return json.encode(r and { ok = true, name = r } or { ok = false, error = tostring(err or "unknown error") })
end


---@ffi
---@param appid number
---@return string json { ok: boolean, items: table[] }
function studio_saved_list(appid)
	local ok, items = pcall(vhs.saved_list, appid)
	return json.encode({ ok = ok, items = ok and items or {} })
end

---@ffi
---@param appid number
---@param entry string JSON of the entry (id, kind, slot, ...)
---@param work_file string for a cover: its PNG in the work folder
---@return string json { ok: boolean, count?: number, error?: string }
function studio_saved_put(appid, entry, work_file)
	local okd, e = pcall(json.decode, tostring(entry))
	if not okd or type(e) ~= "table" then
		return json.encode({ ok = false, error = "Bad entry." })
	end
	local ok, n, err = pcall(vhs.saved_put, appid, e, tostring(work_file or ""))
	if not ok then
		return json.encode({ ok = false, error = tostring(n) })
	end
	return json.encode(n and { ok = true, count = n } or { ok = false, error = tostring(err or "unknown error") })
end

---@ffi
---@param appid number
---@param names string JSON array of the game's titles
---@return string json { ok: boolean, moved: number }
function studio_saved_adopt(appid, names)
	local okd, list = pcall(json.decode, tostring(names or "[]"))
	if not okd or type(list) ~= "table" then
		return json.encode({ ok = false, moved = 0 })
	end
	local ok, n = pcall(vhs.saved_adopt, appid, list)
	return json.encode({ ok = ok, moved = ok and n or 0 })
end

---@ffi
---@param appid number
---@param id string
---@return string json { ok: boolean }
function studio_saved_remove(appid, id)
	local ok, r = pcall(vhs.saved_remove, appid, tostring(id))
	return json.encode({ ok = ok and r == true })
end

---@ffi
---@param appid number
---@param id string
---@return string json { ok: boolean, name?: string, error?: string }
function studio_saved_open(appid, id)
	local ok, r, err = pcall(vhs.saved_open, appid, tostring(id))
	if not ok then
		return json.encode({ ok = false, error = tostring(r) })
	end
	return json.encode(r and { ok = true, name = r } or { ok = false, error = tostring(err or "unknown error") })
end

---@ffi
---@return string json { ok: boolean, games?: number, covers?: number, lost?: string[], error?: string }
function studio_saved_check()
	local ok, r = pcall(vhs.saved_check)
	if not ok then
		return json.encode({ ok = false, error = tostring(r) })
	end
	r.ok = true
	return json.encode(r)
end

---@ffi
---@return string json { ok: boolean, bytes: number }
function vhs_drafts()
	local ok, n = pcall(vhs.drafts_size)
	return json.encode({ ok = ok, bytes = ok and n or 0 })
end

--- What a game folder holds (steam_api DLLs and their kind, store SDKs), with or without an emulator: the Emulator widget's "why no achievements" card.
---@ffi
---@param dir string
---@return string json { ok: boolean, probe?: table }
function emu_probe(dir)
	local ok, res = pcall(emulators.probe, dir)
	if not ok then
		logger:error("emu_probe: " .. tostring(res))
		return json.encode({ ok = false, error = tostring(res) })
	end
	return json.encode({ ok = true, probe = res })
end

--- Snapshot of a game's steam_settings (kept in the plugin folder): save / status / restore / drop.
---@ffi
---@param key number the non-Steam game's appid
---@param game_dir string
---@param settings_dir string
---@param root string the folder the snapshots live in ("" = the plugin's own)
---@return string json { ok: boolean, count?: number, error?: string }
function emu_snapshot_save(key, game_dir, settings_dir, root)
	local ok, res = pcall(emulators.snapshot_save, key, game_dir, settings_dir, root)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param key number
---@param game_dir string
---@param root string
---@return string json { exists: boolean, at?: number, missing?: string[], changed?: string[] }
function emu_snapshot_status(key, game_dir, root)
	local ok, res = pcall(emulators.snapshot_status, key, game_dir, root)
	return json.encode(ok and res or { exists = false, error = tostring(res) })
end

---@ffi
---@param key number
---@param game_dir string
---@param mode string "missing" | "all"
---@param root string
---@return string json { ok: boolean, restored?: number, error?: string }
function emu_snapshot_restore(key, game_dir, mode, root)
	local ok, res = pcall(emulators.snapshot_restore, key, game_dir, mode, root)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param key number
---@param root string
---@return string json { keys: string[] }
function emu_snapshot_keys(key, root)
	local ok, res = pcall(emulators.snapshot_keys, key, root)
	return json.encode(ok and res or { keys = {} })
end

---@ffi
---@param key number
---@param root string
---@return string json { ok: boolean }
function emu_snapshot_drop(key, root)
	local ok, res = pcall(emulators.snapshot_drop, key, root)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param root string the chosen snapshot folder
---@param from string where they are now ("" = the plugin's own folder)
---@return string json { ok: boolean, copied: number, failed: number }
function emu_snapshot_migrate(root, from)
	local ok, res = pcall(emulators.snapshot_migrate, root, from)
	return json.encode(ok and res or { ok = false, copied = 0, failed = 0, error = tostring(res) })
end

--- Creates `steam_settings` (+ `steam_appid.txt`) beside a gbe_fork DLL that has none.
---@ffi
---@param dll_path string
---@param appid number
---@return string json { ok: boolean, error?: string }
function emu_create_settings(dll_path, appid)
	local ok, good, err = pcall(emulators.create_settings, dll_path, appid)
	if not ok then
		return json.encode({ ok = false, error = tostring(good) })
	end
	return json.encode({ ok = good and true or false, error = (not good) and tostring(err or "unknown error") or nil })
end

--- How many achievements Steam lists for a game (0: none, or they could not be fetched): decides whether the Achievements widget offers to add them.
---@ffi
---@param appid number the game's real Steam AppID
---@return string json { ok: boolean, count: number }
function get_achievement_schema_count(appid)
	local ok, list = pcall(achievements.schema_entries, appid)
	return json.encode({ ok = ok and true or false, count = (ok and type(list) == "table") and #list or 0 })
end

--- The version a Windows exe carries in its file properties (a.b.c.d), for the play-bar Version stat of non-Steam games.
---@ffi
---@param path string
---@return string json { ok: boolean, version?: string }
function get_exe_version(path)
	local p = tostring(path or ""):gsub('^"', ""):gsub('"$', ""):gsub("\\", "/")
	if not p:lower():match("%.exe$") and not p:lower():match("%.dll$") then
		return json.encode({ ok = false })
	end
	local ok, v = pcall(emulators.file_version, p)
	return json.encode({ ok = ok and v ~= nil, version = ok and v or nil })
end

local latest_cache = {}

--- The newest PUBLIC build of a Steam game and when it was published (key-less, from api.steamcmd.net which mirrors Steam's own app info; only the AppID is sent).
---@ffi
---@param appid number
---@return string json { ok: boolean, buildid?: string, updated?: number, error?: string }
function get_latest_build(appid)
	local id = string.format("%d", appid)
	local hit = latest_cache[id]
	if hit and os.time() - hit.at < 6 * 3600 then
		return hit.json
	end
	local ok_http, http = pcall(require, "http")
	if not ok_http or not http then
		return json.encode({ ok = false, error = "No network access." })
	end
	local ok, res = pcall(http.request, "https://api.steamcmd.net/v1/info/" .. id, { method = "GET", timeout = 12, headers = { ["User-Agent"] = "GamePageEnhancer" } })
	if not ok or not res or res.status ~= 200 then
		return json.encode({ ok = false, error = "The version service did not answer." })
	end
	local okj, data = pcall(json.decode, res.body)
	local app = okj and type(data) == "table" and data.data and data.data[id]
	local branch = type(app) == "table" and app.depots and app.depots.branches and app.depots.branches.public
	if type(branch) ~= "table" or not branch.buildid then
		return json.encode({ ok = false, error = "No public build listed." })
	end
	local out = json.encode({ ok = true, buildid = tostring(branch.buildid), updated = tonumber(branch.timeupdated) })
	latest_cache[id] = { at = os.time(), json = out }
	return out
end

--- Downloads achievement pictures (urls = JSON array, Steam's CDN only) into steam_settings/images of an install whose achievements.json the plugin created.
--- Many at once through the system's curl when it is there (`fast` = true in the answer); `sequential` forces the slow one-by-one path (the caller then sends 2 at a time).
---@ffi
---@param settings_dir string the install's steam_settings folder
---@param urls_json string JSON array of picture URLs
---@param sequential boolean true: one picture at a time through the plugin's own HTTP binding
---@return string json { ok: boolean, done: number, failed: number, fast: boolean, handled: number }
function emu_add_icons(settings_dir, urls_json, sequential)
	local ok, urls = pcall(json.decode, urls_json)
	if not ok or type(urls) ~= "table" then
		return json.encode({ ok = false, done = 0, failed = 0, error = "bad list" })
	end
	local function picture_name(u)
		local name = u:match("([^/]+)$") or ""
		if (u:match("^https://steamstatic%.com/") or u:match("^https://[%w%.%-]+%.steamstatic%.com/")) and name ~= "" then
			return name
		end
	end
	local done, failed = 0, 0
	local function store(u, bytes)
		local name = picture_name(u)
		if name and bytes then
			local okp, good = pcall(emulators.put_image, settings_dir, name, bytes)
			if okp and good then
				done = done + 1
				return
			end
		end
		failed = failed + 1
	end
	local list = {}
	for _, url in ipairs(urls) do
		list[#list + 1] = tostring(url)
	end
	local fast = false
	if not sequential and #list > 2 then
		local okm, bytes_list = pcall(artwork.fetch_many, list)
		if okm and type(bytes_list) == "table" then
			fast = true
			for i, u in ipairs(list) do
				store(u, bytes_list[i])
			end
		end
	end
	local handled = #list
	if not fast then
		-- no curl: one at a time, and only a couple per call so Steam is never held up (the caller continues with the rest)
		while #list > 2 do
			list[#list] = nil
		end
		handled = #list
		for _, u in ipairs(list) do
			local okf, bytes = false, nil
			if picture_name(u) then
				okf, bytes = pcall(artwork.fetch_bytes, u)
			end
			store(u, okf and bytes or nil)
		end
	end
	return json.encode({ ok = true, done = done, failed = failed, fast = fast, handled = handled })
end

--- Debug aid: how a game folder looks to the emulator scan (entries seen at the top level, installs found).
---@ffi
---@param dir string
---@return string json
function emu_debug_dir(dir)
	local ok_fs2, fs2 = pcall(require, "fs")
	local ok, entries = pcall(fs2.list, tostring(dir))
	local names = {}
	if ok and type(entries) == "table" then
		for i, e in ipairs(entries) do
			if i <= 60 then
				names[#names + 1] = tostring(e.name)
			end
		end
	end
	local okd, found = pcall(emulators.detect, tostring(dir))
	return json.encode({ list_ok = ok, list_err = (not ok) and tostring(entries) or nil, count = (ok and type(entries) == "table") and #entries or 0, names = names, detect_ok = okd, detect = okd and #found or tostring(found) })
end

-- --------------------------------------------------------------------------
-- Players online (play bar stat): key-less Steam Web API, cached 5 minutes per game, a failure is not retried for a minute
-- --------------------------------------------------------------------------

local players_cache = {}

--- Players in-game on Steam right now (ISteamUserStats/GetNumberOfCurrentPlayers; only the AppID is sent).
---@ffi
---@param appid string
---@return string json { ok: boolean, count?: number, at?: number }
function get_player_count(appid)
	local id = tostring(appid)
	if not id:match("^%d+$") then
		return json.encode({ ok = false })
	end
	local hit = players_cache[id]
	if hit and os.time() - hit.at < (hit.count and 300 or 60) then
		return hit.count and json.encode({ ok = true, count = hit.count, at = hit.at }) or json.encode({ ok = false })
	end
	local count
	local ok_http, http = pcall(require, "http")
	if ok_http and http then
		local ok, res = pcall(http.request, "https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=" .. id, { method = "GET", timeout = 8, headers = { ["User-Agent"] = "GamePageEnhancer" } })
		if ok and res and res.status == 200 and type(res.body) == "string" then
			local okj, data = pcall(json.decode, res.body)
			local n = okj and type(data) == "table" and type(data.response) == "table" and tonumber(data.response.player_count)
			if n and n >= 0 then
				count = n
			end
		end
	end
	players_cache[id] = { at = os.time(), count = count }
	return count and json.encode({ ok = true, count = count, at = os.time() }) or json.encode({ ok = false })
end

-- --------------------------------------------------------------------------
-- Size on Disk (play bar stat): measured sizes are kept per game so uninstalled games still show their last size
-- --------------------------------------------------------------------------

local sizes_store = Store.new(paths.data("sizes.json"))

--- Every saved size record: { [appid] = { bytes, files, folder, lwt, at } }.
---@ffi
---@return string json { ok: boolean, sizes: table }
function size_all()
	return json.encode({ ok = true, sizes = sizes_store.data })
end

--- Saves the size record of one game (appid = digits only).
---@ffi
---@param appid string
---@param record_json string
---@return string json { ok: boolean }
function size_save(appid, record_json)
	local id = tostring(appid)
	local ok, rec = pcall(json.decode, record_json)
	if not id:match("^%d+$") or not ok or type(rec) ~= "table" then
		return json.encode({ ok = false })
	end
	sizes_store.data[id] = {
		bytes = tonumber(rec.bytes) or 0,
		files = tonumber(rec.files) or 0,
		folder = type(rec.folder) == "string" and rec.folder or nil,
		lwt = tonumber(rec.lwt) or 0,
		at = tonumber(rec.at) or os.time(),
	}
	return json.encode({ ok = sizes_store:save() })
end

--- A folder's own write time (cheap): has it changed since the last measurement?
---@ffi
---@param path string
---@return string json { ok: boolean, lwt?: number }
function size_stat(path)
	local ok, t = pcall(disksize.stat, tostring(path))
	if not ok or t == nil then
		return json.encode({ ok = false })
	end
	return json.encode({ ok = true, lwt = t })
end

--- One slice of measuring a folder; the caller repeats until done = true. `restart` starts over.
---@ffi
---@param path string
---@param restart boolean
---@return string json { ok: boolean, done?: boolean, bytes?: number, files?: number, error?: string }
function size_measure(path, restart)
	local ok, r, err = pcall(disksize.measure, tostring(path), restart and true or false)
	if not ok or not r then
		return json.encode({ ok = false, error = tostring(ok and err or r) })
	end
	return json.encode({ ok = true, done = r.done, bytes = r.bytes, files = r.files })
end

logger:info("Registered RPC Functions")

-- --------------------------------------------------------------------------
-- Diagnostics
-- --------------------------------------------------------------------------

--- Lua heap of this plugin's backend, before and after a full garbage collection (KB): a quick way to see
--- whether memory is live data or just collectable garbage. Debug aid: `Millennium.callServerMethod(id, 'debug_memory', {})`.
---@ffi
---@return string json { before_kb: number, after_kb: number }
function debug_memory()
	local before = collectgarbage("count")
	collectgarbage("collect")
	collectgarbage("collect")
	return json.encode({ before_kb = before, after_kb = collectgarbage("count") })
end

-- ---- "Run diagnostics" (Docs/Diagnostics.md; logic in diagnostics.lua) ------------------------------------------------------------------

local diagnostics = require("diagnostics")

--- Calls a diagnostics function and answers with its table (or the error text): nothing in here may throw.
local function diag(fn, ...)
	local ok, r = pcall(fn, ...)
	if not ok then
		return json.encode({ ok = false, error = tostring(r) })
	end
	if type(r) ~= "table" then
		r = { ok = r and true or false }
	end
	return json.encode(r)
end

---@ffi
---@param runid string
---@param id3 string
---@return string json { ok, busy?, stale?, dir, exe }
function diag_begin(runid, id3)
	return diag(diagnostics.begin, tostring(runid or ""), id3)
end

---@ffi
---@param appids string json list of the throwaway shortcut's appid(s)
---@return string json { ok }
function diag_mark(appids)
	return diag(function()
		return diagnostics.mark(json.decode(appids))
	end)
end

---@ffi
---@return string json the marker of a run that did not finish, or { ok = false }
function diag_stale()
	return diag(function()
		return diagnostics.stale() or { ok = false }
	end)
end

---@ffi
---@param keep boolean keep the staged files (the report is written after this)
---@return string json { ok, left }
function diag_cleanup(keep)
	return diag(diagnostics.cleanup, keep == true or keep == "true")
end

---@ffi
---@param title string
---@param wait_ms number
---@return string json { ok, seen, closed }
function diag_close_window(title, wait_ms)
	return diag(diagnostics.close_window, tostring(title or ""), tonumber(wait_ms))
end

---@ffi
---@param name string a read-only RPC from the allowed list
---@param args string json list of its arguments
---@return string json { ok, bytes, keys, result? }
function diag_fresh_call(name, args)
	local ok, a = pcall(json.decode, tostring(args or "[]"))
	return diag(diagnostics.fresh_call, tostring(name or ""), ok and a or {})
end

---@ffi
---@param urls string json list of https addresses
---@return string json { ok, results: { url, code, ms, exit }[] }
function diag_net(urls)
	local ok, a = pcall(json.decode, tostring(urls or "[]"))
	return diag(diagnostics.net, ok and a or {})
end

---@ffi
---@param dirs string json list of folders
---@return string json { ok, dirs: { exists, writable }[] }
function diag_writable(dirs)
	local ok, a = pcall(json.decode, tostring(dirs or "[]"))
	return diag(diagnostics.writable_dirs, ok and a or {})
end

---@ffi
---@return string json { ok, offset_s? } this PC's clock minus a server's
function diag_clock()
	return diag(diagnostics.clock)
end

---@ffi
---@return string json facts about this PC
function diag_env()
	return diag(diagnostics.env)
end

---@ffi
---@param files string json { name: text }
---@param version string
---@param games string json list of game names to scrub
---@return string json { ok, path, bytes, files, dropped, redacted }
function diag_write(files, version, games)
	return diag(function()
		return diagnostics.write(json.decode(files), version, json.decode(games or "[]"))
	end)
end

---@ffi
---@return string json { ok, path?, name?, bytes?, at? } the newest report
function diag_last()
	return diag(function()
		return diagnostics.last() or { ok = false }
	end)
end

---@ffi
---@param since number seconds since 1970 (0: everything kept)
---@param max number at most this many lines
---@return string json { ok, lines: { t, level, text }[] } what the backend logged this session
function diag_log_since(since, max)
	return diag(function()
		return { ok = true, lines = require("journal").since(tonumber(since), tonumber(max)) }
	end)
end

---@ffi
---@param lines string json list of { t, level, text }: warnings and errors of the window half, kept for a report after a restart
---@return string json { ok }
function journal_add(lines)
	return diag(function()
		require("journal").add(json.decode(lines))
		return { ok = true }
	end)
end

---@ffi
---@param text string
---@return string json { ok }: writes one info line through the logger, so a check can see whether it is heard
function diag_log_probe(text)
	return diag(function()
		require("logger"):info(tostring(text):sub(1, 80))
		return { ok = true }
	end)
end

---@ffi
---@return string json { ok, cases, failed }
function diag_selftest()
	return diag(diagnostics.selftest)
end

-- Wrap every RPC defined above so it ends with a full garbage collection (cheap: the live heap is tiny).
local function collect_after(...)
	collectgarbage("collect")
	return ...
end
for name, fn in pairs(_G) do
	if not globals_before[name] and type(fn) == "function" then
		_G[name] = function(...)
			return collect_after(fn(...))
		end
	end
end

-- ---- artwork backup (the pictures themselves: Steam's grid folder) ---------------------------------------------------------------

local function names_arg(json_text)
	local ok, names = pcall(json.decode, json_text or "[]")
	return ok and type(names) == "table" and names or {}
end

--- What a backup of the custom artwork would copy (files new or changed since the last one).
---@ffi
---@param steamid3 string
---@param extra string a folder of the user's choice ("" = the plugin folder)
---@return string json { ok, root?, files, bytes, todo: { name, size }[], new, changed, last }
function art_backup_scan(steamid3, extra)
	local ok, res = pcall(artbackup.scan, steamid3, extra)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

--- Copies the next slice of the files named in `names_json` (a JSON array); answers how many names it handled.
---@ffi
---@param steamid3 string
---@param extra string
---@param names_json string
---@return string json { ok, done, copied, bytes, failed }
function art_backup_copy(steamid3, extra, names_json)
	local ok, res = pcall(artbackup.copy, steamid3, extra, names_arg(names_json))
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param steamid3 string
---@param extra string
---@return string json { ok, files, bytes, last, root }
function art_backup_finish(steamid3, extra)
	local ok, res = pcall(artbackup.finish, steamid3, extra)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param extra string
---@return string json { exists, root, files, bytes, last }
function art_backup_status(extra)
	local ok, res = pcall(artbackup.status, extra)
	return json.encode(ok and res or { exists = false, error = tostring(res) })
end

--- A whole artwork backup into another folder, a slice per call.
---@ffi
---@param from string
---@param to string
---@param start number
---@return string json { ok, next, total, copied, failed: string[], error? }
function art_backup_carry(from, to, start)
	local ok, res = pcall(artbackup.carry, from, to, start)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param steamid3 string
---@param extra string
---@return string json { ok, missing: string[], differ: string[], total }
function art_restore_scan(steamid3, extra)
	local ok, res = pcall(artbackup.restore_scan, steamid3, extra)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param steamid3 string
---@param extra string
---@param names_json string
---@return string json { ok, done, restored, bytes, failed }
function art_restore(steamid3, extra, names_json)
	local ok, res = pcall(artbackup.restore, steamid3, extra, names_arg(names_json))
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

-- ---- settings backup (the JSON copies of this plugin's settings, written into a folder) ----------------------------------------------

--- Writes one settings backup file into `folder` ("" = the plugin's own folder) and keeps the newest ones.
---@ffi
---@param folder string
---@param name string steam-nativefier-settings-<stamp>.json
---@param content string the JSON text
---@return string json { ok, dir?, name?, kept?, error? }
function settings_backup_write(folder, name, content)
	local ok, res = pcall(settingsbackup.write, folder, name, content)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

---@ffi
---@param folder string
---@return string json { ok, dir?, files: { name, size }[] }
function settings_backup_list(folder)
	local ok, res = pcall(settingsbackup.list, folder)
	return json.encode(ok and res or { ok = false, error = tostring(res), files = {} })
end

---@ffi
---@param folder string
---@param name string
---@return string json { ok, content?, error? }
function settings_backup_read(folder, name)
	local ok, res = pcall(settingsbackup.read, folder, name)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

--- Copies or moves the backups of one folder into another.
---@ffi
---@param from_folder string
---@param to_folder string
---@param mode string "copy" | "move"
---@return string json { ok, count?, error? }
function settings_backup_transfer(from_folder, to_folder, mode)
	local ok, res = pcall(settingsbackup.transfer, from_folder, to_folder, mode)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

-- ---- restarting Steam in developer mode --------------------------------------------------------------------------------------------

--- Closes Steam and starts it again with `-dev` (a helper process does the second half after Steam is gone).
---@ffi
---@return string json { ok, error? }
function restart_steam_dev()
	local ok, started, err = pcall(proc.restart_steam_dev)
	return json.encode({ ok = ok and started == true, error = (not ok) and tostring(started) or err })
end

-- ---- game engine of a folder (launch-option chips) ---------------------------------------------------------------------------------

--- Which engine(s) the files in a game folder point to.
---@ffi
---@param dir string
---@return string json { engines: string[] }
function detect_engine(dir)
	local ok, res = pcall(engines.detect, dir)
	return json.encode({ engines = ok and res or {} })
end

-- ---- free promotions of the Steam store --------------------------------------------------------------------------------------------

--- Games / DLC / software that cost nothing right now (100 % off). `force` skips the 20-minute cache.
---@ffi
---@param force boolean
---@return string json { ok, items: { appid, name, type }[], at, error? }
function free_games_scan(force)
	local ok, res = pcall(freegames.scan, force and true or false)
	return json.encode(ok and res or { ok = false, error = tostring(res), items = {} })
end

--- What one of the other stores ("epic", "gog", "itch") gives away right now. `force` skips the cache.
---@ffi
---@param force boolean
---@param store string
---@param page number itch.io: the page to go on from (1: the start)
---@return string json { ok, items: { store, id, name, url, img?, ends? }[], next? }
function free_games_other(force, store, page)
	local ok, res = pcall(freegames.scan_other, force and true or false, tostring(store), page)
	return json.encode(ok and res or { ok = false, error = tostring(res), items = {} })
end

---@ffi
---@return string json { ok, feed?: number, page?: number }
function free_games_sources()
	local ok, r = pcall(freegames.itch_sources)
	return json.encode({ ok = ok, feed = ok and r.feed or 0, page = ok and r.page or 0 })
end

--- The Workshop (or mods) folders of a game that exist on this PC.
---@ffi
---@param appid number the game's Steam AppID (0: unknown)
---@param dir string its install folder
---@return string json { ok, items: { path, kind, source }[] }
function find_workshop(appid, dir)
	local ok, res = pcall(require("workshop").find, tonumber(appid) or 0, tostring(dir or ""))
	return json.encode({ ok = ok, items = ok and res or {} })
end

-- ---- windows and monitors (open a game on a monitor, hold notifications back while a game fills the screen) ----------------------------

--- The window that has the focus: program path, rectangle, monitor, whether it covers the whole monitor.
---@ffi
---@return string json
function win_probe()
	local ok, res = pcall(winprobe.probe)
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

--- Every monitor: { l, t, r, b, primary }.
---@ffi
---@return string json
function win_monitors()
	local ok, res = pcall(winprobe.monitors)
	return json.encode(ok and res or { ok = false, error = tostring(res), monitors = {} })
end

--- Moves the window `hwnd` (only when its program is under the folder `under`) onto the monitor rectangle l, t, r, b.
---@ffi
---@param hwnd number
---@param under string
---@param l number
---@param t number
---@param r number
---@param b number
---@return string json
function win_move(hwnd, under, l, t, r, b)
	local ok, res = pcall(winprobe.move, hwnd, under, { l = l, t = t, r = r, b = b })
	return json.encode(ok and res or { ok = false, error = tostring(res) })
end

--- Brand and model of each monitor, in the order of their left edge ({ name, primary }[]); empty when Windows does not say.
---@ffi
---@return string json
function win_monitor_names()
	local ok, res = pcall(proc.monitor_names)
	return json.encode({ names = ok and res or {} })
end

--- Launch fix (launcher.lua): puts gpe_launch.exe beside the game's exe so the game starts with its real AppID, and copies the emulator's
--- unlocks / saves from the shortcut-id folder to the real-id one (existing files are kept). The caller then points the shortcut at the launcher.
---@ffi
---@param appid number the real Steam AppID
---@param shortcut_appid number
---@param exe string the shortcut's exe now
---@param game_dir string the game's folder (for the emulator scan)
---@return string json { ok: boolean, launcher?: string, moved?: boolean, error?: string }
function launch_fix_apply(appid, shortcut_appid, exe, game_dir)
	local ok, r = pcall(function()
		local sid = tonumber(shortcut_appid) or 0
		if sid < 0 then
			sid = sid + 4294967296
		end
		local key = string.format("%d", sid)
		local dir = tostring(exe):gsub("\\", "/"):gsub('^"', ""):gsub('"$', ""):match("^(.*)/[^/]*$")
		for other, e in pairs(launch_fix.data or {}) do
			if other ~= key and type(e) == "table" and dir and tostring(e.dir):lower() == dir:lower() and e.appid ~= tonumber(appid) and launcher.is_wrapped(e.dir) then
				return { ok = false, error = "another entry starts this game with another AppID" } -- (its saves would move to that one)
			end
		end
		-- the saves first: a game that starts in an empty folder looks as if everything was lost
		local fs = require("fs")
		local dirs = achievements.save_dirs(tostring(game_dir or ""), appid, key)
		local was, moved = launch_fix:get(key, nil), false
		if dirs and type(was) == "table" and was.appid and was.appid ~= tonumber(appid) then
			-- a corrected match: what was played under the wrong AppID since then comes along
			local before = achievements.save_dirs(tostring(game_dir or ""), was.appid, key)
			if before and before.to ~= dirs.to and fs.exists(before.to) and not launcher.copy_tree(before.to, dirs.to, false, was.at) then
				return { ok = false, error = "the saves could not be copied" }
			end
		end
		if dirs and fs.exists(dirs.from) then
			moved = launcher.copy_tree(dirs.from, dirs.to)
			if not moved then
				return { ok = false, error = "the saves could not be copied" }
			end
		end
		local w = launcher.wrap(exe, appid)
		if not w.ok then
			return w
		end
		launch_fix:set(key, { exe = tostring(exe):gsub('^"', ""):gsub('"$', ""), dir = dir, game_dir = tostring(game_dir or ""), appid = tonumber(appid), at = os.time() })
		return { ok = true, launcher = w.launcher, moved = moved }
	end)
	if not ok then
		logger:error("launch_fix_apply failed: " .. tostring(r))
		return json.encode({ ok = false, error = tostring(r) })
	end
	return json.encode(r)
end

--- Undoes the launch fix: removes the launcher; returns the exe the shortcut must point at again.
---@ffi
---@param shortcut_appid number
---@return string json { ok: boolean, exe?: string }
function launch_fix_undo(shortcut_appid)
	local sid = tonumber(shortcut_appid) or 0
	if sid < 0 then
		sid = sid + 4294967296
	end
	local key = string.format("%d", sid)
	local e = launch_fix:get(key, nil)
	if not e then
		return json.encode({ ok = false })
	end
	-- progress made while the launcher ran lives under the real AppID: copy what is newer back to the folder the game uses again. When that
	-- does not work the launcher stays, so the game goes on where its saves are
	local fine, copied = pcall(function()
		local dirs = achievements.save_dirs((e.game_dir and e.game_dir ~= "") and e.game_dir or e.dir, e.appid, key)
		return not dirs or not require("fs").exists(dirs.to) or launcher.copy_tree(dirs.to, dirs.from, true)
	end)
	if not fine or not copied then
		logger:error("launch_fix_undo: the saves could not be copied back: " .. tostring(copied))
		return json.encode({ ok = false })
	end
	local shared = false
	for other, x in pairs(launch_fix.data or {}) do
		shared = shared or other ~= key and type(x) == "table" and tostring(x.dir):lower() == tostring(e.dir):lower()
	end
	if not shared then
		pcall(launcher.unwrap, e.dir)
	end
	launch_fix:delete(key)
	return json.encode({ ok = true, exe = e.exe })
end

--- Every shortcut started through the launcher: { [shortcut id] = { exe, dir, appid, at, wrapped } } (wrapped = the launcher is still there).
---@ffi
---@return string json
function launch_fix_list()
	local all = launch_fix.data or {}
	for _, e in pairs(all) do
		if type(e) == "table" then -- a hand-edited launch_fix.json must not take the backend down
			e.wrapped = launcher.is_wrapped(e.dir)
			-- the game is there, our launcher beside it is not (deleted by hand, or by a virus scanner): the shortcut cannot start
			e.gone = not e.wrapped and require("fs").exists(tostring(e.exe or ""))
		end
	end
	return json.encode({ ok = true, games = all })
end

-- When each non-Steam game entered the library (Steam keeps no such date for shortcuts): { ids = { [unsigned id] = { t = epoch, est = bool } }, seeded = bool }.
-- Written once per shortcut, never changed afterwards. `est` marks dates guessed for shortcuts that existed before recording began.
local date_added = Store.new(paths.data("date_added.json"))

---@ffi
---@return string json { ok, ids, seeded }
function dateadded_get()
	local ok, res = pcall(function()
		return { ids = date_added:get("ids", {}), seeded = date_added:get("seeded", false) }
	end)
	if not ok then
		return json.encode({ ok = false, error = tostring(res) })
	end
	return json.encode({ ok = true, ids = res.ids, seeded = res.seeded })
end

--- Adds dates for shortcuts that have none yet (an existing date is never replaced). `entries`: JSON { [id] = { t, est } }.
---@ffi
---@param entries string
---@param seeded boolean
---@return string json { ok }
function dateadded_record(entries, seeded)
	local ok, err = pcall(function()
		local new = json.decode(entries or "{}") or {}
		local ids = date_added:get("ids", {})
		for id, e in pairs(new) do
			if ids[tostring(id)] == nil and type(e) == "table" and tonumber(e.t) then
				ids[tostring(id)] = { t = math.floor(tonumber(e.t)), est = e.est == true }
			end
		end
		date_added.data.ids = ids
		if seeded then
			date_added.data.seeded = true
		end
		date_added:save()
	end)
	return json.encode({ ok = ok, error = ok and nil or tostring(err) })
end

-- --------------------------------------------------------------------------------------------------------------------------------------
-- Modules (the optional downloads) for the settings Modules card, see modules.lua
-- --------------------------------------------------------------------------------------------------------------------------------------

---@ffi
---@return string json { ok, pretend_fresh, modules: { id, installed, version?, bytes? }[] }
function modules_list()
	local ok, r = pcall(modules.list)
	if not ok then
		return json.encode({ ok = false, error = tostring(r) })
	end
	r.ok = true
	return json.encode(r)
end

--- Deletes one module's program folders (never the user's data: saved covers, originals, snapshots, backups, sounds).
---@ffi
---@param id string
---@return string json { ok, error? }
function module_remove(id)
	local ok, good, err = pcall(modules.remove, tostring(id or ""))
	if not ok then
		return json.encode({ ok = false, error = tostring(good) })
	end
	return json.encode({ ok = good and true or false, error = (not good) and tostring(err or "Could not remove it.") or nil })
end

--- Test switch: every module reports "not installed" while it is on (nothing is moved or deleted).
---@ffi
---@param on boolean
---@return string json { ok, on }
function modules_pretend_fresh(on)
	local ok, good = pcall(modules.set_pretend_fresh, on == true or on == "true")
	return json.encode({ ok = ok and good and true or false, on = paths.pretend_fresh() })
end

-- --------------------------------------------------------------------------------------------------------------------------------------
-- First run after the Windows installer (installer/ in the repo): the modules it asked for, see firstrun.lua
-- --------------------------------------------------------------------------------------------------------------------------------------

--- The modules the installer asked for that are not done yet.
---@ffi
---@return string json { ok: boolean, modules: string[] }
function firstrun_pending()
	local ok, r = pcall(require("firstrun").pending)
	return json.encode({ ok = ok, modules = ok and r or {}, error = (not ok) and tostring(r) or nil })
end

--- Ends the run: `failed_json` = JSON array of the module ids that did not install (they are kept for the next start).
---@ffi
---@param failed_json string
---@return string json { ok: boolean }
function firstrun_finish(failed_json)
	local ok_d, failed = pcall(json.decode, tostring(failed_json or "[]"))
	local ok, good = pcall(require("firstrun").finish, ok_d and type(failed) == "table" and failed or {})
	return json.encode({ ok = ok and good and true or false })
end

-- --------------------------------------------------------------------------------------------------------------------------------------
-- Updates (the plugin and its modules), see updates.lua
-- --------------------------------------------------------------------------------------------------------------------------------------

--- Is there a newer version of the plugin or of an installed module? Cached 6 hours; force = ask again now.
---@ffi
---@param force boolean
---@return string json { ok, at, current, items: { [id]: { installed?, latest?, update, notes?, why?, pinned? } } }
function updates_check(force)
	local ok, r = pcall(updates.check, force == true or force == "true")
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

--- Downloads the newest plugin file and verifies size + SHA-256. Nothing is replaced yet.
---@ffi
---@return string json { ok, version?, url?, size?, error? }
function updates_plugin_prepare()
	local ok, r = pcall(updates.plugin_prepare)
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

--- Makes sure the plugin file on disk is the verified download (mode "check" only compares, "local" copies the verified download over the plugin file).
---@ffi
---@param mode string
---@return string json { ok, by?, version?, error? }
function updates_plugin_finish(mode)
	local ok, r = pcall(updates.plugin_finish, tostring(mode or "check"))
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

--- Self-test of the shortcuts reader: a name is found however its key is spelled.
---@ffi
---@return string json { ok, names }
function shortcut_names_test()
	local names = {}
	for _, key in ipairs({ "AppName", "appname", "APPNAME" }) do
		local list = vdf.parse_shortcuts("\0shortcuts\0\0000\0\1" .. key .. "\0Test\0\8\8\8") or {}
		names[#names + 1] = list[1] and list[1].AppName or ""
	end
	return json.encode({ ok = true, names = table.concat(names, ",") })
end

-- ---- importer: games from other stores ----------------------------------------------------------------------------------------------------

local importer = require("importer")

--- Every GOG / Epic game found on this PC or in the user's Epic library, with the shortcut that already starts it. Read only.
---@ffi
---@param steamid3 string the logged-in user's SteamID3
---@param folders string json array of folders whose sub-folders are games (Settings > Add games), or ""
---@return string json { ok, stores, games: { store, id, title, installed, owned?, page?, folder?, exe?, app?, ns?, item?, cover?, shortcut?, shortcut_name?, imported? }[], error? }
function import_scan(steamid3, folders)
	local list = {}
	if type(folders) == "string" and folders ~= "" then
		local okd, v = pcall(json.decode, folders)
		if okd and type(v) == "table" then
			for _, f in ipairs(v) do
				if type(f) == "string" and #f < 400 and #list < 20 then
					list[#list + 1] = f
				end
			end
		end
	end
	local ok, r = pcall(importer.scan, tostring(steamid3 or ""), list)
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

local console = require("console")

local function decoded(s)
	local ok, v = pcall(json.decode, tostring(s or ""))
	return ok and type(v) == "table" and v or {}
end
local function few(v)
	local out = {}
	for _, p in ipairs(type(v) == "table" and v or {}) do
		if type(p) == "string" and #p > 2 and #p < 400 and #out < 20 then
			out[#out + 1] = p
		end
	end
	return out
end

--- The emulators and console games on this PC, and the shortcuts that start them already. Read only.
---@ffi
---@param steamid3 string the logged-in user's SteamID3
---@param opts string json { programs?: string[], folders?: string[], emus?: string[], skip?: string[] } what the user added; emus: folders looked in for an emulator only; skip: emulators they hid
---@return string json { ok, programs, games, error? }
function console_look(steamid3, opts)
	local o = decoded(opts)
	local ok, r = pcall(console.look, tostring(steamid3 or ""), { programs = few(o.programs), folders = few(o.folders), emus = few(o.emus), skip = few(o.skip) })
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

--- The fingerprint RetroAchievements knows a game file by. Read only.
---@ffi
---@param file string the game file
---@param sys number the site's number of the console
---@return string json { ok, hash? }
function console_hash(file, sys)
	local ok, r = pcall(console.hash, tostring(file or ""), sys)
	return json.encode({ ok = ok, hash = ok and r or nil })
end

--- Tests the rules for console games on made-up bytes (Run diagnostics).
---@ffi
---@param wrong boolean works out a disc in a way known to be false, to prove the test can fail
---@return string json { ok, bad, error? }
function console_selftest(wrong)
	local ok, r = pcall(console.selftest, wrong == true)
	return json.encode({ ok = ok, bad = ok and #r > 0 and r or nil, error = not ok and tostring(r) or nil })
end

--- A console game's file size and where its emulator keeps its saves. Read only.
---@ffi
---@param exe string the emulator
---@param file string the game file
---@return string json { ok, size?, saves }
function console_file(exe, file)
	local ok, size = pcall(console.size, tostring(file or ""))
	local ok2, saves = pcall(console.saves, tostring(exe or ""), tostring(file or ""))
	return json.encode({ ok = ok and size ~= nil, size = ok and size or nil, saves = ok2 and saves or {} })
end

--- Folders that hold several of the user's shortcut games, offered as folders to scan. Read only.
---@ffi
---@param steamid3 string the logged-in user's SteamID3
---@return string json { ok, roots: { path, games }[] }
function import_roots(steamid3)
	local ok, r = pcall(importer.folder_roots, tostring(steamid3 or ""))
	return json.encode({ ok = ok, roots = ok and r or {}, error = not ok and tostring(r) or nil })
end

-- The storage picture (Settings > Stores > Installs): what every folder with a non-Steam game takes. Kept per folder.
local folder_store = Store.new(paths.data("folder_sizes.json")) -- { [folder] = { bytes, lwt } }

--- Every folder with a non-Steam game on this PC; `bytes` = what it took when it was measured, `fresh` = not changed since then.
---@ffi
---@param steamid3 string
---@param known string json { [appid] = folder } from the stores' records
---@return string json { ok, games: { appid, folder, bytes?, fresh }[] }
function disk_games(steamid3, known)
	local ok, r = pcall(function()
		local okk, k = pcall(json.decode, tostring(known or "{}"))
		local out = {}
		for _, g in ipairs(importer.on_disk(tostring(steamid3 or ""), okk and type(k) == "table" and k or {})) do
			local lwt = disksize.stat(text.to_acp(g.folder))
			if lwt and not disksize.stat(text.to_acp(g.folder .. "\\steamapps")) then -- a Steam library is no game
				local rec = folder_store:get(g.folder)
				local has = type(rec) == "table"
				out[#out + 1] = { appid = g.appid, folder = g.folder, bytes = has and rec.bytes or nil, fresh = has and rec.lwt == lwt }
			end
		end
		return out
	end)
	return json.encode({ ok = ok, games = ok and r or {}, error = not ok and tostring(r) or nil })
end

--- One slice of measuring such a folder; the caller repeats until done = true. The result is kept.
---@ffi
---@param folder string
---@param restart boolean
---@return string json { ok, done?, bytes? }
function disk_measure(folder, restart)
	folder = tostring(folder)
	local ok, r = pcall(disksize.measure, text.to_acp(folder), restart and true or false, 1200)
	if not ok or not r then
		return json.encode({ ok = false })
	end
	if r.done then
		folder_store:set(folder, { bytes = r.bytes, lwt = disksize.stat(text.to_acp(folder)) or 0 })
	end
	return json.encode({ ok = true, done = r.done, bytes = r.bytes })
end

--- Remembers (or with an empty `rec`, forgets) a shortcut the importer made or linked.
---@ffi
---@param appid number the shortcut's appid
---@param rec string json { store, id, made, collection?, installed? } or ""
---@return string json { ok }
function import_remember(appid, rec)
	local ok, v = pcall(json.decode, tostring(rec or ""))
	local ok2 = pcall(importer.remember, tostring(appid), ok and type(v) == "table" and v or nil)
	return json.encode({ ok = ok2 })
end

--- What the importer made: { [shortcut appid] = record }.
---@ffi
---@return string json { ok, records }
function import_records()
	local ok, r = pcall(importer.all)
	return json.encode({ ok = ok, records = ok and r or {} })
end

--- The store launcher (gpe_store.exe) for launcher-store games, compiled on first use.
---@ffi
---@return string json { ok, path?, error? }
function import_launcher()
	local ok, path, err = pcall(importer.launcher)
	return json.encode({ ok = ok and path ~= nil, path = ok and path or nil, error = ok and err or tostring(path) })
end

--- Opens the store's install dialog for an owned game that is not installed.
---@ffi
---@param store string "epic"
---@param app string the store's app name
---@param ns string the catalog namespace
---@param item string the catalog item id
---@return string json { ok, error? }
function import_install(store, app, ns, item)
	logger:info("opening the store's own program to install a game: " .. tostring(store or "")) -- the last line there is when the PC goes down with it
	local ok, r, err = pcall(importer.install, tostring(store or ""), tostring(app or ""), tostring(ns or ""), tostring(item or ""))
	return json.encode({ ok = ok and r == true, error = ok and err or tostring(r) })
end

--- Forgets what other features kept about a shortcut the importer removed again (its date added, its measured size).
---@ffi
---@param appid number the removed shortcut's appid
---@return string json { ok }
function import_forget_traces(appid)
	local id = tostring(appid or "")
	if not id:match("^%d+$") then
		return json.encode({ ok = false })
	end
	local ok = pcall(function()
		local ids = date_added:get("ids", {})
		if ids[id] ~= nil then
			ids[id] = nil
			date_added.data.ids = ids
			date_added:save()
		end
		if sizes_store.data[id] ~= nil then
			sizes_store:delete(id)
		end
		playtime.forget(id)
	end)
	return json.encode({ ok = ok })
end

local accounts = require("accounts")

local function acct(fn, ...)
	local ok, r = pcall(fn, ...)
	if not ok then
		logger:warn("[accounts] a request failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false, error = "Something went wrong. Try again." })
	end
	return json.encode(r)
end

--- Which stores are signed in (never any token).
---@ffi
---@return string json { [store]: { signedIn, needsSignIn, available, name?, since? } }
function accounts_status()
	return acct(accounts.status)
end

--- Where the sign-in window starts.
---@ffi
---@param store string "epic" | "gog" | "itch"
---@param challenge string PKCE challenge (itch)
---@param state string anti-forgery value (itch)
---@return string json { ok, url?, redirect?, error? }
function accounts_auth_url(store, challenge, state)
	return acct(accounts.auth_url, tostring(store or ""), tostring(challenge or ""), tostring(state or ""))
end

--- Exchanges the code the sign-in window caught and keeps the sign-in.
---@ffi
---@param store string "epic" | "gog" | "itch"
---@param code string the one-time code
---@param verifier string PKCE verifier (itch)
---@return string json { ok, name?, error? }
function accounts_finish(store, code, verifier)
	return acct(accounts.finish, tostring(store or ""), tostring(code or ""), tostring(verifier or ""))
end

--- Optional itch.io sign-in with an API key the user made on itch.io. The key is checked, then kept encrypted; never returned.
---@ffi
---@param key string
---@return string json { ok, name?, error? }
function accounts_itch_key(key)
	return acct(accounts.itch_key, tostring(key or ""))
end

--- The address that opens a page of the store's website already signed in (Epic only; a one-time code, never a token).
---@ffi
---@param store string "epic"
---@param url string the page to open
---@return string json { ok, url? }
function accounts_web_url(store, url)
	return acct(accounts.web_url, tostring(store or ""), tostring(url or ""))
end

--- The short-lived GOG access token, for the one request that signs GOG's website in in Steam's own browser.
---@ffi
---@param store string "gog"
---@return string json { ok, value? }
function accounts_web_session(store)
	return acct(accounts.web_session, tostring(store or ""))
end

--- Renews the sign-ins that are due (force: all of them).
---@ffi
---@param force boolean
---@return string json the same as accounts_status
function accounts_refresh(force)
	return acct(accounts.refresh, force == true)
end

--- Ends a sign-in and forgets its tokens.
---@ffi
---@param store string "epic" | "gog" | "itch"
---@return string json the same as accounts_status
function accounts_sign_out(store)
	pcall(function()
		require("owned").forget(tostring(store or ""))
	end)
	return acct(accounts.sign_out, tostring(store or ""))
end

--- For tests until the itch.io client id is built in.
---@ffi
---@param id string
---@return string json { ok }
function accounts_set_itch_client(id)
	return acct(function()
		return { ok = accounts.set_itch_client(tostring(id or "")) }
	end)
end

--- "Use my browser": starts waiting for the store's answer in the system browser.
---@ffi
---@param store string "epic" | "gog" | "itch"
---@return string json { ok }
function accounts_browser_watch(store)
	return acct(require("signinwatch").start, tostring(store or ""))
end

---@ffi
---@return string json { ready, answer? }
function accounts_browser_poll()
	return acct(require("signinwatch").poll, accounts.unseal)
end

---@ffi
---@return string json { ok }
function accounts_browser_stop()
	return acct(require("signinwatch").stop)
end

--- Reads the signed-in accounts' libraries, a few requests per call: call again while `more`.
---@ffi
---@param first boolean starts a round: stores that failed are asked again
---@param force boolean refetch lists that are still fresh
---@return string json { more, changed, errors }
function owned_sync(first, force)
	local ok, r = pcall(function()
		return require("owned").sync(first == true, force == true, importer.launcher_titles())
	end)
	if not ok then
		logger:warn("[owned] sync failed: " .. tostring(r):sub(1, 200))
		return json.encode({ more = false, changed = false, errors = { all = "failed" } })
	end
	return json.encode(r)
end

local function storebrowser_call(name, ...)
	local args = { ... }
	local ok, r = pcall(function()
		return require("storebrowser")[name](unpack(args))
	end)
	if not ok then
		logger:warn("[storebrowser] " .. name .. " failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false, reason = "the store browser failed" })
	end
	return json.encode(r == nil and { ok = true } or r)
end
--- Starts the store browser's helper (or finds the running one): the panel then connects to it. Slow the first time (it is built then).
---@ffi
---@param force boolean end a running helper first
---@param sim string debug only: "noCsc", "noRuntime" or "startFail" make the start fail the way that case does ("" = normal)
---@return string json { ok, port?, secret?, runtime?, reason? }
function storebrowser_start(force, sim)
	return storebrowser_call("start", force and true or false, type(sim) == "string" and sim ~= "" and sim or nil)
end
--- Ends the store browser's helper at once (and every WebView2 process of its own).
---@ffi
---@return string json { ok }
function storebrowser_stop()
	return storebrowser_call("stop")
end
--- What the store browser is made of, for Run diagnostics (read-only).
---@ffi
---@return string json
function storebrowser_status()
	return storebrowser_call("status")
end

--- The `find` pattern of each served-code patch, from the one list Millennium also uses (backend/patch_specs.lua). For Run diagnostics (read-only).
---@ffi
---@return string json { ok: boolean, patterns: table<string, string> }
function patch_patterns()
	local ok, specs = pcall(require, "patch_specs")
	if not ok then
		return json.encode({ ok = false, error = tostring(specs) })
	end
	return json.encode({ ok = true, patterns = specs.finds() })
end
local function itch_call(name, ...)
	local args = { ... }
	local ok, r = pcall(function()
		return require("itch")[name](unpack(args))
	end)
	if not ok then
		logger:warn("[itch] " .. name .. " failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false })
	end
	return json.encode(r)
end

--- The download queue of all three stores (downloads.lua).
local function dl_call(name, ...)
	local args = { ... }
	local ok, r = pcall(function()
		return require("downloads")[name](unpack(args))
	end)
	if not ok then
		logger:warn("[download] " .. name .. " failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false })
	end
	return json.encode(r)
end

--- What an itch.io game page is.
---@ffi
---@param url string the game's page
---@return string json { ok, id?, title?, cover?, free? }
function itch_page(url)
	return itch_call("page", tostring(url or ""))
end

--- The files of an itch.io game this account may download (its own, or free for everyone) that can run on Windows.
---@ffi
---@param game string itch.io game id
---@return string json { ok, reason?, uploads?: { id, name, size, demo }[] }
function itch_uploads(game)
	return itch_call("uploads", tostring(game or ""))
end

--- A file the user downloaded themself: can it be installed? (itch.io games whose author keeps the files on another site)
---@ffi
---@param path string
---@return string json { ok, path?, name?, size?, why? = "kind" | "gone" }
function itch_own_file(path)
	return itch_call("own_file", tostring(path or ""))
end

--- Archives that came into the Downloads folder since a moment (only asked while the install window waits for one).
---@ffi
---@param since number unix seconds
---@return string json { ok, files = { path, name, size }[] }
function itch_new_files(since)
	return itch_call("new_files", tonumber(since) or os.time())
end

---@ffi
---@param appid number the shortcut the game belongs to
---@param game string
---@param upload string an upload of itch.io, or "own:" and the path of a file the user downloaded
---@param title string names the game's new folder
---@param root string the folder it is made in
---@return string json { ok, error? }
function itch_download(appid, game, upload, title, root)
	return itch_call("start", string.format("%.0f", tonumber(appid) or 0), tostring(game or ""), tostring(upload or ""), tostring(title or ""), tostring(root or ""))
end

--- Makes the desktop and / or start menu shortcut of an installed game (a .lnk to its exe, in the game's own folder as working directory).
--- A hidden PowerShell with the Windows shell object does it; nothing is made when the exe does not exist.
---@ffi
---@param exe string the game's exe
---@param title string the shortcut's name
---@param desktop boolean
---@param startmenu boolean
---@param into string|nil a folder that gets every shortcut instead of the desktop / start menu (the diagnostics' throwaway test); "" = the real places
---@return string json { ok, made = { "desktop", "startmenu" }, error? }
function make_shortcuts(exe, title, desktop, startmenu, into)
	exe = tostring(exe or "")
	local name = tostring(title or ""):gsub('[<>:"/\\|?*%c]', " "):gsub("%s+", " "):gsub("^[%s.]+", ""):gsub("[%s.]+$", "")
	if exe == "" or name == "" then return json.encode({ ok = false, error = "no program to point at" }) end
	local f = io.open(exe, "rb")
	if not f then return json.encode({ ok = false, error = "the game's program is not there" }) end
	f:close()
	local function q(x) return "'" .. tostring(x):gsub("'", "''") .. "'" end
	local dir = exe:match("^(.*)[\\/][^\\/]*$") or ""
	local script = "$s=New-Object -ComObject WScript.Shell;"
	local made = {}
	local function one(where, folder)
		script = script .. string.format("$l=$s.CreateShortcut((Join-Path %s %s));$l.TargetPath=%s;$l.WorkingDirectory=%s;$l.IconLocation=%s;$l.Save();", folder, q(name .. ".lnk"), q(exe), q(dir), q(exe))
		made[#made + 1] = where
	end
	into = tostring(into or "")
	if desktop == true or desktop == "true" then one("desktop", into ~= "" and q(into) or "[Environment]::GetFolderPath('Desktop')") end
	if startmenu == true or startmenu == "true" then one("startmenu", into ~= "" and q(into) or "[Environment]::GetFolderPath('Programs')") end
	if #made == 0 then return json.encode({ ok = true, made = made }) end
	proc.run_wait('powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "' .. script:gsub('"', '\\"') .. '"', 20000)
	return json.encode({ ok = true, made = made })
end

--- Diagnostics: makes a throwaway file in a temp folder, puts a shortcut to it next to it, reads the shortcut's target back and deletes everything.
---@ffi
---@return string json { ok, target?, error? }
function shortcut_selftest()
	local base = (os.getenv("TEMP") or os.getenv("TMP") or "C:\\Windows\\Temp"):gsub("/", "\\"):gsub("\\+$", "")
	local dir = base .. "\\gpe_shortcut_test_" .. tostring(os.time()) .. tostring(math.random(1000, 9999))
	proc.run_wait('cmd.exe /c mkdir "' .. dir .. '"', 8000)
	local exe = dir .. "\\gpe_test.exe"
	local f = io.open(exe, "wb")
	if not f then return json.encode({ ok = false, error = "could not make the temp file" }) end
	f:write("MZ")
	f:close()
	local made = json.decode(make_shortcuts(exe, "gpe test", true, false, dir)) or {}
	local out = dir .. "\\result.txt"
	proc.run_wait('powershell.exe -NoProfile -NonInteractive -Command "$s=New-Object -ComObject WScript.Shell; $l=$s.CreateShortcut(\'' .. dir .. '\\gpe test.lnk\'); Set-Content -LiteralPath \'' .. out .. '\' -Value $l.TargetPath -NoNewline"', 20000)
	local r = io.open(out, "rb")
	local target = r and r:read("*a") or nil
	if r then r:close() end
	proc.run_wait('cmd.exe /c rmdir /s /q "' .. dir .. '"', 8000)
	local gone = io.open(exe, "rb")
	if gone then gone:close() end
	local function tail(p) return tostring(p or ""):lower():match("(gpe_shortcut_test_[^\\]*\\gpe_test%.exe)$") end
	return json.encode({ ok = made.ok == true and tail(target) ~= nil and tail(target) == tail(exe) and not gone, target = target, expected = exe, left_behind = gone ~= nil })
end

--- The Windows installers GOG offers for an owned game (to install it without GOG Galaxy).
---@ffi
---@param game string
---@return string json { ok, reason?, uploads? = [{ id, name, size }] }
function gog_installers(game)
	return itch_call("gog_installers", tostring(game or ""))
end

---@ffi
---@param appid number the shortcut the game belongs to
---@param game string
---@param installer string
---@param title string names the game's new folder
---@param root string the folder it is made in
---@param kept string "" or the folder an earlier uninstall kept the saved games in (the game goes back into it; `root` is then unused)
---@return string json { ok, error? }
function gog_download(appid, game, installer, title, root, kept)
	return itch_call("gog_start", string.format("%.0f", tonumber(appid) or 0), tostring(game or ""), tostring(installer or ""), tostring(title or ""), tostring(root or ""), tostring(kept or ""))
end

--- Free space and drive size of each install location, and (GOG) the folder the game had before an uninstall. Read only.
---@ffi
---@param roots string json list of folders
---@param title string the game's title
---@param game string the store's id of the game
---@param hint string "" or the folder remembered from the uninstall
---@param store string "gog", "itch"
---@return string json { ok, places: { path, present, free?, total? }[], kept?: same }
function install_places(roots, title, game, hint, store)
	return itch_call("places", tostring(roots or "[]"), tostring(title or ""), tostring(game or ""), tostring(hint or ""), tostring(store or ""))
end

--- Free space and drive size for plain folders (Settings > Add games > Install locations).
---@ffi
---@param roots string json list of folders
---@return string json { ok, places: { path, present, free?, total? }[] }
function disk_places(roots)
	return itch_call("places", tostring(roots or "[]"), "", "", "", "")
end

--- The list icon of an itch.io game: the one in its program, else the given picture (a PNG made from its cover). Kept as a file, which is
--- what Steam takes.
---@ffi
---@param appid number
---@param exe string "" when the game is not downloaded
---@param b64 string "" or a PNG
---@return string json { ok, path? }
function itch_icon(appid, exe, b64)
	return itch_call("icon", string.format("%.0f", tonumber(appid) or 0), tostring(exe or ""), tostring(b64 or ""))
end

--- Is the program of a downloaded game still there?
---@ffi
---@param exe string
---@return string json { state: "here" | "gone" | "unknown" }
function itch_file_state(exe)
	return itch_call("file_state", tostring(exe or ""))
end

--- Moves a downloaded game's folder to the Recycle Bin.
---@ffi
---@param folder string
---@param exe string the program in it that the shortcut starts
---@return string json { ok, error? }
function itch_uninstall(folder, exe)
	return itch_call("uninstall", tostring(folder or ""), tostring(exe or ""))
end

--- Uninstalls a GOG game with GOG's own uninstaller; `itch_uninstall_state` tells how it went.
---@ffi
---@param game string GOG product id
---@return string json { ok, error? }
function gog_uninstall(game)
	return itch_call("gog_uninstall", tostring(game or ""))
end

---@ffi
---@return string json { done, ok?, error? }
function itch_uninstall_state()
	return itch_call("uninstall_state")
end

local function care_call(name, ...)
	local args = { ... }
	local ok, r = pcall(function()
		return require("care")[name](unpack(args))
	end)
	if not ok then
		logger:warn("[care] " .. name .. " failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false })
	end
	return json.encode(r)
end

--- Games installed by this plugin that have a newer version (kept for some hours; `force` asks the stores now).
---@ffi
---@param force boolean
---@param peek boolean only what is known, no store is asked
---@return string json { ok, at, list: { store, game, appid?, title, folder, have, offer, size?, dlc? }[], missed?, mine, busy? }
function care_updates(force, peek)
	return care_call("updates", force == true or force == "true", peek == true or peek == "true")
end

--- Update, check, repair, or a DLC more or less, for a game this plugin installed.
---@ffi
---@param appid number
---@param store string
---@param game string
---@param what string "update" | "verify" | "repair" | "add" | "remove"
---@param dlc string
---@return string json { ok, queued?, error? }
function care_start(appid, store, game, what, dlc)
	return care_call("start", string.format("%.0f", tonumber(appid) or 0), tostring(store or ""), tostring(game or ""), tostring(what or ""), tostring(dlc or ""))
end

--- An installed game as the Game files window shows it; no store is asked.
---@ffi
---@param appid number
---@param store string
---@param game string
---@return string json { ok, title, folder, version?, name?, size?, updatable, dlc? }
function care_details(appid, store, game)
	return care_call("details", string.format("%.0f", tonumber(appid) or 0), tostring(store or ""), tostring(game or ""))
end

--- The DLC the account owns for an Epic game (kept for a day).
---@ffi
---@param game string
---@param force boolean
---@return string json { ok, at?, list?, reason? }
function care_dlc(game, force)
	return care_call("dlc", tostring(game or ""), force == true or force == "true")
end

--- The DLC the account owns for a GOG game this plugin installed, and which of it is here. Ask again while `busy`.
---@ffi
---@param appid number
---@return string json { ok, list?, busy?, reason? }
function care_gog_dlc(appid)
	return care_call("gog_dlc", string.format("%.0f", tonumber(appid) or 0))
end

--- The add-ons the account owns for an installed Xbox game, and which of them are here. Ask again while `busy`.
---@ffi
---@param game string its product id
---@return string json { ok, list?, busy?, reason? }
function xbox_dlc(game)
	local ok, r = pcall(function() return require("xbox").dlc(game) end)
	if not ok then
		logger:warn("[xbox] dlc failed: " .. tostring(r):sub(1, 200))
	end
	return json.encode(ok and r or { ok = false, reason = "offline", list = {} })
end

--- After an update: the program the shortcut has to start from now on; no `exe` when the one it has is still right.
---@ffi
---@param exe string
---@param folder string
---@param programs string
---@param title string
---@return string json { exe? }
function care_program(exe, folder, programs, title)
	local ok, r = pcall(function() return require("care").program(exe, folder, programs, title) end)
	return json.encode({ exe = ok and r or nil, error = not ok and tostring(r) or nil })
end

--- Run diagnostics: the rules for updates, on made-up data; and what is noted about our installs. `loose`: with the rules off.
---@ffi
---@param loose boolean
---@return string json { bad: string[], installs, gone, nolist, halves }
function care_probe(loose)
	return care_call("probe", loose == true or loose == "true")
end

---@ffi
---@return string json { [appid]: { state, done, total, title, game, order, folder?, exe?, error?, note?, part? } }
function itch_status()
	return dl_call("status")
end

--- Steam's download limit for the store downloads, kilobits per second (0 = none). A running download follows it within a second.
---@ffi
---@param kbit number
---@return string json { ok }
function store_limit(kbit)
	local sh = require("itch").shared
	pcall(function() require("fs").create_directories(require("paths").data("downloads")) end)
	return json.encode({ ok = sh.write(sh.limit_file(), string.format("%d", math.max(0, tonumber(kbit) or 0))) })
end

--- Run diagnostics: a few seconds of Steam's own setup file at `kbit`, straight and the way Epic's downloads go. Asked again for the answer.
---@ffi
---@param kbit number
---@param start boolean
---@return string json { ok, runs? = { { bytes, ms }, ... }, error? }
function store_limit_probe(kbit, start)
	local sh = require("itch").shared
	local dir = require("paths").data("brake-test"):gsub("/", "\\")
	if start then
		local exe = sh.helper()
		pcall(function() require("fs").create_directories(dir) end)
		os.remove(dir .. "\\answer.txt")
		if not exe or not sh.write(dir .. "\\limit.txt", string.format("%d", kbit)) then
			return json.encode({ ok = false, error = "the download helper could not be made" })
		end
		local ok = require("proc").spawn_hidden('"' .. exe .. '" --brake https://cdn.steamstatic.com/client/installer/SteamSetup.exe "' .. dir .. '\\answer.txt"')
		return json.encode({ ok = ok and true or false })
	end
	local s = sh.read(dir .. "\\answer.txt")
	if not s or s == "" then
		return json.encode({ ok = true })
	end
	os.remove(dir .. "\\answer.txt")
	os.remove(dir .. "\\limit.txt")
	local runs = {}
	for n, ms in s:gmatch("(%d+) (%d+)") do
		runs[#runs + 1] = { tonumber(n), tonumber(ms) }
	end
	return json.encode({ ok = #runs == 2, runs = runs, error = #runs ~= 2 and s:sub(1, 160) or nil })
end

--- Run diagnostics: is a drive that is not connected recognised (`away`), and one that is (`here` = false)?
---@ffi
---@return string json { skipped?, away?, here? }
function store_probe_drive()
	return dl_call("probe_drive")
end

--- Stops a download so that it can go on later.
---@ffi
---@param appid number
---@return string json { ok }
function store_pause(appid)
	return dl_call("pause", string.format("%.0f", tonumber(appid) or 0))
end

--- Goes on with a paused or waiting download now; the one that runs waits.
---@ffi
---@param appid number
---@return string json { ok }
function store_resume(appid)
	return dl_call("resume", string.format("%.0f", tonumber(appid) or 0))
end

--- Pauses the whole queue, or lets it go on.
---@ffi
---@param on boolean
---@return string json { ok }
function store_hold(on)
	return dl_call("hold", on == true or on == "true")
end

--- Moves a download in the queue (0 = the one that runs).
---@ffi
---@param appid number
---@param place number
---@return string json { ok }
function store_move(appid, place)
	return dl_call("move", string.format("%.0f", tonumber(appid) or 0), tonumber(place) or -1)
end

---@ffi
---@param appid number
---@return string json { ok }
function itch_cancel(appid)
	return dl_call("cancel", string.format("%.0f", tonumber(appid) or 0))
end

--- Run diagnostics: is the program of a game with special letters in its name found after a download?
---@ffi
---@return string json { ok, name?, picked?, listed?, error? }
function itch_probe_names()
	return itch_call("probe_names")
end

---@ffi
---@param appid number
---@return string json { ok }
function itch_clear(appid)
	return dl_call("clear", string.format("%.0f", tonumber(appid) or 0))
end

--- Moving an installed Epic game between this plugin and Epic's launcher (epic_move.lua), without a new download.
local function move_call(name, ...)
	local args = { ... }
	local ok, r = pcall(function()
		return require("epic_move")[name](unpack(args))
	end)
	if not ok then
		logger:warn("[epic] move " .. name .. " failed: " .. tostring(r):sub(1, 200))
	end
	return json.encode(ok and r or { ok = false, done = true, error = "it did not work" })
end

---@ffi
---@return string json { ok, launcher: is Epic's launcher on this PC, open: is it running }
function epic_move_state()
	return move_call("state")
end

---@ffi
---@param app string
---@param to string "epic" | "here"
---@param close boolean Epic's launcher is asked to close first
---@return string json { ok, error? }
function epic_move_start(app, to, close)
	return move_call("start", app, to, close == true or close == "true")
end

---@ffi
---@return string json { step, done, error? }
function epic_move_step()
	return move_call("step")
end

---@ffi
---@param loose boolean
---@return string json { bad, state }
function epic_move_probe(loose)
	return move_call("probe", loose == true or loose == "true")
end

local function epic_call(name, ...)
	local args = { ... }
	local ok, r = pcall(function()
		return require("epic")[name](unpack(args))
	end)
	if not ok then
		logger:warn("[epic] " .. name .. " failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false })
	end
	return json.encode(r)
end

--- legendary, the optional program that installs Epic games without the Epic launcher: is it downloaded, and what the download is.
---@ffi
---@return string json { present, version, size, license }
function epic_module()
	return epic_call("module")
end

--- Downloads legendary (pinned version, size and SHA-256).
---@ffi
---@return string json { ok, error? }
function epic_module_get()
	return epic_call("module_start")
end

---@ffi
---@return string json { state, done, total, error? }
function epic_module_state()
	return epic_call("module_state")
end

---@ffi
---@return string json { ok }
function epic_module_cancel()
	return epic_call("module_cancel")
end

--- comet, the optional program that lets GOG games earn achievements without GOG Galaxy (comet.lua).
---@ffi
---@param what string "module" | "module_start" | "module_state" | "direct_on" | "direct_off" (start GOG games without Galaxy) | "service_on" | "service_off" | "service_state" | "ready"
---@return string json
function comet_module(what)
	local comet = require("comet")
	local fn = ({ module = comet.module, module_start = comet.module_start, module_state = comet.module_state,
		service_on = comet.service_on, service_off = comet.service_off, service_state = comet.service_state, ready = comet.ready,
		direct_on = function() return comet.direct(true) end, direct_off = function() return comet.direct(false) end, check = comet.check, check_loose = function() return comet.check(true) end })[tostring(what or "")]
	local ok, r = pcall(fn or function() return { ok = false, error = "unknown" } end)
	return json.encode(ok and r or { ok = false, state = "error", error = tostring(r) })
end

local function xbox_call(name, ...)
	local args = { ... }
	local ok, r = pcall(function()
		return require("xbox")[name](unpack(args))
	end)
	if not ok then
		logger:warn("[xbox] " .. name .. " failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false, error = "the backend had a problem" })
	end
	return json.encode(r)
end

--- Reads anew which Microsoft Store games Windows has installed, in the background; `xbox_fresh` says when it is there.
---@ffi
---@param online boolean false = packages not seen before are not looked up in Microsoft's catalogue
---@return string json { ok, at?, error? }
function xbox_refresh(online)
	return xbox_call("refresh", online ~= false)
end

---@ffi
---@param at number what `xbox_refresh` answered
---@return string json { done, error? }
function xbox_fresh(at)
	return xbox_call("fresh", tonumber(at) or 0)
end

---@ffi
---@return string json { path?, present?, free?, total?, services? } the drive the newest Xbox game went to; services = Gaming Services are there
function xbox_drive()
	return xbox_call("drive")
end

--- Installs a Microsoft Store game (in the download queue).
---@ffi
---@param appid number the shortcut the game belongs to
---@param id string product id
---@param title string
---@param family string its package family
---@param size number bytes, as far as known
---@return string json { ok, queued?, error? }
function xbox_install(appid, id, title, family, size)
	return xbox_call("start", string.format("%.0f", tonumber(appid) or 0), tostring(id or ""), tostring(title or ""), tostring(family or ""), tonumber(size) or 0)
end

--- Copies the game's data, then lets Windows remove the game; `xbox_uninstall_state` tells how it went.
---@ffi
---@param id string product id
---@return string json { ok, error? }
function xbox_uninstall(id)
	return xbox_call("uninstall", tostring(id or ""))
end

---@ffi
---@return string json { done, ok?, error?, kept? }
function xbox_uninstall_state()
	return xbox_call("uninstall_state")
end

--- The product ids of PC Game Pass right now.
---@ffi
---@param market string two letters
---@return string json { ok, ids?, at? }
function xbox_pass(market)
	return xbox_call("pass", tostring(market or ""))
end

--- The number Xbox knows a game by, from its product id.
---@ffi
---@param id string
---@return string json { title? }
function xbox_title(id)
	local ok, n = pcall(function()
		return require("xbox").title_number(tostring(id or ""), true)
	end)
	return json.encode({ title = ok and n or nil, ok = ok })
end

--- Achievements from the signed-in Xbox account, as Xbox sends them (read only).
---@ffi
---@param title string Xbox's number of the game
---@param what string "all" | "count" (how many are unlocked)
---@param more string where the next part starts, or ""
---@param lang string "en-US"
---@return string json { ok, who?, data?, error? }
function xbox_achievements(title, what, more, lang)
	local ok, r = pcall(function()
		return require("xboxlive").achievements(title, what, more, lang)
	end)
	if ok then
		return r
	end
	logger:warn("[xbox] achievements failed: " .. tostring(r):sub(1, 200))
	return json.encode({ ok = false, error = "refused" })
end

--- Run diagnostics: a made-up list of the Store app and made-up products go through the readers. `loose` = without the rules (its break).
---@ffi
---@param loose boolean
---@return string json { ids, games }
function xbox_live_probe(loose)
	local ok, r = pcall(function()
		local xl = require("xboxlive")
		local function own(id, more)
			local e = { ProductId = id, ProductKind = "Game", Status = "Active", IsTrial = false, EndDateUtc = "9999-12-31T00:00:00" }
			for k, v in pairs(more or {}) do
				e[k] = v
			end
			return e
		end
		local ids = xl.read_entitlements("\239\187\191" .. json.encode({ LastFullSync = "2026-01-01", Entitlements = {
			own("9DIAGOWNED01"), own("9DIAGOWNED01"), own("9DIAGOWNED02", { EndDateUtc = "2115-01-01T00:00:00" }),
			own("9DIAGPASS001", { EndDateUtc = "2027-03-01T00:00:00" }), own("9DIAGTRIAL01", { IsTrial = true }), own("9DIAGADDON01", { ProductKind = "Durable" }), own("9DIAGADDON02", { ProductKind = "Durable", EndDateUtc = "2020-01-01T00:00:00" }),
			own("9DIAGBACK001", { Status = "Revoked" }), own("bad id"), "damaged",
		} }), 2026, loose == true)
		local addons = xl.read_entitlements(json.encode({ Entitlements = { own("9DIAGOWNED01"), own("9DIAGADDON01", { ProductKind = "Durable" }), own("9DIAGADDON02", { ProductKind = "Durable", EndDateUtc = "2020-01-01T00:00:00" }) } }), 2026, loose == true, "Durable")
		local dlc = require("xbox").dlc_list("9DIAGADDON01\t1\t86097920\tDiag.AddOn_abcdefghjkmnp\thttps://a.b/c\tBonus: Hats\n9DIAGADDON02\t0\t5\tbad family\t\tx\n9DIAGADDON03\t3\t0\t-\t\tSong\nend\n") or {}
		local function product(on, kind)
			local packages = on and { { PlatformDependencies = { { PlatformName = on } } } } or nil
			return xl.read_product({ ProductId = "X", ProductKind = kind or "Game", Properties = { PackageFamilyName = "Diag.Game_abc123" }, LocalizedProperties = { { ProductTitle = "Diag", Images = { { ImagePurpose = "Poster", Uri = "//a/b" } } } }, DisplaySkuAvailabilities = { { Sku = { Properties = { Packages = packages } } } } })
		end
		local pc = product("Windows.Desktop")
		return { addons = table.concat(addons, " "), dlc = #dlc == 2 and dlc[2].none and dlc[1].pic and dlc[1].have and dlc[1].size == 86097920 and dlc[1].title == "Bonus: Hats" and not require("xbox").dlc_list("half"), ids = table.concat(ids, " "), pc = pc and pc.cover or "", console = product("Windows.Xbox") ~= false, bundle = product(nil) ~= false, app = product("Windows.Desktop", "Application") ~= false, broken = xl.read_entitlements("{dam", 2026) ~= nil }
	end)
	local okk, lost = pcall(function()
		return require("owned").probe_kept()
	end)
	return json.encode({ ok = ok, got = ok and r or nil, error = not ok and tostring(r) or nil, lost = okk and lost or tostring(lost) })
end

---@ffi
---@return string json { game?, result?, check?, at? }
function xbox_last_start()
	return xbox_call("last_start")
end

---@ffi
---@param on boolean
---@param key number Windows' key code
---@param mod number 1 Alt + 2 Ctrl + 4 Shift + 8 Windows
---@return string json { ok, error? }: Steam's overlay above Xbox games, for the next start
function xbox_layer_set(on, key, mod)
	local ok, r = pcall(function()
		return require("xbox_layer").set(on == true, key, mod)
	end)
	return json.encode(ok and r or { ok = false, error = "the backend had a problem" })
end

---@ffi
---@param check boolean also try whether this PC can show it
---@return string json { ok, on?, key?, mod?, last?, layer? }
function xbox_layer_state(check)
	local ok, r = pcall(function()
		return require("xbox_layer").state(check == true)
	end)
	return json.encode(ok and r or { ok = false, error = "the backend had a problem" })
end

---@ffi
---@param loose boolean the copy of saves passes over a file in use (has to be noticed)
---@return string json { ok, error? }
function xbox_probe_start(loose)
	return xbox_call("probe_start", loose == true)
end

---@ffi
---@return string json { done, copy?, cli?, queue?, answers?, stuck?, store?, services?, app? }
function xbox_probe()
	return xbox_call("probe")
end

--- Size of an Epic game before it is installed.
---@ffi
---@param app string Epic's app name
---@return string json { ok, reason?, title?, download?, disk?, packs? }
function epic_info(app)
	return epic_call("info", tostring(app or ""))
end

---@ffi
---@param appid number the shortcut the game belongs to
---@param app string Epic's app name
---@param title string names the game's new folder
---@param root string the folder it is made in
---@param kept string "" or the folder an earlier uninstall kept (the game goes back into it)
---@param dlc string app names of the DLC to install with it, comma separated ("" = none)
---@param packs string ids of the optional packs to install with it, comma separated ("" = none)
---@return string json { ok, queued?, error? }
function epic_download(appid, app, title, root, kept, dlc, packs)
	return epic_call("start", string.format("%.0f", tonumber(appid) or 0), tostring(app or ""), tostring(title or ""), tostring(root or ""), tostring(kept or ""), tostring(dlc or ""), tostring(packs or ""))
end

--- An Epic game this plugin installed is starting: keeps the sign-in valid for it.
---@ffi
---@return string json { ok, reason? }
function epic_ready()
	return epic_call("ready")
end

--- Whether the last such game was signed in when it started.
---@ffi
---@return string json { app?, signin?, at? }
function epic_last_start()
	return epic_call("last_start")
end

--- For Run diagnostics: a signed-in start without the game.
---@ffi
---@return string json { signin?, skipped?, error? }
function epic_try_signin()
	return epic_call("try_signin")
end

--- For Run diagnostics: the games of Epic's own launcher, as the plugin and as the start helper see them.
---@ffi
---@return string json { launcher?, installed, lines?, read?, owned, details, helper, error? }
function epic_launcher_check()
	local ok, r = pcall(function() return require("epic_launcher").check() end)
	return json.encode(ok and r or { error = tostring(r) })
end

--- For Run diagnostics: the module and its config folder.
---@ffi
---@return string json { present, version, config, writable, runs?, games }
function epic_check()
	return epic_call("check")
end

--- For Run diagnostics, read only: legendary's checksum, leftover sign-in files, its installed games, leftover jobs.
---@ffi
---@return string json { sha, user_files, installed, records, markers, stale_jobs, stale_files }
function epic_audit()
	return epic_call("audit")
end

--- Uninstalls an Epic game this plugin installed; `itch_uninstall_state` tells how it went.
---@ffi
---@param app string Epic's app name
---@return string json { ok, error?, folder? }
function epic_uninstall(app)
	return epic_call("uninstall", tostring(app or ""))
end

--- After an Epic or GOG uninstall: removes the game's folder when nothing was kept in it.
---@ffi
---@param folder string
---@return string json { kept }
function store_tidy(folder)
	return epic_call("tidy", tostring(folder or ""))
end

--- Run diagnostics: `store_tidy` on two made-up folders.
---@ffi
---@return string json { empty, saves, save }
function store_probe_tidy()
	return epic_call("probe_tidy")
end

-- ---- cloud saves (read only so far) ----

local function cloud_call(name, ...)
	local args = { ... }
	local ok, r = pcall(function()
		return require("cloudsaves")[name](unpack(args))
	end)
	if not ok then
		logger:warn("[saves] " .. name .. " failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false, done = true, error = "failed" })
	end
	return json.encode(r)
end

--- Looks at the saves of Epic or GOG games, here and in the store's cloud. Changes nothing. The answer comes from `cloud_found`.
---@ffi
---@param store string "epic" | "gog"
---@param ids string json list of the store's game ids, "" = all
---@return string json { ok, error?, count? }
function cloud_look(store, ids)
	return cloud_call("look", tostring(store or ""), tostring(ids or ""))
end

---@ffi
---@param store string
---@return string json { done, error?, games? }
function cloud_found(store)
	return cloud_call("found", tostring(store or ""))
end

local function keep_call(name, ...)
	local ok, r = pcall(require("savecopies")[name], ...)
	if not ok then
		logger:warn("[saves] " .. name .. " failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false, done = true, why = "failed", error = "failed" })
	end
	return json.encode(r)
end

--- The save folders of a game that exist on this PC. `key` = the shortcut or game in the library (the user's own choice hangs on it).
---@ffi
---@param key number
---@param appid number the real Steam AppID (0 when unknown)
---@param game_dir string
---@param hints string json { names, exe }
---@return string json { places: { folder, source, store? }[], registry? }
function save_places(key, appid, game_dir, hints)
	local ok, h = pcall(json.decode, hints)
	h = ok and type(h) == "table" and h or {}
	return keep_call("places", string.format("%d", tonumber(key) or 0), appid, { game_dir = game_dir ~= "" and game_dir or nil, steam_dir = millennium.steam_path(), names = h.names, exe = h.exe })
end

--- Run diagnostics: is a damaged data file set aside? `loose`: without that protection.
---@ffi
---@param loose boolean
---@return string json { ok, error?, found }
function store_probe(loose)
	local ok, r = pcall(function() return require("store").probe((require("paths").data("x.json"):gsub("[/\\]x%.json$", "")), loose == true) end)
	return json.encode(ok and r or { ok = false, error = tostring(r) })
end

--- The user says which folder it is; "" = back to what we find.
---@ffi
---@param key number
---@param path string
---@return string json { ok }
function save_choose(key, path)
	return keep_call("choose", string.format("%d", tonumber(key) or 0), tostring(path or ""))
end

--- Earlier saves: starts a job (list | copy | restore | use | heal | usage | relocate), `save_answer` has the result.
---@ffi
---@param op string
---@param job string json
---@return string json { ok, ticket?, why? }
function save_job(op, job)
	local ok, j = pcall(json.decode, job)
	return keep_call("start", tostring(op), ok and type(j) == "table" and j or {})
end

---@ffi
---@param ticket string
---@return string json { done, ok?, why?, ... }
function save_answer(ticket)
	return keep_call("answer", tostring(ticket))
end

--- Finishes or undoes a restore that was cut off; called once when the plugin starts.
---@ffi
---@return string json { ok }
function save_startup()
	keep_call("startup")
	return json.encode({ ok = true })
end

--- Where the copies are kept ("" = Saved Games); `path` = "-" only asks.
---@ffi
---@param path string
---@return string json { ok, root }
function save_root(path)
	return keep_call("root", path ~= "-" and tostring(path) or nil)
end

--- Run diagnostics: copies and restores on made-up saves in a folder of our own.
---@ffi
---@param loose boolean the protections switched off (has to be noticed)
---@return string json { bad?, open?, error? }
function save_probe(loose)
	return keep_call("probe", loose == true)
end

local function sync_call(name, ...)
	local args = { ... }
	local ok, r = pcall(function()
		return require("cloudsync")[name](unpack(args))
	end)
	if not ok then
		logger:warn("[saves] sync " .. name .. " failed: " .. tostring(r):sub(1, 200))
		return json.encode({ ok = false, why = "failed" })
	end
	return json.encode(r)
end

--- May this game be synced, and is it on? No store is asked.
---@ffi
---@param appid number
---@return string json { live, store?, title?, on, own?, ok, why? }
function cloud_info(appid)
	return sync_call("info", string.format("%.0f", tonumber(appid) or 0))
end

--- Every game that is synced.
---@ffi
---@return string json { live, on = "id,id", default }
function cloud_on()
	return sync_call("all_on")
end

---@ffi
---@param appid number
---@param to string "on", "off", or "" to follow the global default
---@return string json { ok }
function cloud_enable(appid, to)
	return sync_call("enable", string.format("%.0f", tonumber(appid) or 0), tostring(to or ""))
end

--- Whether Epic and GOG games sync unless something else was chosen for a game.
---@ffi
---@param on boolean
---@return string json { ok }
function cloud_default(on)
	return sync_call("set_default", on == true or on == "true")
end

--- The answer to "Is this copy from your GOG account?".
---@ffi
---@param appid number
---@param yes boolean
---@return string json { ok, why? }
function cloud_vouch(appid, yes)
	return sync_call("vouch", string.format("%.0f", tonumber(appid) or 0), yes == true or yes == "true")
end

--- Syncs one game; the answer comes from `cloud_synced`.
---@ffi
---@param appid number
---@param opts string json { title, playing, cap, pick?, facts? }
---@return string json { ok, ticket?, why? }
function cloud_sync(appid, opts)
	local ok, o = pcall(json.decode, tostring(opts or ""))
	o = ok and type(o) == "table" and o or {}
	return sync_call("start", string.format("%.0f", tonumber(appid) or 0), { title = o.title, playing = o.playing == true, cap = o.cap, pick = o.pick, facts = o.facts })
end

---@ffi
---@param ticket string
---@return string json { done, ok?, why?, what?, did?, here?, cloud?, facts?, reason?, moved? }
function cloud_synced(ticket)
	return cloud_call("synced", tostring(ticket or ""))
end

--- The game starts now: this sync puts nothing into its save folder any more, unless it is at it already ({ stopped = false }: wait for it).
---@ffi
---@param ticket string
---@return string json { stopped }
function cloud_stop(ticket)
	return cloud_call("stop", tostring(ticket or ""))
end

--- Run diagnostics: the rules of the cloud saves, tried on made-up saves.
---@ffi
---@param loose boolean the guards switched off (has to be noticed)
---@return string json { bad?, error? }
function cloud_probe(loose)
	return cloud_call("probe", loose == true)
end

-- ---- the "Plugins & themes" window (homebrew.lua) ----------------------------------------------------------------------------------------------

local function homebrew_call(what, ...)
	local ok, r = pcall(function(...)
		return require("homebrew")[what](...)
	end, ...)
	return json.encode(ok and r or { ok = false, why = "failed", error = tostring(r) })
end

--- Everything on steambrew.app; the last list when the site is away.
---@ffi
---@param away boolean as if the site were away (diagnostics)
---@return string json { ok, live, at, items }
function homebrew_catalogue(away)
	return homebrew_call("catalogue", away == true)
end

--- What a GitHub repository is: a theme, a plugin with a zip to install, or neither.
---@ffi
---@param text string a link or owner/name
---@return string json { ok, item?, package?, why? }
function homebrew_github(text)
	return homebrew_call("github", tostring(text or ""))
end

--- Fetches a release's file: a zip to look into it, a .star to put it into Millennium's folder; homebrew_package_state says how that went.
---@ffi
---@param url string
---@param again boolean an update: may replace the .star put there before
---@return string json { ok, why? }
function homebrew_package(url, again)
	return homebrew_call("package", tostring(url or ""), again == true)
end

---@ffi
---@return string json { busy } or { ok, folder?, why? }
function homebrew_package_state()
	return homebrew_call("package_state")
end

--- Run diagnostics: the rules on made-up lists and archives.
---@ffi
---@param loose boolean the rule about folders switched off (has to be noticed)
---@return string json { bad }
function homebrew_probe(loose)
	return homebrew_call("probe", loose == true)
end
