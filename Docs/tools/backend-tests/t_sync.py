"""Which games may ever be synced with a store's cloud: added by the user AND installed by this plugin, never a repack. Nothing is sent, no real game is read."""
import os, sys, json, shutil, tempfile
TMP = tempfile.mkdtemp(prefix='gpe-sync-').replace('\\', '/')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness
harness.FAKE_STEAM = TMP + '/steam'
DATA = TMP + '/steam/millennium/plugins/dev.hudock.gamepageenhancer'
os.makedirs(DATA)
from harness import *
json.dump({'111': {'store': 'gog', 'id': '77', 'made': True}}, open(DATA + '/imports.json', 'w'))
json.dump({'111': {'phase': 'running', 'store': 'gog', 'game': '77', 'title': 'Harbor', 'launched': 1}}, open(DATA + '/downloads.json', 'w'))
L = lua
out = L.execute(r'''
local bad = {}
local function want(got, must, what) if got ~= must then bad[#bad + 1] = what .. ": " .. tostring(got) end end
local sync, itch = require("cloudsync"), require("itch")
local where = "C:\\Games\\Harbor"
package.loaded["stores"] = setmetatable({ records = function() return { gog = { { id = "77", folder = where } }, epic = {} } end }, { __index = package.loaded["stores"] })
package.loaded["galaxy"] = { installed_all = function() return {} end, present = function() return false end }
local reached
require("cloudsaves").sync = function(game, opts) reached = opts.live; return { ok = false, why = "reached" } end
want(sync.start(111, {}).why, "notSure", "a registry entry alone")
where = "F:\\Other\\Harbor"
want(sync.vouch(111, true).ok, true, "the user's answer")
want(sync.info(111).ok, true, "vouched for")
want(sync.start(111, {}).why, "off", "vouched for: still off until it is turned on")
want(sync.vouch(111, false).ok, false, "asked again without a reason")
where = "C:\\Games\\Harbor"
want(sync.start(111, {}).why, "notSure", "the answer was about another folder")
want(sync.vouch(111, false).ok, true, "no")
want(sync.start(111, {}).why, "notMine", "the user said no")
want(sync.vouch(222, true).ok, false, "a game nobody added was vouched for")
itch.shared.status_of = function() return { state = "done", folder = where, done = 1, total = 1 } end
require("downloads").status()
want(sync.start(111, {}).why, "off", "after our own install: off until it is turned on")
want(reached, nil, "a game that is off was synced")
sync.enable(111, true)
want(sync.start(111, {}).why, "reached", "turned on: it is asked")
where = "E:\\Repacks\\Harbor"
want(sync.start(111, {}).why, "notSure", "a repack took over the registry entry")
want(sync.start(222, {}).why, "notAdded", "a game nobody added")
want(sync.all_on().on, "111", "the list of synced games")
want(sync.all_on().live, true, "live")
want(reached, true, "the helper was not told that it is live")
return table.concat(bad, "; ")
''')
print('FAIL ' + out if out else 'PASS only added games, from our own install, switched on')
shutil.rmtree(TMP, ignore_errors=True)
sys.exit(1 if out else 0)
