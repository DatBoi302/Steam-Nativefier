--[[
	comet.lua: GOG achievements for people without GOG Galaxy. A GOG game reports an unlock to Galaxy's service on this PC and to nobody else;
	comet (a separate free program, downloaded when wanted) stands in for that service while a game runs and passes unlocks on to the account.
	gpe_store.exe (importer.lua) starts it with a GOG game and ends it afterwards; it finds everything in comet.ini beside itself.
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
	local want = opts:get("direct", false) == true and "direct=1\n" or ""
	if prog.present() then
		want = want .. "exe=" .. prog.path() .. "\nsignin=" .. win(require("accounts").vault("gog")) .. "\ndata=" .. win(paths.data("comet_data")) .. "\n"
	end
	local p, sh = la .. "\\Steam Nativefier\\comet.ini", require("itch").shared
	if (sh.read(p) or "") ~= want then
		pcall(function() require("fs").create_directories(la .. "\\Steam Nativefier") end)
		sh.write(p, want)
	end
end

--- { present, version, size, license, signedIn, galaxy }
function M.module()
	point()
	local d = prog.def
	return { present = prog.present(), version = d.version, size = d.size, license = d.license, signedIn = require("accounts").account_id("gog") ~= nil,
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
function M.module_state()
	local s = prog.state()
	if s.state == "done" then
		point()
	end
	return s
end

--- Run diagnostics: does the launcher's file say what is really here? { present, direct, bad = [...] }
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
	if loose or not require("importer").refresh_launcher(true) then
		bad[#bad + 1] = "the store launcher on this PC is an older one"
	end
	return { ok = #bad == 0, present = prog.present(), direct = opts:get("direct", false) == true, bad = bad }
end

return M
