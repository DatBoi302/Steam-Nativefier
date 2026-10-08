--[[
	Tiny local JSON key-value store for plugin state (preset note-link
	templates + per-game preset toggles). See game-page-enhancer's copy
	of this file for the fuller comment -- kept duplicated rather than
	shared so each plugin can be built/shipped independently.
]]

local json = require("json")
local logger = require("logger")

local Store = {}
Store.__index = Store

function Store.new(path)
	local self = setmetatable({ path = path, data = {} }, Store)
	self:ensure_dir()
	self:load()
	return self
end

--- Best-effort parent-directory creation -- see game-page-enhancer's copy
--- of this file for the fuller comment on why this exists (short version:
--- os.execute pops a visible cmd.exe window, so only call it when the
--- probe-write below proves the directory genuinely doesn't exist yet).
function Store:ensure_dir()
	local dir = self.path:match("^(.*)[/\\][^/\\]+$")
	if not dir then
		return
	end
	local probe = dir .. "/.ne_probe"
	local f = io.open(probe, "w")
	if f then
		f:close()
		os.remove(probe)
		return
	end
	pcall(os.execute, 'mkdir "' .. dir .. '" 2>nul')
end

function Store:load()
	local f = io.open(self.path, "r")
	if not f then
		self.data = {}
		return
	end
	local contents = f:read("*a")
	f:close()
	if contents == nil or contents == "" then
		self.data = {}
		return
	end
	local ok, decoded = pcall(json.decode, contents)
	if not ok then
		logger:error("store: failed to parse " .. self.path .. ": " .. tostring(decoded))
		self.data = {}
		return
	end
	self.data = decoded
end

function Store:save()
	local f, err = io.open(self.path, "w")
	if not f then
		logger:error("store: failed to open " .. self.path .. " for write: " .. tostring(err))
		return false
	end
	f:write(json.encode(self.data))
	f:close()
	return true
end

function Store:get(key, default)
	local v = self.data[key]
	if v == nil then
		return default
	end
	return v
end

function Store:set(key, value)
	self.data[key] = value
	return self:save()
end

function Store:delete(key)
	self.data[key] = nil
	return self:save()
end

function Store:export_json()
	return json.encode(self.data)
end

function Store:import_json(json_str)
	local ok, decoded = pcall(json.decode, json_str)
	if not ok then
		return false, tostring(decoded)
	end
	self.data = decoded
	return self:save(), nil
end

return Store
