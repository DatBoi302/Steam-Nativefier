--[[
	Xbox with the user's sign-in (accounts.lua, our own app at Microsoft): the games they played and their achievements. Read only: nothing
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

--- The PC games this account played, newest first: { { title, family, name, cover? } } | nil, why
function M.played()
	local body, why = ask(function(xid)
		return "https://titlehub.xboxlive.com/users/xuid(" .. xid .. ")/titles/titlehistory/decoration/image"
	end, "2")
	if not body then
		return nil, why
	end
	return M.read_played(decode(body))
end

--- Pure. A console-only game, or a program Windows merely saw running ("Win32": from other stores), is not one.
function M.read_played(t)
	if type(t.titles) ~= "table" then
		return nil, "refused"
	end
	local out = {}
	for _, g in ipairs(t.titles) do
		local pc = false
		for _, d in ipairs(type(g) == "table" and type(g.devices) == "table" and g.devices or {}) do
			pc = pc or d == "PC"
		end
		if pc and type(g.pfn) == "string" and g.pfn:match("^[%w%.%-]+_%w+$") and number(g.titleId) then
			out[#out + 1] = { title = tostring(g.titleId), family = g.pfn, name = tostring(g.name or "") }
		end
	end
	return out
end

--- The Store's product for a package family, from Microsoft's public catalogue: { id, title, cover? } | false = none | nil = no answer
function M.product_of(family)
	local status, body = send("https://displaycatalog.mp.microsoft.com/v7.0/products/lookup?alternateId=PackageFamilyName&value=" .. family .. "&market=US&languages=en-US&fieldsTemplate=details", {})
	if status == 404 then
		return false
	end
	if status ~= 200 then
		return nil
	end
	local p = decode(body)
	p = type(p.Products) == "table" and p.Products[1] or type(p.Product) == "table" and p.Product or nil
	local l = p and type(p.LocalizedProperties) == "table" and p.LocalizedProperties[1] or nil
	if not l or not p.ProductId or p.ProductKind and p.ProductKind ~= "Game" then
		return false -- a program (the Minecraft Launcher counts as a game there, a companion app does not)
	end
	local cover
	for _, kind in ipairs({ "Poster", "BoxArt" }) do
		for _, i in ipairs(type(l.Images) == "table" and l.Images or {}) do
			if not cover and i.ImagePurpose == kind and type(i.Uri) == "string" then
				cover = i.Uri:gsub("^//", "https://")
			end
		end
	end
	return { id = p.ProductId, title = l.ProductTitle, cover = cover }
end

return M
