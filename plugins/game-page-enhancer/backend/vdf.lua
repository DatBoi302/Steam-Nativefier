--[[
	Minimal READ-ONLY parser for Valve's binary VDF format, as used by
	`userdata/<id>/config/shortcuts.vdf` (the non-Steam games list).

	We intentionally never write this file back -- Steam owns it and
	regenerates it regularly. Any plugin state (AppID overrides, etc.)
	must live in our own JSON store instead.

	Binary VDF node types (the ones shortcuts.vdf actually uses):
		0x00 = object/map start   (name, then children, ends with 0x08)
		0x01 = string             (name, then null-terminated value)
		0x02 = int32              (name, then 4 bytes little-endian)
		0x08 = end of current object

	Spec reference cross-checked against community write-ups of
	shortcuts.vdf (see Research and Rough Plan.md). NOT yet validated
	against a real file -- see checkpoint questions.
]]

local TYPE_OBJECT = 0x00
local TYPE_STRING = 0x01
local TYPE_INT32  = 0x02
local TYPE_END    = 0x08

local Reader = {}
Reader.__index = Reader

local function new_reader(bytes)
	return setmetatable({ bytes = bytes, pos = 1, len = #bytes }, Reader)
end

function Reader:byte()
	local b = string.byte(self.bytes, self.pos)
	self.pos = self.pos + 1
	return b
end

function Reader:cstring()
	local start = self.pos
	local nul = string.find(self.bytes, "\0", start, true)
	if not nul then
		error("vdf: unterminated string at byte " .. start)
	end
	self.pos = nul + 1
	return string.sub(self.bytes, start, nul - 1)
end

function Reader:int32()
	local a, b, c, d = string.byte(self.bytes, self.pos, self.pos + 3)
	self.pos = self.pos + 4
	-- little-endian, treat as signed
	local n = a + b * 256 + c * 65536 + d * 16777216
	if n >= 2147483648 then
		n = n - 4294967296
	end
	return n
end

function Reader:eof()
	return self.pos > self.len
end

local function parse_object(r)
	local obj = {}
	while true do
		if r:eof() then
			return obj -- tolerate missing trailing 0x08 (truncated/odd files)
		end
		local node_type = r:byte()
		if node_type == TYPE_END then
			return obj
		elseif node_type == TYPE_OBJECT then
			local name = r:cstring()
			obj[name] = parse_object(r)
		elseif node_type == TYPE_STRING then
			local name = r:cstring()
			obj[name] = r:cstring()
		elseif node_type == TYPE_INT32 then
			local name = r:cstring()
			obj[name] = r:int32()
		else
			error(string.format("vdf: unknown node type 0x%02x at byte %d", node_type, r.pos - 1))
		end
	end
end

--- Parse raw binary VDF bytes into a nested Lua table.
---@param bytes string raw file contents
---@return table|nil parsed
---@return string|nil err
local function parse(bytes)
	local ok, result = pcall(function()
		local r = new_reader(bytes)
		-- shortcuts.vdf is wrapped in a single top-level "shortcuts" object
		local node_type = r:byte()
		if node_type ~= TYPE_OBJECT then
			error("vdf: expected root object")
		end
		local root_name = r:cstring()
		return { [root_name] = parse_object(r) }
	end)
	if not ok then
		return nil, tostring(result)
	end
	return result, nil
end

--- Convenience: parse shortcuts.vdf's root object straight into a flat
--- list of { key, appid, AppName, Exe, StartDir, LaunchOptions, tags }.
---@param bytes string
---@return table[]|nil entries
---@return string|nil err
-- VDF keys have no fixed case: Steam writes "AppName" and "exe", other tools (and older Steam versions) write "appname", "Exe", ... Every key
-- the plugin reads is brought to one spelling here, so nothing downstream sees a game without a name because of a capital letter.
local CANON = {}
for _, k in ipairs({ "appid", "AppName", "exe", "StartDir", "icon", "ShortcutPath", "LaunchOptions", "IsHidden", "AllowDesktopConfig", "AllowOverlay", "openvr", "LastPlayTime", "tags" }) do
	CANON[k:lower()] = k
end

local function canonical(entry)
	local out = {}
	for k, v in pairs(entry) do
		local want = CANON[tostring(k):lower()] or k
		if out[want] == nil or k == want then
			out[want] = v
		end
	end
	return out
end

local function parse_shortcuts(bytes)
	local parsed, err = parse(bytes)
	if not parsed then
		return nil, err
	end
	local shortcuts = {}
	for name, v in pairs(parsed) do
		if name:lower() == "shortcuts" and type(v) == "table" then
			shortcuts = v
		end
	end
	local entries = {}
	for key, entry in pairs(shortcuts) do
		if type(entry) == "table" then
			entry = canonical(entry)
			entry.key = key
			-- shortcuts.vdf stores appid as a SIGNED int32, but every client-side
			-- API/URL (overview.appid, /library/app/<id>, etc.) uses the same bits
			-- read as UNSIGNED. Confirmed live: -1474529002 (signed, from this file)
			-- == 2820438294 (unsigned, seen in a live library-app URL for the same
			-- shortcut). Convert here so nothing downstream has to think about it.
			if type(entry.appid) == "number" and entry.appid < 0 then
				entry.appid = entry.appid + 4294967296
			end
			table.insert(entries, entry)
		end
	end
	return entries, nil
end

return {
	parse = parse,
	parse_shortcuts = parse_shortcuts,
}
