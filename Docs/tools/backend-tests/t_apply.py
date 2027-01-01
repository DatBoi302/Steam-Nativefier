"""Writing emulator settings: whole or not at all, and Undo never deletes a file this plugin failed to make. Made-up files in a temporary folder."""
import os, shutil, stat, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

emu = req('emulators')
d = tempfile.mkdtemp().replace('\\', '/')
ss = d + '/game/steam_settings'
ini, txt = ss + '/configs.app.ini', ss + '/offline.txt'
L = lambda *rows: lua.table_from([lua.table_from(r) for r in rows])
edit = lambda path, new: dict(path=path, kind='ini', sec='app::general', key='branch_name', new=new)
try:
    # the folder is not there: both kinds fail and leave no mark
    r = pyify(emu.apply(L(edit(ini, 'x'), dict(path=txt, kind='file', new='1'))))
    assert len(r['failed']) == 2 and not r['written'], r
    os.makedirs(ss)
    for p in (ini, txt):
        open(p, 'w').write('[app::general]\nbranch_name=mine\n')
        r = pyify(emu.restore(p)); assert not r['ok'] and os.path.exists(p), ('Undo deleted the user\'s file', p, r)
    # an edit, a read-only file, and Undo
    r = pyify(emu.apply(L(edit(ini, 'two')))); assert r['written'] and 'branch_name=two' in open(ini).read(), r
    os.chmod(ini, stat.S_IREAD)
    r = pyify(emu.apply(L(edit(ini, 'three')))); assert r['failed'] and 'two' in open(ini).read(), r
    os.chmod(ini, stat.S_IWRITE)
    assert pyify(emu.restore(ini))['ok'] and 'mine' in open(ini).read()
    # a new file is ours: Undo takes it away
    new = ss + '/configs.user.ini'
    r = pyify(emu.apply(L(dict(path=new, kind='ini', sec='user::general', key='account_name', new='A')))); assert r['written'] and 'A' in open(new).read(), r
    assert pyify(emu.restore(new))['ok'] and not os.path.exists(new)
    assert not [f for f in os.listdir(ss) if '.gpe-new' in f or '.gpe-old' in f]
    print('ok')
finally:
    shutil.rmtree(d, ignore_errors=True)
