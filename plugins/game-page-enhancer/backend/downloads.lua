--[[
	The download queue of the stores: one game at a time, like Steam's own, with pause, resume and an order, kept over a restart of
	Steam or the PC (<data>/downloads.json).

	A job holds what is needed to start it again at any time (store, game, file, folder), never a sign-in or an address: those are asked for
	again at every start (`prepare` of itch.lua / epic.lua). The download itself runs in gpe_fetch.exe (itch.lua), which goes on without Steam.

	phase: "queued" (waits for its turn) | "running" (its helper was started) | "paused" (by the user, or by a problem: `note` says which) |
	"removing" (cancelled, its files are being taken away) | "cancelled". The frontend asks `status` once a second while something is to do;
	that call also starts the next one, so nothing else keeps time here.
]]

local logger = require("logger")

local M = {}

local ACTIVE = { downloading = true, unpacking = true, installing = true, removing = true, verifying = true }
local LOST = 60 -- seconds until a download that lost its connection is tried again
local AWAY = 5 -- the same for one whose drive is not connected (only looked at, nothing is started)
local TRIES = 3 -- a helper that ended without a word is started again this often, unless it got further

local function sh()
	return require("itch").shared
end

local function jobs()
	return sh().jobs()
end

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
end

--- Does its helper still run? It holds this file open for as long as it does, whatever happens to it.
local function alive(appid)
	local gone, _, code = os.remove(sh().file_of(appid, "status.lock"))
	return not gone and code ~= 2
end

--- Is the drive this job goes to not connected?
local function away(job)
	if job.store == "xbox" then -- Windows chooses the drive
		return false
	end
	return not require("disks").info(job.folder or job.root).present
end

local function save(appid, job)
	jobs():set(appid, job)
end

local function drop_files(appid)
	for _, ext in ipairs({ "status", "cancel", "pause", "job" }) do
		os.remove(sh().file_of(appid, ext))
	end
end

--- What the helper reported goes into the job, so it can go on from there.
local function absorb(job, s)
	if not s then
		return
	end
	local done = tonumber(s.done) or 0
	if done > (job.done or 0) then
		job.tries = 0
	end
	if (tonumber(s.total) or 0) > 0 and (done > 0 or (job.done or 0) == 0) then -- a helper that is just starting or ending does not know yet
		job.done, job.total = done, tonumber(s.total)
	end
	job.part = s.part ~= "" and s.part or nil
	job.begun = job.begun or s.begun == "1" or nil
	if s.folder and s.folder ~= "" then
		job.folder, job.created = s.folder, s.created == "1"
	end
end

--- Brings one job up to date with its helper. -> what its helper last wrote while that counts (it runs, or it ended for good)
local function settle(appid, job)
	if job.phase ~= "running" and job.phase ~= "removing" then
		return nil
	end
	local s = sh().status_of(appid)
	local live = alive(appid)
	if s and not ACTIVE[s.state] and s.state ~= "paused" then
		if live then -- it ends within a moment, and may still write its last word: cleared now, that would stay behind
			s.state = job.phase == "removing" and "removing" or "downloading"
		end
		return s
	end
	if live then
		if s and job.phase == "running" then
			absorb(job, s) -- (kept in memory: saved with the next change)
			s.done, s.total = job.done, job.total
		end
		return s or { state = job.phase == "removing" and "removing" or "downloading", done = job.done, total = job.total }
	end
	if not s and os.time() - (job.launched or 0) < 20 then
		return { state = job.phase == "removing" and "removing" or "downloading", done = job.done, total = job.total }
	end
	if job.phase == "removing" then
		return { state = "cancelled", done = 0, total = 0 }
	end
	-- it stopped, and can go on later
	absorb(job, s)
	job.phase = "queued"
	job.note = nil
	if s and s.state == "paused" then
		if s.net == "1" then
			job.note, job.retry_at = "offline", os.time() + LOST
		elseif s.error == "drive" then
			job.note, job.retry_at = "drive", os.time() + AWAY
		elseif s.error and s.error ~= "" then
			job.phase, job.note = "paused", s.error
			logger:warn("[download] " .. tostring(job.store) .. " " .. tostring(job.title) .. ": " .. s.error)
		elseif not job.yield then
			job.phase = "paused"
		end
	else
		job.tries = (job.tries or 0) + 1
		if job.tries > TRIES then
			job.phase, job.note = "paused", "the download was interrupted"
		end
	end
	job.yield = nil
	drop_files(appid)
	save(appid, job)
	if job.cancelled then -- asked for while it was stopping
		M.cancel(appid)
	end
	return nil
end

--- Starts the helper on a job. true | nil, reason
local function launch(appid, job)
	if alive(appid) then
		return nil, "busy"
	end
	local xbox = job.store == "xbox" and require("xbox") -- Windows does that work: a helper of its own, the same files
	local helper, no = (xbox or sh()).helper()
	if not helper then
		return nil, no or "the download helper could not be made"
	end
	local lines, why
	if job.phase == "removing" then
		lines = xbox and xbox.describe(job) or job.store == "epic" and require("epic").describe(job) or {}
		lines[#lines + 1] = "discard=1"
	else
		lines, why = (xbox or require(job.store == "epic" and "epic" or "itch")).prepare(job)
		if not lines then
			return nil, why
		end
	end
	drop_files(appid)
	for _, l in ipairs({
		"root=" .. (job.root and job.root .. "\\" or ""),
		"name=" .. job.title,
		"dest=" .. (job.folder or ""),
		"created=" .. (job.created and "1" or ""),
		"total=" .. string.format("%.0f", job.total or 0),
		"status=" .. sh().file_of(appid, "status"),
		"cancel=" .. sh().file_of(appid, "cancel"),
		"pause=" .. sh().file_of(appid, "pause"),
	}) do
		lines[#lines + 1] = l
	end
	local care = require("care")
	lines[#lines + 1] = "replaced=" .. care.replaced_dir()
	if job.work then
		lines[#lines + 1] = "work=" .. job.work
		lines[#lines + 1] = "install=" .. (job.folder or "")
	end
	if job.store == "itch" or job.store == "gog" then
		lines[#lines + 1] = "list=" .. care.list_file(appid)
		if job.refresh then
			lines[#lines + 1] = "refresh=" .. job.refresh
			lines[#lines + 1] = job.begun and "begun=1" or nil
		end
		if job.update then
			lines[#lines + 1] = "update=" .. job.update
		end
	end
	local sealed = require("accounts").seal(table.concat(lines, "\n"))
	if not sealed or not sh().write(sh().file_of(appid, "job"), sealed) then
		return nil, "could not prepare the download"
	end
	if not require("proc").spawn_hidden('"' .. win(helper) .. '" "' .. sh().file_of(appid, "job") .. '"') then
		os.remove(sh().file_of(appid, "job"))
		return nil, "the download helper did not start"
	end
	if job.phase ~= "removing" then
		job.phase = "running"
	end
	job.launched, job.note, job.retry_at, job.yield = os.time(), nil, nil, nil
	save(appid, job)
	return true
end

--- The jobs in their order: { { appid, job }, ... }
local function list()
	local out = {}
	for appid, job in pairs(jobs().data or {}) do
		if type(job) == "table" and job.phase then
			out[#out + 1] = { appid, job }
		end
	end
	table.sort(out, function(a, b)
		local x, y = a[2].order or 0, b[2].order or 0
		if x ~= y then
			return x < y
		end
		return a[1] < b[1]
	end)
	return out
end

--- The one that is working now (not one that ended): appid, job, its state
local function working()
	for _, e in ipairs(list()) do
		if e[2].phase == "running" then
			local s = settle(e[1], e[2])
			if s and ACTIVE[s.state] or s and s.state == "paused" then
				return e[1], e[2], s.state
			end
		end
	end
end

--- Is a download of this store running now?
function M.busy(store)
	local _, job = working()
	return job ~= nil and job.store == store
end

local function held()
	return jobs().data ~= nil and jobs().data._hold == true
end

local function pump()
	if held() or working() then
		return
	end
	for _, e in ipairs(list()) do
		local appid, job = e[1], e[2]
		if job.phase == "queued" and (job.retry_at or 0) <= os.time() and away(job) then
			job.retry_at = os.time() + AWAY -- the others go on meanwhile
			if job.note ~= "drive" then
				job.note = "drive"
				save(appid, job)
			end
		elseif job.phase == "queued" and (job.retry_at or 0) <= os.time() then
			local ok, why = launch(appid, job)
			if ok or why == "busy" then
				return
			end
			if why == "offline" then
				job.note, job.retry_at = why, os.time() + LOST
				save(appid, job)
				return -- the others would not get further either
			end
			job.phase, job.note = "paused", why
			save(appid, job)
			logger:warn("[download] " .. tostring(job.store) .. " " .. tostring(job.title) .. " did not start: " .. tostring(why))
		end
	end
end

--- Puts a game in the queue (and starts it when nothing else runs). `job`: store, game, title, root and what its `prepare` needs.
--- { ok, queued?, error? }
function M.add(appid, job)
	local have = jobs():get(appid)
	if type(have) == "table" and (have.phase == "removing" or have.cancelled) then
		return { ok = false, error = "the cancelled download is still being taken away. Try again in a moment" }
	end
	if type(have) == "table" and have.phase and have.phase ~= "cancelled" then
		return M.resume(appid)
	end
	jobs():delete("_hold")
	local all = list()
	job.order = #all > 0 and (all[#all][2].order or 0) + 1 or 1
	job.at, job.phase = os.time(), "queued"
	local ok_fs, fs = pcall(require, "fs")
	if ok_fs then
		pcall(fs.create_directories, require("paths").data("downloads"))
	end
	if working() then
		save(appid, job)
		return { ok = true, queued = true }
	end
	local ok, why = launch(appid, job)
	if not ok then
		jobs():delete(appid)
		return { ok = false, error = why }
	end
	return { ok = true }
end

local function known(appid)
	appid = tostring(appid or "")
	local job = appid:match("^%d+$") and jobs():get(appid)
	if type(job) == "table" and job.phase then
		return appid, job
	end
end

--- Stops a download so that it can go on later. Not while it unpacks or installs: that part cannot be interrupted.
function M.pause(appid)
	local id, job = known(appid)
	if not id then
		return { ok = false }
	end
	local s = settle(id, job)
	if job.phase == "running" then
		if s and s.state ~= "downloading" and s.state ~= "verifying" then
			return { ok = s.state == "paused" }
		end
		job.yield = nil
		save(id, job)
		sh().write(sh().file_of(id, "pause"), "1")
	elseif job.phase == "queued" then
		job.phase, job.note, job.retry_at = "paused", nil, nil
		save(id, job)
	end
	return { ok = true }
end

--- For Run diagnostics: what a waiting download to a drive that is not there is told, on a made-up job. "drive" | "started" | "waiting"
function M.probe_drive()
	local letter
	for c in ("QXYZVWJKLMNOPRSTU"):gmatch(".") do
		letter = letter or (not require("disks").info(c .. ":\\x").present and c or nil)
	end
	if not letter then
		return { skipped = true }
	end
	return { away = away({ root = letter .. ":\\Games" }), here = away({ root = win(require("paths").data("downloads")) }) }
end

--- Goes on with a download now; one that runs waits behind it.
function M.resume(appid)
	local id, job = known(appid)
	if not id then
		return { ok = false }
	end
	jobs():delete("_hold")
	local s = settle(id, job)
	if job.phase == "running" then
		if s and ACTIVE[s.state] and not sh().read(sh().file_of(id, "pause")) then
			return { ok = true }
		end
		job.yield = true -- it is just stopping: it starts again as soon as it has
	elseif job.phase ~= "queued" and job.phase ~= "paused" then
		return { ok = false }
	end
	local all = list()
	job.order = (all[1][2].order or 0) - 1
	if job.phase ~= "running" then
		job.phase = "queued"
	end
	job.note, job.retry_at, job.tries = nil, nil, 0
	save(id, job)
	local other, now, state = working()
	if other and other ~= id and (state == "downloading" or state == "verifying") then
		now.yield = true
		save(other, now)
		sh().write(sh().file_of(other, "pause"), "1")
	end
	pump()
	return { ok = true }
end

--- Pauses the whole queue (Steam's own Pause button) or lets it go on: every download keeps its place.
function M.hold(on)
	if not on then
		jobs():delete("_hold")
		pump()
		return { ok = true }
	end
	jobs():set("_hold", true)
	local id, job, state = working()
	if id and state == "downloading" then
		job.yield = true
		save(id, job)
		sh().write(sh().file_of(id, "pause"), "1")
	end
	return { ok = true }
end

--- Moves a waiting download to place `index` of the queue (0 = the one that runs).
function M.move(appid, index)
	local id, job = known(appid)
	index = math.floor(tonumber(index) or -1)
	if not id or index < 0 then
		return { ok = false }
	end
	if index == 0 and not held() then -- (while the whole queue is paused a move only changes the order)
		return M.resume(id)
	end
	if job.phase == "paused" then
		job.phase, job.note = "queued", nil
	end
	local rest = {}
	for _, e in ipairs(list()) do
		if e[1] ~= id and e[2].phase ~= "paused" then
			rest[#rest + 1] = e
		end
	end
	table.insert(rest, math.min(index, #rest) + 1, { id, job })
	for n, e in ipairs(rest) do
		e[2].order = n
		save(e[1], e[2])
	end
	return { ok = true }
end

--- Ends a download and takes away what it made.
function M.cancel(appid)
	local id, job = known(appid)
	if not id then
		return { ok = true }
	end
	settle(id, job)
	if job.phase == "running" then
		job.cancelled = true
		save(id, job)
		sh().write(sh().file_of(id, "cancel"), "1")
		return { ok = true }
	end
	if job.phase == "removing" or job.phase == "cancelled" then
		return { ok = true }
	end
	job.cancelled = nil
	-- files of an installed game were already changed: it can wait, but ends only by going on (unless the game is gone meanwhile)
	if job.begun and (job.refresh or job.work and require("epic").installed()[job.game]) then
		save(id, job)
		return { ok = false, error = "begun" }
	end
	job.phase = (job.folder or job.update or job.store == "xbox") and "removing" or "cancelled" -- (Xbox: it still stands in Windows' own queue)
	save(id, job)
	if job.phase == "removing" then
		local ok, why = launch(id, job)
		if not ok then
			job.phase, job.note = "paused", why
			save(id, job)
			return { ok = false, error = why }
		end
	end
	return { ok = true }
end

--- The frontend has dealt with a finished, failed or cancelled download.
function M.clear(appid)
	appid = tostring(appid or "")
	if appid:match("^%d+$") then
		drop_files(appid)
		jobs():delete(appid)
	end
	return { ok = true }
end

--- Every download not yet cleared: { [appid] = { state, done, total, title, game, store, order, folder?, exe?, error?, note?, part? } }.
--- held: the whole queue is paused. state: "queued" | "paused" | "downloading" | "unpacking" | "installing" | "removing" | "done" | "error" | "cancelled".
function M.status()
	local out = {}
	local hold = held()
	for appid, job in pairs(jobs().data or {}) do
		if type(job) == "table" and not job.phase then
			-- begun by a version without the queue: it finishes, but cannot be gone on with
			local s = sh().status_of(appid)
			local ended = s and not ACTIVE[s.state]
			if s and (ended or alive(appid) or os.time() - (tonumber(s.at) or 0) < 30) then
				out[appid] = s
			else
				out[appid] = { state = "error", error = "the download was interrupted" }
			end
		elseif type(job) == "table" then
			out[appid] = settle(appid, job) or (job.phase == "cancelled" and { state = "cancelled" }) or false
		end
	end
	pump()
	for appid, s in pairs(out) do
		local job = jobs():get(appid)
		local e = { state = job.phase or "downloading", done = job.done or 0, total = job.total or 0, title = job.title, game = job.game, store = job.store, order = job.order, error = job.note, part = job.part, work = job.work or (job.update or job.refresh) and "update" or nil, begun = job.begun }
		if s then
			e.state, e.done, e.total = s.state, tonumber(s.done) or 0, tonumber(s.total) or 0
			e.folder = s.folder ~= "" and s.folder or nil
			e.error = s.error ~= "" and s.error or nil
			e.note = s.note ~= "" and s.note or nil
			e.part = s.part ~= "" and s.part or nil
			e.found = s.found ~= "" and s.found or nil
			e.code = s.code ~= "" and s.code or nil
		elseif hold and job.phase == "queued" then
			e.state, e.held = "paused", true
		elseif job.phase == "running" then
			e.state = "downloading" -- started by this very call
		end
		if e.state == "paused" and s then
			e.state = "downloading" -- it says so just before it ends
		end
		if e.state == "done" and e.folder and job.store ~= "gog" and job.store ~= "epic" and job.store ~= "xbox" then
			local importer = require("importer")
			local ok, exe = pcall(importer.pick_program, s.programs, e.folder, job.title)
			if not ok or not exe then
				ok, exe = pcall(importer.main_exe, e.folder, job.title) -- a download an older helper finished
			end
			e.exe = ok and exe or nil
			e.programs = job.update and s.programs or nil
			if not e.exe then
				logger:warn("[download] itch " .. tostring(job.title) .. ": no program to start among: " .. tostring(s.programs):sub(1, 300))
			end
		end
		if e.state == "done" then
			pcall(function() require("care").installed(appid, job, e.folder, s and s.way) end) -- which version it is
		end
		if e.state == "done" and job.store == "gog" and e.folder then
			pcall(function() require("cloudsync").installed(job.game, e.folder) end) -- proof for later that this copy came from GOG
		end
		if e.state == "done" and job.store == "epic" then
			pcall(require("stores").records, 0) -- legendary's list of installed games changed just now
		end
		if e.state == "error" then
			logger:warn("[download] " .. tostring(job.store or "itch") .. " " .. tostring(job.title) .. ": " .. tostring(e.error))
		end
		out[appid] = e
	end
	return out
end

return M
