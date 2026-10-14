--- Base64 encoding of a binary string (the frontend plays / draws files from data URLs and hands artwork to Steam as base64).
local M = {}

local alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local chars = {}
for i = 1, 64 do
	chars[i - 1] = alphabet:sub(i, i)
end

function M.encode(data)
	local out, n = {}, 0
	local len = #data
	for i = 1, len - 2, 3 do
		local a, b, c = data:byte(i, i + 2)
		local v = a * 65536 + b * 256 + c
		n = n + 1
		out[n] = chars[math.floor(v / 262144) % 64] .. chars[math.floor(v / 4096) % 64] .. chars[math.floor(v / 64) % 64] .. chars[v % 64]
	end
	local rest = len % 3
	if rest == 1 then
		local v = data:byte(len) * 65536
		n = n + 1
		out[n] = chars[math.floor(v / 262144) % 64] .. chars[math.floor(v / 4096) % 64] .. "=="
	elseif rest == 2 then
		local a, b = data:byte(len - 1, len)
		local v = a * 65536 + b * 256
		n = n + 1
		out[n] = chars[math.floor(v / 262144) % 64] .. chars[math.floor(v / 4096) % 64] .. chars[math.floor(v / 64) % 64] .. "="
	end
	return table.concat(out)
end

local index = {}
for i = 1, 64 do
	index[alphabet:byte(i)] = i - 1
end

--- Decodes base64 (padding and whitespace tolerated; nil on anything else).
function M.decode(text)
	text = tostring(text):gsub("%s+", ""):gsub("=+$", "")
	local out, n = {}, 0
	local acc, bits = 0, 0
	for i = 1, #text do
		local v = index[text:byte(i)]
		if not v then
			return nil
		end
		acc = acc * 64 + v
		bits = bits + 6
		if bits >= 8 then
			bits = bits - 8
			local byte = math.floor(acc / 2 ^ bits) % 256
			acc = acc % 2 ^ bits
			n = n + 1
			out[n] = string.char(byte)
		end
	end
	return table.concat(out)
end

return M
