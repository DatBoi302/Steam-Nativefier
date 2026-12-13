--[[
	Update detection and the plugin's own update.

	WHAT IS UPDATED. The plugin is the single file <Steam>/millennium/plugins/dev.hudock.gamepageenhancer.star. The folder next to it is the
	user's data and the modules' programs (see paths.lua): an update replaces ONLY the .star and never touches that folder. Modules (Stylizer,
	gbe_fork, Steamless) are updated by their own installers, which replace only their own program folders (modules.lua OWN, vhs.lua).

	RELEASES. The plugin's releases are GitHub release assets of DatBoi302/Steam-Nativefier:
	  manifest  .../releases/latest/download/manifest.json  { version, file, size, sha256, notes }
	  file      .../releases/download/v<version>/<file>
	No release published yet = 404 = "no update info" (quiet, not an error).

	HOW THE SWAP RUNS (frontend/updates.ts drives it):
	  1. plugin_prepare  this file downloads the .star into <data>/upd_dl and checks size + SHA-256 against the manifest. Nothing is touched yet.
	  2. Millennium's own installer (IPC `Core_InstallPlugin` {download_url, total_size}, the call its plugin store uses; it accepts any URL) swaps
	     the .star the way a store update does and reloads the plugin's backend. Checked live 2026-12-11: replaces the file in place, data folder untouched.
	  3. plugin_finish   this file hashes the .star now on disk. A mismatch (or Millennium's installer missing / refusing) is repaired by copying the
	     verified download over it (`copy /y`), the fallback that needs no Millennium internals. Reported as "millennium" or "local".
	  The new code runs after Steam restarts; the UI offers that.

	SOURCES of "latest": plugin = the manifest; Stylizer = its own manifest (vhs.lua); gbe_fork = GitHub releases/latest (emulators.lua, only
	asked when gbe_fork is installed); Steamless = pinned 3.1.0.5 (its newest release, 2024-03-30; the pinned SHA-256s are the safety property).
	Everything is asked at most once per 6 hours unless the user presses "Check for updates".

	DEV OVERRIDE: a file <data>/dev_update_manifest.txt holding a loopback URL (http://127.0.0.1:PORT/manifest.json) points the plugin check at a
	local server whose files sit next to the manifest. Ignored for any other host.
]]

local json = require("json")
local logger = require("logger")
local millennium = require("millennium")
local proc = require("proc")
local paths = require("paths")
local releases = require("release")
local appversion = require("appversion")
local vhs = require("vhs")
local emulators = require("emulators")
local modules = require("modules")

local ok_http, http = pcall(require, "http")
local ok_fs, fs = pcall(require, "fs")

local M = {}

local REPO = "https://github.com/DatBoi302/Steam-Nativefier/releases"
local MANIFEST_URL = REPO .. "/latest/download/manifest.json"
local EVERY = 6 * 3600
local DL = paths.data("upd_dl")
local STAGED = DL .. "/staged.json"
local OVERRIDE = paths.data("dev_update_manifest.txt")
local STEAMLESS_PINNED = "3.1.0.5"

local function win(p)
	return (tostring(p):gsub("/", "\\"))
end

local function read_file(p)
	local f = io.open(p, "rb")
	if not f then
		return nil
	end
	local d = f:read("*a")
	f:close()
	return d
end

local function file_size(p)
	local f = io.open(p, "rb")
	if not f then
		return 0
	end
	local n = f:seek("end") or 0
	f:close()
	return n
end

--- The manifest URL: the real one, or a loopback URL from the dev override file.
local function manifest_url()
	local o = read_file(OVERRIDE)
	if o then
		o = o:gsub("%s", "")
		if o:match("^https?://127%.0%.0%.1[:/]") or o:match("^https?://localhost[:/]") then
			return o, true
		end
	end
	return MANIFEST_URL, false
end

local function star_path()
	return millennium.steam_path() .. "/millennium/plugins/" .. paths.ID .. ".star"
end

function M.version()
	return appversion.VERSION
end

local cache, cache_at = nil, 0

local function plugin_item()
	local item = { id = "plugin", installed = appversion.VERSION }
	local m, why = releases.manifest((manifest_url()), { file_pattern = "^[%w%._%-]+%.star$", min_size = 10000 })
	if not m then
		item.why = why -- none = no release yet, offline, bad
		return item
	end
	item.latest = m.version
	item.update = releases.newer(m.version, appversion.VERSION)
	item.notes = m.notes
	item.size = m.size
	return item
end

local function stylizer_item()
	local st = vhs.status()
	local item = { id = "stylizer", installed_flag = st.installed and true or false, installed = st.version }
	if st.installed and st.release and st.release.version then
		item.latest = st.release.version
		item.update = releases.newer(st.release.version, st.version or "0")
		item.notes = st.release.notes
		-- repair: the same version re-published as a fuller package (preview pictures in 2026-12; every AI model from 2026-12-12). Offered
		-- when this install lacks the pictures OR is clearly smaller than the package unpacks to (models missing). A local build
		-- ("local-build") or the same package again is never offered, so this cannot repeat for ever.
		local smaller = st.bytes and st.release.unpacked and st.bytes < st.release.unpacked * 0.9
		if not item.update and (not st.cards or smaller) and st.sha and st.sha ~= "local-build" and st.release.sha and st.release.sha ~= st.sha then
			item.update = true
			item.notes = smaller and "Adds the AI models (better title fill and cut-outs) and preview pictures this install is missing." or "Adds the preview pictures this install is missing."
		end
		item.size = st.release.size
	end
	return item
end

local function gbe_item()
	local tag = modules.gbe_tag()
	local item = { id = "gbe", installed_flag = tag ~= nil, installed = tag }
	if tag then
		local rel = emulators.latest_release()
		if type(rel) == "table" and rel.tag then
			item.latest = rel.tag
			item.update = releases.newer(rel.tag, tag)
			item.size = rel.asset and rel.asset.size or nil
		else
			item.why = "offline"
		end
	end
	return item
end

local function steamless_item()
	local ready = emulators.steamless_ready() and true or false
	return { id = "steamless", installed_flag = ready, installed = ready and STEAMLESS_PINNED or nil, latest = STEAMLESS_PINNED, update = false, pinned = true }
end

--- Everything that could be updated: { ok, at, current, items = { id -> { installed, latest?, update, notes?, why? } } }. Cached for 6 hours.
function M.check(force)
	local now = os.time()
	if not force and cache and now - cache_at < EVERY then
		return cache
	end
	if force then
		pcall(vhs.refresh, true)
	end
	local items = {}
	for _, make in ipairs({ plugin_item, stylizer_item, gbe_item, steamless_item }) do
		local ok, item = pcall(make)
		if ok and type(item) == "table" then
			items[item.id] = item
		elseif not ok then
			logger:warn("update check: " .. tostring(item))
		end
	end
	if paths.pretend_fresh() then
		for _, id in ipairs({ "stylizer", "gbe", "steamless" }) do
			if items[id] then
				items[id].update = false
				items[id].installed = nil
				items[id].installed_flag = false
			end
		end
	end
	cache = { ok = true, at = now, current = appversion.VERSION, items = items }
	cache_at = now
	return cache
end

function M.status()
	return cache or { ok = true, at = 0, current = appversion.VERSION, items = {} }
end

-- --------------------------------------------------------------------------------------------------------------------------
-- The plugin's own update
-- --------------------------------------------------------------------------------------------------------------------------

local function mkdir(p)
	if ok_fs then
		pcall(fs.create_directories, p)
	end
end

local function copy_over(src, dst)
	local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
	local ran, code = proc.run_wait('"' .. comspec .. '" /c copy /y "' .. win(src) .. '" "' .. win(dst) .. '"', 30000)
	return ran and (code == 0 or code == true or code == nil)
end

--- Downloads the newest .star into <data>/upd_dl and checks size + SHA-256 against the manifest. Touches nothing else.
--- Returns { ok, version, url, size } or { ok = false, error }.
function M.plugin_prepare()
	if not ok_http then
		return { ok = false, error = "No network access." }
	end
	local murl, is_override = manifest_url()
	local m, why = releases.manifest(murl, { file_pattern = "^[%w%._%-]+%.star$", min_size = 10000 })
	if not m then
		return { ok = false, error = why == "none" and "No release has been published yet." or "Could not read the release information." }
	end
	local url
	if is_override then
		url = murl:gsub("[^/]*$", "") .. m.file
	else
		url = REPO .. "/download/v" .. m.version .. "/" .. m.file
	end
	mkdir(DL)
	local target = DL .. "/" .. m.file
	pcall(os.remove, target)
	local ok, res = pcall(http.download, url, target)
	if not ok or not res or res.status ~= 200 then
		pcall(os.remove, target)
		return { ok = false, error = "The download failed (" .. tostring(ok and res and res.status or "no connection") .. ")." }
	end
	if file_size(target) ~= m.size or releases.sha256(target) ~= m.sha256 then
		pcall(os.remove, target)
		return { ok = false, error = "The download does not match the published checksum, so it was discarded." }
	end
	local f = io.open(STAGED, "wb")
	if f then
		f:write(json.encode({ version = m.version, file = m.file, path = target, sha256 = m.sha256, size = m.size }))
		f:close()
	end
	return { ok = true, version = m.version, url = url, size = m.size }
end

--- After Millennium's installer ran (or when it could not): is the .star on disk the verified download, and if not, copy it there.
--- mode "check" only compares (ok = false, pending = true while the file is still the old one); mode "local" copies the verified download over it.
--- Returns { ok, by = "millennium" | "local", version, error?, pending? }.
function M.plugin_finish(mode)
	local st
	local raw = read_file(STAGED)
	if raw then
		local okj, d = pcall(json.decode, raw)
		st = okj and type(d) == "table" and d or nil
	end
	if not st or type(st.path) ~= "string" or file_size(st.path) ~= st.size then
		return { ok = false, error = "The verified download is gone. Check for updates again." }
	end
	local live = star_path()
	if file_size(live) == st.size and releases.sha256(live) == st.sha256 then
		pcall(os.remove, st.path)
		pcall(os.remove, STAGED)
		return { ok = true, by = mode == "local" and "local" or "millennium", version = st.version }
	end
	if mode ~= "local" then
		return { ok = false, pending = true, version = st.version }
	end
	if not copy_over(st.path, live) or file_size(live) ~= st.size or releases.sha256(live) ~= st.sha256 then
		return { ok = false, error = "Could not replace the plugin file (is it in use?). The download is kept in the plugin folder." }
	end
	pcall(os.remove, st.path)
	pcall(os.remove, STAGED)
	return { ok = true, by = "local", version = st.version }
end

return M
