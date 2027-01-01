"""The folder scan: an Epic game the launcher forgot is found once, whole games only. Made-up folders only."""
import os, sys, tempfile
TMP = tempfile.mkdtemp(prefix='gpe-folders-').replace('\\', '/')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harness
harness.FAKE_STEAM = TMP + '/steam'
os.makedirs(TMP + '/steam/millennium/plugins/dev.hudock.gamepageenhancer')
from harness import *

ROOT = TMP + '/Games'
def game(path, *files, size=3_000_000):
    os.makedirs(ROOT + '/' + path, exist_ok=True)
    name = path.split('/')[-1]
    open(f'{ROOT}/{path}/{name}.exe', 'wb').write(b'MZ' + b'0' * size)
    for f in files:
        os.makedirs(os.path.dirname(f'{ROOT}/{path}/{f}'), exist_ok=True)
        open(f'{ROOT}/{path}/{f}', 'w').write('{}')
game('Plain')
game('Forgot', '.egstore/A.mancpn')
game('Known', '.egstore/B.mancpn')
game('Half', '.egstore/C.mancpn', '.egstore/Pending/C.manifest')
game('Torn', '.egstore/bps/x')
game('Library', 'steamapps/x')
game('Epic Games/Inside', '.egstore/D.mancpn')
game('Epic Games/Launcher')

lua.globals().ROOT = ROOT.replace('/', '\\')
run = lua.eval(r"""function()
	local got, imp = {}, require("importer")
	require("paths").is_system_dir = function() return false end -- the made-up folder is in the temp folder
	local known = { [(ROOT .. "\\Known"):lower():gsub("\\", "/")] = true, [(ROOT .. "\\Known"):lower()] = true }
	imp.folder_games({ ROOT }, function(g) got[#got + 1] = g.store .. ":" .. g.title end, {}, {}, known)
	table.sort(got)
	return table.concat(got, ", ")
end""")
want = 'folder:Forgot, folder:Inside, folder:Plain'
first, again = run(), run()
ok = first == want and again == want
print('ok' if ok else f'BAD\nfirst {first}\nkept  {again}\nwant  {want}')
sys.exit(0 if ok else 1)
