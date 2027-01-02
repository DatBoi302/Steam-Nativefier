--[[
	Calls of the window that need the web, without holding anybody up. Millennium passes ONE backend call at a time, for all plugins together, and waits
	for its answer. So a call that has to wait for the web (web.lua) is set aside: the window gets { gpe_wait = id } at once, asks web_more() now and then
	(rpcQueue.ts), which carries every waiting call on, and fetches what is finished with web_take(id).

	Every function of rpc_functions.lua runs as a coroutine for that; one that never waits returns as before. Calls that use the web take turns (from their
	first request to their end), as they always did, so two of them never renew the same sign-in or write the same file. Pure lookups (FREE) need no turn,
	downloads have a line of their own.

	Nothing is set aside inside a diag_* call (they switch the whole plugin into a test state) nor below a Lua callback that cannot wait (table.sort, gsub):
	there the request is waited for, up to its time limit.
]]

local M = { set_aside = 0, blocked = {}, held = {} } -- held: per call { n, total, max } ms in which nobody else was answered

local FREE = {}
for _, n in ipairs({ "get_player_count", "get_app_news", "get_app_reviews", "get_latest_build", "get_app_info", "get_steam_stats", "store_details", "sgdb_call", "sgdb_public", "web_state" }) do
	FREE[n] = true
end
local LINE = { emu_download_release = "download", steamless_download = "download", updates_plugin_prepare = "download", homebrew_package = "download" }
local KEEP_S = 120 -- a finished answer nobody fetches (the window was reloaded)

local jobs, next_id = {}, 0
local holder = {} -- line -> the job whose turn it is
local current -- the job that runs right now
local depth = 0

local function finish(job)
	for line, j in pairs(holder) do
		if j == job then
			holder[line] = nil
		end
	end
end

local function step(job)
	local was, t0 = current, os.clock()
	current, depth = job, depth + 1
	local ok, r = coroutine.resume(job.co, unpack(job.args, 1, job.n))
	job.args, job.n = {}, 0
	current, depth = was, depth - 1
	local ms, h = (os.clock() - t0) * 1000, M.held[job.name] or { n = 0, total = 0, max = 0 }
	M.held[job.name] = h
	h.n, h.total, h.max = h.n + 1, h.total + ms, math.max(h.max, ms)
	if coroutine.status(job.co) == "dead" then
		job.done, job.ok, job.r, job.at = true, ok, r, os.time()
		finish(job)
	end
end

local function answer(job)
	if job.ok then
		return job.r
	end
	error(type(job.r) == "string" and job.r or tostring(job.r), 0)
end

--- True when the code that asks can be set aside.
local function movable()
	return current ~= nil and coroutine.running() == current.co
end

--- Lets others go on until `ready` has something to say. -> false when that is not possible here: the caller waits by itself.
function M.wait(ready)
	if not movable() then
		M.blocked["(" .. tostring(current and current.name or "?") .. ")"] = true
		return false
	end
	current.ready = ready
	if not pcall(coroutine.yield) then
		M.blocked[current.name] = true
		return false
	end
	return true
end

--- Waits for this call's turn at the web (once per call; free calls have none).
function M.turn()
	local job = current
	if not job or FREE[job.name] then
		return
	end
	local line = LINE[job.name] or "web"
	while holder[line] and holder[line] ~= job do
		if not M.wait(function()
			return holder[line] == nil
		end) then
			return
		end
	end
	holder[line] = job
end

--- Every call that can go on goes on. -> the ids that are finished
function M.more()
	local done, t, ids = {}, os.time(), {}
	for id in pairs(jobs) do
		ids[#ids + 1] = id
	end
	table.sort(ids)
	for _, id in ipairs(ids) do
		local job = jobs[id]
		if not job.done then
			local ok, go = pcall(job.ready)
			if not ok or go then
				step(job)
			end
		end
		if job.done then
			if t - job.at > KEEP_S then
				jobs[id] = nil
			else
				done[#done + 1] = id
			end
		end
	end
	return done
end

function M.take(id)
	local job = jobs[tonumber(id) or -1]
	if not job or not job.done then
		error("no such call", 0)
	end
	jobs[job.id] = nil
	return answer(job)
end

function M.state()
	local n = 0
	for _, j in pairs(jobs) do
		n = n + (j.done and 0 or 1)
	end
	local b = {}
	for k in pairs(M.blocked) do
		b[#b + 1] = k
	end
	local top = {}
	for k, h in pairs(M.held) do
		top[#top + 1] = { name = k, n = h.n, total = math.floor(h.total), max = math.floor(h.max) }
	end
	table.sort(top, function(x, y)
		return x.total > y.total
	end)
	for i = #top, 26, -1 do
		top[i] = nil
	end
	return { waiting = n, set_aside = M.set_aside, blocked = table.concat(b, " "), held = top }
end

local function wrap(name, f)
	return function(...)
		if depth > 0 or M.off then
			return f(...) -- asked by another of our own functions
		end
		local job = { name = name, co = coroutine.create(f), args = { ... }, n = select("#", ...) }
		step(job)
		if job.done then
			return answer(job)
		end
		next_id = next_id + 1
		job.id = next_id
		jobs[next_id] = job
		M.set_aside = M.set_aside + 1
		return '{"gpe_wait":' .. next_id .. "}"
	end
end

local function still(f)
	return function(...)
		depth = depth + 1
		local r = { pcall(f, ...) }
		depth = depth - 1
		if not r[1] then
			error(r[2], 0)
		end
		return r[2]
	end
end

--- Puts the functions `load` adds to the globals behind the above.
function M.adopt(load)
	local had = {}
	for k in pairs(_G) do
		had[k] = true
	end
	load()
	local new = {}
	for k, v in pairs(_G) do
		if not had[k] and type(v) == "function" and type(k) == "string" then
			new[k] = v
		end
	end
	for k, v in pairs(new) do
		if k ~= "web_more" and k ~= "web_take" then
			rawset(_G, k, k:match("^diag_") and still(v) or wrap(k, v))
		end
	end
end

return M
