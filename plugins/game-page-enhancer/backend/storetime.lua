--[[
	Play time the game stores themselves counted, for games from GOG and Epic that are in Steam as shortcuts: GOG Galaxy's own database
	(GameTimes, read only, no sign-in) and Epic's playtime service (the saved Epic sign-in, one request). A game's play time here starts from the
	store's figure when that is higher than what this plugin counted. Nothing is written to the stores, no token leaves this module.
]]

local http = require("http")
local json = require("json")
local logger = require("logger")

local M = {}

--- { [artifactId] = minutes } from Epic's playtime service, or nil and why ("signedOut", "offline", or the HTTP status).
function M.epic()
	local accounts = require("accounts")
	local me = accounts.account_id("epic")
	local token = me and accounts.access_token("epic")
	if not me or not token or not tostring(me):match("^[%w]+$") then
		return nil, "signedOut"
	end
	local ok, res = pcall(http.request, "https://library-service.live.use1a.on.epicgames.com/library/api/public/playtime/account/" .. me .. "/all", {
		timeout = 20,
		headers = { ["Authorization"] = "Bearer " .. token },
	})
	if not ok or type(res) ~= "table" then
		return nil, "offline"
	end
	if tonumber(res.status) ~= 200 then
		return nil, tostring(res.status)
	end
	local okj, list = pcall(json.decode, res.body or "")
	if not okj or type(list) ~= "table" then
		return nil, "unreadable"
	end
	local out = {}
	for _, e in ipairs(list) do
		if type(e) == "table" and type(e.artifactId) == "string" and tonumber(e.totalTime) then
			out[e.artifactId] = math.floor(tonumber(e.totalTime) / 60)
		end
	end
	return out
end

--- Raises the play time of imported GOG / Epic games to the store's figure where that is higher. Returns { gog = n, epic = n, raised = n,
--- epic_why? }: how many figures each store gave and how many games were raised.
function M.inherit()
	local playtime = require("playtime")
	local out = { gog = 0, epic = 0, raised = 0 }
	local galaxy_min, epic_min = {}, nil
	local okg, g = pcall(function()
		return require("galaxy").playtimes()
	end)
	if okg and type(g) == "table" then
		galaxy_min = g
	end
	local records = require("importer").all()
	for _, v in pairs(galaxy_min) do
		if v > 0 then
			out.gog = out.gog + 1
		end
	end
	local needs_epic = false
	for _, r in pairs(records) do
		if r.store == "epic" then
			needs_epic = true
		end
	end
	if needs_epic then
		local e, why = M.epic()
		epic_min = e
		out.epic_why = why
		for _, v in pairs(e or {}) do
			if v > 0 then
				out.epic = out.epic + 1
			end
		end
	end
	for appid, r in pairs(records) do
		local want
		if r.store == "gog" then
			want = galaxy_min[tostring(r.id)]
		elseif r.store == "epic" and epic_min then
			want = epic_min[tostring(r.app or r.id)]
		end
		if want and playtime.raise(tostring(appid), want) then
			out.raised = out.raised + 1
		end
	end
	logger:info("storetime: GOG " .. out.gog .. ", Epic " .. out.epic .. " figures, " .. out.raised .. " games raised" .. (out.epic_why and (" (Epic: " .. out.epic_why .. ")") or ""))
	return out
end

return M
