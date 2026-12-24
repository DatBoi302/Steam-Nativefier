--[[
	Text that leaves the backend must be UTF-8: Millennium's bridge drops a reply that is not, and the frontend's call then never answers.

	Millennium's `fs.list` (and Windows file APIs reached through C) give names in the Windows ANSI code page, so a folder called
	"HackHub – Ultimate Hacker Simulator" comes back with a lone 0x96 byte. `to_utf8` passes valid UTF-8 through untouched and converts
	anything else from the ANSI code page (Windows' own conversion through FFI, so any system language; cp1252 by table if FFI is missing).
	Paths used to open files are the other way round: see widepaths.lua, which every file access goes through.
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
	pcall(ffi.cdef, "int CreateDirectoryW(const wchar_t* path, void* security);")
	pcall(ffi.cdef, "int DeleteFileW(const wchar_t* path);")
	pcall(ffi.cdef, "int RemoveDirectoryW(const wchar_t* path);")
	pcall(ffi.cdef, [[typedef struct { uint32_t attr; uint32_t times[6]; uint32_t size_high; uint32_t size_low; uint32_t reserved[2];
		wchar_t name[260]; wchar_t short_name[14]; } GPE_FIND_DATAW;]])
	pcall(ffi.cdef, "void* FindFirstFileW(const wchar_t* pattern, GPE_FIND_DATAW* data);")
	pcall(ffi.cdef, "int FindNextFileW(void* h, GPE_FIND_DATAW* data);")
	pcall(ffi.cdef, "int FindClose(void* h);")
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
	-- a path put together from both (a UTF-8 folder, a name from a listing): part by part, or the UTF-8 half would be garbled
	if s:find("[/\\]") then
		local mixed = false
		for part in s:gmatch("[^/\\]+") do
			mixed = mixed or (part:find("[\128-\255]") ~= nil and M.is_utf8(part))
		end
		if mixed then
			return (s:gsub("[^/\\]+", M.to_utf8))
		end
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
	return w, f.k32, f.ffi
end

--- A zero-ended wide string as UTF-8.
local function narrow(w, k32, ffi)
	local m = k32.WideCharToMultiByte(65001, 0, w, -1, nil, 0, nil, nil)
	if m <= 1 then
		return ""
	end
	local buf = ffi.new("char[?]", m)
	k32.WideCharToMultiByte(65001, 0, w, -1, buf, m, nil, nil)
	return ffi.string(buf, m - 1)
end

--- Windows' attribute bits of a file or folder: a number, false when there is none, nil when Windows cannot be asked.
function M.attributes(path)
	local ok, attr = pcall(function()
		local w, k32 = wide(path)
		return tonumber(k32.GetFileAttributesW(w)) % 4294967296
	end)
	if not ok then
		return nil
	end
	return attr ~= 4294967295 and attr
end

--- Is there a file (not a folder) at `path`? true / false, or nil when that cannot be told. A path Lua cannot open is NOT proof that the
--- file is gone (letters outside the code page): judge "missing" with this.
function M.file_here(path)
	local attr = M.attributes(path)
	if attr ~= nil then
		return attr and math.floor(attr / 16) % 2 == 0
	end
	local h = io.open(path, "rb")
	if h then
		h:close()
		return true
	end
	if tostring(path):find("[\128-\255]") then
		return nil
	end
	return false
end

--- Makes a folder and the ones above it. True when it is there afterwards.
function M.make_folders(path)
	path = M.to_utf8(tostring(path or "")):gsub("/", "\\"):gsub("\\+$", "")
	local at = path:match("^%a:\\")
	if not at then
		return false
	end
	pcall(function()
		for seg in path:sub(4):gmatch("[^\\]+") do
			at = at .. (at:sub(-1) == "\\" and "" or "\\") .. seg
			local w, k32 = wide(at)
			k32.CreateDirectoryW(w, nil)
		end
	end)
	local attr = M.attributes(path)
	return attr and math.floor(attr / 16) % 2 == 1 or false
end

--- What is in a folder, like `fs.list` but for names in any alphabet (names and paths are UTF-8); false when there is no such folder or it
--- cannot be read, nil when Windows cannot be asked.
function M.list(dir)
	dir = M.to_utf8(tostring(dir or "")):gsub("[/\\]+$", "")
	local ok, out = pcall(function()
		local w, k32, ffi = wide(dir .. "\\*")
		local d = ffi.new("GPE_FIND_DATAW")
		local h = k32.FindFirstFileW(w, d)
		if tonumber(ffi.cast("intptr_t", h)) == -1 then
			return false
		end
		local found = {}
		repeat
			local name = narrow(d.name, k32, ffi)
			if name ~= "." and name ~= ".." then
				local attr = tonumber(d.attr)
				local folder = math.floor(attr / 16) % 2 == 1
				found[#found + 1] = {
					name = name,
					path = dir .. "\\" .. name,
					is_directory = folder,
					is_file = not folder,
					is_symlink = math.floor(attr / 1024) % 2 == 1 and tonumber(d.reserved[0]) == 0xA000000C, -- a real link, not a cloud file
					size = folder and 0 or tonumber(d.size_high) * 4294967296 + tonumber(d.size_low),
				}
			end
		until k32.FindNextFileW(h, d) == 0
		k32.FindClose(h)
		return found
	end)
	if not ok then
		return nil
	end
	return out
end

-- A file opened by its wide name, used like one from `io.open` (read "*a" / "*l" / a number, write, seek, flush, close, lines).
local File = {}
File.__index = File

--- `io.open` for a name the ANSI code page cannot spell. Returns the file, or nil and a reason.
function M.open(path, mode)
	mode = tostring(mode or "r")
	local kind, plus = mode:sub(1, 1), mode:find("+", 1, true) ~= nil
	local ok, h, k32, ffi = pcall(function()
		local w, k32, ffi = wide(path)
		pcall(ffi.cdef, "void* CreateFileW(const wchar_t* path, unsigned int access, unsigned int share, void* sec, unsigned int how, unsigned int flags, void* t);")
		pcall(ffi.cdef, "int ReadFile(void* h, void* buf, unsigned int n, unsigned int* got, void* o);")
		pcall(ffi.cdef, "int WriteFile(void* h, const void* buf, unsigned int n, unsigned int* put, void* o);")
		pcall(ffi.cdef, "int SetFilePointerEx(void* h, int64_t at, int64_t* now, unsigned int from);")
		pcall(ffi.cdef, "int CloseHandle(void* h);")
		local access = (kind == "r" or plus) and 0x80000000 or 0
		if kind ~= "r" or plus then
			access = access + 0x40000000
		end
		-- 2: make or empty it, 3: it must exist, 4: make it when missing
		return k32.CreateFileW(w, access, 3, nil, kind == "r" and 3 or kind == "w" and 2 or 4, 0x80, nil), k32, ffi
	end)
	if not ok or tonumber(ffi.cast("intptr_t", h)) == -1 then
		return nil, tostring(path) .. ": No such file or directory"
	end
	local f = setmetatable({ h = h, k32 = k32, ffi = ffi }, File)
	if kind == "a" then
		f:seek("end")
	end
	return f
end

function File:read(what)
	what = what or "*l"
	if type(what) == "number" then
		if what <= 0 then
			return what == 0 and "" or nil
		end
		local buf, got = self.ffi.new("char[?]", what), self.ffi.new("unsigned int[1]")
		if self.k32.ReadFile(self.h, buf, what, self.ffi.cast("void*", got), nil) == 0 or got[0] == 0 then
			return nil
		end
		return self.ffi.string(buf, got[0])
	end
	local whole, start, out, size = tostring(what):find("a", 1, true) ~= nil, self:seek(), {}, 0
	while true do
		local part = self:read(whole and 65536 or 4096)
		if not part then
			break
		end
		local stop = not whole and part:find("\n", 1, true)
		if stop then
			out[#out + 1] = part:sub(1, stop - 1)
			self:seek("set", start + size + stop)
			return table.concat(out)
		end
		out[#out + 1], size = part, size + #part
	end
	return (whole or #out > 0) and table.concat(out) or nil
end

function File:write(...)
	for _, v in ipairs({ ... }) do
		v = tostring(v)
		local put = self.ffi.new("unsigned int[1]")
		if self.k32.WriteFile(self.h, v, #v, self.ffi.cast("void*", put), nil) == 0 or put[0] ~= #v then
			return nil, "could not write"
		end
	end
	return self
end

function File:seek(whence, offset)
	local now = self.ffi.new("int64_t[1]")
	if self.k32.SetFilePointerEx(self.h, offset or 0, now, ({ set = 0, cur = 1, ["end"] = 2 })[whence or "cur"]) == 0 then
		return nil, "could not seek"
	end
	return tonumber(now[0])
end

function File:lines()
	return function()
		return self:read("*l")
	end
end

function File:flush()
	return true
end

function File:close()
	if self.h then
		self.k32.CloseHandle(self.h)
		self.h = nil
	end
	return true
end

--- Renames a file whose old or new name may have any letters. True when it worked.
function M.rename(from, to)
	local ok, r = pcall(function()
		local a, k32 = wide(from)
		return k32.MoveFileW(a, (wide(to)))
	end)
	return ok and r ~= 0
end

--- Deletes a file of any name. True when it worked.
function M.remove(path)
	local ok, r = pcall(function()
		local w, k32 = wide(path)
		return k32.DeleteFileW(w)
	end)
	return ok and r ~= 0
end

--- When a file or folder was last written (unix seconds); false when it is not there, nil when Windows cannot be asked.
function M.written(path)
	local ok, t = pcall(function()
		local w, k32, ffi = wide((tostring(path):gsub("[/\\]+$", "")))
		local d = ffi.new("GPE_FIND_DATAW")
		local h = k32.FindFirstFileW(w, d)
		if tonumber(ffi.cast("intptr_t", h)) == -1 then
			return false
		end
		k32.FindClose(h)
		return math.floor((tonumber(d.times[5]) * 4294967296 + tonumber(d.times[4])) / 10000000 - 11644473600)
	end)
	if not ok then
		return nil
	end
	return t
end

--- Removes an empty folder of any name.
function M.remove_folder(path)
	local ok, r = pcall(function()
		local w, k32 = wide(path)
		return k32.RemoveDirectoryW(w)
	end)
	return ok and r ~= 0
end

-- accented Latin letters -> the plain ones
-- (in byte codes: the release build breaks letters outside ASCII inside a text; these are the ones below)
--   a = "àáâãäåāăąǎÀÁÂÃÄÅĀĂĄǍ", ae = "æÆ", c = "çćĉċčÇĆĈĊČ", d = "ďđðĎĐÐ", e = "èéêëēĕėęěÈÉÊËĒĔĖĘĚ", g = "ĝğġģĜĞĠĢ", h = "ĥħĤĦ",
--   i = "ìíîïĩīĭįıǐÌÍÎÏĨĪĬĮİǏ", j = "ĵĴ", k = "ķĶ", l = "ĺļľŀłĹĻĽĿŁ", n = "ñńņňÑŃŅŇ", o = "òóôõöøōŏőǒÒÓÔÕÖØŌŎŐǑ", oe = "œŒ",
--   r = "ŕŗřŔŖŘ", s = "śŝşšșŚŜŞŠȘ", ss = "ß", t = "ţťŧțŢŤŦȚ", u = "ùúûüũūŭůűųǔÙÚÛÜŨŪŬŮŰŲǓ", w = "ŵŴ", y = "ýÿŷÝŸŶ", z = "źżžŹŻŽ",
local FOLD = {}
for plain, letters in pairs({
	a = "\195\160\195\161\195\162\195\163\195\164\195\165\196\129\196\131\196\133\199\142\195\128\195\129\195\130\195\131\195\132\195\133\196\128\196\130\196\132\199\141", ae = "\195\166\195\134", c = "\195\167\196\135\196\137\196\139\196\141\195\135\196\134\196\136\196\138\196\140", d = "\196\143\196\145\195\176\196\142\196\144\195\144", e = "\195\168\195\169\195\170\195\171\196\147\196\149\196\151\196\153\196\155\195\136\195\137\195\138\195\139\196\146\196\148\196\150\196\152\196\154", g = "\196\157\196\159\196\161\196\163\196\156\196\158\196\160\196\162", h = "\196\165\196\167\196\164\196\166",
	i = "\195\172\195\173\195\174\195\175\196\169\196\171\196\173\196\175\196\177\199\144\195\140\195\141\195\142\195\143\196\168\196\170\196\172\196\174\196\176\199\143", j = "\196\181\196\180", k = "\196\183\196\182", l = "\196\186\196\188\196\190\197\128\197\130\196\185\196\187\196\189\196\191\197\129", n = "\195\177\197\132\197\134\197\136\195\145\197\131\197\133\197\135", o = "\195\178\195\179\195\180\195\181\195\182\195\184\197\141\197\143\197\145\199\146\195\146\195\147\195\148\195\149\195\150\195\152\197\140\197\142\197\144\199\145", oe = "\197\147\197\146",
	r = "\197\149\197\151\197\153\197\148\197\150\197\152", s = "\197\155\197\157\197\159\197\161\200\153\197\154\197\156\197\158\197\160\200\152", ss = "\195\159", t = "\197\163\197\165\197\167\200\155\197\162\197\164\197\166\200\154", u = "\195\185\195\186\195\187\195\188\197\169\197\171\197\173\197\175\197\177\197\179\199\148\195\153\195\154\195\155\195\156\197\168\197\170\197\172\197\174\197\176\197\178\199\147", w = "\197\181\197\180", y = "\195\189\195\191\197\183\195\157\197\184\197\182", z = "\197\186\197\188\197\190\197\185\197\187\197\189",
}) do
	for ch in letters:gmatch("[\194-\244][\128-\191]+") do
		FOLD[ch] = plain
	end
end

local LOWER = {}
for b = 65, 90 do
	LOWER[string.char(b)] = string.char(b + 32)
end

--- `s` in lower case with accents taken off: "Civilízame" -> "civilizame". Other alphabets stay as they are.
function M.fold(s)
	s = M.to_utf8(tostring(s or "")):gsub("\204[\128-\191]", ""):gsub("\205[\128-\175]", "") -- accents written as a mark of their own
	return (s:gsub("[\194-\244][\128-\191]+", FOLD):gsub("%u", LOWER)) -- a table, not lower(): that one can follow the language of Windows
end

--- A title for comparing: `fold`, then letters and digits only (of any alphabet; spaces, punctuation and trademark signs go).
function M.letters(s)
	s = M.fold(s):gsub("\194[\128-\191]", ""):gsub("\226[\128-\175][\128-\191]", ""):gsub("\227\128[\128-\191]", "")
	return (s:gsub("[%z\1-\127]+", function(x)
		return (x:gsub("[^a-z0-9]", ""))
	end))
end

return M
