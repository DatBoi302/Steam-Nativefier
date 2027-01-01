--[[
	The store browser: GOG, itch.io and Epic open in an embedded Microsoft Edge WebView2 window that is laid over the plugin's panel in Steam's
	library (frontend/storeBrowser.tsx), because Steam's own browser is too old for those shops' bot checks (Docs/Store-Browser-Design.md).
	This file installs and starts the helper (gpe_browser.exe, built from vendor/webview2/gpe_browser.cs with the C# compiler every Windows 10/11
	has, against the pinned WebView2 SDK DLLs that webview2_blob.lua carries) and tells the panel where to reach it. The panel then talks to the
	helper directly over a local WebSocket. Nothing here runs while the browser is closed; a leftover helper is ended when the plugin loads.
	Files: <tools>/webview2/ (DLLs, helper, source)   <data>/store_browser/ (state.json, browser.log, profile/ = the browser's cookies and cache)
]]
local json = require("json")
local logger = require("logger")
local paths = require("paths")
local proc = require("proc")
local ok_fs, fs = pcall(require, "fs")
local M = {}

local TOOLS = paths.tool("webview2")
local DATA = paths.data("store_browser")
local EXE = TOOLS .. "/gpe_browser.exe"
local STAMP = TOOLS .. "/install.version"
local STATE = DATA .. "/state.json"

local function w(p)
	return (p:gsub("/", "\\"))
end
local function read(p)
	local f = io.open(p, "rb")
	if not f then
		return nil
	end
	local s = f:read("*a")
	f:close()
	return s
end
local function exists(p)
	local f = io.open(p, "rb")
	if f then
		f:close()
		return true
	end
	return false
end
local function write(p, s)
	local f = io.open(p, "wb")
	if not f then
		return false
	end
	f:write(s)
	f:close()
	return true
end
local function mkdir(p)
	if ok_fs and fs.create_directories then
		pcall(fs.create_directories, p)
	else
		os.execute('mkdir "' .. w(p) .. '" 2>nul')
	end
end
local function state()
	local s = read(STATE)
	if not s then
		return nil
	end
	local ok, t = pcall(json.decode, s)
	return ok and type(t) == "table" and t or nil
end
local function pins(blob)
	local t = {}
	for _, f in ipairs(blob.files) do
		if f.name:match("%.dll$") then
			t[#t + 1] = f.name .. "=" .. f.sha
		end
	end
	return table.concat(t, ";")
end
--- What a start needs to know of the packed files, without keeping the megabyte they are.
local known
local function packed()
	if not known then
		local ok, blob = pcall(require, "webview2_blob")
		if not ok or type(blob) ~= "table" then
			return nil
		end
		known = { stamp = blob.version .. "/" .. blob.src_sha, pins = pins(blob) }
		package.loaded["webview2_blob"] = nil
	end
	return known
end
local function run(cmd, wait)
	return proc.run_wait('cmd.exe /d /s /c "' .. cmd .. '"', wait or 30000)
end

--- Ends the helper (and, through its job object, every WebView2 process of ours). Safe when nothing runs.
function M.stop()
	local st = state()
	if st and st.pid then
		run("taskkill.exe /F /T /PID " .. tostring(math.floor(tonumber(st.pid) or 0)) .. " >nul 2>&1", 8000)
	end
	run("taskkill.exe /F /T /IM gpe_browser.exe >nul 2>&1", 8000)
	os.remove(STATE)
end

--- At plugin load: a helper left over from before (the plugin reloaded, Steam crashed) is ended. Cheap: nothing is started when none runs.
function M.cleanup()
	local st = state()
	if st and st.pid and proc.alive(st.pid) then
		logger:info("storebrowser: ending a leftover helper (pid " .. tostring(st.pid) .. ")")
		M.stop()
	else
		os.remove(STATE)
	end
end

--- Unpacks the DLLs and builds the helper when this build's version is not installed yet. Returns true, or nil and a one-line reason.
--- `sim` = "noCsc" is the debug switch (frontend `__gpeStoreBrowser.force`): the compiler is treated as missing, the real branch below answers.
function M.install(sim)
	local need = packed()
	if not need then
		return nil, "the browser files are missing from this build"
	end
	local stamp = need.stamp
	if sim ~= "noCsc" and (read(STAMP) or "") == stamp and exists(EXE) then
		return true
	end
	local blob = require("webview2_blob")
	local launcher = require("launcher")
	local csc = sim ~= "noCsc" and launcher.csc and launcher.csc()
	if not csc then
		return nil, "the .NET Framework C# compiler (csc.exe) was not found"
	end
	mkdir(TOOLS)
	M.stop() -- the files may be in use
	for _, f in ipairs(blob.files) do
		local b64 = TOOLS .. "/" .. f.name .. ".b64"
		if not write(b64, f.b64) then
			return nil, "cannot write to " .. TOOLS
		end
		os.remove(TOOLS .. "/" .. f.name)
		run('certutil.exe -f -decode "' .. w(b64) .. '" "' .. w(TOOLS .. "/" .. f.name) .. '" >nul 2>&1', 30000)
		os.remove(b64)
		if not exists(TOOLS .. "/" .. f.name) then
			return nil, "could not unpack " .. f.name
		end
	end
	local src = TOOLS .. "/gpe_browser.cs"
	if not write(src, blob.source) then
		return nil, "cannot write " .. src
	end
	local tmp = TOOLS .. "/gpe_browser.new.exe"
	os.remove(tmp)
	local log = TOOLS .. "/compile.log"
	run(
		'"' .. w(csc) .. '" /nologo /platform:x64 /target:winexe /optimize+ /out:"' .. w(tmp) .. '" /r:"' .. w(TOOLS .. "/Microsoft.Web.WebView2.Core.dll")
			.. '" /r:"' .. w(TOOLS .. "/Microsoft.Web.WebView2.WinForms.dll")
			.. '" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Management.dll /r:System.Web.Extensions.dll "' .. w(src) .. '" > "' .. w(log) .. '" 2>&1',
		90000
	)
	if not exists(tmp) then
		logger:warn("storebrowser: the helper did not compile: " .. tostring(read(log) or ""):sub(1, 400))
		return nil, "the browser helper did not compile"
	end
	os.remove(EXE)
	if not os.rename(tmp, EXE) then
		os.remove(tmp)
		return nil, "the browser helper is in use"
	end
	write(STAMP, stamp)
	package.loaded["webview2_blob"] = nil
	return true
end

--- Starts the helper (or finds the running one) and returns { ok, port, secret, runtime }, { ok, starting = true } (ask `started` until it is there:
--- waiting here would hold up everything else the plugin asks for) or { ok = false, reason }.
--- `sim` is the debug switch of the fallback paths (`__gpeStoreBrowser.force`): "noCsc" (no compiler), "noRuntime" (the helper is told the WebView2
--- runtime is missing and fails the way it does without one), "startFail" (the helper cannot be started). Each takes the real branch's own answer.
function M.start(force, sim)
	if sim ~= "noCsc" and sim ~= "noRuntime" and sim ~= "startFail" then
		sim = nil
	end
	local st = state()
	if st and st.port and not force and not sim and proc.alive(st.pid) then
		return { ok = true, port = st.port, secret = st.secret, runtime = st.runtime, pid = st.pid }
	end
	local installed, err = M.install(sim)
	if not installed then
		return { ok = false, reason = err }
	end
	os.remove(STATE) -- the helper ends one that is left from before by itself
	mkdir(DATA)
	local cmd = '"' .. w(EXE) .. '" run "' .. w(DATA) .. '" ' .. tostring(proc.self_pid()) .. ' "' .. packed().pins .. '"' .. (sim == "noRuntime" and " noRuntime" or "")
	if sim == "startFail" or not proc.spawn_hidden(cmd, w(TOOLS)) then
		return { ok = false, reason = "the browser could not be started" }
	end
	return { ok = true, starting = true }
end

--- The answer of a helper that is starting; the same as `start` gives.
function M.started()
	local st = state()
	if st and st.error then
		os.remove(STATE)
		return { ok = false, reason = tostring(st.error) }
	end
	if st and st.port then
		return { ok = true, port = st.port, secret = st.secret, runtime = st.runtime, pid = st.pid }
	end
	return { ok = true, starting = true }
end

--- For Run diagnostics: what the helper's own probe finds (pins, runtime, processes of ours, profile size) plus what is installed.
function M.status()
	local r = { installed = exists(EXE) and exists(STAMP), csc = false, helper_running = false }
	local launcher = require("launcher")
	r.csc = (launcher.csc and launcher.csc()) and true or false
	local st = state()
	r.helper_running = (st and st.pid and proc.alive(st.pid)) and true or false
	local okb, blob = pcall(require, "webview2_blob")
	if okb then
		r.version = blob.version
		r.pinned = #blob.files
		if r.installed then
			local out = DATA .. "/probe.json"
			mkdir(DATA)
			os.remove(out)
			proc.run_wait('"' .. w(EXE) .. '" probe "' .. w(DATA) .. '" "' .. w(out) .. '" "' .. pins(blob) .. '"', 30000, w(TOOLS))
			local s = read(out)
			os.remove(out)
			local ok, t = pcall(json.decode, s or "")
			if ok and type(t) == "table" then
				r.probe = t
			end
		end
		package.loaded["webview2_blob"] = nil
	end
	local log = read(DATA .. "/browser.log") or ""
	local last
	for line in log:gmatch("[^\r\n]+") do
		if line:find(" fail: ", 1, true) or line:find(" init: ", 1, true) or line:find("unhandled", 1, true) or line:find("ui exception", 1, true) then
			last = line
		end
	end
	r.last_error = last and last:sub(1, 240) or ""
	return r
end

return M
