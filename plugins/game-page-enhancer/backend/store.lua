--[[
	Tiny local JSON key-value store for plugin state that must NOT live
	inside Steam-owned files (AppID overrides, etc).

	File lives alongside the plugin's own data, not inside Steam's
	userdata folder, so it survives shortcuts.vdf regeneration and is
	easy for the user to back up/export on request.
]]

local json = require("json")
local logger = require("logger")

local Store = {}
Store.__index = Store

--- @param path string absolute path to the .json file this store persists to
function Store.new(path, loose)
	local self = setmetatable({ path = path, data = {}, loose = loose }, Store)
	self:ensure_dir()
	self:load()
	return self
end

--- Best-effort parent-directory creation. Plain io.open can't create missing
--- directories, and this Lua build doesn't ship a filesystem module we could
--- verify (cjson was advertised too and turned out not to be present) --
--- shelling out to `mkdir` is crude but works and fails safely (Store:save
--- already logs+returns false on a write failure either way).
---
--- Only shells out when actually needed -- os.execute pops a visible cmd.exe
--- window on Windows, confirmed the hard way (2-3 windows flashing on every
--- single Steam launch, because this used to run unconditionally on every
--- plugin restart). The probe-write is a cheap, silent existence check that
--- makes the common case (directory already exists) a no-op.
function Store:ensure_dir()
	local dir = self.path:match("^(.*)[/\\][^/\\]+$")
	if not dir then
		return
	end
	local probe = dir .. "/.gpe_probe"
	local f = io.open(probe, "w")
	if f then
		f:close()
		os.remove(probe)
		return
	end
	pcall(os.execute, 'mkdir "' .. dir .. '" 2>nul')
end

function Store:load()
	logger:info("store: loading " .. self.path)
	-- a save that died between removing the old file and renaming the new one leaves only the temp file (see save())
	local tmp = self.path .. ".tmp"
	local main = io.open(self.path, "r")
	if main then
		main:close()
	else
		local t = io.open(tmp, "r")
		if t then
			t:close()
			logger:warn("store: " .. self.path .. " missing, restoring the unfinished save " .. tmp)
			os.rename(tmp, self.path)
		end
	end
	local f = io.open(self.path, "r")
	if not f then
		logger:info("store: no file at " .. self.path .. " (io.open returned nil) -- starting empty")
		self.data = {}
		return
	end
	local contents = f:read("*a")
	f:close()
	logger:info("store: read " .. tostring(contents and #contents or 0) .. " bytes from " .. self.path)
	if contents == nil or contents == "" then
		self.data = {}
		return
	end
	local ok, decoded = pcall(json.decode, contents)
	if not ok or (type(decoded) ~= "table" and contents:find("%S")) then
		-- the next save would write over it: what is in it (the user's matches!) is kept beside it, where it can be repaired
		if not self.loose then
			os.remove(self.path .. ".damaged")
			os.rename(self.path, self.path .. ".damaged")
		end
	end
	if not ok then
		logger:error("store: failed to parse " .. self.path .. ": " .. tostring(decoded))
		self.data = {}
		return
	end
	logger:info("store: parsed OK, type=" .. type(decoded))
	self.data = type(decoded) == "table" and decoded or {} -- a stray `null` / number must not make every later get() raise
end

--- Puts `body` in the place of a file: written beside it and swapped in only when it is whole. `open`, `loose`: for Run diagnostics.
function Store.put(path, body, open, loose)
	local tmp = path .. ".tmp"
	local f, err = (open or io.open)(tmp, "wb")
	if not f then
		logger:error("store: failed to open " .. tmp .. " for write: " .. tostring(err))
		return false
	end
	local wrote, werr = f:write(body)
	local closed, cerr = f:close() -- a full drive often shows only here
	if not closed and not loose then
		wrote, werr = nil, cerr
	end
	if not wrote then
		logger:error("store: failed to write " .. tmp .. ": " .. tostring(werr))
		os.remove(tmp)
		return false
	end
	os.remove(path)
	local moved, merr = os.rename(tmp, path)
	if not moved then
		logger:error("store: failed to move " .. tmp .. " into place: " .. tostring(merr))
		return false
	end
	return true
end

function Store:save()
	if rawget(_G, "__gpe_fresh") == true then
		return true
	end
	-- encode BEFORE opening: opening with "w" empties the file, so a value the encoder refuses would lose the whole store
	local ok, body = pcall(json.encode, self.data)
	if not ok then
		logger:error("store: cannot encode " .. self.path .. ": " .. tostring(body))
		return false
	end
	-- write a temp file, then swap it in: Steam killed mid-write leaves the old file whole (a half-written store parsed as empty and
	-- the next save wrote that emptiness back, losing every match). Windows cannot rename over a file, so the old one goes first;
	-- load() picks the temp file up if Steam dies between the two steps.
	return Store.put(self.path, body)
end

--- Run diagnostics: a made-up damaged file, and the real ones that were set aside. `loose`: without the protection, which has to be noticed.
function Store.probe(dir, loose)
	local real, quiet = logger, function() end
	logger = { error = quiet, warn = quiet, info = quiet } -- its made-up errors do not belong in the log
	local ok, r = pcall(Store.try, dir, loose)
	logger = real
	return ok and r or { ok = false, error = tostring(r) }
end

function Store.try(dir, loose)
	local path, text = dir .. "/.gpe-store-probe.json", '{"a":1,"b":'
	local f = io.open(path, "wb")
	if not f then
		return { ok = false, error = "the data folder cannot be written" }
	end
	f:write(text)
	f:close()
	local s = Store.new(path, loose)
	s:set("c", 2)
	local d = io.open(path .. ".damaged", "rb")
	local kept = d and d:read("*a")
	if d then
		d:close()
	end
	local again = Store.new(path):get("c")
	-- a full drive: the text is taken, only closing the file fails
	Store.put(path, "cut off", function(p, how)
		local real = io.open(p, how)
		return { write = function(_, b) return real:write(b:sub(1, 3)) end, close = function() real:close() return nil, "No space left on device" end }
	end, loose)
	local full = Store.new(path, true):get("c") == 2
	os.remove(path)
	os.remove(path .. ".damaged")
	local found = {}
	local ok, l = pcall(function() return require("fs").list(dir) end)
	for _, e in ipairs(ok and type(l) == "table" and l or {}) do
		if tostring(e.name):match("%.damaged$") then
			found[#found + 1] = e.name
		end
	end
	return { ok = kept == text and again == 2 and full, error = not full and "a full drive empties the file" or kept ~= text and "what was in it is gone" or again ~= 2 and "the new one is not kept" or nil, found = found }
end

-- Run diagnostics "fresh user" mode (diagnostics.fresh_call): reads see an empty store, writes go nowhere. Set and cleared inside one call.
local function fresh()
	return rawget(_G, "__gpe_fresh") == true
end

function Store:get(key, default)
	local v = (not fresh()) and self.data[key] or nil
	if v == nil then
		return default
	end
	return v
end

function Store:set(key, value)
	if fresh() then
		return true
	end
	self.data[key] = value
	return self:save()
end

function Store:delete(key)
	if fresh() then
		return true
	end
	self.data[key] = nil
	return self:save()
end

--- Returns the entire store contents as a JSON string (for user-facing backup/export).
function Store:export_json()
	return json.encode(self.data)
end

--- Replaces the entire store contents from a JSON string (for user-facing restore/import).
--- Overwrites everything currently stored -- caller should confirm with the user first.
function Store:import_json(json_str)
	local ok, decoded = pcall(json.decode, json_str)
	if not ok then
		return false, tostring(decoded)
	end
	if type(decoded) ~= "table" then
		return false, "not a JSON object"
	end
	self.data = decoded
	return self:save(), nil
end

return Store
