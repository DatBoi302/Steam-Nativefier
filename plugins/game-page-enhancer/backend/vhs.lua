--[[
	The Stylizer add-on: worn VHS tape box covers made from any picture. The program that makes them (`vhs_sidecar.exe`, about 129 MB with its
	libraries) is NEVER bundled: it is an optional download kept in <plugin>/vhs/, like the emulator and Steamless downloads.

	  * install  : a hidden PowerShell worker downloads (curl.exe) or takes a zip the user chose, checks it, unpacks it with tar.exe, swaps it into
	               <plugin>/vhs/ (the user's own studio logos are kept) and writes its progress to vhs_dl/state.json, which the UI polls.
	  * render   : one hidden `vhs_sidecar.exe --batch` per small batch of covers; its progress file is polled. Everything it reads or writes lives in
	               <plugin>/vhs_work/ (names only come from the UI: nothing outside that folder is ever touched).
	  * covers   : PNG files in vhs_work, handed to the UI as base64 (a Steam webview cannot read plugin files directly).
]]

local json       = require("json")
local logger     = require("logger")
local millennium = require("millennium")
local proc       = require("proc")
local artwork    = require("artwork")
local base64     = require("base64")

local ok_fs, fs = pcall(require, "fs")

local M = {}

local paths = require("paths")
local PLUGIN_DIR = paths.DATA
local VHS_DIR = paths.tool("vhs")
local EXE = VHS_DIR .. "/vhs_sidecar.exe"
local WORK = paths.tool("vhs_work")
local DL = paths.tool("vhs_dl")
local ORIG = paths.tool("vhs_orig")
local EXPORTS = paths.data("vhs_exports")

-- The published package. GitHub release assets of the public DatBoi302/Steam-VHS repo: `manifest.json` (version, file, size, sha256,
-- unpacked = bytes once installed) is read from the
-- always-newest release; the zip is `.../releases/download/v<version>/<file>`. The values below are the pinned fallback (used when the manifest
-- cannot be read). Every download is checked against the manifest's size and SHA-256 before it is unpacked.
local REPO = "https://github.com/DatBoi302/Steam-VHS/releases"
local MANIFEST_URL = REPO .. "/latest/download/manifest.json"
local RELEASE = { version = "3.0.0", url = REPO .. "/download/v3.0.0/vhs_sidecar-3.0.0.zip", size = 410055088, sha = "ed15bbece75c9d75e9215d4bae7d1fecd68b9905f86082ae00be56ead6e72c8f", unpacked = 596705985 }
local PINNED = RELEASE
local manifest_at = 0

local releases = require("release")

--- Reads the newest release's manifest (at most every 6 hours; the pinned release stays when it fails or looks wrong).
local function refresh_release(force)
	if not force and os.time() - manifest_at < 6 * 3600 then
		return
	end
	manifest_at = os.time()
	local m, why = releases.manifest(MANIFEST_URL, { file_pattern = "^[%w%._%-]+%.zip$", min_size = 1000000 })
	if not m then
		if why ~= "none" then
			logger:warn("stylizer manifest not read: " .. tostring(why))
		end
		return
	end
	-- a manifest written before `unpacked` existed: the pinned figure still holds when it is the very same package
	local unpacked = m.unpacked or (m.sha256 == PINNED.sha and PINNED.unpacked) or nil
	RELEASE = { version = m.version, url = REPO .. "/download/v" .. m.version .. "/" .. m.file, size = m.size, sha = m.sha256, notes = m.notes, unpacked = unpacked }
end

local function win(p)
	return (tostring(p):gsub("/", "\\"))
end

local function read_file(p)
	local f = io.open(p, "rb")
	if not f then
		return nil
	end
	local d = f:read("*a")
	f:close()
	return d
end

local function write_file(p, data)
	local f = io.open(p, "wb")
	if not f then
		return false
	end
	f:write(data)
	f:close()
	return true
end

local function file_size(p)
	local f = io.open(p, "rb")
	if not f then
		return 0
	end
	local n = f:seek("end") or 0
	f:close()
	return n
end

local function read_json(p)
	local raw = read_file(p)
	if not raw or raw == "" then
		return nil
	end
	if raw:sub(1, 3) == string.char(239, 187, 191) then
		raw = raw:sub(4)
	end
	local ok, data = pcall(json.decode, raw)
	return ok and type(data) == "table" and data or nil
end

local function mkdir(p)
	if ok_fs then
		pcall(fs.create_directories, p)
	end
end

local function hidden_cmd(cmd, wait_ms)
	local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
	local ran, code = proc.run_wait('"' .. comspec .. '" /c ' .. cmd, wait_ms or 60000)
	return ran and code == 0
end

--- A name that is safe to join to the work folder: letters, digits, _ - . only, no path parts.
local function safe_name(n)
	return type(n) == "string" and #n > 0 and #n <= 120 and n:match("^[%w_%-%.]+$") ~= nil and not n:find("..", 1, true)
end

local function absolute_path(p)
	return type(p) == "string" and (p:match("^%a:[/\\]") ~= nil or p:match("^\\\\") ~= nil) and not p:find("..", 1, true) and not p:find('"', 1, true) and not p:find("%c")
end

-- --------------------------------------------------------------------------------------------------------------------------------------
-- state
-- --------------------------------------------------------------------------------------------------------------------------------------

--- Asks the manifest again (force = even within the 6 hours).
function M.refresh(force)
	refresh_release(force)
end

function M.status()
	refresh_release(false)
	local installed = file_size(EXE) > 100000 and not paths.pretend_fresh()
	local info = installed and read_json(VHS_DIR .. "/stylizer.json") or nil
	return {
		installed = installed,
		version = installed and ((info and info.version) or "1.0.0") or nil,
		bytes = info and tonumber(info.bytes) or nil,
		sha = info and info.sha or nil,
		-- the window's preview pictures (an install from a package without them shows empty cards: updates.lua offers a repair)
		cards = installed and file_size(VHS_DIR .. "/cards/index.json") > 0 or false,
		can_download = RELEASE.url ~= "",
		release = { version = RELEASE.version, size = RELEASE.size, notes = RELEASE.notes, sha = RELEASE.sha, unpacked = RELEASE.unpacked },
	}
end

--- The install worker's progress ({ phase = idle | download | verify | unpack | install | done | error, msg?, error? }) plus the bytes downloaded so far.
function M.install_state()
	local st = read_json(DL .. "/state.json")
	if not st then
		return { phase = "idle" }
	end
	if st.phase == "download" then
		st.bytes = file_size(DL .. "/vhs.zip")
		st.total = RELEASE.size
	end
	-- a worker that died (Steam closed, antivirus) must not leave the UI waiting forever
	if (st.phase == "download" or st.phase == "verify" or st.phase == "unpack" or st.phase == "install") and os.time() - (tonumber(st.at) or 0) > 900 then
		st.phase = "error"
		st.error = "The installation stopped. Try again."
	end
	return st
end

local function ps_quote(s)
	return "'" .. tostring(s):gsub("'", "''") .. "'"
end

--- Starts the install in a hidden worker. source = "url" (the release) or "zip" (a file the user picked). Returns true, or false + a reason.
function M.install_start(source, zip_path)
	local cur = read_json(DL .. "/state.json")
	if cur and (cur.phase == "download" or cur.phase == "verify" or cur.phase == "unpack" or cur.phase == "install") and os.time() - (tonumber(cur.at) or 0) < 900 then
		return false, "An installation is already running."
	end
	if source == "url" then
		refresh_release(true) -- the newest release, not one read hours ago
		if RELEASE.url == "" then
			return false, "This add-on has no download address yet. Use \"I have the zip\" instead."
		end
	elseif source == "zip" then
		if not absolute_path(zip_path) or not tostring(zip_path):lower():match("%.zip$") then
			return false, "Pick a .zip file."
		end
		if file_size(zip_path) < 1000000 then
			return false, "That file is missing or too small to be the Stylizer."
		end
	else
		return false, "Unknown source."
	end
	mkdir(DL)
	local script = DL .. "/install.ps1"
	local lines = {
		"$ErrorActionPreference = 'Stop'",
		"$ProgressPreference = 'SilentlyContinue'",
		"$dl = " .. ps_quote(win(DL)),
		"$vhs = " .. ps_quote(win(VHS_DIR)),
		"$stateFile = Join-Path $dl 'state.json'",
		"$zip = Join-Path $dl 'vhs.zip'",
		"function St($ph, $msg, $err) { $o = @{ phase = $ph; msg = $msg; error = $err; at = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() }; [IO.File]::WriteAllText($stateFile, ($o | ConvertTo-Json -Compress)) }",
		"$sha = ''",
		"try {",
	}
	if source == "url" then
		lines[#lines + 1] = "  St 'download' 'Downloading'"
		lines[#lines + 1] = "  Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue"
		lines[#lines + 1] = "  & (Join-Path $env:SystemRoot 'System32\\curl.exe') -L --fail --silent --show-error --connect-timeout 20 --max-time 7200 -o $zip " .. ps_quote(RELEASE.url)
		lines[#lines + 1] = "  if ($LASTEXITCODE -ne 0) { throw ('The download failed (curl ' + $LASTEXITCODE + '). Check your connection and try again.') }"
		lines[#lines + 1] = "  St 'verify' 'Checking the download'"
		lines[#lines + 1] = "  if ((Get-Item -LiteralPath $zip).Length -ne " .. string.format("%d", RELEASE.size) .. ") { throw 'The download is not the expected size, so it was discarded.' }"
		lines[#lines + 1] = "  $sha = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()"
		lines[#lines + 1] = "  if ($sha -ne " .. ps_quote(RELEASE.sha) .. ") { Remove-Item -LiteralPath $zip -Force; throw 'The download does not match the known checksum of this add-on, so it was discarded.' }"
	else
		lines[#lines + 1] = "  St 'verify' 'Checking the file'"
		lines[#lines + 1] = "  $zip = " .. ps_quote(win(zip_path))
		lines[#lines + 1] = "  $head = New-Object byte[] 2; $fs = [IO.File]::OpenRead($zip); [void]$fs.Read($head, 0, 2); $fs.Close()"
		lines[#lines + 1] = "  if ($head[0] -ne 0x50 -or $head[1] -ne 0x4B) { throw 'That file is not a zip.' }"
		lines[#lines + 1] = "  $sha = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()"
	end
	local more = {
		"  St 'unpack' 'Unpacking'",
		"  $tmp = Join-Path $dl 'x'",
		"  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue",
		"  New-Item -ItemType Directory -Path $tmp -Force | Out-Null",
		"  & (Join-Path $env:SystemRoot 'System32\\tar.exe') -xf $zip -C $tmp",
		"  if ($LASTEXITCODE -ne 0) { throw 'Could not unpack the archive.' }",
		"  $exe = Get-ChildItem -LiteralPath $tmp -Recurse -Filter 'vhs_sidecar.exe' -File -ErrorAction SilentlyContinue | Select-Object -First 1",
		"  if (-not $exe) { throw 'The archive has no vhs_sidecar.exe. Windows Security may have removed it: allow it there and try again.' }",
		"  $root = $exe.Directory.FullName",
		"  St 'install' 'Installing'",
		"  $keep = Join-Path $vhs 'resources\\studios'; $stash = Join-Path $dl 'studios'",
		"  Remove-Item -LiteralPath $stash -Recurse -Force -ErrorAction SilentlyContinue",
		"  if (Test-Path -LiteralPath $keep) { Move-Item -LiteralPath $keep -Destination $stash }",
		-- the window's preview pictures: a package without them keeps the ones already installed (a package that has them replaces them)
		"  $oldCards = Join-Path $vhs 'cards'; $cardStash = Join-Path $dl 'cards'",
		"  Remove-Item -LiteralPath $cardStash -Recurse -Force -ErrorAction SilentlyContinue",
		"  if (-not (Test-Path -LiteralPath (Join-Path $root 'cards\\index.json')) -and (Test-Path -LiteralPath (Join-Path $oldCards 'index.json'))) { Move-Item -LiteralPath $oldCards -Destination $cardStash }",
		"  if (Test-Path -LiteralPath $vhs) { Remove-Item -LiteralPath $vhs -Recurse -Force }",
		"  Move-Item -LiteralPath $root -Destination $vhs",
		"  if (Test-Path -LiteralPath $stash) { $dst = Join-Path $vhs 'resources\\studios'; New-Item -ItemType Directory -Path $dst -Force | Out-Null; Copy-Item -Path (Join-Path $stash '*') -Destination $dst -Recurse -Force -ErrorAction SilentlyContinue }",
		"  if (Test-Path -LiteralPath $cardStash) { Move-Item -LiteralPath $cardStash -Destination (Join-Path $vhs 'cards') }",
		"  $exePath = Join-Path $vhs 'vhs_sidecar.exe'",
		"  if (-not (Test-Path -LiteralPath $exePath)) { throw 'Windows Security removed the program after unpacking: allow it there and try again.' }",
		"  $ver = (& $exePath --version | Select-Object -First 1)",
		"  $bytes = (Get-ChildItem -LiteralPath $vhs -Recurse -File | Measure-Object -Property Length -Sum).Sum",
		"  [IO.File]::WriteAllText((Join-Path $vhs 'stylizer.json'), (@{ version = [string]$ver; bytes = $bytes; sha = $sha; at = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() } | ConvertTo-Json -Compress))",
		"  Remove-Item -LiteralPath $tmp, $stash -Recurse -Force -ErrorAction SilentlyContinue",
	}
	for _, l in ipairs(more) do
		lines[#lines + 1] = l
	end
	if source == "url" then
		lines[#lines + 1] = "  Remove-Item -LiteralPath (Join-Path $dl 'vhs.zip') -Force -ErrorAction SilentlyContinue"
	end
	lines[#lines + 1] = "  St 'done' 'Installed'"
	lines[#lines + 1] = "} catch { St 'error' '' ($_.Exception.Message) }"
	if not write_file(script, table.concat(lines, "\r\n") .. "\r\n") then
		return false, "Could not write the installer."
	end
	write_file(DL .. "/state.json", json.encode({ phase = "verify", msg = "Starting", at = os.time() }))
	local ps = (os.getenv("SystemRoot") or "C:\\Windows") .. "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
	local cmd = '"' .. ps .. '" -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' .. win(script) .. '"'
	if not proc.spawn_hidden(cmd) then
		return false, "Could not start the installer."
	end
	logger:info("stylizer install started (" .. source .. ")")
	return true
end

--- Deletes the add-on (its folder and the temporary work). Covers already applied stay: they are ordinary pictures in Steam's grid folder.
function M.remove()
	pcall(proc.run_wait, "taskkill.exe /f /im vhs_sidecar.exe", 5000)
	for _, d in ipairs({ VHS_DIR, WORK, DL }) do
		hidden_cmd('rmdir /s /q "' .. win(d) .. '" 2>nul', 60000)
	end
	return file_size(EXE) == 0
end

-- --------------------------------------------------------------------------------------------------------------------------------------
-- options (the settings panel is generated from what the program says it can do)
-- --------------------------------------------------------------------------------------------------------------------------------------

function M.options()
	if file_size(EXE) <= 100000 or paths.pretend_fresh() then
		return nil, "The Stylizer is not installed."
	end
	mkdir(WORK)
	local out = WORK .. "/options.json"
	os.remove(out)
	hidden_cmd('""' .. win(EXE) .. '" --options > "' .. win(out) .. '""', 30000)
	local opts = read_json(out)
	if not opts then
		return nil, "The Stylizer did not answer."
	end
	return {
		options = opts,
		presets = read_json(VHS_DIR .. "/resources/presets.json") or {},
		taglines = read_json(VHS_DIR .. "/resources/taglines.json") or {},
	}
end

--- The small picture set of the window (Wear / Busy / Style cards, option previews: vhs/cards/, made by Docs/tools/vhs-package/make_cards.py).
--- `set` = "index" (index.json only), "look" or "options" (the pictures of that set as base64, keyed by their card id). About 1 MB and 1.5 MB:
--- the page keeps them for the whole session, so each set is asked for once.
function M.cards(set)
	local index = read_json(VHS_DIR .. "/cards/index.json")
	if not index then
		return nil, "This version of the Stylizer has no pictures set."
	end
	if set == "index" then
		return { index = index }
	end
	local keys = index.sets and index.sets[set]
	if type(keys) ~= "table" then
		return nil, "Unknown set."
	end
	local ok_u, utils = pcall(require, "utils")
	local enc = ok_u and type(utils) == "table" and type(utils.base64_encode) == "function" and utils.base64_encode or nil
	local files = {}
	for _, key in ipairs(keys) do
		local name = index.files and index.files[key]
		if safe_name(name) then
			local data = read_file(VHS_DIR .. "/cards/" .. name)
			if data and #data > 0 and #data < 512 * 1024 then
				local b64 = enc and enc(data) or nil
				files[key] = (type(b64) == "string" and #b64 > 0) and b64 or base64.encode(data)
			end
		end
	end
	return { files = files }
end

--- Names of the user's own studio logos (vhs/resources/studios/<name>.png), lower case, without the extension.
function M.studios()
	local out = {}
	if ok_fs then
		local ok, list = pcall(fs.list, VHS_DIR .. "/resources/studios")
		if ok and type(list) == "table" then
			for _, e in ipairs(list) do
				local stem, ext = tostring(e.name):match("^(.+)%.(%w+)$")
				if stem and (ext:lower() == "png" or ext:lower() == "jpg") then
					out[#out + 1] = e.name
				end
			end
		end
	end
	return out
end

-- --------------------------------------------------------------------------------------------------------------------------------------
-- work files
-- --------------------------------------------------------------------------------------------------------------------------------------

--- Downloads one of Steam's / SteamGridDB's pictures into the work folder under `name` (kept: asking again for the same name reuses the file).
function M.asset(url, name)
	if not safe_name(name) then
		return nil, "Bad name."
	end
	mkdir(WORK)
	local path = WORK .. "/" .. name
	if file_size(path) > 0 then
		return name
	end
	local ext, err = artwork.download_file(url, path, 25 * 1024 * 1024)
	if not ext then
		return nil, err or "Download failed."
	end
	return name
end

--- Copies a custom picture the user already has for a game (Steam's grid folder) into the work folder.
function M.grid_copy(steamid3, appid, slot, name)
	if not safe_name(name) then
		return nil, "Bad name."
	end
	local st = artwork.state(steamid3, appid)
	local file = st[slot]
	if not file or not file:match("^[%w_%-%.]+$") then
		return nil, "No custom picture there."
	end
	local src = millennium.steam_path() .. "/userdata/" .. steamid3 .. "/config/grid/" .. file
	local data = read_file(src)
	if not data or #data == 0 or #data > 40 * 1024 * 1024 then
		return nil, "Could not read it."
	end
	mkdir(WORK)
	if not write_file(WORK .. "/" .. name, data) then
		return nil, "Could not write it."
	end
	return name, file
end

--- Removes work files whose names start with `prefix` (drafts of covers the user did not keep). Returns how many.
function M.clean(prefix)
	if type(prefix) ~= "string" or not prefix:match("^[%w_%-]*$") or not ok_fs then
		return 0
	end
	local ok, list = pcall(fs.list, WORK)
	local n = 0
	if ok and type(list) == "table" then
		for _, e in ipairs(list) do
			local name = tostring(e.name)
			if safe_name(name) and name:sub(1, #prefix) == prefix and not name:find("^options") then
				if os.remove(WORK .. "/" .. name) then
					n = n + 1
				end
			end
		end
	end
	return n
end

-- --------------------------------------------------------------------------------------------------------------------------------------
-- render
-- --------------------------------------------------------------------------------------------------------------------------------------

local batch_seq = 0

--- jobs: array of { id, capsule, out, seed, meta, meta_use, assets = { logo, hero, icon, studio_logo }, pool, style } where capsule / out / assets are
--- NAMES in the work folder. Starts one hidden process and returns its batch name at once; the UI polls `render_poll`.
function M.render_start(jobs)
	if file_size(EXE) <= 100000 or paths.pretend_fresh() then
		return nil, "The Stylizer is not installed."
	end
	if type(jobs) ~= "table" or #jobs == 0 or #jobs > 24 then
		return nil, "Bad job list."
	end
	mkdir(WORK)
	local list = {}
	for _, j in ipairs(jobs) do
		if type(j) ~= "table" or not safe_name(j.capsule) or not safe_name(j.out) or not tostring(j.out):lower():match("%.png$") then
			return nil, "Bad job."
		end
		local job = {
			id = tostring(j.id or ""),
			capsule = WORK .. "/" .. j.capsule,
			out = WORK .. "/" .. j.out,
			seed = tonumber(j.seed),
			meta = type(j.meta) == "table" and j.meta or {},
			meta_use = type(j.meta_use) == "table" and j.meta_use or nil,
			pool = type(j.pool) == "table" and j.pool or nil,
			style = (type(j.style) == "table" or j.style == "auto") and j.style or "auto",
		}
		if file_size(job.capsule) == 0 then
			return nil, "The picture to start from is missing."
		end
		if type(j.assets) == "table" then
			job.assets = {}
			for k, v in pairs(j.assets) do
				if (k == "logo" or k == "hero" or k == "icon" or k == "studio_avatar") and safe_name(v) and file_size(WORK .. "/" .. v) > 0 then
					job.assets[k] = WORK .. "/" .. v
				elseif k == "studio_logo" and safe_name(v) then
					local p = VHS_DIR .. "/resources/studios/" .. v
					if file_size(p) > 0 then
						job.assets[k] = p
					end
				end
			end
		end
		list[#list + 1] = job
	end
	batch_seq = batch_seq + 1
	local b = "b" .. os.time() .. "_" .. batch_seq
	local jf, rf, pf = WORK .. "/" .. b .. "_jobs.json", WORK .. "/" .. b .. "_results.json", WORK .. "/" .. b .. "_progress.json"
	if not write_file(jf, json.encode(list)) then
		return nil, "Could not write the job list."
	end
	local cmd = '"' .. win(EXE) .. '" --batch "' .. win(jf) .. '" --result "' .. win(rf) .. '" --progress "' .. win(pf) .. '"'
	if not proc.spawn_background(cmd) then
		return nil, "Could not start the Stylizer."
	end
	return b
end

function M.render_poll(b)
	if not safe_name(b) then
		return { ok = false, error = "Bad batch." }
	end
	local prog = read_json(WORK .. "/" .. b .. "_progress.json") or {}
	local res = read_json(WORK .. "/" .. b .. "_results.json")
	local out = { ok = true, done = tonumber(prog.done) or 0, total = tonumber(prog.total) or 0, finished = res ~= nil }
	if res then
		local list = {}
		for i, r in ipairs(res) do
			list[i] = { id = r.id, ok = r.ok, ms = r.ms, error = r.error, style = r.style, used = r.used }
		end
		out.results = list
		os.remove(WORK .. "/" .. b .. "_jobs.json")
		os.remove(WORK .. "/" .. b .. "_results.json")
		os.remove(WORK .. "/" .. b .. "_progress.json")
	end
	return out
end

function M.render_cancel()
	pcall(proc.run_wait, "taskkill.exe /f /im vhs_sidecar.exe", 5000)
	return true
end

--- A PNG that ends with its IEND chunk is whole. The engine's progress count can run a moment ahead of the file on disk: a copy taken in that
--- moment is a picture cut off half way (the rest shows black) and, being kept, stays that way. Anything else than a whole PNG is "not there yet".
local function png_whole(data)
	return type(data) == "string" and #data > 64 and data:sub(1, 4) == "\137PNG" and data:sub(-8) == "IEND\174B`\130"
end

--- A work file as base64 (a cover, 0.5 to 1.5 MB).
function M.cover(name)
	if not safe_name(name) then
		return nil, "Bad name."
	end
	local data = read_file(WORK .. "/" .. name)
	if not data or #data == 0 or #data > 6 * 1024 * 1024 or (name:lower():match("%.png$") and not png_whole(data)) then
		return nil, "Not there."
	end
	local ok_u, utils = pcall(require, "utils")
	local b64 = ok_u and type(utils) == "table" and type(utils.base64_encode) == "function" and utils.base64_encode(data) or nil
	return (type(b64) == "string" and #b64 > 0) and b64 or base64.encode(data)
end

-- Every byte that crosses the plugin bridge stays in Steam's memory for good (measured: 49 MB sent = +46 MB in steam.exe, never given back), and a
-- cover is 1 MB. So the UI does not fetch covers as base64: a copy goes to Steam's grid folder under a name no game uses, where Steam's own image
-- server (https://steamloopback.host/customimages/<name>) hands it to an <img>. The copies are deleted again when the studio lets go of them.
local LINK = "gpe_prev_"

local function user_grids(steamid3)
	local out = {}
	local one = tostring(steamid3 or ""):match("^%d+$")
	if one then
		out[1] = millennium.steam_path() .. "/userdata/" .. one .. "/config/grid"
	elseif ok_fs then
		local ok, list = pcall(fs.list, millennium.steam_path() .. "/userdata")
		for _, e in ipairs(ok and type(list) == "table" and list or {}) do
			local id = tostring(e.name)
			if id:match("^%d+$") and id ~= "0" then
				out[#out + 1] = millennium.steam_path() .. "/userdata/" .. id .. "/config/grid"
			end
		end
	end
	return out
end

--- Puts a cover (work file) where Steam's image server can serve it; returns the file name to ask for.
function M.cover_link(steamid3, name)
	if not safe_name(name) or not tostring(steamid3 or ""):match("^%d+$") then
		return nil, "Bad name."
	end
	local dir = user_grids(steamid3)[1]
	local dst = dir .. "/" .. LINK .. name
	if file_size(dst) > 0 then
		return LINK .. name
	end
	local data = read_file(WORK .. "/" .. name)
	if not data or #data == 0 or #data > 6 * 1024 * 1024 or not png_whole(data) then
		return nil, "Not there."
	end
	mkdir(dir)
	if not write_file(dst, data) then
		return nil, "Could not write it."
	end
	return LINK .. name
end

--- Deletes cover copies: the ones for `names` (work file names), or every one of them when `names` is empty. `steamid3` empty = all Steam users.
function M.cover_unlink(steamid3, names)
	local n = 0
	for _, dir in ipairs(user_grids(steamid3)) do
		if type(names) == "table" and #names > 0 then
			for _, name in ipairs(names) do
				if safe_name(name) and os.remove(dir .. "/" .. LINK .. name) then
					n = n + 1
				end
			end
		elseif ok_fs then
			local ok, list = pcall(fs.list, dir)
			for _, e in ipairs(ok and type(list) == "table" and list or {}) do
				local name = tostring(e.name)
				if name:sub(1, #LINK) == LINK and safe_name(name) and os.remove(dir .. "/" .. name) then
					n = n + 1
				end
			end
		end
	end
	return n
end

-- --------------------------------------------------------------------------------------------------------------------------------------
-- saving covers
-- --------------------------------------------------------------------------------------------------------------------------------------

local function clean_filename(s)
	s = tostring(s or ""):gsub("[^\32-\126]", ""):gsub('[<>:"/\\|%?%*]', " "):gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
	return s ~= "" and s:sub(1, 80) or "cover"
end

--- Copies work files into `dest` (an existing folder, or the default exports folder when empty) as single PNGs, or packs them into one zip.
--- entries: array of { file = <work name>, as = <nice name without extension> }. Returns the path written, or nil + a reason.
function M.save(entries, dest, zip_name)
	if type(entries) ~= "table" or #entries == 0 or #entries > 60 then
		return nil, "Nothing to save."
	end
	if dest == nil or dest == "" then
		dest = EXPORTS
	elseif not absolute_path(dest) then
		return nil, "That is not a folder."
	end
	mkdir(dest)
	local used, items = {}, {}
	for _, e in ipairs(entries) do
		if type(e) ~= "table" or not safe_name(e.file) then
			return nil, "Bad entry."
		end
		local data = read_file(WORK .. "/" .. e.file)
		if not data or #data == 0 then
			return nil, "A cover is no longer there. Make it again."
		end
		local base = clean_filename(e.as)
		local ext = tostring(e.file):match("(%.%w+)$") or ".png"
		if ext:lower() == ".img" then
			-- downloaded pictures are named by what they are, not by their name
			ext = data:sub(1, 2) == "\255\216" and ".jpg" or data:sub(1, 2) == "\137P" and ".png" or data:sub(1, 4) == "RIFF" and ".webp" or ".png"
		end
		local nm, k = base, 2
		while used[(nm .. ext):lower()] do
			nm = base .. " (" .. k .. ")"
			k = k + 1
		end
		used[(nm .. ext):lower()] = true
		items[#items + 1] = { name = nm .. ext, data = data }
	end
	if #items == 1 then
		local path = dest .. "/" .. items[1].name
		if not write_file(path, items[1].data) then
			return nil, "Could not write the file there."
		end
		return path
	end
	local stage = WORK .. "/zip_" .. os.time()
	mkdir(stage)
	for _, it in ipairs(items) do
		write_file(stage .. "/" .. it.name, it.data)
	end
	local zname = clean_filename(zip_name or "Stylized covers") .. ".zip"
	local zpath = dest .. "/" .. zname
	os.remove(zpath)
	local tar = (os.getenv("SystemRoot") or "C:\\Windows") .. "\\System32\\tar.exe"
	local ok = hidden_cmd('""' .. tar .. '" -a -c -f "' .. win(zpath) .. '" -C "' .. win(stage) .. '" ."', 120000)
	hidden_cmd('rmdir /s /q "' .. win(stage) .. '" 2>nul', 30000)
	if not ok or file_size(zpath) == 0 then
		return nil, "Could not make the zip."
	end
	return zpath
end

-- --------------------------------------------------------------------------------------------------------------------------------------
-- the picture a slot held before a stylized cover replaced it (so Reset can put it back)
-- --------------------------------------------------------------------------------------------------------------------------------------

local function orig_stem(appid, slot)
	return ORIG .. "/" .. string.format("%d", appid) .. "_" .. tostring(slot):gsub("[^%w]", "")
end

--- Keeps a copy of the custom picture now in `slot` (only when none is kept yet). Returns true when a picture is kept now.
function M.stash(steamid3, appid, slot)
	local st = artwork.state(steamid3, appid)
	local file = st[slot]
	local stem = orig_stem(appid, slot)
	if ok_fs then
		local ok, list = pcall(fs.list, ORIG)
		if ok and type(list) == "table" then
			for _, e in ipairs(list) do
				if tostring(e.name):find(stem:match("([^/]+)$") .. ".", 1, true) == 1 then
					return true
				end
			end
		end
	end
	if not file or not file:match("^[%w_%-%.]+$") then
		return false
	end
	local ext = file:match("%.(%w+)$") or "png"
	local data = read_file(millennium.steam_path() .. "/userdata/" .. steamid3 .. "/config/grid/" .. file)
	if not data or #data == 0 then
		return false
	end
	-- a cover the Stylizer made carries this note (frontend/stylizer.ts markMade): it is never the user's original
	if data:find("gpe-stylized", 1, true) then
		return false
	end
	mkdir(ORIG)
	return write_file(stem .. "." .. ext, data)
end

--- The kept picture as base64 + type, or nil when none. `drop` deletes it afterwards.
function M.unstash(appid, slot, drop)
	local stem = orig_stem(appid, slot)
	if not ok_fs then
		return nil
	end
	local ok, list = pcall(fs.list, ORIG)
	if not ok or type(list) ~= "table" then
		return nil
	end
	local prefix = stem:match("([^/]+)$") .. "."
	for _, e in ipairs(list) do
		local name = tostring(e.name)
		if name:sub(1, #prefix) == prefix then
			local path = ORIG .. "/" .. name
			local data = read_file(path)
			if drop then
				os.remove(path)
			end
			if data and #data > 0 then
				local ok_u, utils = pcall(require, "utils")
				local b64 = ok_u and type(utils) == "table" and type(utils.base64_encode) == "function" and utils.base64_encode(data) or nil
				return { b64 = (type(b64) == "string" and #b64 > 0) and b64 or base64.encode(data), ext = name:match("%.(%w+)$") or "png" }
			end
		end
	end
	return nil
end

--- A stylized cover was replaced for good: the picture kept for "Reset" moves to art_originals, so a later cover keeps the right one.
function M.stash_retire(appid, slot)
	if not ok_fs then
		return false
	end
	local ok, list = pcall(fs.list, ORIG)
	if not ok or type(list) ~= "table" then
		return true -- nothing was ever kept
	end
	local prefix = orig_stem(appid, slot):match("([^/]+)$") .. "."
	for _, e in ipairs(list) do
		local n = tostring(e.name)
		if n:sub(1, #prefix) == prefix then
			local data = read_file(ORIG .. "/" .. n)
			local dir = require("paths").data("art_originals")
			mkdir(dir)
			local to = dir .. "/stylizer-" .. n:gsub("(%.%w+)$", "-" .. os.date("%Y%m%d-%H%M%S") .. "%1")
			if not data or #data == 0 or not write_file(to, data) then
				return false
			end
			os.remove(ORIG .. "/" .. n)
		end
	end
	return true
end

--- Copies the kept picture of a slot into the work folder under `name`: the picture a stylized cover was made from, when that was the user's own custom art.
function M.stash_copy(appid, slot, name)
	if not safe_name(name) then
		return nil, "Bad name."
	end
	if not ok_fs then
		return nil, "No file access."
	end
	local ok, list = pcall(fs.list, ORIG)
	if not ok or type(list) ~= "table" then
		return nil, "Nothing kept."
	end
	local prefix = orig_stem(appid, slot):match("([^/]+)$") .. "."
	for _, e in ipairs(list) do
		local n = tostring(e.name)
		if n:sub(1, #prefix) == prefix then
			local data = read_file(ORIG .. "/" .. n)
			if data and #data > 0 then
				mkdir(WORK)
				if write_file(WORK .. "/" .. name, data) then
					return name
				end
			end
		end
	end
	return nil, "Nothing kept."
end

--- Size in bytes of the draft covers and downloaded pictures in the work folder.
function M.drafts_size()
	local total = 0
	if ok_fs then
		local ok, list = pcall(fs.list, WORK)
		if ok and type(list) == "table" then
			for _, e in ipairs(list) do
				total = total + file_size(WORK .. "/" .. tostring(e.name))
			end
		end
	end
	return total
end


-- --------------------------------------------------------------------------------------------------------------------------------------
-- saved pictures and covers (the art studio's "Saved" view): kept per game in <plugin>/studio_saved/<appid>/
--   index.json  : { v = 1, items = [ the entries the UI made: id, kind ("pic" | "cover"), slot, label, at, ... ], name? }
--   A game browsed in "Browse SteamGridDB" that is not in the library keeps its bookmarks under g<SteamGridDB game id>/ with the game's `name`;
--   they move to the game's own folder when the studio is opened for it later (saved_adopt). The g prefix keeps them apart from appids.
--   <id>.png    : for a cover, the PNG itself (a downloaded SteamGridDB picture is only remembered by its address)
-- --------------------------------------------------------------------------------------------------------------------------------------

local SAVED = paths.data("studio_saved")
local SAVED_MAX = 300

local function saved_dir(appid)
	local s = tostring(appid or "")
	local a = s:match("^%d+$") or s:match("^g%d+$")
	return a and (SAVED .. "/" .. a) or nil
end

local function saved_items(dir)
	local idx = read_json(dir .. "/index.json")
	return (idx and type(idx.items) == "table") and idx.items or {}, idx and type(idx.name) == "string" and idx.name or nil
end

local function saved_write(dir, items, name)
	return write_file(dir .. "/index.json", json.encode({ v = 1, items = items, name = name }))
end

--- A title compared loosely: case, marks (TM, R), punctuation, "&" / "and" and Roman / Arabic numbers ("II" / "2") do not count.
local ROMAN = { ii = "2", iii = "3", iv = "4", v = "5", vi = "6", vii = "7", viii = "8", ix = "9", x = "10" }
local function flat_title(s)
	s = " " .. tostring(s or ""):lower():gsub("&", " and ") .. " "
	-- explicit ranges, not %w: a locale may count the bytes of UTF-8 letters as letters
	s = s:gsub("([^a-z0-9])([a-z]+)(%f[^a-z0-9])", function(pre, w, _)
		return pre .. (ROMAN[w] or w)
	end)
	return (s:gsub("[^a-z0-9]", ""))
end

--- Every saved entry of a game, newest first.
function M.saved_list(appid)
	local dir = saved_dir(appid)
	if not dir then
		return {}
	end
	local items = saved_items(dir)
	table.sort(items, function(a, b)
		return (tonumber(a.at) or 0) > (tonumber(b.at) or 0)
	end)
	return items
end

--- Adds (or replaces) an entry. For a cover `work_file` names the PNG in vhs_work that is copied next to the index.
function M.saved_put(appid, entry, work_file)
	local dir = saved_dir(appid)
	if not dir or type(entry) ~= "table" or not safe_name(entry.id) then
		return nil, "Bad entry."
	end
	if entry.kind ~= "pic" and entry.kind ~= "cover" then
		return nil, "Bad entry."
	end
	mkdir(dir)
	if entry.kind == "cover" then
		if not safe_name(work_file) then
			return nil, "Bad file."
		end
		local data = read_file(WORK .. "/" .. work_file)
		if not data or #data == 0 or #data > 8 * 1024 * 1024 then
			return nil, "The cover is no longer there. Make it again."
		end
		if not write_file(dir .. "/" .. entry.id .. ".png", data) then
			return nil, "Could not write the file."
		end
	end
	local items, name = saved_items(dir)
	local out = {}
	if type(entry.forGame) == "string" and entry.forGame ~= "" then
		name = entry.forGame:sub(1, 200)
	end
	entry.forGame = nil
	for _, it in ipairs(items) do
		if type(it) == "table" and it.id ~= entry.id then
			out[#out + 1] = it
		end
	end
	out[#out + 1] = entry
	while #out > SAVED_MAX do
		local oldest, at = 1, math.huge
		for i, it in ipairs(out) do
			if (tonumber(it.at) or 0) < at then
				oldest, at = i, tonumber(it.at) or 0
			end
		end
		local gone = table.remove(out, oldest)
		if gone and gone.kind == "cover" and safe_name(gone.id) then
			pcall(os.remove, dir .. "/" .. gone.id .. ".png")
		end
	end
	if not saved_write(dir, out, name) then
		return nil, "Could not write the list."
	end
	return #out
end

--- Moves the bookmarks made for a game before it was in the library (g<id>/ folders whose name matches one of `names`) into the game's
--- own folder. Returns how many entries moved.
function M.saved_adopt(appid, names)
	local dir = saved_dir(appid)
	if not dir or not tostring(appid):match("^%d+$") or not ok_fs or type(names) ~= "table" then
		return 0
	end
	local want = {}
	for _, n in ipairs(names) do
		local f = flat_title(n)
		if f ~= "" then
			want[f] = true
		end
	end
	local ok, list = pcall(fs.list, SAVED)
	if not ok or type(list) ~= "table" then
		return 0
	end
	local moved = 0
	for _, e in ipairs(list) do
		local key = tostring(e.name or ""):match("^(g%d+)$")
		if key then
			local from = SAVED .. "/" .. key
			local items, name = saved_items(from)
			if name and want[flat_title(name)] then
				mkdir(dir)
				local mine, mname = saved_items(dir)
				local have, lost = {}, false
				for _, it in ipairs(mine) do
					have[it.id] = true
				end
				for _, it in ipairs(items) do
					if type(it) == "table" and safe_name(it.id) and not have[it.id] then
						local fine = true
						if it.kind == "cover" then
							local data = read_file(from .. "/" .. it.id .. ".png")
							fine = data and #data > 0 and write_file(dir .. "/" .. it.id .. ".png", data) or false
						end
						if fine then
							mine[#mine + 1] = it
							moved = moved + 1
						else
							lost = true -- its picture could not be copied: the old folder stays
						end
					end
				end
				if saved_write(dir, mine, mname) and not lost then
					hidden_cmd('rmdir /s /q "' .. win(from) .. '" 2>nul', 15000)
				end
			end
		end
	end
	return moved
end

function M.saved_remove(appid, id)
	local dir = saved_dir(appid)
	if not dir or not safe_name(id) then
		return false
	end
	local out = {}
	for _, it in ipairs(saved_items(dir)) do
		if type(it) == "table" and it.id ~= id then
			out[#out + 1] = it
		end
	end
	pcall(os.remove, dir .. "/" .. id .. ".png")
	if #out == 0 and tostring(appid):match("^g%d+$") then
		-- the last bookmark of a game not in the library: nothing left to carry over
		hidden_cmd('rmdir /s /q "' .. win(dir) .. '" 2>nul', 15000)
		return true
	end
	local _, name = saved_items(dir)
	return saved_write(dir, out, name)
end

--- For Run diagnostics: opens every saved cover by the key of its folder. { games, covers, lost = { "<key>/<id>", ... } }
function M.saved_check()
	local out = { games = 0, covers = 0, lost = {} }
	local ok, list = pcall(fs.list, SAVED)
	for _, e in ipairs(ok and type(list) == "table" and list or {}) do
		local key = tostring(e.name or "")
		local dir = saved_dir(key)
		if dir then
			out.games = out.games + 1
			for _, it in ipairs(saved_items(dir)) do
				if type(it) == "table" and it.kind == "cover" then
					out.covers = out.covers + 1
					local f = safe_name(it.id) and io.open(dir .. "/" .. it.id .. ".png", "rb")
					local head = f and f:read(8)
					if f then
						f:close()
					end
					if head ~= "\137PNG\r\n\26\n" then
						out.lost[#out.lost + 1] = key .. "/" .. tostring(it.id)
					end
				end
			end
		end
	end
	return out
end

--- Copies a saved cover into the work folder (so the normal cover calls can read / apply it) and returns its work name.
function M.saved_open(appid, id)
	local dir = saved_dir(appid)
	if not dir or not safe_name(id) then
		return nil, "Bad entry."
	end
	local data = read_file(dir .. "/" .. id .. ".png")
	if not data or #data == 0 then
		return nil, "The saved file is gone."
	end
	mkdir(WORK)
	local name = "fav_" .. tostring(appid) .. "_" .. id .. ".png"
	if not write_file(WORK .. "/" .. name, data) then
		return nil, "Could not copy the file."
	end
	return name
end

M.EXPORTS = EXPORTS
M.WORK = WORK

return M
