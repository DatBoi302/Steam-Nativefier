--[[
	What the Epic Games Launcher keeps on this PC, for the launcher of today and the one before it. The only place that knows where:

	  old  %ProgramData%\Epic\EpicGamesLauncher\Data   Manifests\*.item (one per install), Catalog\catcache.bin (base64 JSON, the games owned)
	  new  %LOCALAPPDATA%\com.epicgames.eglv2          installations.jsonl (a log, the last line of an installation wins),
	                                                   cache\prod\catalog-cache.json (the same items as catcache.bin, by id),
	                                                   cache\prod\account\<id>\library-cache.json (what the account owns)

	The new launcher takes the old one's games over and removes its files (seen with 0.139.0). Its `artifactId` is the old `AppName`, and it
	still answers com.epicgames.launcher:// links. The start helper (importer.lua, C# `Epic`) reads the same install records by itself.
]]

local base64 = require("base64")
local json   = require("json")
local logger = require("logger")
local text   = require("text")

local ok_fs, fs = pcall(require, "fs")

local M = {}

local MAX = 32 * 1024 * 1024

local function old_dir()
	return (os.getenv("ProgramData") or "C:\\ProgramData") .. "\\Epic\\EpicGamesLauncher\\Data"
end

local function new_dir()
	local la = os.getenv("LOCALAPPDATA")
	return la and la .. "\\com.epicgames.eglv2" or nil
end

local function read(p)
	local f = io.open(p, "rb")
	if not f then
		return nil
	end
	local s = f:read(MAX)
	f:close()
	return s and (s:gsub("^\239\187\191", "")) or nil
end

local function decode(s)
	if not s or s == "" then
		return nil
	end
	local ok, v = pcall(json.decode, s)
	return ok and type(v) == "table" and v or nil
end

local function names(dir)
	local out = {}
	if ok_fs then
		local ok, entries = pcall(fs.list, text.to_acp(dir))
		for _, e in ipairs(ok and type(entries) == "table" and entries or {}) do
			local n = e.name or tostring(e.path or ""):match("([^/\\]+)[/\\]?$")
			if n then
				out[#out + 1] = n
			end
		end
	end
	return out
end

local function some(v)
	return type(v) == "string" and v ~= "" and v or nil
end

--- The base games (no add-ons) installed through Epic's launcher: list of { app, ns, item, title?, folder, exe? (inside the folder), from }.
--- Folders are not checked.
function M.installs()
	local out = {}
	local mdir = old_dir() .. "\\Manifests"
	for _, name in ipairs(names(mdir)) do
		local m = name:lower():match("%.item$") and decode(read(mdir .. "\\" .. name)) or nil
		if m and some(m.InstallLocation) and (not some(m.MainGameAppName) or m.MainGameAppName == m.AppName) and not m.bIsIncompleteInstall then
			out[#out + 1] = { app = m.AppName, ns = m.CatalogNamespace, item = m.CatalogItemId, title = m.DisplayName, folder = m.InstallLocation, exe = some(m.LaunchExecutable), from = "old" }
		end
	end
	local nd = new_dir()
	local last, order = {}, {}
	for line in ((nd and read(nd .. "\\installations.jsonl")) or ""):gmatch("[^\r\n]+") do
		local v = decode(line)
		if v and v.installationId then
			if not last[v.installationId] then
				order[#order + 1] = v.installationId
			end
			last[v.installationId] = v
		end
	end
	for _, id in ipairs(order) do
		local v = last[id]
		if not v.deleted and v.complete ~= false and not some(v.parentInstallationId) and some(v.dir) then
			out[#out + 1] = { app = some(v.artifactId), ns = v.namespace, item = v.itemId, folder = v.dir, exe = some(v.launchExecutable), from = "new" }
		end
	end
	return out
end

-- the catalog, read once per Steam session: { items, owned = set of item ids or nil (the old file lists owned games only), from }
local cat

local function load_catalog()
	if cat ~= nil then
		return cat or nil
	end
	cat = false
	local nd = new_dir()
	local c = nd and decode(read(nd .. "\\cache\\prod\\catalog-cache.json")) or nil
	if c and type(c.items) == "table" then
		local items, owned, any = {}, {}, false
		for _, v in pairs(c.items) do
			if type(v) == "table" and type(v.item) == "table" then
				items[#items + 1] = v.item
			end
		end
		local acc = nd .. "\\cache\\prod\\account"
		for _, id in ipairs(names(acc)) do
			local lib = decode(read(acc .. "\\" .. id .. "\\library-cache.json"))
			for _, g in ipairs(lib and type(lib.items) == "table" and lib.items or {}) do
				if type(g) == "table" and type(g.appId) == "table" and g.appId.itemId and g.owned ~= false then
					owned[g.appId.itemId] = true
					any = true
				end
			end
		end
		if #items > 0 then
			cat = { items = items, owned = any and owned or {}, from = "new" }
			return cat
		end
	end
	local raw = read(old_dir() .. "\\Catalog\\catcache.bin")
	if raw then
		local ok, items = pcall(function()
			return json.decode(base64.decode(raw) or "")
		end)
		if ok and type(items) == "table" then
			cat = { items = items, from = "old" }
		else
			logger:warn("epic_launcher: the old launcher's catalog could not be read")
		end
	end
	return cat or nil
end

--- Every item the launcher has details of (Epic's own catalog form), or nil without a launcher.
function M.catalog()
	local c = load_catalog()
	return c and c.items or nil
end

--- The items the account owns, or nil without a launcher; second: "old" or "new".
function M.owned_items()
	local c = load_catalog()
	if not c then
		return nil
	end
	if not c.owned then
		return c.items, c.from
	end
	local out = {}
	for _, it in ipairs(c.items) do
		if it.id and c.owned[it.id] then
			out[#out + 1] = it
		end
	end
	return out, c.from
end

--- For Run diagnostics (reads only, opens nothing): does the start helper find the same games as the plugin, and are the files still in a
--- form we know? { launcher = "new" | "old" | nil, installed, lines, read, owned, details, helper = { { app, want, got } }, error? }
function M.check()
	local r = { helper = {} }
	local nd = new_dir()
	local log = nd and read(nd .. "\\installations.jsonl")
	if log then
		r.launcher, r.lines, r.read = "new", 0, 0
		for line in log:gmatch("[^\r\n]+") do
			local v = decode(line)
			if v and v.version and not v.installationId then
				r.format = v.version -- the first line: { version = 1, writtenAt, entries }
			else
				r.lines = r.lines + 1
			end
			if v and v.installationId and (v.deleted or (some(v.artifactId) and some(v.dir))) then
				r.read = r.read + 1
			end
		end
	elseif #names(old_dir()) > 0 then
		r.launcher = "old"
	end
	local games = {}
	for _, g in ipairs(M.installs()) do
		local ok, there = pcall(function() return fs.is_directory(text.to_acp(g.folder)) end)
		if g.app and ok and there then
			games[#games + 1] = g
		end
	end
	r.installed = #games
	cat = nil -- as it is on disk now
	r.owned, r.details = #(M.owned_items() or {}), #(M.catalog() or {})
	local exe, why = require("importer").launcher()
	if not exe then
		r.error = why
		return r
	end
	local ask = { { app = "gpe-diagnostic", folder = "none" }, games[1], games[2], games[3] }
	local answer = os.getenv("LOCALAPPDATA") .. "\\Steam Nativefier\\epic-find.txt"
	for _, g in ipairs(ask) do
		os.remove(answer)
		require("proc").run_wait('"' .. exe:gsub("/", "\\") .. '" epic ' .. g.app .. " find", 8000)
		r.helper[#r.helper + 1] = { app = g.app, want = g.folder, got = read(answer) or "no answer" }
	end
	os.remove(answer)
	return r
end

return M
