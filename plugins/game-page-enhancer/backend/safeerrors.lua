--[[
	In Millennium 3.7.0 a mistake Lua itself notices (nil.x, nil(), "a" .. nil, nil + 1) ends the whole backend with an access violation, also
	inside a pcall: the pcall never gets to answer. An error raised with `error` is caught as it should be. So the values such mistakes happen
	on (nil, true / false, numbers, functions) get handlers that raise the same message with `error`: a slip is an error reply again, not a
	crash window. Nothing that works without an error behaves differently. Loaded first (main.lua).

	Not covered, as Lua asks no handler: comparing values of different types (nil < 1), and indexing with nil as the key of a new field.
]]

local function name_of(k)
	return type(k) == "string" and " (field '" .. k .. "')" or ""
end

local function raiser(what)
	return function(a, b)
		local v = a
		if what == "perform arithmetic on" and tonumber(a) or what == "concatenate" and (type(a) == "string" or type(a) == "number") then
			v = b
		end
		error("attempt to " .. what .. " a " .. type(v) .. " value" .. (what == "index" and name_of(b) or ""), 2)
	end
end

local index, arithmetic = raiser("index"), raiser("perform arithmetic on")
local handlers = {
	__index = index, __newindex = index, __call = raiser("call"), __concat = raiser("concatenate"), __len = raiser("get length of"),
	__add = arithmetic, __sub = arithmetic, __mul = arithmetic, __div = arithmetic, __mod = arithmetic, __pow = arithmetic, __unm = arithmetic,
}

local M = { on = false }
local ok_debug, debug = pcall(require, "debug")
if ok_debug and type(debug) == "table" and debug.setmetatable then
	local done = 0
	for _, kind in ipairs({ { nil }, { true }, { 0 }, { function() end } }) do
		local v = kind[1]
		if debug.getmetatable(v) == nil then
			debug.setmetatable(v, handlers)
		end
		done = done + (debug.getmetatable(v) ~= nil and 1 or 0)
	end
	M.on = done == 4
end

return M
