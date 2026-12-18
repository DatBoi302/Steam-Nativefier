--[[
	Text that leaves the backend must be UTF-8: Millennium's bridge drops a reply that is not, and the frontend's call then never answers.

	Millennium's `fs.list` (and Windows file APIs reached through C) give names in the Windows ANSI code page, so a folder called
	"HackHub – Ultimate Hacker Simulator" comes back with a lone 0x96 byte. `to_utf8` passes valid UTF-8 through untouched and converts
	anything else from the ANSI code page (Windows' own conversion through FFI, so any system language; cp1252 by table if FFI is missing).
	Paths used to open files stay as they came: only text for the frontend (and JSON files) is converted.
]]

local M = {}

--- True when `s` is well-formed UTF-8 (no overlongs, no surrogates, nothing past U+10FFFF).
function M.is_utf8(s)
	local i, n = 1, #s
	while i <= n do
		local c = s:byte(i)
		if c < 0x80 then
			i = i + 1
		else
			local len, min
			if c >= 0xC2 and c <= 0xDF then
				len, min = 2, 0x80
			elseif c >= 0xE0 and c <= 0xEF then
				len, min = 3, 0x800
			elseif c >= 0xF0 and c <= 0xF4 then
				len, min = 4, 0x10000
			else
				return false
			end
			if i + len - 1 > n then
				return false
			end
			local cp = c % (2 ^ (7 - len))
			for k = 1, len - 1 do
				local b = s:byte(i + k)
				if b < 0x80 or b > 0xBF then
					return false
				end
				cp = cp * 64 + (b - 0x80)
			end
			if cp < min or cp > 0x10FFFF or (cp >= 0xD800 and cp <= 0xDFFF) then
				return false
			end
			i = i + len
		end
	end
	return true
end

local function utf8_char(cp)
	if cp < 0x80 then
		return string.char(cp)
	elseif cp < 0x800 then
		return string.char(0xC0 + math.floor(cp / 64), 0x80 + cp % 64)
	end
	return string.char(0xE0 + math.floor(cp / 4096), 0x80 + math.floor(cp / 64) % 64, 0x80 + cp % 64)
end

-- Windows-1252 0x80-0x9F (the rest of 0xA0-0xFF is Latin-1)
local CP1252 = {
	[0x80] = 0x20AC, [0x82] = 0x201A, [0x83] = 0x0192, [0x84] = 0x201E, [0x85] = 0x2026, [0x86] = 0x2020, [0x87] = 0x2021, [0x88] = 0x02C6,
	[0x89] = 0x2030, [0x8A] = 0x0160, [0x8B] = 0x2039, [0x8C] = 0x0152, [0x8E] = 0x017D, [0x91] = 0x2018, [0x92] = 0x2019, [0x93] = 0x201C,
	[0x94] = 0x201D, [0x95] = 0x2022, [0x96] = 0x2013, [0x97] = 0x2014, [0x98] = 0x02DC, [0x99] = 0x2122, [0x9A] = 0x0161, [0x9B] = 0x203A,
	[0x9C] = 0x0153, [0x9E] = 0x017E, [0x9F] = 0x0178,
}

local function from_1252(s)
	return (s:gsub("[\128-\255]", function(ch)
		local b = ch:byte()
		return utf8_char(CP1252[b] or b)
	end))
end

local ffi_state
local function ffi_conv()
	if ffi_state ~= nil then
		return ffi_state
	end
	ffi_state = false
	local ok, ffi = pcall(require, "ffi")
	if not ok or not ffi then
		return false
	end
	-- each declaration on its own: one another module made already is refused, the others still go in
	pcall(ffi.cdef, "int MultiByteToWideChar(unsigned int cp, unsigned long flags, const char* s, int n, wchar_t* out, int outn);")
	pcall(ffi.cdef, "unsigned int GetFileAttributesW(const wchar_t* path);")
	pcall(ffi.cdef, "int MoveFileW(const wchar_t* from, const wchar_t* to);")
	pcall(ffi.cdef, "int WideCharToMultiByte(unsigned int cp, unsigned long flags, const wchar_t* s, int n, char* out, int outn, const char* def, int* used);")
	local okk, k32 = pcall(ffi.load, "kernel32")
	if okk then
		ffi_state = { ffi = ffi, k32 = k32 }
	end
	return ffi_state
end

local function from_acp(s)
	local f = ffi_conv()
	if not f then
		return nil
	end
	local ok, out = pcall(function()
		local ffi, k32 = f.ffi, f.k32
		local n = k32.MultiByteToWideChar(0, 0, s, #s, nil, 0)
		if n <= 0 then
			return nil
		end
		local w = ffi.new("wchar_t[?]", n)
		k32.MultiByteToWideChar(0, 0, s, #s, w, n)
		local m = k32.WideCharToMultiByte(65001, 0, w, n, nil, 0, nil, nil)
		if m <= 0 then
			return nil
		end
		local buf = ffi.new("char[?]", m)
		k32.WideCharToMultiByte(65001, 0, w, n, buf, m, nil, nil)
		return ffi.string(buf, m)
	end)
	return ok and out or nil
end

--- `s` as UTF-8: unchanged when it already is, else converted from the Windows ANSI code page.
function M.to_utf8(s)
	if type(s) ~= "string" or not s:find("[\128-\255]") or M.is_utf8(s) then
		return s
	end
	local out = from_acp(s)
	if out and M.is_utf8(out) then
		return out
	end
	return from_1252(s)
end

--- `s` (a path) in the Windows ANSI code page, as Millennium's `fs` and Lua's own `io` take it. Unchanged when it is not UTF-8 with special
--- letters, or when a letter has no place in that code page (Japanese on a western Windows): those files only the C# helpers can reach.
function M.to_acp(s)
	if type(s) ~= "string" or not s:find("[\128-\255]") or not M.is_utf8(s) then
		return s
	end
	local f = ffi_conv()
	if not f then
		return s
	end
	local ok, out = pcall(function()
		local ffi, k32 = f.ffi, f.k32
		local n = k32.MultiByteToWideChar(65001, 0, s, #s, nil, 0)
		if n <= 0 then
			return nil
		end
		local w = ffi.new("wchar_t[?]", n)
		k32.MultiByteToWideChar(65001, 0, s, #s, w, n)
		local m = k32.WideCharToMultiByte(0, 0, w, n, nil, 0, nil, nil)
		if m <= 0 then
			return nil
		end
		local buf = ffi.new("char[?]", m)
		k32.WideCharToMultiByte(0, 0, w, n, buf, m, nil, nil)
		return ffi.string(buf, m)
	end)
	-- a letter the code page lacks became "?" (or a look-alike): only an exact round trip is the same path
	if ok and out and M.to_utf8(out) == s then
		return out
	end
	return s
end

--- `path` (UTF-8 or ANSI) as the zero-ended wide string Windows' own file functions take. Raises without FFI.
local function wide(path)
	local f = ffi_conv()
	path = M.to_utf8(tostring(path or "")):gsub("/", "\\")
	local n = f.k32.MultiByteToWideChar(65001, 0, path, #path, nil, 0)
	local w = f.ffi.new("wchar_t[?]", n + 1) -- zero-filled: the last one ends the string
	f.k32.MultiByteToWideChar(65001, 0, path, #path, w, n)
	return w, f.k32
end

--- Renames a file whose old or new name may have any letters (Run diagnostics' made-up game). True when it worked.
function M.rename(from, to)
	local ok, r = pcall(function()
		local a, k32 = wide(from)
		return k32.MoveFileW(a, (wide(to)))
	end)
	return ok and r ~= 0
end

--- Is there a file (not a folder) at `path`? true / false, or nil when that cannot be told. Asks Windows with the wide path, so every
--- letter works, also those outside the ANSI code page. A path Lua cannot open is NOT proof that the file is gone: judge "missing" with this.
function M.file_here(path)
	path = tostring(path or "")
	local ok, attr = pcall(function()
		local w, k32 = wide(path)
		return tonumber(k32.GetFileAttributesW(w)) % 4294967296
	end)
	if ok and attr then
		return attr ~= 4294967295 and math.floor(attr / 16) % 2 == 0
	end
	local h = io.open(M.to_acp(path), "rb")
	if h then
		h:close()
		return true
	end
	if path:find("[\128-\255]") then
		return nil
	end
	return false
end

return M
