--[[
	RPC surface callable from the frontend as `backend.<name>(...)`.
]]

local logger     = require("logger")
local millennium = require("millennium")
local Store      = require("store")
local json       = require("json")

-- Lives directly in this plugin's own install folder -- see game-page-enhancer's
-- copy of this comment for why "ext/data/<id>/" doesn't survive a Steam update.
local presets_path = millennium.steam_path() .. "/millennium/plugins/dev.hudock.notesenhancer/presets.json"
local store = Store.new(presets_path)

--- First-run seed: a small, genuinely useful default set so the feature does
--- something out of the box ("auto include hyperlinks") instead of starting
--- empty. `default = true` just marks these as pre-installed for the UI
--- (e.g. to label them differently) -- otherwise a completely normal
--- preset, deletable/editable like any user-added one.
-- SteamDB is strictly numeric-AppID-based (no reliable name-to-slug mapping
-- without actually resolving the AppID, which is game-page-enhancer's job,
-- a separate plugin/data store) -- its preset points at a search query
-- instead of guessing a slug that's usually wrong.
local DEFAULT_PRESETS = {
	{ name = "SteamDB", url_template = "https://steamdb.info/search/?a=all&q={query}", enabled_by_default = false, default = true },
	{ name = "PCGamingWiki", url_template = "https://www.pcgamingwiki.com/wiki/{slug}", enabled_by_default = true, default = true },
	{ name = "Nexus Mods", url_template = "https://www.nexusmods.com/search/?gsearch={query}&gsearchtype=games", enabled_by_default = false, default = true },
}

if store:get("presets", nil) == nil then
	store:set("presets", DEFAULT_PRESETS)
end

--- Slugify a game name into a best-guess URL path segment, e.g.
--- "Baldur's Gate 3" -> "baldurs-gate-3". Deliberately conservative --
--- this is a starting suggestion, always user-overridable, never applied silently.
---@ffi
---@param name string
---@return string slug
function guess_slug(name)
	local slug = name:lower()
	slug = slug:gsub("'", "")
	slug = slug:gsub("[^%w]+", "-")
	slug = slug:gsub("^-+", ""):gsub("-+$", "")
	return slug
end

--- List all globally-defined preset link templates, e.g.
--- { name = "Nexus Mods", url_template = "https://www.nexusmods.com/{slug}" }.
--- Returns a JSON STRING -- see game-page-enhancer's get_override_map comment:
--- confirmed live that raw Lua tables with string keys can come back as `null`
--- across this FFI, so every non-trivial return value goes through json.encode.
---@ffi
---@return string json presets
function list_presets()
	return json.encode(store:get("presets", {}))
end

--- `url_template` must contain "{slug}" (hyphenated, e.g. "baldurs-gate-3" --
--- good for wikis with clean URL slugs) and/or "{query}" (raw, URL-encoded,
--- e.g. "Baldur%27s%20Gate%203" -- good for search-query URLs, doesn't
--- require guessing the site's exact slug convention).
---@ffi
---@param name string display name, e.g. "Nexus Mods"
---@param url_template string
---@param enabled_by_default boolean|nil omit to leave an existing preset's flag unchanged (defaults to false for a brand new one)
---@return boolean ok
function save_preset(name, url_template, enabled_by_default)
	local presets = store:get("presets", {})
	for _, p in ipairs(presets) do
		if p.name == name then
			p.url_template = url_template
			if enabled_by_default ~= nil then
				p.enabled_by_default = enabled_by_default
			end
			return store:set("presets", presets)
		end
	end
	table.insert(presets, { name = name, url_template = url_template, enabled_by_default = enabled_by_default or false })
	return store:set("presets", presets)
end

---@ffi
---@param name string
---@return boolean ok
function delete_preset(name)
	local presets = store:get("presets", {})
	local kept = {}
	for _, p in ipairs(presets) do
		if p.name ~= name then
			table.insert(kept, p)
		end
	end
	return store:set("presets", kept)
end

--- Per-game record: explicit per-preset on/off overrides (a preset with no
--- entry here just uses its own `enabled_by_default`), plus an optional
--- manual slug/query override for when the auto-guessed one is wrong.
--- Returns a JSON STRING -- see list_presets' comment above.
---@ffi
---@param app_key string the game's own AppID, stringified (native or non-Steam pseudo-appid) -- works uniformly for any game page, not just non-Steam ones
---@return string json record { preset_overrides: table<string,boolean>, slug_override: string|nil }
function get_game_preset_state(app_key)
	local all = store:get("game_state", {})
	return json.encode(all[app_key] or { preset_overrides = {}, slug_override = nil })
end

---@ffi
---@param app_key string
---@param record table { preset_overrides: table<string,boolean>, slug_override: string|nil }
---@return boolean ok
function set_game_preset_state(app_key, record)
	local all = store:get("game_state", {})
	all[app_key] = record
	return store:set("game_state", all)
end

--- Everything the frontend's Custom Link Buttons injector needs, in one
--- call -- presets list + every game's per-preset overrides -- so it can be
--- cached client-side at startup instead of an RPC round-trip per game-page
--- render (same reasoning as game-page-enhancer's override cache).
---@ffi
---@return string json { presets: table[], game_state: table<string, table> }
function get_all_preset_data()
	return json.encode({
		presets = store:get("presets", {}),
		game_state = store:get("game_state", {}),
	})
end

---@ffi
---@return string json
function export_all()
	return store:export_json()
end

--- Single JSON-object return rather than Lua's (ok, err) multi-return --
--- see game-page-enhancer's import_overrides comment for why.
---@ffi
---@param json_str string
---@return string json { ok: boolean, error: string|nil }
function import_all(json_str)
	local ok, err = store:import_json(json_str)
	return json.encode({ ok = ok, error = err })
end

logger:info("Registered RPC Functions")
