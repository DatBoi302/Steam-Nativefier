"""What Epic's own launcher keeps on the PC, read by backend/epic_launcher.lua: the launcher of 2026 and the one before it. Made-up files only.
An extra argument is a folder with a real copy (Manifests, Catalog) of the old launcher: its games are counted."""
import os, sys, json, base64, tempfile
TMP = tempfile.mkdtemp(prefix='gpe-epic-').replace('\\', '/')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness
harness.FAKE_STEAM = TMP + '/steam'
os.makedirs(TMP + '/steam/millennium/plugins/dev.hudock.gamepageenhancer')
from harness import *

OLD, NEW = TMP + '/old/Epic/EpicGamesLauncher/Data', TMP + '/new/com.epicgames.eglv2'
os.makedirs(OLD + '/Manifests'); os.makedirs(OLD + '/Catalog'); os.makedirs(NEW + '/cache/prod/account/a1')
def put(p, s): open(p, 'w', encoding='utf-8', newline='').write(s)
def item(i, app): return {'id': i, 'namespace': 'ns', 'title': i, 'categories': [{'path': 'games'}], 'releaseInfo': [{'appId': app, 'platform': ['Windows']}]}
put(OLD + '/Manifests/A.item', json.dumps({'AppName': 'Harbor', 'MainGameAppName': 'Harbor', 'CatalogNamespace': 'ns', 'CatalogItemId': 'h', 'DisplayName': 'Harbor', 'InstallLocation': 'C:\\G\\Harbor', 'LaunchExecutable': 'h.exe'}))
put(OLD + '/Manifests/B.item', json.dumps({'AppName': 'HarborDlc', 'MainGameAppName': 'Harbor', 'InstallLocation': 'C:\\G\\Harbor'}))
put(OLD + '/Manifests/C.item', json.dumps({'AppName': 'Half', 'InstallLocation': 'C:\\G\\Half', 'bIsIncompleteInstall': True}))
put(OLD + '/Catalog/catcache.bin', base64.b64encode(json.dumps([item('h', 'Harbor'), item('j', 'Jam')]).encode()).decode())
def rec(i, app, **k): return json.dumps({'installationId': i, 'complete': True, 'dir': 'C:\\G\\' + app, 'namespace': 'ns', 'itemId': app.lower(), 'artifactId': app, 'launchExecutable': 'x.exe', **k})
put(NEW + '/installations.jsonl', '\n'.join(['{"version":1,"entries":2}', rec('1', 'Moved', dir='C:\\G\\Before'), rec('2', 'Gone'), rec('3', 'Half', complete=False), rec('4', 'Addon', parentInstallationId='1'),
    'not json', rec('1', 'Moved'), json.dumps({'installationId': '2', 'deleted': True})]) + '\n')
put(NEW + '/cache/prod/catalog-cache.json', json.dumps({'items': {i: {'item': item(i, i)} for i in ('moved', 'bought', 'shopwindow')}}))
put(NEW + '/cache/prod/account/a1/library-cache.json', json.dumps({'items': [{'appId': {'itemId': 'moved'}, 'owned': True}, {'appId': {'itemId': 'bought'}, 'owned': True}]}))

lua.globals().ROOT = TMP
real = sys.argv[1].replace('\\', '/') if len(sys.argv) > 1 else None
if real:
    import shutil
    os.makedirs(TMP + '/real/Epic/EpicGamesLauncher'); shutil.copytree(real, TMP + '/real/Epic/EpicGamesLauncher/Data')
out = lua.execute(r'''
local bad, env = {}, {}
local function want(got, must, what) if got ~= must then bad[#bad + 1] = what .. ": " .. tostring(got) .. ", not " .. tostring(must) end end
local getenv = os.getenv
os.getenv = function(k) if k == "ProgramData" or k == "LOCALAPPDATA" then return env[k] end return getenv(k) end
local function fresh(pd, la) env = { ProgramData = ROOT .. "/" .. pd, LOCALAPPDATA = ROOT .. "/" .. la }; package.loaded.epic_launcher = nil; return require("epic_launcher") end

local e = fresh("old", "none")
local l = e.installs()
want(#l, 1, "old: base games only, whole ones only")
want(l[1] and l[1].app, "Harbor", "old: the game"); want(l[1] and l[1].exe, "h.exe", "old: its program")
local o, from = e.owned_items()
want(o and #o, 2, "old: owned"); want(from, "old", "old: which launcher")

e = fresh("none", "new")
l = e.installs()
want(#l, 1, "new: no add-on, no half install, no removed one")
want(l[1] and l[1].app, "Moved", "new: the game"); want(l[1] and l[1].folder, "C:\\G\\Moved", "new: the last line wins")
o, from = e.owned_items()
want(o and #o, 2, "new: owned only, not what was merely looked at"); want(#(e.catalog() or {}), 3, "new: details of all"); want(from, "new", "new: which launcher")

e = fresh("none", "none")
want(#e.installs(), 0, "no launcher: nothing installed"); want(e.owned_items(), nil, "no launcher: no list")
''' + ('''
e = fresh("real", "none")
bad.note = "real copy: " .. #e.installs() .. " installed, " .. #(e.owned_items() or {}) .. " owned"
''' if real else '') + r'''
return (bad.note and bad.note .. "\n" or "") .. (#bad == 0 and "ok" or "BAD\n" .. table.concat(bad, "\n"))
''')
print(out)
sys.exit(0 if str(out).endswith('ok') else 1)
