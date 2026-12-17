--[[
	Free space and size of the drive a folder is on: GetDiskFreeSpaceExW through Millennium's `ffi`. Read only. A folder that is not there yet
	is measured through the nearest parent that is; a drive that is not connected gives `present = false` (never a free size of 0). When
	Windows cannot be asked at all (no `ffi`, a network folder) the place counts as present, without figures: never a reason to refuse it.
]]

local M = {}

local state
local function load_ffi()
	if state ~= nil then
		return state
	end
	state = false
	local ok, ffi = pcall(require, "ffi")
	if not ok or not ffi then
		return state
	end
	pcall(
		ffi.cdef,
		[[
		typedef unsigned long DWORD; typedef int BOOL;
		BOOL GetDiskFreeSpaceExW(const wchar_t* dir, unsigned long long* avail, unsigned long long* total, unsigned long long* totalFree);
		int MultiByteToWideChar(unsigned int cp, DWORD flags, const char* s, int n, wchar_t* out, int outn);
	]]
	)
	local okk, k32 = pcall(ffi.load, "kernel32")
	if okk then
		state = { ffi = ffi, k32 = k32 }
	end
	return state
end

local function measure(s, path)
	local n = s.k32.MultiByteToWideChar(65001, 0, path, -1, nil, 0)
	if n <= 0 then
		return nil
	end
	local w = s.ffi.new("wchar_t[?]", n)
	s.k32.MultiByteToWideChar(65001, 0, path, -1, w, n)
	local avail, total = s.ffi.new("unsigned long long[1]"), s.ffi.new("unsigned long long[1]")
	local free = s.ffi.new("unsigned long long[1]")
	if s.k32.GetDiskFreeSpaceExW(w, avail, total, free) == 0 then
		return nil
	end
	return tonumber(avail[0]), tonumber(total[0])
end

--- { present, free?, total?, path } of the drive `path` is on. `free` is what this user may use (quotas included).
function M.info(path)
	path = tostring(path or ""):gsub("/", "\\"):gsub("\\+$", "")
	local out = { path = path, present = false }
	local s = load_ffi()
	if not s or not path:match("^%a:") then
		out.present = true
		return out
	end
	local p = path
	while p do
		local ok, free, total = pcall(measure, s, p:match("^%a:$") and (p .. "\\") or p)
		if not ok then -- the call itself is not possible here
			out.present = true
			return out
		end
		if free then
			out.present, out.free, out.total = true, free, total
			return out
		end
		p = p:match("^(.+)\\[^\\]*$")
	end
	return out
end

return M
