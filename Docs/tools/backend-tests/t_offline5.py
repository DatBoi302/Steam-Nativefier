"""Free games (store scan) + settings / artwork backup folders + engine detection, against the REAL store answer and a throwaway folder tree."""
import os, sys, json, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import *

ok_all = True


def check(name, cond, extra=''):
    global ok_all
    ok_all = ok_all and bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (' -- ' + str(extra) if extra and not cond else ''))


# ---- free games: the real store, parsed by the Lua module --------------------------------------------------------------------------
fg = req('freegames')
r = pyify(fg.scan(True))
check('free scan ok', r.get('ok'), r)
items = r.get('items') or []
print('  free right now:', [(i['appid'], i['name'], i.get('type')) for i in items])
check('every hit has an appid and a name', all(i.get('appid') and i.get('name') for i in items))
check('types resolved', all(i.get('type') for i in items) or not items)

# ---- engines -----------------------------------------------------------------------------------------------------------------------
eng = req('engines')
TMP = os.path.join(SP, 'eng_tmp').replace('\\', '/')
shutil.rmtree(TMP, ignore_errors=True)
for d, files in {
    'unity': ['game.exe', 'UnityPlayer.dll', 'game_Data/globalgamemanagers'],
    'unreal': ['Game/Binaries/Win64/Game-Win64-Shipping.exe', 'Engine/x'],
    'godot': ['game.exe', 'game.pck'],
    'plain': ['game.exe', 'readme.txt'],
}.items():
    for f in files:
        p = os.path.join(TMP, d, f)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, 'w').write('x')
for d, want in (('unity', 'unity'), ('unreal', 'unreal'), ('godot', 'godot')):
    got = pyify(eng.detect(TMP + '/' + d))
    check('engine ' + d, want in got, got)
check('engine plain is empty', not pyify(eng.detect(TMP + '/plain')))
check('relative path refused', not pyify(eng.detect('..\\x')))

# ---- settings backup ---------------------------------------------------------------------------------------------------------------
sb = req('settingsbackup')
OUT = os.path.join(SP, 'sb_tmp').replace('\\', '/')
shutil.rmtree(OUT, ignore_errors=True)
for i in range(23):
    name = 'steam-nativefier-settings-20261020-1200%02d.json' % i
    w = pyify(sb.write(OUT, name, json.dumps({'n': i})))
    if i == 0:
        check('write ok', w.get('ok'), w)
lst = pyify(sb.list(OUT))
check('keeps the newest 20', len(lst['files']) == 20, len(lst['files']))
check('newest first', lst['files'][0]['name'].endswith('120022.json'), lst['files'][0])
check('read back', json.loads(pyify(sb.read(OUT, lst['files'][0]['name']))['content'])['n'] == 22)
check('bad name refused', not pyify(sb.write(OUT, '../evil.json', 'x')).get('ok'))
check('relative folder refused', not pyify(sb.write('relative', 'steam-nativefier-settings-1.json', 'x')).get('ok'))
check('userdata refused', not pyify(sb.write('C:/Program Files (x86)/Steam/userdata/1', 'steam-nativefier-settings-1.json', 'x')).get('ok'))
shutil.rmtree(OUT, ignore_errors=True)
shutil.rmtree(TMP, ignore_errors=True)

print('ALL PASS' if ok_all else 'SOME FAILED')
