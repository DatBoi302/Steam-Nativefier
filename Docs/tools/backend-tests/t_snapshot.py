"""Restore all of an emulator snapshot: an edit made after the first backup is kept too. Made-up files in a temporary folder."""
import glob, os, shutil, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

emu = req('emulators')
d = tempfile.mkdtemp().replace('\\', '/')
game, root, ini = d + '/game', d + '/snaps', d + '/game/steam_settings/configs.user.ini'
put = lambda t: open(ini, 'w').write(t)
try:
    os.makedirs(game + '/steam_settings'); open(game + '/steam_api64.dll', 'wb').write(b'MZ')
    put('one'); r = pyify(emu.snapshot_save('480', game, game + '/steam_settings', root)); assert r['ok'], r
    kept = []
    for text in ('two', 'three'):
        put(text); r = pyify(emu.snapshot_restore('480', game, 'all', root)); assert r['ok'] and r['restored'] == 1, r
        assert open(ini).read() == 'one'
        kept.append(open(glob.glob(glob.escape(r['kept']) + '/**/configs.user.ini', recursive=True)[0]).read())
    assert kept == ['two', 'three'], kept
    r = pyify(emu.snapshot_restore('480', game, 'all', root)); assert r['ok'] and not r.get('kept'), r
    print('ok')
finally:
    shutil.rmtree(d)
