--[[
	Minimal pure-Lua JSON encode/decode -- no native dependency.

	The installed Millennium build (checked 2026-09-17) does NOT ship a
	cjson.dll (docs describe it as built-in, but `require("cjson")`
	failed with "module 'cjson' not found" against a real install --
	either version skew or the docs are ahead of what's shipped). Rather
	than depend on something not actually present, store.lua uses this
	instead. Scoped to exactly what our own JSON files need: nested
	tables of strings/numbers/booleans/arrays -- not a full spec-
	compliant parser (no \uXXXX escapes, no exponent edge cases beyond
	the basics).
]]

local json = {}

-- ===== encode =====

local escape_map = {
	['"'] = '\\"',
	["\\"] = "\\\\",
	["\n"] = "\\n",
	["\r"] = "\\r",
	["\t"] = "\\t",
}

-- a string that is not UTF-8 (a file name from the Windows ANSI code page) is converted: Millennium's bridge drops a reply that is not UTF-8
local ok_text, text = pcall(require, "text")

local function encode_string(s)
	if ok_text then
		s = text.to_utf8(s)
	end
	local out = s:gsub('[%c"\\]', function(c)
		-- bytes of UTF-8 text are never escaped one by one (a C library whose locale calls 0x80-0x9F "control" would split characters)
		if c:byte() >= 128 then
			return c
		end
		return escape_map[c] or string.format("\\u%04x", string.byte(c))
	end)
	return '"' .. out .. '"'
end

local function is_array(t)
	local n = 0
	for _ in pairs(t) do
		n = n + 1
	end
	if n == 0 then
		return true -- treat empty table as [] ; harmless either way on decode
	end
	for i = 1, n do
		if t[i] == nil then
			return false
		end
	end
	return true
end

local encode_value

local function encode_array(t)
	local parts = {}
	for i = 1, #t do
		parts[i] = encode_value(t[i])
	end
	return "[" .. table.concat(parts, ",") .. "]"
end

local function encode_object(t)
	local parts = {}
	for k, v in pairs(t) do
		table.insert(parts, encode_string(tostring(k)) .. ":" .. encode_value(v))
	end
	return "{" .. table.concat(parts, ",") .. "}"
end

encode_value = function(v)
	local t = type(v)
	if v == nil then
		return "null"
	elseif t == "boolean" then
		return v and "true" or "false"
	elseif t == "number" then
		return tostring(v)
	elseif t == "string" then
		return encode_string(v)
	elseif t == "table" then
		if is_array(v) then
			return encode_array(v)
		end
		return encode_object(v)
	end
	error("json.encode: unsupported type " .. t)
end

function json.encode(value)
	return encode_value(value)
end

-- ===== decode =====

local Decoder = {}
Decoder.__index = Decoder

local function new_decoder(s)
	return setmetatable({ s = s, pos = 1, len = #s }, Decoder)
end

function Decoder:skip_ws()
	local _, e = self.s:find("^%s*", self.pos)
	self.pos = e + 1
end

function Decoder:peek()
	return self.s:sub(self.pos, self.pos)
end

function Decoder:error(msg)
	error(string.format("json.decode: %s at byte %d", msg, self.pos))
end

local decode_value

--- UTF-8 bytes for a code point (this Lua build has no `utf8` library: without this, "\u0022" stayed in the text as written).
local function utf8_of(cp)
	if cp < 0x80 then
		return string.char(cp)
	elseif cp < 0x800 then
		return string.char(0xC0 + math.floor(cp / 0x40), 0x80 + cp % 0x40)
	elseif cp < 0x10000 then
		return string.char(0xE0 + math.floor(cp / 0x1000), 0x80 + math.floor(cp / 0x40) % 0x40, 0x80 + cp % 0x40)
	end
	return string.char(0xF0 + math.floor(cp / 0x40000), 0x80 + math.floor(cp / 0x1000) % 0x40, 0x80 + math.floor(cp / 0x40) % 0x40, 0x80 + cp % 0x40)
end

local function decode_string(d)
	d.pos = d.pos + 1 -- skip opening quote
	local start = d.pos
	local buf = {}
	while true do
		local c = d.s:sub(d.pos, d.pos)
		if c == "" then
			d:error("unterminated string")
		elseif c == '"' then
			table.insert(buf, d.s:sub(start, d.pos - 1))
			d.pos = d.pos + 1
			return table.concat(buf)
		elseif c == "\\" then
			table.insert(buf, d.s:sub(start, d.pos - 1))
			local nxt = d.s:sub(d.pos + 1, d.pos + 1)
			local simple = { n = "\n", r = "\r", t = "\t", b = "\b", f = "\f", ['"'] = '"', ["\\"] = "\\", ["/"] = "/" }
			if simple[nxt] then
				table.insert(buf, simple[nxt])
				d.pos = d.pos + 2
			elseif nxt == "u" then
				local hex = d.s:sub(d.pos + 2, d.pos + 5)
				local cp = hex:match("^%x%x%x%x$") and tonumber(hex, 16)
				d.pos = d.pos + 6
				if not cp then
					table.insert(buf, "\\u" .. hex)
				else
					-- a surrogate pair (\uD83D\uDE00) is one code point
					local lo = cp >= 0xD800 and cp <= 0xDBFF and d.s:match("^\\u([dD][c-fC-F]%x%x)", d.pos)
					if lo then
						cp = 0x10000 + (cp - 0xD800) * 0x400 + (tonumber(lo, 16) - 0xDC00)
						d.pos = d.pos + 6
					end
					table.insert(buf, (cp >= 0xD800 and cp <= 0xDFFF) and "\239\191\189" or utf8_of(cp))
				end
			else
				d.pos = d.pos + 2
			end
			start = d.pos
		else
			d.pos = d.pos + 1
		end
	end
end

local function decode_number(d)
	local _, e, num = d.s:find("^(%-?%d+%.?%d*[eE]?[+-]?%d*)", d.pos)
	if not num then
		d:error("invalid number")
	end
	d.pos = e + 1
	return tonumber(num)
end

local function decode_array(d)
	d.pos = d.pos + 1
	d:skip_ws()
	local arr = {}
	if d:peek() == "]" then
		d.pos = d.pos + 1
		return arr
	end
	while true do
		d:skip_ws()
		table.insert(arr, decode_value(d))
		d:skip_ws()
		local c = d:peek()
		if c == "," then
			d.pos = d.pos + 1
		elseif c == "]" then
			d.pos = d.pos + 1
			return arr
		else
			d:error("expected ',' or ']'")
		end
	end
end

local function decode_object(d)
	d.pos = d.pos + 1
	d:skip_ws()
	local obj = {}
	if d:peek() == "}" then
		d.pos = d.pos + 1
		return obj
	end
	while true do
		d:skip_ws()
		if d:peek() ~= '"' then
			d:error("expected string key")
		end
		local key = decode_string(d)
		d:skip_ws()
		if d:peek() ~= ":" then
			d:error("expected ':'")
		end
		d.pos = d.pos + 1
		d:skip_ws()
		obj[key] = decode_value(d)
		d:skip_ws()
		local c = d:peek()
		if c == "," then
			d.pos = d.pos + 1
		elseif c == "}" then
			d.pos = d.pos + 1
			return obj
		else
			d:error("expected ',' or '}'")
		end
	end
end

decode_value = function(d)
	d:skip_ws()
	local c = d:peek()
	if c == '"' then
		return decode_string(d)
	elseif c == "{" then
		return decode_object(d)
	elseif c == "[" then
		return decode_array(d)
	elseif c == "t" and d.s:sub(d.pos, d.pos + 3) == "true" then
		d.pos = d.pos + 4
		return true
	elseif c == "f" and d.s:sub(d.pos, d.pos + 4) == "false" then
		d.pos = d.pos + 5
		return false
	elseif c == "n" and d.s:sub(d.pos, d.pos + 3) == "null" then
		d.pos = d.pos + 4
		return nil
	elseif c:match("[%-%d]") then
		return decode_number(d)
	end
	d:error("unexpected character '" .. c .. "'")
end

function json.decode(s)
	local d = new_decoder(s)
	local v = decode_value(d)
	d:skip_ws()
	return v
end

return json
