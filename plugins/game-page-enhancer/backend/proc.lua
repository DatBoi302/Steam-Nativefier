--[[
	Starting a program that must outlive Steam (a restart helper): CreateProcessW through Millennium's `ffi`, no console window, not waited for,
	and (when Steam's job object allows it) broken away from Steam's process tree so it is not closed with Steam.
]]

local millennium = require("millennium")
local logger     = require("logger")

local ok_fs, fs = pcall(require, "fs")

local M = {}

local PLUGIN_DIR = millennium.steam_path() .. "/millennium/plugins/dev.hudock.gamepageenhancer"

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
		BOOL CloseHandle(HANDLE h);
		int MultiByteToWideChar(unsigned int cp, DWORD flags, const char* s, int n, wchar_t* out, int outn);
	]]
	)
	local okk, k32 = pcall(ffi.load, "kernel32")
	if okk then
		state = { ffi = ffi, k32 = k32 }
	end
	return state
end

local function create(cmdline, flags)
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
		if k32.CreateProcessW(nil, wcmd, nil, nil, 0, flags, nil, nil, si, pi) == 0 then
			error("create")
		end
		k32.CloseHandle(pi.hProcess)
		k32.CloseHandle(pi.hThread)
	end)
	return ok
end

--- Starts `cmdline` and returns at once. NO_WINDOW | DETACHED | NEW_PROCESS_GROUP | BREAKAWAY_FROM_JOB, then without the breakaway flag when the job refuses it.
function M.spawn_detached(cmdline)
	return create(cmdline, 0x08000000 + 0x00000008 + 0x00000200 + 0x01000000) or create(cmdline, 0x08000000 + 0x00000008 + 0x00000200)
end

--- Restarts Steam with the `-dev` argument (what Millennium needs for debugging): a hidden PowerShell asks Steam to shut down, waits until it is
--- gone, and starts it again. Returns ok, error.
function M.restart_steam_dev()
	if not ok_fs then
		return false, "no fs"
	end
	local steam = millennium.steam_path():gsub("/", "\\")
	local exe = steam .. "\\steam.exe"
	local script = PLUGIN_DIR .. "/restart_dev.ps1"
	local f = io.open(script, "wb")
	if not f then
		return false, "could not write the helper"
	end
	f:write(table.concat({
		"$exe = '" .. exe:gsub("'", "''") .. "'",
		"Start-Sleep -Milliseconds 600",
		"Start-Process -FilePath $exe -ArgumentList '-shutdown' -WindowStyle Hidden",
		"$deadline = (Get-Date).AddSeconds(90)",
		"do { Start-Sleep -Milliseconds 300; $p = Get-Process -Name 'steam' -ErrorAction SilentlyContinue } while ($p -and (Get-Date) -lt $deadline)",
		"if (-not $p) { Start-Sleep -Seconds 1; Start-Process -FilePath $exe -ArgumentList '-dev' }",
		"",
	}, "\r\n"))
	f:close()
	local ps = (os.getenv("SystemRoot") or "C:\\Windows") .. "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
	local cmd = '"' .. ps .. '" -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' .. script:gsub("/", "\\") .. '"'
	if not M.spawn_detached(cmd) then
		return false, "could not start the helper"
	end
	logger:info("restart in developer mode: helper started")
	return true
end

return M
