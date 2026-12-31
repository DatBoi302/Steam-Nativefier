--[[
	The unlock files of achievement emulators: text in, { state = { [id] = false | unix time (0 = unknown) }, count, progress } out, or nil.
	Nothing here touches the disk; where the files are is achievements.lua's part.

	An unlock once shown is kept for good, so a doubtful line counts as locked. One trap, seen in real files: CODEX and RUNE write a list
	[SteamAchievements] that also names achievements with progress only. It proves nothing and is left out.

	  JSON         { "ID": { "earned": true, "earned_time": 1687334678, "progress": 3, "max_progress": 10 } }     the open-source emulators
	  INI          [ID] Achieved=1 UnlockTime=...  (names differ: achieved, HaveAchieved, timestamp ...)            CODEX, RUNE, OnlineFix, ALI213, CreamAPI
	  INI, hex     [ID] State=0100000001 Time=D042E4645A  (little-endian, with or without a check byte at the end)   Reloaded, 3DM
	  INI, tables  [State] ID=0101, [Time] ID=hex;  or [Achievements] ID=1, [AchievementsUnlockTimes] ID=...          older 3DM; HOODLUM
	  INI, lines   [Achievements] ID=1@ID@ID@0@100@0@0@1722553980                                                    SKIDROW
	  INI, braces  [ACHIEVEMENTS] "ID" = {unlocked = true, time = 1722553980}                                        TENOKE
	  INI, list    [Steam] ACH001 = ID                                                                              3DM without sections
	  lines        ID 1 1722553980                                                                                  Razor1911
]]

local json = require("json")

local M = {}

local function truthy(v)
	if v == nil then
		return false
	end
	v = tostring(v):lower()
	return v == "1" or v == "true" or v == "yes"
end

--- The first four bytes of a hex text, lowest first ("0100000001" -> 1).
local function hex32(v)
	local a, b, c, d = tostring(v or ""):match("^(%x%x)(%x%x)(%x%x)(%x%x)")
	return a and tonumber(d .. c .. b .. a, 16) or nil
end

--- A unix time, or 0 when the text is none. CreamAPI leaves the last three digits out.
local function time_of(v)
	local t = tonumber(v) or 0
	if t ~= t or t < 0 then
		return 0
	end
	return t >= 1e6 and t < 1e7 and t * 1000 or t
end

--- The first of these names a table has a value for.
local function pick(t, ...)
	for _, k in ipairs({ ... }) do
		if t[k] ~= nil and t[k] ~= "" then
			return t[k]
		end
	end
	return nil
end

local function result(state, progress)
	local count = 0
	for _ in pairs(state) do
		count = count + 1
	end
	return count > 0 and { state = state, count = count, progress = progress or {} } or nil
end

function M.json(text)
	local ok, data = pcall(json.decode, text)
	if not ok or type(data) ~= "table" then
		return nil
	end
	local state, progress = {}, {}
	for id, v in pairs(data) do
		if type(v) == "table" then
			local cur, max = tonumber(v.progress or v.CurProgress), tonumber(v.max_progress or v.MaxProgress)
			if max and max > 0 then
				progress[id] = { cur = cur or 0, max = max }
			end
			local earned = pick(v, "earned", "Earned", "Achieved", "achieved", "unlocked", "Unlocked")
			local t = pick(v, "earned_time", "UnlockTime", "unlock_time", "unlocktime", "timestamp", "Time", "TimeUnlocked")
			state[id] = truthy(earned) and time_of(t) or false
		end
	end
	return result(state, progress)
end

--- Sections in the order of the file: { name, at = { [name in lower case] = value }, lines = { { id, value } } }.
local function sections(text)
	local out, by, cur = {}, {}, nil
	for line in text:gmatch("[^\r\n]+") do
		local name = line:match("^%s*%[(.-)%]%s*$")
		if name then
			cur = by[name]
			if not cur then
				cur = { name = name, at = {}, lines = {} }
				by[name] = cur
				out[#out + 1] = cur
			end
		elseif cur and not line:match("^%s*[;#]") then
			local k, v = line:match("^%s*([^=]-)%s*=%s*(.-)%s*$")
			if k and k ~= "" then
				cur.at[k:lower()] = v
				cur.lines[#cur.lines + 1] = { (k:gsub('^"(.*)"$', "%1")), v }
			end
		end
	end
	return out
end

local NO_ID = { steamachievements = true, steam = true, steam64 = true, settings = true, achievements = true, achievementsunlocktimes = true }

function M.ini(text)
	local all = sections(text)
	if #all == 0 then
		return nil
	end
	local by, state, progress = {}, {}, {}
	for _, s in ipairs(all) do
		by[s.name:lower()] = s
	end

	-- one section holds them all
	local times = by.achievementsunlocktimes
	for _, l in ipairs(by.achievements and by.achievements.lines or {}) do
		local id, v = l[1], l[2]
		if v:match("^%d+@") then
			state[id] = v:match("^1@") and time_of(v:match("@(%d+)$")) or false
		elseif v:match("^{") then
			state[id] = v:lower():match("unlocked%s*=%s*true") and time_of(v:lower():match("time%s*=%s*(%d+)")) or false
		elseif times then
			state[id] = truthy(v) and time_of(times.at[id:lower()]) or false
		end
	end
	local tables = by.state and by.time and by.state.lines[1] and by.state.lines[1][2]:match("^%x%x%x%x$")
	if tables then
		for _, l in ipairs(by.state.lines) do
			state[l[1]] = l[2] == "0101" and time_of(hex32(by.time.at[l[1]:lower()])) or false
		end
	end

	-- a section for each
	local own = {}
	for _, s in ipairs(all) do
		local low, t = s.name:lower(), s.at
		if not NO_ID[low] and not (tables and (low == "state" or low == "time")) then
			local num = tostring(t.state or ""):match("^%x%x%x%x%x%x%x%x+$") and hex32 or tonumber
			local cur, max = num(pick(t, "curprogress", "progress")) or 0, num(pick(t, "maxprogress")) or 0
			if max > 0 then
				progress[s.name] = { cur = cur, max = max }
			end
			local done = truthy(pick(t, "achieved", "haveachieved", "unlocked", "earned")) or num(t.state) == 1 or (max > 0 and cur >= max)
			state[s.name] = done and time_of(num(pick(t, "unlocktime", "timestamp", "timeunlocked", "haveachievedtime", "havehaveachievedtime", "time"))) or false
			own[low] = true
		end
	end

	-- 3DM: "ACH001 = ID" names the unlocked ones; a section of its own knows better
	for _, l in ipairs(by.steam and by.steam.lines or {}) do
		if l[1]:lower():match("^ach%d+$") and l[2] ~= "" and not own[l[2]:lower()] then
			state[l[2]] = 0
		end
	end
	return result(state, progress)
end

--- Razor1911: "ID 1 1722553980" on each line.
function M.lines(text)
	local state = {}
	for line in text:gmatch("[^\r\n]+") do
		local id, on, t = line:match("^%s*(%S+)%s+([01])%s+(%d+)%s*$")
		if id then
			state[id] = on == "1" and time_of(t) or false
		end
	end
	return result(state)
end

--- Any of them. @param name string the file's own name
function M.parse(text, name)
	if not text or text == "" then
		return nil
	end
	if name == "achievement" then
		return M.lines(text)
	end
	if text:match("^%s*{") then
		return M.json(text)
	end
	if text:match("^%s*%[%s*[{%]\"]") then
		return nil -- a JSON array is a list of names (steam_settings/achievements.json written by "Add achievements"), never a save
	end
	return M.ini(text)
end

local SAMPLES = {
	{ "JSON", '{"A":{"earned":true,"earned_time":1700000000},"B":{"earned":false,"earned_time":0,"progress":10,"max_progress":10}}', "A=1700000000 B=no" },
	{ "Earned", '{"A":{"Earned":true,"TimeUnlocked":1700000000},"B":{"Earned":false}}', "A=1700000000 B=no" },
	{ "CODEX", "[SteamAchievements]\n00000=A\n00001=B\nCount=2\n[A]\nAchieved=1\nCurProgress=0\nMaxProgress=0\nUnlockTime=1700000000\n[B]\nAchieved=0\nCurProgress=37\nMaxProgress=50\nUnlockTime=0\n[C]\nAchieved=0\nCurProgress=5\nMaxProgress=5\nUnlockTime=0\n", "A=1700000000 B=no C=0" },
	{ "CODEX list only", "[SteamAchievements]\n00000=A\nCount=1\n", "" },
	{ "OnlineFix", "[A]\r\nachieved=true\r\ntimestamp=1700000000\r\n\r\n[B]\r\nachieved=false\r\ntimestamp=0\r\n", "A=1700000000 B=no" },
	{ "Reloaded", "[A]\nState=01000000\nTime=00F15365\nCurProgress=00000000\nMaxProgress=00000000\n[B]\nState=00000000\nTime=00000000\nCurProgress=03000000\nMaxProgress=0A000000\n", "A=1700000000 B=no" },
	{ "3DM", "[Steam]\nACHCount = 2\nACH001 = A\nACHG001 = 0\nACH002 = B\n[A]\nState = 0100000001\nTime = 00F1536549\nCurProgress = 0000000000\nMaxProgress = 0000000000\n[B]\nState = 0000000000\nTime = 0000000000\nCurProgress = 0300000003\nMaxProgress = 0A0000000A\n", "A=1700000000 B=no" },
	{ "3DM list only", "[Steam]\nACHCount = 1\nACH001 = A\n", "A=0" },
	{ "3DM tables", "[State]\nA=0101\nB=0000\n[Time]\nA=00F15365\nB=00000000\n", "A=1700000000 B=no" },
	{ "SKIDROW", "[Achievements]\nach:a=1@ach:a@ach:a@0@100@0@0@1700000000\nB=0@B@B@0@100@0@0@0\n", "B=no ach:a=1700000000" },
	{ "SKIDROW, nothing yet", "[Achievements]\n", "" },
	{ "HOODLUM", "[Achievements]\nA=1\nB=0\n[AchievementsUnlockTimes]\nA=1700000000\n", "A=1700000000 B=no" },
	{ "TENOKE", '[ACHIEVEMENTS]\n"A" = {unlocked = true, time = 1700000000}\n"B" = {unlocked = false, time = 0}\n', "A=1700000000 B=no" },
	{ "ALI213", "[A]\nHaveAchieved=1\nHaveAchievedTime=1700000000\n[B]\nHaveAchieved=0\n", "A=1700000000 B=no" },
	{ "CreamAPI", "[A]\nachieved = true\nunlocktime = 1700000\n[B]\nachieved = false\n", "A=1700000000 B=no" },
	{ "Razor1911", "A 1 1700000000\nB 0 0\n", "A=1700000000 B=no", "achievement" },
	{ "a list of names", '[{"name":"A","hidden":0}]', "" },
	{ "a page of text", "<html>not a save</html>", "" },
}

--- Run diagnostics: every format on a made-up file. @param loose boolean the hex texts are not understood (has to be noticed)
function M.probe(loose)
	local bad, real = {}, hex32
	if loose then
		hex32 = tonumber
	end
	for _, s in ipairs(SAMPLES) do
		local ok, p = pcall(M.parse, s[2], s[4] or "achievements.ini")
		local got = {}
		for id, v in pairs(ok and p and p.state or {}) do
			got[#got + 1] = id .. "=" .. (v == false and "no" or string.format("%d", v))
		end
		table.sort(got)
		local is = ok and table.concat(got, " ") or tostring(p)
		if is ~= s[3] then
			bad[#bad + 1] = s[1] .. ": read as '" .. is .. "'"
		end
	end
	hex32 = real
	return bad, #SAMPLES
end

return M
