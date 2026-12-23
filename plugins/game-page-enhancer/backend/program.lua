--[[
	program.lua: a separate free program the plugin can fetch when it is wanted (legendary for Epic, comet for GOG): one file from its official
	release, downloaded by the helper, and used only while its size and SHA-256 are the ones written here.
]]

local M = {}

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
end

--- def: { id, url, exe (file name), version, size, sha256, license }
function M.new(def)
	local paths = require("paths")
	local P = { def = def }
	local function sh()
		return require("itch").shared
	end
	local function dir()
		return win(paths.tool(def.id))
	end
	local function mkdir(p)
		local ok, fs = pcall(require, "fs")
		if ok then
			pcall(fs.create_directories, p)
		end
	end
	function P.path()
		return dir() .. "\\" .. def.exe
	end
	function P.present()
		if paths.pretend_fresh() then
			return false
		end
		local f = io.open(P.path(), "rb")
		local size = f and f:seek("end")
		if f then
			f:close()
		end
		local stamp = size == def.size and sh().read(P.path() .. ".sha256")
		return stamp and stamp:lower():gsub("%s", "") == def.sha256 or false
	end
	function P.start()
		if P.present() then
			return { ok = true, present = true }
		end
		local s = sh()
		if s.running(s.status_of(def.id)) then
			return { ok = true }
		end
		local helper = s.helper()
		if not helper then
			return { ok = false, error = "the download helper could not be made" }
		end
		mkdir(paths.data("downloads"))
		mkdir(dir())
		os.remove(s.file_of(def.id, "status"))
		os.remove(s.file_of(def.id, "cancel"))
		local sealed = require("accounts").seal(table.concat({
			"kind=module", "url=" .. def.url, "file=" .. P.path(), "size=" .. def.size, "sha256=" .. def.sha256,
			"status=" .. s.file_of(def.id, "status"), "cancel=" .. s.file_of(def.id, "cancel"),
		}, "\n"))
		if not sealed or not s.write(s.file_of(def.id, "job"), sealed) then
			return { ok = false, error = "could not prepare the download" }
		end
		if not require("proc").spawn_hidden('"' .. win(helper) .. '" "' .. s.file_of(def.id, "job") .. '"') then
			os.remove(s.file_of(def.id, "job"))
			return { ok = false, error = "the download helper did not start" }
		end
		return { ok = true }
	end
	--- { state = "idle" | "downloading" | "done" | "error" | "cancelled", done, total, error? }
	function P.state()
		local s = sh().status_of(def.id)
		if P.present() and not (s and sh().running(s)) then
			return { state = "done", done = def.size, total = def.size }
		end
		if not s then
			return { state = "idle", done = 0, total = def.size }
		end
		local out = { state = s.state, done = tonumber(s.done) or 0, total = tonumber(s.total) or def.size, error = s.error ~= "" and s.error or nil }
		if out.state == "downloading" and os.time() - (tonumber(s.at) or 0) > 30 then
			out.state, out.error = "error", "the download was interrupted"
		end
		if out.state == "done" and not P.present() then
			out.state, out.error = "error", "the program is not usable after the download"
		end
		return out
	end
	function P.cancel()
		sh().write(sh().file_of(def.id, "cancel"), "1")
		return { ok = true }
	end
	return P
end

return M
