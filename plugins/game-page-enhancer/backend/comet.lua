--[[
	comet.lua: GOG achievements for people without GOG Galaxy. A GOG game reports an unlock to Galaxy's service on this PC and to nobody else;
	comet (a separate free program, downloaded when wanted) stands in for that service while a game runs and passes unlocks on to the account.
	gpe_store.exe (importer.lua) starts it with a GOG game and ends it afterwards; it finds everything in comet.ini beside itself.
	A game asks only while Windows has Galaxy's service "GalaxyCommunication" (stopped is fine). Where Galaxy is not installed, gpe_store.exe
	registers a stand-in of that name: the one Windows question of this module.
]]

local paths = require("paths")

local M = {}

local prog = require("program").new({
	id = "comet",
	exe = "comet.exe",
	version = "0.4.1",
	url = "https://github.com/imLinguin/comet/releases/download/v0.4.1/comet-x86_64-pc-windows-msvc.exe",
	size = 13716480,
	sha256 = "35c8b1a7d82b9a03839bca9238ed1e68d1c2718ebeb1a0530b26c5f89885b876",
	license = "Apache-2.0",
})

local function win(p)
	return (tostring(p or ""):gsub("/", "\\"))
end

local opts = require("store").new(paths.data("gog_options.json")) -- { direct = start GOG games without Galaxy, also where it is installed }

--- Tells the launcher where comet, the sign-in and a folder for comet's own files are. Without the module the file is empty: nothing is started.
local function point()
	local la = os.getenv("LOCALAPPDATA")
	if not la then
		return
	end
	local own = {}
	local want = opts:get("direct", false) == true and "direct=1\n" or ""
	if prog.present() then
		want = want .. "exe=" .. prog.path() .. "\nsignin=" .. win(require("accounts").vault("gog")) .. "\ndata=" .. win(paths.data("comet_data")) .. "\n"
	end
	for id, folder in pairs(require("care").gog_ours()) do
		own[#own + 1] = "own." .. id .. "=" .. folder .. "\n"
	end
	table.sort(own)
	want = want .. table.concat(own)
	local p, sh = la .. "\\Steam Nativefier\\comet.ini", require("itch").shared
	if (sh.read(p) or "") ~= want then
		pcall(function() require("fs").create_directories(la .. "\\Steam Nativefier") end)
		sh.write(p, want)
	end
end

M.point = point -- (care.lua: a GOG game was installed from here)

local SERVICE = "GalaxyCommunication"

--- Whose service it is: "galaxy" (somebody else's), "ours", "none", or nil when Windows did not say.
function M.service()
	local ok, ffi = pcall(require, "ffi")
	if not ok then
		return nil
	end
	pcall(ffi.cdef, "long RegGetValueA(void* root, const char* key, const char* name, unsigned long flags, unsigned long* type, void* data, unsigned long* size);")
	local done, r = pcall(function()
		local buf, size = ffi.new("char[1024]"), ffi.new("unsigned long[1]", 1024)
		local rc = ffi.load("advapi32").RegGetValueA(ffi.cast("void*", ffi.cast("intptr_t", -2147483646)), "SYSTEM\\CurrentControlSet\\Services\\" .. SERVICE,
			"ImagePath", 0x10000006, nil, buf, size) -- HKEY_LOCAL_MACHINE; text, not expanded
		if rc == 2 then
			return "none"
		end
		return rc == 0 and (ffi.string(buf):lower():find("steam nativefier", 1, true) and "ours" or "galaxy") or nil
	end)
	return done and r or nil
end

local function tool(what)
	local exe, err = require("importer").launcher()
	if not exe then
		return { ok = false, error = err }
	end
	os.remove((exe:gsub("gpe_store%.exe$", "comet-service.txt")))
	return { ok = require("proc").spawn_hidden('"' .. exe .. '" comet ' .. what) and true or false }
end

--- Registers / removes the stand-in; Windows asks. The outcome comes from service_state.
function M.service_on()
	return tool("on")
end
function M.service_off()
	return tool("off")
end
--- { state = "working" | "done" | "declined" | "error", code }
function M.service_state()
	local code = tonumber(require("itch").shared.read(os.getenv("LOCALAPPDATA") .. "\\Steam Nativefier\\comet-service.txt") or "")
	return { state = not code and "working" or code == 0 and "done" or code == 1223 and "declined" or "error", code = code, service = M.service() }
end
--- Fetches GOG's library files now, so the first game does not have to wait for them.
function M.ready()
	point()
	return tool("ready")
end

--- { present, version, size, license, signedIn, galaxy, service }
function M.module()
	point()
	local d = prog.def
	return { present = prog.present(), version = d.version, size = d.size, license = d.license, service = M.service(), signedIn = require("accounts").account_id("gog") ~= nil,
		galaxy = require("galaxy").present() and true or false }
end
M.module_start = prog.start

--- The switch "Start GOG games without GOG Galaxy".
function M.direct(on)
	if (opts:get("direct", false) == true) ~= on then
		opts:set("direct", on)
	end
	point()
	require("importer").refresh_launcher() -- also at every start of the plugin (epicAchievements.ts)
	return { ok = true, direct = on }
end
--- Do GOG games start without Galaxy although it is installed? Then it does not sync their saves either (cloudsync.lua).
function M.is_direct()
	return opts:get("direct", false) == true
end
function M.module_state()
	local s = prog.state()
	if s.state == "done" then
		point()
	end
	return s
end

--- Run diagnostics: does the launcher's file say what is really here, and can a game find Comet? { present, direct, service, bad = [...] }
function M.check(loose)
	local bad, sh = {}, require("itch").shared
	local text = sh.read((os.getenv("LOCALAPPDATA") or "") .. "\\Steam Nativefier\\comet.ini") or ""
	if loose then
		text = "exe=Q:\\gone.exe\ndirect=1\n"
	end
	local exe = text:match("exe=([^\r\n]+)")
	if exe and not sh.read(exe) then
		bad[#bad + 1] = "the launcher looks for Comet where it is not"
	elseif prog.present() and not exe then
		bad[#bad + 1] = "Comet is installed, but the launcher does not know"
	end
	if prog.present() and require("release").sha256(prog.path()) ~= prog.def.sha256 then
		bad[#bad + 1] = "Comet's file is not the one that was downloaded"
	end
	if (text:find("direct=1", 1, true) ~= nil) ~= (opts:get("direct", false) == true) then
		bad[#bad + 1] = "the launcher does not follow the switch"
	end
	for id, folder in pairs(loose and { ["1"] = "Q:\\Gone" } or require("care").gog_ours()) do
		if not text:find("own." .. id .. "=" .. folder, 1, true) then
			bad[#bad + 1] = "a GOG game installed from here would start through GOG Galaxy"
		end
	end
	local service = M.service()
	if loose then
		service = "none"
	end
	if not service then
		bad[#bad + 1] = "Windows did not say whether the service games look for is there"
	elseif (prog.present() or loose) and service == "none" then
		bad[#bad + 1] = "games cannot find Comet: the Windows permission for it is missing (Settings, Modules, Allow)"
	elseif service == "ours" and not prog.present() then
		bad[#bad + 1] = "the service for Comet is left although Comet is removed"
	elseif service == "ours" and require("galaxy").present() then
		bad[#bad + 1] = "GOG Galaxy is installed as well and needs the service for itself: remove Comet, then let Galaxy repair itself"
	end
	if loose or not require("importer").refresh_launcher(true) then
		bad[#bad + 1] = "the store launcher on this PC is an older one"
	end
	return { ok = #bad == 0, present = prog.present(), direct = opts:get("direct", false) == true, service = service, bad = bad }
end

return M
