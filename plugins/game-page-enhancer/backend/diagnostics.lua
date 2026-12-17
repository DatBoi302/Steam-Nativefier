--[[
	Backend half of "Run diagnostics" (see Docs/Diagnostics.md). Facts about this PC, the run's scratch folder, the window closer, and the report
	writer (redact -> stage -> scan -> zip). Read only except for its own folder <data>/diag_tmp/<run id>/ and <data>/diagnostics/. Every disk,
	process and parse step is pcall'd: this runs on PCs nobody has seen, and an error that escapes an RPC can take the backend down.
	Only counts of what was redacted ever leave this file, never the values.
]]

local json       = require("json")
local logger     = require("logger")
local millennium = require("millennium")
local paths      = require("paths")
local proc       = require("proc")
local redact     = require("redact")
local ok_fs, fs  = pcall(require, "fs")

local M = {}

local TMP    = paths.data("diag_tmp")
local ACTIVE = TMP .. "/ACTIVE.json"
local OUT    = paths.data("diagnostics")
local LAST   = paths.data("diag_last.json")
local SCHEMA = 1

local function norm(p)
	return (tostring(p or ""):gsub("\\", "/"):gsub("/+", "/"))
end
local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
end
local function exists(p)
	local ok, r = pcall(fs.exists, p)
	return ok and r and true or false
end
local function mkdirs(p)
	pcall(fs.create_directories, p)
	return exists(p)
end
local function read_all(p, max)
	local f = io.open(p, "rb")
	if not f then
		return nil
	end
	local s = f:read(max or "*a")
	f:close()
	return s
end
local function write_all(p, s)
	local f = io.open(p, "wb")
	if not f then
		return false
	end
	f:write(s)
	f:close()
	return true
end
local function decode(s)
	local ok, v = pcall(json.decode, ((s or ""):gsub("^\239\187\191", ""))) -- a UTF-8 byte order mark (PowerShell writes one)
	return ok and type(v) == "table" and v or nil
end
local function list(dir)
	local ok, e = pcall(fs.list, dir)
	return ok and type(e) == "table" and e or {}
end
local function comspec()
	return os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
end
local function safe_run_id(id)
	return type(id) == "string" and id:match("^%x%x%x%x%x%x%x%x$") ~= nil
end

local counter = 0
--- Runs a program hidden and returns what it printed (stdout + stderr), or nil. Output goes through a file inside our own folder.
local function capture(cmd, wait_ms)
	mkdirs(TMP)
	counter = counter + 1
	local out = TMP .. "/cap_" .. counter .. ".txt"
	pcall(os.remove, out)
	local ok = pcall(proc.run_wait, '"' .. comspec() .. '" /c "' .. cmd .. ' > "' .. win(out) .. '" 2>&1"', wait_ms or 10000, win(TMP))
	local s = ok and read_all(out, 20000) or nil
	pcall(os.remove, out)
	return s
end

-- ---- who this PC belongs to (only used to scrub the report) --------------------------------------------------------------------------

local function scrub_ctx(games)
	local ctx = { user = os.getenv("USERNAME"), machine = os.getenv("COMPUTERNAME"), names = {}, ids = {}, games = games or {} }
	local steam = millennium.steam_path()
	for _, e in ipairs(list(steam .. "/userdata")) do
		if tostring(e.name):match("^%d+$") then
			ctx.ids[#ctx.ids + 1] = tostring(e.name)
		end
	end
	local vdf = read_all(steam .. "/config/loginusers.vdf", 100000) or ""
	for id in vdf:gmatch('"(%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d%d)"') do
		ctx.ids[#ctx.ids + 1] = id
	end
	for _, k in ipairs({ "AccountName", "PersonaName" }) do
		for v in vdf:gmatch('"' .. k .. '"%s+"([^"]*)"') do
			if #v >= 3 then
				ctx.names[#ctx.names + 1] = v
			end
		end
	end
	return ctx
end

-- ---- the run's scratch folder and its marker -------------------------------------------------------------------------------------------

--- Marker of a run in progress (or one that never finished): { runid, startedAt, appids = {}, id3 }.
function M.stale()
	return decode(read_all(ACTIVE))
end

--- Opens a run: the scratch folder, the marker, and the two-byte program the throwaway shortcut points to. Never starts over a marker that is still there.
function M.begin(runid, id3)
	if not safe_run_id(runid) then
		return { ok = false, error = "bad run id" }
	end
	local old = M.stale()
	if old then
		return { ok = false, busy = true, stale = old }
	end
	local dir = TMP .. "/" .. runid
	if not mkdirs(dir) then
		return { ok = false, error = "the plugin folder is not writable" }
	end
	local exe = dir .. "/diag.exe" -- two bytes, never run: Steam only wants an .exe to make a shortcut to
	write_all(exe, "MZ")
	write_all(ACTIVE, json.encode({ runid = runid, startedAt = os.time(), appids = {}, id3 = tostring(id3 or "") }))
	return { ok = true, dir = dir, exe = exe, runid = runid }
end

--- Adds throwaway appids to the marker (called right after the shortcut is made, so a crash cannot lose them).
function M.mark(appids)
	local a = M.stale()
	if not a then
		return false
	end
	a.appids = appids
	return write_all(ACTIVE, json.encode(a))
end

local function rmtree(dir)
	if not exists(dir) then
		return true
	end
	pcall(proc.run_wait, '"' .. comspec() .. '" /c rmdir /s /q "' .. win(dir) .. '"', 30000)
	return not exists(dir)
end

--- Removes everything a run (or a dead one) left: grid files of its throwaway appids, its scratch folders, the marker. Idempotent.
function M.cleanup(keep_staging)
	local left = {}
	local a = M.stale()
	if a and type(a.appids) == "table" and tostring(a.id3 or ""):match("^%d+$") then
		local grid = millennium.steam_path() .. "/userdata/" .. a.id3 .. "/config/grid"
		for _, id in ipairs(a.appids) do
			local sid = tostring(math.floor(tonumber(id) or 0))
			if #sid >= 9 then
				for _, e in ipairs(list(grid)) do
					local n = tostring(e.name)
					if n:sub(1, #sid) == sid and not n:sub(#sid + 1, #sid + 1):match("%d") then
						if not os.remove(grid .. "/" .. n) then
							left[#left + 1] = "a picture file of the test shortcut"
						end
					end
				end
			end
		end
	end
	-- the store-page cache a visit to the test shortcut's page leaves (named after its title, which always starts "__gpe_diag__")
	if not keep_staging then
		for _, e in ipairs(list(paths.data("store_pages"))) do
			local n = tostring(e.name)
			if n:match("^title%-gpediag%x+%.json$") and not os.remove(paths.data("store_pages/" .. n)) then
				left[#left + 1] = "a cached page of the test shortcut"
			end
		end
	end
	-- the icon the artwork check fetched of a public test game (the plugin's own cache: fetched again when needed)
	if not keep_staging then
		pcall(os.remove, paths.data("art_cache/220_icon.jpg"))
	end
	for _, e in ipairs(list(TMP)) do
		local n = tostring(e.name)
		if e.is_directory and safe_run_id(n) and not (keep_staging and a and a.runid == n) then
			if not rmtree(TMP .. "/" .. n) then
				left[#left + 1] = "folder diag_tmp/" .. n
			end
		elseif not e.is_directory and n:match("^cap_%d+%.txt$") then
			pcall(os.remove, TMP .. "/" .. n)
		end
	end
	if #left == 0 and not keep_staging then
		pcall(os.remove, ACTIVE)
	end
	return { ok = #left == 0, left = left }
end

-- ---- the plugin's own log (Millennium writes the frontend's console output there too) -----------------------------------------------------

local LOG = millennium.steam_path() .. "/millennium/logs/" .. paths.ID .. "_log.log"

--- The log's size now: a later `log_from` with it returns only what was written since.
function M.log_mark()
	local f = io.open(LOG, "rb")
	if not f then
		return { ok = false, offset = 0 }
	end
	local n = f:seek("end")
	f:close()
	return { ok = true, offset = n }
end

--- The log lines written after `offset` (a negative offset = that many bytes from the end), noise left out, at most `max` of the newest.
function M.log_from(offset, max)
	local f = io.open(LOG, "rb")
	if not f then
		return { ok = false, lines = {} }
	end
	local size = f:seek("end")
	offset = tonumber(offset) or 0
	local from = offset < 0 and math.max(0, size + offset) or (offset > size and 0 or offset)
	f:seek("set", from)
	local text = f:read(math.min(size - from, 1500000)) or ""
	f:close()
	local lines = {}
	for line in text:gmatch("[^\r\n]+") do
		line = line:gsub("^%S+ ", "", 1)
		if not line:match("^store: ") and not line:match("^Frontend ready") then
			lines[#lines + 1] = line:sub(1, 400)
		end
	end
	max = tonumber(max) or 400
	while #lines > max do
		table.remove(lines, 1)
	end
	return { ok = true, lines = lines, offset = size }
end

-- ---- the window closer -------------------------------------------------------------------------------------------------------------------

--- Waits up to `wait_ms` for a top-level window whose title is EXACTLY `title` (our own "gpe diag <run id>") and closes it (WM_CLOSE).
--- No other window is ever looked at: the title must match in full.
function M.close_window(title, wait_ms)
	if type(title) ~= "string" or not title:match("^gpe diag %x%x%x%x%x%x%x%x[%w ]*$") then
		return { ok = false, error = "not one of our window titles" }
	end
	local script, out = TMP .. "/close.ps1", TMP .. "/close.json"
	mkdirs(TMP)
	write_all(script, [==[
param([string]$Title, [string]$Out, [int]$WaitMs)
Add-Type @'
using System; using System.Runtime.InteropServices;
public class GpeWin {
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowW(string cls, string title);
 [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
}
'@
$seen = $false; $closed = $false
$end = [DateTime]::UtcNow.AddMilliseconds($WaitMs)
while ([DateTime]::UtcNow -lt $end) {
  $h = [GpeWin]::FindWindowW([NullString]::Value, $Title)
  if ($h -ne [IntPtr]::Zero) {
    $seen = $true
    Start-Sleep -Milliseconds 250
    [void][GpeWin]::PostMessageW($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
    for ($i = 0; $i -lt 20; $i++) { Start-Sleep -Milliseconds 100; if (-not [GpeWin]::IsWindow($h)) { $closed = $true; break } }
    break
  }
  Start-Sleep -Milliseconds 100
}
Set-Content -Path $Out -Value ('{"seen":' + $seen.ToString().ToLower() + ',"closed":' + $closed.ToString().ToLower() + '}') -Encoding ASCII
]==])
	pcall(os.remove, out)
	local ms = math.max(1000, math.min(tonumber(wait_ms) or 6000, 15000))
	local ok = pcall(proc.run_wait, 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' .. win(script) .. '" -Title "' .. title .. '" -Out "' .. win(out) .. '" -WaitMs ' .. ms, ms + 8000, win(TMP))
	local r = ok and decode(read_all(out)) or nil
	pcall(os.remove, out)
	pcall(os.remove, script)
	if not r then
		return { ok = false, error = "the window helper did not answer (PowerShell blocked?)" }
	end
	return { ok = true, seen = r.seen == true, closed = r.closed == true }
end

-- ---- facts about this PC -------------------------------------------------------------------------------------------------------------------

local PS_ENV = [==[
param([string]$Out)
$r = @{}
try { $o = Get-CimInstance Win32_OperatingSystem; $r.win = @{ caption = $o.Caption; build = $o.BuildNumber; version = $o.Version; arch = $o.OSArchitecture; ram_mb = [int]($o.TotalVisibleMemorySize / 1024) } } catch { $r.win_error = 'unavailable' }
try { $r.locale = @{ culture = (Get-Culture).Name; ui = (Get-UICulture).Name; ansi_cp = [Globalization.CultureInfo]::CurrentCulture.TextInfo.ANSICodePage } } catch {}
try { $r.av = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntivirusProduct -ErrorAction Stop | ForEach-Object { $_.displayName }) } catch { $r.av_error = 'unavailable' }
try { $r.defender_realtime = (Get-MpComputerStatus -ErrorAction Stop).RealTimeProtectionEnabled } catch {}
try { $r.admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } catch {}
# proxy facts from the registry, never from translated tool output
try { $r.proxy = @{ user = [int](Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction Stop).ProxyEnable; env = [bool]($env:HTTPS_PROXY -or $env:HTTP_PROXY -or $env:ALL_PROXY) } } catch { $r.proxy = @{ user = 0; env = $false } }
try { $w = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Internet Settings\Connections' -ErrorAction Stop).WinHttpSettings; $r.proxy.winhttp = [int]$w[8] -band 2 } catch { $r.proxy.winhttp = 0 }
try { $r.drives = @(Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2, 3, 4 } | ForEach-Object { @{ letter = $_.DeviceID; type = $_.DriveType; free_mb = [int]($_.FreeSpace / 1MB); size_mb = [int]($_.Size / 1MB) } }) } catch {}
$r.ps = $PSVersionTable.PSVersion.ToString()
$r.tools = @{}
foreach ($t in 'curl.exe', 'tar.exe') { try { $r.tools[$t] = (& $t --version 2>&1 | Select-Object -First 1).ToString() } catch { $r.tools[$t] = $null } }
[IO.File]::WriteAllText($Out, ($r | ConvertTo-Json -Depth 5 -Compress), (New-Object Text.UTF8Encoding $false))
]==]

local function dir_facts(dir)
	local d = norm(dir)
	return {
		spaces = d:find(" ", 1, true) ~= nil,
		non_ascii = d:find("[\128-\255]") ~= nil,
		onedrive = d:lower():find("onedrive", 1, true) ~= nil,
		network = d:sub(1, 2) == "//",
		drive = d:sub(1, 1):upper(),
	}
end

local function writable(dir)
	mkdirs(dir)
	local p = dir .. "/gpe_probe_" .. os.time() .. ".tmp"
	local ok = write_all(p, "x")
	pcall(os.remove, p)
	return ok
end

--- A flat summary of the plugin's own data folder: files, sizes, leftovers of a crash, files that no longer parse.
-- Folders holding the user's own small data files; every other top-level folder is downloaded or bundled content (modules, helpers).
local DATA_DIRS = { store_pages = true }
local function data_health()
	local h = { files = 0, bytes_total = 0, tools_bytes = 0, tmp_left = {}, corrupt = {}, biggest = {} }
	local function walk(dir, depth, tool)
		for _, e in ipairs(list(dir)) do
			local n = tostring(e.name)
			if e.is_directory then
				if depth < 3 and n ~= "diag_tmp" and n ~= "diagnostics" then
					walk(dir .. "/" .. n, depth + 1, tool or (depth == 0 and not DATA_DIRS[n] and true))
				end
			else
				local size = tonumber(e.size) or 0
				if tool then
					h.tools_bytes = h.tools_bytes + size
				else
					h.files, h.bytes_total = h.files + 1, h.bytes_total + size
					h.biggest[#h.biggest + 1] = { name = (n:gsub("%d%d%d%d%d%d%d%d%d+", "#")), kb = math.floor(size / 1024) }
					if n:match("%.tmp$") or n:match("%.new$") then
						h.tmp_left[#h.tmp_left + 1] = n
					elseif depth == 0 and n:match("%.json$") and size > 0 and size < 4000000 and not decode(read_all(dir .. "/" .. n)) then
						h.corrupt[#h.corrupt + 1] = n
					end
				end
			end
		end
	end
	walk(paths.DATA, 0, false)
	table.sort(h.biggest, function(a, b)
		return a.kb > b.kb
	end)
	while #h.biggest > 5 do
		table.remove(h.biggest)
	end
	return h
end

--- Everything the environment checks need, in one call (one hidden PowerShell: ~1.5 s).
function M.env()
	local steam = millennium.steam_path()
	local r = { millennium = millennium.version(), steam_path = norm(steam), data_path = norm(paths.DATA) }
	r.steam_dir, r.data_dir = dir_facts(steam), dir_facts(paths.DATA)
	r.data_writable = writable(paths.DATA)
	r.beta = (read_all(steam .. "/package/beta", 60) or ""):gsub("%s+$", "")
	local manifest = read_all(steam .. "/package/steam_client_win64.manifest", 4000) or read_all(steam .. "/package/steam_client_win32.manifest", 4000) or ""
	r.steam_version = manifest:match('"version"%s+"(%d+)"')
	r.plugins = {}
	for _, e in ipairs(list(steam .. "/millennium/plugins")) do
		r.plugins[#r.plugins + 1] = tostring(e.name):gsub("%.star$", "")
	end
	r.themes = {}
	for _, e in ipairs(list(steam .. "/steamui/skins")) do
		r.themes[#r.themes + 1] = tostring(e.name)
	end
	r.helpers = {}
	for _, e in ipairs(list(paths.tool("bin"))) do
		r.helpers[#r.helpers + 1] = tostring(e.name)
	end
	local windir = os.getenv("WINDIR") or "C:/Windows"
	r.csc = exists(norm(windir) .. "/Microsoft.NET/Framework64/v4.0.30319/csc.exe") or exists(norm(windir) .. "/Microsoft.NET/Framework/v4.0.30319/csc.exe")
	r.health = data_health()
	local a = M.stale()
	local id3 = a and tostring(a.id3 or "") or ""
	if id3:match("^%d+$") then
		local grid = steam .. "/userdata/" .. id3 .. "/config/grid"
		r.grid = { exists = exists(grid) }
		r.grid.writable = r.grid.exists and writable(grid) or false
	end
	local script, out = TMP .. "/env.ps1", TMP .. "/env.json"
	mkdirs(TMP)
	write_all(script, PS_ENV)
	pcall(os.remove, out)
	pcall(proc.run_wait, 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' .. win(script) .. '" -Out "' .. win(out) .. '"', 30000, win(TMP))
	local ps = decode(read_all(out))
	pcall(os.remove, out)
	pcall(os.remove, script)
	if ps then
		r.os, r.ps = ps, true
	else
		r.ps = false
	end
	return r
end

-- ---- the report ----------------------------------------------------------------------------------------------------------------------------

local function counts_text(c)
	local keys = {}
	for k in pairs(c) do
		keys[#keys + 1] = k
	end
	table.sort(keys)
	local out = {}
	for _, k in ipairs(keys) do
		out[#out + 1] = k .. "=" .. c[k]
	end
	return table.concat(out, ", ")
end

--- Writes the report: every string goes through `redact`, the staged files are scanned (a file that still holds something personal is left out
--- and named in the summary), then zipped with tar.exe. `files` = { ["name"] = text }. Returns { ok, path, bytes, files, dropped, redacted }.
function M.write(files, version, games)
	local a = M.stale()
	local runid = a and a.runid or string.format("%08x", math.random(0, 0x7fffffff))
	local ctx = scrub_ctx(games)
	local stage = TMP .. "/" .. runid .. "/stage"
	mkdirs(stage)
	local total, dropped, written, manifest = {}, {}, {}, {}
	for name, text in pairs(files) do
		if name:match("^[%w%._/%-]+$") and not name:find("..", 1, true) then
			local r, c = redact.redact(tostring(text), ctx)
			for k, v in pairs(c) do
				total[k] = (total[k] or 0) + v
			end
			if next(redact.scan(r, ctx)) then
				dropped[#dropped + 1] = name
			else
				local sub = name:match("^(.+)/[^/]+$")
				if sub then
					mkdirs(stage .. "/" .. sub)
				end
				if write_all(stage .. "/" .. name, r) then
					written[#written + 1] = name
					manifest[#manifest + 1] = { file = name, bytes = #r }
				end
			end
		end
	end
	table.sort(manifest, function(x, y)
		return x.file < y.file
	end)
	table.sort(dropped)
	local note = "# Files left out\n\nThese files still looked personal after redaction and were not put in the zip: " .. table.concat(dropped, ", ") .. "\n"
	write_all(stage .. "/manifest.json", json.encode({ schema_version = SCHEMA, files = manifest, redacted = total, dropped = dropped, scan = "after redaction, before zipping" }))
	if #dropped > 0 then
		write_all(stage .. "/files-left-out.md", note)
	end
	mkdirs(OUT)
	local name = "GPE-diagnostics-" .. tostring(version or "x"):gsub("[^%w%.%-]", "") .. "-" .. runid .. ".zip"
	local zip = OUT .. "/" .. name
	pcall(os.remove, zip)
	local tar = (os.getenv("SystemRoot") or "C:\\Windows") .. "\\System32\\tar.exe"
	local top = {}
	for _, e in ipairs(list(stage)) do
		top[#top + 1] = '"' .. tostring(e.name) .. '"'
	end
	pcall(proc.run_wait, '"' .. tar .. '" -a -c -f "' .. win(zip) .. '" -C "' .. win(stage) .. '" ' .. table.concat(top, " "), 60000, win(OUT))
	local size = exists(zip) and #(read_all(zip) or "") or 0
	local res = { ok = size > 0, redacted = total, dropped = dropped, files = #written + 1 }
	if size > 0 then
		res.path, res.name, res.bytes = norm(zip), name, size
		write_all(LAST, json.encode({ path = res.path, name = name, bytes = size, at = os.time() }))
	else
		-- no tar.exe: the same files as a folder
		local folder = OUT .. "/" .. name:gsub("%.zip$", "")
		pcall(proc.run_wait, '"' .. comspec() .. '" /c xcopy "' .. win(stage) .. '" "' .. win(folder) .. '\\" /e /i /q /y', 30000, win(OUT))
		res.ok, res.path, res.folder = exists(folder), norm(folder), true
		res.error = "tar.exe is missing: the files were saved as a folder"
	end
	logger:info("diagnostics: report written (" .. counts_text(total) .. ")")
	return res
end

-- ---- fresh user, reachability, folders ---------------------------------------------------------------------------------------------------------

-- Read-only RPCs that may run while "fresh user" mode is on (store.lua, paths.lua and accounts.lua check the flag: reads see nothing, writes go nowhere).
local FRESH_OK = {
	modules_list = true, vhs_status = true, steamless_status = true, firstrun_pending = true, accounts_status = true, import_roots = true,
	import_records = true, list_presets = true, get_override_map = true, get_excluded = true, get_achievement_config = true, dateadded_get = true,
	disk_places = true, itch_status = true, store_cache = true,
}

--- Calls one of the read-only RPCs as if the plugin had just been installed. The flag is set and cleared inside this one call.
function M.fresh_call(name, args)
	local fn = FRESH_OK[name] and rawget(_G, name)
	if type(fn) ~= "function" then
		return { ok = false, error = "not allowed: " .. tostring(name) }
	end
	rawset(_G, "__gpe_fresh", true)
	local ok, r = pcall(fn, unpack(type(args) == "table" and args or {}))
	rawset(_G, "__gpe_fresh", nil)
	if not ok then
		return { ok = false, error = tostring(r) }
	end
	local d = type(r) == "string" and decode(r) or r
	local keys = {}
	if type(d) == "table" then
		for k in pairs(d) do
			if #keys < 30 then
				keys[#keys + 1] = tostring(k)
			end
		end
		table.sort(keys)
	end
	local text = type(r) == "string" and r or json.encode(r)
	return { ok = true, bytes = #text, keys = keys, result = #text < 6000 and d or nil }
end

local PS_NET = [==[
param([string]$UrlFile, [string]$Out)
$urls = @(Get-Content -LiteralPath $UrlFile)
$a = @('--parallel', '--parallel-max', '24')
$first = $true
foreach ($u in $urls) {
  if (-not $first) { $a += '--next' }
  $first = $false
  $a += @('-s', '-m', '6', '--connect-timeout', '5', '-L', '--max-redirs', '3', '-o', 'NUL', '-A', 'Mozilla/5.0', '-w', 'RES|%{url}|%{http_code}|%{time_total}|%{exitcode}\n', $u)
}
$o = & curl.exe @a 2>$null
[IO.File]::WriteAllText($Out, (($o | Out-String)), (New-Object Text.UTF8Encoding $false))
]==]

--- Which addresses answer, all at once (curl --parallel, 6 s each, no headers beyond the user agent, no sign-in). Any HTTP answer counts as reached.
function M.net(urls)
	mkdirs(TMP)
	local list, rid = {}, tostring(os.time()) .. tostring(math.random(1000, 9999))
	for _, u in ipairs(type(urls) == "table" and urls or {}) do
		if type(u) == "string" and u:match("^https://[%w%.%-]+/?[^%s]*$") and #list < 40 then
			list[#list + 1] = u
		end
	end
	local uf, sf, out = TMP .. "/net_" .. rid .. ".txt", TMP .. "/net_" .. rid .. ".ps1", TMP .. "/net_" .. rid .. ".out"
	write_all(uf, table.concat(list, "\n"))
	write_all(sf, PS_NET)
	local ok = pcall(proc.run_wait, 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' .. win(sf) .. '" -UrlFile "' .. win(uf) .. '" -Out "' .. win(out) .. '"', 20000, win(TMP))
	local body = ok and read_all(out) or nil
	for _, f in ipairs({ uf, sf, out }) do
		pcall(os.remove, f)
	end
	if not body then
		return { ok = false, error = "curl did not answer (missing or blocked)" }
	end
	local res = {}
	for line in body:gmatch("[^\r\n]+") do
		local url, code, secs, exit = line:match("^RES|(.-)|(%d+)|([%d%.]+)|(%-?%d+)")
		if url then
			res[#res + 1] = { url = url, code = tonumber(code), ms = math.floor((tonumber(secs) or 0) * 1000), exit = tonumber(exit) }
		end
	end
	return { ok = true, results = res }
end

--- Which of these folders exist and take a file. Writes (and removes) one tiny file, only in a folder that already exists. Paths are not returned.
function M.writable_dirs(dirs)
	local res = {}
	for i, d in ipairs(type(dirs) == "table" and dirs or {}) do
		if i > 20 then
			break
		end
		local dir = type(d) == "string" and norm(d) or ""
		if dir == "" then
			res[i] = { exists = false }
		else
			local ex = exists(dir)
			res[i] = { exists = ex, writable = ex and writable(dir) or false, accents = dir:find("[\128-\255]") ~= nil, spaces = dir:find(" ", 1, true) ~= nil }
		end
	end
	return { ok = true, dirs = res }
end

function M.last()
	local l = decode(read_all(LAST))
	if l and l.path and exists(l.path) then
		return l
	end
	return nil
end

--- The redaction filter against hostile strings. Returns { ok, failed = { names } }; the strings are fake, nothing real is touched.
function M.selftest()
	local ctx = { user = "Jane Doe", machine = "DESKTOP-ABC123", names = { "janed_steam" }, ids = { "123456789" }, games = { "Secret Game" } }
	local cases = {
		{ "user_path", "C:\\Users\\Jane Doe\\AppData\\Local\\x", "Jane Doe" },
		{ "user_slash", "c:/users/jane doe/Documents", "jane doe" },
		{ "user_encoded", "file:///C:/Users/Jane%20Doe/a.txt", "Jane%20Doe" },
		{ "user_plus", "C:/Users/Jane+Doe/a", "Jane+Doe" },
		{ "user_caps", "JANE DOE logged in", "JANE DOE" },
		{ "email", "contact jane.doe+steam@mail.example.com now", "jane.doe" },
		{ "steamid64", "id 76561198012345678 here", "76561198012345678" },
		{ "accountid", "userdata/123456789/config/grid", "123456789" },
		{ "userdata_other", "D:\\Steam\\userdata\\987654321\\config", "987654321" },
		{ "token_hex", "x=3fa9c2d17b8e4455a1c0d9e2f3b4a5c6d7e8f901", "3fa9c2d17b8e4455a1c0d9e2f3b4a5c6d7e8f901" },
		{ "token_b64", "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9abc", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9abc" },
		{ "api_key", "https://x.example/api?api_key=abcd1234&b=2", "abcd1234" },
		{ "authorization", "Authorization: Basic dXNlcjpwYXNz", "dXNlcjpwYXNz" },
		{ "cookie", "cookie: sessionid=abc123def", "abc123def" },
		{ "json_token", '{"access_token":"zz99yy88","x":1}', "zz99yy88" },
		{ "machine", "host desktop-abc123 ok", "desktop-abc123" },
		{ "account", "signed in as JaneD_Steam", "JaneD_Steam" },
		{ "game", "opened Secret Game page", "Secret Game" },
		{ "ip", "peer 192.168.1.77 answered", "192.168.1.77" },
		{ "mac", "adapter 00-1A-2B-3C-4D-5E up", "00-1A-2B-3C-4D-5E" },
		{ "short_user", "C:\\Users\\Al\\AppData\\x", "Users\\Al\\" },
		{ "short_user_json", '{"p":"C:\\\\Users\\\\Bo\\\\AppData"}', "Bo" },
		{ "accent_user", "C:\\Users\\José Ñandú\\Desktop", "Ñandú" },
		{ "mixed", "C:\\Users\\Jane Doe\\x mail jane@x.io id 76561198000000001 token=abcdef", "jane@x.io" },
	}
	local failed = {}
	for _, c in ipairs(cases) do
		local r = redact.redact(c[2], ctx)
		if r:lower():find(c[3]:lower(), 1, true) or next(redact.scan(r, ctx)) then
			failed[#failed + 1] = c[1]
		end
	end
	-- a user name that is a common word: paths are covered, keys and ordinary text stay
	for _, word in ipairs({ "user", "steam", "data", "admin", "Al" }) do
		local c2 = { user = word }
		local r = redact.redact("C:\\Users\\" .. word .. "\\x", c2)
		if r:lower():find("users\\" .. word:lower(), 1, true) or next(redact.scan(r, c2)) then
			failed[#failed + 1] = "common_user:" .. word
		end
		local doc = { data = { user = "ok", steam = "ok" }, path = "C:\\Users\\" .. word .. "\\x" }
		local out = json.decode(json.encode((redact.redact_deep(doc, c2))))
		if not (out and out.data and out.data.user == "ok" and out.data.steam == "ok" and out.path and not out.path:lower():find("users\\" .. word:lower(), 1, true)) then
			failed[#failed + 1] = "keys:" .. word
		end
	end
	-- a folder and file with accents and spaces must be written, listed, read and removed (non-English Windows)
	do
		local d = TMP .. "/selftest/Juegos ñ é"
		mkdirs(d)
		local okw = write_all(d .. "/título ü.json", '{"n":"ñé"}')
		local seen = false
		for _, e in ipairs(list(d)) do
			seen = seen or tostring(e.name) == "título ü.json"
		end
		local back = read_all(d .. "/título ü.json") == '{"n":"ñé"}'
		rmtree(TMP .. "/selftest")
		if not (okw and seen and back) then
			failed[#failed + 1] = "accents:" .. tostring(okw) .. tostring(seen) .. tostring(back)
		elseif exists(TMP .. "/selftest") then
			failed[#failed + 1] = "accents:remove"
		end
	end
	-- things that must survive
	for _, keep in ipairs({ "#AppDetails_Links_Store", "10.0.19045", "sel.bags", "HXrEg6CEJKI-", "1.2.3" }) do
		if redact.redact(keep, ctx) ~= keep then
			failed[#failed + 1] = "kept:" .. keep
		end
	end
	return { ok = #failed == 0, cases = #cases, failed = failed }
end

return M
