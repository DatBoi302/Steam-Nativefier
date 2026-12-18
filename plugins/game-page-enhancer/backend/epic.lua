--[[
	Epic installs without the Epic launcher, through legendary (GPL-3.0): an optional module, downloaded on request from its official release
	and run as a separate program. No GPL code is in this plugin. Version, size and SHA-256 are pinned below; the download helper
	(gpe_fetch.exe, see itch.lua) checks both before the file is put in place.

	* Own config folder (LEGENDARY_CONFIG_PATH = <data>/legendary_config): it never meets the user's own legendary or another Epic plugin.
	* legendary gets its OWN sign-in for each job from a one-time exchange code (accounts.exchange_code). The stored sign-in is never handed
	  over, so nothing legendary rotates can reach it, and `auth --import` (which signs the real Epic launcher out) is never used.
	  The code (valid for minutes, used up at once) is on legendary's command line for a moment; the sign-in files legendary writes
	  (user.json) are deleted when the job ends and legendary's session is ended with `auth --delete`.
	* installed.json of that folder is what says "this plugin installed the game": only such games can be uninstalled from here.
	* Output of legendary is never logged unfiltered (long hex strings are cut).
]]

local json = require("json")
local logger = require("logger")
local paths = require("paths")

local M = {}

local MODULE = {
	version = "0.21.1",
	url = "https://github.com/legendary-gl/legendary/releases/download/0.21.1/legendary_windows_x64.exe",
	size = 17654404,
	sha256 = "6be77857dc0a6dd33ea7442ce8b5291944ec6da53757f81ca95b57ce794baf5b",
	license = "GPL-3.0",
}

local MARKER = "gpe-uninstalled.txt" -- shared with the GOG uninstall: "this folder keeps saved games; installing again uses it"

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
end

local function shared()
	return require("itch").shared
end

local function bin_dir()
	return win(paths.tool("legendary"))
end

local function exe_path()
	return bin_dir() .. "\\legendary.exe"
end

--- legendary's config folder (also read by stores.lua for the games installed through it).
function M.config_dir()
	return win(paths.data("legendary_config"))
end

local function size_of(p)
	local f = io.open(p, "rb")
	if not f then
		return nil
	end
	local n = f:seek("end")
	f:close()
	return n
end

local function mkdir(p)
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, p:gsub("\\", "/") .. "/")
	end
end

-- ---- the module -----------------------------------------------------------------------------------------------------------------------

--- What the Install window says before it downloads: { present, version, size, license, url }.
function M.module()
	local present = false
	if not paths.pretend_fresh() and size_of(exe_path()) == MODULE.size then
		local stamp = shared().read(exe_path() .. ".sha256")
		present = stamp ~= nil and stamp:lower():gsub("%s", "") == MODULE.sha256
	end
	return { present = present, version = MODULE.version, size = MODULE.size, license = MODULE.license, signedIn = require("accounts").account_id("epic") ~= nil }
end

--- Tells the store launcher (gpe_store.exe, which lives outside the plugin so shortcuts keep working) where this legendary and its list of
--- installed games are.
local function point()
	local la = os.getenv("LOCALAPPDATA")
	if not la then
		return
	end
	local want = "exe=" .. exe_path() .. "\nconfig=" .. M.config_dir() .. "\n"
	local p = la .. "\\Steam Nativefier\\legendary.ini"
	if shared().read(p) ~= want then
		mkdir(la .. "\\Steam Nativefier")
		shared().write(p, want)
	end
end

--- The path of the program, only when the module is there.
local function exe_ready()
	if M.module().present then
		point()
		return exe_path()
	end
end

--- Starts the download of the module in the helper. { ok, error? }
function M.module_start()
	if M.module().present then
		return { ok = true, present = true }
	end
	local sh = shared()
	if sh.running(sh.status_of("legendary")) then
		return { ok = true }
	end
	local helper = sh.helper()
	if not helper then
		return { ok = false, error = "the download helper could not be made" }
	end
	mkdir(paths.data("downloads"))
	mkdir(bin_dir())
	os.remove(sh.file_of("legendary", "status"))
	os.remove(sh.file_of("legendary", "cancel"))
	local job = table.concat({
		"kind=module",
		"url=" .. MODULE.url,
		"file=" .. exe_path(),
		"size=" .. MODULE.size,
		"sha256=" .. MODULE.sha256,
		"status=" .. sh.file_of("legendary", "status"),
		"cancel=" .. sh.file_of("legendary", "cancel"),
	}, "\n")
	local sealed = require("accounts").seal(job)
	if not sealed or not sh.write(sh.file_of("legendary", "job"), sealed) then
		return { ok = false, error = "could not prepare the download" }
	end
	if not require("proc").spawn_hidden('"' .. helper:gsub("/", "\\") .. '" "' .. sh.file_of("legendary", "job") .. '"') then
		os.remove(sh.file_of("legendary", "job"))
		return { ok = false, error = "the download helper did not start" }
	end
	return { ok = true }
end

--- { state = "idle" | "downloading" | "done" | "error" | "cancelled", done, total, error? } of the module's download.
function M.module_state()
	local sh = shared()
	local s = sh.status_of("legendary")
	if M.module().present and not (s and sh.running(s)) then
		return { state = "done", done = MODULE.size, total = MODULE.size }
	end
	if not s then
		return { state = "idle", done = 0, total = MODULE.size }
	end
	local out = { state = s.state, done = tonumber(s.done) or 0, total = tonumber(s.total) or MODULE.size, error = s.error ~= "" and s.error or nil }
	if (out.state == "downloading") and os.time() - (tonumber(s.at) or 0) > 30 then
		out.state, out.error = "error", "the download was interrupted"
	end
	if out.state == "done" and not M.module().present then
		out.state, out.error = "error", "the program is not usable after the download"
	end
	return out
end

function M.module_cancel()
	shared().write(shared().file_of("legendary", "cancel"), "1")
	return { ok = true }
end

-- ---- running legendary (short jobs) ---------------------------------------------------------------------------------------------------

local function clean(s)
	s = tostring(s or ""):gsub("%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x%x+", "…")
	return s
end

--- Runs legendary with its own config and returns its output (never logged raw): text | nil, "not downloaded".
local function run(args, wait_ms)
	local exe = exe_ready()
	if not exe then
		return nil, "legendary is not downloaded"
	end
	local sh = shared()
	mkdir(M.config_dir())
	mkdir(paths.data("downloads"))
	local out = sh.file_of("epic", "out")
	os.remove(out)
	local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
	local line = '"' .. comspec .. '" /c "set "LEGENDARY_CONFIG_PATH=' .. M.config_dir() .. '" && set "PYTHONUTF8=1" && "' .. exe .. '" ' .. args .. ' > "' .. out .. '" 2>&1"'
	require("proc").run_wait(line, wait_ms or 60000)
	local text = sh.read(out) or ""
	os.remove(out)
	return text
end

local function user_file()
	return M.config_dir() .. "\\user.json"
end

--- Signs legendary in with its own session. true | nil, reason ("signedOut", "offline", "refused", "notDownloaded")
local function session()
	if not exe_ready() then
		return nil, "notDownloaded"
	end
	local code, why = require("accounts").exchange_code()
	if not code then
		return nil, why or "signedOut"
	end
	run("auth --token " .. code, 60000)
	if not shared().read(user_file()) then
		return nil, "refused"
	end
	return true
end

local function end_session()
	pcall(run, "auth --delete", 30000)
	os.remove(user_file())
end

--- Our installed.json: { [app] = record } (only what this plugin installed through legendary).
function M.installed()
	local raw = shared().read(M.config_dir() .. "\\installed.json")
	local ok, t = pcall(json.decode, raw or "{}")
	return ok and type(t) == "table" and t or {}
end

local function record(app)
	local r = M.installed()[tostring(app or "")]
	return type(r) == "table" and r or nil
end

--- { ok, title, download, disk } of an Epic game before it is installed (what the Install window shows).
function M.info(app)
	app = tostring(app or "")
	if not app:match("^[%w%-_%.]+$") then
		return { ok = false, reason = "unknown" }
	end
	local ok, why = session()
	if not ok then
		return { ok = false, reason = why }
	end
	local text = run("info " .. app .. " --json", 90000) or ""
	end_session()
	local okj, t = pcall(json.decode, text:match("%b{}") or "")
	if not okj or type(t) ~= "table" then
		logger:warn("[epic] info gave no answer: " .. clean(text):sub(1, 160))
		return { ok = false, reason = "offline" }
	end
	local m = type(t.manifest) == "table" and t.manifest or {}
	local g = type(t.game) == "table" and t.game or {}
	return { ok = true, title = g.title, download = tonumber(m.download_size), disk = tonumber(m.disk_size), version = g.version, raw = nil }
end

--- For Run diagnostics: { present, version, config, writable, runs?, games } (read only; nothing is signed in or downloaded).
function M.check()
	local m = M.module()
	local cfg = M.config_dir()
	mkdir(cfg)
	local probe = cfg .. "\\gpe-write-test.tmp"
	local writable = shared().write(probe, "x") and true or false
	os.remove(probe)
	local out = { present = m.present, version = m.version, config = cfg, writable = writable, games = 0, signedIn = m.signedIn }
	for _ in pairs(M.installed()) do
		out.games = out.games + 1
	end
	if m.present then
		local text = run("--version", 20000) or ""
		out.runs = text:find(MODULE.version, 1, true) ~= nil
	end
	return out
end

--- For Run diagnostics, read only (nothing is written, started or signed in). Counts and ids only, never a game name:
--- { sha = "ok" | "bad" | "missing", user_files, installed = "ok" | "bad" | "none", records = { { app, folder, exe } }, markers, stale_jobs, stale_files }
function M.audit()
	local sh = shared()
	local out = { sha = "missing", user_files = 0, installed = "none", records = {}, markers = 0, stale_jobs = 0, stale_files = 0 }
	if size_of(exe_path()) then
		out.sha = require("release").sha256(exe_path()) == MODULE.sha256 and "ok" or "bad"
	end
	for _, name in ipairs({ "user.json", "user.json.tmp", "user.json.bak" }) do
		if sh.read(M.config_dir() .. "\\" .. name) then
			out.user_files = out.user_files + 1
		end
	end
	local raw = sh.read(M.config_dir() .. "\\installed.json")
	if raw then
		local ok, t = pcall(json.decode, raw)
		if ok and type(t) == "table" then
			out.installed = "ok"
			local ok_fs, fs = pcall(require, "fs")
			for app, r in pairs(t) do
				if type(r) == "table" then
					local folder = type(r.install_path) == "string" and win(r.install_path) or ""
					local dir_ok = false
					if ok_fs and folder ~= "" then
						local okd, d = pcall(fs.is_directory, folder)
						dir_ok = okd and d and true or false
					end
					local exe_ok = folder ~= "" and type(r.executable) == "string" and sh.read(folder .. "\\" .. win(r.executable)) ~= nil
					if dir_ok and sh.read(folder .. "\\" .. MARKER) then
						out.markers = out.markers + 1
					end
					out.records[#out.records + 1] = { app = tostring(app), folder = dir_ok, exe = exe_ok }
				end
			end
		else
			out.installed = "bad"
		end
	end
	-- Epic jobs that were never cleared (the frontend clears a job when it ends), and their files
	for appid, job in pairs(sh.jobs().data or {}) do
		if type(job) == "table" and job.store == "epic" then
			local s = sh.status_of(appid)
			if not (s and sh.running(s)) then
				out.stale_jobs = out.stale_jobs + 1
			end
		end
	end
	local ls = sh.status_of("legendary")
	for _, ext in ipairs({ "cancel", "job" }) do -- a finished .status is normal (the dialog reads it); a sealed .job or a .cancel must not outlive its run
		if sh.read(sh.file_of("legendary", ext)) and not (ls and sh.running(ls)) then
			out.stale_files = out.stale_files + 1
		end
	end
	return out
end

-- ---- install, uninstall ------------------------------------------------------------------------------------------------------------

local function bad_path(p)
	return not p:match("^%a:\\") or p:find('[<>"|%?%*%c]') ~= nil
end

--- Starts the install of `app` for the shortcut `appid` into a new folder under `root` (or back into `kept`, the folder an uninstall left).
function M.start(appid, app, title, root, kept)
	appid, app = tostring(appid or ""), tostring(app or "")
	root, kept = win(root):gsub("\\+$", ""), win(kept):gsub("\\+$", "")
	local sh = shared()
	local keep_name
	if kept ~= "" then
		local parent, leaf = kept:match("^(%a:\\.+)\\([^\\]+)$")
		if not parent or bad_path(kept) or not sh.read(kept .. "\\" .. MARKER) then
			return { ok = false, error = "its earlier folder is not available" }
		end
		root, keep_name = parent, leaf
	end
	if not appid:match("^%d+$") or not app:match("^[%w%-_%.]+$") or bad_path(root) then
		return { ok = false, error = "choose a folder on this PC" }
	end
	if sh.running(sh.status_of(appid)) then
		return { ok = true }
	end
	local exe = exe_ready()
	if not exe then
		return { ok = false, error = "notDownloaded" }
	end
	local helper = sh.helper()
	local code, why = require("accounts").exchange_code()
	if not code then
		return { ok = false, error = why or "signedOut" }
	end
	if not helper then
		return { ok = false, error = "the download helper could not be made" }
	end
	if not keep_name and not root:lower():match("\\epic games$") then
		root = root .. "\\Epic Games"
	end
	mkdir(paths.data("downloads"))
	mkdir(M.config_dir())
	mkdir(root)
	os.remove(sh.file_of(appid, "status"))
	os.remove(sh.file_of(appid, "cancel"))
	local name = keep_name or sh.safe_name(title, app)
	local job = {
		"kind=legendary",
		"exe=" .. exe,
		"config=" .. M.config_dir(),
		"code=" .. code,
		"app=" .. app,
		"root=" .. root .. "\\",
		"name=" .. name,
		"keep=" .. (keep_name and (root .. "\\" .. keep_name) or ""),
		"status=" .. sh.file_of(appid, "status"),
		"cancel=" .. sh.file_of(appid, "cancel"),
	}
	local sealed = require("accounts").seal(table.concat(job, "\n"))
	if not sealed or not sh.write(sh.file_of(appid, "job"), sealed) then
		return { ok = false, error = "could not prepare the download" }
	end
	sh.jobs():set(appid, { game = app, title = name, at = os.time(), store = "epic" })
	if not require("proc").spawn_hidden('"' .. helper:gsub("/", "\\") .. '" "' .. sh.file_of(appid, "job") .. '"') then
		os.remove(sh.file_of(appid, "job"))
		sh.jobs():delete(appid)
		return { ok = false, error = "the download helper did not start" }
	end
	return { ok = true }
end

--- The folder of a game this plugin installed through legendary, or nil.
function M.folder_of(app)
	local r = record(app)
	return r and type(r.install_path) == "string" and win(r.install_path) or nil
end

--- Uninstalls a game this plugin installed (it is in our installed.json, and nothing else): legendary removes the game's own files from
--- its folder. What else is in it (saved games a game keeps there) stays, and the folder is marked so that Install goes back into it.
--- `itch_uninstall_state` tells how it went.
function M.uninstall(app)
	app = tostring(app or "")
	local r = record(app)
	if not app:match("^[%w%-_%.]+$") or not r or r.is_dlc then
		return { ok = false, error = "this plugin did not install that game" }
	end
	local folder = M.folder_of(app)
	if not folder or bad_path(folder) or paths.is_system_dir(folder) then
		return { ok = false, error = "that folder cannot be removed" }
	end
	local exe = exe_ready()
	if not exe then
		return { ok = false, error = "legendary is not downloaded" }
	end
	local sh = shared()
	mkdir(paths.data("downloads"))
	local done = sh.file_of("uninstall", "txt") .. ".done"
	os.remove(done)
	-- written first: legendary only removes the files of the game, so the mark stays
	sh.write(folder .. "\\" .. MARKER, "Steam Nativefier uninstalled this Epic game and kept what it did not install (saved games) here. Installing it again uses this folder.")
	local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
	local out = sh.file_of("epic", "uninstall.out")
	local line = '"' .. comspec .. '" /c "set "LEGENDARY_CONFIG_PATH=' .. M.config_dir() .. '" && set "PYTHONUTF8=1" && ("' .. exe .. '" -y uninstall ' .. app
		.. ' --skip-uninstaller > "' .. out .. '" 2>&1 && (echo ok> "' .. done .. '") || (echo legendary could not remove it> "' .. done .. '"))"'
	if not require("proc").spawn_hidden(line) then
		return { ok = false, error = "legendary did not start" }
	end
	return { ok = true, folder = folder }
end

return M
