"""Updates, repair and DLC: what may be started for which game, what the helper is told, and what a job does when it is cancelled half-way. Nothing is sent or started."""
import os, sys, json, shutil, tempfile
TMP = tempfile.mkdtemp(prefix='gpe-care-').replace('\\', '/')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness
harness.FAKE_STEAM = TMP + '/steam'
DATA = TMP + '/steam/millennium/plugins/dev.hudock.gamepageenhancer'
G = TMP + '/Games'
os.makedirs(DATA + '/legendary_config'); os.makedirs(DATA + '/downloads'); os.makedirs(G + '/Harbor'); os.makedirs(G + '/Jam'); os.makedirs(G + '/Alone'); open(G + '/Alone/goggame-77.info', 'w').write('{}')
W = G.replace('/', '\\')
from harness import *
json.dump({'Base': {'title': 'Harbor', 'install_path': W + '\\Harbor'}, 'Dlc': {'title': 'More', 'is_dlc': True, 'install_path': W + '\\Harbor'}, 'Other': {'title': 'O', 'is_dlc': True, 'install_path': W + '\\Else'}}, open(DATA + '/legendary_config/installed.json', 'w'))
json.dump({'5': {'phase': 'running', 'store': 'itch', 'game': '9', 'title': 'Jam', 'launched': 1, 'got': {'id': '1', 'md5': 'a', 'size': 5, 'name': 'jam.zip'}}}, open(DATA + '/downloads.json', 'w'))
lua.globals().W = W
out = lua.execute(r'''
local bad = {}
local function want(got, must, what) if got ~= must then bad[#bad + 1] = what .. ": " .. tostring(got) end end
local care, itch, epic, dl = require("care"), require("itch"), require("epic"), require("downloads")
local told, code = nil, 0
require("comet").point = function() end -- (it writes the file of the real launcher)
local acc = require("accounts")
acc.exchange_code = function() code = code + 1; return "c0de" end
acc.seal = function(t) told = t; return "sealed" end
itch.shared.helper = function() return "C:\\x\\gpe_fetch.exe" end
require("proc").spawn_hidden = function() return true end
local prepare = epic.prepare_work
epic.prepare = function(job) return prepare(job) end -- (legendary itself is not there)
local state
itch.shared.status_of = function() return state end
local function has(s) return told ~= nil and ("\n" .. told .. "\n"):find("\n" .. s .. "\n", 1, true) ~= nil end

-- a finished itch.io download is noted
state = { state = "done", folder = W .. "\\Jam", done = 1, total = 1 }
dl.status(); dl.clear("5"); state = nil
itch.uploads = function() return { ok = true, uploads = { { id = "1", md5 = "b", size = 6, name = "jam.zip" } } } end
epic.updates_start = function() return nil end
local function look() local a repeat a = care.updates(a == nil) until not a.busy return a end
want(#look().list, 0, "no file list: nothing offered")
itch.shared.write(care.list_file("5"), "x")
want(#look().list, 1, "itch.io update found")
itch.uploads = function() return { ok = false, reason = "offline" } end
want((look().missed or { {} })[1].why, "offline", "a store without an answer is said")

-- GOG: offered with its file list, updated in its own folder; not any more once GOG's uninstaller took it (a folder with saves stays)
care.installed("6", { store = "gog", game = "77", title = "Alone", got = { id = "en", version = "1" } }, W .. "\\Alone")
itch.gog_installers = function() return { ok = true, uploads = { { id = "en", version = "2", size = 9, urls = {} } } } end
itch.uploads = function() return { ok = true, uploads = {} } end
want(#look().list, 0, "GOG without a file list offered")
want(care.start(6, "gog", "77", "update").ok, false, "GOG without a file list updated")
itch.shared.write(care.list_file("6"), "x")
want((look().list[1] or {}).offer, "2", "GOG update found")
local add, given = dl.add, nil
dl.add = function(id, job) given = job return { ok = true } end
want(care.start(6, "gog", "77", "update").ok, true, "GOG update starts")
want((given or {}).refresh, W .. "\\Alone", "GOG update goes into the game's own folder")
want(care.start(6, "gog", "77", "repair").ok, true, "GOG repair")
want(care.start(6, "gog", "78", "repair").ok, false, "GOG repair of another game")
want(care.start(6, "gog", "77", "add").ok, false, "GOG add")
dl.add = add
care.installed("6", { store = "gog", game = "77", title = "Alone", refresh = W .. "\\Alone", got = { id = "en", version = "2" } }, W .. "\\Alone")
want(#care.updates(false, true).list, 0, "still offered after the update")
care.installed("6", { store = "gog", game = "77", title = "Alone", got = { id = "en", version = "1" } }, W .. "\\Alone")
want(#look().list, 1, "GOG update found again")
want(care.gog_ours()["77"], W .. "\\Alone", "a GOG game installed here is left to Galaxy")
os.remove(W .. "\\Alone\\goggame-77.info")
want(#care.updates(false, true).list, 0, "an uninstalled game stays in the kept list")
want(care.gog_ours()["77"], nil, "an uninstalled GOG game still counts as ours")
want(#look().list, 0, "an uninstalled GOG game is offered an update")
want(care.start(6, "gog", "77", "update").ok, false, "an uninstalled GOG game is updated")
want(care.details(6, "gog", "77").ok, false, "an uninstalled GOG game has files")

-- who may be worked on
want(care.start(1, "epic", "Dlc", "repair").ok, false, "a DLC as a game")
want(care.start(1, "epic", "Nope", "update").ok, false, "a game we did not install")
want(care.start(1, "gog", "77", "update").ok, false, "GOG")
want(care.start(1, "epic", "Base", "remove", "Other").ok, false, "the DLC of another game")
want(care.start(1, "epic", "Base", "add", "Dlc").ok, false, "a DLC that is there")
want(care.start(6, "itch", "9", "update").ok, false, "another shortcut's itch.io game")
want(told, nil, "nothing was started")

-- what the helper is told
want(care.start(1, "epic", "Base", "verify").ok, true, "verify")
want(code, 0, "verify needs no sign-in")
want(has("work=verify") and has("install=" .. W .. "\\Harbor") and has("app1=Base") and has("app2=Dlc") and not told:find("app3=", 1, true), true, "verify lines")
want(care.start(1, "epic", "Base", "repair").error, "busy", "two at once")
want(dl.status()["1"].work, "verify", "its kind")
state = { state = "verifying", done = 1, total = 1000 }
itch.shared.jobs():get("1").launched = 1

-- cancelled after files were changed: it waits instead
state = { state = "paused", begun = "1", folder = W .. "\\Harbor" }
dl.status()
local r = dl.cancel("1")
want(r.error, "begun", "cancel once files were changed")
want(dl.status()["1"].state, "paused", "it is still there")
dl.clear("1"); state = nil
-- before that: taken away, and the helper is told it is an installed game
care.start(1, "epic", "Base", "update")
state = { state = "paused", folder = W .. "\\Harbor" }
dl.status(); state = nil
want(dl.cancel("1").ok, true, "cancel before anything changed")
want(has("discard=1") and has("work=update"), true, "the helper knows it is an installed game")

-- legendary's table
local l = epic.read_updates("[cli] INFO: x\nApp name\tApp title\tInstalled version\tAvailable version\tUpdate available\tInstall size\tInstall path\tPlatform\nBase\tHarbor\t1\t2\tTrue\t5\tx\tWindows\nDlc\tMore\t1\t2\tTrue\t5\tx\tWindows\nOther\tO\t1\t1\tFalse\t5\tx\tWindows\n", epic.installed())
want(#l, 1, "one row a game"); want(l[1] and l[1].offer, "2", "the new version"); want(l[1] and l[1].dlc, 1, "its DLC")
want(#care.probe().bad, 0, "the rules"); want(#care.probe(true).bad > 0, true, "the rules off are noticed")
return table.concat(bad, "; ")
''')
print('FAIL ' + out if out else 'PASS only our own installs, one job at a time, a begun one is never dropped, verify needs no sign-in')
shutil.rmtree(TMP, ignore_errors=True)
sys.exit(1 if out else 0)
