--[[
	stamp.lua: the version mark of a helper program that is compiled on this PC. It follows the source itself, so a changed source is always
	compiled again; nobody has to remember to raise a number.
]]

local cache = {}

--- name: the program; the rest: its source texts. Returns a short text that changes with any of them.
return function(name, ...)
	local parts = table.concat({ ... }, "\0")
	local old = cache[name]
	if old and old.text == parts then
		return old.mark
	end
	local a, b = 5381, 52711
	for i = 1, #parts do
		local c = parts:byte(i)
		a = (a * 33 + c) % 4294967296
		b = (b * 31 + c) % 4294967291
	end
	local mark = string.format("%08x%08x-%d", a, b, #parts)
	cache[name] = { text = parts, mark = mark }
	return mark
end
