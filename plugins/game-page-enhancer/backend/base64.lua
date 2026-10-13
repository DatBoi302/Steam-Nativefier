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

return M
