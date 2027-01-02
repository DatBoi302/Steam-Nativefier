--[[
	Store sign-ins (Epic, GOG, itch.io, Xbox). The frontend shows the store's own login page and hands the one-time code here; this module
	exchanges it, keeps the tokens encrypted (Windows DPAPI, current user) in <data>/accounts/<store>.dat, and keeps them alive.
	A sign-in is kept until the store itself refuses it (owner decision): network trouble never signs anyone out.
	Tokens and codes are never logged and never returned to the frontend (one exception: web_session).

	Epic and GOG have no sign-up for third parties: these are their launchers' own public client ids. itch.io and Xbox are our own OAuth apps.
]]

local fs = require("fs")
local http = require("http")
local json = require("json")
local logger = require("logger")
local paths = require("paths")

local M = {}

local STORES = { "epic", "gog", "itch", "xbox" }
local ITCH_CLIENT = "272467ecb2d4b680db18716229e3cde4" -- public: PKCE, no secret -- the public client id of the "Steam Nativefier" OAuth app (itch.io/user/settings/oauth-apps)
local ITCH_REDIRECT = "http://127.0.0.1:17854/itch"
local ITCH_SCOPES = "profile:me profile:owned game:view:uploads"

-- the "Steam Nativefier" app registered at Microsoft (personal accounts, public client: PKCE, no secret). Shared by every user of the plugin,
-- so nothing but the achievements and the list of played games may ever need it
local XBOX = {
	id = "8c16b86c-c805-4a13-86a7-a1a85aa01b33",
	api = "https://login.microsoftonline.com/consumers/oauth2/v2.0/",
	redirect = "http://localhost:17854",
	scope = "XboxLive.signin offline_access",
}

local EPIC = {
	id = "34a02cf8f4414e29b15921876da36f9a",
	secret = "daafbccc737745039dffe53d94fc76cf",
	api = "https://account-public-service-prod.ol.epicgames.com/account/api/oauth/",
	redirect = "https://www.epicgames.com/id/api/redirect",
}
local GOG = {
	id = "46899977096215655",
	secret = "9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9",
	redirect = "https://embed.gog.com/on_login_success?origin=client",
}

local REFRESH_EVERY = 6 * 3600 -- the background pass renews a sign-in this often
local UNTIL_MARGIN = 3 * 86400 -- and always when the refresh token is this close to its end

local function dir()
	return paths.data("accounts")
end

local function enc(s)
	return (tostring(s or ""):gsub("[^%w%-%._~]", function(c)
		return string.format("%%%02X", c:byte())
	end))
end

local function form(t)
	local out = {}
	for _, kv in ipairs(t) do
		out[#out + 1] = kv[1] .. "=" .. enc(kv[2])
	end
	return table.concat(out, "&")
end

-- ---- encryption (DPAPI) ----------------------------------------------------------------------------------------------------------------

local crypt

local function dpapi()
	if crypt ~= nil then
		return crypt or nil
	end
	crypt = false
	local ok, ffi = pcall(require, "ffi")
	if not ok then
		return nil
	end
	pcall(ffi.cdef, "typedef struct { unsigned long cbData; uint8_t* pbData; } GPE_BLOB;")
	pcall(ffi.cdef, "int CryptProtectData(GPE_BLOB* i, const void* d, GPE_BLOB* e, void* r, void* p, unsigned long f, GPE_BLOB* o);")
	pcall(ffi.cdef, "int CryptUnprotectData(GPE_BLOB* i, void* d, GPE_BLOB* e, void* r, void* p, unsigned long f, GPE_BLOB* o);")
	pcall(ffi.cdef, "void* LocalFree(void* p);")
	local ok1, c32 = pcall(ffi.load, "crypt32")
	local ok2, k32 = pcall(ffi.load, "kernel32")
	if ok1 and ok2 then
		crypt = { ffi = ffi, c32 = c32, k32 = k32 }
	end
	return crypt or nil
end

--- Encrypts (protect = true) or decrypts a string for the current Windows user; nil on any failure.
local function seal(data, protect)
	local c = dpapi()
	if not c or not data or data == "" then
		return nil
	end
	local ok, out = pcall(function()
		local ffi = c.ffi
		local buf = ffi.new("uint8_t[?]", #data)
		ffi.copy(buf, data, #data)
		local inb, outb = ffi.new("GPE_BLOB[1]"), ffi.new("GPE_BLOB[1]")
		inb[0].cbData = #data
		inb[0].pbData = buf
		local fn = protect and c.c32.CryptProtectData or c.c32.CryptUnprotectData
		if fn(inb, nil, nil, nil, nil, 1, outb) == 0 then -- 1 = CRYPTPROTECT_UI_FORBIDDEN
			return nil
		end
		local s = ffi.string(outb[0].pbData, outb[0].cbData)
		c.k32.LocalFree(outb[0].pbData)
		return s
	end)
	return ok and out or nil
end

--- Encrypts for this Windows user (what a helper is handed); nil on failure.
function M.seal(data)
	return seal(data, true)
end

--- Decrypts what the sign-in helper hands over (the same DPAPI, current user); nil on failure.
function M.unseal(blob)
	return seal(blob, false)
end

-- ---- the vault -------------------------------------------------------------------------------------------------------------------------

local function file_of(store)
	return dir() .. "/" .. store .. ".dat"
end

--- Where a store's sign-in is (encrypted for this Windows user). gpe_store.exe reads Epic's to sign a game in when it starts; it never
--- writes it.
function M.vault(store)
	return file_of(store)
end

local function read(path)
	if rawget(_G, "__gpe_fresh") == true then
		return nil -- Run diagnostics: pretend nobody is signed in
	end
	local f = io.open(path, "rb")
	if not f then
		return nil
	end
	local body = f:read("*a")
	f:close()
	local plain = seal(body, false)
	if not plain then
		return nil
	end
	local ok, t = pcall(json.decode, plain)
	return ok and type(t) == "table" and t or nil
end

--- The stored sign-in of a store (falling back to the copies a crash in the middle of a save could leave), or nil.
local unsaved = {} -- a renewed sign-in that could not be written: the stored one is used up, so this one must live on until it can be
local function load_tokens(store)
	if unsaved[store] and rawget(_G, "__gpe_fresh") ~= true then
		return unsaved[store]
	end
	local f = file_of(store)
	return read(f) or read(f .. ".tmp") or read(f .. ".bak")
end

--- Writes first beside, then swaps: a rotated refresh token is never lost half-way.
local function write_tokens(store, t)
	local blob = seal(json.encode(t), true)
	if not blob then
		logger:error("[accounts] could not encrypt the " .. store .. " sign-in")
		return false
	end
	pcall(fs.create_directories, dir())
	return require("store").put(file_of(store), blob)
end

local function save_tokens(store, t)
	local ok = write_tokens(store, t)
	unsaved[store] = not ok and t or nil
	return ok
end

local function drop_tokens(store)
	unsaved[store] = nil
	local f = file_of(store)
	os.remove(f)
	os.remove(f .. ".tmp")
	os.remove(f .. ".bak")
end

-- ---- HTTP ------------------------------------------------------------------------------------------------------------------------------

--- -> status (0 = no answer), decoded JSON body or {}
local function call(url, opts)
	opts = opts or {}
	opts.timeout = opts.timeout or 15
	local ok, res = pcall(http.request, url, opts)
	if not ok or type(res) ~= "table" then
		return 0, {}
	end
	local okj, body = pcall(json.decode, res.body or "")
	return tonumber(res.status) or 0, okj and type(body) == "table" and body or {}
end

local function bearer(token)
	return { headers = { ["Authorization"] = "Bearer " .. token } }
end

local function itch_client()
	local f = io.open(dir() .. "/itch_client.txt", "rb")
	if f then
		local id = (f:read("*a") or ""):match("^%s*([%w_%-]+)%s*$")
		f:close()
		if id then
			return id
		end
	end
	return ITCH_CLIENT
end

--- For tests before the id is built in ("" removes the override).
function M.set_itch_client(id)
	id = tostring(id or ""):match("^%s*([%w_%-]*)%s*$")
	if not id then
		return false
	end
	pcall(fs.create_directories, dir())
	if id == "" then
		os.remove(dir() .. "/itch_client.txt")
		return true
	end
	local f = io.open(dir() .. "/itch_client.txt", "wb")
	if not f then
		return false
	end
	f:write(id)
	f:close()
	return true
end

-- ---- the stores -------------------------------------------------------------------------------------------------------------------------

--- Takes a token answer into the record. Epic and GOG rotate the refresh token: keep the newest.
local function absorb(t, body)
	local now = os.time()
	t.access = body.access_token
	t.access_until = now + (tonumber(body.expires_in) or 3600)
	t.refresh = body.refresh_token or t.refresh
	local r = tonumber(body.refresh_expires)
	t.refresh_until = r and (now + r) or nil
	t.account = body.account_id or body.user_id or t.account
	t.name = body.displayName or t.name
	t.refreshed = now
	t.revoked = nil
end

local function epic_token(params)
	params[#params + 1] = { "token_type", "eg1" }
	return call(EPIC.api .. "token", {
		method = "POST",
		auth = { user = EPIC.id, pass = EPIC.secret },
		headers = { ["Content-Type"] = "application/x-www-form-urlencoded" },
		data = form(params), -- Millennium's http takes the request body as `data`; `body` is silently dropped
	})
end

local function gog_token(params)
	local q = { { "client_id", GOG.id }, { "client_secret", GOG.secret } }
	for _, kv in ipairs(params) do
		q[#q + 1] = kv
	end
	return call("https://auth.gog.com/token?" .. form(q))
end

local function xbox_token(params)
	params[#params + 1] = { "client_id", XBOX.id }
	params[#params + 1] = { "scope", XBOX.scope }
	return call(XBOX.api .. "token", {
		method = "POST",
		headers = { ["Content-Type"] = "application/x-www-form-urlencoded" },
		data = form(params),
	})
end

--- -> name | nil, HTTP status, why (Xbox: "noProfile", "age", ...)
local function name_of(store, t)
	if store == "xbox" then
		local p, why = require("xboxlive").enter(t.access)
		return p and (p.name or "Xbox") or nil, p and 200 or 0, why
	end
	if store == "gog" then
		local status, body = call("https://embed.gog.com/userData.json", bearer(t.access))
		return status == 200 and body.username or nil, status
	elseif store == "itch" then
		local status, body = call("https://api.itch.io/profile", bearer(t.access))
		local u = body.user or {}
		return status == 200 and (u.display_name or u.username) or nil, status
	end
	return t.name, 200
end

--- True when the store's answer means the sign-in itself is gone (never for network or server trouble).
local function refused(store, status, body)
	if status ~= 400 and status ~= 401 then
		return false
	end
	if store == "gog" or store == "xbox" then
		return body.error == "invalid_grant"
	end
	local code = tostring(body.errorCode or "")
	return code:find("invalid_refresh_token", 1, true) ~= nil or code:find("invalid_grant", 1, true) ~= nil
		or code:find("unknown_oauth_session", 1, true) ~= nil
end

--- Renews a sign-in now. -> ok, "revoked" | "offline"
local function renew(store, t)
	-- another call may have renewed it while this one waited for its turn: a refresh token works once, using an old one signs the user out
	if http.turn then
		local had = t.access
		http.turn()
		local new = load_tokens(store)
		if not new then
			return false, "signedOut"
		end
		if new.access ~= had then
			for k in pairs(t) do
				t[k] = nil
			end
			for k, v in pairs(new) do
				t[k] = v
			end
			return not t.revoked, t.revoked and "revoked" or nil
		end
	end
	if store == "itch" then
		-- itch tokens do not expire: only look whether the user removed our access
		local name, status = name_of(store, t)
		if status == 401 then -- (403 is also what a blocked connection gets)
			t.revoked = true
			save_tokens(store, t)
			return false, "revoked"
		end
		if not name then
			return false, "offline"
		end
		t.name, t.refreshed, t.revoked = name, os.time(), nil
		save_tokens(store, t)
		return true
	end
	if not t.refresh then
		return false, "revoked"
	end
	local params = { { "grant_type", "refresh_token" }, { "refresh_token", t.refresh } }
	local status, body
	if store == "epic" then
		status, body = epic_token(params)
	elseif store == "xbox" then
		status, body = xbox_token(params)
	else
		status, body = gog_token(params)
	end
	if status == 200 and body.access_token then
		absorb(t, body)
		save_tokens(store, t)
		return true
	end
	if refused(store, status, body) then
		t.revoked = true
		save_tokens(store, t)
		return false, "revoked"
	end
	logger:warn("[accounts] " .. store .. " refresh got no usable answer (HTTP " .. status .. ")")
	return false, "offline"
end

-- ---- what the plugin asks --------------------------------------------------------------------------------------------------------------

function M.status()
	local out = {}
	for _, store in ipairs(STORES) do
		local t = load_tokens(store)
		out[store] = {
			signedIn = t ~= nil and not t.revoked,
			needsSignIn = t ~= nil and t.revoked == true,
			name = t and t.name or nil,
			byKey = (t and t.by_key) and true or nil,
			since = t and t.since or nil,
			available = store ~= "itch" or itch_client() ~= "",
		}
	end
	return out
end

--- Where the sign-in window starts. challenge / state are used by itch (PKCE).
function M.auth_url(store, challenge, state)
	if store == "epic" then
		local back = EPIC.redirect .. "?clientId=" .. EPIC.id .. "&responseType=code"
		return { ok = true, url = "https://www.epicgames.com/id/login?redirectUrl=" .. enc(back), redirect = EPIC.redirect }
	elseif store == "gog" then
		local url = "https://auth.gog.com/auth?"
			.. form({ { "client_id", GOG.id }, { "redirect_uri", GOG.redirect }, { "response_type", "code" }, { "layout", "client2" } })
		return { ok = true, url = url, redirect = "https://embed.gog.com/on_login_success" }
	elseif store == "itch" then
		local id = itch_client()
		if id == "" then
			return { ok = false, error = "itch.io sign-in is not set up yet." }
		end
		local url = "https://itch.io/user/oauth?"
			.. form({
				{ "client_id", id },
				{ "scope", ITCH_SCOPES },
				{ "response_type", "code" },
				{ "redirect_uri", ITCH_REDIRECT },
				{ "state", state },
				{ "code_challenge", challenge },
				{ "code_challenge_method", "S256" },
			})
		return { ok = true, url = url, redirect = ITCH_REDIRECT }
	elseif store == "xbox" then
		local url = XBOX.api .. "authorize?"
			.. form({
				{ "client_id", XBOX.id },
				{ "scope", XBOX.scope },
				{ "response_type", "code" },
				{ "redirect_uri", XBOX.redirect },
				{ "state", state },
				{ "prompt", "select_account" },
				{ "code_challenge", challenge },
				{ "code_challenge_method", "S256" },
			})
		return { ok = true, url = url, redirect = XBOX.redirect }
	end
	return { ok = false, error = "unknown store" }
end

--- Exchanges the one-time code the sign-in window caught.
function M.finish(store, code, verifier)
	code = tostring(code or "")
	if code == "" or #code > 4096 then
		return { ok = false, error = "The store sent no sign-in code." }
	end
	local status, body
	if store == "epic" then
		status, body = epic_token({ { "grant_type", "authorization_code" }, { "code", code } })
	elseif store == "gog" then
		status, body = gog_token({ { "grant_type", "authorization_code" }, { "code", code }, { "redirect_uri", GOG.redirect } })
	elseif store == "itch" then
		status, body = call("https://api.itch.io/oauth/token", {
			method = "POST",
			headers = { ["Content-Type"] = "application/x-www-form-urlencoded" },
			data = form({
				{ "grant_type", "authorization_code" },
				{ "code", code },
				{ "code_verifier", verifier },
				{ "redirect_uri", ITCH_REDIRECT },
				{ "client_id", itch_client() },
			}),
		})
	elseif store == "xbox" then
		status, body = xbox_token({ { "grant_type", "authorization_code" }, { "code", code }, { "code_verifier", verifier }, { "redirect_uri", XBOX.redirect } })
	else
		return { ok = false, error = "unknown store" }
	end
	if status == 0 then
		return { ok = false, error = "The store did not answer. Check the connection and try again." }
	end
	if status ~= 200 or not body.access_token then
		-- the store's error name, never its answer (which could echo the code)
		logger:warn("[accounts] " .. store .. " sign-in refused (HTTP " .. status .. " " .. tostring(body.errorCode or body.error or ""):sub(1, 90) .. ")")
		return { ok = false, error = "The store did not accept the sign-in (HTTP " .. status .. "). Try again." }
	end
	local t = { since = os.time() }
	absorb(t, body)
	if store == "itch" then
		t.access_until, t.refresh = nil, nil
	end
	local name, _, why = name_of(store, t)
	if store == "xbox" and not name then -- a Microsoft account Xbox does not know would be a sign-in that shows nothing
		return { ok = false, error = why, xbox = true }
	end
	t.name = name or t.name
	require("xboxlive").forget()
	pcall(function() require("storefriends").forget(store) end)
	if not save_tokens(store, t) then
		return { ok = false, error = "The sign-in could not be saved on this PC." }
	end
	logger:info("[accounts] signed in to " .. store)
	return { ok = true, name = t.name }
end

--- Optional sign-in with an API key the user made on itch.io (Settings > API keys). Only kept when itch.io accepts it.
function M.itch_key(key)
	key = tostring(key or ""):gsub("%s+", "")
	if #key < 20 or #key > 200 or key:find("[^%w_%-]") then
		return { ok = false, error = "That does not look like an itch.io API key." }
	end
	local t = { since = os.time(), access = key, by_key = true }
	local name, status = name_of("itch", t)
	if status == 0 then
		return { ok = false, error = "itch.io did not answer. Check the connection and try again." }
	end
	if not name then
		return { ok = false, error = "itch.io did not accept that key." }
	end
	t.name, t.refreshed = name, os.time()
	if not save_tokens("itch", t) then
		return { ok = false, error = "The sign-in could not be saved on this PC." }
	end
	logger:info("[accounts] signed in to itch with an API key")
	return { ok = true, name = t.name }
end

--- A usable access token for other modules (never sent to the frontend). -> token, account id | nil, "revoked" | "offline" | "signedOut"
--- The account's own id at the store (Epic asks for it next to the token), or nil when signed out.
function M.account_id(store)
	local t = load_tokens(store)
	return type(t) == "table" and type(t.account) == "string" and t.account or nil
end

--- `left`: how many seconds it must still be valid at least.
function M.access_token(store, left)
	local t = load_tokens(store)
	if not t then
		return nil, "signedOut"
	end
	if t.revoked then
		return nil, "revoked"
	end
	if store ~= "itch" and (t.access_until or 0) - os.time() < (left or 120) then
		local ok, why = renew(store, t)
		if not ok then
			return nil, why
		end
	end
	return t.access, t.account
end

--- A one-time Epic exchange code (valid for minutes, used up by its first use): what a separate program (legendary) signs in with, as its
--- OWN session. The stored refresh token itself never leaves this module. Backend use only. -> code | nil, reason
function M.exchange_code()
	local token, why = M.access_token("epic")
	if not token then
		return nil, why
	end
	local status, body = call(EPIC.api .. "exchange", bearer(token))
	if status ~= 200 or type(body.code) ~= "string" or not body.code:match("^%x+$") then
		logger:warn("[accounts] epic gave no exchange code (HTTP " .. status .. ")")
		return nil, status == 0 and "offline" or "refused"
	end
	return body.code
end

--- The address that opens `url` in a store's website signed in as this account (Epic's one-time exchange code: valid for minutes, used up by
--- opening it). Only Epic has this.
function M.web_url(store, url)
	if store ~= "epic" or not tostring(url):match("^https://store%.epicgames%.com/") then
		return { ok = false }
	end
	local token = M.access_token("epic")
	if not token then
		return { ok = false }
	end
	local status, body = call(EPIC.api .. "exchange", bearer(token))
	if status ~= 200 or type(body.code) ~= "string" then
		logger:warn("[accounts] epic gave no web sign-in (HTTP " .. status .. ")")
		return { ok = false }
	end
	return { ok = true, url = "https://www.epicgames.com/id/exchange?exchangeCode=" .. enc(body.code) .. "&redirectUrl=" .. enc(url) }
end

--- What signs GOG's website in: its site answers a request that carries the launcher sign-in with its normal login cookie. Steam's browser
--- makes that one request itself (http.request keeps only the last of several cookies), so the short-lived access token goes to the frontend
--- for it: the one exception to "never returned". -> { ok, value? }
function M.web_session(store)
	local token = store == "gog" and M.access_token("gog")
	return { ok = token and true or false, value = token or nil }
end

--- The background pass (Steam start, then every few hours): renews what is due.
function M.refresh(force)
	local now = os.time()
	for _, store in ipairs(STORES) do
		local t = load_tokens(store)
		if t and not t.revoked then
			local due = force or now - (t.refreshed or 0) >= REFRESH_EVERY or (t.refresh_until ~= nil and t.refresh_until - now < UNTIL_MARGIN)
			if due then
				renew(store, t)
			end
		end
	end
	return M.status()
end

--- Ends the session at the store where it has a call for that, then forgets it.
function M.sign_out(store)
	require("xboxlive").forget()
	local t = load_tokens(store)
	if t and not t.revoked then
		if store == "epic" then
			if (t.access_until or 0) - os.time() < 30 then
				renew(store, t)
			end
			if t.access then
				local opts = bearer(t.access)
				opts.method = "DELETE"
				call(EPIC.api .. "sessions/kill/" .. enc(t.access), opts)
			end
		elseif store == "itch" and not t.by_key then -- a key the user made is theirs to remove on itch.io
			call("https://api.itch.io/oauth/revoke", {
				method = "POST",
				headers = { ["Content-Type"] = "application/x-www-form-urlencoded" },
				data = form({ { "token", t.access }, { "client_id", itch_client() } }),
			})
		end
	end
	pcall(function() require("storefriends").forget(store) end)
	for _, s in ipairs(STORES) do
		if s == store then
			drop_tokens(s)
		end
	end
	return M.status()
end

return M
