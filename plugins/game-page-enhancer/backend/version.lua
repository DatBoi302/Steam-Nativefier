--[[
	The version of a non-Steam game. An exe's version resource often holds the ENGINE's version (Unity players say 6000.x / 2022.x, Unreal
	exes the engine too) and many indie builds hold none, so the exe is only one of several places, tried in this order:

	  1. the exe's own version info, when it does not look like an engine's (the string ProductVersion first, the fixed numbers second)
	  2. Unity's `Application.version` (PlayerSettings `bundleVersion`, a length-prefixed string near the start of `<exe>_Data/globalgamemanagers`)
	  3. a version file in the game folder (`version.txt` / `VERSION` / `build.txt`)
	  4. a version in the install folder's name (`Game v1.0.3`, `Game Build 123456`)
	  5. the exe's version after all, marked as the engine's

	Everything is read-only and size-limited; nothing is executed.
]]

local M = {}

local ok_fs, fs = pcall(require, "fs")

--- Last write time of a file (unix seconds) or nil. Used as the date of the build the version came from.
local function mtime(path)
	if not ok_fs then
		return nil
	end
	local ok, t = pcall(fs.last_write_time, require("text").to_acp(path))
	t = ok and tonumber(t) or nil
	return t and t > 0 and t or nil
end

local function le(s, i, n)
	local v = 0
	for k = n - 1, 0, -1 do
		v = v * 256 + (s:byte(i + k) or 0)
	end
	return v
end

local function norm(p)
	return (tostring(p or ""):gsub("\\", "/"))
end

local function read_head(path, n)
	local f = io.open(require("text").to_acp(path), "rb")
	if not f then
		return nil
	end
	local s = f:read(n)
	f:close()
	return s
end

-- ---- 1. the exe ------------------------------------------------------------------------------------------------------------

local function utf16_after(data, key, from)
	local needle = key:gsub(".", "%0\0") -- ASCII key as UTF-16LE
	local at = data:find(needle, from or 1, true)
	if not at then
		return nil
	end
	local p = at + #needle
	local guard = 0
	while data:byte(p) == 0 and data:byte(p + 1) == 0 and guard < 6 do -- terminator + alignment padding
		p = p + 2
		guard = guard + 1
	end
	local out = {}
	while #out < 100 do
		local lo, hi = data:byte(p), data:byte(p + 1)
		if not lo or (lo == 0 and hi == 0) then
			break
		end
		if hi ~= 0 or lo < 32 or lo > 126 then
			return nil
		end
		out[#out + 1] = string.char(lo)
		p = p + 2
	end
	local s = table.concat(out)
	return s ~= "" and s or nil
end

--- { fixed = "a.b.c.d" | nil, product_version, company, product } read from the exe's version resource.
local function exe_info(path)
	local f = io.open(require("text").to_acp(path), "rb")
	if not f then
		return nil
	end
	local ok, res = pcall(function()
		local head = f:read(64)
		if not head or head:sub(1, 2) ~= "MZ" then
			return nil
		end
		local off = le(head, 61, 4)
		f:seek("set", off)
		local pe = f:read(24)
		if not pe or pe:sub(1, 4) ~= "PE\0\0" then
			return nil
		end
		local nsec, optsize = le(pe, 7, 2), le(pe, 21, 2)
		f:seek("set", off + 24 + optsize)
		local sections = f:read(nsec * 40)
		if not sections or #sections < nsec * 40 then
			return nil
		end
		for i = 0, nsec - 1 do
			local s0 = i * 40
			if sections:sub(s0 + 1, s0 + 5) == ".rsrc" then
				local rawsize, rawptr = le(sections, s0 + 17, 4), le(sections, s0 + 21, 4)
				f:seek("set", rawptr)
				local data = f:read(math.min(rawsize, 4 * 1024 * 1024))
				if not data then
					return nil
				end
				local info = {}
				local at = data:find("V\0S\0_\0V\0E\0R\0S\0I\0O\0N\0_\0I\0N\0F\0O\0", 1, true)
				if at then
					local sig = data:find("\189\4\239\254", at, true)
					if sig and sig - at <= 120 then
						local ms, ls = sig + 8, sig + 12
						local a, b, c, d = le(data, ms + 2, 2), le(data, ms, 2), le(data, ls + 2, 2), le(data, ls, 2)
						if a + b + c + d > 0 then
							info.fixed = string.format("%d.%d.%d.%d", a, b, c, d)
							info.major = a
						end
					end
				end
				info.product_version = utf16_after(data, "ProductVersion")
				info.company = utf16_after(data, "CompanyName")
				info.product = utf16_after(data, "ProductName")
				return info
			end
		end
		return nil
	end)
	f:close()
	return ok and res or nil
end

--- Does this look like the version of the game engine rather than of the game?
local function engine_like(info)
	if not info then
		return false
	end
	local company = tostring(info.company or ""):lower()
	local product = tostring(info.product or ""):lower()
	if company:find("unity technologies", 1, true) or product == "unity" or company:find("epic games", 1, true) then
		return true
	end
	local pv = tostring(info.product_version or "")
	if pv:find("++UE", 1, true) or pv:match("^Release%-%d") then
		return true
	end
	local major = info.major or 0
	if (major >= 2017 and major <= 2100) or (major >= 5000 and major <= 7000) then
		return true -- Unity: 2019.4.x, 2022.3.x, 6000.x
	end
	return false
end

local function plain_version(s)
	s = tostring(s or "")
	local v = s:match("^%s*[vV]?(%d+%.%d+[%w%.%-_]*)")
	if v and #v <= 24 and v ~= "0.0.0.0" and v ~= "0.0" then
		return v
	end
	return nil
end

-- ---- 2. Unity ------------------------------------------------------------------------------------------------------------------

--- Unity's `Application.version`: length-prefixed strings made only of digits and dots near the start of globalgamemanagers; where several
--- sit together (other versions the PlayerSettings hold) the last of the cluster is the bundle version.
local function unity_version(exe)
	local dir = norm(exe):match("^(.*)/[^/]+$")
	local stem = norm(exe):match("([^/]+)%.%w+$")
	if not dir or not stem then
		return nil
	end
	local gm = dir .. "/" .. stem .. "_Data/globalgamemanagers"
	local data = read_head(gm, 12000)
	if not data then
		return nil
	end
	local best, last_end = nil, -100
	local pos = 1
	while true do
		local s, e = data:find("%d[%d%.]*%d", pos)
		if not s then
			break
		end
		local text = data:sub(s, e)
		pos = e + 1
		if s > 4 and le(data, s - 4, 4) == #text and text:find(".", 1, true) and #text <= 24 then
			if best and s - last_end > 16 then
				break -- the first cluster is the one
			end
			best = text
			last_end = e
		end
	end
	return best, gm
end

-- ---- 3. files and folder names -------------------------------------------------------------------------------------------------

local function version_file(folder)
	for _, name in ipairs({ "version.txt", "Version.txt", "VERSION", "version", "build.txt", "buildversion.txt" }) do
		local s = read_head(folder .. "/" .. name, 300)
		if s then
			local v = s:match("[vV]?(%d+%.%d+[%d%.]*)")
			if v and #v <= 24 then
				return v, name
			end
		end
	end
	return nil
end

local function folder_version(folder)
	local name = folder:match("([^/]+)/*$") or ""
	local v = name:match("[vV][%s_%-]?(%d+%.%d+[%w%.%-]*)")
	if v then
		return v
	end
	local b = name:match("[Bb]uild[%s_%-]?(%d+)")
	if b then
		return "Build " .. b
	end
	return nil
end

--- { version, source = "exe" | "unity" | "file" | "folder" | "engine", detail?, date? (unix seconds: when the file the version came from was last written) } or nil.
function M.detect(exe, folder)
	exe = norm(exe)
	folder = norm(folder ~= "" and folder or (exe:match("^(.*)/[^/]+$") or "")):gsub("/+$", "")
	local info = exe_info(exe)
	local engine = engine_like(info)
	if info and not engine then
		local v = plain_version(info.product_version) or info.fixed
		if v then
			return { version = v, source = "exe", date = mtime(exe) }
		end
	end
	local u, gm = unity_version(exe)
	if u then
		return { version = u, source = "unity", date = mtime(gm) }
	end
	local f, fname = version_file(folder)
	if f then
		return { version = f, source = "file", detail = fname, date = mtime(folder .. "/" .. fname) }
	end
	local fv = folder_version(folder)
	if fv then
		return { version = fv, source = "folder", date = mtime(exe) }
	end
	if info and engine and info.fixed then
		return { version = info.fixed, source = "engine", date = mtime(exe) }
	end
	return nil
end

return M
