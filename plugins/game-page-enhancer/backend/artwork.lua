--[[
	Default game artwork for non-Steam games: what the frontend cannot do alone.
	  * which artwork slots of a game already hold CUSTOM art (the files Steam keeps in userdata/<id>/config/grid),
	    so the UI never overwrites art the user set without saying so;
	  * the official icon of a Steam game (its hash comes from the key-less ICommunityService/GetApps; the
	    steamcommunity CDN sends no CORS headers, so the picture itself is fetched here, not in the library window).
	The other four pictures (library capsule, wide capsule, hero, logo) are plain CORS-enabled files on Steam's store CDN
	and are fetched by the frontend.
]]

local json       = require("json")
local logger     = require("logger")
local millennium = require("millennium")
local base64     = require("base64")

local ok_http, http = pcall(require, "http")
local ok_fs, fs = pcall(require, "fs")

local M = {}

local IMAGE_EXTS = { png = true, jpg = true, jpeg = true, webp = true, ico = true }
local MAX_BYTES = 10 * 1024 * 1024

--- Slot -> file name stem for an app id (how Steam names custom art in the grid folder).
local function stems(appid)
	return {
		capsule = appid .. "p", -- vertical library capsule
		wide = appid, -- wide capsule (Recent Games)
		hero = appid .. "_hero",
		logo = appid .. "_logo",
		icon = appid .. "_icon",
	}
end

--- Which slots of `appid` hold custom artwork: { slot = "<file name>" }.
function M.state(steamid3, appid)
	local out = {}
	if not ok_fs or not steamid3 or steamid3 == "" then
		return out
	end
	local dir = millennium.steam_path() .. "/userdata/" .. steamid3 .. "/config/grid"
	local ok, entries = pcall(fs.list, dir)
	if not ok or type(entries) ~= "table" then
		return out
	end
	local by_stem = {}
	for slot, stem in pairs(stems(string.format("%d", appid))) do
		by_stem[stem:lower()] = slot
	end
	for _, e in ipairs(entries) do
		local name = tostring(e.name)
		local stem, ext = name:match("^(.+)%.(%w+)$")
		if stem and IMAGE_EXTS[ext:lower()] then
			local slot = by_stem[stem:lower()]
			-- `<id>_icon.jpg` is also what Steam itself caches from the exe (186 of 589 shortcuts have one without ever being given an
			-- icon), so only an .ico / .png counts as a chosen icon here; the shortcut's own `icon` field is checked by the caller
			if slot and not (slot == "icon" and ext:lower() ~= "ico" and ext:lower() ~= "png") then
				out[slot] = name
			end
		end
	end
	return out
end

--- Byte sizes of a game's custom art files, by slot (the artwork panel offers "Make lighter" for big ones).
function M.sizes(steamid3, appid)
	local out = {}
	if not ok_fs or not tostring(steamid3 or ""):match("^%d+$") then
		return out
	end
	local dir = millennium.steam_path() .. "/userdata/" .. steamid3 .. "/config/grid"
	local names = M.state(steamid3, appid)
	local ok, entries = pcall(fs.list, dir)
	if not ok or type(entries) ~= "table" then
		return out
	end
	local by_name = {}
	for slot, name in pairs(names) do
		by_name[tostring(name):lower()] = slot
	end
	for _, e in ipairs(entries) do
		local slot = by_name[tostring(e.name):lower()]
		if slot then
			out[slot] = tonumber(e.size) or 0
		end
	end
	return out
end

--- Every custom picture over `from` bytes: { { appid, slot, file, size } }, the largest first.
function M.heavy(steamid3, from)
	local out = {}
	if not ok_fs or not tostring(steamid3 or ""):match("^%d+$") then
		return out
	end
	local dir = millennium.steam_path() .. "/userdata/" .. steamid3 .. "/config/grid"
	local ok, entries = pcall(fs.list, dir)
	if not ok or type(entries) ~= "table" then
		return out
	end
	for _, e in ipairs(entries) do
		local name, size = tostring(e.name), tonumber(e.size) or 0
		local id, rest, ext = name:match("^(%d+)([%a_]*)%.(%w+)$")
		local slot = ({ p = "capsule", [""] = "wide", _hero = "hero", _logo = "logo" })[rest]
		if slot and size > (tonumber(from) or 0) and IMAGE_EXTS[ext:lower()] then
			out[#out + 1] = { appid = tonumber(id), slot = slot, file = name, size = size }
		end
	end
	table.sort(out, function(a, b)
		return a.size > b.size
	end)
	return out
end

--- Copies a custom art file into <data>/art_originals/ before it is replaced by a lighter copy. A copy of the same size is that picture
--- already; another picture of the same name gets a copy of its own. Returns the copy's path, or nil.
function M.keep_original(steamid3, name, every)
	name = tostring(name or "")
	if not tostring(steamid3 or ""):match("^%d+$") or not name:match("^[%w_%-]+%.%w+$") then
		return nil
	end
	local src = millennium.steam_path() .. "/userdata/" .. steamid3 .. "/config/grid/" .. name
	local dir = require("paths").data("art_originals") -- `paths` is declared further down this file
	pcall(fs.create_directories, dir)
	local dst = dir .. "/" .. name
	local function size_of(path)
		local h = io.open(path, "rb")
		local n = h and h:seek("end")
		if h then
			h:close()
		end
		return n
	end
	local kept = size_of(dst)
	if every or (kept and kept ~= size_of(src)) then
		dst = dir .. "/" .. name:gsub("(%.%w+)$", "-" .. os.date("%Y%m%d-%H%M%S") .. "%1")
	end
	local f = io.open(dst, "rb")
	if f then
		f:close()
		return dst
	end
	local i = io.open(src, "rb")
	if not i then
		return nil
	end
	local o = io.open(dst, "wb")
	if not o then
		i:close()
		return nil
	end
	local whole = true
	while true do
		local block = i:read(1048576)
		if not block then
			break
		end
		whole = o:write(block) and whole
	end
	i:close()
	o:close()
	-- a full drive: half a copy is no copy, the picture stays as it is
	if not whole or size_of(dst) ~= size_of(src) then
		os.remove(dst)
		return nil
	end
	return dst
end

--- The official icon URL of a Steam game, or nil. Both CDN forms are returned: the first one fetches from here, the second
--- is what Steam's embedded browser can show in an <img>.
local icon_cache = {} -- appid -> { urls, at }; the answer of Steam's GetApps does not change, and one failed call must not decide the outcome

function M.icon_url(appid)
	if not ok_http or not http then
		return nil, "No network access."
	end
	local id = string.format("%d", appid)
	local hit = icon_cache[id]
	if hit and os.time() - hit.at < 6 * 3600 then
		return hit.urls
	end
	local last
	for attempt = 1, 3 do
		local call_ok, res = pcall(http.request, "https://api.steampowered.com/ICommunityService/GetApps/v1/?appids[0]=" .. id, { method = "GET", timeout = 10 })
		if call_ok and res and res.status == 200 then
			local ok, data = pcall(json.decode, res.body)
			local app = ok and type(data) == "table" and data.response and data.response.apps and data.response.apps[1]
			local hash = type(app) == "table" and app.icon
			if type(hash) ~= "string" or not hash:match("^%x+$") then
				return nil, "Steam has no icon on record for this game."
			end
			local urls = {
				fetch = "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/" .. id .. "/" .. hash .. ".jpg",
				show = "https://shared.cloudflare.steamstatic.com/community_assets/images/apps/" .. id .. "/" .. hash .. ".jpg",
			}
			icon_cache[id] = { urls = urls, at = os.time() }
			return urls
		end
		last = call_ok and res and res.status or "no answer"
		logger:warn("artwork: GetApps attempt " .. attempt .. " failed for " .. id .. " (" .. tostring(last) .. ")")
	end
	return nil, "Steam did not answer (" .. tostring(last) .. "). Try again in a moment."
end

local paths = require("paths")
local CACHE_DIR = paths.data("art_cache")

local function host_allowed(url)
	local host = url:match("^https://([%w%.%-]+)/")
	return host ~= nil and (host == "media.retroachievements.org" or host == "steamstatic.com" or host:match("%.steamstatic%.com$") ~= nil or host == "steamcdn-a.akamaihd.net" or host == "cdn2.steamgriddb.com" or host == "cdn.steamgriddb.com" or host == "img.itch.zone" or host == "store-images.s-microsoft.com")
end

--- Downloads `url` (Steam's, SteamGridDB's and itch.io's image servers only) to `path` and returns the picture's type ("jpg" / "png" / "webp" / "gif": the
--- last two are animated SteamGridDB pictures, found by their file signature, never by the name), or nil + a reason.
--- `http.request` cannot be used for binary files: its body is cut at the first NUL byte, `http.download` writes the file itself.
local function download(url, path, max_bytes)
	if type(url) ~= "string" or not host_allowed(url) then
		return nil, "That image server is not allowed."
	end
	if not ok_http or not http or not http.download then
		return nil, "No network access."
	end
	if ok_fs then
		pcall(fs.create_directories, CACHE_DIR)
	end
	local call_ok, res = pcall(http.download, url, path)
	if not call_ok or not res then
		return nil, "Download failed."
	end
	if res.status ~= 200 then
		os.remove(path)
		return nil, "Not available (HTTP " .. tostring(res.status) .. ")."
	end
	local f = io.open(path, "rb")
	if not f then
		return nil, "Download failed."
	end
	local size = f:seek("end")
	f:seek("set", 0)
	local head = f:read(12) or ""
	f:close()
	local b1, b2 = head:byte(1, 2)
	if not size or size == 0 or size > (max_bytes or MAX_BYTES) then
		os.remove(path)
		return nil, size and size > (max_bytes or MAX_BYTES) and "Too large." or "Not available."
	end
	if b1 == 0xFF and b2 == 0xD8 then
		return "jpg"
	elseif b1 == 0x89 and b2 == 0x50 then
		return "png"
	elseif head:sub(1, 4) == "RIFF" and head:sub(9, 12) == "WEBP" then
		return "webp"
	elseif head:sub(1, 3) == "GIF" then
		return "gif"
	end
	os.remove(path)
	return nil, "Not a picture."
end

local scratch = 0

--- A picture from Steam's CDN, base64-encoded with its type, or nil + a reason.
function M.fetch(url)
	scratch = scratch + 1
	local path = CACHE_DIR .. "/tmp_" .. scratch .. ".bin"
	local ext, err = download(url, path)
	if not ext then
		return nil, err
	end
	local f = io.open(path, "rb")
	local data = f and f:read("*a")
	if f then
		f:close()
	end
	os.remove(path)
	if not data or #data == 0 then
		return nil, "Download failed."
	end
	-- Millennium's native encoder when it is there (the pure-Lua one takes seconds for a 5 MB hero picture)
	local ok_u, utils = pcall(require, "utils")
	local b64 = ok_u and type(utils) == "table" and type(utils.base64_encode) == "function" and utils.base64_encode(data) or nil
	return { b64 = (type(b64) == "string" and #b64 > 0) and b64 or base64.encode(data), ext = ext, size = #data }
end

--- Big pictures (animated art is 5 to 30 MB; an RPC answer is capped at 8 MiB by Millennium): the file is downloaded once (part 0) and handed
--- over in 3 MiB parts. 3 MiB is a multiple of 3, so the base64 pieces join into one valid base64 string. The cache file goes after the last part.
local PART_BYTES = 3 * 1024 * 1024
local PART_MAX = 100 * 1024 * 1024 -- animated art seen: up to ~45 MB; Steam itself took a 43 MB hero in one call

local function part_path(url)
	local h = 5381
	for i = 1, #url do
		h = (h * 33 + url:byte(i)) % 4294967296
	end
	return CACHE_DIR .. "/part_" .. h .. ".bin"
end

--- @return table|nil { b64, ext, parts, size }, string|nil reason
function M.fetch_part(url, part)
	part = math.floor(tonumber(part) or 0)
	if part < 0 then
		return nil, "Bad part."
	end
	local path = part_path(url)
	if part == 0 then
		os.remove(path)
		local ext, err = download(url, path, PART_MAX)
		if not ext then
			return nil, err
		end
	end
	local f = io.open(path, "rb")
	if not f then
		return nil, "The download is gone."
	end
	local size = f:seek("end")
	local head
	f:seek("set", 0)
	head = f:read(12) or ""
	local parts = math.max(1, math.ceil(size / PART_BYTES))
	f:seek("set", part * PART_BYTES)
	local data = f:read(PART_BYTES)
	f:close()
	if not data or #data == 0 then
		os.remove(path)
		return nil, "Nothing left to read."
	end
	if part + 1 >= parts then
		os.remove(path)
	end
	local ext = head:sub(1, 2) == "\255\216" and "jpg" or head:sub(1, 2) == "\137P" and "png" or (head:sub(1, 4) == "RIFF" and head:sub(9, 12) == "WEBP") and "webp" or head:sub(1, 3) == "GIF" and "gif" or nil
	if not ext then
		return nil, "Not a picture."
	end
	local ok_u, utils = pcall(require, "utils")
	local b64 = ok_u and type(utils) == "table" and type(utils.base64_encode) == "function" and utils.base64_encode(data) or nil
	return { b64 = (type(b64) == "string" and #b64 > 0) and b64 or base64.encode(data), ext = ext, parts = parts, size = size }
end

--- Same download, raw bytes (no base64 round trip: the pure-Lua encode + decode was a big part of the per-picture time).
function M.fetch_bytes(url)
	scratch = scratch + 1
	local path = CACHE_DIR .. "/tmp_" .. scratch .. ".bin"
	local ext, err = download(url, path)
	if not ext then
		return nil, err
	end
	local f = io.open(path, "rb")
	local data = f and f:read("*a")
	if f then
		f:close()
	end
	os.remove(path)
	if not data or #data == 0 then
		return nil, "Download failed."
	end
	return data
end

--- Runs a command line (no shell) with NO console window and waits for it: CreateProcessW + CREATE_NO_WINDOW through Millennium's `ffi`
--- (os.execute starts cmd.exe, which flashes a console window on every call). Returns true when it ran, false when ffi / the call is not available.
local hidden_ffi
local function run_hidden(cmdline, timeout_ms)
	if hidden_ffi == nil then
		hidden_ffi = false
		local ok, ffi = pcall(require, "ffi")
		if ok and ffi then
			local okd = pcall(
				ffi.cdef,
				[[
				typedef unsigned long DWORD; typedef void* HANDLE; typedef int BOOL;
				typedef struct { DWORD cb; wchar_t* lpReserved; wchar_t* lpDesktop; wchar_t* lpTitle; DWORD dwX; DWORD dwY; DWORD dwXSize; DWORD dwYSize;
					DWORD dwXCountChars; DWORD dwYCountChars; DWORD dwFillAttribute; DWORD dwFlags; unsigned short wShowWindow; unsigned short cbReserved2;
					unsigned char* lpReserved2; HANDLE hStdInput; HANDLE hStdOutput; HANDLE hStdError; } GPE_STARTUPINFOW;
				typedef struct { HANDLE hProcess; HANDLE hThread; DWORD dwProcessId; DWORD dwThreadId; } GPE_PROCESS_INFORMATION;
				BOOL CreateProcessW(const wchar_t* app, wchar_t* cmd, void* pa, void* ta, BOOL inherit, DWORD flags, void* env, const wchar_t* cwd, GPE_STARTUPINFOW* si, GPE_PROCESS_INFORMATION* pi);
				DWORD WaitForSingleObject(HANDLE h, DWORD ms);
				BOOL CloseHandle(HANDLE h);
				int MultiByteToWideChar(unsigned int cp, DWORD flags, const char* s, int n, wchar_t* out, int outn);
			]]
			)
			local okk, k32 = pcall(ffi.load, "kernel32")
			if okd or okk then
				hidden_ffi = okk and { ffi = ffi, k32 = k32 } or false
			end
		end
	end
	if not hidden_ffi then
		return false
	end
	cmdline = require("text").to_utf8(cmdline) -- CreateProcessW below reads it as UTF-8
	local ffi, k32 = hidden_ffi.ffi, hidden_ffi.k32
	local ran = pcall(function()
		local n = k32.MultiByteToWideChar(65001, 0, cmdline, -1, nil, 0)
		if n <= 0 then
			error("wide")
		end
		local wcmd = ffi.new("wchar_t[?]", n)
		k32.MultiByteToWideChar(65001, 0, cmdline, -1, wcmd, n)
		local si = ffi.new("GPE_STARTUPINFOW")
		si.cb = ffi.sizeof("GPE_STARTUPINFOW")
		local pi = ffi.new("GPE_PROCESS_INFORMATION")
		if k32.CreateProcessW(nil, wcmd, nil, nil, 0, 0x08000000, nil, nil, si, pi) == 0 then
			error("create")
		end
		k32.WaitForSingleObject(pi.hProcess, timeout_ms)
		k32.CloseHandle(pi.hProcess)
		k32.CloseHandle(pi.hThread)
	end)
	return ran
end

--- Downloads many of Steam's pictures at once with the system's curl.exe (parallel, one process): the plugin's HTTP binding handles one
--- picture at a time (~0.5 s each), 100+ achievement pictures take a minute that way. Returns a list parallel to `urls` (raw bytes or false),
--- or nil + a reason when curl is not there (the caller falls back to `fetch_bytes`).
function M.fetch_many(urls)
	if type(urls) ~= "table" or #urls == 0 or #urls > 40 then
		return nil, "bad list"
	end
	if not ok_fs then
		return nil, "no fs"
	end
	pcall(fs.create_directories, CACHE_DIR)
	scratch = scratch + 1
	local args, paths = { 'curl.exe -s -L --fail -Z --parallel-max 16 --max-time 40 --connect-timeout 10' }, {}
	for i, u in ipairs(urls) do
		if not host_allowed(u) or u:find('[%s"%%&|<>^]') then
			return nil, "url not allowed"
		end
		paths[i] = CACHE_DIR .. "/many_" .. scratch .. "_" .. i .. ".bin"
		os.remove(paths[i])
		args[#args + 1] = '-o "' .. paths[i]:gsub("/", "\\") .. '" "' .. u .. '"'
	end
	local cmd = table.concat(args, " ")
	if not run_hidden(cmd, 60000) then
		-- no ffi: through the shell (cmd.exe shows a console window for a moment)
		pcall(os.execute, cmd .. " >nul 2>&1")
	end
	local out, any = {}, false
	for i, p in ipairs(paths) do
		local f = io.open(p, "rb")
		local data = f and f:read("*a")
		if f then
			f:close()
		end
		os.remove(p)
		if data and #data > 0 and #data <= MAX_BYTES then
			out[i] = data
			any = true
		else
			out[i] = false
		end
	end
	if not any then
		return nil, "curl not available or nothing downloaded"
	end
	return out
end

--- The public profile picture (184 px) of a SteamID64, from the key-less `?xml=1` profile page: base64 data, or nil + a reason.
function M.profile_avatar(steamid64)
	local id = tostring(steamid64 or "")
	if not id:match("^%d+$") then
		return nil, "No SteamID."
	end
	if not ok_http or not http then
		return nil, "No network access."
	end
	local ok, res = pcall(http.request, "https://steamcommunity.com/profiles/" .. id .. "/?xml=1", { timeout = 10 })
	if not ok or not res or res.status ~= 200 or type(res.body) ~= "string" then
		return nil, "Could not reach your Steam profile."
	end
	local url = res.body:match("<avatarFull><!%[CDATA%[(.-)%]%]></avatarFull>")
	if not url then
		return nil, "Your profile has no public picture."
	end
	return M.fetch(url)
end

--- Downloads the official icon of a Steam game into the plugin folder and returns the file's path (Steam's own
--- "change icon" call, SetShortcutIcon, takes a path on disk), or nil + a reason.
function M.icon_file(appid)
	local urls, why = M.icon_url(appid)
	if not urls then
		return nil, why or "Steam has no icon on record for this game."
	end
	local path = CACHE_DIR .. "/" .. string.format("%d", appid) .. "_icon.jpg"
	local ext, err = download(urls.fetch, path)
	if not ext then
		-- the other CDN host serves the same file
		ext, err = download(urls.show, path)
	end
	if not ext then
		return nil, "Could not download the icon (" .. tostring(err) .. "). Try again in a moment."
	end
	return path
end

--- A picture from SteamGridDB's CDN saved as a file in the plugin folder (for SteamClient.Apps.SetShortcutIcon), or nil + a reason.
function M.sgdb_file(url)
	local ext0 = tostring(url):match("%.(%w+)$")
	if ext0 ~= "png" and ext0 ~= "jpg" and ext0 ~= "jpeg" then
		return nil, "Only png / jpg pictures can be used."
	end
	if ok_fs then
		pcall(fs.create_directories, CACHE_DIR)
	end
	-- named after the picture itself: Steam keeps this path in the shortcut, so it must never be reused for another picture
	local stem = tostring(url):match("([%w_%-]+)%." .. ext0 .. "$") or "icon"
	local path = CACHE_DIR .. "/sgdb_" .. stem:sub(1, 60) .. "." .. ext0
	local ext, err = download(url, path)
	if not ext then
		return nil, err
	end
	return path
end

--- Downloads `url` (Steam's own image servers only) to `path`; returns the picture type, or nil + a reason (vhs.lua uses it for the pictures a cover is made from).
M.download_file = download

return M
