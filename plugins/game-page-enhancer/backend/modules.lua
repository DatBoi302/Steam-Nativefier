--[[
	The optional downloads ("modules") in one list, for the Modules card in settings: what each one is, whether it is on disk, how
	big it is, and a Remove that deletes ONLY that module's program folders.

	Data safety: every module names the exact folders it may delete (OWN below), never a prefix. `vhs*` would also match vhs_orig
	(the user's own pictures that a cover replaced) and vhs_exports; studio_saved, emulator_snapshots, emulator_backups.json,
	custom_sounds, achievement_data and every *.json store belong to the user and are in no list. Games that already use the
	emulator keep working: the DLL was copied into the game folder, and its backup + Undo live in the game folder and in
	emulator_backups.json.

	Pretend fresh (paths.pretend_fresh): a marker file that makes every module report "not installed". It lets the owner see the
	plugin as a new user does without moving or deleting anything.
]]

local paths = require("paths")
local proc = require("proc")
local disksize = require("disksize")
local vhs = require("vhs")
local releases = require("release")
local emulators = require("emulators")
local ok_fs, fs = pcall(require, "fs")

local M = {}

--- Program folders each module may delete. Nothing else is ever removed.
local OWN = {
	gbe = { "gbe_fork" },
	steamless = { "steamless" },
	comet = { "comet" },
	legendary = { "legendary" }, -- the program only: its config folder (which games it installed) is the user's data and stays
}

local function win(p)
	return (p:gsub("/", "\\"))
end

local function is_dir(p)
	if not ok_fs then
		return false
	end
	local ok, d = pcall(fs.is_directory, p)
	return ok and d and true or false
end

--- Bytes on disk of a folder (a few slices; nil when it is not there or too big to finish quickly).
local function size_of(p)
	if not is_dir(p) then
		return nil
	end
	for i = 1, 25 do
		local r = disksize.measure(p, i == 1)
		if not r then
			return nil
		end
		if r.done then
			return r.bytes
		end
	end
	return nil
end

--- The newest downloaded gbe_fork release folder (its tag), or nil.
local function gbe_tag()
	if not ok_fs or not is_dir(paths.tool("gbe_fork")) then
		return nil
	end
	local ok, entries = pcall(fs.list, paths.tool("gbe_fork"))
	if not ok or type(entries) ~= "table" then
		return nil
	end
	local best
	for _, e in ipairs(entries) do
		local tag = e.is_directory and (e.path:match("[/\\]([^/\\]+)$")) or nil
		if tag and emulators.release_ready(tag) and (not best or releases.newer(tag, best)) then
			best = tag
		end
	end
	return best
end

M.gbe_tag = gbe_tag

local function gbe_dl()
	local r = emulators.cached_release and emulators.cached_release()
	return r and r.asset and r.asset.size and r.asset.size > 0 and r.asset.size or nil
end

function M.list()
	local fresh = paths.pretend_fresh()
	local st = vhs.status()
	local tag = gbe_tag()
	local epic_mod = require("epic").module()
	local comet_mod = require("comet").module()
	return {
		pretend_fresh = fresh,
		modules = {
			{
				id = "stylizer",
				installed = st.installed and true or false,
				version = st.version,
				bytes = st.installed and (st.bytes or size_of(paths.tool("vhs"))) or nil,
				-- the published package: download and on-disk size, straight from its release manifest
				download = st.release and st.release.size or nil,
				unpacked = st.release and st.release.unpacked or nil,
			},
			{
				id = "gbe",
				installed = tag ~= nil,
				version = tag,
				bytes = tag and size_of(paths.tool("gbe_fork")) or nil,
				-- the archive of the newest release, when an update check already asked GitHub (never a network call here)
				download = gbe_dl(),
			},
			{
				id = "legendary",
				installed = epic_mod.present,
				version = epic_mod.present and epic_mod.version or nil,
				bytes = epic_mod.present and epic_mod.size or nil,
				download = epic_mod.size,
			},
			{
				id = "comet",
				installed = comet_mod.present,
				version = comet_mod.present and comet_mod.version or nil,
				bytes = comet_mod.present and comet_mod.size or nil,
				download = comet_mod.size,
				need = comet_mod.present and comet_mod.service == "none" or nil, -- games find it only after one Windows permission
				service = comet_mod.service,
			},
			{
				id = "steamless",
				installed = emulators.steamless_ready() and true or false,
				version = "3.1.0.5",
				bytes = emulators.steamless_ready() and size_of(paths.tool("steamless")) or nil,
			},
		},
	}
end

--- Deletes one module's program folders. Returns true when they are gone.
function M.remove(id)
	if paths.pretend_fresh() then
		return false, "Turn off \"pretend no modules\" first: right now nothing is really installed as far as the plugin shows."
	end
	if id == "stylizer" then
		return vhs.remove() and true or false
	end
	local own = OWN[id]
	if not own then
		return false, "Unknown module."
	end
	if id == "steamless" then
		pcall(proc.run_wait, "taskkill.exe /f /im Steamless.CLI.exe", 5000)
	end
	local comspec = os.getenv("ComSpec") or "C:\\Windows\\System32\\cmd.exe"
	for _, name in ipairs(own) do
		local dir = paths.tool(name)
		if is_dir(dir) then
			pcall(proc.run_wait, '"' .. comspec .. '" /c rmdir /s /q "' .. win(dir) .. '"', 60000)
		end
		if is_dir(dir) then
			return false, "Could not delete " .. name .. " (a file in it is in use?)."
		end
	end
	return true
end

function M.set_pretend_fresh(on)
	if on then
		local f = io.open(paths.FRESH_MARKER, "wb")
		if not f then
			return false
		end
		f:write("1")
		f:close()
	else
		os.remove(paths.FRESH_MARKER)
	end
	return paths.pretend_fresh() == (on and true or false)
end

return M
