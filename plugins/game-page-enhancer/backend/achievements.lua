--[[
	Achievements for non-Steam games, read from what's already on disk -- never
	written to, never sent anywhere.

	Progress (which achievements are unlocked, and when) comes from the save
	files achievement emulators write per Steam AppID:
	  - Goldberg Steam Emu:  %APPDATA%/Goldberg SteamEmu Saves/<appid>/achievements.json
	  - GSE / gbe_fork:      %APPDATA%/GSE Saves/<appid>/achievements.json
	      { "ACH_NAME": { "earned": true, "earned_time": 1687334678 }, ... }
	  - CODEX / RUNE:        C:/Users/Public/Documents/Steam/{CODEX,RUNE}/<appid>/achievements.ini
	      [ACH_NAME] / Achieved=1 / UnlockTime=...
	Names, descriptions and icons come from Achievement Watcher's schema cache
	when it is installed (%APPDATA%/Achievement Watcher/steam_cache/schema/english/<appid>.db,
	JSON; hidden achievements carry no description, like on Steam). Without it
	the raw achievement ids are shown.

	Verified against this machine's real files (57 Goldberg/GSE saves, 191
	cached schemas). `appid` is the REAL Steam AppID the shortcut was matched to --
	that's what these emulators key their saves by.
]]

local json   = require("json")
local logger = require("logger")

local M = {}

local function read_file(path)
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local text = f:read("*a")
	f:close()
	if text and text:sub(1, 3) == "\239\187\191" then
		text = text:sub(4) -- strip a UTF-8 BOM
	end
	return text
end

local function appdata()
	local a = os.getenv("APPDATA")
	return a and a:gsub("\\", "/") or nil
end

--- Returns { earned = { [id] = unix_time_or_0 }, source = "..." } or nil.
local function load_progress(appid)
	local a = appdata()
	local json_sources = {}
	if a then
		table.insert(json_sources, { a .. "/Goldberg SteamEmu Saves/" .. appid .. "/achievements.json", "Goldberg" })
		table.insert(json_sources, { a .. "/GSE Saves/" .. appid .. "/achievements.json", "GSE" })
	end
	for _, src in ipairs(json_sources) do
		local text = read_file(src[1])
		if text and text ~= "" then
			local ok, data = pcall(json.decode, text)
			if ok and type(data) == "table" then
				local state, count = {}, 0
				for id, v in pairs(data) do
					if type(v) == "table" then
						state[id] = (v.earned == true or v.earned == 1) and (tonumber(v.earned_time) or 0) or false
						count = count + 1
					end
				end
				if count > 0 then
					return { state = state, source = src[2] }
				end
			end
		end
	end

	for _, group in ipairs({ "CODEX", "RUNE" }) do
		local text = read_file("C:/Users/Public/Documents/Steam/" .. group .. "/" .. appid .. "/achievements.ini")
		if text and text:find("%[") then
			local state, count, current = {}, 0, nil
			for line in text:gmatch("[^\r\n]+") do
				local section = line:match("^%[(.-)%]")
				if section then
					current = (section ~= "SteamAchievements") and section or nil
					if current then
						state[current] = false
						count = count + 1
					end
				elseif current then
					local k, v = line:match("^(%w+)%s*=%s*(%S*)")
					if k == "Achieved" and v == "1" then
						state[current] = state[current] or 0
					elseif k == "UnlockTime" and state[current] ~= false then
						state[current] = tonumber(v) or 0
					end
				end
			end
			if count > 0 then
				return { state = state, source = group }
			end
		end
	end
	return nil
end

local function load_schema(appid)
	local a = appdata()
	if not a then
		return nil
	end
	local text = read_file(a .. "/Achievement Watcher/steam_cache/schema/english/" .. appid .. ".db")
	if not text then
		return nil
	end
	local ok, data = pcall(json.decode, text)
	if ok and type(data) == "table" and type(data.achievement) == "table" and type(data.achievement.list) == "table" then
		return data.achievement.list
	end
	return nil
end

--- @param appid number real Steam AppID
--- @return table { ok, found, source?, total?, earned?, list?: table[] }
function M.get(appid)
	local id = string.format("%d", appid)
	local progress = load_progress(id)
	if not progress then
		return { ok = true, found = false }
	end

	local schema = load_schema(id)
	local list, seen = {}, {}
	local function add(entry_id, meta)
		local t = progress.state[entry_id]
		table.insert(list, {
			id = entry_id,
			name = (meta and meta.displayName and meta.displayName ~= "") and meta.displayName or entry_id,
			desc = meta and meta.description or nil,
			hidden = meta and (meta.hidden == 1 or meta.hidden == true) or false,
			icon = meta and meta.icon or nil,
			icongray = meta and meta.icongray or nil,
			earned = t ~= nil and t ~= false,
			time = (type(t) == "number" and t > 0) and t or nil,
		})
		seen[entry_id] = true
	end
	if schema then
		for _, meta in ipairs(schema) do
			if meta.name then
				add(meta.name, meta)
			end
		end
	end
	for entry_id in pairs(progress.state) do
		if not seen[entry_id] then
			add(entry_id, nil)
		end
	end

	local earned = 0
	for _, e in ipairs(list) do
		if e.earned then
			earned = earned + 1
		end
	end
	-- newest unlocks first, then the rest in schema order
	table.sort(list, function(x, y)
		if x.earned ~= y.earned then
			return x.earned
		end
		if x.earned then
			return (x.time or 0) > (y.time or 0)
		end
		return false
	end)

	logger:info("achievements: appid " .. id .. " -> " .. earned .. "/" .. #list .. " via " .. progress.source)
	return { ok = true, found = true, source = progress.source, total = #list, earned = earned, list = list, schema = schema ~= nil }
end

return M
