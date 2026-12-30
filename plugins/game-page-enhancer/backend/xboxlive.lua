--[[
	Xbox with the user's sign-in (accounts.lua, our own app at Microsoft): their achievements, and the games they own. Read only: nothing
	here can unlock or change anything.

	The Microsoft sign-in is turned into an Xbox pass, good for hours, kept in memory only. Tokens never leave the backend; the frontend gets
	Xbox's answers as they are and reads them itself (xboxLive.ts), because a list can be a megabyte and Lua would take long over it.
]]

local http = require("http")
local json = require("json")
local logger = require("logger")

local M = {}

local PASS_FOR = 6 * 3600 -- a pass lasts about 16 hours
local pass -- { auth, xid, name, till }

--- -> status (0 = no answer), body text
local function send(url, headers, body)
	headers["Accept"] = "application/json"
	headers["Accept-Language"] = headers["Accept-Language"] or "en-US"
	local opts = { method = body and "POST" or "GET", timeout = 20, headers = headers }
	if body then
		headers["Content-Type"] = "application/json"
		opts.data = json.encode(body)
	end
	local ok, res = pcall(http.request, url, opts)
	if not ok or type(res) ~= "table" then
		return 0, ""
	end
	return tonumber(res.status) or 0, tostring(res.body or "")
end

local function decode(s)
	local ok, t = pcall(json.decode, s)
	return ok and type(t) == "table" and t or {}
end

-- Xbox's own numbers for an account it does not let in
local WHY = {
	["2148916233"] = "noProfile",
	["2148916235"] = "region",
	["2148916236"] = "age",
	["2148916237"] = "age",
	["2148916238"] = "age",
}

--- Turns a Microsoft access token into an Xbox pass. -> pass | nil, "offline" | "noProfile" | "region" | "age" | "refused"
function M.enter(access)
	local function step(url, props, party)
		local status, body = send(url, { ["x-xbl-contract-version"] = "1" }, { RelyingParty = party, TokenType = "JWT", Properties = props })
		if status == 200 then
			return decode(body)
		end
		local err = body:match('"XErr"%s*:%s*(%d+)')
		logger:warn("[xbox] pass refused (HTTP " .. status .. (err and ", XErr " .. err or "") .. ")")
		return nil, (status == 0 or status >= 500 or status == 429) and "offline" or WHY[err or ""] or "refused"
	end
	local u, why = step("https://user.auth.xboxlive.com/user/authenticate", { AuthMethod = "RPS", SiteName = "user.auth.xboxlive.com", RpsTicket = "d=" .. access }, "http://auth.xboxlive.com")
	if not u or not u.Token then
		return nil, why or "refused"
	end
	local x
	x, why = step("https://xsts.auth.xboxlive.com/xsts/authorize", { UserTokens = { u.Token }, SandboxId = "RETAIL" }, "http://xboxlive.com")
	local xui = x and type(x.DisplayClaims) == "table" and type(x.DisplayClaims.xui) == "table" and x.DisplayClaims.xui[1] or nil
	if not xui or not xui.uhs or not xui.xid then
		return nil, why or "refused"
	end
	return { auth = "XBL3.0 x=" .. xui.uhs .. ";" .. x.Token, xid = tostring(xui.xid), name = xui.gtg, till = os.time() + PASS_FOR }
end

--- After a sign-in or sign-out: the next question asks for a new pass.
function M.forget()
	pass = nil
end

local function current()
	if rawget(_G, "__gpe_fresh") == true then
		return nil, "signedOut" -- Run diagnostics: pretend nobody is signed in
	end
	local access, why = require("accounts").access_token("xbox")
	if not access then
		pass = nil
		return nil, why
	end
	if not pass or pass.till < os.time() then
		pass, why = M.enter(access)
	end
	return pass, why
end

--- One question, asked again with a new pass when Xbox no longer takes the old one. `make(xid)` -> address.
local function ask(make, contract, lang)
	for try = 1, 2 do
		local p, why = current()
		if not p then
			return nil, why
		end
		local status, body = send(make(p.xid), { ["Authorization"] = p.auth, ["x-xbl-contract-version"] = contract, ["Accept-Language"] = lang })
		if status == 200 then
			return body, p
		end
		if status ~= 401 or try == 2 then
			logger:warn("[xbox] HTTP " .. status)
			return nil, (status == 0 or status >= 500 or status == 429) and "offline" or "refused"
		end
		pass = nil
	end
end

local function number(v)
	return tostring(v or ""):match("^%d+$")
end

--- what: "all" = the whole list of a game, "count" = only how many are unlocked (small: asked every minute while a game
--- with a long list runs; the list itself has no working "newest first").
--- -> JSON text { ok, who?, data?, error? }
function M.achievements(title, what, more, lang)
	title = number(title)
	more = tostring(more or "")
	if not title or not more:match("^[%w%-_%.=]*$") then
		return json.encode({ ok = false, error = "refused" })
	end
	local count = what == "count"
	local body, p = ask(function(xid)
		if count then
			return "https://titlehub.xboxlive.com/users/xuid(" .. xid .. ")/titles/titleid(" .. title .. ")/decoration/achievement"
		end
		return "https://achievements.xboxlive.com/users/xuid(" .. xid .. ")/achievements?titleId=" .. title .. "&maxItems=1000" .. (more ~= "" and "&continuationToken=" .. more or "")
	end, count and "2" or "4", tostring(lang or ""):match("^%a%a%-%a%a$"))
	if not body or not body:match("^%s*{") then
		return json.encode({ ok = false, error = body and "refused" or p })
	end
	return '{"ok":true,"who":' .. json.encode(tostring(p.xid)) .. ',"data":' .. body .. "}"
end

-- ---- friends (storefriends.lua) -----------------------------------------------------------------------------------------------------------------

--- The account's people as Xbox sends them | nil, why
function M.friends()
	local body, why = ask(function()
		return "https://peoplehub.xboxlive.com/users/me/people/social/decoration/presenceDetail"
	end, "5")
	return body and decode(body) or nil, why
end

--- The minutes these people played, for a game's title numbers | nil, why
function M.minutes(ids, titles)
	local p, why = current()
	if not p then
		return nil, why
	end
	local stats = {}
	for _, t in ipairs(titles) do
		stats[#stats + 1] = { name = "MinutesPlayed", titleId = t }
	end
	local status, body = send("https://userstats.xboxlive.com/batch", { ["Authorization"] = p.auth, ["x-xbl-contract-version"] = "2" }, { arrangebyfield = "xuid", xuids = ids, stats = stats })
	return status == 200 and decode(body) or nil, status ~= 200 and "offline" or nil
end

-- ---- what the account owns ------------------------------------------------------------------------------------------------------------------
--
-- Xbox itself only tells what was *played* (titlehub): Game Pass games that are gone, and Steam copies that sign in to Xbox (Age of Empires,
-- Halo). Its list of purchases answers Microsoft's own programs only. The Microsoft Store app keeps that list on the PC, for the account it is
-- signed in with, which is also the one Windows installs games for.

local STORE_CACHE = "\\Packages\\Microsoft.WindowsStore_8wekyb3d8bbwe\\LocalCache"
local FOR_GOOD = 20 -- years. What was bought ends in 90 years or never; what comes with a subscription ends with it

--- Pure. The products in the Store app's list that are games, bought or claimed for good: { id, ... }, when it was last brought up to date.
--- `loose` (Run diagnostics) leaves the rules out. `kind` "Durable": the add-ons instead, those of a subscription too while it runs.
function M.read_entitlements(body, year, loose, kind)
	local t = decode((body:gsub("^\239\187\191", "")))
	if type(t) ~= "table" or type(t.Entitlements) ~= "table" then
		return nil
	end
	local out, seen, days = {}, {}, {}
	for _, e in ipairs(t.Entitlements) do
		local id = type(e) == "table" and tostring(e.ProductId or ""):upper() or ""
		local ends = type(e) == "table" and tonumber(tostring(e.EndDateUtc or ""):match("^(%d%d%d%d)")) or 0
		local fits = type(e) == "table" and e.ProductKind == (kind or "Game") and e.Status == "Active" and e.IsTrial ~= true and ends >= year + (kind and 0 or FOR_GOOD)
		if id:match("^%w%w%w%w%w%w%w%w%w%w%w%w$") and not seen[id] and (fits or loose) then
			seen[id] = true
			out[#out + 1] = id
			local y, m, d = tostring(e.AcquiredDateUtc or ""):match("^(%d%d%d%d)%-(%d%d)%-(%d%d)")
			days[id] = y and tonumber(y) > 2000 and os.time({ year = tonumber(y), month = tonumber(m), day = tonumber(d), hour = 12 }) or nil
		end
	end
	return out, tostring(t.LastFullSync or ""), days
end

--- The Store's ids of the games (`kind` "Durable": add-ons) owned on Xbox and PC | nil = the Store app was never opened here (or keeps its list elsewhere now).
function M.owned_ids(kind)
	local home = os.getenv("LOCALAPPDATA")
	local ok_fs, fs = pcall(require, "fs")
	local ok, files = pcall(function()
		return ok_fs and home and fs.list(home .. STORE_CACHE) or {}
	end)
	local best, at, since
	for _, e in ipairs(ok and type(files) == "table" and files or {}) do
		if tostring(e.path or ""):match("_PersistentEntitlementsCache%.json$") then
			local f = io.open(e.path, "rb")
			local ids, when, days
			if f then
				ids, when, days = M.read_entitlements(f:read("*a") or "", tonumber(os.date("%Y")), false, kind)
				f:close()
			end
			-- one file for each account that was signed in there: the one brought up to date last is in use
			if ids and (not at or when > at) then
				best, at, since = ids, when, days
			end
		end
	end
	return best, since
end

--- Pure. One product of Microsoft's public catalogue: { id, title, cover?, family } | false = no game that runs on Windows. A bundle has no
--- packages; its games are owned one by one as well.
function M.read_product(p)
	local l = type(p.LocalizedProperties) == "table" and p.LocalizedProperties[1] or nil
	local family = type(p.Properties) == "table" and p.Properties.PackageFamilyName or nil
	local pc = false
	for _, s in ipairs(type(p.DisplaySkuAvailabilities) == "table" and p.DisplaySkuAvailabilities or {}) do
		local props = type(s.Sku) == "table" and type(s.Sku.Properties) == "table" and s.Sku.Properties or {}
		for _, k in ipairs(type(props.Packages) == "table" and props.Packages or {}) do
			for _, d in ipairs(type(k.PlatformDependencies) == "table" and k.PlatformDependencies or {}) do
				pc = pc or d.PlatformName == "Windows.Desktop" or d.PlatformName == "Windows.Universal"
			end
		end
	end
	if not l or not pc or p.ProductKind ~= "Game" or type(family) ~= "string" or type(l.ProductTitle) ~= "string" then
		return false
	end
	local cover
	for _, kind in ipairs({ "Poster", "BoxArt" }) do
		for _, i in ipairs(type(l.Images) == "table" and l.Images or {}) do
			if not cover and i.ImagePurpose == kind and type(i.Uri) == "string" then
				cover = i.Uri:gsub("^//", "https://")
			end
		end
	end
	return { id = p.ProductId, title = l.ProductTitle, cover = cover, family = family }
end

--- What the public catalogue says of these ids: { [id] = product | false } | nil = no answer
function M.products_of(ids)
	local status, body = send("https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=" .. table.concat(ids, ",") .. "&market=US&languages=en-US&fieldsTemplate=details", {})
	if status ~= 200 then
		return nil
	end
	local list = decode(body).Products
	if type(list) ~= "table" then
		return nil
	end
	local out = {}
	for _, id in ipairs(ids) do
		out[id] = false
	end
	for _, p in ipairs(list) do
		out[tostring(p.ProductId):upper()] = M.read_product(p)
	end
	return out
end

return M
