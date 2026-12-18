--[[
	Starting a program that must outlive Steam (a restart helper): CreateProcessW through Millennium's `ffi`, no console window, not waited for,
	and (when Steam's job object allows it) broken away from Steam's process tree so it is not closed with Steam.
]]

local millennium = require("millennium")
local logger     = require("logger")

local ok_fs, fs = pcall(require, "fs")

local M = {}

local PLUGIN_DIR = require("paths").DATA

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
	-- the same names as artwork.lua uses: a second definition is refused, which is fine (the types exist already)
	pcall(
		ffi.cdef,
		[[
		typedef unsigned long DWORD; typedef void* HANDLE; typedef int BOOL;
		typedef struct { DWORD cb; wchar_t* lpReserved; wchar_t* lpDesktop; wchar_t* lpTitle; DWORD dwX; DWORD dwY; DWORD dwXSize; DWORD dwYSize;
			DWORD dwXCountChars; DWORD dwYCountChars; DWORD dwFillAttribute; DWORD dwFlags; unsigned short wShowWindow; unsigned short cbReserved2;
			unsigned char* lpReserved2; HANDLE hStdInput; HANDLE hStdOutput; HANDLE hStdError; } GPE_STARTUPINFOW;
		typedef struct { HANDLE hProcess; HANDLE hThread; DWORD dwProcessId; DWORD dwThreadId; } GPE_PROCESS_INFORMATION;
		BOOL CreateProcessW(const wchar_t* app, wchar_t* cmd, void* pa, void* ta, BOOL inherit, DWORD flags, void* env, const wchar_t* cwd, GPE_STARTUPINFOW* si, GPE_PROCESS_INFORMATION* pi);
		DWORD WaitForSingleObject(HANDLE h, DWORD ms);
		BOOL GetExitCodeProcess(HANDLE h, DWORD* code);
		BOOL CloseHandle(HANDLE h);
		int MultiByteToWideChar(unsigned int cp, DWORD flags, const char* s, int n, wchar_t* out, int outn);
		HANDLE OpenProcess(DWORD access, BOOL inherit, DWORD pid);
		void Sleep(DWORD ms);
		DWORD GetCurrentProcessId(void);
	]]
	)
	local okk, k32 = pcall(ffi.load, "kernel32")
	if okk then
		state = { ffi = ffi, k32 = k32 }
	end
	return state
end

local function create(cmdline, flags, wait_ms, cwd)
	cmdline = require("text").to_utf8(cmdline) -- CreateProcessW below reads it as UTF-8
	cwd = cwd and require("text").to_utf8(cwd)
	local exit_code
	local s = load_ffi()
	if not s then
		return false
	end
	local ffi, k32 = s.ffi, s.k32
	local ok = pcall(function()
		local n = k32.MultiByteToWideChar(65001, 0, cmdline, -1, nil, 0)
		if n <= 0 then
			error("wide")
		end
		local wcmd = ffi.new("wchar_t[?]", n)
		k32.MultiByteToWideChar(65001, 0, cmdline, -1, wcmd, n)
		local si = ffi.new("GPE_STARTUPINFOW")
		si.cb = ffi.sizeof("GPE_STARTUPINFOW")
		local pi = ffi.new("GPE_PROCESS_INFORMATION")
		local wcwd
		if cwd and cwd ~= "" then
			local m = k32.MultiByteToWideChar(65001, 0, cwd, -1, nil, 0)
			if m > 0 then
				wcwd = ffi.new("wchar_t[?]", m)
				k32.MultiByteToWideChar(65001, 0, cwd, -1, wcwd, m)
			end
		end
		if k32.CreateProcessW(nil, wcmd, nil, nil, 0, flags, nil, wcwd, si, pi) == 0 then
			error("create")
		end
		if wait_ms then
			k32.WaitForSingleObject(pi.hProcess, wait_ms)
			local code = ffi.new("DWORD[1]")
			if k32.GetExitCodeProcess(pi.hProcess, code) ~= 0 then
				exit_code = tonumber(code[0])
			end
		end
		k32.CloseHandle(pi.hProcess)
		k32.CloseHandle(pi.hThread)
	end)
	return ok, exit_code
end

--- Starts `cmdline` and returns at once. NO_WINDOW | DETACHED | NEW_PROCESS_GROUP | BREAKAWAY_FROM_JOB, then without the breakaway flag when the job refuses it.
function M.spawn_detached(cmdline)
	return create(cmdline, 0x08000000 + 0x00000008 + 0x00000200 + 0x01000000) or create(cmdline, 0x08000000 + 0x00000008 + 0x00000200)
end

--- Starts a program without a window and returns at once (a child of Steam: it ends with Steam; for work that is done in a minute or two).
function M.spawn_hidden(cmdline, cwd)
	return (create(cmdline, 0x08000000, nil, cwd))
end

--- Like spawn_hidden, at BELOW_NORMAL priority: for heavy CPU work (the Stylizer's render pool). Windows hands that class on to the program's own
--- child processes, so every worker yields to the rest of the PC (games, the VPN client, Steam) instead of starving it. Falls back to normal priority.
function M.spawn_background(cmdline, cwd)
	return (create(cmdline, 0x08000000 + 0x00004000, nil, cwd)) or (create(cmdline, 0x08000000, nil, cwd))
end

--- True while the process `pid` runs (OpenProcess + exit code STILL_ACTIVE).
function M.alive(pid)
	local s = load_ffi()
	pid = tonumber(pid)
	if not s or not pid or pid <= 0 then
		return false
	end
	local ok, res = pcall(function()
		local h = s.k32.OpenProcess(0x1000, 0, pid) -- PROCESS_QUERY_LIMITED_INFORMATION
		if h == nil then
			return false
		end
		local code = s.ffi.new("DWORD[1]")
		local got = s.k32.GetExitCodeProcess(h, code) ~= 0
		s.k32.CloseHandle(h)
		return got and tonumber(code[0]) == 259
	end)
	return ok and res or false
end
--- This process's id (the Lua backend runs inside Steam, so: Steam's).
function M.self_pid()
	local s = load_ffi()
	if not s then
		return 0
	end
	local ok, v = pcall(function()
		return tonumber(s.k32.GetCurrentProcessId())
	end)
	return ok and v or 0
end
--- Sleeps `ms` milliseconds (blocks the backend thread: for short waits on a program that is starting).
function M.sleep(ms)
	local s = load_ffi()
	if s then
		pcall(s.k32.Sleep, ms)
	end
end
--- Runs a program without a window and waits for it (at most `wait_ms`). Returns true when it ran.
function M.run_wait(cmdline, wait_ms, cwd)
	return create(cmdline, 0x08000000, wait_ms or 10000, cwd)
end

--- The names of the monitors (brand and model), in the order of their left edge: { { name, primary } }. A hidden PowerShell asks Windows
--- (WMI WmiMonitorID matched by the monitor's PnP id); it runs once and the result is cached.
local names_cache
function M.monitor_names()
	if names_cache then
		return names_cache
	end
	local script = PLUGIN_DIR .. "/monitor_names.ps1"
	local out = PLUGIN_DIR .. "/monitor_names.json"
	local f = io.open(script, "wb")
	if not f then
		return {}
	end
	f:write([==[
param([string]$Out)
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices;
public class GpeDD {
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct DD { public int cb; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string DeviceName; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceString; public int StateFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceID; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceKey; }
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool EnumDisplayDevices(string dev, int i, ref DD d, int flags);
}
'@
function Txt($a) { if ($a) { (($a | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }) -join '').Trim() } else { '' } }
$wmi = @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorID -ErrorAction SilentlyContinue)
$brands = @{ DEL='Dell'; DLL='Dell'; GSM='LG'; SAM='Samsung'; ACR='Acer'; AUS='ASUS'; ACI='ASUS'; AOC='AOC'; BNQ='BenQ'; GBT='Gigabyte'; MSI='MSI'; HWP='HP'; LEN='Lenovo'; PHL='Philips'; VSC='ViewSonic'; SNY='Sony'; NEC='NEC'; EIZ='Eizo'; IVM='Iiyama'; HKC='HKC'; KOG='Koorui'; TCL='TCL' }
$res = @()
foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
  $d = New-Object GpeDD+DD; $d.cb = [Runtime.InteropServices.Marshal]::SizeOf($d)
  $pnp = ''
  if ([GpeDD]::EnumDisplayDevices($s.DeviceName, 0, [ref]$d, 0)) { $parts = $d.DeviceID.Split([char]92); if ($parts.Count -gt 1) { $pnp = $parts[1] } }
  $name = ''
  $m = $wmi | Where-Object { $_.InstanceName -like "*\$pnp\*" } | Select-Object -First 1
  if ($m) {
    $model = Txt $m.UserFriendlyName
    $maker = Txt $m.ManufacturerName
    if ($brands.ContainsKey($maker)) { $maker = $brands[$maker] }
    $name = if ($model) { if ($maker -and $model -notlike "$maker*") { "$maker $model" } else { $model } } else { $maker }
  }
  if (-not $name -and $pnp.Length -ge 3) { $mk = $pnp.Substring(0,3); $name = if ($brands.ContainsKey($mk)) { $brands[$mk] } else { '' } }
  $res += [pscustomobject]@{ left = $s.Bounds.Left; primary = $s.Primary; name = $name }
}
(ConvertTo-Json -Compress -InputObject @($res | Sort-Object left)) | Set-Content -Path $Out -Encoding UTF8
]==])
	f:close()
	os.remove(out)
	local ps = (os.getenv("SystemRoot") or "C:\\Windows") .. "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
	local cmd = '"' .. ps .. '" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' .. script:gsub("/", "\\") .. '" -Out "' .. out:gsub("/", "\\") .. '"'
	M.run_wait(cmd, 15000)
	local rf = io.open(out, "rb")
	local list = {}
	if rf then
		local body = rf:read("*a")
		rf:close()
		body = body or ""
		if body:sub(1, 3) == string.char(239, 187, 191) then
			body = body:sub(4)
		end
		local ok, data = pcall(require("json").decode, body)
		if ok and type(data) == "table" then
			for _, e in ipairs(data) do
				list[#list + 1] = { name = tostring(e.name or ""), primary = e.primary == true }
			end
		end
	end
	if #list > 0 then
		names_cache = list
	end
	return list
end

--- Restarts Steam with the `-dev` argument (what Millennium needs for debugging): a hidden PowerShell asks Steam to shut down, waits until it is
--- gone, and starts it again. Returns ok, error.
function M.restart_steam_dev()
	if not ok_fs then
		return false, "no fs"
	end
	local steam = (millennium.steam_path():gsub("/", "\\"))
	local dir = (PLUGIN_DIR:gsub("/", "\\"))
	local ps = (os.getenv("SystemRoot") or "C:\\Windows") .. "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
	local worker = dir .. "\\restart_dev_worker.ps1"
	local boot = dir .. "\\restart_dev.ps1"
	-- the worker must not be a child of Steam: a child of Steam's process tree is gone when Steam closes (that is why the first version never got
	-- as far as starting Steam again), so a small bootstrap hands it to WMI, which starts it independently (what Easy Restart does)
	local function put(path, lines)
		local f = io.open(path, "wb")
		if not f then
			return false
		end
		f:write(table.concat(lines, "\r\n") .. "\r\n")
		f:close()
		return true
	end
	local q = function(s)
		return "'" .. s:gsub("'", "''") .. "'"
	end
	local log = dir .. "\\restart_dev.log"
	local ok_w = put(worker, {
		"$exe = " .. q(steam .. "\\steam.exe"),
		"$log = " .. q(log),
		"function Log($m) { Add-Content -LiteralPath $log -Value ((Get-Date -Format 'HH:mm:ss') + ' ' + $m) }",
		"try {",
		"  Set-Content -LiteralPath $log -Value ''",
		"  Log 'worker started'",
		"  Start-Sleep -Milliseconds 600",
		"  Start-Process -FilePath $exe -ArgumentList '-shutdown' -WindowStyle Hidden | Out-Null",
		"  Log 'shutdown asked'",
		"  $deadline = (Get-Date).AddSeconds(90)",
		"  do { Start-Sleep -Milliseconds 300; $p = Get-Process -Name 'steam' -ErrorAction SilentlyContinue } while ($p -and (Get-Date) -lt $deadline)",
		"  if ($p) { Log 'Steam did not close'; exit 2 }",
		"  Log 'Steam closed'",
		"  Start-Sleep -Seconds 1",
		"  Start-Process -FilePath $exe -ArgumentList '-dev' | Out-Null",
		"  Log 'started with -dev'",
		"} catch { Log ('error: ' + $_) }",
	})
	local ok_b = put(boot, {
		"$ErrorActionPreference = 'Stop'",
		"try {",
		"  $cmd = '\"' + " .. q(ps) .. " + '\" -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File \"' + " .. q(worker) .. " + '\"'",
		"  $class = [WMIClass]'\\\\.\\root\\cimv2:Win32_Process'",
		"  $startup = ([WMIClass]'\\\\.\\root\\cimv2:Win32_ProcessStartup').CreateInstance()",
		"  $startup.ShowWindow = 0",
		"  $r = $class.Create($cmd, " .. q(dir) .. ", $startup)",
		"  if ([int]$r.ReturnValue -ne 0) { exit 4 }",
		"  exit 0",
		"} catch { exit 10 }",
	})
	if not ok_w or not ok_b then
		return false, "could not write the helper"
	end
	local cmd = '"' .. ps .. '" -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' .. boot .. '"'
	if not M.run_wait(cmd, 8000) then
		return false, "could not start the helper"
	end
	logger:info("restart in developer mode: helper started")
	return true
end

return M
