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
local function capture(cmd, wait_ms, max)
	mkdirs(TMP)
	counter = counter + 1
	local out = TMP .. "/cap_" .. counter .. ".txt"
	pcall(os.remove, out)
	local ok = pcall(proc.run_wait, '"' .. comspec() .. '" /c "' .. cmd .. ' > "' .. win(out) .. '" 2>&1"', wait_ms or 10000, win(TMP))
	local s = ok and read_all(out, max or 20000) or nil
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
try { $p = Get-Process -Name steam -ErrorAction Stop | Sort-Object StartTime | Select-Object -First 1; $r.steam_started_ms = [int64]([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() } catch {}
try { $cl = (Get-CimInstance Win32_Process -Filter "Name='steam.exe'" | Select-Object -First 1).CommandLine; $r.steam_flags = @([regex]::Matches([string]$cl, '(?<=\s)-{1,2}[A-Za-z][A-Za-z0-9_-]*(?=\s|$)') | ForEach-Object { $_.Value }) } catch {}
try { $r.long_paths = [int](Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -ErrorAction Stop).LongPathsEnabled } catch {}
# what can stop programs we build, or keep us from writing saves: Smart App Control, AppLocker / software restriction, controlled folder access, a hosts file that blocks a store
# did Windows itself go down lately, or the graphics driver? (a frozen or blue PC is never one of our programs alone, and leaves no line in our log)
$c = @{ down = @(); gpu = 0; codes = @() }
$since = (Get-Date).AddDays(-14)
try { $c.down = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Kernel-Power'; Id = 41; StartTime = $since } -MaxEvents 10 -ErrorAction Stop | ForEach-Object { $_.TimeCreated.ToString('yyyy-MM-dd HH:mm') }) } catch {}
try { $c.codes = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WER-SystemErrorReporting'; Id = 1001; StartTime = $since } -MaxEvents 5 -ErrorAction Stop | ForEach-Object { [regex]::Match($_.Message, '0x[0-9a-fA-F]{8}').Value }) } catch {}
try { $c.gpu = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Display'; Id = 4101; StartTime = $since } -MaxEvents 10 -ErrorAction Stop).Count } catch {}
$r.crashes = $c
$b = @{ language = [string]$ExecutionContext.SessionState.LanguageMode }
try { $b.smart_app = [int](Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -ErrorAction Stop).VerifiedAndReputablePolicyState } catch { $b.smart_app = 0 }
try { $b.applocker = [int](Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\SrpV2\Exe' -ErrorAction Stop).EnforcementMode } catch { $b.applocker = 0 }
try { $lv = (Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Safer\CodeIdentifiers' -ErrorAction Stop).DefaultLevel; $b.restricted = $null -ne $lv -and [int]$lv -eq 0 } catch { $b.restricted = $false }
try { $b.folders = [int](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows Defender\Windows Defender Exploit Guard\Controlled Folder Access' -ErrorAction Stop).EnableControlledFolderAccess } catch { $b.folders = 0 }
try { $b.dotnet = [int](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' -ErrorAction Stop).Release } catch { $b.dotnet = 0 }
$b.hosts = @()
try {
	foreach ($l in [IO.File]::ReadAllLines("$env:SystemRoot\System32\drivers\etc\hosts")) {
		$w = @(($l -replace '#.*', '').Trim() -split '\s+')
		foreach ($h in @($w | Select-Object -Skip 1)) { if ($h -match '(^|\.)(gog\.com|epicgames\.com|epicgames\.dev|itch\.io|itch\.zone|steamgriddb\.com|steampowered\.com|steamstatic\.com|github\.com|githubusercontent\.com|steambrew\.app)$') { $b.hosts += $h } }
	}
} catch {}
$r.blocks = $b
$r.ps = $PSVersionTable.PSVersion.ToString()
$r.tools = @{}
foreach ($t in 'curl.exe', 'tar.exe') { try { $r.tools[$t] = (& $t --version 2>&1 | Select-Object -First 1).ToString() } catch { $r.tools[$t] = $null } }
[IO.File]::WriteAllText($Out, ($r | ConvertTo-Json -Depth 5 -Compress), (New-Object Text.UTF8Encoding $false))
]==]

local LOADED_AT = os.time() -- when this backend was loaded: with Steam's start time it gives the backend's start-up time

-- ---- plugins installed, and how ours was installed -------------------------------------------------------------------------------------------

--- The plugins Millennium has: name, version when known, kind (folder / star), and whether it is enabled (the list in Millennium's own settings;
--- nothing else of those settings is read).
local function plugin_facts()
	local base = millennium.steam_path() .. "/millennium/plugins"
	local cfg = decode(read_all(millennium.steam_path() .. "/millennium/config/config.json", 200000))
	local enabled = {}
	local en = cfg and type(cfg.plugins) == "table" and cfg.plugins.enabledPlugins
	for _, n in ipairs(type(en) == "table" and en or {}) do
		enabled[tostring(n)] = true
	end
	local out, by = {}, {}
	for _, e in ipairs(list(base)) do
		local n = tostring(e.name)
		local rec
		if e.is_directory then
			local pj = decode(read_all(base .. "/" .. n .. "/plugin.json", 20000))
			if pj then
				rec = { id = tostring(pj.name or n), folder = n, version = pj.version and tostring(pj.version) or nil, kind = "folder" }
			end
		elseif n:match("%.star$") then
			rec = { id = n:gsub("%.star$", ""), folder = n, kind = "star", bytes = tonumber(e.size) }
		end
		if rec then
			rec.enabled = enabled[rec.id] == true
			out[#out + 1] = rec
			by[rec.id] = (by[rec.id] or 0) + 1
		end
	end
	return out, by, enabled
end

local function install_facts(by)
	local base = millennium.steam_path() .. "/millennium/plugins"
	local star = base .. "/" .. paths.ID .. ".star"
	local r = { star = exists(star), folder_with_manifest = exists(base .. "/" .. paths.ID .. "/plugin.json"), copies = by[paths.ID] or 0 }
	if r.star then
		-- the packed file is Millennium's own container: its text header must be there and the file must not be cut short (a stopped download)
		local f = io.open(star, "rb")
		local head, size = "", 0
		if f then
			size = f:seek("end")
			f:seek("set", 0)
			head = f:read(120) or ""
			f:close()
		end
		r.star_ok, r.star_kb = head:find("MILLENNIUM_DECOMPRESS", 1, true) ~= nil and size > 200000, math.floor(size / 1024)
	end
	return r
end

--- Helper programs the plugin compiles (bin/*.cs) next to their .exe: a source with no program means something removed the program.
local function helper_facts()
	local bin = paths.tool("bin")
	local names, cs = {}, {}
	for _, e in ipairs(list(bin)) do
		local n = tostring(e.name)
		names[#names + 1] = n:lower()
		if n:match("%.cs$") then
			cs[#cs + 1] = n:gsub("%.cs$", "")
		end
	end
	local r = { missing = {}, present = {} }
	for _, stem in ipairs(cs) do
		local found -- the program may carry a version tag (gpe_launch_v1.exe for gpe_launch.cs)
		for _, n in ipairs(names) do
			if n:sub(1, #stem) == stem:lower() and n:match("%.exe$") then
				found = n
			end
		end
		if found then
			r.present[#r.present + 1] = found
		else
			r.missing[#r.missing + 1] = stem .. ".exe"
		end
	end
	-- shortcuts that start through our launcher
	local vdf
	for _, e in ipairs(list(millennium.steam_path() .. "/userdata")) do
		if tostring(e.name):match("^%d+$") then
			local t = read_all(millennium.steam_path() .. "/userdata/" .. e.name .. "/config/shortcuts.vdf", 8000000)
			if t and t:find("gpe_launch", 1, true) then
				vdf = true
			end
		end
	end
	r.shortcuts_use_launcher = vdf == true
	return r
end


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
	local h = { files = 0, bytes_total = 0, tools_bytes = 0, tmp_left = {}, corrupt = {}, largest = {} }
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
					h.largest[#h.largest + 1] = { name = depth == 0 and (n:gsub("%d%d%d%d%d%d%d%d%d+", "#")) or ("a ." .. (n:match("%.(%w+)$") or "?") .. " file in " .. (paths.DATA == dir and "" or dir:sub(#paths.DATA + 2):match("^[^/]+") or "?")), kb = math.floor(size / 1024) } -- cached files are named after games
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
	table.sort(h.largest, function(a, b)
		return a.kb > b.kb
	end)
	while #h.largest > 5 do
		table.remove(h.largest)
	end
	return h
end

--- The skin Steam wears (most layout reports depend on it): its folder name, version, and the choices made in its own settings.
local function theme_facts()
	local base = millennium.steam_path() .. "/millennium"
	local cfg = decode(read_all(base .. "/config/config.json", 400000))
	local th = cfg and type(cfg.themes) == "table" and cfg.themes
	if not th then
		return { readable = false }
	end
	local name = tostring(th.activeTheme or "default")
	local r = { readable = true, active = name, css = th.allowedStyles ~= false, js = th.allowedScripts ~= false, installed = 0 }
	for _, e in ipairs(list(base .. "/themes")) do
		r.installed = r.installed + (e.is_directory and 1 or 0)
	end
	local skin = decode(read_all(base .. "/themes/" .. name .. "/skin.json", 400000))
	r.version = skin and skin.version and tostring(skin.version) or nil
	r.folder_found = skin ~= nil
	local picked = type(th.conditions) == "table" and th.conditions[name]
	r.options = type(picked) == "table" and picked or nil
	return r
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
	local pl, by, enabled = plugin_facts()
	r.plugin_list, r.plugin_copies = pl, by
	r.install = install_facts(by)
	r.helper = helper_facts()
	r.backend_loaded_at = LOADED_AT
	r.enabled_count = 0
	for _ in pairs(enabled) do
		r.enabled_count = r.enabled_count + 1
	end
	r.theme = theme_facts()
	r.helpers = {}
	for _, e in ipairs(list(paths.tool("bin"))) do
		r.helpers[#r.helpers + 1] = tostring(e.name)
	end
	-- the ones compiled on this PC (store launcher, downloads, sign-in)
	for _, e in ipairs(list((os.getenv("LOCALAPPDATA") or "") .. "/Steam Nativefier")) do
		if tostring(e.name):match("^gpe_.*%.exe$") then
			r.helpers[#r.helpers + 1] = tostring(e.name)
		end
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
		-- custom pictures that are very large (animated art): counts by kind and the largest, never names
		local heavy, files, bytes, largest = { hero = 0, logo = 0, capsule = 0, wide = 0, icon = 0 }, 0, 0, 0
		for _, e in ipairs(list(grid)) do
			local n, size = tostring(e.name), tonumber(e.size) or 0
			files, bytes = files + 1, bytes + size
			largest = math.max(largest, size)
			if size > 15 * 1048576 then
				local kind = n:match("^%d+_hero%.") and "hero" or n:match("^%d+_logo%.") and "logo" or n:match("^%d+p%.") and "capsule" or n:match("^%d+_icon%.") and "icon" or "wide"
				heavy[kind] = heavy[kind] + 1
			end
		end
		r.art = { files = files, mb = math.floor(bytes / 1048576), heavy_over_15mb = heavy, largest_mb = math.floor(largest / 1048576) }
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

-- ---- logs -------------------------------------------------------------------------------------------------------------------------------------

local LOG_DIR = millennium.steam_path() .. "/millennium/logs"

--- The newest `max` lines of a text file (last `bytes` bytes read), each cut to 400 characters; `keep` filters lines.
local function tail_lines(path, bytes, max, keep)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local size = f:seek("end")
	f:seek("set", math.max(0, size - bytes))
	local text = f:read("*a") or ""
	f:close()
	local lines = {}
	for line in text:gmatch("[^\r\n]+") do
		line = line:gsub("^%S+ ", "", 1)
		if not line:match("^%-%-%-%-") and (not keep or keep(line)) then
			lines[#lines + 1] = line:sub(1, 400)
		end
	end
	while #lines > max do
		table.remove(lines, 1)
	end
	return lines, size
end

local ERROR_WORDS = { "error", "exception", "traceback", "fatal", "crash", "failed", "panic", "denied" }
local function looks_bad(line)
	local l = line:lower()
	for _, w in ipairs(ERROR_WORDS) do
		if l:find(w, 1, true) then
			return true
		end
	end
	return false
end

--- Everything the report carries from log files, as { ["log/x.log"] = text }. An empty section says "none" (never an empty file).
local function collect_logs()
	local out = {}
	local function put(name, lines, note)
		out[name] = (lines and #lines > 0) and table.concat(lines, "\n") or ("none (" .. note .. ")")
	end
	-- our own log of this session, and the warnings and errors of the sessions before it (journal.lua: the same on every PC)
	local journal = require("journal")
	local mine = {}
	for _, l in ipairs(journal.since(0, 400)) do
		mine[#mine + 1] = os.date("!%H:%M:%SZ", l.t) .. " " .. l.level .. " " .. l.text
	end
	put("log/plugin.log", mine, "the plugin wrote nothing")
	local before = {}
	for line in journal.history(60000):gmatch("[^\r\n]+") do
		before[#before + 1] = line
	end
	put("log/history.log", before, "no warning or error was ever kept")
	-- Millennium itself keeps no log file of its own on this install: its crash notes and its settings (only what matters) stand in
	local m = {}
	local crashes = {}
	for _, e in ipairs(list(millennium.steam_path() .. "/millennium/crashes")) do
		if e.is_directory and tostring(e.name):match("^millennium%-") then
			crashes[#crashes + 1] = tostring(e.name)
		end
	end
	table.sort(crashes)
	for i = math.max(1, #crashes - 2), #crashes do
		local t = read_all(millennium.steam_path() .. "/millennium/crashes/" .. crashes[i] .. "/crash.log", 1500)
		if t then
			m[#m + 1] = "== crash " .. crashes[i]:gsub("^millennium%-", "")
			for line in t:gmatch("[^\r\n]+") do
				if not line:match("^PID") and not line:match("^Faulting Thread") then
					m[#m + 1] = line
				end
			end
		end
	end
	local cfg = decode(read_all(millennium.steam_path() .. "/millennium/config/config.json", 200000))
	if cfg then
		local g = type(cfg.general) == "table" and cfg.general or {}
		m[#m + 1] = ("== settings: update channel=%s, inject css=%s, inject js=%s"):format(tostring(g.millenniumUpdateChannel), tostring(g.injectCSS), tostring(g.injectJavascript))
	end
	put("log/millennium.log", m, "Millennium has no log file; no crash notes")
	-- the error lines of the other plugins' logs
	local others = {}
	local files = {}
	for _, e in ipairs(list(LOG_DIR)) do
		local n = tostring(e.name)
		if not e.is_directory and n:match("_log%.log$") and n ~= paths.ID .. "_log.log" then
			files[#files + 1] = n
		end
	end
	table.sort(files)
	for i, n in ipairs(files) do
		if i > 40 then
			break
		end
		local lines = tail_lines(LOG_DIR .. "/" .. n, 400000, 20, looks_bad)
		if lines and #lines > 0 then
			others[#others + 1] = "== " .. n:gsub("_log%.log$", "")
			for _, l in ipairs(lines) do
				others[#others + 1] = l
			end
		end
	end
	put("log/other-plugins.log", others, #files > 0 and "no error lines in the other plugins' logs" or "Millennium keeps no log files on this PC; it only does when Steam runs in developer mode")
	for name, text in pairs(out) do
		if #text > 120000 then
			out[name] = text:sub(-120000)
		end
	end
	return out
end

--- Report folders: only the newest `keep` stay (the index records the order; anything not in it is older than all of it).
local INDEX = paths.data("diag_reports.json")
local function prune_reports(newest, keep)
	local idx = decode(read_all(INDEX)) or {}
	local order = {}
	for _, n in ipairs(idx.names or {}) do
		if n ~= newest and exists(OUT .. "/" .. n) then
			order[#order + 1] = n
		end
	end
	order[#order + 1] = newest
	while #order > keep do
		table.remove(order, 1)
	end
	local keepset = {}
	for _, n in ipairs(order) do
		keepset[n] = true
	end
	local removed = 0
	for _, e in ipairs(list(OUT)) do
		local n = tostring(e.name)
		if (n:match("^GPE%-diagnostics%-") or n:match("^Steam_Nativefier%-diagnostics%-")) and not keepset[n] then
			if e.is_directory then
				rmtree(OUT .. "/" .. n)
			else
				pcall(os.remove, OUT .. "/" .. n)
			end
			removed = removed + 1
		end
	end
	write_all(INDEX, json.encode({ names = order }))
	return removed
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
	files = files or {}
	for name, text in pairs(collect_logs()) do
		files[name] = text -- the backend's own copy of the logs wins over anything the caller sent
	end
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
	local name = "Steam_Nativefier-diagnostics-" .. tostring(version or "x"):gsub("[^%w%.%-]", "") .. "-" .. runid .. ".zip"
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
		res.removed_old = prune_reports(name, 3)
	else
		-- no tar.exe: the same files as a folder
		local folder = OUT .. "/" .. name:gsub("%.zip$", "")
		pcall(proc.run_wait, '"' .. comspec() .. '" /c xcopy "' .. win(stage) .. '" "' .. win(folder) .. '\\" /e /i /q /y', 30000, win(OUT))
		res.ok, res.path, res.folder = exists(folder), norm(folder), true
		if res.ok then
			res.removed_old = prune_reports((name:gsub("%.zip$", "")), 3)
		end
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
	disk_places = true, itch_status = true, storebrowser_status = true, store_cache = true, epic_module = true, epic_audit = true, patch_patterns = true,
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

local MONTHS = { Jan = 1, Feb = 2, Mar = 3, Apr = 4, May = 5, Jun = 6, Jul = 7, Aug = 8, Sep = 9, Oct = 10, Nov = 11, Dec = 12 }
--- How far this PC's clock is from a server's (the Date header of one HEAD request): token expiry and sign-in break when it is minutes off.
function M.clock()
	local t = capture('curl.exe -sI -m 6 https://store.steampowered.com/', 9000) or ""
	local d, mo, y, hh, mm, ss = t:match("[Dd]ate:%s*%a+,%s*(%d+)%s+(%a+)%s+(%d+)%s+(%d+):(%d+):(%d+)")
	if not d then
		return { ok = false, error = "no Date header (offline?)" }
	end
	y, mo, d = tonumber(y), MONTHS[mo], tonumber(d)
	if not mo then
		return { ok = false, error = "unreadable Date header" }
	end
	-- days since 1970-01-01 (civil-from-days, no os.time: that would apply the local time zone)
	local yy = mo <= 2 and y - 1 or y
	local era = math.floor(yy / 400)
	local yoe = yy - era * 400
	local doy = math.floor((153 * (mo + (mo > 2 and -3 or 9)) + 2) / 5) + d - 1
	local doe = yoe * 365 + math.floor(yoe / 4) - math.floor(yoe / 100) + doy
	local days = era * 146097 + doe - 719468
	local server = days * 86400 + tonumber(hh) * 3600 + tonumber(mm) * 60 + tonumber(ss)
	return { ok = true, offset_s = os.time() - server }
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
	local ctx = { user = "Jane Doe", machine = "DESKTOP-ABC123", names = { "janed_steam" }, ids = { "123456789" }, games = { "Secret Game", "Limbo", "Steam" } }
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
		{ "game_one_word", "[download] Limbo: failed", "Limbo" },
		{ "game_in_file", "store_pages/title-secret-game.json", "secret-game" },
		{ "ip", "peer 192.168.1.77 answered", "192.168.1.77" },
		{ "mac", "adapter 00-1A-2B-3C-4D-5E up", "00-1A-2B-3C-4D-5E" },
		{ "short_user", "C:\\Users\\Al\\AppData\\x", "Users\\Al\\" },
		{ "short_user_json", '{"p":"C:\\\\Users\\\\Bo\\\\AppData"}', "Bo" },
		{ "accent_user", "C:\\Users\\Jos\195\169 \195\145and\195\186\\Desktop", "\195\145and\195\186" },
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
		local d = TMP .. "/selftest/Juegos \195\177 \195\169"
		mkdirs(d)
		local okw = write_all(d .. "/t\195\173tulo \195\188.json", '{"n":"\195\177\195\169"}')
		local seen = false
		for _, e in ipairs(list(d)) do
			seen = seen or tostring(e.name) == "t\195\173tulo \195\188.json"
		end
		local back = read_all(d .. "/t\195\173tulo \195\188.json") == '{"n":"\195\177\195\169"}'
		rmtree(TMP .. "/selftest")
		if not (okw and seen and back) then
			failed[#failed + 1] = "accents:" .. tostring(okw) .. tostring(seen) .. tostring(back)
		elseif exists(TMP .. "/selftest") then
			failed[#failed + 1] = "accents:remove"
		end
	end
	-- things that must survive
	for _, keep in ipairs({ "#AppDetails_Links_Store", "10.0.19045", "sel.bags", "HXrEg6CEJKI-", "1.2.3", "limbo", "Steam Nativefier" }) do
		if redact.redact(keep, ctx) ~= keep then
			failed[#failed + 1] = "kept:" .. keep
		end
	end
	return { ok = #failed == 0, cases = #cases, failed = failed }
end

return M
